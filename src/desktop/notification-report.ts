import { prepareReport, type Report } from "@/domain/report";
import { dateKey, weekStart } from "@/domain/rules/calendar";
import { passageDay } from "@/domain/rules/passages.js";
import { summarizeWeek } from "@/domain/rules/week";
import { PLAN_LIMITS, resolveStoredPlan, resolveStoredTarget, resolveZeroOpenDays, resolveUserLockedDays,
  targetExitAt, type WorkPlans } from "@/domain/rules/work-plan";
import type { NotificationGoal } from "@/domain/rules/notifications";

export type DesktopProgressSnapshot = {
  date: string;
  snapshotAt: number;
  running: boolean;
  dailySeconds: number | null;
  dailyGoalSeconds: number | null;
  weeklySeconds: number | null;
  weeklyTargetSeconds: number | null;
};

type PreparedReportFn = ReturnType<typeof prepareReport>;
type PreparedReportPresentation = ReturnType<PreparedReportFn>;

function prepareNotificationPresentation(
  report: Report | null,
  plans: WorkPlans | null,
  today: string,
): { targetSeconds: number; evaluator: PreparedReportFn } | null {
  const week = weekStart(today);
  if (!report || !plans || report.from !== week || report.to < today) return null;
  const targetSeconds = resolveStoredTarget(plans, week);
  const evaluator = prepareReport(
    report,
    resolveStoredPlan(plans, week),
    today,
    false,
    targetSeconds,
    resolveZeroOpenDays(plans, week),
    resolveUserLockedDays(plans, week),
  );
  return { targetSeconds, evaluator };
}

export function projectDesktopProgress(
  presentation: PreparedReportPresentation,
  targetSeconds: number,
  today: string,
  now: number,
): DesktopProgressSnapshot {
  const day = presentation.days.find(item => item.date === today);
  const dailyGoalSeconds = day?.source.workingDay ? day.source.exitGoalSeconds : null;
  const dailySeconds = day && day.state !== "uncertain" && (day.recordedSeconds !== null || day.liveSeconds !== null)
    ? day.source.total
    : null;
  const running = Boolean(day?.state === "ongoing" && day.firstEntry !== null && !presentation.blocked);
  const weekSummary = summarizeWeek(presentation.days, today);
  return {
    date: today,
    snapshotAt: now,
    running,
    dailySeconds,
    dailyGoalSeconds,
    weeklySeconds: presentation.blocked ? null : weekSummary.totalSeconds,
    weeklyTargetSeconds: targetSeconds > 0 ? targetSeconds : null,
  };
}

export function projectNotificationGoal(
  report: Report,
  presentation: PreparedReportPresentation,
  targetSeconds: number,
  today: string,
): NotificationGoal | null {
  if (!passageDay(report.passages, today, today).hasReliableOpenEntry) return null;
  // Freshness changes the dashboard's live estimate. Notifications intentionally retain the last known open entry.
  const day = presentation.days.find(item => item.date === today);
  if (!day?.source.workingDay) return null;
  const at = targetExitAt(day.firstEntry, day.source.exitGoalSeconds);
  if (at === null) return null;
  const catchUp = day.source.catchUp;
  const rawCatchUpAt = catchUp && !catchUp.closed &&
    catchUp.remainingSeconds === 0 && catchUp.goalSeconds > (day.source.exitGoalSeconds ?? 0)
    ? targetExitAt(day.firstEntry, catchUp.goalSeconds)
    : null;
  const catchUpAt = rawCatchUpAt !== null && dateKey(rawCatchUpAt) === today ? rawCatchUpAt : null;

  const priorDays = presentation.days.filter(item => item.date < today);
  let weeklyAt: number | null = null;
  if (targetSeconds > 0 && !presentation.blocked && day.state !== "uncertain" &&
      !priorDays.some(item => item.state === "uncertain")) {
    const priorSeconds = priorDays.reduce((sum, item) => sum + (item.recordedSeconds ?? 0), 0);
    const neededTodaySeconds = targetSeconds - priorSeconds;
    if (neededTodaySeconds > 0 &&
        neededTodaySeconds <= PLAN_LIMITS.maxDailyMinutes * 60 &&
        (day.recordedSeconds === null || day.recordedSeconds < neededTodaySeconds)) {
      const rawWeeklyAt = targetExitAt(day.firstEntry, neededTodaySeconds);
      if (rawWeeklyAt !== null && dateKey(rawWeeklyAt) === today) weeklyAt = rawWeeklyAt;
    }
  }

  return {
    date: today,
    at,
    ...(day.firstEntry !== null ? { firstEntry: day.firstEntry } : {}),
    ...(catchUpAt !== null ? { catchUpAt } : {}),
    ...(weeklyAt !== null ? { weeklyAt, weeklyTargetSeconds: targetSeconds } : {}),
  };
}

