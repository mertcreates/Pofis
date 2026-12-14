const { test, expect, spyOn } = require("bun:test");
const { mkdtemp, readFile, rm, mkdir, copyFile, writeFile, realpath } = require("node:fs/promises");
const { execFile } = require("./exec-file.cjs");
const { tmpdir } = require("node:os");
const { join, basename } = require("node:path");
const { timed, build, accept, run, testParallelism } = require("./ci-build.cjs");
const { finishMacBuild, stageMacBuild } = require("./macos-ci.cjs");
const { version } = require("../../package.json");
const { until } = require("./acceptance-wait.cjs");
const intel = process.platform === "darwin" && process.arch === "x64";

async function runningPids(pids, { platform = process.platform, execute = execFile } = {}) {
  if (platform !== "darwin") return pids.filter(pid => {
    try { process.kill(pid, 0); return true; }
    catch (error) { if (error.code === "ESRCH") return false; throw error; }
  });
  let stdout;
  try {
    ({ stdout } = await execute("/bin/ps", ["-o", "pid=,stat=", "-p", pids.join(",")], { timeout: 3000 }));
  } catch (error) {
    if (error.code === 1 && !error.stdout?.trim() && !error.stderr?.trim()) return [];
    throw error;
  }
  // Darwin kill(pid, 0) succeeds for zombies; their execution has already ended.
  return stdout.split("\n").filter(line => line.trim()).map(line => {
    const match = line.match(/^\s*(\d+)\s+(\S+)\s*$/);
    if (!match) throw new Error(`Geçersiz süreç durumu: ${line}`);
    return { pid: Number(match[1]), state: match[2] };
  }).filter(entry => pids.includes(entry.pid) && !entry.state.startsWith("Z")).map(entry => entry.pid);
}

test("macOS PID kontrolü zombie süreci bitmiş sayar, kaybolan süreçleri ayırır ve ps hatasını gizlemez", async () => {
  expect(await runningPids([101, 102, 103, 104], { platform: "darwin", execute: async () => ({
    stdout: "101 Z\n102 Z+\n103 S\n104 T\n",
  }) })).toEqual([103, 104]);

  const gone = Object.assign(new Error("no processes"), { code: 1, stdout: "", stderr: "" });
  expect(await runningPids([101], { platform: "darwin", execute: async () => { throw gone; } })).toEqual([]);
  const failure = Object.assign(new Error("ps failed"), { code: 1, stdout: "", stderr: "permission denied" });
  await expect(runningPids([101], { platform: "darwin", execute: async () => { throw failure; } })).rejects.toBe(failure);
  await expect(runningPids([101], { platform: "darwin", execute: async () => ({ stdout: "invalid" }) }))
    .rejects.toThrow("Geçersiz süreç durumu");
});

