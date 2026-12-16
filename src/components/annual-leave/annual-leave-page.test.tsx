import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import AppShell from "@/components/shell/app-shell.js";
import { createDemoAaAnnualLeaveData, createDemoAnnualLeaveData } from "@/demo/annual-leave";
import {
  applyLeaveDatesToPlans,
  buildLeavePlanSuggestions,
  findStalePlanLeaves,
  findUpcomingBridgeOpportunities,
} from "@/domain/rules/annual-leave";
import { emptyWorkPlans } from "@/domain/rules/work-plan";
import { ui } from "@/lib/ui-text.js";
import {
  AnnualLeaveView,
  resolveDefaultPlannerRange,
  resolveNextPlannerRangeOnStart,
} from "./annual-leave-page";
import { LeaveDatePicker } from "./leave-date-picker";
import {
  formatCompactDateList,
  formatLeaveTypeLabel,
  formatNextEarnCountdown,
  formatShortDate,
  formatShortDateRange,
} from "./format";

test("AppShell başlangıçta Yıllık izin menü düğmesini gösterir ancak görünümü tıklanana kadar yüklemez", () => {
  let calls = 0;
  const html = load(
    renderToStaticMarkup(
      <AppShell
        connected
        appearance={{ theme: "light", ready: true, error: "", save: () => true }}
        annualLeave={{
          onSessionExpired: async () => {},
          today: "2026-10-16",
          loader: async () => {
            calls++;
            return { connected: true, data: createDemoAnnualLeaveData("2026-10-16") };
          },
        }}
      >
        <div>Mesai içeriği</div>
      </AppShell>,
    ),
  );

  const navTexts = html(".sidebar-nav button")
    .map((_, el) => html(el).text().trim())
    .get();
  expect(navTexts).toContain("Yıllık izin");
  expect(html(".annual-leave-page")).toHaveLength(0);
  expect(calls).toBe(0);
});

test("AnnualLeaveView bağlantı formunda yalnızca parola veya kullanıcı adı + parola modlarını sunar", () => {
  const passwordOnly = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        state={{ kind: "connect", reason: "not-connected", requiresUsername: false }}
        refreshing={false}
        refreshError=""
        connecting={false}
        showCancelled={false}
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRefresh={() => {}}
      />,
    ),
  );
  expect(passwordOnly('input[name="username"]')).toHaveLength(0);
  expect(passwordOnly('input[name="password"]')).toHaveLength(1);
  expect(passwordOnly(".annual-leave-connect-wrap h2").text()).toBe("Şifreni doğrula");
  expect(passwordOnly(".annual-leave-connect-mascot").length).toBeGreaterThan(0);
  expect(passwordOnly(".annual-leave-connect-hint")).toHaveLength(0);

  const withUsername = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        state={{
          kind: "connect",
          reason: "source-session-expired",
          requiresUsername: true,
          errorMessage: "Şifre hatalı",
        }}
        refreshing={false}
        refreshError=""
        connecting={false}
        rememberAvailable
        showCancelled={false}
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRefresh={() => {}}
      />,
    ),
  );
  expect(withUsername('input[name="username"]')).toHaveLength(1);
  expect(withUsername('input[name="password"]')).toHaveLength(1);
  expect(withUsername(".annual-leave-connect-wrap h2").text()).toBe("Oturumu yenile");
  expect(withUsername('[role="alert"]').text()).toBe("Şifre hatalı");
  expect(withUsername(".annual-leave-connect-hint").text()).toBe(ui.annualLeave.rememberHint);
});

test("AnnualLeaveView koşullu sendikal/telafi alanlarını, önerileri ve iptal edilenlerin gizlenmesini doğrular", () => {
  const today = "2026-10-16";
  const base = createDemoAnnualLeaveData(today);
  const suggestions = buildLeavePlanSuggestions({
    records: base.records,
    plans: emptyWorkPlans(),
    today,
  });

  // Varsayılan demo verisinde sendikal=0, telafi=0 -> gizli; 1 iptal kaydı gizli ve toggle gösterilir
  const defaultHtml = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        state={{ kind: "loaded", data: base }}
        refreshing={false}
        refreshError=""
        connecting={false}
        suggestions={suggestions}
        showCancelled={false}
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRefresh={() => {}}
      />,
    ),
  );

  expect(defaultHtml(".annual-leave-extra-balances")).toHaveLength(0);
  expect(defaultHtml(".annual-leave-hero-breakdown")).toHaveLength(0);
  expect(defaultHtml(".annual-leave-kpi-number").text()).toBe("16");
  expect(defaultHtml(".annual-leave-suggestions-panel")).toHaveLength(1);
  expect(defaultHtml(".annual-leave-suggestion-row")).toHaveLength(2);
  expect(defaultHtml(".annual-leave-suggestion-row").text()).toContain("Onaylandı");
  expect(defaultHtml(".annual-leave-suggestion-row").text()).toContain("Onay Yolunda");
  expect(defaultHtml(".annual-leave-suggestions-panel button.primary")).toHaveLength(0);
  expect(defaultHtml(".annual-leave-toggle-btn").text().trim()).toBe("İptal edilenler (1)");
  expect(defaultHtml(".annual-leave-toggle-btn").attr("aria-pressed")).toBe("false");
  expect(defaultHtml("tbody tr")).toHaveLength(5);
  expect(defaultHtml("tbody").text()).not.toContain("İptal Edildi");
  expect(defaultHtml(".annual-leave-bulk-badge").text().trim()).toBe("Devir");

  // Sendikal izin > 0 ana kartta toplam + kırılım olarak görünür; Telafi > 0 iken kalan odaklı satır olarak açılır
  const expandedData = {
    ...base,
    summary: {
      ...base.summary,
      unionLeaveRemainingDays: 1,
      compTime: {
        earnedDays: 2,
        usedDays: 0.5,
        status: "1,5 Gün Kalan",
        lastUseDate: "2026-12-31",
      },
    },
  };
  const expandedHtml = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        today={today}
        state={{ kind: "loaded", data: expandedData }}
        refreshing={false}
        refreshError=""
        connecting={false}
        suggestions={[]}
        showCancelled
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRefresh={() => {}}
      />,
    ),
  );

  expect(expandedHtml(".annual-leave-kpi-number").text()).toBe("17");
  expect(expandedHtml(".annual-leave-hero-breakdown").text().trim()).toBe("16 yıllık + 1 sendikal");
  expect(expandedHtml('.annual-leave-breakdown-item[data-tone="accent"]').attr("title")).toBe(
    "Planlama sonrası: 15 gün",
  );
  const extraBalancesText = expandedHtml(".annual-leave-balance-card .annual-leave-extra-balances").text();
  expect(extraBalancesText).toContain("Telafi izni");
  expect(extraBalancesText).toContain("1,5 gün kalan");
  expect(extraBalancesText).toContain("0,5 kullanıldı");
  expect(extraBalancesText).not.toContain("1,5 / 2");
  expect(extraBalancesText).toContain("Son gün 31 Ara");
  expect(extraBalancesText).not.toContain("Çalışma");
  expect(extraBalancesText).not.toContain("Aktif");
  expect(extraBalancesText).not.toContain("sendikal");
  expect(expandedHtml(".annual-leave-toggle-btn").text().trim()).toBe("İptal edilenler (1)");
  expect(expandedHtml(".annual-leave-toggle-btn").attr("aria-pressed")).toBe("true");
  expect(expandedHtml("tbody tr")).toHaveLength(6);
  expect(expandedHtml("tbody").text()).toContain("İptal Edildi");
});

