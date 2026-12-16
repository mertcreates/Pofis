"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CalendarRange,
  Check,
  ExternalLink,
  Eye,
  EyeOff,
  RefreshCw,
  X,
} from "lucide-react";
import { InlineNotice } from "@/components/inline-notice";
import Modal from "@/components/modal.js";
import PofiIdle from "@/components/pofi/idle";
import { Tooltip } from "@/components/tooltip";
import {
  dismissLeaveSuggestionId,
  readDismissedLeaveIds,
  undismissLeaveSuggestionId,
} from "@/data/annual-leave-dismissed";
import { useAnnualLeave, type AnnualLeaveDemoLoader, type AnnualLeaveState } from "@/data/use-annual-leave";
import { usePublicHolidaysVersion } from "@/data/use-public-holidays";
import type { PlanScope } from "@/data/work-plans";
import {
  ANNUAL_LEAVE_SOURCES,
  buildLeavePlanSuggestions,
  calendarSpanDays,
  collectActiveRecordDates,
  findNextUpcomingLeave,
  findStalePlanLeaves,
  findUpcomingBridgeOpportunities,
  getRecordPlanState,
  hasEntitlementMilestone,
  isAnnualLeaveType,
  recordMatchesMonth,
  shouldShowCompTime,
  shouldShowOtherBalances,
  shouldShowUnionLeave,
  simulateAnnualLeaveRange,
  summarizeAnnualLeaveYear,
  summarizeHolidayNames,
  totalRemainingAfterPlannedDays,
  totalRemainingLeaveDays,
  type AnnualLeaveRecord,
  type AnnualLeaveSourceId,
  type LeavePlanDateMode,
  type LeavePlanSuggestion,
  type StaleLeavePlanEntry,
} from "@/domain/rules/annual-leave";
import { TIME_ZONE, addDays, dateKey, isDateKey, weekday } from "@/domain/rules/calendar";
import { POFI_ASSETS } from "@/domain/rules/pofi.js";
import { publicHolidayForDate } from "@/domain/rules/public-holidays";
import { SESSION_POLICY } from "@/domain/rules/session-policy";
import { WORKING_DAY_COUNT, emptyWorkPlans, type WorkPlans } from "@/domain/rules/work-plan";
import { product, ui } from "@/lib/ui-text.js";
import {
  SHORT_MONTHS,
  SHORT_WEEKDAYS,
  formatCompactDateList,
  formatDays,
  formatLeaveTypeLabel,
  formatNextEarnCountdown,
  formatRelativeStart,
  formatShortDate,
  formatShortDateRange,
  recordYear,
} from "./format";
import { LeaveDatePicker } from "./leave-date-picker";
import "./annual-leave.css";

export type AnnualLeaveShellSource = {
  onSessionExpired: (error: unknown) => Promise<void>;
  loader?: AnnualLeaveDemoLoader;
  today?: string;
  scope?: PlanScope;
  accountKey?: string | null;
  plans?: WorkPlans;
  planSaving?: boolean;
  planError?: string;
  lockedDates?: ReadonlySet<string>;
  onApplyLeaveDates?: (dates: readonly string[], leaveMode?: LeavePlanDateMode) => Promise<boolean>;
  onRemoveLeaveDates?: (dates: readonly string[]) => Promise<boolean>;
};

const EMPTY_PLANS = emptyWorkPlans();

const updatedTimeFormatter = new Intl.DateTimeFormat("tr-TR", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: TIME_ZONE,
});

function formatUpdatedTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  return updatedTimeFormatter.format(new Date(ms));
}

function isInactiveRecord(record: AnnualLeaveRecord): boolean {
  return record.status === "cancelled" || record.status === "rejected";
}

function statusBadgeClass(status: AnnualLeaveRecord["status"]): string {
  return `annual-leave-badge annual-leave-badge--${status}`;
}

export function resolveNextPlannerRangeOnStart({
  nextStart,
  currentEnd,
  wasBridgeSelected,
  wasDefaultSelected = false,
}: {
  nextStart: string;
  currentEnd: string;
  wasBridgeSelected: boolean;
  wasDefaultSelected?: boolean;
}): { start: string; end: string; openEndPicker: boolean } {
  const resetEnd =
    !currentEnd ||
    currentEnd < nextStart ||
    wasBridgeSelected ||
    wasDefaultSelected ||
    calendarSpanDays(nextStart, currentEnd) > 21;
  return {
    start: nextStart,
    end: resetEnd ? "" : currentEnd,
    openEndPicker: true,
  };
}

/** Selects the next available workday after today, skipping full public holidays and active leaves. */
export function resolveDefaultPlannerRange({
  today,
  defaultPlan,
  activeCoveredDates,
}: {
  today: string;
  defaultPlan: readonly number[];
  activeCoveredDates?: ReadonlySet<string>;
}): { start: string; end: string } {
  if (!isDateKey(today)) return { start: "", end: "" };
  let firstNonHolidayWorkday = "";
  for (let offset = 1; offset <= 60; offset++) {
    const candidate = addDays(today, offset);
    const wd = weekday(candidate);
    if (wd >= WORKING_DAY_COUNT || (defaultPlan[wd] ?? 0) <= 0) continue;
    if (publicHolidayForDate(candidate)?.kind === "full") continue;
    if (!firstNonHolidayWorkday) firstNonHolidayWorkday = candidate;
    if (activeCoveredDates?.has(candidate)) continue;
    return { start: candidate, end: candidate };
  }
  if (firstNonHolidayWorkday) {
    return { start: firstNonHolidayWorkday, end: firstNonHolidayWorkday };
  }
  return { start: today, end: today };
}

function AnnualLeaveSkeleton() {
  return (
    <div className="annual-leave-skeleton" role="status" aria-label={ui.annualLeave.loading}>
      <div className="annual-leave-summary-grid" aria-hidden="true">
        <div className="annual-leave-skeleton-box" />
        <div className="annual-leave-skeleton-box" />
      </div>
      <div className="annual-leave-skeleton-table" aria-hidden="true" />
    </div>
  );
}

