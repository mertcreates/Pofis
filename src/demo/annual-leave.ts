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

export function createDemoAnnualLeaveLoader(today: string): AnnualLeaveDemoLoader {
  return async () => ({
    connected: true,
    data: createDemoAnnualLeaveData(today),
  });
}