test("annual-leave format yardımcıları tarih aralığı, Türkçe unvan ve geri sayımı doğru üretir", () => {
  expect(formatShortDate("2023-11-08")).toBe("8 Kas 2023");
  expect(formatShortDate("2026-12-31", 2026)).toBe("31 Ara");
  expect(formatShortDate("2027-11-08", 2026)).toBe("8 Kas 2027");
  expect(formatShortDate(null)).toBe("-");
  expect(formatShortDateRange("2026-12-03", "2026-12-03")).toBe("3 Ara 2026");
  expect(formatShortDateRange("2026-12-03", "2026-12-03", 2026)).toBe("3 Ara");
  expect(formatShortDateRange("2026-10-26", "2026-10-30")).toBe("26–30 Eki 2026");
  expect(formatShortDateRange("2026-10-26", "2026-10-30", 2026)).toBe("26–30 Eki");
  expect(formatShortDateRange("2026-07-29", "2026-08-02")).toBe("29 Tem – 2 Ağu 2026");
  expect(formatShortDateRange("2026-07-29", "2026-08-02", 2026)).toBe("29 Tem – 2 Ağu");
  expect(formatShortDateRange("2026-12-28", "2027-01-04", 2026)).toBe("28 Ara 2026 – 4 Oca 2027");

  expect(formatLeaveTypeLabel("ÖHT YILLIK İZİN")).toBe("Yıllık İzin");
  expect(formatLeaveTypeLabel("ÖHT SAĞLIK RAPORU")).toBe("Sağlık Raporu");
  expect(formatLeaveTypeLabel("EVLİLİK VE MAZERET İZNİ")).toBe("Evlilik ve Mazeret İzni");
  expect(formatLeaveTypeLabel("Ücretli İzin")).toBe("Ücretli İzin");

  expect(formatNextEarnCountdown("2027-11-08", "2026-10-16")).toBe("1 yıl 23 gün");
  expect(formatNextEarnCountdown("2027-11-08", "2026-08-16")).toBe("1 yıl 2 ay 23 gün");
  expect(formatNextEarnCountdown("2027-11-08", "2026-11-08")).toBe("1 yıl");
  expect(formatNextEarnCountdown("2027-11-08", "2026-12-15")).toBe("10 ay 24 gün");
  expect(formatNextEarnCountdown("2026-12-15", "2026-12-15")).toBe("Bugün");
  expect(formatNextEarnCountdown("2026-12-16", "2026-12-15")).toBe("Yarın");
  expect(formatNextEarnCountdown("2026-12-25", "2026-12-15")).toBe("10 gün");
  expect(formatNextEarnCountdown("2026-12-14", "2026-12-15")).toBe("");

  expect(formatCompactDateList(["2026-10-28"])).toBe("28 Eki 2026");
  expect(formatCompactDateList(["2026-10-28"], 2026)).toBe("28 Eki");
  expect(formatCompactDateList(["2026-10-19", "2026-10-20"], 2026)).toBe("19–20 Eki");
  expect(formatCompactDateList(["2026-10-28", "2026-10-30"])).toBe("28 Eki 2026, 30 Eki 2026");
  expect(
    formatCompactDateList(["2026-08-02", "2026-07-30", "2026-07-31", "2026-08-01", "2026-07-31"]),
  ).toBe("30 Tem – 2 Ağu 2026");
  expect(formatCompactDateList([])).toBe("");
  expect(formatCompactDateList(["invalid"])).toBe("");
});