export function AnnualLeaveView({
  visible,
  today = "",
  state,
  refreshing,
  refreshError,
  connecting,
  rememberAvailable = false,
  plans = EMPTY_PLANS,
  lockedDates,
  suggestions = [],
  stalePlanLeaves = [],
  planSaving = false,
  planError = "",
  applyingId = null,
  appliedMessage = "",
  appliedUndoLabel = "",
  applyError = "",
  showCancelled,
  initialPlannerOpen = false,
  initialPlannerRange = null,
  onToggleCancelled,
  onConnect,
  onRetry,
  onRetryWithSource,
  onRefresh,
  onApplySuggestion,
  onApplyRecordDates,
  onRemoveRecordDates,
  onDismissSuggestion,
  onUndoApplied,
  onDismissAppliedMessage,
}: {
  visible: boolean;
  today?: string;
  state: AnnualLeaveState;
  refreshing: boolean;
  refreshError: string;
  connecting: boolean;
  rememberAvailable?: boolean;
  plans?: WorkPlans;
  lockedDates?: ReadonlySet<string>;
  suggestions?: readonly LeavePlanSuggestion[];
  stalePlanLeaves?: readonly StaleLeavePlanEntry[];
  planSaving?: boolean;
  planError?: string;
  applyingId?: string | null;
  appliedMessage?: string;
  appliedUndoLabel?: string;
  applyError?: string;
  showCancelled: boolean;
  initialPlannerOpen?: boolean;
  initialPlannerRange?: { start: string; end: string } | null;
  onToggleCancelled: () => void;
  onConnect: (input: { username?: string; password: string; source?: "auto" | AnnualLeaveSourceId }) => Promise<void>;
  onRetry: () => void;
  onRetryWithSource?: (source: AnnualLeaveSourceId) => void;
  onRefresh: () => void;
  onApplySuggestion?: (suggestion: LeavePlanSuggestion) => void;
  onApplyRecordDates?: (
    recordId: string,
    dates: readonly string[],
    leaveMode?: LeavePlanDateMode,
  ) => void;
  onRemoveRecordDates?: (
    recordId: string,
    dates: readonly string[],
    options?: { suppressSuggestion?: boolean },
  ) => void;
  onDismissSuggestion?: (recordId: string) => void;
  onUndoApplied?: () => void;
  onDismissAppliedMessage?: () => void;
}) {
  const passwordId = useId();
  const usernameId = useId();
  const plannerStartId = useId();
  const plannerEndId = useId();
  const passwordRef = useRef<HTMLInputElement>(null);
  const usernameRef = useRef<HTMLInputElement>(null);
  const plannerStartTriggerRef = useRef<HTMLButtonElement>(null);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [localError, setLocalError] = useState("");
  const [selectedYear, setSelectedYear] = useState<string>("all");
  const [selectedMonth, setSelectedMonth] = useState<number | null>(null);
  const [showAllBridges, setShowAllBridges] = useState(false);
  const [plannerOpen, setPlannerOpen] = useState(initialPlannerOpen);
  const [plannerRange, setPlannerRange] = useState<{ start: string; end: string } | null>(
    initialPlannerRange,
  );
  const [openPicker, setOpenPicker] = useState<"start" | "end" | null>(null);

  const effectiveToday = useMemo(() => {
    if (isDateKey(today)) return today;
    if (state.kind === "loaded") {
      const ms = Date.parse(state.data.fetchedAt);
      if (Number.isFinite(ms)) return dateKey(ms);
    }
    return "";
  }, [today, state]);

  const updatedLabel = useMemo(
    () => (state.kind === "loaded" ? formatUpdatedTime(state.data.fetchedAt) : ""),
    [state],
  );

  const cancelledCount = useMemo(
    () => (state.kind === "loaded" ? state.data.records.filter(isInactiveRecord).length : 0),
    [state],
  );

  const baseRecords = useMemo(() => {
    if (state.kind !== "loaded") return [];
    return showCancelled
      ? state.data.records
      : state.data.records.filter((record) => !isInactiveRecord(record));
  }, [state, showCancelled]);

  const availableYears = useMemo(() => {
    const years = new Set<string>();
    for (const record of baseRecords) {
      const year = recordYear(record.startDate);
      if (year) years.add(year);
    }
    return [...years].sort((left, right) => right.localeCompare(left));
  }, [baseRecords]);

  const activeYear =
    availableYears.length > 1 && selectedYear !== "all" && availableYears.includes(selectedYear)
      ? selectedYear
      : "all";

  const summaryYear =
    activeYear !== "all"
      ? activeYear
      : (availableYears[0] ?? (effectiveToday ? effectiveToday.slice(0, 4) : ""));

  const yearSummary = useMemo(() => {
    if (state.kind !== "loaded" || !summaryYear) return null;
    return summarizeAnnualLeaveYear(state.data.records, summaryYear);
  }, [state, summaryYear]);

  const activeMonth =
    selectedMonth !== null && yearSummary && (yearSummary.months[selectedMonth] ?? 0) > 0
      ? selectedMonth
      : null;

  const visibleRecords = useMemo(() => {
    const yearFiltered =
      activeYear === "all"
        ? baseRecords
        : baseRecords.filter((record) => recordYear(record.startDate) === activeYear);
    if (activeMonth === null || !summaryYear) return yearFiltered;
    return yearFiltered.filter((record) => recordMatchesMonth(record, summaryYear, activeMonth));
  }, [baseRecords, activeYear, activeMonth, summaryYear]);

  const nextUpcoming = useMemo(() => {
    if (state.kind !== "loaded" || !effectiveToday) return null;
    return findNextUpcomingLeave(state.data.records, effectiveToday);
  }, [state, effectiveToday]);

  const activeCoveredDates = useMemo(() => {
    if (state.kind !== "loaded" || !effectiveToday) return new Set<string>();
    return collectActiveRecordDates(state.data.records, effectiveToday);
  }, [state, effectiveToday]);

  const holidayVersion = usePublicHolidaysVersion();

  const bridges = useMemo(() => {
    void holidayVersion;
    if (state.kind !== "loaded" || !effectiveToday) return [];
    return findUpcomingBridgeOpportunities({
      today: effectiveToday,
      remainingDays: totalRemainingAfterPlannedDays(state.data.summary),
      defaultPlan: plans.defaultPlan,
      limit: 8,
    });
  }, [state, effectiveToday, plans.defaultPlan, holidayVersion]);

  const fallbackRange = useMemo(() => {
    void holidayVersion;
    return resolveDefaultPlannerRange({
      today: effectiveToday,
      defaultPlan: plans.defaultPlan,
      activeCoveredDates,
    });
  }, [effectiveToday, plans.defaultPlan, activeCoveredDates, holidayVersion]);

  const calcStart = plannerRange?.start ?? fallbackRange.start;
  const calcEnd = plannerRange?.end ?? fallbackRange.end;

  const simulation = useMemo(() => {
    void holidayVersion;
    if (state.kind !== "loaded" || !calcStart || !calcEnd) return null;
    return simulateAnnualLeaveRange({
      startDate: calcStart,
      endDate: calcEnd,
      remainingDays: totalRemainingAfterPlannedDays(state.data.summary),
      defaultPlan: plans.defaultPlan,
    });
  }, [state, calcStart, calcEnd, plans.defaultPlan, holidayVersion]);

  const showUnion = state.kind === "loaded" && shouldShowUnionLeave(state.data.summary);
  const showComp = state.kind === "loaded" && shouldShowCompTime(state.data.summary);
  const showOther = state.kind === "loaded" && shouldShowOtherBalances(state.data.summary);

  function handleConnectSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLocalError("");
    setPasswordVisible(false);
    const passwordValue = passwordRef.current?.value ?? "";
    const usernameValue = usernameRef.current?.value?.trim();
    if (!passwordValue) {
      setLocalError(ui.annualLeave.passwordRequired);
      passwordRef.current?.focus();
      return;
    }
    const preferredSource =
      state.kind === "connect" ? state.preferredSource : undefined;
    void onConnect({
      ...(usernameValue ? { username: usernameValue } : {}),
      ...(preferredSource ? { source: preferredSource } : {}),
      password: passwordValue,
    }).finally(() => {
      if (passwordRef.current) passwordRef.current.value = "";
    });
  }

  return (
    <section
      className="annual-leave-page"
      hidden={!visible}
      aria-labelledby="annual-leave-title"
    >
      <div className="annual-leave-header">
        <h1 id="annual-leave-title">{ui.annualLeave.title}</h1>
        {state.kind === "loaded" && (
          <div className="annual-leave-header-meta">
            <div className="annual-leave-header-actions">
              <a
                href={ANNUAL_LEAVE_SOURCES[state.data.source].portalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="annual-leave-source-link"
              >
                <span>{ui.annualLeave.openSource[state.data.source]}</span>
                <ExternalLink size={13} aria-hidden="true" />
              </a>
              <button
                type="button"
                className="annual-leave-refresh-btn"
                title={updatedLabel ? ui.annualLeave.updatedAt(updatedLabel) : undefined}
                onClick={onRefresh}
                disabled={refreshing}
              >
                <RefreshCw
                  size={14}
                  aria-hidden="true"
                  className={refreshing ? "is-spinning" : undefined}
                />
                <span>{refreshing ? ui.annualLeave.refreshing : ui.annualLeave.refresh}</span>
              </button>
              <button
                type="button"
                className="annual-leave-planner-trigger"
                onClick={() => setPlannerOpen(true)}
              >
                <CalendarRange size={14} aria-hidden="true" />
                <span>{ui.annualLeave.plannerTitle}</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {refreshError && state.kind === "loaded" && (
        <div className="annual-leave-notice">
          <InlineNotice tone="warning">{refreshError}</InlineNotice>
        </div>
      )}

      {(state.kind === "idle" || state.kind === "loading") && <AnnualLeaveSkeleton />}

      {state.kind === "error" && (
        <div className="annual-leave-error-card">
          <InlineNotice tone="warning">{state.message}</InlineNotice>
          <div className="annual-leave-error-actions">
            <button type="button" className="primary" onClick={onRetry}>
              {ui.annualLeave.retry}
            </button>
            {state.suggestedSource && onRetryWithSource && (
              <button
                type="button"
                className="secondary"
                onClick={() => onRetryWithSource(state.suggestedSource!)}
              >
                {ui.annualLeave.switchSourceAction[state.suggestedSource]}
              </button>
            )}
          </div>
        </div>
      )}

      {state.kind === "connect" && (
        <div className="annual-leave-connect-stage">
          <div className="dashboard-card connection-form annual-leave-connect-wrap">
            <div className="annual-leave-connect-intro">
              {connecting ? (
                <img
                  src={POFI_ASSETS.working}
                  className="annual-leave-connect-mascot"
                  width={96}
                  height={96}
                  alt={product.mascotName}
                />
              ) : (
                <PofiIdle
                  className="annual-leave-connect-mascot"
                  width={96}
                  height={96}
                  alt={product.mascotName}
                />
              )}
              <h2>
                {state.reason === "source-session-expired"
                  ? ui.annualLeave.sessionExpiredTitle
                  : ui.annualLeave.connectTitle}
              </h2>
              <p className="annual-leave-connect-lead">
                {state.reason === "source-session-expired"
                  ? ui.annualLeave.sessionExpiredLead
                  : ui.annualLeave.connectLead}
              </p>
            </div>
            <form aria-busy={connecting} onSubmit={handleConnectSubmit}>
              {state.requiresUsername && (
                <label htmlFor={usernameId}>
                  {ui.username}
                  <input
                    id={usernameId}
                    ref={usernameRef}
                    name="username"
                    autoComplete="username"
                    placeholder={ui.connectionFields.username}
                    required
                    maxLength={SESSION_POLICY.maxUsernameLength}
                    disabled={connecting}
                  />
                </label>
              )}
              <div>
                <label htmlFor={passwordId}>{ui.password}</label>
                <div className="connection-password">
                  <input
                    id={passwordId}
                    ref={passwordRef}
                    name="password"
                    type={passwordVisible && !connecting ? "text" : "password"}
                    autoComplete="current-password"
                    placeholder={ui.annualLeave.passwordPlaceholder}
                    required
                    maxLength={SESSION_POLICY.maxPasswordLength}
                    disabled={connecting}
                    aria-invalid={Boolean(localError || state.errorMessage) || undefined}
                  />
                  <button
                    type="button"
                    className="connection-password-toggle"
                    aria-label={passwordVisible ? ui.hidePassword : ui.showPassword}
                    aria-controls={passwordId}
                    title={passwordVisible ? ui.hidePassword : ui.showPassword}
                    disabled={connecting}
                    onClick={() => setPasswordVisible((prev) => !prev)}
                  >
                    {passwordVisible ? (
                      <EyeOff size={18} aria-hidden="true" />
                    ) : (
                      <Eye size={18} aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
              {(localError || state.errorMessage) && (
                <p className="annual-leave-connect-error" role="alert">
                  {localError || state.errorMessage}
                </p>
              )}
              <button type="submit" className="primary full" disabled={connecting}>
                {connecting ? ui.annualLeave.connecting : ui.annualLeave.connectSubmit}
              </button>
              {state.suggestedSource && onRetryWithSource && (
                <button
                  type="button"
                  className="secondary full"
                  disabled={connecting}
                  onClick={() => onRetryWithSource(state.suggestedSource!)}
                >
                  {ui.annualLeave.switchSourceAction[state.suggestedSource]}
                </button>
              )}
            </form>
            {rememberAvailable && (
              <p className="annual-leave-connect-hint">{ui.annualLeave.rememberHint}</p>
            )}
          </div>
        </div>
      )}

      {state.kind === "loaded" && (() => {
        const currentYear = isDateKey(effectiveToday) ? Number(effectiveToday.slice(0, 4)) : undefined;
        const summary = state.data.summary;
        const totalRemaining = totalRemainingLeaveDays(summary);
        const totalAfterPlanned = totalRemainingAfterPlannedDays(summary);
        const countdown = formatNextEarnCountdown(summary.nextEarnDate, effectiveToday);
        const hasPlannedDiff = summary.remainingAfterPlannedDays !== summary.remainingDays;
        const showMilestone = hasEntitlementMilestone(summary);
        const showRightCard = Boolean(nextUpcoming || showMilestone);
        const breakdown = summary.balanceBreakdown;
        const compRemaining = Math.max(0, summary.compTime.earnedDays - summary.compTime.usedDays);
        const compStatusOnly =
          summary.compTime.earnedDays === 0 && Boolean(summary.compTime.status);

        const upcomingRelative = nextUpcoming
          ? formatRelativeStart(nextUpcoming.startDate, nextUpcoming.endDate, effectiveToday)
          : "";
        const upcomingPlanState = nextUpcoming
          ? getRecordPlanState({
              record: nextUpcoming,
              plans,
              today: effectiveToday,
              lockedDates,
              activeDates: activeCoveredDates,
            })
          : { kind: "none" as const };
        const upcomingCoversSuggestion = Boolean(
          nextUpcoming && upcomingPlanState.kind === "can-apply" && onApplyRecordDates,
        );
        const visibleSuggestions = upcomingCoversSuggestion
          ? suggestions.filter((item) => item.recordId !== nextUpcoming!.id)
          : suggestions;
        const showSuggestionsPanel =
          stalePlanLeaves.length === 0 && visibleSuggestions.length > 0;

        const plannerRangeInvalid =
          Boolean(calcStart && calcEnd && calcEnd < calcStart);
        const plannerRangeTooLong =
          Boolean(calcStart && calcEnd && !plannerRangeInvalid && calendarSpanDays(calcStart, calcEnd) > 180);
        const showDayStrip = Boolean(
          simulation && simulation.days.length > 0 && simulation.days.length <= 21,
        );
        const holidayLabels = simulation ? summarizeHolidayNames(simulation.holidays) : [];
        const calcFacts = [
          !showDayStrip && simulation && simulation.offDays > 0
            ? ui.annualLeave.plannerWeekendsNote(simulation.offDays)
            : null,
          holidayLabels.length > 0 ? holidayLabels.join(", ") : null,
        ].filter(Boolean);
        const maxMonthDays = yearSummary ? Math.max(...yearSummary.months, 0) : 0;
        const visibleBridges = showAllBridges ? bridges : bridges.slice(0, 5);
        const showDevirOnlyStrip = Boolean(
          yearSummary &&
            yearSummary.activeCount === 0 &&
            activeYear !== "all" &&
            baseRecords.some((record) => recordYear(record.startDate) === activeYear),
        );

        return (
          <>
            <section className="annual-leave-summary" aria-label={ui.annualLeave.metricsHeading}>
              <div
                className={
                  showRightCard
                    ? "annual-leave-summary-grid"
                    : "annual-leave-summary-grid annual-leave-summary-grid--single"
                }
              >
                <div className="dashboard-card annual-leave-balance-card">
                  <div className="annual-leave-card-head">
                    <h2>{ui.annualLeave.balanceHeading}</h2>
                  </div>

                  <div className="annual-leave-hero-row">
                    <div className="annual-leave-hero-main">
                      {summary.balanceMissing ? (
                        <p className="annual-leave-balance-missing">
                          {ui.annualLeave.balanceMissing}
                        </p>
                      ) : (
                        <>
                          <div className="annual-leave-hero-value">
                            <span
                              className="annual-leave-kpi-number"
                              data-negative={totalRemaining < 0 ? "true" : undefined}
                            >
                              {formatDays(totalRemaining)}
                            </span>
                            <span className="annual-leave-kpi-unit">{ui.days}</span>
                          </div>
                          {showUnion && (
                            <p className="annual-leave-hero-breakdown">
                              {ui.annualLeave.unionBreakdown(
                                formatDays(summary.remainingDays),
                                formatDays(summary.unionLeaveRemainingDays),
                              )}
                            </p>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {!summary.balanceMissing && (
                    <dl className="annual-leave-breakdown">
                      {breakdown ? (
                        <>
                          <div className="annual-leave-breakdown-item">
                            <dt>{ui.annualLeave.earnedLabel}</dt>
                            <dd>{ui.annualLeave.daysValue(formatDays(breakdown.entitlement))}</dd>
                          </div>
                          {breakdown.carryOver !== 0 && (
                            <div className="annual-leave-breakdown-item">
                              <dt>{ui.annualLeave.carryOverLabel}</dt>
                              <dd>{ui.annualLeave.daysValue(formatDays(breakdown.carryOver))}</dd>
                            </div>
                          )}
                          {breakdown.adjustment !== 0 && (
                            <div className="annual-leave-breakdown-item">
                              <dt>{ui.annualLeave.adjustmentLabel}</dt>
                              <dd>{ui.annualLeave.daysValue(formatDays(breakdown.adjustment))}</dd>
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="annual-leave-breakdown-item">
                          <dt>{ui.annualLeave.earnedLabel}</dt>
                          <dd>{ui.annualLeave.daysValue(formatDays(summary.earnedDays))}</dd>
                        </div>
                      )}
                      <div className="annual-leave-breakdown-item">
                        <dt>{ui.annualLeave.usedLabel}</dt>
                        <dd>{ui.annualLeave.daysValue(formatDays(summary.usedDays))}</dd>
                      </div>
                      {summary.pendingApprovalDays > 0 && (
                        <div className="annual-leave-breakdown-item" data-tone="warning">
                          <dt>{ui.annualLeave.pendingLabel}</dt>
                          <dd>
                            {ui.annualLeave.daysValue(formatDays(summary.pendingApprovalDays))}
                          </dd>
                        </div>
                      )}
                      {summary.plannedDays !== null && summary.plannedDays > 0 && (
                        <div
                          className="annual-leave-breakdown-item"
                          data-tone="accent"
                          title={
                            hasPlannedDiff
                              ? ui.annualLeave.afterPlannedInline(formatDays(totalAfterPlanned))
                              : undefined
                          }
                        >
                          <dt>{ui.annualLeave.plannedLabel}</dt>
                          <dd>{ui.annualLeave.daysValue(formatDays(summary.plannedDays))}</dd>
                        </div>
                      )}
                    </dl>
                  )}

                  {(showComp || showOther) && (
                    <div className="annual-leave-extra-balances">
                      {showComp && (
                        <div className="annual-leave-extra-balance-row">
                          <strong>{ui.annualLeave.compTimeLabel}</strong>
                          <div className="annual-leave-extra-balance-meta">
                            <b>
                              {compStatusOnly
                                ? summary.compTime.status
                                : ui.annualLeave.remainingDaysValue(formatDays(compRemaining))}
                            </b>
                            {!compStatusOnly && summary.compTime.usedDays > 0 && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {ui.annualLeave.usedDaysShort(
                                    formatDays(summary.compTime.usedDays),
                                  )}
                                </span>
                              </>
                            )}
                            {summary.compTime.lastUseDate && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>
                                  {ui.annualLeave.compTimeUntil(
                                    formatShortDate(summary.compTime.lastUseDate, currentYear),
                                  )}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      )}
                      {showOther &&
                        summary.otherBalances?.map((balance) => (
                          <div key={balance.code} className="annual-leave-extra-balance-row">
                            <strong>{formatLeaveTypeLabel(balance.name)}</strong>
                            <div className="annual-leave-extra-balance-meta">
                              <b>{ui.annualLeave.remainingDaysValue(formatDays(balance.remainingDays))}</b>
                              {balance.usedDays > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    {ui.annualLeave.usedDaysShort(formatDays(balance.usedDays))}
                                  </span>
                                </>
                              )}
                              {balance.pendingDays > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="annual-leave-extra-pending">
                                    {ui.annualLeave.daysValue(formatDays(balance.pendingDays))}{" "}
                                    {ui.annualLeave.pendingLabel.toLocaleLowerCase("tr-TR")}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                    </div>
                  )}
                </div>

                {showRightCard && (
                  <div className="dashboard-card annual-leave-milestone-card">
                    {nextUpcoming ? (
                      <>
                        <div className="annual-leave-card-head">
                          <h2>{ui.annualLeave.upcomingLabel}</h2>
                          <span className={statusBadgeClass(nextUpcoming.status)}>
                            <span className="annual-leave-badge-dot" aria-hidden="true" />
                            {nextUpcoming.statusLabel}
                          </span>
                        </div>
                        <div className="annual-leave-milestone-hero">
                          <div className="annual-leave-milestone-date">
                            {formatShortDateRange(
                              nextUpcoming.startDate,
                              nextUpcoming.endDate,
                              currentYear,
                            )}
                          </div>
                          <div className="annual-leave-upcoming-card-meta">
                            <span>{ui.annualLeave.daysValue(formatDays(nextUpcoming.days))}</span>
                            {upcomingRelative && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="annual-leave-upcoming-relative">
                                  {upcomingRelative}
                                </span>
                              </>
                            )}
                            {upcomingPlanState.kind === "in-plan" && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="annual-leave-row-in-plan">
                                  {ui.annualLeave.inPlanLabel}
                                </span>
                                {onRemoveRecordDates && upcomingPlanState.removableDates.length > 0 && (
                                  <button
                                    type="button"
                                    className="annual-leave-row-remove-btn"
                                    aria-label={`${formatShortDateRange(nextUpcoming.startDate, nextUpcoming.endDate)} · ${ui.annualLeave.removeFromPlan}`}
                                    disabled={planSaving || applyingId === nextUpcoming.id}
                                    onClick={() =>
                                      onRemoveRecordDates(
                                        nextUpcoming.id,
                                        upcomingPlanState.removableDates,
                                      )
                                    }
                                  >
                                    {applyingId === nextUpcoming.id
                                      ? ui.annualLeave.removingFromPlan
                                      : ui.annualLeave.removeFromPlan}
                                  </button>
                                )}
                              </>
                            )}
                            {upcomingPlanState.kind === "can-apply" && onApplyRecordDates && (
                              <button
                                type="button"
                                className="annual-leave-row-plan-btn"
                                disabled={planSaving || applyingId === nextUpcoming.id}
                                onClick={() =>
                                  onApplyRecordDates(
                                    nextUpcoming.id,
                                    upcomingPlanState.dates,
                                    upcomingPlanState.leaveMode,
                                  )
                                }
                              >
                                {applyingId === nextUpcoming.id
                                  ? ui.annualLeave.suggestionApplying
                                  : ui.annualLeave.addToPlanShort}
                              </button>
                            )}
                          </div>
                        </div>
                        {showMilestone && (
                          <dl className="annual-leave-milestone-facts">
                            <div className="annual-leave-milestone-fact">
                              <dt>{ui.annualLeave.nextEarnHeading}</dt>
                              <dd>
                                {formatShortDate(summary.nextEarnDate, currentYear)}
                                {countdown && (
                                  <span className="annual-leave-milestone-fact-sub">
                                    {" "}
                                    · {countdown}
                                  </span>
                                )}
                              </dd>
                            </div>
                            <div className="annual-leave-milestone-fact">
                              <dt>{ui.annualLeave.seniorityLabel}</dt>
                              <dd>
                                {summary.seniorityYears !== null
                                  ? ui.annualLeave.seniorityYears(formatDays(summary.seniorityYears))
                                  : ui.time.empty}
                                {summary.entitlementBasisDate && (
                                  <span className="annual-leave-milestone-fact-sub">
                                    {" "}
                                    · {formatShortDate(summary.entitlementBasisDate, currentYear)}
                                  </span>
                                )}
                              </dd>
                            </div>
                          </dl>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="annual-leave-card-head">
                          <h2>{ui.annualLeave.nextEarnHeading}</h2>
                        </div>
                        <div className="annual-leave-milestone-hero">
                          <div className="annual-leave-milestone-date">
                            {formatShortDate(summary.nextEarnDate, currentYear)}
                          </div>
                          {countdown && (
                            <p className="annual-leave-milestone-countdown">{countdown}</p>
                          )}
                        </div>
                        <dl className="annual-leave-milestone-facts">
                          <div className="annual-leave-milestone-fact">
                            <dt>{ui.annualLeave.seniorityLabel}</dt>
                            <dd>
                              {summary.seniorityYears !== null
                                ? ui.annualLeave.seniorityYears(formatDays(summary.seniorityYears))
                                : ui.time.empty}
                            </dd>
                          </div>
                          <div className="annual-leave-milestone-fact">
                            <dt>{ui.annualLeave.basisDateLabel}</dt>
                            <dd>{formatShortDate(summary.entitlementBasisDate, currentYear)}</dd>
                          </div>
                        </dl>
                      </>
                    )}
                  </div>
                )}
              </div>
            </section>

            {(stalePlanLeaves.length > 0 ||
              showSuggestionsPanel ||
              appliedMessage ||
              applyError ||
              planError) && (
              <section
                className="annual-leave-sync-region"
                aria-labelledby={
                  stalePlanLeaves.length > 0
                    ? "annual-leave-stale-title"
                    : showSuggestionsPanel
                      ? "annual-leave-suggestions-title"
                      : undefined
                }
              >
                {appliedMessage && (
                  <div className="annual-leave-plan-feedback" role="status">
                    <span className="annual-leave-feedback-main">
                      <Check size={15} aria-hidden="true" />
                      <span>{appliedMessage}</span>
                    </span>
                    {(onUndoApplied || onDismissAppliedMessage) && (
                      <span className="annual-leave-feedback-actions">
                        {onUndoApplied && appliedUndoLabel && (
                          <button
                            type="button"
                            className="annual-leave-feedback-undo"
                            disabled={planSaving || applyingId !== null}
                            onClick={onUndoApplied}
                          >
                            {appliedUndoLabel}
                          </button>
                        )}
                        {onDismissAppliedMessage && (
                          <button
                            type="button"
                            className="annual-leave-feedback-dismiss"
                            aria-label={ui.close}
                            title={ui.close}
                            onClick={onDismissAppliedMessage}
                          >
                            <X size={14} aria-hidden="true" />
                          </button>
                        )}
                      </span>
                    )}
                  </div>
                )}
                {(applyError || planError) && (
                  <InlineNotice tone="warning">{applyError || planError}</InlineNotice>
                )}
                {stalePlanLeaves.length > 0 && (
                  <div
                    className="annual-leave-stale-panel"
                    role="region"
                    aria-labelledby="annual-leave-stale-title"
                  >
                    {stalePlanLeaves.length === 1 ? (() => {
                      const entry = stalePlanLeaves[0]!;
                      const compactDates =
                        formatCompactDateList(entry.dates, currentYear) ||
                        formatShortDateRange(entry.startDate, entry.endDate, currentYear);
                      return (
                        <div className="annual-leave-stale-single">
                          <div className="annual-leave-stale-single-main">
                            <AlertTriangle size={15} aria-hidden="true" />
                            <p id="annual-leave-stale-title" className="annual-leave-stale-single-text">
                              {entry.status === "rejected"
                                ? ui.annualLeave.staleSingleRejected(compactDates)
                                : ui.annualLeave.staleSingleCancelled(compactDates)}
                            </p>
                          </div>
                          {onRemoveRecordDates && (
                            <button
                              type="button"
                              className="annual-leave-stale-remove-btn"
                              aria-label={`${compactDates} · ${ui.annualLeave.removeFromPlan}`}
                              disabled={planSaving || applyingId === entry.recordId}
                              onClick={() =>
                                onRemoveRecordDates(entry.recordId, entry.dates, {
                                  suppressSuggestion: false,
                                })
                              }
                            >
                              {applyingId === entry.recordId
                                ? ui.annualLeave.removingFromPlan
                                : ui.annualLeave.removeFromPlan}
                            </button>
                          )}
                        </div>
                      );
                    })() : (() => {
                      const allCancelled = stalePlanLeaves.every((entry) => entry.status === "cancelled");
                      const allRejected = stalePlanLeaves.every((entry) => entry.status === "rejected");
                      const staleHeading = allCancelled
                        ? ui.annualLeave.stalePlanHeadingCancelled
                        : allRejected
                          ? ui.annualLeave.stalePlanHeadingRejected
                          : ui.annualLeave.stalePlanHeadingMixed;
                      return (
                        <>
                          <div className="annual-leave-stale-head">
                            <AlertTriangle size={15} aria-hidden="true" />
                            <h2 id="annual-leave-stale-title" className="annual-leave-stale-title">
                              {staleHeading}
                            </h2>
                          </div>
                          <div className="annual-leave-stale-list">
                            {stalePlanLeaves.map((entry) => {
                              const compactDates =
                                formatCompactDateList(entry.dates, currentYear) ||
                                formatShortDateRange(entry.startDate, entry.endDate, currentYear);
                              return (
                                <article key={entry.recordId} className="annual-leave-stale-row">
                                  <div className="annual-leave-suggestion-info">
                                    <span className="annual-leave-suggestion-dates">{compactDates}</span>
                                    <span className={statusBadgeClass(entry.status)}>
                                      <span className="annual-leave-badge-dot" aria-hidden="true" />
                                      {entry.statusLabel}
                                    </span>
                                  </div>
                                  <div className="annual-leave-suggestion-actions">
                                    {onRemoveRecordDates && (
                                      <button
                                        type="button"
                                        className="annual-leave-stale-remove-btn"
                                        aria-label={`${compactDates} · ${ui.annualLeave.removeFromPlan}`}
                                        disabled={planSaving || applyingId === entry.recordId}
                                        onClick={() =>
                                          onRemoveRecordDates(entry.recordId, entry.dates, {
                                            suppressSuggestion: false,
                                          })
                                        }
                                      >
                                        {applyingId === entry.recordId
                                          ? ui.annualLeave.removingFromPlan
                                          : ui.annualLeave.removeFromPlan}
                                      </button>
                                    )}
                                  </div>
                                </article>
                              );
                            })}
                          </div>
                        </>
                      );
                    })()}
                  </div>
                )}
                {showSuggestionsPanel && (
                  <div className="annual-leave-suggestions-panel">
                    <div className="annual-leave-suggestions-head">
                      <h2 id="annual-leave-suggestions-title">{ui.annualLeave.suggestionsHeading}</h2>
                      <p className="annual-leave-suggestions-note">{ui.annualLeave.suggestionsNote}</p>
                    </div>
                    <div className="annual-leave-suggestions-list">
                      {visibleSuggestions.map((suggestion) => {
                        const displayType = formatLeaveTypeLabel(suggestion.leaveType);
                        const compactDates =
                          formatCompactDateList(suggestion.dates, currentYear) ||
                          formatShortDateRange(suggestion.startDate, suggestion.endDate, currentYear);
                        return (
                          <article
                            key={suggestion.recordId}
                            className="annual-leave-suggestion-row"
                          >
                            <div className="annual-leave-suggestion-info">
                              <span className="annual-leave-suggestion-dates">{compactDates}</span>
                              <span className="annual-leave-suggestion-sep" aria-hidden="true">·</span>
                              <span
                                className="annual-leave-suggestion-title"
                                title={
                                  displayType !== suggestion.leaveType
                                    ? suggestion.leaveType
                                    : undefined
                                }
                              >
                                {displayType}
                              </span>
                              <span className="annual-leave-suggestion-sep" aria-hidden="true">·</span>
                              <span className="annual-leave-suggestion-days">
                                {suggestion.days < 0.99
                                  ? ui.annualLeave.halfDaySuffix
                                  : ui.annualLeave.suggestionDaysCount(suggestion.dates.length)}
                              </span>
                              <span className={statusBadgeClass(suggestion.status)}>
                                <span className="annual-leave-badge-dot" aria-hidden="true" />
                                {suggestion.statusLabel}
                              </span>
                            </div>
                            <div className="annual-leave-suggestion-actions">
                              <button
                                type="button"
                                className="annual-leave-suggestion-apply-btn"
                                aria-label={`${compactDates} · ${ui.annualLeave.suggestionApply}`}
                                disabled={planSaving || applyingId === suggestion.recordId}
                                onClick={() => onApplySuggestion?.(suggestion)}
                              >
                                {applyingId === suggestion.recordId
                                  ? ui.annualLeave.suggestionApplying
                                  : ui.annualLeave.addToPlanShort}
                              </button>
                              <button
                                type="button"
                                className="annual-leave-dismiss-btn"
                                aria-label={`${compactDates} · ${ui.annualLeave.suggestionDismiss}`}
                                disabled={planSaving || applyingId === suggestion.recordId}
                                onClick={() => onDismissSuggestion?.(suggestion.recordId)}
                              >
                                {ui.annualLeave.suggestionDismiss}
                              </button>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </div>
                )}
              </section>
            )}

            <section className="annual-leave-section" aria-labelledby="annual-leave-records-title">
              <div className="annual-leave-section-head">
                <div className="annual-leave-section-actions">
                  <h2 id="annual-leave-records-title">{ui.annualLeave.recordsHeading}</h2>
                  {(activeYear !== "all" || activeMonth !== null) && (
                    <span className="annual-leave-count">
                      {ui.annualLeave.filteredRecordsCount(
                        visibleRecords.length,
                        baseRecords.length,
                      )}
                    </span>
                  )}
                  {activeMonth !== null && summaryYear && (
                    <button
                      type="button"
                      className="annual-leave-month-chip"
                      aria-label={`${ui.annualLeave.monthFilterActive(SHORT_MONTHS[activeMonth], summaryYear)} · ${ui.annualLeave.clearMonthFilter}`}
                      onClick={() => setSelectedMonth(null)}
                    >
                      <span>{ui.annualLeave.monthFilterActive(SHORT_MONTHS[activeMonth], summaryYear)}</span>
                      <X size={13} strokeWidth={2} aria-hidden="true" />
                    </button>
                  )}
                </div>

                {(availableYears.length > 1 || cancelledCount > 0) && (
                  <div className="annual-leave-records-controls">
                    {availableYears.length > 1 && (
                      <div
                        className="annual-leave-year-segments"
                        role="group"
                        aria-label={ui.annualLeave.yearFilterLabel}
                      >
                        <button
                          type="button"
                          aria-pressed={activeYear === "all"}
                          onClick={() => {
                            setSelectedYear("all");
                            setSelectedMonth(null);
                          }}
                        >
                          {ui.annualLeave.allYears}
                        </button>
                        {availableYears.map((year) => (
                          <button
                            key={year}
                            type="button"
                            aria-pressed={activeYear === year}
                            onClick={() => {
                              setSelectedYear(year);
                              setSelectedMonth(null);
                            }}
                          >
                            {year}
                          </button>
                        ))}
                      </div>
                    )}
                    {cancelledCount > 0 && (
                      <button
                        type="button"
                        className="annual-leave-toggle-btn"
                        aria-pressed={showCancelled}
                        onClick={onToggleCancelled}
                      >
                        {ui.annualLeave.showCancelled(cancelledCount)}
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="annual-leave-records-card">
                {yearSummary && (yearSummary.activeCount > 0 || showDevirOnlyStrip) && (
                  <div className="annual-leave-year-strip">
                  {yearSummary.activeCount === 0 ? (
                    <div className="annual-leave-year-summary">
                      <strong>{yearSummary.year}</strong>
                      <span>{ui.annualLeave.yearSummaryBulkOnly}</span>
                    </div>
                  ) : (
                    <>
                      <div className="annual-leave-year-summary">
                        <strong>{yearSummary.year}</strong>
                        <span>{ui.annualLeave.yearSummaryAnnual(formatDays(yearSummary.annualDays))}</span>
                        {yearSummary.otherDays > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              {ui.annualLeave.yearSummaryOther(formatDays(yearSummary.otherDays))}
                            </span>
                          </>
                        )}
                      </div>
                      <div
                        className="annual-leave-month-strip"
                        role="group"
                        aria-label={ui.annualLeave.monthlyStripLabel(yearSummary.year)}
                      >
                        {SHORT_MONTHS.map((monthLabel, idx) => {
                          const days = yearSummary.months[idx] ?? 0;
                          const heightPct =
                            days > 0 && maxMonthDays > 0
                              ? Math.max(20, Math.round((days / maxMonthDays) * 100))
                              : 0;
                          const daysText =
                            days > 0 ? ui.annualLeave.daysValue(formatDays(days)) : "";
                          const isSelected = activeMonth === idx;
                          const canFilter = days > 0;
                          const tooltipLabel = canFilter
                            ? ui.annualLeave.monthBarFilterTooltip(
                                monthLabel,
                                yearSummary.year,
                                daysText,
                              )
                            : ui.annualLeave.monthBarTooltip(
                                monthLabel,
                                yearSummary.year,
                                daysText,
                              );

                          return (
                            <Tooltip
                              key={monthLabel}
                              className="annual-leave-month-cell"
                              label={tooltipLabel}
                              content={tooltipLabel}
                              pressed={canFilter ? isSelected : undefined}
                              onActivate={
                                canFilter
                                  ? () => setSelectedMonth((prev) => (prev === idx ? null : idx))
                                  : undefined
                              }
                            >
                              <span className="annual-leave-month-track" aria-hidden="true">
                                {heightPct > 0 && (
                                  <span
                                    className="annual-leave-month-fill"
                                    style={{ height: `${heightPct}%` }}
                                  />
                                )}
                              </span>
                              <span className="annual-leave-month-label" aria-hidden="true">
                                {monthLabel}
                              </span>
                              <span className="annual-leave-month-initial" aria-hidden="true">
                                {monthLabel[0]}
                              </span>
                            </Tooltip>
                          );
                        })}
                      </div>
                    </>
                  )}
                </div>
              )}

              {visibleRecords.length === 0 ? (
                <div className="annual-leave-records-wrap">
                  <p className="empty">{ui.annualLeave.emptyRecords}</p>
                </div>
              ) : (
                <div
                  className="annual-leave-records-wrap"
                  role="region"
                  aria-labelledby="annual-leave-records-title"
                  tabIndex={0}
                >
                  <table className="annual-leave-table">
                    <thead>
                      <tr>
                        <th scope="col">{ui.annualLeave.columns.dates}</th>
                        <th scope="col">{ui.annualLeave.columns.type}</th>
                        <th scope="col" className="annual-leave-col-days">
                          {ui.annualLeave.columns.days}
                        </th>
                        <th scope="col" className="annual-leave-col-status">
                          {ui.annualLeave.columns.status}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleRecords.map((record) => {
                        const displayType = formatLeaveTypeLabel(record.leaveType);
                        const inactive = isInactiveRecord(record);
                        const nonAnnual = !inactive && !isAnnualLeaveType(record.leaveType, record.leaveTypeCode);
                        const rowPlanState = getRecordPlanState({
                          record,
                          plans,
                          today: effectiveToday,
                          lockedDates,
                          activeDates: activeCoveredDates,
                        });
                        const showRequestedDate =
                          record.status === "pending" && Boolean(record.requestedDate);
                        const canApplyRow =
                          rowPlanState.kind === "can-apply" && Boolean(onApplyRecordDates);
                        const canRemoveRow = Boolean(
                          onRemoveRecordDates &&
                            rowPlanState.kind !== "none" &&
                            rowPlanState.removableDates.length > 0,
                        );
                        const hasPlanDetail =
                          rowPlanState.kind === "in-plan" ||
                          rowPlanState.kind === "stale-in-plan" ||
                          canApplyRow ||
                          canRemoveRow;
                        const showRowSub = showRequestedDate || hasPlanDetail;

                        return (
                          <tr
                            key={record.id}
                            className={
                              inactive ? "annual-leave-row--inactive" : undefined
                            }
                          >
                            <th scope="row" className="annual-leave-cell-date">
                              {formatShortDateRange(record.startDate, record.endDate, currentYear)}
                            </th>
                            <td
                              data-label={ui.annualLeave.columns.type}
                              className="annual-leave-cell-type"
                            >
                              <div className="annual-leave-type-main">
                                <span
                                  title={
                                    displayType !== record.leaveType ? record.leaveType : undefined
                                  }
                                >
                                  {displayType}
                                </span>
                                {record.isBulkAdjustment && (
                                  <Tooltip
                                    className="annual-leave-bulk-trigger"
                                    label={`${ui.annualLeave.bulkBadge}: ${ui.annualLeave.bulkTooltip}`}
                                    content={ui.annualLeave.bulkTooltip}
                                  >
                                    <span className="annual-leave-bulk-badge">
                                      {ui.annualLeave.bulkBadge}
                                    </span>
                                  </Tooltip>
                                )}
                              </div>
                              {showRowSub && (
                                <div className="annual-leave-requested-sub">
                                  {showRequestedDate && record.requestedDate && (
                                    <span>
                                      {ui.annualLeave.requestedPrefix(
                                        formatShortDate(record.requestedDate, currentYear),
                                      )}
                                    </span>
                                  )}
                                  {showRequestedDate && hasPlanDetail && (
                                    <span aria-hidden="true">·</span>
                                  )}
                                  {rowPlanState.kind === "in-plan" && (
                                    <span className="annual-leave-row-in-plan">
                                      {ui.annualLeave.inPlanLabel}
                                    </span>
                                  )}
                                  {rowPlanState.kind === "stale-in-plan" && (
                                    <span className="annual-leave-row-stale">
                                      {ui.annualLeave.staleInPlanBadge}
                                    </span>
                                  )}
                                  {canApplyRow && rowPlanState.kind === "can-apply" && (
                                    <button
                                      type="button"
                                      className="annual-leave-row-plan-btn"
                                      disabled={planSaving || applyingId === record.id}
                                      onClick={() =>
                                        onApplyRecordDates?.(
                                          record.id,
                                          rowPlanState.dates,
                                          rowPlanState.leaveMode,
                                        )
                                      }
                                    >
                                      {applyingId === record.id
                                        ? ui.annualLeave.suggestionApplying
                                        : ui.annualLeave.addToPlanShort}
                                    </button>
                                  )}
                                  {canRemoveRow &&
                                    rowPlanState.kind !== "none" &&
                                    (rowPlanState.kind === "in-plan" ||
                                      rowPlanState.kind === "stale-in-plan" ||
                                      canApplyRow) && <span aria-hidden="true">·</span>}
                                  {canRemoveRow && rowPlanState.kind !== "none" && (
                                    <button
                                      type="button"
                                      className="annual-leave-row-remove-btn"
                                      aria-label={`${formatShortDateRange(record.startDate, record.endDate)} · ${ui.annualLeave.removeFromPlan}`}
                                      disabled={planSaving || applyingId === record.id}
                                      onClick={() =>
                                        onRemoveRecordDates?.(
                                          record.id,
                                          rowPlanState.removableDates,
                                          rowPlanState.kind === "stale-in-plan"
                                            ? { suppressSuggestion: false }
                                            : undefined,
                                        )
                                      }
                                    >
                                      {applyingId === record.id
                                        ? ui.annualLeave.removingFromPlan
                                        : ui.annualLeave.removeFromPlan}
                                    </button>
                                  )}
                                </div>
                              )}
                            </td>
                            <td
                              data-label={ui.annualLeave.columns.days}
                              className={
                                nonAnnual
                                  ? "annual-leave-cell-days annual-leave-cell-days--non-annual"
                                  : "annual-leave-cell-days"
                              }
                            >
                              {ui.annualLeave.daysValue(formatDays(record.days))}
                            </td>
                            <td
                              data-label={ui.annualLeave.columns.status}
                              className="annual-leave-cell-status"
                            >
                              <span className={statusBadgeClass(record.status)}>
                                <span className="annual-leave-badge-dot" aria-hidden="true" />
                                {record.statusLabel}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              </div>
            </section>

            {visible && plannerOpen && (
              <Modal
                title={ui.annualLeave.plannerTitle}
                className="annual-leave-planner-modal"
                onClose={() => {
                  setOpenPicker(null);
                  setPlannerOpen(false);
                }}
              >
                <div className="annual-leave-planner-body">
                  <div className="annual-leave-calculator">
                    <div className="annual-leave-planner-fields">
                      <div className="annual-leave-planner-field">
                        <label htmlFor={plannerStartId}>{ui.annualLeave.plannerStartLabel}</label>
                        <LeaveDatePicker
                          id={plannerStartId}
                          label={ui.annualLeave.plannerStartLabel}
                          value={calcStart}
                          rangeStart={calcStart}
                          rangeEnd={calcEnd}
                          today={effectiveToday}
                          open={openPicker === "start"}
                          onOpenChange={(next) =>
                            setOpenPicker((current) =>
                              next ? "start" : current === "start" ? null : current,
                            )
                          }
                          restoreFocusOnSelect={false}
                          existingLeaveDates={activeCoveredDates}
                          triggerRef={plannerStartTriggerRef}
                          onChange={(nextStart) => {
                            const wasBridgeSelected = bridges.some(
                              (bridge) => bridge.leaveStart === calcStart && bridge.leaveEnd === calcEnd,
                            );
                            const next = resolveNextPlannerRangeOnStart({
                              nextStart,
                              currentEnd: calcEnd,
                              wasBridgeSelected,
                              wasDefaultSelected: plannerRange === null,
                            });
                            setPlannerRange({ start: next.start, end: next.end });
                            if (next.openEndPicker) setOpenPicker("end");
                          }}
                        />
                      </div>
                      <div className="annual-leave-planner-field">
                        <div className="annual-leave-planner-field-head">
                          <label htmlFor={plannerEndId}>{ui.annualLeave.plannerEndLabel}</label>
                          {(calcStart || calcEnd) && (
                            <button
                              type="button"
                              className="annual-leave-planner-clear"
                              onClick={() => {
                                setPlannerRange({ start: "", end: "" });
                                setOpenPicker(null);
                                plannerStartTriggerRef.current?.focus({ preventScroll: true });
                              }}
                            >
                              {ui.annualLeave.plannerClear}
                            </button>
                          )}
                        </div>
                        <LeaveDatePicker
                          id={plannerEndId}
                          label={ui.annualLeave.plannerEndLabel}
                          value={calcEnd}
                          rangeStart={calcStart}
                          rangeEnd={calcEnd}
                          minDate={calcStart || undefined}
                          today={effectiveToday}
                          open={openPicker === "end"}
                          onOpenChange={(next) =>
                            setOpenPicker((current) =>
                              next ? "end" : current === "end" ? null : current,
                            )
                          }
                          existingLeaveDates={activeCoveredDates}
                          onChange={(nextEnd) => {
                            setPlannerRange({ start: calcStart || nextEnd, end: nextEnd });
                          }}
                        />
                      </div>
                    </div>

                    <div className="annual-leave-calc-result" aria-live="polite">
                      {!calcStart && !calcEnd && (
                        <p className="annual-leave-calc-empty">
                          {ui.annualLeave.plannerEmptyPrompt}
                        </p>
                      )}
                      {calcStart && !calcEnd && (
                        <p className="annual-leave-calc-empty">
                          {ui.annualLeave.plannerPickEndPrompt}
                        </p>
                      )}
                      {plannerRangeInvalid && (
                        <p className="annual-leave-calc-warning">
                          {ui.annualLeave.plannerInvalidRange}
                        </p>
                      )}
                      {plannerRangeTooLong && (
                        <p className="annual-leave-calc-warning">
                          {ui.annualLeave.plannerSpanTooLong}
                        </p>
                      )}
                      {!plannerRangeInvalid && !plannerRangeTooLong && simulation && (
                        <>
                          {simulation.leaveDaysUsed === 0 ? (
                            <p className="annual-leave-calc-headline">
                              {ui.annualLeave.plannerZeroLeave}
                            </p>
                          ) : (
                            <p className="annual-leave-calc-headline">
                              {ui.annualLeave.plannerResultLine(
                                formatDays(simulation.leaveDaysUsed),
                                simulation.totalBreakDays,
                              )}
                            </p>
                          )}

                          <p className="annual-leave-calc-span">
                            <span>
                              {formatShortDateRange(
                                simulation.breakStart,
                                simulation.breakEnd,
                                currentYear,
                              )}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                simulation.exceedsBalance
                                  ? "annual-leave-calc-balance annual-leave-calc-balance--warn"
                                  : "annual-leave-calc-balance"
                              }
                            >
                              {simulation.exceedsBalance
                                ? ui.annualLeave.plannerExceedsBalance(
                                    formatDays(Math.abs(simulation.remainingAfter)),
                                  )
                                : ui.annualLeave.plannerRemainingAfter(
                                    formatDays(simulation.remainingAfter),
                                  )}
                            </span>
                          </p>

                          {calcFacts.length > 0 && (
                            <p className="annual-leave-calc-facts">
                              {calcFacts.join(" · ")}
                            </p>
                          )}

                          {simulation.uncoveredYears.length > 0 && (
                            <p className="annual-leave-calc-note">
                              {ui.annualLeave.plannerUncoveredYear(
                                simulation.uncoveredYears.join(", "),
                              )}
                            </p>
                          )}

                          {showDayStrip && (
                            <div className="annual-leave-day-strip-wrap">
                              <div
                                className="annual-leave-day-strip"
                                role="list"
                                aria-label={ui.annualLeave.dayStripLabel}
                              >
                                {simulation.days.map((day) => {
                                  const dayNum = Number(day.date.slice(8, 10));
                                  const weekdayLabel = SHORT_WEEKDAYS[weekday(day.date)] ?? "";
                                  const kindText =
                                    day.kind === "leave"
                                      ? ui.annualLeave.dayKindLegend.leave
                                      : day.kind === "half-leave"
                                        ? day.holidayName
                                          ? `${day.holidayName} (${ui.annualLeave.dayKindLegend.halfLeave})`
                                          : ui.annualLeave.dayKindLegend.halfLeave
                                        : day.kind === "holiday"
                                          ? day.holidayName ?? ui.annualLeave.dayKindLegend.holiday
                                          : day.holidayName
                                            ? `${day.holidayName} (${ui.annualLeave.dayKindLegend.weekend})`
                                            : ui.annualLeave.dayKindLegend.weekend;
                                  const roleLabel =
                                    day.kind === "leave"
                                      ? ui.annualLeave.dayTileRole.leave
                                      : day.kind === "half-leave"
                                        ? ui.annualLeave.dayTileRole.halfLeave
                                        : day.kind === "holiday"
                                          ? ui.annualLeave.dayTileRole.holiday
                                          : "";
                                  const tileLabel = `${formatShortDate(day.date, currentYear)} ${weekdayLabel} · ${kindText}`;
                                  return (
                                    <span
                                      key={day.date}
                                      role="listitem"
                                      className="annual-leave-day-tile"
                                      data-kind={day.kind}
                                      title={tileLabel}
                                      aria-label={tileLabel}
                                    >
                                      <span className="annual-leave-day-tile-weekday" aria-hidden="true">
                                        {weekdayLabel}
                                      </span>
                                      <span className="annual-leave-day-tile-num" aria-hidden="true">
                                        {dayNum}
                                      </span>
                                      {roleLabel && (
                                        <span className="annual-leave-day-tile-role" aria-hidden="true">
                                          {roleLabel}
                                        </span>
                                      )}
                                    </span>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  <div className="annual-leave-bridges">
                    <h3>{ui.annualLeave.bridgesHeading}</h3>
                    {bridges.length === 0 ? (
                      <p className="annual-leave-bridges-empty">{ui.annualLeave.bridgesEmpty}</p>
                    ) : (
                      <>
                        <div className="annual-leave-bridges-list">
                          {visibleBridges.map((bridge) => {
                            const selected =
                              calcStart === bridge.leaveStart && calcEnd === bridge.leaveEnd;
                            return (
                              <button
                                key={bridge.id}
                                type="button"
                                className="annual-leave-bridge-item"
                                aria-pressed={selected}
                                onClick={() => {
                                  setOpenPicker(null);
                                  setPlannerRange({
                                    start: bridge.leaveStart,
                                    end: bridge.leaveEnd,
                                  });
                                }}
                              >
                                <div className="annual-leave-bridge-top">
                                  <span className="annual-leave-bridge-title">{bridge.title}</span>
                                  <span className="annual-leave-bridge-dates">
                                    {formatShortDateRange(
                                      bridge.breakStart,
                                      bridge.breakEnd,
                                      currentYear,
                                    )}
                                  </span>
                                </div>
                                <div className="annual-leave-bridge-sub">
                                  <span className="annual-leave-bridge-gain">
                                    {ui.annualLeave.bridgeDetail(
                                      formatDays(bridge.leaveDaysUsed),
                                      bridge.totalBreakDays,
                                    )}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    {formatShortDateRange(
                                      bridge.leaveStart,
                                      bridge.leaveEnd,
                                      Number(bridge.breakEnd.slice(0, 4)),
                                    )}
                                  </span>
                                  {!bridge.fitsBalance && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="annual-leave-bridge-warn">
                                        {ui.annualLeave.bridgeExceedsShort}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                        {bridges.length > 5 && (
                          <button
                            type="button"
                            className="annual-leave-bridges-more"
                            aria-expanded={showAllBridges}
                            onClick={() => setShowAllBridges((prev) => !prev)}
                          >
                            {showAllBridges
                              ? ui.annualLeave.bridgesShowLess
                              : ui.annualLeave.bridgesShowAll(bridges.length)}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </Modal>
            )}
          </>
        );
      })()}
    </section>
  );
}

export function AnnualLeavePage({
  visible,
  onSessionExpired,
  loader,
  today,
  scope = "live",
  accountKey,
  plans,
  planSaving = false,
  planError = "",
  lockedDates,
  onApplyLeaveDates,
  onRemoveLeaveDates,
}: {
  visible: boolean;
  onSessionExpired: (error: unknown) => Promise<void>;
  loader?: AnnualLeaveDemoLoader;
  today?: string;
  scope?: PlanScope;
  accountKey?: string | null;
  plans?: WorkPlans;
  planSaving?: boolean;
  planError?: string;
  lockedDates?: ReadonlySet<string>;
  onApplyLeaveDates?: (dates: readonly string[], leaveMode?: LeavePlanDateMode) => Promise<boolean>;
  onRemoveLeaveDates?: (dates: readonly string[]) => Promise<boolean>;
}) {
  const {
    state,
    refreshing,
    refreshError,
    connecting,
    connect,
    retryWithSource,
    retry,
    refresh,
  } = useAnnualLeave(true, onSessionExpired, loader, today);
  const [showCancelled, setShowCancelled] = useState(false);
  const [dismissedIds, setDismissedIds] = useState<string[]>(() =>
    readDismissedLeaveIds(scope, accountKey),
  );
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const [appliedMessage, setAppliedMessage] = useState("");
  const [undoState, setUndoState] = useState<{ recordId: string; dates: string[] } | null>(null);
  const [applyError, setApplyError] = useState("");
  const [rememberAvailable, setRememberAvailable] = useState(false);

  useEffect(() => {
    setRememberAvailable(Boolean(window.pofisRememberedSession && !window.pofisScenario));
  }, []);

  useEffect(() => {
    setDismissedIds(readDismissedLeaveIds(scope, accountKey));
    setAppliedMessage("");
    setUndoState(null);
    setApplyError("");
  }, [scope, accountKey]);

  useEffect(() => {
    if (!appliedMessage) return;
    const timer = window.setTimeout(
      () => {
        setAppliedMessage("");
        setUndoState(null);
      },
      undoState ? 8000 : 6000,
    );
    return () => window.clearTimeout(timer);
  }, [appliedMessage, undoState]);

  const effectivePlans = plans ?? EMPTY_PLANS;
  const dismissedSet = useMemo(() => new Set(dismissedIds), [dismissedIds]);
  const holidayVersion = usePublicHolidaysVersion();

  const suggestions = useMemo(() => {
    void holidayVersion;
    if (state.kind !== "loaded" || !today) return [];
    return buildLeavePlanSuggestions({
      records: state.data.records,
      plans: effectivePlans,
      today,
      lockedDates,
      dismissedIds: dismissedSet,
    });
  }, [state, today, effectivePlans, lockedDates, dismissedSet, holidayVersion]);

  const stalePlanLeaves = useMemo(() => {
    void holidayVersion;
    if (state.kind !== "loaded" || !today) return [];
    return findStalePlanLeaves({
      records: state.data.records,
      plans: effectivePlans,
      today,
    });
  }, [state, today, effectivePlans, holidayVersion]);

  const todayYear = isDateKey(today ?? "") ? Number(today!.slice(0, 4)) : undefined;

  async function handleApplyDates(
    recordId: string,
    dates: readonly string[],
    leaveMode: LeavePlanDateMode = "full",
  ) {
    if (!onApplyLeaveDates || applyingId || dates.length === 0) return;
    setApplyingId(recordId);
    setApplyError("");
    setAppliedMessage("");
    setUndoState(null);
    try {
      const ok = await onApplyLeaveDates(dates, leaveMode);
      if (ok) {
        setUndoState({ recordId, dates: [...dates] });
        setAppliedMessage(
          ui.annualLeave.suggestionApplied(formatCompactDateList(dates, todayYear)),
        );
      } else {
        setApplyError(ui.annualLeave.suggestionApplyFailed);
      }
    } catch {
      setApplyError(ui.annualLeave.suggestionApplyFailed);
    } finally {
      setApplyingId(null);
    }
  }

  async function handleRemoveDates(
    recordId: string,
    dates: readonly string[],
    options?: { suppressSuggestion?: boolean },
  ) {
    if (!onRemoveLeaveDates || applyingId || dates.length === 0) return;
    const suppressSuggestion = options?.suppressSuggestion ?? true;
    setApplyingId(recordId);
    setApplyError("");
    setAppliedMessage("");
    setUndoState(null);
    try {
      const ok = await onRemoveLeaveDates(dates);
      if (ok) {
        setDismissedIds(
          suppressSuggestion
            ? dismissLeaveSuggestionId(recordId, scope, accountKey)
            : undismissLeaveSuggestionId(recordId, scope, accountKey),
        );
        setAppliedMessage(
          ui.annualLeave.suggestionRemoved(formatCompactDateList(dates, todayYear)),
        );
      } else {
        setApplyError(ui.annualLeave.suggestionRemoveFailed);
      }
    } catch {
      setApplyError(ui.annualLeave.suggestionRemoveFailed);
    } finally {
      setApplyingId(null);
    }
  }

  function handleDismissSuggestion(recordId: string) {
    const next = dismissLeaveSuggestionId(recordId, scope, accountKey);
    setDismissedIds(next);
  }

  return (
    <AnnualLeaveView
      visible={visible}
      today={today}
      state={state}
      refreshing={refreshing}
      refreshError={refreshError}
      connecting={connecting}
      rememberAvailable={rememberAvailable}
      plans={effectivePlans}
      lockedDates={lockedDates}
      suggestions={suggestions}
      stalePlanLeaves={stalePlanLeaves}
      planSaving={planSaving}
      planError={planError}
      applyingId={applyingId}
      appliedMessage={appliedMessage}
      appliedUndoLabel={undoState && onRemoveLeaveDates ? ui.annualLeave.undoAction : undefined}
      applyError={applyError}
      showCancelled={showCancelled}
      onToggleCancelled={() => setShowCancelled((prev) => !prev)}
      onConnect={connect}
      onRetry={retry}
      onRetryWithSource={(source) => void retryWithSource(source)}
      onRefresh={refresh}
      onApplySuggestion={(suggestion) =>
        void handleApplyDates(suggestion.recordId, suggestion.dates, suggestion.leaveMode)
      }
      onApplyRecordDates={(recordId, dates, leaveMode) =>
        void handleApplyDates(recordId, dates, leaveMode)
      }
      onRemoveRecordDates={
        onRemoveLeaveDates
          ? (recordId, dates, options) => void handleRemoveDates(recordId, dates, options)
          : undefined
      }
      onDismissSuggestion={handleDismissSuggestion}
      onUndoApplied={
        undoState && onRemoveLeaveDates
          ? () =>
              void handleRemoveDates(undoState.recordId, undoState.dates, {
                suppressSuggestion: false,
              })
          : undefined
      }
      onDismissAppliedMessage={() => {
        setAppliedMessage("");
        setUndoState(null);
      }}
    />
  );
}
