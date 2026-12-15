import { isPlanWeek, WORKING_DAY_COUNT } from "@/domain/rules/work-plan";
import {
  readScopedJson,
  removeScopedKey,
  writeScopedJson,
  type ReadStorage,
  type RemoveStorage,
  type WriteStorage,
} from "./scoped-storage";
import type { PlanScope } from "./work-plans";

const WEEK_LEAVE_NOTICE_KEY = "pofis:week-leave-notice:v1";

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
  const parsed = readScopedJson(WEEK_LEAVE_NOTICE_KEY, scope, accountKey, storage);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as { week?: unknown; days?: unknown };
  if (record.week !== week || !Array.isArray(record.days)) return null;
  return normalizeDays(record.days);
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
  writeScopedJson(WEEK_LEAVE_NOTICE_KEY, { week, days: normalized }, scope, accountKey, storage);
  return normalized;
}

export function clearWeekLeaveNotice(
  scope: PlanScope = "live",
  storage?: RemoveStorage,
  accountKey?: string | null,
): void {
  removeScopedKey(WEEK_LEAVE_NOTICE_KEY, scope, accountKey, storage);
}
