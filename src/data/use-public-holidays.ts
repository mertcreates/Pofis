"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  BUNDLED_PUBLIC_HOLIDAY_CATALOG,
  applyPublicHolidayCatalog,
  getPublicHolidayCatalogVersion,
  isPreferredPublicHolidayCatalog,
  parsePublicHolidayCatalog,
  subscribePublicHolidays,
  type PublicHolidayCatalog,
} from "@/domain/rules/public-holidays";

export const PUBLIC_HOLIDAYS_STORAGE_KEY = "pofis:public-holidays:v1";
export const PUBLIC_HOLIDAYS_REFRESH_COOLDOWN_MS = 24 * 60 * 60 * 1000;
export const PUBLIC_HOLIDAYS_FAILURE_COOLDOWN_MS = 15 * 60 * 1000;

type StorageLike = Pick<Storage, "getItem" | "setItem">;
type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
type StoredPublicHolidaysEntry = { catalog: PublicHolidayCatalog; checkedAt: number | null };

let inFlight: Promise<boolean> | null = null;
let nextCheckAllowedAt = 0;
let clientResetGeneration = 0;

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function readStoredEntry(storage: StorageLike | null): StoredPublicHolidaysEntry | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(PUBLIC_HOLIDAYS_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed) && "catalog" in parsed) {
      const envelope = parsed as { catalog: unknown; checkedAt?: unknown };
      const catalog = parsePublicHolidayCatalog(envelope.catalog);
      const checkedAt =
        typeof envelope.checkedAt === "number" &&
        Number.isFinite(envelope.checkedAt) &&
        envelope.checkedAt > 0
          ? envelope.checkedAt
          : null;
      return { catalog, checkedAt };
    }
    return { catalog: parsePublicHolidayCatalog(parsed), checkedAt: null };
  } catch {
    return null;
  }
}

/** Applies a previously persisted holiday catalog from browser storage if it is valid and newer/equal. */
export function hydratePublicHolidaysFromStorage(
  storage: StorageLike | null = defaultStorage(),
  now: () => number = Date.now,
): boolean {
  const entry = readStoredEntry(storage);
  if (!entry) return false;
  const currentTime = now();
  if (entry.checkedAt !== null && entry.checkedAt <= currentTime) {
    nextCheckAllowedAt = Math.max(
      nextCheckAllowedAt,
      entry.checkedAt + PUBLIC_HOLIDAYS_REFRESH_COOLDOWN_MS,
    );
  }
  if (!isPreferredPublicHolidayCatalog(entry.catalog, BUNDLED_PUBLIC_HOLIDAY_CATALOG)) {
    return false;
  }
  return applyPublicHolidayCatalog(entry.catalog);
}

/** Fetches the server-cached public holiday catalog and updates in-memory and local caches. */
export async function refreshPublicHolidays(options: {
  fetchImpl?: FetchLike;
  storage?: StorageLike | null;
  force?: boolean;
  now?: () => number;
} = {}): Promise<boolean> {
  const {
    fetchImpl = globalThis.fetch,
    storage = defaultStorage(),
    force = false,
    now = Date.now,
  } = options;

  const currentTime = now();
  if (!force && inFlight) return inFlight;
  if (!force) {
    const stored = readStoredEntry(storage);
    const persistedUntil =
      stored?.checkedAt !== null &&
      stored?.checkedAt !== undefined &&
      stored.checkedAt <= currentTime
        ? stored.checkedAt + PUBLIC_HOLIDAYS_REFRESH_COOLDOWN_MS
        : 0;
    const allowedAt = Math.max(nextCheckAllowedAt, persistedUntil);
    if (currentTime < allowedAt) {
      nextCheckAllowedAt = allowedAt;
      return false;
    }
  }
  if (typeof fetchImpl !== "function") return false;

  const requestGeneration = clientResetGeneration;
  let run!: Promise<boolean>;
  run = (async () => {
    try {
      const response = await fetchImpl("/api/public-holidays", { cache: "no-store" });
      if (!response.ok) {
        if (requestGeneration === clientResetGeneration) {
          nextCheckAllowedAt = now() + PUBLIC_HOLIDAYS_FAILURE_COOLDOWN_MS;
        }
        return false;
      }
      const payload = (await response.json()) as { catalog?: unknown } | null;
      const catalog = parsePublicHolidayCatalog(payload?.catalog);
      if (requestGeneration !== clientResetGeneration) return false;

      const checkedAt = now();
      const preferred = isPreferredPublicHolidayCatalog(catalog, BUNDLED_PUBLIC_HOLIDAY_CATALOG);
      const changed = preferred ? applyPublicHolidayCatalog(catalog) : false;
      const persistedCatalog = preferred ? catalog : BUNDLED_PUBLIC_HOLIDAY_CATALOG;
      nextCheckAllowedAt = checkedAt + PUBLIC_HOLIDAYS_REFRESH_COOLDOWN_MS;
      try {
        storage?.setItem(
          PUBLIC_HOLIDAYS_STORAGE_KEY,
          JSON.stringify({ catalog: persistedCatalog, checkedAt }),
        );
      } catch {
        // Storage quota/private mode errors must not discard the in-memory holiday catalog.
      }
      return changed;
    } catch {
      if (requestGeneration === clientResetGeneration) {
        nextCheckAllowedAt = now() + PUBLIC_HOLIDAYS_FAILURE_COOLDOWN_MS;
      }
      return false;
    } finally {
      if (inFlight === run) inFlight = null;
    }
  })();

  inFlight = run;
  return run;
}

/** Clears client throttle and in-flight state (for tests). */
export function resetPublicHolidaysClientState(): void {
  clientResetGeneration++;
  nextCheckAllowedAt = 0;
  inFlight = null;
}

/** Subscribes a React component to dynamic public holiday catalog updates. */
export function usePublicHolidaysVersion(): number {
  return useSyncExternalStore(
    subscribePublicHolidays,
    getPublicHolidayCatalogVersion,
    getPublicHolidayCatalogVersion,
  );
}

/** Hydrates cached holidays and periodically syncs `/api/public-holidays` while enabled. */
export function usePublicHolidaysSync(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    hydratePublicHolidaysFromStorage();
    void refreshPublicHolidays();

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void refreshPublicHolidays();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [enabled]);
}
