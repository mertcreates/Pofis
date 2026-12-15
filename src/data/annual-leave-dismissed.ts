import {
  normalizeStringIds,
  readScopedJson,
  removeScopedKey,
  writeScopedJson,
  type ReadStorage,
  type RemoveStorage,
  type WriteStorage,
} from "./scoped-storage";
import type { PlanScope } from "./work-plans";

const ANNUAL_LEAVE_DISMISSED_KEY = "pofis:annual-leave-dismissed:v1";
const MAX_DISMISSED_IDS = 500;

export function readDismissedLeaveIds(
  scope: PlanScope = "live",
  accountKey?: string | null,
  storage?: ReadStorage,
): string[] {
  const parsed = readScopedJson(ANNUAL_LEAVE_DISMISSED_KEY, scope, accountKey, storage);
  return Array.isArray(parsed) ? normalizeStringIds(parsed, "last") : [];
}

export function dismissLeaveSuggestionId(
  id: string,
  scope: PlanScope = "live",
  accountKey?: string | null,
  storage?: ReadStorage & WriteStorage,
): string[] {
  const trimmed = typeof id === "string" ? id.trim() : "";
  const existing = readDismissedLeaveIds(scope, accountKey, storage);
  if (!trimmed) return existing;
  const next = normalizeStringIds([...existing, trimmed], "last").slice(-MAX_DISMISSED_IDS);
  writeScopedJson(ANNUAL_LEAVE_DISMISSED_KEY, next, scope, accountKey, storage);
  return next;
}

export function undismissLeaveSuggestionId(
  id: string,
  scope: PlanScope = "live",
  accountKey?: string | null,
  storage?: ReadStorage & WriteStorage,
): string[] {
  const trimmed = typeof id === "string" ? id.trim() : "";
  const existing = readDismissedLeaveIds(scope, accountKey, storage);
  if (!trimmed || !existing.includes(trimmed)) return existing;
  const next = existing.filter((item) => item !== trimmed);
  writeScopedJson(ANNUAL_LEAVE_DISMISSED_KEY, next, scope, accountKey, storage);
  return next;
}

export function clearDismissedLeaveIds(
  scope: PlanScope = "live",
  storage?: RemoveStorage,
  accountKey?: string | null,
): void {
  removeScopedKey(ANNUAL_LEAVE_DISMISSED_KEY, scope, accountKey, storage);
}
