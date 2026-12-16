import { addDays, isDateKey, weekStart, weekDates, weekday } from "./calendar";

export const RECENT_SPECIAL_CARRY_DAYS = 3;

function isSpecialMatch(date: string, specialDates: readonly string[]): boolean {
  return specialDates.includes(date) || specialDates.includes(date.slice(5));
}

export function isNotebookDate(
  date: string,
  specialDates: readonly string[],
): boolean {
  return (
    isDateKey(date) &&
    (weekday(date) < 5 || isSpecialMatch(date, specialDates))
  );
}

export function pofiNotebookDates(
  today: string,
  specialDates: readonly string[],
): string[] {
  if (!isDateKey(today)) return [];
  const start = weekStart(today);
  const carryStart = addDays(today, -RECENT_SPECIAL_CARRY_DAYS);
  const result: string[] = [];

  for (let d = carryStart; d < start; d = addDays(d, 1)) {
    if (isSpecialMatch(d, specialDates)) {
      result.push(d);
    }
  }

  for (const date of weekDates(start)) {
    if (date <= today && isNotebookDate(date, specialDates)) {
      result.push(date);
    }
  }

  return result;
}

export function defaultNotebookDate(
  today: string,
  dates: readonly string[],
): string {
  if (dates.includes(today)) return today;
  return dates.filter((date) => weekday(date) < 5).at(-1) ?? dates.at(-1) ?? today;
}
