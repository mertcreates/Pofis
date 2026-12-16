import { expect, test } from "bun:test";
import { identifyFood } from "./commentary/foods";
import {
  isGenericMealKey,
  normalizeMealLookupKey,
  planWikipediaLookup,
  toMealSlug,
} from "./normalize";

test("catering kısaltmalarını ve VJT./SEÇ. işaretlerini ortak anahtara açar", () => {
  expect(normalizeMealLookupKey("K.Lahana Salata")).toBe("kırmızı lahana salata");
  expect(normalizeMealLookupKey("K. lahana")).toBe("kırmızı lahana");
  expect(normalizeMealLookupKey("Şhr. Pirinç Pilavı")).toBe("şehriyeli pirinç pilavı");
  expect(normalizeMealLookupKey("Şhrl. Pirinç Pilavı")).toBe("şehriyeli pirinç pilavı");
  expect(normalizeMealLookupKey("Şhry.Pirinç Pilavı")).toBe("şehriyeli pirinç pilavı");
  expect(normalizeMealLookupKey("Shr.Bulgur Pilavı")).toBe("şehriyeli bulgur pilavı");
  expect(normalizeMealLookupKey("Kuş.Kşr.Pide")).toBe("kuşbaşılı kaşarlı pide");
  expect(normalizeMealLookupKey("Kuşbaşılı Kşrl. Pide")).toBe("kuşbaşılı kaşarlı pide");
  expect(normalizeMealLookupKey("Kuşbaşı Kaş.Pide")).toBe("kuşbaşı kaşarlı pide");
  expect(normalizeMealLookupKey("Kuşbaşılı Sbz.Pide")).toBe("kuşbaşılı sebzeli pide");
  expect(normalizeMealLookupKey("Ptlcn. Bulgur Pilavı")).toBe("patlıcanlı bulgur pilavı");
  expect(normalizeMealLookupKey("Ptl. Bulgur Pilavı")).toBe("patlıcanlı bulgur pilavı");
  expect(normalizeMealLookupKey("Sbzl. Bulgur Pilavı")).toBe("sebzeli bulgur pilavı");
  expect(normalizeMealLookupKey("Pst.Kuru Fasulye")).toBe("pastırmalı kuru fasulye");
  expect(normalizeMealLookupKey("Yğrt.Kabak Kızartma")).toBe("yoğurtlu kabak kızartma");
  expect(normalizeMealLookupKey("Ygrt.Kabak Kızartma")).toBe("yoğurtlu kabak kızartma");
  expect(normalizeMealLookupKey("Yoğ. Kereviz")).toBe("yoğurtlu kereviz");
  expect(normalizeMealLookupKey("Hav.Şehriye Tavuk Suyu")).toBe("havuçlu şehriye tavuk suyu");
  expect(normalizeMealLookupKey("Szm. Mercimek Çorba")).toBe("süzme mercimek çorba");
  expect(normalizeMealLookupKey("VJT. ZYT.Ispanak")).toBe("zeytinyağlı ıspanak");
  expect(normalizeMealLookupKey("Arnavut Çiğer (SEÇ.)")).toBe("arnavut ciğeri");
});

test("gözlenen yazım hatalarını ve Türkçe İ/ı dönüşümünü düzeltir", () => {
  expect(normalizeMealLookupKey("Arnavut Çiğeri")).toBe("arnavut ciğeri");
  expect(normalizeMealLookupKey("Arnavut Çiğer")).toBe("arnavut ciğeri");
  expect(normalizeMealLookupKey("Çeşmingar Çorba")).toBe("çeşminigar çorba");
  expect(normalizeMealLookupKey("Karamelli Triliçe")).toBe("karamelli trileçe");
  expect(normalizeMealLookupKey("Karamelli Traliçe")).toBe("karamelli trileçe");
  expect(normalizeMealLookupKey("Babaganuş")).toBe("babagannuş");
  expect(normalizeMealLookupKey("Gavurdağ Salata")).toBe("gavurdağı salata");
  expect(normalizeMealLookupKey("Frıın Makarna")).toBe("fırın makarna");
  expect(normalizeMealLookupKey("Hasanpaş Köfte")).toBe("hasanpaşa köfte");
  expect(normalizeMealLookupKey("Limıon")).toBe("limon");
  expect(normalizeMealLookupKey("Hacuç Salata")).toBe("havuç salata");
  expect(normalizeMealLookupKey("Kıyamlı Pide")).toBe("kıymalı pide");
  expect(normalizeMealLookupKey("Şehiye Çorba")).toBe("şehriye çorba");
  expect(normalizeMealLookupKey("Yoğurtu Kabak Kızartma")).toBe("yoğurtlu kabak kızartma");
  expect(normalizeMealLookupKey("Yoğrtlu Kırmızı Lahana")).toBe("yoğurtlu kırmızı lahana");
  expect(normalizeMealLookupKey("Coban Kavurma")).toBe("çoban kavurma");
  expect(normalizeMealLookupKey("Sebzeli Bulgur Pilav")).toBe("sebzeli bulgur pilavı");
  expect(normalizeMealLookupKey("Kaşık Salat")).toBe("kaşık salata");
  expect(normalizeMealLookupKey("KabakTarator")).toBe("kabak tarator");
  expect(normalizeMealLookupKey("İÇECEK / ISPANAK")).toBe("içecek/ıspanak");
});

