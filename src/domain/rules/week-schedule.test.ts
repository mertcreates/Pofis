import { expect, test } from "bun:test";
import { loadPlans, savePlans } from "@/lib/plan-storage.js";
import { workPlanStorage } from "@/data/work-plans";
import { previewWeekSchedule, resetScheduleDay } from "./week-schedule";
import {
  changeDefaultPlan,
  changeIndependentWeek,
  changeWeekPlan,
  completeWeekPlan,
  DEFAULT_WORK_PLAN,
  emptyWorkPlans,
  readIndependentWeek,
  readWorkPlans,
  resolveWeekPlan,
  type IndependentWeekPlan,
  type PlanDay,
} from "./work-plan";

const days: PlanDay[] = Array.from({ length: 7 }, (_, day) => ({
  date: `2026-11-${9 + day < 10 ? "0" : ""}${9 + day}`,
  state: day < 2 ? "recorded" : "future",
  recordedSeconds: day < 2 ? 8 * 3600 : null,
}));
const resolved = resolveWeekPlan(days, DEFAULT_WORK_PLAN, "2026-11-11");

test("gün seçimi ve tamamlama diğer günleri, kullanıcı kilidini ve manuel dağıtım farkını korur", () => {
  {
    const before = JSON.stringify(resolved);
    const result = previewWeekSchedule(resolved, { 2: 7 * 3600 });
    expect(result.seconds).toEqual([28800, 28800, 25200, 28800, 28800, 0, 0]);
    expect(result.total).toBe(39 * 3600);
    expect(result.difference).toBe(3600);
    expect(JSON.stringify(resolved)).toBe(before);
  }
  {
    const result = previewWeekSchedule(resolved, { 2: 25200 });
    const context = { ...resolved, displaySeconds: result.seconds, projectedWeeklySeconds: result.total,
      eligible: resolved.eligible.map((value, day) => value && day !== 2) };
    expect(completeWeekPlan(DEFAULT_WORK_PLAN, DEFAULT_WORK_PLAN, context, "equal")?.slice(2,5)).toEqual([420,510,510]);
    expect(completeWeekPlan(DEFAULT_WORK_PLAN, DEFAULT_WORK_PLAN, context, "last")?.slice(2,5)).toEqual([420,480,540]);
  }
  {
    const source = days.map((day, index) => index === 0 ? { ...day, recordedSeconds: 21600 } : day);
    const manual = resolveWeekPlan(source, DEFAULT_WORK_PLAN, "2026-11-11", false, 144000, [], false, [], "manual");
    expect(manual.displaySeconds[4]).toBe(28800);
    expect(manual.unallocatedSeconds).toBe(7200);
    expect(resolveWeekPlan(source, DEFAULT_WORK_PLAN, "2026-11-11").displaySeconds[4]).toBe(36000);
  }
  {
    const source = resolveWeekPlan(days, [480,480,480,480,0,0,0], "2026-11-11", false, 115200, [], false, [3]);
    const result = previewWeekSchedule(source, { 2: 28800 });
    expect(result.seconds).toEqual([28800,28800,28800,28800,0,0,0]);
    expect(result.difference).toBe(0);
  }
});

test("kapasite sınırı, geçersiz taslak reddi, boş taslak ve fazla süre korunur", () => {
  expect(previewWeekSchedule(resolved, { 2: 57600, 3: 57600, 4: 57600 }).difference).toBe(-86400);
  expect(previewWeekSchedule(resolved, { 2: 0, 3: 0 }).difference).toBe(57600);
  for (const fixed of [{ 0: 0 }, { 2: 57601 }, { 2: -1 }, { 9: 0 }, { 2: NaN }])
    expect(() => previewWeekSchedule(resolved, fixed)).toThrow();
  expect(previewWeekSchedule(resolved, {}).seconds).toEqual(resolved.displaySeconds);
  const surplus = previewWeekSchedule(resolved, { 2: 32400 });
  expect(surplus.seconds.slice(2, 5)).toEqual([32400, 28800, 28800]);
  expect(surplus.difference).toBe(-3600);
});

const draft: IndependentWeekPlan = {
  plan: DEFAULT_WORK_PLAN,
  drafts: { 0: { anchor: "exit", entry: "09:00", exit: "16:00" }, 1: { anchor: "entry", entry: "14:0" } },
  leaveChanges: { 4: true },
  completion: { plan: [420, 510, 510, 480, 0, 0, 0], targetSeconds: 115200, leaveDays: [4], zeroOpenDays: [] },
};

test("dağıtım sonrası izinli günü sıfırlamak diğer günleri korur ve geçerli bir taslak kaydeder", () => {
  const reset = resetScheduleDay(draft, 4, { plan: DEFAULT_WORK_PLAN, leaveDays: [], zeroOpenDays: [] }, DEFAULT_WORK_PLAN);
  const saved = changeIndependentWeek(emptyWorkPlans(), { ...reset, plan: draft.plan });
  expect(readWorkPlans(saved).independentWeek).toEqual({
    ...draft,
    leaveChanges: {},
    completion: { plan: [420, 510, 510, 480, 480, 0, 0], targetSeconds: 144000, leaveDays: [], zeroOpenDays: [] },
  });
});

test("yeni hafta taslağı saat çiftini, eksik saati, izni ve açık dağıtımı yeniden yükler; gerçek planı değiştirmez", () => {
  const original = emptyWorkPlans();
  const changed = changeIndependentWeek(original, draft);
  expect(changed.defaultPlan).toEqual(DEFAULT_WORK_PLAN);
  expect(changed.weekOverrides).toEqual({});
  expect(original.independentWeek).toBeUndefined();
  expect(readWorkPlans(JSON.parse(JSON.stringify(changed))).independentWeek).toEqual(draft);
  expect(changeDefaultPlan(changed, [540, 540, 540, 540, 540, 0, 0], "2026-11-09").independentWeek).toEqual(draft);
  expect(changeWeekPlan(changed, "2026-11-09", null, []).independentWeek).toEqual(draft);
});

test("demo ve canlı taslaklar ayrı saklanır; manuel sıfırlama yeniden yüklemede de korunur", () => {
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  savePlans(workPlanStorage(storage, "demo"), changeIndependentWeek(emptyWorkPlans(), draft));
  expect(loadPlans(storage).independentWeek).toBeUndefined();
  expect(loadPlans(workPlanStorage(storage, "demo")).independentWeek).toEqual(draft);
  const reset: IndependentWeekPlan = { plan: DEFAULT_WORK_PLAN, drafts: {}, leaveChanges: {}, completion: null };
  savePlans(workPlanStorage(storage, "demo"), changeIndependentWeek(emptyWorkPlans(), reset));
  expect(loadPlans(workPlanStorage(storage, "demo")).independentWeek).toEqual(reset);
});

test("geçersiz taslak sınırda reddedilir; eski plan biçimi okunmaya devam eder", () => {
  expect(readWorkPlans(emptyWorkPlans())).toEqual(emptyWorkPlans());
  for (const input of [
    null,
    { ...draft, drafts: { 5: { anchor: "entry", entry: "09:00" } } },
    { ...draft, drafts: { 0: { anchor: "entry", entry: "24:00" } } },
    { ...draft, leaveChanges: { 0: "true" } },
    { ...draft, plan: [1000, 480, 480, 480, 480, 0, 0] },
    { ...draft, completion: { ...draft.completion, zeroOpenDays: [4] } },
  ]) {
    expect(readIndependentWeek(input)).toBeNull();
    expect(() => readWorkPlans({ ...emptyWorkPlans(), independentWeek: input })).toThrow();
  }
});
