import { ui } from "../../lib/ui-text.js";
import { weekday, isDateKey, weekStart, weekDates } from "./calendar";
import { weekHolidayLeaveDays } from "./public-holidays";
import type { DayState } from "./record-status";

// Calendar-aligned minutes; Saturday and Sunday are always holidays.
export type WorkPlan = readonly [number, number, number, number, number, 0, 0];
export type DayLeaveMode = "work" | "half" | "full";
export const WORKING_DAY_COUNT = 5;
export type PlanTime = { anchor: "entry" | "exit"; minute: number };
export type WeekTimes = Readonly<Partial<Record<number, PlanTime>>>;
export type ScheduleClockDraft = { anchor: "entry" | "exit"; entry?: string; exit?: string };
export type ScheduleDraft = {
  drafts: Record<number, ScheduleClockDraft>;
  leaveChanges: Record<number, boolean>;
  completion: { plan: WorkPlan; targetSeconds: number; leaveDays: readonly number[]; zeroOpenDays: readonly number[] } | null;
};
export type IndependentWeekPlan = ScheduleDraft & { plan: WorkPlan };
export type WorkPlans = {
  defaultPlan: WorkPlan;
  weekOverrides: Record<string, WorkPlan>;
  // Gross seconds before leave; resolveStoredTarget deducts the current template allowance.
  weekTargets?: Record<string, number>;
  weekLeaves?: Record<string, readonly number[]>;
  weekHalfLeaves?: Record<string, readonly number[]>;
  weekHolidayOverrides?: Record<string, readonly number[]>;
  // A computed zero duration keeps its open-day intent when materialized and saved.
  weekZeroOpenDays?: Record<string, readonly number[]>;
  weekLockedDays?: Record<string, readonly number[]>;
  weekTimes?: Record<string, WeekTimes>;
  independentWeek?: IndependentWeekPlan;
};
export const PLAN_LIMITS = Object.freeze({ stepMinutes: 30, maxDailyMinutes: 960 });
export const WORK_PLAN_POLICY = Object.freeze({ autoReduceSurplus: false });
export const DEFAULT_WORK_PLAN: WorkPlan = Object.freeze([480, 480, 480, 480, 480, 0, 0]);
const NO_PLAN_DAYS: readonly number[] = Object.freeze([]);
const NO_WEEK_TIMES: WeekTimes = Object.freeze({});

export function readWeekTimes(value: unknown): WeekTimes | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const times: Partial<Record<number, PlanTime>> = {};
  for (const [day, time] of Object.entries(value)) {
    if (!/^[0-4]$/.test(day) || !time || typeof time !== "object" ||
      (time.anchor !== "entry" && time.anchor !== "exit") ||
      !Number.isInteger(time.minute) || time.minute < 0 || time.minute >= 24 * 60) return null;
    times[Number(day)] = { anchor: time.anchor, minute: time.minute };
  }
  return times;
}

export function resolveWeekTimes(plans: WorkPlans, week: string): WeekTimes {
  return plans.weekTimes?.[week] ?? NO_WEEK_TIMES;
}

export function changeWeekTime(plans: WorkPlans, week: string, day: number, time: PlanTime | null): WorkPlans {
  if (!isPlanWeek(week) || !Number.isInteger(day) || day < 0 || day >= WORKING_DAY_COUNT ||
    (time !== null && !readWeekTimes({ [day]: time }))) throw new Error(ui.validationErrors.planTime);
  const times = { ...resolveWeekTimes(plans, week) };
  if (time === null) delete times[day];
  else times[day] = { ...time };
  const weekTimes = { ...plans.weekTimes };
  if (Object.keys(times).length) weekTimes[week] = times;
  else delete weekTimes[week];
  const { weekTimes: _, ...rest } = plans;
  return { ...rest, ...(Object.keys(weekTimes).length ? { weekTimes } : {}) };
}

export function emptyWorkPlans(): WorkPlans {
  return { defaultPlan: DEFAULT_WORK_PLAN, weekOverrides: {} };
}

export function hasSpecialWeek(plans: WorkPlans, week: string): boolean {
  return Boolean(plans.weekOverrides[week] || plans.weekTargets?.[week] !== undefined ||
    plans.weekLeaves?.[week]?.length || plans.weekHalfLeaves?.[week]?.length ||
    plans.weekHolidayOverrides?.[week]?.length ||
    plans.weekZeroOpenDays?.[week]?.length ||
    plans.weekLockedDays?.[week]?.length || plans.weekTimes?.[week]);
}

export function readDayPlan(value: unknown): WorkPlan | null {
  const plan = readWeekPlan(value);
  return plan && plan.every(Number.isInteger) ? plan : null;
}

export function readWeekPlan(value: unknown): WorkPlan | null {
  if (!Array.isArray(value) || value.length !== 7 || Array.from(value).some((minutes, day) =>
    (day >= WORKING_DAY_COUNT && minutes !== 0) ||
    typeof minutes !== "number" || !Number.isFinite(minutes) || minutes < 0 || minutes > PLAN_LIMITS.maxDailyMinutes ||
    Math.abs(minutes * 60 - Math.round(minutes * 60)) > 0.000001
  )) return null;
  return [...value] as unknown as WorkPlan;
}

export function samePlan(left: WorkPlan, right: WorkPlan): boolean {
  return left.every((minutes, day) => minutes === right[day]);
}

export function readLeaveDays(value: unknown): number[] | null {
  return Array.isArray(value) && value.length <= WORKING_DAY_COUNT && new Set(value).size === value.length &&
    Array.from(value).every(day => Number.isInteger(day) && day >= 0 && day < WORKING_DAY_COUNT)
    ? [...value].sort((left, right) => left - right) : null;
}

function hasLeaveConflict(days: readonly number[], leaves: readonly number[]): boolean {
  return days.some(day => leaves.includes(day));
}

function isPlanRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function readIndependentWeek(value: unknown): IndependentWeekPlan | null {
  if (!isPlanRecord(value)) return null;
  const plan = readWeekPlan(value.plan);
  if (!plan || !isPlanRecord(value.drafts) || !isPlanRecord(value.leaveChanges)) return null;
  const drafts: ScheduleDraft["drafts"] = {};
  for (const [day, draft] of Object.entries(value.drafts)) {
    if (!/^[0-4]$/.test(day) || !isPlanRecord(draft) || (draft.anchor !== "entry" && draft.anchor !== "exit")) return null;
    const next: ScheduleClockDraft = { anchor: draft.anchor };
    for (const field of ["entry", "exit"] as const) {
      const time = draft[field];
      if (time === undefined) continue;
      if (typeof time !== "string" || (time !== "" && (!/^\d{0,2}:\d{0,2}$/.test(time) ||
        Number(time.split(":")[0]) > 23 || Number(time.split(":")[1]) > 59))) return null;
      next[field] = time;
    }
    drafts[Number(day)] = next;
  }
  const leaveChanges: ScheduleDraft["leaveChanges"] = {};
  for (const [day, leave] of Object.entries(value.leaveChanges)) {
    if (!/^[0-4]$/.test(day) || typeof leave !== "boolean") return null;
    leaveChanges[Number(day)] = leave;
  }
  let completion: ScheduleDraft["completion"] = null;
  if (value.completion !== null) {
    if (!isPlanRecord(value.completion)) return null;
    const input = value.completion;
    const completedPlan = readWeekPlan(input.plan), leaves = readLeaveDays(input.leaveDays), zeros = readLeaveDays(input.zeroOpenDays);
    if (!completedPlan || !leaves || !zeros || hasLeaveConflict(zeros, leaves) ||
      typeof input.targetSeconds !== "number" || !Number.isSafeInteger(input.targetSeconds) || input.targetSeconds < 0 ||
      [...leaves, ...zeros].some(day => completedPlan[day] !== 0)) return null;
    completion = { plan: completedPlan, targetSeconds: input.targetSeconds, leaveDays: leaves, zeroOpenDays: zeros };
  }
  return { plan, drafts, leaveChanges, completion };
}

