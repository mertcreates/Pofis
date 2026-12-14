import { expect, test } from "bun:test";
import { OFFICE_RHYTHM_POLICY, officeRhythmRange, summarizeOfficeRhythm } from "./office-rhythm";

test("90 günlük ofis ritmi ortalamaları, Cuma erken çıkışı, hafta sonu ve gözlem türünü hesaplar", () => {
  const range = officeRhythmRange("2026-10-30");
  expect(range).toEqual({ from: "2026-08-02", to: "2026-10-30", days: OFFICE_RHYTHM_POLICY.preferredDays });

  const passages = [
    // Pzt: 08:40 - 17:40 (9 sa) · tek aralık + ayna/sürpriz yok
    { date: "2026-10-19", time: "08:40:00", direction: "in" as const },
    { date: "2026-10-19", time: "17:40:00", direction: "out" as const },
    // Sal: 08:20 - 17:30 (9 sa 10 dk) · ayna gün (12:21/21:12 olmasa da Sal en uzun gün olur)
    { date: "2026-10-20", time: "08:20:00", direction: "in" as const },
    { date: "2026-10-20", time: "12:00:00", direction: "out" as const },
    { date: "2026-10-20", time: "12:34:00", direction: "in" as const },
    { date: "2026-10-20", time: "17:30:00", direction: "out" as const },
    // Çar: 08:50 - 17:20
    { date: "2026-10-21", time: "08:50:00", direction: "in" as const },
    { date: "2026-10-21", time: "17:20:00", direction: "out" as const },
    // Cum: 08:45 - 16:45 (diğer günlerden > 30 dk erken çıkış -> friday-early)
    { date: "2026-10-23", time: "08:45:00", direction: "in" as const },
    { date: "2026-10-23", time: "16:45:00", direction: "out" as const },
    // Cmt: kısa uğrayış hafta içi ortalamalarını aşağı çekmemeli
    { date: "2026-10-24", time: "11:00:00", direction: "in" as const },
    { date: "2026-10-24", time: "12:00:00", direction: "out" as const },
  ];

  const summary = summarizeOfficeRhythm(passages, "2026-10-19", "2026-10-25", "2026-10-25");
  expect(summary.recordedDays).toBe(5);
  expect(summary.weekdayRecordedDays).toBe(4);
  expect(summary.weekendDays).toBe(1);
  expect(summary.earliestEntry).toEqual({
    date: "2026-10-20",
    clock: "08:20",
    seconds: 8 * 3600 + 20 * 60,
  });
  expect(summary.latestExit).toEqual({
    date: "2026-10-19",
    clock: "17:40",
    seconds: 17 * 3600 + 40 * 60,
  });
  expect(summary.longestWeekday?.dayIndex).toBe(1);
  expect(summary.earliestExitWeekday?.dayIndex).toBe(4);
  expect(summary.clockSurpriseCount).toBe(2);
  expect(summary.steadyDayCount).toBe(3);
  expect(summary.observationKind).toBe("friday-early");
});

test("yetersiz günde insufficient döner; erken giriş ve saat sürprizlerini ayırır", () => {
  const twoDays = summarizeOfficeRhythm([
    { date: "2026-10-19", time: "09:00:00", direction: "in" },
    { date: "2026-10-19", time: "17:00:00", direction: "out" },
    { date: "2026-10-20", time: "09:00:00", direction: "in" },
    { date: "2026-10-20", time: "17:00:00", direction: "out" },
  ], "2026-10-19", "2026-10-25", "2026-10-25");
  expect(twoDays.observationKind).toBe("insufficient");

  const earlyBird = summarizeOfficeRhythm([
    { date: "2026-10-19", time: "07:45:00", direction: "in" },
    { date: "2026-10-19", time: "15:45:00", direction: "out" },
    { date: "2026-10-20", time: "07:50:00", direction: "in" },
    { date: "2026-10-20", time: "15:50:00", direction: "out" },
    { date: "2026-10-21", time: "07:48:00", direction: "in" },
    { date: "2026-10-21", time: "15:48:00", direction: "out" },
  ], "2026-10-19", "2026-10-25", "2026-10-25");
  expect(earlyBird.observationKind).toBe("early-bird");

  const reversedSummary = summarizeOfficeRhythm([
    { date: "2026-10-21", time: "15:48:00", direction: "out" },
    { date: "2026-10-21", time: "07:48:00", direction: "in" },
    { date: "2026-10-19", time: "15:45:00", direction: "out" },
    { date: "2026-10-19", time: "07:45:00", direction: "in" },
    { date: "2026-10-20", time: "15:50:00", direction: "out" },
    { date: "2026-10-20", time: "07:50:00", direction: "in" },
  ], "2026-10-19", "2026-10-25", "2026-10-25");
  expect(reversedSummary).toEqual(earlyBird);
});
