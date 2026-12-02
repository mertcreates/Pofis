"use client";

import { useEffect, useState } from "react";
import { findLocalMealImage, type ResolvedMealImage } from "@/lib/meals/images";
import { normalizeMealLookupKey, planWikipediaLookup } from "@/lib/meals/normalize";
import type { MealPresentation } from "@/lib/meals/presentation";

const MAX_CLIENT_IMAGE_CACHE = 250;
const SINGLE_DISH_SPLIT_RE = /\(\s*SEÇ\.?\s*\)|\s+-\s*|\s*-\s+/iu;

const webImageCache = new Map<string, ResolvedMealImage | null>();
const inFlightRequests = new Map<string, Promise<ResolvedMealImage | null>>();

function setBoundedWebCache(key: string, value: ResolvedMealImage | null) {
  if (webImageCache.has(key)) {
    webImageCache.delete(key);
  } else if (webImageCache.size >= MAX_CLIENT_IMAGE_CACHE) {
    const oldestKey = webImageCache.keys().next().value;
    if (oldestKey !== undefined) webImageCache.delete(oldestKey);
  }
  webImageCache.set(key, value);
}

function isAllowedImageSrc(src: unknown): src is string {
  return (
    typeof src === "string"
    && (src.startsWith("/meals/")
      || src.startsWith("https://upload.wikimedia.org/")
      || src.startsWith("https://thumb.wikimedia.org/"))
  );
}

function parseResolvedMealImagePayload(payload: unknown): {
  valid: boolean;
  image: ResolvedMealImage | null;
} {
  if (!payload || typeof payload !== "object" || Array.isArray(payload) || !("image" in payload)) {
    return { valid: false, image: null };
  }
  const candidate = (payload as { image: unknown }).image;
  if (candidate === null) {
    return { valid: true, image: null };
  }
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    return { valid: false, image: null };
  }
  const record = candidate as Record<string, unknown>;
  if (
    !isAllowedImageSrc(record.src) ||
    typeof record.wikiTitle !== "string" ||
    typeof record.license !== "string"
  ) {
    return { valid: false, image: null };
  }
  return {
    valid: true,
    image: {
      source: record.source === "local" ? "local" : "web",
      src: record.src,
      ...(typeof record.assetId === "string" ? { assetId: record.assetId } : {}),
      wikiTitle: record.wikiTitle,
      license: record.license,
      licenseUrl: typeof record.licenseUrl === "string" ? record.licenseUrl : null,
      artist: typeof record.artist === "string" ? record.artist : null,
      attributionUrl: typeof record.attributionUrl === "string" ? record.attributionUrl : null,
    },
  };
}

/**
 * Extracts individual searchable dish names from a presented menu without mutating display strings.
 */
export function collectMenuDishNames(meal: MealPresentation | null): string[] {
  if (!meal) return [];
  const names: string[] = [];
  if (meal.kind === "structured") {
    names.push(...meal.mains);
    if (meal.vegetarian) names.push(meal.vegetarian.name);
    for (const side of meal.sides) {
      names.push(...side.items);
    }
    return names;
  }
  for (const dish of meal.dishes) {
    if (!SINGLE_DISH_SPLIT_RE.test(dish.name)) {
      names.push(dish.name);
    }
  }
  return names;
}

/**
 * Resolves an unseen non-generic dish image via `/api/meals/image`, keeping local hits 0-fetch
 * and silently degrading transient errors without triggering session expiration flows.
 */
export async function resolveWebMealImage(
  dishName: string,
  fetcher: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<ResolvedMealImage | null> {
  const local = findLocalMealImage(dishName);
  if (local) return local;

  const key = normalizeMealLookupKey(dishName);
  if (!key || planWikipediaLookup(dishName).skipReason) {
    return null;
  }

  if (webImageCache.has(key)) {
    return webImageCache.get(key) ?? null;
  }

  const pending = inFlightRequests.get(key);
  if (pending) return pending;

  const request = (async (): Promise<ResolvedMealImage | null> => {
    try {
      const url = `/api/meals/image?${new URLSearchParams({ name: dishName })}`;
      const response = await fetcher(url, { cache: "no-store", signal });
      if (!response.ok) return null;
      const body: unknown = await response.json();
      const parsed = parseResolvedMealImagePayload(body);
      if (!parsed.valid) return null;
      setBoundedWebCache(key, parsed.image);
      return parsed.image;
    } catch {
      return null;
    } finally {
      inFlightRequests.delete(key);
    }
  })();

  inFlightRequests.set(key, request);
  return request;
}

/**
 * Clears in-memory web meal image caches (used exclusively by unit tests).
 */
export function clearWebMealImageCacheForTests() {
  webImageCache.clear();
  inFlightRequests.clear();
}

/**
 * Resolves meal photos local-first and lazily fetches unseen dishes in authenticated mode.
 */
export function useMealImages(
  dishNames: readonly string[],
  options: { allowWebFallback: boolean },
) {
  const { allowWebFallback } = options;
  const [webImages, setWebImages] = useState<Record<string, ResolvedMealImage>>({});
  const [brokenSrcs, setBrokenSrcs] = useState<Record<string, true>>({});

  const unresolvedCandidates = new Map<string, string>();
  for (const name of dishNames) {
    if (findLocalMealImage(name)) continue;
    const key = normalizeMealLookupKey(name);
    if (!key || planWikipediaLookup(name).skipReason) continue;
    if (!unresolvedCandidates.has(key)) unresolvedCandidates.set(key, name);
  }
  const unresolvedSignature = Array.from(unresolvedCandidates.keys()).join("\n");

  useEffect(() => {
    if (!allowWebFallback || !unresolvedSignature) return;
    const controller = new AbortController();
    let cancelled = false;

    const entries = unresolvedSignature.split("\n").map((key) => ({
      key,
      name: unresolvedCandidates.get(key) ?? key,
    }));

    for (const entry of entries) {
      void resolveWebMealImage(entry.name, fetch, controller.signal).then((image) => {
        if (cancelled || controller.signal.aborted || !image) return;
        setWebImages((current) => {
          if (current[entry.key]?.src === image.src) return current;
          return { ...current, [entry.key]: image };
        });
      });
    }

    return () => {
      cancelled = true;
      controller.abort();
    };
    // `unresolvedSignature` captures every unique normalized fallback candidate cleanly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowWebFallback, unresolvedSignature]);

  function getImage(dishName: string): ResolvedMealImage | null {
    const local = findLocalMealImage(dishName);
    const candidate = local ?? (() => {
      const key = normalizeMealLookupKey(dishName);
      return key ? webImages[key] ?? null : null;
    })();
    if (!candidate || brokenSrcs[candidate.src]) return null;
    return candidate;
  }

  function markBroken(src: string) {
    setBrokenSrcs((current) => (current[src] ? current : { ...current, [src]: true }));
  }

  return { getImage, markBroken };
}