export function changeIndependentWeek(plans: WorkPlans, value: IndependentWeekPlan): WorkPlans {
  const independentWeek = readIndependentWeek(value);
  if (!independentWeek) throw new WorkPlansValidationError("plan");
  return { ...plans, independentWeek };
}

type WorkPlansIssue = "plan" | "week" | "target" | "leave" | "halfLeave" | "openDays" | "lockedDays" | "times";

export class WorkPlansValidationError extends Error {
  constructor(readonly issue: WorkPlansIssue) {
    super(issue);
    this.name = "WorkPlansValidationError";
  }
}

function storedWeekEntries(value: unknown, issue: WorkPlansIssue): [string, unknown][] {
  if (value === undefined) return [];
  if (!isPlanRecord(value)) throw new WorkPlansValidationError(issue);
  return Object.entries(value);
}

export function readWorkPlans(value: unknown): WorkPlans {
  if (!isPlanRecord(value)) throw new WorkPlansValidationError("plan");
  const defaultPlan = readDayPlan(value.defaultPlan);
  if (!defaultPlan || !isPlanRecord(value.weekOverrides)) throw new WorkPlansValidationError("plan");
  const storedOverrides = value.weekOverrides;
  const weekOverrides: WorkPlans["weekOverrides"] = {};
  for (const [week, input] of Object.entries(storedOverrides)) {
    const plan = readWeekPlan(input);
    if (!isPlanWeek(week) || !plan) throw new WorkPlansValidationError("week");
    if (!samePlan(plan, defaultPlan)) weekOverrides[week] = plan;
  }
  const weekTargets: Record<string, number> = {};
  for (const [week, seconds] of storedWeekEntries(value.weekTargets, "target")) {
    if (!isPlanWeek(week) || typeof seconds !== "number" || !Number.isSafeInteger(seconds) || seconds < 0)
      throw new WorkPlansValidationError("target");
    weekTargets[week] = seconds;
  }
  const weekLeaves: NonNullable<WorkPlans["weekLeaves"]> = {};
  for (const [week, input] of storedWeekEntries(value.weekLeaves, "leave")) {
    const days = readLeaveDays(input);
    if (!isPlanWeek(week) || !days) throw new WorkPlansValidationError("leave");
    if (days.length) weekLeaves[week] = days;
  }
  const weekHalfLeaves: NonNullable<WorkPlans["weekHalfLeaves"]> = {};
  for (const [week, input] of storedWeekEntries(value.weekHalfLeaves, "halfLeave")) {
    const days = readLeaveDays(input);
    if (!isPlanWeek(week) || !days || hasLeaveConflict(days, weekLeaves[week] ?? NO_PLAN_DAYS))
      throw new WorkPlansValidationError("halfLeave");
    if (days.length) {
      weekHalfLeaves[week] = days;
      const halfPlan = readWeekPlan(storedOverrides[week]);
      if (halfPlan) weekOverrides[week] = halfPlan;
    }
  }
  const weekHolidayOverrides: NonNullable<WorkPlans["weekHolidayOverrides"]> = {};
  for (const [week, input] of storedWeekEntries(value.weekHolidayOverrides, "leave")) {
    const days = readLeaveDays(input);
    if (!isPlanWeek(week) || !days) throw new WorkPlansValidationError("leave");
    if (days.length) weekHolidayOverrides[week] = days;
  }
  const weekZeroOpenDays: NonNullable<WorkPlans["weekZeroOpenDays"]> = {};
  for (const [week, input] of storedWeekEntries(value.weekZeroOpenDays, "openDays")) {
    const days = readLeaveDays(input);
    if (!isPlanWeek(week) || !days || hasLeaveConflict(days, weekLeaves[week] ?? NO_PLAN_DAYS) ||
      hasLeaveConflict(days, weekHalfLeaves[week] ?? NO_PLAN_DAYS))
      throw new WorkPlansValidationError("openDays");
    const plan = weekOverrides[week] ?? defaultPlan;
    const zeroDays = days.filter(day => plan[day] === 0);
    if (zeroDays.length) weekZeroOpenDays[week] = zeroDays;
  }
  const weekLockedDays: NonNullable<WorkPlans["weekLockedDays"]> = {};
  for (const [week, input] of storedWeekEntries(value.weekLockedDays, "lockedDays")) {
    const days = readLeaveDays(input);
    const lockedPlan = readWeekPlan(storedOverrides[week]);
    if (!isPlanWeek(week) || !days || !lockedPlan || hasLeaveConflict(days, weekLeaves[week] ?? NO_PLAN_DAYS))
      throw new WorkPlansValidationError("lockedDays");
    if (days.length) {
      weekLockedDays[week] = days;
      weekOverrides[week] = lockedPlan;
    }
  }
  const weekTimes: NonNullable<WorkPlans["weekTimes"]> = {};
  for (const [week, input] of storedWeekEntries(value.weekTimes, "times")) {
    const times = readWeekTimes(input);
    if (!isPlanWeek(week) || !times) throw new WorkPlansValidationError("times");
    if (Object.keys(times).length) weekTimes[week] = times;
  }
  const independentWeek = value.independentWeek === undefined ? undefined : readIndependentWeek(value.independentWeek);
  if (independentWeek === null) throw new WorkPlansValidationError("plan");
  return { defaultPlan, weekOverrides, ...(independentWeek ? { independentWeek } : {}), ...(Object.keys(weekTargets).length ? { weekTargets } : {}),
    ...(Object.keys(weekLeaves).length ? { weekLeaves } : {}),
    ...(Object.keys(weekHalfLeaves).length ? { weekHalfLeaves } : {}),
    ...(Object.keys(weekHolidayOverrides).length ? { weekHolidayOverrides } : {}),
    ...(Object.keys(weekZeroOpenDays).length ? { weekZeroOpenDays } : {}),
    ...(Object.keys(weekLockedDays).length ? { weekLockedDays } : {}),
    ...(Object.keys(weekTimes).length ? { weekTimes } : {}) };
}

