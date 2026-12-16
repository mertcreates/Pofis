import { expect, test } from "bun:test";
import {
  applyLeaveDatesToPlans,
  buildLeavePlanSuggestions,
  calendarSpanDays,
  classifyLeaveStatus,
  collectActiveRecordDates,
  findNextUpcomingLeave,
  findStalePlanLeaves,
  findUpcomingBridgeOpportunities,
  getRecordPlanState,
  hasEntitlementMilestone,
  isAnnualLeaveType,
  isBulkLeaveAdjustment,
  parseKkysDate,
  parseKkysNumber,
  recordMatchesMonth,
  removeLeaveDatesFromPlans,
  shouldShowCompTime,
  shouldShowOtherBalances,
  shouldShowUnionLeave,
  simulateAnnualLeaveRange,
  summarizeAnnualLeaveYear,
  summarizeHolidayNames,
  totalRemainingAfterPlannedDays,
  totalRemainingLeaveDays,
  type AnnualLeaveRecord,
  type AnnualLeaveSummary,
} from "./annual-leave";
import {
  changeWeekLockedDays,
  changeWeekPlan,
  emptyWorkPlans,
  resolveHalfLeaveDays,
  resolveLeaveDays,
  resolveStoredPlan,
  resolveStoredTarget,
  setDayLeaveMode,
} from "./work-plan";

function makeSummary(overrides: Partial<AnnualLeaveSummary> = {}): AnnualLeaveSummary {
  return {
    entitlementBasisDate: "2023-11-08",
    seniorityYears: 3,
    earnedDays: 68,
    usedDays: 54,
    pendingApprovalDays: 0,
    remainingDays: 14,
    plannedDays: 0,
    remainingAfterPlannedDays: 14,
    nextEarnDate: "2027-11-08",
    unionLeaveRemainingDays: 0,
    compTime: {
      earnedDays: 0,
      usedDays: 0,
      status: "0 Gün Fazla Çalışma var",
      lastUseDate: null,
    },
    balanceMissing: false,
    balanceBreakdown: null,
    otherBalances: [],
    ...overrides,
  };
}

function makeRecord(overrides: Partial<AnnualLeaveRecord> = {}): AnnualLeaveRecord {
  return {
    id: "rec-1",
    leaveType: "ÖHT YILLIK İZİN",
    requestedDate: "2026-04-10",
    startDate: "2026-04-20",
    endDate: "2026-04-24",
    days: 4,
    status: "approved",
    statusLabel: "Onaylandı",
    isBulkAdjustment: false,
    ...overrides,
  };
}

test("parseKkysDate ve parseKkysNumber geçerli tarih ve Türkçe sayıları ayrıştırır, geçersizleri reddeder", () => {
  expect(parseKkysDate("8.11.2023")).toBe("2023-11-08");
  expect(parseKkysDate(" 30.09.2026 ")).toBe("2026-09-30");
  expect(parseKkysDate("29.02.2024")).toBe("2024-02-29");
  expect(parseKkysDate("29.02.2026")).toBeNull();
  expect(parseKkysDate("31.04.2026")).toBeNull();
  expect(parseKkysDate("")).toBeNull();

  expect(parseKkysNumber("68,00")).toBe(68);
  expect(parseKkysNumber("0,50")).toBe(0.5);
  expect(parseKkysNumber("1.234,25")).toBe(1234.25);
  expect(parseKkysNumber("14")).toBe(14);
  expect(parseKkysNumber("68,00 gün")).toBeNull();
  expect(parseKkysNumber("")).toBeNull();
});

test("classifyLeaveStatus ve isBulkLeaveAdjustment KKYS kayıtlarını doğru sınıflandırır", () => {
  expect(classifyLeaveStatus("Onaylandı")).toBe("approved");
  expect(classifyLeaveStatus("Onay Yolunda")).toBe("pending");
  expect(classifyLeaveStatus("Onay Bekliyor")).toBe("pending");
  expect(classifyLeaveStatus("İptal Edildi")).toBe("cancelled");
  expect(classifyLeaveStatus("İptal Onayı Bekliyor")).toBe("cancel-pending");
  expect(classifyLeaveStatus("Reddedildi")).toBe("rejected");
  expect(classifyLeaveStatus("Taslak")).toBe("other");

  expect(calendarSpanDays("2026-04-20", "2026-04-24")).toBe(5);
  expect(calendarSpanDays("2026-04-24", "2026-04-20")).toBe(0);
  expect(isBulkLeaveAdjustment("2024-09-30", "2024-09-30", 20)).toBe(true);
  expect(isBulkLeaveAdjustment("2026-04-20", "2026-04-24", 4)).toBe(false);
});