test("AnnualLeaveView planlama farkını, yıl filtresini ve erişilebilir tablo sarmalayıcısını koşullu gösterir", () => {
  const today = "2026-12-15";
  const base = createDemoAnnualLeaveData(today);

  // Demo verisi 2026 kayıtları + 2025/2026 çok yıllı devir içerecek şekilde sınanır
  const multiYearData = {
    ...base,
    records: [
      ...base.records,
      {
        id: "past-year-1",
        leaveType: "ÖHT YILLIK İZİN",
        requestedDate: "2025-08-01",
        startDate: "2025-08-10",
        endDate: "2025-08-14",
        days: 5,
        status: "approved" as const,
        statusLabel: "Onaylandı",
        isBulkAdjustment: false,
      },
    ],
  };

  const withDiff = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        today={today}
        state={{ kind: "loaded", data: multiYearData }}
        refreshing={false}
        refreshError=""
        connecting={false}
        showCancelled={false}
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRefresh={() => {}}
      />,
    ),
  );

  expect(withDiff('.annual-leave-breakdown-item[data-tone="accent"]').attr("title")).toBe(
    "Planlama sonrası: 14 gün",
  );
  expect(withDiff(".annual-leave-milestone-fact-sub").text()).toContain("10 ay 24 gün");
  expect(withDiff(".annual-leave-milestone-fact-sub").text()).not.toContain("kaldı");
  expect(withDiff(".annual-leave-year-segments button").map((_, el) => withDiff(el).text()).get()).toEqual([
    "Tümü",
    "2026",
    "2025",
  ]);
  expect(withDiff(".annual-leave-records-wrap").attr("role")).toBe("region");
  expect(withDiff(".annual-leave-records-wrap").attr("tabindex")).toBe("0");
  expect(withDiff('.annual-leave-type-main span[title="ÖHT YILLIK İZİN"]').first().text()).toBe(
    "Yıllık İzin",
  );

  // Onayda ve Planlanan sıfırken gizlenir; tüm kayıtlar tek yıldayken yıl filtresi gizlenir
  const singleYearNoDiff = {
    ...base,
    summary: {
      ...base.summary,
      pendingApprovalDays: 0,
      plannedDays: 0,
      remainingAfterPlannedDays: base.summary.remainingDays,
    },
    records: base.records.map((rec) => ({
      ...rec,
      startDate: "2026-06-01",
      endDate: "2026-06-01",
    })),
  };

  const quietHtml = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        today={today}
        state={{ kind: "loaded", data: singleYearNoDiff }}
        refreshing={false}
        refreshError=""
        connecting={false}
        showCancelled={false}
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRefresh={() => {}}
      />,
    ),
  );

  expect(quietHtml(".annual-leave-breakdown-item")).toHaveLength(2);
  expect(quietHtml(".annual-leave-breakdown").text()).not.toContain("Onayda");
  expect(quietHtml(".annual-leave-breakdown").text()).not.toContain("Planlanan");
  expect(quietHtml(".annual-leave-year-segments")).toHaveLength(0);
  expect(quietHtml(".annual-leave-count")).toHaveLength(0);
});

