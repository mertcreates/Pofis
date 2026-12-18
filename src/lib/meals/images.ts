import rawCatalog from "./image-catalog.json";
import {
  expandDishSuffixVariants,
  isGenericMealKey,
  normalizeMealLookupKey,
  stripLeadingQualifierChain,
} from "./normalize";

export interface LocalMealAsset {
  file: string;
  src: string;
  bytes: number;
  meat?: boolean;
  vegetarianFallback?: string;
}

export interface MealImageCatalog {
  generatedAt: string;
  style: string;
  assets: Record<string, LocalMealAsset>;
  dishes: Record<string, string>;
}

export interface ResolvedMealImage {
  src: string;
  assetId: string;
}

export interface MealImageLookupOptions {
  soup?: boolean;
  vegetarian?: boolean;
}

const catalog = rawCatalog as MealImageCatalog;
const DIRECT_ONLY_KEYS = new Set(["patates", "pide", "börek"]);
const VEGETARIAN_TEXT_PATTERN =
  /(?<![\p{L}\p{N}])(?:vjt|zyt)\.|(?<![\p{L}\p{N}])(?:vjt|zyt|vejet[ae]ry[ae]n|etsiz|vegan|zeytinyağlı|zeytin\s+yağlı)(?![\p{L}\p{N}])/u;

type CatalogLookupResult =
  | { kind: "hit"; image: ResolvedMealImage }
  | { kind: "blocked" }
  | { kind: "miss" };

function isVegetarianDishText(dishName: string): boolean {
  const lower = dishName.normalize("NFC").toLocaleLowerCase("tr-TR");
  return VEGETARIAN_TEXT_PATTERN.test(lower);
}

function resolveCatalogAsset(assetId: string, vegetarian = false): CatalogLookupResult {
  const asset = catalog.assets[assetId];
  if (!asset) return { kind: "miss" };
  if (vegetarian && asset.meat) {
    if (asset.vegetarianFallback) {
      const fallback = catalog.assets[asset.vegetarianFallback];
      if (fallback && !fallback.meat) {
        return { kind: "hit", image: { src: fallback.src, assetId: asset.vegetarianFallback } };
      }
    }
    return { kind: "blocked" };
  }
  return { kind: "hit", image: { src: asset.src, assetId } };
}

function lookupCatalogKey(key: string, vegetarian: boolean): CatalogLookupResult {
  for (const variant of expandDishSuffixVariants(key)) {
    const assetId = catalog.dishes[variant];
    if (assetId) {
      return resolveCatalogAsset(assetId, vegetarian);
    }
  }
  return { kind: "miss" };
}

/**
 * Resolves a meal name synchronously against the curated local WebP catalog
 * under `public/meals/` without performing any network request.
 */
export function findLocalMealImage(
  dishName: string,
  options?: MealImageLookupOptions,
): ResolvedMealImage | null {
  const key = normalizeMealLookupKey(dishName);
  if (!key) return null;

  const vegetarian = Boolean(options?.vegetarian) || isVegetarianDishText(dishName);
  const isSoupRowWithoutSuffix = Boolean(options?.soup) && !/çorba/u.test(key);
  if (isSoupRowWithoutSuffix) {
    const directSoup = lookupCatalogKey(`${key} çorba`, vegetarian);
    if (directSoup.kind === "hit") return directSoup.image;
    if (directSoup.kind === "blocked") return null;
  }

  const direct = lookupCatalogKey(key, vegetarian);
  if (direct.kind === "hit") return direct.image;
  if (direct.kind === "blocked") return null;

  if (isGenericMealKey(key)) {
    return null;
  }

  const strippedKeys = stripLeadingQualifierChain(key).filter(
    (strippedKey) => !isGenericMealKey(strippedKey) && !DIRECT_ONLY_KEYS.has(strippedKey)
  );
  if (isSoupRowWithoutSuffix) {
    for (const strippedKey of strippedKeys) {
      const soupFallback = lookupCatalogKey(`${strippedKey} çorba`, vegetarian);
      if (soupFallback.kind === "hit") return soupFallback.image;
      if (soupFallback.kind === "blocked") return null;
    }
  }

  for (const strippedKey of strippedKeys) {
    const fallback = lookupCatalogKey(strippedKey, vegetarian);
    if (fallback.kind === "hit") return fallback.image;
    if (fallback.kind === "blocked") return null;
  }
  return null;
}
