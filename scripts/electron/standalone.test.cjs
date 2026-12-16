const { test, expect } = require("bun:test");
const { mkdtemp, mkdir, writeFile, readFile, rm, symlink } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { assertPortableStandalone, ensureStandaloneExternals } = require("./standalone.cjs");

test("ortak standalone JS ve görselleri kabul eder; native uzantıları ve adsız binary'leri reddeder", async () => {
  const root = await mkdtemp(join(tmpdir(), "pofis-portable-"));
  try {
    await writeFile(join(root, "server.js"), "console.log('server')");
    await writeFile(join(root, "asset.png"), Buffer.from("89504e470d0a1a0a", "hex"));
    await assertPortableStandalone(root);
    for (const [name, bytes] of [["addon.node", "00"], ["library.dylib", "00"], ["hidden-macho", "cffaedfe"],
      ["hidden-fat", "cafebabe"], ["hidden-pe", "4d5a0000"], ["hidden-elf", "7f454c46"]]) {
      await writeFile(join(root, name), Buffer.from(bytes, "hex"));
      await expect(assertPortableStandalone(root)).rejects.toThrow(name);
      await rm(join(root, name));
    }
    const modules = join(root, "modules");
    await mkdir(modules);
    const target = await mkdtemp(join(tmpdir(), "pofis-native-link-"));
    try {
      await writeFile(join(target, "native.dll"), "fixture");
      await symlink(target, join(modules, "dependency"), process.platform === "win32" ? "junction" : "dir");
      await expect(assertPortableStandalone(root)).rejects.toThrow("native.dll");
    } finally { await rm(target, { recursive: true, force: true }); }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("standalone harici çalışma zamanı bağımlılıklarını izler, eksikleri kopyalar ve kaynak/tür haritalarını atlar", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "pofis-externals-"));
  const root = join(workspace, "repo");
  const standalone = join(workspace, "standalone");
  try {
    await mkdir(join(root, "node_modules/fixture-pkg"), { recursive: true });
    await mkdir(join(standalone, ".next/server/chunks"), { recursive: true });
    await mkdir(join(standalone, "node_modules/fixture-pkg"), { recursive: true });
    await writeFile(
      join(standalone, ".next/server/chunks/api.js"),
      'exports.m = a.x("fixture-pkg/runtime.js",()=>require("fixture-pkg/runtime.js")); exports.p = a.x("node:path",()=>require("node:path"));',
    );
    await writeFile(join(root, "node_modules/fixture-pkg/package.json"), JSON.stringify({ name: "fixture-pkg", version: "1.0.0" }));
    await writeFile(join(root, "node_modules/fixture-pkg/runtime.js"), "module.exports = require('./helper.js');\n");
    await writeFile(join(root, "node_modules/fixture-pkg/helper.js"), "module.exports = 'helper-ok';\n");
    await writeFile(join(root, "node_modules/fixture-pkg/helper.js.map"), "{}");
    await writeFile(join(root, "node_modules/fixture-pkg/helper.d.ts"), "export {};\n");
    await writeFile(join(standalone, "server.js"), "module.exports = {};\n");
    await writeFile(join(standalone, "node_modules/fixture-pkg/runtime.js"), "// keep existing runtime\n");

    const copied = await ensureStandaloneExternals(root, standalone);
    expect(copied).toContain("node_modules/fixture-pkg/helper.js");
    expect(copied).not.toContain("node_modules/fixture-pkg/runtime.js");
    expect(copied.some(file => file.endsWith(".map") || file.endsWith(".d.ts"))).toBe(false);
    expect(await readFile(join(standalone, "node_modules/fixture-pkg/helper.js"), "utf8")).toBe("module.exports = 'helper-ok';\n");
    expect(await readFile(join(standalone, "node_modules/fixture-pkg/runtime.js"), "utf8")).toBe("// keep existing runtime\n");
    await assertPortableStandalone(standalone);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});
