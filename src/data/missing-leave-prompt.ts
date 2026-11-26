import { isDateKey, weekStart } from "@/domain/rules/calendar";
import type { PlanScope } from "./work-plans";

export const MISSING_LEAVE_PROMPT_KEY = "pofis:missing-leave-prompt:v1";

type PromptStorage = Pick<Storage, "getItem" | "setItem">;

function storageKey(scope: PlanScope): string {
  return scope === "demo" ? `demo:${MISSING_LEAVE_PROMPT_KEY}` : MISSING_LEAVE_PROMPT_KEY;
}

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
  storage?: PromptStorage,
): string[] {
  try {
    const target = storage ?? localStorage;
    const raw = target.getItem(storageKey(scope));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return [];
    const record = parsed as { week?: unknown; dates?: unknown };
    if (record.week !== week || !Array.isArray(record.dates)) return [];
    return normalizeDates(week, record.dates);
  } catch {
    return [];
  }
}

export function markPromptedMissingDates(
  week: string,
  dates: readonly string[],
  scope: PlanScope = "live",
  storage?: PromptStorage,
): string[] {
  const target = (() => {
    try {
      return storage ?? localStorage;
    } catch {
      return undefined;
    }
  })();
  const existing = target ? readPromptedMissingDates(week, scope, target) : [];
  const merged = normalizeDates(week, [...existing, ...dates]);
  if (target) {
    try {
      target.setItem(storageKey(scope), JSON.stringify({ week, dates: merged }));
    } catch {
      // Depolama yazılamazsa oturum içi bellek yine tekrar açılmayı önler.
    }
  }
  return merged;
}

export function clearPromptedMissingDates(
  scope: PlanScope = "live",
  storage?: Pick<Storage, "removeItem">,
): void {
  try {
    const target = storage ?? localStorage;
    target.removeItem(storageKey(scope));
  } catch {
    // Depolama erişilemiyorsa sessizce devam edilir.
  }
}
