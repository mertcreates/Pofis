import { ui } from "../lib/ui-text.js";
import { TIME_ZONE, addDays } from "./rules/calendar";

const USE_FIXED_TR_OFFSET = TIME_ZONE === "Europe/Istanbul";
const FIXED_TR_OFFSET_MS = 3 * 3600 * 1000;
const FIXED_TR_OFFSET_FROM_UTC_MS = Date.UTC(2016, 9, 30);
const MAX_FAST_TR_UTC_MS = 8_640_000_000_000_000 - FIXED_TR_OFFSET_MS;
const MAX_OUTPUT_CACHE = 512;

const dateFormatters = new Map<string, Intl.DateTimeFormat>();
const formattedDateCache = new Map<string, string>();
const weekLabelCache = new Map<string, string>();

const DEFAULT_DATE_OPTIONS: Intl.DateTimeFormatOptions = { day: "numeric", month: "long" };

const defaultDateFormatter = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  timeZone: TIME_ZONE,
});
const defaultDateYearFormatter = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: TIME_ZONE,
});
const shortWeekFormatter = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  timeZone: TIME_ZONE,
});
const shortWeekYearFormatter = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: TIME_ZONE,
});
const clockFormatter = new Intl.DateTimeFormat("tr-TR", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZone: TIME_ZONE,
});
const minuteFormatter = new Intl.DateTimeFormat("tr-TR", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: TIME_ZONE,
});

const KNOWN_FORMAT_KEYS = new Set([
  "year",
  "month",
  "day",
  "weekday",
  "hour",
  "minute",
  "second",
]);

function optionsKey(options: Intl.DateTimeFormatOptions): string {
  const keys = Object.keys(options);
  for (let i = 0; i < keys.length; i++) {
    if (!KNOWN_FORMAT_KEYS.has(keys[i])) {
      return JSON.stringify(
        Object.entries(options).sort(([a], [b]) => a.localeCompare(b)),
      );
    }
  }
  return `${options.year ?? ""}|${options.month ?? ""}|${options.day ?? ""}|${options.weekday ?? ""}|${options.hour ?? ""}|${options.minute ?? ""}|${options.second ?? ""}`;
}

function dateFormatter(options: Intl.DateTimeFormatOptions): [string, Intl.DateTimeFormat] {
  if (options === DEFAULT_DATE_OPTIONS) {
    return ["|long|numeric||||", defaultDateFormatter];
  }
  if (options.day === "numeric" && options.weekday === undefined && options.hour === undefined &&
      options.minute === undefined && options.second === undefined && Object.keys(options).every(k => KNOWN_FORMAT_KEYS.has(k))) {
    if (options.month === "long" && options.year === undefined) {
      return ["|long|numeric||||", defaultDateFormatter];
    }
    if (options.month === "long" && options.year === "numeric") {
      return ["numeric|long|numeric||||", defaultDateYearFormatter];
    }
    if (options.month === "short" && options.year === undefined) {
      return ["|short|numeric||||", shortWeekFormatter];
    }
    if (options.month === "short" && options.year === "numeric") {
      return ["numeric|short|numeric||||", shortWeekYearFormatter];
    }
  }
  const key = optionsKey(options);
  let formatter = dateFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("tr-TR", {
      ...options,
      timeZone: TIME_ZONE,
    });
    // Bound the cache if callers introduce additional format combinations.
    if (dateFormatters.size >= 32) dateFormatters.clear();
    dateFormatters.set(key, formatter);
  }
  return [key, formatter];
}

