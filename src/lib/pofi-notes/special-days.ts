import { publicHolidayForDate } from "@/domain/rules/public-holidays";

export type SpecialDayEntry = { note: string; sharedVariant?: string };

// Content scheduling metadata; the shared birthday note is explicit, not an engine exception.
export const SPECIAL_DAYS: Readonly<Record<string, SpecialDayEntry>> = {
  "01-01": { note: "new-year" },
  "02-14": { note: "small-heart" },
  "02-29": { note: "leap-day" },
  "03-12": { note: "paper-boat-arrives" },
  "04-01": { note: "april-fools" },
  "04-09": { note: "paper-boat-moves" },
  "04-23": { note: "children-day" },
  "05-01": { note: "labor-day" },
  "05-07": { note: "paper-boat-returns" },
  "05-19": { note: "youth-day" },
  "07-15": { note: "democracy-day" },
  "08-08": { note: "cat-day" },
  "08-30": { note: "victory-day" },
  "10-29": { note: "republic-day" },
  "11-10": { note: "ataturk-remembrance" },
  "12-08": { note: "little-star", sharedVariant: "v1" },
  "12-31": { note: "year-end" },
};

export const DYNAMIC_SPECIAL_DAYS: readonly SpecialDayEntry[] = [
  { note: "ramazan-feast" },
  { note: "kurban-feast" },
];

export function resolveHolidaySpecialDay(date: string): SpecialDayEntry | null {
  const holiday = publicHolidayForDate(date);
  if (!holiday || holiday.kind !== "full") return null;
  if (/Ramazan Bayramı \(1\. Gün\)/i.test(holiday.name)) {
    return DYNAMIC_SPECIAL_DAYS[0];
  }
  if (/Kurban Bayramı \(1\. Gün\)/i.test(holiday.name)) {
    return DYNAMIC_SPECIAL_DAYS[1];
  }
  return null;
}
