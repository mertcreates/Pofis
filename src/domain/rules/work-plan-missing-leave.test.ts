import { expect, test } from "bun:test";
import { presentReport, type Report } from "../report";
import {
  DEFAULT_WORK_PLAN,
  changeDefaultPlan,
  changeWeekPlan,
  emptyWorkPlans,
  lockedDays,
  markLeaveDays,
  missingPastWorkdays,
  planProtectionMarkers,
  readDayPlan,
  resolveLeaveDays,
  resolveStoredPlan,
  resolveStoredTarget,
  resolveWeekPlan,
  type PlanDay,
} from "./work-plan";

const week = "2026-10-12";
const today = "2026-10-16";

test("missingPastWorkdays yalnız güncel haftadaki kayıtsız iş günlerini döner", () => {
  const days: PlanDay[] = [
    { date: "2026-10-14", state: "missing", recordedSeconds: null, records: [] },
    { date: "2026-10-12", state: "missing", recordedSeconds: null, records: [] },
    { date: "2026-10-12", state: "missing", recordedSeconds: null, records: [] },
    { date: "2026-10-13", state: "recorded", recordedSeconds: 28800, records: [{}] },
    { date: "2026-10-15", state: "uncertain", recordedSeconds: null, records: [{}] },
    { date: "2026-10-16", state: "awaiting-entry", recordedSeconds: null, records: [] },
    { date: "2026-10-17", state: "future", recordedSeconds: null, records: [] },
    { date: "2026-10-18", state: "future", recordedSeconds: null, records: [] },
  ];

  expect(missingPastWorkdays(days, week, today)).toEqual(["2026-10-12", "2026-10-14"]);
  expect(missingPastWorkdays(days, week, today, [0])).toEqual(["2026-10-14"]);
  expect(missingPastWorkdays(days, week, today, [], [2])).toEqual(["2026-10-12"]);
  expect(missingPastWorkdays(days, "2026-10-05", today)).toEqual([]);

  const edgeDays: PlanDay[] = [
    { date: "2026-10-12", state: "non-working", recordedSeconds: null, records: [] },
    { date: "2026-10-13", state: "missing", recordedSeconds: 0, records: [] },
    { date: "2026-10-14", state: "missing", recordedSeconds: null, records: [{}] },
    { date: "2026-10-17", state: "missing", recordedSeconds: null, records: [] },
  ];
  expect(missingPastWorkdays(edgeDays, week, "2026-10-18")).toEqual([]);
});

test("markLeaveDays izin günlerini sıfırlar, şablon karşılığını düşürür ve sınırları korur", () => {
  const single = markLeaveDays(DEFAULT_WORK_PLAN, 144000, [0]);
  expect(single.plan).toEqual([0, 480, 480, 480, 480, 0, 0]);
  expect(single.targetSeconds).toBe(115200);
  expect(single.leaveDays).toEqual([0]);

  const alternating = markLeaveDays(DEFAULT_WORK_PLAN, 144000, [0, 2]);
  expect(alternating.plan).toEqual([0, 480, 0, 480, 480, 0, 0]);
  expect(alternating.targetSeconds).toBe(86400);
  expect(alternating.leaveDays).toEqual([0, 2]);

  const idempotent = markLeaveDays(single.plan, single.targetSeconds, [0], DEFAULT_WORK_PLAN, single.leaveDays);
  expect(idempotent).toEqual(single);

  const customTemplate = readDayPlan([540, 540, 540, 540, 540, 0, 0])!;
  const custom = markLeaveDays(customTemplate, 165600, [1], customTemplate);
  expect(custom.targetSeconds).toBe(133200);
  expect(custom.leaveDays).toEqual([1]);

  const zeroTemplate = readDayPlan([480, 0, 480, 480, 480, 0, 0])!;
  const zeroDay = markLeaveDays(zeroTemplate, 115200, [1], zeroTemplate);
  expect(zeroDay.targetSeconds).toBe(115200);
  expect(zeroDay.leaveDays).toEqual([1]);

  const floored = markLeaveDays(DEFAULT_WORK_PLAN, 3600, [0]);
  expect(floored.targetSeconds).toBe(0);

  expect(() => markLeaveDays(DEFAULT_WORK_PLAN, 144000, [1], DEFAULT_WORK_PLAN, [], [false, true, false, false, false, false, false]))
    .toThrow("Tamamlanan");
  expect(() => markLeaveDays(DEFAULT_WORK_PLAN, 144000, [3], DEFAULT_WORK_PLAN, [], [], [3]))
    .toThrow("Tamamlanan");
  expect(() => markLeaveDays(DEFAULT_WORK_PLAN, 144000, [5])).toThrow("Geçersiz plan günü.");
});

