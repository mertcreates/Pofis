import { expect, test } from "bun:test";
import { dateKey, isDateKey, weekday } from "./calendar";
import {
  BUNDLED_PUBLIC_HOLIDAY_CATALOG,
  PUBLIC_HOLIDAY_MAX_YEAR,
  PUBLIC_HOLIDAY_MIN_YEAR,
  PUBLIC_HOLIDAY_YEARS,
  PUBLIC_HOLIDAYS,
  applyPublicHolidayCatalog,
  getPublicHolidayCatalogVersion,
  isPreferredPublicHolidayCatalog,
  isPublicHolidayYearCovered,
  parsePublicHolidayCatalog,
  publicHolidayForDate,
  resetPublicHolidayCatalog,
  subscribePublicHolidays,
  weekHolidayCoverageIssue,
  weekHolidayLeaveDays,
  weekPublicHolidays,
} from "./public-holidays";
import { simulateAnnualLeaveRange } from "./annual-leave";
import {
  DEFAULT_WORK_PLAN,
  changeDefaultPlan,
  changeWeekPlan,
  emptyWorkPlans,
  missingPastWorkdays,
  readDayPlan,
  resolveHalfLeaveDays,
  resolveLeaveDays,
  resolveStoredPlan,
  resolveStoredTarget,
  setDayLeaveMode,
  type PlanDay,
} from "./work-plan";
import { readStoredPlans } from "../../lib/plan-storage.js";

test("2026–2028 resmî tatilleri geçerli takvim tarihlerinden ve hafta içi izinlerinden oluşur", () => {
  expect(PUBLIC_HOLIDAYS.some(h => h.date.startsWith("2026-"))).toBe(true);
  expect(PUBLIC_HOLIDAYS.some(h => h.date.startsWith("2027-"))).toBe(true);
  expect(PUBLIC_HOLIDAYS.some(h => h.date.startsWith("2028-"))).toBe(true);
  const seen = new Set<string>();
  const issues: string[] = [];
  for (const holiday of PUBLIC_HOLIDAYS) {
    if (!isDateKey(holiday.date)) issues.push(`${holiday.date}: invalid date key`);
    if (seen.has(holiday.date)) issues.push(`${holiday.date}: duplicate date`);
    seen.add(holiday.date);
    if (holiday.kind !== "full" && holiday.kind !== "half") issues.push(`${holiday.date}: invalid kind=${holiday.kind}`);
    const lookedUp = publicHolidayForDate(holiday.date);
    if (JSON.stringify(lookedUp) !== JSON.stringify(holiday)) issues.push(`${holiday.date}: lookup mismatch`);
  }
  expect(issues).toEqual([]);
  expect(publicHolidayForDate("2026-10-15")).toBeNull();
  expect(publicHolidayForDate("invalid")).toBeNull();

  // Hafta sonuna denk gelen tatiller (ör. 30 Ağustos 2026 Pazar, 1 Mayıs 2027 Cumartesi) iş günü iznine girmez.
  expect(weekday("2026-08-30")).toBe(6);
  expect(weekHolidayLeaveDays("2026-08-24")).toEqual({ full: [], half: [] });
  expect(weekday("2027-05-01")).toBe(5);
  expect(weekHolidayLeaveDays("2027-04-26")).toEqual({ full: [], half: [] });

  // 25 Mayıs 2026 haftası: Pazartesi–Cuma (0..4) idari izin ve Kurban Bayramı.
  expect(publicHolidayForDate("2026-05-25")?.kind).toBe("full");
  expect(publicHolidayForDate("2026-05-26")?.kind).toBe("full");
  expect(weekHolidayLeaveDays("2026-05-25")).toEqual({ full: [0, 1, 2, 3, 4], half: [] });
  // 26 Ekim 2026 haftası: Çarşamba (2) arife, Perşembe (3) Cumhuriyet Bayramı.
  expect(weekHolidayLeaveDays("2026-10-26")).toEqual({ full: [3], half: [2] });
  expect(weekPublicHolidays("2026-10-26")[3]?.name).toBe("Cumhuriyet Bayramı");
  // 8 Mart 2027 haftası: Pazartesi (0) arife, Salı–Perşembe (1,2,3) Ramazan Bayramı.
  expect(weekHolidayLeaveDays("2027-03-08")).toEqual({ full: [1, 2, 3], half: [0] });
  // 17 Mayıs 2027 haftası: Pazartesi–Çarşamba (0,1,2) Kurban Bayramı & 19 Mayıs çakışması.
  expect(weekHolidayLeaveDays("2027-05-17")).toEqual({ full: [0, 1, 2], half: [] });
  // 1 Mayıs 2028 haftası: Pazartesi (0) Emek ve Dayanışma Günü, Perşembe (3) Kurban Arifesi, Cuma (4) Kurban 1. Gün.
  expect(weekHolidayLeaveDays("2028-05-01")).toEqual({ full: [0, 4], half: [3] });
});

