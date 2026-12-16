"use client";

import { useEffect, useState } from "react";
import Icon from "../ui-icon.js";
import { InlineNotice } from "../inline-notice";
import PofiIdle from "./idle";
import type { Report } from "@/domain/report";
import {
  availableRhythmYears,
  type OfficeRhythmPeriod,
  type OfficeRhythmSummary,
} from "@/domain/rules/office-rhythm";
import { discoverMomentsFromPassages, type PofiMomentRecord } from "@/domain/rules/pofi-moments";
import { useOfficeRhythm, type OfficeRhythmLoader, type OfficeRhythmState } from "@/data/use-office-rhythm";
import { usePublicHolidaysVersion } from "@/data/use-public-holidays";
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

function formatYearObservation(summary: OfficeRhythmSummary, year: number): string {
  const copy = ui.pofiRoom.rhythm;
  const obs = copy.yearObservations;
  const busiest = summary.busiestMonth;
  const streak = summary.longestStreak;

  if (busiest && streak) {
    return obs.withMonthAndStreak({
      year,
      monthName: copy.monthLongNames[busiest.monthIndex] ?? busiest.month,
      total: durationText(busiest.totalSeconds, false),
      days: busiest.recordedDays,
      streakDays: streak.days,
    });
  }
  if (busiest) {
    return obs.withMonth({
      year,
      monthName: copy.monthLongNames[busiest.monthIndex] ?? busiest.month,
      total: durationText(busiest.totalSeconds, false),
      days: busiest.recordedDays,
    });
  }
  if (streak) {
    return obs.withStreak({
      year,
      total: durationText(summary.totalSeconds, false),
      days: summary.recordedDays,
      streakDays: streak.days,
    });
  }
  return obs.steady({
    year,
    total: durationText(summary.totalSeconds, false),
    days: summary.recordedDays,
  });
}

function samePeriod(left: OfficeRhythmPeriod, right: OfficeRhythmPeriod): boolean {
  if (left.kind !== right.kind) return false;
  if (left.kind === "year" && right.kind === "year") return left.year === right.year;
  return left.kind === "recent" && right.kind === "recent" && left.days === right.days;
}

export type RhythmPeriodOption = {
  key: string;
  label: string;
  value: OfficeRhythmPeriod;
};

