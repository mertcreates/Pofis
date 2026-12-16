const { existsSync } = require("node:fs");
const { readFile, appendFile, rm } = require("node:fs/promises");
const { availableParallelism } = require("node:os");
const { join, resolve } = require("node:path");
const { platformTarget } = require("../../electron/platform.cjs");
const { versionParts, archiveName } = require("../../electron/release-manifest.cjs");
const root = resolve(__dirname, "../..");

function assertVersion(version, actual) {
  if (!versionParts(version) || version !== actual) {
    throw new Error("Seçilen sürüm package.json sürümüyle eşleşen x.y.z biçiminde olmalı.");
  }
}

const cancellation = new AbortController();
const running = new Set();

function handleCancellation() {
  const stop = async () => {
    cancellation.abort(new Error("CI çalışması iptal edildi."));
    await Promise.allSettled([...running]);
    process.exitCode = 1;
  };
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}

async function streamOutput(stream, sink, capture = false) {
  if (!stream) return "";
  const chunks = [];
  let bytes = 0;
  for await (const chunk of stream) {
    sink.write(chunk);
    if (!capture) continue;
    bytes += chunk.byteLength;
    if (bytes > 16 * 1024 * 1024) {
      throw Object.assign(new Error("CI komutu stdout arabellek sınırını aştı."), { code: "ERR_CHILD_PROCESS_STDIO_MAXBUFFER" });
    }
    chunks.push(Buffer.from(chunk));
  }
  return capture ? Buffer.concat(chunks).toString("utf8") : "";
}

async function run(command, args, cwd = root, env = process.env, { timeoutMs = 600000, signal = cancellation.signal, spawn = Bun.spawn, platform = process.platform } = {}) {
  signal = AbortSignal.any([signal, cancellation.signal]);
  signal.throwIfAborted();
  let timer, stopping, expired = false, proc, abort;
  // Nested CI commands inherit their owner's group. Otherwise each detached
  // Bun invocation would escape cancellation of the outer command.
  const processGroup = platform !== "win32" && process.env.POFIS_CI_PROCESS_GROUP !== "1";
  const stop = () => stopping ||= platform === "win32"
    ? require("../../electron/server.cjs").stopProcessTree(proc)
    : require("./ci-processes.cjs").stopCIProcesses(proc, { processGroup });
  let done;
  const completion = new Promise(resolve => { done = resolve; });
  running.add(completion);
  try {
    proc = spawn([command, ...args], {
      cwd,
      env: { ...env, ...(platform !== "win32" ? { POFIS_CI_PROCESS_GROUP: "1" } : {}) },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
      windowsHide: true,
      detached: processGroup,
    });
    const stdoutTask = streamOutput(proc.stdout, process.stdout, true);
    const stderrTask = streamOutput(proc.stderr, process.stderr, false);
    stdoutTask.catch(() => "");
    stderrTask.catch(() => "");
    const pending = Promise.all([proc.exited, stdoutTask, stderrTask]).then(([code, stdout]) => {
      if (code !== 0 || proc.signalCode !== null) {
        throw Object.assign(new Error("command failed"), { code: code ?? proc.signalCode });
      }
      return { stdout };
    });
    pending.catch(() => {});
    const deadline = new Promise((_, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener("abort", abort, { once: true });
      if (signal.aborted) abort();
      timer = setTimeout(() => {
        expired = true;
        reject(new Error("timeout"));
      }, timeoutMs);
    });
    const result = await Promise.race([pending, deadline]);
    signal.throwIfAborted();
    if (expired) throw new Error("timeout");
    return result.stdout.trim();
  } catch (error) {
    // Also reclaim descendants when the command failed after its leader exited.
    if (proc) {
      try { await stop(); }
      catch (cleanup) { throw new AggregateError([error, cleanup], `${error.message}\nTemizlik: ${cleanup.message}`); }
    }
    if (signal.aborted && !expired) throw signal.reason;
    throw new Error(`${command.split(/[\\/]/).at(-1)} ${expired ? `${timeoutMs / 1000} saniyede tamamlanmadı` : `başarısız (${error.code})`}.`);
  } finally {
    clearTimeout(timer);
    if (abort) signal.removeEventListener("abort", abort);
    running.delete(completion);
    done();
  }
}

async function checkVersion(version) {
  assertVersion(version, JSON.parse(await readFile(join(root, "package.json"), "utf8")).version);
}

