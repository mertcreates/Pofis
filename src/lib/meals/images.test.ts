import { expect, test } from "bun:test";
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import rawCatalog from "./image-catalog.json";
import {
  findLocalMealImage,
  getMealImageCatalogStats,
  type MealImageCatalog,
} from "./images";

const catalog = rawCatalog as MealImageCatalog;
const publicMealsDir = resolve(import.meta.dir, "../../../public/meals");

test("bilinen yemekler ve kısaltmalı adlar yerel WebP görseline çözülür", () => {
  for (const name of [
    "Lahmacun",
    "K.Lahana Salata",
    "Şhr. Pirinç Pilavı",
    "Arnavut Çiğer",
    "ZYT.Enginar",
    "Domates Çorba",
    "Patates Bulancar",
    "Kıbrıs Tatlısı",
    "Köz Biber Çorba",
    "Sucuklu Pide",
    "Kremalı Domates Çorba",
    "Hamsi Tava",
    "Revani",
  ]) {
    const resolved = findLocalMealImage(name);
    expect(resolved).not.toBeNull();
    expect(resolved?.source).toBe("local");
    expect(resolved?.src).toMatch(/^\/meals\/[a-z0-9-]+\.webp$/u);
    expect(resolved?.license.length).toBeGreaterThan(0);
  }
});

test("genel kalemler ve katalog dışı yemekler yerel görsel döndürmez", () => {
  expect(findLocalMealImage("İçecek")).toBeNull();
  expect(findLocalMealImage("Meyve")).toBeNull();
  expect(findLocalMealImage("Tatlı")).toBeNull();
  expect(findLocalMealImage("   ")).toBeNull();
  expect(findLocalMealImage("Bilinmeyen Özel Yemek Denemesi")).toBeNull();
});

test("katalogdaki her asset dosyası public/meals altında gerçekten bulunur", () => {
  const stats = getMealImageCatalogStats();
  expect(stats.uniqueAssets).toBeGreaterThan(100);
  expect(stats.mappedDishes).toBeGreaterThanOrEqual(280);

  for (const [assetId, asset] of Object.entries(catalog.assets)) {
    const diskPath = resolve(publicMealsDir, asset.file);
    expect(asset.src).toBe(`/meals/${asset.file}`);
    expect(existsSync(diskPath)).toBe(true);
    expect(statSync(diskPath).size).toBeGreaterThan(0);
    expect(assetId.length).toBeGreaterThan(0);
  }
});
