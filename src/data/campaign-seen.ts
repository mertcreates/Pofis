import type { FavoriteScope } from "./campaign-favorites";
import {
  normalizeStringIds,
  readScopedJson,
  writeScopedJson,
  type ReadStorage,
  type WriteStorage,
} from "./scoped-storage";

export const CAMPAIGN_SEEN_KEY = "pofis:campaign-seen:v1";
const MAX_SEEN_CAMPAIGN_IDS = 500;

export function readSeenCampaignIds(
  scope: FavoriteScope = "live",
  storage?: ReadStorage,
  accountKey?: string | null,
): string[] | null {
  const parsed = readScopedJson(CAMPAIGN_SEEN_KEY, scope, accountKey, storage);
  return Array.isArray(parsed) ? normalizeStringIds(parsed, "last") : null;
}

export function writeSeenCampaignIds(
  ids: readonly string[],
  scope: FavoriteScope = "live",
  storage?: WriteStorage,
  accountKey?: string | null,
): boolean {
  // Keep last occurrence so active campaigns appended most recently survive history slicing.
  const normalized = normalizeStringIds(ids, "last").slice(-MAX_SEEN_CAMPAIGN_IDS);
  return writeScopedJson(CAMPAIGN_SEEN_KEY, normalized, scope, accountKey, storage);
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
