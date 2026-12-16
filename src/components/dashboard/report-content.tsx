import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { needsSecondTick } from "@/data/clock";
import { useClock } from "@/data/use-clock";
import { dateKey } from "@/domain/rules/calendar";
import { DEFAULT_WORK_PLAN, type WorkPlan } from "@/domain/rules/work-plan";
import type { prepareReport } from "@/domain/report";
import type { PofiMomentRecord } from "@/domain/rules/pofi-moments";
import { ui } from "@/lib/ui-text.js";
import { ReportTable, type ReportTableHandle } from "../attendance/report-table";
import { WeekChart } from "../attendance/week-chart";
import { DashboardMetrics } from "./metrics";
import { PofiPanel } from "./pofi-panel";
import { WeekLeaveBanner } from "./week-leave-banner";

export function ReportContent({ prepared, initialNow, today, isCurrent, liveClock, week, owner, targetSeconds, defaultPlan = DEFAULT_WORK_PLAN, stale = false, leaveDays, halfLeaveDays = [], lockedDays, userLockedDays = [], planBusy = false, dismissedLeaveNoticeDays = null, specialNote = null, onClearLeaveConflicts, onDismissLeaveNotice, onOpenRoom, onOpenNotes, onEditPlan, onToggleLeave, onMomentDiscovered }: {
  prepared: ReturnType<typeof prepareReport>;
  initialNow: number;
  today: string;
  isCurrent: boolean;
  liveClock: boolean;
  week: string;
  owner: string;
  targetSeconds: number;
  defaultPlan?: WorkPlan;
  stale?: boolean;
  leaveDays: readonly number[];
  halfLeaveDays?: readonly number[];
  lockedDays?: readonly boolean[];
  userLockedDays?: readonly number[];
  planBusy?: boolean;
  dismissedLeaveNoticeDays?: readonly number[] | null;
  specialNote?: { date: string; theme?: string } | null;
  onClearLeaveConflicts?: (days: readonly number[]) => void | Promise<unknown>;
  onDismissLeaveNotice?: (days: readonly number[]) => void;
  onOpenRoom: () => void;
  onOpenNotes?: () => void;
  onEditPlan: (date: string) => void;
  onToggleLeave?: (date: string, leave: boolean) => void;
  onMomentDiscovered?: (moments: PofiMomentRecord[]) => void;
}) {
  const report = useRef<ReportTableHandle>(null);
  const [liveToday, setLiveToday] = useState(() => {
    if (!liveClock || !isCurrent) return false;
    const day = prepared(initialNow).days.find(item => item.date === today);
    return needsSecondTick(day, initialNow);
  });
  const clock = useClock(initialNow, !liveClock || !isCurrent ? false : liveToday ? "second" : "minute");
  // The outer date owner replaces the projector at midnight; never call yesterday's projector with today's clock.
  const now = dateKey(clock) === today ? clock : initialNow;
  const { days } = useMemo(() => prepared(now), [prepared, now]);
  const todayReport = days.find(day => day.date === today);
  const nextLiveToday = Boolean(liveClock && isCurrent && needsSecondTick(todayReport, now));
  useEffect(() => {
    setLiveToday(nextLiveToday);
  }, [nextLiveToday]);
  const minuteNow = Math.floor(now / 60_000) * 60_000;
  const selectDay = useCallback((date: string) => {
    if (date < today) report.current?.openDay(date);
    else onEditPlan(date);
  }, [today, onEditPlan]);
  const openTodayRecords = useCallback(() => {
    report.current?.openDay(today);
  }, [today]);
  return <section className="dashboard" aria-label={ui.personRecords(owner)}>
    <WeekLeaveBanner
      days={days}
      week={week}
      today={today}
      isCurrent={isCurrent}
      stale={stale}
      targetSeconds={targetSeconds}
      defaultPlan={defaultPlan}
      leaveDays={leaveDays}
      planBusy={planBusy}
      dismissedDays={dismissedLeaveNoticeDays}
      onClearConflicts={onClearLeaveConflicts}
      onOpenPlan={onEditPlan}
      onDismiss={onDismissLeaveNotice}
    />
    <DashboardMetrics targetSeconds={targetSeconds} days={days} today={today} isCurrent={isCurrent} week={week} leaveDays={leaveDays} halfLeaveDays={halfLeaveDays} onSelectDay={selectDay} onOpenRecords={openTodayRecords} />
    {isCurrent && <div className="middle-grid">
      <WeekChart days={days} today={today} start={week} current />
      {todayReport && <PofiPanel key={today} day={todayReport} now={minuteNow} specialNote={specialNote} onOpen={onOpenRoom} onOpenNotes={onOpenNotes} onMomentDiscovered={onMomentDiscovered} />}
    </div>}
    <ReportTable ref={report} days={days} today={today} compact={!isCurrent || !!todayReport} leaveDays={leaveDays} halfLeaveDays={halfLeaveDays} lockedDays={lockedDays} userLockedDays={userLockedDays} planBusy={planBusy} onToggleLeave={onToggleLeave} />
  </section>;
}
