import { expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

const { execFile } = require("../../scripts/electron/exec-file.cjs") as typeof import("../../scripts/electron/exec-file.cjs");

async function buildFixture(directory: string) {
  await mkdir(directory, { recursive: true });
  const build = await Bun.build({
    entrypoints: [resolve(import.meta.dir, "fixtures/demo-view-switch.tsx")],
    target: "browser",
    outdir: directory,
    naming: "fixture.[ext]",
    define: { "process.env.NODE_ENV": '"development"' },
  });
  expect(build.success, build.logs.toString()).toBe(true);
  const html = join(directory, "index.html");
  await writeFile(
    html,
    '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="fixture.css"><div id="root"></div><script src="fixture.js"></script>',
  );
  return html;
}

test("DemoDashboard görünüm geçişlerinde hook hatası vermez", async () => {
  const root = resolve(tmpdir());
  const directory = await mkdtemp(join(root, "pofis-demo-views-"));
  try {
    const html = await buildFixture(directory);
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const result = await execFile(
      require("electron"),
      [
        resolve(import.meta.dir, "../data/fixtures/pdks-lifecycle.cjs"),
        `--user-data-dir=${join(directory, "profile")}`,
        `--fixture=${html}`,
      ],
      { env, windowsHide: true, timeout: 30000 },
    );
    const line = result.stdout.split(/\r?\n/).find((value) => value.startsWith("RESULT:"));
    expect(line, result.stderr).toBeDefined();
    expect(JSON.parse(line!.slice(7))).toEqual({
      attendance: true,
      errors: true,
      notices: true,
      mini: true,
      returnedToAttendance: true,
      uncaughtErrors: [],
    });
  } finally {
    const child = relative(root, directory);
    if (!child || child.startsWith("..") || resolve(root, child) !== directory) {
      throw new Error("Invalid fixture directory");
    }
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}, 35000);