test("markLeaveDays + changeWeekPlan diğer günlerin devrini dondurmaz, açığı kapatmayı açar ve şablon mirasını korur", () => {
  const wednesday = "2026-10-14";
  const now = Date.parse("2026-10-14T09:30:00+03:00");
  const report: Report = {
    person: { id: "self", name: "Fixture", title: "", unit: "" },
    from: "2026-10-12",
    to: "2026-10-18",
    fetchedAt: new Date(now).toISOString(),
    passages: [
      { date: "2026-10-13", time: "09:00:00", direction: "in" },
      { date: "2026-10-13", time: "16:00:00", direction: "out" },
      { date: "2026-10-14", time: "09:00:00", direction: "in" },
    ],
  };

  const initial = emptyWorkPlans();
  const before = presentReport(report, initial.defaultPlan, now, false);
  expect(before.blocked).toBe(false);
  expect(before.days[2].source.catchUp).toEqual({
    goalSeconds: 32400,
    deficitSeconds: 3600,
    remainingSeconds: 0,
    closed: false,
    estimate: null,
    extra: null,
  });
  expect(missingPastWorkdays(before.days, week, wednesday)).toEqual(["2026-10-12"]);

  const locked = lockedDays(before.days, week, wednesday);
  const marked = markLeaveDays(initial.defaultPlan, 144000, [0], initial.defaultPlan, [], locked);
  const completed = planProtectionMarkers(before.days, week, wednesday);
  const saved = changeWeekPlan(initial, week, marked.plan, completed, marked.targetSeconds, marked.leaveDays);

  expect(resolveStoredPlan(saved, week)).toEqual([0, 480, 480, 480, 480, 0, 0]);
  expect(resolveStoredTarget(saved, week)).toBe(115200);
  expect(resolveLeaveDays(saved, week)).toEqual([0]);

  const after = presentReport(report, resolveStoredPlan(saved, week), now, false, resolveStoredTarget(saved, week));
  expect(after.blocked).toBe(false);
  expect(after.days[0].state).toBe("non-working");
  expect(missingPastWorkdays(after.days, week, wednesday, resolveLeaveDays(saved, week))).toEqual([]);
  expect(after.days[2].source.catchUp).toEqual({
    goalSeconds: 32400,
    deficitSeconds: 3600,
    remainingSeconds: 0,
    closed: false,
    estimate: null,
    extra: null,
  });

  const resolved = resolveWeekPlan(after.days, resolveStoredPlan(saved, week), wednesday, false, resolveStoredTarget(saved, week));
  expect(resolved.displaySeconds.slice(0, 5)).toEqual([0, 25200, 28800, 28800, 32400]);

  const updatedTemplate = changeDefaultPlan(saved, readDayPlan([540, 540, 540, 540, 540, 0, 0])!, week, completed);
  expect(resolveLeaveDays(updatedTemplate, week)).toEqual([0]);
  expect(resolveStoredPlan(updatedTemplate, week)).toEqual([0, 480, 540, 540, 540, 0, 0]);
  expect(resolveStoredTarget(updatedTemplate, week)).toBe(129600);
});
