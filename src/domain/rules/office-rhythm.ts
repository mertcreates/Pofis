import type { SourcePassage } from "../report";
import { addDays, isDateKey, secondsOf, sourceTimestamp, weekday } from "./calendar";
import { passageDay, groupPassagesByDate } from "./passages.js";
import { clockSurpriseAt, hasMirroredRecords, type ClockSurpriseKind } from "./pofi-surprises";
import { isPublicHolidayYearCovered, publicHolidayForDate } from "./public-holidays";
import { summarize } from "./recorded-time.js";
import { REPORT_ACCESS } from "./report-access";

export const OFFICE_RHYTHM_POLICY = Object.freeze({
  preferredDays: Math.min(90, REPORT_ACCESS.maxDays),
  chunkDays: 60,
  minChunkDays: 1,
  chunkDelayMs: 400,
  minDaysForProfile: 3,
  minWeekdaySamples: 2,
  minFullDaySeconds: 4 * 3600,
  minStreakDays: 3,
  minYear: 2020,
});

export type OfficeRhythmPeriod =
  | { kind: "recent"; days?: number }
  | { kind: "year"; year: number };

export type DateRangeChunk = { from: string; to: string };

export type MonthRhythm = {
  month: string;
  monthIndex: number;
  recordedDays: number;
  totalSeconds: number;
  averageDailySeconds: number | null;
  averageEntrySeconds: number | null;
  averageExitSeconds: number | null;
};

export type LongestWorkday = {
  date: string;
  durationSeconds: number;
  firstEntry: string;
  lastExit: string;
};

export type OfficeStreak = {
  days: number;
  from: string;
  to: string;
};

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
  shortWeekdayCount: number;
  uncertainDayCount: number;
  arifeDayCount: number;
  uncoveredHolidayYears: readonly number[];
  firstRecordedDate: string | null;
  lastRecordedDate: string | null;
  totalSeconds: number;
  averageDailySeconds: number | null;
  averageEntrySeconds: number | null;
  averageExitSeconds: number | null;
  earliestEntry: TimedRecord | null;
  latestExit: TimedRecord | null;
  longestDay: LongestWorkday | null;
  longestStreak: OfficeStreak | null;
  weekdays: readonly WeekdayRhythm[];
  longestWeekday: WeekdayRhythm | null;
  earliestExitWeekday: WeekdayRhythm | null;
  months: readonly MonthRhythm[];
  busiestMonth: MonthRhythm | null;
  clockSurpriseCount: number;
  mirroredDayCount: number;
  steadyDayCount: number;
  observationKind: OfficeRhythmObservationKind;
};

const DISTINCTIVE_SURPRISE_KINDS = new Set<ClockSurpriseKind>([
  "dateTime",
  "fourSame",
  "sequence",
  "mirror",
  "matching",
  "pairs",
]);

type DayBucket = {
  count: number;
  durationSum: number;
  entrySum: number;
  exitSum: number;
};

type MonthAccumulator = {
  month: string;
  monthIndex: number;
  recordedDays: number;
  totalSeconds: number;
  allEntrySum: number;
  allExitSum: number;
  weekdayCount: number;
  weekdayDurationSum: number;
  weekdayEntrySum: number;
  weekdayExitSum: number;
  fullWeekdayCount: number;
  fullWeekdayDurationSum: number;
  fullWeekdayEntrySum: number;
  fullWeekdayExitSum: number;
};

function createEmptyWeekdays(): WeekdayRhythm[] {
  return ([0, 1, 2, 3, 4] as const).map((dayIndex) => ({
    dayIndex,
    count: 0,
    averageDurationSeconds: null,
    averageEntrySeconds: null,
    averageExitSeconds: null,
  }));
}

function createBuckets(): DayBucket[] {
  return ([0, 1, 2, 3, 4] as const).map(() => ({
    count: 0,
    durationSum: 0,
    entrySum: 0,
    exitSum: 0,
  }));
}

