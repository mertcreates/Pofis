const { createHash } = require("node:crypto");
const { createWriteStream } = require("node:fs");
const { readFile, writeFile, appendFile, mkdir, rm } = require("node:fs/promises");
const { join, resolve } = require("node:path");
const { platformTarget } = require("../../electron/platform.cjs");
const { validReleaseManifest, archiveName } = require("../../electron/release-manifest.cjs");
const { prepareSite, prepareChangelog, readChangelog, verifyPreparedChangelog, verifyRelease, normalizeInstaller } = require("./prepare-site.cjs");
const { checkVersion, run } = require("./ci-build.cjs");
const { assertSiteCommands, readSiteContent } = require("./install-command.cjs");
const { unixInstaller } = require("./unix-installer.cjs");
const { sourceCommit, changelogNotes, releaseBody } = require("./release-notes.cjs");

const REPOSITORY = "mertcreates/pofis-landing";
const TARGETS = ["win32-x64", "darwin-arm64", "darwin-x64", "linux-x64"];
const PUBLIC_FILES = ["public/install.ps1", "public/install.sh", "public/releases/windows/latest.json",
  "public/releases/macos/arm64/latest.json", "public/releases/macos/x64/latest.json", "public/releases/linux/x64/latest.json",
  "public/releases/changelog.json"];
const root = resolve(__dirname, "../..");
const delay = ms => new Promise(done => setTimeout(done, ms));

function assertRelease(release, version) {
  if (!release) throw new Error(`Pofis ${version} sürüm taslağı bulunamadı. Önce begin adımı tamamlanmalı.`);
  if (release.tag_name !== `v${version}` || !/^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA || "") ||
      sourceCommit(release) !== process.env.GITHUB_SHA) {
    throw new Error("Sürüm bu kaynak commit ile üretilmemiş. Yeni bir sürüm numarası kullan.");
  }
}

function targetFor(id) {
  if (!TARGETS.includes(id)) throw new Error("Geçersiz yayın hedefi.");
  const [platform, arch] = id.split("-");
  return platformTarget(platform, arch);
}

function assertManifest(manifest, version, id) {
  const target = targetFor(id);
  const url = `https://github.com/${REPOSITORY}/releases/download/v${version}/${archiveName(target, version)}`;
  if (!validReleaseManifest(manifest, target) || manifest.version !== version || manifest.url !== url) {
    throw new Error(`Geçersiz yayın manifesti: ${id}`);
  }
}

function assertPublicChanges(paths) {
  if (paths.some(path => !PUBLIC_FILES.includes(path))) throw new Error("Site yayınında üretilen public dosyalar dışında değişiklik oluştu.");
}

function assertNoDowngrade(current, next) {
  const a = current.split(".").map(Number);
  const b = next.split(".").map(Number);
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) throw new Error("Sitedeki sürüm daha yeni; eski sürüm etkinleştirilemez.");
    if (a[i] < b[i]) return;
  }
}

async function verifyDownload(response, manifest, save = async () => {}) {
  if (!response.ok || !response.body) throw new Error(`Paket indirilemedi (HTTP ${response.status}).`);
  const hash = createHash("sha256");
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > manifest.size) throw new Error("İndirilen paket beklenen boyutu aşıyor.");
    hash.update(chunk);
    await save(chunk);
  }
  if (size !== manifest.size || hash.digest("hex") !== manifest.sha256) throw new Error("İndirilen paket boyutu/SHA-256 değeri eşleşmiyor.");
}

async function api(path, { method = "GET", body, raw = false, upload } = {}) {
  if (!process.env.GH_TOKEN) throw new Error("Depo sırlarına POFIS_RELEASE_TOKEN ekle.");
  const url = upload || `https://api.github.com/repos/${REPOSITORY}${path ? `/${path}` : ""}`;
  if (upload && !upload.startsWith(`https://uploads.github.com/repos/${REPOSITORY}/releases/`)) throw new Error("Geçersiz dosya yükleme adresi.");
  const response = await fetch(url, { method, signal: AbortSignal.timeout(180000), headers: {
    Authorization: `Bearer ${process.env.GH_TOKEN}`, "X-GitHub-Api-Version": "2022-11-28",
    Accept: raw ? "application/octet-stream" : "application/vnd.github+json",
    ...(body ? { "Content-Type": upload ? "application/octet-stream" : "application/json" } : {}),
  }, body: body ? upload ? body : JSON.stringify(body) : undefined });
  if (!response.ok) throw new Error(`GitHub ${method} ${upload ? "asset" : path || REPOSITORY}: HTTP ${response.status}.`);
  return raw ? response : response.status === 204 ? null : response.json();
}