test("AnnualLeaveView üst KKYS kısayolunu, İzin planla modalını, sıradaki izin kartını, birleşik izin geçmişi kartını, satır plan bağını ve Devir ipucunu sunar", () => {
  const today = "2026-10-16";
  const data = createDemoAnnualLeaveData(today);
  // Demo veride demo-leave-upcoming (nextWeek: 2026-10-19..2026-10-20) planda işaretli olsun, demo-leave-pending işaretli olmasın
  const plans = applyLeaveDatesToPlans(emptyWorkPlans(), ["2026-10-19", "2026-10-20"]);

  const markup = renderToStaticMarkup(
    <AnnualLeaveView
      visible
      today={today}
      plans={plans}
      state={{ kind: "loaded", data }}
      refreshing={false}
      refreshError=""
      connecting={false}
      showCancelled={false}
      onToggleCancelled={() => {}}
      onConnect={async () => {}}
      onRetry={() => {}}
      onRefresh={() => {}}
      onApplyRecordDates={() => {}}
      onRemoveRecordDates={() => {}}
    />,
  );
  const html = load(markup);

  // Header bağlantıları, Yenile ipucu ve İzin planla tetikleyicisi
  expect(html(".annual-leave-refresh-btn").attr("title")).toContain("Son güncelleme:");
  expect(html(".annual-leave-source-link").attr("href")).toBe("https://kkys.trt.net.tr/home.aspx");
  expect(html(".annual-leave-source-link").text()).toContain("KKYS’de aç");
  expect(html(".annual-leave-header-actions .annual-leave-planner-trigger").text().trim()).toBe("İzin planla");

  // Kalan izin sol kartı ve Sıradaki izin + Sonraki hak ediş sağ kartı birlikte sunulur
  expect(html(".annual-leave-balance-card h2").text()).toBe("Kalan izin");
  const rightCard = html(".annual-leave-milestone-card");
  expect(rightCard.find("h2").text()).toBe("Sıradaki izin");
  expect(rightCard.find(".annual-leave-milestone-date").text()).toBe("19–20 Eki");
  expect(rightCard.text()).toContain("3 gün sonra");
  expect(rightCard.text()).toContain("Mesai planında");
  expect(rightCard.find(".annual-leave-row-remove-btn").text()).toBe("Plandan çıkar");
  expect(rightCard.find(".annual-leave-milestone-facts").text()).toContain("Sonraki hak ediş");
  expect(rightCard.find(".annual-leave-milestone-facts").text()).toContain("8 Kas 2027");
  expect(rightCard.find(".annual-leave-milestone-facts").text()).toContain("Kıdem");
  expect(html(".annual-leave-count")).toHaveLength(0);

  // Planlayıcı modalı başlangıçta kapalıdır
  expect(html(".annual-leave-planner-modal")).toHaveLength(0);

  // İzin planla modalı açıldığında varsayılan olarak sonraki ilk müsait iş gününü seçer; köprüler tek tıkla seçilir
  const modalHtml = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        initialPlannerOpen
        today={today}
        plans={plans}
        state={{ kind: "loaded", data }}
        refreshing={false}
        refreshError=""
        connecting={false}
        showCancelled={false}
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRefresh={() => {}}
      />,
    ),
  );
  expect(modalHtml("dialog.app-modal.annual-leave-planner-modal")).toHaveLength(1);
  expect(modalHtml(".annual-leave-planner-modal .app-modal-header h2").text()).toBe("İzin planla");
  expect(modalHtml(".annual-leave-planner-modal .app-modal-header p")).toHaveLength(0);
  expect(modalHtml('.annual-leave-planner-fields input[type="date"]')).toHaveLength(0);
  expect(modalHtml("button.leave-date-trigger")).toHaveLength(2);
  expect(modalHtml("button.annual-leave-planner-clear").text()).toBe(ui.annualLeave.plannerClear);
  expect(
    modalHtml(".leave-date-trigger-text")
      .map((_, el) => modalHtml(el).text())
      .get(),
  ).toEqual(["21 Eki 2026", "21 Eki 2026"]);
  expect(modalHtml('.annual-leave-bridge-item[aria-pressed="true"]')).toHaveLength(0);
  expect(modalHtml(".annual-leave-day-strip .annual-leave-day-tile")).toHaveLength(1);
  expect(modalHtml(".annual-leave-day-tile-weekday").first().text()).toBe("Çar");
  expect(modalHtml(".annual-leave-day-tile-role").text()).toBe("İzin");
  expect(modalHtml(".annual-leave-day-legend")).toHaveLength(0);
  expect(modalHtml(".annual-leave-calc-span").text()).toContain("·");
  expect(modalHtml(".annual-leave-bridge-item").length).toBeGreaterThanOrEqual(4);
  expect(modalHtml(".annual-leave-bridge-item").length).toBeLessThanOrEqual(5);
  expect(modalHtml(".annual-leave-bridge-item").first().text()).toContain("gün →");
  expect(modalHtml(".annual-leave-bridge-item").first().text()).not.toContain("İzin:");
  expect(modalHtml(".annual-leave-bridge-item").first().text()).not.toContain("Alınacak");
  expect(modalHtml("button.annual-leave-bridges-more")).toHaveLength(0);

  // Köprü veya çok günlü aralık seçildiğinde 3 satırlı gün şeridi, hafta sonu sadeleştirmesi ve tekilleşmiş tatil adı çalışır
  const ramazanData = createDemoAnnualLeaveData("2027-02-01");
  const ramazanBridge = findUpcomingBridgeOpportunities({
    today: "2027-02-01",
    remainingDays: ramazanData.summary.remainingAfterPlannedDays,
    defaultPlan: plans.defaultPlan,
    limit: 8,
  })[0]!;
  const ramazanModalHtml = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        initialPlannerOpen
        initialPlannerRange={{ start: ramazanBridge.leaveStart, end: ramazanBridge.leaveEnd }}
        today="2027-02-01"
        plans={plans}
        state={{ kind: "loaded", data: ramazanData }}
        refreshing={false}
        refreshError=""
        connecting={false}
        showCancelled={false}
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRefresh={() => {}}
      />,
    ),
  );
  expect(ramazanModalHtml('.annual-leave-bridge-item[aria-pressed="true"]')).toHaveLength(1);
  expect(ramazanModalHtml(".annual-leave-day-strip .annual-leave-day-tile").length).toBeGreaterThanOrEqual(4);
  expect(ramazanModalHtml(".annual-leave-day-tile-weekday").first().text()).toMatch(/^(Pzt|Sal|Çar|Per|Cum|Cmt|Paz)$/);
  expect(ramazanModalHtml(".annual-leave-day-tile-role").text()).toContain("İzin");
  expect(ramazanModalHtml(".annual-leave-day-tile-role").text()).toContain("Tatil");
  expect(ramazanModalHtml('.annual-leave-day-tile[data-kind="weekend"] .annual-leave-day-tile-role')).toHaveLength(0);
  const factsText = ramazanModalHtml(".annual-leave-calc-facts").text();
  expect(factsText).toBe("Ramazan Bayramı");
  expect(factsText).not.toContain("Arifesi");
  expect(factsText).not.toContain("(1. Gün)");
  expect(factsText).not.toContain("Arife yarım gün sayılır");
  expect(ramazanModalHtml(".annual-leave-bridge-item")).toHaveLength(4);
  expect(ramazanModalHtml("button.annual-leave-bridges-more")).toHaveLength(0);

  // Yıl özeti ve etkileşimli 12 aylık şerit tabloyla tek İzin geçmişi kartında birleşir
  const recordsCard = html(".annual-leave-records-card");
  expect(recordsCard).toHaveLength(1);
  expect(recordsCard.find(".annual-leave-year-strip")).toHaveLength(1);
  expect(recordsCard.find(".annual-leave-records-wrap")).toHaveLength(1);
  expect(recordsCard.find(".annual-leave-year-summary").text()).toContain("yıllık izin");
  expect(recordsCard.find(".annual-leave-year-summary").text()).toContain("diğer izin");
  expect(recordsCard.find(".annual-leave-month-cell")).toHaveLength(12);
  expect(recordsCard.find("button.annual-leave-month-cell").length).toBeGreaterThan(0);
  expect(recordsCard.find("button.annual-leave-month-cell").first().attr("aria-pressed")).toBe("false");
  expect(recordsCard.find("div.annual-leave-month-cell").length).toBeGreaterThan(0);

  // Yıllık dışı izin satırı sakin tonu korunur; gereksiz not yok ve Talep yalnız onay bekleyen satırda görünür
  expect(html("tbody .annual-leave-cell-days--non-annual")).toHaveLength(1);
  expect(html("tbody").text()).not.toContain("Yıllık izinden düşmez");
  expect(html("tbody tr")).toHaveLength(5);
  expect(html("tbody tr").filter((_, el) => html(el).text().includes("Talep:"))).toHaveLength(1);
  expect(html("tbody .annual-leave-row-in-plan")).toHaveLength(1);
  expect(html("tbody .annual-leave-row-plan-btn")).toHaveLength(1);
  expect(html("tbody .annual-leave-row-remove-btn")).toHaveLength(1);
  expect(html("tbody .annual-leave-row-remove-btn").text()).toBe("Plandan çıkar");
  expect(html(".annual-leave-bulk-trigger").attr("aria-label")).toContain("Önceki dönemden toplu");
});