test("CI çalıştırıcısı süreç grubunu korur, iptal alt süreçlerini temizler ve zaman sınırını uygular", async () => {
  {
    const cases = [
      { platform: "darwin", inherited: true, initialize: false, detached: false },
      { platform: "darwin", inherited: false, initialize: false, detached: true },
      { platform: "darwin", inherited: true, initialize: true, detached: false },
      { platform: "linux", inherited: true, initialize: false, detached: false },
      { platform: "linux", inherited: false, initialize: false, detached: true },
      { platform: "win32", inherited: true, initialize: false, detached: false },
      { platform: "win32", inherited: false, initialize: false, detached: false },
    ];
    await Promise.all(cases.map(async ({ platform, inherited, initialize, detached }) => {
      const script = `
        Object.defineProperty(process, 'platform', { value: ${JSON.stringify(platform)} });
        const { run, handleCancellation } = require(${JSON.stringify(join(__dirname, "ci-build.cjs"))});
        if (${initialize}) handleCancellation();
        const fakeSpawn = (_command, options) => ({
          pid: 4242,
          exitCode: 0,
          signalCode: null,
          stdout: new ReadableStream({
            start(controller) {
              controller.enqueue(new TextEncoder().encode(JSON.stringify({
                detached: options.detached,
                childGroup: options.env.POFIS_CI_PROCESS_GROUP ?? null,
              })));
              controller.close();
            },
          }),
          stderr: new ReadableStream({ start(controller) { controller.close(); } }),
          exited: Promise.resolve(0),
        });
        console.log('\\nRESULT:' + await run('fixture', [], undefined, process.env, { spawn: fakeSpawn }));
      `;
      const env = { ...process.env };
      if (inherited) env.POFIS_CI_PROCESS_GROUP = "1";
      else delete env.POFIS_CI_PROCESS_GROUP;
      const { stdout } = await execFile(process.execPath, ["-e", script], { env, windowsHide: true });
      const line = stdout.split(/\r?\n/).find(value => value.startsWith("RESULT:"));
      expect(line).toBeDefined();
      expect(JSON.parse(line.slice(7))).toEqual({ detached, childGroup: platform !== "win32" || inherited ? "1" : null });
    }));
  }
  {
    const directory = await mkdtemp(join(tmpdir(), "pofis-ci-timeout-"));
    const script = join(directory, "hang.cjs");
    const record = join(directory, "pids.json");
    let pids = [];
    const controller = new AbortController();
    let pending, failure;
    try {
      const nested = `const { spawn } = require('node:child_process');
        const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
        require('node:fs').writeFileSync(${JSON.stringify(record)}, JSON.stringify([process.ppid, process.pid, child.pid]));
        setInterval(() => {}, 1000);`;
      await writeFile(script, `const { run, handleCancellation } = require(${JSON.stringify(join(__dirname, "ci-build.cjs"))});
        handleCancellation();
        run(process.execPath, ['-e', ${JSON.stringify(nested)}]).catch(() => { process.exitCode = 1; });`);
      // Keep the fixture directory out of the subprocess working directory on Windows.
      pending = run(process.execPath, [script, record], undefined, process.env, { signal: controller.signal });
      pending.catch(() => {}); // Observe rejection even if fixture startup fails first.
      await until(async () => Bun.file(record).exists(), 5000);
      pids = JSON.parse(await readFile(record, "utf8"));
      expect(pids).toHaveLength(3);
      expect((await runningPids(pids)).sort((a, b) => a - b)).toEqual([...pids].sort((a, b) => a - b));
      const reason = new Error("kardeş hedef başarısız");
      controller.abort(reason);
      await expect(pending).rejects.toBe(reason);
      expect(await runningPids(pids)).toEqual([]);
    } catch (error) {
      failure = error;
      throw error;
    } finally {
      controller.abort();
      await pending?.catch(() => {});
      for (const pid of pids) { try { process.kill(pid, "SIGKILL"); } catch {} }
      try {
        await until(() => rm(directory, { recursive: true, force: true }).then(() => true, error => {
          if (!["EBUSY", "EPERM", "ENOTEMPTY"].includes(error.code)) throw error;
          return false;
        }), 5000, "CI testinin geçici klasörü temizlenemedi.");
      } catch (cleanup) {
        if (failure) throw new AggregateError([failure, cleanup], `${failure.message}\nTemizlik: ${cleanup.message}`);
        throw cleanup;
      }
    }
  }
  {
    await expect(run(process.execPath, ["-e", "setInterval(() => {}, 1000)"], undefined, undefined,
      { timeoutMs: 50 })).rejects.toThrow("tamamlanmadı");
  }
}, 40000);

test.skipIf(intel)("CI derlemesi pano kabulü için açık masaüstü izolasyonu ister", async () => {
  const calls = [];
  await expect(build(version, "unused-site", { summary: null, isolatedDesktop: false,
    execute: async (_command, args) => { calls.push(args); throw new Error("İzolasyon olmadan komut başlamamalı."); },
  })).rejects.toThrow("POFIS_ISOLATED_DESKTOP=1");
  expect(calls).toEqual([]);

  const stop = new Error("pano sınırında dur");
  await expect(build(version, "unused-site", { summary: null, isolatedDesktop: true,
    execute: async (_command, args) => {
      if (basename(args[0]) === "clipboard-smoke.cjs") {
        calls.push(args);
        throw stop;
      }
    },
  })).rejects.toBe(stop);
  expect(calls).toEqual([[join(__dirname, "clipboard-smoke.cjs"), "--isolated-desktop"]]);
});

