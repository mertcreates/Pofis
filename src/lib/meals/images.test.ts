import { expect, test } from "bun:test";
import { existsSync, readdirSync, statSync } from "node:fs";
import { resolve } from "node:path";
import rawFrequencies from "../../../data/meals/frequencies.json";
import { foods } from "./commentary/foods";
import rawCatalog from "./image-catalog.json";
import {
  findLocalMealImage,
  type MealImageCatalog,
  type MealImageLookupOptions,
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
    ["Patates Yemeği", "etsiz-patates-yemegi"],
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

  expect([
    "Havuç Yemeği",
    "Limon Yemeği",
    "Meyve Yemeği",
    "Tatlı",
    "Karışık Yeşillik",
    "Kremalı Patates",
    "   ",
    "Bilinmeyen Özel Yemek Denemesi",
  ].map((name) => findLocalMealImage(name)))
    .toEqual([null, null, null, null, null, null, null, null]);
});

test("çorba satırı kısa adları ve bölge ekleri yerel görsellere çözülür", () => {
  expect(findLocalMealImage("Süzme Mercimek", { soup: true })?.src).toBe("/meals/mercimek-corba.webp");
  expect(findLocalMealImage("Kremalı Mantar", { soup: true })?.src).toBe("/meals/mantar-corba.webp");
  expect(findLocalMealImage("Domates", { soup: true })?.src).toBe("/meals/domates-corba.webp");
  expect(findLocalMealImage("Brokoli", { soup: true })?.src).toBe("/meals/brokoli-corba.webp");
});

