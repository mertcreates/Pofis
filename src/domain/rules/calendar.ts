import { ui } from "../../lib/ui-text.js";
export const TIME_ZONE = "Europe/Istanbul";
// Guarded so policy-consumer tests overriding TIME_ZONE still use Intl.
const USE_FIXED_TR_OFFSET = TIME_ZONE === "Europe/Istanbul";
const FIXED_TR_OFFSET_MS = 3 * 3600 * 1000;
// Turkey adopted permanent UTC+3 on 2016-09-07; last DST transition was 2016-03-27.
const FIXED_TR_OFFSET_FROM_DATE = "2016-10-30";
const FIXED_TR_OFFSET_FROM_UTC_MS = Date.UTC(2016, 9, 30);
const MAX_FAST_TR_UTC_MS = 8_640_000_000_000_000 - FIXED_TR_OFFSET_MS;
const DAYS_IN_MONTH = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const dateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const zonedFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function parseDigits2(value: string, offset: number): number {
  const d0 = value.charCodeAt(offset) - 48;
  const d1 = value.charCodeAt(offset + 1) - 48;
  if (d0 < 0 || d0 > 9 || d1 < 0 || d1 > 9) return -1;
  return d0 * 10 + d1;
}

function parseDigits4(value: string, offset: number): number {
  const hi = parseDigits2(value, offset);
  const lo = parseDigits2(value, offset + 2);
  if (hi < 0 || lo < 0) return -1;
  return hi * 100 + lo;
}

function parseDateParts(value: unknown): [number, number, number] | null {
  if (
    typeof value !== "string" ||
    value.length !== 10 ||
    value.charCodeAt(4) !== 45 ||
    value.charCodeAt(7) !== 45
  )
    return null;
  const year = parseDigits4(value, 0);
  const month = parseDigits2(value, 5);
  const day = parseDigits2(value, 8);
  if (year < 0 || month < 1 || month > 12 || day < 1) return null;
  const maxDay =
    month === 2 && (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0))
      ? 29
      : DAYS_IN_MONTH[month];
  return day <= maxDay ? [year, month, day] : null;
}

function formatYmd(year: number, month: number, day: number): string {
  const y = year < 1000 ? String(year).padStart(4, "0") : String(year);
  const m = month < 10 ? `0${month}` : String(month);
  const d = day < 10 ? `0${day}` : String(day);
  return `${y}-${m}-${d}`;
}

export function sourceTimestamp(
  date: string,
  clock: string | null,
): number | null {
  if (!clock) return null;
  const parts = parseDateParts(date);
  const sec = secondsOf(clock);
  if (!parts || sec === null) return null;
  if (USE_FIXED_TR_OFFSET && date >= FIXED_TR_OFFSET_FROM_DATE) {
    return (
      Date.UTC(parts[0], parts[1] - 1, parts[2]) +
      sec * 1000 -
      FIXED_TR_OFFSET_MS
    );
  }
  const local = Date.parse(`${date}T${clock}Z`);
  let candidate = local;
  // Resolve the offset at the actual instant; skipped local clocks never match.
  for (let attempt = 0; attempt < 3; attempt++) {
    const parts = zonedFormatter.formatToParts(candidate);
    const part = (name: string) =>
      parts.find((item) => item.type === name)!.value;
    const formatted = Date.parse(
      `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}:${part("second")}Z`,
    );
    if (formatted === local) return candidate;
    candidate += local - formatted;
  }
  return null;
}

export function dateKey(at: Date | number): string {
  const ms = at instanceof Date ? at.getTime() : at;
  if (
    USE_FIXED_TR_OFFSET &&
    typeof ms === "number" &&
    Number.isFinite(ms) &&
    ms >= FIXED_TR_OFFSET_FROM_UTC_MS &&
    ms <= MAX_FAST_TR_UTC_MS
  ) {
    const d = new Date(ms + FIXED_TR_OFFSET_MS);
    const y = d.getUTCFullYear();
    if (y >= 0 && y <= 9999) {
      return formatYmd(y, d.getUTCMonth() + 1, d.getUTCDate());
    }
  }
  const parts = dateFormatter.formatToParts(at);
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function isDateKey(value: unknown): value is string {
  return parseDateParts(value) !== null;
}

export function addDays(date: string, days: number): string {
  const parts = parseDateParts(date);
  if (!parts || !Number.isInteger(days))
    throw new Error(ui.validationErrors.calendarDay);
  const at =
    parts[0] >= 100
      ? new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + days))
      : (() => {
          const d = new Date(0);
          d.setUTCFullYear(parts[0], parts[1] - 1, parts[2] + days);
          return d;
        })();
  const year = at.getUTCFullYear();
  return year >= 0 && year <= 9999
    ? formatYmd(year, at.getUTCMonth() + 1, at.getUTCDate())
    : at.toISOString().slice(0, 10);
}

export function weekday(date: string): number {
  const parts = parseDateParts(date);
  if (!parts) throw new Error(ui.validationErrors.calendarDay);
  if (parts[0] >= 100) {
    const dayNum = Math.floor(
      Date.UTC(parts[0], parts[1] - 1, parts[2]) / 86_400_000,
    );
    return (((dayNum + 3) % 7) + 7) % 7;
  }
  const d = new Date(0);
  d.setUTCFullYear(parts[0], parts[1] - 1, parts[2]);
  return (d.getUTCDay() + 6) % 7;
}

export function weekStart(date: string): string {
  return addDays(date, -weekday(date));
}
export function weekDates(start: string): string[] {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

const sourceClockFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
export function clockSeconds(at: Date | number): number | null {
  const ms = at instanceof Date ? at.getTime() : at;
  if (
    USE_FIXED_TR_OFFSET &&
    typeof ms === "number" &&
    Number.isFinite(ms) &&
    ms >= FIXED_TR_OFFSET_FROM_UTC_MS &&
    ms <= MAX_FAST_TR_UTC_MS
  ) {
    const shiftedSec = Math.floor((ms + FIXED_TR_OFFSET_MS) / 1000);
    return ((shiftedSec % 86400) + 86400) % 86400;
  }
  return secondsOf(sourceClockFormatter.format(at));
}
export function secondsOf(time: unknown): number | null {
  if (
    typeof time !== "string" ||
    time.length !== 8 ||
    time.charCodeAt(2) !== 58 ||
    time.charCodeAt(5) !== 58
  )
    return null;
  const hours = parseDigits2(time, 0);
  const minutes = parseDigits2(time, 3);
  const seconds = parseDigits2(time, 6);
  if (
    hours < 0 ||
    hours > 23 ||
    minutes < 0 ||
    minutes > 59 ||
    seconds < 0 ||
    seconds > 59
  )
    return null;
  return hours * 3600 + minutes * 60 + seconds;
}
