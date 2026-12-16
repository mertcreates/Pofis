import type { MealScenario } from "./types";

export const dishScenarios = [
  {
    id: "lahmacun", kind: "dish", requires: [{ food: "lahmacun", role: "main" }],
    variants: [
      "Lahmacun yazısını gören ellerim çatal bıçak kutusuna hiç uğramadan doğrudan peçetelere gitti.",
      "Üçüncü peçeteyi de cebime sıkıştırdım. Lahmacun varsa iki tanesiyle masadan kalkanı görmedim.",
      "Arkadaşım “Lahmacun mu var?” diye sorarken ben çoktan lavabonun yolunu tutmuştum.",
    ],
  },
  {
    id: "bafra", kind: "dish", requires: [{ food: "bafra", role: "main" }],
    variants: [
      "Haritada Bafra’yı bulayım derken öğle saatini kaçırıyordum. Sokak adlarına kadar inmişim.",
      "Bafra pidesi için tabağın tam ortasını boşalttım. Adında şehir olan yemeklere masada öncelik veriyorum.",
      "Bafra pidesini okuyunca içimden hafif bir Karadeniz rüzgârı geçti. Oysa hiç Bafra’ya gitmedim.",
    ],
  },
  {
    id: "pide", kind: "dish", requires: [{ food: "pide", role: "main" }],
    variants: [
      "Hangi pide çeşidi olduğunu ezberleyene kadar yemekhanedeki sıram çoktan geldi.",
      "Pideyi elime alınca kaşıkla çatal kenarda işsiz kaldı. İkisini de peçetenin üstünde dinlendirdim.",
      "Pide için masaya fazladan bir peçete bıraktım. Lazım olmazsa katlayıp küçük bir gemi yaparım.",
    ],
  },
  {
    id: "etli-ekmek", kind: "dish", requires: [{ food: "etliEkmek", role: "main" }],
    variants: [
      "Etli ekmeğin adını iki ayrı sözcük gibi okuyunca kulağa son derece dürüst bir isim gibi geldi.",
      "Tepsiye etli ekmeği koydum ama çatal mı bıçak mı yoksa sadece peçete mi lazım, masada bakacağım.",
    ],
  },
  {
    id: "musakka", kind: "dish", requires: [{ food: "musakka", role: "main" }],
    variants: [
      "Patlıcan musakkayı heceleyerek söyledim. Yine de görevli benden önce tabağı uzatmıştı.",
      "Diğer yemekleri de âdettendir diye okudum ama parmağım musakkanın hizasında kaldı.",
    ],
  },
  {
    id: "imam-bayildi", kind: "dish", requires: [{ food: "imamBayildi", role: "vegetarian" }],
    variants: [
      "İmam bayıldı adını duyunca bir durdum. Yemek listesinde değil de eski bir hikâyede gibiyim.",
      "Sırada “İmam bayıldı” derken sesim biraz yükselmiş. Öndeki dönüp gülümsedi.",
    ],
  },
  {
    id: "kofte", kind: "dish", requires: [{ food: "kofte", role: "main" }],
    variants: [
      "“Köfte var” deyip sıraya girmiştim ama yanındaki sözcüğü okumamışım. Ekrana geri döndüm.",
      "Köftenin tam adını sıraya varana kadar aklımda tutamadım. Son anda listeden bir daha baktım.",
    ],
  },
  {
    id: "beans", kind: "dish", requires: [{ food: "beans" }],
    variants: [
      "Kuru fasulye satırı karşıma çıkınca midemden ince bir onay sesi geldi. Ben hiç ses etmedim.",
      "Kuru fasulyeyi kaşıkla yemek daha garanti ama yanına yine de ne olur ne olmaz çatal bıraktım.",
      "Sırada kuru fasulye istedim. Arkamdaki “Ben de aynısını alacağım” deyince hiç şaşırmadım.",
    ],
  },
  {
    id: "fresh-beans", kind: "dish", requires: [{ food: "freshBeans" }],
    variants: [
      "Taze fasulye tabağındakileri boy sırasına dizmek gibi tuhaf bir istek geldi içimden.",
      "Taze fasulyenin saksıda yetişip yetişmediğini düşündüm. Tarım bilgim masadaki kaktüsle sınırlı.",
    ],
  },
  {
    id: "chickpeas", kind: "dish", requires: [{ food: "chickpeas" }],
    variants: [
      "Nohudu görünce çatalı hiç düşünmeden bıraktım. Tek tek peşinden koşacak vaktim yok.",
      "Nohut tabağını masaya bırakırken en ufak sarsıntıda kaçacaklarmış gibi iki elimle korudum.",
    ],
  },
  {
    id: "barbunya", kind: "dish", requires: [{ food: "barbunya" }],
    variants: [
      "Defterime barbunya yazdığımı gören arkadaşım “Akşam pazar mı var?” diye sordu.",
      "Barbunya kelimesi aklıma nedense önce denizi getirdi. Sonra tencereye geri döndüm.",
    ],
  },
  {
    id: "peas", kind: "dish", requires: [{ food: "peas", role: "vegetarian" }],
    variants: [
      "Bezelyeleri yemeye başlamadan gözümle saymaya kalktım. On beşten sonra ipin ucu kaçtı.",
      "Tabaktaki son bezelyeyi kaşığıma alabilmek için üç tur döndüm. Az kalsın galip gelecekti.",
    ],
  },
  {
    id: "turlu", kind: "dish", requires: [{ food: "turlu", role: "vegetarian" }],
    variants: [
      "Tabakta türlü olunca küçük bir keşif turu başlıyor. Her kaşıkta ne çıkacağı meçhul.",
      "Türlünün içindeki sebzeleri sırayla tanımaya çalıştım. Üçüncüden sonra saymayı bıraktım.",
    ],
  },
  {
    id: "spinach", kind: "dish", requires: [{ food: "spinach", role: "vegetarian" }],
    variants: [
      "Ispanak yazısını okuyunca aklıma yıkama faslı geldi. Hazırlaması yemesinden uzun işlere sabrım yetmez.",
      "Ispanak için kaşığı da çatalı da tepsiye koydum. Hangisi işe yararsa öbürü dinlenir.",
    ],
  },
  {
    id: "rice", kind: "dish", requires: [{ food: "rice", role: "accompaniment" }],
    variants: [
      "Pirinç pilavı tabakta olunca tek bir taneyi bile geride bırakmamak garip bir görev gibi geliyor.",
      "Pirinç pilavını okur okumaz tabağın bir köşesini şimdiden onun için boş bıraktım.",
    ],
  },
  {
    id: "almond-rice", kind: "dish", requires: [{ food: "almondRice", role: "accompaniment" }],
    variants: [
      "Pilav satırını hızlıca geçiyordum. Başındaki “bademli” kelimesini fark edince frene bastım.",
      "Bademli pilav yerken kaşığa denk gelen bademi sona ayırdım ama tabakta nerede olduğunu unuttum.",
      "Bademli pirinç pilavının tarifini not alayım dedim. Bademin ne zaman atıldığını iki kez sordum.",
    ],
  },
  {
    id: "bulgur", kind: "dish", requires: [{ food: "bulgur", role: "accompaniment" }],
    variants: [
      "Bulgur pilavı tepside yerini alınca öğle arası biraz daha ciddi bir havaya büründü.",
      "Bulgur pilavının tarifini sordum. “Göz kararı su” dediler. Benim göz kararım pek güvenilir değil.",
    ],
  },
  {
    id: "spaghetti", kind: "dish", requires: [{ food: "spaghetti", role: "accompaniment" }],
    variants: [
      "Spagetti yazısını görünce çatalı elimde bir tur çevirdim. Bileğim şimdiden antrenmanlı.",
      "Spagetti için peçeteyi yakama sıkıştırdım ama personel kartım altında kalınca ikisini yer değiştirdim.",
      "Spagettiyi çatala nasıl doladığımı havada gösterirken karşımdaki şaşkın şaşkın patilerime baktı.",
    ],
  },
  {
    id: "pasta", kind: "dish", requires: [{ food: "pasta", role: "accompaniment" }],
    variants: [
      "Makarnanın hangi çeşidi olduğunu görmek için yemekhane camından içeri bir göz attım.",
      "Arkadaşım “Makarnayı kim yapıyor?” diye sordu. Mutfağa doğru bakarken ben de başımı uzattım.",
    ],
  },
  {
    id: "ic-pilav", kind: "dish", requires: [{ food: "icPilav", role: "accompaniment" }],
    variants: [
      "İç pilavın içindekileri saymaya başladılar ama sıra bana gelene kadar liste tamamlanmadı.",
      "Adı “iç pilav” olunca dış pilavı da var mıdır diye düşünüp kendi kendime güldüm.",
    ],
  },
  {
    id: "manti-extra", kind: "dish", requires: [{ food: "manti", role: "extras" }],
    variants: [
      "Sayfanın en altına kadar inmeseydim mantının diğer seçeneklerde beklediğini fark etmeyecektim.",
      "Mantıyı ana yemeklerde ararken gözüm yoruldu. Meğer diğer seçenekler köşesinde sessizce duruyormuş.",
      "Diğer seçenekler bölümünü hızlıca geçecekken “mantı” kelimesine çarpıp geri döndüm.",
    ],
  },
  {
    id: "adana-borek", kind: "dish", requires: [{ food: "adanaBorek", role: "accompaniment" }],
    variants: [
      "Ana yemeğin yanını okurken Adana böreği çıktı karşıma. Bir an yan yemek mi ana yemek mi şaşırdım.",
      "Adana böreği yan seçenek olarak yazılınca ana yemeğin işi bugün biraz zorlaştı.",
      "Adana böreğini görünce haritada güneye indim. Öğle arası masa başı kısa bir seyahat.",
    ],
  },
  {
    id: "sarma", kind: "dish", requires: [{ food: "sarma", role: "extras" }],
    variants: [
      "Yaprak sarmayı nasıl sardıklarını tarif ettiler. Hayalimde bile ilk yaprağı yamuk kapattım.",
      "Yaprak sarmayı küçük tabağa yerleştirirken açısını üç kez düzelttim. Sonunda gözüme düzgün göründü.",
    ],
  },
  {
    id: "artichoke", kind: "dish", requires: [{ food: "artichoke", role: "extras" }],
    variants: [
      "Enginarın aslında bir çiçek tomurcuğu olduğunu öğrendiğimden beri tabağa ayrı bir gözle bakıyorum.",
      "Diğer seçeneklerde enginarı görünce küçük bir tabak aldım. Masada sessiz ve düzenli bir köşe oldu.",
    ],
  },
  {
    id: "mercimek-soup", kind: "dish", requires: [{ food: "mercimekSoup", role: "soup" }],
    variants: [
      "Mercimek çorbası için kaşığı elime alıp menüyü okumaya devam ettim. Öbür elim pek serbest değil.",
      "Mercimek çorbasını tepsiye koyarken elimdeki peçete kâsenin kenarına takıldı. Son anda kurtardım.",
    ],
  },
  {
    id: "tomato-soup", kind: "dish", requires: [{ food: "tomatoSoup", role: "soup" }],
    variants: [
      "Domates çorbası kâsesini taşırken tepsiyi bir milim bile eğmemek için nefesimi tuttum.",
      "Sırada domates çorbasını isterken kaşıkları karıştırdım. Az kalsın büyük kepçeye el atıyordum.",
    ],
  },
  {
    id: "tarhana", kind: "dish", requires: [{ food: "tarhana", role: "soup" }],
    variants: [
      "Tarhana çorbasını okuyunca evdeki kurutma hikâyeleri geldi aklıma. Kaşığı da yanıma aldım.",
      "Tarhana varmış. Kâseyi bir patimle tutarken öbür patimle hâlâ alt satırlara bakıyorum.",
    ],
  },
  {
    id: "ezogelin", kind: "dish", requires: [{ food: "ezogelin", role: "soup" }],
    variants: [
      "Ezogelin çorbasını söylerken son heceyi yutacak gibi oldum. Neyse ki görevli anladı.",
      "Sırada “ezogelin” diyeceğim sırada yanımdaki benden önce söyledi. Ben de başımla onayladım.",
    ],
  },
  {
    id: "yayla", kind: "dish", requires: [{ food: "yayla", role: "soup" }],
    variants: [
      "Yayla çorbasını okuyunca aklıma bir an dağ tepe geldi. Oysa yemekhanenin üçüncü sırasındayım.",
      "Yayla çorbasını taşırken kaşık kâseye vurdukça ritim tutmuş gibi olduk. Mecburen yavaşladım.",
    ],
  },
  {
    id: "chicken-soup", kind: "dish", requires: [{ food: "chickenSoup", role: "soup" }],
    variants: [
      "Tavuk çorbası kâsesine eğilirken personel kartım neredeyse içine giriyordu. Elimle tuttum.",
      "Tavuklu çorbayı görünce arkadaşım da “Ben de alayım” dedi. İki kâse yan yana yürüdük.",
    ],
  },
  {
    id: "sehriye-soup", kind: "dish", requires: [{ food: "sehriyeSoup", role: "soup" }],
    variants: [
      "Şehriye çorbasını karıştırdım ama tam kaşığa alacağım şehriye son anda dönüp dibe kaçtı.",
      "Kaşıktaki tek bir şehriyeye odaklanınca çorbayı içmeyi unutmuşum. Kendime durduk yere iş çıkardım.",
    ],
  },
  {
    id: "cold-soup", kind: "dish", requires: [{ food: "coldSoup", role: "soup" }],
    variants: [
      "Soğuk çorba geldiğinde alışkanlıktan tam üfleyecektim. Son anda durup etrafa baktım.",
      "“Çorba soğuk mu?” diye sorunca menüdeki “Soğuk Çorba” yazısını gösterdiler. Haklılarmış.",
    ],
  },
  {
    id: "fruit", kind: "dish", requires: [{ food: "fruit", role: "dessert" }],
    variants: [
      "Listede kısaca “Meyve” yazıyor ama yemekhaneye gidene kadar tahmin yürütmeye hiç niyetim yok.",
      "Meyve adını görünce tabağın kenarında küçük bir yer açtım. Mevsimden ne çıkarsa bahtıma.",
      "Arkadaşım “Bugün meyve ne acaba?” dedi. İkimiz de tahmin yerine gidip bakmaya karar verdik.",
    ],
  },
  {
    id: "drink", kind: "dish", requires: [{ food: "drink", role: "dessert" }],
    variants: [
      "“İçecek” kelimesini okuyunca bardağa mı kâseye mi uzanacağımı tezgâha kadar çözemedim.",
      "Yan yana dizili “İçecek” harflerine baktım. İçeriği kapıda öğreneceğimiz belli.",
    ],
  },
  {
    id: "ice-cream", kind: "dish", requires: [{ food: "iceCream", role: "dessert" }],
    variants: [
      "Tatlı satırında dondurma yazıyordu. Ana yemeği okurken bile gözümün ucuyla orayı yokladım.",
      "Dondurma var diye yemekten önce minik kaşığı kaptım. Masada şimdiden bekçilik yapıyor.",
      "Tatlıda dondurma olduğunu öğrenince elimdeki kalemi bırakıp alt satırı bir kez daha okudum.",
    ],
  },
  {
    id: "kazandibi", kind: "dish", requires: [{ food: "kazandibi", role: "dessert" }],
    variants: [
      "Kazandibi yazısını görünce menüyü elimde biraz daha tutup tabaktaki sırasını kafamda kurdum.",
      "Adı “kazandibi” olan tatlının tabağın üstünde durması bana küçük bir çelişki gibi geliyor.",
    ],
  },
  {
    id: "sutlac", kind: "dish", requires: [{ food: "sutlac", role: "dessert" }],
    variants: [
      "Sütlaç kelimesini içimden heceledim. Nedense insana telaşını unutturan sakin bir havası var.",
      "Sütlacı tepsinin en sakin köşesine yerleştirdim. Yol boyu kıpırdamadan masaya kadar geldi.",
    ],
  },
  {
    id: "magnolia", kind: "dish", requires: [{ food: "magnolia", role: "dessert" }],
    variants: [
      "Magnolya kelimesini içimden iki kez tekrarladım. Tatlıların arasında en çiçekli isim bu olsa gerek.",
      "Tatlıda magnolya yazdığını görünce ana yemek bölümünü tek gözle okuyup geçtim.",
    ],
  },
  {
    id: "profiterol", kind: "dish", requires: [{ food: "profiterol", role: "dessert" }],
    variants: [
      "Profiterol kelimesini tek nefeste ve takılmadan söyledim. Bugün diksiyonum yerinde.",
      "Profiterol için iki küçük kaşık aldım. Birini elimde unutup öbürünü arkadaşımın peçetesine bıraktım.",
    ],
  },
  {
    id: "sekerpare", kind: "dish", requires: [{ food: "sekerpare", role: "dessert" }],
    variants: [
      "Tam menüyü kapatacakken en alttaki şekerpareyi yakaladım. İyi ki son satırı atlamamışım.",
      "Şekerpare adını duyunca yan masadan “Nerede?” sesi geldi. Kâğıdı sessizce o tarafa çevirdim.",
      "Adı “şekerpare” olunca sanki resmî bir unvan taşıyor. Masada da pek ağırbaşlı.",
    ],
  },
  {
    id: "kemalpasa", kind: "dish", requires: [{ food: "kemalpasa", role: "dessert" }],
    variants: [
      "“Bugün Kemalpaşa var” deyince yanımdaki ilçe mi tatlı mı diye sordu. Tatlı kısmını işaret ettim.",
      "Kemalpaşa’yı kaşığa alırken tabakta usulca döndü. Ben de tabağı çevirip ona uydum.",
    ],
  },
  {
    id: "sutlu-nuriye", kind: "dish", requires: [{ food: "sutluNuriye", role: "dessert" }],
    variants: [
      "Defterime “Sütlü Nuriye” yazınca gören biri tanıdık birinin adını not ettim sandı.",
      "Sütlü Nuriye adını içimden okuyordum. Neredeyse yüksek sesle “Nuriye Hanım?” diyecektim.",
    ],
  },
  {
    id: "chicken", kind: "dish", requires: [{ food: "chicken", role: "main" }],
    variants: [
      "Bugün ana yemekte tavuk var diye masadaki yerimi erkenden seçtim. Gidip gelmesi kolay olsun.",
      "Tavuk yemeğini seçince yanına çatal bıçak aldım ama hangisiyle başlayacağıma masada karar verdim.",
    ],
  },
  {
    id: "kebab", kind: "dish", requires: [{ food: "kebab", role: "main" }],
    variants: [
      "Kebap yazan satıra gelince duraksadım. Menüde bu kelime geçince insan ister istemez ciddileşiyor.",
      "Kebap için boş tabakları sıraya dizerken kendimi bir an resmî bir davetin görevlisi sandım.",
    ],
  },
  {
    id: "saute", kind: "dish", requires: [{ food: "saute", role: "main" }],
    variants: [
      "Et yemeği yazan satırda durup bir an “Sade ve net” dedim. Sonra tepsiyi alıp sıraya geçtim.",
      "“Sote mi kavurma mı?” diye incelediğim et yemeğinin adı ne olursa olsun yönüm çoktan belliydi.",
    ],
  },
  {
    id: "roast", kind: "dish", requires: [{ food: "roast", role: "main" }],
    variants: [
      "Rosto kelimesi kulağa pek düzenli çalındı. Ben de masaya otururken peçetemi düzgün katladım.",
      "Dana rosto tabağını masaya koyunca karşısına oturup iki saniye baktım. Fazla muntazam duruyordu.",
    ],
  },
  {
    id: "tantuni", kind: "dish", requires: [{ food: "tantuni", role: "main" }],
    variants: [
      "Tantuni için tepsiye fazladan bir peçete bıraktım. Tedbirli davranmakta fayda var.",
      "Tantuni kelimesini sesli heceledim. Kulağa mutfakta hızlı hızlı iş çıkaran bir ritim gibi çalındı.",
    ],
  },
  {
    id: "tandir", kind: "dish", requires: [{ food: "tandir", role: "main" }],
    variants: [
      "Kuzu tandır yazısını görünce yemek sırasındaki adımlarım farkında olmadan biraz hızlandı.",
      "Arkadaşım da parmağını kuzu tandır satırına koyunca bugün ikimizin de kararı iki saniyede çıktı.",
    ],
  },
  {
    id: "nuar", kind: "dish", requires: [{ food: "nuar", role: "main" }],
    variants: [
      "“Dana nuar” derken dilimin dönüp dönmediğini içimden iki kez test edip sıraya öyle girdim.",
      "Nuar kelimesinin nereden geldiğini merak edince yemek beklerken aklımda küçük bir sözlük açtım.",
    ],
  },
  {
    id: "begendi", kind: "dish", requires: [{ food: "begendi", role: "main" }],
    variants: [
      "Hünkâr beğendiyi okurken istemsizce sırtımı dikleştirdim. Adı bile masada ayrı bir ciddiyet kuruyor.",
      "“Hünkâr beğendiyse bana da uyar” diye düşünüp menünün geri kalanını okumayı kısa kestim.",
      "Hünkâr beğendi adını söylerken sanki birine iltifatta bulunuyormuşum gibi bir hisse kapıldım.",
    ],
  },
  {
    id: "tirit", kind: "dish", requires: [{ food: "tirit", role: "main" }],
    variants: [
      "“Tirit” kısacık bir kelime ama adı geçince masada hemen iki ayrı tarif anlatılıyor.",
      "“Tirit” yazısına iki saniye baktım. Az harfle çok şey anlatan nadir yemeklerden biri.",
      "Tirit kelimesi kulağa eski bir masal karakteri gibi geliyor. Tabağı alınca tanışacağız.",
    ],
  },
] as const satisfies readonly MealScenario[];