export function weekBaselineLeaves(defaultPlan: WorkPlan, week: string): { full: number[]; half: number[] } {
  if (!isPlanWeek(week)) return { full: [], half: [] };
  const holidays = weekHolidayLeaveDays(week);
  return {
    full: holidays.full.filter(day => defaultPlan[day] > 0),
    half: holidays.half.filter(day => defaultPlan[day] > 0),
  };
}

export function weekBaselinePlan(defaultPlan: WorkPlan, week: string): WorkPlan {
  const { full, half } = weekBaselineLeaves(defaultPlan, week);
  if (!full.length && !half.length) return defaultPlan;
  return defaultPlan.map((minutes, day) =>
    full.includes(day) ? 0 : half.includes(day) ? halfLeaveWorkMinutes(minutes) : minutes,
  ) as unknown as WorkPlan;
}

export function resolveHolidayOverrides(plans: WorkPlans, week: string): readonly number[] {
  return plans.weekHolidayOverrides?.[week] ?? NO_PLAN_DAYS;
}

function weekEffectiveBaselinePlan(defaultPlan: WorkPlan, week: string, holidayOverrides: readonly number[]): WorkPlan {
  const { full, half } = weekBaselineLeaves(defaultPlan, week);
  const effectiveFull = full.filter(day => !holidayOverrides.includes(day));
  const effectiveHalf = half.filter(day => !holidayOverrides.includes(day));
  if (!effectiveFull.length && !effectiveHalf.length) return defaultPlan;
  return defaultPlan.map((minutes, day) =>
    effectiveFull.includes(day) ? 0 : effectiveHalf.includes(day) ? halfLeaveWorkMinutes(minutes) : minutes,
  ) as unknown as WorkPlan;
}

function sameDayList(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length && left.every((day, index) => day === right[index]);
}

export function resolveLeaveDays(plans: WorkPlans, week: string): readonly number[] {
  const stored = plans.weekLeaves?.[week] ?? NO_PLAN_DAYS;
  const baseline = weekBaselineLeaves(plans.defaultPlan, week).full;
  if (!baseline.length) return stored;
  const overrides = resolveHolidayOverrides(plans, week);
  const half = plans.weekHalfLeaves?.[week] ?? NO_PLAN_DAYS;
  const zeroOpen = plans.weekZeroOpenDays?.[week] ?? NO_PLAN_DAYS;
  const days = new Set(stored);
  for (const day of baseline) {
    if (!overrides.includes(day) && !half.includes(day) && !zeroOpen.includes(day)) days.add(day);
  }
  return [...days].sort((left, right) => left - right);
}

export function resolveHalfLeaveDays(plans: WorkPlans, week: string): readonly number[] {
  const stored = plans.weekHalfLeaves?.[week] ?? NO_PLAN_DAYS;
  const baseline = weekBaselineLeaves(plans.defaultPlan, week).half;
  if (!baseline.length) return stored;
  const overrides = resolveHolidayOverrides(plans, week);
  const leaves = resolveLeaveDays(plans, week);
  const zeroOpen = plans.weekZeroOpenDays?.[week] ?? NO_PLAN_DAYS;
  const days = new Set(stored);
  for (const day of baseline) {
    if (!overrides.includes(day) && !leaves.includes(day) && !zeroOpen.includes(day)) days.add(day);
  }
  return [...days].sort((left, right) => left - right);
}

export function resolveZeroOpenDays(plans: WorkPlans, week: string): readonly number[] {
  return plans.weekZeroOpenDays?.[week] ?? NO_PLAN_DAYS;
}

export function resolveUserLockedDays(plans: WorkPlans, week: string): readonly number[] {
  return plans.weekLockedDays?.[week] ?? NO_PLAN_DAYS;
}

export function changeWeekLockedDays(plans: WorkPlans, week: string, days: readonly number[], plan: WorkPlan): WorkPlans {
  if (!isPlanWeek(week) || !readLeaveDays(days) || !readWeekPlan(plan) ||
    hasLeaveConflict(days, resolveLeaveDays(plans, week))) throw new Error(ui.validationErrors.lockedDays);
  const weekLockedDays = { ...plans.weekLockedDays };
  if (days.length) weekLockedDays[week] = [...days].sort((a, b) => a - b);
  else delete weekLockedDays[week];
  const baseline = weekBaselineLeaves(plans.defaultPlan, week);
  const baselinePlan = weekBaselinePlan(plans.defaultPlan, week);
  const leaves = resolveLeaveDays(plans, week);
  const halfLeaves = resolveHalfLeaveDays(plans, week);
  const holidayOverrides = resolveHolidayOverrides(plans, week);
  const sameAsBaseline = samePlan(plan, baselinePlan) && !days.length &&
    sameDayList(leaves, baseline.full) && sameDayList(halfLeaves, baseline.half) && !holidayOverrides.length;
  const weekOverrides = { ...plans.weekOverrides, [week]: plan };
  if (sameAsBaseline) delete weekOverrides[week];
  const weekTargets = { ...plans.weekTargets };
  const target = resolveStoredTarget(plans, week);
  if (target === weeklyTarget(plan) && ((!leaves.length && !halfLeaves.length) || sameAsBaseline)) delete weekTargets[week];
  else weekTargets[week] = target + leaveSeconds(plans.defaultPlan, leaves, halfLeaves);
  const { weekLockedDays: _, weekTargets: __, ...rest } = plans;
  return { ...rest, weekOverrides, ...(Object.keys(weekTargets).length ? { weekTargets } : {}),
    ...(Object.keys(weekLockedDays).length ? { weekLockedDays } : {}) };
}

export function isOpenPlanDay(plan: WorkPlan, day: number, zeroOpenDays: readonly number[] = []): boolean {
  return day >= 0 && day < WORKING_DAY_COUNT && (plan[day] > 0 || zeroOpenDays.includes(day));
}

export function halfLeaveAllowanceMinutes(defaultMinutes: number): number {
  return Math.floor(Math.max(0, defaultMinutes) / 2);
}

export function halfLeaveWorkMinutes(defaultMinutes: number): number {
  return Math.max(0, defaultMinutes) - halfLeaveAllowanceMinutes(defaultMinutes);
}

function leaveSeconds(defaultPlan: WorkPlan, leaveDays: readonly number[], halfLeaveDays: readonly number[] = NO_PLAN_DAYS): number {
  const full = leaveDays.reduce((sum, day) => sum + defaultPlan[day] * 60, 0);
  const half = halfLeaveDays.reduce((sum, day) => sum + halfLeaveAllowanceMinutes(defaultPlan[day]) * 60, 0);
  return full + half;
}

function applyLeave(plan: WorkPlan, leaveDays: readonly number[]): WorkPlan {
  return plan.map((minutes, day) => leaveDays.includes(day) ? 0 : minutes) as unknown as WorkPlan;
}

export function referenceWeekTarget(defaultPlan: WorkPlan, leaveDays: readonly number[] = [], halfLeaveDays: readonly number[] = []): number {
  return weeklyTarget(defaultPlan) - leaveSeconds(defaultPlan, leaveDays, halfLeaveDays);
}

