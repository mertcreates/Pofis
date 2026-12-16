"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { Report, SourcePassage } from "@/domain/report";
import { getPublicHolidayCatalogVersion } from "@/domain/rules/public-holidays";
import { REPORT_ACCESS } from "@/domain/rules/report-access";
import {
  OFFICE_RHYTHM_POLICY,
  officeRhythmRange,
  officeYearRange,
  splitChunkInHalf,
  splitDateRange,
  summarizeOfficeRhythm,
  type OfficeRhythmPeriod,
  type OfficeRhythmSummary,
} from "@/domain/rules/office-rhythm";
import { readReportResponse } from "@/data/report-response";
import { usePublicHolidaysVersion } from "@/data/use-public-holidays";
import { api, ApiError } from "@/lib/api-client.js";
import { isSessionExpired } from "@/lib/pdks-failure";
import { ui } from "@/lib/ui-text.js";

export type OfficeRhythmLoader = (
  from: string,
  to: string,
  signal: AbortSignal,
) => Promise<Report>;

export type OfficeRhythmProgress = {
  completed: number;
  total: number;
};

export type OfficeRhythmData = {
  period: OfficeRhythmPeriod;
  report: Report;
  summary: OfficeRhythmSummary;
  chunkCount: number;
};

export type OfficeRhythmState =
  | { kind: "idle" }
  | { kind: "loading"; progress?: OfficeRhythmProgress }
  | ({ kind: "loaded" } & OfficeRhythmData)
  | { kind: "error"; message: string };

const MAX_CACHE_ENTRIES = 12;
const rhythmCache = new Map<string, OfficeRhythmData>();

export function clearOfficeRhythmCache() {
  rhythmCache.clear();
}

function periodCacheKey(period: OfficeRhythmPeriod): string {
  return period.kind === "year"
    ? `year:${period.year}`
    : `recent:${period.days ?? OFFICE_RHYTHM_POLICY.preferredDays}`;
}

function resolvePeriodRange(period: OfficeRhythmPeriod, today: string): { from: string; to: string } {
  if (period.kind === "year") {
    const yearRange = officeYearRange(period.year, today);
    if (!yearRange) {
      throw new Error(ui.pofiRoom.rhythm.error);
    }
    return { from: yearRange.from, to: yearRange.to };
  }
  const recent = officeRhythmRange(today, period.days);
  return { from: recent.from, to: recent.to };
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
  period = { kind: "recent" },
  cacheKey = "default",
  signal,
  loader,
  requestReport,
  bypassCache = false,
  onProgress,
}: {
  today: string;
  period?: OfficeRhythmPeriod;
  cacheKey?: string;
  signal: AbortSignal;
  loader?: OfficeRhythmLoader;
  requestReport?: (
    from: string,
    to: string,
    signal: AbortSignal,
    forceRefresh?: boolean,
  ) => Promise<unknown>;
  bypassCache?: boolean;
  onProgress?: (progress: OfficeRhythmProgress) => void;
}): Promise<OfficeRhythmData> {
  const holidayVersion = getPublicHolidayCatalogVersion();
  const entryKey = `${cacheKey}:${today}:${periodCacheKey(period)}:h${holidayVersion}:${loader ? "demo" : "live"}`;
  if (!bypassCache) {
    const cached = rhythmCache.get(entryKey);
    if (cached) return cached;
  }

  const range = resolvePeriodRange(period, today);

  if (loader) {
    signal.throwIfAborted();
    const raw = await loader(range.from, range.to, signal);
    const report = readReportResponse(raw, range.from, range.to);
    const summary = summarizeOfficeRhythm(report.passages, range.from, range.to, today);
    const data: OfficeRhythmData = {
      period,
      report,
      summary,
      chunkCount: 1,
    };
    setCache(entryKey, data);
    return data;
  }

  const fetchChunk = requestReport
    ? (from: string, to: string, requestSignal: AbortSignal, forceRefresh: boolean) =>
        requestReport(from, to, requestSignal, forceRefresh)
    : (from: string, to: string, requestSignal: AbortSignal, forceRefresh: boolean) =>
        api(
          `/api/report?${new URLSearchParams({
            person: REPORT_ACCESS.person,
            from,
            to,
            ...(forceRefresh ? { refresh: "1" } : {}),
          })}`,
          { signal: requestSignal },
        );

  const queue = splitDateRange(range.from, range.to, OFFICE_RHYTHM_POLICY.chunkDays);
  let completed = 0;
  let total = queue.length;
  onProgress?.({ completed, total });

  const passages: SourcePassage[] = [];
  let latestPerson: Report["person"] | null = null;
  let latestFetchedAt = "";
  let latestFetchedMs = -1;
  let clearedServerCache = false;

  while (queue.length > 0) {
    signal.throwIfAborted();
    const chunk = queue.shift()!;
    try {
      const forceRefresh = bypassCache && !clearedServerCache;
      const raw = await fetchChunk(chunk.from, chunk.to, signal, forceRefresh);

      const part = readReportResponse(raw, chunk.from, chunk.to);
      if (forceRefresh) clearedServerCache = true;
      latestPerson = part.person;
      const partFetchedMs = Date.parse(part.fetchedAt);
      if (!latestFetchedAt || (Number.isFinite(partFetchedMs) && partFetchedMs >= latestFetchedMs)) {
        latestFetchedMs = partFetchedMs;
        latestFetchedAt = part.fetchedAt;
      }
      if (part.passages.length > 0) {
        passages.push(...part.passages);
      }
      completed += 1;
      onProgress?.({ completed, total });
    } catch (error) {
      if (error instanceof ApiError && error.code === "TOO_MANY_RESULTS") {
        const halves = splitChunkInHalf(chunk);
        if (halves) {
          queue.unshift(halves[0], halves[1]);
          total += 1;
          onProgress?.({ completed, total });
          continue;
        }
      }
      throw error;
    }
  }

  passages.sort((a, b) =>
    a.date < b.date ? -1 : a.date > b.date ? 1 : a.time < b.time ? -1 : a.time > b.time ? 1 : 0,
  );

  const report: Report = {
    person: latestPerson ?? { id: REPORT_ACCESS.person, name: "-", unit: "", title: "" },
    from: range.from,
    to: range.to,
    fetchedAt: latestFetchedAt || new Date().toISOString(),
    passages,
  };
  const summary = summarizeOfficeRhythm(passages, range.from, range.to, today);
  const data: OfficeRhythmData = {
    period,
    report,
    summary,
    chunkCount: completed,
  };
  setCache(entryKey, data);
  return data;
}

