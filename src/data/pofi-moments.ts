import {
  mergePofiMoments,
  normalizePofiMoments,
  type PofiMomentRecord,
} from "@/domain/rules/pofi-moments";
import type { PlanScope } from "./work-plans";

export const POFI_MOMENTS_KEY = "pofis:pofi-moments:v1";

type ReadStorage = Pick<Storage, "getItem">;
type WriteStorage = Pick<Storage, "setItem">;

function storageKey(scope: PlanScope, accountKey?: string | null): string {
  if (scope === "demo") return `demo:${POFI_MOMENTS_KEY}`;
  const trimmed = typeof accountKey === "string" ? accountKey.trim() : "";
  return trimmed ? `${POFI_MOMENTS_KEY}:${trimmed}` : POFI_MOMENTS_KEY;
}

export function readPofiMoments(
  scope: PlanScope = "live",
  accountKey?: string | null,
  storage?: ReadStorage,
): PofiMomentRecord[] {
  try {
    const target = storage ?? localStorage;
    const raw = target.getItem(storageKey(scope, accountKey));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return normalizePofiMoments(parsed);
  } catch {
    return [];
  }
}

export function writePofiMoments(
  moments: readonly PofiMomentRecord[],
  scope: PlanScope = "live",
  accountKey?: string | null,
  storage?: WriteStorage,
): boolean {
  try {
    const target = storage ?? localStorage;
    const normalized = normalizePofiMoments(moments);
    target.setItem(storageKey(scope, accountKey), JSON.stringify(normalized));
    return true;
  } catch {
    return false;
  }
}

export function mergeStoredPofiMoments(
  discovered: readonly PofiMomentRecord[],
  scope: PlanScope = "live",
  accountKey?: string | null,
  storage?: Pick<Storage, "getItem" | "setItem">,
): PofiMomentRecord[] {
  const current = readPofiMoments(scope, accountKey, storage);
  if (discovered.length === 0) return current;
  const merged = mergePofiMoments(current, discovered);
  if (JSON.stringify(merged) !== JSON.stringify(current)) {
    writePofiMoments(merged, scope, accountKey, storage);
  }
  return merged;
}

export function clearPofiMoments(
  scope: PlanScope = "live",
  accountKey?: string | null,
  storage?: Pick<Storage, "removeItem">,
): void {
  try {
    const target = storage ?? localStorage;
    target.removeItem(storageKey(scope, accountKey));
  } catch {
    // Depolama erişilemiyorsa sessizce devam edilir.
  }
}
