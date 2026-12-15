import { api, ApiError, createLatestRequest } from "@/lib/api-client.js";
import { readSessionResponse } from "@/lib/session-response.js";
import { ui } from "@/lib/ui-text.js";
import { addDays, dateKey, weekStart } from "@/domain/rules/calendar";
import { REPORT_ACCESS } from "@/domain/rules/report-access";
import { SESSION_POLICY } from "@/domain/rules/session-policy";
import { toRequestFailure } from "@/lib/pdks-failure";
import type { Report } from "@/domain/report";
import type { NotificationReport } from "@/desktop/notification-contract";
import type { RememberedResult } from "@/desktop/remembered-contract";
import { createClosedWeekCache, isClosedWeek } from "./closed-week-cache";
import type { PdksState } from "./pdks-state";
import { readReportResponse } from "./report-response";

export function readRememberedResult<T>(result: RememberedResult<T>): T {
  if (!result.ok) throw result.error;
  return result.value;
}

function desktopWorkPlansEnabled() {
  return Boolean(window.pofisRememberedSession && !window.pofisScenario);
}

export function readWorkPlanSession(value: unknown): string | null {
  const session = value && typeof value === "object" && "workPlanSession" in value
    ? value.workPlanSession : undefined;
  if (session === undefined && !desktopWorkPlansEnabled()) return null;
  if (typeof session === "string" && /^[a-f0-9]{64}$/.test(session)) return session;
  throw new ApiError(ui.apiErrors.responseUnreadable, 200, "INVALID_RESPONSE", {
    apiPath: "/api/session", apiMethod: "GET", diagnostic: ui.apiErrors.invalidSessionResponse,
  });
}

function readNotificationAccountKey(value: unknown): string | null {
  if (!value || typeof value !== "object" || !("notificationSession" in value)) return null;
  const session = value.notificationSession;
  if (!session || typeof session !== "object") return null;
  const record = session as Record<string, unknown>;
  const accountId = typeof record.accountId === "string" ? record.accountId.trim() : "";
  if (!accountId) return null;
  return `notif:${accountId}`;
}

function readNotificationSessionToken(value: unknown): string | null {
  const accountKey = readNotificationAccountKey(value);
  if (!accountKey || !value || typeof value !== "object" || !("notificationSession" in value)) return null;
  const session = value.notificationSession as Record<string, unknown>;
  const expiresAt = typeof session.expiresAt === "number" && Number.isFinite(session.expiresAt) ? session.expiresAt : null;
  return expiresAt === null ? accountKey : `${accountKey}:${expiresAt}`;
}

function readCacheSessionKey(value: unknown, explicitWorkPlanSession: string | null): string | null {
  if (explicitWorkPlanSession) return `plan:${explicitWorkPlanSession}`;
  if (value && typeof value === "object") {
    if ("workPlanSession" in value && typeof value.workPlanSession === "string" && /^[a-f0-9]{64}$/.test(value.workPlanSession)) {
      return `plan:${value.workPlanSession}`;
    }
    if ("notificationSession" in value && value.notificationSession && typeof value.notificationSession === "object") {
      const ns = value.notificationSession as Record<string, unknown>;
      if (typeof ns.workPlanSession === "string" && /^[a-f0-9]{64}$/.test(ns.workPlanSession)) {
        return `plan:${ns.workPlanSession}`;
      }
    }
  }
  return readNotificationAccountKey(value);
}

function serverWeekForReport(fetchedAt: string, fallbackWeek: string): string {
  const parsed = Date.parse(fetchedAt);
  if (!Number.isFinite(parsed)) return fallbackWeek;
  try {
    return weekStart(dateKey(parsed));
  } catch {
    return fallbackWeek;
  }
}

function reportBelongsToSession(
  value: unknown,
  expectedWorkPlan: string | null,
  expectedCacheKey: string | null,
): boolean {
  if (!desktopWorkPlansEnabled()) {
    const responseKey = readCacheSessionKey(value, null);
    if (expectedCacheKey && responseKey && responseKey !== expectedCacheKey) return false;
    return true;
  }
  if (!expectedWorkPlan || !value || typeof value !== "object" || !("notificationSession" in value)) return false;
  const session = value.notificationSession;
  return Boolean(session && typeof session === "object" && "workPlanSession" in session && session.workPlanSession === expectedWorkPlan);
}

type SessionHandlers = {
  started(): void;
  checked(connected: boolean, workPlanSession: string | null, interruptedReport: boolean, interruptedBypassCache?: boolean): void;
  failed(error: unknown): void;
};

type ReportHandlers = {
  started(): void;
  loaded(report: Report, response: unknown): void;
  failed(error: unknown): void;
};