test("ikincil sendikal izin ve telafi izni yalnızca aktif değer varsa görünür", () => {
  const zero = makeSummary();
  expect(shouldShowUnionLeave(zero)).toBe(false);
  expect(shouldShowCompTime(zero)).toBe(false);

  expect(shouldShowUnionLeave(makeSummary({ unionLeaveRemainingDays: 1 }))).toBe(true);
  expect(
    shouldShowCompTime(
      makeSummary({ compTime: { earnedDays: 2, usedDays: 0, status: "2 Gün", lastUseDate: null } }),
    ),
  ).toBe(true);
  expect(
    shouldShowCompTime(
      makeSummary({ compTime: { earnedDays: 0, usedDays: 1, status: "", lastUseDate: "2026-05-01" } }),
    ),
  ).toBe(true);

  expect(totalRemainingLeaveDays(zero)).toBe(14);
  expect(totalRemainingAfterPlannedDays(zero)).toBe(14);
  expect(
    totalRemainingLeaveDays(makeSummary({ remainingDays: 10, remainingAfterPlannedDays: 8, unionLeaveRemainingDays: 1.5 })),
  ).toBe(11.5);
  expect(
    totalRemainingAfterPlannedDays(makeSummary({ remainingDays: 10, remainingAfterPlannedDays: 8, unionLeaveRemainingDays: 1.5 })),
  ).toBe(9.5);
  expect(
    totalRemainingLeaveDays(makeSummary({ remainingDays: 10, remainingAfterPlannedDays: 8, unionLeaveRemainingDays: -2 })),
  ).toBe(10);
});

test("buildLeavePlanSuggestions onaylı ve onay yolundaki tam gün ve tek günlük yarım gün izinleri süzer; hafta sonu, tatil, kilitli, işaretli, çok günlü/belirsiz kesir, devir ve gizli kayıtları atlar", () => {
  const today = "2026-04-15"; // 2026-04-13 haftası (Çarşamba)
  let plans = emptyWorkPlans();
  // 2026-04-20 haftasında Pazartesi (0) zaten izinli, Salı (1) manuel kilitli
  plans = changeWeekPlan(plans, "2026-04-20", plans.defaultPlan, [], undefined, [0]);
  plans = changeWeekLockedDays(plans, "2026-04-20", [1], resolveStoredPlan(plans, "2026-04-20"));

  const records: AnnualLeaveRecord[] = [
    // Onaylı izin: 20-26 Nisan (Pzt=0 zaten izinli, Sal=1 manuel kilitli, Çar=22 uygun, Per=23 resmî tatil, Cum=24 uygun, Cts/Paz hafta sonu)
    makeRecord({
      id: "approved-span",
      startDate: "2026-04-20",
      endDate: "2026-04-26",
      days: 4,
      status: "approved",
      statusLabel: "Onaylandı",
    }),
    // Onay Yolunda: 13-17 Nisan (Pzt=13 PDKS kilitli, Sal=14 uygun, Çar=15 uygun)
    makeRecord({
      id: "pending-span",
      startDate: "2026-04-13",
      endDate: "2026-04-15",
      days: 3,
      status: "pending",
      statusLabel: "Onay Yolunda",
    }),
    // Tek günlük yarım gün izin -> half modunda önerilir
    makeRecord({
      id: "half-day",
      startDate: "2026-04-27",
      endDate: "2026-04-27",
      days: 0.5,
      status: "approved",
      statusLabel: "Onaylandı",
    }),
    // 0,5 gün altı kesirli veya çok günlü 0,5 izinler -> belirsiz olduğu için önerilmez
    makeRecord({
      id: "quarter-day",
      startDate: "2026-04-30",
      endDate: "2026-04-30",
      days: 0.25,
      status: "approved",
      statusLabel: "Onaylandı",
    }),
    makeRecord({
      id: "multi-half",
      startDate: "2026-05-06",
      endDate: "2026-05-07",
      days: 0.5,
      status: "approved",
      statusLabel: "Onaylandı",
    }),
    // İptal Edildi -> önerilmez
    makeRecord({
      id: "cancelled",
      startDate: "2026-04-28",
      endDate: "2026-04-29",
      days: 2,
      status: "cancelled",
      statusLabel: "İptal Edildi",
    }),
    // Tek tarihe devir -> önerilmez
    makeRecord({
      id: "bulk",
      startDate: "2026-04-29",
      endDate: "2026-04-29",
      days: 15,
      status: "approved",
      statusLabel: "Onaylandı",
      isBulkAdjustment: true,
    }),
    // Geçmiş hafta -> önerilmez
    makeRecord({
      id: "past-week",
      startDate: "2026-04-06",
      endDate: "2026-04-10",
      days: 5,
      status: "approved",
      statusLabel: "Onaylandı",
    }),
    // Kullanıcı gizledi -> önerilmez
    makeRecord({
      id: "dismissed",
      startDate: "2026-05-04",
      endDate: "2026-05-05",
      days: 2,
      status: "approved",
      statusLabel: "Onaylandı",
    }),
  ];

  const suggestions = buildLeavePlanSuggestions({
    records,
    plans,
    today,
    lockedDates: new Set(["2026-04-13"]),
    dismissedIds: new Set(["dismissed"]),
  });

  expect(suggestions).toEqual([
    {
      recordId: "pending-span",
      leaveType: "ÖHT YILLIK İZİN",
      status: "pending",
      statusLabel: "Onay Yolunda",
      startDate: "2026-04-13",
      endDate: "2026-04-15",
      days: 3,
      dates: ["2026-04-14", "2026-04-15"],
      leaveMode: "full",
    },
    {
      recordId: "approved-span",
      leaveType: "ÖHT YILLIK İZİN",
      status: "approved",
      statusLabel: "Onaylandı",
      startDate: "2026-04-20",
      endDate: "2026-04-26",
      days: 4,
      dates: ["2026-04-22", "2026-04-24"],
      leaveMode: "full",
    },
    {
      recordId: "half-day",
      leaveType: "ÖHT YILLIK İZİN",
      status: "approved",
      statusLabel: "Onaylandı",
      startDate: "2026-04-27",
      endDate: "2026-04-27",
      days: 0.5,
      dates: ["2026-04-27"],
      leaveMode: "half",
    },
  ]);
});

