import { addDays, isDateKey, weekStart, weekday } from "./calendar";
import {
  getPublicHolidays,
  isPublicHolidayYearCovered,
  publicHolidayForDate,
  weekHolidayLeaveDays,
  type PublicHoliday,
} from "./public-holidays";
import {
  DEFAULT_WORK_PLAN,
  WORKING_DAY_COUNT,
  changeWeekPlan,
  clearConflictingLeaveDays,
  markLeaveDays,
  resolveHalfLeaveDays,
  resolveLeaveDays,
  resolveStoredPlan,
  resolveStoredTarget,
  resolveUserLockedDays,
  type WorkPlans,
} from "./work-plan";

export const KKYS_POLICY = Object.freeze({
  origin: "https://kkys.trt.net.tr",
  requestTimeoutMs: 30_000,
  cacheMs: 15 * 60_000,
  maxPages: 20,
  maxRedirectHops: 6,
});

export type AnnualLeaveStatusKind =
  | "approved"
  | "pending"
  | "cancelled"
  | "rejected"
  | "other";

export type AnnualLeaveCompTime = {
  earnedDays: number;
  usedDays: number;
  status: string;
  lastUseDate: string | null;
};

export type AnnualLeaveSummary = {
  entitlementBasisDate: string | null;
  seniorityYears: number;
  earnedDays: number;
  usedDays: number;
  pendingApprovalDays: number;
  remainingDays: number;
  plannedDays: number;
  remainingAfterPlannedDays: number;
  nextEarnDate: string | null;
  unionLeaveRemainingDays: number;
  compTime: AnnualLeaveCompTime;
};

export type AnnualLeaveRecord = {
  id: string;
  leaveType: string;
  requestedDate: string | null;
  startDate: string;
  endDate: string;
  days: number;
  status: AnnualLeaveStatusKind;
  statusLabel: string;
  isBulkAdjustment: boolean;
};

export type AnnualLeaveData = {
  fetchedAt: string;
  summary: AnnualLeaveSummary;
  records: AnnualLeaveRecord[];
};

export type AnnualLeaveDisconnectReason = "not-connected" | "kkys-session-expired";

export type AnnualLeaveApiResponse =
  | { connected: true; data: AnnualLeaveData }
  | {
      connected: false;
      reason: AnnualLeaveDisconnectReason;
      requiresUsername: boolean;
    };

export type LeavePlanSuggestion = {
  recordId: string;
  leaveType: string;
  status: "approved" | "pending";
  statusLabel: string;
  startDate: string;
  endDate: string;
  days: number;
  dates: string[];
};

export type SimulatedBreakDayKind = "leave" | "half-leave" | "holiday" | "weekend";

export type SimulatedBreakDay = {
  date: string;
  kind: SimulatedBreakDayKind;
  holidayName: string | null;
};

export type LeaveRangeSimulation = {
  startDate: string;
  endDate: string;
  calendarDays: number;
  workdays: number;
  halfHolidayDays: number;
  fullHolidayDays: number;
  offDays: number;
  leaveDaysUsed: number;
  remainingAfter: number;
  exceedsBalance: boolean;
  breakStart: string;
  breakEnd: string;
  totalBreakDays: number;
  days: SimulatedBreakDay[];
  holidays: { date: string; name: string; kind: "full" | "half" }[];
  uncoveredYears: number[];
};

export type LeaveBridgeOpportunity = {
  id: string;
  title: string;
  leaveStart: string;
  leaveEnd: string;
  breakStart: string;
  breakEnd: string;
  leaveDaysUsed: number;
  totalBreakDays: number;
  fitsBalance: boolean;
};

export type AnnualLeaveYearSummary = {
  year: string;
  annualDays: number;
  otherDays: number;
  activeCount: number;
  months: number[];
};

export type StaleLeavePlanEntry = {
  recordId: string;
  leaveType: string;
  status: "cancelled" | "rejected";
  statusLabel: string;
  startDate: string;
  endDate: string;
  dates: string[];
};

export type RecordPlanState =
  | { kind: "none" }
  | { kind: "in-plan"; removableDates: string[] }
  | { kind: "can-apply"; dates: string[]; removableDates: string[] }
  | { kind: "stale-in-plan"; removableDates: string[] };

const KKYS_DATE_RE = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/;

