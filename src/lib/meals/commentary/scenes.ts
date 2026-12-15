import type { MealScenario } from "./types";

export const sceneScenarios = [
  {
    id: "napkin", kind: "scene", when: "menu",
    variants: [
      "Peçeteyi özenle üçgen katladım, elimi çeker çekmez ucu havaya kalkınca tabağın altına kıstırdım.",
      "Paketten bir peçete çekecektim, ikisi birbirine tutunmuş ayrılmayınca ikincisini karşı sandalyenin önüne koydum.",
      "Peçeteyi tepsinin kenarına bıraktım, dönene kadar dizime inmiş.",
    ],
  },
  {
    id: "chair", kind: "scene", when: "menu",
    variants: [
      "Sandalyeyi çekerken ayaklar zeminde öttü, ikinci denemede neredeyse nefesimi tutup yerleştirdim.",
      "Oturunca masanın bir pati boyu uzakta kaldığını gördüm, sandalyeyle ufak bir sıçrama yaptım.",
      "Boş sandalyeye oturur oturmaz personel kartım masanın kenarına takıldı, beni benden önce sofraya bağladı.",
    ],
  },
  {
    id: "cutlery", kind: "scene", when: "menu",
    variants: [
      "Kaşığın içine bakınca yüzüm ters döndü, sapını çevirdiğimde de bu kez burnum kocaman göründü.",
      "Çatalla kaşığı tepside nizami dizdim ama iki adım atmadan çapraz durmaya karar verdiler.",
      "Çatalı tepsinin kenarına denk getirmişim, bırakır bırakmaz ucu havaya kalktı.",
    ],
  },
  {
    id: "make-room", kind: "scene", when: "menu",
    variants: [
      "Masanın ortasındaki not kâğıtlarını kalem kutusunun arkasına saklayınca sofraya yer açıldı.",
      "Masamdaki bitkinin bir yaprağı tam tabağın ineceği yere uzanmış, saksıyı hafifçe döndürünce ikimiz de sığdık.",
      "Kaldığım sayfaya kalemi sıkıştırıp defteri kaldırınca altında unuttuğum silgi de ortaya çıktı.",
    ],
  },
  {
    id: "whole-menu", kind: "scene", when: "source",
    variants: [
      "Listenin başından sonuna tek nefeste inerken sıra bana gelmiş, kâğıdı katlamaya kalmadan tepsiyi aldım.",
      "Bütün yemekler tek listede alt alta dizilince satırları karıştırmamak için parmağımla iz sürdüm.",
      "İlk satırdan başlamıştım ama gözüm ortalarda bir yere takılınca mecburen başa döndüm.",
    ],
  },
  {
    id: "menu-paper", kind: "scene", when: "source",
    variants: [
      "Arkadaşım gözlüğünü ararken listedeki bütün satırları sesli okudum, gözlüğünü bulunca da dinlemeyi bırakmadı.",
      "Kâğıdı katlayınca son satır içeride kalmış, açık dursun diye köşesine boş bardağımı ağırlık yaptım.",
      "İki kişi aynı anda okumaya çalışınca satırlar şaştı, sonunda ikimiz de parmağımızı kendi satırımıza koyduk.",
    ],
  },
  {
    id: "consider-choices", kind: "scene", when: "alternatives",
    variants: [
      "Ana yemeklere iki tur göz gezdirdim ama ikinci turda aklım bambaşka bir seçenekte durdu.",
      "Birini seçip kalemi elime almıştım ki altındaki satır gözüme çarptı, kararı bir dakika erteledim.",
      "Seçenekleri tartarken peçeteyi yelpaze gibi katlamışım, elimdeki hazır ama karar hâlâ beklemede.",
    ],
  },
  {
    id: "leave-time", kind: "scene", when: "alternatives",
    variants: [
      "Karar veremeden tabağı erken almışım, ana yemekler netleşene kadar boş tabakla bekledim.",
      "Seçimimi yapıp sayfayı kapatmıştım, yanımdaki öteki ana yemeği sesli okuyunca yeniden açtım.",
      "Sıradakilere yol açılsın diye bir adım çekildim, o arada ana yemekler gözümde yeniden sıralandı.",
    ],
  },
  {
    id: "single-main", kind: "scene", when: "single-main",
    variants: [
      "Tek ana yemek olunca kararsızlık yaşamadım, adını içimden tekrarlayıp sırama geçtim.",
      "Ana yemek tekmiş, düşünme faslı bir saniyede bitti.",
      "Ana yemeği okur okumaz işimin bittiğini sandım, arkadaşım adını sorunca satıra bir daha baktım.",
    ],
  },
  {
    id: "shared-side", kind: "scene", when: "shared-side",
    variants: [
      "Ana yemeklerde kararsız kalıp önce yan yemeği seçtim, tabağın ortasını şimdilik boş bıraktım.",
      "Karşımdakiyle ayrı ana yemekler aldık ama yanlarındaki aynı çıkınca tabaklarımız yarı yarıya benzeşti.",
      "Hangi ana yemeği seçsem yanındaki değişmiyor, tabağın bir köşesi şimdiden belli.",
    ],
  },
  {
    id: "soup-first", kind: "scene", when: "soup",
    variants: [
      "Çorbayı görünce kaşığı hazırladım, çatal bugün biraz bekleyecek.",
      "Çorba kâsesiyle ana tabağı aynı tepsiye sığdırmak ufak bir bulmaca gibiydi, sonunda kâseye köşe buldum.",
      "Çorba için kaşık aranırken tepsinin ucuna kaçmış, peçetenin altından sapı görününce yakaladım.",
    ],
  },
  {
    id: "company", kind: "scene", when: "menu",
    variants: [
      "Masadaki boş sandalyenin önüne fazladan bir peçete bıraktım, gelen olursa yeri hazır.",
      "Karşıma oturan arkadaşım sandalyesini düzeltirken ben de peçetemi iki pati ileri kaydırıp yer açtım.",
      "Kalabalık masada dirsekler çarpışmasın diye tepsiyi kendime çekip biraz toparlandım.",
    ],
  },
] as const satisfies readonly MealScenario[];