test("AnnualLeaveView sakin öneri satırında yinelenen tarihi kaldırır ve kapatılabilir onay çubuğu gösterir", () => {
  const today = "2026-10-16";
  const base = createDemoAnnualLeaveData(today);
  const octoberBridgeData = {
    ...base,
    records: [
      {
        id: "cumhuriyet-bridge",
        leaveType: "ÖHT YILLIK İZİN",
        requestedDate: today,
        startDate: "2026-10-28",
        endDate: "2026-10-29",
        days: 1.5,
        status: "pending" as const,
        statusLabel: "Onay Yolunda",
        isBulkAdjustment: false,
      },
    ],
  };

  const suggestions = buildLeavePlanSuggestions({
    records: octoberBridgeData.records,
    plans: emptyWorkPlans(),
    today,
  });

  const staleCancelledRecord = {
    id: "cancelled-order-check",
    leaveType: "ÖHT YILLIK İZİN",
    requestedDate: today,
    startDate: "2026-11-09",
    endDate: "2026-11-10",
    days: 2,
    status: "cancelled" as const,
    statusLabel: "İptal Edildi",
    isBulkAdjustment: false,
  };
  const orderData = {
    ...base,
    summary: {
      ...base.summary,
      compTime: {
        earnedDays: 1,
        usedDays: 0,
        status: "Aktif",
        lastUseDate: "2026-12-31",
      },
    },
    records: [
      ...octoberBridgeData.records,
      staleCancelledRecord,
      {
        id: "upcoming-order-check",
        leaveType: "ÖHT YILLIK İZİN",
        requestedDate: today,
        startDate: "2026-10-19",
        endDate: "2026-10-20",
        days: 2,
        status: "approved" as const,
        statusLabel: "Onaylandı",
        isBulkAdjustment: false,
      },
    ],
  };
  const orderPlans = applyLeaveDatesToPlans(emptyWorkPlans(), ["2026-10-19", "2026-10-20", "2026-11-09"]);
  const orderMarkup = renderToStaticMarkup(
    <AnnualLeaveView
      visible
      today={today}
      plans={orderPlans}
      suggestions={suggestions}
      stalePlanLeaves={findStalePlanLeaves({ records: orderData.records, plans: orderPlans, today })}
      state={{ kind: "loaded", data: orderData }}
      refreshing={false}
      refreshError=""
      connecting={false}
      appliedMessage="Mesai planına eklendi: 19–20 Eki 2026"
      appliedUndoLabel="Geri al"
      showCancelled={false}
      onToggleCancelled={() => {}}
      onConnect={async () => {}}
      onRetry={() => {}}
      onRefresh={() => {}}
      onRemoveRecordDates={() => {}}
      onUndoApplied={() => {}}
      onDismissAppliedMessage={() => {}}
    />,
  );
  expect(orderMarkup).not.toContain("annual-leave-suggestions-panel");
  const zeroUsedCompText = load(orderMarkup)(".annual-leave-extra-balances").text();
  expect(zeroUsedCompText).toContain("1 gün kalan");
  expect(zeroUsedCompText).not.toContain("kullanıldı");

  const withFeedback = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        today={today}
        state={{ kind: "loaded", data: octoberBridgeData }}
        refreshing={false}
        refreshError=""
        connecting={false}
        suggestions={suggestions}
        appliedMessage="Mesai planına eklendi: 19–20 Eki"
        appliedUndoLabel="Geri al"
        showCancelled={false}
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRefresh={() => {}}
        onUndoApplied={() => {}}
        onDismissAppliedMessage={() => {}}
      />,
    ),
  );

  expect(withFeedback(".annual-leave-suggestions-panel")).toHaveLength(1);
  expect(withFeedback(".annual-leave-suggestion-row")).toHaveLength(1);
  expect(withFeedback(".annual-leave-suggestion-dates").text()).toBe("28 Eki");
  expect(withFeedback(".annual-leave-suggestion-row").text()).not.toContain("28–29 Eki");
  expect(withFeedback(".annual-leave-suggestions-panel button.primary")).toHaveLength(0);
  expect(withFeedback(".annual-leave-suggestion-apply-btn").text()).toBe("Plana ekle");
  expect(withFeedback(".annual-leave-suggestion-apply-btn").attr("aria-label")).toContain("28 Eki");
  expect(withFeedback(".annual-leave-suggestion-apply-btn").attr("aria-label")).toContain(
    "Mesai planına ekle",
  );

  expect(withFeedback(".annual-leave-plan-feedback")).toHaveLength(1);
  expect(withFeedback(".annual-leave-plan-feedback").attr("role")).toBe("status");
  expect(withFeedback(".annual-leave-plan-feedback").text()).toContain(
    "Mesai planına eklendi: 19–20 Eki",
  );
  expect(withFeedback(".annual-leave-feedback-undo").text()).toBe("Geri al");
  expect(withFeedback(".annual-leave-feedback-dismiss")).toHaveLength(1);
  expect(withFeedback(".annual-leave-sync-region .inline-notice-info")).toHaveLength(0);

  const withoutDismiss = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        today={today}
        state={{ kind: "loaded", data: octoberBridgeData }}
        refreshing={false}
        refreshError=""
        connecting={false}
        appliedMessage="Mesai planına eklendi: 28 Eki 2026"
        showCancelled={false}
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRefresh={() => {}}
      />,
    ),
  );
  expect(withoutDismiss(".annual-leave-feedback-dismiss")).toHaveLength(0);
  expect(withoutDismiss(".annual-leave-feedback-undo")).toHaveLength(0);
});

