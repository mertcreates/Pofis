const { test, expect } = require("bun:test");
const { execFile } = require("../scripts/electron/exec-file.cjs");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { isolateAcceptanceAnalytics } = require("./acceptance-network.cjs");

test("acceptance analytics isolation registers request blocker only when enabled", () => {
  let calls = 0;
  isolateAcceptanceAnalytics({}, false);
  isolateAcceptanceAnalytics({ webRequest: { onBeforeRequest() { calls++; } } }, false);
  expect(calls).toBe(0);

  let registeredFilter = null;
  let registeredListener = null;
  isolateAcceptanceAnalytics({
    webRequest: {
      onBeforeRequest(filter, listener) {
        registeredFilter = filter;
        registeredListener = listener;
      },
    },
  }, true);
  expect(registeredFilter).toEqual({
    urls: [
      "https://*.google-analytics.com/*",
      "https://*.googletagmanager.com/*",
      "https://analytics.google.com/*",
    ],
  });
  let decision = null;
  registeredListener({}, result => { decision = result; });
  expect(decision).toEqual({ cancel: true });
});

test("real Electron blocks acceptance analytics before network and keeps loopback available", async () => {
  const profile = await mkdtemp(join(tmpdir(), "pofis-network-test-"));
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  try {
    const { stdout } = await execFile(require("electron"), [
      join(__dirname, "fixtures/acceptance-network.cjs"), `--user-data-dir=${profile}`,
    ], { env, windowsHide: true, timeout: 20000 });
    expect(stdout).toContain("PASS: analytics blocked; loopback available");
  } finally {
    await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}, 25000);
