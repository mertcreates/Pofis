import type { AnnualLeaveDemoLoader } from "@/data/use-annual-leave";
import type { AnnualLeaveData } from "@/domain/rules/annual-leave";
import { addDays, sourceTimestamp, weekStart } from "@/domain/rules/calendar";

export function createDemoAnnualLeaveData(today: string): AnnualLeaveData {
  const week = weekStart(today);
  const fetchedMs = sourceTimestamp(today, "09:30:00") ?? Date.parse(`${today}T06:30:00.000Z`);

  const nextWeekStart = addDays(week, 7);
  const nextWeekEnd = addDays(week, 8);
  const pendingStart = addDays(week, 16);
  const pendingEnd = addDays(week, 17);
  const pastAnnualStart = addDays(week, -21);
  const pastAnnualEnd = addDays(week, -17);
  const pastHealthStart = addDays(week, -10);
  const pastHealthEnd = addDays(week, -9);
  const cancelledStart = addDays(week, 28);
  const cancelledEnd = addDays(week, 32);
  const carryOverDate = addDays(week, -180);

  return {
    source: "kkys",
    fetchedAt: new Date(fetchedMs).toISOString(),
    summary: {
      entitlementBasisDate: "2023-11-08",
      seniorityYears: 3,
      earnedDays: 40,
      usedDays: 24,
      pendingApprovalDays: 2,
      remainingDays: 16,
      plannedDays: 2,
      remainingAfterPlannedDays: 14,
      nextEarnDate: "2027-11-08",
      unionLeaveRemainingDays: 0,
      compTime: {
        earnedDays: 0,
        usedDays: 0,
        status: "",
        lastUseDate: null,
      },
      balanceMissing: false,
      balanceBreakdown: null,
      otherBalances: [],
    },
    records: [
      {
        id: "demo-leave-pending",
        leaveType: "ÖHT YILLIK İZİN",
        requestedDate: today,
        startDate: pendingStart,
        endDate: pendingEnd,
        days: 2,
        status: "pending",
        statusLabel: "Onay Yolunda",
        isBulkAdjustment: false,
      },
      {
        id: "demo-leave-upcoming",
        leaveType: "ÖHT YILLIK İZİN",
        requestedDate: addDays(week, -3),
        startDate: nextWeekStart,
        endDate: nextWeekEnd,
        days: 2,
        status: "approved",
        statusLabel: "Onaylandı",
        isBulkAdjustment: false,
      },
      {
        id: "demo-leave-cancelled",
        leaveType: "ÖHT YILLIK İZİN",
        requestedDate: addDays(week, -12),
        startDate: cancelledStart,
        endDate: cancelledEnd,
        days: 5,
        status: "cancelled",
        statusLabel: "İptal Edildi",
        isBulkAdjustment: false,
      },
      {
        id: "demo-leave-health",
        leaveType: "ÖHT SAĞLIK RAPORU",
        requestedDate: pastHealthStart,
        startDate: pastHealthStart,
        endDate: pastHealthEnd,
        days: 2,
        status: "approved",
        statusLabel: "Onaylandı",
        isBulkAdjustment: false,
      },
      {
        id: "demo-leave-past",
        leaveType: "ÖHT YILLIK İZİN",
        requestedDate: addDays(pastAnnualStart, -4),
        startDate: pastAnnualStart,
        endDate: pastAnnualEnd,
        days: 5,
        status: "approved",
        statusLabel: "Onaylandı",
        isBulkAdjustment: false,
      },
      {
        id: "demo-leave-carryover",
        leaveType: "ÖHT YILLIK İZİN",
        requestedDate: carryOverDate,
        startDate: carryOverDate,
        endDate: carryOverDate,
        days: 15,
        status: "approved",
        statusLabel: "Onaylandı",
        isBulkAdjustment: true,
      },
    ],
  };
}

export function createDemoAaAnnualLeaveData(today: string): AnnualLeaveData {
  const week = weekStart(today);
  const fetchedMs = sourceTimestamp(today, "10:15:00") ?? Date.parse(`${today}T07:15:00.000Z`);

  const nextHalfDay = addDays(week, 9);
  const cancelPendingStart = addDays(week, 14);
  const cancelPendingEnd = addDays(week, 15);
  const pastAnnualStart = addDays(week, -14);
  const pastAnnualEnd = addDays(week, -10);
  const pastMedicalStart = addDays(week, -7);

  return {
    source: "aa-portal",
    fetchedAt: new Date(fetchedMs).toISOString(),
    summary: {
      entitlementBasisDate: null,
      seniorityYears: null,
      earnedDays: 14,
      usedDays: 5,
      pendingApprovalDays: 2.5,
      remainingDays: 10.5,
      plannedDays: null,
      remainingAfterPlannedDays: 10.5,
      nextEarnDate: null,
      unionLeaveRemainingDays: 0,
      compTime: {
        earnedDays: 0,
        usedDays: 0,
        status: "",
        lastUseDate: null,
      },
      balanceMissing: false,
      balanceBreakdown: {
        entitlement: 14,
        carryOver: 4,
        adjustment: 0,
      },
      otherBalances: [
        {
          code: "EXCUSE",
          name: "Mazeret İzni",
          totalDays: 5,
          usedDays: 1,
          pendingDays: 0,
          remainingDays: 4,
        },
      ],
    },
    records: [
      {
        id: "demo-aa-half",
        leaveType: "Yıllık İzin",
        leaveTypeCode: "ANNUAL",
        requestedDate: today,
        startDate: nextHalfDay,
        endDate: nextHalfDay,
        days: 0.5,
        status: "pending",
        statusLabel: "Onay bekliyor",
        isBulkAdjustment: false,
      },
      {
        id: "demo-aa-cancel-pending",
        leaveType: "Yıllık İzin",
        leaveTypeCode: "ANNUAL",
        requestedDate: addDays(week, -2),
        startDate: cancelPendingStart,
        endDate: cancelPendingEnd,
        days: 2,
        status: "cancel-pending",
        statusLabel: "İptal onayı bekliyor",
        isBulkAdjustment: false,
      },
      {
        id: "demo-aa-past-annual",
        leaveType: "Yıllık İzin",
        leaveTypeCode: "ANNUAL",
        requestedDate: addDays(pastAnnualStart, -5),
        startDate: pastAnnualStart,
        endDate: pastAnnualEnd,
        days: 5,
        status: "approved",
        statusLabel: "Onaylandı",
        isBulkAdjustment: false,
      },
      {
        id: "demo-aa-medical",
        leaveType: "Hastalık İzni (Rapor)",
        leaveTypeCode: "MEDICAL",
        requestedDate: pastMedicalStart,
        startDate: pastMedicalStart,
        endDate: pastMedicalStart,
        days: 1,
        status: "approved",
        statusLabel: "Onaylandı",
        isBulkAdjustment: false,
      },
    ],
  };
}

export function createDemoAnnualLeaveLoader(today: string): AnnualLeaveDemoLoader {
  return async () => ({
    connected: true,
    data: createDemoAnnualLeaveData(today),
  });
}
