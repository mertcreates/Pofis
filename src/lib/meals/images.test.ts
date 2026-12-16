import { expect, test } from "bun:test";
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { foods } from "./commentary/foods";
import rawCatalog from "./image-catalog.json";
import {
  findLocalMealImage,
  type MealImageCatalog,
} from "./images";
import { isGenericMealKey, normalizeMealLookupKey } from "./normalize";

const catalog = rawCatalog as MealImageCatalog;
const publicMealsDir = resolve(import.meta.dir, "../../../public/meals");

test("bilinen yemekler ve kısaltmalı adlar yerel WebP görseline çözülür", () => {
  const issues: string[] = [];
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
    "Süzme Mercimek",
    "Lahana Turşusu",
    "Musakka",
  ]) {
    const resolved = findLocalMealImage(name);
    if (!resolved) issues.push(`${name}: null`);
    else if (resolved.source !== "local" || !/^\/meals\/[a-z0-9-]+\.webp$/u.test(resolved.src) || !resolved.license.length) {
      issues.push(`${name}: invalid ${JSON.stringify(resolved)}`);
    }
  }
  expect(issues).toEqual([]);
});

test("çorba satırı kısa adları ham sebze yerine çorba görseline çözülür", () => {
  expect(findLocalMealImage("Süzme Mercimek", { soup: true })?.src).toBe("/meals/mercimek-corba.webp");
  expect(findLocalMealImage("Kremalı Mantar", { soup: true })?.src).toBe("/meals/mantar-corba.webp");
  expect(findLocalMealImage("Domates", { soup: true })?.src).toBe("/meals/domates-corba.webp");
  expect(findLocalMealImage("Brokoli", { soup: true })?.src).toBe("/meals/brokoli-corba.webp");
});

test("foods.ts içindeki tüm genel dışı yemek adları yerel katalogda bulunur", () => {
  const missing: string[] = [];
  for (const name of Object.values(foods).flat()) {
    const key = normalizeMealLookupKey(name);
    if (isGenericMealKey(key)) continue;
    if (!findLocalMealImage(name)) {
      missing.push(name);
    }
  }
  expect(missing).toEqual([]);
});

test("genel kalemler ve katalog dışı yemekler yerel görsel döndürmez", () => {
  expect(["İçecek", "Meyve", "Tatlı", "   ", "Bilinmeyen Özel Yemek Denemesi"].map((name) => findLocalMealImage(name)))
    .toEqual([null, null, null, null, null]);
});

test("katalogdaki her asset dosyası public/meals altında gerçekten bulunur", () => {
  expect(Object.keys(catalog.assets).length).toBeGreaterThan(100);
  expect(Object.keys(catalog.dishes).length).toBeGreaterThanOrEqual(280);

  const issues: string[] = [];
  for (const [assetId, asset] of Object.entries(catalog.assets)) {
    const diskPath = resolve(publicMealsDir, asset.file);
    if (!assetId.length) issues.push("empty assetId");
    if (asset.src !== `/meals/${asset.file}`) issues.push(`${assetId}: src=${asset.src}`);
    if (!existsSync(diskPath)) issues.push(`${assetId}: missing ${diskPath}`);
    else if (statSync(diskPath).size <= 0) issues.push(`${assetId}: empty ${diskPath}`);
  }
  expect(issues).toEqual([]);
});
