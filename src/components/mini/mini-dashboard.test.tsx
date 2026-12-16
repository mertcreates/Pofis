import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { DEFAULT_WORK_PLAN } from "@/domain/rules/work-plan";
import type { Report } from "@/domain/report";
import { MiniDashboardCard, formatMiniMealLine, type MiniMealLine } from "./mini-dashboard";

function renderMini({
  passages,
  nowClock = "13:00:00",
  stale = false,
  connected = true,
  refreshing = false,
  showMeal = false,
  mealLine = null,
  updateVersion = null,
  onOpenUpdate,
  onToggleMeal,
  onRefresh,
}: {
  passages: Report["passages"];
  nowClock?: string;
  stale?: boolean;
  connected?: boolean | null;
  refreshing?: boolean;
  showMeal?: boolean;
  mealLine?: MiniMealLine | null;
  updateVersion?: string | null;
  onOpenUpdate?: () => void;
  onToggleMeal?: () => void;
  onRefresh?: () => void;
}) {
  const now = Date.parse(`2026-10-14T${nowClock}+03:00`);
  const report: Report = {
    person: { id: "self", name: "Örnek", title: "", unit: "" },
    from: "2026-10-12",
    to: "2026-10-18",
    fetchedAt: new Date(now).toISOString(),
    passages,
  };
  return load(renderToStaticMarkup(
    <MiniDashboardCard
      now={now}
      today="2026-10-14"
      week="2026-10-12"
      report={report}
      connected={connected}
      stale={stale}
      failure={null}
      refreshing={refreshing}
      plansReady
      plan={DEFAULT_WORK_PLAN}
      targetSeconds={40 * 3600}
      zeroOpenDays={[]}
      userLockedDays={[]}
      planError=""
      pinned={false}
      showMeal={showMeal}
      mealLine={mealLine}
      updateVersion={updateVersion}
      onOpenUpdate={onOpenUpdate}
      onToggleMeal={onToggleMeal}
      onTogglePin={() => {}}
      onRefresh={onRefresh}
      onOpenMain={() => {}}
    />,
  ));
}

test("Mini kartta açık kapatma saati ve üst Yenile düğmesi koşullara göre gösterilir", () => {
  const openWithDeficit: Report["passages"] = [
    { date: "2026-10-12", time: "09:00:00", direction: "in" },
    { date: "2026-10-12", time: "16:15:00", direction: "out" },
    { date: "2026-10-13", time: "09:00:00", direction: "in" },
    { date: "2026-10-13", time: "17:00:00", direction: "out" },
    { date: "2026-10-14", time: "09:00:00", direction: "in" },
  ];
  const live = renderMini({ passages: openWithDeficit, onRefresh: () => {} });
  expect(live(".pofi-mini-catchup-label").text()).toContain("45 dk");
  expect(live(".pofi-mini-catchup-goal time").text()).toBe("17:45");
  expect(live('button[aria-label="Raporu yenile"]')).toHaveLength(1);
  expect(live('button[aria-label="Raporu yenile"]').attr("disabled")).toBeUndefined();

  // Eski (stale) durumda veya açık kapanınca bar gizlenir.
  const staleView = renderMini({ passages: openWithDeficit, stale: true, onRefresh: () => {} });
  expect(staleView(".pofi-mini-catchup")).toHaveLength(0);

  const closedCatchUp: Report["passages"] = [
    ...openWithDeficit,
    { date: "2026-10-14", time: "17:45:00", direction: "out" },
  ];
  expect(renderMini({ passages: closedCatchUp, nowClock: "18:00:00" })(".pofi-mini-catchup")).toHaveLength(0);

  // Yenileme veya bağlantı kesintisinde Yenile düğmesi devre dışı kalır.
  expect(renderMini({ passages: openWithDeficit, refreshing: true, onRefresh: () => {} })('button[aria-label="Raporu yenile"]').attr("disabled")).toBeDefined();
  expect(renderMini({ passages: openWithDeficit, connected: false, onRefresh: () => {} })('button[aria-label="Raporu yenile"]').attr("disabled")).toBeDefined();

  // Mini içinde "belirsizlik" ve haftalık eksik uyarısı gösterilmez; eksik giriş/çıkışta somut kısa durum görünür.
  const missingEntry = renderMini({
    passages: [{ date: "2026-10-14", time: "12:00:00", direction: "out" }],
  });
  expect(missingEntry.root().text().toLowerCase()).not.toContain("belirsiz");
  expect(missingEntry(".pofi-mini-week small")).toHaveLength(0);
  expect(missingEntry(".pofi-mini-status").text()).toBe("Giriş kaydı yok");
});