async function getRelease(version) {
  // The tag endpoint only returns published releases; native jobs need the draft too.
  for (let page = 1; ; page++) {
    const releases = await api(`releases?per_page=100&page=${page}`);
    const release = releases.find(item => item.tag_name === `v${version}`);
    if (release) return release;
    if (releases.length < 100) return null;
  }
}
async function beginRelease(version) {
  const changelog = await readChangelog(version);
  const release = await getRelease(version);
  if (release) {
    assertRelease(release, version);
    return;
  }
  if (!/^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA || "") ||
      await run("git", ["rev-parse", "HEAD"], root) !== process.env.GITHUB_SHA) {
    throw new Error("Sürümün kaynak commit'i checkout ile eşleşmiyor.");
  }
  const notes = changelogNotes(changelog[0]);
  await api("releases", { method: "POST", body: { tag_name: `v${version}`,
    target_commitish: "main", name: `Pofis ${version}`, body: releaseBody(version, notes), draft: true } });
}
function manifestName(id) { return `manifest-${id}.json`; }

async function cleanupDraft(version) {
  const release = await getRelease(version);
  if (!release || !release.draft) {
    console.log("Silinecek sürüm taslağı yok; yayımlanmış sürümler korunur.");
    return;
  }
  assertRelease(release, version);
  await api(`releases/${release.id}`, { method: "DELETE" });
  console.log(`Pofis ${version}: başarısız derlemenin sürüm taslağı ve paketleri silindi.`);
}
function assetNames(version, id) {
  return [archiveName(targetFor(id), version), installerAsset(id), manifestName(id)];
}
// Each native job owns its own assets; the two macOS jobs never race on install.sh.
function installerAsset(id) { return id === "win32-x64" ? "install.ps1" : `install-${id}.sh`; }
function installerFile(id) { return targetFor(id).installer; }
function releaseDirectory(id) { return join(root, "dist/releases", targetFor(id).releaseDirectory); }

async function readAsset(release, name, raw = false) {
  const asset = release.assets.find(item => item.name === name && item.state === "uploaded");
  if (!asset || !Number.isSafeInteger(asset.id)) throw new Error(`Sürüm dosyası eksik: ${name}`);
  const response = await api(`releases/assets/${asset.id}`, { raw: true });
  return raw ? response : response.json();
}

async function writeVerifiedDownload(response, manifest, archive) {
  const stream = createWriteStream(archive, { flags: "w" });
  let streamError = null;
  let closed = false;
  let resolveClosed;
  const onClose = new Promise(resolve => { resolveClosed = resolve; });
  const handleError = error => { streamError ||= error; };
  const handleClose = () => {
    closed = true;
    resolveClosed();
  };
  stream.on("error", handleError);
  stream.once("close", handleClose);
  const waitDrain = () => new Promise((resolve, reject) => {
    if (streamError) { reject(streamError); return; }
    if (closed) { reject(new Error("İndirme dosyası beklenmedik biçimde kapandı.")); return; }
    const cleanup = () => {
      stream.off("drain", onDrain);
      stream.off("error", onError);
      stream.off("close", onClosedEarly);
    };
    const onDrain = () => { cleanup(); resolve(); };
    const onError = error => { cleanup(); reject(error); };
    const onClosedEarly = () => {
      cleanup();
      reject(streamError || new Error("İndirme dosyası beklenmedik biçimde kapandı."));
    };
    stream.once("drain", onDrain);
    stream.once("error", onError);
    stream.once("close", onClosedEarly);
  });
  try {
    await verifyDownload(response, manifest, async chunk => {
      if (streamError) throw streamError;
      if (!stream.write(chunk)) await waitDrain();
    });
    if (streamError) throw streamError;
    await new Promise((resolve, reject) => {
      const cleanup = () => { stream.off("error", onEndError); };
      const onEndError = error => { cleanup(); reject(error); };
      stream.once("error", onEndError);
      stream.end(() => { cleanup(); resolve(); });
    });
    if (!closed) await onClose;
  } catch (error) {
    stream.destroy();
    if (!closed) await onClose;
    await rm(archive, { force: true });
    throw error;
  } finally {
    stream.off("error", handleError);
    stream.off("close", handleClose);
  }
}

