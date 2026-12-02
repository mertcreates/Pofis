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
import { DemoLocalPreview } from "./local-preview";
import { findDemoMealMenu } from "./meals";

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

test("DemoLocalPreview yeni 1.4.0 durum önizlemelerini oluşturur", () => {
  const momentsHtml = load(renderToStaticMarkup(
    <DemoLocalPreview scenario="moments-empty" today="2026-10-16" notes={[]} />,
  ));
  expect(momentsHtml(".pofi-moments-empty")).toHaveLength(1);

  const rhythmHtml = load(renderToStaticMarkup(
    <DemoLocalPreview scenario="rhythm-states" today="2026-10-16" notes={[]} />,
  ));
  expect(rhythmHtml(".demo-rhythm-state-switch button")).toHaveLength(3);
  expect(rhythmHtml(".pofi-rhythm-skeleton")).toHaveLength(1);

  const holidayHtml = load(renderToStaticMarkup(
    <DemoLocalPreview scenario="plan-holiday-uncovered" today="2026-10-16" notes={[]} />,
  ));
  expect(holidayHtml(".demo-notice-help").text()).toContain("2028");
  expect(holidayHtml(".demo-preview-open").text()).toBe(ui.demo.notices.openPlan);
});
