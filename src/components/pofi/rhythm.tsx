"use client";

import Icon from "../ui-icon.js";
import { InlineNotice } from "../inline-notice";
import PofiIdle from "./idle";
import type { Report } from "@/domain/report";
import type { OfficeRhythmSummary } from "@/domain/rules/office-rhythm";
import { discoverMomentsFromPassages, type PofiMomentRecord } from "@/domain/rules/pofi-moments";
import { useOfficeRhythm, type OfficeRhythmLoader, type OfficeRhythmState } from "@/data/use-office-rhythm";
import { durationText, formatDate, formatDateLabel } from "@/domain/time";
import { product, ui } from "@/lib/ui-text.js";

function clockFromSeconds(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return ui.emptyValue;
  const totalMinutes = Math.round(seconds / 60);
  const hours = String(Math.floor(totalMinutes / 60) % 24).padStart(2, "0");
  const minutes = String(totalMinutes % 60).padStart(2, "0");
  return `${hours}:${minutes}`;
}

function formatRange(from: string, to: string, today: string): string {
  const sameYear = from.slice(0, 4) === today.slice(0, 4) && to.slice(0, 4) === today.slice(0, 4);
  const options: Intl.DateTimeFormatOptions = {
    day: "numeric",
    month: "short",
    ...(sameYear ? {} : { year: "numeric" }),
  };
  return `${formatDate(from, options)} – ${formatDate(to, options)}`;
}

function formatObservation(summary: OfficeRhythmSummary): string {
  const obs = ui.pofiRoom.rhythm.observations;
  const weekdayLong = (dayIndex: number | undefined) =>
    dayIndex === undefined ? undefined : ui.weekdays[dayIndex]?.long;

  switch (summary.observationKind) {
    case "friday-early":
      return obs["friday-early"]({
        longestDay: summary.longestWeekday?.dayIndex === 4
          ? undefined
          : weekdayLong(summary.longestWeekday?.dayIndex),
        fridayExit: clockFromSeconds(summary.weekdays[4]?.averageExitSeconds ?? null),
      });
    case "contrast":
      return obs.contrast({
        longestDay: weekdayLong(summary.longestWeekday?.dayIndex),
        earliestExitDay: weekdayLong(summary.earliestExitWeekday?.dayIndex),
        earliestExitClock: clockFromSeconds(summary.earliestExitWeekday?.averageExitSeconds ?? null),
      });
    case "early-bird":
      return obs["early-bird"]({
        entryClock: clockFromSeconds(summary.averageEntrySeconds),
      });
    case "surprises":
      return obs.surprises({
        surpriseCount: summary.clockSurpriseCount,
      });
    case "steady":
    case "insufficient":
      return obs.steady({
        entryClock: clockFromSeconds(summary.averageEntrySeconds),
        exitClock: clockFromSeconds(summary.averageExitSeconds),
      });
  }
}