async function recover(version, id, release, allowCleanup = true, { writeOutput = true, verified } = {}) {
  const names = assetNames(version, id);
  const present = names.filter(name => release.assets.some(asset => asset.name === name && asset.state === "uploaded"));
  if (present.length !== names.length) {
    if (!release.draft || !allowCleanup) throw new Error(`Sürüm paketi eksik: ${id}`);
    // These are only this platform's incomplete, generated draft assets, never published files.
    await Promise.all(
      release.assets.filter(asset => names.includes(asset.name))
        .map(asset => api(`releases/assets/${asset.id}`, { method: "DELETE" })),
    );
    if (writeOutput && process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, "reuse=false\n");
    return false;
  }
  const manifest = await readAsset(release, manifestName(id));
  assertManifest(manifest, version, id);
  const directory = releaseDirectory(id);
  await mkdir(join(directory, version), { recursive: true });
  const archive = join(directory, version, names[0]);
  const [archiveResponse, installerResponse] = await Promise.all([
    readAsset(release, names[0], true),
    readAsset(release, installerAsset(id), true),
  ]);
  const [, installerText] = await Promise.all([
    writeVerifiedDownload(archiveResponse, manifest, archive),
    installerResponse.text(),
  ]);
  const local = { ...manifest, url: `${version}/${names[0]}` };
  await writeFile(join(directory, "latest.json"), JSON.stringify(local, null, 2) + "\n");
  const installer = normalizeInstaller(installerText);
  const canonical = normalizeInstaller(await readFile(join(__dirname, installerFile(id)), "utf8"));
  if (installer !== canonical) throw new Error("Kurulum betiği kaynak commit ile eşleşmiyor.");
  await writeFile(join(directory, installerFile(id)), installer);
  if (verified) verified.set(id, { manifest, archive });
  if (writeOutput && process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, "reuse=true\n");
  console.log(`${id}: daha önce doğrulanmış paket indirildi; yeniden derleme gerekmiyor.`);
  return true;
}

