"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { usePdks } from "@/data/use-pdks";
import type { useWorkPlans } from "@/data/use-work-plans";
import type { PlanScope } from "@/data/work-plans";
import { markPromptedMissingDates, readPromptedMissingDates } from "@/data/missing-leave-prompt";
import { dismissWeekLeaveNotice, readDismissedWeekLeaveDays } from "@/data/week-leave-notice";
import { readPofiMoments, writePofiMoments } from "@/data/pofi-moments";
import { readMealCity, subscribeMealCity, writeMealCity } from "@/data/meal-city";
import { readAnalyticsUserId } from "@/lib/analytics-identity";
import { DEFAULT_MEAL_CITY, type MealCityId } from "@/lib/meals/cities";
import { prepareReport, type Report } from "@/domain/report";
import { addDays, dateKey, weekDates, weekday, weekStart } from "@/domain/rules/calendar";
import type { AnnualLeaveDemoLoader } from "@/data/use-annual-leave";
import { discoverMomentsFromPassages, mergePofiMoments, type PofiMomentRecord } from "@/domain/rules/pofi-moments";
import type { LeavePlanDateMode } from "@/domain/rules/annual-leave";
import { lockedDays, markLeaveDays, missingPastWorkdays, planProtectionMarkers, resolveStoredTarget, setDayLeaveMode, weekBaselineLeaves } from "@/domain/rules/work-plan";
import type { createDemoMealLoader } from "@/demo/meals";
import type { createDemoCampaignLoader } from "@/demo/campaigns";
import type { createDemoRhythmLoader } from "@/demo/rhythm";
import { clearOfficeRhythmCache } from "@/data/use-office-rhythm";
import { Connection } from "../connection";
import AppShell from "../shell/app-shell.js";
import LoadingState from "../loading-state.js";
import RequestError from "../request-error.js";
import { InlineNotice } from "../inline-notice";
import { useAppearance } from "@/data/use-appearance";
import { usePublicHolidaysSync, usePublicHolidaysVersion } from "@/data/use-public-holidays";
import { DashboardHeader } from "./header";
import { ReportContent } from "./report-content";
import PofiCall from "../pofi-call.js";
import { ui } from "@/lib/ui-text.js";
import { PlanEditor } from "../plan-editor";
import { MissingLeaveModal } from "../missing-leave-modal";
import Room from "../pofi/room.js";
import Notebook from "../pofi/notebook.js";
import { PofiMoments } from "../pofi/moments";
import { PofiRhythm } from "../pofi/rhythm";
import { pofiWork } from "@/lib/pofi-work";
import { MealMenuModal } from "../meals/menu-modal";
import { useDesktopNotifications } from "@/data/use-desktop-notifications";
import type { NotificationSettingsSource } from "../notifications/settings";

type Source =
  | { kind: "pdks"; state: ReturnType<typeof usePdks> }
  | {
      kind: "demo";
      report: Report;
      reports?: readonly Report[];
      mealLoader?: ReturnType<typeof createDemoMealLoader>;
      campaignLoader?: ReturnType<typeof createDemoCampaignLoader>;
      annualLeaveLoader?: AnnualLeaveDemoLoader;
      rhythmLoader?: ReturnType<typeof createDemoRhythmLoader>;
      refresh: () => void;
      firstWeek: string;
      capturedDate: string;
      notifications: NotificationSettingsSource;
    };
type DashboardDialog =
  | { kind: "plan"; initialDate?: string }
  | { kind: "missing-leave"; dates: string[] }
  | { kind: "room"; initialSection?: string }
  | { kind: "meals" }
  | null;
