import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { collectMenuSoupNames } from "@/data/use-meal-images";
import mealSamples from "@/lib/meals/history-sample.json";
import { findLocalMealImage } from "@/lib/meals/images";
import { presentMeal, type MealMenu } from "@/lib/meals/presentation";
import { getMealDishPopoverPosition } from "./dish-popover-position";
import { MealTrayView } from "./menu-modal";

const sampleOct19 = mealSamples.find((entry) => entry.date.startsWith("2026-10-19"))! as MealMenu;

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
  expect(html19(".meal-main-focus-card--vjt .meal-vjt-badge").text()).toBe("Vejetaryen");

  const activeSoup = html19('button.meal-dish-trigger[data-dish-preview="Ezogelin Çorba"]');
  expect(activeSoup).toHaveLength(1);
  expect(activeSoup.hasClass("meal-side-tile--interactive")).toBe(true);
  expect(activeSoup.find("img.meal-side-tile-thumb").attr("src")).toBe("/meals/ezogelin-corba.webp");
  expect(activeSoup.attr("aria-pressed")).toBe("true");
  expect(activeSoup.hasClass("is-preview-active")).toBe(true);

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

test("MealTrayView Et Çökertme'yi eşler ve vejetaryen kartlarda etli fotoğraf yerine etsiz görseli veya düz kartı kullanır", () => {
  const renderTray = (mainLine: string, thirdLine: string) => {
    const presented = presentMeal({
      date: "2026-12-18",
      city: "ISTANBUL",
      dishes: [
        { name: "Mercimek Çorba", calorie: 95 },
        { name: mainLine, calorie: 460 },
        { name: thirdLine, calorie: 340 },
        { name: "Meyve - İçecek", calorie: 120 },
        { name: "Yoğurt", calorie: 110 },
        { name: "Göbek - Limon", calorie: 40 },
      ],
    });
    return load(renderToStaticMarkup(
      <MealTrayView meal={presented} getImage={findLocalMealImage} activeDish={null} pinnedDish={null} />,
    ));
  };

  const nohutHtml = renderTray("Et Çökertme (SEÇ.) Etli Nohut", "VJT. Nohut - Pirinç Pilavı");
  expect(nohutHtml(".meal-main-focus-card:not(.meal-main-focus-card--vjt) img.meal-main-focus-thumb")
    .map((_, el) => nohutHtml(el).attr("src"))
    .get()).toEqual([
    "/meals/cokertme-kebabi.webp",
    "/meals/etli-nohut.webp",
  ]);
  expect(nohutHtml(".meal-main-focus-card--vjt img.meal-main-focus-thumb").attr("src")).toBe("/meals/nohut.webp");

  const blockedVegHtml = renderTray("Et Çökertme", "VJT. Sebzeli Kebap - Pirinç Pilavı");
  expect(blockedVegHtml(".meal-main-focus-card--vjt").hasClass("meal-main-focus-card--plain")).toBe(true);
  expect(blockedVegHtml(".meal-main-focus-card--vjt img")).toHaveLength(0);

  const kabuskaHtml = renderTray("Izgara Köfte", "VJT. Kabuska - Pirinç Pilavı");
  expect(kabuskaHtml(".meal-main-focus-card--vjt img.meal-main-focus-thumb").attr("src")).toBe("/meals/etsiz-kapuska.webp");

  const beansHtml = renderTray("Izgara Köfte", "VJT. Kuru Fasulye - Pirinç Pilavı");
  expect(beansHtml(".meal-main-focus-card--vjt img.meal-main-focus-thumb").attr("src")).toBe("/meals/kuru-fasulye.webp");
});

test("MealTrayView çorbasız Diyarbakır menüsünü ve aynı adlı ana/vejetaryen kart basılı durumunu izole eder", () => {
  const diyarbakir = presentMeal({
    date: "2026-12-18",
    city: "DIYARBAKIR",
    dishes: [
      { name: "FIRINDA KUZU PİRZOLA", calorie: null },
      { name: "BULGUR PİLAVI", calorie: null },
      { name: "YOĞURT", calorie: null },
      { name: "MEYVE-ELMA", calorie: null },
    ],
  });
  const diyarbakirHtml = load(renderToStaticMarkup(
    <MealTrayView meal={diyarbakir} getImage={findLocalMealImage} activeDish={null} pinnedDish={null} />,
  ));
  expect(diyarbakirHtml(".meal-main-focus-card--feature img.meal-main-focus-thumb").attr("src")).toBe("/meals/kuzu-pirzola.webp");
  expect(diyarbakirHtml(".meal-side-tile img.meal-side-tile-thumb")
    .map((_, el) => diyarbakirHtml(el).attr("src"))
    .get()).toEqual([
    "/meals/bulgur-pilavi.webp",
    "/meals/yogurt.webp",
    "/meals/meyve.webp",
  ]);

  const sameNameMenu = presentMeal({
    date: "2026-12-18",
    city: "ISTANBUL",
    dishes: [
      { name: "Mercimek Çorba", calorie: 95 },
      { name: "Bamya", calorie: 320 },
      { name: "VJT. Bamya - Pirinç Pilavı", calorie: 280 },
      { name: "Meyve - İçecek", calorie: 120 },
      { name: "Yoğurt", calorie: 110 },
      { name: "Göbek - Limon", calorie: 40 },
    ],
  });
  const sameNameHtml = load(renderToStaticMarkup(
    <MealTrayView
      meal={sameNameMenu}
      getImage={findLocalMealImage}
      activeDish="Bamya"
      pinnedDish="Bamya"
      activeIsVegetarian={true}
      pinnedIsVegetarian={true}
    />,
  ));
  expect(sameNameHtml(".meal-main-focus-card:not(.meal-main-focus-card--vjt)").attr("aria-pressed")).toBe("false");
  expect(sameNameHtml(".meal-main-focus-card--vjt").attr("aria-pressed")).toBe("true");
  expect(sameNameHtml(".meal-main-focus-card:not(.meal-main-focus-card--vjt) img").attr("src")).toBe("/meals/etli-bamya.webp");
  expect(sameNameHtml(".meal-main-focus-card--vjt img").attr("src")).toBe("/meals/zeytinyagli-bamya.webp");
});