function setBounded(cache: Map<string, string>, key: string, value: string) {
  if (cache.size >= MAX_OUTPUT_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

function isDifferentYear(date: string, today: string): boolean {
  return date.slice(0, 4) !== today.slice(0, 4);
}

function twoDigits(value: number): string {
  return value < 10 ? `0${value}` : `${value}`;
}

export function formatDate(
  date: string,
  options: Intl.DateTimeFormatOptions = DEFAULT_DATE_OPTIONS,
): string {
  const [key, formatter] = dateFormatter(options);
  const cacheKey = `${date}\0${key}`;
  const cached = formattedDateCache.get(cacheKey);
  if (cached !== undefined) return cached;
  const formatted = formatter.format(new Date(`${date}T12:00:00Z`));
  setBounded(formattedDateCache, cacheKey, formatted);
  return formatted;
}

export function formatDateTime(
  timestamp: number,
  options: Intl.DateTimeFormatOptions,
): string {
  return dateFormatter(options)[1].format(timestamp);
}

export function formatDateLabel(date: string, today: string): string {
  if (!isDifferentYear(date, today)) {
    const cacheKey = `${date}\0|long|numeric||||`;
    const cached = formattedDateCache.get(cacheKey);
    if (cached !== undefined) return cached;
    const formatted = defaultDateFormatter.format(new Date(`${date}T12:00:00Z`));
    setBounded(formattedDateCache, cacheKey, formatted);
    return formatted;
  }
  const cacheKey = `${date}\0numeric|long|numeric||||`;
  const cached = formattedDateCache.get(cacheKey);
  if (cached !== undefined) return cached;
  const formatted = defaultDateYearFormatter.format(new Date(`${date}T12:00:00Z`));
  setBounded(formattedDateCache, cacheKey, formatted);
  return formatted;
}

export function weekLabel(
  start: string,
  short = false,
  today?: string,
): string {
  const end = addDays(start, 6);
  const showYear =
    Boolean(today && (isDifferentYear(start, today) || isDifferentYear(end, today)));
  const cacheKey = `${start}|${short ? 1 : 0}|${showYear ? 1 : 0}`;
  const cached = weekLabelCache.get(cacheKey);
  if (cached !== undefined) return cached;
  const formatter = short
    ? (showYear ? shortWeekYearFormatter : shortWeekFormatter)
    : (showYear ? defaultDateYearFormatter : defaultDateFormatter);
  const label = formatter
    .formatRange(new Date(`${start}T12:00:00Z`), new Date(`${end}T12:00:00Z`))
    .replace(/\s+/g, " ");
  // ICU versions use different range spacing on the server and in browsers.
  setBounded(weekLabelCache, cacheKey, label);
  return label;
}

export function formatClock(at: number | null, seconds = true): string {
  if (at === null || !Number.isFinite(at) || Math.abs(at) > 8_640_000_000_000_000) {
    return ui.time.empty;
  }
  if (USE_FIXED_TR_OFFSET && at >= FIXED_TR_OFFSET_FROM_UTC_MS && at <= MAX_FAST_TR_UTC_MS) {
    const totalSeconds = Math.floor((at + FIXED_TR_OFFSET_MS) / 1000);
    const daySeconds = totalSeconds % 86400;
    const hours = Math.floor(daySeconds / 3600);
    const minutes = Math.floor((daySeconds % 3600) / 60);
    if (!seconds) return `${twoDigits(hours)}:${twoDigits(minutes)}`;
    const secs = daySeconds % 60;
    return `${twoDigits(hours)}:${twoDigits(minutes)}:${twoDigits(secs)}`;
  }
  return (seconds ? clockFormatter : minuteFormatter).format(at);
}

export function durationParts(seconds: number): {
  hours: number;
  minutes: number;
  seconds: number;
} {
  const total = Math.max(0, Math.floor(seconds));
  return {
    hours: Math.floor(total / 3600),
    minutes: Math.floor(total / 60) % 60,
    seconds: total % 60,
  };
}

export function durationText(seconds: number, includeSeconds = true): string {
  const p = durationParts(seconds);
  const parts = [];
  if (p.hours > 0) parts.push(`${p.hours} ${ui.units.hour}`);
  if (p.minutes > 0) parts.push(`${p.minutes} ${ui.units.minute}`);
  if (includeSeconds && p.seconds > 0) parts.push(`${p.seconds} ${ui.units.second}`);
  return parts.join(" ") || `0 ${includeSeconds ? ui.units.second : ui.units.minute}`;
}

export function durationClock(seconds: number): string {
  const p = durationParts(seconds);
  return [p.hours, p.minutes, p.seconds]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