test("AnnualLeaveView iptal/reddedilmiş iznin planda kalma uyarısını sunar ve çakışan aktif kayıtta tekrarlamaz", () => {
  const today = "2026-10-16";
  const base = createDemoAnnualLeaveData(today);
  const plans = applyLeaveDatesToPlans(emptyWorkPlans(), ["2026-11-02", "2026-11-03"]);
  const cancelledRecord = {
    id: "cancelled-still-in-plan",
    leaveType: "ÖHT YILLIK İZİN",
    requestedDate: today,
    startDate: "2026-11-02",
    endDate: "2026-11-03",
    days: 2,
    status: "cancelled" as const,
    statusLabel: "İptal Edildi",
    isBulkAdjustment: false,
  };
  const dataWithStale = {
    ...base,
    records: [cancelledRecord],
  };

  const stalePlanLeaves = findStalePlanLeaves({
    records: dataWithStale.records,
    plans,
    today,
  });
  expect(stalePlanLeaves).toHaveLength(1);

  const hiddenCancelledHtml = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        today={today}
        plans={plans}
        stalePlanLeaves={stalePlanLeaves}
        state={{ kind: "loaded", data: dataWithStale }}
        refreshing={false}
        refreshError=""
        connecting={false}
        showCancelled={false}
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRefresh={() => {}}
        onRemoveRecordDates={() => {}}
      />,
    ),
  );

  expect(hiddenCancelledHtml(".annual-leave-stale-panel")).toHaveLength(1);
  expect(hiddenCancelledHtml("#annual-leave-stale-title").text()).toBe(
    "2–3 Kas izni iptal edilmiş ama hâlâ Mesai planında.",
  );
  expect(hiddenCancelledHtml(".annual-leave-stale-row")).toHaveLength(0);
  expect(hiddenCancelledHtml(".annual-leave-stale-remove-btn").text()).toBe("Plandan çıkar");

  const multiStaleHtml = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        today={today}
        plans={plans}
        stalePlanLeaves={[
          stalePlanLeaves[0]!,
          {
            recordId: "rejected-still-in-plan",
            leaveType: "ÖHT YILLIK İZİN",
            status: "rejected",
            statusLabel: "Reddedildi",
            startDate: "2026-11-11",
            endDate: "2026-11-12",
            dates: ["2026-11-11", "2026-11-12"],
          },
        ]}
        state={{ kind: "loaded", data: dataWithStale }}
        refreshing={false}
        refreshError=""
        connecting={false}
        showCancelled={false}
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRefresh={() => {}}
        onRemoveRecordDates={() => {}}
      />,
    ),
  );
  expect(multiStaleHtml(".annual-leave-stale-title").text()).toBe(
    "İptal veya reddedilen izinler Mesai planında kalmış",
  );
  expect(multiStaleHtml(".annual-leave-stale-row")).toHaveLength(2);
  expect(multiStaleHtml(".annual-leave-stale-row").text()).toContain("2–3 Kas");
  expect(multiStaleHtml(".annual-leave-stale-row").text()).toContain("11–12 Kas");

  const shownCancelledHtml = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        today={today}
        plans={plans}
        stalePlanLeaves={stalePlanLeaves}
        state={{ kind: "loaded", data: dataWithStale }}
        refreshing={false}
        refreshError=""
        connecting={false}
        showCancelled
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRefresh={() => {}}
        onRemoveRecordDates={() => {}}
      />,
    ),
  );

  expect(shownCancelledHtml("tbody .annual-leave-row-stale").text()).toBe("Mesai planında kalmış");
  expect(shownCancelledHtml("tbody .annual-leave-row-remove-btn").text()).toBe("Plandan çıkar");

  const coveredData = {
    ...base,
    records: [
      cancelledRecord,
      {
        ...cancelledRecord,
        id: "active-replacement",
        status: "approved" as const,
        statusLabel: "Onaylandı",
      },
    ],
  };
  const coveredHtml = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        today={today}
        plans={plans}
        stalePlanLeaves={findStalePlanLeaves({ records: coveredData.records, plans, today })}
        state={{ kind: "loaded", data: coveredData }}
        refreshing={false}
        refreshError=""
        connecting={false}
        showCancelled
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRefresh={() => {}}
        onRemoveRecordDates={() => {}}
      />,
    ),
  );
  expect(coveredHtml(".annual-leave-stale-panel")).toHaveLength(0);
  expect(coveredHtml("tbody .annual-leave-row-stale")).toHaveLength(0);
});

