import { expect, test } from "bun:test";
import { formatMiniMealLine } from "@/components/mini/mini-dashboard";
import { readCampaignFavorites, writeCampaignFavorites } from "@/data/campaign-favorites";
import { detectNewCampaignIds, readSeenCampaignIds } from "@/data/campaign-seen";
import { readMealApiResponse } from "@/lib/meals/response";
import { ui } from "@/lib/ui-text.js";
import {
  DEMO_NEW_CAMPAIGN_COUNT,
  demoCampaigns,
  resetDemoCampaignState,
  seedDemoSeenCampaigns,
} from "./campaigns";
import { createDemoMealLoader, findDemoMealMenu } from "./meals";
import { DEMO_NOTICE_GROUPS } from "./notice-preview";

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

test("findDemoMealMenu ve createDemoMealLoader demo günü için yemek menüsü, yorum ve Mini satırı üretir", async () => {
  const menu = findDemoMealMenu("2026-10-16");
  expect(menu).not.toBeNull();
  const line = formatMiniMealLine(menu);
  expect(line.kind).toBe("ready");
  expect(line.text.length).toBeGreaterThan(0);

  const loaded = await createDemoMealLoader()("2026-10-16");
  expect(readMealApiResponse(loaded, "2026-10-16")).toEqual(loaded);
  expect(loaded.menu?.date).toBe("2026-10-16T00:00:00");
  expect(loaded.commentary).toBeTruthy();

  for (const city of ["ankara", "izmir", "antalya", "cukurova", "diyarbakir", "erzurum", "trabzon"] as const) {
    const cityLoaded = await createDemoMealLoader()("2026-10-16", city);
    expect(readMealApiResponse(cityLoaded, "2026-10-16", city)).toEqual(cityLoaded);
    expect(cityLoaded.menu?.dishes.length).toBeGreaterThan(0);
    expect(formatMiniMealLine(cityLoaded.menu).kind).toBe("ready");
    expect(findDemoMealMenu("2026-10-17", city)).toBeNull();
  }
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

test("DEMO_NOTICE_GROUPS tüm durum senaryolarını eksiksiz gruplar", () => {
  const grouped = DEMO_NOTICE_GROUPS.flatMap((group) => group.scenarios);
  const expectedKeys = Object.keys(ui.demo.notices.scenarios);
  expect(new Set(grouped).size).toBe(grouped.length);
  expect([...grouped].sort() as string[]).toEqual([...expectedKeys].sort());
});
