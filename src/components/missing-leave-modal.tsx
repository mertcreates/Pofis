"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { weekday } from "@/domain/rules/calendar";
import { markLeaveDays, type WorkPlan } from "@/domain/rules/work-plan";
import { durationText, formatDateLabel } from "@/domain/time";
import { ui } from "@/lib/ui-text.js";
import Modal from "./modal.js";
import { InlineNotice } from "./inline-notice";
import "./missing-leave-modal.css";

const copy = ui.missingLeavePrompt;

export function MissingLeaveModal({
  dates,
  today,
  plan,
  defaultPlan,
  targetSeconds,
  leaveDays,
  halfLeaveDays = [],
  locked,
  userLockedDays,
  saving,
  error,
  onConfirm,
  onDismiss,
}: {
  dates: readonly string[];
  today: string;
  plan: WorkPlan;
  defaultPlan: WorkPlan;
  targetSeconds: number;
  leaveDays: readonly number[];
  halfLeaveDays?: readonly number[];
  locked: readonly boolean[];
  userLockedDays: readonly number[];
  saving: boolean;
  error: string;
  onConfirm: (selectedWeekdays: readonly number[]) => boolean | Promise<boolean>;
  onDismiss: () => void;
}) {
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const active = useRef(true);

  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  const isSingle = dates.length === 1;
  const effectiveSelected = selectedDates.filter(date => dates.includes(date));
  const selectedWeekdays = effectiveSelected.map(weekday);
  const preview = selectedWeekdays.length > 0
    ? markLeaveDays(plan, targetSeconds, selectedWeekdays, defaultPlan, leaveDays, locked, userLockedDays, halfLeaveDays)
    : null;
  const nextTargetSeconds = preview?.targetSeconds ?? targetSeconds;
  const targetChanged = nextTargetSeconds !== targetSeconds;
  const busy = saving || submitting;

  function toggleDate(date: string) {
    setSelectedDates(current => current.includes(date)
      ? current.filter(item => item !== date)
      : [...current, date]);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || selectedWeekdays.length === 0) return;
    setSubmitting(true);
    try {
      await onConfirm(selectedWeekdays);
    } finally {
      if (active.current) setSubmitting(false);
    }
  }

  function handleDismiss() {
    if (busy) return;
    onDismiss();
  }

  return (
    <Modal
      title={copy.title}
      description={copy.description(isSingle)}
      className="missing-leave-modal"
      initialFocus="title"
      onClose={handleDismiss}
    >
      <form className="missing-leave-content" onSubmit={handleSubmit}>
        {error && <InlineNotice tone="warning">{error}</InlineNotice>}
        <fieldset className="missing-leave-list" disabled={busy}>
          <legend className="visually-hidden">{copy.dayListLabel}</legend>
          {dates.map(date => {
            const day = weekday(date);
            const checked = selectedDates.includes(date);
            return (
              <label key={date} className="missing-leave-option">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleDate(date)}
                />
                <span className="missing-leave-day-name">{ui.weekdays[day].long}</span>
                <span className="missing-leave-day-date">{formatDateLabel(date, today)}</span>
              </label>
            );
          })}
        </fieldset>
        <dl className="missing-leave-summary">
          <div>
            <dt>{ui.weeklyGoal}</dt>
            <dd aria-live="polite">
              {targetChanged ? <>
                <span className="missing-leave-target-previous" aria-hidden="true">{durationText(targetSeconds)}</span>
                <span className="missing-leave-target-arrow" aria-hidden="true">→</span>
                <strong className="missing-leave-target-next">{durationText(nextTargetSeconds)}</strong>
              </> : (
                <span className="missing-leave-target-current">{durationText(targetSeconds)}</span>
              )}
            </dd>
          </div>
        </dl>
        <div className="missing-leave-actions">
          <button
            type="button"
            className="missing-leave-dismiss"
            disabled={busy}
            onClick={handleDismiss}
          >
            {copy.dismiss}
          </button>
          <button
            type="submit"
            className="primary"
            disabled={busy || selectedWeekdays.length === 0}
          >
            {busy ? copy.saving : copy.confirm}
          </button>
        </div>
      </form>
    </Modal>
  );
}
