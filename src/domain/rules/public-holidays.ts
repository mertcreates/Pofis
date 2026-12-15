import { isDateKey, weekDates, weekday } from "./calendar";
import rawBundledCatalog from "./public-holidays.json";

export type PublicHolidayKind = "full" | "half";

export type PublicHoliday = {
  readonly date: string;
  readonly name: string;
  readonly kind: PublicHolidayKind;
};

export type PublicHolidayCatalog = {
  readonly schemaVersion: 1;
  readonly revision: number;
  readonly updatedAt: string;
  readonly years: readonly number[];
  readonly holidays: readonly PublicHoliday[];
};

const MIN_SUPPORTED_YEAR = 2020;
const MAX_SUPPORTED_YEAR = 2100;
const MAX_YEARS = 20;
const MAX_HOLIDAYS = 500;
const MAX_NAME_LENGTH = 160;

/** Validates and freezes a Türkiye public-holiday catalog JSON payload. */
export function parsePublicHolidayCatalog(raw: unknown): PublicHolidayCatalog {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Resmî tatil kataloğu nesne olmalı.");
  }
  const source = raw as Record<string, unknown>;
  if (source.schemaVersion !== 1) {
    throw new Error("Resmî tatil kataloğu schemaVersion alanı 1 olmalı.");
  }
  if (
    typeof source.revision !== "number" ||
    !Number.isSafeInteger(source.revision) ||
    source.revision < 1
  ) {
    throw new Error("Resmî tatil kataloğu revision alanı pozitif tam sayı olmalı.");
  }
  if (typeof source.updatedAt !== "string" || !isDateKey(source.updatedAt)) {
    throw new Error("Resmî tatil kataloğu updatedAt alanı geçerli YYYY-MM-DD tarihi olmalı.");
  }
  if (!Array.isArray(source.years) || source.years.length === 0 || source.years.length > MAX_YEARS) {
    throw new Error("Resmî tatil kataloğu years listesi geçersiz.");
  }

  const yearSet = new Set<number>();
  for (const year of source.years) {
    if (
      typeof year !== "number" ||
      !Number.isSafeInteger(year) ||
      year < MIN_SUPPORTED_YEAR ||
      year > MAX_SUPPORTED_YEAR
    ) {
      throw new Error("Resmî tatil kataloğundaki yıl değeri geçersiz.");
    }
    yearSet.add(year);
  }
  const years = Object.freeze([...yearSet].sort((left, right) => left - right));

  if (
    !Array.isArray(source.holidays) ||
    source.holidays.length === 0 ||
    source.holidays.length > MAX_HOLIDAYS
  ) {
    throw new Error("Resmî tatil kataloğu holidays listesi geçersiz.");
  }

  const seenDates = new Set<string>();
  const coveredYears = new Set<number>();
  const holidays: PublicHoliday[] = [];

  for (const item of source.holidays) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error("Resmî tatil kaydı nesne olmalı.");
    }
    const entry = item as Record<string, unknown>;
    if (typeof entry.date !== "string" || !isDateKey(entry.date)) {
      throw new Error("Resmî tatil tarihi geçerli YYYY-MM-DD olmalı.");
    }
    if (seenDates.has(entry.date)) {
      throw new Error(`Yinelenen resmî tatil tarihi: ${entry.date}`);
    }
    seenDates.add(entry.date);

    const holidayYear = Number(entry.date.slice(0, 4));
    if (!yearSet.has(holidayYear)) {
      throw new Error(`Resmî tatil yılı years listesinde yok: ${entry.date}`);
    }
    coveredYears.add(holidayYear);

    const name = typeof entry.name === "string" ? entry.name.trim() : "";
    if (!name || name.length > MAX_NAME_LENGTH) {
      throw new Error(`Resmî tatil adı geçersiz: ${entry.date}`);
    }
    if (entry.kind !== "full" && entry.kind !== "half") {
      throw new Error(`Resmî tatil türü full veya half olmalı: ${entry.date}`);
    }

    holidays.push(Object.freeze({ date: entry.date, name, kind: entry.kind }));
  }

  for (const year of years) {
    if (!coveredYears.has(year)) {
      throw new Error(`Resmî tatil yılı için kayıt eksik: ${year}`);
    }
  }

  holidays.sort((left, right) => (left.date < right.date ? -1 : left.date > right.date ? 1 : 0));

  return Object.freeze({
    schemaVersion: 1,
    revision: source.revision,
    updatedAt: source.updatedAt,
    years,
    holidays: Object.freeze(holidays),
  });
}

/** Returns whether `candidate` should replace `baseline` based on revision then update date. */
export function isPreferredPublicHolidayCatalog(
  candidate: PublicHolidayCatalog,
  baseline: PublicHolidayCatalog,
): boolean {
  if (candidate.revision !== baseline.revision) {
    return candidate.revision > baseline.revision;
  }
  return candidate.updatedAt >= baseline.updatedAt;
}

function catalogsEqual(left: PublicHolidayCatalog, right: PublicHolidayCatalog): boolean {
  if (left === right) return true;
  if (
    left.revision !== right.revision ||
    left.updatedAt !== right.updatedAt ||
    left.years.length !== right.years.length ||
    left.holidays.length !== right.holidays.length
  ) {
    return false;
  }
  for (let index = 0; index < left.years.length; index++) {
    if (left.years[index] !== right.years[index]) return false;
  }
  for (let index = 0; index < left.holidays.length; index++) {
    const a = left.holidays[index];
    const b = right.holidays[index];
    if (a.date !== b.date || a.name !== b.name || a.kind !== b.kind) return false;
  }
  return true;
}