test("gerçek CI build'i kontrol/Next hatasında durur, test paralelliğini ve kabulünü korur ve süre özetini yazar", async () => {
  {
    for (const failedStep of intel ? ["desktop:install"] : ["desktop:install", "tests", "clipboard-smoke.cjs", "build.cjs"]) {
      const commands = [];
      const failure = new Error(`${failedStep} başarısız`);
      await expect(build(version, "unused-site", {
        summary: null, isolatedDesktop: true,
        execute: async (_command, args) => {
          const step = args[0] === "run" ? args[1] : args[0] === "test" ? "tests" : basename(args[0]);
          commands.push(step);
          if (step === failedStep) throw failure;
          if (step === "package.cjs") throw new Error("Paketleme erken başladı.");
        },
      })).rejects.toBe(failure);
      if (failedStep !== "build.cjs" && failedStep !== "clipboard-smoke.cjs") {
        expect(commands).not.toContain("build.cjs");
      }
      expect(commands).not.toContain("package.cjs");
      expect(commands).toContain(failedStep);
    }
  }
  {
    expect(testParallelism(1)).toBe(1);
    expect(testParallelism(2)).toBe(2);
    expect(testParallelism(3)).toBe(3);
    expect(testParallelism(4)).toBe(4);
    expect(testParallelism(8)).toBe(4);
    if (!intel) {
      for (const [cpus, expectedArgs] of [
        [3, ["test", "--parallel=3", "./src", "./electron", "./scripts/electron"]],
        [1, ["test", "./src", "./electron", "./scripts/electron"]],
      ]) {
        for (const failTests of [false, true]) {
          const calls = [];
          const failure = new Error("testler başarısız");
          const stop = new Error("pano sınırında dur");
          let finishTests, testsStarted;
          const ready = new Promise(done => { testsStarted = done; });
          let settled = false;
          const pending = build(version, "unused-site", { summary: null, isolatedDesktop: true, cpus,
            execute: async (_command, args) => {
              calls.push(args);
              if (args[0] === "test") {
                expect(args).toEqual(expectedArgs);
                testsStarted();
                if (failTests) throw failure;
                return new Promise(done => { finishTests = done; });
              }
              if (basename(args[0]) === "clipboard-smoke.cjs") throw stop;
            },
          }).finally(() => { settled = true; });
          await ready;
          if (!failTests) {
            await Promise.resolve();
            expect(settled).toBe(false);
            expect(calls.some(args => /clipboard-smoke|package\.cjs/.test(args[0]))).toBe(false);
            expect(calls.some(args => basename(args[0]) === "build.cjs")).toBe(false);
            finishTests();
          }
          await expect(pending).rejects.toBe(failTests ? failure : stop);
          expect(calls.some(args => basename(args[0]) === "clipboard-smoke.cjs")).toBe(!failTests);
        }
      }
    }
  }
  {
    const directory = await mkdtemp(join(tmpdir(), "pofis-ci-timing-"));
    const summary = join(directory, "summary.md");
    const failure = new Error("özgün hata");
    const clock = spyOn(Date, "now").mockReturnValueOnce(1000).mockReturnValueOnce(58310)
      .mockReturnValueOnce(60000).mockReturnValueOnce(60500);
    try {
      expect(await timed("build", async () => "çıktı", summary)).toBe("çıktı");
      await expect(timed("kabul", async () => { throw failure; }, summary)).rejects.toBe(failure);
      expect(await readFile(summary, "utf8")).toBe("| build | başarılı | 57.31 |\n| kabul | başarısız | 0.50 |\n");
    } finally { clock.mockRestore(); await rm(directory, { recursive: true, force: true }); }
  }
  {
    if (!intel) {
      const calls = [];
      const failure = new Error("kurulum reddedildi");
      await expect(accept(version, "site", { summary: null, execute: async (_command, args) => {
        calls.push(args);
        throw failure;
      } })).rejects.toBe(failure);
      expect(calls).toEqual([process.platform === "win32"
        ? ["run", "test:desktop:distribution", "--site", "site"]
        : [join(__dirname, process.platform === "linux" ? "linux-distribution-test.cjs" : "macos-distribution-test.cjs"), "--site", "site"]]);
    }
  }
});

