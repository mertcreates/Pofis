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
}

const catalog = rawCatalog as MealImageCatalog;
const DIRECT_ONLY_KEYS = new Set(["patates"]);

function resolveCatalogAsset(assetId: string): ResolvedMealImage | null {
  const asset = catalog.assets[assetId];
  if (!asset) return null;
  return {
    src: asset.src,
    assetId,
  };
}

function lookupCatalogKey(key: string): ResolvedMealImage | null {
  for (const variant of expandDishSuffixVariants(key)) {
    const assetId = catalog.dishes[variant];
    if (assetId) return resolveCatalogAsset(assetId);
  }
  return null;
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

  const isSoupRowWithoutSuffix = Boolean(options?.soup) && !/çorba/u.test(key);
  if (isSoupRowWithoutSuffix) {
    const directSoup = lookupCatalogKey(`${key} çorba`);
    if (directSoup) return directSoup;
  }

  const direct = lookupCatalogKey(key);
  if (direct) return direct;

  if (isGenericMealKey(key)) {
    return null;
  }

  const strippedKeys = stripLeadingQualifierChain(key).filter(
    (strippedKey) => !isGenericMealKey(strippedKey) && !DIRECT_ONLY_KEYS.has(strippedKey)
  );
  if (isSoupRowWithoutSuffix) {
    for (const strippedKey of strippedKeys) {
      const soupFallback = lookupCatalogKey(`${strippedKey} çorba`);
      if (soupFallback) return soupFallback;
    }
  }

  for (const strippedKey of strippedKeys) {
    const fallback = lookupCatalogKey(strippedKey);
    if (fallback) return fallback;
  }
  return null;
}
