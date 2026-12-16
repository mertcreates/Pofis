import { expect, test } from "bun:test";
import {
  buildMealHighlightRows,
  formatMealNotification,
  formatMealSummary,
  formatMealText,
  type MealMenu,
} from "./presentation";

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
