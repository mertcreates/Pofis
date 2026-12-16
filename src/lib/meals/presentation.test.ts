import { expect, test } from "bun:test";
import {
  buildMealHighlightRows,
  formatMealNotification,
  formatMealSummary,
  formatMealText,
  presentMeal,
  type MealMenu,
} from "./presentation";

test("presentMeal bugünkü 'Süzme Mercimek' gibi 'Çorba' kelimesi eksiltilen menüleri yapılandırır", () => {
  const todayMenu: MealMenu = {
    date: "2026-12-16",
    city: "ISTANBUL",
    dishes: [
      { name: "Süzme Mercimek", calorie: 75 },
      { name: "Balık Izgara (SEÇ.) Sucuklu Pide", calorie: 280 },
      { name: "VJT.Musakka - Patates Bulancar", calorie: 359 },
      { name: "Hayrabolu Tatlısı - İçecek", calorie: 400 },
      { name: "Şakşuka - Roka Salata", calorie: null },
      { name: "Göbek Salata - Lahana Turşusu - Limon", calorie: null },
    ],
  };

  const presented = presentMeal(todayMenu);
  expect(presented.kind).toBe("structured");
  if (presented.kind !== "structured") throw new Error("expected structured");

  expect(presented.mains).toEqual(["Balık Izgara", "Sucuklu Pide"]);
  expect(presented.mainCalorie).toBe(280);
  expect(presented.vegetarian).toEqual({ name: "Musakka", calorie: null });
  expect(presented.sharedCalorie).toEqual({ name: "Musakka - Patates Bulancar", calorie: 359 });
  expect(presented.sides).toEqual([
    { kind: "soup", label: "Çorba", name: "Süzme Mercimek", items: ["Süzme Mercimek"], calorie: 75 },
    { kind: "accompaniment", label: "Yanına", name: "Patates Bulancar", items: ["Patates Bulancar"], calorie: null },
    { kind: "dessert", label: "Tatlı / içecek", name: "Hayrabolu Tatlısı · İçecek", items: ["Hayrabolu Tatlısı", "İçecek"], calorie: 400 },
    { kind: "extras", label: "Diğer seçenekler", name: "Şakşuka · Roka Salata", items: ["Şakşuka", "Roka Salata"], calorie: null },
    { kind: "salad", label: "Salata", name: "Göbek Salata · Lahana Turşusu · Limon", items: ["Göbek Salata", "Lahana Turşusu", "Limon"], calorie: null },
  ]);
});

test("presentMeal 'Tavuk Suyu' ve 'Göbek - K.Lahana' biçimindeki arşiv menülerini de ayrıştırır", () => {
  const chickenSoupMenu: MealMenu = {
    date: "2026-06-18",
    city: "ISTANBUL",
    dishes: [
      { name: "Hav.Şehriye Tavuk Suyu", calorie: 95 },
      { name: "Et Tantuni - Lavaş (SEÇ.) Etli Ekmek", calorie: 500 },
      { name: "VJT.Mücver - Sbz. Bulgur Pilavı", calorie: 380 },
      { name: "Meyve - İçecek", calorie: 120 },
      { name: "ZYT.Börülce - Ezme", calorie: null },
      { name: "Yoğurt - Göbek/Roka - Limon", calorie: null },
    ],
  };
  const parsedChicken = presentMeal(chickenSoupMenu);
  expect(parsedChicken.kind).toBe("structured");
  if (parsedChicken.kind !== "structured") throw new Error("expected structured");
  expect(parsedChicken.mains).toEqual(["Et Tantuni - Lavaş", "Etli Ekmek"]);
  expect(parsedChicken.sides[0].name).toBe("Hav.Şehriye Tavuk Suyu");

  const saladGreensMenu: MealMenu = {
    date: "2026-06-29",
    city: "ISTANBUL",
    dishes: [
      { name: "Tarhana Çorba", calorie: 110 },
      { name: "Dana Nuar (SEÇ.) Lahmacun", calorie: 420 },
      { name: "VJT.Bezelye - İç Pilav", calorie: 360 },
      { name: "Dondurma - İçecek", calorie: 200 },
      { name: "ZYT.Portakallı Kereviz - Limon", calorie: null },
      { name: "Ygrt.Kabak Kızartma - Göbek - K.Lahana", calorie: null },
    ],
  };
  const parsedGreens = presentMeal(saladGreensMenu);
  expect(parsedGreens.kind).toBe("structured");
  if (parsedGreens.kind !== "structured") throw new Error("expected structured");
  expect(parsedGreens.sides.find((s) => s.kind === "salad")?.items).toEqual([
    "Ygrt.Kabak Kızartma",
    "Göbek",
    "K.Lahana",
  ]);
});

