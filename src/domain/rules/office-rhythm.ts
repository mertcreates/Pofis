import type { SourcePassage } from "../report";
import { addDays, isDateKey, secondsOf, sourceTimestamp, weekday } from "./calendar";
import { passageDay, groupPassagesByDate } from "./passages.js";
import { clockSurpriseAt, hasMirroredRecords } from "./pofi-surprises";
import { summarize } from "./recorded-time.js";
import { REPORT_ACCESS } from "./report-access";

export const OFFICE_RHYTHM_POLICY = Object.freeze({
  preferredDays: Math.min(90, REPORT_ACCESS.maxDays),
  fallbackDays: Object.freeze([60, 30].map((days) => Math.min(days, REPORT_ACCESS.maxDays))),
  minDaysForProfile: 3,
});

export type WeekdayRhythm = {
  dayIndex: 0 | 1 | 2 | 3 | 4;
  count: number;
  averageDurationSeconds: number | null;
  averageEntrySeconds: number | null;
  averageExitSeconds: number | null;
};

export type TimedRecord = {
  date: string;
  clock: string;
  seconds: number;
};

export type OfficeRhythmObservationKind =
  | "friday-early"
  | "contrast"
  | "early-bird"
  | "surprises"
  | "steady"
  | "insufficient";

export type OfficeRhythmSummary = {
  from: string;
  to: string;
  spanDays: number;
  recordedDays: number;
  weekdayRecordedDays: number;
  weekendDays: number;
  totalSeconds: number;
  averageDailySeconds: number | null;
  averageEntrySeconds: number | null;
  averageExitSeconds: number | null;
  earliestEntry: TimedRecord | null;
  latestExit: TimedRecord | null;
  weekdays: readonly WeekdayRhythm[];
  longestWeekday: WeekdayRhythm | null;
  earliestExitWeekday: WeekdayRhythm | null;
  clockSurpriseCount: number;
  mirroredDayCount: number;
  steadyDayCount: number;
  observationKind: OfficeRhythmObservationKind;
};

export function officeRhythmRange(
  to: string,
  days = OFFICE_RHYTHM_POLICY.preferredDays,
): { from: string; to: string; days: number } {
  const clamped = Math.max(1, Math.min(REPORT_ACCESS.maxDays, Math.trunc(days)));
  return {
    from: addDays(to, -(clamped - 1)),
    to,
    days: clamped,
  };
}