test.skipIf(process.platform !== "win32")("Windows testleri bitse de Next tamamlanmadan pano veya paketleme başlamaz", async () => {
  const calls = [];
  let finishNext;
  const next = new Promise(done => { finishNext = done; });
  const stop = new Error("pano sınırı");
  const pending = build(version, "unused-site", { summary: null, isolatedDesktop: true,
    execute: async (_command, args) => {
      calls.push(args);
      if (basename(args[0]) === "build.cjs") await next;
      if (basename(args[0]) === "clipboard-smoke.cjs") throw stop;
    },
  });
  await until(() => calls.some(args => basename(args[0]) === "build.cjs"));
  expect(calls.some(args => /clipboard-smoke|package\.cjs/.test(args[0]))).toBe(false);
  finishNext();
  await expect(pending).rejects.toBe(stop);
  expect(calls.some(args => basename(args[0]) === "package.cjs")).toBe(false);
});

test("macOS finishMacBuild iptal, ARM paket bekleme ve hata yayılımını korur", async () => {
  {
    const calls = [];
    let finishPackage;
    let finishPreparation;
    let finishNative;
    let nativeStarted;
    const nativeReady = new Promise(done => { nativeStarted = done; });
    let notifyCancellation;
    const cancelled = new Promise(done => { notifyCancellation = done; });
    let settled = false;
    const pending = finishMacBuild({ version, siteDirectory: "site", intelDirectory: "intel", reuseLinux: true, summary: null,
      execute: async (command, args, cwd, env, { signal } = {}) => {
        calls.push({ command, args, cwd, env });
        if (args.at(-1) === "package") return new Promise(done => { finishPackage = done; });
        if (args[0] === "install") {
          await new Promise(done => { finishPreparation = done; });
          throw new Error("Intel hazırlığı başarısız");
        }
        nativeStarted();
        signal?.addEventListener("abort", notifyCancellation, { once: true });
        return new Promise(done => { finishNative = done; });
      },
    }).finally(() => { settled = true; });
    await Promise.resolve();
    expect(calls).toHaveLength(2);
    expect(settled).toBe(false);
    expect(calls[0].args.at(-1)).toBe("package");
    expect(calls[0].env.RELEASE_TARGET).toBe("darwin-arm64");
    expect(calls[1].command).toBe(process.execPath);
    expect(calls[1].args).toEqual(["install", "--frozen-lockfile"]);
    expect(calls[1].cwd).toBe("intel");
    expect(calls[1].env).toMatchObject({ RELEASE_TARGET: "darwin-x64", SITE_DIRECTORY: "site-intel", npm_config_arch: "x64" });
    finishPackage();
    await nativeReady;
    expect(calls[2].args.at(-1)).toBe("accept");
    finishPreparation();
    await cancelled;
    expect(settled).toBe(false);
    finishNative();
    await expect(pending).rejects.toThrow("Intel hazırlığı başarısız");
    expect(calls.some(call => call.args.at(-1) === "build")).toBe(false);
  }
  {
    for (const failedStep of ["package", "build"]) {
      const calls = [];
      const failure = new Error(`${failedStep} başarısız`);
      let finishPackage, rejectPackage, finishAccept, startedIntel;
      const packageGate = new Promise((done, fail) => { finishPackage = done; rejectPackage = fail; });
      const intelStarted = new Promise(done => { startedIntel = done; });
      let settled = false;
      const pending = finishMacBuild({ version, siteDirectory: "site", intelDirectory: "intel", reuseLinux: true, summary: null,
        execute: async (command, args, _cwd, env) => {
          const step = args[0] === "install" ? "prepare" : args.at(-1);
          calls.push(step);
          if (step === "package") return packageGate;
          if (step === "accept") return new Promise(done => { finishAccept = done; });
          if (step === "build") {
            expect(command).toBe(process.execPath);
            expect(env.POFIS_SHARED_STANDALONE).toBe(join(__dirname, "../../.next/standalone"));
            startedIntel(); throw failure;
          }
        },
      }).finally(() => { settled = true; });
      expect(calls).toEqual(["package", "prepare"]);
      if (failedStep === "package") {
        rejectPackage(failure);
        await expect(pending).rejects.toThrow(failure.message);
        expect(calls).toEqual(["package", "prepare"]);
      } else {
        finishPackage();
        await intelStarted;
        expect(calls).toEqual(["package", "prepare", "accept", "build"]);
        expect(settled).toBe(false);
        finishAccept();
        await expect(pending).rejects.toThrow(failure.message);
      }
    }
  }
});

