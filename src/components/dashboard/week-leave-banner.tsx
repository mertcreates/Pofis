"use client";

import { memo, useEffect, useRef, useState } from "react";
import { CalendarDays, X } from "lucide-react";
import type { DayReport } from "@/domain/attendance";
import { addDays } from "@/domain/rules/calendar";
import {
  findLeavePassageConflicts,
  personalWeekLeaveDays,
  type WorkPlan,
} from "@/domain/rules/work-plan";
import { durationText, formatDateLabel } from "@/domain/time";
import { ui } from "@/lib/ui-text.js";
import { InlineNotice } from "../inline-notice";
import "./week-leave-banner.css";

function sameNumberList(left: readonly number[] | null | undefined, right: readonly number[]): boolean {
  return Boolean(
    left && left.length === right.length && left.every((value, index) => value === right[index]),
  );
}

type WeekLeaveBannerProps = {
  days: readonly DayReport[];
  week: string;
  today: string;
  isCurrent: boolean;
  stale?: boolean;
  targetSeconds: number;
  defaultPlan: WorkPlan;
  leaveDays: readonly number[];
  planBusy?: boolean;
  dismissedDays?: readonly number[] | null;
  onClearConflicts?: (days: readonly number[]) => void | Promise<unknown>;
  onOpenPlan?: (date: string) => void;
  onDismiss?: (days: readonly number[]) => void;
};

function sameConflictDays(left: readonly DayReport[], right: readonly DayReport[]): boolean {
  if (left === right) return true;
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i++) {
    const a = left[i];
    const b = right[i];
    if (
      a.date !== b.date ||
      Boolean(a.records.length) !== Boolean(b.records.length) ||
      (a.recordedSeconds !== null) !== (b.recordedSeconds !== null)
    ) {
      return false;
    }
  }
  return true;
}

function areWeekLeaveBannerPropsEqual(prev: WeekLeaveBannerProps, next: WeekLeaveBannerProps): boolean {
  return (
    prev.week === next.week &&
    prev.today === next.today &&
    prev.isCurrent === next.isCurrent &&
    prev.stale === next.stale &&
    prev.targetSeconds === next.targetSeconds &&
    prev.defaultPlan === next.defaultPlan &&
    prev.leaveDays === next.leaveDays &&
    prev.planBusy === next.planBusy &&
    (prev.dismissedDays === next.dismissedDays ||
      Boolean(prev.dismissedDays && next.dismissedDays && sameNumberList(prev.dismissedDays, next.dismissedDays))) &&
    prev.onClearConflicts === next.onClearConflicts &&
    prev.onOpenPlan === next.onOpenPlan &&
    prev.onDismiss === next.onDismiss &&
    sameConflictDays(prev.days, next.days)
  );
}

export const WeekLeaveBanner = memo(function WeekLeaveBanner({
  days,
  week,
  today,
  isCurrent,
  stale = false,
  targetSeconds,
  defaultPlan,
  leaveDays,
  planBusy = false,
  dismissedDays = null,
  onClearConflicts,
  onOpenPlan,
  onDismiss,
}: WeekLeaveBannerProps) {
  const [clearing, setClearing] = useState(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  if (!isCurrent) return null;

  const personalLeaves = personalWeekLeaveDays(defaultPlan, week, leaveDays);
  if (personalLeaves.length === 0) return null;

  const conflicts = findLeavePassageConflicts(days, week, leaveDays, defaultPlan);
  const targetText = durationText(targetSeconds, false);
  const busy = planBusy || clearing;

  async function handleClearConflicts(conflictDays: readonly number[]) {
    if (!onClearConflicts || busy || conflictDays.length === 0) return;
    setClearing(true);
    try {
      await onClearConflicts(conflictDays);
    } finally {
      if (mountedRef.current) setClearing(false);
    }
  }

  if (conflicts.length > 0) {
    const daysText =
      conflicts.length === 1
        ? `${ui.weekdays[conflicts[0].day].long} (${formatDateLabel(conflicts[0].date, today)})`
        : conflicts.map((conflict) => ui.weekdays[conflict.day].long).join(", ");

    return (
      <div className="week-leave-banner week-leave-banner--conflict">
        <InlineNotice tone="warning">
          <div className="week-leave-conflict-body">
            <span className="week-leave-conflict-text">
              {ui.weekLeaveBanner.conflictMessage(daysText, targetText)}
            </span>
            {(onClearConflicts || onOpenPlan) && (
              <span className="week-leave-conflict-actions">
                {onClearConflicts && (
                  <button
                    type="button"
                    className="week-leave-conflict-btn"
                    disabled={busy}
                    onClick={() => {
                      void handleClearConflicts(conflicts.map((conflict) => conflict.day));
                    }}
                  >
                    {busy
                      ? ui.weekLeaveBanner.conflictRemoving
                      : ui.weekLeaveBanner.conflictRemove}
                  </button>
                )}
                {onOpenPlan && (
                  <button
                    type="button"
                    className="week-leave-plan-link"
                    onClick={() => onOpenPlan(conflicts[0].date)}
                  >
                    {ui.weekLeaveBanner.conflictOpenPlan}
                  </button>
                )}
              </span>
            )}
          </div>
        </InlineNotice>
      </div>
    );
  }

  if (stale || sameNumberList(dismissedDays, personalLeaves)) {
    return null;
  }

  const soleToday = personalLeaves.length === 1 && addDays(week, personalLeaves[0]) === today;
  const daysText = personalLeaves.map((day) => ui.weekdays[day].long).join(", ");
  const firstLeaveDate = addDays(week, personalLeaves[0]);
  const reminderText = soleToday
    ? ui.weekLeaveBanner.reminderToday(targetText)
    : ui.weekLeaveBanner.reminderWeek(daysText, targetText);

  return (
    <div className="week-leave-banner week-leave-reminder" role="status">
      <span className="week-leave-reminder-main">
        <CalendarDays size={15} aria-hidden="true" />
        <span>{reminderText}</span>
      </span>
      {(onOpenPlan || onDismiss) && (
        <span className="week-leave-reminder-actions">
          {onOpenPlan && (
            <button
              type="button"
              className="week-leave-plan-link"
              onClick={() => onOpenPlan(firstLeaveDate)}
            >
              {ui.weekLeaveBanner.reminderOpenPlan}
            </button>
          )}
          {onDismiss && (
            <button
              type="button"
              className="week-leave-reminder-dismiss"
              aria-label={ui.close}
              title={ui.close}
              onClick={() => onDismiss(personalLeaves)}
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </span>
      )}
    </div>
  );
}, areWeekLeaveBannerPropsEqual);
