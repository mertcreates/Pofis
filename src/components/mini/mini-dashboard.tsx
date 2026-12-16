"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { ArrowUpCircle, ArrowUpRight, CircleCheck, Coffee, Pin, PinOff, RefreshCw, Utensils } from "lucide-react";
import { useDesktopUpdate } from "../shell/desktop-update";
import { shortRecordIssueLabel } from "../attendance/labels";
import { needsSecondTick, type ClockCadence } from "@/data/clock";
import { useClock } from "@/data/use-clock";
import { readMealCity, subscribeMealCity } from "@/data/meal-city";
import { usePdks } from "@/data/use-pdks";
import { useWorkPlans } from "@/data/use-work-plans";
import { useAppearance } from "@/data/use-appearance";
import { readAnalyticsUserId } from "@/lib/analytics-identity";
import { prepareReport } from "@/domain/report";
import { dateKey, weekStart } from "@/domain/rules/calendar";
import { targetExitAt, type WorkPlan } from "@/domain/rules/work-plan";
import { summarizeWeek } from "@/domain/rules/week";
import { percentage } from "@/domain/rules/progress.js";
import { durationText, formatClock, formatDateLabel } from "@/domain/time";
import { api } from "@/lib/api-client.js";
import { buildMealHighlightRows, formatMealSummary, type MealHighlightRow, type MealMenu } from "@/lib/meals/presentation";
import { readMealApiResponse } from "@/lib/meals/response";
import { product, ui } from "@/lib/ui-text.js";
import "./mini-dashboard.css";

const MINI_MEAL_PREF_KEY = "pofis:mini-meal:v1";

export type MiniMealLine = {
  kind: "loading" | "ready" | "empty" | "error";
  text: string;
  rows?: readonly MealHighlightRow[];
};

export function formatMiniMealLine(menu: MealMenu | null): { kind: "ready" | "empty"; text: string; rows?: readonly MealHighlightRow[] } {
  const text = formatMealSummary(menu);
  if (!text) return { kind: "empty", text: ui.desktop.miniMealEmpty };
  const rows = buildMealHighlightRows(menu);
  return rows.length > 0 ? { kind: "ready", text, rows } : { kind: "ready", text };
}

declare global {
  interface Window {
    pofisMini?: {
      get(): Promise<{ pinned: boolean }>;
      pin(): Promise<{ pinned: boolean }>;
      openMain(): Promise<void>;
      resize(height: number): Promise<void>;
    };
  }
}