const noopSessionExpired = async () => {};
function samePofiMoments(
  left: readonly PofiMomentRecord[],
  right: readonly PofiMomentRecord[],
): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) {
    const a = left[i];
    const b = right[i];
    if (
      a.id !== b.id ||
      a.date !== b.date ||
      a.detail !== b.detail ||
      a.sortValue !== b.sortValue ||
      a.occurrences.length !== b.occurrences.length
    ) {
      return false;
    }
    for (let j = 0; j < a.occurrences.length; j++) {
      if (a.occurrences[j] !== b.occurrences[j]) return false;
    }
  }
  return true;
}
export function DashboardView({
  now,
  week,
  onWeekChange,
  data,
  workPlans,
  promptReset = 0,
  hideReport = false,
  children,
}: {
  now: number;
  week: string;
  onWeekChange: (week: string) => void;
  data: Source;
  workPlans: ReturnType<typeof useWorkPlans>;
  promptReset?: number;
  hideReport?: boolean;
  children?: ReactNode;
}) {
  const appearance = useAppearance();
  usePublicHolidaysSync(data.kind === "pdks");
  const holidayVersion = usePublicHolidaysVersion();
  const [dialog, setDialog] = useState<DashboardDialog>(
    null,
  );
  const [contentActive, setContentActive] = useState(true);
  const sessionPrompted = useRef(new Map<string, Set<string>>());
  const lastPromptReset = useRef(promptReset);
  const promptScope: PlanScope = data.kind === "demo" ? "demo" : "live";
  const today = dateKey(now);
  const currentWeek = weekStart(today);
  const navigationDate = data.kind === "demo" ? data.capturedDate : today;
  const liveClock = data.kind === "pdks";
  const isCurrent = week === currentWeek;
  const pdks = data.kind === "pdks" ? data.state : null;
  const connected = pdks ? pdks.connected : true;
  const busy = !!pdks?.busy;
  const stale = pdks?.stale ?? false;
  const refresh = data.kind === "pdks" ? data.state.refresh : data.refresh;
  const source = data.kind === "pdks" ? data.state.report : data.report;
  const notifications = useDesktopNotifications(data.kind === "pdks", connected,
    pdks?.busy === "connect" || pdks?.busy === "disconnect", workPlans.serialized, workPlans.session);
  const firstWeek = data.kind === "demo" ? data.firstWeek : undefined;
  const prepared = useMemo(() => {
    void holidayVersion;
    if (!source || !workPlans.ready) return null;
    return prepareReport(source, workPlans.plan, today, stale, workPlans.targetSeconds, workPlans.zeroOpenDays, workPlans.userLockedDays);
  }, [source, workPlans.ready, workPlans.plan, workPlans.targetSeconds, workPlans.zeroOpenDays, workPlans.userLockedDays, today, stale, holidayVersion]);
  const presentation = useMemo(() => {
    return prepared ? prepared(now) : null;
  }, [prepared, now]);
  const days = presentation?.days ?? [];
  const daysRef = useRef(days);
  useEffect(() => {
    daysRef.current = days;
  }, [days]);
  const weekLockedMask = days.reduce(
    (mask, day) => (weekStart(day.date) === week && day.date < today && (day.records?.length || day.recordedSeconds !== null)
      ? mask | (1 << weekday(day.date))
      : mask),
    0,
  );
  const weekLockedDays = useMemo(
    () => Array.from({ length: 7 }, (_, index) => Boolean(weekLockedMask & (1 << index))),
    [weekLockedMask],
  );
  const demoMealLoader = data.kind === "demo" ? data.mealLoader : undefined;
  const demoCampaignLoader = data.kind === "demo" ? data.campaignLoader : undefined;
  const demoAnnualLeaveLoader = data.kind === "demo" ? data.annualLeaveLoader : undefined;
  const demoRhythmLoader = data.kind === "demo" ? data.rhythmLoader : undefined;
  const currentWeekGuardRef = useRef<{
    week: string;
    completed: (number | null)[];
    locked: boolean[];
    lockedDates: Set<string>;
  } | null>(null);
  if (!connected) {
    currentWeekGuardRef.current = null;
  } else if (source && source.from === currentWeek && prepared) {
    const currentLocked = lockedDays(days, currentWeek, today);
    const currentCompleted = planProtectionMarkers(days, currentWeek, today);
    const dates = weekDates(currentWeek);
    const lockedDateSet = new Set<string>();
    for (let idx = 0; idx < 7; idx++) {
      if (currentLocked[idx] && dates[idx]) lockedDateSet.add(dates[idx]);
    }
    currentWeekGuardRef.current = {
      week: currentWeek,
      completed: currentCompleted,
      locked: currentLocked,
      lockedDates: lockedDateSet,
    };
  }
  const activeCurrentWeekGuard =
    currentWeekGuardRef.current?.week === currentWeek ? currentWeekGuardRef.current : null;
  const momentScope = promptScope;
  const accountKey = data.kind === "pdks" && source ? readAnalyticsUserId(source) : null;
  const momentsStorageKey = `${momentScope}:${accountKey ?? ""}:${promptReset}`;
  const [moments, setMoments] = useState<PofiMomentRecord[]>([]);
  const momentsRef = useRef<PofiMomentRecord[]>([]);
  const loadedMomentsKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const loaded = readPofiMoments(momentScope, accountKey);
    loadedMomentsKeyRef.current = momentsStorageKey;
    momentsRef.current = loaded;
    setMoments(loaded);
  }, [momentScope, accountKey, promptReset, momentsStorageKey]);
  const handleMomentsDiscovered = useCallback((incoming: readonly PofiMomentRecord[]) => {
    if (incoming.length === 0) return;
    const stored = readPofiMoments(momentScope, accountKey);
    const seed = loadedMomentsKeyRef.current === momentsStorageKey
      ? mergePofiMoments(stored, momentsRef.current)
      : stored;
    const merged = mergePofiMoments(seed, incoming);
    if (loadedMomentsKeyRef.current === momentsStorageKey &&
        samePofiMoments(merged, momentsRef.current)) return;
    loadedMomentsKeyRef.current = momentsStorageKey;
    momentsRef.current = merged;
    writePofiMoments(merged, momentScope, accountKey);
    setMoments(merged);
  }, [momentScope, accountKey, momentsStorageKey]);
  const resolveWeekMomentsTarget = useMemo(
    () => (targetWeek: string) => resolveStoredTarget(workPlans.plans, targetWeek),
    [workPlans.plans],
  );
  useEffect(() => {
    if (connected !== true || !source || stale || !workPlans.ready) return;
    const discovered = discoverMomentsFromPassages(
      source.passages,
      source.from,
      source.to,
      today,
      resolveWeekMomentsTarget,
    );
    if (discovered.length > 0) handleMomentsDiscovered(discovered);
  }, [connected, source, stale, workPlans.ready, resolveWeekMomentsTarget, today, handleMomentsDiscovered]);
  const missingPastDates = useMemo(
    () => missingPastWorkdays(days, week, today, workPlans.leaveDays, workPlans.userLockedDays),
    [days, week, today, workPlans.leaveDays, workPlans.userLockedDays],
  );

  function readSeenMissingDates(targetWeek: string): Set<string> {
    const key = `${promptScope}:${targetWeek}`;
    const inMemory = sessionPrompted.current.get(key);
    const persisted = readPromptedMissingDates(targetWeek, promptScope);
    return new Set([...(inMemory ?? []), ...persisted]);
  }

  const rememberSeenMissingDates = useCallback((targetWeek: string, dates: readonly string[]) => {
    if (!dates.length) return;
    const key = `${promptScope}:${targetWeek}`;
    const next = new Set(sessionPrompted.current.get(key) ?? []);
    for (const date of dates) next.add(date);
    sessionPrompted.current.set(key, next);
    markPromptedMissingDates(targetWeek, dates, promptScope);
  }, [promptScope]);

  useEffect(() => {
    if (lastPromptReset.current === promptReset) return;
    lastPromptReset.current = promptReset;
    sessionPrompted.current.clear();
    setDialog(current => current?.kind === "missing-leave" ? null : current);
  }, [promptReset]);

  useEffect(() => {
    if (pdks?.busy === "connect" || pdks?.busy === "disconnect") setDialog(null);
    if (!connected) {
      setDialog(null);
      clearOfficeRhythmCache();
      onWeekChange(weekStart(today));
    }
  }, [connected, pdks?.busy, today, onWeekChange]);

  useEffect(() => {
    if (
      connected !== true ||
      !isCurrent ||
      !contentActive ||
      dialog !== null ||
      busy ||
      stale ||
      !source ||
      source.from !== week ||
      !prepared ||
      !workPlans.ready ||
      workPlans.saving ||
      workPlans.error ||
      missingPastDates.length === 0
    ) {
      return;
    }
    const seen = readSeenMissingDates(week);
    const unseen = missingPastDates.filter(date => !seen.has(date));
    if (unseen.length > 0) setDialog({ kind: "missing-leave", dates: unseen });
  }, [
    connected,
    isCurrent,
    contentActive,
    dialog,
    busy,
    stale,
    source,
    week,
    prepared,
    workPlans.ready,
    workPlans.saving,
    workPlans.error,
    missingPastDates,
    promptScope,
  ]);

  useEffect(() => {
    if (dialog?.kind !== "missing-leave") return;
    if (!isCurrent) {
      setDialog(null);
      return;
    }
    const remaining = dialog.dates.filter(date => missingPastDates.includes(date));
    if (remaining.length === 0) setDialog(null);
    else if (remaining.length !== dialog.dates.length) {
      setDialog({ kind: "missing-leave", dates: remaining });
    }
  }, [dialog, isCurrent, missingPastDates]);

  const previousToday = useRef(today);
  useEffect(() => {
    if (!liveClock) return;
    if (previousToday.current === today) return;
    const previousWeek = weekStart(previousToday.current);
    previousToday.current = today;
    if (week === previousWeek) {
      onWeekChange(currentWeek);
      if (week === currentWeek) void refresh();
    }
  }, [liveClock, today, currentWeek, week, refresh, onWeekChange]);
  const selectWeek = useCallback((next: string) => {
    if (
      next !== weekStart(next) ||
      next > weekStart(navigationDate) ||
      (firstWeek && next < firstWeek)
    )
      return;
    onWeekChange(next);
  }, [navigationDate, firstWeek, onWeekChange]);

  const pdksVerifySession = pdks?.verifySessionAfterExpiry;
  const pdksDisconnect = pdks?.disconnect;
  const onCampaignSessionExpired = pdksVerifySession ?? noopSessionExpired;
  const rawNotifications = useMemo(
    () => (data.kind === "demo"
      ? data.notifications
      : { ...notifications, mode: (notifications.available ? "desktop" : "web") as "desktop" | "web" }),
    [data, notifications],
  );
  const rawNotificationsRef = useRef(rawNotifications);
  rawNotificationsRef.current = rawNotifications;
  const [mealCity, setMealCity] = useState<MealCityId>(() => readMealCity(promptScope, accountKey));
  useEffect(() => {
    setMealCity(readMealCity(promptScope, accountKey));
    return subscribeMealCity(() => {
      setMealCity(readMealCity(promptScope, accountKey));
    });
  }, [promptScope, accountKey, promptReset]);
  const lastStatusCityRef = useRef<MealCityId | undefined>(undefined);
  const lastStatusScopeRef = useRef<string>("");
  const statusCity = rawNotifications.status?.preferences.mealCity;
  useEffect(() => {
    const scopeToken = `${promptScope}:${accountKey ?? ""}:${promptReset}`;
    if (lastStatusScopeRef.current !== scopeToken) {
      lastStatusScopeRef.current = scopeToken;
      lastStatusCityRef.current = undefined;
    }
    if (!statusCity) return;
    const prevCity = lastStatusCityRef.current;
    lastStatusCityRef.current = statusCity;
    if (prevCity === undefined) {
      const stored = readMealCity(promptScope, accountKey);
      if (stored === DEFAULT_MEAL_CITY && statusCity !== DEFAULT_MEAL_CITY) {
        writeMealCity(statusCity, promptScope, accountKey);
        setMealCity(statusCity);
      }
      return;
    }
    if (prevCity !== statusCity) {
      writeMealCity(statusCity, promptScope, accountKey);
      setMealCity(statusCity);
    }
  }, [statusCity, promptScope, accountKey, promptReset]);
  const shellNotifications = useMemo<NotificationSettingsSource>(() => {
    const baseActions = rawNotifications.actions;
    if (!baseActions) return rawNotifications;
    return {
      ...rawNotifications,
      actions: {
        ...baseActions,
        save: async (preferences) => {
          const saved = await baseActions.save(preferences);
          writeMealCity(saved.preferences.mealCity, promptScope, accountKey);
          setMealCity(saved.preferences.mealCity);
          return saved;
        },
      },
    };
  }, [rawNotifications, promptScope, accountKey]);
  const handleMealCityChange = useCallback((nextCity: MealCityId) => {
    writeMealCity(nextCity, promptScope, accountKey);
    setMealCity(nextCity);
    const active = rawNotificationsRef.current;
    if (active.actions && active.status && active.status.preferences.mealCity !== nextCity) {
      void active.actions.save({ ...active.status.preferences, mealCity: nextCity }).catch(() => {
        // Bildirim tercihi güncellenemese de menü şehir seçimi korunur.
      });
    }
  }, [promptScope, accountKey]);
  const campaigns = useMemo(
    () => (connected === true ? {
      onSessionExpired: onCampaignSessionExpired,
      loader: demoCampaignLoader,
      today: navigationDate,
      accountKey: data.kind === "demo" ? String(promptReset) : accountKey,
    } : null),
    [connected, onCampaignSessionExpired, demoCampaignLoader, navigationDate, data.kind, promptReset, accountKey],
  );
  const markAnnualLeaveDates = workPlans.markAnnualLeaveDates;
  const removeAnnualLeaveDates = workPlans.removeAnnualLeaveDates;
  const noticeAccountKey = data.kind === "demo" ? String(promptReset) : accountKey;
  const [dismissedWeekLeaveDays, setDismissedWeekLeaveDays] = useState<number[] | null>(null);
  useEffect(() => {
    setDismissedWeekLeaveDays(
      readDismissedWeekLeaveDays(week, promptScope, noticeAccountKey),
    );
  }, [week, promptScope, noticeAccountKey, promptReset]);
  const annualLeave = useMemo(
    () => (connected === true ? {
      onSessionExpired: onCampaignSessionExpired,
      loader: demoAnnualLeaveLoader,
      today: navigationDate,
      scope: promptScope,
      accountKey: noticeAccountKey,
      plans: workPlans.plans,
      planSaving: workPlans.saving,
      planError: workPlans.error,
      lockedDates: activeCurrentWeekGuard?.lockedDates,
      onApplyLeaveDates: (dates: readonly string[], leaveMode?: LeavePlanDateMode) =>
        markAnnualLeaveDates(
          dates,
          activeCurrentWeekGuard
            ? {
                week: activeCurrentWeekGuard.week,
                completed: activeCurrentWeekGuard.completed,
                locked: activeCurrentWeekGuard.locked,
              }
            : undefined,
          leaveMode,
        ),
      onRemoveLeaveDates: (dates: readonly string[]) =>
        removeAnnualLeaveDates(
          dates,
          activeCurrentWeekGuard
            ? {
                week: activeCurrentWeekGuard.week,
                completed: activeCurrentWeekGuard.completed,
              }
            : undefined,
        ),
    } : null),
    [
      connected,
      onCampaignSessionExpired,
      demoAnnualLeaveLoader,
      navigationDate,
      promptScope,
      noticeAccountKey,
      workPlans.plans,
      workPlans.saving,
      workPlans.error,
      activeCurrentWeekGuard,
      markAnnualLeaveDates,
      removeAnnualLeaveDates,
    ],
  );
  const weekOfToday = currentWeek;
  const notesScopeKey = `${momentScope}:${accountKey ?? ""}:${promptReset}:${today}`;
  const [retainedNotes, setRetainedNotes] = useState<{
    scopeKey: string;
    notes: Report["pofiNotes"];
  } | null>(null);
  const sourceHasCurrentPeriodNotes = Boolean(
    source?.pofiNotes?.some((note) => note.date === today || weekStart(note.date) === weekOfToday),
  );
  useEffect(() => {
    if (!sourceHasCurrentPeriodNotes || !source?.pofiNotes) return;
    setRetainedNotes({ scopeKey: notesScopeKey, notes: source.pofiNotes });
  }, [sourceHasCurrentPeriodNotes, source?.pofiNotes, notesScopeKey]);
  const activePofiNotes = sourceHasCurrentPeriodNotes
    ? source?.pofiNotes
    : retainedNotes?.scopeKey === notesScopeKey
      ? retainedNotes.notes
      : source?.pofiNotes;
  const activeSpecialNote = useMemo(() => {
    if (!activePofiNotes?.length) return null;
    const todayMatch = activePofiNotes.find(
      (note) => note.date === today && note.id.startsWith("special:"),
    );
    if (todayMatch) return { date: todayMatch.date, theme: todayMatch.theme };
    const recentSpecial = activePofiNotes
      .filter((note) => note.date <= today && note.id.startsWith("special:"))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
      .at(-1);
    return recentSpecial ? { date: recentSpecial.date, theme: recentSpecial.theme } : null;
  }, [activePofiNotes, today]);
  const todaySpecialNote = activeSpecialNote?.date === today ? activeSpecialNote : null;
  const rhythmYears = useMemo(
    () => (data.kind === "demo" ? [Number(navigationDate.slice(0, 4))] : undefined),
    [data.kind, navigationDate],
  );
  const openRoom = useCallback(() => setDialog({ kind: "room" }), []);
  const openNotes = useCallback(() => setDialog({ kind: "room", initialSection: "notes" }), []);
  const openPlanForDate = useCallback((date: string) => setDialog({ kind: "plan", initialDate: date }), []);
  const closeDialog = useCallback(() => setDialog(null), []);
  const onRefreshReport = useCallback(() => void refresh(), [refresh]);
  const onDisconnect = useMemo(
    () => (pdksDisconnect ? () => void pdksDisconnect() : undefined),
    [pdksDisconnect],
  );
  const handleToggleLeave = useCallback(async (date: string, leave: boolean) => {
    const dayIndex = weekday(date);
    const next = leave
      ? markLeaveDays(
        workPlans.plan,
        workPlans.targetSeconds,
        [dayIndex],
        workPlans.defaultPlan,
        workPlans.leaveDays,
        weekLockedDays,
        workPlans.userLockedDays,
        workPlans.halfLeaveDays,
      )
      : setDayLeaveMode(
        workPlans.plan,
        workPlans.targetSeconds,
        dayIndex,
        weekBaselineLeaves(workPlans.defaultPlan, week).half.includes(dayIndex) ? "half" : "work",
        workPlans.defaultPlan,
        workPlans.leaveDays,
        workPlans.halfLeaveDays,
        weekLockedDays,
        workPlans.userLockedDays,
      );
    const saved = await workPlans.save(
      next.plan,
      planProtectionMarkers(daysRef.current, week, today),
      next.targetSeconds,
      next.leaveDays,
      next.halfLeaveDays,
    );
    if (saved && date < today) rememberSeenMissingDates(week, [date]);
  }, [
    workPlans.plan,
    workPlans.targetSeconds,
    workPlans.defaultPlan,
    workPlans.leaveDays,
    workPlans.halfLeaveDays,
    workPlans.userLockedDays,
    workPlans.save,
    week,
    today,
    weekLockedDays,
    rememberSeenMissingDates,
  ]);
  const clearConflictingLeaves = workPlans.clearConflictingLeaves;
  const handleClearLeaveConflicts = useCallback(
    (conflictDays: readonly number[]) =>
      clearConflictingLeaves(conflictDays, planProtectionMarkers(daysRef.current, week, today)),
    [clearConflictingLeaves, week, today],
  );
  const handleDismissLeaveNotice = useCallback(
    (dismissedDays: readonly number[]) => {
      setDismissedWeekLeaveDays(
        dismissWeekLeaveNotice(week, dismissedDays, promptScope, noticeAccountKey),
      );
    },
    [week, promptScope, noticeAccountKey],
  );
  const onSection = useCallback((section: string) => {
    if (section === "meals") {
      setDialog({ kind: "meals" });
      return;
    }
    if (section === "settings") {
      setDialog({ kind: "plan" });
      return;
    }
    selectWeek(currentWeek);
  }, [selectWeek, currentWeek]);

  return (
    <>
      <AppShell
        connected={!!connected}
        busy={busy}
        appearance={appearance}
        notifications={shellNotifications}
        campaigns={campaigns}
        annualLeave={annualLeave}
        settingsOpen={dialog?.kind === "plan"}
        mealsOpen={dialog?.kind === "meals"}
        showMeals={connected === true}
        onContentActiveChange={setContentActive}
        onSection={onSection}
        onDisconnect={onDisconnect}
      >
        {workPlans.error && ((dialog?.kind !== "plan" && dialog?.kind !== "missing-leave") || !workPlans.ready) && (
          <InlineNotice tone="warning">
            {workPlans.error}
            {!workPlans.ready && workPlans.retryRead && <button type="button" className="text-button"
              onClick={() => void workPlans.retryRead?.()}>{ui.desktopPlanRetry}</button>}
          </InlineNotice>
        )}
        {pdks?.rememberWarning && <InlineNotice tone="warning">{pdks.rememberWarning}</InlineNotice>}
        {pdks?.failure && connected === true && (
          <RequestError
            error={pdks.failure}
            variant={source ? "notice" : "page"}
            busy={busy}
            onRetry={pdks.retryFailure}
          />
        )}
        {connected === null ? (
          <div className="session-loading">
            <LoadingState label={ui.checkingSession} />
          </div>
        ) : pdks && !connected ? (
          <Connection
            busy={busy}
            error={pdks.failure}
            onRetry={pdks.retryFailure}
            onReturnToLogin={pdks.returnToLogin}
            onConnect={pdks.connect}
          />
        ) : (
          <>
            {children}
            {!hideReport && <>
            <DashboardHeader
              week={week}
              today={navigationDate}
              owner={source?.person.name}
              fetchedAt={source?.fetchedAt}
              busy={busy}
              firstWeek={firstWeek}
              onSelect={selectWeek}
              onRefresh={onRefreshReport}
            />
            <div className="report-area" aria-busy={busy}>
              {stale && (
                <InlineNotice>
                  {ui.staleReport}
                </InlineNotice>
              )}
              {source && prepared ? (
                <ReportContent
                  key={week}
                  prepared={prepared}
                  initialNow={now}
                  today={today}
                  isCurrent={isCurrent}
                  liveClock={liveClock}
                  week={week}
                  owner={source.person.name}
                  targetSeconds={workPlans.targetSeconds}
                  defaultPlan={workPlans.defaultPlan}
                  stale={stale}
                  leaveDays={workPlans.leaveDays}
                  halfLeaveDays={workPlans.halfLeaveDays}
                  lockedDays={weekLockedDays}
                  userLockedDays={workPlans.userLockedDays}
                  planBusy={!workPlans.ready || workPlans.saving}
                  dismissedLeaveNoticeDays={isCurrent ? dismissedWeekLeaveDays : null}
                  specialNote={todaySpecialNote}
                  onClearLeaveConflicts={workPlans.ready && source.from === week ? handleClearLeaveConflicts : undefined}
                  onDismissLeaveNotice={handleDismissLeaveNotice}
                  onOpenRoom={openRoom}
                  onOpenNotes={openNotes}
                  onEditPlan={openPlanForDate}
                  onMomentDiscovered={handleMomentsDiscovered}
                  onToggleLeave={workPlans.ready && source.from === week ? handleToggleLeave : undefined}
                />
              ) : !workPlans.ready && !workPlans.error ? (
                <LoadingState label={ui.loadingSelf} />
              ) : pdks?.failure || workPlans.error ? null : busy ? (
                <LoadingState label={ui.loadingSelf} />
              ) : (
                <div className="empty report-empty">
                  <h2>{ui.reportFailed}</h2>
                  <p>{ui.refreshInstruction}</p>
                </div>
              )}
            </div>
            </>}
          </>
        )}
        {connected && workPlans.ready && dialog?.kind === "plan" && (
          <PlanEditor
            key={week}
            week={week}
            today={today}
            initialDate={dialog.initialDate}
            plan={workPlans.plan}
            targetSeconds={workPlans.targetSeconds}
            days={days}
            defaultPlan={workPlans.defaultPlan}
            independentWeek={{ value: workPlans.independentWeek, onChange: workPlans.setIndependentWeek }}
            leaveDays={workPlans.leaveDays}
            halfLeaveDays={workPlans.halfLeaveDays}
            zeroOpenDays={workPlans.zeroOpenDays}
            userLockedDays={workPlans.userLockedDays}
            onSetLockedDays={workPlans.setLockedDays}
            times={workPlans.times}
            onSetTime={workPlans.setTime}
            special={workPlans.special}
            ready={!workPlans.saving && source?.from === week}
            error={workPlans.error}
            onSave={async (plan, targetSeconds, leaveDays, halfLeaveDays) => {
              const nextLeaves = leaveDays ?? workPlans.leaveDays;
              const removedPastLeaves = workPlans.leaveDays
                .filter(day => !nextLeaves.includes(day))
                .map(day => addDays(week, day))
                .filter(date => date < today);
              const saved = await workPlans.save(plan, planProtectionMarkers(days, week, today), targetSeconds, leaveDays, halfLeaveDays);
              if (saved && removedPastLeaves.length) rememberSeenMissingDates(week, removedPastLeaves);
              return saved;
            }}
            onApplySchedule={async next => {
              const removedPastLeaves = workPlans.leaveDays
                .filter(day => !next.leaveDays.includes(day))
                .map(day => addDays(week, day))
                .filter(date => date < today);
              const saved = await workPlans.applySchedule({
                ...next,
                completed: planProtectionMarkers(days, week, today),
              });
              if (saved && removedPastLeaves.length) rememberSeenMissingDates(week, removedPastLeaves);
              return saved;
            }}
            onSaveDefault={plan => workPlans.saveDefault(plan, planProtectionMarkers(days, week, today))}
            onReset={async () => {
              const locked = lockedDays(days, week, today);
              const clearedPastLeaves = workPlans.leaveDays
                .filter(day => !locked[day])
                .map(day => addDays(week, day))
                .filter(date => date < today);
              const resetOk = await workPlans.reset(planProtectionMarkers(days, week, today));
              if (resetOk && clearedPastLeaves.length) rememberSeenMissingDates(week, clearedPastLeaves);
              return resetOk;
            }}
            onClose={() => setDialog(null)}
          />
        )}
        {connected && workPlans.ready && !hideReport && dialog?.kind === "missing-leave" && (
          <MissingLeaveModal
            key={`${week}:${dialog.dates.join(",")}`}
            dates={dialog.dates}
            today={today}
            plan={workPlans.plan}
            defaultPlan={workPlans.defaultPlan}
            targetSeconds={workPlans.targetSeconds}
            leaveDays={workPlans.leaveDays}
            halfLeaveDays={workPlans.halfLeaveDays}
            locked={lockedDays(days, week, today)}
            userLockedDays={workPlans.userLockedDays}
            saving={workPlans.saving}
            error={workPlans.error}
            onConfirm={async selectedWeekdays => {
              const shownDates = dialog.dates;
              const next = markLeaveDays(
                workPlans.plan,
                workPlans.targetSeconds,
                selectedWeekdays,
                workPlans.defaultPlan,
                workPlans.leaveDays,
                lockedDays(days, week, today),
                workPlans.userLockedDays,
                workPlans.halfLeaveDays,
              );
              const saved = await workPlans.save(
                next.plan,
                planProtectionMarkers(days, week, today),
                next.targetSeconds,
                next.leaveDays,
                next.halfLeaveDays,
              );
              if (saved) {
                rememberSeenMissingDates(week, shownDates);
                setDialog(null);
              }
              return saved;
            }}
            onDismiss={() => {
              rememberSeenMissingDates(week, dialog.dates);
              setDialog(null);
            }}
          />
        )}
        {connected && dialog?.kind === "room" && (
          <Room
            key={dialog.initialSection ?? "home"}
            onClose={() => setDialog(null)}
            work={pofiWork.forDate(today)}
            today={today}
            initialSection={dialog.initialSection ?? null}
            specialNote={activeSpecialNote}
            momentsCount={moments.length}
            renderMoments={(openRhythm: () => void) => (
              <PofiMoments
                moments={moments}
                today={today}
                onOpenRhythm={openRhythm}
              />
            )}
            rhythmContent={
              <PofiRhythm
                today={navigationDate}
                cacheKey={momentScope === "demo" ? "demo" : (accountKey ?? "default")}
                weeklyTargetSeconds={resolveWeekMomentsTarget}
                availableYears={rhythmYears}
                onSessionExpired={pdks ? pdks.verifySessionAfterExpiry : noopSessionExpired}
                loader={demoRhythmLoader}
                onMomentsDiscovered={workPlans.ready ? handleMomentsDiscovered : undefined}
              />
            }
          >
            <Notebook key={`${today}:${activeSpecialNote?.date ?? ""}`} today={today} notes={activePofiNotes} initialDate={activeSpecialNote?.date ?? null} />
          </Room>
        )}
        {connected && dialog?.kind === "meals" && (
          <MealMenuModal
            today={today}
            city={mealCity}
            onCityChange={handleMealCityChange}
            onClose={closeDialog}
            onSessionExpired={onCampaignSessionExpired}
            loader={demoMealLoader}
          />
        )}
      </AppShell>
      <PofiCall />
    </>
  );
}
