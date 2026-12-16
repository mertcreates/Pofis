import { ui } from "../../lib/ui-text.js";
import type { SourcePassage } from "../report";
import { addDays, clockSeconds, dateKey, isDateKey, secondsOf, sourceTimestamp, weekStart, weekday } from "./calendar";
import { passageDay, groupPassagesByDate } from "./passages.js";
import { clockSurpriseAt, hasMirroredRecords, type ClockSurpriseKind } from "./pofi-surprises";
import { publicHolidayForDate } from "./public-holidays";
import { summarize } from "./recorded-time.js";
import { DEFAULT_WORK_PLAN, weeklyTarget } from "./work-plan";

export const POFI_MOMENT_ORDER = [
  "earliest-entry",
  "mirrored-day",
  "exact-target-week",
  "clock-surprise",
  "arife-workday",
  "weekend-visit",
  "quiet-steady-day",
] as const;

export type PofiMomentId = (typeof POFI_MOMENT_ORDER)[number];

export type PofiMomentRecord = {
  id: PofiMomentId;
  date: string;
  detail: string;
  occurrences: string[];
  sortValue?: number;
};

export const MAX_MOMENT_OCCURRENCES = 50;

const SURPRISE_PRIORITY: Record<ClockSurpriseKind, number> = {
  dateTime: 1,
  fourSame: 2,
  sequence: 3,
  mirror: 4,
  matching: 5,
  pairs: 6,
  double: 7,
  consecutive: 8,
};

function isMomentId(value: unknown): value is PofiMomentId {
  return typeof value === "string" && (POFI_MOMENT_ORDER as readonly string[]).includes(value);
}

function uniqueSorted(values: Iterable<string>): string[] {
  return [...new Set(values)]
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .slice(-MAX_MOMENT_OCCURRENCES);
}