export function MiniDashboard({ initialNow }: { initialNow: number }) {
  useAppearance();
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    const bridge = window.pofisMini;
    const element = panel.current;
    if (!bridge || !element) return;
    let previousHeight = 0;
    const observer = new ResizeObserver(() => {
      const height = Math.ceil(element.getBoundingClientRect().height);
      if (height === previousHeight) return;
      previousHeight = height;
      void bridge.resize(height).catch(() => console.warn(ui.desktop.miniLoadFailed));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const dayNow = useClock(initialNow, "day");
  const today = dateKey(dayNow);
  const [week, setWeek] = useState(() => weekStart(today));
  const pdks = usePdks(week, { observeDesktopSession: true });
  const plans = useWorkPlans(week, "live", {
    connected: pdks.connected, busy: pdks.busy, workPlanSession: pdks.workPlanSession,
    sessionFailed: pdks.failure?.operation === "session", checkSession: pdks.checkSession,
  });
  const [pinned, setPinned] = useState(false);
  const [showMeal, setShowMeal] = useState(false);
  const [mealAttempt, setMealAttempt] = useState(0);
  const [mealLine, setMealLine] = useState<MiniMealLine | null>(null);
  const accountKey = pdks.report ? readAnalyticsUserId(pdks.report) : null;
  const [mealCity, setMealCity] = useState(() => readMealCity("live", accountKey));
  useEffect(() => {
    setMealCity(readMealCity("live", accountKey));
    return subscribeMealCity(() => {
      setMealCity(readMealCity("live", accountKey));
    });
  }, [accountKey]);
  const { update } = useDesktopUpdate();
  useEffect(() => { setWeek(weekStart(today)); }, [today]);
  useEffect(() => {
    void window.pofisMini?.get().then(value => setPinned(value.pinned))
      .catch(() => console.warn(ui.desktop.miniLoadFailed));
  }, []);
  useEffect(() => {
    try {
      setShowMeal(localStorage.getItem(MINI_MEAL_PREF_KEY) === "1");
    } catch {
      // Depolama okunamazsa varsayılan kapalı kalır.
    }
  }, []);
  useEffect(() => {
    if (!showMeal || pdks.connected !== true) {
      setMealLine(null);
      return;
    }
    const controller = new AbortController();
    setMealLine({ kind: "loading", text: ui.desktop.miniMealLoading });
    void api(`/api/meals?${new URLSearchParams({ date: today, city: mealCity })}`, { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        const parsed = readMealApiResponse(result, today, mealCity);
        setMealLine(formatMiniMealLine(parsed.menu));
      })
      .catch(() => {
        // Yemek satırı isteğe bağlıdır; senaryo veya ağ hatalarında oturumu kesmez.
        if (controller.signal.aborted) return;
        setMealLine({ kind: "error", text: ui.desktop.miniMealUnavailable });
      });
    return () => controller.abort();
  }, [showMeal, pdks.connected, today, mealCity, mealAttempt]);

  const openMain = useCallback(() => {
    if (window.pofisMini) void window.pofisMini.openMain().catch(() => console.warn(ui.desktop.miniLoadFailed));
    else window.location.assign("/");
  }, []);
  const togglePin = useCallback(() => {
    void window.pofisMini?.pin().then(value => setPinned(value.pinned))
      .catch(() => console.warn(ui.desktop.miniLoadFailed));
  }, []);
  const toggleMeal = useCallback(() => {
    setShowMeal(current => {
      const next = !current;
      try {
        localStorage.setItem(MINI_MEAL_PREF_KEY, next ? "1" : "0");
      } catch {
        // Depolama yazılamazsa yalnız geçerli oturumda açık kalır.
      }
      return next;
    });
  }, []);

  const openUpdateModal = useCallback(() => {
    void window.pofisUpdates?.open?.().catch(() => console.warn(ui.diagnostics.updateLoadFailed));
  }, []);
  const pdksRefresh = pdks.refresh;
  const handleRefresh = useCallback(() => {
    void pdksRefresh();
    if (showMeal) setMealAttempt((current) => current + 1);
  }, [pdksRefresh, showMeal]);
  const retryPlan = plans.retryRead;
  const handleRetryPlan = useMemo(
    () => (retryPlan ? () => { void retryPlan(); } : undefined),
    [retryPlan],
  );

  return (
    <LiveMiniDashboardCard
      panelRef={panel}
      dayNow={dayNow}
      today={today}
      week={week}
      report={pdks.report}
      connected={pdks.connected}
      stale={pdks.stale}
      failure={pdks.failure}
      refreshing={pdks.busy === "report"}
      plansReady={plans.ready}
      plan={plans.plan}
      targetSeconds={plans.targetSeconds}
      zeroOpenDays={plans.zeroOpenDays}
      userLockedDays={plans.userLockedDays}
      planError={plans.error}
      pinned={pinned}
      showMeal={showMeal}
      mealLine={mealLine}
      updateVersion={update?.version ?? null}
      onOpenUpdate={update ? openUpdateModal : undefined}
      onToggleMeal={toggleMeal}
      onTogglePin={togglePin}
      onRefresh={handleRefresh}
      onRetryPlan={handleRetryPlan}
      onOpenMain={openMain}
    />
  );
}

type LiveMiniDashboardCardProps = Omit<ComponentProps<typeof MiniDashboardCard>, "now" | "onLiveChange"> & {
  dayNow: number;
};

function LiveMiniDashboardCard({ dayNow, today, ...cardProps }: LiveMiniDashboardCardProps) {
  const [live, setLive] = useState(false);
  const cadence: ClockCadence | false = cardProps.connected !== true ? false : live ? "second" : "minute";
  const clock = useClock(dayNow, cadence);
  const now = dateKey(clock) === today ? clock : dayNow;
  return <MiniDashboardCard {...cardProps} now={now} today={today} onLiveChange={setLive} />;
}

const MiniHeader = memo(function MiniHeader({
  updateVersion,
  onOpenUpdate,
  refreshing,
  canRefresh,
  onRefresh,
  showMeal,
  onToggleMeal,
  pinned,
  onTogglePin,
}: {
  updateVersion: string | null;
  onOpenUpdate?: () => void;
  refreshing: boolean;
  canRefresh: boolean;
  onRefresh?: () => void;
  showMeal: boolean;
  onToggleMeal?: () => void;
  pinned: boolean;
  onTogglePin: () => void;
}) {
  const pinLabel = pinned ? ui.desktop.miniUnpin : ui.desktop.miniPin;
  const mealToggleLabel = showMeal ? ui.desktop.miniMealToggleHide : ui.desktop.miniMealToggleShow;
  return (
    <header className="pofi-mini-header">
      <div className="pofi-mini-brand">
        <img src="/pofi/pofi-mark-256.png" alt="" width="34" height="34" />
        <span><strong>{product.name}</strong><small>{product.tagline}</small></span>
      </div>
      <div className="pofi-mini-actions">
        {updateVersion && onOpenUpdate && (
          <button
            className="pofi-mini-action pofi-mini-update"
            type="button"
            onClick={onOpenUpdate}
            title={ui.desktopUpdate.miniAction(updateVersion)}
            aria-label={ui.desktopUpdate.miniAction(updateVersion)}
          >
            <ArrowUpCircle size={16} aria-hidden="true" />
          </button>
        )}
        {onRefresh && (
          <button
            className="pofi-mini-action"
            type="button"
            onClick={onRefresh}
            disabled={refreshing || !canRefresh}
            aria-busy={refreshing || undefined}
            title={ui.refreshReport}
            aria-label={ui.refreshReport}
          >
            <RefreshCw size={16} className={refreshing ? "is-spinning" : undefined} aria-hidden="true" />
          </button>
        )}
        {onToggleMeal && (
          <button
            className={`pofi-mini-action pofi-mini-meal-toggle${showMeal ? " is-active" : ""}`}
            type="button"
            onClick={onToggleMeal}
            title={mealToggleLabel}
            aria-label={mealToggleLabel}
            aria-pressed={showMeal}
          >
            <Utensils size={16} aria-hidden="true" />
          </button>
        )}
        <button className={`pofi-mini-action pofi-mini-pin${pinned ? " is-pinned" : ""}`} type="button"
          onClick={onTogglePin} title={pinLabel} aria-label={pinLabel} aria-pressed={pinned}>
          {pinned ? <PinOff size={16} aria-hidden="true" /> : <Pin size={16} aria-hidden="true" />}
        </button>
      </div>
    </header>
  );
});

const MiniMealBar = memo(function MiniMealBar({ kind, text, rows }: MiniMealLine) {
  if (kind === "ready" && rows && rows.length > 0) {
    return (
      <section className="pofi-mini-meal is-ready is-structured" aria-label={ui.desktop.miniMealLabel}>
        <div className="pofi-mini-meal-heading">
          <Utensils size={13} aria-hidden="true" />
          <span>{ui.desktop.miniMealLabel}</span>
        </div>
        <dl className="pofi-mini-meal-list">
          {rows.map((row) => (
            <div key={row.label} className={`pofi-mini-meal-row is-${row.tone}`}>
              <dt>{row.label}</dt>
              <dd>{row.value}</dd>
            </div>
          ))}
        </dl>
      </section>
    );
  }
  return (
    <section className={`pofi-mini-meal is-${kind}`} aria-label={ui.desktop.miniMealLabel}>
      <Utensils size={14} aria-hidden="true" />
      <span className="pofi-mini-meal-text" title={text}>{text}</span>
    </section>
  );
});

export function MiniDashboardCard({
  panelRef,
  now,
  today,
  week,
  report,
  connected,
  stale,
  failure,
  refreshing = false,
  plansReady,
  plan,
  targetSeconds,
  zeroOpenDays,
  userLockedDays,
  planError,
  pinned,
  showMeal = false,
  mealLine = null,
  updateVersion = null,
  onOpenUpdate,
  onToggleMeal,
  onTogglePin,
  onRefresh,
  onRetryPlan,
  onOpenMain,
  onLiveChange,
}: {
  panelRef?: React.Ref<HTMLElement>;
  now: number;
  today: string;
  week: string;
  report: import("@/domain/report").Report | null;
  connected: boolean | null;
  stale: boolean;
  failure: unknown;
  refreshing?: boolean;
  plansReady: boolean;
  plan: WorkPlan;
  targetSeconds: number;
  zeroOpenDays: readonly number[];
  userLockedDays: readonly number[];
  planError: string;
  pinned: boolean;
  showMeal?: boolean;
  mealLine?: MiniMealLine | null;
  updateVersion?: string | null;
  onOpenUpdate?: () => void;
  onToggleMeal?: () => void;
  onTogglePin: () => void;
  onRefresh?: () => void;
  onRetryPlan?: () => void;
  onOpenMain: () => void;
  onLiveChange?: (live: boolean) => void;
}) {
  const prepared = useMemo(() => {
    if (!report || !plansReady || report.from !== week) return null;
    return prepareReport(report, plan, today, stale, targetSeconds, zeroOpenDays, userLockedDays);
  }, [report, stale, plansReady, plan, targetSeconds, zeroOpenDays, userLockedDays, week, today]);
  const presentation = useMemo(() => prepared?.(now) ?? null, [prepared, now]);
  const day = presentation?.days.find(value => value.date === today);
  const isLive = connected === true && needsSecondTick(day, now);
  useEffect(() => {
    onLiveChange?.(isLive);
  }, [onLiveChange, isLive]);
  const duration = day && (day.recordedSeconds !== null || day.liveSeconds !== null)
    ? day.source.total : null;
  const exitAt = day && day.source.exitGoalSeconds !== null
    ? targetExitAt(day.firstEntry, day.source.exitGoalSeconds) : null;
  const delta = duration !== null && day?.source.exitGoalSeconds !== null &&
    day?.source.exitGoalSeconds !== undefined ? day.source.total - day.source.exitGoalSeconds : null;
  const weekSummary = presentation ? summarizeWeek(presentation.days, today) : null;
  const progress = weekSummary ? percentage(weekSummary.totalSeconds, targetSeconds) : null;
  const noPlannedWork = day?.source.workingDay === false;
  const targetComplete = !noPlannedWork && !stale && day?.state !== "uncertain" && delta !== null && delta >= 0;
  const weekComplete = weekSummary && targetSeconds > 0 && weekSummary.totalSeconds >= targetSeconds;
  const catchUp = day?.source.catchUp;
  const catchUpAt = !noPlannedWork && !stale && day?.state !== "uncertain" &&
    day && catchUp && !catchUp.closed && catchUp.estimate === null &&
    catchUp.goalSeconds > (day.source.exitGoalSeconds ?? 0)
    ? targetExitAt(day.firstEntry, catchUp.goalSeconds)
    : null;
  const catchUpDate = catchUpAt === null ? today : dateKey(catchUpAt);

  return (
    <main className="pofi-mini" ref={panelRef}>
      <MiniHeader
        updateVersion={updateVersion}
        onOpenUpdate={onOpenUpdate}
        refreshing={refreshing}
        canRefresh={connected === true}
        onRefresh={onRefresh}
        showMeal={showMeal}
        onToggleMeal={onToggleMeal}
        pinned={pinned}
        onTogglePin={onTogglePin}
      />

      {planError || failure ? (
        <div className="pofi-mini-empty" role="alert">
          {planError || ui.desktop.miniLoadFailed}
          {planError && !plansReady && onRetryPlan && <button type="button" className="text-button"
            onClick={onRetryPlan}>{ui.desktopPlanRetry}</button>}
        </div>
      ) : connected === false ? (
        <div className="pofi-mini-empty"><strong>{ui.desktop.miniDisconnectedTitle}</strong><p>{ui.desktop.miniDisconnectedHelp}</p></div>
      ) : !presentation ? (
        <div className="pofi-mini-empty" role="status">
          {ui.desktop.miniLoading}
        </div>
      ) : (
        <>
          {noPlannedWork || targetComplete ? (
            <section className="pofi-mini-summary" aria-label={ui.todayWork}>
              <h1>{noPlannedWork ? <Coffee size={20} aria-hidden="true" /> : <CircleCheck size={20} aria-hidden="true" />}
                {noPlannedWork ? ui.desktop.miniNoPlannedWork : ui.desktop.miniTargetComplete}</h1>
              {duration !== null && <p>{ui.todayWork}: <strong>{durationText(duration)}</strong></p>}
            </section>
          ) : (
          <>
          <section className="pofi-mini-today" aria-label={ui.todayWork}>
            <span className="pofi-mini-label">{ui.todayWork}</span>
            <strong className="pofi-mini-duration">{duration === null ? "—" : durationText(duration)}</strong>
            <span className="pofi-mini-status">{day?.state === "uncertain" ? shortRecordIssueLabel(day) :
              day?.state === "ongoing" ? ui.mesaiOngoing :
              day?.state === "outside" ? ui.lastExitStatus :
              day?.state === "awaiting-entry" ? ui.awaitingEntry : ""}</span>
          </section>
          <div className="pofi-mini-grid">
            <div><span className="pofi-mini-label">{ui.targetExit}</span>
              <strong>{exitAt === null ? "—" : formatClock(exitAt)}</strong></div>
            <div><span className="pofi-mini-label">{delta === null ? ui.targetRemaining :
              delta > 0 ? ui.targetOver :
              delta === 0 ? ui.equalTargetLabel : ui.targetRemaining}</span>
              <strong>{delta === null ? "—" : durationText(Math.abs(delta))}</strong></div>
          </div>
          </>
          )}
          {catchUp && catchUpAt !== null && (
            <dl className="pofi-mini-catchup">
              <div className="pofi-mini-catchup-row pofi-mini-catchup-label">
                <dt>{ui.previousDaysDeficit}</dt>
                <dd><strong>{durationText(catchUp.deficitSeconds, false)}</strong></dd>
              </div>
              <div className="pofi-mini-catchup-row pofi-mini-catchup-goal">
                <dt>{catchUp.remainingSeconds > 0 ? ui.catchUpLimitExit : ui.catchUpExit}</dt>
                <dd>
                  <strong>
                    <time dateTime={new Date(catchUpAt).toISOString()}>
                      {formatClock(catchUpAt, catchUpAt % 60_000 !== 0)}
                    </time>
                    {catchUpDate !== today && <small> · {formatDateLabel(catchUpDate, today)}</small>}
                  </strong>
                </dd>
              </div>
            </dl>
          )}
          <section className="pofi-mini-week">
            <div className="pofi-mini-week-heading"><span>{ui.weeklyTotal}</span>
              <strong>{weekSummary ? durationText(weekSummary.totalSeconds, false) : "—"}
                <span> / {durationText(targetSeconds, false)}</span></strong></div>
            <div className="pofi-mini-track" role="progressbar" aria-label={ui.weeklyTotal}
              aria-valuenow={progress === null ? undefined : Math.min(100, progress)} aria-valuemin={0} aria-valuemax={100}>
              <span style={{ width: `${Math.min(100, Math.max(0, progress ?? 0))}%` }} />
            </div>
            {weekComplete ? <small className="pofi-mini-complete">{ui.desktop.miniWeekComplete}</small> : null}
          </section>
          {showMeal && mealLine && <MiniMealBar kind={mealLine.kind} text={mealLine.text} rows={mealLine.rows} />}
        </>
      )}
      <button type="button" className="pofi-mini-open primary" onClick={onOpenMain}>
        {ui.desktop.open} <ArrowUpRight size={15} aria-hidden="true" />
      </button>
    </main>
  );
}
