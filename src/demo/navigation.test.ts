import { expect, test } from "bun:test";
import {
  advanceDemoClock,
  demoClock,
  demoDays,
  previewDemoDay,
  previewDemoReport,
} from "./navigation";
import { demoData } from "./report";
import { presentReport } from "@/domain/report";
import { DEFAULT_WORK_PLAN } from "@/domain/rules/work-plan";
import { dateKey } from "@/domain/rules/calendar";
import { summarizeWeek } from "@/domain/rules/week";

test("demo clock advances counters, uses Istanbul day-end and keeps all five demo days isolated", () => {
  {
    const { now, reports } = demoData();
    const preview = previewDemoDay(reports[3], "2026-10-15", now, 120);
    const later = advanceDemoClock(preview.now, 5000);
    const day = presentReport(preview.report, DEFAULT_WORK_PLAN, later, false)
      .days.find((row) => row.date === "2026-10-15")!;
    expect(later).toBe(Date.parse("2026-10-15T13:38:51+03:00"));
    expect(day.recordedSeconds).toBe(17512);
    expect(day.liveSeconds).toBe(24717);
    expect(day.source.estimated).toBe(7205);
    expect(advanceDemoClock(preview.now, -5000)).toBe(preview.now);
    const dayEnd = Date.parse("2026-10-15T23:59:59+03:00");
    expect(advanceDemoClock(dayEnd - 1000, 5000)).toBe(dayEnd);
    expect(advanceDemoClock(dayEnd, 86_400_000)).toBe(dayEnd);
  }
  {
    const { now } = demoData();
    expect(demoClock("2026-10-16", now)).toBe(now);
    expect(demoClock("2026-10-14", now)).toBe(
      Date.parse("2026-10-14T23:59:59+03:00"),
    );
    expect(dateKey(demoClock("2026-10-14", now))).toBe("2026-10-14");
    expect(() => demoClock("2026-10-17", now)).toThrow();
    expect(() => demoClock("2026-09-31", now)).toThrow();
    const wednesday = Date.parse("2026-10-14T11:24:00+03:00");
    expect(demoDays("2026-10-12", wednesday)).toEqual([
      "2026-10-12",
      "2026-10-13",
      "2026-10-14",
    ]);
  }
  {
    const { now, reports } = demoData();
    const report = reports[3];
    const original = structuredClone(report);
    const dates = demoDays(report.from, now);
    expect(dates).toEqual([
      "2026-10-12",
      "2026-10-13",
      "2026-10-14",
      "2026-10-15",
      "2026-10-16",
    ]);
    const expected = [29011, 31341, 30197, 17512, null];
    for (const [i, date] of dates.entries()) {
      const preview = previewDemoReport(report, date);
      const { days } = presentReport(
        preview,
        DEFAULT_WORK_PLAN,
        demoClock(date, now),
        false,
      );
      expect(days[i].recordedSeconds).toBe(expected[i]);
      // 40 hours minus the four completed captured days = 9:58:59 on Friday.
      expect(days[i].source.dailyGoalSeconds).toBe(i === 4 ? 35939 : 28800);
      expect(days[i].liveSeconds).toBeNull();
      expect(
        days
          .filter((day) => day.date > date)
          .every((day) => day.records.length === 0),
      ).toBe(true);
      expect(preview.pofiNotes?.every((note) => note.date <= date)).toBe(true);
    }
    const monday = previewDemoReport(report, "2026-10-12");
    const { days } = presentReport(
      monday,
      DEFAULT_WORK_PLAN,
      demoClock("2026-10-12", now),
      false,
    );
    expect(summarizeWeek(days, "2026-10-12").recordedSeconds).toBe(29011);
    expect(report).toEqual(original);
    expect(() => previewDemoReport(report, "2026-10-09")).toThrow();
  }
});

