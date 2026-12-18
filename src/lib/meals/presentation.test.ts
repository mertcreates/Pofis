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

test("presentMeal diğer şehir kaynak menülerini temizler, kaloriyi ayrıştırır ve bileşik satırları böler", () => {
  const ankaraPresented = presentMeal({
    date: "2026-12-16T00:00:00",
    city: "ANKARA",
    dishes: [
      { name: "TERB. MANTARÇORBA", calorie: 165 },
      { name: "LAVAŞ-PATATES", calorie: 240 },
      { name: "MERCİMEK KÖFTE", calorie: 210 },
      { name: "BALIK IZGARA (SEÇ.) SUCUKLU PİDE", calorie: 480 },
    ],
  });
  expect(ankaraPresented).toEqual({
    kind: "source",
    dishes: [
      { name: "TERB. Mantarçorba", calorie: 165, items: ["TERB. Mantarçorba"], isSoup: true, isChoice: false },
      { name: "Lavaş · Patates", calorie: 240, items: ["Lavaş", "Patates"], isSoup: false, isChoice: false },
      { name: "Mercimek Köfte", calorie: 210, items: ["Mercimek Köfte"], isSoup: false, isChoice: false },
      { name: "Balık Izgara (SEÇ.) Sucuklu Pide", calorie: 480, items: ["Balık Izgara (SEÇ.) Sucuklu Pide"], isSoup: false, isChoice: true },
    ],
  });

  const izmirPresented = presentMeal({
    date: "2026-12-16T00:00:00",
    city: "IZMIR",
    dishes: [
      { name: "TARHANA ÇORBA (189 KAL)", calorie: null },
      { name: "EV YAPIMI MANTI (EL YAPIMI) (633 Kal)", calorie: null },
      { name: "BAKLAVA / AYRAN /ŞALGAM (75 KALORİ)", calorie: null },
    ],
  });
  expect(izmirPresented).toEqual({
    kind: "source",
    dishes: [
      { name: "Tarhana Çorba", calorie: 189, items: ["Tarhana Çorba"], isSoup: true, isChoice: false },
      { name: "Ev Yapımı Mantı (El Yapımı)", calorie: 633, items: ["Ev Yapımı Mantı (El Yapımı)"], isSoup: false, isChoice: false },
      { name: "Baklava · Ayran · Şalgam", calorie: 75, items: ["Baklava", "Ayran", "Şalgam"], isSoup: false, isChoice: false },
    ],
  });
});