test("macOS kurtarılan hedefleri tekrarlamaz, paralel aktarır ve Linux hatasında kardeş üretimi iptal eder", async () => {
  {
    for (const [reuseNative, reuseIntel, expected] of [[true, false, ["install", "extract", "build"]], [false, true, ["package", "accept"]], [true, true, []]]) {
      const calls = [];
      await finishMacBuild({ version, siteDirectory: "site", intelDirectory: "intel", reuseLinux: true,
        reuseNative, reuseIntel, summary: null, execute: async (command, args, _cwd, env) => {
          calls.push(command === "/usr/bin/ditto" ? "extract" : args[0] === "install" ? "install" : args.at(-1));
          if (command === "/usr/bin/ditto") {
            expect(args).toEqual(["-x", "-k", join(__dirname, "../../dist/releases/macos/arm64", version, `Pofis-${version}-darwin-arm64.zip`),
              join(__dirname, "../../.next/recovered-arm64")]);
          }
          if (args.at(-1) === "build") expect(env.POFIS_SHARED_STANDALONE)
            .toBe(join(__dirname, "../../.next/recovered-arm64/Pofis.app/Contents/Resources/app/server"));
        },
      });
      expect(calls).toEqual(expected);
    }
    const failure = new Error("Kurtarılan ZIP açılamadı");
    let finishPreparation;
    let settled = false;
    const calls = [];
    const pending = finishMacBuild({ version, siteDirectory: "site", intelDirectory: "intel", reuseLinux: true,
      reuseNative: true, summary: null, execute: async (command, args) => {
        calls.push(args);
        if (args[0] === "install") return new Promise(done => { finishPreparation = done; });
        if (command === "/usr/bin/ditto") throw failure;
        throw new Error("Kurtarma hatasında paketleme başlamamalı.");
      },
    }).finally(() => { settled = true; });
    await Promise.resolve();
    expect(settled).toBe(false);
    finishPreparation();
    await expect(pending).rejects.toThrow(failure.message);
    expect(calls).toHaveLength(2);
  }
  {
    const calls = [];
    let release;
    const gate = new Promise(done => { release = done; });
    const pending = stageMacBuild({ version, siteDirectory: "site", intelDirectory: "intel", linuxDirectory: "linux", execute: async (command, args, cwd, env) => {
      calls.push({ command, args, cwd, target: env.RELEASE_TARGET, site: env.SITE_DIRECTORY });
      await gate;
    } });
    try {
      expect(calls.map(call => call.target)).toEqual(["darwin-arm64", "darwin-x64", "linux-x64"]);
      expect(calls.every(call => call.command === process.execPath && call.args.at(-1) === "stage")).toBe(true);
      expect(calls[1]).toMatchObject({ cwd: "intel", site: "site-intel" });
    } finally { release(); }
    await pending;
    calls.length = 0;
    await stageMacBuild({ version, siteDirectory: "site", intelDirectory: "intel", linuxDirectory: "linux", reuseNative: true,
      execute: async (_command, _args, _cwd, env) => { calls.push(env.RELEASE_TARGET); },
    });
    expect(calls).toEqual(["darwin-x64", "linux-x64"]);
  }
  {
    for (const reuseNative of [false, true]) {
      const calls = [];
      let finishIntel, intelStarted;
      const intelReady = new Promise(done => { intelStarted = done; });
      let notifyCancellation;
      const cancelled = new Promise(done => { notifyCancellation = done; });
      let settled = false;
      const pending = finishMacBuild({ version, siteDirectory: "site", intelDirectory: "intel", linuxDirectory: "linux",
        reuseNative, summary: null, execute: async (command, args, cwd, env, { signal } = {}) => {
          calls.push({ command, args, cwd, env });
          if (args.at(-1) === "build" && cwd === "linux") {
            expect(env).toMatchObject({ RELEASE_TARGET: "linux-x64", SITE_DIRECTORY: "site-linux",
              ELECTRON_INSTALL_PLATFORM: "linux", ELECTRON_INSTALL_ARCH: "x64" });
            throw new Error("Linux paketi geçersiz");
          }
          if (args.at(-1) === "build" && cwd === "intel") {
            signal?.addEventListener("abort", notifyCancellation, { once: true });
            intelStarted();
            return new Promise(done => { finishIntel = done; });
          }
        },
      }).finally(() => { settled = true; });
      await intelReady;
      await cancelled;
      expect(settled).toBe(false);
      expect(calls.filter(call => call.args[0] === "install").map(call => call.cwd)).toEqual(["intel", "linux"]);
      expect(calls.filter(call => call.command === "/usr/bin/ditto")).toHaveLength(reuseNative ? 1 : 0);
      expect(calls.filter(call => call.args.at(-1) === "package")).toHaveLength(reuseNative ? 0 : 1);
      finishIntel();
      await expect(pending).rejects.toThrow("Linux paketi geçersiz");
    }
    const calls = [];
    await finishMacBuild({ version, siteDirectory: "site", intelDirectory: "intel", linuxDirectory: "linux",
      reuseNative: true, reuseIntel: true, reuseLinux: true, summary: null,
      execute: async (...args) => { calls.push(args); },
    });
    await stageMacBuild({ version, siteDirectory: "site", intelDirectory: "intel", linuxDirectory: "linux",
      reuseNative: true, reuseIntel: true, reuseLinux: true,
      execute: async (...args) => { calls.push(args); },
    });
    expect(calls).toEqual([]);
  }
});