test("applyLeaveDatesToPlans çok haftalı tam ve yarım gün izin tarihlerini ilgili haftaların hedef ve izin günlerine uygular", () => {
  // 2026-04-17 (Cuma) + 2026-04-20 (Pazartesi) iki ayrı haftaya düşer
  let initial = emptyWorkPlans();
  // İlk haftada Salı (1) yarım gün izinli olsun; Cuma'yı eklerken yarım gün izni korunmalı
  const half = setDayLeaveMode(initial.defaultPlan, 40 * 3600, 1, "half", initial.defaultPlan);
  initial = changeWeekPlan(initial, "2026-04-13", half.plan, [], half.targetSeconds, half.leaveDays, half.halfLeaveDays);

  const updated = applyLeaveDatesToPlans(
    initial,
    ["2026-04-13", "2026-04-17", "2026-04-20", "2026-04-21"],
    {
      week: "2026-04-13",
      completed: [28800, null, null, null, null, null, null],
      locked: [true, false, false, false, false, false, false],
    },
  );

  // 2026-04-13 Pazartesi PDKS kilitli olduğu için atlandı, Cuma (4) eklendi; Salı yarım izin (4 saat düşümü) korundu
  expect(resolveLeaveDays(updated, "2026-04-13")).toEqual([4]);
  expect(resolveStoredPlan(updated, "2026-04-13")).toEqual([480, 240, 480, 480, 0, 0, 0]);
  expect(resolveStoredTarget(updated, "2026-04-13")).toBe(28 * 3600);

  // 2026-04-20 haftasında Pzt (0), Sal (1) eklendi ve 23 Nisan (3) resmî tatili de baseline izin olarak korundu
  expect(resolveLeaveDays(updated, "2026-04-20")).toEqual([0, 1, 3]);
  expect(resolveStoredTarget(updated, "2026-04-20")).toBe(16 * 3600);

  // Resmî tatilli haftada (2026-04-27, 1 Mayıs Cuma tatil) ve normal haftada (2026-05-04) 0,5 gün izin: halfLeaveDays işaretlenir, hedef 4 sa azalır
  const withHalfHolidayWeek = applyLeaveDatesToPlans(updated, ["2026-04-27"], undefined, "half");
  expect(resolveHalfLeaveDays(withHalfHolidayWeek, "2026-04-27")).toEqual([0]);
  expect(resolveLeaveDays(withHalfHolidayWeek, "2026-04-27")).toEqual([4]);
  expect(resolveStoredPlan(withHalfHolidayWeek, "2026-04-27")).toEqual([240, 480, 480, 480, 0, 0, 0]);
  expect(resolveStoredTarget(withHalfHolidayWeek, "2026-04-27")).toBe(28 * 3600);

  const withHalf = applyLeaveDatesToPlans(withHalfHolidayWeek, ["2026-05-04"], undefined, "half");
  expect(resolveHalfLeaveDays(withHalf, "2026-05-04")).toEqual([0]);
  expect(resolveLeaveDays(withHalf, "2026-05-04")).toEqual([]);
  expect(resolveStoredPlan(withHalf, "2026-05-04")).toEqual([240, 480, 480, 480, 480, 0, 0]);
  expect(resolveStoredTarget(withHalf, "2026-05-04")).toBe(36 * 3600);

  // Zaten tam gün izinli günü yarım gün düşürmez
  const keepFull = applyLeaveDatesToPlans(withHalf, ["2026-04-20"], undefined, "half");
  expect(resolveLeaveDays(keepFull, "2026-04-20")).toEqual([0, 1, 3]);
  expect(resolveHalfLeaveDays(keepFull, "2026-04-20")).toEqual([]);

  // Arife gününde 0,5 gün izin tam güne tamamlanır (240 -> 0 dk, hedef 24 sa)
  const withArifeHalf = applyLeaveDatesToPlans(emptyWorkPlans(), ["2026-10-28"], undefined, "half");
  expect(resolveLeaveDays(withArifeHalf, "2026-10-26")).toEqual([2, 3]);
  expect(resolveHalfLeaveDays(withArifeHalf, "2026-10-26")).toEqual([]);
  expect(resolveStoredTarget(withArifeHalf, "2026-10-26")).toBe(24 * 3600);
});

