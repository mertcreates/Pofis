import type { MealScenario } from "./types";

export const pairScenarios = [
  {
    id: "beans-fresh-beans", kind: "pair",
    requires: [{ food: "beans" }, { food: "freshBeans" }],
    variants: [
      "Kuru fasulyeyle taze fasulye aynı gün çıkınca menüde resmen bir aile buluşması olmuş.",
      "Satırın birinde kuru fasulye, az altında taze fasulye görünce iki kez bakma ihtiyacı duydum.",
      "Hangisi diye soranlara kuru fasulye de var taze fasulye de diyerek iki satırı birden gösterdim.",
    ],
  },
  {
    id: "bafra-adana", kind: "pair",
    requires: [{ food: "bafra", role: "main" }, { food: "adanaBorek", role: "accompaniment" }],
    variants: [
      "Tam Bafra pidesini seçmiştim ki yanındaki Adana böreği de gözüme ilişti, tabakta iki şehir yan yana geldi.",
      "Bafra pidesiyle Adana böreğini aynı listede görünce yemek değil yol tarifi okuyor gibi oldum.",
      "Arkadaşım Adana böreğini işaret etti, ben de Bafra pidesini gösterince menünün yarısını paylaşmış olduk.",
    ],
  },
  {
    id: "beans-rice", kind: "pair",
    requires: [{ food: "beans" }, { food: "rice", role: "accompaniment" }],
    variants: [
      "Kuru fasulyeyle pirinç pilavını ayrı satırlara yazmışlar ama kimse ayrılacaklarına inanmaz.",
      "Kuru fasulyeyi okuduğum an gözüm pirinç pilavını aramaya koyuldu.",
      "Tabağın iki ucuna koyduğum kuru fasulyeyle pirinç pilavı daha masaya varmadan ortada buluştu.",
    ],
  },
  {
    id: "beans-pickles", kind: "pair",
    requires: [{ food: "beans" }, { food: "pickles", role: "extras" }],
    variants: [
      "Kuru fasulyenin yanına turşu da alınca çatalı bir kâseye, kaşığı öbür tabağa yetiştirmeye çalıştım.",
      "Turşuyu kuru fasulyenin karşısına koyup aradaki boşluğa kaşığı park ettim.",
      "Listenin sonunda turşuyu görünce kuru fasulyenin tabağında ona şimdiden küçük bir köşe ayırdım.",
    ],
  },
  {
    id: "beans-cacik", kind: "pair",
    requires: [{ food: "beans" }, { food: "cacik", role: "extras" }],
    variants: [
      "Aynı tepsiye kuru fasulyeyle cacık koyunca iki ayrı kaşık mı alsam diye bir an durdum.",
      "Cacık kâsesine yer kalsın diye kuru fasulye tabağını çevirdim, dik durunca ikisi de sığdı.",
      "Elimde kuru fasulyeyle cacığı dengede taşırken arkadaşım kapıyı tutup ikisini de sağ salim geçirdi.",
    ],
  },
  {
    id: "chickpeas-rice", kind: "pair",
    requires: [{ food: "chickpeas" }, { food: "rice", role: "accompaniment" }],
    variants: [
      "Nohutla pirinç pilavını tabağın iki ayrı kıyısına kurdum ama yürürken ortadaki çizgi silindi.",
      "İkisi de yuvarlak ve ufak olunca kaşığım nohutla pirinç pilavı arasında epey gidip geldi.",
      "Nohudun hemen altında pirinç pilavı yazıyorsa ilk lokmada ikisi de aynı kaşığa denk gelir.",
    ],
  },
  {
    id: "chickpeas-cacik", kind: "pair",
    requires: [{ food: "chickpeas" }, { food: "cacik", role: "extras" }],
    variants: [
      "Nohudu alıp yürürken cacığı gördüm, tek boş patim kâseye uzanınca tepsi az kalsın eğiliyordu.",
      "Nohut tabağının yanına bir de cacık kâsesi eklenince masada kendime yarım sandalye daha yer aradım.",
    ],
  },
  {
    id: "lahmacun-lemon", kind: "pair",
    requires: [{ food: "lahmacun", role: "main" }, { food: "lemon" }],
    variants: [
      "Lahmacunu okuduğum saniye gözüm limonu aramaya başladı, neyse ki alt sıralardaymış.",
      "Ayrı köşelere yazılmışlar ama lahmacunla limon benim gözümde zaten yan yana duruyor.",
      "Limonu lahmacunun yanına koyunca küçük tabağın bir ciddiyeti oldu.",
    ],
  },
  {
    id: "lahmacun-mercimek", kind: "pair",
    requires: [{ food: "lahmacun", role: "main" }, { food: "mercimekSoup", role: "soup" }],
    variants: [
      "Mercimek çorbası için kaşık, lahmacun için de iki kat peçete aldım.",
      "Mercimek çorbasını duyunca kıpırdamayan arkadaşım lahmacun adını işitir işitmez yanıma oturdu.",
      "Listeyi tersten okuyup lahmacunu seçmişim, başa dönünce mercimek çorbasının sırasını düzelttim.",
    ],
  },
  {
    id: "courgette-twice", kind: "pair",
    requires: [{ food: "courgette", role: "vegetarian" }, { food: "courgetteFry", role: "extras" }],
    variants: [
      "Kabak yemeği yukarıda, yoğurtlu kabak kızartması aşağıda durunca aynı sebzeye iki kez selam verdim.",
      "“Kabak alacağım” deyince “Hangisi?” diye sordular, yoğurtlu kabak kızartmasıyla ötekini parmakla ayırdım.",
      "Kabak yemeğini seçmişken yoğurtlu kabak kızartmasını da görünce ikisini karıştırmadan söylemek epey sürdü.",
    ],
  },
  {
    id: "lahmacun-haydari", kind: "pair",
    requires: [{ food: "lahmacun", role: "main" }, { food: "haydari", role: "extras" }],
    variants: [
      "Lahmacunun yanına haydari de ekleyince küçücük kâseye tepside özel bir köşe uydurdum.",
      "Tam kalkacakken alttaki haydariyi fark ettim, lahmacunun yanına son anda eklendi.",
    ],
  },
  {
    id: "lahmacun-ezme", kind: "pair",
    requires: [{ food: "lahmacun", role: "main" }, { food: "ezme", role: "extras" }],
    variants: [
      "Lahmacunun yanına ne gider diye bakınırken ezme göz kırptı, aramayı bıraktım.",
      "Ezme listenin en altında, lahmacun en üstünde kalmış ama tepside yan yana geldiler.",
      "Lahmacunu katlamaya hazırlanırken ezmenin kâsesi aklıma geldi, az kalsın unutuyordum.",
    ],
  },
  {
    id: "lahmacun-ice-cream", kind: "pair",
    requires: [{ food: "lahmacun", role: "main" }, { food: "iceCream", role: "dessert" }],
    variants: [
      "Lahmacunla dondurmayı aynı günde görünce büyük tabağı beklerken minik kaşığı şimdiden ayırdım.",
      "Bir gözüm lahmacunda kaldı, öteki dondurmada ama ikisinin aynı anda gelmesi şart değil.",
      "Lahmacun sırasındayken dondurmayı da sorunca güldüler, ben yine de yerini öğrendim.",
    ],
  },
  {
    id: "lahmacun-sekerpare", kind: "pair",
    requires: [{ food: "lahmacun", role: "main" }, { food: "sekerpare", role: "dessert" }],
    variants: [
      "Lahmacunu sesli okudum, şekerpareyi içimde tuttum ama arkadaşım tatlıyı sorunca gizli planım bozuldu.",
      "Şekerpareyi gördüğüm an başa dönüp lahmacunu bir daha okudum, sofra birden şenlendi.",
      "Daha lahmacun tepsiye gelmeden masadakilerle şekerpare konuşmaya başladık.",
    ],
  },
  {
    id: "lahmacun-imam-bayildi", kind: "pair",
    requires: [{ food: "lahmacun", role: "main" }, { food: "imamBayildi", role: "vegetarian" }],
    variants: [
      "Lahmacunda karar kılmıştım, imam bayıldıyı görünce duraksadım.",
      "İmam bayıldı mı lahmacun mu diye dalmışım, arkamdaki öksürünce bir adım çekildim.",
      "Lahmacunla imam bayıldı arasında kalıp yanımdakine danıştım, o da aynı soruyu bana sordu.",
    ],
  },
  {
    id: "bafra-tomato", kind: "pair",
    requires: [{ food: "bafra", role: "main" }, { food: "tomatoSoup", role: "soup" }],
    variants: [
      "Aklımda Bafra pidesi vardı, domates çorbasını görünce önce kâseyi alıp pideyi beklettim.",
      "Domates çorbasından Bafra pidesine kadar okuyunca karnımın sabrı benden önce tükendi.",
      "Masaya domates çorbasıyla oturdum, Bafra pidesine tabağın yarısını boş bıraktım.",
    ],
  },
  {
    id: "bafra-cacik", kind: "pair",
    requires: [{ food: "bafra", role: "main" }, { food: "cacik", role: "extras" }],
    variants: [
      "Bir patimde Bafra pidesi, ötekinde cacık kâsesi olunca kaşığı tutacak üçüncü bir pati gerekti.",
      "Peçetem masadan süzülünce elimdeki Bafra pidesiyle cacığı bırakıp önce onu yakaladım.",
      "Bafra pidesini soluma, cacığı sağıma koydum, ikisinin ortasına kuruldum.",
    ],
  },
  {
    id: "bafra-kisir", kind: "pair",
    requires: [{ food: "bafra", role: "main" }, { food: "kisir", role: "extras" }],
    variants: [
      "Bafra pidesinin yanına kısır da alınca tabağı nereden tutacağımı hesaplamak epey sürdü.",
      "Kısırı görünce Bafra pidesinin yanındaki boşluğu ona göre ayarladım.",
    ],
  },
  {
    id: "corn-twice", kind: "pair",
    requires: [{ food: "cornRice", role: "accompaniment" }, { food: "cornSalad", role: "extras" }],
    variants: [
      "Mısırlı pirinç pilavıyla mısır salatası aynı gün çıkınca taneler listenin iki yanına serpilmiş.",
      "Mısırlı pirinç pilavının altında mısır salatasını görünce arada başka mısır var mı diye taradım.",
      "Mısır bugün hem mısırlı pirinç pilavında hem mısır salatasında iki ayrı görev almış.",
    ],
  },
  {
    id: "tandir-ic-pilav", kind: "pair",
    requires: [{ food: "tandir", role: "main" }, { food: "icPilav", role: "accompaniment" }],
    variants: [
      "Kuzu tandırla iç pilavı yan yana görünce daha tepsiye uzanmadan yerleri belli oldu.",
      "Kuzu tandırın yanına iç pilav da gelince masadakilere ikisinin birden nasıl yetiştiğini sordum.",
    ],
  },
  {
    id: "nuar-ic-pilav", kind: "pair",
    requires: [{ food: "nuar", role: "main" }, { food: "icPilav", role: "accompaniment" }],
    variants: [
      "Dana nuarı heceleyerek okurken iç pilava gelince birden bildik bir sokağa girmiş gibi rahatladım.",
      "İç pilavı hemen tanıdım ama dana nuara gelince arkadaşım da listeye yakından eğildi.",
    ],
  },
  {
    id: "bulgur-yogurt", kind: "pair",
    requires: [{ food: "bulgur", role: "accompaniment" }, { food: "yogurt", role: "extras" }],
    variants: [
      "Bulgur pilavının üstüne yoğurt ekleyip karıştırınca pilav kayboldu sandım, neyse ki alttan geri çıktı.",
      "Yoğurdu bulgur pilavının üstüne mi yanına mı koysam derken kaşık çoktan kararını vermiş.",
      "Kaşıktaki yoğurt bulgur pilavının üstüne düşmeyince kâseyi sallamadan sabırla bekledim.",
    ],
  },
  {
    id: "pasta-yogurt", kind: "pair",
    requires: [{ food: "pasta", role: "accompaniment" }, { food: "yogurt", role: "extras" }],
    variants: [
      "Makarnayla yoğurdu yakalayınca çatalın yanına bir de kaşık almak şart oldu.",
      "Yoğurdu makarnanın üstüne mi kenarına mı koysam diye daha tepsiyi almadan plan yaptım.",
      "Tabaktaki makarnaya yoğurt eklerken herkes kaşığını uzatınca kâseyi ortaya bırakıverdim.",
    ],
  },
  {
    id: "kisir-cacik", kind: "pair",
    requires: [{ food: "kisir", role: "extras" }, { food: "cacik", role: "extras" }],
    variants: [
      "Kısırla cacık yan yana durunca tepsinin başında beklediğimden uzun oyalandım.",
      "Alt satırlara şöyle bir bakacaktım, kısırla cacık peş peşe çıkınca tepsiye bir tabak daha eklendi.",
    ],
  },
  {
    id: "cacik-pickles", kind: "pair",
    requires: [{ food: "cacik", role: "extras" }, { food: "pickles", role: "extras" }],
    variants: [
      "Cacıkla turşuyu tepsiye koydum, gözüm cacığı kollarken turşu da kâsesinde sallanıyormuş.",
      "Ben cacığı seçerken arkadaşım turşuyu istedi, ortaya koyunca ikimizin de eli yetişti.",
      "Cacıkla turşuya yer ararken yanımdaki tepsisini biraz kaydırıp ikisine de kapı açtı.",
    ],
  },
  {
    id: "tomato-haydari", kind: "pair",
    requires: [{ food: "tomatoSoup", role: "soup" }, { food: "haydari", role: "extras" }],
    variants: [
      "Kâseler yan yana sığmayınca domates çorbasıyla haydariyi tepsiye çapraz dizdim.",
      "Domates çorbası için kâseyi almıştım, haydariyi görünce yanına küçük bir tabak daha ekledim.",
      "Domates çorbasının boş kâsesini kaldırınca haydari tabağına da, dirseğime de yer açıldı.",
    ],
  },
  {
    id: "tomato-magnolia", kind: "pair",
    requires: [{ food: "tomatoSoup", role: "soup" }, { food: "magnolia", role: "dessert" }],
    variants: [
      "Tam sayfayı kapatacaktım ki domates çorbasının altındaki magnolya küçük kaşığı bekletti.",
      "Ben domates çorbasına bakarken arkadaşım magnolyayı bulmuş, adını duyunca alt satıra atladım.",
      "Baştaki domates çorbasından alttaki magnolyaya kadar sırayı bozmadan ilerleyeceğim.",
    ],
  },
  {
    id: "mercimek-kasik-salad", kind: "pair",
    requires: [{ food: "mercimekSoup", role: "soup" }, { food: "kasikSalad", role: "extras" }],
    variants: [
      "Mercimek çorbası için kaşık aldıktan hemen sonra kaşık salatasını görmek küçük bir tesadüf oldu.",
      "Kaşık salatasının adındaki hikâyeyi dinlerken elimdeki kaşıkla mercimek çorbasını karıştırıp durmuşum.",
      "Elimdeki kaşığa bakıp “Bunu mercimek çorbası için almıştım ama kaşık salatasına da yetişir” dedim.",
    ],
  },
  {
    id: "fresh-beans-yayla", kind: "pair",
    requires: [{ food: "freshBeans", role: "vegetarian" }, { food: "yayla", role: "soup" }],
    variants: [
      "Taze fasulyenin üstüne yayla çorbasını da okuyunca tepsiyi doldurma işini iki kişi paylaştık.",
      "Taze fasulyeye karar vermiştim, yayla çorbası çıkınca çataldan önce kaşığı aldım.",
    ],
  },
  {
    id: "barbunya-almond-rice", kind: "pair",
    requires: [{ food: "barbunya", role: "vegetarian" }, { food: "almondRice", role: "accompaniment" }],
    variants: [
      "Barbunya tabağına bademli pirinç pilavı komşu olunca bademler karışmasın diye araya sınır çektim.",
      "Bademli pirinç pilavından tek bir badem barbunyaya kaçmış, kaşıkla geri yerine taşıdım.",
    ],
  },
  {
    id: "artichoke-cacik", kind: "pair",
    requires: [{ food: "artichoke", role: "extras" }, { food: "cacik", role: "extras" }],
    variants: [
      "Cacığı geçerken enginarı gördüm, parmağım satıra geri yürüdü.",
      "Enginarı ben aldım, cacığı arkadaşım getirdi, masanın ortasında küçük bir paylaşım kuruldu.",
    ],
  },
  {
    id: "carrot-twice", kind: "pair",
    requires: [{ food: "carrotTarator", role: "extras" }, { food: "carrotSalad", role: "salad" }],
    variants: [
      "Havuç hem havuç salatasında hem havuç taratorda çıkınca aynı ada iki ayrı yerde rastladım.",
      "“Havuç alabilir miyim?” deyince “Salata mı, tarator mu?” diye sordular, ikisine birden başımı salladım.",
      "Havuç salatasıyla havuç tarator aynı günde çıkınca havuç mesaiyi ikiye bölmüş.",
    ],
  },
  {
    id: "tomato-twice", kind: "pair",
    requires: [{ food: "tomatoSoup", role: "soup" }, { food: "tomatoSogus", role: "salad" }],
    variants: [
      "Domates çorbasıyla domates salatalık söğüş aynı güne denk gelince domates iki tabakta boy göstermiş.",
      "“Domates hangisi?” sorusuna önce domates çorbasını, ardından domates salatalık söğüşü işaret ettim.",
      "Kâsede domates çorbası, tabakta domates salatalık söğüş olunca aynı isim iki kılıkta masaya geldi.",
    ],
  },
  {
    id: "vermicelli-twice", kind: "pair",
    requires: [{ food: "sehriyeSoup", role: "soup" }, { food: "vermicelliRice", role: "accompaniment" }],
    variants: [
      "Şehriye çorbasını geçip şehriyeli pirinç pilavını görünce doğru satırı mı okuyorum diye başa döndüm.",
      "Şehriye çorbasıyla şehriyeli pirinç pilavı aynı gün buluşunca kaşığı nereye uzatsam aynı ada denk geldim.",
      "Başta şehriye çorbası, ortada şehriyeli pirinç pilavı derken aynı sözcükle iki kez selamlaştım.",
    ],
  },
  {
    id: "tarhana-pasta", kind: "pair",
    requires: [{ food: "tarhana", role: "soup" }, { food: "pasta", role: "accompaniment" }],
    variants: [
      "Tarhana çorbasıyla makarna aynı güne düşünce kaşıkla çatalı şimdiden sıraya dizdim.",
      "Ben tarhana çorbasını seçince arkadaşım makarnayı sordu, listeyi ortaya koyup kaldığımız yerden okuduk.",
      "Kaşığım tarhana çorbası, çatalım makarna için beklerken ikisi de tepside sırasını şaşmadı.",
    ],
  },
  {
    id: "cabbages", kind: "pair",
    requires: [{ food: "brussels", role: "extras" }, { food: "redCabbage" }],
    variants: [
      "Brüksel lahanasıyla kırmızı lahana aynı gün çıkınca soyadları aynı diye ikisini yan yana not aldım.",
      "“Lahana alacağım” dediğim an kırmızı lahanayla Brüksel lahanası arasında seçim yapmam gerekti.",
      "Kırmızı lahananın yanındaki Brüksel lahanasının ne kadar ufak olduğunu tabağına gidip kendim gördüm.",
    ],
  },
  {
    id: "chickpeas-pickles", kind: "pair",
    requires: [{ food: "chickpeas" }, { food: "pickles", role: "extras" }],
    variants: [
      "Tepsi azıcık eğilince nohutlar turşunun kenarına doğru göç etti.",
      "Nohutla turşuyu aynı tabağa sığdırınca çatalım ikisi arasında kısa turlar attı.",
    ],
  },
  {
    id: "rice-sutlac", kind: "pair",
    requires: [{ food: "rice", role: "accompaniment" }, { food: "sutlac", role: "dessert" }],
    variants: [
      "Pirinç pilavını bitirip sütlaca geçeceğim diye kaşığımı elime bir aldım, daha bırakmamışım.",
      "Pirinç pilavıyla sütlacı aynı tepsiye koyunca önce hangisinin kaşığını tutacağımı karıştırdım.",
    ],
  },
] as const satisfies readonly MealScenario[];
