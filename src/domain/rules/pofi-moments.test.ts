import { expect, test } from "bun:test";
import {
  discoverClockSurpriseMoment,
  discoverMomentsFromPassages,
  MAX_MOMENT_OCCURRENCES,
  mergePofiMoments,
  normalizePofiMoments,
  type PofiMomentRecord,
} from "./pofi-moments";

test("geçiş kayıtlarından en erken giriş, ayna gün, tam hafta, arife, hafta sonu ve tek nefes günleri çıkarır", () => {
  const target40h = 40 * 3600;
  const passages = [
    // 2026-10-12..18 tam 40 saat haftası (Pzt-Cum 8 sa/gün)
    { date: "2026-10-12", time: "08:30:00", direction: "in" as const },
    { date: "2026-10-12", time: "16:30:00", direction: "out" as const },
    { date: "2026-10-13", time: "08:30:00", direction: "in" as const },
    { date: "2026-10-13", time: "16:30:00", direction: "out" as const },
    { date: "2026-10-14", time: "08:30:00", direction: "in" as const },
    { date: "2026-10-14", time: "16:30:00", direction: "out" as const },
    { date: "2026-10-15", time: "08:30:00", direction: "in" as const },
    { date: "2026-10-15", time: "16:30:00", direction: "out" as const },
    { date: "2026-10-16", time: "08:30:00", direction: "in" as const },
    { date: "2026-10-16", time: "16:30:00", direction: "out" as const },
    // 2026-10-19..25: Pzt aralıksız gün + Sal en erken giriş + Çar 12:34 saat sürprizi ve ayna gün (12:21 / 21:12)
    { date: "2026-10-19", time: "08:30:00", direction: "in" as const },
    { date: "2026-10-19", time: "16:30:00", direction: "out" as const },
    { date: "2026-10-20", time: "07:48:00", direction: "in" as const },
    { date: "2026-10-20", time: "15:48:00", direction: "out" as const },
    { date: "2026-10-21", time: "12:21:00", direction: "in" as const },
    { date: "2026-10-21", time: "12:34:00", direction: "out" as const },
    { date: "2026-10-21", time: "13:13:00", direction: "in" as const },
    { date: "2026-10-21", time: "21:12:00", direction: "out" as const },
    { date: "2026-10-22", time: "09:00:00", direction: "in" as const },
    { date: "2026-10-22", time: "17:00:00", direction: "out" as const },
    { date: "2026-10-23", time: "09:00:00", direction: "in" as const },
    { date: "2026-10-23", time: "17:00:00", direction: "out" as const },
    // Cumartesi uğrayışı
    { date: "2026-10-24", time: "10:15:00", direction: "in" as const },
    { date: "2026-10-24", time: "11:15:00", direction: "out" as const },
    // 2026-10-28 Cumhuriyet Bayramı Arifesi (yarım gün)
    { date: "2026-10-28", time: "09:00:00", direction: "in" as const },
    { date: "2026-10-28", time: "13:30:00", direction: "out" as const },
    // Eksik çıkışlı belirsiz gün (en erken giriş olarak sayılmaz)
    { date: "2026-10-29", time: "06:00:00", direction: "in" as const },
  ];

  const moments = discoverMomentsFromPassages(passages, "2026-10-12", "2026-11-01", "2026-10-30", target40h);
  expect(moments.map(m => m.id)).toEqual([
    "earliest-entry",
    "mirrored-day",
    "exact-target-week",
    "clock-surprise",
    "arife-workday",
    "weekend-visit",
    "quiet-steady-day",
  ]);
  expect(moments.find(m => m.id === "earliest-entry")).toMatchObject({
    date: "2026-10-20",
    detail: "07:48",
  });
  expect(moments.find(m => m.id === "mirrored-day")).toMatchObject({
    date: "2026-10-21",
    detail: "12:21 – 21:12",
  });
  expect(moments.find(m => m.id === "exact-target-week")).toMatchObject({
    date: "2026-10-12",
    detail: "40 sa",
  });
  // 12:34 (sequence, öncelik 3) vs 13:13 (matching, öncelik 5) -> 12:34 öne çıkar ama 2 olay da sayılır.
  expect(moments.find(m => m.id === "clock-surprise")).toMatchObject({
    date: "2026-10-21",
    detail: "12:34",
    occurrences: ["2026-10-21:12:21", "2026-10-21:12:34", "2026-10-21:13:13", "2026-10-21:21:12"],
  });
  expect(moments.find(m => m.id === "arife-workday")).toMatchObject({
    date: "2026-10-28",
    detail: "Cumhuriyet Bayramı Arifesi",
  });
  expect(moments.find(m => m.id === "weekend-visit")).toMatchObject({
    date: "2026-10-24",
    detail: "10:15",
  });
  expect(moments.find(m => m.id === "quiet-steady-day")).toMatchObject({
    date: "2026-10-28",
    detail: "09:00 – 13:30",
  });
});

