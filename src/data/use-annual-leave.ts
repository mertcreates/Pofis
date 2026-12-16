"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  isAnnualLeaveSourceId,
  type AnnualLeaveApiResponse,
  type AnnualLeaveData,
  type AnnualLeaveDisconnectReason,
  type AnnualLeaveSourceId,
} from "@/domain/rules/annual-leave";
import { api } from "@/lib/api-client.js";
import { readAnnualLeaveApiResponse } from "@/lib/annual-leave/response";
import { getIstanbulDate } from "@/lib/meals/dates";
import { isSessionExpired } from "@/lib/pdks-failure";
import { ui } from "@/lib/ui-text.js";

export type AnnualLeaveState =
  | { kind: "idle" }
  | { kind: "loading" }
  | {
      kind: "connect";
      reason: AnnualLeaveDisconnectReason;
      requiresUsername: boolean;
      errorCode?: string;
      errorMessage?: string;
      suggestedSource?: AnnualLeaveSourceId;
      preferredSource?: AnnualLeaveSourceId;
    }
  | { kind: "loaded"; data: AnnualLeaveData }
  | {
      kind: "error";
      code?: string;
      message: string;
      suggestedSource?: AnnualLeaveSourceId;
    };

export type AnnualLeaveDemoLoader = () => Promise<AnnualLeaveApiResponse>;

function resolveLoadedDay(
  data: AnnualLeaveData,
  isDemo: boolean,
  fallbackToday: string | undefined,
): string | undefined {
  if (isDemo) return fallbackToday;
  const fetchedMs = Date.parse(data.fetchedAt);
  if (Number.isFinite(fetchedMs)) {
    return getIstanbulDate(new Date(fetchedMs));
  }
  return fallbackToday;
}

function readSuggestedSource(details: unknown): AnnualLeaveSourceId | undefined {
  if (!details || typeof details !== "object" || Array.isArray(details)) return undefined;
  const value = (details as Record<string, unknown>).suggestedSource;
  return isAnnualLeaveSourceId(value) ? value : undefined;
}

function readErrorInfo(
  error: unknown,
  fallback: string,
): { code?: string; message: string; suggestedSource?: AnnualLeaveSourceId } {
  if (error && typeof error === "object") {
    const record = error as { code?: unknown; message?: unknown; details?: unknown };
    const code = typeof record.code === "string" ? record.code : undefined;
    const message =
      typeof record.message === "string" && record.message.trim()
        ? record.message
        : fallback;
    const suggestedSource = readSuggestedSource(record.details);
    return { code, message, suggestedSource };
  }
  return { message: fallback };
}

function mapRememberedErrorToState(
  reason: AnnualLeaveDisconnectReason,
  requiresUsername: boolean,
  error: { code: string; details?: Record<string, string | number> },
): AnnualLeaveState {
  const suggestedSource = readSuggestedSource(error.details);
  if (error.code === "LEAVE_AUTH_FAILED") {
    return {
      kind: "connect",
      reason,
      requiresUsername,
      errorCode: error.code,
      errorMessage: ui.annualLeaveErrors.authFailed,
    };
  }
  if (error.code === "LEAVE_ACCOUNT_MISMATCH") {
    return {
      kind: "connect",
      reason,
      requiresUsername,
      errorCode: error.code,
      errorMessage: ui.annualLeaveErrors.accountMismatch,
    };
  }
  if (error.code === "LEAVE_WRONG_SOURCE") {
    return {
      kind: "error",
      code: error.code,
      message: suggestedSource
        ? ui.annualLeaveErrors.wrongSource(ui.annualLeave.sourceLabel[suggestedSource])
        : ui.annualLeaveErrors.sourceChanged,
      suggestedSource,
    };
  }
  if (error.code === "LEAVE_UNASSIGNED_ORGANIZATION") {
    return {
      kind: "error",
      code: error.code,
      message: ui.annualLeaveErrors.unassignedOrganization,
    };
  }
  if (error.code === "LEAVE_MAINTENANCE") {
    return {
      kind: "error",
      code: error.code,
      message: ui.annualLeaveErrors.maintenance,
    };
  }
  return {
    kind: "error",
    code: error.code,
    message:
      error.code === "LEAVE_SOURCE_CHANGED"
        ? ui.annualLeaveErrors.sourceChanged
        : ui.annualLeave.unavailable,
  };
}

