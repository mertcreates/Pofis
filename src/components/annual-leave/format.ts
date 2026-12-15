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

export function formatShortDate(iso: string | null): string {
  const parts = parseIsoDateParts(iso);
  if (!parts) return ui.time.empty;
  return `${parts.day} ${SHORT_MONTHS[parts.month - 1]} ${parts.year}`;
}

export function formatShortDateRange(startDate: string, endDate: string): string {
  const start = parseIsoDateParts(startDate);
  const end = parseIsoDateParts(endDate);
  if (!start || !end) {
    const startLabel = formatShortDate(startDate);
    if (startDate === endDate) return startLabel;
    return `${startLabel} – ${formatShortDate(endDate)}`;
  }

  const startMonth = SHORT_MONTHS[start.month - 1];
  const endMonth = SHORT_MONTHS[end.month - 1];

  if (start.year === end.year && start.month === end.month && start.day === end.day) {
    return `${start.day} ${startMonth} ${start.year}`;
  }
  if (start.year === end.year && start.month === end.month) {
    return `${start.day}–${end.day} ${startMonth} ${start.year}`;
  }
  if (start.year === end.year) {
    return `${start.day} ${startMonth} – ${end.day} ${endMonth} ${start.year}`;
  }
  return `${start.day} ${startMonth} ${start.year} – ${end.day} ${endMonth} ${end.year}`;
}

/** Formats sorted unique `YYYY-MM-DD` dates by collapsing consecutive runs into compact ranges. */
export function formatCompactDateList(dates: readonly string[]): string {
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
      ranges.push(formatShortDateRange(runStart, runEnd));
      runStart = current;
      runEnd = current;
    }
  }
  ranges.push(formatShortDateRange(runStart, runEnd));

  return ranges.join(", ");
}

export function formatLeaveTypeLabel(raw: string): string {
  const clean = raw.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const isAllUpper = clean === clean.toLocaleUpperCase("tr-TR") && clean !== clean.toLocaleLowerCase("tr-TR");
  if (!isAllUpper) return clean;

  return clean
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
  if (diffDays < 30) return `${diffDays} gün kaldı`;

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

  if (years > 0 && months > 0) return `${years} yıl ${months} ay kaldı`;
  if (years > 0) return `${years} yıl kaldı`;
  if (months > 0 && days > 0) return `${months} ay ${days} gün kaldı`;
  if (months > 0) return `${months} ay kaldı`;
  return `${diffDays} gün kaldı`;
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