test("prior demo weeks retain issues and demo extra time simulates open entries without mutating source", () => {
  {
    const { now, reports } = demoData();
    const report = reports[2];
    const missing = presentReport(
      previewDemoReport(report, "2026-10-09"),
      DEFAULT_WORK_PLAN,
      demoClock("2026-10-09", now),
      false,
    );
    expect(missing.days[4].records).toHaveLength(0);
    expect(missing.days[4].recordedSeconds).toBeNull();
    const overtime = presentReport(
      previewDemoReport(report, "2026-10-07"),
      DEFAULT_WORK_PLAN,
      demoClock("2026-10-07", now),
      false,
    );
    expect(overtime.days[2].recordedSeconds).toBe(33358);
    // Captured 13:11:57 / 13:11:58 / 13:29:27 entries are consecutive.
    expect(overtime.days[2].state).toBe("outside");
    expect(overtime.days[2].recordIssues.map(issue => issue.kind)).toEqual(["repeated-entry", "repeated-entry"]);
    expect(overtime.days[2].source.pofi.state).toBe("overworked");
    expect(previewDemoReport(report, "2026-10-07").pofiNotes?.map((note) => note.date))
      .toEqual(["2026-10-05", "2026-10-06", "2026-10-07"]);
  }
  {
    const { now, reports } = demoData();
    const report = reports[3];
    const original = structuredClone(report);
    const date = "2026-10-15";
    const regular = previewDemoDay(report, date, now);
    const simulated = previewDemoDay(report, date, now, 120);
    const day = presentReport(
      simulated.report,
      DEFAULT_WORK_PLAN,
      simulated.now,
      false,
    ).days.find((row) => row.date === date)!;

    expect(simulated.now).toBe(Date.parse("2026-10-15T13:38:46+03:00"));
    expect(simulated.maxExtraMinutes).toBeGreaterThanOrEqual(120);
    expect(simulated.report.passages).toHaveLength(
      regular.report.passages.length + 1,
    );
    expect(simulated.report.passages.at(-1)).toEqual({
      date,
      time: "11:38:46",
      direction: "in",
    });
    expect(day.state).toBe("ongoing");
    expect(day.recordedSeconds).toBe(17512);
    expect(day.liveSeconds).toBe(24712);
    expect(day.source.estimated).toBe(7200);
    expect(day.intervals.at(-1)).toEqual({
      entry: Date.parse("2026-10-15T11:38:46+03:00"),
      exit: null,
    });
    expect(regular.report).toEqual({
      ...report,
      passages: report.passages.filter((event) => event.date <= date),
      pofiNotes: report.pofiNotes?.filter((note) => note.date <= date),
    });
    expect(report).toEqual(original);
  }
});

test("demo extra time follows last reliable entry, rejects unreadable records and caps at day-end", () => {
  {
    const { now, reports } = demoData();
    const capturedDay = previewDemoDay(reports[3], "2026-10-16", now);
    expect(capturedDay.maxExtraMinutes).toBe(0);
    expect(() => previewDemoDay(reports[3], "2026-10-16", now, 15)).toThrow();

    const warningDay = previewDemoDay(reports[2], "2026-10-07", now, 15);
    expect(warningDay.maxExtraMinutes).toBe(510);
    const live = presentReport(warningDay.report, DEFAULT_WORK_PLAN, warningDay.now, false).days[2];
    expect(live.state).toBe("ongoing");
    expect(live.liveSeconds).toBe(34258);

    const warningReport = { ...reports[2], passages: [
      ...reports[2].passages,
      { date: "2026-10-07", time: "05:00:00", direction: "out" as const },
    ] };
    const warningPreview = previewDemoDay(warningReport, "2026-10-07", now, 15);
    expect(warningPreview.maxExtraMinutes).toBeGreaterThan(0);
    const warningLive = presentReport(warningPreview.report, DEFAULT_WORK_PLAN, warningPreview.now, false).days[2];
    expect(warningLive.state).toBe("ongoing");
    expect(warningLive.liveSeconds).not.toBeNull();

    const invalidReport = { ...reports[2], passages: [
      ...reports[2].passages,
      { date: "2026-10-07", time: "25:00:00", direction: "in" as const },
    ] };
    expect(previewDemoDay(invalidReport, "2026-10-07", now).maxExtraMinutes).toBe(0);
    expect(() => previewDemoDay(invalidReport, "2026-10-07", now, 15)).toThrow();
  }
  {
    for (const { time, maximum } of [
      { time: "23:44:59", maximum: 15 },
      { time: "23:45:00", maximum: 0 },
      { time: "23:59:59", maximum: 0 },
    ]) {
      const date = "2026-10-16";
      const dayEnd = Date.parse(`${date}T23:59:59+03:00`);
      const report = {
        ...demoData().reports[3],
        passages: [{ date, time, direction: "in" as const }],
      };
      const original = structuredClone(report);
      const regular = previewDemoDay(report, date, dayEnd);
      expect(regular.now).toBe(dayEnd);
      expect(regular.maxExtraMinutes).toBe(maximum);
      const simulated = previewDemoDay(report, date, dayEnd, maximum);
      expect(simulated.now).toBe(dayEnd);
      expect(simulated.report).toEqual(report);
      for (const minutes of [-15, 0.5, 1, maximum + 15])
        expect(() => previewDemoDay(report, date, dayEnd, minutes)).toThrow();
      expect(report).toEqual(original);
    }
  }
});