test("simulateAnnualLeaveRange hafta sonu, resmî tatil, arife, bakiye aşımı ve kapsam dışı yılı doğru hesaplar", () => {
  // 2026-10-26 (Pzt) – 2026-10-30 (Cum): 28 Ekim yarım gün arife + 29 Ekim full + öncesinde/sonrasında hafta sonu -> 3.5 gün izin, 9 gün kesintisiz tatil
  const octoberBridge = simulateAnnualLeaveRange({
    startDate: "2026-10-26",
    endDate: "2026-10-30",
    remainingDays: 14,
  });
  expect(octoberBridge).toMatchObject({
    calendarDays: 5,
    workdays: 3,
    halfHolidayDays: 1,
    fullHolidayDays: 1,
    offDays: 0,
    leaveDaysUsed: 3.5,
    remainingAfter: 10.5,
    exceedsBalance: false,
    breakStart: "2026-10-24",
    breakEnd: "2026-11-01",
    totalBreakDays: 9,
    uncoveredYears: [],
  });
  expect(octoberBridge?.holidays.map((item) => item.name)).toEqual([
    "Cumhuriyet Bayramı Arifesi",
    "Cumhuriyet Bayramı",
  ]);
  expect(octoberBridge?.days.map((item) => [item.date, item.kind])).toEqual([
    ["2026-10-24", "weekend"],
    ["2026-10-25", "weekend"],
    ["2026-10-26", "leave"],
    ["2026-10-27", "leave"],
    ["2026-10-28", "half-leave"],
    ["2026-10-29", "holiday"],
    ["2026-10-30", "leave"],
    ["2026-10-31", "weekend"],
    ["2026-11-01", "weekend"],
  ]);

  // Yalnız hafta sonu + resmî tatil: 0 gün izin
  const freeSpan = simulateAnnualLeaveRange({
    startDate: "2026-04-23",
    endDate: "2026-04-23",
    remainingDays: 2,
  });
  expect(freeSpan?.leaveDaysUsed).toBe(0);
  expect(freeSpan?.breakStart).toBe("2026-04-23");

  // Bakiye aşımı ve 2029 kapsam dışı yılı
  const exceeded = simulateAnnualLeaveRange({
    startDate: "2029-01-01",
    endDate: "2029-01-03",
    remainingDays: 2,
  });
  expect(exceeded).toMatchObject({
    leaveDaysUsed: 3,
    remainingAfter: -1,
    exceedsBalance: true,
    uncoveredYears: [2029],
  });

  expect(simulateAnnualLeaveRange({ startDate: "2026-10-30", endDate: "2026-10-26", remainingDays: 5 })).toBeNull();
});

