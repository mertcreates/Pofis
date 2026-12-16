const { readdir, stat, open, realpath, readFile, access, mkdir, copyFile } = require("node:fs/promises");
const { builtinModules } = require("node:module");
const { join, relative, dirname } = require("node:path");

const nativeMagic = new Set([0xfeedface, 0xcefaedfe, 0xfeedfacf, 0xcffaedfe,
  0xcafebabe, 0xbebafeca, 0xcafebabf, 0xbfbafeca, 0x7f454c46]);

// The desktop server is shared by macOS and Linux targets. Follow Next's junctions too.
async function assertPortableStandalone(directory) {
  await readFile(join(directory, "server.js"));
  const visited = new Set();
  async function visit(folder) {
    const canonical = await realpath(folder);
    if (visited.has(canonical)) return;
    visited.add(canonical);
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const file = join(folder, entry.name);
      const info = entry.isSymbolicLink() ? await stat(file) : entry;
      if (info.isDirectory()) await visit(file);
      else if (info.isFile()) {
        let native = /\.(?:node|dll|dylib|so(?:\.\d+)*)$/i.test(entry.name);
        if (!native) {
          const handle = await open(file, "r");
          try {
            const header = Buffer.alloc(4);
            const { bytesRead } = await handle.read(header, 0, 4, 0);
            native = bytesRead >= 2 && header.subarray(0, 2).toString("ascii") === "MZ" ||
              bytesRead === 4 && nativeMagic.has(header.readUInt32BE(0));
          } finally { await handle.close(); }
        }
        if (native) throw new Error(`Ortak sunucu çıktısında native dosya var: ${relative(directory, file)}. Bu bağımlılığı hedef mimariye göre paketle.`);
      }
    }
  }
  await visit(directory);
}

const NODE_BUILTINS = new Set([
  ...builtinModules,
  ...builtinModules.map(name => `node:${name}`),
  ...builtinModules.filter(name => name.startsWith("node:")).map(name => name.slice(5)),
]);
const TURBO_RUNTIMES = [
  "next/dist/compiled/next-server/app-page-turbo.runtime.prod.js",
  "next/dist/compiled/next-server/app-route-turbo.runtime.prod.js",
];

async function collectJsFiles(directory) {
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  const files = [];
  for (const entry of entries) {
    const file = join(directory, entry.name);
    const info = entry.isSymbolicLink() ? await stat(file) : entry;
    if (info.isDirectory()) files.push(...await collectJsFiles(file));
    else if (info.isFile() && entry.name.endsWith(".js")) files.push(file);
  }
  return files;
}

/**
 * Ensures transitive JS dependencies of Turbopack external runtimes and server
 * chunks are present in Next's standalone output across Windows and POSIX hosts.
 */
async function ensureStandaloneExternals(root, standalone, { trace } = {}) {
  const jsFiles = await collectJsFiles(join(standalone, ".next", "server"));
  if (!jsFiles.length) return [];

  const chunkSpecs = new Set();
  for (const file of jsFiles) {
    const contents = await readFile(file, "utf8");
    for (const match of contents.matchAll(/\.x\(\s*["']([^"']+)["']\s*,/g)) {
      const specifier = match[1];
      if (!specifier.startsWith(".") && !NODE_BUILTINS.has(specifier)) {
        chunkSpecs.add(specifier);
      }
    }
  }

  const resolvedEntries = new Set();
  for (const specifier of chunkSpecs) {
    try {
      resolvedEntries.add(require.resolve(specifier, { paths: [root] }));
    } catch (error) {
      throw new Error(`Standalone sunucusundaki harici modül çözülemedi (${specifier}): ${error.message}`, { cause: error });
    }
  }
  for (const specifier of TURBO_RUNTIMES) {
    try {
      resolvedEntries.add(require.resolve(specifier, { paths: [root] }));
    } catch (error) {
      if (error.code !== "MODULE_NOT_FOUND") throw error;
    }
  }
  if (!resolvedEntries.size) return [];

  const nodeFileTrace = trace || require(require.resolve("next/dist/compiled/@vercel/nft", { paths: [root, __dirname] })).nodeFileTrace;
  const result = await nodeFileTrace([...resolvedEntries], {
    base: root,
    mixedModules: true,
    moduleSyncCatchall: true,
  });
  const candidates = new Set([...result.fileList, ...result.esmFileList]);
  const copied = [];
  for (const rawPath of candidates) {
    const rel = rawPath.replaceAll("\\", "/");
    if (!rel.startsWith("node_modules/") || rel.split("/").includes("..")) continue;
    if (rel.endsWith(".map") || rel.endsWith(".d.ts")) continue;
    if (/(?:^|\/)node_modules\/(?:sharp|@img)\//.test(rel)) continue;
    const destination = join(standalone, rel);
    const exists = await access(destination).then(() => true, error => {
      if (error.code !== "ENOENT") throw error;
      return false;
    });
    if (exists) continue;
    await mkdir(dirname(destination), { recursive: true });
    await copyFile(join(root, rel), destination);
    copied.push(rel);
  }
  copied.sort();
  return copied;
}

module.exports = { assertPortableStandalone, ensureStandaloneExternals };
