export type StorageScope = "live" | "demo";
export type ReadStorage = Pick<Storage, "getItem">;
export type WriteStorage = Pick<Storage, "setItem">;
export type RemoveStorage = Pick<Storage, "removeItem">;

/**
 * Builds a deterministic storage key partitioned by live/demo scope and optional account key.
 */
function scopedStorageKey(
  baseKey: string,
  scope: StorageScope = "live",
  accountKey?: string | null,
): string {
  if (scope === "demo") return `demo:${baseKey}`;
  const trimmed = typeof accountKey === "string" ? accountKey.trim() : "";
  return trimmed ? `${baseKey}:${trimmed}` : baseKey;
}

/**
 * Reads and parses JSON from scoped browser storage, returning `undefined` on missing or invalid entries.
 */
export function readScopedJson(
  baseKey: string,
  scope: StorageScope = "live",
  accountKey?: string | null,
  storage?: ReadStorage,
): unknown {
  try {
    const target = storage ?? localStorage;
    const raw = target.getItem(scopedStorageKey(baseKey, scope, accountKey));
    if (raw === null || raw === "") return undefined;
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Serializes and persists JSON into scoped browser storage, returning `false` when storage is unavailable.
 */
export function writeScopedJson(
  baseKey: string,
  value: unknown,
  scope: StorageScope = "live",
  accountKey?: string | null,
  storage?: WriteStorage,
): boolean {
  try {
    const target = storage ?? localStorage;
    target.setItem(scopedStorageKey(baseKey, scope, accountKey), JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/**
 * Removes a scoped browser storage key, ignoring unavailable storage errors.
 */
export function removeScopedKey(
  baseKey: string,
  scope: StorageScope = "live",
  accountKey?: string | null,
  storage?: RemoveStorage,
): boolean {
  try {
    const target = storage ?? localStorage;
    target.removeItem(scopedStorageKey(baseKey, scope, accountKey));
    return true;
  } catch {
    return false;
  }
}

/**
 * Trims string entries and deduplicates them while preserving either first-seen or last-seen order.
 */
export function normalizeStringIds(
  values: readonly unknown[],
  keep: "first" | "last" = "last",
): string[] {
  const seen = new Set<string>();
  for (const value of values) {
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    if (!trimmed) continue;
    if (seen.has(trimmed)) {
      if (keep === "first") continue;
      seen.delete(trimmed);
    }
    seen.add(trimmed);
  }
  return Array.from(seen);
}
