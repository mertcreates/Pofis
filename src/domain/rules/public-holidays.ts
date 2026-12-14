import { isDateKey, weekDates, weekday } from "./calendar";

export type PublicHolidayKind = "full" | "half";

export type PublicHoliday = {
  readonly date: string;
  readonly name: string;
  readonly kind: PublicHolidayKind;
};

// 2026 ve 2027 Türkiye resmî tatil ve arife takvimi (yalnız YYYY-MM-DD İstanbul takvimi).
export const PUBLIC_HOLIDAYS: readonly PublicHoliday[] = Object.freeze([
  // 2026
  { date: "2026-01-01", name: "Yılbaşı", kind: "full" },
  { date: "2026-03-19", name: "Ramazan Bayramı Arifesi", kind: "half" },
  { date: "2026-03-20", name: "Ramazan Bayramı (1. Gün)", kind: "full" },
  { date: "2026-03-21", name: "Ramazan Bayramı (2. Gün)", kind: "full" },
  { date: "2026-03-22", name: "Ramazan Bayramı (3. Gün)", kind: "full" },
  { date: "2026-04-23", name: "Ulusal Egemenlik ve Çocuk Bayramı", kind: "full" },
  { date: "2026-05-01", name: "Emek ve Dayanışma Günü", kind: "full" },
  { date: "2026-05-19", name: "Atatürk’ü Anma, Gençlik ve Spor Bayramı", kind: "full" },
  { date: "2026-05-26", name: "Kurban Bayramı Arifesi", kind: "half" },
  { date: "2026-05-27", name: "Kurban Bayramı (1. Gün)", kind: "full" },
  { date: "2026-05-28", name: "Kurban Bayramı (2. Gün)", kind: "full" },
  { date: "2026-05-29", name: "Kurban Bayramı (3. Gün)", kind: "full" },
  { date: "2026-05-30", name: "Kurban Bayramı (4. Gün)", kind: "full" },
  { date: "2026-07-15", name: "Demokrasi ve Millî Birlik Günü", kind: "full" },
  { date: "2026-08-30", name: "Zafer Bayramı", kind: "full" },
  { date: "2026-10-28", name: "Cumhuriyet Bayramı Arifesi", kind: "half" },
  { date: "2026-10-29", name: "Cumhuriyet Bayramı", kind: "full" },
  // 2027
  { date: "2027-01-01", name: "Yılbaşı", kind: "full" },
  { date: "2027-03-08", name: "Ramazan Bayramı Arifesi", kind: "half" },
  { date: "2027-03-09", name: "Ramazan Bayramı (1. Gün)", kind: "full" },
  { date: "2027-03-10", name: "Ramazan Bayramı (2. Gün)", kind: "full" },
  { date: "2027-03-11", name: "Ramazan Bayramı (3. Gün)", kind: "full" },
  { date: "2027-04-23", name: "Ulusal Egemenlik ve Çocuk Bayramı", kind: "full" },
  { date: "2027-05-01", name: "Emek ve Dayanışma Günü", kind: "full" },
  { date: "2027-05-15", name: "Kurban Bayramı Arifesi", kind: "half" },
  { date: "2027-05-16", name: "Kurban Bayramı (1. Gün)", kind: "full" },
  { date: "2027-05-17", name: "Kurban Bayramı (2. Gün)", kind: "full" },
  { date: "2027-05-18", name: "Kurban Bayramı (3. Gün)", kind: "full" },
  { date: "2027-05-19", name: "Atatürk’ü Anma, Gençlik ve Spor Bayramı · Kurban Bayramı (4. Gün)", kind: "full" },
  { date: "2027-07-15", name: "Demokrasi ve Millî Birlik Günü", kind: "full" },
  { date: "2027-08-30", name: "Zafer Bayramı", kind: "full" },
  { date: "2027-10-28", name: "Cumhuriyet Bayramı Arifesi", kind: "half" },
  { date: "2027-10-29", name: "Cumhuriyet Bayramı", kind: "full" },
]);

const HOLIDAY_BY_DATE = new Map<string, PublicHoliday>(
  PUBLIC_HOLIDAYS.map(holiday => [holiday.date, holiday]),
);

export const PUBLIC_HOLIDAY_YEARS = Object.freeze([2026, 2027] as const);
export const PUBLIC_HOLIDAY_MIN_YEAR = PUBLIC_HOLIDAY_YEARS[0];
export const PUBLIC_HOLIDAY_MAX_YEAR = PUBLIC_HOLIDAY_YEARS[PUBLIC_HOLIDAY_YEARS.length - 1];

export function isPublicHolidayYearCovered(yearOrDate: number | string): boolean {
  const year = typeof yearOrDate === "number"
    ? (Number.isInteger(yearOrDate) ? yearOrDate : NaN)
    : isDateKey(yearOrDate)
      ? Number(yearOrDate.slice(0, 4))
      : NaN;
  return Number.isInteger(year) && year >= PUBLIC_HOLIDAY_MIN_YEAR && year <= PUBLIC_HOLIDAY_MAX_YEAR;
}

export function weekHolidayCoverageIssue(week: string): number | null {
  if (!isDateKey(week) || weekday(week) !== 0) return null;
  for (const date of weekDates(week).slice(0, 5)) {
    if (!isPublicHolidayYearCovered(date)) return Number(date.slice(0, 4));
  }
  return null;
}

const MAX_WEEK_HOLIDAY_CACHE = 256;
const EMPTY_WEEK_HOLIDAYS: Readonly<Partial<Record<number, PublicHoliday>>> = Object.freeze({});
const weekHolidaysCache = new Map<string, Readonly<Partial<Record<number, PublicHoliday>>>>();
const weekHolidayLeaveCache = new Map<string, { readonly full: readonly number[]; readonly half: readonly number[] }>();

function setBoundedHolidayCache<T>(cache: Map<string, T>, key: string, value: T) {
  if (cache.size >= MAX_WEEK_HOLIDAY_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

export function publicHolidayForDate(date: string): PublicHoliday | null {
  if (!isDateKey(date)) return null;
  return HOLIDAY_BY_DATE.get(date) ?? null;
}

export function weekPublicHolidays(week: string): Readonly<Partial<Record<number, PublicHoliday>>> {
  if (!isDateKey(week) || weekday(week) !== 0) return EMPTY_WEEK_HOLIDAYS;
  const cached = weekHolidaysCache.get(week);
  if (cached) return cached;
  const holidays: Partial<Record<number, PublicHoliday>> = {};
  const dates = weekDates(week);
  for (let day = 0; day < 5; day++) {
    const holiday = HOLIDAY_BY_DATE.get(dates[day]);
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
