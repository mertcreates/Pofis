import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import {
  clearWeekLeaveNotice,
  dismissWeekLeaveNotice,
  readDismissedWeekLeaveDays,
} from "@/data/week-leave-notice";
import { presentReport, type Report } from "@/domain/report";
import { DEFAULT_WORK_PLAN } from "@/domain/rules/work-plan";
import { WeekLeaveBanner } from "./week-leave-banner";

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
}

test("WeekLeaveBanner güncel haftada PDKS çakışmasını gösterir, resmî tatil mesaisini ayırır", () => {
  const now = Date.parse("2026-10-15T14:00:00+03:00");
  const today = "2026-10-15";
  const week = "2026-10-12";
  const report: Report = {
    person: { id: "self", name: "Örnek kullanıcı", title: "", unit: "" },
    from: week,
    to: "2026-10-18",
    fetchedAt: new Date(now).toISOString(),
    passages: [
      { date: "2026-10-12", time: "08:30:00", direction: "in" },
      { date: "2026-10-12", time: "17:00:00", direction: "out" },
      { date: "2026-10-15", time: "09:00:00", direction: "in" },
    ],
  };
  const { days } = presentReport(report, [0, 480, 480, 480, 480, 0, 0], now, false);

  // Hem geçmiş kilitli Pazartesi hem bugün izinliyken PDKS geçişi varsa uyarı kapanmaz.
  const conflictHtml = load(
    renderToStaticMarkup(
      <WeekLeaveBanner
        days={days}
        week={week}
        today={today}
        isCurrent
        stale
        targetSeconds={24 * 3600}
        defaultPlan={DEFAULT_WORK_PLAN}
        leaveDays={[0, 3]}
        dismissedDays={[0, 3]}
        onClearConflicts={() => {}}
        onOpenPlan={() => {}}
        onDismiss={() => {}}
      />,
    ),
  );
  expect(conflictHtml(".week-leave-banner--conflict")).toHaveLength(1);
  expect(conflictHtml(".inline-notice-warning").attr("role")).toBe("alert");
  expect(conflictHtml(".week-leave-conflict-text").text()).toContain("Pazartesi, Perşembe");
  expect(conflictHtml(".week-leave-conflict-text").text()).toContain("24 sa");
  expect(conflictHtml(".week-leave-conflict-btn").text()).toBe("İzni kaldır");
  expect(conflictHtml(".week-leave-plan-link").text()).toBe("Mesai planı");

  // Geçmiş hafta görünümünde banner gizlidir.
  expect(
    renderToStaticMarkup(
      <WeekLeaveBanner
        days={days}
        week={week}
        today={today}
        isCurrent={false}
        targetSeconds={24 * 3600}
        defaultPlan={DEFAULT_WORK_PLAN}
        leaveDays={[0, 3]}
        onClearConflicts={() => {}}
      />,
    ),
  ).toBe("");

  // Yalnız tam resmî tatilde (29 Ekim) PDKS kaydı varsa çakışma veya hatırlatma gösterilmez.
  const holidayNow = Date.parse("2026-10-29T12:00:00+03:00");
  const holidayWeek = "2026-10-26";
  const holidayReport: Report = {
    person: { id: "self", name: "Örnek kullanıcı", title: "", unit: "" },
    from: holidayWeek,
    to: "2026-11-01",
    fetchedAt: new Date(holidayNow).toISOString(),
    passages: [
      { date: "2026-10-29", time: "10:00:00", direction: "in" },
      { date: "2026-10-29", time: "13:00:00", direction: "out" },
    ],
  };
  const holidayDays = presentReport(
    holidayReport,
    [480, 480, 240, 0, 480, 0, 0],
    holidayNow,
    false,
  ).days;
  expect(
    renderToStaticMarkup(
      <WeekLeaveBanner
        days={holidayDays}
        week={holidayWeek}
        today="2026-10-29"
        isCurrent
        targetSeconds={28 * 3600}
        defaultPlan={DEFAULT_WORK_PLAN}
        leaveDays={[3]}
        onClearConflicts={() => {}}
      />,
    ),
  ).toBe("");
});