export function PofiRhythmView({
  state,
  today,
  period = { kind: "recent" },
  periodOptions,
  onSelectPeriod,
  onRetry,
  onRefresh,
}: {
  state: OfficeRhythmState;
  today: string;
  period?: OfficeRhythmPeriod;
  periodOptions?: readonly RhythmPeriodOption[];
  onSelectPeriod?: (period: OfficeRhythmPeriod) => void;
  onRetry?: () => void;
  onRefresh?: () => void;
}) {
  const copy = ui.pofiRoom.rhythm;
  const activePeriod = state.kind === "loaded" ? state.period : period;

  const periodSwitch =
    periodOptions && periodOptions.length > 1 && onSelectPeriod ? (
      <div className="pofi-rhythm-period-switch" role="group" aria-label={copy.periodSelectorLabel}>
        {periodOptions.map((option) => (
          <button
            key={option.key}
            type="button"
            aria-pressed={samePeriod(activePeriod, option.value)}
            onClick={() => onSelectPeriod(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    ) : null;

  if (state.kind === "idle" || state.kind === "loading") {
    const progress = state.kind === "loading" ? state.progress : undefined;
    return (
      <div className="pofi-rhythm-view">
        {periodSwitch && <div className="pofi-rhythm-header-row">{periodSwitch}</div>}
        <div className="pofi-rhythm-skeleton" aria-busy="true" aria-label={copy.loading}>
          {progress && progress.total > 1 && (
            <p className="pofi-rhythm-progress">{copy.loadingProgress(progress.completed, progress.total)}</p>
          )}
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
      </div>
    );
  }

  if (state.kind === "error") {
    return (
      <div className="pofi-rhythm-error">
        {periodSwitch && <div className="pofi-rhythm-header-row">{periodSwitch}</div>}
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

  const { summary } = state;

  if (summary.observationKind === "insufficient") {
    return (
      <div className="pofi-rhythm-view">
        {periodSwitch && <div className="pofi-rhythm-header-row">{periodSwitch}</div>}
        <div className="pofi-rhythm-insufficient">
          <PofiIdle width={88} height={88} alt={product.mascotName} />
          <div className="pofi-rhythm-insufficient-copy">
            <h3>{copy.insufficientTitle}</h3>
            <p>{copy.insufficientBody}</p>
          </div>
          {onRefresh && (
            <button type="button" className="text-button pofi-rhythm-refresh" onClick={onRefresh}>
              <Icon name="refresh" />
              {copy.refresh}
            </button>
          )}
        </div>
      </div>
    );
  }

  const isYear = activePeriod.kind === "year";
  const maxWeekdayDuration = Math.max(
    1,
    ...summary.weekdays.map((day) => day.averageDurationSeconds ?? 0),
  );
  const maxMonthDuration = Math.max(
    1,
    ...summary.months.map((month) => month.totalSeconds),
  );

  const surpriseParts = [
    summary.mirroredDayCount > 0 ? copy.mirroredCount(summary.mirroredDayCount) : null,
    summary.steadyDayCount > 0 ? copy.steadyCount(summary.steadyDayCount) : null,
  ].filter(Boolean);

  const yearHighlights = isYear
    ? [
        summary.busiestMonth
          ? {
              accent: true,
              text: copy.busiestMonthHighlight(
                copy.monthLongNames[summary.busiestMonth.monthIndex] ?? summary.busiestMonth.month,
                summary.busiestMonth.recordedDays,
                durationText(summary.busiestMonth.totalSeconds, false),
              ),
            }
          : null,
        summary.longestStreak
          ? {
              accent: false,
              text: copy.longestStreakHighlight(
                summary.longestStreak.days,
                formatRange(summary.longestStreak.from, summary.longestStreak.to, today),
              ),
            }
          : null,
        summary.arifeDayCount > 0
          ? { accent: false, text: copy.arifeHighlight(summary.arifeDayCount) }
          : null,
        summary.weekendDays > 0
          ? { accent: false, text: copy.weekendHighlight(summary.weekendDays) }
          : null,
        summary.clockSurpriseCount > 0
          ? { accent: false, text: copy.surpriseHighlight(summary.clockSurpriseCount) }
          : null,
        summary.mirroredDayCount > 0
          ? { accent: false, text: copy.mirroredHighlight(summary.mirroredDayCount) }
          : null,
      ].filter((item): item is { accent: boolean; text: string } => item !== null)
    : [];

  return (
    <div className="pofi-rhythm-view">
      <div className="pofi-rhythm-header-row">
        {periodSwitch}
        <div className="pofi-rhythm-toolbar">
          <div className="pofi-rhythm-range">
            <span>{copy.rangeSummary(formatRange(summary.from, summary.to, today), summary.recordedDays)}</span>
            {summary.uncertainDayCount > 0 && (
              <small>{copy.uncertainExcluded(summary.uncertainDayCount)}</small>
            )}
            {summary.uncoveredHolidayYears.length > 0 && (
              <small>{copy.uncoveredHolidayNote(summary.uncoveredHolidayYears)}</small>
            )}
          </div>
          {onRefresh && (
            <button type="button" className="text-button pofi-rhythm-refresh" onClick={onRefresh}>
              <Icon name="refresh" />
              {copy.refresh}
            </button>
          )}
        </div>
      </div>

      <div className="pofi-rhythm-pofi">
        <PofiIdle width={68} height={68} alt={product.mascotName} />
        <p>{isYear ? formatYearObservation(summary, activePeriod.year) : formatObservation(summary)}</p>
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

        {isYear && summary.longestDay ? (
          <div className="pofi-rhythm-metric">
            <span className="pofi-rhythm-metric-label">{copy.longestDayLabel}</span>
            <strong className="pofi-rhythm-metric-value">
              {durationText(summary.longestDay.durationSeconds, false)}
            </strong>
            <span className="pofi-rhythm-metric-sub">
              {`${formatDateLabel(summary.longestDay.date, today)} · ${copy.weekdayRange(summary.longestDay.firstEntry, summary.longestDay.lastExit)}`}
            </span>
          </div>
        ) : (
          <div className="pofi-rhythm-metric">
            <span className="pofi-rhythm-metric-label">{copy.surprises}</span>
            <strong className="pofi-rhythm-metric-value">{summary.clockSurpriseCount}</strong>
            {surpriseParts.length > 0 && (
              <span className="pofi-rhythm-metric-sub">{surpriseParts.join(" · ")}</span>
            )}
          </div>
        )}
      </div>

      {isYear && summary.months.length > 0 && (
        <section className="pofi-rhythm-months" aria-label={copy.monthsHeading}>
          <header className="pofi-rhythm-weekdays-header">
            <h3>{copy.monthsHeading}</h3>
          </header>
          <div className="pofi-rhythm-month-grid">
            {summary.months.map((month) => {
              const shortName = copy.monthShortNames[month.monthIndex] ?? month.month.slice(5);
              const longName = copy.monthLongNames[month.monthIndex] ?? month.month;
              const isBusiest = summary.busiestMonth?.month === month.month;
              const heightPercent = month.totalSeconds > 0
                ? Math.max(8, Math.round((month.totalSeconds / maxMonthDuration) * 100))
                : 0;
              const label = month.recordedDays > 0
                ? copy.monthMeta(longName, month.recordedDays, durationText(month.totalSeconds, false))
                : copy.monthEmpty(longName);
              const hours = Math.round(month.totalSeconds / 3600);
              return (
                <div
                  key={month.month}
                  className="pofi-rhythm-month-col"
                  data-busiest={isBusiest || undefined}
                  title={label}
                  aria-label={label}
                >
                  <div className="pofi-rhythm-month-bar-wrap" aria-hidden="true">
                    {heightPercent > 0 && (
                      <span
                        className="pofi-rhythm-month-fill"
                        style={{ height: `${heightPercent}%` }}
                      />
                    )}
                  </div>
                  <span className="pofi-rhythm-month-name">{shortName}</span>
                  <span className="pofi-rhythm-month-value">
                    {month.recordedDays > 0 ? `${hours} ${ui.units.hour}` : ui.emptyValue}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {isYear && yearHighlights.length > 0 && (
        <ul className="pofi-rhythm-highlights">
          {yearHighlights.map((item) => (
            <li
              key={item.text}
              className="pofi-rhythm-highlight-chip"
              data-accent={item.accent || undefined}
            >
              {item.text}
            </li>
          ))}
        </ul>
      )}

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
  availableYears,
  onSessionExpired,
  loader,
  onMomentsDiscovered,
}: {
  today: string;
  cacheKey?: string;
  weeklyTargetSeconds?: number | ((weekStartKey: string) => number);
  availableYears?: readonly number[];
  onSessionExpired: (error: unknown) => Promise<void>;
  loader?: OfficeRhythmLoader;
  onMomentsDiscovered?: (moments: PofiMomentRecord[]) => void;
}) {
  const holidayVersion = usePublicHolidaysVersion();
  const [period, setPeriod] = useState<OfficeRhythmPeriod>({ kind: "recent" });
  const years = availableYears ?? availableRhythmYears(today);
  const copy = ui.pofiRoom.rhythm;
  const periodOptions: RhythmPeriodOption[] = [
    { key: "recent", label: copy.recentTab, value: { kind: "recent" } },
    ...years.map((year) => ({
      key: `year:${year}`,
      label: copy.yearTab(year),
      value: { kind: "year" as const, year },
    })),
  ];

  const { state, retry, refresh } = useOfficeRhythm({
    enabled: true,
    today,
    period,
    cacheKey,
    onSessionExpired,
    loader,
  });

  const loadedReport = state.kind === "loaded" ? state.report : null;
  useEffect(() => {
    void holidayVersion;
    if (!loadedReport || !onMomentsDiscovered) return;
    const discovered = discoverMomentsFromPassages(
      loadedReport.passages,
      loadedReport.from,
      loadedReport.to,
      today,
      weeklyTargetSeconds,
    );
    if (discovered.length > 0) onMomentsDiscovered(discovered);
  }, [loadedReport, today, weeklyTargetSeconds, onMomentsDiscovered, holidayVersion]);

  return (
    <PofiRhythmView
      state={state}
      today={today}
      period={period}
      periodOptions={periodOptions}
      onSelectPeriod={setPeriod}
      onRetry={retry}
      onRefresh={refresh}
    />
  );
}