export function useAnnualLeave(
  enabled: boolean,
  onSessionExpired: (error: unknown) => Promise<void>,
  loadDemo?: AnnualLeaveDemoLoader,
  today?: string,
) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<AnnualLeaveState>({ kind: "idle" });
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState("");
  const [connecting, setConnecting] = useState(false);

  const hasLoadedRef = useRef(false);
  const loadedDayRef = useRef<string | undefined>(undefined);
  const lastAttemptRef = useRef(-1);
  const lastLoaderRef = useRef<AnnualLeaveDemoLoader | undefined>(loadDemo);
  const connectInFlightRef = useRef(false);
  const requiresUsernameRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const tryRememberedAutoConnect = useCallback(
    async (
      reason: AnnualLeaveDisconnectReason,
      requiresUsername: boolean,
      signal: AbortSignal,
      source?: AnnualLeaveSourceId,
    ): Promise<AnnualLeaveState | null> => {
      const bridge = window.pofisRememberedSession;
      if (!bridge?.connectAnnualLeave) {
        return {
          kind: "connect",
          reason,
          requiresUsername,
          ...(source ? { preferredSource: source } : {}),
        };
      }
      const result = await bridge.connectAnnualLeave(source);
      if (signal.aborted || !mountedRef.current) return null;
      if (!result.ok) {
        if (isSessionExpired(result.error)) {
          await onSessionExpired(result.error);
          return null;
        }
        return mapRememberedErrorToState(reason, requiresUsername, result.error);
      }
      if (!result.value.connected) {
        return {
          kind: "connect",
          reason,
          requiresUsername,
          ...(source ? { preferredSource: source } : {}),
        };
      }
      const parsed = readAnnualLeaveApiResponse(result.value.payload);
      if (!parsed.connected) {
        return {
          kind: "connect",
          reason: parsed.reason,
          requiresUsername: parsed.requiresUsername,
          ...(source ? { preferredSource: source } : {}),
        };
      }
      return { kind: "loaded", data: parsed.data };
    },
    [onSessionExpired],
  );

  useEffect(() => {
    if (!enabled) {
      setRefreshing(false);
      setState((current) => (current.kind === "loading" ? { kind: "idle" } : current));
      return;
    }

    if (lastLoaderRef.current !== loadDemo) {
      lastLoaderRef.current = loadDemo;
      hasLoadedRef.current = false;
      loadedDayRef.current = undefined;
      lastAttemptRef.current = -1;
    }

    const dayChanged =
      hasLoadedRef.current &&
      today !== undefined &&
      loadedDayRef.current !== undefined &&
      loadedDayRef.current !== today;
    const attemptChanged = attempt !== lastAttemptRef.current;

    if (hasLoadedRef.current && !attemptChanged && !dayChanged) {
      return;
    }

    const controller = new AbortController();
    const isBackgroundRefresh = hasLoadedRef.current;
    const refreshParam = attempt > 0 && isBackgroundRefresh ? "?refresh=1" : "";
    lastAttemptRef.current = attempt;

    if (isBackgroundRefresh) {
      setRefreshing(true);
      setRefreshError("");
    } else {
      setState({ kind: "loading" });
      setRefreshing(false);
      setRefreshError("");
    }

    const request = loadDemo
      ? loadDemo()
      : api(`/api/annual-leave${refreshParam}`, { signal: controller.signal });

    void (async () => {
      try {
        const raw = await request;
        if (controller.signal.aborted || !mountedRef.current) return;
        const parsed = readAnnualLeaveApiResponse(raw);
        if (parsed.connected) {
          hasLoadedRef.current = true;
          loadedDayRef.current = resolveLoadedDay(parsed.data, Boolean(loadDemo), today);
          setState({ kind: "loaded", data: parsed.data });
          setRefreshing(false);
          setRefreshError("");
          return;
        }

        requiresUsernameRef.current = parsed.requiresUsername;
        const nextState = await tryRememberedAutoConnect(parsed.reason, parsed.requiresUsername, controller.signal);
        if (controller.signal.aborted || !mountedRef.current || !nextState) return;
        if (nextState.kind === "loaded") {
          hasLoadedRef.current = true;
          loadedDayRef.current = resolveLoadedDay(nextState.data, Boolean(loadDemo), today);
          setState(nextState);
          setRefreshing(false);
          setRefreshError("");
          return;
        }
        if (isBackgroundRefresh && nextState.kind === "error") {
          setRefreshing(false);
          setRefreshError(nextState.message);
          return;
        }
        hasLoadedRef.current = false;
        loadedDayRef.current = undefined;
        setRefreshing(false);
        setState(nextState);
      } catch (error) {
        if (controller.signal.aborted || !mountedRef.current) return;
        if (isSessionExpired(error)) {
          await onSessionExpired(error);
          return;
        }
        const info = readErrorInfo(
          error,
          isBackgroundRefresh ? ui.annualLeave.refreshFailed : ui.annualLeave.unavailable,
        );
        setRefreshing(false);
        if (isBackgroundRefresh) {
          setRefreshError(info.message);
        } else {
          setState({
            kind: "error",
            code: info.code,
            message: info.message,
            suggestedSource: info.suggestedSource,
          });
        }
      }
    })();

    return () => {
      controller.abort();
      setRefreshing(false);
      setState((current) => (current.kind === "loading" ? { kind: "idle" } : current));
    };
  }, [enabled, attempt, onSessionExpired, loadDemo, today, tryRememberedAutoConnect]);

  const connect = useCallback(
    async (input: { username?: string; password: string; source?: "auto" | AnnualLeaveSourceId }) => {
      if (connectInFlightRef.current) return;
      connectInFlightRef.current = true;
      setConnecting(true);
      setState((current) =>
        current.kind === "connect"
          ? { ...current, errorCode: undefined, errorMessage: undefined, suggestedSource: undefined }
          : current,
      );
      try {
        const raw = loadDemo
          ? await loadDemo()
          : await api("/api/annual-leave/connect", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                ...(input.username ? { username: input.username } : {}),
                ...(input.source ? { source: input.source } : {}),
                password: input.password,
              }),
            });
        if (!mountedRef.current) return;
        const parsed = readAnnualLeaveApiResponse(raw);
        if (!parsed.connected) {
          requiresUsernameRef.current = parsed.requiresUsername;
          setState({
            kind: "connect",
            reason: parsed.reason,
            requiresUsername: parsed.requiresUsername,
          });
          return;
        }
        hasLoadedRef.current = true;
        loadedDayRef.current = resolveLoadedDay(parsed.data, Boolean(loadDemo), today);
        setRefreshError("");
        setState({ kind: "loaded", data: parsed.data });
      } catch (error) {
        if (!mountedRef.current) return;
        if (isSessionExpired(error)) {
          await onSessionExpired(error);
          return;
        }
        const info = readErrorInfo(error, ui.annualLeave.unavailable);
        setState((current) =>
          current.kind === "connect"
            ? {
                ...current,
                errorCode: info.code,
                errorMessage: info.message,
                suggestedSource: info.suggestedSource,
              }
            : {
                kind: "error",
                code: info.code,
                message: info.message,
                suggestedSource: info.suggestedSource,
              },
        );
      } finally {
        connectInFlightRef.current = false;
        if (mountedRef.current) setConnecting(false);
      }
    },
    [loadDemo, onSessionExpired, today],
  );

  const retryWithSource = useCallback(
    async (source: AnnualLeaveSourceId) => {
      if (connectInFlightRef.current) return;
      const bridge = window.pofisRememberedSession;
      if (!bridge?.connectAnnualLeave) {
        hasLoadedRef.current = false;
        setRefreshError("");
        setState({
          kind: "connect",
          reason: "not-connected",
          requiresUsername: requiresUsernameRef.current,
          preferredSource: source,
        });
        return;
      }

      connectInFlightRef.current = true;
      setConnecting(true);
      setRefreshError("");
      setState({ kind: "loading" });
      const controller = new AbortController();
      try {
        const nextState = await tryRememberedAutoConnect(
          "not-connected",
          requiresUsernameRef.current,
          controller.signal,
          source,
        );
        if (!mountedRef.current || !nextState) return;
        if (nextState.kind === "loaded") {
          hasLoadedRef.current = true;
          loadedDayRef.current = resolveLoadedDay(nextState.data, Boolean(loadDemo), today);
        } else {
          hasLoadedRef.current = false;
          loadedDayRef.current = undefined;
        }
        setState(nextState);
      } finally {
        controller.abort();
        connectInFlightRef.current = false;
        if (mountedRef.current) setConnecting(false);
      }
    },
    [loadDemo, today, tryRememberedAutoConnect],
  );

  return {
    state,
    refreshing,
    refreshError,
    connecting,
    connect,
    retryWithSource,
    retry: () => {
      hasLoadedRef.current = false;
      setRefreshError("");
      setAttempt((current) => current + 1);
    },
    refresh: () => {
      setRefreshError("");
      setAttempt((current) => current + 1);
    },
  };
}
