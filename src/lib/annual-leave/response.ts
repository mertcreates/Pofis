import {
  isAnnualLeaveSourceId,
  type AnnualLeaveApiResponse,
  type AnnualLeaveBalanceBreakdown,
  type AnnualLeaveCompTime,
  type AnnualLeaveData,
  type AnnualLeaveDisconnectReason,
  type AnnualLeaveOtherBalance,
  type AnnualLeaveRecord,
  type AnnualLeaveStatusKind,
  type AnnualLeaveSummary,
} from "@/domain/rules/annual-leave";
import { isDateKey } from "@/domain/rules/calendar";
import { ui } from "../ui-text.js";

class AnnualLeaveResponseError extends Error {}

const VALID_STATUSES: ReadonlySet<AnnualLeaveStatusKind> = new Set([
  "approved",
  "pending",
  "cancel-pending",
  "cancelled",
  "rejected",
  "other",
]);

const VALID_DISCONNECT_REASONS: ReadonlySet<AnnualLeaveDisconnectReason> = new Set([
  "not-connected",
  "source-session-expired",
]);

function invalid(): never {
  throw new AnnualLeaveResponseError(ui.annualLeaveErrors.invalidResponse);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function readFiniteNumber(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) invalid();
  return value;
}

function readNullableFiniteNumber(value: unknown): number | null {
  if (value === null) return null;
  return readFiniteNumber(value);
}

function readNullableDate(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value === "string" && isDateKey(value)) return value;
  invalid();
}

function readCompTime(value: unknown): AnnualLeaveCompTime {
  if (!isRecord(value) || typeof value.status !== "string") invalid();
  return {
    earnedDays: readFiniteNumber(value.earnedDays),
    usedDays: readFiniteNumber(value.usedDays),
    status: value.status,
    lastUseDate: readNullableDate(value.lastUseDate),
  };
}

function readBalanceBreakdown(value: unknown): AnnualLeaveBalanceBreakdown | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!isRecord(value)) invalid();
  return {
    entitlement: readFiniteNumber(value.entitlement),
    carryOver: readFiniteNumber(value.carryOver),
    adjustment: readFiniteNumber(value.adjustment),
  };
}

function readOtherBalances(value: unknown): AnnualLeaveOtherBalance[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) invalid();
  return value.map((item) => {
    if (!isRecord(item) || typeof item.code !== "string" || typeof item.name !== "string") {
      invalid();
    }
    return {
      code: item.code,
      name: item.name,
      totalDays: readFiniteNumber(item.totalDays),
      usedDays: readFiniteNumber(item.usedDays),
      pendingDays: readFiniteNumber(item.pendingDays),
      remainingDays: readFiniteNumber(item.remainingDays),
    };
  });
}

function readSummary(value: unknown): AnnualLeaveSummary {
  if (!isRecord(value)) invalid();
  if (value.balanceMissing !== undefined && typeof value.balanceMissing !== "boolean") invalid();
  const balanceBreakdown = readBalanceBreakdown(value.balanceBreakdown);
  const otherBalances = readOtherBalances(value.otherBalances);
  return {
    entitlementBasisDate: readNullableDate(value.entitlementBasisDate),
    seniorityYears: readNullableFiniteNumber(value.seniorityYears),
    earnedDays: readFiniteNumber(value.earnedDays),
    usedDays: readFiniteNumber(value.usedDays),
    pendingApprovalDays: readFiniteNumber(value.pendingApprovalDays),
    remainingDays: readFiniteNumber(value.remainingDays),
    plannedDays: readNullableFiniteNumber(value.plannedDays),
    remainingAfterPlannedDays: readFiniteNumber(value.remainingAfterPlannedDays),
    nextEarnDate: readNullableDate(value.nextEarnDate),
    unionLeaveRemainingDays: readFiniteNumber(value.unionLeaveRemainingDays),
    compTime: readCompTime(value.compTime),
    ...(value.balanceMissing !== undefined ? { balanceMissing: value.balanceMissing } : {}),
    ...(balanceBreakdown !== undefined ? { balanceBreakdown } : {}),
    ...(otherBalances !== undefined ? { otherBalances } : {}),
  };
}

function readLeaveRecord(value: unknown): AnnualLeaveRecord {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    !value.id ||
    typeof value.leaveType !== "string" ||
    !value.leaveType ||
    (value.leaveTypeCode !== undefined &&
      value.leaveTypeCode !== null &&
      typeof value.leaveTypeCode !== "string") ||
    typeof value.startDate !== "string" ||
    !isDateKey(value.startDate) ||
    typeof value.endDate !== "string" ||
    !isDateKey(value.endDate) ||
    typeof value.status !== "string" ||
    !VALID_STATUSES.has(value.status as AnnualLeaveStatusKind) ||
    typeof value.statusLabel !== "string" ||
    typeof value.isBulkAdjustment !== "boolean"
  ) {
    invalid();
  }
  return {
    id: value.id,
    leaveType: value.leaveType,
    ...(value.leaveTypeCode !== undefined ? { leaveTypeCode: value.leaveTypeCode } : {}),
    requestedDate: readNullableDate(value.requestedDate),
    startDate: value.startDate,
    endDate: value.endDate,
    days: readFiniteNumber(value.days),
    status: value.status as AnnualLeaveStatusKind,
    statusLabel: value.statusLabel,
    isBulkAdjustment: value.isBulkAdjustment,
  };
}

function readAnnualLeaveData(value: unknown): AnnualLeaveData {
  if (
    !isRecord(value) ||
    !isAnnualLeaveSourceId(value.source) ||
    typeof value.fetchedAt !== "string" ||
    !Number.isFinite(Date.parse(value.fetchedAt)) ||
    !Array.isArray(value.records)
  ) {
    invalid();
  }
  return {
    source: value.source,
    fetchedAt: value.fetchedAt,
    summary: readSummary(value.summary),
    records: value.records.map(readLeaveRecord),
  };
}

export function readAnnualLeaveApiResponse(value: unknown): AnnualLeaveApiResponse {
  if (!isRecord(value) || typeof value.connected !== "boolean") invalid();
  if (value.connected) {
    return {
      connected: true,
      data: readAnnualLeaveData(value.data),
    };
  }
  if (
    typeof value.reason !== "string" ||
    !VALID_DISCONNECT_REASONS.has(value.reason as AnnualLeaveDisconnectReason) ||
    typeof value.requiresUsername !== "boolean"
  ) {
    invalid();
  }
  return {
    connected: false,
    reason: value.reason as AnnualLeaveDisconnectReason,
    requiresUsername: value.requiresUsername,
  };
}
