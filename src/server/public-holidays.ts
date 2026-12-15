import {
  BUNDLED_PUBLIC_HOLIDAY_CATALOG,
  applyPublicHolidayCatalog,
  isPreferredPublicHolidayCatalog,
  parsePublicHolidayCatalog,
  type PublicHolidayCatalog,
} from "@/domain/rules/public-holidays";
import { ui } from "@/lib/ui-text.js";

export const PUBLIC_HOLIDAYS_URL =
  "https://raw.githubusercontent.com/mertcreates/pofis-landing/main/public/releases/public-holidays.json";

const CACHE_MS = 15 * 60 * 1000;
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
 * Creates a TTL-cached GitHub raw public-holiday catalog loader with bundled offline fallback
 * and bounded JSON validation.
 */
export function createPublicHolidaysSource(
  fetchImpl?: PublicHolidaysFetch,
  clock: () => number = Date.now,
) {
  let cache: { cachedAt: number; expiresAt: number; catalog: PublicHolidayCatalog } | null = null;
  let lastGood: PublicHolidayCatalog | null = null;
  let inFlight: Promise<PublicHolidayCatalog> | null = null;
  let resetGeneration = 0;

  async function get(): Promise<PublicHolidayCatalog> {
    const now = clock();
    if (cache && now >= cache.cachedAt && now < cache.expiresAt) {
      return cache.catalog;
    }
    if (inFlight) {
      return inFlight;
    }

    const activeFetch = fetchImpl ?? globalThis.fetch;
    const requestGeneration = resetGeneration;
    const request = (async () => {
      try {
        const response = await activeFetch(PUBLIC_HOLIDAYS_URL, {
          cache: "no-store",
          credentials: "omit",
          redirect: "error",
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const remote = parsePublicHolidayCatalog(await readBoundedJson(response, MAX_RESPONSE_BYTES));
        const catalog = isPreferredPublicHolidayCatalog(remote, BUNDLED_PUBLIC_HOLIDAY_CATALOG)
          ? remote
          : BUNDLED_PUBLIC_HOLIDAY_CATALOG;
        const cachedAt = clock();
        if (requestGeneration === resetGeneration) {
          cache = { cachedAt, expiresAt: cachedAt + CACHE_MS, catalog };
          lastGood = catalog;
          applyPublicHolidayCatalog(catalog);
        }
        return catalog;
      } catch (error) {
        console.warn(
          ui.serverDiagnostics.publicHolidaysRefreshFailed,
          error instanceof Error ? error.message : "UnknownError",
        );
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
