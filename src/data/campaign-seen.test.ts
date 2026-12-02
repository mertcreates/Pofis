import { expect, test } from "bun:test";
import {
  CAMPAIGN_SEEN_KEY,
  detectNewCampaignIds,
  readSeenCampaignIds,
  writeSeenCampaignIds,
} from "./campaign-seen";

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

test("görülen kampanya kimlikleri ilk ziyarette yeni rozeti boğmaz ve sonraki yenilikleri ayırt eder", () => {
  const storage = memoryStorage();
  expect(readSeenCampaignIds("live", storage)).toBeNull();
  expect(detectNewCampaignIds(["c1", "c2"], null)).toEqual([]);

  expect(writeSeenCampaignIds(["c1", "c2", "c1", " "], "live", storage)).toBe(true);
  expect(storage.store.get(CAMPAIGN_SEEN_KEY)).toBe('["c2","c1"]');
  expect(readSeenCampaignIds("live", storage)).toEqual(["c2", "c1"]);
  expect(readSeenCampaignIds("demo", storage)).toBeNull();

  expect(detectNewCampaignIds(["c3", "c1", "c4", "c3"], ["c1", "c2"])).toEqual(["c3", "c4"]);

  expect(writeSeenCampaignIds(["demo-1"], "demo", storage)).toBe(true);
  expect(storage.store.get(`demo:${CAMPAIGN_SEEN_KEY}`)).toBe('["demo-1"]');
  expect(readSeenCampaignIds("demo", storage)).toEqual(["demo-1"]);

  storage.store.set(CAMPAIGN_SEEN_KEY, "{bozuk");
  expect(readSeenCampaignIds("live", storage)).toBeNull();

  // 500 sınırı aşılırken en son eklenen aktif kimlikler korunur, en eskiler düşer.
  const historic = Array.from({ length: 500 }, (_, i) => `old-${i}`);
  expect(writeSeenCampaignIds([...historic, "old-0", "fresh-501"], "live", storage)).toBe(true);
  const retained = readSeenCampaignIds("live", storage)!;
  expect(retained).toHaveLength(500);
  expect(retained).not.toContain("old-1");
  expect(retained).toContain("old-0");
  expect(retained).toContain("fresh-501");

  // Hesap anahtarına göre izolasyon sağlanır.
  expect(writeSeenCampaignIds(["acc-a"], "live", storage, "alice")).toBe(true);
  expect(writeSeenCampaignIds(["acc-b"], "live", storage, "bob")).toBe(true);
  expect(readSeenCampaignIds("live", storage, "alice")).toEqual(["acc-a"]);
  expect(readSeenCampaignIds("live", storage, "bob")).toEqual(["acc-b"]);
});