test("AnnualLeaveView AA Portalı özeti, Devir kırılımı, ikincil bakiye kartı, iptal beklentisi, negatif/eksik bakiye ve yanlış kaynak geçişini işler", () => {
  const today = "2026-10-16";
  const aaData = createDemoAaAnnualLeaveData(today);
  const aaHtml = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        today={today}
        plans={emptyWorkPlans()}
        state={{ kind: "loaded", data: aaData }}
        refreshing={false}
        refreshError=""
        connecting={false}
        showCancelled={false}
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRefresh={() => {}}
        onApplyRecordDates={() => {}}
        onRemoveRecordDates={() => {}}
      />,
    ),
  );

  expect(aaHtml(".annual-leave-source-link").attr("href")).toBe("https://yenimedya.trt.net.tr/leaves");
  expect(aaHtml(".annual-leave-source-link").text()).toContain("AA Portalı’nda aç");
  expect(aaHtml(".annual-leave-summary-grid--single")).toHaveLength(0);
  expect(aaHtml(".annual-leave-milestone-card h2").text()).toBe("Sıradaki izin");
  expect(aaHtml(".annual-leave-milestone-card .annual-leave-row-plan-btn").text()).toBe("Plana ekle");
  expect(aaHtml("tbody .annual-leave-row-plan-btn").text()).toBe("Plana ekle");
  expect(aaHtml(".annual-leave-milestone-card .annual-leave-milestone-facts")).toHaveLength(0);
  expect(aaHtml(".annual-leave-breakdown").text()).toContain("Devir");
  const aaExtra = aaHtml(".annual-leave-balance-card .annual-leave-extra-balances").text();
  expect(aaExtra).toContain("Mazeret İzni");
  expect(aaExtra).toContain("4 gün kalan");
  expect(aaExtra).toContain("1 kullanıldı");
  expect(aaExtra).not.toContain("4 / 5");
  expect(aaHtml(".annual-leave-badge--cancel-pending").text()).toContain("İptal onayı bekliyor");

  const nextHalfDay = aaData.records[0]!.startDate;
  const aaInPlanHtml = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        today={today}
        plans={applyLeaveDatesToPlans(emptyWorkPlans(), [nextHalfDay], undefined, "half")}
        state={{ kind: "loaded", data: aaData }}
        refreshing={false}
        refreshError=""
        connecting={false}
        showCancelled={false}
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRefresh={() => {}}
        onApplyRecordDates={() => {}}
        onRemoveRecordDates={() => {}}
      />,
    ),
  );
  expect(aaInPlanHtml(".annual-leave-milestone-card").text()).toContain("Mesai planında");
  expect(aaInPlanHtml(".annual-leave-milestone-card .annual-leave-row-remove-btn").text()).toBe(
    "Plandan çıkar",
  );

  const aaSuggestionRecords = [
    {
      ...aaData.records[0]!,
      id: "demo-aa-earlier",
      startDate: "2026-10-19",
      endDate: "2026-10-19",
      days: 1,
      status: "approved" as const,
      statusLabel: "Onaylandı",
    },
    aaData.records[0]!,
  ];
  const aaHalfSuggestions = buildLeavePlanSuggestions({
    records: [aaData.records[0]!],
    plans: emptyWorkPlans(),
    today,
  });
  const aaSuggestionHtml = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        today={today}
        plans={emptyWorkPlans()}
        suggestions={aaHalfSuggestions}
        state={{ kind: "loaded", data: { ...aaData, records: aaSuggestionRecords } }}
        refreshing={false}
        refreshError=""
        connecting={false}
        showCancelled={false}
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRefresh={() => {}}
        onApplySuggestion={() => {}}
        onApplyRecordDates={() => {}}
        onRemoveRecordDates={() => {}}
      />,
    ),
  );
  expect(aaSuggestionHtml(".annual-leave-suggestions-panel .annual-leave-suggestion-days").text()).toBe(
    "Yarım gün",
  );

  // Yaklaşan izni olmayan AA Portalı kullanıcısında tek sütunlu özet ve sıfır kullanımlı ikincil bakiye sade görünür
  const aaNoUpcomingHtml = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        today={today}
        plans={emptyWorkPlans()}
        state={{
          kind: "loaded",
          data: {
            ...aaData,
            summary: {
              ...aaData.summary,
              otherBalances: [
                {
                  code: "EXCUSE",
                  name: "Mazeret İzni",
                  totalDays: 5,
                  usedDays: 0,
                  pendingDays: 0,
                  remainingDays: 5,
                },
              ],
            },
            records: aaData.records.filter((record) => record.endDate < today),
          },
        }}
        refreshing={false}
        refreshError=""
        connecting={false}
        showCancelled={false}
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRefresh={() => {}}
      />,
    ),
  );
  expect(aaNoUpcomingHtml(".annual-leave-summary-grid--single")).toHaveLength(1);
  expect(aaNoUpcomingHtml(".annual-leave-milestone-card")).toHaveLength(0);
  const aaNoUsedExtra = aaNoUpcomingHtml(".annual-leave-extra-balances").text();
  expect(aaNoUsedExtra).toContain("5 gün kalan");
  expect(aaNoUsedExtra).not.toContain("kullanıldı");

  // Negatif bakiye KPI vurgusu
  const negativeData = {
    ...aaData,
    summary: { ...aaData.summary, remainingDays: -2, remainingAfterPlannedDays: -2 },
  };
  const negativeHtml = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        today={today}
        plans={emptyWorkPlans()}
        state={{ kind: "loaded", data: negativeData }}
        refreshing={false}
        refreshError=""
        connecting={false}
        showCancelled={false}
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRefresh={() => {}}
      />,
    ),
  );
  expect(negativeHtml("[data-negative='true']")).toHaveLength(1);

  // Eksik bakiye kartı ve LEAVE_WRONG_SOURCE yönlendirme düğmesi (error + connect durumları)
  const missingData = {
    ...aaData,
    summary: { ...aaData.summary, balanceMissing: true, remainingDays: 0, remainingAfterPlannedDays: 0 },
  };
  const missingHtml = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        today={today}
        plans={emptyWorkPlans()}
        state={{ kind: "loaded", data: missingData }}
        refreshing={false}
        refreshError=""
        connecting={false}
        showCancelled={false}
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRefresh={() => {}}
      />,
    ),
  );
  expect(missingHtml(".annual-leave-balance-missing").text()).toContain("İzin bakiyesi tanımlanmamış");
  expect(missingHtml(".annual-leave-breakdown")).toHaveLength(0);

  const wrongSourceErrorHtml = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        today={today}
        plans={emptyWorkPlans()}
        state={{
          kind: "error",
          message: "Bu hesap AA Portalında görünüyor",
          code: "LEAVE_WRONG_SOURCE",
          suggestedSource: "aa-portal",
        }}
        refreshing={false}
        refreshError=""
        connecting={false}
        showCancelled={false}
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRetryWithSource={() => {}}
        onRefresh={() => {}}
      />,
    ),
  );
  expect(wrongSourceErrorHtml(".annual-leave-error-actions button.secondary").text()).toContain("AA Portalı");

  const wrongSourceConnectHtml = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        today={today}
        plans={emptyWorkPlans()}
        state={{
          kind: "connect",
          reason: "not-connected",
          requiresUsername: false,
          errorMessage: "Bu hesap KKYS üzerinde görünüyor",
          suggestedSource: "kkys",
        }}
        refreshing={false}
        refreshError=""
        connecting={false}
        showCancelled={false}
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRetryWithSource={() => {}}
        onRefresh={() => {}}
      />,
    ),
  );
  expect(wrongSourceConnectHtml(".annual-leave-connect-wrap button.secondary").text()).toContain("KKYS");
});

