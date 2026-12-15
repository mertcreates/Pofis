import {
  BUNDLED_PUBLIC_HOLIDAY_CATALOG,
  applyPublicHolidayCatalog,
  isPreferredPublicHolidayCatalog,
  parsePublicHolidayCatalog,
  type PublicHolidayCatalog,
} from "@/domain/rules/public-holidays";
import { ui } from "@/lib/ui-text.js";

export const PUBLIC_HOLIDAYS_URL =
  "https://pofis.app/releases/public-holidays.json";

export const PUBLIC_HOLIDAYS_CACHE_MS = 24 * 60 * 60 * 1000;
export const PUBLIC_HOLIDAYS_FAILURE_BACKOFF_MS = [
  15 * 60 * 1000,
  60 * 60 * 1000,
  6 * 60 * 60 * 1000,
] as const;
const MAX_RESPONSE_BYTES = 256 * 1024;

type PublicHolidaysFetch = (url: string | URL, init?: RequestInit) => Promise<Response>;

async function readBoundedJson(response: Response, maxBytes: number): Promise<unknown> {
  const contentLength = Number(response.headers?.get("content-length") ?? "");
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new Error(`Response exceeded ${maxBytes} bytes`);
  }
  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      throw new Error(`Response exceeded ${maxBytes} bytes`);
    }
    return JSON.parse(text);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error(`Response exceeded ${maxBytes} bytes`);
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

/**
 * Creates a 24h TTL-cached, ETag-conditional, backoff-protected public-holiday catalog loader
 * with bundled offline fallback and bounded JSON validation.
 */
export function createPublicHolidaysSource(
  fetchImpl?: PublicHolidaysFetch,
  clock: () => number = Date.now,
) {
  let cache: { cachedAt: number; expiresAt: number; catalog: PublicHolidayCatalog } | null = null;
  let lastGood: PublicHolidayCatalog | null = null;
  let etag: string | null = null;
  let failureCount = 0;
  let retryAfter = 0;
  let inFlight: Promise<PublicHolidayCatalog> | null = null;
  let resetGeneration = 0;

  async function get(): Promise<PublicHolidayCatalog> {
    const now = clock();
    if (cache && now >= cache.cachedAt && now < cache.expiresAt) {
      return cache.catalog;
    }
    if (retryAfter > 0 && now < retryAfter) {
      return lastGood ?? BUNDLED_PUBLIC_HOLIDAY_CATALOG;
    }
    if (inFlight) {
      return inFlight;
    }

    const activeFetch = fetchImpl ?? globalThis.fetch;
    const requestGeneration = resetGeneration;
    const requestHeaders = etag && lastGood ? { "If-None-Match": etag } : undefined;
    const request = (async () => {
      try {
        const response = await activeFetch(PUBLIC_HOLIDAYS_URL, {
          cache: "no-store",
          credentials: "omit",
          redirect: "error",
          ...(requestHeaders ? { headers: requestHeaders } : {}),
          signal: AbortSignal.timeout(5000),
        });
        if (response.status === 304) {
          if (!lastGood) throw new Error("HTTP 304");
          const cachedAt = clock();
          if (requestGeneration === resetGeneration) {
            etag = response.headers?.get("etag") ?? etag;
            failureCount = 0;
            retryAfter = 0;
            cache = { cachedAt, expiresAt: cachedAt + PUBLIC_HOLIDAYS_CACHE_MS, catalog: lastGood };
          }
          return lastGood;
        }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const remote = parsePublicHolidayCatalog(await readBoundedJson(response, MAX_RESPONSE_BYTES));
        const catalog = isPreferredPublicHolidayCatalog(remote, BUNDLED_PUBLIC_HOLIDAY_CATALOG)
          ? remote
          : BUNDLED_PUBLIC_HOLIDAY_CATALOG;
        const cachedAt = clock();
        if (requestGeneration === resetGeneration) {
          etag = response.headers?.get("etag") ?? null;
          failureCount = 0;
          retryAfter = 0;
          cache = { cachedAt, expiresAt: cachedAt + PUBLIC_HOLIDAYS_CACHE_MS, catalog };
          lastGood = catalog;
          applyPublicHolidayCatalog(catalog);
        }
        return catalog;
      } catch (error) {
        console.warn(
          ui.serverDiagnostics.publicHolidaysRefreshFailed,
          error instanceof Error ? error.message : "UnknownError",
        );
        if (requestGeneration === resetGeneration) {
          const delay = PUBLIC_HOLIDAYS_FAILURE_BACKOFF_MS[
            Math.min(failureCount, PUBLIC_HOLIDAYS_FAILURE_BACKOFF_MS.length - 1)
          ];
          failureCount++;
          retryAfter = clock() + delay;
        }
        return lastGood ?? BUNDLED_PUBLIC_HOLIDAY_CATALOG;
      }
    })().finally(() => {
      if (inFlight === request) inFlight = null;
    });

    inFlight = request;
    return request;
  }

  function reset() {
    resetGeneration++;
    cache = null;
    lastGood = null;
    etag = null;
    failureCount = 0;
    retryAfter = 0;
    inFlight = null;
  }

  return { get, reset };
}

const defaultPublicHolidaysSource = createPublicHolidaysSource();

export function getPublicHolidayCatalogFromSource(): Promise<PublicHolidayCatalog> {
  return defaultPublicHolidaysSource.get();
}

export function resetPublicHolidaysCache(): void {
  defaultPublicHolidaysSource.reset();
}
