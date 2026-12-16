import { expect, test } from "bun:test";
import { existsSync, readdirSync, statSync } from "node:fs";
import { resolve } from "node:path";
import rawFrequencies from "../../../data/meals/frequencies.json";
import { foods } from "./commentary/foods";
import rawCatalog from "./image-catalog.json";
import {
  findLocalMealImage,
  type MealImageCatalog,
} from "./images";
import { isGenericMealKey, normalizeMealLookupKey } from "./normalize";

const catalog = rawCatalog as MealImageCatalog;
const frequencies = rawFrequencies as { items?: Array<{ name?: string; key?: string }> };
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
    if (!resolved) {
      issues.push(`${name}: null`);
    } else if (!resolved.assetId.length || resolved.src !== `/meals/${resolved.assetId}.webp`) {
      issues.push(`${name}: invalid ${JSON.stringify(resolved)}`);
    }
  }
  expect(issues).toEqual([]);
});

test("ayrıştırılan yemekler ve çok şehirli menü adları kendi görsellerine çözülür", () => {
  const expected: Array<[string, string]> = [
    ["Kaşarlı Pide", "kasarli-pide"],
    ["Ispanaklı Pide", "ispanakli-pide"],
    ["Tavuk Sote", "tavuk-sote"],
    ["Beğendili Tavuk", "begendili-tavuk"],
    ["Zeytinyağlı Kabak", "zeytinyagli-kabak"],
    ["Kabak Tarator", "kabak-tarator"],
    ["Çilekli Magnolya", "cilekli-magnolya"],
    ["Lotuslu Magnolya", "lotuslu-magnolya"],
    ["Oreolu Magnolya", "oreolu-magnolya"],
    ["Balık Izgara", "balik-izgara"],
    ["Kilis Tava", "kilis-tava"],
    ["Tırnak Pide", "tirnak-pide"],
    ["Tepsi Kebap", "tepsi-kebabi"],
    ["Düğün Çorbası", "dugun-corba"],
    ["TERB. MANTARÇORBA", "mantar-corba"],
    ["Tereyağlı Pilav", "pirinc-pilavi"],
  ];

  const resolvedPairs = expected.map(([name]) => {
    const hit = findLocalMealImage(name);
    return [name, hit?.assetId ?? null] as const;
  });
  expect(resolvedPairs).toEqual(expected);
});

test("parantez içi üretim notları, Türkçe iyelik ekleri ve Yemeği son eki doğru görsele çözülür", () => {
  const expected: Array<[string, string]> = [
    ["Tavuk Şinitzel (El Yapımı)", "tavuk-pane"],
    ["Ev Yapımı Mantı (El Yapımı)", "manti"],
    ["Tarhana Çorbası", "tarhana-corba"],
    ["Domates Çorbası", "domates-corba"],
    ["Kremalı Mantar Çorbası", "mantar-corba"],
    ["Etli Türlü Yemeği", "turlu"],
    ["Balık Izgara", "balik-izgara"],
    ["Izgara Balık", "balik-izgara"],
    ["Izgara Balığı", "balik-izgara"],
    ["Mercimek Çorbası", "mercimek-corba"],
    ["Çoban Salatası", "kasik-salata"],
    ["Adana Kebabı", "adana-kebap"],
    ["Orman Kebap", "orman-kebabi"],
    ["İzmir Köftesi", "izmir-kofte"],
    ["Yaprak Sarması", "zeytinyagli-yaprak-sarma"],
    ["Pancar Turşusu", "pancar-tursusu"],
    ["İçecek", "icecek"],
    ["Meşrubat", "icecek"],
    ["Maden Suyu", "icecek"],
    ["Soda", "icecek"],
    ["Meyve", "meyve"],
    ["Mevsim Meyvesi", "meyve"],
    ["Mevsim Meyve", "meyve"],
    ["Et Haşlama", "et-haslama"],
    ["Dana Haşlama", "et-haslama"],
    ["Kadayıf Dolması", "kadayif-dolmasi"],
    ["Etli Bamya", "etli-bamya"],
    ["Bamya", "etli-bamya"],
    ["Etli Güveç", "etli-guvec"],
    ["Güveç", "etli-guvec"],
    ["Akçaabat Köfte", "akcaabat-kofte"],
    ["Akçaabat Köftesi", "akcaabat-kofte"],
    ["Laz Böreği", "laz-boregi"],
    ["Laz Börek", "laz-boregi"],
    ["Komposto", "komposto"],
    ["Hoşaf", "komposto"],
    ["Patates", "patates-kizartmasi"],
    ["Patates Kızartması", "patates-kizartmasi"],
    ["Patates Yemeği", "patates-yemegi"],
    ["Etli Patates Yemeği", "patates-yemegi"],
    ["Etli Patates", "patates-yemegi"],
    ["Salata Büfe", "salata-bufe"],
    ["Salata Büfesi", "salata-bufe"],
    ["Salata Bar", "salata-bufe"],
    ["Salata Barı", "salata-bufe"],
  ];

  const resolvedPairs = expected.map(([name]) => {
    const hit = findLocalMealImage(name);
    return [name, hit?.assetId ?? null] as const;
  });
  expect(resolvedPairs).toEqual(expected);

  expect(["Havuç Yemeği", "Limon Yemeği", "Meyve Yemeği", "Tatlı", "Karışık Yeşillik", "Kremalı Patates"].map((name) => findLocalMealImage(name)))
    .toEqual([null, null, null, null, null, null]);
});