export function resolveStoredPlan(plans: WorkPlans, week: string): WorkPlan {
  const plan = plans.weekOverrides[week] ?? weekEffectiveBaselinePlan(plans.defaultPlan, week, resolveHolidayOverrides(plans, week));
  const leaves = resolveLeaveDays(plans, week);
  return leaves.length ? applyLeave(plan, leaves) : plan;
}

export function resolveStoredTarget(plans: WorkPlans, week: string): number {
  const target = plans.weekTargets?.[week];
  return target === undefined ? weeklyTarget(resolveStoredPlan(plans, week))
    : Math.max(0, target - leaveSeconds(plans.defaultPlan, resolveLeaveDays(plans, week), resolveHalfLeaveDays(plans, week)));
}

export function changeWeekPlan(plans: WorkPlans, week: string, plan: WorkPlan | null, completed: readonly (number | null)[] = [], targetSeconds?: number, leaveDays = resolveLeaveDays(plans, week), halfLeaveDays = resolveHalfLeaveDays(plans, week)): WorkPlans {
  if (!isPlanWeek(week) || (plan !== null && !readWeekPlan(plan)) ||
    !readLeaveDays(leaveDays) || !readLeaveDays(halfLeaveDays) || hasLeaveConflict(leaveDays, halfLeaveDays) ||
    (targetSeconds !== undefined && (!Number.isSafeInteger(targetSeconds) || targetSeconds < 0))) throw new Error(ui.validationErrors.workPlan);
  const previous = resolveStoredPlan(plans, week);
  const reset = plan === null;
  const userLocked = reset ? NO_PLAN_DAYS : resolveUserLockedDays(plans, week);
  const previousLeaves = resolveLeaveDays(plans, week);
  const previousHalfLeaves = resolveHalfLeaveDays(plans, week);
  const baseline = weekBaselineLeaves(plans.defaultPlan, week);
  const baselinePlan = weekBaselinePlan(plans.defaultPlan, week);
  if (reset) {
    leaveDays = Array.from({ length: WORKING_DAY_COUNT }, (_, day) =>
      completed[day] != null ? previousLeaves.includes(day) : baseline.full.includes(day),
    ).flatMap((active, day) => active ? [day] : []);
    halfLeaveDays = Array.from({ length: WORKING_DAY_COUNT }, (_, day) =>
      completed[day] != null ? previousHalfLeaves.includes(day) : baseline.half.includes(day) && !leaveDays.includes(day),
    ).flatMap((active, day) => active ? [day] : []);
  }
  if (previous.some((_, day) => completed[day] != null &&
      (previousLeaves.includes(day) !== leaveDays.includes(day) || previousHalfLeaves.includes(day) !== halfLeaveDays.includes(day))))
    throw new Error(ui.validationErrors.completedDay);
  leaveDays = leaveDays.filter(day => !userLocked.includes(day) || previousLeaves.includes(day));
  halfLeaveDays = halfLeaveDays.filter(day => !leaveDays.includes(day) && (!userLocked.includes(day) || previousHalfLeaves.includes(day)));
  const holidayOverrides = [
    ...baseline.full.filter(day => !leaveDays.includes(day)),
    ...baseline.half.filter(day => !halfLeaveDays.includes(day)),
  ].sort((left, right) => left - right);
  plan = preserveCompletedPlan(applyLeave(plan ?? baselinePlan, leaveDays), previous,
    previous.map((_, day) => completed[day] != null || userLocked.includes(day) ? 0 : null));
  const storedLeaves = leaveDays.filter(day => !baseline.full.includes(day));
  const storedHalfLeaves = halfLeaveDays.filter(day => !baseline.half.includes(day));
  const matchesBaselineLeaves = sameDayList(leaveDays, baseline.full) && sameDayList(halfLeaveDays, baseline.half) && !holidayOverrides.length;
  const weekOverrides = { ...plans.weekOverrides };
  if (samePlan(plan, baselinePlan) && !userLocked.length && !storedHalfLeaves.length && !holidayOverrides.length) delete weekOverrides[week];
  else weekOverrides[week] = plan;
  const nextTarget = targetSeconds ?? (reset ? referenceWeekTarget(plans.defaultPlan, leaveDays, halfLeaveDays)
    : resolveStoredTarget(plans, week) + weeklyTarget(plan) - weeklyTarget(previous));
  const weekTargets = { ...plans.weekTargets };
  if (nextTarget === weeklyTarget(plan) && ((!leaveDays.length && !halfLeaveDays.length) || matchesBaselineLeaves)) delete weekTargets[week];
  else weekTargets[week] = nextTarget + leaveSeconds(plans.defaultPlan, leaveDays, halfLeaveDays);
  const weekLeaves = { ...plans.weekLeaves };
  if (storedLeaves.length) weekLeaves[week] = storedLeaves;
  else delete weekLeaves[week];
  const weekHalfLeaves = { ...plans.weekHalfLeaves };
  if (storedHalfLeaves.length) weekHalfLeaves[week] = storedHalfLeaves;
  else delete weekHalfLeaves[week];
  const weekHolidayOverrides = { ...plans.weekHolidayOverrides };
  if (holidayOverrides.length) weekHolidayOverrides[week] = holidayOverrides;
  else delete weekHolidayOverrides[week];
  const weekZeroOpenDays = { ...plans.weekZeroOpenDays };
  const previousZeroOpenDays = resolveZeroOpenDays(plans, week);
  const zeroOpenDays = plan.flatMap((minutes, day) => minutes === 0 && !leaveDays.includes(day) && !halfLeaveDays.includes(day) &&
    isOpenPlanDay(previous, day, previousZeroOpenDays) && (!reset || completed[day] != null || userLocked.includes(day)) ? [day] : []);
  if (zeroOpenDays.length) weekZeroOpenDays[week] = zeroOpenDays;
  else delete weekZeroOpenDays[week];
  const weekLockedDays = { ...plans.weekLockedDays };
  if (reset) delete weekLockedDays[week];
  const weekTimes = { ...plans.weekTimes };
  if (reset) {
    const preserved = Object.fromEntries(Object.entries(resolveWeekTimes(plans, week)).filter(([day]) => completed[Number(day)] != null));
    if (Object.keys(preserved).length) weekTimes[week] = preserved;
    else delete weekTimes[week];
  }
  const { weekTargets: _, weekLeaves: __, weekHalfLeaves: _h, weekHolidayOverrides: _ho, weekZeroOpenDays: ___, weekLockedDays: ____, weekTimes: _____, ...rest } = plans;
  return { ...rest, weekOverrides, ...(Object.keys(weekTargets).length ? { weekTargets } : {}),
    ...(Object.keys(weekLeaves).length ? { weekLeaves } : {}),
    ...(Object.keys(weekHalfLeaves).length ? { weekHalfLeaves } : {}),
    ...(Object.keys(weekHolidayOverrides).length ? { weekHolidayOverrides } : {}),
    ...(Object.keys(weekZeroOpenDays).length ? { weekZeroOpenDays } : {}),
    ...(Object.keys(weekLockedDays).length ? { weekLockedDays } : {}),
    ...(Object.keys(weekTimes).length ? { weekTimes } : {}) };
}

