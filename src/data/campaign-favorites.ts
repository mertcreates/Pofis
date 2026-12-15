import {
  normalizeStringIds,
  readScopedJson,
  removeScopedKey,
  writeScopedJson,
  type ReadStorage,
  type RemoveStorage,
  type StorageScope,
  type WriteStorage,
} from "./scoped-storage";

export const CAMPAIGN_FAVORITES_KEY = "pofis:campaign-favorites:v1";

export type FavoriteScope = StorageScope;

export function readCampaignFavorites(
  scope: FavoriteScope = "live",
  storage?: ReadStorage,
  accountKey?: string | null,
): string[] {
  const parsed = readScopedJson(CAMPAIGN_FAVORITES_KEY, scope, accountKey, storage);
  return Array.isArray(parsed) ? normalizeStringIds(parsed, "first") : [];
}

export function writeCampaignFavorites(
  ids: readonly string[],
  scope: FavoriteScope = "live",
  storage?: WriteStorage & RemoveStorage,
  accountKey?: string | null,
): boolean {
  const normalized = normalizeStringIds(ids, "first");
  if (normalized.length === 0) {
    return removeScopedKey(CAMPAIGN_FAVORITES_KEY, scope, accountKey, storage);
  }
  return writeScopedJson(CAMPAIGN_FAVORITES_KEY, normalized, scope, accountKey, storage);
}

export function toggleCampaignFavorite(
  current: readonly string[],
  id: string,
): string[] {
  const normalized = normalizeStringIds(current, "first");
  const trimmed = id.trim();
  if (!trimmed) return normalized;
  if (normalized.includes(trimmed)) {
    return normalized.filter((entry) => entry !== trimmed);
  }
  return [...normalized, trimmed];
}