test("findUpcomingBridgeOpportunities yalnız gerçek köprüleri ve 0,5 gün arife tamamlamalarını tekilleştirerek döndürür", () => {
  const bridges = findUpcomingBridgeOpportunities({
    today: "2026-12-15",
    remainingDays: 1.5,
    limit: 8,
  });

  expect(bridges).toHaveLength(4);
  expect(bridges[0]).toMatchObject({
    title: "Ramazan Bayramı",
    leaveStart: "2027-03-08",
    leaveEnd: "2027-03-12",
    breakStart: "2027-03-06",
    breakEnd: "2027-03-14",
    leaveDaysUsed: 1.5,
    totalBreakDays: 9,
    fitsBalance: true,
  });
  expect(bridges[1]).toMatchObject({
    title: "Kurban Bayramı",
    leaveStart: "2027-05-20",
    leaveEnd: "2027-05-21",
    breakStart: "2027-05-15",
    breakEnd: "2027-05-23",
    leaveDaysUsed: 2,
    totalBreakDays: 9,
    fitsBalance: false,
  });
  expect(bridges[2]).toMatchObject({
    title: "Demokrasi ve Millî Birlik Günü",
    leaveStart: "2027-07-16",
    leaveEnd: "2027-07-16",
    breakStart: "2027-07-15",
    breakEnd: "2027-07-18",
    leaveDaysUsed: 1,
    totalBreakDays: 4,
    fitsBalance: true,
  });
  expect(bridges[3]).toMatchObject({
    title: "Cumhuriyet Bayramı",
    leaveStart: "2027-10-28",
    leaveEnd: "2027-10-28",
    breakStart: "2027-10-28",
    breakEnd: "2027-10-31",
    leaveDaysUsed: 0.5,
    totalBreakDays: 4,
    fitsBalance: true,
  });

  // Cuma/Pazartesi 3 günlük hafta sonuna eklenen 1 günlük uzatmalar önerilmez
  const bridgeStarts = bridges.map((item) => item.leaveStart);
  expect(bridgeStarts).not.toContain("2026-12-31");
  expect(bridgeStarts).not.toContain("2027-04-22");
  expect(bridgeStarts).not.toContain("2027-08-27");

  // Yakın tatil kümeleri çakıştığında aynı izin aralığı yinelenmez; büyük bayram kümesi adı korunur
  const bridges2028 = findUpcomingBridgeOpportunities({
    today: "2027-12-15",
    remainingDays: 5,
    limit: 8,
  });
  expect(bridges2028).toHaveLength(2);
  expect(bridges2028[0]).toMatchObject({
    title: "Ramazan Bayramı",
    leaveStart: "2028-02-25",
    leaveEnd: "2028-02-25",
    leaveDaysUsed: 0.5,
    totalBreakDays: 4,
  });
  expect(bridges2028[1]).toMatchObject({
    title: "Kurban Bayramı",
    leaveStart: "2028-05-02",
    leaveEnd: "2028-05-04",
    breakStart: "2028-04-29",
    breakEnd: "2028-05-08",
    leaveDaysUsed: 2.5,
    totalBreakDays: 10,
  });
  expect(bridges2028.map((item) => item.leaveStart)).not.toContain("2028-05-18");
});

test("summarizeAnnualLeaveYear devir/iptal satırlarını hariç tutup yıllık ve diğer izinlerle 12 aya dağıtır", () => {
  expect(isAnnualLeaveType("ÖHT YILLIK İZİN")).toBe(true);
  expect(isAnnualLeaveType("ÖHT SAĞLIK RAPORU")).toBe(false);

  const records: AnnualLeaveRecord[] = [
    makeRecord({ id: "a1", leaveType: "ÖHT YILLIK İZİN", startDate: "2026-08-24", endDate: "2026-08-28", days: 5 }),
    makeRecord({ id: "a2", leaveType: "ÖHT YILLIK İZİN", startDate: "2026-12-03", endDate: "2026-12-03", days: 1 }),
    makeRecord({ id: "h1", leaveType: "ÖHT SAĞLIK RAPORU", startDate: "2026-05-12", endDate: "2026-05-14", days: 3 }),
    makeRecord({ id: "c1", leaveType: "ÖHT YILLIK İZİN", startDate: "2026-12-16", endDate: "2026-12-31", days: 14, status: "cancelled", statusLabel: "İptal Edildi" }),
    makeRecord({ id: "b1", leaveType: "ÖHT YILLIK İZİN", startDate: "2026-01-03", endDate: "2026-01-03", days: 20, isBulkAdjustment: true }),
    makeRecord({ id: "old", leaveType: "ÖHT YILLIK İZİN", startDate: "2024-09-30", endDate: "2024-09-30", days: 2 }),
  ];

  const summary = summarizeAnnualLeaveYear(records, "2026");
  expect(summary.annualDays).toBe(6);
  expect(summary.otherDays).toBe(3);
  expect(summary.activeCount).toBe(3);
  expect(summary.months[4]).toBe(3);
  expect(summary.months[7]).toBe(5);
  expect(summary.months[11]).toBe(1);

  expect(recordMatchesMonth(records[0], "2026", 7)).toBe(true);
  expect(recordMatchesMonth(records[0], "2026", 8)).toBe(false);
  expect(recordMatchesMonth(records[3], "2026", 11)).toBe(false);
  expect(recordMatchesMonth(records[4], "2026", 0)).toBe(false);

  const crossMonth = makeRecord({ id: "cross", startDate: "2026-07-30", endDate: "2026-08-03", days: 3 });
  expect(recordMatchesMonth(crossMonth, "2026", 6)).toBe(true);
  expect(recordMatchesMonth(crossMonth, "2026", 7)).toBe(true);
  expect(recordMatchesMonth(crossMonth, "2026", 8)).toBe(false);
});