export function changeDefaultPlan(plans: WorkPlans, defaultPlan: WorkPlan, week?: string, completed: readonly (number | null)[] = []): WorkPlans {
  if (!readDayPlan(defaultPlan)) throw new Error(ui.validationErrors.defaultPlan);
  const weekOverrides = { ...plans.weekOverrides };
  const weekTargets = { ...plans.weekTargets };
  const weekZeroOpenDays = { ...plans.weekZeroOpenDays };
  if (week) {
    const prevBaseline = weekBaselineLeaves(plans.defaultPlan, week);
    const nextBaseline = weekBaselineLeaves(defaultPlan, week);
    const overrides = resolveHolidayOverrides(plans, week);
    const leaves = [...new Set([
      ...resolveLeaveDays(plans, week),
      ...nextBaseline.full.filter(day => completed[day] == null && !prevBaseline.full.includes(day) && !overrides.includes(day)),
    ])];
    const halfLeaves = [...new Set([
      ...resolveHalfLeaveDays(plans, week),
      ...nextBaseline.half.filter(day => completed[day] == null && !prevBaseline.half.includes(day) && !overrides.includes(day)),
    ])].filter(day => !leaves.includes(day));
    const previous = resolveStoredPlan(plans, week);
    const zeroOpenDays = resolveZeroOpenDays(plans, week);
    const userLocked = resolveUserLockedDays(plans, week);
    const customRemainingDays = previous.some((minutes, day) => completed[day] == null && !userLocked.includes(day) && !leaves.includes(day) &&
      (minutes !== (halfLeaves.includes(day) ? halfLeaveWorkMinutes(plans.defaultPlan[day]) : plans.defaultPlan[day]) || zeroOpenDays.includes(day)));
    const previousTarget = resolveStoredTarget(plans, week);
    const customTarget = previousTarget !== referenceWeekTarget(plans.defaultPlan, resolveLeaveDays(plans, week), resolveHalfLeaveDays(plans, week));
    if (!customRemainingDays && !customTarget) {
      const nextWeekTemplate = defaultPlan.map((minutes, day) =>
        halfLeaves.includes(day) ? halfLeaveWorkMinutes(minutes) : minutes) as unknown as WorkPlan;
      weekOverrides[week] = preserveCompletedPlan(applyLeave(nextWeekTemplate, leaves), previous,
        previous.map((_, day) => completed[day] != null || userLocked.includes(day) ? 0 : null));
      const nextTarget = referenceWeekTarget(defaultPlan, leaves, halfLeaves);
      const matchesBaselineLeaves = sameDayList(leaves, nextBaseline.full) && sameDayList(halfLeaves, nextBaseline.half) && !overrides.length;
      if (nextTarget === weeklyTarget(weekOverrides[week]) && ((!leaves.length && !halfLeaves.length) || matchesBaselineLeaves)) delete weekTargets[week];
      else weekTargets[week] = weeklyTarget(defaultPlan);
    } else {
      weekOverrides[week] = previous;
      const grossTarget = plans.weekTargets?.[week] ?? previousTarget + leaveSeconds(plans.defaultPlan, resolveLeaveDays(plans, week), resolveHalfLeaveDays(plans, week));
      const nextTarget = Math.max(0, grossTarget - leaveSeconds(defaultPlan, leaves, halfLeaves));
      if (!leaves.length && !halfLeaves.length && nextTarget === weeklyTarget(previous)) delete weekTargets[week];
      else weekTargets[week] = grossTarget;
    }
  }
  for (const [key, days] of Object.entries(weekZeroOpenDays)) {
    const plan = weekOverrides[key] ?? weekBaselinePlan(defaultPlan, key);
    const remaining = days.filter(day => plan[day] === 0);
    if (remaining.length) weekZeroOpenDays[key] = remaining;
    else delete weekZeroOpenDays[key];
  }
  return {
    defaultPlan,
    ...(plans.independentWeek ? { independentWeek: plans.independentWeek } : {}),
    weekOverrides: Object.fromEntries(Object.entries(weekOverrides)
      .filter(([key, plan]) => resolveUserLockedDays(plans, key).length || (plans.weekHalfLeaves?.[key]?.length ?? 0) > 0 || (plans.weekHolidayOverrides?.[key]?.length ?? 0) > 0 || !samePlan(plan, weekBaselinePlan(defaultPlan, key)))),
    ...(Object.keys(weekTargets).length ? { weekTargets } : {}),
    ...(plans.weekLeaves ? { weekLeaves: plans.weekLeaves } : {}),
    ...(plans.weekHalfLeaves ? { weekHalfLeaves: plans.weekHalfLeaves } : {}),
    ...(plans.weekHolidayOverrides ? { weekHolidayOverrides: plans.weekHolidayOverrides } : {}),
    ...(plans.weekLockedDays ? { weekLockedDays: plans.weekLockedDays } : {}),
    ...(plans.weekTimes ? { weekTimes: plans.weekTimes } : {}),
    ...(Object.keys(weekZeroOpenDays).length ? { weekZeroOpenDays } : {}),
  };
}

export function setDayMinutes(plan: WorkPlan, day: number, minutes: number): WorkPlan {
  if (!Number.isInteger(day) || day < 0 || day >= WORKING_DAY_COUNT) throw new Error(ui.validationErrors.planDay);
  const next = readWeekPlan(plan.map((value, index) => index === day ? minutes : value));
  if (!next) throw new Error(ui.validationErrors.dayDuration(PLAN_LIMITS.maxDailyMinutes / 60));
  return next;
}

export function weeklyTarget(plan: readonly number[]): number {
  return plan.reduce((sum, minutes) => sum + Math.round(minutes * 60), 0);
}

function preserveCompletedPlan(plan: WorkPlan, previous: WorkPlan, completed: readonly (number | null)[]): WorkPlan {
  return plan.map((minutes, day) => completed[day] != null ? previous[day] : minutes) as unknown as WorkPlan;
}

export function isPlanWeek(value: unknown): value is string {
  return isDateKey(value) && weekday(value) === 0;
}

export function targetExitAt(firstEntry: number | null, targetSeconds: number | null): number | null {
  return firstEntry !== null && targetSeconds !== null ? firstEntry + targetSeconds * 1000 : null;
}

export type PlanDay = { date: string; state: DayState; recordedSeconds: number | null; records?: readonly unknown[] };

export function lockedDays(days: readonly PlanDay[], week: string, today: string): boolean[] {
  const locked = Array(7).fill(false) as boolean[];
  for (const day of days) {
    if (weekStart(day.date) === week && day.date < today && (day.records?.length || day.recordedSeconds !== null))
      locked[weekday(day.date)] = true;
  }
  return locked;
}