test("darwin-x64 ve linux-x64 ARM çıktısını yeniden derlemeden paketler; araçlar native Bun kullanır", async () => {
  await Promise.all(["darwin-x64", "linux-x64"].map(async targetId => {
    const linux = targetId === "linux-x64";
    const platform = linux ? "linux" : "darwin";
    const directory = await realpath(await mkdtemp(join(tmpdir(), "pofis-intel-ci-")));
    try {
      for (const path of ["scripts/electron", "electron", ...["old-a", "old-b"].map(name => `dist/${linux ? "linux" : "macos"}/Pofis-${targetId}-${name}`)]) {
        await mkdir(join(directory, path), { recursive: true });
      }
      await copyFile(join(__dirname, "ci-build.cjs"), join(directory, "scripts/electron/ci-build.cjs"));
      await copyFile(join(__dirname, "../../electron/release-manifest.cjs"), join(directory, "electron/release-manifest.cjs"));
      await writeFile(join(directory, "package.json"), JSON.stringify({ version }));
      await writeFile(join(directory, "electron/platform.cjs"), `module.exports.platformTarget = (platform, arch) => {
        if (platform !== '${platform}' || arch !== 'x64') throw Error('Intel target was not selected from native ARM host');
        return {
        id: '${targetId}', platform: '${platform}', arch: 'x64', outputDirectory: '${linux ? 'linux' : 'macos'}', releaseDirectory: '${linux ? 'linux/x64' : 'macos/x64'}', installer: '${linux ? 'install-linux.sh' : 'install-macos.sh'}',
        electronExecutable: 'Electron.app/Contents/MacOS/Electron', archiveExtension: '${linux ? 'tar.gz' : 'zip'}'
      }; };`);
      await writeFile(join(directory, "scripts/electron/prepare-site.cjs"), "module.exports.prepareSite = async () => {};");
      await execFile(process.execPath, ["-e", `
        Object.defineProperty(process, 'platform', { value: 'darwin' });
        Object.defineProperty(process, 'arch', { value: 'arm64' });
        const { build } = require('./scripts/electron/ci-build.cjs');
        const calls = [];
        await build(${JSON.stringify(version)}, 'site', { summary: null,
          execute: async (command, args) => {
            calls.push({ command, args });
            if (args[0].endsWith('package.cjs')) return require('node:path').resolve('new package');
          }
        });
        await Bun.write('calls.json', JSON.stringify(calls));
      `], { cwd: directory, env: { ...process.env, RELEASE_TARGET: targetId, POFIS_SHARED_STANDALONE: "arm-standalone" }, windowsHide: true });
      const calls = JSON.parse(await readFile(join(directory, "calls.json"), "utf8"));
      const scriptCall = name => calls.find(call => basename(call.args[0]) === name);
      expect(scriptCall("build.cjs")).toBeUndefined();
      expect(scriptCall("package.cjs")).toEqual({ command: process.execPath, args: [join(directory, "scripts/electron/package.cjs"), "x64", ...(linux ? ["linux"] : [])] });
      expect(scriptCall(linux ? "linux-static-check.cjs" : "macos-static-check.cjs").command).toBe(process.execPath);
      expect(scriptCall("release.cjs").command).toBe(process.execPath);
      expect(scriptCall("release.cjs").args[2]).toBe(join(directory, "new package"));
      expect(scriptCall(linux ? "linux-static-check.cjs" : "macos-static-check.cjs").args[1]).toBe(join(directory, "new package"));
      expect(scriptCall("release.cjs").args.slice(3)).toEqual(["-Arch", "x64", ...(linux ? ["-Platform", "linux"] : [])]);
      const archiveCall = calls.find(call => call.command === (linux ? "/usr/bin/tar" : "/usr/bin/unzip"));
      expect(archiveCall.args).toEqual([linux ? "-tzf" : "-tq", join(directory, "dist/releases", linux ? "linux/x64" : "macos/x64",
        version, `Pofis-${version}-${targetId}.${linux ? "tar.gz" : "zip"}`)]);
      expect(calls.some(call => call.args.some(arg => /clipboard|distribution|test:desktop:smoke/.test(arg)))).toBe(false);
    } finally { await rm(directory, { recursive: true, force: true }); }
  }));
});

