import rawCatalog from "./image-catalog.json";
import {
  normalizeMealLookupKey,
  planWikipediaLookup,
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

/**
 * Resolves a meal name synchronously against the curated local WebP catalog
 * under `public/meals/` without performing any network request.
 */
export function findLocalMealImage(dishName: string): ResolvedMealImage | null {
  const key = normalizeMealLookupKey(dishName);
  if (!key) return null;
  const directId = catalog.dishes[key];
  if (directId) {
    return resolveCatalogAsset(directId);
  }
  if (planWikipediaLookup(dishName).skipReason === "generic") {
    return null;
  }
  for (const strippedKey of stripLeadingQualifierChain(key)) {
    if (planWikipediaLookup(strippedKey).skipReason === "generic") continue;
    const fallbackId = catalog.dishes[strippedKey];
    if (fallbackId) {
      return resolveCatalogAsset(fallbackId);
    }
  }
  return null;
}

/**
 * Reports summary counts for the bundled local meal image catalog.
 */
export function getMealImageCatalogStats() {
  return {
    generatedAt: catalog.generatedAt,
    uniqueAssets: Object.keys(catalog.assets).length,
    mappedDishes: Object.keys(catalog.dishes).length,
  };
}