// Plan persistence checks only nullability. Zero marks a locked day with unknown duration;
// arithmetic always uses completedDaySeconds instead.
export function planProtectionMarkers(days: readonly PlanDay[], week: string, today: string): (number | null)[] {
  const markers: (number | null)[] = Array(7).fill(null);
  const completed: (number | null)[] = Array(7).fill(null);
  const locked = Array(7).fill(false) as boolean[];
  for (let i = 0; i < days.length; i++) {
    const day = days[i];
    if (weekStart(day.date) !== week || day.date >= today) continue;
    const wd = weekday(day.date);
    if (day.records?.length || day.recordedSeconds !== null) locked[wd] = true;
    if (day.recordedSeconds !== null && (day.state === "recorded" || day.state === "uncertain")) {
      completed[wd] = day.recordedSeconds;
    }
  }
  for (let day = 0; day < 7; day++) {
    if (locked[day]) markers[day] = completed[day] ?? 0;
  }
  return markers;
}

export function completedDaySeconds(days: readonly PlanDay[], week: string, today: string): (number | null)[] {
  const completed: (number | null)[] = Array(7).fill(null);
  for (const day of days) {
    if (weekStart(day.date) === week && day.date < today && day.recordedSeconds !== null &&
      (day.state === "recorded" || day.state === "uncertain"))
      completed[weekday(day.date)] = day.recordedSeconds;
  }
  return completed;
}

function buildPlanAdjustmentDays(
  locked: readonly boolean[],
  workingDays: readonly boolean[],
  week: string,
  today: string,
  uncertainByDate: ReadonlyMap<string, boolean>,
  userLockedDays: readonly number[],
): boolean[] {
  const dates = weekDates(week);
  const eligible = Array<boolean>(7);
  for (let index = 0; index < 7; index++) {
    const date = dates[index];
    eligible[index] =
      date >= today &&
      workingDays[index] &&
      !locked[index] &&
      !userLockedDays.includes(index) &&
      !uncertainByDate.get(date);
  }
  return eligible;
}

export function planAdjustmentDays(days: readonly PlanDay[], plan: WorkPlan, week: string, today: string, zeroOpenDays: readonly number[] = [], userLockedDays: readonly number[] = []): boolean[] {
  const locked = lockedDays(days, week, today);
  const workingDays = plan.map((_, day) => isOpenPlanDay(plan, day, zeroOpenDays));
  const uncertainByDate = new Map<string, boolean>();
  for (let i = 0; i < days.length; i++) {
    const day = days[i];
    if (!uncertainByDate.has(day.date)) uncertainByDate.set(day.date, day.state === "uncertain");
  }
  return buildPlanAdjustmentDays(locked, workingDays, week, today, uncertainByDate, userLockedDays);
}

export function distributeRequiredSeconds(
  required: readonly number[], eligible: readonly boolean[], balance: number,
  autoReduceSurplus: boolean = WORK_PLAN_POLICY.autoReduceSurplus,
) {
  const seconds = [...required];
  if (balance > 0 || autoReduceSurplus) {
    for (let day = seconds.length - 1; day >= 0; day--) {
      if (!eligible[day]) continue;
      const next = Math.max(0, Math.min(PLAN_LIMITS.maxDailyMinutes * 60, seconds[day] + balance));
      balance -= next - seconds[day];
      seconds[day] = next;
    }
  }
  return { seconds, unallocatedSeconds: balance };
}

export function resolveWeekPlan(days: readonly PlanDay[], plan: WorkPlan, today: string, partial = false, targetSeconds = weeklyTarget(plan), zeroOpenDays: readonly number[] = [], autoReduceSurplus: boolean = WORK_PLAN_POLICY.autoReduceSurplus, userLockedDays: readonly number[] = [], balanceMode: "automatic" | "manual" = "automatic") {
  const week = weekStart(days[0]?.date ?? today);
  const completed: (number | null)[] = Array(7).fill(null);
  const locked = Array(7).fill(false) as boolean[];
  const firstDayIndexByWeekday = [-1, -1, -1, -1, -1, -1, -1];
  const dayWeekdays = new Array<number>(days.length);
  const uncertainByDate = new Map<string, boolean>();
  let todayIndex = -1;

  for (let i = 0; i < days.length; i++) {
    const day = days[i];
    const wd = weekday(day.date);
    dayWeekdays[i] = wd;
    if (todayIndex === -1 && day.date === today) todayIndex = i;
    if (!uncertainByDate.has(day.date)) uncertainByDate.set(day.date, day.state === "uncertain");
    if (weekStart(day.date) === week) {
      if (firstDayIndexByWeekday[wd] === -1) firstDayIndexByWeekday[wd] = i;
      if (day.date < today) {
        if (day.records?.length || day.recordedSeconds !== null) locked[wd] = true;
        if (day.recordedSeconds !== null && (day.state === "recorded" || day.state === "uncertain")) {
          completed[wd] = day.recordedSeconds;
        }
      }
    }
  }

  const workingDays = plan.map((_, day) => isOpenPlanDay(plan, day, zeroOpenDays));
  const eligible = buildPlanAdjustmentDays(locked, workingDays, week, today, uncertainByDate, userLockedDays);
  let required = plan.map(minutes => Math.round(minutes * 60));
  let previousDaysBalance = 0;
  for (let index = 0; index < completed.length; index++) {
    const seconds = completed[index];
    if (seconds !== null) previousDaysBalance += required[index] - seconds;
  }
  const balanceSeconds = targetSeconds - weeklyTarget(plan) + previousDaysBalance;
  let unallocatedSeconds = balanceSeconds;
  if (!partial && balanceMode === "automatic") {
    const distribution = distributeRequiredSeconds(required, eligible, unallocatedSeconds, autoReduceSurplus);
    required = distribution.seconds;
    unallocatedSeconds = distribution.unallocatedSeconds;
  }
  const targets = dayWeekdays.map(wd => required[wd]);
  const dailySeconds = todayIndex === -1 ? 0 : targets[todayIndex];
  const blocked = partial;
  const todayWeekday = weekday(today);
  const exitGoal = !partial && todayIndex !== -1 && workingDays[todayWeekday] && days[todayIndex].state !== "uncertain"
    ? dailySeconds : null;
  const catchUp = exitGoal !== null && !blocked && previousDaysBalance > 0 && balanceSeconds > 0
    ? catchUpGoal(Math.round(plan[todayWeekday] * 60), balanceSeconds, days[todayIndex].recordedSeconds)
    : null;
  const displaySeconds = plan.map((minutes, index) => {
    if (completed[index] !== null) return completed[index]!;
    const dayIndex = firstDayIndexByWeekday[index];
    return dayIndex === -1 ? Math.round(minutes * 60) : targets[dayIndex];
  });
  let projectedWeeklySeconds = 0;
  for (let i = 0; i < displaySeconds.length; i++) projectedWeeklySeconds += displaySeconds[i];
  return { targets, workingDays, completed, locked, eligible, displaySeconds, unallocatedSeconds, projectedWeeklySeconds, weeklySeconds: targetSeconds, blocked, exitGoal, catchUp };
}

