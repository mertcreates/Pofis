import { expect, test } from "bun:test";
import { ApiError } from "@/lib/api-client.js";
import {
  applyPublicHolidayCatalog,
  BUNDLED_PUBLIC_HOLIDAY_CATALOG,
  resetPublicHolidayCatalog,
} from "@/domain/rules/public-holidays";
import { clearOfficeRhythmCache, fetchOfficeRhythm, type OfficeRhythmProgress } from "./use-office-rhythm";
import { createDemoRhythmLoader } from "@/demo/rhythm";
import { demoData } from "@/demo/report";

test("TOO_MANY_RESULTS veren dilimi ikiye bölerek tüm 90 günlük aralığı toplar, ilerleme bildirir ve dönemleri ayrı önbellekler", async () => {
  clearOfficeRhythmCache();
  const seenRanges: string[] = [];
  const progressEvents: OfficeRhythmProgress[] = [];

  const data = await fetchOfficeRhythm({
    today: "2026-10-30",
    cacheKey: "user-1",
    signal: new AbortController().signal,
    onProgress: (progress) => progressEvents.push(progress),
    requestReport: async (from, to) => {
      seenRanges.push(`${from}..${to}`);
      // İlk 28 günlük dilim (2026-08-02..2026-08-29) 20 sayfa sınırına çarpsın; ikili bölünce iki parça da geçsin.
      if (from === "2026-08-02" && to === "2026-08-29") {
        throw new ApiError("Çok fazla kayıt", 400, "TOO_MANY_RESULTS", {});
      }
      const passages = from <= "2026-08-15" && to >= "2026-08-10"
        ? [
            { date: "2026-08-10", time: "08:30:00", direction: "in" as const },
            { date: "2026-08-10", time: "16:30:00", direction: "out" as const },
          ]
        : from <= "2026-10-19" && to >= "2026-10-21"
          ? [
              { date: "2026-10-19", time: "09:00:00", direction: "in" as const },
              { date: "2026-10-19", time: "17:00:00", direction: "out" as const },
              { date: "2026-10-20", time: "09:00:00", direction: "in" as const },
              { date: "2026-10-20", time: "17:00:00", direction: "out" as const },
              { date: "2026-10-21", time: "09:00:00", direction: "in" as const },
              { date: "2026-10-21", time: "17:00:00", direction: "out" as const },
            ]
          : [];
      return {
        person: { id: "self", name: "Mert", unit: "", title: "" },
        from,
        to,
        fetchedAt: "2026-10-30T10:00:00.000Z",
        passages,
      };
    },
  });

  expect(seenRanges).toEqual([
    "2026-08-02..2026-08-29",
    "2026-08-02..2026-08-15",
    "2026-08-16..2026-08-29",
    "2026-08-30..2026-09-26",
    "2026-09-27..2026-10-24",
    "2026-10-25..2026-10-30",
  ]);
  expect(data.chunkCount).toBe(5);
  expect(data.summary.recordedDays).toBe(4);
  expect(data.summary.firstRecordedDate).toBe("2026-08-10");
  expect(progressEvents.at(0)).toEqual({ completed: 0, total: 4 });
  expect(progressEvents.at(-1)).toEqual({ completed: 5, total: 5 });

  // Aynı dönem önbellekten gelir.
  let cachedCalls = 0;
  const cached = await fetchOfficeRhythm({
    today: "2026-10-30",
    cacheKey: "user-1",
    signal: new AbortController().signal,
    requestReport: async () => {
      cachedCalls++;
      throw new Error("should not fetch");
    },
  });
  expect(cachedCalls).toBe(0);
  expect(cached.summary.recordedDays).toBe(4);

  // Yıl özeti ayrı önbellek anahtarıyla 1 Ocak'tan itibaren çekilir.
  const yearRanges: string[] = [];
  const yearData = await fetchOfficeRhythm({
    today: "2026-10-30",
    period: { kind: "year", year: 2026 },
    cacheKey: "user-1",
    signal: new AbortController().signal,
    requestReport: async (from, to) => {
      yearRanges.push(`${from}..${to}`);
      return {
        person: { id: "self", name: "Mert", unit: "", title: "" },
        from,
        to,
        fetchedAt: "2026-10-30T10:00:00.000Z",
        passages: [],
      };
    },
  });
  expect(yearRanges[0]).toBe("2026-01-01..2026-01-28");
  expect(yearRanges.at(-1)).toEndWith("..2026-10-30");
  expect(yearData.period).toEqual({ kind: "year", year: 2026 });
  expect(yearData.summary.months).toHaveLength(10);
  clearOfficeRhythmCache();
});

test("demo ritim yükleyici yakalanan Demo haftalarını son 90 gün ve yıl özeti için birleştirir", async () => {
  clearOfficeRhythmCache();
  const demo = demoData();
  const loader = createDemoRhythmLoader(demo.reports, "2026-10-16");
  const recent = await fetchOfficeRhythm({
    today: "2026-10-16",
    cacheKey: "demo",
    signal: new AbortController().signal,
    loader,
  });
  const year = await fetchOfficeRhythm({
    today: "2026-10-16",
    period: { kind: "year", year: 2026 },
    cacheKey: "demo",
    signal: new AbortController().signal,
    loader,
  });

  expect(recent.chunkCount).toBe(1);
  expect(recent.summary.recordedDays).toBe(18);
  expect(recent.summary.earliestEntry).toEqual({
    date: "2026-10-13",
    clock: "05:52",
    seconds: 21171,
  });
  expect(year.summary.recordedDays).toBe(18);
  expect(year.summary.months).toHaveLength(10);
  expect(year.summary.busiestMonth).toMatchObject({
    month: "2026-10",
    recordedDays: 10,
  });
  clearOfficeRhythmCache();
});

