import { prepareReport, type Report } from "@/domain/report";
import {
  findNextUpcomingLeave,
  shouldShowUnionLeave,
  totalRemainingAfterPlannedDays,
  totalRemainingLeaveDays,
  type AnnualLeaveData,
} from "@/domain/rules/annual-leave";
import { dateKey, weekStart } from "@/domain/rules/calendar";
import { percentage } from "@/domain/rules/progress.js";
import { summarizeWeek } from "@/domain/rules/week";
import {
  resolveStoredPlan,
  resolveStoredTarget,
  resolveUserLockedDays,
  resolveZeroOpenDays,
  targetExitAt,
  type WorkPlans,
} from "@/domain/rules/work-plan";
import { formatDays, formatRelativeStart, formatShortDateRange } from "@/components/annual-leave/format";
import { shortRecordIssueLabel } from "@/components/attendance/labels";
import { durationText, formatClock, formatDateLabel } from "@/domain/time";
import { ui } from "../lib/ui-text.js";

export type TelegramCommand = "status" | "week" | "meal" | "leave" | "help";
export type TelegramReply = { title: string; body: string };
export type AnnualLeaveSnapshotResult =
  | { kind: "ok"; data: AnnualLeaveData }
  | { kind: "not-connected" }
  | { kind: "auth-failed" }
  | { kind: "source-error" }
  | { kind: "maintenance" }
  | { kind: "unavailable" };

export function parseTelegramCommand(text: string): TelegramCommand | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith("/")) return null;
  const token = trimmed.split(/\s+/, 1)[0] ?? "";
  const raw = (token.slice(1).split("@")[0] ?? "").toLocaleLowerCase("tr-TR").replace(/ı/g, "i");
  if (raw === "durum" || raw === "mesai") return "status";
  if (raw === "hafta") return "week";
  if (raw === "yemek" || raw === "menu" || raw === "menü") return "meal";
  if (raw === "izin" || raw === "yillik") return "leave";
  if (raw === "yardim" || raw === "help" || raw === "start") return "help";
  return null;
}

export function formatTelegramStatusReply(
  report: Report | null,
  plans: WorkPlans | null,
  now: number,
): TelegramReply {
  const today = dateKey(now);
  const week = weekStart(today);
  if (!report || !plans || report.from !== week || report.to < today) {
    return { title: ui.telegramCommandReplies.statusTitle, body: ui.telegramCommandReplies.noReport };
  }
  const targetSeconds = resolveStoredTarget(plans, week);
  const presentation = prepareReport(
    report,
    resolveStoredPlan(plans, week),
    today,
    false,
    targetSeconds,
    resolveZeroOpenDays(plans, week),
    resolveUserLockedDays(plans, week),
  )(now);
  const day = presentation.days.find((item) => item.date === today);
  if (!day) {
    return { title: ui.telegramCommandReplies.statusTitle, body: ui.telegramCommandReplies.noReport };
  }
  if (!day.source.workingDay) {
    const duration = day.recordedSeconds !== null || day.liveSeconds !== null ? durationText(day.source.total) : null;
    return {
      title: ui.telegramCommandReplies.statusTitle,
      body: duration ? `${ui.telegramCommandReplies.noPlannedWork}\n${ui.todayWork}: ${duration}` : ui.telegramCommandReplies.noPlannedWork,
    };
  }
  const hasWork = day.recordedSeconds !== null || day.liveSeconds !== null;
  const duration = hasWork ? durationText(day.source.total) : "—";
  const stateText = day.state === "ongoing"
    ? ui.mesaiOngoing
    : day.state === "outside"
      ? ui.lastExitStatus
      : day.state === "awaiting-entry"
        ? ui.awaitingEntry
        : shortRecordIssueLabel(day);
  const lines = [`${ui.todayWork}: ${duration} (${stateText})`];

  const exitAt = day.source.exitGoalSeconds !== null ? targetExitAt(day.firstEntry, day.source.exitGoalSeconds) : null;
  if (exitAt !== null && day.source.exitGoalSeconds !== null) {
    const delta = hasWork ? day.source.total - day.source.exitGoalSeconds : null;
    let deltaText = "";
    if (delta !== null && day.state !== "uncertain") {
      deltaText = delta > 0
        ? ` · ${durationText(delta)} ${ui.targetOver.toLocaleLowerCase("tr-TR")}`
        : delta === 0
          ? ` · ${ui.telegramCommandReplies.targetComplete}`
          : ` · ${durationText(Math.abs(delta))} kaldı`;
    }
    lines.push(`${ui.targetExit}: ${formatClock(exitAt)}${deltaText}`);
  }

  const catchUp = day.source.catchUp;
  if (day.state !== "uncertain" && catchUp && !catchUp.closed && catchUp.estimate === null &&
      catchUp.goalSeconds > (day.source.exitGoalSeconds ?? 0)) {
    const catchUpAt = targetExitAt(day.firstEntry, catchUp.goalSeconds);
    if (catchUpAt !== null) {
      const catchUpDate = dateKey(catchUpAt);
      const label = catchUp.remainingSeconds > 0 ? ui.catchUpLimitExit : ui.catchUpExit;
      const suffix = catchUpDate !== today ? ` (${formatDateLabel(catchUpDate, today)})` : "";
      lines.push(`${label}: ${formatClock(catchUpAt)}${suffix}`);
    }
  }

  return { title: ui.telegramCommandReplies.statusTitle, body: lines.join("\n") };
}

