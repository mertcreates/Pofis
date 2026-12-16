import { addDays, dateKey, isDateKey, weekday } from "@/domain/rules/calendar";
import type { Report } from "@/domain/report";

const CLOSED_WEEK_CACHE_TTL_MS = 10 * 60_000;
const CLOSED_WEEK_CACHE_MAX_ENTRIES = 12;

type CachedWeek = {
  report: Report;
  response: unknown;
  cachedAt: number;
  sessionKey: string;
};

export function isClosedWeek(week: string, currentWeek: string): boolean {
  return isDateKey(week)
    && isDateKey(currentWeek)
    && weekday(week) === 0
    && addDays(week, 6) < currentWeek;
}

export function createClosedWeekCache({
  ttlMs = CLOSED_WEEK_CACHE_TTL_MS,
  maxEntries = CLOSED_WEEK_CACHE_MAX_ENTRIES,
  now = Date.now,
}: {
  ttlMs?: number;
  maxEntries?: number;
  now?: () => number;
} = {}) {
  const entries = new Map<string, CachedWeek>();

  function get(week: string, sessionKey: string | null): { report: Report; response: unknown } | null {
    if (!sessionKey) return null;
    const entry = entries.get(week);
    if (!entry) return null;
    const currentTime = now();
    const elapsed = currentTime - entry.cachedAt;
    if (entry.sessionKey !== sessionKey || elapsed < 0 || elapsed >= ttlMs || dateKey(entry.cachedAt) !== dateKey(currentTime)) {
      entries.delete(week);
      return null;
    }
    entries.delete(week);
    entries.set(week, entry);
    return { report: entry.report, response: entry.response };
  }

  function set(week: string, sessionKey: string | null, report: Report, response: unknown): void {
    if (maxEntries <= 0 || !sessionKey) return;
    const existing = entries.get(week);
    if (existing && existing.sessionKey === sessionKey) {
      const existingAt = Date.parse(existing.report.fetchedAt);
      const nextAt = Date.parse(report.fetchedAt);
      if (Number.isFinite(existingAt) && Number.isFinite(nextAt) && nextAt < existingAt) {
        return;
      }
    }
    entries.delete(week);
    entries.set(week, { report, response, cachedAt: now(), sessionKey });
    while (entries.size > maxEntries) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) break;
      entries.delete(oldest);
    }
  }

  return {
    get,
    set,
    has: (week: string, sessionKey: string | null) => get(week, sessionKey) !== null,
    delete: (week: string) => entries.delete(week),
    clear: () => entries.clear(),
  };
}
