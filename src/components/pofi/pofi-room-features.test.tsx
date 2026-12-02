import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import Room from "./room.js";
import { PofiMoments } from "./moments";
import { PofiRhythmView } from "./rhythm";
import type { OfficeRhythmSummary } from "@/domain/rules/office-rhythm";

test("Pofi odası 6 bölümü ve raftaki an sayısını sunar", () => {
  const html = load(renderToStaticMarkup(
    <Room
      onClose={() => {}}
      work={{ window: "Pencere", break: "Mola", company: "Arkadaşlık" }}
      momentsCount={3}
    >
      <div>Notlar</div>
    </Room>,
  ));

  const titles = html(".pofi-room-tile strong").map((_, el) => html(el).text()).get();
  expect(titles).toEqual([
    "Fotoğraf albümü",
    "Not defteri",
    "Personel kartı",
    "Pofi’nin mesaisi",
    "Yakalanan anlar",
    "Ofis ritmi",
  ]);
  const momentsTileDesc = html(".pofi-room-tile").eq(4).find("small").text();
  expect(momentsTileDesc).toBe("3 an birikti");
});

test("Yakalanan anlar boş durumda 90 gün tarama eylemini, dolu durumda kartları gösterir", () => {
  const emptyHtml = load(renderToStaticMarkup(
    <PofiMoments moments={[]} today="2026-10-30" onOpenRhythm={() => {}} />,
  ));
  expect(emptyHtml(".pofi-moments-empty h3").text()).toBe("Raf şimdilik boş.");
  expect(emptyHtml(".pofi-moments-empty p").text()).not.toContain("Puan yok");
  expect(emptyHtml(".pofi-moments-empty small")).toHaveLength(0);
  expect(emptyHtml(".pofi-moments-scan").text()).toContain("Son 90 günü tara");

  const populatedHtml = load(renderToStaticMarkup(
    <PofiMoments
      today="2026-10-30"
      moments={[
        { id: "earliest-entry", date: "2026-10-20", detail: "07:45", occurrences: ["2026-10-20:07:45"], sortValue: 27900 },
        { id: "exact-target-week", date: "2026-10-12", detail: "40 sa", occurrences: ["2026-10-12"] },
        { id: "clock-surprise", date: "2026-10-21", detail: "12:34", occurrences: ["2026-10-21:12:34", "2026-10-22:13:13"], sortValue: 3 },
      ]}
      onOpenRhythm={() => {}}
    />,
  ));

  expect(populatedHtml(".pofi-moment-card")).toHaveLength(3);
  expect(populatedHtml(".pofi-moment-detail").map((_, el) => populatedHtml(el).text()).get()).toEqual([
    "07:45",
    "40 sa",
    "12:34",
  ]);
  expect(populatedHtml(".pofi-moment-meta").eq(1).text()).toContain("12");
  expect(populatedHtml(".pofi-moment-meta").eq(2).text()).toContain("2 kez");
  expect(populatedHtml(".pofi-moments-footer span").text()).toBe("3 an rafta");
});

