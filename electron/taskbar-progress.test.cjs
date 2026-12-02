const { test, expect } = require("bun:test");
const { mkdtempSync, readFileSync, writeFileSync, rmSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const {
  TASKBAR_PROGRESS_MODES,
  computeTaskbarProgress,
  createTaskbarProgressPreference,
} = require("./taskbar-progress.cjs");

test("computeTaskbarProgress günlük ve haftalık ilerlemeyi anlık saate göre hesaplar, taşmada 1'e sabitler ve gün değişiminde temizler", () => {
  const base = Date.parse("2026-10-23T13:00:00+03:00");
  const snapshot = {
    date: "2026-10-23",
    snapshotAt: base,
    running: true,
    dailySeconds: 4 * 3600,
    dailyGoalSeconds: 8 * 3600,
    weeklySeconds: 36 * 3600,
    weeklyTargetSeconds: 40 * 3600,
  };

  expect(computeTaskbarProgress(snapshot, "off", base)).toBe(-1);
  expect(computeTaskbarProgress(null, "daily", base)).toBe(-1);
  expect(computeTaskbarProgress(snapshot, "daily", base)).toBe(0.5);
  expect(computeTaskbarProgress(snapshot, "weekly", base)).toBe(0.9);

  // 2 saat çalışma ilerleyince günlük %75, haftalık %95 olur.
  const twoHoursLater = base + 2 * 3600 * 1000;
  expect(computeTaskbarProgress(snapshot, "daily", twoHoursLater)).toBe(0.75);
  expect(computeTaskbarProgress(snapshot, "weekly", twoHoursLater)).toBe(0.95);

  // Hedef aşıldığında 1.0'da sabitlenir.
  const fiveHoursLater = base + 5 * 3600 * 1000;
  expect(computeTaskbarProgress(snapshot, "daily", fiveHoursLater)).toBe(1);
  expect(computeTaskbarProgress(snapshot, "weekly", fiveHoursLater)).toBe(1);

  // Kapalı gün veya hedef yoksa -1 döner.
  expect(computeTaskbarProgress({ ...snapshot, dailyGoalSeconds: null }, "daily", base)).toBe(-1);

  // Ertesi gün İstanbul takviminde tarih değişince temizlenir.
  expect(computeTaskbarProgress(snapshot, "daily", Date.parse("2026-10-24T00:05:00+03:00"))).toBe(-1);
});

test("taskbar progress tercihi varsayılan kapalıdır, kaydedilir ve bozuk dosyayı korur", () => {
  expect(TASKBAR_PROGRESS_MODES).toEqual(["off", "daily", "weekly"]);
  const folder = mkdtempSync(join(tmpdir(), "pofis-taskbar-progress-"));
  try {
    const file = join(folder, "taskbar-progress.json");
    const first = createTaskbarProgressPreference(file);
    expect(first.get()).toBe("off");
    first.set("weekly");
    expect(createTaskbarProgressPreference(file).get()).toBe("weekly");
    first.set("invalid-mode");
    expect(first.get()).toBe("weekly");

    const warn = console.warn;
    const warnings = [];
    console.warn = message => warnings.push(message);
    try {
      writeFileSync(file, "{bozuk");
      expect(createTaskbarProgressPreference(file).get()).toBe("off");
      expect(readFileSync(file, "utf8")).toBe("{bozuk");
      expect(warnings).toHaveLength(1);
    } finally {
      console.warn = warn;
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
