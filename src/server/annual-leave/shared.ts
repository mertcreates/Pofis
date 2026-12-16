import { CookieJar } from "tough-cookie";
import type { AnnualLeaveData, AnnualLeaveSourceId } from "@/domain/rules/annual-leave";
import { dateKey } from "@/domain/rules/calendar";
import { ui } from "@/lib/ui-text.js";
import {
  AnnualLeaveError,
  type AnnualLeaveFetchOptions,
  type AnnualLeaveProviderDeps,
  type FetchLike,
} from "./contract";

export type AnnualLeaveSourcePolicy = {
  readonly id: AnnualLeaveSourceId;
  readonly origin: string;
  readonly portalUrl: string;
  readonly requestTimeoutMs: number;
  readonly cacheMs: number;
  readonly maxPages: number;
  readonly maxRedirectHops: number;
};

export function sourceChanged(diagnostic: string): AnnualLeaveError {
  return new AnnualLeaveError(ui.annualLeaveErrors.sourceChanged, "LEAVE_SOURCE_CHANGED", 502, {
    diagnostic,
  });
}

export function readSourceUrl(value: string, base: string | URL): URL {
  try {
    return new URL(value, base);
  } catch {
    throw sourceChanged("unreadable-url");
  }
}

export function combineAbortSignals(
  first?: AbortSignal,
  second?: AbortSignal,
): AbortSignal | undefined {
  if (first && second) return AbortSignal.any([first, second]);
  return first ?? second;
}

type PendingFetchEntry = {
  promise: Promise<AnnualLeaveData>;
  controller: AbortController;
  subscribers: number;
};

export type RawResponse = {
  response: Response;
  text: string;
  url: string;
};

/**
 * Shared deep transport + cache infrastructure for annual-leave providers:
 * FIFO queue, multi-subscriber single-flight coalescing, 15m/day cache, CookieJar & timeouts.
 */
export class CachedAnnualLeaveProvider {
  protected readonly policy: AnnualLeaveSourcePolicy;
  protected readonly origin: string;
  protected readonly fetchImpl: FetchLike;
  protected readonly clock: () => number;
  protected jar: CookieJar;
  private queue: Promise<unknown>;
  private cache: { fetchedAtMs: number; dateKey: string; data: AnnualLeaveData } | null;
  private pendingFetch: PendingFetchEntry | null;
  signal?: AbortSignal;

  constructor(policy: AnnualLeaveSourcePolicy, deps: AnnualLeaveProviderDeps = {}) {
    this.policy = policy;
    this.origin = deps.origin ?? policy.origin;
    this.fetchImpl = deps.fetchImpl ?? (fetch as FetchLike);
    this.clock = deps.clock ?? Date.now;
    this.jar = new CookieJar();
    this.queue = Promise.resolve();
    this.cache = null;
    this.pendingFetch = null;
  }

  protected resetSessionState(): void {
    this.cache = null;
    this.jar = new CookieJar();
  }

  protected run<T>(action: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    let removeAbortListener: (() => void) | undefined;
    const abortPromise = signal
      ? new Promise<never>((_, reject) => {
          const onAbort = () => reject(signal.reason);
          signal.addEventListener("abort", onAbort, { once: true });
          removeAbortListener = () => signal.removeEventListener("abort", onAbort);
        })
      : null;

    const result = this.queue.then(() => {
      signal?.throwIfAborted();
      return action();
    });
    this.queue = result.catch(() => {});
    if (!abortPromise) return result;
    result.catch(() => {});
    return Promise.race([result, abortPromise]).finally(() => removeAbortListener?.());
  }

