import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { collectMenuSoupNames } from "@/data/use-meal-images";
import mealSamples from "@/lib/meals/history-sample.json";
import { findLocalMealImage } from "@/lib/meals/images";
import { presentMeal, type MealMenu } from "@/lib/meals/presentation";
import { getMealDishPopoverPosition } from "./dish-popover-position";
import { MealMenuModal, MealTrayView } from "./menu-modal";

const sampleOct19 = mealSamples.find((entry) => entry.date.startsWith("2026-10-19"))! as MealMenu;
const sampleOct20 = mealSamples.find((entry) => entry.date.startsWith("2026-10-20"))! as MealMenu;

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

test("collectMenuSoupNames yapılandırılmış menüdeki çorba adlarını toplar ve null girişte boş küme döner", () => {
  const presented = presentMeal(sampleOct19);
  expect([...collectMenuSoupNames(presented)]).toEqual(["Ezogelin Çorba"]);
  expect([...collectMenuSoupNames(null)]).toEqual([]);
});

test("MealTrayView gerçek menüde görsel odak kartlarını, kategori karolarını, kısaltmaları ve genel öğe sade metnini korur", () => {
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
  expect(html19(".meal-main-header")).toHaveLength(0);
  expect(html19(".meal-main-group .meal-calorie")).toHaveLength(0);
  expect(html19(".meal-main-focus-grid--three")).toHaveLength(1);
  expect(html19(".meal-main-focus-card--vertical")).toHaveLength(3);
  expect(html19(".meal-main-focus-card--vjt .meal-vjt-badge").text()).toBe("Vejetaryen");

  // Yan yemekler 2 yatay (Çorba + Yanında) ve 3 dikey (Diğer, Salata, Tatlı/içecek) karoda akar; eski pill ve tekrarlanan kamera ikonu yoktur.
  expect(html19('.meal-sides-grid--primary[data-count="2"] .meal-side-tile--horizontal')).toHaveLength(2);
  expect(html19('.meal-sides-grid--secondary[data-count="3"] .meal-side-tile')).toHaveLength(3);
  expect(html19('.meal-sides-grid--secondary .meal-side-tile--horizontal')).toHaveLength(0);
  expect(html19(".meal-side-pill")).toHaveLength(0);
  expect(html19(".meal-side-tile-list .meal-side-item")).toHaveLength(7);
  expect(html19(".meal-dish-cam-icon")).toHaveLength(0);

  const activeSoup = html19('button.meal-dish-trigger[data-dish-preview="Ezogelin Çorba"]');
  expect(activeSoup).toHaveLength(1);
  expect(activeSoup.hasClass("meal-side-tile--interactive")).toBe(true);
  expect(activeSoup.find("img.meal-side-tile-thumb").attr("src")).toBe("/meals/ezogelin-corba.webp");
  expect(activeSoup.attr("aria-pressed")).toBe("true");
  expect(activeSoup.hasClass("is-preview-active")).toBe(true);

  for (const dish of ["Bulgur Pilavı", "Zeytinyağlı Yaprak Sarma", "Tiramisu", "İçecek", "K.Lahana Salata", "Limon"]) {
    const trigger = html19(`.meal-sides-grid button.meal-dish-trigger[data-dish-preview="${dish}"]`);
    expect(trigger).toHaveLength(1);
  }

  // K.Lahana kısaltması bozulmamalı, İçecek etkileşimli önizleme açmalıdır.
  expect(html19('button.meal-dish-trigger[data-dish-preview="K.Lahana Salata"]').text()).toBe("K.Lahana Salata");
  expect(html19('button.meal-dish-trigger[data-dish-preview="İçecek"]')).toHaveLength(1);

  // 20 Ekim menüsünde Meyve ve İçecek etkileşimli önizlemeye sahip olmalı, Cacık/Enginar/Göbek korunmalıdır.
  const oct20 = presentMeal(sampleOct20);
  const html20 = load(renderToStaticMarkup(
    <MealTrayView meal={oct20} getImage={findLocalMealImage} activeDish={null} pinnedDish={null} />,
  ));
  expect(html20('button.meal-dish-trigger[data-dish-preview="Meyve"]')).toHaveLength(1);
  expect(html20('button.meal-dish-trigger[data-dish-preview="İçecek"]')).toHaveLength(1);
  expect(html20('button.meal-dish-trigger[data-dish-preview="Zeytinyağlı Enginar"]')).toHaveLength(1);

  // Katalogda yer almayan genel kalemler (Tatlı, Karışık Yeşillik) buton olmadan sade metin kalır; Salata Büfe yerel görseline çözülür.
  const genericSourceMenu = presentMeal({
    date: "2026-12-16",
    city: "ANKARA",
    dishes: [
      { name: "TATLI", calorie: null },
      { name: "KARIŞIK YEŞİLLİK", calorie: null },
      { name: "SALATA BÜFE", calorie: null },
    ],
  });
  const genericHtml = load(renderToStaticMarkup(
    <MealTrayView meal={genericSourceMenu} getImage={findLocalMealImage} activeDish={null} pinnedDish={null} />,
  ));
  expect(genericHtml(".meal-dish-plain").map((_, el) => genericHtml(el).text()).get()).toEqual([
    "Tatlı",
    "Karışık Yeşillik",
  ]);
  expect(genericHtml("button[data-dish-preview]")).toHaveLength(1);
  expect(genericHtml('button.meal-dish-trigger[data-dish-preview="Salata Büfe"]')).toHaveLength(1);

  // Görseli çözülemeyen ana yemek ve yan kategoriler bozuk img veya buton olmadan sade karta düşer.
  const plainMainsHtml = load(renderToStaticMarkup(
    <MealTrayView meal={oct19} getImage={() => null} activeDish={null} pinnedDish={null} />,
  ));
  expect(plainMainsHtml(".meal-main-focus-card--plain")).toHaveLength(3);
  expect(plainMainsHtml(".meal-side-tile--plain")).toHaveLength(5);
  expect(plainMainsHtml("img")).toHaveLength(0);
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
  const cityOptions = html('.meal-city-select select[aria-label="Şehir"] option');
  expect(cityOptions).toHaveLength(8);
  expect(cityOptions.filter("[selected]").attr("value")).toBe("istanbul");
  expect(html(".meal-date-picker")).toHaveLength(0);
  expect(html(".meal-view-switch")).toHaveLength(0);
  expect(html(".meal-week-days")).toHaveLength(0);
  expect(html(".meal-menu-skeleton")).toHaveLength(1);
  expect(html(".meal-menu-skeleton .meal-main-header")).toHaveLength(0);
  expect(html('.meal-menu-skeleton .meal-sides-grid--primary[data-count="2"] .meal-side-tile--horizontal')).toHaveLength(2);
  expect(html('.meal-menu-skeleton .meal-sides-grid--secondary[data-count="3"] .meal-side-tile')).toHaveLength(3);
});