test("resmî tatil haftasında plan ve hedef otomatik düşer; kayıtsız gün izin modalı tam tatili sormaz", () => {
  const week = "2026-10-26";
  const initial = emptyWorkPlans();
  expect(resolveLeaveDays(initial, week)).toEqual([3]);
  expect(resolveHalfLeaveDays(initial, week)).toEqual([2]);
  expect(resolveStoredPlan(initial, week)).toEqual([480, 480, 240, 0, 480, 0, 0]);
  expect(resolveStoredTarget(initial, week)).toBe(28 * 3600);

  const days: PlanDay[] = [
    { date: "2026-10-26", state: "recorded", recordedSeconds: 28800, records: [{}] },
    { date: "2026-10-27", state: "recorded", recordedSeconds: 28800, records: [{}] },
    { date: "2026-10-28", state: "recorded", recordedSeconds: 14400, records: [{}] },
    { date: "2026-10-29", state: "missing", recordedSeconds: null, records: [] },
    { date: "2026-10-30", state: "awaiting-entry", recordedSeconds: null, records: [] },
  ];
  expect(missingPastWorkdays(days, week, "2026-10-30", resolveLeaveDays(initial, week))).toEqual([]);

  // Şablon 9 saate çıkınca dokunulmamış tatil haftası yeni şablonu ve yarım tatil oranını izler.
  const nineHour = changeDefaultPlan(initial, readDayPlan([540, 540, 540, 540, 540, 0, 0])!, week);
  expect(resolveStoredPlan(nineHour, week)).toEqual([540, 540, 270, 0, 540, 0, 0]);
  expect(resolveStoredTarget(nineHour, week)).toBe(1890 * 60);
});

test("kullanıcı tam veya yarım resmî tatili mesaiye açıp kaydedebilir; sıfırlama varsayılana döner", () => {
  const week = "2026-10-26";
  const initial = emptyWorkPlans();
  const openedFull = setDayLeaveMode(
    resolveStoredPlan(initial, week),
    resolveStoredTarget(initial, week),
    3,
    "work",
    initial.defaultPlan,
    resolveLeaveDays(initial, week),
    resolveHalfLeaveDays(initial, week),
  );
  const savedOpened = changeWeekPlan(
    initial,
    week,
    openedFull.plan,
    [],
    openedFull.targetSeconds,
    openedFull.leaveDays,
    openedFull.halfLeaveDays,
  );
  const roundTripped = readStoredPlans(JSON.stringify(savedOpened));
  expect(roundTripped.weekHolidayOverrides?.[week]).toEqual([3]);
  expect(resolveLeaveDays(roundTripped, week)).toEqual([]);
  expect(resolveHalfLeaveDays(roundTripped, week)).toEqual([2]);
  expect(resolveStoredPlan(roundTripped, week)).toEqual([480, 480, 240, 480, 480, 0, 0]);
  expect(resolveStoredTarget(roundTripped, week)).toBe(36 * 3600);

  // Arife de mesaiye açılınca haftalık hedef tekrar 40 saat olur.
  const openedHalf = setDayLeaveMode(
    resolveStoredPlan(roundTripped, week),
    resolveStoredTarget(roundTripped, week),
    2,
    "work",
    roundTripped.defaultPlan,
    resolveLeaveDays(roundTripped, week),
    resolveHalfLeaveDays(roundTripped, week),
  );
  const savedBoth = readStoredPlans(JSON.stringify(changeWeekPlan(
    roundTripped,
    week,
    openedHalf.plan,
    [],
    openedHalf.targetSeconds,
    openedHalf.leaveDays,
    openedHalf.halfLeaveDays,
  )));
  expect(savedBoth.weekHolidayOverrides?.[week]).toEqual([2, 3]);
  expect(resolveLeaveDays(savedBoth, week)).toEqual([]);
  expect(resolveHalfLeaveDays(savedBoth, week)).toEqual([]);
  expect(resolveStoredPlan(savedBoth, week)).toEqual(DEFAULT_WORK_PLAN);
  expect(resolveStoredTarget(savedBoth, week)).toBe(40 * 3600);

  // Sıfırlama tatil varsayılanına temiz biçimde döner.
  const reset = readStoredPlans(JSON.stringify(changeWeekPlan(savedBoth, week, null, [])));
  expect(reset.weekHolidayOverrides).toBeUndefined();
  expect(resolveLeaveDays(reset, week)).toEqual([3]);
  expect(resolveHalfLeaveDays(reset, week)).toEqual([2]);
  expect(resolveStoredPlan(reset, week)).toEqual([480, 480, 240, 0, 480, 0, 0]);
  expect(resolveStoredTarget(reset, week)).toBe(28 * 3600);
});

