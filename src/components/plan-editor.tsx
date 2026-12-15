"use client";
import { Fragment, useId, useMemo, useRef, useState } from "react";
import { ChevronDown, LockKeyhole, LockKeyholeOpen } from "lucide-react";
import { ui } from "@/lib/ui-text.js";
import {
  completeWeekPlan, editRequiredMinutes, isOpenPlanDay, referenceWeekTarget, resolveWeekPlan, samePlan, setDayLeaveMode, setDayMinutes, weekBaselineLeaves, weekBaselinePlan, weeklyTarget, DEFAULT_WORK_PLAN, PLAN_LIMITS, WORK_PLAN_POLICY, WORKING_DAY_COUNT, type DayLeaveMode, type IndependentWeekPlan, type WorkPlan, type PlanDay, type PlanTime, type WeekTimes,
} from "@/domain/rules/work-plan";
import { usePublicHolidaysVersion } from "@/data/use-public-holidays";
import {
  weekHolidayCoverageIssue,
  weekPublicHolidays,
} from "@/domain/rules/public-holidays";
import { weekLabel, durationText, formatClock } from "@/domain/time";
import { parsePlanClock, parsePlanDuration, planDisplayMinutes, stepPlanDuration } from "@/domain/rules/plan-duration";
import { weekday, weekStart } from "@/domain/rules/calendar";
import Modal from "./modal.js";
import { IndependentWeekSchedule, WeekSchedulePreview } from "./week-schedule-preview";
import { PlanCompletion } from "./plan-completion";
import { PlanSummary } from "./plan-summary";
import { PlanDayAction } from "./plan-day-action";
import { PlanTimePlanner } from "./plan-time-planner";
import { InlineNotice } from "./inline-notice";
import "./plan-editor.css";

const hoursFormat = new Intl.NumberFormat("tr-TR");
const copy = ui.planner;
const hours = (minutes: number) => minutes === 0 ? `0 ${ui.units.hour}` : durationText(Math.round(minutes * 60), false);
const planHours = (minutes: number) => minutes % 30 === 0
  ? `${hoursFormat.format(minutes / 60)} ${ui.units.hour}` : durationText(Math.round(minutes * 60), false);

function DurationInput({ value, label, disabled, onCommit }: { value: number; label: string; disabled: boolean; onCommit: (minutes: number) => void }) {
  const [draft, setDraft] = useState(hours(value));
  const [invalid, setInvalid] = useState(false);
  function commit() {
    if (draft === hours(value)) return;
    const parsed = parsePlanDuration(draft);
    if (parsed === null) { setInvalid(true); return; }
    setInvalid(false);
    // Redistribution can resolve the saved plan back to the current value.
    setDraft(hours(value));
    if (parsed !== value) onCommit(parsed);
  }
  return <><input className="work-plan-duration-input" type="text" inputMode="text" value={draft} disabled={disabled}
    aria-label={label} aria-invalid={invalid} aria-describedby={invalid ? "plan-duration-error" : undefined}
    onChange={event => { setDraft(event.target.value); setInvalid(false); }} onBlur={commit}
    onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") { setDraft(hours(value)); setInvalid(false); } }} />
    {invalid && <span id="plan-duration-error" className="work-plan-input-help" role="alert">{copy.durationError(PLAN_LIMITS.maxDailyMinutes / 60)}</span>}</>;
}