export function createNotificationReportEvaluator() {
  let cachedReport: Report | null = null;
  let cachedPlans: WorkPlans | null = null;
  let cachedToday = "";
  let cachedPrepared: { targetSeconds: number; evaluator: PreparedReportFn } | null = null;
  let cachedNow = Number.NaN;
  let cachedPresentation: PreparedReportPresentation | null = null;

  function resolve(report: Report | null, plans: WorkPlans | null, now: number) {
    const today = dateKey(now);
    if (report !== cachedReport || plans !== cachedPlans || today !== cachedToday) {
      cachedReport = report;
      cachedPlans = plans;
      cachedToday = today;
      cachedPrepared = prepareNotificationPresentation(report, plans, today);
      cachedNow = Number.NaN;
      cachedPresentation = null;
    }
    if (!cachedPrepared) return null;
    if (now !== cachedNow || !cachedPresentation) {
      cachedNow = now;
      cachedPresentation = cachedPrepared.evaluator(now);
    }
    return { today, targetSeconds: cachedPrepared.targetSeconds, presentation: cachedPresentation };
  }

  return {
    progress(report: Report | null, plans: WorkPlans | null, now: number): DesktopProgressSnapshot | null {
      const resolved = resolve(report, plans, now);
      return resolved ? projectDesktopProgress(resolved.presentation, resolved.targetSeconds, resolved.today, now) : null;
    },
    goal(report: Report | null, plans: WorkPlans | null, now: number): NotificationGoal | null {
      const resolved = resolve(report, plans, now);
      if (!resolved || !report) return null;
      return projectNotificationGoal(report, resolved.presentation, resolved.targetSeconds, resolved.today);
    },
    evaluate(report: Report | null, plans: WorkPlans | null, now: number): {
      goal: NotificationGoal | null;
      progress: DesktopProgressSnapshot | null;
    } {
      const resolved = resolve(report, plans, now);
      if (!resolved || !report) return { goal: null, progress: null };
      return {
        goal: projectNotificationGoal(report, resolved.presentation, resolved.targetSeconds, resolved.today),
        progress: projectDesktopProgress(resolved.presentation, resolved.targetSeconds, resolved.today, now),
      };
    },
  };
}

export function desktopProgress(report: Report | null, plans: WorkPlans | null, now: number): DesktopProgressSnapshot | null {
  const today = dateKey(now);
  const prepared = prepareNotificationPresentation(report, plans, today);
  if (!prepared) return null;
  return projectDesktopProgress(prepared.evaluator(now), prepared.targetSeconds, today, now);
}

export function notificationGoal(report: Report | null, plans: WorkPlans | null, now: number): NotificationGoal | null {
  const today = dateKey(now);
  if (!report || !passageDay(report.passages, today, today).hasReliableOpenEntry) return null;
  const prepared = prepareNotificationPresentation(report, plans, today);
  if (!prepared) return null;
  return projectNotificationGoal(report, prepared.evaluator(now), prepared.targetSeconds, today);
}
