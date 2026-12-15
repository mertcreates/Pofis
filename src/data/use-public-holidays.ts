"use client";

import { useEffect, useSyncExternalStore } from "react";
import {
  BUNDLED_PUBLIC_HOLIDAY_CATALOG,
  applyPublicHolidayCatalog,
  getPublicHolidayCatalogVersion,
  isPreferredPublicHolidayCatalog,
  parsePublicHolidayCatalog,
  subscribePublicHolidays,
} from "@/domain/rules/public-holidays";

export const PUBLIC_HOLIDAYS_STORAGE_KEY = "pofis:public-holidays:v1";
const REFRESH_COOLDOWN_MS = 15 * 60 * 1000;

type StorageLike = Pick<Storage, "getItem" | "setItem">;
type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

let inFlight: Promise<boolean> | null = null;
let lastCheckedAt: number | null = null;
let clientResetGeneration = 0;

function defaultStorage(): StorageLike | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Applies a previously persisted holiday catalog from browser storage if it is valid and newer/equal. */
export function hydratePublicHolidaysFromStorage(storage: StorageLike | null = defaultStorage()): boolean {
  if (!storage) return false;
  try {
    const raw = storage.getItem(PUBLIC_HOLIDAYS_STORAGE_KEY);
    if (!raw) return false;
    const parsed = parsePublicHolidayCatalog(JSON.parse(raw));
    if (!isPreferredPublicHolidayCatalog(parsed, BUNDLED_PUBLIC_HOLIDAY_CATALOG)) {
      return false;
    }
    return applyPublicHolidayCatalog(parsed);
  } catch {
    return false;
  }
}

/** Fetches the server-cached GitHub holiday catalog and updates in-memory and local caches. */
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
  if (!force && lastCheckedAt !== null && currentTime - lastCheckedAt < REFRESH_COOLDOWN_MS) {
    return false;
  }
  if (typeof fetchImpl !== "function") return false;

  const requestGeneration = clientResetGeneration;
  let run!: Promise<boolean>;
  run = (async () => {
    try {
      if (requestGeneration === clientResetGeneration) {
        lastCheckedAt = now();
      }
      const response = await fetchImpl("/api/public-holidays", { cache: "no-store" });
      if (!response.ok) return false;
      const payload = (await response.json()) as { catalog?: unknown } | null;
      const catalog = parsePublicHolidayCatalog(payload?.catalog);
      if (requestGeneration !== clientResetGeneration) return false;
      if (!isPreferredPublicHolidayCatalog(catalog, BUNDLED_PUBLIC_HOLIDAY_CATALOG)) {
        return false;
      }
      const changed = applyPublicHolidayCatalog(catalog);
      try {
        storage?.setItem(PUBLIC_HOLIDAYS_STORAGE_KEY, JSON.stringify(catalog));
      } catch {
        // Storage quota/private mode errors must not discard the in-memory holiday catalog.
      }
      return changed;
    } catch {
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
  lastCheckedAt = null;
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
