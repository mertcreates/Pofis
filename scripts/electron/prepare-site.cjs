const { createHash } = require("node:crypto");
const { createReadStream } = require("node:fs");
const { readFile, writeFile, mkdir, stat } = require("node:fs/promises");
const { resolve, join } = require("node:path");
const { platformTarget } = require("../../electron/platform.cjs");
const { validReleaseManifest, archiveName } = require("../../electron/release-manifest.cjs");
const { parseChangelog } = require("../../src/domain/changelog.ts");
const { unixInstaller } = require("./unix-installer.cjs");

function normalizeInstaller(text) {
  return text.replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
}

async function readChangelog(version) {
  const path = resolve(__dirname, "../../src/data/changelog.json");
  const changelog = JSON.parse(await readFile(path, "utf8"));
  if (!Array.isArray(changelog) || !changelog.length || changelog[0]?.version !== version) {
    throw new Error(`Sürüm geçmişinin ilk kaydı ${version} olmalı.`);
  }
  // The UI uses normalized entries; the public file must retain the source content.
  parseChangelog(changelog);
  return changelog;
}

async function prepareChangelog({ siteDirectory, version }) {
  const changelog = await readChangelog(version);
  const destination = join(resolve(siteDirectory), "public", "releases");
  await mkdir(destination, { recursive: true });
  await writeFile(join(destination, "changelog.json"), JSON.stringify(changelog, null, 2) + "\n");
  return changelog;
}

async function verifyPreparedChangelog({ siteDirectory, version }) {
  const expected = await readChangelog(version);
  const actual = JSON.parse(await readFile(join(resolve(siteDirectory), "public/releases/changelog.json"), "utf8"));
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error("Hazırlanan sürüm geçmişi kaynak katalogla eşleşmiyor.");
  }
}

async function verifySiteTarget(siteDirectory) {
  const site = resolve(siteDirectory);
  const packageJson = JSON.parse(await readFile(join(site, "package.json"), "utf8"));
  if (packageJson.name !== "pofis-landing") throw new Error("Hedef bağımsız pofis-landing projesi olmalı.");
  const repository = packageJson.repository?.url?.match(/^https:\/\/github\.com\/([\w-]+\/[\w.-]+)\.git$/)?.[1];
  if (!repository) throw new Error("Tanıtım sitesinin package.json dosyasında GitHub repository.url tanımlanmalı.");
  return repository;
}

async function verifyRelease({ siteDirectory, releaseDirectory }) {
  const repository = await verifySiteTarget(siteDirectory);
  const manifest = JSON.parse(await readFile(join(releaseDirectory, "latest.json"), "utf8"));
  if (!manifest || typeof manifest !== "object" || !manifest.platform || !manifest.arch)
    throw new Error("Dağıtım manifesti geçersiz.");
  const target = platformTarget(manifest.platform, manifest.arch);
  if (!validReleaseManifest(manifest, target)) {
    throw new Error("Dağıtım manifesti geçersiz.");
  }
  const name = archiveName(target, manifest.version);
  if (manifest.url !== `${manifest.version}/${name}`) throw new Error("Yerel paket adresi manifestle eşleşmiyor.");
  const archive = resolve(releaseDirectory, manifest.version, name);
  if ((await stat(archive)).size !== manifest.size) throw new Error("Paket boyutu manifestle eşleşmiyor.");
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(archive)) hash.update(chunk);
  if (hash.digest("hex") !== manifest.sha256) throw new Error("Paket SHA-256 değeri manifestle eşleşmiyor.");
  const publicManifest = {
    schemaVersion: 1, platform: target.platform, arch: target.arch, version: manifest.version,
    size: manifest.size, sha256: manifest.sha256,
    url: `https://github.com/${repository}/releases/download/v${manifest.version}/${name}`,
  };
  return { manifest: publicManifest, archive };
}

async function prepareSite({ siteDirectory, releaseDirectory, installerPath, verified }) {
  let manifest;
  let archive;
  if (verified) {
    const repository = await verifySiteTarget(siteDirectory);
    const verifiedManifest = verified.manifest;
    const target = platformTarget(verifiedManifest.platform, verifiedManifest.arch);
    if (!validReleaseManifest(verifiedManifest, target)) throw new Error("Dağıtım manifesti geçersiz.");
    archive = verified.archive;
    if ((await stat(archive)).size !== verifiedManifest.size) throw new Error("Paket boyutu manifestle eşleşmiyor.");
    const name = archiveName(target, verifiedManifest.version);
    manifest = {
      schemaVersion: 1, platform: target.platform, arch: target.arch, version: verifiedManifest.version,
      size: verifiedManifest.size, sha256: verifiedManifest.sha256,
      url: `https://github.com/${repository}/releases/download/v${verifiedManifest.version}/${name}`,
    };
  } else {
    ({ manifest, archive } = await verifyRelease({ siteDirectory, releaseDirectory }));
  }
  const target = platformTarget(manifest.platform, manifest.arch);
  const site = resolve(siteDirectory);
  // HTTP supplies charset=utf-8; omit the file BOM so irm | iex receives plain PowerShell.
  const installerName = target.platform === "win32" ? target.installer : "install.sh";
  const payload = normalizeInstaller(await readFile(installerPath || join(__dirname, target.installer), "utf8"));
  const installer = target.platform === "win32" ? payload : await unixInstaller({ [target.platform]: payload });
  const destination = join(site, "public", "releases", target.releaseDirectory);
  await mkdir(destination, { recursive: true });
  await writeFile(join(site, "public", installerName), installer);
  await writeFile(join(destination, "latest.json"), JSON.stringify(manifest, null, 2) + "\n");
  console.log(`Site dağıtım dosyaları hazır: ${destination}`);
  console.log(`Yüklenecek dosya: ${archive}`);
  console.log("Önce GitHub paketini yayımla; ardından site değişikliklerini yayımla.");
  return { manifest, archive };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 2 || args[0] !== "--site" || !args[1])) {
    console.error("Kullanım: bun scripts/electron/prepare-site.cjs [--site <pofis-landing-klasörü>]");
    process.exitCode = 1;
  } else {
    const root = resolve(__dirname, "../..");
    const target = platformTarget();
    (async () => {
      const { manifest } = await prepareSite({
        siteDirectory: args[1] || resolve(root, "../pofis-landing"),
        releaseDirectory: join(root, "dist", "releases", target.releaseDirectory),
        installerPath: join(__dirname, target.installer),
      });
      await prepareChangelog({ siteDirectory: args[1] || resolve(root, "../pofis-landing"), version: manifest.version });
    })().catch(error => { console.error(error.message); process.exitCode = 1; });
  }
}
module.exports = { prepareSite, prepareChangelog, readChangelog, verifyPreparedChangelog, verifyRelease, normalizeInstaller };
