import { normalizeMealLookupKey } from "../normalize";

// Exact, reviewed aliases for commentary. Display names and dietary labels stay with presentation.ts.
export const foods = {
  lahmacun: ["Lahmacun"],
  bafra: ["Bafra Pidesi"],
  pide: ["Sucuklu Pide", "Bafra Pidesi", "Kuşbaşılı Pide", "Kıymalı Pide", "Kaşarlı Sucuklu Pide", "Sucuklu Kaşarlı Pide", "Sucuklu Kşr.Pide", "Sucuklu Kşr. Pide", "Sucuklu Kşrl. Pide", "Sucuklu Kşrl.Pide", "Kuşbaşılı Kşr.Pide", "Kuşbaşılı Kşrl. Pide", "Kuş.Kşr.Pide", "Kuşbaşı Kaş.Pide", "Kuşbaşılı Sbz.Pide", "Ispanaklı Pide", "Kıyamlı Pide"],
  etliEkmek: ["Etli Ekmek"],
  beans: ["Kuru Fasulye", "Etli Kuru Fasulye", "Pastırmalı Kuru Fasulye", "Pst.Kuru Fasulye"],
  freshBeans: ["Taze Fasulye", "Zeytinyağlı Taze Fasulye"],
  chickpeas: ["Nohut", "Etli Nohut"],
  barbunya: ["Barbunya", "Barbunya Pilaki", "Zeytinyağlı Barbunya"],
  rice: ["Pirinç Pilavı", "Şhr. Pirinç Pilavı", "Şhr.Pirinç Pilavı", "Şehriyeli Pirinç Pilavı", "Şhrl. Pirinç Pilavı", "Şhry. Pirinç Pilavı", "Şhry.Pirinç Pilavı", "Bademli Pirinç Pilavı", "Mısırlı Pirinç Pilavı", "Kuş Üzümlü Pirinç Pilavı"],
  almondRice: ["Bademli Pirinç Pilavı"],
  bulgur: ["Bulgur Pilavı", "Şhr.Bulgur Pilavı", "Şhr. Bulgur Pilavı", "Şhrl. Bulgur Pilavı", "Şhry.Bulgur Pilavı", "Şehriyeli Bulgur Pilavı", "Shr.Bulgur Pilavı", "Tel Şhr.Bulgur Pilavı", "Ptlcn.Bulgur Pilavı", "Ptlcn. Bulgur Pilavı", "Ptl. Bulgur Pilavı", "Patlıcanlı Bulgur Pilavı", "Sbz. Bulgur Pilavı", "Sbz.Bulgur Pilavı", "Sbzl. Bulgur Pilavı", "Sebzeli Bulgur Pilav", "Salçalı Bulgur Pilavı"],
  icPilav: ["İç Pilav"],
  pasta: ["Makarna", "Soslu Makarna", "Salçalı Makarna", "Pesto Soslu Makarna", "Mantar Soslu Makarna", "Peynirli Makarna", "Kuskus Makarna", "Spagetti", "Fırın Makarna", "Frıın Makarna"],
  spaghetti: ["Spagetti"],
  adanaBorek: ["Adana Böreği"],
  yogurt: ["Yoğurt"],
  cacik: ["Cacık", "Kuru Cacık"],
  haydari: ["Haydari"],
  kisir: ["Kısır"],
  ezme: ["Ezme", "Acısız Ezme", "Acılı Ezme"],
  pickles: ["Karışık Turşu", "Turşu", "Salatalık Turşu", "Salatalık Turşusu", "Biber Turşusu", "Lahana Turşusu"],
  manti: ["Mantı", "Yoğurtlu Mantı"],
  carrotTarator: ["Havuç Tarator", "Cevizli Havuç Tarator"],
  carrotSalad: ["Havuç", "Havuç Salata", "Hacuç Salata"],
  kasikSalad: ["Kaşık Salata", "Kaşık Salat", "Kaşık"],
  lemon: ["Limon", "Limıon"],
  artichoke: ["Enginar", "Zeytinyağlı Enginar"],
  sarma: ["Yaprak Sarma", "Zeytinyağlı Yaprak Sarma", "Zeytin Yağlı Yaprak Sarma", "Zeytinyağlı Sarma"],
  imamBayildi: ["İmam Bayıldı"],
  musakka: ["Patlıcan Musakka", "Musakka"],
  peas: ["Bezelye"],
  turlu: ["Türlü", "Mevsim Türlü"],
  spinach: ["Ispanak", "Ispanak Yemeği", "Beşamelli Ispanak"],
  chicken: ["Tavuk Baget", "Tavuk Izgara", "Tavuk Şiş", "Tavuk Pirzola", "Tavuk Kanat", "Izgara Kanat", "Tavuk Haşlama", "Tavuk Sote", "Tavuk Kavurma", "Tavuk Döner", "Tavuk Fajita", "Tavuk Çökertme", "Fırında Tavuk But", "Fırında But", "Fırında Tavuk", "Fırında Tavuk Pirzola", "Fırında Tavuk Baget", "Fırında Baget", "Fırın Baget", "Fırında Tavuk Izgara", "Piliç Topkapı", "Beğendili Tavuk", "Beğendili Tavuk Sote", "Beğendili Tavuk Julyen"],
  kebab: ["Tas Kebabı", "Şehzade Kebabı", "Orman Kebabı", "Sultan Kebabı", "Etli Sultan Kebabı", "Çökertme Kebabı", "Kağıt Kebabı", "Sebzeli Kebap"],
  saute: ["Et Sote", "Kuzu Sote", "Et Kavurma", "Çoban Kavurma", "Coban Kavurma"],
  roast: ["Dana Rosto", "Püreli Dana Rosto"],
  tantuni: ["Et Tantuni", "Et Tantuni - Lavaş", "Tavuk Tantuni"],
  begendi: ["Hünkar Beğendi"],
  tirit: ["Tirit"],
  cornRice: ["Mısırlı Pirinç Pilavı"],
  cornSalad: ["Mısır Salata"],
  courgette: ["Zeytinyağlı Kabak", "Kabak", "Kabak Yemeği"],
  courgetteFry: ["Yoğurtlu Kabak Kızartma", "Yğrt.Kabak Kızartma", "Ygrt.Kabak Kızartma", "Yoğurtu Kabak Kızartma"],
  tomatoSogus: ["Domates/Salatalık Söğüş", "Domates Salatalık Söğüş"],
  vermicelliRice: ["Şhr. Pirinç Pilavı", "Şhr.Pirinç Pilavı", "Şehriyeli Pirinç Pilavı", "Şhrl. Pirinç Pilavı", "Şhry. Pirinç Pilavı", "Şhry.Pirinç Pilavı"],
  brussels: ["Zeytinyağlı Brüksel Lahana", "Zeytinyağlı Brüksel", "Brüksel Lahana"],
  redCabbage: ["K.Lahana", "K.Lahana Salata", "Kırmızı Lahana Salata", "Yoğurtlu Kırmızı Lahana", "Yğrt.Kırmızı Lahana", "Yoğrtlu Kırmızı Lahana"],
  mercimekSoup: ["Mercimek Çorba", "Süzme Mercimek Çorba", "Süzme Mercimek"],
  tomatoSoup: ["Domates Çorba", "Köz Domates Çorba"],
  tarhana: ["Tarhana Çorba"],
  ezogelin: ["Ezogelin Çorba"],
  yayla: ["Yayla Çorba"],
  chickenSoup: ["Tavuk Suyu Çorba", "Kremalı Tavuk Suyu Çorba", "Tavuklu Şehriye Çorba", "Şehriyeli Tavuk Suyu", "Hav.Şehriye Tavuk Suyu"],
  sehriyeSoup: ["Şehriye Çorba", "Tel Şehriye Çorba", "Şehiye Çorba"],
  coldSoup: ["Soğuk Çorba"],
  kofte: ["Izgara Köfte", "Köfte Izgara", "İzmir Köfte", "Mitite Köfte", "Misket Köfte", "Hasanpaşa Köfte", "Hasanpaş Köfte", "Kadınbudu Köfte", "Ekşili Köfte", "Fırın Köfte", "Fırında Köfte Patates", "Püre Yatağında Dilimli Köfte", "Püreli Sıkma Köfte", "İslim Köfte", "Sebzeli Misket Köfte", "Fırın Köfte-Püre", "Pideli Köfte"],
  tandir: ["Kuzu Tandır"],
  nuar: ["Dana Nuar"],
  fruit: ["Meyve"],
  drink: ["İçecek"],
  iceCream: ["Dondurma"],
  sekerpare: ["Şekerpare"],
  kazandibi: ["Kazandibi"],
  sutlac: ["Sütlaç", "Fırın Sütlaç"],
  magnolia: ["Lotuslu Magnolya", "Oreolu Magnolya", "Çilekli Magnolya"],
  profiterol: ["Profiterol"],
  kemalpasa: ["Kemalpaşa", "Muhallebili Kemalpaşa"],
  sutluNuriye: ["Sütlü Nuriye"],
} as const;

export type FoodId = keyof typeof foods;

function normalizeFoodName(name: string): string {
  return normalizeMealLookupKey(name);
}

const aliases = new Map<string, Set<FoodId>>();
for (const id of Object.keys(foods) as FoodId[]) {
  for (const name of foods[id]) {
    const key = normalizeFoodName(name);
    const ids = aliases.get(key) ?? new Set<FoodId>();
    ids.add(id);
    aliases.set(key, ids);
  }
}

const EMPTY_FOODS: ReadonlySet<FoodId> = Object.freeze(new Set<FoodId>());

export function identifyFood(name: string): ReadonlySet<FoodId> {
  return aliases.get(normalizeFoodName(name)) ?? EMPTY_FOODS;
}