export function summarizeOfficeRhythm(
  passages: readonly SourcePassage[],
  from: string,
  to: string,
  today: string,
): OfficeRhythmSummary {
  const validRange = isDateKey(from) && isDateKey(to) && isDateKey(today) && from <= to;
  const effectiveTo = validRange ? (to < today ? to : today) : to;
  const emptyWeekdays: WeekdayRhythm[] = ([0, 1, 2, 3, 4] as const).map((dayIndex) => ({
    dayIndex,
    count: 0,
    averageDurationSeconds: null,
    averageEntrySeconds: null,
    averageExitSeconds: null,
  }));

  if (!validRange || from > effectiveTo) {
    return {
      from,
      to,
      spanDays: 0,
      recordedDays: 0,
      weekdayRecordedDays: 0,
      weekendDays: 0,
      totalSeconds: 0,
      averageDailySeconds: null,
      averageEntrySeconds: null,
      averageExitSeconds: null,
      earliestEntry: null,
      latestExit: null,
      weekdays: emptyWeekdays,
      longestWeekday: null,
      earliestExitWeekday: null,
      clockSurpriseCount: 0,
      mirroredDayCount: 0,
      steadyDayCount: 0,
      observationKind: "insufficient",
    };
  }

  const summary = summarize(passages, from, effectiveTo, today);
  const passagesByDate = groupPassagesByDate(passages);
  const buckets = ([0, 1, 2, 3, 4] as const).map(() => ({
    count: 0,
    durationSum: 0,
    entrySum: 0,
    exitSum: 0,
  }));

  const surpriseKeys = new Set<string>();
  for (const event of passages) {
    if (!isDateKey(event.date) || event.date < from || event.date > effectiveTo) continue;
    const ts = sourceTimestamp(event.date, event.time);
    if (ts === null) continue;
    if (clockSurpriseAt(ts) !== null) {
      surpriseKeys.add(`${event.date}:${event.time.slice(0, 5)}`);
    }
  }

  let recordedDays = 0;
  let weekdayRecordedDays = 0;
  let weekendDays = 0;
  let totalSeconds = 0;
  let weekdayDurationSum = 0;
  let weekdayEntrySum = 0;
  let weekdayExitSum = 0;
  let allEntrySum = 0;
  let allExitSum = 0;
  let earliestEntry: TimedRecord | null = null;
  let latestExit: TimedRecord | null = null;
  let mirroredDayCount = 0;
  let steadyDayCount = 0;

  for (const day of summary.days) {
    const passage = passageDay(passagesByDate.get(day.date) ?? [], day.date, today);
    if (passage.uncertain || day.firstEntry === null) continue;

    const entrySeconds = secondsOf(day.firstEntry);
    if (entrySeconds !== null && (!earliestEntry || entrySeconds < earliestEntry.seconds)) {
      earliestEntry = {
        date: day.date,
        clock: day.firstEntry.slice(0, 5),
        seconds: entrySeconds,
      };
    }

    if (day.lastExit === null || day.duration === null || entrySeconds === null) continue;
    const exitSeconds = secondsOf(day.lastExit);
    if (exitSeconds === null) continue;

    recordedDays += 1;
    totalSeconds += day.duration;
    allEntrySum += entrySeconds;
    allExitSum += exitSeconds;

    if (!latestExit || exitSeconds > latestExit.seconds) {
      latestExit = {
        date: day.date,
        clock: day.lastExit.slice(0, 5),
        seconds: exitSeconds,
      };
    }

    const firstMs = sourceTimestamp(day.date, day.firstEntry);
    const lastMs = sourceTimestamp(day.date, day.lastExit);
    if (firstMs !== null && lastMs !== null && hasMirroredRecords(firstMs, lastMs)) {
      mirroredDayCount += 1;
    }

    const dayIndex = weekday(day.date);
    if (dayIndex >= 5) {
      weekendDays += 1;
    } else {
      weekdayRecordedDays += 1;
      weekdayDurationSum += day.duration;
      weekdayEntrySum += entrySeconds;
      weekdayExitSum += exitSeconds;

      const bucket = buckets[dayIndex];
      bucket.count += 1;
      bucket.durationSum += day.duration;
      bucket.entrySum += entrySeconds;
      bucket.exitSum += exitSeconds;

      if (day.duration >= 4 * 3600 && passage.intervals.length === 1 && passage.issues.length === 0) {
        steadyDayCount += 1;
      }
    }
  }

  const weekdays: WeekdayRhythm[] = ([0, 1, 2, 3, 4] as const).map((dayIndex) => {
    const b = buckets[dayIndex];
    if (b.count === 0) return emptyWeekdays[dayIndex];
    return {
      dayIndex,
      count: b.count,
      averageDurationSeconds: Math.round(b.durationSum / b.count),
      averageEntrySeconds: Math.round(b.entrySum / b.count),
      averageExitSeconds: Math.round(b.exitSum / b.count),
    };
  });

  const activeWeekdays = weekdays.filter((w) => w.count > 0);
  let longestWeekday: WeekdayRhythm | null = null;
  let earliestExitWeekday: WeekdayRhythm | null = null;
  if (activeWeekdays.length >= 2) {
    for (const day of activeWeekdays) {
      if (
        !longestWeekday ||
        (day.averageDurationSeconds ?? 0) > (longestWeekday.averageDurationSeconds ?? 0)
      ) {
        longestWeekday = day;
      }
      if (
        !earliestExitWeekday ||
        (day.averageExitSeconds ?? Number.MAX_SAFE_INTEGER) <
          (earliestExitWeekday.averageExitSeconds ?? Number.MAX_SAFE_INTEGER)
      ) {
        earliestExitWeekday = day;
      }
    }
  }

  const avgDenominator = weekdayRecordedDays > 0 ? weekdayRecordedDays : recordedDays;
  const averageDailySeconds = avgDenominator > 0
    ? Math.round((weekdayRecordedDays > 0 ? weekdayDurationSum : totalSeconds) / avgDenominator)
    : null;
  const averageEntrySeconds = avgDenominator > 0
    ? Math.round((weekdayRecordedDays > 0 ? weekdayEntrySum : allEntrySum) / avgDenominator)
    : null;
  const averageExitSeconds = avgDenominator > 0
    ? Math.round((weekdayRecordedDays > 0 ? weekdayExitSum : allExitSum) / avgDenominator)
    : null;

  let observationKind: OfficeRhythmObservationKind = "steady";
  if (recordedDays < OFFICE_RHYTHM_POLICY.minDaysForProfile) {
    observationKind = "insufficient";
  } else {
    const friday = weekdays[4];
    const monThu = weekdays.slice(0, 4).filter((w) => w.count > 0 && w.averageExitSeconds !== null);
    const monThuExitMean = monThu.length >= 2
      ? Math.round(monThu.reduce((sum, w) => sum + w.averageExitSeconds!, 0) / monThu.length)
      : null;

    if (
      friday.count > 0 &&
      friday.averageExitSeconds !== null &&
      monThuExitMean !== null &&
      monThuExitMean - friday.averageExitSeconds >= 15 * 60
    ) {
      observationKind = "friday-early";
    } else if (
      longestWeekday &&
      earliestExitWeekday &&
      longestWeekday.dayIndex !== earliestExitWeekday.dayIndex &&
      longestWeekday.averageDurationSeconds !== null &&
      earliestExitWeekday.averageDurationSeconds !== null &&
      longestWeekday.averageDurationSeconds - earliestExitWeekday.averageDurationSeconds >= 20 * 60
    ) {
      observationKind = "contrast";
    } else if (averageEntrySeconds !== null && averageEntrySeconds < 8 * 3600 + 30 * 60) {
      observationKind = "early-bird";
    } else if (surpriseKeys.size >= 5) {
      observationKind = "surprises";
    }
  }

  return {
    from,
    to: effectiveTo,
    spanDays: summary.days.length,
    recordedDays,
    weekdayRecordedDays,
    weekendDays,
    totalSeconds,
    averageDailySeconds,
    averageEntrySeconds,
    averageExitSeconds,
    earliestEntry,
    latestExit,
    weekdays,
    longestWeekday,
    earliestExitWeekday,
    clockSurpriseCount: surpriseKeys.size,
    mirroredDayCount,
    steadyDayCount,
    observationKind,
  };
}
