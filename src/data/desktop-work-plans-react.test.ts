import { expect, test } from "bun:test";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { tmpdir } from "node:os";
const { execFile } = require("../../scripts/electron/exec-file.cjs") as typeof import("../../scripts/electron/exec-file.cjs");

async function buildFixture(directory: string, source: string, markup: string) {
  await mkdir(directory, { recursive: true });
  const build = await Bun.build({ entrypoints: [resolve(import.meta.dir, `fixtures/${source}`)],
    target: "browser", outdir: directory, naming: "fixture.[ext]", define: { "process.env.NODE_ENV": '"production"' } });
  expect(build.success, build.logs.toString()).toBe(true);
  const html = join(directory, "index.html");
  await writeFile(html, `<!doctype html><meta charset="utf-8">${markup}<script src="fixture.js"></script>`);
  return html;
}

test("Electron'da hesap değişimi, pencere eşitlemesi, kaydetme hatası ve ana/Mini okuma yenilemesi", async () => {
  const root = resolve(tmpdir());
  const directory = await mkdtemp(join(root, "pofis-plan-client-"));
  try {
    const htmls = await Promise.all([
      buildFixture(join(directory, "a"), "desktop-work-plans.tsx", '<div id="root"></div>'),
      buildFixture(join(directory, "b"), "desktop-work-plans-ui.tsx", '<div id="main"></div><div id="mini"></div>'),
    ]);
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const result = await execFile(require("electron"), [resolve(import.meta.dir, "fixtures/pdks-lifecycle.cjs"),
      `--user-data-dir=${join(directory, "profile")}`, ...htmls.map(html => `--fixture=${html}`)], { env, windowsHide: true, timeout: 30000 });
    const line = result.stdout.split(/\r?\n/).find(value => value.startsWith("RESULT:"));
    expect(line, result.stderr).toBeDefined();
    expect(JSON.parse(line!.slice(7))).toEqual([
      { accountSwitch: true, legacyIgnored: true, crossWindow: true,
        failedWrite: true, delayedRead: true, demoIsolated: true, retryRead: true, timeDraftSync: true, timeFailedWrite: true, independentDraft: true },
      { mainRetry: true, miniRetry: true },
    ]);
  } finally {
    const child = relative(root, directory);
    if (!child || child.startsWith("..") || resolve(root, child) !== directory)
      throw new Error("Invalid fixture directory");
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}, 35000);
