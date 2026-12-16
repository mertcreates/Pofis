import { isDateKey } from "@/domain/rules/calendar";
import type {
  OfficeRhythmObservationKind,
  OfficeRhythmPeriod,
  OfficeRhythmSummary,
} from "@/domain/rules/office-rhythm";
import { getPublicHolidayCatalog } from "@/domain/rules/public-holidays";
import {
  readScopedJson,
  removeScopedKey,
  writeScopedJson,
  type ReadStorage,
  type RemoveStorage,
  type WriteStorage,
} from "./scoped-storage";

export const OFFICE_RHYTHM_STORAGE_KEY = "pofis:office-rhythm:v1";
const MAX_STORED_ENTRIES_PER_ACCOUNT = 6;

const VALID_OBSERVATION_KINDS = new Set<OfficeRhythmObservationKind>([
  "friday-early",
  "contrast",
  "early-bird",
  "surprises",
  "steady",
  "insufficient",
]);

export type OfficeRhythmStorage = ReadStorage & WriteStorage & RemoveStorage;

type StoredRhythmEntry = {
  version: 1;
  today: string;
  holidaySignature: string;
  period: OfficeRhythmPeriod;
  summary: OfficeRhythmSummary;
  chunkCount: number;
};

type StoredRhythmBucket = Record<string, StoredRhythmEntry>;