function catchUpGoal(plannedSeconds: number, deficitSeconds: number, recordedSeconds: number | null) {
  const requiredSeconds = plannedSeconds + deficitSeconds;
  const goalSeconds = Math.min(requiredSeconds, PLAN_LIMITS.maxDailyMinutes * 60);
  const remainingSeconds = requiredSeconds - goalSeconds;
  const recordedExtraSeconds = recordedSeconds !== null && recordedSeconds >= requiredSeconds
    ? recordedSeconds - requiredSeconds
    : null;
  return { goalSeconds, deficitSeconds, remainingSeconds, recordedExtraSeconds };
}

export function projectCatchUp(goal: ReturnType<typeof catchUpGoal> | null, liveTotalSeconds: number | null) {
  if (goal === null) return null;
  const { recordedExtraSeconds, ...details } = goal;
  const closed = recordedExtraSeconds !== null;
  const requiredSeconds = goal.goalSeconds + goal.remainingSeconds;
  let estimate: "closed" | "plan-limit" | null = null;
  if (!closed && liveTotalSeconds !== null && liveTotalSeconds >= goal.goalSeconds) {
    estimate = liveTotalSeconds >= requiredSeconds ? "closed" : "plan-limit";
  }
  const recordedExtra = recordedExtraSeconds ?? 0;
  const liveExtra = (liveTotalSeconds ?? 0) - requiredSeconds;
  const extra = liveExtra > recordedExtra ? { seconds: liveExtra, estimated: true }
    : recordedExtra > 0 ? { seconds: recordedExtra, estimated: false }
    : null;
  return { ...details, closed, estimate, extra };
}

export function editRequiredMinutes(plan: WorkPlan, resolved: ReturnType<typeof resolveWeekPlan>, updates: readonly { day: number; minutes: number }[], defaultPlan = DEFAULT_WORK_PLAN, leaveDays: readonly number[] = [], halfLeaveDays: readonly number[] = []) {
  for (const { day, minutes } of updates) {
    setDayMinutes(plan, day, minutes);
    if (resolved.locked[day]) throw new Error(ui.validationErrors.completedDay);
  }
  if (updates.every(({ day, minutes }) => minutes === 0 ? leaveDays.includes(day)
    : !leaveDays.includes(day) && Math.round(minutes * 60) === resolved.displaySeconds[day])) {
    return { plan, targetSeconds: resolved.weeklySeconds, leaveDays: [...leaveDays], halfLeaveDays: [...halfLeaveDays] };
  }
  let next = readWeekPlan(plan.map((minutes, day) => day < WORKING_DAY_COUNT && !resolved.locked[day]
    ? resolved.displaySeconds[day] / 60 : minutes))!;
  let targetSeconds = resolved.weeklySeconds;
  const leaves = new Set(leaveDays);
  const halfLeaves = new Set(halfLeaveDays);
  for (const { day, minutes } of updates) {
    const previous = next[day];
    next = setDayMinutes(next, day, minutes);
    if (minutes === 0 && !leaves.has(day)) {
      leaves.add(day);
      const alreadyCredited = halfLeaves.delete(day) ? halfLeaveAllowanceMinutes(defaultPlan[day]) : 0;
      targetSeconds -= (defaultPlan[day] - alreadyCredited) * 60;
    } else if (minutes > 0 && leaves.delete(day)) {
      halfLeaves.delete(day);
      targetSeconds += Math.round(minutes * 60);
    } else if (minutes > 0) {
      targetSeconds += Math.round(minutes * 60) - Math.round(previous * 60);
    }
  }
  return {
    plan: next,
    targetSeconds: Math.max(0, targetSeconds),
    leaveDays: [...leaves].sort((left, right) => left - right),
    halfLeaveDays: [...halfLeaves].sort((left, right) => left - right),
  };
}

export function completeWeekPlan(plan: WorkPlan, defaultPlan: WorkPlan, resolved: ReturnType<typeof resolveWeekPlan>, mode: "equal" | "last", leaveDays: readonly number[] = [], halfLeaveDays: readonly number[] = []): WorkPlan | null {
  const next = [...resolved.displaySeconds];
  let difference = referenceWeekTarget(defaultPlan, leaveDays, halfLeaveDays) - resolved.projectedWeeklySeconds;
  const recipients = plan.flatMap((_, day) => resolved.eligible[day] && !leaveDays.includes(day) ? [day] : []);
  if (mode === "last") recipients.reverse();
  while (difference !== 0) {
    let changed = false;
    for (const day of recipients) {
      const capacity = difference > 0 ? PLAN_LIMITS.maxDailyMinutes * 60 - next[day] : next[day];
      const limit = mode === "equal" ? PLAN_LIMITS.stepMinutes * 60 : capacity;
      const amount = Math.min(Math.abs(difference), capacity, limit);
      const step = difference > 0 ? amount : -amount;
      if (step === 0) continue;
      next[day] += step;
      difference -= step;
      changed = true;
      if (difference === 0) break;
    }
    if (!changed) return null;
  }
  return readWeekPlan(plan.map((minutes, day) => resolved.locked[day] ? minutes : next[day] / 60));
}

export function missingPastWorkdays(
  days: readonly PlanDay[],
  week: string,
  today: string,
  leaveDays: readonly number[] = [],
  userLockedDays: readonly number[] = [],
): string[] {
  if (!isPlanWeek(week) || week !== weekStart(today)) return [];
  const dates = new Set<string>();
  for (const day of days) {
    if (weekStart(day.date) !== week || day.date >= today) continue;
    const index = weekday(day.date);
    if (index >= WORKING_DAY_COUNT || day.state !== "missing") continue;
    if (day.records?.length || day.recordedSeconds !== null) continue;
    if (leaveDays.includes(index) || userLockedDays.includes(index)) continue;
    dates.add(day.date);
  }
  return [...dates].sort();
}

export function markLeaveDays(
  plan: WorkPlan,
  targetSeconds: number,
  daysToMark: readonly number[],
  defaultPlan: WorkPlan = DEFAULT_WORK_PLAN,
  leaveDays: readonly number[] = [],
  locked: readonly boolean[] = [],
  userLockedDays: readonly number[] = [],
  halfLeaveDays: readonly number[] = [],
): { plan: WorkPlan; targetSeconds: number; leaveDays: number[]; halfLeaveDays: number[] } {
  for (const day of daysToMark) {
    if (!Number.isInteger(day) || day < 0 || day >= WORKING_DAY_COUNT)
      throw new Error(ui.validationErrors.planDay);
    if (locked[day] || (userLockedDays.includes(day) && !leaveDays.includes(day)))
      throw new Error(ui.validationErrors.completedDay);
  }
  let nextPlan = plan;
  let nextTarget = targetSeconds;
  const leaves = new Set(leaveDays);
  const halfLeaves = new Set(halfLeaveDays);
  for (const day of daysToMark) {
    if (leaves.has(day)) continue;
    leaves.add(day);
    const alreadyCredited = halfLeaves.delete(day) ? halfLeaveAllowanceMinutes(defaultPlan[day]) : 0;
    nextPlan = setDayMinutes(nextPlan, day, 0);
    nextTarget -= Math.max(0, defaultPlan[day] - alreadyCredited) * 60;
  }
  return {
    plan: nextPlan,
    targetSeconds: Math.max(0, nextTarget),
    leaveDays: [...leaves].sort((left, right) => left - right),
    halfLeaveDays: [...halfLeaves].sort((left, right) => left - right),
  };
}

