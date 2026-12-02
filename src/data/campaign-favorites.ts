export const CAMPAIGN_FAVORITES_KEY = "pofis:campaign-favorites:v1";

export type FavoriteScope = "live" | "demo";

type ReadStorage = Pick<Storage, "getItem">;
type WriteStorage = Pick<Storage, "setItem" | "removeItem">;

function storageKey(scope: FavoriteScope, accountKey?: string | null): string {
  if (scope === "demo") return `demo:${CAMPAIGN_FAVORITES_KEY}`;
  const trimmed = typeof accountKey === "string" ? accountKey.trim() : "";
  return trimmed ? `${CAMPAIGN_FAVORITES_KEY}:${trimmed}` : CAMPAIGN_FAVORITES_KEY;
}

function normalizeFavoriteIds(values: readonly unknown[]): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    normalized.push(trimmed);
  }
  return normalized;
}

export function readCampaignFavorites(
  scope: FavoriteScope = "live",
  storage?: ReadStorage,
  accountKey?: string | null,
): string[] {
  try {
    const target = storage ?? localStorage;
    const raw = target.getItem(storageKey(scope, accountKey));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return normalizeFavoriteIds(parsed);
  } catch {
    return [];
  }
}

export function writeCampaignFavorites(
  ids: readonly string[],
  scope: FavoriteScope = "live",
  storage?: WriteStorage,
  accountKey?: string | null,
): boolean {
  try {
    const target = storage ?? localStorage;
    const normalized = normalizeFavoriteIds(ids);
    if (normalized.length === 0) {
      target.removeItem(storageKey(scope, accountKey));
    } else {
      target.setItem(storageKey(scope, accountKey), JSON.stringify(normalized));
    }
    return true;
  } catch {
    return false;
  }
}

export function toggleCampaignFavorite(
  current: readonly string[],
  id: string,
): string[] {
  const normalized = normalizeFavoriteIds(current);
  const trimmed = id.trim();
  if (!trimmed) return normalized;
  if (normalized.includes(trimmed)) {
    return normalized.filter((entry) => entry !== trimmed);
  }
  return [...normalized, trimmed];
}