test("yayınsız workflow ölçümü sürümü doğrulayıp paketleri üretir; yayın komutlarını atlar", async () => {
  const workflow = Bun.YAML.parse(await readFile(join(__dirname, "../../.github/workflows/desktop-release.yml"), "utf8"));
  expect(workflow.on.workflow_dispatch.inputs.publish).toMatchObject({ type: "boolean", default: true });
  const active = (expression, publish, os, reuse = {}, buildResult = "failure") => !expression || Function("inputs", "runner", "steps", "needs", "github", "always",
    `return (${expression.replace(/^\$\{\{\s*|\s*\}\}$/g, "")})`)(
    { publish }, { os }, Object.fromEntries(["recover", "recover_intel", "recover_linux"].map(id => [id, { outputs: { reuse: reuse[id] ? "true" : "false" } }])),
    { begin: { result: "success" }, build: { result: buildResult } }, { ref: "refs/heads/master" }, () => true);
  for (const os of ["Windows", "macOS"]) {
    const commands = [];
    for (const job of Object.values(workflow.jobs)) {
      if (!active(job.if, false, os)) continue;
      for (const step of job.steps) if (active(step.if, false, os) && step.run) commands.push(step.run);
    }
    expect(commands.some(command => /publish\.cjs (?:begin|recover|stage|prepare|publish|verify|cleanup)\b|macos-ci\.cjs stage/.test(command))).toBe(false);
    expect(commands.some(command => command.includes("publish.cjs check-site"))).toBe(true);
    expect(commands.some(command => command.includes("ci-build.cjs check"))).toBe(true);
    expect(commands.some(command => command.includes(os === "macOS" ? "macos-ci.cjs" : "ci-build.cjs build"))).toBe(true);
  }
  expect(workflow.jobs.build.strategy.matrix.include).toEqual([
    { target: "win32-x64", runner: "windows-2022" }, { target: "darwin-arm64", runner: "macos-15" },
  ]);
  for (const name of ["begin", "cleanup", "prepare", "validate_site", "publish"]) {
    expect(workflow.jobs[name]["runs-on"]).toBe("ubuntu-latest");
  }
  expect(workflow.jobs.build.env.POFIS_ISOLATED_DESKTOP).toBe("1");
  const steps = workflow.jobs.build.steps;
  const cache = steps.find(step => step.with?.path?.includes("pofis-downloads"));
  const nextCache = steps.find(step => step.with?.path === ".next/cache");
  for (const os of ["Windows", "macOS"]) {
    const recovered = { recover: true, recover_intel: true, recover_linux: true };
    expect(active(cache.if, true, os, recovered)).toBe(false);
    expect(active(nextCache.if, true, os, recovered)).toBe(false);
    expect(active(cache.if, true, os, {})).toBe(true);
    expect(active(nextCache.if, true, os, {})).toBe(true);
    if (os === "macOS") {
      recovered.recover_linux = false;
      expect(active(cache.if, true, os, recovered)).toBe(true);
      expect(active(nextCache.if, true, os, recovered)).toBe(false);
    }
  }
  for (const result of ["success", "failure", "cancelled"]) {
    expect(active(workflow.jobs.cleanup.if, true, "Windows", {}, result)).toBe(result !== "success");
  }
  for (const job of Object.values(workflow.jobs)) {
    expect(JSON.stringify(job.env || {})).not.toMatch(/\$\{\{[^}]*\b(?:runner|steps|job)\./);
  }
  const validation = workflow.jobs.validate_site;
  const siteCache = validation.steps.find(step => step.uses?.startsWith("actions/cache@"));
  expect(validation.steps.find(step => step.uses?.startsWith("actions/checkout@")).with.repository).toBe("mertcreates/pofis-landing");
  expect(siteCache.with.key).toContain("site/bun.lock");
  expect(validation.steps.find(step => step.run?.includes("bun install --frozen-lockfile")).env?.BUN_INSTALL_CACHE_DIR).toBe(siteCache.with.path);
  expect(validation.steps.find(step => step.uses?.startsWith("oven-sh/setup-bun@")).with["bun-version"]).toBe("1.4.3");
  expect(validation.steps.some(step => JSON.stringify(step).includes("secrets."))).toBe(false);
  expect(workflow.jobs.publish.needs).toContain("validate_site");
  expect(workflow.jobs.publish.steps.some(step => /bun (?:install|run build)/.test(step.run || ""))).toBe(false);
  expect(steps.some(step => step.with?.path?.includes("pofis-intel/.next/cache"))).toBe(false);
  const finish = steps.findIndex(step => step.run?.includes("macos-ci.cjs"));
  const macStages = steps.map((step, index) => ({ step, index }))
    .filter(({ step }) => step.run?.includes("macos-ci.cjs stage") && active(step.if, true, "macOS"));
  expect(macStages).toHaveLength(1);
  expect(macStages.every(({ index }) => index > finish)).toBe(true);
});