test("WeekLeaveBanner çakışma yokken kapatılabilir hatırlatma gösterir ve gün kümesi değişince yeniden görünür", () => {
  const now = Date.parse("2026-10-14T11:00:00+03:00");
  const today = "2026-10-14";
  const week = "2026-10-12";
  const report: Report = {
    person: { id: "self", name: "Örnek kullanıcı", title: "", unit: "" },
    from: week,
    to: "2026-10-18",
    fetchedAt: new Date(now).toISOString(),
    passages: [{ date: "2026-10-12", time: "08:30:00", direction: "in" }],
  };
  const { days } = presentReport(report, [480, 480, 0, 480, 0, 0, 0], now, false);

  const todayOnly = load(
    renderToStaticMarkup(
      <WeekLeaveBanner
        days={days}
        week={week}
        today={today}
        isCurrent
        targetSeconds={32 * 3600}
        defaultPlan={DEFAULT_WORK_PLAN}
        leaveDays={[2]}
        onOpenPlan={() => {}}
        onDismiss={() => {}}
      />,
    ),
  );
  expect(todayOnly(".week-leave-reminder").attr("role")).toBe("status");
  expect(todayOnly(".week-leave-reminder").text()).toContain("Bugün izinli işaretli");
  expect(todayOnly(".week-leave-reminder").text()).toContain("32 sa");
  expect(todayOnly(".week-leave-plan-link").text()).toBe("Planı kontrol et");
  expect(todayOnly(".week-leave-reminder-dismiss")).toHaveLength(1);

  const multiDay = load(
    renderToStaticMarkup(
      <WeekLeaveBanner
        days={days}
        week={week}
        today={today}
        isCurrent
        targetSeconds={24 * 3600}
        defaultPlan={DEFAULT_WORK_PLAN}
        leaveDays={[2, 4]}
        dismissedDays={[2]}
        onOpenPlan={() => {}}
        onDismiss={() => {}}
      />,
    ),
  );
  expect(multiDay(".week-leave-reminder").text()).toContain("Bu hafta izinli: Çarşamba, Cuma");

  // Aynı gün kümesi kapatıldığında gizlenir; eski raporda da gösterilmez.
  expect(
    renderToStaticMarkup(
      <WeekLeaveBanner
        days={days}
        week={week}
        today={today}
        isCurrent
        targetSeconds={24 * 3600}
        defaultPlan={DEFAULT_WORK_PLAN}
        leaveDays={[2, 4]}
        dismissedDays={[2, 4]}
      />,
    ),
  ).toBe("");
  expect(
    renderToStaticMarkup(
      <WeekLeaveBanner
        days={days}
        week={week}
        today={today}
        isCurrent
        stale
        targetSeconds={24 * 3600}
        defaultPlan={DEFAULT_WORK_PLAN}
        leaveDays={[2, 4]}
      />,
    ),
  ).toBe("");
});

test("week-leave-notice depolaması kapsam, hesap ve hafta değişimini yalıtır", () => {
  const storage = memoryStorage();
  expect(readDismissedWeekLeaveDays("2026-10-12", "live", "acc-1", storage)).toBeNull();

  expect(dismissWeekLeaveNotice("2026-10-12", [4, 2, 4], "live", "acc-1", storage)).toEqual([2, 4]);
  expect(readDismissedWeekLeaveDays("2026-10-12", "live", "acc-1", storage)).toEqual([2, 4]);
  expect(readDismissedWeekLeaveDays("2026-10-19", "live", "acc-1", storage)).toBeNull();
  expect(readDismissedWeekLeaveDays("2026-10-12", "live", "acc-2", storage)).toBeNull();
  expect(readDismissedWeekLeaveDays("2026-10-12", "demo", "acc-1", storage)).toBeNull();

  dismissWeekLeaveNotice("2026-10-12", [1], "demo", null, storage);
  clearWeekLeaveNotice("demo", storage);
  expect(readDismissedWeekLeaveDays("2026-10-12", "demo", null, storage)).toBeNull();
  expect(readDismissedWeekLeaveDays("2026-10-12", "live", "acc-1", storage)).toEqual([2, 4]);
});
