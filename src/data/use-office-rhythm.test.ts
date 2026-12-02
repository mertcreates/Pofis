import { expect, test } from "bun:test";
import { ApiError } from "@/lib/api-client.js";
import { clearOfficeRhythmCache, fetchOfficeRhythm } from "./use-office-rhythm";
import { createDemoRhythmLoader } from "@/demo/rhythm";
import { demoData } from "@/demo/report";

test("TOO_MANY_RESULTS hatasında 90 günden 60 ve 30 güne iner, sonucu oturumda önbellekler", async () => {
  clearOfficeRhythmCache();
  const seenRanges: string[] = [];
  const data = await fetchOfficeRhythm({
    today: "2026-10-30",
    cacheKey: "user-1",
    signal: new AbortController().signal,
    requestReport: async (from, to) => {
      seenRanges.push(`${from}..${to}`);
      if (seenRanges.length === 1) {
        throw new ApiError("Çok fazla kayıt", 400, "TOO_MANY_RESULTS", {});
      }
      return {
        person: { id: "self", name: "Mert", unit: "", title: "" },
        from,
        to,
        fetchedAt: "2026-10-30T10:00:00.000Z",
        passages: [
          { date: "2026-10-19", time: "09:00:00", direction: "in" },
          { date: "2026-10-19", time: "17:00:00", direction: "out" },
          { date: "2026-10-20", time: "09:00:00", direction: "in" },
          { date: "2026-10-20", time: "17:00:00", direction: "out" },
          { date: "2026-10-21", time: "09:00:00", direction: "in" },
          { date: "2026-10-21", time: "17:00:00", direction: "out" },
        ],
      };
    },
  });

  expect(seenRanges).toEqual([
    "2026-08-02..2026-10-30",
    "2026-09-01..2026-10-30",
  ]);
  expect(data.rangeDays).toBe(60);
  expect(data.reducedRange).toBe(true);
  expect(data.summary.recordedDays).toBe(3);

  // Önbellek varken ikinci çağrı sunucuya gitmez.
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
  expect(cached.rangeDays).toBe(60);
  clearOfficeRhythmCache();
});

test("demo ritim yükleyici yakalanan Demo haftalarını tek raporda birleştirir", async () => {
  clearOfficeRhythmCache();
  const demo = demoData();
  const loader = createDemoRhythmLoader(demo.reports, "2026-10-16");
  const data = await fetchOfficeRhythm({
    today: "2026-10-16",
    cacheKey: "demo",
    signal: new AbortController().signal,
    loader,
  });

  expect(data.reducedRange).toBe(false);
  expect(data.summary.recordedDays).toBeGreaterThanOrEqual(10);
  expect(data.summary.earliestEntry).not.toBeNull();
  clearOfficeRhythmCache();
});
