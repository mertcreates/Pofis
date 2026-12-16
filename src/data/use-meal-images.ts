"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  findLocalMealImage,
  type MealImageLookupOptions,
  type ResolvedMealImage,
} from "@/lib/meals/images";
import { isGenericMealKey, normalizeMealLookupKey } from "@/lib/meals/normalize";
import type { MealPresentation } from "@/lib/meals/presentation";

const MAX_CLIENT_IMAGE_CACHE = 250;
const MAX_CONCURRENT_WEB_LOOKUPS = 2;
const CLIENT_FAILURE_COOLDOWN_MS = 5 * 60 * 1000;
const SINGLE_DISH_SPLIT_RE = /\(\s*SEÇ\.?\s*\)|\s+-\s*|\s*-\s+/iu;

const webImageCache = new Map<string, ResolvedMealImage | null>();
const failedLookupUntil = new Map<string, number>();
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

function setFailedLookupCooldown(key: string, expiresAt: number) {
  if (failedLookupUntil.has(key)) {
    failedLookupUntil.delete(key);
  } else if (failedLookupUntil.size >= MAX_CLIENT_IMAGE_CACHE) {
    const oldestKey = failedLookupUntil.keys().next().value;
    if (oldestKey !== undefined) failedLookupUntil.delete(oldestKey);
  }
  failedLookupUntil.set(key, expiresAt);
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
 * Collects item names from the soup row of a structured menu so soup-only
 * aliases without "Çorba" resolve against soup assets first.
 */
export function collectMenuSoupNames(meal: MealPresentation | null): Set<string> {
  const names = new Set<string>();
  if (!meal || meal.kind !== "structured") return names;
  for (const side of meal.sides) {
    if (side.kind === "soup") {
      for (const item of side.items) {
        names.add(item);
      }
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
  now: () => number = Date.now,
): Promise<ResolvedMealImage | null> {
  const local = findLocalMealImage(dishName);
  if (local) return local;

  const key = normalizeMealLookupKey(dishName);
  if (isGenericMealKey(key)) {
    return null;
  }

  if (webImageCache.has(key)) {
    return webImageCache.get(key) ?? null;
  }

  const currentTime = now();
  const blockedUntil = failedLookupUntil.get(key);
  if (blockedUntil !== undefined) {
    if (blockedUntil > currentTime) return null;
    failedLookupUntil.delete(key);
  }

  const pending = inFlightRequests.get(key);
  if (pending) return pending;

  const request = (async (): Promise<ResolvedMealImage | null> => {
    try {
      const url = `/api/meals/image?${new URLSearchParams({ name: dishName })}`;
      const response = await fetcher(url, { cache: "no-store", signal });
      if (!response.ok) {
        if (!signal?.aborted) setFailedLookupCooldown(key, now() + CLIENT_FAILURE_COOLDOWN_MS);
        return null;
      }
      const body: unknown = await response.json();
      const parsed = parseResolvedMealImagePayload(body);
      if (!parsed.valid) {
        if (!signal?.aborted) setFailedLookupCooldown(key, now() + CLIENT_FAILURE_COOLDOWN_MS);
        return null;
      }
      failedLookupUntil.delete(key);
      setBoundedWebCache(key, parsed.image);
      return parsed.image;
    } catch (error) {
      if (!signal?.aborted && !(error instanceof Error && error.name === "AbortError")) {
        setFailedLookupCooldown(key, now() + CLIENT_FAILURE_COOLDOWN_MS);
      }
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
  failedLookupUntil.clear();
  inFlightRequests.clear();
}

/**
 * Resolves meal photos local-first and lazily fetches unseen dishes in authenticated mode.
 */
export function useMealImages(
  dishNames: readonly string[],
  options: { allowWebFallback: boolean; soupNames?: ReadonlySet<string> },
) {
  const { allowWebFallback, soupNames } = options;
  const [webImages, setWebImages] = useState<Record<string, ResolvedMealImage>>({});
  const [brokenSrcs, setBrokenSrcs] = useState<Record<string, true>>({});

  const { unresolvedCandidates, unresolvedSignature } = useMemo(() => {
    const candidates = new Map<string, string>();
    for (const name of dishNames) {
      const isSoup = soupNames?.has(name) ?? false;
      if (findLocalMealImage(name, isSoup ? { soup: true } : undefined)) continue;
      const key = normalizeMealLookupKey(name);
      if (isGenericMealKey(key)) continue;
      const queryName = isSoup && !/çorba/iu.test(name) ? `${name} Çorba` : name;
      if (!candidates.has(key)) candidates.set(key, queryName);
    }
    return {
      unresolvedCandidates: candidates,
      unresolvedSignature: Array.from(candidates.keys()).join("\n"),
    };
  }, [dishNames, soupNames]);
  const unresolvedCandidatesRef = useRef(unresolvedCandidates);
  unresolvedCandidatesRef.current = unresolvedCandidates;

  useEffect(() => {
    if (!allowWebFallback || !unresolvedSignature) return;
    const controller = new AbortController();
    let cancelled = false;
    const candidates = unresolvedCandidatesRef.current;

    const entries = unresolvedSignature.split("\n").map((key) => ({
      key,
      name: candidates.get(key) ?? key,
    }));

    let cursor = 0;
    const workerCount = Math.min(MAX_CONCURRENT_WEB_LOOKUPS, entries.length);

    async function worker() {
      while (!cancelled && !controller.signal.aborted) {
        const index = cursor++;
        if (index >= entries.length) return;
        const entry = entries[index];
        const image = await resolveWebMealImage(entry.name, fetch, controller.signal);
        if (cancelled || controller.signal.aborted || !image) continue;
        setWebImages((current) => {
          if (current[entry.key]?.src === image.src) return current;
          return { ...current, [entry.key]: image };
        });
      }
    }

    for (let i = 0; i < workerCount; i++) {
      void worker();
    }

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [allowWebFallback, unresolvedSignature]);

  const getImage = useCallback((
    dishName: string,
    lookupOptions?: MealImageLookupOptions,
  ): ResolvedMealImage | null => {
    const effectiveOptions = lookupOptions ?? (soupNames?.has(dishName) ? { soup: true } : undefined);
    const local = findLocalMealImage(dishName, effectiveOptions);
    let candidate = local;
    if (!candidate) {
      const key = normalizeMealLookupKey(dishName);
      candidate = key ? webImages[key] ?? null : null;
    }
    if (!candidate || brokenSrcs[candidate.src]) return null;
    return candidate;
  }, [soupNames, webImages, brokenSrcs]);

  const markBroken = useCallback((src: string) => {
    setBrokenSrcs((current) => (current[src] ? current : { ...current, [src]: true }));
  }, []);

  return { getImage, markBroken };
}