function enumerateMonthKeys(from: string, to: string): string[] {
  const startYear = Number(from.slice(0, 4));
  const startMonth = Number(from.slice(5, 7));
  const endYear = Number(to.slice(0, 4));
  const endMonth = Number(to.slice(5, 7));
  const result: string[] = [];
  let y = startYear;
  let m = startMonth;
  while (y < endYear || (y === endYear && m <= endMonth)) {
    result.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return result;
}

function uncoveredYearsInRange(from: string, to: string): number[] {
  const startYear = Number(from.slice(0, 4));
  const endYear = Number(to.slice(0, 4));
  const uncovered: number[] = [];
  for (let year = startYear; year <= endYear; year += 1) {
    if (!isPublicHolidayYearCovered(year)) uncovered.push(year);
  }
  return uncovered;
}

export function officeRhythmRange(
  to: string,
  days: number = OFFICE_RHYTHM_POLICY.preferredDays,
): { from: string; to: string; days: number } {
  const clamped = Math.max(1, Math.min(REPORT_ACCESS.maxDays, Math.trunc(days)));
  return {
    from: addDays(to, -(clamped - 1)),
    to,
    days: clamped,
  };
}

export function officeYearRange(
  year: number,
  today: string,
): { from: string; to: string; year: number; isCurrentYear: boolean } | null {
  if (!isDateKey(today) || !Number.isInteger(year)) return null;
  const currentYear = Number(today.slice(0, 4));
  if (year < OFFICE_RHYTHM_POLICY.minYear || year > currentYear) return null;
  const from = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const to = yearEnd < today ? yearEnd : today;
  return {
    from,
    to,
    year,
    isCurrentYear: year === currentYear,
  };
}

export function availableRhythmYears(today: string): number[] {
  if (!isDateKey(today)) return [];
  const currentYear = Number(today.slice(0, 4));
  if (currentYear < OFFICE_RHYTHM_POLICY.minYear) return [];
  const prevYear = currentYear - 1;
  return prevYear >= OFFICE_RHYTHM_POLICY.minYear && isPublicHolidayYearCovered(prevYear)
    ? [currentYear, prevYear]
    : [currentYear];
}

export function splitDateRange(
  from: string,
  to: string,
  maxChunkDays: number = OFFICE_RHYTHM_POLICY.chunkDays,
): DateRangeChunk[] {
  if (!isDateKey(from) || !isDateKey(to) || from > to) return [];
  const step = Math.max(
    OFFICE_RHYTHM_POLICY.minChunkDays,
    Math.min(REPORT_ACCESS.maxDays, Math.trunc(maxChunkDays)),
  );
  const chunks: DateRangeChunk[] = [];
  let cursor = from;
  while (cursor <= to) {
    const end = addDays(cursor, step - 1);
    const chunkTo = end < to ? end : to;
    chunks.push({ from: cursor, to: chunkTo });
    cursor = addDays(chunkTo, 1);
  }
  return chunks;
}

export function splitChunkInHalf(
  chunk: DateRangeChunk,
): [DateRangeChunk, DateRangeChunk] | null {
  if (!isDateKey(chunk.from) || !isDateKey(chunk.to) || chunk.from >= chunk.to) {
    return null;
  }
  const span =
    Math.round(
      (Date.parse(`${chunk.to}T00:00:00Z`) - Date.parse(`${chunk.from}T00:00:00Z`)) /
        86_400_000,
    ) + 1;
  if (span <= 1) return null;
  const leftSpan = Math.ceil(span / 2);
  const mid = addDays(chunk.from, leftSpan - 1);
  return [
    { from: chunk.from, to: mid },
    { from: addDays(mid, 1), to: chunk.to },
  ];
}

export function summarizeOfficeRhythm(
  passages: readonly SourcePassage[],
  from: string,
  to: string,
  today: string,
): OfficeRhythmSummary {
  const validRange = isDateKey(from) && isDateKey(to) && isDateKey(today) && from <= to;
  const effectiveTo = validRange ? (to < today ? to : today) : to;
  const emptyWeekdays = createEmptyWeekdays();

  if (!validRange || from > effectiveTo) {
    return {
      from,
      to,
      spanDays: 0,
      recordedDays: 0,
      weekdayRecordedDays: 0,
      weekendDays: 0,
      shortWeekdayCount: 0,
      uncertainDayCount: 0,
      arifeDayCount: 0,
      uncoveredHolidayYears: [],
      firstRecordedDate: null,
      lastRecordedDate: null,
      totalSeconds: 0,
      averageDailySeconds: null,
      averageEntrySeconds: null,
      averageExitSeconds: null,
      earliestEntry: null,
      latestExit: null,
      longestDay: null,
      longestStreak: null,
      weekdays: emptyWeekdays,
      longestWeekday: null,
      earliestExitWeekday: null,
      months: [],
      busiestMonth: null,
      clockSurpriseCount: 0,
      mirroredDayCount: 0,
      steadyDayCount: 0,
      observationKind: "insufficient",
    };
  }

  const completedTo = effectiveTo < today ? effectiveTo : addDays(today, -1);
  const uncoveredHolidayYears =
    from <= completedTo ? uncoveredYearsInRange(from, completedTo) : [];
  const hasFullHolidayCoverage = uncoveredHolidayYears.length === 0;
  const summary = summarize(passages, from, effectiveTo, today);
  const passagesByDate = groupPassagesByDate(passages);

  const fullBuckets = createBuckets();
  const allBuckets = createBuckets();
  const monthAccumulators = new Map<string, MonthAccumulator>();
  for (const monthKey of enumerateMonthKeys(from, effectiveTo)) {
    monthAccumulators.set(monthKey, {
      month: monthKey,
      monthIndex: Number(monthKey.slice(5, 7)) - 1,
      recordedDays: 0,
      totalSeconds: 0,
      allEntrySum: 0,
      allExitSum: 0,
      weekdayCount: 0,
      weekdayDurationSum: 0,
      weekdayEntrySum: 0,
      weekdayExitSum: 0,
      fullWeekdayCount: 0,
      fullWeekdayDurationSum: 0,
      fullWeekdayEntrySum: 0,
      fullWeekdayExitSum: 0,
    });
  }

  const surpriseKeys = new Set<string>();
  const distinctiveSurpriseKeys = new Set<string>();
  const validCompletedDates = new Set<string>();

  let recordedDays = 0;
  let weekdayRecordedDays = 0;
  let fullWeekdayCount = 0;
  let weekendDays = 0;
  let shortWeekdayCount = 0;
  let uncertainDayCount = 0;
  let arifeDayCount = 0;
  let firstRecordedDate: string | null = null;
  let lastRecordedDate: string | null = null;
  let totalSeconds = 0;
  let allWeekdayDurationSum = 0;
  let allWeekdayEntrySum = 0;
  let allWeekdayExitSum = 0;
  let fullWeekdayDurationSum = 0;
  let fullWeekdayEntrySum = 0;
  let fullWeekdayExitSum = 0;
  let allEntrySum = 0;
  let allExitSum = 0;
  let earliestEntry: TimedRecord | null = null;
  let latestExit: TimedRecord | null = null;
  let longestDay: LongestWorkday | null = null;
  let mirroredDayCount = 0;
  let steadyDayCount = 0;

  for (const day of summary.days) {
    if (day.date > completedTo) continue;

    const rawDayEvents = passagesByDate.get(day.date) ?? [];
    const passage = passageDay(rawDayEvents, day.date, today);
    if (
      passage.uncertain ||
      day.firstEntry === null ||
      day.lastExit === null ||
      day.duration === null
    ) {
      if (rawDayEvents.length > 0) uncertainDayCount += 1;
      continue;
    }

    const entrySeconds = secondsOf(day.firstEntry);
    const exitSeconds = secondsOf(day.lastExit);
    if (entrySeconds === null || exitSeconds === null) {
      if (rawDayEvents.length > 0) uncertainDayCount += 1;
      continue;
    }

    validCompletedDates.add(day.date);
    recordedDays += 1;
    if (firstRecordedDate === null) firstRecordedDate = day.date;
    lastRecordedDate = day.date;
    totalSeconds += day.duration;
    allEntrySum += entrySeconds;
    allExitSum += exitSeconds;

    if (
      !earliestEntry ||
      Math.floor(entrySeconds / 60) < Math.floor(earliestEntry.seconds / 60)
    ) {
      earliestEntry = {
        date: day.date,
        clock: day.firstEntry.slice(0, 5),
        seconds: entrySeconds,
      };
    }

    if (
      !latestExit ||
      Math.floor(exitSeconds / 60) > Math.floor(latestExit.seconds / 60)
    ) {
      latestExit = {
        date: day.date,
        clock: day.lastExit.slice(0, 5),
        seconds: exitSeconds,
      };
    }

    if (!longestDay || day.duration > longestDay.durationSeconds) {
      longestDay = {
        date: day.date,
        durationSeconds: day.duration,
        firstEntry: day.firstEntry.slice(0, 5),
        lastExit: day.lastExit.slice(0, 5),
      };
    }

    const firstMs = sourceTimestamp(day.date, day.firstEntry);
    const lastMs = sourceTimestamp(day.date, day.lastExit);
    if (firstMs !== null && lastMs !== null && hasMirroredRecords(firstMs, lastMs)) {
      mirroredDayCount += 1;
    }

    for (const event of rawDayEvents) {
      const ts = sourceTimestamp(event.date, event.time);
      if (ts === null) continue;
      const surpriseKind = clockSurpriseAt(ts);
      if (!surpriseKind) continue;
      const surpriseKey = `${event.date}:${event.time.slice(0, 5)}`;
      surpriseKeys.add(surpriseKey);
      if (DISTINCTIVE_SURPRISE_KINDS.has(surpriseKind)) {
        distinctiveSurpriseKeys.add(surpriseKey);
      }
    }

    const holiday = publicHolidayForDate(day.date);
    const isHalfHoliday = holiday?.kind === "half";
    if (isHalfHoliday) arifeDayCount += 1;

    const monthBucket = monthAccumulators.get(day.date.slice(0, 7));
    if (monthBucket) {
      monthBucket.recordedDays += 1;
      monthBucket.totalSeconds += day.duration;
      monthBucket.allEntrySum += entrySeconds;
      monthBucket.allExitSum += exitSeconds;
    }

    const dayIndex = weekday(day.date);
    if (dayIndex >= 5) {
      weekendDays += 1;
    } else {
      weekdayRecordedDays += 1;
      allWeekdayDurationSum += day.duration;
      allWeekdayEntrySum += entrySeconds;
      allWeekdayExitSum += exitSeconds;

      const allBucket = allBuckets[dayIndex];
      allBucket.count += 1;
      allBucket.durationSum += day.duration;
      allBucket.entrySum += entrySeconds;
      allBucket.exitSum += exitSeconds;

      if (monthBucket) {
        monthBucket.weekdayCount += 1;
        monthBucket.weekdayDurationSum += day.duration;
        monthBucket.weekdayEntrySum += entrySeconds;
        monthBucket.weekdayExitSum += exitSeconds;
      }

      const isShortOrHalf =
        isHalfHoliday || day.duration < OFFICE_RHYTHM_POLICY.minFullDaySeconds;
      if (isShortOrHalf) {
        shortWeekdayCount += 1;
      } else {
        fullWeekdayCount += 1;
        fullWeekdayDurationSum += day.duration;
        fullWeekdayEntrySum += entrySeconds;
        fullWeekdayExitSum += exitSeconds;

        const fullBucket = fullBuckets[dayIndex];
        fullBucket.count += 1;
        fullBucket.durationSum += day.duration;
        fullBucket.entrySum += entrySeconds;
        fullBucket.exitSum += exitSeconds;

        if (monthBucket) {
          monthBucket.fullWeekdayCount += 1;
          monthBucket.fullWeekdayDurationSum += day.duration;
          monthBucket.fullWeekdayEntrySum += entrySeconds;
          monthBucket.fullWeekdayExitSum += exitSeconds;
        }

        if (passage.intervals.length === 1 && passage.issues.length === 0) {
          steadyDayCount += 1;
        }
      }
    }
  }

  const useFullWeekdays = fullWeekdayCount > 0;
  const selectedBuckets = useFullWeekdays ? fullBuckets : allBuckets;
  const weekdays: WeekdayRhythm[] = ([0, 1, 2, 3, 4] as const).map((dayIndex) => {
    const b = selectedBuckets[dayIndex];
    if (b.count === 0) return emptyWeekdays[dayIndex];
    return {
      dayIndex,
      count: b.count,
      averageDurationSeconds: Math.round(b.durationSum / b.count),
      averageEntrySeconds: Math.round(b.entrySum / b.count),
      averageExitSeconds: Math.round(b.exitSum / b.count),
    };
  });

  const activeWeekdayPoolCount = useFullWeekdays ? fullWeekdayCount : weekdayRecordedDays;
  const effectiveMinWeekdaySamples =
    activeWeekdayPoolCount >= 8 ? OFFICE_RHYTHM_POLICY.minWeekdaySamples : 1;

  const activeWeekdays = weekdays.filter((w) => w.count > 0);
  const qualifiedWeekdays = weekdays.filter((w) => w.count >= effectiveMinWeekdaySamples);
  const candidateWeekdays = qualifiedWeekdays.length >= 2 ? qualifiedWeekdays : activeWeekdays;

  let longestWeekday: WeekdayRhythm | null = null;
  let earliestExitWeekday: WeekdayRhythm | null = null;
  if (candidateWeekdays.length >= 2) {
    for (const day of candidateWeekdays) {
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

  let averageDailySeconds: number | null = null;
  let averageEntrySeconds: number | null = null;
  let averageExitSeconds: number | null = null;
  if (useFullWeekdays) {
    averageDailySeconds = Math.round(fullWeekdayDurationSum / fullWeekdayCount);
    averageEntrySeconds = Math.round(fullWeekdayEntrySum / fullWeekdayCount);
    averageExitSeconds = Math.round(fullWeekdayExitSum / fullWeekdayCount);
  } else if (weekdayRecordedDays > 0) {
    averageDailySeconds = Math.round(allWeekdayDurationSum / weekdayRecordedDays);
    averageEntrySeconds = Math.round(allWeekdayEntrySum / weekdayRecordedDays);
    averageExitSeconds = Math.round(allWeekdayExitSum / weekdayRecordedDays);
  } else if (recordedDays > 0) {
    averageDailySeconds = Math.round(totalSeconds / recordedDays);
    averageEntrySeconds = Math.round(allEntrySum / recordedDays);
    averageExitSeconds = Math.round(allExitSum / recordedDays);
  }

  let observationKind: OfficeRhythmObservationKind = "steady";
  if (recordedDays < OFFICE_RHYTHM_POLICY.minDaysForProfile) {
    observationKind = "insufficient";
  } else {
    const friday = weekdays[4];
    const monThu = weekdays
      .slice(0, 4)
      .filter((w) => w.count >= effectiveMinWeekdaySamples && w.averageExitSeconds !== null);
    const monThuExitMean = monThu.length >= 2
      ? Math.round(monThu.reduce((sum, w) => sum + w.averageExitSeconds!, 0) / monThu.length)
      : null;

    if (
      friday.count >= effectiveMinWeekdaySamples &&
      friday.averageExitSeconds !== null &&
      monThuExitMean !== null &&
      monThuExitMean - friday.averageExitSeconds >= 15 * 60
    ) {
      observationKind = "friday-early";
    } else if (
      longestWeekday &&
      earliestExitWeekday &&
      longestWeekday.count >= effectiveMinWeekdaySamples &&
      earliestExitWeekday.count >= effectiveMinWeekdaySamples &&
      longestWeekday.dayIndex !== earliestExitWeekday.dayIndex &&
      longestWeekday.averageDurationSeconds !== null &&
      earliestExitWeekday.averageDurationSeconds !== null &&
      longestWeekday.averageDurationSeconds - earliestExitWeekday.averageDurationSeconds >= 20 * 60
    ) {
      observationKind = "contrast";
    } else if (averageEntrySeconds !== null && averageEntrySeconds < 8 * 3600 + 30 * 60) {
      observationKind = "early-bird";
    } else if (distinctiveSurpriseKeys.size >= Math.max(5, Math.ceil(recordedDays / 5))) {
      observationKind = "surprises";
    }
  }

  const months: MonthRhythm[] = [...monthAccumulators.values()].map((acc) => {
    if (acc.recordedDays === 0) {
      return {
        month: acc.month,
        monthIndex: acc.monthIndex,
        recordedDays: 0,
        totalSeconds: 0,
        averageDailySeconds: null,
        averageEntrySeconds: null,
        averageExitSeconds: null,
      };
    }
    const useFull = acc.fullWeekdayCount > 0;
    const useAllWeekdays = !useFull && acc.weekdayCount > 0;
    const denom = useFull
      ? acc.fullWeekdayCount
      : useAllWeekdays
        ? acc.weekdayCount
        : acc.recordedDays;
    const durationSum = useFull
      ? acc.fullWeekdayDurationSum
      : useAllWeekdays
        ? acc.weekdayDurationSum
        : acc.totalSeconds;
    const entrySum = useFull
      ? acc.fullWeekdayEntrySum
      : useAllWeekdays
        ? acc.weekdayEntrySum
        : acc.allEntrySum;
    const exitSum = useFull
      ? acc.fullWeekdayExitSum
      : useAllWeekdays
        ? acc.weekdayExitSum
        : acc.allExitSum;
    return {
      month: acc.month,
      monthIndex: acc.monthIndex,
      recordedDays: acc.recordedDays,
      totalSeconds: acc.totalSeconds,
      averageDailySeconds: Math.round(durationSum / denom),
      averageEntrySeconds: Math.round(entrySum / denom),
      averageExitSeconds: Math.round(exitSum / denom),
    };
  });

  const activeMonths = months.filter((m) => m.recordedDays > 0);
  let busiestMonth: MonthRhythm | null = null;
  if (activeMonths.length >= 2) {
    for (const m of activeMonths) {
      if (
        !busiestMonth ||
        m.totalSeconds > busiestMonth.totalSeconds ||
        (m.totalSeconds === busiestMonth.totalSeconds &&
          m.recordedDays > busiestMonth.recordedDays)
      ) {
        busiestMonth = m;
      }
    }
  }

  let bestDays = 0;
  let bestFrom: string | null = null;
  let bestTo: string | null = null;
  let curDays = 0;
  let curFrom: string | null = null;
  let curTo: string | null = null;

  if (hasFullHolidayCoverage && from <= completedTo) {
    for (let d = from; d <= completedTo; d = addDays(d, 1)) {
      if (weekday(d) >= 5) continue;
      if (publicHolidayForDate(d)?.kind === "full") continue;
      if (validCompletedDates.has(d)) {
        curDays += 1;
        curFrom ??= d;
        curTo = d;
        if (curDays > bestDays) {
          bestDays = curDays;
          bestFrom = curFrom;
          bestTo = curTo;
        }
      } else {
        curDays = 0;
        curFrom = null;
        curTo = null;
      }
    }
  }

  const longestStreak: OfficeStreak | null =
    hasFullHolidayCoverage &&
    bestDays >= OFFICE_RHYTHM_POLICY.minStreakDays &&
    bestFrom &&
    bestTo
      ? { days: bestDays, from: bestFrom, to: bestTo }
      : null;

  return {
    from,
    to: effectiveTo,
    spanDays: summary.days.length,
    recordedDays,
    weekdayRecordedDays,
    weekendDays,
    shortWeekdayCount,
    uncertainDayCount,
    arifeDayCount: hasFullHolidayCoverage ? arifeDayCount : 0,
    uncoveredHolidayYears,
    firstRecordedDate,
    lastRecordedDate,
    totalSeconds,
    averageDailySeconds,
    averageEntrySeconds,
    averageExitSeconds,
    earliestEntry,
    latestExit,
    longestDay,
    longestStreak,
    weekdays,
    longestWeekday,
    earliestExitWeekday,
    months,
    busiestMonth,
    clockSurpriseCount: surpriseKeys.size,
    mirroredDayCount,
    steadyDayCount,
    observationKind,
  };
}