function fnv1aHex(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/** Stable signature across reloads capturing any public-holiday catalog revision or entry change. */
export function holidayCatalogSignature(): string {
  const catalog = getPublicHolidayCatalog();
  const payload = `${catalog.revision}|${catalog.updatedAt}|${catalog.years.join(",")}|${catalog.holidays
    .map((holiday) => `${holiday.date}:${holiday.kind}`)
    .join(",")}`;
  return `${catalog.revision}:${catalog.updatedAt}:${fnv1aHex(payload)}`;
}

/** Allows persistent daily caching only for signed-in live accounts with an explicit account key. */
export function persistableRhythmAccountKey(
  cacheKey: string | undefined,
  isDemo: boolean,
): string | null {
  if (isDemo || typeof cacheKey !== "string") return null;
  const trimmed = cacheKey.trim();
  if (!trimmed || trimmed === "default" || trimmed === "demo") return null;
  return trimmed;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNonNegativeNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function matchesPeriod(candidate: unknown, expected: OfficeRhythmPeriod): candidate is OfficeRhythmPeriod {
  if (!isPlainRecord(candidate) || candidate.kind !== expected.kind) return false;
  if (expected.kind === "year") {
    return typeof candidate.year === "number" && candidate.year === expected.year;
  }
  return expected.days === undefined
    ? candidate.days === undefined
    : candidate.days === expected.days;
}

function isValidSummaryShape(value: unknown): value is OfficeRhythmSummary {
  if (!isPlainRecord(value)) return false;
  if (!isDateKey(value.from) || !isDateKey(value.to)) return false;
  if (
    !isNonNegativeNumber(value.spanDays) ||
    !isNonNegativeNumber(value.recordedDays) ||
    !isNonNegativeNumber(value.weekdayRecordedDays) ||
    !isNonNegativeNumber(value.weekendDays) ||
    !isNonNegativeNumber(value.shortWeekdayCount) ||
    !isNonNegativeNumber(value.uncertainDayCount) ||
    !isNonNegativeNumber(value.arifeDayCount) ||
    !isNonNegativeNumber(value.totalSeconds) ||
    !isNonNegativeNumber(value.clockSurpriseCount) ||
    !isNonNegativeNumber(value.mirroredDayCount) ||
    !isNonNegativeNumber(value.steadyDayCount)
  ) {
    return false;
  }
  if (!Array.isArray(value.weekdays) || value.weekdays.length !== 5) return false;
  if (!Array.isArray(value.months)) return false;
  if (!Array.isArray(value.uncoveredHolidayYears)) return false;
  if (
    typeof value.observationKind !== "string" ||
    !VALID_OBSERVATION_KINDS.has(value.observationKind as OfficeRhythmObservationKind)
  ) {
    return false;
  }
  return true;
}

function isValidStoredEntry(
  raw: unknown,
  expectedPeriod: OfficeRhythmPeriod,
  expectedToday: string,
  expectedHolidaySignature: string,
): raw is StoredRhythmEntry {
  if (!isPlainRecord(raw)) return false;
  if (raw.version !== 1) return false;
  if (!isDateKey(raw.today) || raw.today !== expectedToday) return false;
  if (raw.holidaySignature !== expectedHolidaySignature) return false;
  if (!matchesPeriod(raw.period, expectedPeriod)) return false;
  if (
    typeof raw.chunkCount !== "number" ||
    !Number.isSafeInteger(raw.chunkCount) ||
    raw.chunkCount < 1
  ) {
    return false;
  }
  return isValidSummaryShape(raw.summary);
}

function readBucket(accountKey: string, storage?: ReadStorage): Record<string, unknown> {
  const parsed = readScopedJson(OFFICE_RHYTHM_STORAGE_KEY, "live", accountKey, storage);
  return isPlainRecord(parsed) ? parsed : {};
}

export function readStoredOfficeRhythm({
  accountKey,
  periodKey,
  period,
  today,
  holidaySignature,
  storage,
}: {
  accountKey: string;
  periodKey: string;
  period: OfficeRhythmPeriod;
  today: string;
  holidaySignature: string;
  storage?: ReadStorage;
}): { period: OfficeRhythmPeriod; summary: OfficeRhythmSummary; chunkCount: number } | null {
  if (!isDateKey(today)) return null;
  const bucket = readBucket(accountKey, storage);
  const candidate = bucket[periodKey];
  if (!isValidStoredEntry(candidate, period, today, holidaySignature)) return null;
  return {
    period: candidate.period,
    summary: candidate.summary,
    chunkCount: candidate.chunkCount,
  };
}

export function writeStoredOfficeRhythm({
  accountKey,
  periodKey,
  period,
  today,
  holidaySignature,
  summary,
  chunkCount,
  storage,
}: {
  accountKey: string;
  periodKey: string;
  period: OfficeRhythmPeriod;
  today: string;
  holidaySignature: string;
  summary: OfficeRhythmSummary;
  chunkCount: number;
  storage?: OfficeRhythmStorage;
}): boolean {
  if (!isDateKey(today)) return false;
  const existing = readBucket(accountKey, storage);
  const nextBucket: StoredRhythmBucket = {};

  for (const [key, item] of Object.entries(existing)) {
    if (key === periodKey || !isPlainRecord(item)) continue;
    if (
      item.version === 1 &&
      item.today === today &&
      item.holidaySignature === holidaySignature &&
      typeof item.chunkCount === "number" &&
      isValidSummaryShape(item.summary)
    ) {
      nextBucket[key] = item as StoredRhythmEntry;
    }
  }

  nextBucket[periodKey] = {
    version: 1,
    today,
    holidaySignature,
    period: period.kind === "year"
      ? { kind: "year", year: period.year }
      : period.days === undefined
        ? { kind: "recent" }
        : { kind: "recent", days: period.days },
    summary,
    chunkCount,
  };

  const keys = Object.keys(nextBucket);
  if (keys.length > MAX_STORED_ENTRIES_PER_ACCOUNT) {
    const excess = keys.length - MAX_STORED_ENTRIES_PER_ACCOUNT;
    for (let i = 0; i < excess; i += 1) {
      delete nextBucket[keys[i]];
    }
  }

  return writeScopedJson(OFFICE_RHYTHM_STORAGE_KEY, nextBucket, "live", accountKey, storage);
}

export function removeStoredOfficeRhythm({
  accountKey,
  periodKey,
  storage,
}: {
  accountKey: string;
  periodKey: string;
  storage?: OfficeRhythmStorage;
}): boolean {
  const existing = readBucket(accountKey, storage);
  if (!(periodKey in existing)) return false;
  delete existing[periodKey];
  if (Object.keys(existing).length === 0) {
    return removeScopedKey(OFFICE_RHYTHM_STORAGE_KEY, "live", accountKey, storage);
  }
  return writeScopedJson(OFFICE_RHYTHM_STORAGE_KEY, existing, "live", accountKey, storage);
}