export function createPdksLifecycle(options?: {
  now?: () => number;
  fetchImpl?: typeof fetch;
  ttlMs?: number;
  maxEntries?: number;
}) {
  const requests = createLatestRequest();
  const cache = createClosedWeekCache({
    ttlMs: options?.ttlMs,
    maxEntries: options?.maxEntries,
    now: options?.now,
  });
  let generation = 0;
  let sessionEpoch = 0;
  let activeCacheKey: string | null = null;
  let activeSessionToken: string | null = null;
  let pendingSession: { id: number; signal: AbortSignal; controller: AbortController; promise: Promise<boolean | undefined> } | null = null;
  let pendingReport: { id: number; week: string; bypassCache: boolean; promise: Promise<void> } | null = null;
  let prefetch: { week: string; controller: AbortController } | null = null;
  // A failed session check must retain the interrupted report until a later successful check.
  let interruptedReport = false;
  let interruptedBypassCache = false;
  let mutationInFlight = false;

  function cancelPrefetch() {
    prefetch?.controller.abort();
    prefetch = null;
  }

  function clearCache() {
    cancelPrefetch();
    cache.clear();
    activeCacheKey = null;
    activeSessionToken = null;
    sessionEpoch++;
  }

  function cancelReport() {
    requests.cancel();
    pendingReport = null;
  }

  function invalidate(opts?: { clearCache?: boolean }) {
    cancelReport();
    pendingSession?.controller.abort();
    pendingSession = null;
    interruptedReport = false;
    interruptedBypassCache = false;
    generation++;
    if (opts?.clearCache !== false) clearCache();
  }

  function beginMutation() {
    if (mutationInFlight) return null;
    mutationInFlight = true;
    invalidate();
    const id = generation;
    return {
      isCurrent: () => id === generation,
      finish: () => { mutationInFlight = false; },
    };
  }

  function checkSession(externalSignal: AbortSignal | undefined, handlers: SessionHandlers) {
    if (pendingSession?.id === generation && !pendingSession.signal.aborted) return pendingSession.promise;
    const controller = new AbortController();
    const signal = externalSignal ? AbortSignal.any([externalSignal, controller.signal]) : controller.signal;
    if (pendingReport?.id === generation) {
      interruptedReport = true;
      interruptedBypassCache = pendingReport.bypassCache;
    }
    const id = ++generation;
    handlers.started();
    const promise = (async () => {
      try {
        let result = await api("/api/session", { signal });
        if (signal.aborted || id !== generation) return;
        let connected = readSessionResponse(result, "/api/session", "GET");
        if (!connected && window.pofisRememberedSession) {
          clearCache();
          const recovered = readRememberedResult(await window.pofisRememberedSession.recover(false));
          if (signal.aborted || id !== generation) return;
          if (typeof recovered === "boolean") {
            connected = recovered;
            if (connected) {
              result = await api("/api/session", { signal });
              if (signal.aborted || id !== generation) return;
              connected = readSessionResponse(result, "/api/session", "GET");
            }
          } else {
            connected = recovered.connected;
            if (connected) {
              if (typeof recovered.workPlanSession === "string" && /^[a-f0-9]{64}$/.test(recovered.workPlanSession)) {
                result = { connected: true, workPlanSession: recovered.workPlanSession };
              } else {
                result = await api("/api/session", { signal });
                if (signal.aborted || id !== generation) return;
                connected = readSessionResponse(result, "/api/session", "GET");
              }
            }
          }
        }
        const workPlanSession = connected ? readWorkPlanSession(result) : null;
        if (!connected) {
          clearCache();
        } else {
          const nextKey = readCacheSessionKey(result, workPlanSession);
          const nextToken = workPlanSession ? `plan:${workPlanSession}` : readNotificationSessionToken(result);
          if (nextKey !== activeCacheKey || nextToken !== activeSessionToken) {
            clearCache();
            activeCacheKey = nextKey;
            activeSessionToken = nextToken;
          }
        }
        const resumeReport = interruptedReport;
        const resumeBypassCache = interruptedBypassCache;
        interruptedReport = false;
        interruptedBypassCache = false;
        handlers.checked(connected, workPlanSession, resumeReport, resumeBypassCache);
        return connected;
      } catch (error) {
        if (!signal.aborted && id === generation) handlers.failed(error);
      } finally {
        if (pendingSession?.id === id) pendingSession = null;
      }
    })();
    pendingSession = { id, signal, controller, promise };
    return promise;
  }

  function loadReport(
    week: string,
    workPlanSession: string | null,
    handlers: ReportHandlers,
    opts?: { bypassCache?: boolean; currentWeek?: string },
  ) {
    if (mutationInFlight) return Promise.resolve();
    cancelPrefetch();
    const bypassCache = Boolean(opts?.bypassCache);
    if (bypassCache) {
      cache.delete(week);
    }
    const effectiveCacheKey = workPlanSession ? `plan:${workPlanSession}` : activeCacheKey;
    if (!bypassCache && !pendingSession && effectiveCacheKey && opts?.currentWeek && isClosedWeek(week, opts.currentWeek)) {
      const cached = cache.get(week, effectiveCacheKey);
      if (cached) {
        cancelReport();
        interruptedReport = false;
        interruptedBypassCache = false;
        generation++;
        handlers.loaded(cached.report, cached.response);
        return Promise.resolve();
      }
    }
    if (pendingReport?.id === generation && pendingReport.week === week && (!bypassCache || pendingReport.bypassCache)) {
      return pendingReport.promise;
    }
    interruptedReport = false;
    interruptedBypassCache = false;
    const id = ++generation;
    const epoch = sessionEpoch;
    handlers.started();
    const promise = (async () => {
      try {
        const result = await requests.run(
          `/api/report?${new URLSearchParams({
            person: REPORT_ACCESS.person,
            from: week,
            to: addDays(week, 6),
            ...(bypassCache ? { refresh: "1" } : {}),
          })}`,
          {},
          options?.fetchImpl,
        );
        if (!result || id !== generation) return;
        const responseKey = readCacheSessionKey(result, workPlanSession);
        if (!reportBelongsToSession(result, workPlanSession, effectiveCacheKey)) {
          clearCache();
          throw new ApiError(ui.apiErrors.responseUnreadable, 200, "INVALID_RESPONSE", {
            apiPath: "/api/report", apiMethod: "GET", diagnostic: ui.sourceErrors.reportContractMismatch,
          });
        }
        const parsed = readReportResponse(result, week, addDays(week, 6));
        if (epoch === sessionEpoch && responseKey) {
          activeCacheKey = responseKey;
          activeSessionToken ??= workPlanSession ? `plan:${workPlanSession}` : readNotificationSessionToken(result);
          if (opts?.currentWeek) {
            const serverWeek = serverWeekForReport(parsed.fetchedAt, opts.currentWeek);
            if (isClosedWeek(week, opts.currentWeek) && isClosedWeek(week, serverWeek)) {
              cache.set(week, responseKey, parsed, result);
            }
          }
        }
        handlers.loaded(parsed, result);
      } catch (error) {
        if (id === generation) handlers.failed(error);
      } finally {
        if (pendingReport?.id === id) pendingReport = null;
      }
    })();
    pendingReport = { id, week, bypassCache, promise };
    return promise;
  }

  function prefetchClosedWeek(
    week: string,
    workPlanSession: string | null,
    currentWeek: string,
    onSessionExpired?: (error: unknown) => void,
  ): Promise<void> {
    const effectiveCacheKey = workPlanSession ? `plan:${workPlanSession}` : activeCacheKey;
    if (mutationInFlight || pendingSession || !effectiveCacheKey || !isClosedWeek(week, currentWeek) || cache.has(week, effectiveCacheKey)) {
      return Promise.resolve();
    }
    if (prefetch?.week === week) return Promise.resolve();
    cancelPrefetch();
    const controller = new AbortController();
    const current = { week, controller };
    prefetch = current;
    const epoch = sessionEpoch;
    const path = `/api/report?${new URLSearchParams({ person: REPORT_ACCESS.person, from: week, to: addDays(week, 6) })}`;
    return api(path, { signal: controller.signal }, options?.fetchImpl)
      .then((result) => {
        if (controller.signal.aborted || epoch !== sessionEpoch || mutationInFlight) return;
        const responseKey = readCacheSessionKey(result, workPlanSession);
        if (!responseKey || responseKey !== effectiveCacheKey || !reportBelongsToSession(result, workPlanSession, effectiveCacheKey)) {
          return;
        }
        const parsed = readReportResponse(result, week, addDays(week, 6));
        const serverWeek = serverWeekForReport(parsed.fetchedAt, currentWeek);
        if (isClosedWeek(week, currentWeek) && isClosedWeek(week, serverWeek)) {
          cache.set(week, responseKey, parsed, result);
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted && toRequestFailure(error, "report").kind === "session-expired") {
          onSessionExpired?.(error);
        }
        // Arka plan ön yüklemesi sessizdir; diğer hatalar ana akışı kesmez.
      })
      .finally(() => {
        if (prefetch === current) prefetch = null;
      });
  }

  function acceptDesktopReport(value: NotificationReport, week: string, state: PdksState, inactive: boolean): Report | null {
    if (inactive || !state.connected || (state.busy && state.busy !== "report") || mutationInFlight || value.from !== week) return null;
    if (!reportBelongsToSession(value, state.workPlanSession, activeCacheKey)) return null;
    const next = readReportResponse(value, week, addDays(week, 6));
    if (state.report?.from === next.from && state.report.to === next.to) {
      const difference = Date.parse(next.fetchedAt) - Date.parse(state.report.fetchedAt);
      if (difference < 0 || (difference === 0 && state.busy === "report")) return null;
    }
    invalidate({ clearCache: false });
    return next;
  }

  async function verifySessionAfterExpiry(onExpired: () => void, onError: (error: unknown) => void) {
    if (mutationInFlight) return;
    const id = generation;
    try {
      const result = await api("/api/session", { signal: AbortSignal.timeout(SESSION_POLICY.heartbeatTimeoutMs) });
      if (id !== generation || mutationInFlight) return;
      if (!readSessionResponse(result, "/api/session", "GET")) onExpired();
    } catch (error) {
      if (id === generation && !mutationInFlight) onError(error);
    }
  }

  return {
    cancelReport, invalidate, clearCache, beginMutation, checkSession, loadReport, prefetchClosedWeek, acceptDesktopReport, verifySessionAfterExpiry,
    isMutating: () => mutationInFlight,
    hasPendingRequests: () => Boolean(pendingSession || pendingReport),
  };
}