export function setDayLeaveMode(
  plan: WorkPlan,
  targetSeconds: number,
  day: number,
  mode: DayLeaveMode,
  defaultPlan: WorkPlan = DEFAULT_WORK_PLAN,
  leaveDays: readonly number[] = [],
  halfLeaveDays: readonly number[] = [],
  locked: readonly boolean[] = [],
  userLockedDays: readonly number[] = [],
): { plan: WorkPlan; targetSeconds: number; leaveDays: number[]; halfLeaveDays: number[] } {
  if (!Number.isInteger(day) || day < 0 || day >= WORKING_DAY_COUNT)
    throw new Error(ui.validationErrors.planDay);
  if (locked[day] || userLockedDays.includes(day))
    throw new Error(ui.validationErrors.completedDay);
  if (mode === "half" && defaultPlan[day] <= 0)
    throw new Error(ui.validationErrors.planDay);

  const leaves = new Set(leaveDays);
  const halfLeaves = new Set(halfLeaveDays);
  leaves.delete(day);
  halfLeaves.delete(day);
  if (mode === "full") leaves.add(day);
  else if (mode === "half") halfLeaves.add(day);

  const oldAllowance = leaveDays.includes(day) ? defaultPlan[day]
    : halfLeaveDays.includes(day) ? halfLeaveAllowanceMinutes(defaultPlan[day]) : 0;
  const newAllowance = mode === "full" ? defaultPlan[day]
    : mode === "half" ? halfLeaveAllowanceMinutes(defaultPlan[day]) : 0;
  const nextMinutes = mode === "full" ? 0
    : mode === "half" ? halfLeaveWorkMinutes(defaultPlan[day])
    : defaultPlan[day] || DEFAULT_WORK_PLAN[day];
  const targetDelta = mode === "work" && leaveDays.includes(day) && defaultPlan[day] === 0
    ? nextMinutes * 60
    : (oldAllowance - newAllowance) * 60;

  const nextPlan = setDayMinutes(plan, day, nextMinutes);
  const nextTarget = Math.max(0, targetSeconds + targetDelta);
  return {
    plan: nextPlan,
    targetSeconds: nextTarget,
    leaveDays: [...leaves].sort((left, right) => left - right),
    halfLeaveDays: [...halfLeaves].sort((left, right) => left - right),
  };
}

export function applyWeekSchedule(
  plans: WorkPlans,
  week: string,
  next: {
    plan: WorkPlan;
    completed?: readonly (number | null)[];
    targetSeconds: number;
    leaveDays: readonly number[];
    halfLeaveDays?: readonly number[];
    times: WeekTimes;
  },
): WorkPlans {
  const completed = next.completed ?? [];
  let updated = changeWeekPlan(
    plans,
    week,
    next.plan,
    completed,
    next.targetSeconds,
    next.leaveDays,
    next.halfLeaveDays ?? resolveHalfLeaveDays(plans, week),
  );
  const userLocked = resolveUserLockedDays(updated, week);
  const existingTimes = resolveWeekTimes(updated, week);
  for (let day = 0; day < WORKING_DAY_COUNT; day++) {
    if (completed[day] != null || userLocked.includes(day)) continue;
    const nextTime = next.leaveDays.includes(day) ? undefined : next.times[day];
    const currentTime = existingTimes[day];
    if (nextTime === undefined) {
      if (currentTime !== undefined) updated = changeWeekTime(updated, week, day, null);
    } else if (!currentTime || currentTime.anchor !== nextTime.anchor || currentTime.minute !== nextTime.minute) {
      updated = changeWeekTime(updated, week, day, nextTime);
    }
  }
  return updated;
}

export function personalWeekLeaveDays(
  defaultPlan: WorkPlan,
  week: string,
  leaveDays: readonly number[],
): number[] {
  const baselineFull = weekBaselineLeaves(defaultPlan, week).full;
  return [...new Set(leaveDays)]
    .filter(
      (day) =>
        Number.isInteger(day) &&
        day >= 0 &&
        day < WORKING_DAY_COUNT &&
        !baselineFull.includes(day),
    )
    .sort((left, right) => left - right);
}

export function findLeavePassageConflicts(
  days: readonly PlanDay[],
  week: string,
  leaveDays: readonly number[],
  defaultPlan: WorkPlan,
): { date: string; day: number }[] {
  if (!isPlanWeek(week)) return [];
  const personal = new Set(personalWeekLeaveDays(defaultPlan, week, leaveDays));
  if (personal.size === 0) return [];
  const seenDays = new Map<number, string>();
  for (const day of days) {
    if (weekStart(day.date) !== week) continue;
    const wd = weekday(day.date);
    if (!personal.has(wd) || seenDays.has(wd)) continue;
    if (day.records?.length || day.recordedSeconds !== null) {
      seenDays.set(wd, day.date);
    }
  }
  return [...seenDays.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([day, date]) => ({ date, day }));
}

export function clearConflictingLeaveDays(
  plans: WorkPlans,
  week: string,
  daysToClear: readonly number[],
  completed: readonly (number | null)[] = [],
): WorkPlans {
  if (!isPlanWeek(week)) throw new Error(ui.validationErrors.workPlan);
  for (const day of daysToClear) {
    if (!Number.isInteger(day) || day < 0 || day >= WORKING_DAY_COUNT) {
      throw new Error(ui.validationErrors.planDay);
    }
  }
  const currentLeaves = resolveLeaveDays(plans, week);
  const baseline = weekBaselineLeaves(plans.defaultPlan, week);
  const userLocked = resolveUserLockedDays(plans, week);
  const removable = [...new Set(daysToClear)]
    .filter(
      (day) =>
        currentLeaves.includes(day) &&
        !baseline.full.includes(day) &&
        !userLocked.includes(day),
    )
    .sort((left, right) => left - right);
  if (removable.length === 0) return plans;

  let currentPlan = resolveStoredPlan(plans, week);
  let currentTarget = resolveStoredTarget(plans, week);
  let leaves: number[] = [...currentLeaves];
  let halfLeaves: number[] = [...resolveHalfLeaveDays(plans, week)];

  for (const day of removable) {
    const mode: DayLeaveMode = baseline.half.includes(day) ? "half" : "work";
    const next = setDayLeaveMode(
      currentPlan,
      currentTarget,
      day,
      mode,
      plans.defaultPlan,
      leaves,
      halfLeaves,
      [],
      userLocked,
    );
    currentPlan = next.plan;
    currentTarget = next.targetSeconds;
    leaves = next.leaveDays;
    halfLeaves = next.halfLeaveDays;
  }

  const sanitizedCompleted = completed.map((value, idx) =>
    removable.includes(idx) ? null : value,
  );
  return changeWeekPlan(
    plans,
    week,
    currentPlan,
    sanitizedCompleted,
    currentTarget,
    leaves,
    halfLeaves,
  );
}