test("dosya adı için ASCII slug üretir", () => {
  expect(toMealSlug("hünkar beğendi")).toBe("hunkar-begendi");
  expect(toMealSlug("kırmızı lahana salata")).toBe("kirmizi-lahana-salata");
  expect(toMealSlug("şehriyeli pirinç pilavı")).toBe("sehriyeli-pirinc-pilavi");
});

test("Wikipedia arama planı belirsiz yemekleri ayırır, iyelik ekini ve niteleyicileri üretir", () => {
  expect(planWikipediaLookup("İçecek").skipReason).toBe("generic");
  expect(planWikipediaLookup("Meyve").skipReason).toBe("generic");
  expect(planWikipediaLookup("Tatlı").skipReason).toBe("generic");

  const gobek = planWikipediaLookup("Göbek");
  expect(gobek.exactTitles[0]).toBe("Marul");

  const kisir = planWikipediaLookup("Kısır");
  expect(kisir.exactTitles[0]).toBe("Kısır (yemek)");

  const soup = planWikipediaLookup("Mercimek Çorba");
  expect(soup.exactTitles).toContain("Mercimek çorbası");

  const celery = planWikipediaLookup("ZYT.Portakallı Kereviz");
  expect(celery.key).toBe("zeytinyağlı portakallı kereviz");
  expect(celery.exactTitles).toContain("Zeytinyağlı kereviz");
  expect(celery.exactTitles).toContain("Kereviz");

  const arnavut = planWikipediaLookup("Arnavut Çiğer");
  expect(arnavut.key).toBe("arnavut ciğeri");
  expect(arnavut.exactTitles[0]).toBe("Arnavut ciğeri");

  expect(planWikipediaLookup("Bafra Pidesi").exactTitles[0]).toBe("Karadeniz pidesi");
  expect(planWikipediaLookup("Dana Nuar").commonsFiles[0]).toBe("Roast topside of beef.jpg");
  expect(planWikipediaLookup("Tavuk Baget").exactTitles[0]).toBe("Tavuk eti");

  expect(planWikipediaLookup("Domates Çorba").enTitles).toEqual(["Tomato soup"]);
  expect(planWikipediaLookup("Patates Bulancar").enTitles).toEqual(["Pommes boulangère"]);
  expect(planWikipediaLookup("Patates Salatası").enTitles).toEqual(["Potato salad"]);
  expect(planWikipediaLookup("Patates Salatası").exactTitles).toEqual([]);

  expect(planWikipediaLookup("Etli Nohut").commonsFiles[0]).toBe("Nohut yahni.jpg");
  expect(planWikipediaLookup("Ispanak Yemeği").commonsFiles[0]).toBe("Ispanak dish.jpg");
  expect(planWikipediaLookup("Havuç Tarator").commonsFiles[0]).toBe("Carrot meze.jpg");
  expect(planWikipediaLookup("Soğuk Çorba").commonsFiles[0]).toBe("Ayran aşı (cold soup from Turkey).jpg");
  expect(planWikipediaLookup("Karışık Kızartma").commonsFiles[0]).toBe("Karisik kizartma (one serving).jpg");

  expect(planWikipediaLookup("Süzme Mercimek").exactTitles[0]).toBe("Mercimek çorbası");
  expect(planWikipediaLookup("Zeytinyağlı Brokoli").commonsFiles[0]).toBe(
    "Steamed broccoli with dried tomatoes and crushed almonds (7494317812).jpg",
  );
  expect(planWikipediaLookup("Havuç Salata").commonsFiles[0]).toBe("French_grated_carrot_salad_(cropped).jpg");
  expect(planWikipediaLookup("Musakka").commonsFiles[0]).toBe("Musakka 1.jpg");
  expect(planWikipediaLookup("Yeşil Mercimek").exactTitles).toEqual(["Yeşil mercimek yemeği", "Yeşil mercimek"]);
});

test("identifyFood yeni kısaltma ve yazım normalizasyonuyla tutarlı çalışır", () => {
  expect(identifyFood("Kuş.Kşr.Pide").has("pide")).toBe(true);
  expect(identifyFood("Kuşbaşı Kaş.Pide").has("pide")).toBe(true);
  expect(identifyFood("Kıyamlı Pide").has("pide")).toBe(true);
  expect(identifyFood("Hasanpaş Köfte").has("kofte")).toBe(true);
  expect(identifyFood("Yğrt.Kabak Kızartma").has("courgetteFry")).toBe(true);
  expect(identifyFood("Yoğurtu Kabak Kızartma").has("courgetteFry")).toBe(true);
  expect(identifyFood("Pst.Kuru Fasulye").has("beans")).toBe(true);
  expect(identifyFood("Zeytin Yağlı Yaprak Sarma").has("sarma")).toBe(true);
  expect(identifyFood("Szm. Mercimek Çorba").has("mercimekSoup")).toBe(true);
});

test("isGenericMealKey genel kalemleri ayırır ve normalizeMealLookupKey tekrarlı çağrılarda tutarlı kalır", () => {
  expect(isGenericMealKey("")).toBe(true);
  expect(isGenericMealKey("içecek")).toBe(true);
  expect(isGenericMealKey("meyve")).toBe(true);
  expect(isGenericMealKey("tatlı")).toBe(true);
  expect(isGenericMealKey("karışık yeşillik")).toBe(true);
  expect(isGenericMealKey("lahmacun")).toBe(false);

  for (let i = 0; i < 3; i++) {
    expect(normalizeMealLookupKey("VJT. ZYT.Ispanak")).toBe("zeytinyağlı ıspanak");
    expect(normalizeMealLookupKey("Ezogelin Çorba")).toBe("ezogelin çorba");
  }
});
