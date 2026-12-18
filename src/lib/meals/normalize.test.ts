import { expect, test } from "bun:test";
import { identifyFood } from "./commentary/foods";
import {
  expandDishSuffixVariants,
  isGenericMealKey,
  normalizeMealLookupKey,
  stripLeadingQualifierChain,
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
  expect(normalizeMealLookupKey("TERB. MANTARÇORBA")).toBe("terbiyeli mantar çorba");
  expect(normalizeMealLookupKey("VJT. ZYT.Ispanak")).toBe("zeytinyağlı ıspanak");
  expect(normalizeMealLookupKey("Arnavut Çiğer (SEÇ.)")).toBe("arnavut ciğeri");
  expect(normalizeMealLookupKey("Tavuk Şinitzel (El Yapımı)")).toBe("tavuk şinitzel");
  expect(normalizeMealLookupKey("Ev Yapımı Mantı (El Yapımı)")).toBe("ev yapımı mantı");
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
  expect(normalizeMealLookupKey("Kabuska")).toBe("kapuska");
  expect(normalizeMealLookupKey("Kıymalı Kabuska")).toBe("kıymalı kapuska");
  expect(normalizeMealLookupKey("K.Mercimek Çorba")).toBe("kırmızı mercimek çorba");
  expect(normalizeMealLookupKey("K. Mercimek Çorbası")).toBe("kırmızı mercimek çorbası");
  expect(normalizeMealLookupKey("VJT Nohut")).toBe("nohut");
  expect(normalizeMealLookupKey("Vejeteryan Nohut")).toBe("vejetaryen nohut");
  expect(normalizeMealLookupKey("Antalya Usulü Piyaz Yumurtalı/Yumurtasız")).toBe("antalya usulü piyaz");
  expect(normalizeMealLookupKey("Ezme Acılı/Acısız")).toBe("ezme");
  expect(normalizeMealLookupKey("Göbek/Roka")).toBe("göbek/roka");
  expect(normalizeMealLookupKey("İÇECEK / ISPANAK")).toBe("içecek/ıspanak");
});

test("stripLeadingQualifierChain baştaki niteleyicileri aşamalı olarak düşürür", () => {
  expect(stripLeadingQualifierChain("kremalı domates çorba")).toEqual(["domates çorba"]);
  expect(stripLeadingQualifierChain("zeytinyağlı portakallı kereviz")).toEqual([
    "portakallı kereviz",
    "kereviz",
  ]);
  expect(stripLeadingQualifierChain("terbiyeli mantar çorba")).toEqual(["mantar çorba"]);
  expect(stripLeadingQualifierChain("ev yapımı mantı")).toEqual(["mantı"]);
  expect(stripLeadingQualifierChain("etsiz nohut")).toEqual(["nohut"]);
  expect(stripLeadingQualifierChain("vejetaryen kapuska")).toEqual(["kapuska"]);
  expect(stripLeadingQualifierChain("antalya usulü piyaz")).toEqual(["piyaz"]);
  expect(stripLeadingQualifierChain("antalya usulü piyaz yumurtalı")).toEqual([
    "piyaz yumurtalı",
    "antalya usulü piyaz",
    "piyaz",
  ]);
  expect(stripLeadingQualifierChain("piyaz yumurtasız")).toEqual(["piyaz"]);
  expect(stripLeadingQualifierChain("köy usulü tarhana çorbası")).toEqual(["tarhana çorbası"]);
  expect(stripLeadingQualifierChain("ezme acılı")).toEqual(["ezme"]);
  expect(stripLeadingQualifierChain("lahmacun")).toEqual([]);
});

test("expandDishSuffixVariants Türkçe iyelik eklerini çift yönlü üretir ve ham salata köklerini korur", () => {
  expect(expandDishSuffixVariants("tarhana çorbası")).toContain("tarhana çorba");
  expect(expandDishSuffixVariants("antalya piyazı")).toContain("antalya piyaz");
  expect(expandDishSuffixVariants("orman kebap")).toContain("orman kebabı");
  expect(expandDishSuffixVariants("ızgara balığı")).toContain("ızgara balık");
  expect(expandDishSuffixVariants("türlü yemeği")).toContain("türlü");
  expect(expandDishSuffixVariants("havuç yemeği")).toEqual(["havuç yemeği"]);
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
  expect(isGenericMealKey("tatlı")).toBe(true);
  expect(isGenericMealKey("karışık yeşillik")).toBe(true);
  expect(isGenericMealKey("salata büfe")).toBe(false);
  expect(isGenericMealKey("içecek")).toBe(false);
  expect(isGenericMealKey("meşrubat")).toBe(false);
  expect(isGenericMealKey("meyve")).toBe(false);
  expect(isGenericMealKey("lahmacun")).toBe(false);

  for (let i = 0; i < 3; i++) {
    expect(normalizeMealLookupKey("VJT. ZYT.Ispanak")).toBe("zeytinyağlı ıspanak");
    expect(normalizeMealLookupKey("Ezogelin Çorba")).toBe("ezogelin çorba");
  }
});