test("AnnualLeaveView sıradaki izni öneri kutusunda tekrarlamaz ve iptal uyarısı varken öneri panelini erteler", () => {
  const today = "2026-10-16";
  const base = createDemoAnnualLeaveData(today);
  const plans = emptyWorkPlans();
  const suggestions = buildLeavePlanSuggestions({ records: base.records, plans, today });
  expect(suggestions.length).toBeGreaterThanOrEqual(2);

  // Sıradaki izin (`19-20 Eki 2026`) kendi eylemiyle üst şeritteyken öneri panelinde yinelenmez
  const deduplicatedHtml = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        today={today}
        plans={plans}
        state={{ kind: "loaded", data: base }}
        suggestions={suggestions}
        refreshing={false}
        refreshError=""
        connecting={false}
        showCancelled={false}
        onToggleCancelled={() => {}}
        onConnect={async () => {}}
        onRetry={() => {}}
        onRefresh={() => {}}
        onApplyRecordDates={() => {}}
      />,
    ),
  );
  expect(deduplicatedHtml(".annual-leave-milestone-card .annual-leave-row-plan-btn").text()).toBe("Plana ekle");
  expect(deduplicatedHtml(".annual-leave-suggestion-row")).toHaveLength(suggestions.length - 1);
  expect(deduplicatedHtml(".annual-leave-suggestions-panel").text()).not.toContain("19–20 Eki");
});

test("resolveNextPlannerRangeOnStart ve LeaveDatePicker boş durum ile akıllı aralık sıfırlamasını uygular", () => {
  expect(
    resolveNextPlannerRangeOnStart({
      nextStart: "2026-12-21",
      currentEnd: "2027-03-12",
      wasBridgeSelected: true,
    }),
  ).toEqual({ start: "2026-12-21", end: "", openEndPicker: true });

  expect(
    resolveNextPlannerRangeOnStart({
      nextStart: "2027-03-09",
      currentEnd: "2027-03-12",
      wasBridgeSelected: true,
    }),
  ).toEqual({ start: "2027-03-09", end: "", openEndPicker: true });

  expect(
    resolveNextPlannerRangeOnStart({
      nextStart: "2026-12-21",
      currentEnd: "",
      wasBridgeSelected: false,
    }),
  ).toEqual({ start: "2026-12-21", end: "", openEndPicker: true });

  expect(
    resolveNextPlannerRangeOnStart({
      nextStart: "2026-12-21",
      currentEnd: "2026-12-18",
      wasBridgeSelected: false,
    }),
  ).toEqual({ start: "2026-12-21", end: "", openEndPicker: true });

  expect(
    resolveNextPlannerRangeOnStart({
      nextStart: "2026-12-21",
      currentEnd: "2027-01-20",
      wasBridgeSelected: false,
    }),
  ).toEqual({ start: "2026-12-21", end: "", openEndPicker: true });

  expect(
    resolveNextPlannerRangeOnStart({
      nextStart: "2026-12-21",
      currentEnd: "2026-12-25",
      wasBridgeSelected: false,
    }),
  ).toEqual({ start: "2026-12-21", end: "2026-12-25", openEndPicker: true });

  expect(
    resolveNextPlannerRangeOnStart({
      nextStart: "2026-12-17",
      currentEnd: "2026-12-21",
      wasBridgeSelected: false,
      wasDefaultSelected: true,
    }),
  ).toEqual({ start: "2026-12-17", end: "", openEndPicker: true });

  const standardPlan = emptyWorkPlans().defaultPlan;
  expect(
    resolveDefaultPlannerRange({
      today: "2026-10-16",
      defaultPlan: standardPlan,
    }),
  ).toEqual({ start: "2026-10-19", end: "2026-10-19" });

  expect(
    resolveDefaultPlannerRange({
      today: "2026-12-31",
      defaultPlan: standardPlan,
    }),
  ).toEqual({ start: "2027-01-04", end: "2027-01-04" });

  expect(
    resolveDefaultPlannerRange({
      today: "2026-10-27",
      defaultPlan: standardPlan,
    }),
  ).toEqual({ start: "2026-10-28", end: "2026-10-28" });

  expect(
    resolveDefaultPlannerRange({
      today: "2026-10-16",
      defaultPlan: standardPlan,
      activeCoveredDates: new Set(["2026-10-19", "2026-10-20"]),
    }),
  ).toEqual({ start: "2026-10-21", end: "2026-10-21" });

  const emptyPickerHtml = load(
    renderToStaticMarkup(
      <LeaveDatePicker
        id="picker-empty"
        label="Başlangıç"
        value=""
        today="2026-12-16"
        onChange={() => {}}
      />,
    ),
  );
  const emptyTrigger = emptyPickerHtml("button.leave-date-trigger");
  expect(emptyTrigger.attr("data-empty")).toBe("true");
  expect(emptyTrigger.attr("aria-label")).toBe("Başlangıç: Tarih seç");
  expect(emptyPickerHtml(".leave-date-trigger-text").text()).toBe(ui.annualLeave.pickDate);

  const selectedPickerHtml = load(
    renderToStaticMarkup(
      <LeaveDatePicker
        id="picker-selected"
        label="Başlangıç"
        value="2026-12-21"
        today="2026-12-16"
        onChange={() => {}}
      />,
    ),
  );
  const selectedTrigger = selectedPickerHtml("button.leave-date-trigger");
  expect(selectedTrigger.attr("data-empty")).toBeUndefined();
  expect(selectedPickerHtml(".leave-date-trigger-text").text()).toBe("21 Ara 2026");
});