export function useOfficeRhythm({
  enabled,
  today,
  period = { kind: "recent" },
  cacheKey = "default",
  onSessionExpired,
  loader,
}: {
  enabled: boolean;
  today: string;
  period?: OfficeRhythmPeriod;
  cacheKey?: string;
  onSessionExpired: (error: unknown) => Promise<void>;
  loader?: OfficeRhythmLoader;
}) {
  const holidayVersion = usePublicHolidaysVersion();
  const periodKey = periodCacheKey(period);
  const entryKey = `${cacheKey}:${today}:${periodKey}:h${holidayVersion}:${loader ? "demo" : "live"}`;
  const refreshSeqRef = useRef(0);
  const pendingRefreshRef = useRef<{ entryKey: string; id: number } | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [state, setState] = useState<OfficeRhythmState>(() => {
    const cached = rhythmCache.get(entryKey);
    return cached ? { kind: "loaded", ...cached } : { kind: "idle" };
  });

  const handleExpired = useEffectEvent(async (error: unknown) => {
    await onSessionExpired(error);
  });

  useEffect(() => {
    if (!enabled) return;
    const pending = pendingRefreshRef.current;
    const isPendingForEntry = pending !== null && pending.entryKey === entryKey;
    if (pending !== null && !isPendingForEntry) {
      pendingRefreshRef.current = null;
    }
    const bypass = isPendingForEntry;
    const refreshId = isPendingForEntry ? pending.id : 0;
    const cached = bypass ? undefined : rhythmCache.get(entryKey);
    if (cached) {
      setState({ kind: "loaded", ...cached });
      return;
    }

    const controller = new AbortController();
    setState({ kind: "loading" });

    void fetchOfficeRhythm({
      today,
      period,
      cacheKey,
      signal: controller.signal,
      loader,
      bypassCache: bypass,
      onProgress(progress) {
        if (!controller.signal.aborted) {
          setState({ kind: "loading", progress });
        }
      },
    })
      .then((data) => {
        if (controller.signal.aborted) return;
        if (pendingRefreshRef.current?.id === refreshId) {
          pendingRefreshRef.current = null;
        }
        setState({ kind: "loaded", ...data });
      })
      .catch(async (error) => {
        if (controller.signal.aborted) return;
        if (pendingRefreshRef.current?.id === refreshId) {
          pendingRefreshRef.current = null;
        }
        if (isSessionExpired(error)) await handleExpired(error);
        if (controller.signal.aborted) return;
        setState({
          kind: "error",
          message: error instanceof Error && error.message ? error.message : ui.reportFailed,
        });
      });

    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- periodKey captures period value without triggering on inline object identity
  }, [enabled, today, periodKey, cacheKey, entryKey, refreshTick, loader]);

  const triggerRefresh = () => {
    rhythmCache.delete(entryKey);
    const nextId = refreshSeqRef.current + 1;
    refreshSeqRef.current = nextId;
    pendingRefreshRef.current = { entryKey, id: nextId };
    setRefreshTick(nextId);
  };

  const triggerRetry = () => {
    rhythmCache.delete(entryKey);
    const nextId = refreshSeqRef.current + 1;
    refreshSeqRef.current = nextId;
    pendingRefreshRef.current = null;
    setRefreshTick(nextId);
  };

  return {
    state,
    refresh: triggerRefresh,
    retry: triggerRetry,
  };
}