test("çorba satırı kısa adları ve bölge ekleri yerel görsellere çözülür", () => {
  expect(findLocalMealImage("Süzme Mercimek", { soup: true })?.src).toBe("/meals/mercimek-corba.webp");
  expect(findLocalMealImage("Kremalı Mantar", { soup: true })?.src).toBe("/meals/mantar-corba.webp");
  expect(findLocalMealImage("Domates", { soup: true })?.src).toBe("/meals/domates-corba.webp");
  expect(findLocalMealImage("Brokoli", { soup: true })?.src).toBe("/meals/brokoli-corba.webp");
  expect(findLocalMealImage("Tavuk Şinitzel (El Yapımı)")?.src).toBe("/meals/tavuk-pane.webp");
  expect(findLocalMealImage("Domates Çorbası", { soup: true })?.src).toBe("/meals/domates-corba.webp");
  expect(findLocalMealImage("Kremalı Mantar Çorbası", { soup: true })?.src).toBe("/meals/mantar-corba.webp");
  expect(findLocalMealImage("Etli Türlü Yemeği")?.src).toBe("/meals/turlu.webp");
});

test("foods.ts ve frequencies.json içindeki tüm genel dışı yemek adları yerel katalogda bulunur", () => {
  const missing: string[] = [];
  for (const name of Object.values(foods).flat()) {
    const key = normalizeMealLookupKey(name);
    if (isGenericMealKey(key)) continue;
    if (!findLocalMealImage(name)) {
      missing.push(`foods.ts: ${name}`);
    }
  }
  for (const item of frequencies.items ?? []) {
    const raw = item.key ?? item.name ?? "";
    const key = normalizeMealLookupKey(raw);
    if (isGenericMealKey(key)) continue;
    if (!findLocalMealImage(raw)) {
      missing.push(`frequencies.json: ${raw}`);
    }
  }
  expect(missing).toEqual([]);
});

test("genel kalemler ve katalog dışı yemekler yerel görsel döndürmez", () => {
  expect(["Tatlı", "Karışık Yeşillik", "   ", "Bilinmeyen Özel Yemek Denemesi"].map((name) => findLocalMealImage(name)))
    .toEqual([null, null, null, null]);
});

test("yerel katalog Stil A varlıklarıyla eksiksiz ve yetimsiz eşleşir", () => {
  expect(catalog.style).toBe("style-a-editorial-studio");
  expect(Object.keys(catalog.assets).length).toBeGreaterThanOrEqual(261);
  expect(Object.keys(catalog.dishes).length).toBeGreaterThanOrEqual(459);

  const issues: string[] = [];
  const expectedFiles = new Set<string>();
  for (const [assetId, asset] of Object.entries(catalog.assets)) {
    const diskPath = resolve(publicMealsDir, asset.file);
    if (!assetId.length) issues.push("empty assetId");
    if (asset.file !== `${assetId}.webp`) issues.push(`${assetId}: file=${asset.file}`);
    if (asset.src !== `/meals/${asset.file}`) issues.push(`${assetId}: src=${asset.src}`);
    expectedFiles.add(asset.file);
    if (!existsSync(diskPath)) issues.push(`${assetId}: missing ${diskPath}`);
    else if (statSync(diskPath).size <= 0) issues.push(`${assetId}: empty ${diskPath}`);
  }

  for (const entry of readdirSync(publicMealsDir)) {
    if (!expectedFiles.has(entry)) {
      issues.push(`orphan file in public/meals: ${entry}`);
    }
  }
  expect(issues).toEqual([]);
});