test("findNextUpcomingLeave ve getRecordPlanState sıradaki izni ve satır plan durumunu çözer", () => {
  const today = "2026-10-16";
  let plans = emptyWorkPlans();
  plans = applyLeaveDatesToPlans(plans, ["2026-10-19", "2026-10-20"]);

  const inPlan = makeRecord({ id: "in-plan", startDate: "2026-10-19", endDate: "2026-10-20", days: 2 });
  const pendingLater = makeRecord({
    id: "later",
    startDate: "2026-11-02",
    endDate: "2026-11-03",
    days: 2,
    status: "pending",
    statusLabel: "Onay Yolunda",
  });
  const cancelledFirst = makeRecord({
    id: "cancelled-earlier",
    startDate: "2026-10-17",
    endDate: "2026-10-18",
    days: 2,
    status: "cancelled",
    statusLabel: "İptal Edildi",
  });

  expect(findNextUpcomingLeave([cancelledFirst, pendingLater, inPlan], today)?.id).toBe("in-plan");
  expect(getRecordPlanState({ record: inPlan, plans, today })).toEqual({
    kind: "in-plan",
    removableDates: ["2026-10-19", "2026-10-20"],
    leaveMode: "full",
  });
  expect(getRecordPlanState({ record: pendingLater, plans, today })).toEqual({
    kind: "can-apply",
    dates: ["2026-11-02", "2026-11-03"],
    removableDates: [],
    leaveMode: "full",
  });
  expect(getRecordPlanState({ record: cancelledFirst, plans, today })).toEqual({ kind: "none" });

  // Tek günlük yarım gün izin: ekle -> planda -> çıkar ve iptal edilmiş yarım gün uyarısı
  const halfRecord = makeRecord({
    id: "aa-half",
    leaveType: "Yıllık İzin",
    startDate: "2026-10-21",
    endDate: "2026-10-21",
    days: 0.5,
    status: "pending",
    statusLabel: "Onay bekliyor",
  });
  expect(getRecordPlanState({ record: halfRecord, plans, today })).toEqual({
    kind: "can-apply",
    dates: ["2026-10-21"],
    removableDates: [],
    leaveMode: "half",
  });
  const withHalf = applyLeaveDatesToPlans(plans, ["2026-10-21"], undefined, "half");
  expect(resolveHalfLeaveDays(withHalf, "2026-10-19")).toEqual([2]);
  expect(getRecordPlanState({ record: halfRecord, plans: withHalf, today })).toEqual({
    kind: "in-plan",
    removableDates: ["2026-10-21"],
    leaveMode: "half",
  });
  const cancelledHalf = { ...halfRecord, status: "cancelled" as const, statusLabel: "İptal Edildi" };
  expect(findStalePlanLeaves({ records: [cancelledHalf], plans: withHalf, today })).toEqual([
    {
      recordId: "aa-half",
      leaveType: "Yıllık İzin",
      status: "cancelled",
      statusLabel: "İptal Edildi",
      startDate: "2026-10-21",
      endDate: "2026-10-21",
      dates: ["2026-10-21"],
    },
  ]);
  const removedHalf = removeLeaveDatesFromPlans(withHalf, ["2026-10-21"]);
  expect(resolveHalfLeaveDays(removedHalf, "2026-10-19")).toEqual([]);
  expect(resolveLeaveDays(removedHalf, "2026-10-19")).toEqual([0, 1]);
  expect(resolveStoredPlan(removedHalf, "2026-10-19")[2]).toBe(480);
  expect(resolveStoredTarget(removedHalf, "2026-10-19")).toBe(24 * 3600);

  // Arife yarım günü full olarak eklenir ve çıkarıldığında Arife yarım tatili korunur
  const arifeHalfRecord = makeRecord({
    id: "arife-half",
    startDate: "2026-10-28",
    endDate: "2026-10-28",
    days: 0.5,
  });
  expect(getRecordPlanState({ record: arifeHalfRecord, plans, today })).toEqual({
    kind: "can-apply",
    dates: ["2026-10-28"],
    removableDates: [],
    leaveMode: "full",
  });
  const withArifeHalf = applyLeaveDatesToPlans(plans, ["2026-10-28"], undefined, "full");
  expect(getRecordPlanState({ record: arifeHalfRecord, plans: withArifeHalf, today })).toEqual({
    kind: "in-plan",
    removableDates: ["2026-10-28"],
    leaveMode: "full",
  });
  const removedArife = removeLeaveDatesFromPlans(withArifeHalf, ["2026-10-28"]);
  expect(resolveHalfLeaveDays(removedArife, "2026-10-26")).toEqual([2]);
  expect(resolveLeaveDays(removedArife, "2026-10-26")).toEqual([3]);
});

