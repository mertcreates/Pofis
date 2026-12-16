import { expect, test } from "bun:test";
import {
  availableRhythmYears,
  OFFICE_RHYTHM_POLICY,
  officeRhythmRange,
  officeYearRange,
  splitChunkInHalf,
  splitDateRange,
  summarizeOfficeRhythm,
} from "./office-rhythm";

test("90 günlük ofis ritmi ortalamaları, Cuma erken çıkışı, hafta sonu ve gözlem türünü hesaplar", () => {
  const range = officeRhythmRange("2026-10-30");
  expect(range).toEqual({ from: "2026-08-02", to: "2026-10-30", days: OFFICE_RHYTHM_POLICY.preferredDays });

  const passages = [
    // Pzt: 08:40 - 17:40 (9 sa) · tek aralık + ayna/sürpriz yok
    { date: "2026-10-19", time: "08:40:00", direction: "in" as const },
    { date: "2026-10-19", time: "17:40:00", direction: "out" as const },
    // Sal: 08:20 - 17:30 (9 sa 10 dk) · Sal en uzun gün olur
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

test("yetersiz günde insufficient döner; erken giriş ve sıralama bağımsızlığı korunur", () => {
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

test("devam eden bugün, yarım gün/kısa gün, tek günlük aykırı değer ve belirsiz geçmiş günler ortalamaları bozmaz", () => {
  const passages = [
    // Hafta 1 (Pzt, Sal, Çar, Cum; 2026-10-15 Perşembe bilerek yok -> Perşembe 1 örnek kalsın): normal 08:40 - 17:20
    ...[12, 13, 14, 16].flatMap((d) => [
      { date: `2026-10-${d}`, time: "08:40:00", direction: "in" as const },
      { date: `2026-10-${d}`, time: "17:20:00", direction: "out" as const },
    ]),
    // Hafta 2 (Pzt-Çar normal + Perşembe yalnızca 1 örnek 08:40 - 15:40 -> tek örnek aykırı değer olarak contrast/early çıkarmamalı)
    { date: "2026-10-19", time: "08:40:00", direction: "in" as const },
    { date: "2026-10-19", time: "17:20:00", direction: "out" as const },
    { date: "2026-10-20", time: "08:40:00", direction: "in" as const },
    { date: "2026-10-20", time: "17:20:00", direction: "out" as const },
    { date: "2026-10-21", time: "08:40:00", direction: "in" as const },
    { date: "2026-10-21", time: "17:20:00", direction: "out" as const },
    { date: "2026-10-22", time: "08:40:00", direction: "in" as const },
    { date: "2026-10-22", time: "15:40:00", direction: "out" as const },
    // Cum 2026-10-23: eksik çıkışlı geçmiş gün -> belirsiz (uncertainDayCount = 1, sürprize girmez)
    { date: "2026-10-23", time: "08:08:00", direction: "in" as const },
    // Hafta 3: 2026-10-26 Pzt, 2026-10-27 Sal normal; 2026-10-28 Çar Cumhuriyet Bayramı Arifesi (yarım gün!)
    { date: "2026-10-26", time: "08:40:00", direction: "in" as const },
    { date: "2026-10-26", time: "17:20:00", direction: "out" as const },
    { date: "2026-10-27", time: "08:40:00", direction: "in" as const },
    { date: "2026-10-27", time: "17:20:00", direction: "out" as const },
    { date: "2026-10-28", time: "08:40:00", direction: "in" as const },
    { date: "2026-10-28", time: "13:00:00", direction: "out" as const },
    // Tek kısa gün (< 4 sa): 2026-10-30 Cuma 09:00 - 11:30
    { date: "2026-10-30", time: "09:00:00", direction: "in" as const },
    { date: "2026-10-30", time: "11:30:00", direction: "out" as const },
    // Bugün (2026-11-02): açık giriş 05:30 ve öğle çıkışı 12:00 var; ortalamaya ve en erken girişe girmemeli!
    { date: "2026-11-02", time: "05:30:00", direction: "in" as const },
    { date: "2026-11-02", time: "12:00:00", direction: "out" as const },
    { date: "2026-11-02", time: "12:30:00", direction: "in" as const },
  ];

  const summary = summarizeOfficeRhythm(passages, "2026-10-12", "2026-11-08", "2026-11-02");
  // Bugün (2026-11-02) ve belirsiz 2026-10-23 dışlanır; 12 tamamlanmış gün sayılır (9 tam + 1 arife + 1 kısa + 1 Perşembe = 12).
  expect(summary.recordedDays).toBe(12);
  expect(summary.uncertainDayCount).toBe(1);
  expect(summary.arifeDayCount).toBe(1);
  expect(summary.shortWeekdayCount).toBe(2);
  // Bugünkü 05:30 en erken girişe girmez; tamamlanmış 08:40 kalır.
  expect(summary.earliestEntry).toEqual({
    date: "2026-10-12",
    clock: "08:40",
    seconds: 8 * 3600 + 40 * 60,
  });
  // Belirsiz 2026-10-23 içindeki 08:08 sürprize sayılmaz.
  expect(summary.clockSurpriseCount).toBe(0);
  // Cuma'nın kısa günü (2026-10-30) Cuma ortalamasını bozmaz (17:20 olarak korunur).
  expect(summary.weekdays[4].count).toBe(1);
  expect(summary.weekdays[4].averageExitSeconds).toBe(17 * 3600 + 20 * 60);
  // Tek örnekli Perşembe (count=1 < minWeekdaySamples=2) ve Cuma (count=1) eşiğe takıldığı için contrast/friday-early tetiklenmez.
  expect(summary.observationKind).toBe("steady");
});

test("yıl özeti aralığı, aralık parçalama, aylık akış, en uzun gün ve tatil/hafta sonu atlayan seri hesaplanır", () => {
  expect(officeYearRange(2026, "2026-12-16")).toEqual({
    from: "2026-01-01",
    to: "2026-12-16",
    year: 2026,
    isCurrentYear: true,
  });
  expect(officeYearRange(2025, "2026-12-16")).toEqual({
    from: "2025-01-01",
    to: "2025-12-31",
    year: 2025,
    isCurrentYear: false,
  });
  expect(officeYearRange(2027, "2026-12-16")).toBeNull();
  expect(availableRhythmYears("2026-12-16")).toEqual([2026]);
  expect(availableRhythmYears("2027-02-10")).toEqual([2027, 2026]);

  const chunks = splitDateRange("2026-01-01", "2026-03-05", 28);
  expect(chunks).toEqual([
    { from: "2026-01-01", to: "2026-01-28" },
    { from: "2026-01-29", to: "2026-02-25" },
    { from: "2026-02-26", to: "2026-03-05" },
  ]);
  expect(splitDateRange("2026-01-01", "2026-04-10")).toEqual([
    { from: "2026-01-01", to: "2026-03-01" },
    { from: "2026-03-02", to: "2026-04-10" },
  ]);
  expect(splitChunkInHalf(chunks[0])).toEqual([
    { from: "2026-01-01", to: "2026-01-14" },
    { from: "2026-01-15", to: "2026-01-28" },
  ]);
  expect(splitChunkInHalf({ from: "2026-01-01", to: "2026-01-01" })).toBeNull();

  // Seri testi: 2026-10-26..28 (Pzt, Sal, Çar arife) -> 29 Ekim Per tatil -> 30 Ekim Cum -> 31-01 Cmt-Paz -> 2 Kas Pzt = 5 iş günü kesintisiz!
  // Üstüne Ağustos'tan kısa 1 ay daha ekleyelim (busiestMonth Ekim çıksın).
  const passages = [
    { date: "2026-08-10", time: "09:00:00", direction: "in" as const },
    { date: "2026-08-10", time: "17:00:00", direction: "out" as const },
    { date: "2026-08-11", time: "09:00:00", direction: "in" as const },
    { date: "2026-08-11", time: "17:00:00", direction: "out" as const },
    { date: "2026-10-26", time: "08:30:00", direction: "in" as const },
    { date: "2026-10-26", time: "19:30:00", direction: "out" as const }, // 11 sa -> en uzun gün
    { date: "2026-10-27", time: "08:30:00", direction: "in" as const },
    { date: "2026-10-27", time: "16:30:00", direction: "out" as const },
    { date: "2026-10-28", time: "08:30:00", direction: "in" as const },
    { date: "2026-10-28", time: "13:00:00", direction: "out" as const },
    // 2026-10-29 Cumhuriyet Bayramı (tam gün resmî tatil) — kayıtsız olsa da seriyi kırmaz!
    { date: "2026-10-30", time: "08:30:00", direction: "in" as const },
    { date: "2026-10-30", time: "16:30:00", direction: "out" as const },
    // 2026-10-31..2026-11-01 Cmt-Paz seriyi kırmaz!
    { date: "2026-11-02", time: "08:30:00", direction: "in" as const },
    { date: "2026-11-02", time: "16:30:00", direction: "out" as const },
  ];

  const summary = summarizeOfficeRhythm(passages, "2026-01-01", "2026-12-16", "2026-12-16");
  expect(summary.months).toHaveLength(12);
  expect(summary.months[9]).toMatchObject({
    month: "2026-10",
    monthIndex: 9,
    recordedDays: 4,
  });
  expect(summary.busiestMonth?.month).toBe("2026-10");
  expect(summary.longestDay).toEqual({
    date: "2026-10-26",
    durationSeconds: 11 * 3600,
    firstEntry: "08:30",
    lastExit: "19:30",
  });
  expect(summary.longestStreak).toEqual({
    days: 5,
    from: "2026-10-26",
    to: "2026-11-02",
  });
  expect(summary.uncoveredHolidayYears).toEqual([]);
});

test("dakika eşitliğinde ilk tarihi, contrast/surprises gözlemini, 7 vs 8 gün eşiklerini, aylık hafta içi önceliğini ve kapsam dışı yılı korur", () => {
  // 1. Dakika eşitliğinde ilk tarih korunur; ilk kayıt 08:20:55 / 17:40:05 olsa bile 2026-10-20 08:20:05 / 17:40:55 üzerine yazılmaz.
  const tieSummary = summarizeOfficeRhythm(
    [
      { date: "2026-10-19", time: "08:20:55", direction: "in" },
      { date: "2026-10-19", time: "17:40:05", direction: "out" },
      { date: "2026-10-20", time: "08:20:05", direction: "in" },
      { date: "2026-10-20", time: "17:40:55", direction: "out" },
      { date: "2026-10-21", time: "09:00:00", direction: "in" },
      { date: "2026-10-21", time: "17:00:00", direction: "out" },
    ],
    "2026-10-19",
    "2026-10-25",
    "2026-10-25",
  );
  expect(tieSummary.earliestEntry?.date).toBe("2026-10-19");
  expect(tieSummary.latestExit?.date).toBe("2026-10-19");

  // 2. Cuma dışındaki contrast gözlemi.
  const contrastSummary = summarizeOfficeRhythm(
    [
      { date: "2026-10-19", time: "08:30:00", direction: "in" },
      { date: "2026-10-19", time: "18:30:00", direction: "out" },
      { date: "2026-10-20", time: "09:00:00", direction: "in" },
      { date: "2026-10-20", time: "17:00:00", direction: "out" },
      { date: "2026-10-21", time: "09:00:00", direction: "in" },
      { date: "2026-10-21", time: "17:30:00", direction: "out" },
    ],
    "2026-10-19",
    "2026-10-25",
    "2026-10-25",
  );
  expect(contrastSummary.observationKind).toBe("contrast");
  expect(contrastSummary.longestWeekday?.dayIndex).toBe(0);
  expect(contrastSummary.earliestExitWeekday?.dayIndex).toBe(1);

  // 3. Yalnız double/consecutive sürprizleri "surprises" tetiklemez; >= 5 ayırt edici sürpriz tetikler.
  const plainSurprises = summarizeOfficeRhythm(
    [
      { date: "2026-10-19", time: "08:40:00", direction: "in" },
      { date: "2026-10-19", time: "17:18:00", direction: "out" },
      { date: "2026-10-20", time: "08:40:00", direction: "in" },
      { date: "2026-10-20", time: "17:18:00", direction: "out" },
      { date: "2026-10-21", time: "08:40:00", direction: "in" },
      { date: "2026-10-21", time: "17:18:00", direction: "out" },
      { date: "2026-10-22", time: "08:40:00", direction: "in" },
      { date: "2026-10-22", time: "17:18:00", direction: "out" },
      { date: "2026-10-23", time: "08:40:00", direction: "in" },
      { date: "2026-10-23", time: "17:18:00", direction: "out" },
    ],
    "2026-10-19",
    "2026-10-25",
    "2026-10-25",
  );
  expect(plainSurprises.clockSurpriseCount).toBe(5);
  expect(plainSurprises.observationKind).toBe("steady");

  const distinctiveSurprises = summarizeOfficeRhythm(
    [
      { date: "2026-10-19", time: "09:09:00", direction: "in" },
      { date: "2026-10-19", time: "17:17:00", direction: "out" },
      { date: "2026-10-20", time: "09:09:00", direction: "in" },
      { date: "2026-10-20", time: "17:17:00", direction: "out" },
      { date: "2026-10-21", time: "09:09:00", direction: "in" },
      { date: "2026-10-21", time: "17:20:00", direction: "out" },
    ],
    "2026-10-19",
    "2026-10-25",
    "2026-10-25",
  );
  expect(distinctiveSurprises.observationKind).toBe("surprises");

  // 4. Tam hafta içi havuzu 7 -> 8 geçişinde minWeekdaySamples = 2 eşiği devreye girer.
  const sevenFullDays = [
    { date: "2026-10-12", time: "09:00:00", direction: "in" as const },
    { date: "2026-10-12", time: "17:00:00", direction: "out" as const },
    { date: "2026-10-13", time: "09:00:00", direction: "in" as const },
    { date: "2026-10-13", time: "17:00:00", direction: "out" as const },
    { date: "2026-10-14", time: "09:00:00", direction: "in" as const },
    { date: "2026-10-14", time: "17:00:00", direction: "out" as const },
    { date: "2026-10-15", time: "09:00:00", direction: "in" as const },
    { date: "2026-10-15", time: "19:00:00", direction: "out" as const }, // 10 sa · tek Perşembe örneği
    { date: "2026-10-19", time: "09:00:00", direction: "in" as const },
    { date: "2026-10-19", time: "17:00:00", direction: "out" as const },
    { date: "2026-10-20", time: "09:00:00", direction: "in" as const },
    { date: "2026-10-20", time: "17:00:00", direction: "out" as const },
    { date: "2026-10-21", time: "09:00:00", direction: "in" as const },
    { date: "2026-10-21", time: "17:00:00", direction: "out" as const },
  ];
  expect(
    summarizeOfficeRhythm(sevenFullDays, "2026-10-12", "2026-10-26", "2026-10-27").longestWeekday?.dayIndex,
  ).toBe(3);
  const eightFullDays = [
    ...sevenFullDays,
    { date: "2026-10-26", time: "09:00:00", direction: "in" as const },
    { date: "2026-10-26", time: "17:00:00", direction: "out" as const },
  ];
  expect(
    summarizeOfficeRhythm(eightFullDays, "2026-10-12", "2026-10-26", "2026-10-27").longestWeekday?.dayIndex,
  ).toBe(0);

  // 5. Aylık özet hafta sonu gününü yalnız kısa hafta içi varsa ortalamaya karıştırmaz.
  const monthFallback = summarizeOfficeRhythm(
    [
      { date: "2026-09-14", time: "09:00:00", direction: "in" }, // Pzt 2 sa (kısa)
      { date: "2026-09-14", time: "11:00:00", direction: "out" },
      { date: "2026-09-19", time: "10:00:00", direction: "in" }, // Cmt 6 sa
      { date: "2026-09-19", time: "16:00:00", direction: "out" },
      { date: "2026-10-03", time: "10:00:00", direction: "in" }, // Yalnız Cmt 5 sa
      { date: "2026-10-03", time: "15:00:00", direction: "out" },
    ],
    "2026-09-01",
    "2026-10-10",
    "2026-10-10",
  );
  expect(monthFallback.months[0]).toMatchObject({
    month: "2026-09",
    recordedDays: 2,
    totalSeconds: 8 * 3600,
    averageDailySeconds: 2 * 3600,
    averageEntrySeconds: 9 * 3600,
    averageExitSeconds: 11 * 3600,
  });
  expect(monthFallback.months[1]).toMatchObject({
    month: "2026-10",
    recordedDays: 1,
    averageDailySeconds: 5 * 3600,
  });

  // 6. Resmî tatil kataloğu kapsamı dışındaki yılda (2025) seri ve arife özeti baskılanır.
  const uncovered = summarizeOfficeRhythm(
    [
      { date: "2025-10-27", time: "09:00:00", direction: "in" },
      { date: "2025-10-27", time: "17:00:00", direction: "out" },
      { date: "2025-10-28", time: "09:00:00", direction: "in" },
      { date: "2025-10-28", time: "13:00:00", direction: "out" },
      { date: "2025-10-30", time: "09:00:00", direction: "in" },
      { date: "2025-10-30", time: "17:00:00", direction: "out" },
      { date: "2025-10-31", time: "09:00:00", direction: "in" },
      { date: "2025-10-31", time: "17:00:00", direction: "out" },
    ],
    "2025-10-20",
    "2025-11-05",
    "2026-01-10",
  );
  expect(uncovered.uncoveredHolidayYears).toEqual([2025]);
  expect(uncovered.longestStreak).toBeNull();
  expect(uncovered.arifeDayCount).toBe(0);
});
