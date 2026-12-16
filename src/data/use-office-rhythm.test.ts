import { expect, test } from "bun:test";
import { ApiError } from "@/lib/api-client.js";
import {
  applyPublicHolidayCatalog,
  BUNDLED_PUBLIC_HOLIDAY_CATALOG,
  resetPublicHolidayCatalog,
} from "@/domain/rules/public-holidays";
import { OFFICE_RHYTHM_POLICY } from "@/domain/rules/office-rhythm";
import { OFFICE_RHYTHM_STORAGE_KEY, type OfficeRhythmStorage } from "./office-rhythm-cache";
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
    chunkDelayMs: 0,
    signal: new AbortController().signal,
    onProgress: (progress) => progressEvents.push(progress),
    requestReport: async (from, to) => {
      seenRanges.push(`${from}..${to}`);
      // İlk 60 günlük dilim (2026-08-02..2026-09-30) 20 sayfa sınırına çarpsın; ikili bölünce iki parça da geçsin.
      if (from === "2026-08-02" && to === "2026-09-30") {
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
    "2026-08-02..2026-09-30",
    "2026-08-02..2026-08-31",
    "2026-09-01..2026-09-30",
    "2026-10-01..2026-10-30",
  ]);
  expect(data.chunkCount).toBe(3);
  expect(data.summary.recordedDays).toBe(4);
  expect(data.summary.firstRecordedDate).toBe("2026-08-10");
  expect(progressEvents.at(0)).toEqual({ completed: 0, total: 2 });
  expect(progressEvents.at(-1)).toEqual({ completed: 3, total: 3 });

  // Aynı dönem önbellekten gelir.
  let cachedCalls = 0;
  const cached = await fetchOfficeRhythm({
    today: "2026-10-30",
    cacheKey: "user-1",
    chunkDelayMs: 0,
    signal: new AbortController().signal,
    requestReport: async () => {
      cachedCalls++;
      throw new Error("should not fetch");
    },
  });
  expect(cachedCalls).toBe(0);
  expect(cached.summary.recordedDays).toBe(4);

  // Yıl özeti ayrı önbellek anahtarıyla 1 Ocak'tan itibaren 60 günlük dilimlerle çekilir.
  const yearRanges: string[] = [];
  const yearData = await fetchOfficeRhythm({
    today: "2026-10-30",
    period: { kind: "year", year: 2026 },
    cacheKey: "user-1",
    chunkDelayMs: 0,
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
  expect(yearRanges).toHaveLength(6);
  expect(yearRanges[0]).toBe("2026-01-01..2026-03-01");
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
    chunkDelayMs: 0,
    signal: new AbortController().signal,
    requestReport: async (from, to, _signal, forceRefresh) => {
      calls.push({ range: `${from}..${to}`, forceRefresh });
      if (from === "2026-08-02" && to === "2026-09-30") {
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
    { range: "2026-08-02..2026-09-30", forceRefresh: true },
    { range: "2026-08-02..2026-08-31", forceRefresh: true },
    { range: "2026-09-01..2026-09-30", forceRefresh: false },
    { range: "2026-10-01..2026-10-30", forceRefresh: false },
  ]);

  let replayCalls = 0;
  await fetchOfficeRhythm({
    today: "2026-10-30",
    cacheKey: "refresh-user",
    chunkDelayMs: 0,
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
      chunkDelayMs: 0,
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
  expect(abortedCalls).toEqual(["2026-08-02..2026-09-30"]);

  // 3. Tek günlük dilimde TOO_MANY_RESULTS bölünemez ve hatayı fırlatır.
  await expect(
    fetchOfficeRhythm({
      today: "2026-10-30",
      period: { kind: "recent", days: 1 },
      cacheKey: "single-day-limit",
      chunkDelayMs: 0,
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
      chunkDelayMs: 0,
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
      chunkDelayMs: 0,
      signal: new AbortController().signal,
      requestReport: mockReport,
    });
    expect(after.summary.uncoveredHolidayYears).toEqual([]);
  } finally {
    resetPublicHolidayCatalog();
    clearOfficeRhythmCache();
  }
});

test("ardışık dilimler arasında varsayılan 400 ms bekleme uygular ve bekleme sırasında iptalle durur", async () => {
  clearOfficeRhythmCache();
  expect(OFFICE_RHYTHM_POLICY.chunkDelayMs).toBe(400);

  const events: string[] = [];
  await fetchOfficeRhythm({
    today: "2026-10-30",
    cacheKey: "pacing-user",
    signal: new AbortController().signal,
    sleep: async (ms) => {
      events.push(`sleep:${ms}`);
    },
    requestReport: async (from, to) => {
      events.push(`req:${from}..${to}`);
      if (from === "2026-08-02" && to === "2026-09-30") {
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

  expect(events).toEqual([
    "req:2026-08-02..2026-09-30",
    "sleep:400",
    "req:2026-08-02..2026-08-31",
    "sleep:400",
    "req:2026-09-01..2026-09-30",
    "sleep:400",
    "req:2026-10-01..2026-10-30",
  ]);

  // Gerçek zamanlayıcı beklemesi sırasında AbortController iptali ikinci dilime geçmeden reddeder.
  const abortDuringWait = new AbortController();
  const realWaitCalls: string[] = [];
  const abortedRun = fetchOfficeRhythm({
    today: "2026-10-30",
    cacheKey: "pacing-abort-user",
    chunkDelayMs: 500,
    signal: abortDuringWait.signal,
    requestReport: async (from, to) => {
      realWaitCalls.push(`${from}..${to}`);
      setTimeout(() => abortDuringWait.abort(), 20);
      return {
        person: { id: "self", name: "Mert", unit: "", title: "" },
        from,
        to,
        fetchedAt: "2026-10-30T10:00:00.000Z",
        passages: [],
      };
    },
  });
  await expect(abortedRun).rejects.toThrow();
  expect(realWaitCalls).toEqual(["2026-08-02..2026-09-30"]);
  clearOfficeRhythmCache();
});

function createMemoryStorage(): { store: Map<string, string>; storage: OfficeRhythmStorage } {
  const store = new Map<string, string>();
  return {
    store,
    storage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => {
        store.set(key, value);
      },
      removeItem: (key) => {
        store.delete(key);
      },
    },
  };
}

test("günlük özet önbelleği oturumlar arası geçişsiz yanıt verir, PII saklamaz ve yeni günde/tatil sürümünde/yenilemede tazelenir", async () => {
  clearOfficeRhythmCache();
  const { store, storage } = createMemoryStorage();
  let fetchCount = 0;

  const mockFetch = async (from: string, to: string) => {
    fetchCount += 1;
    return {
      person: { id: "self", name: "Mert", unit: "", title: "" },
      from,
      to,
      fetchedAt: "2026-10-30T10:00:00.000Z",
      passages:
        from <= "2026-10-19" && to >= "2026-10-21"
          ? [
              { date: "2026-10-19", time: "09:00:00", direction: "in" as const },
              { date: "2026-10-19", time: "17:00:00", direction: "out" as const },
              { date: "2026-10-20", time: "09:00:00", direction: "in" as const },
              { date: "2026-10-20", time: "17:00:00", direction: "out" as const },
              { date: "2026-10-21", time: "09:00:00", direction: "in" as const },
              { date: "2026-10-21", time: "17:00:00", direction: "out" as const },
            ]
          : [],
    };
  };

  // 1. İlk yükleme hem Son 90 gün hem 2026 özetini günlük belleğe yazar (PII/ham geçiş yok).
  const initialRecent = await fetchOfficeRhythm({
    today: "2026-10-30",
    cacheKey: "account-hash-1",
    chunkDelayMs: 0,
    storage,
    signal: new AbortController().signal,
    requestReport: mockFetch,
  });
  const initialYear = await fetchOfficeRhythm({
    today: "2026-10-30",
    period: { kind: "year", year: 2026 },
    cacheKey: "account-hash-1",
    chunkDelayMs: 0,
    storage,
    signal: new AbortController().signal,
    requestReport: mockFetch,
  });
  expect(fetchCount).toBeGreaterThan(0);

  const storageKey = `${OFFICE_RHYTHM_STORAGE_KEY}:account-hash-1`;
  const persistedJson = store.get(storageKey)!;
  expect(persistedJson).not.toContain("passages");
  expect(persistedJson).not.toContain("Mert");

  // 2. Bellek sıfırlansa da (yeni sekme/yeniden açılış) aynı gün 0 ağ isteği ve report: null ile döner.
  clearOfficeRhythmCache();
  fetchCount = 0;

  const reloadedRecent = await fetchOfficeRhythm({
    today: "2026-10-30",
    cacheKey: "account-hash-1",
    chunkDelayMs: 0,
    storage,
    signal: new AbortController().signal,
    requestReport: mockFetch,
  });
  const reloadedYear = await fetchOfficeRhythm({
    today: "2026-10-30",
    period: { kind: "year", year: 2026 },
    cacheKey: "account-hash-1",
    chunkDelayMs: 0,
    storage,
    signal: new AbortController().signal,
    requestReport: mockFetch,
  });
  expect(fetchCount).toBe(0);
  expect(reloadedRecent.report).toBeNull();
  expect(reloadedRecent.summary).toEqual(initialRecent.summary);
  expect(reloadedYear.report).toBeNull();
  expect(reloadedYear.summary).toEqual(initialYear.summary);

  // 3. Farklı hesap kendi önbelleğini kullanır; demo ve "default" kalıcı bellek yazmaz.
  await fetchOfficeRhythm({
    today: "2026-10-30",
    cacheKey: "account-hash-2",
    chunkDelayMs: 0,
    storage,
    signal: new AbortController().signal,
    requestReport: mockFetch,
  });
  expect(fetchCount).toBe(2);
  expect(store.has(`${OFFICE_RHYTHM_STORAGE_KEY}:account-hash-2`)).toBe(true);

  const countBeforeDemo = fetchCount;
  await fetchOfficeRhythm({
    today: "2026-10-30",
    cacheKey: "default",
    chunkDelayMs: 0,
    storage,
    signal: new AbortController().signal,
    requestReport: mockFetch,
  });
  expect(fetchCount).toBeGreaterThan(countBeforeDemo);
  expect(store.has(`${OFFICE_RHYTHM_STORAGE_KEY}:default`)).toBe(false);

  const demo = demoData();
  await fetchOfficeRhythm({
    today: "2026-10-16",
    cacheKey: "account-hash-1",
    storage,
    signal: new AbortController().signal,
    loader: createDemoRhythmLoader(demo.reports, "2026-10-16"),
  });
  expect(store.get(storageKey)).toBe(persistedJson);

  // 4. Ertesi gün eski gün girdisini budar ve yeni gün için yeniden çeker; Yenile de önbelleği atlar.
  clearOfficeRhythmCache();
  fetchCount = 0;
  await fetchOfficeRhythm({
    today: "2026-10-31",
    cacheKey: "account-hash-1",
    chunkDelayMs: 0,
    storage,
    signal: new AbortController().signal,
    requestReport: mockFetch,
  });
  expect(fetchCount).toBe(2);
  const nextDayBucket = JSON.parse(store.get(storageKey)!) as Record<string, { today: string }>;
  expect(nextDayBucket["year:2026"]).toBeUndefined();
  expect(nextDayBucket["recent:90"]?.today).toBe("2026-10-31");

  fetchCount = 0;
  await fetchOfficeRhythm({
    today: "2026-10-31",
    cacheKey: "account-hash-1",
    bypassCache: true,
    chunkDelayMs: 0,
    storage,
    signal: new AbortController().signal,
    requestReport: mockFetch,
  });
  expect(fetchCount).toBe(2);

  // 5. Bozuk JSON güvenli biçimde yoksayılır; tatil kataloğu değişimi eski günlük önbelleği geçersiz kılar.
  store.set(storageKey, "{broken-json");
  clearOfficeRhythmCache();
  fetchCount = 0;
  await fetchOfficeRhythm({
    today: "2026-10-31",
    cacheKey: "account-hash-1",
    chunkDelayMs: 0,
    storage,
    signal: new AbortController().signal,
    requestReport: mockFetch,
  });
  expect(fetchCount).toBe(2);

  try {
    clearOfficeRhythmCache();
    applyPublicHolidayCatalog({
      ...BUNDLED_PUBLIC_HOLIDAY_CATALOG,
      revision: BUNDLED_PUBLIC_HOLIDAY_CATALOG.revision + 1,
      holidays: [
        ...BUNDLED_PUBLIC_HOLIDAY_CATALOG.holidays.filter((h) => h.date !== "2026-10-28"),
        { date: "2026-10-28", name: "Cumhuriyet Bayramı Arifesi", kind: "full" },
      ],
    });
    fetchCount = 0;
    await fetchOfficeRhythm({
      today: "2026-10-31",
      cacheKey: "account-hash-1",
      chunkDelayMs: 0,
      storage,
      signal: new AbortController().signal,
      requestReport: mockFetch,
    });
    expect(fetchCount).toBe(2);
  } finally {
    resetPublicHolidayCatalog();
    clearOfficeRhythmCache();
  }
});
