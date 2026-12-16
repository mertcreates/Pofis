import rawCatalog from "./image-catalog.json";
import {
  isGenericMealKey,
  normalizeMealLookupKey,
  stripLeadingQualifierChain,
} from "./normalize";

export interface LocalMealAsset {
  file: string;
  src: string;
  bytes: number;
  wikiTitle: string;
  imageFile: string;
  license: string;
  licenseUrl: string | null;
  artist: string | null;
  attributionUrl: string | null;
}

export interface MealImageCatalog {
  generatedAt: string;
  assets: Record<string, LocalMealAsset>;
  dishes: Record<string, string>;
}

export interface ResolvedMealImage {
  source: "local" | "web";
  src: string;
  assetId?: string;
  wikiTitle: string;
  license: string;
  licenseUrl: string | null;
  artist: string | null;
  attributionUrl: string | null;
}

export interface MealImageLookupOptions {
  soup?: boolean;
}

const catalog = rawCatalog as MealImageCatalog;

function resolveCatalogAsset(assetId: string): ResolvedMealImage | null {
  const asset = catalog.assets[assetId];
  if (!asset) return null;
  return {
    source: "local",
    src: asset.src,
    assetId,
    wikiTitle: asset.wikiTitle,
    license: asset.license,
    licenseUrl: asset.licenseUrl,
    artist: asset.artist,
    attributionUrl: asset.attributionUrl,
  };
}

function lookupCatalogKey(key: string): ResolvedMealImage | null {
  const assetId = catalog.dishes[key];
  return assetId ? resolveCatalogAsset(assetId) : null;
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

  const strippedKeys = stripLeadingQualifierChain(key).filter((strippedKey) => !isGenericMealKey(strippedKey));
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