test("removeLeaveDatesFromPlans çok haftalı izinleri çıkarır, arife yarım gününü ve resmî tatili korur", () => {
  let plans = applyLeaveDatesToPlans(emptyWorkPlans(), [
    "2026-10-19",
    "2026-10-20",
    "2026-10-28",
    "2026-10-30",
  ]);
  expect(resolveLeaveDays(plans, "2026-10-19")).toEqual([0, 1]);
  expect(resolveLeaveDays(plans, "2026-10-26")).toEqual([2, 3, 4]);
  expect(resolveStoredTarget(plans, "2026-10-26")).toBe(16 * 3600);

  const removed = removeLeaveDatesFromPlans(
    plans,
    ["2026-10-19", "2026-10-20", "2026-10-28", "2026-10-29", "2026-10-30"],
    {
      week: "2026-10-19",
      completed: [28800, null, null, null, null, null, null],
    },
  );

  expect(resolveLeaveDays(removed, "2026-10-19")).toEqual([]);
  expect(resolveStoredTarget(removed, "2026-10-19")).toBe(40 * 3600);
  expect(resolveLeaveDays(removed, "2026-10-26")).toEqual([3]);
  expect(resolveHalfLeaveDays(removed, "2026-10-26")).toEqual([2]);
  expect(resolveStoredTarget(removed, "2026-10-26")).toBe(28 * 3600);
});

test("findStalePlanLeaves planda kalmış iptal/red kayıtlarını yakalar, etkin izinle örtüşenleri atlar", () => {
  const today = "2026-10-16";
  const plans = applyLeaveDatesToPlans(emptyWorkPlans(), [
    "2026-10-19",
    "2026-10-20",
    "2026-11-02",
    "2026-11-09",
  ]);

  const records: AnnualLeaveRecord[] = [
    makeRecord({
      id: "cancelled-replaced",
      startDate: "2026-10-19",
      endDate: "2026-10-20",
      days: 2,
      status: "cancelled",
      statusLabel: "İptal Edildi",
    }),
    makeRecord({
      id: "active-replacement",
      startDate: "2026-10-19",
      endDate: "2026-10-21",
      days: 3,
      status: "approved",
      statusLabel: "Onaylandı",
    }),
    makeRecord({
      id: "cancelled-orphan",
      startDate: "2026-11-02",
      endDate: "2026-11-03",
      days: 2,
      status: "cancelled",
      statusLabel: "İptal Edildi",
    }),
    makeRecord({
      id: "rejected-orphan",
      startDate: "2026-11-09",
      endDate: "2026-11-09",
      days: 1,
      status: "rejected",
      statusLabel: "Reddedildi",
    }),
  ];

  expect(findStalePlanLeaves({ records, plans, today })).toEqual([
    {
      recordId: "cancelled-orphan",
      leaveType: "ÖHT YILLIK İZİN",
      status: "cancelled",
      statusLabel: "İptal Edildi",
      startDate: "2026-11-02",
      endDate: "2026-11-03",
      dates: ["2026-11-02"],
    },
    {
      recordId: "rejected-orphan",
      leaveType: "ÖHT YILLIK İZİN",
      status: "rejected",
      statusLabel: "Reddedildi",
      startDate: "2026-11-09",
      endDate: "2026-11-09",
      dates: ["2026-11-09"],
    },
  ]);
});