test("resmî tatil kapsamı mevcut yılı içerir ve kapsam dışı haftalar tespit edilir", () => {
  const uniqueYears = [...new Set(PUBLIC_HOLIDAYS.map(h => Number(h.date.slice(0, 4))))].sort((a, b) => a - b);
  expect<readonly number[]>(PUBLIC_HOLIDAY_YEARS).toEqual(uniqueYears);
  for (const year of PUBLIC_HOLIDAY_YEARS) {
    expect(PUBLIC_HOLIDAYS.filter(h => h.date.startsWith(`${year}-`)).length).toBeGreaterThanOrEqual(15);
  }
  expect(PUBLIC_HOLIDAY_MIN_YEAR).toBe(2026);
  expect(PUBLIC_HOLIDAY_MAX_YEAR).toBe(2028);

  expect(isPublicHolidayYearCovered(2026)).toBe(true);
  expect(isPublicHolidayYearCovered(2027)).toBe(true);
  expect(isPublicHolidayYearCovered(2028)).toBe(true);
  expect(isPublicHolidayYearCovered("2026-10-29")).toBe(true);
  expect(isPublicHolidayYearCovered(2025)).toBe(false);
  expect(isPublicHolidayYearCovered(2029)).toBe(false);
  expect(isPublicHolidayYearCovered("2029-01-01")).toBe(false);
  expect(isPublicHolidayYearCovered("gecersiz")).toBe(false);
  expect(isPublicHolidayYearCovered(NaN)).toBe(false);

  expect(weekHolidayCoverageIssue("2026-10-26")).toBeNull();
  expect(weekHolidayCoverageIssue("2028-12-25")).toBeNull();
  expect(weekHolidayCoverageIssue("2025-01-06")).toBe(2025);
  expect(weekHolidayCoverageIssue("2029-01-01")).toBe(2029);
  expect(weekHolidayCoverageIssue("2029-12-24")).toBe(2029);

  const currentYear = Number(dateKey(Date.now()).slice(0, 4));
  expect(isPublicHolidayYearCovered(currentYear)).toBe(true);
});