export const BUNDLED_PUBLIC_HOLIDAY_CATALOG: PublicHolidayCatalog =
  parsePublicHolidayCatalog(rawBundledCatalog);

// Paketle birlikte gelen varsayılan Türkiye resmî tatil ve arife takvimi (yalnız YYYY-MM-DD İstanbul takvimi).
export const PUBLIC_HOLIDAYS: readonly PublicHoliday[] = BUNDLED_PUBLIC_HOLIDAY_CATALOG.holidays;
export const PUBLIC_HOLIDAY_YEARS: readonly number[] = BUNDLED_PUBLIC_HOLIDAY_CATALOG.years;
export const PUBLIC_HOLIDAY_MIN_YEAR = PUBLIC_HOLIDAY_YEARS[0];
export const PUBLIC_HOLIDAY_MAX_YEAR = PUBLIC_HOLIDAY_YEARS[PUBLIC_HOLIDAY_YEARS.length - 1];

let activeCatalog: PublicHolidayCatalog = BUNDLED_PUBLIC_HOLIDAY_CATALOG;
let activeHolidayByDate = new Map<string, PublicHoliday>(
  activeCatalog.holidays.map((holiday) => [holiday.date, holiday]),
);
let activeYearSet = new Set<number>(activeCatalog.years);
let catalogVersion = 0;
const listeners = new Set<() => void>();

const MAX_WEEK_HOLIDAY_CACHE = 256;
const EMPTY_WEEK_HOLIDAYS: Readonly<Partial<Record<number, PublicHoliday>>> = Object.freeze({});
const weekHolidaysCache = new Map<string, Readonly<Partial<Record<number, PublicHoliday>>>>();
const weekHolidayLeaveCache = new Map<
  string,
  { readonly full: readonly number[]; readonly half: readonly number[] }
>();

function setBoundedHolidayCache<T>(cache: Map<string, T>, key: string, value: T) {
  if (cache.size >= MAX_WEEK_HOLIDAY_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

function setActiveCatalog(next: PublicHolidayCatalog): boolean {
  if (catalogsEqual(activeCatalog, next)) return false;
  activeCatalog = next;
  activeHolidayByDate = new Map(next.holidays.map((holiday) => [holiday.date, holiday]));
  activeYearSet = new Set(next.years);
  weekHolidaysCache.clear();
  weekHolidayLeaveCache.clear();
  catalogVersion++;
  for (const listener of [...listeners]) {
    listener();
  }
  return true;
}

export function getPublicHolidayCatalog(): PublicHolidayCatalog {
  return activeCatalog;
}

export function getPublicHolidays(): readonly PublicHoliday[] {
  return activeCatalog.holidays;
}

export function getPublicHolidayYears(): readonly number[] {
  return activeCatalog.years;
}

export function getPublicHolidayCatalogVersion(): number {
  return catalogVersion;
}

/** Validates and swaps the active in-memory public holiday catalog, notifying subscribers on change. */
export function applyPublicHolidayCatalog(catalog: PublicHolidayCatalog): boolean {
  return setActiveCatalog(parsePublicHolidayCatalog(catalog));
}

/** Restores the bundled offline public holiday catalog (primarily for tests). */
export function resetPublicHolidayCatalog(): void {
  setActiveCatalog(BUNDLED_PUBLIC_HOLIDAY_CATALOG);
}

export function subscribePublicHolidays(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isPublicHolidayYearCovered(yearOrDate: number | string): boolean {
  const year =
    typeof yearOrDate === "number"
      ? Number.isInteger(yearOrDate)
        ? yearOrDate
        : NaN
      : isDateKey(yearOrDate)
        ? Number(yearOrDate.slice(0, 4))
        : NaN;
  return Number.isInteger(year) && activeYearSet.has(year);
}

export function weekHolidayCoverageIssue(week: string): number | null {
  if (!isDateKey(week) || weekday(week) !== 0) return null;
  for (const date of weekDates(week).slice(0, 5)) {
    if (!isPublicHolidayYearCovered(date)) return Number(date.slice(0, 4));
  }
  return null;
}

export function publicHolidayForDate(date: string): PublicHoliday | null {
  if (!isDateKey(date)) return null;
  return activeHolidayByDate.get(date) ?? null;
}

export function weekPublicHolidays(week: string): Readonly<Partial<Record<number, PublicHoliday>>> {
  if (!isDateKey(week) || weekday(week) !== 0) return EMPTY_WEEK_HOLIDAYS;
  const cached = weekHolidaysCache.get(week);
  if (cached) return cached;
  const holidays: Partial<Record<number, PublicHoliday>> = {};
  const dates = weekDates(week);
  for (let day = 0; day < 5; day++) {
    const holiday = activeHolidayByDate.get(dates[day]);
    if (holiday) holidays[day] = holiday;
  }
  const frozen = Object.freeze(holidays);
  setBoundedHolidayCache(weekHolidaysCache, week, frozen);
  return frozen;
}

export function weekHolidayLeaveDays(week: string): { full: number[]; half: number[] } {
  const cached = weekHolidayLeaveCache.get(week);
  if (cached) return { full: [...cached.full], half: [...cached.half] };
  const holidays = weekPublicHolidays(week);
  const full: number[] = [];
  const half: number[] = [];
  for (let day = 0; day < 5; day++) {
    const holiday = holidays[day];
    if (!holiday) continue;
    if (holiday.kind === "full") full.push(day);
    else half.push(day);
  }
  setBoundedHolidayCache(weekHolidayLeaveCache, week, {
    full: Object.freeze([...full]),
    half: Object.freeze([...half]),
  });
  return { full, half };
}
