"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AnnualLeaveApiResponse,
  AnnualLeaveData,
  AnnualLeaveDisconnectReason,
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
    }
  | { kind: "loaded"; data: AnnualLeaveData }
  | { kind: "error"; code?: string; message: string };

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

function readErrorInfo(error: unknown, fallback: string): { code?: string; message: string } {
  if (error && typeof error === "object") {
    const record = error as { code?: unknown; message?: unknown };
    const code = typeof record.code === "string" ? record.code : undefined;
    const message =
      typeof record.message === "string" && record.message.trim()
        ? record.message
        : fallback;
    return { code, message };
  }
  return { message: fallback };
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
    ): Promise<AnnualLeaveState | null> => {
      const bridge = window.pofisRememberedSession;
      if (!bridge?.connectAnnualLeave) {
        return { kind: "connect", reason, requiresUsername };
      }
      const result = await bridge.connectAnnualLeave();
      if (signal.aborted || !mountedRef.current) return null;
      if (!result.ok) {
        if (isSessionExpired(result.error)) {
          await onSessionExpired(result.error);
          return null;
        }
        if (result.error.code === "KKYS_AUTH_FAILED") {
          return {
            kind: "connect",
            reason,
            requiresUsername,
            errorCode: result.error.code,
            errorMessage: ui.annualLeaveErrors.authFailed,
          };
        }
        if (result.error.code === "KKYS_ACCOUNT_MISMATCH") {
          return {
            kind: "connect",
            reason,
            requiresUsername,
            errorCode: result.error.code,
            errorMessage: ui.annualLeaveErrors.accountMismatch,
          };
        }
        return {
          kind: "error",
          code: result.error.code,
          message:
            result.error.code === "KKYS_SOURCE_CHANGED"
              ? ui.annualLeaveErrors.sourceChanged
              : ui.annualLeave.unavailable,
        };
      }
      if (!result.value.connected) {
        return { kind: "connect", reason, requiresUsername };
      }
      const parsed = readAnnualLeaveApiResponse(result.value.payload);
      if (!parsed.connected) {
        return {
          kind: "connect",
          reason: parsed.reason,
          requiresUsername: parsed.requiresUsername,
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
          setState({ kind: "error", code: info.code, message: info.message });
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
    async (input: { username?: string; password: string }) => {
      if (connectInFlightRef.current) return;
      connectInFlightRef.current = true;
      setConnecting(true);
      setState((current) =>
        current.kind === "connect"
          ? { ...current, errorCode: undefined, errorMessage: undefined }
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
                password: input.password,
              }),
            });
        if (!mountedRef.current) return;
        const parsed = readAnnualLeaveApiResponse(raw);
        if (!parsed.connected) {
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
              }
            : { kind: "error", code: info.code, message: info.message },
        );
      } finally {
        connectInFlightRef.current = false;
        if (mountedRef.current) setConnecting(false);
      }
    },
    [loadDemo, onSessionExpired, today],
  );

  return {
    state,
    refreshing,
    refreshError,
    connecting,
    connect,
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