test("MealTrayView diğer şehir menülerinde bölünmüş yemek tetikleyicileri, ayrıştırılmış kalori ve seçim satırı üretir", () => {
  const izmirMenu = presentMeal({
    date: "2026-12-16",
    city: "IZMIR",
    dishes: [
      { name: "SÜZME MERCİMEK (189 KAL)", calorie: null },
      { name: "BAKLAVA / SÜTLAÇ", calorie: 280 },
      { name: "BALIK IZGARA (SEÇ.) PİDE", calorie: 500 },
    ],
  });
  expect(izmirMenu.kind).toBe("source");
  expect([...collectMenuSoupNames(izmirMenu)]).toEqual(["Süzme Mercimek"]);

  const html = load(renderToStaticMarkup(
    <MealTrayView
      meal={izmirMenu}
      getImage={findLocalMealImage}
      activeDish={null}
      pinnedDish={null}
    />,
  ));
  expect(html('button.meal-dish-trigger[data-dish-preview="Süzme Mercimek"]')).toHaveLength(1);
  expect(html('button.meal-dish-trigger[data-dish-preview="Baklava"]')).toHaveLength(1);
  expect(html('button.meal-dish-trigger[data-dish-preview="Sütlaç"]')).toHaveLength(1);
  expect(html(".meal-source-row .meal-calorie").map((_, el) => html(el).text()).get()).toEqual(["189 kcal", "280 kcal"]);
  expect(html(".meal-source-row .meal-dish-plain").text()).toBe("Balık Izgara (SEÇ.) Pide");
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
  expect(html('.meal-side-tile--soup button.meal-dish-trigger[data-dish-preview="Süzme Mercimek"]')).toHaveLength(1);
  expect(html('.meal-side-tile--soup button.meal-dish-trigger[data-dish-preview="Kremalı Mantar"]')).toHaveLength(1);
});

