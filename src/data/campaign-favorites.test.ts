import { expect, test } from "bun:test";
import {
  CAMPAIGN_FAVORITES_KEY,
  readCampaignFavorites,
  toggleCampaignFavorite,
  writeCampaignFavorites,
} from "./campaign-favorites";
import { shouldReloadCampaigns } from "./use-campaigns";

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
}

test("kampanya favorileri live/demo kapsamına göre saklanır, bozuk JSON yok sayılır", () => {
  const storage = memoryStorage();
  expect(readCampaignFavorites("live", storage)).toEqual([]);

  expect(writeCampaignFavorites(["a", "b", "a", "  "], "live", storage)).toBe(true);
  expect(storage.store.get(CAMPAIGN_FAVORITES_KEY)).toBe('["a","b"]');
  expect(readCampaignFavorites("live", storage)).toEqual(["a", "b"]);
  expect(readCampaignFavorites("demo", storage)).toEqual([]);

  expect(writeCampaignFavorites(["demo-1"], "demo", storage)).toBe(true);
  expect(storage.store.get(`demo:${CAMPAIGN_FAVORITES_KEY}`)).toBe('["demo-1"]');
  expect(readCampaignFavorites("demo", storage)).toEqual(["demo-1"]);
  expect(readCampaignFavorites("live", storage)).toEqual(["a", "b"]);

  expect(writeCampaignFavorites([], "live", storage)).toBe(true);
  expect(storage.store.has(CAMPAIGN_FAVORITES_KEY)).toBe(false);

  storage.store.set(CAMPAIGN_FAVORITES_KEY, "{bozuk");
  expect(readCampaignFavorites("live", storage)).toEqual([]);
  storage.store.set(CAMPAIGN_FAVORITES_KEY, JSON.stringify(["valid", 42, "", null]));
  expect(readCampaignFavorites("live", storage)).toEqual(["valid"]);

  expect(writeCampaignFavorites(["a1"], "live", storage, "alice")).toBe(true);
  expect(writeCampaignFavorites(["b1"], "live", storage, "bob")).toBe(true);
  expect(readCampaignFavorites("live", storage, "alice")).toEqual(["a1"]);
  expect(readCampaignFavorites("live", storage, "bob")).toEqual(["b1"]);
});

test("toggleCampaignFavorite id ekleyip çıkarır", () => {
  expect(toggleCampaignFavorite(["a", "b"], "c")).toEqual(["a", "b", "c"]);
  expect(toggleCampaignFavorite(["a", "b"], "a")).toEqual(["b"]);
  expect(toggleCampaignFavorite(["a"], "   ")).toEqual(["a"]);
});

test("shouldReloadCampaigns gece yarısı gün değişiminde ve elle yenilemede yükleme kararını doğru verir", () => {
  expect(shouldReloadCampaigns({
    enabled: false,
    hasLoaded: false,
    loadedDay: undefined,
    today: "2026-12-01",
    attempt: 0,
    lastAttempt: 0,
  })).toBe(false);

  expect(shouldReloadCampaigns({
    enabled: true,
    hasLoaded: false,
    loadedDay: undefined,
    today: "2026-12-01",
    attempt: 0,
    lastAttempt: 0,
  })).toBe(true);

  expect(shouldReloadCampaigns({
    enabled: true,
    hasLoaded: true,
    loadedDay: "2026-12-01",
    today: "2026-12-01",
    attempt: 0,
    lastAttempt: 0,
  })).toBe(false);

  // İstanbul gün değişimi: otomatik yeniden yükleme tetiklenir.
  expect(shouldReloadCampaigns({
    enabled: true,
    hasLoaded: true,
    loadedDay: "2026-12-01",
    today: "2026-12-02",
    attempt: 0,
    lastAttempt: 0,
  })).toBe(true);

  // Kullanıcı elle yenilediğinde attempt değişir.
  expect(shouldReloadCampaigns({
    enabled: true,
    hasLoaded: true,
    loadedDay: "2026-12-02",
    today: "2026-12-02",
    attempt: 1,
    lastAttempt: 0,
  })).toBe(true);
});