test("canlı saat sürprizi ve birleştirme idempotent kalır, daha erken giriş veya güçlü sürpriz öne geçer", () => {
  const live = discoverClockSurpriseMoment(Date.parse("2026-11-11T11:11:20+03:00"));
  expect(live).toMatchObject({
    id: "clock-surprise",
    date: "2026-11-11",
    detail: "11:11",
    occurrences: ["2026-11-11:11:11"],
    sortValue: 1,
  });

  const existing: PofiMomentRecord[] = [
    { id: "earliest-entry", date: "2026-10-01", detail: "08:15", occurrences: ["2026-10-01:08:15"], sortValue: 8 * 3600 + 15 * 60 },
    { id: "clock-surprise", date: "2026-10-02", detail: "09:10", occurrences: ["2026-10-02:09:10"], sortValue: 8 },
  ];
  const incoming: PofiMomentRecord[] = [
    { id: "earliest-entry", date: "2026-10-12", detail: "07:50", occurrences: ["2026-10-12:07:50"], sortValue: 7 * 3600 + 50 * 60 },
    live!,
  ];
  const merged = mergePofiMoments(existing, incoming);
  expect(merged).toEqual([
    { id: "earliest-entry", date: "2026-10-12", detail: "07:50", occurrences: ["2026-10-12:07:50"], sortValue: 7 * 3600 + 50 * 60 },
    { id: "clock-surprise", date: "2026-11-11", detail: "11:11", occurrences: ["2026-10-02:09:10", "2026-11-11:11:11"], sortValue: 1 },
  ]);
  expect(mergePofiMoments(merged, incoming)).toEqual(merged);

  const overflow = Array.from({ length: MAX_MOMENT_OCCURRENCES + 10 }, (_, idx) => `2026-10-${String((idx % 28) + 1).padStart(2, "0")}:${String(idx).padStart(2, "0")}`);
  const normalized = normalizePofiMoments([
    { id: "bad", date: "2026-10-01", detail: "x" },
    { id: "weekend-visit", date: "2026-10-03", detail: "10:00", occurrences: overflow },
  ]);
  expect(normalized).toHaveLength(1);
  expect(normalized[0].occurrences).toHaveLength(MAX_MOMENT_OCCURRENCES);

  // Hafta bazlı hedef çözücüsü tatil/arife haftalarını o haftanın gerçek hedefiyle değerlendirir.
  const arifeWeekPassages = [
    { date: "2026-10-26", time: "09:00:00", direction: "in" as const },
    { date: "2026-10-26", time: "17:00:00", direction: "out" as const },
    { date: "2026-10-27", time: "09:00:00", direction: "in" as const },
    { date: "2026-10-27", time: "17:00:00", direction: "out" as const },
    { date: "2026-10-28", time: "09:00:00", direction: "in" as const },
    { date: "2026-10-28", time: "13:00:00", direction: "out" as const },
    { date: "2026-10-30", time: "09:00:00", direction: "in" as const },
    { date: "2026-10-30", time: "17:00:00", direction: "out" as const },
  ];
  const holidayMoments = discoverMomentsFromPassages(
    arifeWeekPassages,
    "2026-10-26",
    "2026-11-01",
    "2026-11-05",
    (weekStartKey) => (weekStartKey === "2026-10-26" ? 28 * 3600 : 40 * 3600),
  );
  expect(holidayMoments.find(m => m.id === "exact-target-week")).toMatchObject({
    date: "2026-10-26",
    detail: "28 sa",
  });

  // Sırasız geçişler ve MAX_MOMENT_OCCURRENCES sınırı aşan saat sürprizleri en güncel 50 tekrarı korur.
  const manyPassages = Array.from({ length: 65 }, (_, idx) => {
    const month = idx < 30 ? "08" : idx < 60 ? "09" : "10";
    const day = String(((idx % 28) + 1)).padStart(2, "0");
    return [
      { date: `2026-${month}-${day}`, time: "10:10:00", direction: "in" as const },
      { date: `2026-${month}-${day}`, time: "18:19:00", direction: "out" as const },
    ];
  }).flat().reverse();
  const capped = discoverMomentsFromPassages(manyPassages, "2026-08-01", "2026-10-28", "2026-10-29");
  const surprises = capped.find(m => m.id === "clock-surprise");
  expect(surprises?.occurrences).toHaveLength(MAX_MOMENT_OCCURRENCES);
  expect(surprises?.occurrences.at(-1)).toBe("2026-10-09:18:19");
  expect(surprises?.occurrences).toEqual([...surprises!.occurrences].sort());
});