test("presentMeal 4–6 satırlı bölge menülerini İstanbul'la aynı iki bölgeli yapıya çevirir", () => {
  const ankara = presentMeal({
    date: "2026-12-16T00:00:00",
    city: "ANKARA",
    dishes: [
      { name: "MANTAR ÇORBA", calorie: 157 },
      { name: "TAVUK DÖNER", calorie: 365 },
      { name: "LAVAŞ-PATATES", calorie: 354 },
      { name: "AYRAN", calorie: 96 },
      { name: "MEVSİM SALATA-PANCAR TURŞU-TERE-ROKA", calorie: null },
    ],
  });
  expect(ankara).toEqual({
    kind: "structured",
    mains: ["Tavuk Döner"],
    mainCalorie: 365,
    vegetarian: null,
    sharedCalorie: null,
    sides: [
      { kind: "soup", label: "Çorba", name: "Mantar Çorba", items: ["Mantar Çorba"], calorie: 157 },
      { kind: "accompaniment", label: "Yanına", name: "Lavaş · Patates", items: ["Lavaş", "Patates"], calorie: 354 },
      { kind: "dessert", label: "Tatlı / içecek", name: "Ayran", items: ["Ayran"], calorie: 96 },
      {
        kind: "salad",
        label: "Salata",
        name: "Mevsim Salata · Pancar Turşu · Tere · Roka",
        items: ["Mevsim Salata", "Pancar Turşu", "Tere", "Roka"],
        calorie: null,
      },
    ],
  });

  const izmir = presentMeal({
    date: "2026-12-16T00:00:00",
    city: "IZMIR",
    dishes: [
      { name: "TARHANA ÇORBA (189 KAL)", calorie: null },
      { name: "TAVUK ŞİNİTZEL (EL YAPIMI) (633 Kal)", calorie: null },
      { name: "FESLEĞEN SOSLU MAKARNA (330 KAL)", calorie: null },
      { name: "AKDENİZ SALATA (99 KAL)", calorie: null },
      { name: "HAYDARİ", calorie: null },
      { name: "MEYVE (75 KALORİ)", calorie: null },
    ],
  });
  expect(izmir.kind).toBe("structured");
  if (izmir.kind !== "structured") throw new Error("expected structured");
  expect(izmir.mains).toEqual(["Tavuk Şinitzel (El Yapımı)"]);
  expect(izmir.mainCalorie).toBe(633);
  expect(izmir.sides).toEqual([
    { kind: "soup", label: "Çorba", name: "Tarhana Çorba", items: ["Tarhana Çorba"], calorie: 189 },
    { kind: "accompaniment", label: "Yanına", name: "Fesleğen Soslu Makarna", items: ["Fesleğen Soslu Makarna"], calorie: 330 },
    { kind: "salad", label: "Salata", name: "Akdeniz Salata", items: ["Akdeniz Salata"], calorie: 99 },
    { kind: "extras", label: "Diğer seçenekler", name: "Haydari", items: ["Haydari"], calorie: null },
    { kind: "dessert", label: "Tatlı / içecek", name: "Meyve", items: ["Meyve"], calorie: 75 },
  ]);

  const antalya = presentMeal({
    date: "2026-12-16T00:00:00",
    city: "ANTALYA",
    dishes: [
      { name: "LEBENİYE ÇORBA", calorie: null },
      { name: "KİLİS TAVA/TIRNAK PİDE", calorie: null },
      { name: "MEYHANE PİLAVI", calorie: null },
      { name: "BOL SUMAKLI SOĞAN SALATASI", calorie: null },
      { name: "TİRAMİSU", calorie: null },
    ],
  });
  expect(antalya.kind).toBe("structured");
  if (antalya.kind !== "structured") throw new Error("expected structured");
  expect(antalya.mains).toEqual(["Kilis Tava", "Tırnak Pide"]);

  const diyarbakir = presentMeal({
    date: "2026-12-16T00:00:00",
    city: "DIYARBAKIR",
    dishes: [
      { name: "TERB. MANTARÇORBA", calorie: null },
      { name: "BALIK", calorie: null },
      { name: "PATATESLİ SALATA", calorie: null },
      { name: "HELVA", calorie: null },
    ],
  });
  expect(diyarbakir.kind).toBe("structured");
  if (diyarbakir.kind !== "structured") throw new Error("expected structured");
  expect(diyarbakir.mains).toEqual(["Balık"]);
  expect(diyarbakir.sides.map((side) => [side.kind, side.name])).toEqual([
    ["soup", "TERB. Mantarçorba"],
    ["salad", "Patatesli Salata"],
    ["dessert", "Helva"],
  ]);

  const cukurova = presentMeal({
    date: "2026-12-16T00:00:00",
    city: "CUKUROVA",
    dishes: [
      { name: "TARHANA ÇORBASI", calorie: null },
      { name: "KUZU TANDIR", calorie: null },
      { name: "BULGUR PİLAVI", calorie: null },
      { name: "BAKLAVA / AYRAN /ŞALGAM", calorie: null },
      { name: "SALATA BÜFE", calorie: null },
    ],
  });
  expect(cukurova.kind).toBe("structured");

  const erzurum = presentMeal({
    date: "2026-12-16T00:00:00",
    city: "ERZURUM",
    dishes: [
      { name: "DOMATES ÇORBASI", calorie: 60 },
      { name: "KIYMALI ISPANAK", calorie: 162 },
      { name: "MAKARNA", calorie: 150 },
      { name: "YOĞURT", calorie: 65 },
    ],
  });
  expect(erzurum.kind).toBe("structured");

  const trabzon = presentMeal({
    date: "2026-12-16T00:00:00",
    city: "TRABZON",
    dishes: [
      { name: "KREMALI MANTAR ÇORBASI", calorie: null },
      { name: "ETLİ TÜRLÜ YEMEĞİ", calorie: null },
      { name: "PİLAV", calorie: null },
      { name: "SEBZE SALATASI", calorie: null },
      { name: "MEŞRUBAT", calorie: null },
    ],
  });
  expect(trabzon.kind).toBe("structured");

  // İlk satır çorba olmadığında bölge menüleri kaynak görünümüne düşer.
  expect(presentMeal({
    date: "2026-12-16T00:00:00",
    city: "ANKARA",
    dishes: [
      { name: "MERCİMEK KÖFTE", calorie: null },
      { name: "TAVUK DÖNER", calorie: null },
      { name: "PİLAV", calorie: null },
      { name: "AYRAN", calorie: null },
    ],
  }).kind).toBe("source");
});