function parseClockMinuteValue(detail: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(detail);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

function formatClockMinutes(seconds: number): string {
  const totalMinutes = Math.floor(seconds / 60);
  const hours = String(Math.floor(totalMinutes / 60) % 24).padStart(2, "0");
  const minutes = String(totalMinutes % 60).padStart(2, "0");
  return `${hours}:${minutes}`;
}

function formatCompactHours(seconds: number): string {
  const totalMinutes = Math.round(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0 ? `${hours} ${ui.units.hour}` : `${hours} ${ui.units.hour} ${minutes} ${ui.units.minute}`;
}

export function discoverClockSurpriseMoment(now: number): PofiMomentRecord | null {
  const kind = clockSurpriseAt(now);
  if (!kind) return null;
  const seconds = clockSeconds(now);
  const date = dateKey(now);
  if (seconds === null || !isDateKey(date)) return null;
  const clock = formatClockMinutes(seconds);
  return {
    id: "clock-surprise",
    date,
    detail: clock,
    occurrences: [`${date}:${clock}`],
    sortValue: SURPRISE_PRIORITY[kind],
  };
}

export function discoverMomentsFromPassages(
  passages: readonly SourcePassage[],
  from: string,
  to: string,
  today: string,
  weeklyTargetSeconds: number | ((weekStartKey: string) => number) = weeklyTarget(DEFAULT_WORK_PLAN),
): PofiMomentRecord[] {
  if (!isDateKey(from) || !isDateKey(to) || !isDateKey(today) || from > to) return [];
  const effectiveTo = to < today ? to : today;
  if (from > effectiveTo) return [];
  const completedTo = effectiveTo < today ? effectiveTo : addDays(today, -1);

  const summary = summarize(passages, from, effectiveTo, today);
  const passagesByDate = groupPassagesByDate(passages);
  const found = new Map<
    PofiMomentId,
    {
      id: PofiMomentId;
      date: string;
      detail: string;
      occurrences: Set<string>;
      sortValue?: number;
    }
  >();

  const recordMatch = (id: PofiMomentId, date: string, detail: string, occurrence: string, sortValue?: number) => {
    const existing = found.get(id);
    if (!existing) {
      found.set(id, {
        id,
        date,
        detail,
        occurrences: new Set([occurrence]),
        ...(sortValue !== undefined ? { sortValue } : {}),
      });
      return;
    }

    if (id === "earliest-entry") {
      const currentVal = existing.sortValue ?? Number.MAX_SAFE_INTEGER;
      const nextVal = sortValue ?? Number.MAX_SAFE_INTEGER;
      if (nextVal < currentVal) {
        existing.date = date;
        existing.detail = detail;
        existing.sortValue = sortValue;
        existing.occurrences = new Set([occurrence]);
      } else if (nextVal === currentVal) {
        existing.occurrences.add(occurrence);
        if (date < existing.date) {
          existing.date = date;
          existing.detail = detail;
        }
      }
      return;
    }

    existing.occurrences.add(occurrence);
    const replaceFeatured = id === "clock-surprise"
      ? (sortValue ?? 99) < (existing.sortValue ?? 99) ||
        ((sortValue ?? 99) === (existing.sortValue ?? 99) && `${date}:${detail}` > `${existing.date}:${existing.detail}`)
      : date >= existing.date;
    if (replaceFeatured) {
      existing.date = date;
      existing.detail = detail;
      existing.sortValue = sortValue;
    }
  };

  const weekBuckets = new Map<string, { duration: number | null; uncertain: boolean }[]>();

  for (const day of summary.days) {
    const rawDayEvents = passagesByDate.get(day.date) ?? [];
    const passage = passageDay(rawDayEvents, day.date, today);
    const week = weekStart(day.date);
    const bucket = weekBuckets.get(week) ?? [];
    bucket.push({ duration: day.duration, uncertain: passage.uncertain });
    weekBuckets.set(week, bucket);

    if (passage.uncertain || day.firstEntry === null) continue;

    for (const event of rawDayEvents) {
      const ts = sourceTimestamp(event.date, event.time);
      if (ts === null) continue;
      const kind = clockSurpriseAt(ts);
      if (!kind) continue;
      const clock = event.time.slice(0, 5);
      recordMatch("clock-surprise", event.date, clock, `${event.date}:${clock}`, SURPRISE_PRIORITY[kind]);
    }

    const firstClock = day.firstEntry.slice(0, 5);
    const firstSeconds = secondsOf(day.firstEntry);
    const isCompleted = day.date <= completedTo && day.lastExit !== null && day.duration !== null;

    if (isCompleted && firstSeconds !== null) {
      const firstMinute = Math.floor(firstSeconds / 60);
      recordMatch("earliest-entry", day.date, firstClock, `${day.date}:${firstClock}`, firstMinute);
    }

    if (isCompleted && day.lastExit !== null) {
      const firstMs = sourceTimestamp(day.date, day.firstEntry);
      const lastMs = sourceTimestamp(day.date, day.lastExit);
      if (firstMs !== null && lastMs !== null && hasMirroredRecords(firstMs, lastMs)) {
        recordMatch("mirrored-day", day.date, `${firstClock} – ${day.lastExit.slice(0, 5)}`, day.date);
      }
    }

    const holiday = publicHolidayForDate(day.date);
    if (holiday?.kind === "half") {
      recordMatch("arife-workday", day.date, holiday.name, day.date);
    }

    const dayIndex = weekday(day.date);
    if (dayIndex >= 5) {
      recordMatch("weekend-visit", day.date, firstClock, day.date);
    } else if (
      isCompleted &&
      day.duration !== null &&
      day.duration >= 4 * 3600 &&
      passage.intervals.length === 1 &&
      passage.issues.length === 0 &&
      day.lastExit !== null
    ) {
      recordMatch("quiet-steady-day", day.date, `${firstClock} – ${day.lastExit.slice(0, 5)}`, day.date);
    }
  }

  for (const [week, bucket] of weekBuckets.entries()) {
    const weekEnd = addDays(week, 6);
    if (week < from || weekEnd > effectiveTo || weekEnd >= today) continue;
    if (bucket.length !== 7 || bucket.some((row) => row.uncertain)) continue;
    const resolvedTarget = typeof weeklyTargetSeconds === "function"
      ? weeklyTargetSeconds(week)
      : weeklyTargetSeconds;
    if (!Number.isFinite(resolvedTarget) || resolvedTarget <= 0) continue;
    const total = bucket.reduce((sum, row) => sum + (row.duration ?? 0), 0);
    if (Math.abs(total - resolvedTarget) <= 60) {
      recordMatch("exact-target-week", week, formatCompactHours(total), week);
    }
  }

  return POFI_MOMENT_ORDER.flatMap((id) => {
    const item = found.get(id);
    if (!item) return [];
    const sorted = [...item.occurrences]
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      .slice(-MAX_MOMENT_OCCURRENCES);
    return [{
      id: item.id,
      date: item.date,
      detail: item.detail,
      occurrences: sorted,
      ...(item.sortValue !== undefined ? { sortValue: item.sortValue } : {}),
    }];
  });
}

export function normalizePofiMoments(value: unknown): PofiMomentRecord[] {
  if (!Array.isArray(value)) return [];
  const merged: PofiMomentRecord[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const raw = entry as Record<string, unknown>;
    if (!isMomentId(raw.id) || !isDateKey(raw.date) || typeof raw.detail !== "string") continue;
    const detail = raw.detail.trim();
    if (!detail) continue;
    const rawOccurrences = Array.isArray(raw.occurrences)
      ? raw.occurrences.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      : [];
    let occurrences = uniqueSorted(rawOccurrences.length > 0 ? rawOccurrences : [raw.date]);
    let sortValue = typeof raw.sortValue === "number" && Number.isFinite(raw.sortValue)
      ? raw.sortValue
      : undefined;

    if (raw.id === "earliest-entry") {
      const minuteValue = parseClockMinuteValue(detail);
      if (minuteValue !== null) {
        sortValue = minuteValue;
        const matching = occurrences.filter((occ) => occ.endsWith(`:${detail}`));
        occurrences = uniqueSorted(matching.length > 0 ? matching : [`${raw.date}:${detail}`]);
      } else if (sortValue !== undefined && sortValue >= 1440) {
        sortValue = Math.floor(sortValue / 60);
      }
    }

    merged.push({
      id: raw.id,
      date: raw.date,
      detail,
      occurrences,
      ...(sortValue !== undefined ? { sortValue } : {}),
    });
  }
  return mergePofiMoments([], merged);
}

export function mergePofiMoments(
  existing: readonly PofiMomentRecord[],
  discovered: readonly PofiMomentRecord[],
): PofiMomentRecord[] {
  const byId = new Map<PofiMomentId, PofiMomentRecord>();

  const apply = (item: PofiMomentRecord) => {
    const occurrences = uniqueSorted(item.occurrences.length > 0 ? item.occurrences : [item.date]);
    const current = byId.get(item.id);
    if (!current) {
      byId.set(item.id, { ...item, occurrences });
      return;
    }
    const combinedOccurrences = uniqueSorted([...current.occurrences, ...occurrences]);

    if (item.id === "earliest-entry") {
      const currentVal = current.sortValue ?? Number.MAX_SAFE_INTEGER;
      const nextVal = item.sortValue ?? Number.MAX_SAFE_INTEGER;
      if (nextVal < currentVal) {
        byId.set(item.id, { ...item, occurrences });
      } else if (nextVal === currentVal) {
        const winner = item.date < current.date ? item : current;
        byId.set(item.id, { ...winner, occurrences: combinedOccurrences });
      }
      return;
    }

    let takeIncoming = false;
    if (item.id === "clock-surprise") {
      const currentPri = current.sortValue ?? 99;
      const nextPri = item.sortValue ?? 99;
      takeIncoming = nextPri < currentPri ||
        (nextPri === currentPri && `${item.date}:${item.detail}` > `${current.date}:${current.detail}`);
    } else {
      takeIncoming = item.date > current.date;
    }

    if (takeIncoming) {
      byId.set(item.id, { ...item, occurrences: combinedOccurrences });
    } else {
      byId.set(item.id, { ...current, occurrences: combinedOccurrences });
    }
  };

  for (const item of existing) apply(item);
  for (const item of discovered) apply(item);

  return POFI_MOMENT_ORDER.flatMap((id) => {
    const item = byId.get(id);
    return item ? [item] : [];
  });
}