test("leaveTypeCode, cancel-pending durumu, negatif bakiye ve AA özeti yardımcı kuralları tutarlı çalışır", () => {
  // leaveTypeCode sağlandığında etiketten bağımsız ANNUAL denetimi önceliklidir
  expect(isAnnualLeaveType("İzin", "ANNUAL")).toBe(true);
  expect(isAnnualLeaveType("Yıllık İzin", "MEDICAL")).toBe(false);
  expect(isAnnualLeaveType("Mazeret İzni", "EXCUSE")).toBe(false);
  expect(isAnnualLeaveType("AA YILLIK İZİN")).toBe(true);

  const kkysSummary = makeSummary();
  const aaSummary = makeSummary({
    entitlementBasisDate: null,
    seniorityYears: null,
    plannedDays: null,
    nextEarnDate: null,
    balanceBreakdown: { entitlement: 18, carryOver: 2, adjustment: 0 },
    otherBalances: [
      { code: "EXCUSE", name: "Mazeret İzni", totalDays: 5, usedDays: 1, pendingDays: 0, remainingDays: 4 },
    ],
  });
  expect(hasEntitlementMilestone(kkysSummary)).toBe(true);
  expect(hasEntitlementMilestone(aaSummary)).toBe(false);
  expect(shouldShowOtherBalances(kkysSummary)).toBe(false);
  expect(shouldShowOtherBalances(aaSummary)).toBe(true);

  const cancelPendingRecord: AnnualLeaveRecord = {
    id: "cp-1",
    leaveType: "Yıllık İzin",
    leaveTypeCode: "ANNUAL",
    requestedDate: "2026-10-10",
    startDate: "2026-10-20",
    endDate: "2026-10-21",
    days: 2,
    status: "cancel-pending",
    statusLabel: "İptal onayı bekliyor",
    isBulkAdjustment: false,
  };
  const emptyPlans = emptyWorkPlans();

  expect([...collectActiveRecordDates([cancelPendingRecord], "2026-10-16")]).toEqual([
    "2026-10-20",
    "2026-10-21",
  ]);
  expect(findNextUpcomingLeave([cancelPendingRecord], "2026-10-16")?.id).toBe("cp-1");
  // İptal onayı bekleyen izin yeni öneri olarak eklenmez, ancak plandaysa çıkarılabilir kalır
  expect(getRecordPlanState({ record: cancelPendingRecord, plans: emptyPlans, today: "2026-10-16" })).toEqual({
    kind: "none",
  });
  expect(buildLeavePlanSuggestions({ records: [cancelPendingRecord], plans: emptyPlans, today: "2026-10-16" })).toEqual([]);

  const planned = applyLeaveDatesToPlans(emptyPlans, ["2026-10-20", "2026-10-21"]);
  expect(getRecordPlanState({ record: cancelPendingRecord, plans: planned, today: "2026-10-16" })).toEqual({
    kind: "in-plan",
    removableDates: ["2026-10-20", "2026-10-21"],
    leaveMode: "full",
  });

  const yearSummary = summarizeAnnualLeaveYear(
    [
      cancelPendingRecord,
      {
        ...cancelPendingRecord,
        id: "med-1",
        leaveType: "Hastalık İzni",
        leaveTypeCode: "MEDICAL",
        status: "approved",
        statusLabel: "Onaylandı",
        startDate: "2026-09-01",
        endDate: "2026-09-01",
        days: 1,
      },
    ],
    "2026",
  );
  expect(yearSummary.activeCount).toBe(2);
  expect(yearSummary.annualDays).toBe(2);
  expect(yearSummary.otherDays).toBe(1);

  // Negatif bakiye simülasyonunda kalan gün daha fazla eksiye düşer ve köprü fırsatları fitsBalance: false döner
  const sim = simulateAnnualLeaveRange({
    startDate: "2026-10-28",
    endDate: "2026-10-30",
    remainingDays: -1,
  });
  expect(sim).not.toBeNull();
  if (sim) {
    expect(sim.leaveDaysUsed).toBe(1.5);
    expect(sim.remainingAfter).toBe(-2.5);
    expect(sim.exceedsBalance).toBe(true);
  }

  const bridges = findUpcomingBridgeOpportunities({
    today: "2026-10-16",
    remainingDays: -1,
  });
  expect(bridges.length).toBeGreaterThan(0);
  expect(bridges[0].fitsBalance).toBe(false);

  // summarizeHolidayNames arife ve numaralı bayram günlerini tekil ada indirger
  expect(
    summarizeHolidayNames([
      { name: "Ramazan Bayramı Arifesi" },
      { name: "Ramazan Bayramı (1. Gün)" },
      { name: "Ramazan Bayramı (2. Gün)" },
      { name: "Ramazan Bayramı (3. Gün)" },
      { name: "23 Nisan Ulusal Egemenlik ve Çocuk Bayramı" },
      { name: "Kurban Bayramı Arifesi" },
      { name: "Kurban Bayramı (1. Gün)" },
    ]),
  ).toEqual([
    "Ramazan Bayramı",
    "23 Nisan Ulusal Egemenlik ve Çocuk Bayramı",
    "Kurban Bayramı",
  ]);
});
