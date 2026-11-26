"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { usePdks } from "@/data/use-pdks";
import type { useWorkPlans } from "@/data/use-work-plans";
import { markPromptedMissingDates, readPromptedMissingDates } from "@/data/missing-leave-prompt";
import { prepareReport, type Report } from "@/domain/report";
import { addDays, dateKey, weekday, weekStart } from "@/domain/rules/calendar";
import { lockedDays, markLeaveDays, missingPastWorkdays, planProtectionMarkers, setDayLeaveMode } from "@/domain/rules/work-plan";
import { createDemoMealLoader } from "@/demo/meals";
import { Connection } from "../connection";
import AppShell from "../shell/app-shell.js";
import LoadingState from "../loading-state.js";
import RequestError from "../request-error.js";
import { InlineNotice } from "../inline-notice";
import { useAppearance } from "@/data/use-appearance";
import { DashboardHeader } from "./header";
import { ReportContent } from "./report-content";
import PofiCall from "../pofi-call.js";
import { ui } from "@/lib/ui-text.js";
import { PlanEditor } from "../plan-editor";
import { MissingLeaveModal } from "../missing-leave-modal";
import { PofiRoom } from "../pofi-room-content";
import { MealMenuModal } from "../meals/menu-modal";
import { useDesktopNotifications } from "@/data/use-desktop-notifications";
import type { NotificationSettingsSource } from "../notifications/settings";

type Source =
  | { kind: "pdks"; state: ReturnType<typeof usePdks> }
  | {
      kind: "demo";
      report: Report;
      refresh: () => void;
      firstWeek: string;
      capturedDate: string;
      notifications: NotificationSettingsSource;
    };
type DashboardDialog =
  | { kind: "plan"; initialDate?: string }
  | { kind: "missing-leave"; dates: string[] }
  | { kind: "room" | "meals" }
  | null;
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
  const [dialog, setDialog] = useState<DashboardDialog>(
    null,
  );
  const [contentActive, setContentActive] = useState(true);
  const sessionPrompted = useRef(new Map<string, Set<string>>());
  const lastPromptReset = useRef(promptReset);
  const promptScope = data.kind === "demo" ? "demo" : "live";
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
    if (!source || !workPlans.ready) return null;
    return prepareReport(source, workPlans.plan, today, stale, workPlans.targetSeconds, workPlans.zeroOpenDays, workPlans.userLockedDays);
  }, [source, workPlans.ready, workPlans.plan, workPlans.targetSeconds, workPlans.zeroOpenDays, workPlans.userLockedDays, today, stale]);
  const presentation = useMemo(() => {
    return prepared ? prepared(now) : null;
  }, [prepared, now]);
  const days = presentation?.days ?? [];
  const weekLockedDays = useMemo(() => lockedDays(days, week, today), [days, week, today]);
  const demoMealLoader = useMemo(
    () => (data.kind === "demo" ? createDemoMealLoader(navigationDate) : undefined),
    [data.kind, navigationDate],
  );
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

  function rememberSeenMissingDates(targetWeek: string, dates: readonly string[]) {
    if (!dates.length) return;
    const key = `${promptScope}:${targetWeek}`;
    const next = new Set(sessionPrompted.current.get(key) ?? []);
    for (const date of dates) next.add(date);
    sessionPrompted.current.set(key, next);
    markPromptedMissingDates(targetWeek, dates, promptScope);
  }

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
  function selectWeek(next: string) {
    if (
      next !== weekStart(next) ||
      next > weekStart(navigationDate) ||
      (firstWeek && next < firstWeek)
    )
      return;
    onWeekChange(next);
  }
  return (
    <>
      <AppShell
        connected={!!connected}
        busy={busy}
        appearance={appearance}
        notifications={data.kind === "demo" ? data.notifications : { ...notifications, mode: notifications.available ? "desktop" : "web" }}
        settingsOpen={dialog?.kind === "plan"}
        mealsOpen={dialog?.kind === "meals"}
        showMeals={connected === true}
        onContentActiveChange={setContentActive}
        onSection={(section: string) => {
          if (section === "meals") {
            setDialog({ kind: "meals" });
            return;
          }
          if (section === "settings") {
            setDialog({ kind: "plan" });
            return;
          }
          selectWeek(currentWeek);
        }}
        onDisconnect={pdks ? () => void pdks.disconnect() : undefined}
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
              onRefresh={() => void refresh()}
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
                  leaveDays={workPlans.leaveDays}
                  halfLeaveDays={workPlans.halfLeaveDays}
                  lockedDays={weekLockedDays}
                  userLockedDays={workPlans.userLockedDays}
                  planBusy={!workPlans.ready || workPlans.saving}
                  onOpenRoom={() => setDialog({ kind: "room" })}
                  onEditPlan={date => setDialog({ kind: "plan", initialDate: date })}
                  onToggleLeave={workPlans.ready && source.from === week ? (async (date, leave) => {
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
                        "work",
                        workPlans.defaultPlan,
                        workPlans.leaveDays,
                        workPlans.halfLeaveDays,
                        weekLockedDays,
                        workPlans.userLockedDays,
                      );
                    const saved = await workPlans.save(
                      next.plan,
                      planProtectionMarkers(days, week, today),
                      next.targetSeconds,
                      next.leaveDays,
                      next.halfLeaveDays,
                    );
                    if (saved && date < today) rememberSeenMissingDates(week, [date]);
                  }) : undefined}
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
          <PofiRoom
            today={today}
            notes={source?.pofiNotes}
            onClose={() => setDialog(null)}
          />
        )}
        {connected && dialog?.kind === "meals" && (
          <MealMenuModal
            today={navigationDate}
            onClose={() => setDialog(null)}
            onSessionExpired={pdks ? pdks.verifySessionAfterExpiry : async () => {}}
            loader={demoMealLoader}
          />
        )}
      </AppShell>
      <PofiCall />
    </>
  );
}
