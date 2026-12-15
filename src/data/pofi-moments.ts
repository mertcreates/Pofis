import {
  normalizePofiMoments,
  type PofiMomentRecord,
} from "@/domain/rules/pofi-moments";
import {
  readScopedJson,
  removeScopedKey,
  writeScopedJson,
  type ReadStorage,
  type RemoveStorage,
  type WriteStorage,
} from "./scoped-storage";
import type { PlanScope } from "./work-plans";

export const POFI_MOMENTS_KEY = "pofis:pofi-moments:v1";

export function readPofiMoments(
  scope: PlanScope = "live",
  accountKey?: string | null,
  storage?: ReadStorage,
): PofiMomentRecord[] {
  const parsed = readScopedJson(POFI_MOMENTS_KEY, scope, accountKey, storage);
  return parsed === undefined ? [] : normalizePofiMoments(parsed);
}

export function writePofiMoments(
  moments: readonly PofiMomentRecord[],
  scope: PlanScope = "live",
  accountKey?: string | null,
  storage?: WriteStorage,
): boolean {
  const normalized = normalizePofiMoments(moments);
  return writeScopedJson(POFI_MOMENTS_KEY, normalized, scope, accountKey, storage);
}

export function clearPofiMoments(
  scope: PlanScope = "live",
  accountKey?: string | null,
  storage?: RemoveStorage,
): void {
  removeScopedKey(POFI_MOMENTS_KEY, scope, accountKey, storage);
}
