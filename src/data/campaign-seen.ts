import type { FavoriteScope } from "./campaign-favorites";

export const CAMPAIGN_SEEN_KEY = "pofis:campaign-seen:v1";
const MAX_SEEN_CAMPAIGN_IDS = 500;

type ReadStorage = Pick<Storage, "getItem">;
type WriteStorage = Pick<Storage, "setItem">;

function storageKey(scope: FavoriteScope, accountKey?: string | null): string {
  if (scope === "demo") return `demo:${CAMPAIGN_SEEN_KEY}`;
  const trimmed = typeof accountKey === "string" ? accountKey.trim() : "";
  return trimmed ? `${CAMPAIGN_SEEN_KEY}:${trimmed}` : CAMPAIGN_SEEN_KEY;
}

function normalizeIds(values: readonly unknown[]): string[] {
  // Keep last occurrence so active campaigns appended most recently survive history slicing.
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

export function readSeenCampaignIds(
  scope: FavoriteScope = "live",
  storage?: ReadStorage,
  accountKey?: string | null,
): string[] | null {
  try {
    const target = storage ?? localStorage;
    const raw = target.getItem(storageKey(scope, accountKey));
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return normalizeIds(parsed);
  } catch {
    return null;
  }
}

export function writeSeenCampaignIds(
  ids: readonly string[],
  scope: FavoriteScope = "live",
  storage?: WriteStorage,
  accountKey?: string | null,
): boolean {
  try {
    const target = storage ?? localStorage;
    const normalized = normalizeIds(ids).slice(-MAX_SEEN_CAMPAIGN_IDS);
    target.setItem(storageKey(scope, accountKey), JSON.stringify(normalized));
    return true;
  } catch {
    return false;
  }
}

export function detectNewCampaignIds(
  currentIds: readonly string[],
  seenIds: readonly string[] | null,
): string[] {
  if (seenIds === null) return [];
  const seen = new Set(seenIds);
  const fresh: string[] = [];
  const added = new Set<string>();
  for (const id of currentIds) {
    if (!id || seen.has(id) || added.has(id)) continue;
    added.add(id);
    fresh.push(id);
  }
  return fresh;
}