test("tek atımlık refresh bayrağını yalnız ilk başarılı dilimde gönderir, iptal/tek-gün sınırında durur ve tatil sürümünde önbelleği yeniler", async () => {
  clearOfficeRhythmCache();

  // 1. bypassCache ilk dilim bölünse bile yalnız ilk başarılı dilime kadar forceRefresh=true taşır.
  const calls: Array<{ range: string; forceRefresh?: boolean }> = [];
  await fetchOfficeRhythm({
    today: "2026-10-30",
    cacheKey: "refresh-user",
    bypassCache: true,
    signal: new AbortController().signal,
    requestReport: async (from, to, _signal, forceRefresh) => {
      calls.push({ range: `${from}..${to}`, forceRefresh });
      if (from === "2026-08-02" && to === "2026-08-29") {
        throw new ApiError("Çok fazla kayıt", 400, "TOO_MANY_RESULTS", {});
      }
      return {
        person: { id: "self", name: "Mert", unit: "", title: "" },
        from,
        to,
        fetchedAt: "2026-10-30T10:00:00.000Z",
        passages: [],
      };
    },
  });
  expect(calls).toEqual([
    { range: "2026-08-02..2026-08-29", forceRefresh: true },
    { range: "2026-08-02..2026-08-15", forceRefresh: true },
    { range: "2026-08-16..2026-08-29", forceRefresh: false },
    { range: "2026-08-30..2026-09-26", forceRefresh: false },
    { range: "2026-09-27..2026-10-24", forceRefresh: false },
    { range: "2026-10-25..2026-10-30", forceRefresh: false },
  ]);

  let replayCalls = 0;
  await fetchOfficeRhythm({
    today: "2026-10-30",
    cacheKey: "refresh-user",
    signal: new AbortController().signal,
    requestReport: async () => {
      replayCalls++;
      return {
        person: { id: "self", name: "Mert", unit: "", title: "" },
        from: "2026-08-02",
        to: "2026-10-30",
        fetchedAt: "2026-10-30T10:00:00.000Z",
        passages: [],
      };
    },
  });
  expect(replayCalls).toBe(0);

  // 2. Dilimler arasında iptal geldiğinde sıradaki dilime geçilmez.
  const abortController = new AbortController();
  const abortedCalls: string[] = [];
  await expect(
    fetchOfficeRhythm({
      today: "2026-10-30",
      cacheKey: "abort-user",
      signal: abortController.signal,
      requestReport: async (from, to) => {
        abortedCalls.push(`${from}..${to}`);
        abortController.abort();
        return {
          person: { id: "self", name: "Mert", unit: "", title: "" },
          from,
          to,
          fetchedAt: "2026-10-30T10:00:00.000Z",
          passages: [],
        };
      },
    }),
  ).rejects.toThrow();
  expect(abortedCalls).toEqual(["2026-08-02..2026-08-29"]);

  // 3. Tek günlük dilimde TOO_MANY_RESULTS bölünemez ve hatayı fırlatır.
  await expect(
    fetchOfficeRhythm({
      today: "2026-10-30",
      period: { kind: "recent", days: 1 },
      cacheKey: "single-day-limit",
      signal: new AbortController().signal,
      requestReport: async () => {
        throw new ApiError("Tek gün sınırda", 400, "TOO_MANY_RESULTS", {});
      },
    }),
  ).rejects.toMatchObject({ code: "TOO_MANY_RESULTS" });

  // 4. Resmî tatil kataloğu güncellendiğinde istemci önbelleği sürüm anahtarıyla otomatik tazelenir.
  try {
    const mockReport = async (from: string, to: string) => ({
      person: { id: "self", name: "Mert", unit: "", title: "" },
      from,
      to,
      fetchedAt: "2026-01-10T10:00:00.000Z",
      passages: [],
    });
    const before = await fetchOfficeRhythm({
      today: "2026-01-10",
      cacheKey: "holiday-version-user",
      signal: new AbortController().signal,
      requestReport: mockReport,
    });
    expect(before.summary.uncoveredHolidayYears).toEqual([2025]);

    applyPublicHolidayCatalog({
      ...BUNDLED_PUBLIC_HOLIDAY_CATALOG,
      revision: BUNDLED_PUBLIC_HOLIDAY_CATALOG.revision + 1,
      years: [2025, ...BUNDLED_PUBLIC_HOLIDAY_CATALOG.years],
      holidays: [
        { date: "2025-10-29", name: "Cumhuriyet Bayramı", kind: "full" },
        ...BUNDLED_PUBLIC_HOLIDAY_CATALOG.holidays,
      ],
    });
    const after = await fetchOfficeRhythm({
      today: "2026-01-10",
      cacheKey: "holiday-version-user",
      signal: new AbortController().signal,
      requestReport: mockReport,
    });
    expect(after.summary.uncoveredHolidayYears).toEqual([]);
  } finally {
    resetPublicHolidayCatalog();
    clearOfficeRhythmCache();
  }
});