test("presentMeal çorbasız Diyarbakır menüsünü, lı/sız piyaz ayrımını ve tatlı sınırlarını doğru işler", () => {
  const diyarbakir = presentMeal({
    date: "2026-12-18T00:00:00",
    city: "DIYARBAKIR",
    dishes: [
      { name: "FIRINDA KUZU PİRZOLA", calorie: null },
      { name: "BULGUR PİLAVI", calorie: null },
      { name: "YOĞURT", calorie: null },
      { name: "MEYVE-ELMA", calorie: null },
    ],
  });
  expect(diyarbakir).toEqual({
    kind: "structured",
    mains: ["Fırında Kuzu Pirzola"],
    mainCalorie: null,
    vegetarian: null,
    sharedCalorie: null,
    sides: [
      { kind: "accompaniment", label: "Yanına", name: "Bulgur Pilavı", items: ["Bulgur Pilavı"], calorie: null },
      { kind: "extras", label: "Diğer seçenekler", name: "Yoğurt", items: ["Yoğurt"], calorie: null },
      { kind: "dessert", label: "Tatlı / içecek", name: "Meyve · Elma", items: ["Meyve", "Elma"], calorie: null },
    ],
  });

  const antalya = presentMeal({
    date: "2026-12-18T00:00:00",
    city: "ANTALYA",
    dishes: [
      { name: "MERCİMEK ÇORBA", calorie: null },
      { name: "IZGARA KÖFTE", calorie: null },
      { name: "ANTALYA USULÜ PİYAZ YUMURTALI/YUMURTASIZ", calorie: null },
      { name: "AYRAN", calorie: null },
      { name: "SARI BURMA", calorie: null },
    ],
  });
  expect(antalya.kind).toBe("structured");
  if (antalya.kind !== "structured") throw new Error("expected structured");
  expect(antalya.sides.find((side) => side.kind === "salad")?.items).toEqual([
    "Antalya Usulü Piyaz Yumurtalı/Yumurtasız",
  ]);
  expect(antalya.sides.filter((side) => side.kind === "dessert").map((side) => side.name)).toEqual([
    "Ayran",
    "Sarı Burma",
  ]);

  const boundaryMenu = presentMeal({
    date: "2026-12-18T00:00:00",
    city: "ANKARA",
    dishes: [
      { name: "TAVUK ÇORBA", calorie: null },
      { name: "IZGARA KÖFTE", calorie: null },
      { name: "KEŞKEK", calorie: null },
      { name: "KUŞ ÜZÜMLÜ PİRİNÇ PİLAVI", calorie: null },
      { name: "PORTAKALLI KEREVİZ", calorie: null },
      { name: "ELMA DİLİM PATATES", calorie: null },
    ],
  });
  expect(boundaryMenu.kind).toBe("structured");
  if (boundaryMenu.kind !== "structured") throw new Error("expected structured");
  expect(boundaryMenu.sides.map((side) => [side.kind, side.name])).toEqual([
    ["soup", "Tavuk Çorba"],
    ["accompaniment", "Keşkek"],
    ["accompaniment", "Kuş Üzümlü Pirinç Pilavı"],
    ["extras", "Portakallı Kereviz"],
    ["accompaniment", "Elma Dilim Patates"],
  ]);

  const aysbergMenu = presentMeal({
    date: "2026-12-18T00:00:00",
    city: "ANKARA",
    dishes: [
      { name: "TAVUK ÇORBA", calorie: null },
      { name: "ETLİ BEZELYE", calorie: null },
      { name: "PİRİNÇ PİLAVI", calorie: null },
      { name: "AYSBERG", calorie: null },
    ],
  });
  expect(aysbergMenu.kind).toBe("structured");
  if (aysbergMenu.kind !== "structured") throw new Error("expected structured");
  expect(aysbergMenu.sides.find((side) => side.kind === "salad")?.items).toEqual(["Aysberg"]);
});
