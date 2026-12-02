import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { formatMiniMealLine } from "@/components/mini/mini-dashboard";
import { readCampaignFavorites, writeCampaignFavorites } from "@/data/campaign-favorites";
import { detectNewCampaignIds, readSeenCampaignIds } from "@/data/campaign-seen";
import { ui } from "@/lib/ui-text.js";
import {
  DEMO_NEW_CAMPAIGN_COUNT,
  demoCampaigns,
  resetDemoCampaignState,
  seedDemoSeenCampaigns,
} from "./campaigns";
import { DemoErrorPreview } from "./error-preview";
import { DemoLocalPreview } from "./local-preview";
import { findDemoMealMenu } from "./meals";
import { DEMO_NOTICE_GROUPS, DemoNoticeControls, initialNoticePreview } from "./notice-preview";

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

test("findDemoMealMenu demo günü için gerçek yemek menüsü ve Mini satırı üretir", () => {
  const menu = findDemoMealMenu("2026-10-16");
  expect(menu).not.toBeNull();
  const line = formatMiniMealLine(menu);
  expect(line.kind).toBe("ready");
  expect(line.text.length).toBeGreaterThan(0);
});

test("demo kampanya durumu rateInFileNotice ile eşleşir, Yeni rozetini tohumlar ve sıfırlar", () => {
  const uskudar = demoCampaigns.find((item) => item.brand === "Üsküdar Üniversitesi Diş Hastanesi");
  expect(uskudar?.cardSummary).toBe(ui.campaigns.rateInFileNotice);

  const storage = memoryStorage();
  seedDemoSeenCampaigns(storage);
  const currentIds = demoCampaigns.map((item) => item.id);
  const seeded = readSeenCampaignIds("demo", storage);
  expect(detectNewCampaignIds(currentIds, seeded)).toHaveLength(DEMO_NEW_CAMPAIGN_COUNT);

  writeCampaignFavorites([demoCampaigns[0]!.id], "demo", storage);
  resetDemoCampaignState(storage);
  expect(readCampaignFavorites("demo", storage)).toEqual([]);
  expect(detectNewCampaignIds(currentIds, readSeenCampaignIds("demo", storage))).toHaveLength(DEMO_NEW_CAMPAIGN_COUNT);
});

test("DEMO_NOTICE_GROUPS tüm durum senaryolarını eksiksiz gruplar ve kontrolleri iki katmanda sunar", () => {
  const grouped = DEMO_NOTICE_GROUPS.flatMap((group) => group.scenarios);
  const expectedKeys = Object.keys(ui.demo.notices.scenarios);
  expect(new Set(grouped).size).toBe(grouped.length);
  expect([...grouped].sort() as string[]).toEqual([...expectedKeys].sort());

  const controlsHtml = load(renderToStaticMarkup(
    <DemoNoticeControls state={initialNoticePreview} onChange={() => {}} />,
  ));
  expect(controlsHtml(".demo-group-tabs button").map((_, el) => controlsHtml(el).text()).get()).toEqual([
    "Uyarılar",
    "Plan & Tatiller",
    "Pofi & Bize Özel",
    "Modallar",
  ]);
  expect(controlsHtml(".demo-scenario-chips button").map((_, el) => controlsHtml(el).text()).get()).toEqual([
    "İstek hatası",
    "Eski rapor",
    "Depolama uyarısı",
  ]);
});

test("DemoLocalPreview yeni 1.3/1.4 durum ve modal önizlemelerini oluşturur", () => {
  const holidaysHtml = load(renderToStaticMarkup(
    <DemoLocalPreview scenario="plan-holidays" today="2026-10-16" notes={[]} />,
  ));
  expect(holidaysHtml(".demo-notice-help").text()).toContain("28–29 Ekim");
  expect(holidaysHtml(".demo-preview-open").text()).toBe(ui.demo.notices.openPlan);

  const holidayUncoveredHtml = load(renderToStaticMarkup(
    <DemoLocalPreview scenario="plan-holiday-uncovered" today="2026-10-16" notes={[]} />,
  ));
  expect(holidayUncoveredHtml(".demo-notice-help").text()).toContain("2028");
  expect(holidayUncoveredHtml(".demo-preview-open").text()).toBe(ui.demo.notices.openPlan);

  const momentsHtml = load(renderToStaticMarkup(
    <DemoLocalPreview scenario="moments-empty" today="2026-10-16" notes={[]} />,
  ));
  expect(momentsHtml(".pofi-moments-empty")).toHaveLength(1);

  const rhythmHtml = load(renderToStaticMarkup(
    <DemoLocalPreview scenario="rhythm-states" today="2026-10-16" notes={[]} />,
  ));
  expect(rhythmHtml(".demo-rhythm-state-switch button")).toHaveLength(3);
  expect(rhythmHtml(".pofi-rhythm-skeleton")).toHaveLength(1);

  const campaignsHtml = load(renderToStaticMarkup(
    <DemoLocalPreview scenario="campaigns-states" today="2026-10-16" notes={[]} />,
  ));
  expect(campaignsHtml(".demo-rhythm-state-switch button")).toHaveLength(4);
  expect(campaignsHtml(".campaigns-page")).toHaveLength(1);

  const updateHtml = load(renderToStaticMarkup(
    <DemoLocalPreview scenario="desktop-update" today="2026-10-16" notes={[]} />,
  ));
  expect(updateHtml(".desktop-update-banner")).toHaveLength(1);
  expect(updateHtml(".whats-new-banner")).toHaveLength(1);
  expect(updateHtml(".demo-preview-open").text()).toBe(ui.demo.notices.openUpdate);
});

test("DemoErrorPreview 5 hata senaryosunu butonlarla sunar ve oturum süresini kapsar", () => {
  const html = load(renderToStaticMarkup(
    <DemoErrorPreview
      state={{ scenario: "session-expired", login: false, attempt: 0 }}
      onChange={() => {}}
      controls={(children) => <div className="demo-controls-test">{children}</div>}
    />,
  ));

  const buttons = html(".demo-scenario-chips button").map((_, el) => html(el).text()).get();
  expect(buttons).toEqual([
    "PDKS bağlantısı yok",
    "Oturum süresi doldu",
    "Sunucu hatası (HTTP 500)",
    "Uygulama içi hata",
    "404 · Sayfa bulunamadı",
  ]);
  expect(html(".demo-scenario-chips button[aria-pressed='true']").text()).toBe("Oturum süresi doldu");
  expect(html("body").text()).toContain("Oturumun sona erdi");
});