  protected async requestRaw(
    targetUrl: string | URL,
    {
      method = "GET",
      body,
      contentType,
      headers: extraHeaders,
      signal,
      referer,
    }: {
      method?: "GET" | "POST";
      body?: string;
      contentType?: string;
      headers?: Record<string, string>;
      signal?: AbortSignal;
      referer?: string;
    } = {},
  ): Promise<RawResponse> {
    const url = typeof targetUrl === "string" ? readSourceUrl(targetUrl, this.origin) : targetUrl;
    if (url.origin !== this.origin) throw sourceChanged("unexpected-origin");

    const combinedSignal = combineAbortSignals(signal, this.signal);
    combinedSignal?.throwIfAborted();

    const cookie = await this.jar.getCookieString(url.href);
    let response: Response;
    let text: string;
    try {
      response = await this.fetchImpl(url.href, {
        method,
        body,
        redirect: "manual",
        signal: combinedSignal
          ? AbortSignal.any([combinedSignal, AbortSignal.timeout(this.policy.requestTimeoutMs)])
          : AbortSignal.timeout(this.policy.requestTimeoutMs),
        headers: {
          ...(cookie ? { Cookie: cookie } : {}),
          ...(method === "POST"
            ? {
                "Content-Type": contentType ?? "application/x-www-form-urlencoded; charset=UTF-8",
                Origin: this.origin,
                Referer: referer ?? url.href,
              }
            : {}),
          ...extraHeaders,
        },
      });
      text = await response.text();
    } catch (error) {
      if (combinedSignal?.aborted) throw combinedSignal.reason;
      throw new AnnualLeaveError(ui.annualLeaveErrors.unavailable, "LEAVE_UNAVAILABLE", 502, {
        path: url.pathname,
        diagnostic: error instanceof Error ? error.name : "network-error",
      });
    }

    for (const item of response.headers.getSetCookie()) {
      await this.jar.setCookie(item, url.href);
    }

    return { response, text, url: url.href };
  }

  protected fetchCached(
    fetcher: (signal: AbortSignal) => Promise<AnnualLeaveData>,
    { signal, bypassCache = false, clone = true }: AnnualLeaveFetchOptions = {},
  ): Promise<AnnualLeaveData> {
    if (signal?.aborted) return Promise.reject(signal.reason);

    const now = this.clock();
    const today = dateKey(now);
    if (
      !bypassCache &&
      this.cache &&
      this.cache.dateKey === today &&
      now >= this.cache.fetchedAtMs &&
      now - this.cache.fetchedAtMs < this.policy.cacheMs
    ) {
      return Promise.resolve(clone ? structuredClone(this.cache.data) : this.cache.data);
    }

    if (this.pendingFetch && !bypassCache) {
      return this.subscribePending(this.pendingFetch, signal, clone);
    }

    const controller = new AbortController();
    const entry: PendingFetchEntry = {
      controller,
      subscribers: 0,
      promise: this.run(async () => {
        const data = await fetcher(controller.signal);
        const fetchedAtMs = Date.parse(data.fetchedAt);
        const stampedMs = Number.isFinite(fetchedAtMs) ? fetchedAtMs : this.clock();
        if (!this.signal?.aborted && !controller.signal.aborted) {
          this.cache = {
            fetchedAtMs: stampedMs,
            dateKey: dateKey(stampedMs),
            data,
          };
        }
        return data;
      }, controller.signal)
        .catch((error) => {
          if (error instanceof AnnualLeaveError && error.code === "LEAVE_SESSION_EXPIRED") {
            this.cache = null;
          }
          throw error;
        })
        .finally(() => {
          if (this.pendingFetch === entry) this.pendingFetch = null;
        }),
    };

    entry.promise.catch(() => {});
    if (!bypassCache) this.pendingFetch = entry;
    return this.subscribePending(entry, signal, clone);
  }

  private subscribePending(
    entry: PendingFetchEntry,
    signal?: AbortSignal,
    clone = true,
  ): Promise<AnnualLeaveData> {
    entry.subscribers++;
    if (!signal) {
      return entry.promise.then((value) => (clone ? structuredClone(value) : value));
    }
    return new Promise<AnnualLeaveData>((resolve, reject) => {
      let settled = false;
      const onAbort = () => {
        if (settled) return;
        settled = true;
        entry.subscribers--;
        if (entry.subscribers <= 0) {
          if (this.pendingFetch === entry) this.pendingFetch = null;
          entry.controller.abort(signal.reason);
        }
        reject(signal.reason);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      entry.promise.then(
        (value) => {
          if (settled) return;
          settled = true;
          signal.removeEventListener("abort", onAbort);
          resolve(clone ? structuredClone(value) : value);
        },
        (error) => {
          if (settled) return;
          settled = true;
          signal.removeEventListener("abort", onAbort);
          reject(error);
        },
      );
    });
  }
}