test("presentMeal ilk satırda Mercimek Köfte veya hatalı işaret sırası olduğunda kaynak düzenine döner", () => {
  const starterNotSoup: MealMenu = {
    date: "2026-06-12",
    city: "ISTANBUL",
    dishes: [
      { name: "Mercimek Köfte", calorie: 180 },
      { name: "Beğendili Tavuk Julyen (SEÇ.) Lahmacun", calorie: 450 },
      { name: "VJT.Kuru Fasulye - Bademli Pirinç Pilavı", calorie: 390 },
      { name: "Meyve - İçecek", calorie: 110 },
      { name: "ZYT.Brokoli - Yğrt.Köz Biber", calorie: null },
      { name: "Çoban Salata - Göbek Salata - Limon", calorie: null },
    ],
  };
  expect(presentMeal(starterNotSoup).kind).toBe("source");

  const missingDrink: MealMenu = {
    date: "2026-05-26",
    city: "ISTANBUL",
    dishes: [
      { name: "Mercimek Çorba", calorie: 100 },
      { name: "Tavuk Çökertme", calorie: 400 },
      { name: "Pirinç Pilavı", calorie: 250 },
      { name: "Mozaik Pasta - Limon", calorie: 300 },
      { name: "Ispanak Borani - ZYT.Pırasa", calorie: null },
      { name: "Göbek - K.Lahana Salata - Limon", calorie: null },
    ],
  };
  expect(presentMeal(missingDrink).kind).toBe("source");

  const misplacedVjt: MealMenu = {
    date: "2026-12-16",
    city: "ISTANBUL",
    dishes: [
      { name: "Süzme Mercimek", calorie: 75 },
      { name: "VJT.Musakka (SEÇ.) Pide", calorie: 280 },
      { name: "Pirinç Pilavı", calorie: 250 },
      { name: "Sütlaç - İçecek", calorie: 300 },
      { name: "Cacık - Ezme", calorie: null },
      { name: "Göbek Salata - Limon", calorie: null },
    ],
  };
  expect(presentMeal(misplacedVjt).kind).toBe("source");
});

test("formatMealSummary, formatMealNotification, formatMealText ve buildMealHighlightRows vejetaryen ve yan yemekleri korur", () => {
  const structuredMenu: MealMenu = {
    date: "2026-10-14T00:00:00",
    city: "ISTANBUL",
    dishes: [
      { name: "EZOGELİN ÇORBA", calorie: 120 },
      { name: "ORMAN KEBABI (SEÇ.) HÜNKAR BEĞENDİ", calorie: 480 },
      { name: "VJT. MUSAKKA - PİRİNÇ PİLAVI", calorie: 350 },
      { name: "SÜTLAÇ - İÇECEK", calorie: 200 },
      { name: "CACIK", calorie: 90 },
      { name: "MEVSİM SALATA", calorie: 60 },
    ],
  };

  expect(formatMealSummary(structuredMenu)).toBe("Orman Kebabı · Hünkar Beğendi · Vejetaryen: Musakka");
  expect(formatMealNotification(structuredMenu)).toBe(
    "Ana yemek: Orman Kebabı · Hünkar Beğendi\n" +
    "Vejetaryen: Musakka\n" +
    "Çorba: Ezogelin Çorba · Yanına: Pirinç Pilavı",
  );
  expect(formatMealText(structuredMenu)).toBe(
    "Ana yemek: Orman Kebabı · Hünkar Beğendi\n" +
    "Vejetaryen: Musakka\n" +
    "Çorba: Ezogelin Çorba\n" +
    "Yanına: Pirinç Pilavı\n" +
    "Tatlı / içecek: Sütlaç · İçecek\n" +
    "Diğer seçenekler: Cacık\n" +
    "Salata: Mevsim Salata",
  );
  expect(buildMealHighlightRows(structuredMenu)).toEqual([
    { label: "Ana yemek", value: "Orman Kebabı · Hünkar Beğendi", tone: "main" },
    { label: "Vejetaryen", value: "Musakka", tone: "vegetarian" },
    { label: "Çorba", value: "Ezogelin Çorba", tone: "side" },
    { label: "Yanına", value: "Pirinç Pilavı", tone: "side" },
  ]);

  const noVegMenu: MealMenu = {
    date: "2026-10-15T00:00:00",
    city: "ISTANBUL",
    dishes: [
      { name: "MERCİMEK ÇORBA", calorie: 110 },
      { name: "IZGARA KÖFTE", calorie: 400 },
      { name: "PİRİNÇ PİLAVI", calorie: 250 },
      { name: "MEYVE - İÇECEK", calorie: 120 },
      { name: "AYRAN", calorie: 70 },
      { name: "GÖBEK SALATA", calorie: 40 },
    ],
  };
  expect(formatMealSummary(noVegMenu)).toBe("Izgara Köfte");
  expect(formatMealNotification(noVegMenu)).toBe(
    "Ana yemek: Izgara Köfte\n" +
    "Çorba: Mercimek Çorba · Yanına: Pirinç Pilavı",
  );
  expect(buildMealHighlightRows(noVegMenu).map((row) => row.label)).toEqual(["Ana yemek", "Çorba", "Yanına"]);

  const sourceMenu: MealMenu = {
    date: "2026-10-16T00:00:00",
    city: "ISTANBUL",
    dishes: [
      { name: "Domates Çorbası", calorie: 110 },
      { name: "Izgara Tavuk", calorie: 390 },
    ],
  };
  expect(formatMealSummary(sourceMenu)).toBe("Domates Çorbası · Izgara Tavuk");
  expect(formatMealNotification(sourceMenu)).toBe("Domates Çorbası\nIzgara Tavuk");
  expect(buildMealHighlightRows(sourceMenu)).toEqual([]);
});