test("MealTrayView tek ana yemekli bölge menüsünü yatay öne çıkan kart ve kategori karolarıyla sunar", () => {
  const ankara = presentMeal({
    date: "2026-12-16",
    city: "ANKARA",
    dishes: [
      { name: "MANTAR ÇORBA", calorie: 157 },
      { name: "TAVUK DÖNER", calorie: 365 },
      { name: "LAVAŞ-PATATES", calorie: 354 },
      { name: "AYRAN", calorie: 96 },
      { name: "MEVSİM SALATA-PANCAR TURŞU-TERE-ROKA", calorie: null },
    ],
  });
  const ankaraHtml = load(renderToStaticMarkup(
    <MealTrayView
      meal={ankara}
      getImage={findLocalMealImage}
      activeDish={null}
      pinnedDish={null}
    />,
  ));
  expect(ankaraHtml(".meal-main-header")).toHaveLength(0);
  expect(ankaraHtml(".meal-main-focus-card--feature img.meal-main-focus-thumb").attr("src")).toBe("/meals/tavuk-doner.webp");
  expect(ankaraHtml(".meal-main-focus-card--feature .meal-calorie").text()).toBe("365 kcal");
  expect(ankaraHtml('.meal-sides-grid--primary[data-count="2"] .meal-side-tile--horizontal')).toHaveLength(2);
  expect(ankaraHtml('.meal-sides-grid--secondary[data-count="2"] .meal-side-tile')).toHaveLength(2);
  expect(ankaraHtml(".meal-sides-stack .meal-side-label").map((_, el) => ankaraHtml(el).text()).get()).toEqual([
    "Çorba",
    "Yanında",
    "Salata",
    "Tatlı / içecek",
  ]);
  expect(ankaraHtml('.meal-side-tile--dessert.meal-dish-trigger[data-dish-preview="Ayran"]')).toHaveLength(1);
  expect(ankaraHtml('.meal-side-tile--accompaniment button.meal-dish-trigger[data-dish-preview="Lavaş"]')).toHaveLength(1);
  expect(ankaraHtml('.meal-side-tile--accompaniment button.meal-dish-trigger[data-dish-preview="Patates"]')).toHaveLength(1);
  expect(ankaraHtml(".meal-side-tile--accompaniment .meal-side-item--plain")).toHaveLength(0);

  const threeSideMenu = presentMeal({
    date: "2026-12-16",
    city: "TRABZON",
    dishes: [
      { name: "EZOGELİN ÇORBA", calorie: 95 },
      { name: "ET SOTE", calorie: 390 },
      { name: "PİRİNÇ PİLAVI", calorie: 260 },
      { name: "SÜTLAÇ", calorie: 240 },
    ],
  });
  const threeSideHtml = load(renderToStaticMarkup(
    <MealTrayView
      meal={threeSideMenu}
      getImage={findLocalMealImage}
      activeDish={null}
      pinnedDish={null}
    />,
  ));
  expect(threeSideHtml(".meal-sides-grid--primary")).toHaveLength(0);
  expect(threeSideHtml('.meal-sides-grid[data-count="3"] .meal-side-tile')).toHaveLength(3);
  expect(threeSideHtml(".meal-sides-grid .meal-side-tile--horizontal")).toHaveLength(0);

  const multiExtrasHtml = load(renderToStaticMarkup(
    <MealTrayView
      meal={{
        kind: "structured",
        mains: ["Tavuk Sote"],
        mainCalorie: 380,
        vegetarian: null,
        sharedCalorie: null,
        sides: [
          { kind: "extras", label: "Diğer seçenekler", name: "Haydari", items: ["Haydari"], calorie: 90 },
          { kind: "extras", label: "Diğer seçenekler", name: "Cacık - Tatlı", items: ["Cacık", "Tatlı"], calorie: 70 },
        ],
      }}
      getImage={findLocalMealImage}
      activeDish={null}
      pinnedDish={null}
    />,
  ));
  expect(multiExtrasHtml(".meal-sides-grid .meal-side-tile--extras")).toHaveLength(2);
  expect(multiExtrasHtml(".meal-side-tile--extras .meal-side-item--plain").text()).toBe("Tatlı");
});
