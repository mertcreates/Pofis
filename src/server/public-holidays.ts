import {
  BUNDLED_PUBLIC_HOLIDAY_CATALOG,
  applyPublicHolidayCatalog,
  isPreferredPublicHolidayCatalog,
  parsePublicHolidayCatalog,
  type PublicHolidayCatalog,
} from "@/domain/rules/public-holidays";
import { ui } from "@/lib/ui-text.js";
import { createCachedJsonSource, type RemoteJsonFetch } from "./remote-json";

export const PUBLIC_HOLIDAYS_URL =
  "https://pofis.app/releases/public-holidays.json";

export const PUBLIC_HOLIDAYS_CACHE_MS = 24 * 60 * 60 * 1000;
export const PUBLIC_HOLIDAYS_FAILURE_BACKOFF_MS = [
  15 * 60 * 1000,
  60 * 60 * 1000,
  6 * 60 * 60 * 1000,
] as const;
const MAX_RESPONSE_BYTES = 256 * 1024;

/**
 * Creates a 24h TTL-cached, ETag-conditional, backoff-protected public-holiday catalog loader
 * with bundled offline fallback and bounded JSON validation.
 */
export function createPublicHolidaysSource(
  fetchImpl?: RemoteJsonFetch,
  clock: () => number = Date.now,
) {
  return createCachedJsonSource<PublicHolidayCatalog>({
    url: PUBLIC_HOLIDAYS_URL,
    fallback: BUNDLED_PUBLIC_HOLIDAY_CATALOG,
    cacheMs: PUBLIC_HOLIDAYS_CACHE_MS,
    failureBackoffMs: PUBLIC_HOLIDAYS_FAILURE_BACKOFF_MS,
    maxBytes: MAX_RESPONSE_BYTES,
    parse(raw) {
      const remote = parsePublicHolidayCatalog(raw);
      return isPreferredPublicHolidayCatalog(remote, BUNDLED_PUBLIC_HOLIDAY_CATALOG)
        ? remote
        : BUNDLED_PUBLIC_HOLIDAY_CATALOG;
    },
    onUpdated: applyPublicHolidayCatalog,
    warnMessage: ui.serverDiagnostics.publicHolidaysRefreshFailed,
    fetchImpl,
    clock,
  });
}

const defaultPublicHolidaysSource = createPublicHolidaysSource();

export function getPublicHolidayCatalogFromSource(): Promise<PublicHolidayCatalog> {
  return defaultPublicHolidaysSource.get();
}

export function resetPublicHolidaysCache(): void {
  defaultPublicHolidaysSource.reset();
}