test("parsePublicHolidayCatalog geçerli JSON kataloğunu dondurur ve bozuk alanları reddeder", () => {
  expect(BUNDLED_PUBLIC_HOLIDAY_CATALOG.revision).toBe(1);
  expect(
    isPreferredPublicHolidayCatalog(
      { ...BUNDLED_PUBLIC_HOLIDAY_CATALOG, revision: 2 },
      BUNDLED_PUBLIC_HOLIDAY_CATALOG,
    ),
  ).toBe(true);
  expect(
    isPreferredPublicHolidayCatalog(
      { ...BUNDLED_PUBLIC_HOLIDAY_CATALOG, revision: 1, updatedAt: "2026-12-14" },
      BUNDLED_PUBLIC_HOLIDAY_CATALOG,
    ),
  ).toBe(false);

  expect(() => parsePublicHolidayCatalog(null)).toThrow();
  expect(() => parsePublicHolidayCatalog({ ...BUNDLED_PUBLIC_HOLIDAY_CATALOG, schemaVersion: 2 })).toThrow();
  expect(() => parsePublicHolidayCatalog({ ...BUNDLED_PUBLIC_HOLIDAY_CATALOG, revision: 0 })).toThrow();
  expect(() => parsePublicHolidayCatalog({ ...BUNDLED_PUBLIC_HOLIDAY_CATALOG, updatedAt: "2026-02-30" })).toThrow();
  expect(() =>
    parsePublicHolidayCatalog({
      ...BUNDLED_PUBLIC_HOLIDAY_CATALOG,
      years: [2026, 2027, 2028, 2029],
    }),
  ).toThrow("kayıt eksik: 2029");
  expect(() =>
    parsePublicHolidayCatalog({
      ...BUNDLED_PUBLIC_HOLIDAY_CATALOG,
      holidays: [
        ...BUNDLED_PUBLIC_HOLIDAY_CATALOG.holidays,
        { date: "2026-01-01", name: "Tekrar", kind: "full" },
      ],
    }),
  ).toThrow("Yinelenen");
});

test("dinamik katalog güncellemesi idari izinle 9 günlük bayramı ve yeni yılı anında uygular", () => {
  const initialVersion = getPublicHolidayCatalogVersion();
  let notifications = 0;
  const unsubscribe = subscribePublicHolidays(() => {
    notifications++;
  });

  try {
    const updated = parsePublicHolidayCatalog({
      schemaVersion: 1,
      revision: 2,
      updatedAt: "2027-02-20",
      years: [2026, 2027, 2028, 2029],
      holidays: [
        ...BUNDLED_PUBLIC_HOLIDAY_CATALOG.holidays.filter((h) => h.date !== "2027-03-08"),
        { date: "2027-03-08", name: "Ramazan Bayramı İdari İzni (Arife)", kind: "full" },
        { date: "2027-03-12", name: "Ramazan Bayramı İdari İzni", kind: "full" },
        { date: "2029-01-01", name: "Yılbaşı", kind: "full" },
      ],
    });

    expect(applyPublicHolidayCatalog(updated)).toBe(true);
    expect(applyPublicHolidayCatalog(updated)).toBe(false);
    expect(notifications).toBe(1);
    expect(getPublicHolidayCatalogVersion()).toBe(initialVersion + 1);

    // 8 Mart ve 12 Mart tam tatil olunca hafta tamamen tatil olur; yıllık izin günü harcanmaz.
    expect(publicHolidayForDate("2027-03-12")?.name).toBe("Ramazan Bayramı İdari İzni");
    expect(weekHolidayLeaveDays("2027-03-08")).toEqual({ full: [0, 1, 2, 3, 4], half: [] });
    expect(resolveStoredTarget(emptyWorkPlans(), "2027-03-08")).toBe(0);
    expect(
      simulateAnnualLeaveRange({
        startDate: "2027-03-08",
        endDate: "2027-03-12",
        remainingDays: 14,
      }),
    ).toMatchObject({
      leaveDaysUsed: 0,
      breakStart: "2027-03-06",
      breakEnd: "2027-03-14",
      totalBreakDays: 9,
    });

    // Eklenen 2029 yılı kapsanır.
    expect(isPublicHolidayYearCovered(2029)).toBe(true);
    expect(weekHolidayCoverageIssue("2029-01-01")).toBeNull();
  } finally {
    unsubscribe();
    resetPublicHolidayCatalog();
    expect(getPublicHolidayCatalogVersion()).toBeGreaterThanOrEqual(initialVersion + 1);
    expect(isPublicHolidayYearCovered(2029)).toBe(false);
    expect(weekHolidayLeaveDays("2027-03-08")).toEqual({ full: [1, 2, 3], half: [0] });
  }
});