async function timed(label, task, summary = process.env.GITHUB_STEP_SUMMARY) {
  const start = Date.now();
  console.log(`${label} başlıyor…`);
  let status = "başarısız";
  try {
    const result = await task();
    status = "başarılı";
    return result;
  } finally {
    const seconds = ((Date.now() - start) / 1000).toFixed(2);
    console.log(`${label}: ${status}, ${seconds} s`);
    if (summary) {
      try { await appendFile(summary, `| ${label} | ${status} | ${seconds} |\n`); }
      catch (error) { console.error(`Süre özeti yazılamadı: ${error.message}`); }
    }
  }
}

function testParallelism(cpus = availableParallelism()) {
  return Math.max(1, Math.min(4, Math.floor(cpus) || 1));
}

async function preflight(target, acceptance, execute, summary, cpus = availableParallelism()) {
  const electronDist = join(root, "node_modules", "electron", "dist");
  if (target.id === "darwin-x64") {
    const binary = join(electronDist, target.electronExecutable);
    if (existsSync(binary)) {
      const isX64 = await execute("/usr/bin/lipo", [binary, "-verify_arch", "x86_64"]).then(() => true, () => false);
      if (!isX64) await rm(electronDist, { recursive: true, force: true });
    }
  }
  const env = {
    ...process.env,
    npm_config_arch: target.arch,
    npm_config_platform: target.platform,
    ELECTRON_INSTALL_ARCH: target.arch,
    ELECTRON_INSTALL_PLATFORM: target.platform,
  };
  await timed("Electron kurulumu", () => execute(process.execPath, ["run", "desktop:install"], root, env), summary);
  if (target.id === "darwin-x64") {
    const binary = join(electronDist, target.electronExecutable);
    await timed("Intel Electron mimarisi", () => execute("/usr/bin/lipo", [binary, "-verify_arch", "x86_64"]), summary);
  }
  if (acceptance) {
    const parallel = testParallelism(cpus);
    const args = parallel > 1
      ? ["test", `--parallel=${parallel}`, "./src", "./electron", "./scripts/electron"]
      : ["test", "./src", "./electron", "./scripts/electron"];
    await timed("Uygulama ve masaüstü testleri", () => execute(process.execPath, args), summary);
  }
}

