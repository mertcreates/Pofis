import { expect, test } from "bun:test";
import { CampaignSourceError, createCampaignSource, getSerializedCampaigns } from "./campaigns";

const validRecord = {
  id: "camp-1",
  title: "Divarese'den Bize Özel İndirim",
  rewrite: "divarese-den-bize-ozel-indirim",
  description: "<p>İndirim Oranı:</p><p>%45 indirim</p><p>Anlaşma Detayları:</p><p>Mağazalarda geçerlidir.</p>",
  contact: "",
  address: "",
  web_site: "https://www.divarese.com.tr/",
  start_date: "2026-01-01T00:00:00.000Z",
  end_date: "2026-12-31T00:00:00.000Z",
  is_active: true,
  featured: true,
  city: null,
  category: { title: "Giyim" },
  files: [],
};

test("başarılı yanıtı bir saat bellekte tutar, İstanbul gün değişiminde yeniler", async () => {
  let now = Date.parse("2026-12-01T20:50:00Z"); // 23:50 Europe/Istanbul
  const requests: string[] = [];
  const source = createCampaignSource(async (url) => {
    requests.push(url.toString());
    return new Response(JSON.stringify([validRecord]), { status: 200 });
  }, () => now);

  const first = await source();
  expect(first.campaigns).toHaveLength(1);
  expect(first.campaigns[0].brand).toBe("Divarese");
  expect(await source()).toBe(first);
  expect(requests).toEqual(["https://kurumsal.trt.net.tr/api/campaign"]);

  // 15 dakika sonra İstanbul'da yeni güne geçilmiş olur (00:05).
  now += 15 * 60 * 1000;
  await source();
  expect(requests).toHaveLength(2);

  // Aynı günde 1 saat dolunca yeniden alınır.
  now += 60 * 60 * 1000;
  await source();
  expect(requests).toHaveLength(3);
});

test("eşzamanlı istekler tek kaynak çağrısında birleşir", async () => {
  let calls = 0;
  const source = createCampaignSource(async () => {
    calls++;
    await Promise.resolve();
    return new Response(JSON.stringify([validRecord]), { status: 200 });
  }, () => Date.parse("2026-12-01T10:00:00Z"));

  const [a, b] = await Promise.all([source(), source()]);
  expect(a).toBe(b);
  expect(calls).toBe(1);
});

test("kaynak hatası, şema kayması veya boyut aşımı önbelleğe alınmaz ve boş liste kısa süre tutulur", async () => {
  let now = Date.parse("2026-12-01T10:00:00Z");
  let calls = 0;
  const source = createCampaignSource(async (_url, init) => {
    expect(init.redirect).toBe("error");
    expect(init.credentials).toBe("omit");
    calls++;
    if (calls === 1) return new Response("unavailable", { status: 503 });
    if (calls === 2) return new Response("{}", { status: 200 });
    if (calls === 3) return new Response(JSON.stringify([{ unexpected: true }]), { status: 200 });
    if (calls === 4) return new Response("[]", { status: 200, headers: { "content-length": String(6 * 1024 * 1024) } });
    if (calls === 5) return new Response("[]", { status: 200 });
    return new Response(JSON.stringify([validRecord]), { status: 200 });
  }, () => now);

  await expect(source()).rejects.toBeInstanceOf(CampaignSourceError);
  await expect(source()).rejects.toBeInstanceOf(CampaignSourceError);
  await expect(source()).rejects.toBeInstanceOf(CampaignSourceError);
  await expect(source()).rejects.toBeInstanceOf(CampaignSourceError);
  expect((await source()).campaigns).toEqual([]);
  // Boş sonuç 5 dakikalık kısa TTL ile önbelleklenir; 6 dakika sonra taze veri alınır.
  now += 6 * 60 * 1000;
  expect((await source()).campaigns).toHaveLength(1);
  expect(calls).toBe(6);
});

test("getSerializedCampaigns kampanya nesnesiyle aynı JSON baytlarını saklar ve önbellekte korur", async () => {
  const source = createCampaignSource(
    async () => new Response(JSON.stringify([validRecord]), { status: 200 }),
    () => Date.parse("2026-12-01T10:00:00Z"),
  );
  const first = await source();
  const second = await source();
  expect(second).toBe(first);
  const serialized = getSerializedCampaigns(first);
  expect(serialized).toBeDefined();
  expect(JSON.parse(new TextDecoder().decode(serialized))).toEqual(first);
});
