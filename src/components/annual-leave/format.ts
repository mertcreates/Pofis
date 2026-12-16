import { addDays, isDateKey } from "@/domain/rules/calendar";
import { ui } from "@/lib/ui-text.js";

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export const SHORT_MONTHS = [
  "Oca",
  "Şub",
  "Mar",
  "Nis",
  "May",
  "Haz",
  "Tem",
  "Ağu",
  "Eyl",
  "Eki",
  "Kas",
  "Ara",
] as const;

export const SHORT_WEEKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cmt", "Paz"] as const;

const UPPERCASE_ACRONYMS = new Set(["ÖHT", "TRT", "SGK", "İK", "İSG", "KHK", "DMK", "TV", "AŞ"]);
const LOWERCASE_CONJUNCTIONS = new Set(["ve", "ile", "için", "veya"]);

function parseIsoDateParts(iso: string | null): { year: number; month: number; day: number } | null {
  if (!iso) return null;
  const match = ISO_DATE_RE.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) {
    return null;
  }
  return { year, month, day };
}

export function formatDays(value: number): string {
  return Number.isInteger(value)
    ? String(value)
    : value.toLocaleString("tr-TR", { maximumFractionDigits: 2 });
}

export function formatShortDate(iso: string | null, referenceYear?: number): string {
  const parts = parseIsoDateParts(iso);
  if (!parts) return ui.time.empty;
  if (referenceYear !== undefined && parts.year === referenceYear) {
    return `${parts.day} ${SHORT_MONTHS[parts.month - 1]}`;
  }
  return `${parts.day} ${SHORT_MONTHS[parts.month - 1]} ${parts.year}`;
}

export function formatShortDateRange(
  startDate: string,
  endDate: string,
  referenceYear?: number,
): string {
  const start = parseIsoDateParts(startDate);
  const end = parseIsoDateParts(endDate);
  if (!start || !end) {
    const startLabel = formatShortDate(startDate, referenceYear);
    if (startDate === endDate) return startLabel;
    return `${startLabel} – ${formatShortDate(endDate, referenceYear)}`;
  }

  const startMonth = SHORT_MONTHS[start.month - 1];
  const endMonth = SHORT_MONTHS[end.month - 1];
  const omitYear =
    referenceYear !== undefined && start.year === referenceYear && end.year === referenceYear;

  if (start.year === end.year && start.month === end.month && start.day === end.day) {
    return omitYear ? `${start.day} ${startMonth}` : `${start.day} ${startMonth} ${start.year}`;
  }
  if (start.year === end.year && start.month === end.month) {
    return omitYear
      ? `${start.day}–${end.day} ${startMonth}`
      : `${start.day}–${end.day} ${startMonth} ${start.year}`;
  }
  if (start.year === end.year) {
    return omitYear
      ? `${start.day} ${startMonth} – ${end.day} ${endMonth}`
      : `${start.day} ${startMonth} – ${end.day} ${endMonth} ${start.year}`;
  }
  return `${start.day} ${startMonth} ${start.year} – ${end.day} ${endMonth} ${end.year}`;
}

/** Formats sorted unique `YYYY-MM-DD` dates by collapsing consecutive runs into compact ranges. */
export function formatCompactDateList(dates: readonly string[], referenceYear?: number): string {
  const uniqueSorted = [...new Set(dates.filter((date) => isDateKey(date)))].sort();
  if (uniqueSorted.length === 0) return "";

  const ranges: string[] = [];
  let runStart = uniqueSorted[0];
  let runEnd = uniqueSorted[0];

  for (let index = 1; index < uniqueSorted.length; index++) {
    const current = uniqueSorted[index];
    if (addDays(runEnd, 1) === current) {
      runEnd = current;
    } else {
      ranges.push(formatShortDateRange(runStart, runEnd, referenceYear));
      runStart = current;
      runEnd = current;
    }
  }
  ranges.push(formatShortDateRange(runStart, runEnd, referenceYear));

  return ranges.join(", ");
}

export function formatLeaveTypeLabel(raw: string): string {
  const clean = raw.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const stripped = clean.replace(/^ÖHT\s+/iu, "").trim();
  const normalized = stripped || clean;
  const isAllUpper =
    normalized === normalized.toLocaleUpperCase("tr-TR") &&
    normalized !== normalized.toLocaleLowerCase("tr-TR");
  if (!isAllUpper) return normalized;

  return normalized
    .split(" ")
    .map((word, index) => {
      if (UPPERCASE_ACRONYMS.has(word)) return word;
      const lower = word.toLocaleLowerCase("tr-TR");
      if (index > 0 && LOWERCASE_CONJUNCTIONS.has(lower)) return lower;
      return `${lower.charAt(0).toLocaleUpperCase("tr-TR")}${lower.slice(1)}`;
    })
    .join(" ");
}

export function formatNextEarnCountdown(nextEarnDate: string | null, today?: string): string {
  const target = parseIsoDateParts(nextEarnDate);
  const now = parseIsoDateParts(today ?? null);
  if (!target || !now) return "";

  const targetMs = Date.UTC(target.year, target.month - 1, target.day);
  const todayMs = Date.UTC(now.year, now.month - 1, now.day);
  const diffDays = Math.round((targetMs - todayMs) / 86_400_000);
  if (diffDays < 0) return "";
  if (diffDays === 0) return "Bugün";
  if (diffDays === 1) return "Yarın";
  if (diffDays < 30) return `${diffDays} gün`;

  let years = target.year - now.year;
  let months = target.month - now.month;
  let days = target.day - now.day;
  if (days < 0) {
    months -= 1;
    const prevMonthDays = new Date(Date.UTC(target.year, target.month - 1, 0)).getUTCDate();
    days += prevMonthDays;
  }
  if (months < 0) {
    years -= 1;
    months += 12;
  }

  const parts: string[] = [];
  if (years > 0) parts.push(`${years} yıl`);
  if (months > 0) parts.push(`${months} ay`);
  if (days > 0) parts.push(`${days} gün`);
  return parts.length > 0 ? parts.join(" ") : `${diffDays} gün`;
}

export function formatRelativeStart(startDate: string, endDate: string, today?: string): string {
  const start = parseIsoDateParts(startDate);
  const end = parseIsoDateParts(endDate);
  const now = parseIsoDateParts(today ?? null);
  if (!start || !end || !now) return "";

  const startMs = Date.UTC(start.year, start.month - 1, start.day);
  const endMs = Date.UTC(end.year, end.month - 1, end.day);
  const todayMs = Date.UTC(now.year, now.month - 1, now.day);
  if (endMs < todayMs) return "";
  if (todayMs >= startMs && todayMs <= endMs) return ui.annualLeave.upcomingOngoing;

  const diffDays = Math.round((startMs - todayMs) / 86_400_000);
  if (diffDays === 0) return ui.annualLeave.upcomingToday;
  if (diffDays === 1) return ui.annualLeave.upcomingTomorrow;
  if (diffDays > 1) return ui.annualLeave.upcomingInDays(diffDays);
  return "";
}

export function recordYear(iso: string): string | null {
  const match = ISO_DATE_RE.exec(iso);
  return match ? match[1] : null;
}
