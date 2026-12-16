import { expect, test } from "bun:test";
import { resolve } from "node:path";
const { execFile } = require("../../../scripts/electron/exec-file.cjs") as typeof import("../../../scripts/electron/exec-file.cjs");

// Each run gets a fresh module graph. The altered policy never touches repository files.
async function runPolicies(altered: boolean) {
  const { stdout } = await execFile(
    process.execPath,
    [resolve(import.meta.dir, "fixtures/policy-consumers.js"), ...(altered ? ["altered"] : [])],
    { cwd: resolve(import.meta.dir, "../../.."), env: process.env, timeout: 15000 },
  );
  return JSON.parse(stdout);
}

test("mevcut ve değiştirilmiş kural sınırları form, adaptör, doğrulama, demo ve oturum kararında birlikte uygulanır", async () => {
  const results = await Promise.all([false, true].map(async altered => ({
    altered,
    actual: await runPolicies(altered),
    expected: {
      consumers: {
        field: { min: altered ? "6" : "1", max: altered ? "20" : "120", value: altered ? "12" : "10" },
        presets: altered ? ["10 dk", "15 dk"] : ["5 dk", "10 dk", "15 dk", "30 dk"],
        acceptedLead: altered ? 20 : 120,
        rejectedLead: altered
          ? "Bildirim tercihlerini kontrol et. Hatırlatma süresi 6–20 dakika olmalı."
          : "Bildirim tercihlerini kontrol et. Hatırlatma süresi 1–120 dakika olmalı.",
        rejectedMinimum: altered
          ? "Bildirim tercihlerini kontrol et. Hatırlatma süresi 6–20 dakika olmalı."
          : "Bildirim tercihlerini kontrol et. Hatırlatma süresi 1–120 dakika olmalı.",
        acceptedPlan: altered ? 720 : 960,
        rejectedPlan: null,
        planError: altered ? "Günlük süre 0–12 saat arasında olmalı." : "Günlük süre 0–16 saat arasında olmalı.",
        acceptedRange: null,
        rangeError: altered ? "Bir sorguda en fazla 31 günlük aralık seç." : "Bir sorguda en fazla 93 günlük aralık seç.",
        mealDate: altered ? "2026-10-19" : "2026-10-20",
        firstWeek: altered ? "2025-12-28" : "2025-12-29",
      },
      adapters: {
        webPerson: altered ? "current" : "self",
        desktopPerson: altered ? "current" : "self",
        profilePerson: altered ? "current" : "self",
        demoPersons: [altered ? "current" : "self"],
        webTimeout: altered ? 25 : 10000,
        desktopTimeout: altered ? 25 : 10000,
        webAborted: altered,
        desktopAborted: altered,
        demo: {
          step: altered ? 30 : 15,
          nextAt: Date.parse(altered ? "2026-10-15T12:30:00Z" : "2026-10-15T05:15:00Z"),
          fifteenAccepted: !altered,
          disabledMaximum: altered ? 30 : 15,
          disabled: true,
        },
        telegram: {
          inputAccepted: altered ? ["123456"] : ["1234", "123456"],
          formAccepted: altered ? ["123456"] : ["1234", "123456"],
          discovered: altered ? ["123456"] : ["1234", "123456"],
        },
        desktopExpiry: altered ? [false, true, false, false] : [true, false, false, false],
      },
    },
  })));
  for (const { actual, expected } of results) expect(actual).toEqual(expected);
});
