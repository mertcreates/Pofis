import type {
  AnnualLeaveApiResponse,
  AnnualLeaveCompTime,
  AnnualLeaveData,
  AnnualLeaveDisconnectReason,
  AnnualLeaveRecord,
  AnnualLeaveStatusKind,
  AnnualLeaveSummary,
} from "@/domain/rules/annual-leave";
import { isDateKey } from "@/domain/rules/calendar";
import { ui } from "../ui-text.js";

export class AnnualLeaveResponseError extends Error {}

const VALID_STATUSES: ReadonlySet<AnnualLeaveStatusKind> = new Set([
  "approved",
  "pending",
  "cancelled",
  "rejected",
  "other",
]);

const VALID_DISCONNECT_REASONS: ReadonlySet<AnnualLeaveDisconnectReason> = new Set([
  "not-connected",
  "kkys-session-expired",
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

function readSummary(value: unknown): AnnualLeaveSummary {
  if (!isRecord(value)) invalid();
  return {
    entitlementBasisDate: readNullableDate(value.entitlementBasisDate),
    seniorityYears: readFiniteNumber(value.seniorityYears),
    earnedDays: readFiniteNumber(value.earnedDays),
    usedDays: readFiniteNumber(value.usedDays),
    pendingApprovalDays: readFiniteNumber(value.pendingApprovalDays),
    remainingDays: readFiniteNumber(value.remainingDays),
    plannedDays: readFiniteNumber(value.plannedDays),
    remainingAfterPlannedDays: readFiniteNumber(value.remainingAfterPlannedDays),
    nextEarnDate: readNullableDate(value.nextEarnDate),
    unionLeaveRemainingDays: readFiniteNumber(value.unionLeaveRemainingDays),
    compTime: readCompTime(value.compTime),
  };
}

function readLeaveRecord(value: unknown): AnnualLeaveRecord {
  if (
    !isRecord(value) ||
    typeof value.id !== "string" ||
    !value.id ||
    typeof value.leaveType !== "string" ||
    !value.leaveType ||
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
    requestedDate: readNullableDate(value.requestedDate),
    startDate: value.startDate,
    endDate: value.endDate,
    days: readFiniteNumber(value.days),
    status: value.status as AnnualLeaveStatusKind,
    statusLabel: value.statusLabel,
    isBulkAdjustment: value.isBulkAdjustment,
  };
}

export function readAnnualLeaveData(value: unknown): AnnualLeaveData {
  if (
    !isRecord(value) ||
    typeof value.fetchedAt !== "string" ||
    !Number.isFinite(Date.parse(value.fetchedAt)) ||
    !Array.isArray(value.records)
  ) {
    invalid();
  }
  return {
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
