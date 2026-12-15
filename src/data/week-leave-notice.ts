import { isPlanWeek, WORKING_DAY_COUNT } from "@/domain/rules/work-plan";
import type { PlanScope } from "./work-plans";

export const WEEK_LEAVE_NOTICE_KEY = "pofis:week-leave-notice:v1";

type ReadStorage = Pick<Storage, "getItem">;
type WriteStorage = Pick<Storage, "setItem">;
type RemoveStorage = Pick<Storage, "removeItem">;

function storageKey(scope: PlanScope, accountKey?: string | null): string {
  if (scope === "demo") return `demo:${WEEK_LEAVE_NOTICE_KEY}`;
  const trimmed = typeof accountKey === "string" ? accountKey.trim() : "";
  return trimmed ? `${WEEK_LEAVE_NOTICE_KEY}:${trimmed}` : WEEK_LEAVE_NOTICE_KEY;
}

function normalizeDays(values: readonly unknown[]): number[] {
  const seen = new Set<number>();
  for (const value of values) {
    if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value < WORKING_DAY_COUNT) {
      seen.add(value);
    }
  }
  return [...seen].sort((left, right) => left - right);
}

export function readDismissedWeekLeaveDays(
  week: string,
  scope: PlanScope = "live",
  accountKey?: string | null,
  storage?: ReadStorage,
): number[] | null {
  if (!isPlanWeek(week)) return null;
  try {
    const target = storage ?? localStorage;
    const raw = target.getItem(storageKey(scope, accountKey));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const record = parsed as { week?: unknown; days?: unknown };
    if (record.week !== week || !Array.isArray(record.days)) return null;
    return normalizeDays(record.days);
  } catch {
    return null;
  }
}

export function dismissWeekLeaveNotice(
  week: string,
  days: readonly number[],
  scope: PlanScope = "live",
  accountKey?: string | null,
  storage?: WriteStorage,
): number[] {
  const normalized = normalizeDays(days);
  if (!isPlanWeek(week)) return normalized;
  try {
    const target = storage ?? localStorage;
    target.setItem(storageKey(scope, accountKey), JSON.stringify({ week, days: normalized }));
  } catch {
    // Depolama yazılamazsa oturum içi durum yine güncellenir.
  }
  return normalized;
}

export function clearWeekLeaveNotice(
  scope: PlanScope = "live",
  storage?: RemoveStorage,
  accountKey?: string | null,
): void {
  try {
    const target = storage ?? localStorage;
    target.removeItem(storageKey(scope, accountKey));
  } catch {
    // Depolama erişilemiyorsa sessizce devam edilir.
  }
}
