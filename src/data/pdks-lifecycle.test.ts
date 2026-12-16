import { expect, test } from "bun:test";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
const { execFile } = require("../../scripts/electron/exec-file.cjs") as typeof import("../../scripts/electron/exec-file.cjs");

async function buildFixture(
  directory: string,
  entrypoint: string,
  markup: string,
  nodeEnv: "production" | "development" = "production",
) {
  await mkdir(directory, { recursive: true });
  const build = await Bun.build({
    entrypoints: [entrypoint],
    target: "browser",
    outdir: directory,
    naming: "fixture.[ext]",
    define: { "process.env.NODE_ENV": JSON.stringify(nodeEnv) },
  });
  expect(build.success, build.logs.toString()).toBe(true);
  const html = join(directory, "index.html");
  await writeFile(html, `<!doctype html><meta charset="utf-8">${markup}<script src="fixture.js"></script>`);
  return html;
}

test("gerçek React/Electron yaşamı, plan eşitlemesi, oturum sınırları ve demo görünüm geçişleri", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pofis-pdks-lifecycle-"));
  try {
    const htmls = await Promise.all([
      buildFixture(
        join(directory, "a"),
        resolve(import.meta.dir, "fixtures/pdks-lifecycle.tsx"),
        '<link rel="stylesheet" href="fixture.css"><div id="root"></div>',
      ),
      buildFixture(
        join(directory, "b"),
        resolve(import.meta.dir, "fixtures/pdks-mutation-lifecycle.tsx"),
        '<link rel="stylesheet" href="fixture.css"><div id="root"></div>',
      ),
      buildFixture(
        join(directory, "c"),
        resolve(import.meta.dir, "fixtures/desktop-work-plans.tsx"),
        '<div id="root"></div>',
      ),
      buildFixture(
        join(directory, "d"),
        resolve(import.meta.dir, "fixtures/desktop-work-plans-ui.tsx"),
        '<div id="main"></div><div id="mini"></div>',
      ),
      buildFixture(
        join(directory, "e"),
        resolve(import.meta.dir, "fixtures/pdks-plan-session.tsx"),
        '<div id="root"></div>',
      ),
      buildFixture(
        join(directory, "f"),
        resolve(import.meta.dir, "../demo/fixtures/demo-view-switch.tsx"),
        '<link rel="stylesheet" href="fixture.css"><div id="root"></div>',
        "development",
      ),
    ]);
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const result = await execFile(
      require("electron"),
      [
        resolve(import.meta.dir, "fixtures/pdks-lifecycle.cjs"),
        `--user-data-dir=${join(directory, "profile")}`,
        ...htmls.map(html => `--fixture=${html}`),
      ],
      { env, windowsHide: true, timeout: 60000 },
    );
    const line = result.stdout.split(/\r?\n/).find(value => value.startsWith("RESULT:"));
    expect(line, result.stderr).toBeDefined();
    expect(JSON.parse(line!.slice(7))).toEqual([
      { reportRace: true, olderPush: true, backgroundFailureRecovery: true,
        revalidateOnShow: true, weekChange: true, accountSwitch: true, lateExpiry: true, cleanup: true, redundantRefreshes: 0,
        hiddenPreload: true, sharedRequests: true, lateSession: true, connectDisconnect: true, recordFailureIsolated: true,
        mealSessionRecovery: true, notificationStatusRace: true },
      { connectWeek: true, disconnectWeek: true,
        failedConnect: true, failedDisconnect: true, mutationLock: true, sessionReportRace: true, sessionFirstReportRace: true },
      { accountSwitch: true, legacyIgnored: true, crossWindow: true,
        failedWrite: true, delayedRead: true, demoIsolated: true, retryRead: true, timeDraftSync: true, timeFailedWrite: true, independentDraft: true },
      { mainRetry: true, miniRetry: true },
      { switched: true, stalePushRejected: true, unboundPushRejected: true, mismatchedHttpRejected: true },
      { attendance: true, errors: true, notices: true, mini: true, returnedToAttendance: true, uncaughtErrors: [] },
    ]);
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}, 70000);