export function PlanEditor({
  plan, defaultPlan, independentWeek, days, special, ready, week, today, initialDate, error, leaveDays = [], halfLeaveDays = [], zeroOpenDays = [], userLockedDays = [], times = {}, targetSeconds = weeklyTarget(plan), onSave, onApplySchedule, onSaveDefault, onReset, onSetLockedDays, onSetTime, onClose,
}: {
  plan: WorkPlan;
  defaultPlan: WorkPlan;
  independentWeek?: { value?: IndependentWeekPlan; onChange: (value: IndependentWeekPlan) => void };
  days: readonly (PlanDay & { firstEntry?: number | null; lastExit?: number | null })[];
  special: boolean;
  ready: boolean;
  week: string;
  today: string;
  initialDate?: string;
  error: string;
  leaveDays?: readonly number[];
  halfLeaveDays?: readonly number[];
  zeroOpenDays?: readonly number[];
  userLockedDays?: readonly number[];
  times?: WeekTimes;
  targetSeconds?: number;
  onSave: (plan: WorkPlan, targetSeconds?: number, leaveDays?: readonly number[], halfLeaveDays?: readonly number[]) => boolean | Promise<boolean>;
  onApplySchedule?: (next: {
    plan: WorkPlan;
    targetSeconds: number;
    leaveDays: readonly number[];
    halfLeaveDays: readonly number[];
    times: WeekTimes;
  }) => boolean | Promise<boolean>;
  onSaveDefault: (plan: WorkPlan) => boolean | Promise<boolean>;
  onReset: () => boolean | Promise<boolean>;
  onSetLockedDays?: (days: readonly number[], plan: WorkPlan) => boolean | Promise<boolean>;
  onSetTime?: (day: number, time: PlanTime | null) => boolean | Promise<boolean>;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<"default" | "week" | "planning">("week");
  const [planningContext, setPlanningContext] = useState<"selected" | "independent">("selected");
  const scope = tab === "default" ? "default" : "week";
  const [plannerDay, setPlannerDay] = useState<string | null>(null);
  const plannerButtonRef = useRef<HTMLButtonElement>(null);
  const [selectedDay, setSelectedDay] = useState(() => {
    if (initialDate && weekStart(initialDate) === week && weekday(initialDate) < WORKING_DAY_COUNT) return weekday(initialDate);
    return isOpenPlanDay(plan, weekday(today), zeroOpenDays) ? weekday(today)
      : Math.max(0, plan.findLastIndex((_, day) => isOpenPlanDay(plan, day, zeroOpenDays)));
  });
  const id = useId();
  const plannerKey = `${week}-${selectedDay}`;
  const plannerOpen = plannerDay === plannerKey;
  const weekDays = useMemo(() => days.filter(day => weekStart(day.date) === week), [days, week]);
  const resolved = useMemo(
    () => resolveWeekPlan(weekDays, plan, today, weekDays.length !== 7, targetSeconds, zeroOpenDays, WORK_PLAN_POLICY.autoReduceSurplus, userLockedDays),
    [weekDays, plan, today, targetSeconds, zeroOpenDays, userLockedDays],
  );
  const firstEntry = weekDays.find(day => day.date === today && weekday(day.date) === selectedDay)?.firstEntry;
  const recordedEntry = firstEntry == null ? null : parsePlanClock(formatClock(firstEntry, false));
  const preservedSurplus = !WORK_PLAN_POLICY.autoReduceSurplus && resolved.unallocatedSeconds < 0;
  const activePlan = scope === "default" ? defaultPlan : plan;
  const locked = scope === "week" && resolved.locked[selectedDay];
  const selectedSeconds = scope === "week" ? resolved.displaySeconds[selectedDay] : activePlan[selectedDay] * 60;
  const value = planDisplayMinutes(selectedSeconds, "required");
  const closed = scope === "week" ? !resolved.workingDays[selectedDay] : activePlan[selectedDay] === 0;
  const onLeave = scope === "week" && leaveDays.includes(selectedDay);
  const halfLeave = scope === "week" && !onLeave && halfLeaveDays.includes(selectedDay);
  const userLocked = scope === "week" && userLockedDays.includes(selectedDay);
  const reopenMinutes = defaultPlan[selectedDay] || DEFAULT_WORK_PLAN[selectedDay];
  const plannedTotal = scope === "week" ? targetSeconds : weeklyTarget(activePlan);
  const total = scope === "week" ? resolved.projectedWeeklySeconds : plannedTotal;
  const defaultTotal = scope === "week" ? referenceWeekTarget(defaultPlan, leaveDays, halfLeaveDays) : weeklyTarget(defaultPlan);
  const differenceSeconds = total - defaultTotal;
  const targetDifferent = scope === "week" && plannedTotal !== defaultTotal;
  const different = scope === "week" && differenceSeconds !== 0;
  const needsCompletion = scope === "week" && (targetDifferent || different);
  const selectedDifferent = scope === "week" && plan[selectedDay] !== defaultPlan[selectedDay];
  const equalPlan = useMemo(
    () => (needsCompletion ? completeWeekPlan(plan, defaultPlan, resolved, "equal", leaveDays, halfLeaveDays) : null),
    [needsCompletion, plan, defaultPlan, resolved, leaveDays, halfLeaveDays],
  );
  const lastPlan = useMemo(
    () => (needsCompletion ? completeWeekPlan(plan, defaultPlan, resolved, "last", leaveDays, halfLeaveDays) : null),
    [needsCompletion, plan, defaultPlan, resolved, leaveDays, halfLeaveDays],
  );
  const canApplyToOtherDays = activePlan.some((minutes, day) => day !== selectedDay &&
    (scope === "week" ? resolved.eligible[day] : minutes > 0) &&
    (scope === "week" ? resolved.displaySeconds[day] / 60 : minutes) !== value);
  const holidayVersion = usePublicHolidaysVersion();
  const holidays = useMemo(() => {
    void holidayVersion;
    return weekPublicHolidays(week);
  }, [week, holidayVersion]);
  const baselineLeaves = useMemo(() => {
    void holidayVersion;
    return weekBaselineLeaves(defaultPlan, week);
  }, [defaultPlan, week, holidayVersion]);
  const baselinePlan = useMemo(() => {
    void holidayVersion;
    return weekBaselinePlan(defaultPlan, week);
  }, [defaultPlan, week, holidayVersion]);
  const resetLeaveDays = Array.from({ length: WORKING_DAY_COUNT }, (_, day) =>
    resolved.locked[day] ? leaveDays.includes(day) : baselineLeaves.full.includes(day),
  ).flatMap((active, day) => active ? [day] : []);
  const resetHalfLeaveDays = Array.from({ length: WORKING_DAY_COUNT }, (_, day) =>
    resolved.locked[day] ? halfLeaveDays.includes(day) : baselineLeaves.half.includes(day) && !resetLeaveDays.includes(day),
  ).flatMap((active, day) => active ? [day] : []);
  const resetTotal = referenceWeekTarget(
    defaultPlan,
    resetLeaveDays,
    resetHalfLeaveDays,
  );
  const canReset = Object.keys(times).some(day => !resolved.locked[Number(day)]) || userLockedDays.length > 0 || targetSeconds !== resetTotal || plan.some((minutes, day) =>
    !resolved.locked[day] && (minutes !== baselinePlan[day] || zeroOpenDays.includes(day) || leaveDays.includes(day) !== baselineLeaves.full.includes(day) || halfLeaveDays.includes(day) !== baselineLeaves.half.includes(day)));
  const selectedHoliday = scope === "week" ? holidays[selectedDay] : undefined;
  const uncoveredHolidayYear = scope === "week" ? weekHolidayCoverageIssue(week) : null;
  const weekPrefix = week === weekStart(today) ? ui.currentWeek : copy.selectedWeek;
  const weekRange = useMemo(() => weekLabel(week, true, today), [week, today]);

  function saveManual(updates: readonly { day: number; minutes: number }[]) {
    if (scope === "default") {
      onSaveDefault(updates.reduce((next, update) => setDayMinutes(next, update.day, update.minutes), defaultPlan));
      return;
    }
    const changed = updates.filter(update => Math.round(update.minutes * 60) !== resolved.displaySeconds[update.day] ||
      (update.minutes === 0 && resolved.workingDays[update.day]));
    if (!changed.length) return;
    const next = editRequiredMinutes(plan, resolved, changed, defaultPlan, leaveDays, halfLeaveDays);
    onSave(next.plan, next.targetSeconds, next.leaveDays, next.halfLeaveDays);
  }

  function applyLeaveMode(mode: DayLeaveMode) {
    if (scope !== "week" || locked || userLocked) return;
    const currentMode: DayLeaveMode = onLeave ? "full" : halfLeave ? "half" : "work";
    if (mode === currentMode) return;
    const next = setDayLeaveMode(
      plan,
      targetSeconds,
      selectedDay,
      mode,
      defaultPlan,
      leaveDays,
      halfLeaveDays,
      resolved.locked,
      userLockedDays,
    );
    onSave(next.plan, next.targetSeconds, next.leaveDays, next.halfLeaveDays);
  }

  function applyToOpenDays() {
    if (locked) return;
    saveManual(activePlan.flatMap((minutes, day) => day !== selectedDay &&
      (scope === "week" ? resolved.eligible[day] : minutes > 0) ? [{ day, minutes: value }] : []));
  }

  function toggleDayLock() {
    if (!onSetLockedDays || locked || onLeave) return;
    const next = userLocked ? userLockedDays.filter(day => day !== selectedDay) : [...userLockedDays, selectedDay];
    const materialized = setDayMinutes(plan, selectedDay, value);
    onSetLockedDays(next, materialized);
  }

  return (
    <Modal title={ui.workPlan} className="work-plan-modal" initialFocus="title" onClose={onClose}>
      <div className="work-planner">
        <div className="work-plan-tabs" role="group" aria-label={copy.scope}>
          <button type="button" aria-pressed={tab === "default"} onClick={() => { setPlannerDay(null); setTab("default"); }}>
            {copy.defaultPlan}
          </button>
          <button type="button" aria-pressed={tab === "week"} onClick={() => { setPlannerDay(null); setTab("week"); }}>
            <span className="work-plan-tab-label">
              <span>{weekPrefix}</span>{" "}
              <span className="work-plan-tab-range">· {weekRange}</span>
            </span>
            {special && <span className="work-plan-dot" role="img" aria-label={copy.customWeek} />}
          </button>
          <button type="button" aria-pressed={tab === "planning"} onClick={() => { setPlannerDay(null); setTab("planning"); }}>{copy.schedule.title}</button>
        </div>
        {error && <InlineNotice tone="warning">{error}</InlineNotice>}
        {tab === "planning" ? <>
          <div className="week-schedule-context-choice">
            <fieldset className="week-schedule-context-switch">
              <legend className="visually-hidden">{copy.schedule.context}</legend>
              <label><input className="visually-hidden" type="radio" name={`${id}-planning-context`} value="selected" checked={planningContext === "selected"} onChange={() => setPlanningContext("selected")} /><span>{copy.schedule.selected}</span></label>
              <label><input className="visually-hidden" type="radio" name={`${id}-planning-context`} value="independent" checked={planningContext === "independent"} onChange={() => setPlanningContext("independent")} /><span>{copy.schedule.independent}</span></label>
            </fieldset>
          </div>
          <div hidden={planningContext !== "selected"}><WeekSchedulePreview week={week} today={today} days={days} resolved={resolved} plan={plan} defaultPlan={defaultPlan} zeroOpenDays={zeroOpenDays} userLockedDays={userLockedDays} times={times} leaveDays={leaveDays} halfLeaveDays={halfLeaveDays} ready={ready} selectedDay={selectedDay} onSelectDay={setSelectedDay} onApplyToWeek={onApplySchedule} /></div>
          <div hidden={planningContext !== "independent"}><IndependentWeekSchedule plan={defaultPlan} week={week} ready={!!independentWeek || ready} saved={independentWeek?.value} onChange={independentWeek?.onChange} /></div>
        </> : <>
        {scope === "week" && resolved.unallocatedSeconds !== 0 && !preservedSurplus && <InlineNotice tone="warning">
          {copy.unallocated(durationText(Math.abs(resolved.unallocatedSeconds)), resolved.unallocatedSeconds > 0)}
        </InlineNotice>}
        {uncoveredHolidayYear !== null && (
          <InlineNotice tone="info">
            {copy.holidayCalendarUncovered(uncoveredHolidayYear)}
          </InlineNotice>
        )}
        {scope === "week" && <PlanSummary targetSeconds={defaultTotal} totalSeconds={total} />}
        <div className="work-plan-heading">
          <h3>{ui.workingDays}</h3>
          {scope === "default" && <span className="work-plan-total" aria-live="polite">
            <span title={durationText(total)}><span className="work-plan-total-label">{copy.weeklyDuration}</span> {durationText(total, false)}</span>
          </span>}
        </div>
        <div className="work-plan-days" role="group" aria-label={copy.chooseDay}>
          {activePlan.slice(0, WORKING_DAY_COUNT).map((minutes, day) => {
            const recorded = scope === "week" ? resolved.completed[day] : null;
            const dayLocked = scope === "week" && resolved.locked[day];
            const leave = scope === "week" && leaveDays.includes(day);
            const dayHalfLeave = scope === "week" && !leave && halfLeaveDays.includes(day);
            const dayHoliday = scope === "week" ? holidays[day] : undefined;
            const dayFullHoliday = Boolean(dayHoliday?.kind === "full" && leave);
            const dayHalfHoliday = Boolean(dayHoliday?.kind === "half" && dayHalfLeave);
            const open = scope === "week" ? resolved.workingDays[day] : minutes > 0;
            const carried = scope === "week" && resolved.displaySeconds[day] !== minutes * 60;
            const displayedSeconds = recorded ?? (carried ? resolved.displaySeconds[day] : minutes * 60);
            const displayed = scope === "week"
              ? hours(planDisplayMinutes(displayedSeconds, recorded !== null ? "recorded" : "required")) : planHours(minutes);
            return (
            <button key={day} type="button" className="work-plan-day"
              data-open={open || dayLocked} data-locked={dayLocked || userLockedDays.includes(day)} aria-pressed={selectedDay === day}
              aria-label={`${ui.weekdays[day].long}${dayHoliday ? `, ${dayHoliday.name}` : ""}, ${dayLocked && recorded === null ? copy.unknownDuration : recorded !== null || open ? durationText(displayedSeconds) : (dayFullHoliday ? copy.publicHoliday : leave ? copy.onLeave : copy.closed).toLocaleLowerCase("tr-TR")}${dayHalfLeave ? `, ${dayHalfHoliday ? copy.halfPublicHoliday : copy.halfLeave}` : ""}${dayLocked ? `, ${copy.locked}` : userLockedDays.includes(day) ? `, ${copy.userLocked}` : ""}`}
              onClick={() => { setPlannerDay(null); setSelectedDay(day); }}>
              <span className="work-plan-day-label"><strong>{ui.weekdays[day].short}</strong>
                {(dayLocked || (scope === "week" && userLockedDays.includes(day))) && <LockKeyhole size={10} aria-hidden="true" />}</span>
              <span className="work-plan-day-time" title={dayLocked && recorded === null ? copy.unknownDuration : durationText(displayedSeconds)}>{dayLocked && recorded === null ? copy.unknownDuration : recorded !== null || open
                ? displayed.split(/ (?=\d)/).map((part, index) => (
                  <Fragment key={index}>{index > 0 && " "}<span className="work-plan-duration-part">{part}</span></Fragment>
                ))
                : dayFullHoliday ? copy.publicHolidayShort : leave ? copy.onLeave : "–"}</span>
              {dayHalfLeave && <span className="work-plan-half-tag">{dayHalfHoliday ? copy.halfPublicHolidayShort : copy.halfLeaveShort}</span>}
            </button>
          ); })}
        </div>
        {locked ? (
          <div className="work-plan-day-editor work-plan-week-editor" aria-labelledby={`${id}-day`}>
            <div className="work-plan-editor-top">
              <div className="work-plan-day-title">
                <strong id={`${id}-day`}>{ui.weekdays[selectedDay].long}</strong>
                {selectedHoliday && <span className="work-plan-holiday-note">{selectedHoliday.name} · {selectedHoliday.kind === "full" ? copy.publicHoliday : copy.halfPublicHoliday}</span>}
                <span>{copy.plannedLabel} {hours(planDisplayMinutes(plan[selectedDay] * 60, "required"))}
                  {selectedDifferent && <> · {copy.defaultLabel} {hours(defaultPlan[selectedDay])}</>}
                </span>
              </div>
              <span className="work-plan-recorded-time" title={resolved.completed[selectedDay] === null ? copy.unknownDuration : durationText(selectedSeconds)} aria-label={`${copy.locked}, ${resolved.completed[selectedDay] === null ? copy.unknownDuration : durationText(selectedSeconds)}`}>
                <LockKeyhole size={13} aria-hidden="true" />
                <span className="work-plan-recorded-label">{copy.recordedLabel}</span>
                {resolved.completed[selectedDay] === null ? copy.unknownDuration : hours(selectedSeconds / 60)}
              </span>
            </div>
          </div>
        ) : (
        <fieldset className={`work-plan-day-editor work-plan-editable${scope === "week" ? " work-plan-week-editor" : ""}`} disabled={!ready} aria-labelledby={`${id}-day`}
          onKeyDown={event => {
            if (event.key === "Escape" && plannerOpen) {
              event.preventDefault();
              event.stopPropagation();
              setPlannerDay(null);
              plannerButtonRef.current?.focus();
            }
          }}>
          <legend className="visually-hidden">{copy.selectedDayDuration}</legend>
          <div className="work-plan-editor-top">
            <div className="work-plan-day-title">
              <strong id={`${id}-day`}>{ui.weekdays[selectedDay].long}</strong>
              {selectedHoliday && <span className="work-plan-holiday-note">{selectedHoliday.name} · {selectedHoliday.kind === "full" ? copy.publicHoliday : copy.halfPublicHoliday}</span>}
              <div className="work-plan-day-options">
                {scope === "week" && defaultPlan[selectedDay] > 0 ? (
                  <div className="work-plan-day-modes" role="group" aria-label={copy.dayModeLabel}>
                    <button
                      type="button"
                      className="work-plan-day-action"
                      disabled={userLocked}
                      aria-pressed={!onLeave && !halfLeave}
                      aria-label={copy.workDayActionLabel(ui.weekdays[selectedDay].long)}
                      onClick={() => applyLeaveMode("work")}
                    >
                      {copy.workDay}
                    </button>
                    <button
                      type="button"
                      className="work-plan-day-action"
                      data-leave="true"
                      disabled={userLocked}
                      aria-pressed={halfLeave}
                      aria-label={copy.halfLeaveActionLabel(ui.weekdays[selectedDay].long)}
                      onClick={() => applyLeaveMode("half")}
                    >
                      {copy.halfLeaveShort}
                    </button>
                    <button
                      type="button"
                      className="work-plan-day-action"
                      data-leave="true"
                      disabled={userLocked}
                      aria-pressed={onLeave}
                      aria-label={copy.leaveActionLabel(ui.weekdays[selectedDay].long, false, false)}
                      onClick={() => applyLeaveMode("full")}
                    >
                      {copy.onLeave}
                    </button>
                  </div>
                ) : (
                  <PlanDayAction disabled={userLocked}
                    pressed={scope === "week" ? onLeave : undefined}
                    label={scope === "week" ? copy.leaveActionLabel(ui.weekdays[selectedDay].long, closed, onLeave)
                      : copy.dayActionLabel(ui.weekdays[selectedDay].long, closed)}
                    onClick={() => saveManual([{ day: selectedDay, minutes: closed ? reopenMinutes : 0 }])}>
                    {onLeave ? copy.onLeave : closed ? copy.openDay : scope === "week" ? copy.leaveDay : copy.closeDay}
                  </PlanDayAction>
                )}
                {scope === "week" && !closed && onSetTime && <button ref={plannerButtonRef} type="button"
                  className="work-plan-clock-toggle" aria-expanded={plannerOpen} aria-controls={`${id}-clock`}
                  disabled={userLocked} onClick={() => setPlannerDay(plannerOpen ? null : plannerKey)}>
                  {copy.timePlanner}<ChevronDown size={14} aria-hidden="true" />
                </button>}
              </div>
            </div>
            <div className="work-plan-duration-control">
              <div className="work-plan-duration-row">
                {scope === "week" && !onLeave && onSetLockedDays && <button type="button" className="work-plan-lock"
                  aria-pressed={userLocked} aria-label={userLocked ? copy.unlock : copy.lockDuration}
                  title={userLocked ? copy.unlock : copy.lockDuration} onClick={toggleDayLock}>
                  {userLocked ? <LockKeyhole size={14} aria-hidden="true" /> : <LockKeyholeOpen size={14} aria-hidden="true" />}
                </button>}
                {closed ? (!onLeave && <span className="work-plan-closed-status">{copy.closed}</span>) : userLocked ? (
                  <span className="work-plan-locked-time" aria-label={`${copy.lockedDay}, ${hours(value)}`}>
                    {hours(value)}
                  </span>
                ) : (
                  <div className="work-plan-stepper" role="group" aria-label={`${ui.weekdays[selectedDay].long} ${copy.duration}`}>
                    <button type="button" aria-label={copy.decrease} disabled={userLocked || value === 0}
                      onClick={() => saveManual([{ day: selectedDay, minutes: stepPlanDuration(value, -1) }])}>−</button>
                    <DurationInput key={`${scope}-${selectedDay}-${selectedSeconds}`} value={value} disabled={userLocked}
                      label={`${ui.weekdays[selectedDay].long} ${copy.duration}`} onCommit={minutes => saveManual([{ day: selectedDay, minutes }])} />
                    <button type="button" aria-label={copy.increase} disabled={userLocked || value === PLAN_LIMITS.maxDailyMinutes}
                      onClick={() => saveManual([{ day: selectedDay, minutes: stepPlanDuration(value, 1) }])}>+</button>
                  </div>
                )}
              </div>
            </div>
            {!closed && canApplyToOtherDays && <button type="button" className="work-plan-apply"
              aria-label={copy.applyDurationToOpen(hours(value))} onClick={applyToOpenDays}>{copy.applyToOpen}</button>}
          </div>
          {scope === "week" && !closed && onSetTime && plannerOpen && <PlanTimePlanner key={`${plannerKey}-${recordedEntry ?? "planned"}`} id={`${id}-clock`}
            time={recordedEntry === null ? times[selectedDay] : { anchor: "entry", minute: recordedEntry }}
            seconds={selectedSeconds} day={selectedDay} disabled={userLocked || recordedEntry !== null} recordedEntry={recordedEntry !== null}
            onCommit={time => recordedEntry === null && onSetTime(selectedDay, time)} />}
        </fieldset>
        )}
        {scope === "default" && !samePlan(defaultPlan, DEFAULT_WORK_PLAN) && (
          <div className="work-plan-actions">
            <div>
              <button type="button" className="work-plan-reset" disabled={!ready}
                onClick={() => onSaveDefault(DEFAULT_WORK_PLAN)}>{copy.reset}</button>
            </div>
          </div>
        )}
        {scope === "week" && (needsCompletion || (special && canReset)) && (
          <div className="work-plan-actions">
            <div>
              {canReset && <button type="button" className="work-plan-reset" disabled={!ready} onClick={async () => { if (await onReset()) setPlannerDay(null); }}>{copy.reset}</button>}
              {needsCompletion && <PlanCompletion targetSeconds={defaultTotal} surplus={differenceSeconds >= 0}
                disabled={!ready} canEqual={!!equalPlan} canLast={!!lastPlan} descriptionId={`${id}-capacity`}
                onComplete={mode => { const next = mode === "equal" ? equalPlan : lastPlan; if (next) onSave(next, defaultTotal, leaveDays, halfLeaveDays); }} />}
            </div>
          </div>
        )}
        {needsCompletion && !equalPlan && !lastPlan &&
          <p id={`${id}-capacity`} className="work-plan-capacity">{userLockedDays.length && !resolved.eligible.some(Boolean) ? copy.capacityLocked : copy.capacity}</p>}
        </>}
      </div>
    </Modal>
  );
}
