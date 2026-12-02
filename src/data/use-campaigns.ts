"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api-client.js";
import { readCampaignsApiResponse } from "@/lib/campaigns/response";
import type { CampaignListResponse } from "@/lib/campaigns/types";
import { getIstanbulDate } from "@/lib/meals/dates";
import { isSessionExpired } from "@/lib/pdks-failure";

export type CampaignsState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "loaded"; data: CampaignListResponse }
  | { kind: "error" };

export type CampaignDemoLoader = () => Promise<CampaignListResponse>;

export function shouldReloadCampaigns(state: {
  enabled: boolean;
  hasLoaded: boolean;
  loadedDay: string | undefined;
  today: string | undefined;
  attempt: number;
  lastAttempt: number;
}): boolean {
  if (!state.enabled) return false;
  if (!state.hasLoaded) return true;
  if (state.attempt !== state.lastAttempt) return true;
  if (state.today !== undefined && state.loadedDay !== undefined && state.loadedDay !== state.today) {
    return true;
  }
  return false;
}

function resolveLoadedDay(data: CampaignListResponse, isDemo: boolean, fallbackToday: string | undefined): string | undefined {
  if (isDemo) return fallbackToday;
  const fetchedMs = Date.parse(data.fetchedAt);
  if (Number.isFinite(fetchedMs)) {
    return getIstanbulDate(new Date(fetchedMs));
  }
  return fallbackToday;
}

export function useCampaigns(
  enabled: boolean,
  onSessionExpired: (error: unknown) => Promise<void>,
  loadDemo?: CampaignDemoLoader,
  today?: string,
) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<CampaignsState>({ kind: "idle" });
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState(false);
  const hasLoadedRef = useRef(false);
  const loadedDayRef = useRef<string | undefined>(undefined);
  const lastAttemptRef = useRef(0);
  const lastLoaderRef = useRef<CampaignDemoLoader | undefined>(loadDemo);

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
    }

    if (!shouldReloadCampaigns({
      enabled,
      hasLoaded: hasLoadedRef.current,
      loadedDay: loadedDayRef.current,
      today,
      attempt,
      lastAttempt: lastAttemptRef.current,
    })) {
      return;
    }

    const controller = new AbortController();
    lastAttemptRef.current = attempt;
    const backgroundRefresh = hasLoadedRef.current;

    if (backgroundRefresh) {
      setRefreshing(true);
      setRefreshError(false);
    } else {
      setState({ kind: "loading" });
      setRefreshing(false);
      setRefreshError(false);
    }

    const request = loadDemo
      ? loadDemo()
      : api("/api/campaigns", { signal: controller.signal });

    void request
      .then((result) => {
        if (controller.signal.aborted) return;
        const data = readCampaignsApiResponse(result);
        hasLoadedRef.current = true;
        loadedDayRef.current = resolveLoadedDay(data, Boolean(loadDemo), today);
        setState({ kind: "loaded", data });
        setRefreshing(false);
        setRefreshError(false);
      })
      .catch(async (error) => {
        if (controller.signal.aborted) return;
        if (isSessionExpired(error)) await onSessionExpired(error);
        if (controller.signal.aborted) return;
        setRefreshing(false);
        if (hasLoadedRef.current) {
          setRefreshError(true);
        } else {
          setState({ kind: "error" });
        }
      });

    return () => {
      controller.abort();
      setRefreshing(false);
      setState((current) => (current.kind === "loading" ? { kind: "idle" } : current));
    };
  }, [enabled, attempt, onSessionExpired, loadDemo, today]);

  return {
    state,
    refreshing,
    refreshError,
    retry: () => {
      hasLoadedRef.current = false;
      setRefreshError(false);
      setAttempt((current) => current + 1);
    },
    refresh: () => {
      setRefreshError(false);
      setAttempt((current) => current + 1);
    },
  };
}
