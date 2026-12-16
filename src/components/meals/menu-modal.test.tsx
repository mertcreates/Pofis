import { afterEach, beforeEach, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import {
  clearWebMealImageCacheForTests,
  collectMenuDishNames,
  resolveWebMealImage,
} from "@/data/use-meal-images";
import mealSamples from "@/lib/meals/history-sample.json";
import { findLocalMealImage } from "@/lib/meals/images";
import { presentMeal, type MealMenu } from "@/lib/meals/presentation";
import { getMealDishPopoverPosition } from "./dish-popover-position";
import { MealMenuModal, MealTrayView } from "./menu-modal";

const sampleOct19 = mealSamples.find((entry) => entry.date.startsWith("2026-10-19"))! as MealMenu;
const sampleOct20 = mealSamples.find((entry) => entry.date.startsWith("2026-10-20"))! as MealMenu;

beforeEach(() => clearWebMealImageCacheForTests());
afterEach(() => clearWebMealImageCacheForTests());

test("getMealDishPopoverPosition tercih yönünü, ters çevirmeyi ve 390 px kenar sınırlamasını uygular", () => {
  const desktop = { width: 728, height: 640 };
  const pop = { width: 204, height: 153 };

  // Yeterli alan varken bottom tercihi 6 px boşlukla altta açılır.
  const bottom = getMealDishPopoverPosition({ left: 100, top: 200, width: 120, height: 24 }, pop, desktop, "bottom");
  expect(bottom.side).toBe("bottom");
  expect(bottom.top).toBe(230);
  expect(bottom.left).toBe(58);

  // Alt satır (finishes) top tercihiyle üste açılır.
  const topFinish = getMealDishPopoverPosition({ left: 260, top: 440, width: 110, height: 22 }, pop, desktop, "top");
  expect(topFinish.side).toBe("top");
  expect(topFinish.top).toBe(281);

  // Üst kenarda alan yoksa bottom yönüne çevrilir.
  const flippedDown = getMealDishPopoverPosition({ left: 180, top: 40, width: 100, height: 24 }, pop, desktop, "top");
  expect(flippedDown.side).toBe("bottom");
  expect(flippedDown.top).toBe(70);

  // Alt kenara yakınken üstte daha çok yer varsa top yönüne çevrilir.
  const flippedUp = getMealDishPopoverPosition({ left: 180, top: 560, width: 100, height: 24 }, pop, desktop, "bottom");
  expect(flippedUp.side).toBe("top");
  expect(flippedUp.top).toBe(401);

  // 390 px dar ekranda sağ ve sol taşmayı önler.
  const narrowViewport = { width: 390, height: 800 };
  const clampedRight = getMealDishPopoverPosition({ left: 320, top: 200, width: 60, height: 22 }, pop, narrowViewport, "bottom");
  expect(clampedRight.left).toBe(178);

  const clampedLeft = getMealDishPopoverPosition({ left: 10, top: 200, width: 16, height: 22 }, pop, narrowViewport, "bottom");
  expect(clampedLeft.left).toBe(8);
});

test("collectMenuDishNames ve resolveWebMealImage yereli 0-fetch önceler, geneli atlar, geçici hatayı önbelleklemez", async () => {
  const presented = presentMeal(sampleOct19);
  const collected = collectMenuDishNames(presented);
  expect(collected).toEqual([
    "Tirit",
    "Bafra Pidesi",
    "Bezelye",
    "Ezogelin Çorba",
    "Bulgur Pilavı",
    "Tiramisu",
    "İçecek",
    "Zeytinyağlı Yaprak Sarma",
    "Mısır Salata",
    "Havuç",
    "K.Lahana Salata",
    "Limon",
  ]);
  expect(collectMenuDishNames(null)).toEqual([]);

  let calls = 0;
  const unexpectedFetch = (async () => {
    calls++;
    return Response.json({ image: null });
  }) as unknown as typeof fetch;

  // Yerel katalogda bulunan yemek ve genel kalemler ağa çıkmaz.
  const localHit = await resolveWebMealImage("Ezogelin Çorba", unexpectedFetch);
  expect(localHit?.source).toBe("local");
  expect(localHit?.src).toBe("/meals/ezogelin-corba.webp");
  expect(await resolveWebMealImage("İçecek", unexpectedFetch)).toBeNull();
  expect(await resolveWebMealImage("Meyve", unexpectedFetch)).toBeNull();
  expect(calls).toBe(0);

  // Geçici 500 hatası sessiz null döner ve 5 dakikalık soğuma sonrası önbelleği zehirlemeden yeniden dener.
  let now = 1_700_000_000_000;
  let attempt = 0;
  const flakyFetch = (async () => {
    attempt++;
    if (attempt === 1) {
      return new Response(JSON.stringify({ error: "fail", code: "UPSTREAM" }), { status: 500 });
    }
    return Response.json({
      image: {
        source: "web",
        src: "https://upload.wikimedia.org/wikipedia/commons/thumb/1/11/Borek.jpg/320px-Borek.jpg",
        wikiTitle: "Su böreği",
        license: "CC BY-SA 4.0",
        licenseUrl: null,
        artist: "Deneme",
        attributionUrl: null,
      },
    });
  }) as unknown as typeof fetch;

  expect(await resolveWebMealImage("Bilinmeyen Boşnak Böreği", flakyFetch, undefined, () => now)).toBeNull();
  expect(await resolveWebMealImage("Bilinmeyen Boşnak Böreği", flakyFetch, undefined, () => now)).toBeNull();
  expect(attempt).toBe(1);

  now += 5 * 60 * 1000;
  const recovered = await resolveWebMealImage("Bilinmeyen Boşnak Böreği", flakyFetch, undefined, () => now);
  expect(recovered?.source).toBe("web");
  expect(recovered?.wikiTitle).toBe("Su böreği");
  const cached = await resolveWebMealImage("Bilinmeyen Boşnak Böreği", flakyFetch, undefined, () => now);
  expect(cached?.src).toBe(recovered?.src);
  expect(attempt).toBe(2);

  // Wikimedia thumb.wikimedia.org URL'leri de istemcide kabul edilmeli.
  const thumbFetch = (async () => Response.json({
    image: {
      source: "web",
      src: "https://thumb.wikimedia.org/wikipedia/commons/thumb/1/16/Pide_-_Ayran.jpg/330px-Pide_-_Ayran.jpg",
      wikiTitle: "Karadeniz pidesi",
      license: "CC BY-SA 4.0",
      licenseUrl: null,
      artist: null,
      attributionUrl: null,
    },
  })) as unknown as typeof fetch;
  const thumbResolved = await resolveWebMealImage("Bilinmeyen Trabzon Pidesi", thumbFetch);
  expect(thumbResolved?.source).toBe("web");
  expect(thumbResolved?.src).toMatch(/^https:\/\/thumb\.wikimedia\.org\//);
});

test("MealTrayView gerçek menüde iki bölgeli düzeni, noktalı tetikleyicileri, kısaltmaları ve genel öğe sade metnini korur", () => {
  const oct19 = presentMeal(sampleOct19);
  const html19 = load(renderToStaticMarkup(
    <MealTrayView
      meal={oct19}
      getImage={findLocalMealImage}
      activeDish="Ezogelin Çorba"
      pinnedDish="Ezogelin Çorba"
    />,
  ));

  const mainThumbs = html19(".meal-main-focus-card img.meal-main-focus-thumb")
    .map((_, el) => html19(el).attr("src"))
    .get();
  expect(mainThumbs).toEqual([
    "/meals/tirit.webp",
    "/meals/bafra-pidesi.webp",
    "/meals/bezelye.webp",
  ]);
  expect(html19(".meal-main-focus-card--vjt .meal-vjt-badge").text()).toBe("Vejetaryen");

  // Yan yemekler tekdüzen listede akar; tekrarlanan kamera ikonu yoktur.
  expect(html19(".meal-sides-list .meal-side-row")).toHaveLength(5);
  expect(html19(".meal-dish-cam-icon")).toHaveLength(0);

  const activeSoup = html19('button.meal-dish-trigger[data-dish-preview="Ezogelin Çorba"]');
  expect(activeSoup).toHaveLength(1);
  expect(activeSoup.attr("aria-pressed")).toBe("true");
  expect(activeSoup.hasClass("is-preview-active")).toBe(true);

  for (const dish of ["Bulgur Pilavı", "Zeytinyağlı Yaprak Sarma", "Tiramisu", "K.Lahana Salata", "Limon"]) {
    const trigger = html19(`.meal-sides-list button.meal-dish-trigger[data-dish-preview="${dish}"]`);
    expect(trigger).toHaveLength(1);
  }

  // K.Lahana kısaltması bozulmamalı, İçecek sade metin kalmalı.
  expect(html19('button.meal-dish-trigger[data-dish-preview="K.Lahana Salata"]').text()).toBe("K.Lahana Salata");
  expect(html19('button.meal-dish-trigger[data-dish-preview="İçecek"]')).toHaveLength(0);
  expect(html19(".meal-side-row--dessert .meal-dish-plain").text()).toBe("İçecek");

  // 20 Ekim menüsünde Meyve ve İçecek sade metin, Cacık/Enginar/Göbek etkileşimli olmalı.
  const oct20 = presentMeal(sampleOct20);
  const html20 = load(renderToStaticMarkup(
    <MealTrayView meal={oct20} getImage={findLocalMealImage} activeDish={null} pinnedDish={null} />,
  ));
  expect(html20(".meal-side-row--dessert .meal-dish-plain").map((_, el) => html20(el).text()).get()).toEqual([
    "Meyve",
    "İçecek",
  ]);
  expect(html20('button.meal-dish-trigger[data-dish-preview="Zeytinyağlı Enginar"]')).toHaveLength(1);

  // Görseli çözülemeyen ana yemek bozuk img veya buton olmadan sade karta düşer.
  const plainMainsHtml = load(renderToStaticMarkup(
    <MealTrayView meal={oct19} getImage={() => null} activeDish={null} pinnedDish={null} />,
  ));
  expect(plainMainsHtml(".meal-main-focus-card--plain")).toHaveLength(3);
  expect(plainMainsHtml(".meal-main-focus-card img")).toHaveLength(0);
  expect(plainMainsHtml("button[data-dish-preview]")).toHaveLength(0);
});

test("MealMenuModal tarih seçici ve haftalık anahtar olmadan yalnızca bugünün tarih başlığını ve iskeleti sunar", () => {
  const html = load(renderToStaticMarkup(
    <MealMenuModal
      today="2026-10-19"
      onClose={() => {}}
      onSessionExpired={async () => {}}
    />,
  ));

  expect(html(".app-modal-header h2").text()).toBe("Yemek menüsü");
  expect(html(".app-modal-header p").text()).toBe("19 Ekim Pazartesi");
  expect(html(".meal-date-picker")).toHaveLength(0);
  expect(html(".meal-view-switch")).toHaveLength(0);
  expect(html(".meal-week-days")).toHaveLength(0);
  expect(html(".meal-menu-skeleton")).toHaveLength(1);
});

test("MealTrayView çorba satırında Çorba sözcüğü olmayan adları yerel çorba görseline bağlar", () => {
  const soupMenu = presentMeal({
    date: "2026-12-16",
    city: "Ankara",
    dishes: [
      { name: "Süzme Mercimek - Kremalı Mantar", calorie: 140 },
      { name: "Et Sote (SEÇ.) Patates Oturtma", calorie: 420 },
      { name: "VJT. Ispanak - Pirinç Pilavı", calorie: 280 },
      { name: "Revani - İçecek", calorie: 310 },
      { name: "Yoğurt", calorie: 110 },
      { name: "Göbek - Limon", calorie: 40 },
    ],
  });
  expect(soupMenu.kind).toBe("structured");

  const html = load(renderToStaticMarkup(
    <MealTrayView
      meal={soupMenu}
      getImage={findLocalMealImage}
      activeDish={null}
      pinnedDish={null}
    />,
  ));
  expect(html('.meal-side-row--soup button.meal-dish-trigger[data-dish-preview="Süzme Mercimek"]')).toHaveLength(1);
  expect(html('.meal-side-row--soup button.meal-dish-trigger[data-dish-preview="Kremalı Mantar"]')).toHaveLength(1);
});
