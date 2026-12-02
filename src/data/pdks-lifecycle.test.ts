import { expect, test } from "bun:test";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
const { execFile } = require("../../scripts/electron/exec-file.cjs") as typeof import("../../scripts/electron/exec-file.cjs");

async function runFixture(name: string) {
  const directory = await mkdtemp(join(tmpdir(), "pofis-pdks-lifecycle-"));
  try {
    const build = await Bun.build({ entrypoints: [resolve(import.meta.dir, `fixtures/${name}.tsx`)],
      target: "browser", outdir: directory, naming: "fixture.[ext]", define: { "process.env.NODE_ENV": '"production"' } });
    expect(build.success, build.logs.toString()).toBe(true);
    const html = join(directory, "index.html");
    await writeFile(html, '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="fixture.css"><div id="root"></div><script src="fixture.js"></script>');
    const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
    const result = await execFile(require("electron"), [resolve(import.meta.dir, "fixtures/pdks-lifecycle.cjs"),
      `--user-data-dir=${join(directory, "profile")}`, `--fixture=${html}`], { env, windowsHide: true, timeout: 20000 });
    const line = result.stdout.split(/\r?\n/).find(value => value.startsWith("RESULT:"));
    expect(line, result.stderr).toBeDefined();
    return JSON.parse(line!.slice(7));
  } finally { await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
}

test("gerçek React/Electron yaşamı: rapor yarışı, tekrar açılış, oturum ve dinleyici temizliği", async () => {
  expect(await runFixture("pdks-lifecycle")).toEqual({ reportRace: true, olderPush: true, backgroundFailureRecovery: true,
    revalidateOnShow: true, weekChange: true, accountSwitch: true, lateExpiry: true, cleanup: true, redundantRefreshes: 0,
    hiddenPreload: true, sharedRequests: true, lateSession: true, connectDisconnect: true, recordFailureIsolated: true,
    mealSessionRecovery: true, notificationStatusRace: true });
}, 25000);

test("giriş ve çıkış sırasında hafta değişimi ve başarısız işlemler", async () => {
  expect(await runFixture("pdks-mutation-lifecycle")).toEqual({ connectWeek: true, disconnectWeek: true,
    failedConnect: true, failedDisconnect: true, mutationLock: true, sessionReportRace: true, sessionFirstReportRace: true });
}, 25000);