export function PofiRhythmView({
  state,
  today,
  onRetry,
  onRefresh,
}: {
  state: OfficeRhythmState;
  today: string;
  onRetry?: () => void;
  onRefresh?: () => void;
}) {
  const copy = ui.pofiRoom.rhythm;

  if (state.kind === "idle" || state.kind === "loading") {
    return (
      <div className="pofi-rhythm-skeleton" aria-busy="true" aria-label={copy.loading}>
        <div className="pofi-rhythm-skeleton-bar pofi-rhythm-skeleton-lead" />
        <div className="pofi-rhythm-metrics">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="pofi-rhythm-metric is-skeleton" aria-hidden="true">
              <span className="pofi-rhythm-skeleton-line is-short" />
              <span className="pofi-rhythm-skeleton-line is-value" />
              <span className="pofi-rhythm-skeleton-line is-sub" />
            </div>
          ))}
        </div>
        <div className="pofi-rhythm-weekdays is-skeleton" aria-hidden="true">
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index} className="pofi-rhythm-weekday-skeleton" />
          ))}
        </div>
      </div>
    );
  }

  if (state.kind === "error") {
    return (
      <div className="pofi-rhythm-error">
        <InlineNotice tone="warning">{state.message || copy.error}</InlineNotice>
        {onRetry && (
          <button type="button" className="pofi-rhythm-retry" onClick={onRetry}>
            <Icon name="refresh" />
            {copy.retry}
          </button>
        )}
      </div>
    );
  }

  const { summary, rangeDays, reducedRange } = state;

  if (summary.observationKind === "insufficient") {
    return (
      <div className="pofi-rhythm-insufficient">
        <PofiIdle width={88} height={88} alt={product.mascotName} />
        <div className="pofi-rhythm-insufficient-copy">
          <h3>{copy.insufficientTitle}</h3>
          <p>{copy.insufficientBody}</p>
        </div>
        {onRefresh && (
          <button type="button" className="text-button" onClick={onRefresh}>
            <Icon name="refresh" />
            {copy.refresh}
          </button>
        )}
      </div>
    );
  }

  const maxWeekdayDuration = Math.max(
    1,
    ...summary.weekdays.map((day) => day.averageDurationSeconds ?? 0),
  );

  const surpriseParts = [
    summary.mirroredDayCount > 0 ? copy.mirroredCount(summary.mirroredDayCount) : null,
    summary.steadyDayCount > 0 ? copy.steadyCount(summary.steadyDayCount) : null,
  ].filter(Boolean);

  return (
    <div className="pofi-rhythm-view">
      <div className="pofi-rhythm-toolbar">
        <div className="pofi-rhythm-range">
          <span>{copy.rangeSummary(formatRange(summary.from, summary.to, today), summary.recordedDays)}</span>
          {reducedRange && <small>{copy.reducedRangeNote(rangeDays)}</small>}
        </div>
        {onRefresh && (
          <button type="button" className="text-button pofi-rhythm-refresh" onClick={onRefresh}>
            <Icon name="refresh" />
            {copy.refresh}
          </button>
        )}
      </div>

      <div className="pofi-rhythm-pofi">
        <PofiIdle width={68} height={68} alt={product.mascotName} />
        <p>{formatObservation(summary)}</p>
      </div>

      <div className="pofi-rhythm-metrics">
        <div className="pofi-rhythm-metric">
          <span className="pofi-rhythm-metric-label">{copy.averageEntry}</span>
          <strong className="pofi-rhythm-metric-value">{clockFromSeconds(summary.averageEntrySeconds)}</strong>
          <span className="pofi-rhythm-metric-sub">
            {summary.earliestEntry
              ? `${copy.earliestLabel(summary.earliestEntry.clock)} · ${formatDateLabel(summary.earliestEntry.date, today)}`
              : ui.emptyValue}
          </span>
        </div>

        <div className="pofi-rhythm-metric">
          <span className="pofi-rhythm-metric-label">{copy.averageExit}</span>
          <strong className="pofi-rhythm-metric-value">{clockFromSeconds(summary.averageExitSeconds)}</strong>
          <span className="pofi-rhythm-metric-sub">
            {summary.latestExit
              ? `${copy.latestLabel(summary.latestExit.clock)} · ${formatDateLabel(summary.latestExit.date, today)}`
              : ui.emptyValue}
          </span>
        </div>

        <div className="pofi-rhythm-metric">
          <span className="pofi-rhythm-metric-label">{copy.averageDaily}</span>
          <strong className="pofi-rhythm-metric-value">
            {summary.averageDailySeconds !== null ? durationText(summary.averageDailySeconds, false) : ui.emptyValue}
          </strong>
          <span className="pofi-rhythm-metric-sub">
            {copy.totalLabel(durationText(summary.totalSeconds, false))}
          </span>
        </div>

        <div className="pofi-rhythm-metric">
          <span className="pofi-rhythm-metric-label">{copy.surprises}</span>
          <strong className="pofi-rhythm-metric-value">{summary.clockSurpriseCount}</strong>
          <span className="pofi-rhythm-metric-sub">
            {surpriseParts.length > 0 ? surpriseParts.join(" · ") : copy.surpriseEmpty}
          </span>
        </div>
      </div>

      <section className="pofi-rhythm-weekdays" aria-label={copy.weekdayHeading}>
        <header className="pofi-rhythm-weekdays-header">
          <h3>{copy.weekdayHeading}</h3>
          {summary.weekendDays > 0 && (
            <span>{copy.weekendNote(summary.weekendDays)}</span>
          )}
        </header>
        <div className="pofi-rhythm-weekday-list">
          {summary.weekdays.map((day) => {
            const label = ui.weekdays[day.dayIndex]?.short ?? "";
            const isLongest = summary.longestWeekday?.dayIndex === day.dayIndex;
            const isEarliestExit = summary.earliestExitWeekday?.dayIndex === day.dayIndex;
            const widthPercent = day.averageDurationSeconds !== null
              ? Math.max(8, Math.round((day.averageDurationSeconds / maxWeekdayDuration) * 100))
              : 0;
            return (
              <div
                key={day.dayIndex}
                className="pofi-rhythm-weekday-row"
                data-longest={isLongest || undefined}
              >
                <span className="pofi-rhythm-weekday-name">{label}</span>
                <div className="pofi-rhythm-weekday-track" aria-hidden="true">
                  {widthPercent > 0 && (
                    <span
                      className="pofi-rhythm-weekday-fill"
                      style={{ width: `${widthPercent}%` }}
                    />
                  )}
                </div>
                <span className="pofi-rhythm-weekday-duration">
                  {day.averageDurationSeconds !== null
                    ? durationText(day.averageDurationSeconds, false)
                    : ui.emptyValue}
                </span>
                <span className="pofi-rhythm-weekday-clock">
                  {day.count > 0
                    ? copy.weekdayRange(
                        clockFromSeconds(day.averageEntrySeconds),
                        clockFromSeconds(day.averageExitSeconds),
                      )
                    : ui.emptyValue}
                </span>
                {isLongest ? (
                  <span className="pofi-rhythm-weekday-tag">{copy.longestHint}</span>
                ) : isEarliestExit ? (
                  <span className="pofi-rhythm-weekday-tag is-subtle">{copy.earliestExitHint}</span>
                ) : (
                  <span className="pofi-rhythm-weekday-tag-spacer" aria-hidden="true" />
                )}
              </div>
            );
          })}
        </div>
      </section>

      <p className="pofi-rhythm-privacy">{copy.privacyNote}</p>
    </div>
  );
}

export function PofiRhythm({
  today,
  cacheKey,
  weeklyTargetSeconds,
  onSessionExpired,
  loader,
  onMomentsDiscovered,
}: {
  today: string;
  cacheKey?: string;
  weeklyTargetSeconds?: number | ((weekStartKey: string) => number);
  onSessionExpired: (error: unknown) => Promise<void>;
  loader?: OfficeRhythmLoader;
  onMomentsDiscovered?: (moments: PofiMomentRecord[]) => void;
}) {
  const { state, retry, refresh } = useOfficeRhythm({
    enabled: true,
    today,
    cacheKey,
    onSessionExpired,
    loader,
    onReportLoaded(report: Report) {
      if (!onMomentsDiscovered) return;
      const discovered = discoverMomentsFromPassages(
        report.passages,
        report.from,
        report.to,
        today,
        weeklyTargetSeconds,
      );
      if (discovered.length > 0) onMomentsDiscovered(discovered);
    },
  });

  return <PofiRhythmView state={state} today={today} onRetry={retry} onRefresh={refresh} />;
}