export function formatTelegramWeekReply(
  report: Report | null,
  plans: WorkPlans | null,
  now: number,
): TelegramReply {
  const today = dateKey(now);
  const week = weekStart(today);
  if (!report || !plans || report.from !== week || report.to < today) {
    return { title: ui.telegramCommandReplies.weekTitle, body: ui.telegramCommandReplies.noReport };
  }
  const targetSeconds = resolveStoredTarget(plans, week);
  const presentation = prepareReport(
    report,
    resolveStoredPlan(plans, week),
    today,
    false,
    targetSeconds,
    resolveZeroOpenDays(plans, week),
    resolveUserLockedDays(plans, week),
  )(now);
  const summary = summarizeWeek(presentation.days, today);
  const rawPct = targetSeconds > 0 ? percentage(summary.totalSeconds, targetSeconds) : null;
  const pct = rawPct !== null ? Math.min(100, rawPct) : null;
  const lines = [
    `${ui.weeklyTotal}: ${durationText(summary.totalSeconds, false)} / ${durationText(targetSeconds, false)}${pct !== null ? ` (%${pct})` : ""}`,
  ];
  if (targetSeconds > 0 && !presentation.blocked) {
    const diff = summary.totalSeconds - targetSeconds;
    lines.push(diff >= 0
      ? ui.desktop.miniWeekComplete
      : `${ui.targetRemaining}: ${durationText(Math.abs(diff), false)}`);
  }
  return { title: ui.telegramCommandReplies.weekTitle, body: lines.join("\n") };
}

export function formatTelegramMealReply(
  meal: { summary: string; detail: string } | null,
  unavailable = false,
): TelegramReply {
  if (unavailable) {
    return { title: ui.telegramCommandReplies.mealTitle, body: ui.telegramCommandReplies.mealUnavailable };
  }
  if (!meal || !meal.detail.trim()) {
    return { title: ui.telegramCommandReplies.mealTitle, body: ui.telegramCommandReplies.mealEmpty };
  }
  return { title: ui.telegramCommandReplies.mealTitle, body: meal.detail };
}

export function formatTelegramLeaveReply(
  result: AnnualLeaveSnapshotResult,
  now: number,
): TelegramReply {
  switch (result.kind) {
    case "not-connected":
      return { title: ui.telegramCommandReplies.leaveTitle, body: ui.telegramCommandReplies.leaveNotConnected };
    case "auth-failed":
      return { title: ui.telegramCommandReplies.leaveTitle, body: ui.telegramCommandReplies.leaveAuthFailed };
    case "source-error":
      return { title: ui.telegramCommandReplies.leaveTitle, body: ui.telegramCommandReplies.leaveSourceError };
    case "maintenance":
      return { title: ui.telegramCommandReplies.leaveTitle, body: ui.annualLeaveErrors.maintenance };
    case "unavailable":
      return { title: ui.telegramCommandReplies.leaveTitle, body: ui.telegramCommandReplies.leaveUnavailable };
    case "ok": {
      const { summary, records } = result.data;
      const lines: string[] = [];
      if (summary.balanceMissing) {
        lines.push(`${ui.annualLeave.balanceMissing}.`);
      } else if (shouldShowUnionLeave(summary)) {
        const total = ui.annualLeave.daysValue(formatDays(totalRemainingLeaveDays(summary)));
        const breakdown = ui.annualLeave.unionBreakdown(
          formatDays(summary.remainingDays),
          formatDays(summary.unionLeaveRemainingDays),
        );
        lines.push(`${ui.annualLeave.balanceHeading}: ${total} (${breakdown})`);
      } else {
        lines.push(`${ui.annualLeave.balanceHeading}: ${ui.annualLeave.daysValue(formatDays(summary.remainingDays))}`);
      }
      if (summary.pendingApprovalDays > 0) {
        lines.push(`${ui.annualLeave.pendingLabel}: ${ui.annualLeave.daysValue(formatDays(summary.pendingApprovalDays))}`);
      }
      if (
        !summary.balanceMissing &&
        summary.plannedDays !== null &&
        summary.plannedDays > 0 &&
        totalRemainingAfterPlannedDays(summary) !== totalRemainingLeaveDays(summary)
      ) {
        lines.push(ui.annualLeave.afterPlannedInline(formatDays(totalRemainingAfterPlannedDays(summary))));
      }
      const today = dateKey(now);
      const referenceYear = Number(today.slice(0, 4));
      const nextLeave = findNextUpcomingLeave(records, today);
      if (nextLeave) {
        const range = formatShortDateRange(nextLeave.startDate, nextLeave.endDate, referenceYear);
        const days = formatDays(nextLeave.days);
        const statusLabel = nextLeave.status === "approved" ? null : (nextLeave.statusLabel.trim() || null);
        const relative = formatRelativeStart(nextLeave.startDate, nextLeave.endDate, today) || null;
        lines.push(ui.telegramCommandReplies.leaveUpcoming(range, days, statusLabel, relative));
      } else {
        lines.push(ui.telegramCommandReplies.leaveNoUpcoming);
      }
      return { title: ui.telegramCommandReplies.leaveTitle, body: lines.join("\n") };
    }
  }
}

export function formatTelegramHelpReply(): TelegramReply {
  return {
    title: ui.telegramCommandReplies.helpTitle,
    body: ui.telegramCommandReplies.helpBody,
  };
}
