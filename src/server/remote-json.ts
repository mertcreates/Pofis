export type RemoteJsonFetch = (url: string | URL, init?: RequestInit) => Promise<Response>;

/**
 * Reads a JSON response while enforcing a strict UTF-8 byte upper bound.
 */
export async function readBoundedJson(response: Response, maxBytes: number): Promise<unknown> {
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
 * Creates a TTL-cached, ETag-conditional, backoff-protected remote JSON source
 * with concurrent in-flight deduplication and a last-good/fallback value.
 */
export function createCachedJsonSource<T>(options: {
  url: string;
  fallback: T;
  cacheMs: number;
  failureBackoffMs: readonly number[];
  maxBytes: number;
  timeoutMs?: number;
  parse: (raw: unknown) => T;
  onUpdated?: (value: T) => void;
  warnMessage: string;
  fetchImpl?: RemoteJsonFetch;
  clock?: () => number;
}) {
  const {
    url,
    fallback,
    cacheMs,
    failureBackoffMs,
    maxBytes,
    timeoutMs = 5000,
    parse,
    onUpdated,
    warnMessage,
    fetchImpl,
    clock = Date.now,
  } = options;

  let cache: { cachedAt: number; expiresAt: number; value: T } | null = null;
  let lastGood: T | null = null;
  let etag: string | null = null;
  let failureCount = 0;
  let retryAfter = 0;
  let inFlight: Promise<T> | null = null;
  let resetGeneration = 0;

  async function get(): Promise<T> {
    const now = clock();
    if (cache && now >= cache.cachedAt && now < cache.expiresAt) {
      return cache.value;
    }
    if (retryAfter > 0 && now < retryAfter) {
      return lastGood ?? fallback;
    }
    if (inFlight) {
      return inFlight;
    }

    const activeFetch = fetchImpl ?? globalThis.fetch;
    const requestGeneration = resetGeneration;
    const requestHeaders = etag && lastGood ? { "If-None-Match": etag } : undefined;
    const request = (async () => {
      try {
        const response = await activeFetch(url, {
          cache: "no-store",
          credentials: "omit",
          redirect: "error",
          ...(requestHeaders ? { headers: requestHeaders } : {}),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.status === 304) {
          if (!lastGood) throw new Error("HTTP 304");
          const cachedAt = clock();
          if (requestGeneration === resetGeneration) {
            etag = response.headers?.get("etag") ?? etag;
            failureCount = 0;
            retryAfter = 0;
            cache = { cachedAt, expiresAt: cachedAt + cacheMs, value: lastGood };
          }
          return lastGood;
        }
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const value = parse(await readBoundedJson(response, maxBytes));
        const cachedAt = clock();
        if (requestGeneration === resetGeneration) {
          etag = response.headers?.get("etag") ?? null;
          failureCount = 0;
          retryAfter = 0;
          lastGood = value;
          cache = { cachedAt, expiresAt: cachedAt + cacheMs, value };
          onUpdated?.(value);
        }
        return value;
      } catch (error) {
        console.warn(
          warnMessage,
          error instanceof Error ? error.message : "UnknownError",
        );
        if (requestGeneration === resetGeneration) {
          const delay = failureBackoffMs[Math.min(failureCount, failureBackoffMs.length - 1)];
          failureCount++;
          retryAfter = clock() + delay;
        }
        return lastGood ?? fallback;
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
