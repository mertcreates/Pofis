"use client";

import { useEffect, useEffectEvent, useState } from "react";
import type { Report } from "@/domain/report";
import { REPORT_ACCESS } from "@/domain/rules/report-access";
import {
  OFFICE_RHYTHM_POLICY,
  officeRhythmRange,
  summarizeOfficeRhythm,
  type OfficeRhythmSummary,
} from "@/domain/rules/office-rhythm";
import { readReportResponse } from "@/data/report-response";
import { api, ApiError } from "@/lib/api-client.js";
import { isSessionExpired } from "@/lib/pdks-failure";
import { ui } from "@/lib/ui-text.js";

export type OfficeRhythmLoader = (
  from: string,
  to: string,
  signal: AbortSignal,
) => Promise<Report>;

export type OfficeRhythmData = {
  report: Report;
  summary: OfficeRhythmSummary;
  rangeDays: number;
  reducedRange: boolean;
};

export type OfficeRhythmState =
  | { kind: "idle" }
  | { kind: "loading" }
  | ({ kind: "loaded" } & OfficeRhythmData)
  | { kind: "error"; message: string };

const MAX_CACHE_ENTRIES = 8;
const rhythmCache = new Map<string, OfficeRhythmData>();

export function clearOfficeRhythmCache() {
  rhythmCache.clear();
}

function setCache(key: string, value: OfficeRhythmData) {
  rhythmCache.delete(key);
  rhythmCache.set(key, value);
  while (rhythmCache.size > MAX_CACHE_ENTRIES) {
    const oldest = rhythmCache.keys().next().value;
    if (oldest === undefined) break;
    rhythmCache.delete(oldest);
  }
}

export async function fetchOfficeRhythm({
  today,
  cacheKey = "default",
  signal,
  loader,
  requestReport,
  bypassCache = false,
}: {
  today: string;
  cacheKey?: string;
  signal: AbortSignal;
  loader?: OfficeRhythmLoader;
  requestReport?: (from: string, to: string, signal: AbortSignal) => Promise<unknown>;
  bypassCache?: boolean;
}): Promise<OfficeRhythmData> {
  const entryKey = `${cacheKey}:${today}:${loader ? "demo" : "live"}`;
  if (!bypassCache) {
    const cached = rhythmCache.get(entryKey);
    if (cached) return cached;
  }

  const candidates = loader
    ? [OFFICE_RHYTHM_POLICY.preferredDays]
    : [OFFICE_RHYTHM_POLICY.preferredDays, ...OFFICE_RHYTHM_POLICY.fallbackDays];

  const fetchLive = requestReport ?? (async (from: string, to: string, requestSignal: AbortSignal, forceRefresh: boolean) =>
    api(
      `/api/report?${new URLSearchParams({
        person: REPORT_ACCESS.person,
        from,
        to,
        ...(forceRefresh ? { refresh: "1" } : {}),
      })}`,
      { signal: requestSignal },
    )
  );

  let lastError: unknown;
  for (const days of candidates) {
    const range = officeRhythmRange(today, days);
    try {
      const raw = loader
        ? await loader(range.from, range.to, signal)
        : requestReport
          ? await requestReport(range.from, range.to, signal)
          : await fetchLive(range.from, range.to, signal, bypassCache);
      const report = readReportResponse(raw, range.from, range.to);
      const summary = summarizeOfficeRhythm(report.passages, range.from, range.to, today);
      const data: OfficeRhythmData = {
        report,
        summary,
        rangeDays: range.days,
        reducedRange: range.days < OFFICE_RHYTHM_POLICY.preferredDays,
      };
      setCache(entryKey, data);
      return data;
    } catch (error) {
      lastError = error;
      if (!loader && error instanceof ApiError && error.code === "TOO_MANY_RESULTS" && days !== candidates.at(-1)) {
        continue;
      }
      throw error;
    }
  }
  throw lastError;
}

export function useOfficeRhythm({
  enabled,
  today,
  cacheKey = "default",
  onSessionExpired,
  loader,
  onReportLoaded,
}: {
  enabled: boolean;
  today: string;
  cacheKey?: string;
  onSessionExpired: (error: unknown) => Promise<void>;
  loader?: OfficeRhythmLoader;
  onReportLoaded?: (report: Report) => void;
}) {
  const entryKey = `${cacheKey}:${today}:${loader ? "demo" : "live"}`;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<OfficeRhythmState>(() => {
    const cached = rhythmCache.get(entryKey);
    return cached ? { kind: "loaded", ...cached } : { kind: "idle" };
  });

  const handleLoaded = useEffectEvent((report: Report) => {
    onReportLoaded?.(report);
  });

  const handleExpired = useEffectEvent(async (error: unknown) => {
    await onSessionExpired(error);
  });

  useEffect(() => {
    if (!enabled) return;
    const cached = attempt === 0 ? rhythmCache.get(entryKey) : undefined;
    if (cached) {
      setState({ kind: "loaded", ...cached });
      handleLoaded(cached.report);
      return;
    }

    const controller = new AbortController();
    setState({ kind: "loading" });

    void fetchOfficeRhythm({
      today,
      cacheKey,
      signal: controller.signal,
      loader,
      bypassCache: attempt > 0,
    })
      .then((data) => {
        if (controller.signal.aborted) return;
        setState({ kind: "loaded", ...data });
        handleLoaded(data.report);
      })
      .catch(async (error) => {
        if (controller.signal.aborted) return;
        if (isSessionExpired(error)) await handleExpired(error);
        if (controller.signal.aborted) return;
        setState({
          kind: "error",
          message: error instanceof Error && error.message ? error.message : ui.reportFailed,
        });
      });

    return () => controller.abort();
  }, [enabled, today, cacheKey, entryKey, attempt, loader]);

  return {
    state,
    refresh() {
      rhythmCache.delete(entryKey);
      setAttempt((value) => value + 1);
    },
    retry() {
      rhythmCache.delete(entryKey);
      setAttempt((value) => value + 1);
    },
  };
}