test("Ofis ritmi yükleme, hata, yetersiz gün ve tam profil görünümlerini doğru sunar", () => {
  const loadingHtml = load(renderToStaticMarkup(
    <PofiRhythmView state={{ kind: "loading" }} today="2026-10-30" />,
  ));
  expect(loadingHtml(".pofi-rhythm-skeleton")).toHaveLength(1);
  expect(loadingHtml(".pofi-rhythm-metric.is-skeleton")).toHaveLength(4);

  const errorHtml = load(renderToStaticMarkup(
    <PofiRhythmView state={{ kind: "error", message: "Rapor alınamadı." }} today="2026-10-30" onRetry={() => {}} />,
  ));
  expect(errorHtml(".inline-notice").text()).toContain("Rapor alınamadı.");
  expect(errorHtml(".pofi-rhythm-retry").text()).toContain("Yeniden dene");

  const baseSummary: OfficeRhythmSummary = {
    from: "2026-08-02",
    to: "2026-10-30",
    spanDays: 90,
    recordedDays: 2,
    weekdayRecordedDays: 2,
    weekendDays: 0,
    totalSeconds: 16 * 3600,
    averageDailySeconds: 8 * 3600,
    averageEntrySeconds: 9 * 3600,
    averageExitSeconds: 17 * 3600,
    earliestEntry: { date: "2026-10-20", clock: "08:50", seconds: 8 * 3600 + 50 * 60 },
    latestExit: { date: "2026-10-19", clock: "17:10", seconds: 17 * 3600 + 10 * 60 },
    weekdays: [0, 1, 2, 3, 4].map((dayIndex) => ({
      dayIndex: dayIndex as 0 | 1 | 2 | 3 | 4,
      count: dayIndex < 2 ? 1 : 0,
      averageDurationSeconds: dayIndex < 2 ? 8 * 3600 : null,
      averageEntrySeconds: dayIndex < 2 ? 9 * 3600 : null,
      averageExitSeconds: dayIndex < 2 ? 17 * 3600 : null,
    })),
    longestWeekday: null,
    earliestExitWeekday: null,
    clockSurpriseCount: 0,
    mirroredDayCount: 0,
    steadyDayCount: 2,
    observationKind: "insufficient",
  };

  const insufficientHtml = load(renderToStaticMarkup(
    <PofiRhythmView
      today="2026-10-30"
      state={{
        kind: "loaded",
        report: { person: { id: "self", name: "Mert", unit: "", title: "" }, from: "2026-08-02", to: "2026-10-30", fetchedAt: "2026-10-30T10:00:00.000Z", passages: [] },
        summary: baseSummary,
        rangeDays: 90,
        reducedRange: false,
      }}
    />,
  ));
  expect(insufficientHtml(".pofi-rhythm-insufficient h3").text()).toContain("birkaç gün daha lazım");

  const weekdays = ([0, 1, 2, 3, 4] as const).map((dayIndex) => ({
    dayIndex,
    count: 6,
    averageDurationSeconds: dayIndex === 1 ? 9 * 3600 : dayIndex === 4 ? 7.5 * 3600 : 8 * 3600,
    averageEntrySeconds: 8 * 3600 + 40 * 60,
    averageExitSeconds: dayIndex === 4 ? 16 * 3600 + 15 * 60 : 17 * 3600 + 20 * 60,
  }));
  const loadedHtml = load(renderToStaticMarkup(
    <PofiRhythmView
      today="2026-10-30"
      onRefresh={() => {}}
      state={{
        kind: "loaded",
        report: { person: { id: "self", name: "Mert", unit: "", title: "" }, from: "2026-09-01", to: "2026-10-30", fetchedAt: "2026-10-30T10:00:00.000Z", passages: [] },
        rangeDays: 60,
        reducedRange: true,
        summary: {
          ...baseSummary,
          from: "2026-09-01",
          recordedDays: 30,
          weekdayRecordedDays: 29,
          weekendDays: 1,
          totalSeconds: 240 * 3600,
          averageDailySeconds: 8 * 3600 + 15 * 60,
          averageEntrySeconds: 8 * 3600 + 40 * 60,
          averageExitSeconds: 17 * 3600 + 10 * 60,
          weekdays,
          longestWeekday: weekdays[1],
          earliestExitWeekday: weekdays[4],
          clockSurpriseCount: 4,
          mirroredDayCount: 1,
          steadyDayCount: 12,
          observationKind: "friday-early",
        },
      }}
    />,
  ));

  expect(loadedHtml(".pofi-rhythm-range small").text()).toContain("60 gün");
  expect(loadedHtml(".pofi-rhythm-pofi p").text()).toContain("Cuma 16:15 civarı");
  expect(loadedHtml(".pofi-rhythm-metric-value").map((_, el) => loadedHtml(el).text()).get()).toEqual([
    "08:40",
    "17:10",
    "8 sa 15 dk",
    "4",
  ]);
  expect(loadedHtml(".pofi-rhythm-weekday-row")).toHaveLength(5);
  expect(loadedHtml('.pofi-rhythm-weekday-row[data-longest="true"] .pofi-rhythm-weekday-name').text()).toBe("Sal");
  expect(loadedHtml(".pofi-rhythm-privacy").text()).toBe("Yalnızca cihazında hesaplanır.");

  const zeroSurprisesHtml = load(renderToStaticMarkup(
    <PofiRhythmView
      today="2026-10-30"
      state={{
        kind: "loaded",
        report: { person: { id: "self", name: "Mert", unit: "", title: "" }, from: "2026-09-01", to: "2026-10-30", fetchedAt: "2026-10-30T10:00:00.000Z", passages: [] },
        rangeDays: 90,
        reducedRange: false,
        summary: {
          ...baseSummary,
          recordedDays: 10,
          weekdayRecordedDays: 10,
          weekdays,
          clockSurpriseCount: 0,
          mirroredDayCount: 0,
          steadyDayCount: 0,
          observationKind: "steady",
        },
      }}
    />,
  ));
  expect(zeroSurprisesHtml(".pofi-rhythm-metric").eq(3).find(".pofi-rhythm-metric-sub")).toHaveLength(0);

  // Cuma hem en uzun gün hem friday-early gözlemi olduğunda kendiyle çelişmez.
  const fridayAlsoLongestHtml = load(renderToStaticMarkup(
    <PofiRhythmView
      today="2026-10-30"
      state={{
        kind: "loaded",
        report: { person: { id: "self", name: "Mert", unit: "", title: "" }, from: "2026-09-01", to: "2026-10-30", fetchedAt: "2026-10-30T10:00:00.000Z", passages: [] },
        rangeDays: 60,
        reducedRange: false,
        summary: {
          ...baseSummary,
          recordedDays: 30,
          weekdayRecordedDays: 29,
          weekdays,
          longestWeekday: weekdays[4],
          earliestExitWeekday: weekdays[4],
          observationKind: "friday-early",
        },
      }}
    />,
  ));
  expect(fridayAlsoLongestHtml(".pofi-rhythm-pofi p").text()).not.toContain("Cuma günü masada");
});