test("Mini kartta isteğe bağlı yemek satırı tercihe ve menü durumuna göre gösterilir", () => {
  expect(formatMiniMealLine(null)).toEqual({ kind: "empty", text: "Bugün için menü yok" });
  const structuredLine = formatMiniMealLine({
    date: "2026-10-14T00:00:00",
    city: "ISTANBUL",
    dishes: [
      { name: "EZOGELİN ÇORBA", calorie: 120 },
      { name: "ORMAN KEBABI (SEÇ.) HÜNKAR BEĞENDİ", calorie: 480 },
      { name: "VJT. SEBZE - PİRİNÇ PİLAVI", calorie: 250 },
      { name: "SÜTLAÇ - İÇECEK", calorie: 200 },
      { name: "CACIK", calorie: 90 },
      { name: "MEVSİM SALATA", calorie: 60 },
    ],
  });
  expect(structuredLine).toEqual({
    kind: "ready",
    text: "Orman Kebabı · Hünkar Beğendi · Vejetaryen: Sebze",
    rows: [
      { label: "Ana yemek", value: "Orman Kebabı · Hünkar Beğendi", tone: "main" },
      { label: "Vejetaryen", value: "Sebze", tone: "vegetarian" },
      { label: "Çorba", value: "Ezogelin Çorba", tone: "side" },
      { label: "Yanına", value: "Pirinç Pilavı", tone: "side" },
    ],
  });
  expect(formatMiniMealLine({
    date: "2026-10-14T00:00:00",
    city: "ISTANBUL",
    dishes: [
      { name: "Domates Çorbası", calorie: 110 },
      { name: "Izgara Tavuk", calorie: 390 },
    ],
  })).toEqual({ kind: "ready", text: "Domates Çorbası · Izgara Tavuk" });

  const passages: Report["passages"] = [{ date: "2026-10-14", time: "09:00:00", direction: "in" }];
  const readyLine: MiniMealLine = { kind: "ready", text: "Domates Çorbası · Izgara Tavuk" };

  // Varsayılan kapalıyken mealLine verilse bile yemek satırı gizlenir.
  const hidden = renderMini({ passages, showMeal: false, mealLine: structuredLine, onToggleMeal: () => {} });
  expect(hidden(".pofi-mini-meal")).toHaveLength(0);
  const hiddenToggle = hidden(".pofi-mini-meal-toggle");
  expect(hiddenToggle).toHaveLength(1);
  expect(hiddenToggle.attr("aria-pressed")).toBe("false");
  expect(hiddenToggle.attr("aria-label")).toBe("Bugünün yemeğini göster");

  // Açıkken yapılandırılmış menü Vejetaryen dâhil derli toplu etiketli satırlar hâlinde gösterilir.
  const structuredShown = renderMini({ passages, showMeal: true, mealLine: structuredLine, onToggleMeal: () => {} });
  expect(structuredShown(".pofi-mini-meal.is-ready.is-structured")).toHaveLength(1);
  expect(structuredShown(".pofi-mini-meal-row dt").map((_, el) => structuredShown(el).text()).get())
    .toEqual(["Ana yemek", "Vejetaryen", "Çorba", "Yanına"]);
  expect(structuredShown(".pofi-mini-meal-row dd").map((_, el) => structuredShown(el).text()).get())
    .toEqual(["Orman Kebabı · Hünkar Beğendi", "Sebze", "Ezogelin Çorba", "Pirinç Pilavı"]);
  expect(structuredShown(".pofi-mini-meal-toggle").attr("aria-pressed")).toBe("true");
  expect(structuredShown(".pofi-mini-meal-toggle").attr("aria-label")).toBe("Bugünün yemeğini gizle");

  // Tanınmayan kaynak düzeninde düz metin şeridi korunur.
  const sourceShown = renderMini({ passages, showMeal: true, mealLine: readyLine, onToggleMeal: () => {} });
  expect(sourceShown(".pofi-mini-meal.is-ready .pofi-mini-meal-text").text()).toBe("Domates Çorbası · Izgara Tavuk");

  const emptyShown = renderMini({ passages, showMeal: true, mealLine: { kind: "empty", text: "Bugün için menü yok" } });
  expect(emptyShown(".pofi-mini-meal.is-empty").text()).toBe("Bugün için menü yok");

  const errorShown = renderMini({ passages, showMeal: true, mealLine: { kind: "error", text: "Menü alınamadı" } });
  expect(errorShown(".pofi-mini-meal.is-error").text()).toBe("Menü alınamadı");

  expect(renderMini({ passages })(".pofi-mini-update")).toHaveLength(0);
  const withUpdate = renderMini({ passages, updateVersion: "1.4.0", onOpenUpdate: () => {} });
  expect(withUpdate(".pofi-mini-update")).toHaveLength(1);
  expect(withUpdate(".pofi-mini-update").attr("aria-label")).toBe("Yeni sürüm: v1.4.0");
});