/** Parses KKYS `D.M.YYYY` / `DD.MM.YYYY` strings into strict ISO `YYYY-MM-DD`. */
export function parseKkysDate(raw: string): string | null {
  if (typeof raw !== "string") return null;
  const match = KKYS_DATE_RE.exec(raw.trim());
  if (!match) return null;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);
  if (year < 1900 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return null;
  }
  const iso = `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return isDateKey(iso) ? iso : null;
}

/** Parses Turkish formatted numbers (e.g. `68,00`, `1.234,50`, `0`) into finite numbers. */
export function parseKkysNumber(raw: string): number | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.replace(/\u00A0/g, " ").trim();
  if (!trimmed) return null;
  let normalized: string;
  if (trimmed.includes(",")) {
    if (!/^-?\d{1,3}(?:\.\d{3})*,\d+$/.test(trimmed) && !/^-?\d+,\d+$/.test(trimmed)) {
      return null;
    }
    normalized = trimmed.replaceAll(".", "").replace(",", ".");
  } else if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    normalized = trimmed;
  } else {
    return null;
  }
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

/** Classifies raw KKYS approval status text using Turkish case rules. */
export function classifyLeaveStatus(raw: string): AnnualLeaveStatusKind {
  const normalized = typeof raw === "string" ? raw.trim().toLocaleLowerCase("tr-TR") : "";
  if (!normalized) return "other";
  // Check cancellation before approval because phrases like "İptal Onayı Bekliyor" contain "onay".
  if (normalized.includes("iptal")) return "cancelled";
  if (normalized.includes("red")) return "rejected";
  if (normalized.includes("onayland")) return "approved";
  if (normalized.includes("onay") || normalized.includes("bekl")) return "pending";
  return "other";
}

function isoToUtcMs(iso: string): number {
  const [year, month, day] = iso.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
}

/** Counts inclusive calendar days between two `YYYY-MM-DD` dates. */
export function calendarSpanDays(startDate: string, endDate: string): number {
  if (!isDateKey(startDate) || !isDateKey(endDate) || endDate < startDate) return 0;
  return Math.round((isoToUtcMs(endDate) - isoToUtcMs(startDate)) / 86_400_000) + 1;
}

/** Detects single-date carry-over or bulk adjustments whose day count exceeds the date span. */
export function isBulkLeaveAdjustment(startDate: string, endDate: string, days: number): boolean {
  if (!isDateKey(startDate) || !isDateKey(endDate) || endDate < startDate) return true;
  if (!Number.isFinite(days) || days < 0) return true;
  return days > calendarSpanDays(startDate, endDate) + 0.01;
}

export function shouldShowUnionLeave(summary: AnnualLeaveSummary): boolean {
  return summary.unionLeaveRemainingDays > 0;
}

export function shouldShowCompTime(summary: AnnualLeaveSummary): boolean {
  return summary.compTime.earnedDays > 0 || summary.compTime.usedDays > 0;
}

function roundDays(value: number): number {
  return Math.round(value * 100) / 100;
}

export function totalRemainingLeaveDays(summary: AnnualLeaveSummary): number {
  return roundDays(summary.remainingDays + Math.max(0, summary.unionLeaveRemainingDays));
}

export function totalRemainingAfterPlannedDays(summary: AnnualLeaveSummary): number {
  return roundDays(summary.remainingAfterPlannedDays + Math.max(0, summary.unionLeaveRemainingDays));
}

export function isAnnualLeaveType(leaveType: string): boolean {
  const normalized = typeof leaveType === "string" ? leaveType.trim().toLocaleLowerCase("tr-TR") : "";
  return normalized.includes("yıllık") || normalized.includes("yillik");
}

function dayLeaveCost(date: string, defaultPlan: readonly number[]): number {
  const wd = weekday(date);
  if (wd >= WORKING_DAY_COUNT || (defaultPlan[wd] ?? 0) <= 0) return 0;
  const holiday = publicHolidayForDate(date);
  if (holiday?.kind === "full") return 0;
  if (holiday?.kind === "half") return 0.5;
  return 1;
}

function isNonWorkingFreeDay(date: string, defaultPlan: readonly number[]): boolean {
  const wd = weekday(date);
  if (wd >= WORKING_DAY_COUNT || (defaultPlan[wd] ?? 0) <= 0) return true;
  return publicHolidayForDate(date)?.kind === "full";
}

/**
 * Simulates a candidate annual leave date range using Pofis's public holiday calendar
 * and default weekly schedule, returning net leave days used and total contiguous break.
 */
export function simulateAnnualLeaveRange({
  startDate,
  endDate,
  remainingDays,
  defaultPlan = DEFAULT_WORK_PLAN,
}: {
  startDate: string;
  endDate: string;
  remainingDays: number;
  defaultPlan?: readonly number[];
}): LeaveRangeSimulation | null {
  if (!isDateKey(startDate) || !isDateKey(endDate) || endDate < startDate) return null;
  const calendarDays = calendarSpanDays(startDate, endDate);
  if (calendarDays <= 0 || calendarDays > 180) return null;

  let workdays = 0;
  let halfHolidayDays = 0;
  let fullHolidayDays = 0;
  let offDays = 0;
  const uncoveredYearsSet = new Set<number>();

  for (let cursor = startDate; cursor <= endDate; cursor = addDays(cursor, 1)) {
    if (!isPublicHolidayYearCovered(cursor)) {
      uncoveredYearsSet.add(Number(cursor.slice(0, 4)));
    }
    const wd = weekday(cursor);
    const holiday = publicHolidayForDate(cursor);
    if (wd >= WORKING_DAY_COUNT || (defaultPlan[wd] ?? 0) <= 0) {
      offDays++;
    } else if (holiday?.kind === "full") {
      fullHolidayDays++;
    } else if (holiday?.kind === "half") {
      halfHolidayDays++;
    } else {
      workdays++;
    }
  }

  let breakStart = startDate;
  for (let step = 0; step < 14; step++) {
    const prev = addDays(breakStart, -1);
    if (!isNonWorkingFreeDay(prev, defaultPlan)) break;
    breakStart = prev;
  }

  let breakEnd = endDate;
  for (let step = 0; step < 14; step++) {
    const next = addDays(breakEnd, 1);
    if (!isNonWorkingFreeDay(next, defaultPlan)) break;
    breakEnd = next;
  }

  const totalBreakDays = calendarSpanDays(breakStart, breakEnd);
  const days: SimulatedBreakDay[] = [];
  for (let cursor = breakStart; cursor <= breakEnd; cursor = addDays(cursor, 1)) {
    const wd = weekday(cursor);
    const isOffDay = wd >= WORKING_DAY_COUNT || (defaultPlan[wd] ?? 0) <= 0;
    const holiday = publicHolidayForDate(cursor);
    const inLeaveSelection = cursor >= startDate && cursor <= endDate;
    let kind: SimulatedBreakDayKind;
    if (isOffDay) {
      kind = "weekend";
    } else if (holiday?.kind === "full") {
      kind = "holiday";
    } else if (holiday?.kind === "half") {
      kind = inLeaveSelection ? "half-leave" : "holiday";
    } else {
      kind = "leave";
    }
    days.push({
      date: cursor,
      kind,
      holidayName: holiday ? holiday.name : null,
    });
  }

  const holidays = getPublicHolidays()
    .filter((holiday) => holiday.date >= breakStart && holiday.date <= breakEnd)
    .map((holiday) => ({ date: holiday.date, name: holiday.name, kind: holiday.kind }));

  const leaveDaysUsed = roundDays(workdays + halfHolidayDays * 0.5);
  const remainingAfter = roundDays(remainingDays - leaveDaysUsed);
  const exceedsBalance = leaveDaysUsed > remainingDays + 0.001;

  return {
    startDate,
    endDate,
    calendarDays,
    workdays,
    halfHolidayDays,
    fullHolidayDays,
    offDays,
    leaveDaysUsed,
    remainingAfter,
    exceedsBalance,
    breakStart,
    breakEnd,
    totalBreakDays,
    days,
    holidays,
    uncoveredYears: [...uncoveredYearsSet].sort((left, right) => left - right),
  };
}

function cleanBridgeTitle(rawName: string): string {
  return rawName
    .replace(/\s+Arifesi$/i, "")
    .replace(/\s*\(\d+\.\s*Gün\)$/i, "")
    .trim();
}

/**
 * Finds the highest-leverage upcoming holiday bridge windows requiring 0.5-3 leave days
 * and producing at least 4 contiguous calendar days off within the next year.
 */
export function findUpcomingBridgeOpportunities({
  today,
  remainingDays,
  defaultPlan = DEFAULT_WORK_PLAN,
  limit = 3,
}: {
  today: string;
  remainingDays: number;
  defaultPlan?: readonly number[];
  limit?: number;
}): LeaveBridgeOpportunity[] {
  if (!isDateKey(today) || limit <= 0) return [];

  const upcomingHolidays = getPublicHolidays().filter(
    (holiday) => holiday.date > today && calendarSpanDays(today, holiday.date) <= 366,
  );
  if (upcomingHolidays.length === 0) return [];

  const clusters: Array<PublicHoliday[]> = [];
  for (const holiday of upcomingHolidays) {
    const lastCluster = clusters[clusters.length - 1];
    if (!lastCluster) {
      clusters.push([holiday]);
      continue;
    }
    const prevDate = lastCluster[lastCluster.length - 1].date;
    if (calendarSpanDays(prevDate, holiday.date) <= 3) {
      lastCluster.push(holiday);
    } else {
      clusters.push([holiday]);
    }
  }

  const opportunities: LeaveBridgeOpportunity[] = [];
  for (const cluster of clusters) {
    const clusterStart = cluster[0].date;
    const clusterEnd = cluster[cluster.length - 1].date;
    const windowStart = addDays(clusterStart, -3);
    const windowEnd = addDays(clusterEnd, 3);

    let best: (LeaveBridgeOpportunity & { ratio: number; extended: boolean }) | null = null;
    for (let start = windowStart; start <= windowEnd; start = addDays(start, 1)) {
      if (start <= today) continue;
      if (dayLeaveCost(start, defaultPlan) <= 0) continue;

      for (let offset = 0; offset < 5; offset++) {
        const end = addDays(start, offset);
        if (end > windowEnd) break;
        if (dayLeaveCost(end, defaultPlan) <= 0) continue;

        const sim = simulateAnnualLeaveRange({
          startDate: start,
          endDate: end,
          remainingDays,
          defaultPlan,
        });
        if (!sim) continue;
        if (sim.leaveDaysUsed <= 0 || sim.leaveDaysUsed > 3) continue;
        if (sim.totalBreakDays < 4 || sim.totalBreakDays - sim.leaveDaysUsed < 3) continue;

        const ratio = sim.totalBreakDays / sim.leaveDaysUsed;
        if (ratio < 3 - 0.001) continue;
        // Prefer full 8-9+ day bayram bridges (e.g. 1.5 -> 9 or 2 -> 9) over partial 4-day arife bridges.
        const extended = sim.totalBreakDays >= 8 && sim.leaveDaysUsed <= 2.5;
        const candidate: LeaveBridgeOpportunity & { ratio: number; extended: boolean } = {
          id: `${start}_${end}`,
          title: cleanBridgeTitle(cluster[0].name),
          leaveStart: start,
          leaveEnd: end,
          breakStart: sim.breakStart,
          breakEnd: sim.breakEnd,
          leaveDaysUsed: sim.leaveDaysUsed,
          totalBreakDays: sim.totalBreakDays,
          fitsBalance: !sim.exceedsBalance,
          ratio,
          extended,
        };

        if (
          !best ||
          (candidate.extended && !best.extended) ||
          (candidate.extended === best.extended &&
            (candidate.ratio > best.ratio + 0.001 ||
              (Math.abs(candidate.ratio - best.ratio) <= 0.001 &&
                (candidate.totalBreakDays > best.totalBreakDays ||
                  (candidate.totalBreakDays === best.totalBreakDays &&
                    (candidate.leaveDaysUsed < best.leaveDaysUsed ||
                      (candidate.leaveDaysUsed === best.leaveDaysUsed &&
                        candidate.leaveStart < best.leaveStart)))))))
        ) {
          best = candidate;
        }
      }
    }

    if (best) {
      const { ratio: _ratio, extended: _extended, ...opportunity } = best;
      opportunities.push(opportunity);
    }
  }

  opportunities.sort((left, right) => left.leaveStart.localeCompare(right.leaveStart));
  return opportunities.slice(0, limit);
}

/**
 * Summarizes active non-bulk leave usage for a calendar year across annual leave, other types,
 * and 12 monthly buckets (`Oca`..`Ara`).
 */
export function summarizeAnnualLeaveYear(
  records: readonly AnnualLeaveRecord[],
  year: string,
): AnnualLeaveYearSummary {
  const months = Array.from({ length: 12 }, () => 0);
  let annualDays = 0;
  let otherDays = 0;
  let activeCount = 0;

  if (!/^\d{4}$/.test(year)) {
    return { year, annualDays: 0, otherDays: 0, activeCount: 0, months };
  }

  for (const record of records) {
    if (record.status === "cancelled" || record.status === "rejected" || record.isBulkAdjustment) {
      continue;
    }
    if (!isDateKey(record.startDate) || !isDateKey(record.endDate) || record.endDate < record.startDate) {
      continue;
    }
    const startYear = record.startDate.slice(0, 4);
    const endYear = record.endDate.slice(0, 4);
    if (startYear > year || endYear < year) continue;

    activeCount++;
    let yearDays = 0;

    if (startYear === year && endYear === year && record.startDate.slice(5, 7) === record.endDate.slice(5, 7)) {
      const monthIdx = Number(record.startDate.slice(5, 7)) - 1;
      yearDays = record.days;
      months[monthIdx] = roundDays(months[monthIdx] + record.days);
    } else {
      const totalSpan = calendarSpanDays(record.startDate, record.endDate);
      const dayShare = totalSpan > 0 ? record.days / totalSpan : 0;
      const yearFirst = `${year}-01-01`;
      const yearLast = `${year}-12-31`;
      const clampedStart = record.startDate > yearFirst ? record.startDate : yearFirst;
      const clampedEnd = record.endDate < yearLast ? record.endDate : yearLast;
      for (let cursor = clampedStart; cursor <= clampedEnd; cursor = addDays(cursor, 1)) {
        const monthIdx = Number(cursor.slice(5, 7)) - 1;
        months[monthIdx] += dayShare;
        yearDays += dayShare;
      }
      yearDays = roundDays(yearDays);
    }

    if (isAnnualLeaveType(record.leaveType)) {
      annualDays = roundDays(annualDays + yearDays);
    } else {
      otherDays = roundDays(otherDays + yearDays);
    }
  }

  return {
    year,
    annualDays,
    otherDays,
    activeCount,
    months: months.map(roundDays),
  };
}

/** Returns whether an active non-bulk leave record overlaps `year` and 0-based `monthIndex`. */
export function recordMatchesMonth(
  record: AnnualLeaveRecord,
  year: string,
  monthIndex: number,
): boolean {
  if (!/^\d{4}$/.test(year) || !Number.isInteger(monthIndex) || monthIndex < 0 || monthIndex > 11) {
    return false;
  }
  if (record.status === "cancelled" || record.status === "rejected" || record.isBulkAdjustment) {
    return false;
  }
  if (!isDateKey(record.startDate) || !isDateKey(record.endDate) || record.endDate < record.startDate) {
    return false;
  }
  const monthPrefix = `${year}-${String(monthIndex + 1).padStart(2, "0")}`;
  return record.startDate <= `${monthPrefix}-31` && record.endDate >= `${monthPrefix}-01`;
}

/** Returns the earliest ongoing or upcoming approved/pending non-bulk leave relative to `today`. */
export function findNextUpcomingLeave(
  records: readonly AnnualLeaveRecord[],
  today: string,
): AnnualLeaveRecord | null {
  if (!isDateKey(today)) return null;
  const upcoming = records.filter(
    (record) =>
      (record.status === "approved" || record.status === "pending") &&
      !record.isBulkAdjustment &&
      isDateKey(record.startDate) &&
      isDateKey(record.endDate) &&
      record.endDate >= today,
  );
  if (upcoming.length === 0) return null;
  upcoming.sort(
    (left, right) =>
      left.startDate.localeCompare(right.startDate) ||
      left.endDate.localeCompare(right.endDate) ||
      left.id.localeCompare(right.id),
  );
  return upcoming[0];
}

function isEligibleFullDayLeaveRecord(
  record: AnnualLeaveRecord,
  today: string,
): { spanStart: string; endDate: string } | null {
  if (!isDateKey(today)) return null;
  if (record.isBulkAdjustment || record.days < 0.99) return null;
  if (!isDateKey(record.startDate) || !isDateKey(record.endDate)) return null;
  const minDate = weekStart(today);
  if (record.endDate < minDate || record.endDate < record.startDate) return null;
  const spanStart = record.startDate > minDate ? record.startDate : minDate;
  if (calendarSpanDays(spanStart, record.endDate) > 366) return null;
  return { spanStart, endDate: record.endDate };
}

/** Collects `YYYY-MM-DD` dates from current/upcoming active non-bulk full-day leave records. */
export function collectActiveRecordDates(
  records: readonly AnnualLeaveRecord[],
  today: string,
): Set<string> {
  const active = new Set<string>();
  if (!isDateKey(today)) return active;
  for (const record of records) {
    if (record.status !== "approved" && record.status !== "pending") continue;
    const span = isEligibleFullDayLeaveRecord(record, today);
    if (!span) continue;
    for (let cursor = span.spanStart; cursor <= span.endDate; cursor = addDays(cursor, 1)) {
      active.add(cursor);
    }
  }
  return active;
}

/** Reports whether a KKYS leave record aligns with Mesai planı, still has days to add, or left stale days behind. */
export function getRecordPlanState({
  record,
  plans,
  today,
  lockedDates,
  activeDates,
}: {
  record: AnnualLeaveRecord;
  plans: WorkPlans;
  today: string;
  lockedDates?: ReadonlySet<string>;
  activeDates?: ReadonlySet<string>;
}): RecordPlanState {
  const span = isEligibleFullDayLeaveRecord(record, today);
  if (!span) return { kind: "none" };

  if (record.status === "approved" || record.status === "pending") {
    const unmarkedDates: string[] = [];
    const removableDates: string[] = [];

    for (let cursor = span.spanStart; cursor <= span.endDate; cursor = addDays(cursor, 1)) {
      const wd = weekday(cursor);
      if (wd >= WORKING_DAY_COUNT) continue;
      const week = weekStart(cursor);
      if (weekHolidayLeaveDays(week).full.includes(wd)) continue;
      const userLocked = resolveUserLockedDays(plans, week).includes(wd);
      if (resolveLeaveDays(plans, week).includes(wd)) {
        if (!userLocked) removableDates.push(cursor);
        continue;
      }
      if (plans.defaultPlan[wd] <= 0) continue;
      if (userLocked) continue;
      if (lockedDates?.has(cursor)) continue;
      unmarkedDates.push(cursor);
    }

    if (unmarkedDates.length > 0) {
      return { kind: "can-apply", dates: unmarkedDates, removableDates };
    }
    if (removableDates.length > 0) {
      return { kind: "in-plan", removableDates };
    }
    return { kind: "none" };
  }

  if (record.status === "cancelled" || record.status === "rejected") {
    const removableDates: string[] = [];
    for (let cursor = span.spanStart; cursor <= span.endDate; cursor = addDays(cursor, 1)) {
      const wd = weekday(cursor);
      if (wd >= WORKING_DAY_COUNT) continue;
      if (activeDates?.has(cursor)) continue;
      const week = weekStart(cursor);
      if (weekHolidayLeaveDays(week).full.includes(wd)) continue;
      if (resolveUserLockedDays(plans, week).includes(wd)) continue;
      if (resolveLeaveDays(plans, week).includes(wd)) {
        removableDates.push(cursor);
      }
    }
    if (removableDates.length > 0) {
      return { kind: "stale-in-plan", removableDates };
    }
  }

  return { kind: "none" };
}

/**
 * Derives Mesai planı leave suggestions for current and upcoming weeks from
 * approved or pending full-day KKYS records without modifying persisted plans.
 */
export function buildLeavePlanSuggestions({
  records,
  plans,
  today,
  lockedDates,
  dismissedIds,
}: {
  records: readonly AnnualLeaveRecord[];
  plans: WorkPlans;
  today: string;
  lockedDates?: ReadonlySet<string>;
  dismissedIds?: ReadonlySet<string>;
}): LeavePlanSuggestion[] {
  if (!isDateKey(today)) return [];
  const suggestions: LeavePlanSuggestion[] = [];

  for (const record of records) {
    if (dismissedIds?.has(record.id)) continue;
    const planState = getRecordPlanState({ record, plans, today, lockedDates });
    if (planState.kind !== "can-apply") continue;

    suggestions.push({
      recordId: record.id,
      leaveType: record.leaveType,
      status: record.status as "approved" | "pending",
      statusLabel: record.statusLabel,
      startDate: record.startDate,
      endDate: record.endDate,
      days: record.days,
      dates: planState.dates,
    });
  }

  suggestions.sort((left, right) => {
    if (left.startDate !== right.startDate) return left.startDate.localeCompare(right.startDate);
    if (left.endDate !== right.endDate) return left.endDate.localeCompare(right.endDate);
    return left.recordId.localeCompare(right.recordId);
  });

  return suggestions;
}

/**
 * Finds cancelled or rejected KKYS leave records whose dates remain marked as leave in
 * `Mesai planı` (excluding dates covered by another active KKYS leave record).
 */
export function findStalePlanLeaves({
  records,
  plans,
  today,
}: {
  records: readonly AnnualLeaveRecord[];
  plans: WorkPlans;
  today: string;
}): StaleLeavePlanEntry[] {
  if (!isDateKey(today)) return [];
  const activeDates = collectActiveRecordDates(records, today);
  const staleEntries: StaleLeavePlanEntry[] = [];

  for (const record of records) {
    if (record.status !== "cancelled" && record.status !== "rejected") continue;
    const state = getRecordPlanState({ record, plans, today, activeDates });
    if (state.kind !== "stale-in-plan") continue;

    staleEntries.push({
      recordId: record.id,
      leaveType: record.leaveType,
      status: record.status,
      statusLabel: record.statusLabel,
      startDate: record.startDate,
      endDate: record.endDate,
      dates: state.removableDates,
    });
  }

  staleEntries.sort((left, right) => {
    if (left.startDate !== right.startDate) return left.startDate.localeCompare(right.startDate);
    if (left.endDate !== right.endDate) return left.endDate.localeCompare(right.endDate);
    return left.recordId.localeCompare(right.recordId);
  });

  return staleEntries;
}

function groupWorkdaysByWeek(dates: readonly string[]): [string, number[]][] {
  const byWeek = new Map<string, Set<number>>();
  for (const date of dates) {
    if (!isDateKey(date)) continue;
    const wd = weekday(date);
    if (wd >= WORKING_DAY_COUNT) continue;
    const week = weekStart(date);
    let set = byWeek.get(week);
    if (!set) {
      set = new Set<number>();
      byWeek.set(week, set);
    }
    set.add(wd);
  }
  return [...byWeek.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([week, set]) => [week, [...set].sort((left, right) => left - right)]);
}

/**
 * Applies a set of suggested `YYYY-MM-DD` leave dates across their respective weeks
 * using `work-plan.ts` primitives so weekly targets and holiday rules remain authoritative.
 */
export function applyLeaveDatesToPlans(
  plans: WorkPlans,
  dates: readonly string[],
  currentWeekProtection?: {
    week: string;
    completed: readonly (number | null)[];
    locked: readonly boolean[];
  },
): WorkPlans {
  let updated = plans;
  for (const [week, requested] of groupWorkdaysByWeek(dates)) {
    const existingLeaves = resolveLeaveDays(updated, week);
    const userLocked = resolveUserLockedDays(updated, week);
    const isProtectedWeek = currentWeekProtection?.week === week;
    const locked = isProtectedWeek ? currentWeekProtection.locked : [];
    const completed = isProtectedWeek ? currentWeekProtection.completed : [];

    const daysToMark = requested.filter(
      (day) =>
        !existingLeaves.includes(day) &&
        !locked[day] &&
        !userLocked.includes(day),
    );
    if (daysToMark.length === 0) continue;

    const currentPlan = resolveStoredPlan(updated, week);
    const currentTarget = resolveStoredTarget(updated, week);
    const currentHalfLeaves = resolveHalfLeaveDays(updated, week);
    const marked = markLeaveDays(
      currentPlan,
      currentTarget,
      daysToMark,
      updated.defaultPlan,
      existingLeaves,
      locked,
      userLocked,
      currentHalfLeaves,
    );
    updated = changeWeekPlan(
      updated,
      week,
      marked.plan,
      completed,
      marked.targetSeconds,
      marked.leaveDays,
      marked.halfLeaveDays,
    );
  }

  return updated;
}

/**
 * Removes personal leave markings for the given `YYYY-MM-DD` dates across their weeks,
 * restoring Arife half-holidays to `"half"` and reopening workdays cleanly.
 */
export function removeLeaveDatesFromPlans(
  plans: WorkPlans,
  dates: readonly string[],
  currentWeekProtection?: {
    week: string;
    completed: readonly (number | null)[];
  },
): WorkPlans {
  let updated = plans;
  for (const [week, days] of groupWorkdaysByWeek(dates)) {
    const completed =
      currentWeekProtection?.week === week ? currentWeekProtection.completed : [];
    updated = clearConflictingLeaveDays(updated, week, days, completed);
  }
  return updated;
}