async function assertSite(site, version) {
  const pkg = JSON.parse(await readFile(join(site, "package.json"), "utf8"));
  if (pkg.name !== "pofis-landing" || pkg.repository?.url !== `https://github.com/${REPOSITORY}.git`) throw new Error("Tanıtım sitesinin deposu eşleşmiyor.");
  assertSiteCommands(readSiteContent(await readFile(join(site, "src/content.ts"), "utf8")));
  if (!/^[a-f0-9]{40}$/.test(process.env.SITE_COMMIT || "") ||
      (await run("git", ["rev-parse", "HEAD"], site)) !== process.env.SITE_COMMIT ||
      (await run("git", ["remote", "get-url", "origin"], site)) !== `https://github.com/${REPOSITORY}.git`) {
    throw new Error("Site deposunun seçilen commit'i ve origin adresi doğrulanamadı.");
  }
  let raw;
  try {
    raw = await readFile(join(site, "public/releases/windows/latest.json"), "utf8");
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  const current = JSON.parse(raw);
  if (!/^\d+\.\d+\.\d+$/.test(current.version)) throw new Error("Sitedeki sürüm numarası geçersiz.");
  assertNoDowngrade(current.version, version);
}

async function changedFiles(site) {
  const tracked = await run("git", ["diff", "HEAD", "--name-only"], site);
  const untracked = await run("git", ["ls-files", "--others", "--exclude-standard"], site);
  const paths = [...new Set((tracked + "\n" + untracked).split(/\r?\n/).filter(Boolean))];
  assertPublicChanges(paths);
  return paths;
}

async function prepare(site, version, verified) {
  await assertSite(site, version);
  await changedFiles(site);
  for (const id of TARGETS) {
    const directory = releaseDirectory(id);
    const local = JSON.parse(await readFile(join(directory, "latest.json"), "utf8"));
    if (local.version !== version) throw new Error(`Sürüm eşleşmiyor: ${id}`);
    await prepareSite({ siteDirectory: site, releaseDirectory: directory,
      installerPath: join(directory, installerFile(id)), verified: verified?.get(id) });
  }
  await prepareChangelog({ siteDirectory: site, version });
  await changedFiles(site);
}

async function stage(version, id) {
  const release = await getRelease(version);
  assertRelease(release, version);
  if (!release.draft) throw new Error("Yayımlanmış sürüme dosya eklenemez.");
  const directory = releaseDirectory(id);
  const { manifest, archive } = await verifyRelease({ siteDirectory: process.env.SITE_DIRECTORY,
    releaseDirectory: directory });
  assertManifest(manifest, version, id);
  const manifestPath = join(directory, manifestName(id));
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  for (const [name, path] of [[assetNames(version, id)[0], archive],
    [installerAsset(id), join(directory, installerFile(id))],
    [manifestName(id), manifestPath]]) {
    const url = release.upload_url.replace(/\{.*$/, "") + "?name=" + encodeURIComponent(name);
    await api("asset", { method: "POST", upload: url, body: Bun.file(path) });
  }
  console.log(`${id}: test edilmiş paket sürüm taslağına aktarıldı.`);
}

async function publish(site, version) {
  await assertSite(site, version);
  await verifyPreparedChangelog({ siteDirectory: site, version });
  for (const [name, expected] of [["install.ps1", await readFile(join(__dirname, "install.ps1"), "utf8")],
    ["install.sh", await unixInstaller()]]) {
    if (normalizeInstaller(await readFile(join(site, "public", name), "utf8")) !== normalizeInstaller(expected)) {
      throw new Error(`Public kurulum betiği kaynak commit ile eşleşmiyor: ${name}`);
    }
  }
  const paths = await changedFiles(site);
  const release = await getRelease(version);
  assertRelease(release, version);
  const manifests = new Map(await Promise.all(TARGETS.map(async id => {
    const manifest = await readAsset(release, manifestName(id));
    assertManifest(manifest, version, id);
    const local = JSON.parse(await readFile(join(site, "public/releases", targetFor(id).releaseDirectory, "latest.json"), "utf8"));
    if (JSON.stringify(local) !== JSON.stringify(manifest)) throw new Error(`Site ve sürüm manifestleri farklı: ${id}`);
    return [id, manifest];
  })));
  if (release.draft) {
    await api(`releases/${release.id}`, { method: "PATCH", body: { draft: false, make_latest: "true" } });
  }
  // Verify anonymous delivery before changing the live manifest pointer.
  await Promise.all(TARGETS.map(async id => {
    const manifest = manifests.get(id);
    await verifyDownload(await fetch(manifest.url, { signal: AbortSignal.timeout(180000) }), manifest);
  }));
  if (!paths.length) { console.log("Site bu sürümde güncel"); return; }
  await run("git", ["add", "--", ...paths], site);
  await run("git", ["-c", "user.name=Mert Ercan", "-c", "user.email=me@mertercan.com", "commit", "-m", `Pofis ${version}`], site);
  const auth = Buffer.from(`x-access-token:${process.env.GH_TOKEN}`).toString("base64");
  await run("git", ["push", "origin", "HEAD:main"], site, { ...process.env,
    GIT_CONFIG_COUNT: "2", GIT_CONFIG_KEY_0: "credential.helper", GIT_CONFIG_VALUE_0: "",
    GIT_CONFIG_KEY_1: "http.https://github.com/.extraheader", GIT_CONFIG_VALUE_1: `AUTHORIZATION: basic ${auth}` });
}

async function verifyLiveOnce(site, version) {
  const checks = [
    ...TARGETS.map(async id => {
      const path = `releases/${targetFor(id).releaseDirectory.replaceAll("\\", "/")}/latest.json`;
      const [response, expected] = await Promise.all([
        fetch(`https://pofis.app/${path}`, { cache: "no-store", signal: AbortSignal.timeout(10000) }),
        readFile(join(site, "public", path), "utf8").then(JSON.parse),
      ]);
      if (!response.ok || !response.headers.get("content-type")?.includes("application/json") ||
          !response.headers.get("cache-control")?.includes("no-store")) throw new Error(`Canlı manifest/başlıklar hazır değil: ${id}`);
      const actual = await response.json();
      assertManifest(actual, version, id);
      if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Canlı manifest farklı: ${id}`);
    }),
    ...["install.ps1", "install.sh"].map(async name => {
      const [expected, installer] = await Promise.all([
        readFile(join(site, "public", name), "utf8").then(normalizeInstaller),
        fetch(`https://pofis.app/${name}`, { cache: "no-store", signal: AbortSignal.timeout(10000) }),
      ]);
      if (!installer.ok || !installer.headers.get("content-type")?.includes("text/plain") ||
          !installer.headers.get("cache-control")?.includes("no-store")) {
        throw new Error(`Kurulum betiği HTTP başlıkları hazır değil: ${name} (HTTP ${installer.status}, Content-Type: ${installer.headers.get("content-type")}, Cache-Control: ${installer.headers.get("cache-control")})`);
      }
      if (normalizeInstaller(await installer.text()) !== expected) {
        throw new Error(`Yayındaki kurulum betiğinin içeriği farklı: ${name}`);
      }
    }),
    (async () => {
      const [changelogResponse, expectedChangelog] = await Promise.all([
        fetch("https://pofis.app/releases/changelog.json", { cache: "no-store", signal: AbortSignal.timeout(10000) }),
        readChangelog(version),
      ]);
      if (!changelogResponse.ok || !changelogResponse.headers.get("content-type")?.includes("application/json") ||
          !changelogResponse.headers.get("cache-control")?.includes("no-store") ||
          changelogResponse.headers.get("x-content-type-options") !== "nosniff") {
        throw new Error("Canlı sürüm geçmişi veya başlıkları hazır değil.");
      }
      const changelog = await changelogResponse.json();
      if (JSON.stringify(changelog) !== JSON.stringify(expectedChangelog)) {
        throw new Error("Canlı sürüm geçmişi kaynak katalogla eşleşmiyor.");
      }
    })(),
    (async () => {
      const page = await fetch("https://pofis.app/", { signal: AbortSignal.timeout(10000) });
      if (!page.ok || !page.headers.get("content-type")?.includes("text/html")) throw new Error("Tanıtım sayfası henüz hazır değil.");
    })(),
  ];
  await Promise.all(checks);
}

