import { isDateKey, weekStart } from "@/domain/rules/calendar";
import {
  readScopedJson,
  removeScopedKey,
  writeScopedJson,
  type ReadStorage,
  type RemoveStorage,
  type WriteStorage,
} from "./scoped-storage";
import type { PlanScope } from "./work-plans";

export const MISSING_LEAVE_PROMPT_KEY = "pofis:missing-leave-prompt:v1";

function normalizeDates(week: string, values: readonly unknown[]): string[] {
  const valid = new Set<string>();
  for (const value of values) {
    if (isDateKey(value) && weekStart(value) === week) valid.add(value);
  }
  return [...valid].sort();
}

export function readPromptedMissingDates(
  week: string,
  scope: PlanScope = "live",
  storage?: ReadStorage,
): string[] {
  const parsed = readScopedJson(MISSING_LEAVE_PROMPT_KEY, scope, undefined, storage);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return [];
  const record = parsed as { week?: unknown; dates?: unknown };
  if (record.week !== week || !Array.isArray(record.dates)) return [];
  return normalizeDates(week, record.dates);
}

export function markPromptedMissingDates(
  week: string,
  dates: readonly string[],
  scope: PlanScope = "live",
  storage?: ReadStorage & WriteStorage,
): string[] {
  const existing = readPromptedMissingDates(week, scope, storage);
  const merged = normalizeDates(week, [...existing, ...dates]);
  writeScopedJson(MISSING_LEAVE_PROMPT_KEY, { week, dates: merged }, scope, undefined, storage);
  return merged;
}

export function clearPromptedMissingDates(
  scope: PlanScope = "live",
  storage?: RemoveStorage,
): void {
  removeScopedKey(MISSING_LEAVE_PROMPT_KEY, scope, undefined, storage);
}
