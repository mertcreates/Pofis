import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import AppShell from "@/components/shell/app-shell.js";
import { createDemoAnnualLeaveData } from "@/demo/annual-leave";
import { applyLeaveDatesToPlans, buildLeavePlanSuggestions, findStalePlanLeaves } from "@/domain/rules/annual-leave";
import { emptyWorkPlans } from "@/domain/rules/work-plan";
import { AnnualLeavePage, AnnualLeaveView } from "./annual-leave-page";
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

test("AnnualLeavePage ilk renderda yükleme iskeletini gösterir", () => {
  const html = load(
    renderToStaticMarkup(
      <AnnualLeavePage visible onSessionExpired={async () => {}} today="2026-10-16" />,
    ),
  );
  expect(html(".annual-leave-page").attr("hidden")).toBeUndefined();
  expect(html("#annual-leave-title").text()).toBe("Yıllık izin");
  expect(html(".annual-leave-skeleton")).toHaveLength(1);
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

  const withUsername = load(
    renderToStaticMarkup(
      <AnnualLeaveView
        visible
        state={{
          kind: "connect",
          reason: "kkys-session-expired",
          requiresUsername: true,
          errorMessage: "Şifre hatalı",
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
  expect(withUsername('input[name="username"]')).toHaveLength(1);
  expect(withUsername('input[name="password"]')).toHaveLength(1);
  expect(withUsername('[role="alert"]').text()).toBe("Şifre hatalı");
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

  expect(defaultHtml(".annual-leave-secondary-card")).toHaveLength(0);
  expect(defaultHtml(".annual-leave-hero-breakdown")).toHaveLength(0);
  expect(defaultHtml(".annual-leave-kpi-number").text()).toBe("16");
  expect(defaultHtml(".annual-leave-progress")).toHaveLength(0);
  expect(defaultHtml(".annual-leave-legend-dot")).toHaveLength(0);
  expect(defaultHtml(".annual-leave-suggestions-panel")).toHaveLength(1);
  expect(defaultHtml(".annual-leave-suggestion-row")).toHaveLength(2);
  expect(defaultHtml(".annual-leave-suggestion-row").text()).toContain("Onaylandı");
  expect(defaultHtml(".annual-leave-suggestion-row").text()).toContain("Onay Yolunda");
  expect(defaultHtml(".annual-leave-suggestions-panel button.primary")).toHaveLength(0);
  expect(defaultHtml(".annual-leave-toggle-btn").text().trim()).toBe("İptal edilenleri göster (1)");
  expect(defaultHtml("tbody tr")).toHaveLength(5);
  expect(defaultHtml("tbody").text()).not.toContain("İptal Edildi");
  expect(defaultHtml(".annual-leave-bulk-badge").text().trim()).toBe("Devir");

  // Sendikal izin > 0 ana kartta toplam + kırılım olarak görünür; Telafi > 0 iken altta yalnız Telafi kartı açılır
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
  expect(expandedHtml(".annual-leave-after-planned").text().trim()).toBe("Planlama sonrası: 15 gün");
  expect(expandedHtml(".annual-leave-secondary-card")).toHaveLength(1);
  expect(expandedHtml(".annual-leave-secondary-grid").text()).toContain("Telafi izni");
  expect(expandedHtml(".annual-leave-secondary-grid").text()).not.toContain("sendikal");
  expect(expandedHtml(".annual-leave-toggle-btn").text().trim()).toBe("İptal edilenleri gizle");
  expect(expandedHtml("tbody tr")).toHaveLength(6);
  expect(expandedHtml("tbody").text()).toContain("İptal Edildi");
});

test("annual-leave format yardımcıları tarih aralığı, Türkçe unvan ve geri sayımı doğru üretir", () => {
  expect(formatShortDate("2023-11-08")).toBe("8 Kas 2023");
  expect(formatShortDate(null)).toBe("-");
  expect(formatShortDateRange("2026-12-03", "2026-12-03")).toBe("3 Ara 2026");
  expect(formatShortDateRange("2026-10-26", "2026-10-30")).toBe("26–30 Eki 2026");
  expect(formatShortDateRange("2026-07-29", "2026-08-02")).toBe("29 Tem – 2 Ağu 2026");
  expect(formatShortDateRange("2026-12-28", "2027-01-04")).toBe("28 Ara 2026 – 4 Oca 2027");

  expect(formatLeaveTypeLabel("ÖHT YILLIK İZİN")).toBe("ÖHT Yıllık İzin");
  expect(formatLeaveTypeLabel("ÖHT SAĞLIK RAPORU")).toBe("ÖHT Sağlık Raporu");
  expect(formatLeaveTypeLabel("EVLİLİK VE MAZERET İZNİ")).toBe("Evlilik ve Mazeret İzni");
  expect(formatLeaveTypeLabel("Ücretli İzin")).toBe("Ücretli İzin");

  expect(formatNextEarnCountdown("2027-11-08", "2026-12-15")).toBe("10 ay 24 gün kaldı");
  expect(formatNextEarnCountdown("2026-12-15", "2026-12-15")).toBe("Bugün");
  expect(formatNextEarnCountdown("2026-12-16", "2026-12-15")).toBe("Yarın");
  expect(formatNextEarnCountdown("2026-12-25", "2026-12-15")).toBe("10 gün kaldı");
  expect(formatNextEarnCountdown("2026-12-14", "2026-12-15")).toBe("");

  expect(formatCompactDateList(["2026-10-28"])).toBe("28 Eki 2026");
  expect(formatCompactDateList(["2026-10-19", "2026-10-20"])).toBe("19–20 Eki 2026");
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

  expect(withDiff(".annual-leave-after-planned").text().trim()).toBe("Planlama sonrası: 14 gün");
  expect(withDiff(".annual-leave-milestone-countdown").text().trim()).toBe("10 ay 24 gün kaldı");
  expect(withDiff(".annual-leave-year-segments button").map((_, el) => withDiff(el).text()).get()).toEqual([
    "Tümü",
    "2026",
    "2025",
  ]);
  expect(withDiff(".annual-leave-records-wrap").attr("role")).toBe("region");
  expect(withDiff(".annual-leave-records-wrap").attr("tabindex")).toBe("0");
  expect(withDiff('.annual-leave-type-main span[title="ÖHT YILLIK İZİN"]').first().text()).toBe(
    "ÖHT Yıllık İzin",
  );

  // Planlama farkı yokken ve tüm kayıtlar tek yıldayken ek satır ile yıl filtresi gizlenir
  const singleYearNoDiff = {
    ...base,
    summary: {
      ...base.summary,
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

  expect(quietHtml(".annual-leave-after-planned")).toHaveLength(0);
  expect(quietHtml(".annual-leave-year-segments")).toHaveLength(0);
  expect(quietHtml(".annual-leave-progress")).toHaveLength(0);
  expect(quietHtml(".annual-leave-legend-dot")).toHaveLength(0);
});

test("AnnualLeaveView üst KKYS kısayolunu, sıradaki izin şeridini, açılır planlayıcıyı, aylık şeridi, satır plan bağını ve Devir ipucunu sunar", () => {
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

  // Header bağlantıları
  expect(html(".annual-leave-kkys-link").attr("href")).toBe("https://kkys.trt.net.tr/home.aspx");
  expect(html(".annual-leave-kkys-link").text()).toContain("KKYS’de aç");

  // Özet kartları Sıradaki iznin şeridinden önce gelir; şerit yükseltilmiş dashboard-card değildir
  expect(markup.indexOf("annual-leave-summary-grid")).toBeGreaterThan(-1);
  expect(markup.indexOf("annual-leave-upcoming-bar")).toBeGreaterThan(
    markup.indexOf("annual-leave-summary-grid"),
  );
  expect(html(".annual-leave-upcoming-bar").hasClass("dashboard-card")).toBe(false);
  expect(html(".annual-leave-upcoming-bar").text()).toContain("Sıradaki iznin");
  expect(html(".annual-leave-upcoming-bar").text()).toContain("3 gün sonra");
  expect(html(".annual-leave-upcoming-bar").text()).toContain("Mesai planında");
  expect(html(".annual-leave-upcoming-bar .annual-leave-row-remove-btn").text()).toBe("Plandan çıkar");

  // Açılır planlayıcı kapalı başlar, özel tarih seçicileri, gün şeridini ve uzun tatil fırsatlarını içerir
  expect(html("details.annual-leave-planner").attr("open")).toBeUndefined();
  expect(html(".annual-leave-planner-summary").text()).toContain("İzin planla");
  expect(html(".annual-leave-planner-summary").text()).not.toContain("köprü");
  expect(html('.annual-leave-planner-fields input[type="date"]')).toHaveLength(0);
  expect(html("button.leave-date-trigger")).toHaveLength(2);
  expect(html(".leave-date-trigger-text").first().text()).toMatch(/\d+ \p{L}+ \d{4}/u);
  expect(html(".annual-leave-day-strip .annual-leave-day-tile").length).toBeGreaterThanOrEqual(4);
  expect(html(".annual-leave-day-tile-weekday").first().text()).toMatch(/^(Pzt|Sal|Çar|Per|Cum|Cmt|Paz)$/);
  expect(html(".annual-leave-day-tile-role").text()).toContain("İzin");
  expect(html(".annual-leave-day-tile-role").text()).toContain("Tatil");
  expect(html(".annual-leave-day-legend").text()).toContain("İzin");
  expect(html(".annual-leave-bridge-item")).toHaveLength(3);
  expect(html(".annual-leave-bridge-item").first().text()).toContain("İzin:");
  expect(html(".annual-leave-bridge-item").first().text()).not.toContain("Alınacak");
  expect(html("button.annual-leave-bridges-more").text()).toContain("Tümünü göster");

  // Yıl özeti ve etkileşimli 12 aylık şerit (dolu aylar button, boş aylar div)
  expect(html(".annual-leave-year-summary").text()).toContain("yıllık izin");
  expect(html(".annual-leave-year-summary").text()).toContain("diğer izin");
  expect(html(".annual-leave-month-cell")).toHaveLength(12);
  expect(html("button.annual-leave-month-cell").length).toBeGreaterThan(0);
  expect(html("button.annual-leave-month-cell").first().attr("aria-pressed")).toBe("false");
  expect(html("div.annual-leave-month-cell").length).toBeGreaterThan(0);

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
  const expectedOrder = [
    "annual-leave-summary-grid",
    "annual-leave-secondary-grid",
    "annual-leave-upcoming-bar",
    "annual-leave-sync-region",
    "annual-leave-plan-feedback",
    "annual-leave-stale-panel",
    "annual-leave-suggestions-panel",
    "annual-leave-planner",
    "annual-leave-records-title",
  ];
  let prevIndex = -1;
  for (const marker of expectedOrder) {
    const idx = orderMarkup.indexOf(marker);
    expect(idx).toBeGreaterThan(prevIndex);
    prevIndex = idx;
  }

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
        appliedMessage="Mesai planına eklendi: 19–20 Eki 2026"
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
  expect(withFeedback(".annual-leave-suggestion-dates").text()).toBe("28 Eki 2026");
  expect(withFeedback(".annual-leave-suggestion-row").text()).not.toContain("28–29 Eki 2026");
  expect(withFeedback(".annual-leave-suggestions-panel button.primary")).toHaveLength(0);
  expect(withFeedback(".annual-leave-suggestion-apply-btn").text()).toBe("Plana ekle");
  expect(withFeedback(".annual-leave-suggestion-apply-btn").attr("aria-label")).toContain("28 Eki 2026");
  expect(withFeedback(".annual-leave-suggestion-apply-btn").attr("aria-label")).toContain(
    "Mesai planına ekle",
  );

  expect(withFeedback(".annual-leave-plan-feedback")).toHaveLength(1);
  expect(withFeedback(".annual-leave-plan-feedback").attr("role")).toBe("status");
  expect(withFeedback(".annual-leave-plan-feedback").text()).toContain(
    "Mesai planına eklendi: 19–20 Eki 2026",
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
  expect(hiddenCancelledHtml(".annual-leave-stale-title").text()).toBe(
    "İptal veya reddedilen izin Mesai planında kalmış",
  );
  expect(hiddenCancelledHtml(".annual-leave-stale-row")).toHaveLength(1);
  expect(hiddenCancelledHtml(".annual-leave-stale-remove-btn").text()).toBe("Plandan çıkar");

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