test("et çökertme, kabuska ve etli/vejetaryen sulu yemek ayrımları doğru görseli veya güvenli boşluğu döndürür", () => {
  const expected: Array<[string, MealImageLookupOptions | undefined, string | null]> = [
    ["Et Çökertme", undefined, "cokertme-kebabi"],
    ["Çökertme", undefined, "cokertme-kebabi"],
    ["Tavuk Çökertme", undefined, "tavuk-cokertme"],
    ["Kabuska", undefined, "kapuska"],
    ["Kıymalı Kabuska", undefined, "kapuska"],
    ["VJT. Kabuska", undefined, "etsiz-kapuska"],
    ["ZYT. Kabuska", undefined, "etsiz-kapuska"],
    ["Kabuska", { vegetarian: true }, "etsiz-kapuska"],
    ["Kuru Fasulye", undefined, "kuru-fasulye"],
    ["VJT. Kuru Fasulye", undefined, "kuru-fasulye"],
    ["Kuru Fasulye", { vegetarian: true }, "kuru-fasulye"],
    ["Etli Kuru Fasulye", undefined, "etli-kuru-fasulye"],
    ["Pastırmalı Kuru Fasulye", undefined, "etli-kuru-fasulye"],
    ["Taze Fasulye", undefined, "zeytinyagli-taze-fasulye"],
    ["VJT. Taze Fasulye", undefined, "zeytinyagli-taze-fasulye"],
    ["Etli Taze Fasulye", undefined, "taze-fasulye"],
    ["Zeytinyağlı Bamya", undefined, "zeytinyagli-bamya"],
    ["ZYT. Bamya", undefined, "zeytinyagli-bamya"],
    ["Bamya", { vegetarian: true }, "zeytinyagli-bamya"],
    ["Etli Bamya", undefined, "etli-bamya"],
    ["Bamya", undefined, "etli-bamya"],
    ["Sebze Güveç", undefined, "turlu"],
    ["Türlü Güveç", undefined, "turlu"],
    ["Güveç", { vegetarian: true }, "turlu"],
    ["Etli Güveç", undefined, "etli-guvec"],
    ["Güveç", undefined, "etli-guvec"],
    ["Etli Nohut", undefined, "etli-nohut"],
    ["Nohut", undefined, "nohut"],
    ["Nohut (Vejetaryen)", undefined, "nohut"],
    ["VJT. Nohut", undefined, "nohut"],
    ["Etsiz Nohut", undefined, "nohut"],
    ["Nohut", { vegetarian: true }, "nohut"],
    ["Etli Nohut", { vegetarian: true }, "nohut"],
    ["Patates Yemeği", { vegetarian: true }, "etsiz-patates-yemegi"],
    ["VJT. Musakka", undefined, "etsiz-patlican-musakka"],
    ["Musakka", { vegetarian: true }, "etsiz-patlican-musakka"],
    ["VJT. Patates Oturtma", undefined, "etsiz-patates-oturtma"],
    ["ZEYTİNYAĞLI MUSAKKA", undefined, "etsiz-patlican-musakka"],
    ["Patlıcan Musakka", undefined, "patlican-musakka"],
    ["Patates Oturtma", undefined, "patates-oturtma"],
    ["Meksika Salatası", undefined, "meksika-salatasi"],
    ["İbiza Tatlısı", undefined, "ibiza-tatlisi"],
    ["Sarı Burma", undefined, "sari-burma"],
    ["Fırında Kuzu Pirzola", undefined, "kuzu-pirzola"],
    ["Kuzu Pirzola", undefined, "kuzu-pirzola"],
    ["Kuzu Pirzola", { vegetarian: true }, null],
    ["Etli Bezelye", undefined, "etli-bezelye"],
    ["Etli Bezelye", { vegetarian: true }, "bezelye"],
    ["Bezelye", undefined, "bezelye"],
    ["Tavuk Çorba", undefined, "tavuk-suyu-corba"],
    ["Tavuk Çorbası", undefined, "tavuk-suyu-corba"],
    ["K.Mercimek Çorba", undefined, "mercimek-corba"],
    ["K. Mercimek Çorbası", undefined, "mercimek-corba"],
    ["K.Mercimek", { soup: true }, "mercimek-corba"],
    ["Aysberg", undefined, "gobek"],
    ["Aysberg Salata", undefined, "gobek"],
    ["Iceberg", undefined, "gobek"],
    ["Yeşil Salata", undefined, "mevsim-salata"],
    ["Gazoz", undefined, "icecek"],
    ["Antalya Usulü Piyaz", undefined, "piyaz"],
    ["Antalya Usulü Piyaz Yumurtalı", undefined, "piyaz"],
    ["Antalya Usulü Piyaz Yumurtalı/Yumurtasız", undefined, "piyaz"],
    ["Antalya Piyazı", undefined, "piyaz"],
    ["Piyaz Yumurtalı", undefined, "piyaz"],
    ["Piyaz Yumurtasız", undefined, "piyaz"],
    ["Köy Usulü Tarhana Çorbası", undefined, "tarhana-corba"],
    ["Anne Usulü Mücver", undefined, "mucver"],
    ["Lokanta Usulü Mercimek Çorbası", undefined, "mercimek-corba"],
    ["Ezme Acılı", undefined, "ezme"],
    ["Patates Yumurtalı", undefined, null],
    ["Pide Yumurtalı", undefined, null],
    ["Kemalpaşa Tatlısı", undefined, "peynir-tatlisi"],
    ["Revani Tatlısı", undefined, "revani"],
    ["Şekerpare Tatlısı", undefined, "sekerpare"],
    ["VJT Nohut", undefined, "nohut"],
    ["Vejeteryan Nohut", undefined, "nohut"],
    ["ZYT Bamya", undefined, "zeytinyagli-bamya"],
    ["VJT. Sebzeli Kebap", undefined, null],
    ["VJT. Kıymalı Makarna", undefined, null],
    ["VJT. Tavuk Suyu", { soup: true }, null],
    ["VJT. Tavuk Göğsü", undefined, "tavuk-gogsu"],
  ];

  const actual = expected.map(([name, opts]) => [name, opts, findLocalMealImage(name, opts)?.assetId ?? null]);
  expect(actual).toEqual(expected);
});

test("meat=true olan hiçbir varlık vejetaryen bağlamda etli görsel döndürmez ve fallback'leri geçerlidir", () => {
  const meatViolations: string[] = [];
  for (const [assetId, asset] of Object.entries(catalog.assets)) {
    if (!asset.meat) continue;
    if (asset.vegetarianFallback !== undefined) {
      const fb = catalog.assets[asset.vegetarianFallback];
      if (!fb || fb.meat) {
        meatViolations.push(`${assetId}: geçersiz vegetarianFallback=${asset.vegetarianFallback}`);
      }
    }
  }
  for (const [dishKey, expectedAssetId] of Object.entries(catalog.dishes)) {
    if (!catalog.assets[expectedAssetId]?.meat) continue;
    const hit = findLocalMealImage(dishKey, { vegetarian: true });
    if (hit && catalog.assets[hit.assetId]?.meat) {
      meatViolations.push(`${dishKey} -> ${hit.assetId} (meat=true)`);
    }
  }
  expect(meatViolations).toEqual([]);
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

test("yerel katalog Stil A varlıklarıyla eksiksiz ve yetimsiz eşleşir", () => {
  expect(catalog.style).toBe("style-a-editorial-studio");
  expect(Object.keys(catalog.assets).length).toBeGreaterThanOrEqual(273);
  expect(Object.keys(catalog.dishes).length).toBeGreaterThanOrEqual(498);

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