async function build(version, siteDirectory, { execute = run, summary = process.env.GITHUB_STEP_SUMMARY, distribution = true,
  isolatedDesktop = process.env.POFIS_ISOLATED_DESKTOP === "1", cpus = availableParallelism() } = {}) {
  await checkVersion(version);
  const [platform, arch] = process.env.RELEASE_TARGET?.split("-") || [process.platform, process.arch];
  const target = platformTarget(platform, arch);
  const crossLinux = process.platform === "darwin" && target.id === "linux-x64";
  const crossIntel = process.platform === "darwin" && process.arch === "arm64" && target.id === "darwin-x64";
  const nativeTarget = target.platform === process.platform && target.arch === process.arch;
  if ((process.env.RELEASE_TARGET && process.env.RELEASE_TARGET !== target.id) ||
      (!nativeTarget && !crossLinux && !crossIntel)) {
    throw new Error("Derleme ortamı seçilen yayın hedefini desteklemiyor.");
  }
  if (crossLinux && !process.env.POFIS_SHARED_STANDALONE) throw new Error("Linux çapraz paketi için doğrulanmış ortak standalone çıktısı gerekli.");
  if (!siteDirectory) throw new Error("CI kurulum testi için tanıtım sitesinin klasörü gerekli.");
  // Foreign runtimes are inspected statically; native targets retain full acceptance.
  const acceptance = target.id !== "darwin-x64" && !crossLinux;
  if (acceptance && isolatedDesktop !== true)
    throw new Error("Pano kabulü sistem panosunu değiştirir; izole CI/VM masaüstünde POFIS_ISOLATED_DESKTOP=1 ile çalıştır.");
  const stage = (label, task) => timed(label, task, summary);
  if (summary) await appendFile(summary,
    `\n## ${target.id} aşama süreleri\n\n| Aşama | Sonuç | Saniye |\n| --- | --- | --- |\n`);
  // Next and native process tests saturate small Windows runners when overlapped.
  await preflight(target, acceptance, execute, summary, cpus);
  if (process.env.POFIS_SHARED_STANDALONE) {
    if (target.id !== "darwin-x64" && !crossLinux) throw new Error("Ortak standalone çıktısı Intel macOS ve çapraz Linux paketleri içindir.");
    console.log(`${target.id} paketi ARM64 kabulüyle aynı Next çıktısını kullanıyor.`);
  } else {
    await stage("Next standalone derlemesi", () => execute(process.execPath, [join(__dirname, "build.cjs")]));
  }
  if (acceptance) await stage("Pano kabulü", () => execute(process.execPath, [join(__dirname, "clipboard-smoke.cjs"), "--isolated-desktop"]));
  const directory = await stage("Electron paketleme ve imza", () => execute(process.execPath, [join(__dirname, "package.cjs"), target.arch, ...(crossLinux ? [target.platform] : [])]));
  // Both stages read the sealed bundle. Wait for both before installer acceptance or staging.
  const checks = await Promise.allSettled([
    acceptance
      ? stage("Paket açılış ve süreç kabulü", () => execute(process.execPath, ["run", "test:desktop:smoke", directory], root, process.env, { timeoutMs: 120000 }))
      : stage(crossLinux ? "Linux statik paket kontrolü" : "Intel statik paket kontrolü", () => execute(process.execPath, [join(__dirname, crossLinux ? "linux-static-check.cjs" : "macos-static-check.cjs"), directory])),
    stage("Dağıtım arşivi ve manifest", () => execute(process.execPath, [join(__dirname, "release.cjs"), "-PackageDirectory", directory, "-Arch", target.arch, ...(crossLinux ? ["-Platform", target.platform] : [])])),
  ]);
  const failures = checks.filter(result => result.status === "rejected").map(result => result.reason);
  if (failures.length) throw new AggregateError(failures, failures.map(error => error.message).join("\n"));
  if (crossLinux) await stage("Linux tar.gz bütünlüğü", () => execute("/usr/bin/tar", ["-tzf",
    join(root, "dist/releases", target.releaseDirectory, version, archiveName(target, version))]));
  else if (!acceptance) await stage("Intel ZIP bütünlüğü", () => execute("/usr/bin/unzip", ["-tq",
    join(root, "dist/releases", target.releaseDirectory, version, archiveName(target, version))]));
  const { prepareSite } = require("./prepare-site.cjs");
  await stage("Dağıtım dosyalarını doğrula ve siteyi hazırla", () => prepareSite({ siteDirectory, releaseDirectory: join(root, "dist/releases", target.releaseDirectory),
    installerPath: join(__dirname, target.installer) }));
  if (acceptance && distribution) await accept(version, siteDirectory, { execute, summary });
}

async function accept(version, siteDirectory, { execute = run, summary = process.env.GITHUB_STEP_SUMMARY } = {}) {
  await checkVersion(version);
  if (!siteDirectory) throw new Error("Kurulum kabulü için tanıtım sitesinin klasörü gerekli.");
  const target = platformTarget();
  if (target.id === "darwin-x64") throw new Error("Intel paketi statik kontrollerle doğrulanır.");
  await timed("Kurulum ve güncelleme kabulü", async () => {
    if (target.platform === "win32") {
      await execute(process.execPath, ["run", "test:desktop:distribution", "--site", siteDirectory], root, process.env, { timeoutMs: 300000 });
    } else if (target.platform === "linux") {
      await execute(process.execPath, [join(__dirname, "linux-distribution-test.cjs"), "--site", siteDirectory], root, process.env, { timeoutMs: 300000 });
    } else {
      await execute(process.execPath, [join(__dirname, "macos-distribution-test.cjs"), "--site", siteDirectory], root, process.env, { timeoutMs: 300000 });
    }
  }, summary);
}

if (require.main === module) {
  handleCancellation();
  const action = process.argv[2];
  const version = process.env.RELEASE_VERSION;
  (action === "check" ? checkVersion(version) : action === "accept" ? accept(version, process.env.SITE_DIRECTORY)
    : ["build", "package"].includes(action) ? build(version, process.env.SITE_DIRECTORY, { distribution: action === "build" })
    : Promise.reject(new Error("Kullanım: RELEASE_VERSION=x.y.z bun scripts/electron/ci-build.cjs check|build|package|accept")))
    .catch(error => { console.error(error.message); process.exitCode = 1; });
}
module.exports = { assertVersion, run, checkVersion, timed, testParallelism, build, accept, handleCancellation };