async function verifyLive(site, version) {
  const until = Date.now() + 300000;
  let last = "Workers yayını bekleniyor.";
  let waitMs = 3000;
  while (Date.now() < until) {
    try {
      await verifyLiveOnce(site, version);
      console.log(`Pofis ${version}: canlı HTTPS dağıtımı doğrulandı.`);
      return;
    } catch (error) {
      last = error.message;
      console.log(`Workers yayını bekleniyor: ${last}`);
    }
    await delay(waitMs);
    waitMs = Math.min(10000, waitMs + 2000);
  }
  throw new Error(`Workers yayını 5 dakikada doğrulanamadı: ${last}`);
}

async function main() {
  if (process.env.GITHUB_ACTIONS !== "true" || process.env.GITHUB_EVENT_NAME !== "workflow_dispatch" || process.env.GITHUB_REF !== "refs/heads/master") {
    throw new Error("Yayın komutları yalnız master dalında elle başlatılan GitHub Actions akışında çalışır.");
  }
  const version = process.env.RELEASE_VERSION;
  await checkVersion(version);
  const action = process.argv[2];
  if (action === "cleanup") return cleanupDraft(version);
  if (!process.env.SITE_DIRECTORY) throw new Error("SITE_DIRECTORY gerekli.");
  const site = resolve(process.env.SITE_DIRECTORY);
  if (action === "check-site") return assertSite(site, version);
  if (action === "begin") {
    await assertSite(site, version);
    const repo = await api("");
    if (repo.private || repo.default_branch !== "main") throw new Error("Hedef herkese açık bir depo ve main dalı olmalı.");
    await beginRelease(version);
  } else if (action === "recover") {
    const release = await getRelease(version);
    assertRelease(release, version);
    await recover(version, process.env.RELEASE_TARGET, release);
  } else if (action === "stage") await stage(version, process.env.RELEASE_TARGET);
  else if (action === "prepare") {
    const release = await getRelease(version);
    assertRelease(release, version);
    const verified = new Map();
    await Promise.all(TARGETS.map(id => recover(version, id, release, false, { writeOutput: false, verified })));
    await prepare(site, version, verified);
  } else if (action === "publish") await publish(site, version);
  else if (action === "verify") await verifyLive(site, version);
  else throw new Error("Yayın adımı: check-site|begin|recover|stage|prepare|publish|verify|cleanup");
}

if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { assertManifest, assertPublicChanges, assertNoDowngrade, verifyDownload, writeVerifiedDownload, targetFor,
  readAsset, recover, releaseBody, assertRelease, cleanupDraft, verifyLiveOnce, beginRelease };
