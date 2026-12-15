import type { PlanScope } from "./work-plans";

export const ANNUAL_LEAVE_DISMISSED_KEY = "pofis:annual-leave-dismissed:v1";
const MAX_DISMISSED_IDS = 500;

type ReadStorage = Pick<Storage, "getItem">;
type WriteStorage = Pick<Storage, "setItem">;
type RemoveStorage = Pick<Storage, "removeItem">;

function storageKey(scope: PlanScope, accountKey?: string | null): string {
  if (scope === "demo") return `demo:${ANNUAL_LEAVE_DISMISSED_KEY}`;
  const trimmed = typeof accountKey === "string" ? accountKey.trim() : "";
  return trimmed ? `${ANNUAL_LEAVE_DISMISSED_KEY}:${trimmed}` : ANNUAL_LEAVE_DISMISSED_KEY;
}

function normalizeIds(values: readonly unknown[]): string[] {
  const seen = new Set<string>();
  for (const value of values) {
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    if (!trimmed) continue;
    if (seen.has(trimmed)) seen.delete(trimmed);
    seen.add(trimmed);
  }
  return Array.from(seen);
}

export function readDismissedLeaveIds(
  scope: PlanScope = "live",
  accountKey?: string | null,
  storage?: ReadStorage,
): string[] {
  try {
    const target = storage ?? localStorage;
    const raw = target.getItem(storageKey(scope, accountKey));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return normalizeIds(parsed);
  } catch {
    return [];
  }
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
  const next = normalizeIds([...existing, trimmed]).slice(-MAX_DISMISSED_IDS);
  try {
    const target = storage ?? localStorage;
    target.setItem(storageKey(scope, accountKey), JSON.stringify(next));
  } catch {
    // Depolama yazılamazsa oturum içi durum yine güncellenir.
  }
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
  try {
    const target = storage ?? localStorage;
    target.setItem(storageKey(scope, accountKey), JSON.stringify(next));
  } catch {
    // Depolama yazılamazsa oturum içi durum yine güncellenir.
  }
  return next;
}

export function clearDismissedLeaveIds(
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
