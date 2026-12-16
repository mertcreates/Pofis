# Yemek menüsü

Ana ekrandaki **Yemek menüsü** yalnız açık oturumda görünür ve yalnızca İstanbul takvimine göre bugünün menüsünü sunar. Menü TRT İstanbul `get_meal.php` kaynağından bugünün tarihiyle alınır. [Sunucu adaptörü](../../src/server/meals.ts) (`getMealForDate`) bugünün tarihini ve yanıt dizisini doğrular, aynı gün için eşzamanlı istekleri birleştirir ve başarılı yanıtı (boş gün dâhil) bir saat süreç belleğinde tutar. İstanbul gece yarısı geçtiğinde önceki günün önbelleği düşer. Kaynak HTTP hatası, ağ hatası veya TRT’nin döndürdüğü JSON hata nesnesi önbelleğe alınmaz ve `MealSourceError` fırlatır. Yeniden başlatmada süreç belleği sıfırlanır.

[Yemek ve takvim yardımcıları](../../src/lib/meals/dates.ts) İstanbul tarihini, gün/ay kaydırmayı ve ortak takvim ızgarasını sağlar; gün ve saat dilimi ortak [takvim sahibinden](calendar.md) gelir. [Modal](../../src/components/meals/menu-modal.tsx) başlıkta **Yemek menüsü**, alt başlıkta bugünün Türkçe tarihini gösterir; ayrıca tarih seçici veya haftalık görünüm anahtarı taşımaz.

[Ayrıştırıcı](../../src/lib/meals/presentation.ts), gözlenen altı satırlı kayıtta ana yemek seçeneklerini, `VJT.` işaretli vejetaryen yemeği, ortak pilavı/yan yemeği ve alt seçenekleri ayırır; ilk satırdaki çorbayı (`Süzme Mercimek`, `Şehriyeli Tavuk Suyu` gibi `Çorba` sözcüğü eksiltilen adlar dâhil) ve salata barındaki yeşillikleri (`Göbek`, `K.Lahana`) tanır. Ayrıştırılmış yemek adları gösterimde Türkçe büyük/küçük harf kurallarıyla sözcük başları büyük olacak şekilde düzenlenir; noktayla biten kaynak kısaltmaları korunur ve `ZYT.` mevcut kuralıyla açılır. Kaynak kayıtları korunur; eksik harf veya yazım hatası tahminle tamamlanmaz. İşaretler veya sıra güven vermediğinde tüm kaynak satırlarını olduğu gibi gösterir. Birleşik satırın kalorisi seçeneklere paylaştırılmaz. Aynı modül Pofi Mini için `buildMealHighlightRows`, sabah özeti için `formatMealSummary`, masaüstü yemek bildirimi için `formatMealNotification` ve tam Telegram menüsü için `formatMealText` çıktılarının tek sahibidir.

- **Bugünün menüsü (`GET /api/meals` / `GET /api/meals?date=YYYY-MM-DD`):** [API](../../src/app/api/meals/route.ts), isteğe bağlı `date` parametresi verilmediğinde İstanbul’un bugünkü tarihini kullanır; bugünden farklı bir tarih veya kaldırılan `?week=` parametresi verildiğinde kaynağa gitmeden `400 INVALID_INPUT` döndürür. Başarılı yanıtta menüyle birlikte oturumdaki hesap anahtarı ve gün için sunucuda seçilen `commentary` metni döner; boş günün yorumu `null` olur. [İstemci doğrulayıcı](../../src/lib/meals/response.ts) (`readMealApiResponse`) menü ve yorumu birlikte denetler. [Veri kancası](../../src/data/use-meal-menu.ts) (`useMealMenu`) geç kalan yanıtları gösterime almaz ve [demo yemek adaptörü](../../src/demo/meals.ts) gibi isteğe bağlı `MealDemoLoader` ile çalışabilir.

API oturumu girişte ve kaynak isteği sonuçlandığında yeniden doğrular. Beklerken süresi dolan veya iptal edilen oturum `SESSION_EXPIRED` / 401 alır; kaynak hatasıyla aynı anda gerçekleşen iptalde de oturum sonucu önceliklidir. İstemci bu yanıtta mevcut oturumu [heartbeat zaman aşımıyla](session-policy.md) doğrular; oturum bitmişse ortak oturum bitişi akışı başlar, doğrulama başarısızsa menü tekrar denenebilir. Geciken kontrol yeni girişin durumunu değiştirmez. Ortak menü isteği ve önbelleği diğer oturumlar için kullanılabilir kalır.

Yükleme durumunda menü bölümlerinin ve Pofi notunun yerini tutan statik bir skeleton gösterilir; boş gün ve kaynak hatası ayrı durumlar olarak sunulur ve yükleme durumu ekran okuyucuya bildirilir.

## Pofi yemek yorumları

[Yorum sahibi](../../src/lib/meals/commentary.ts) yalnız menü sunumu, tarih ve [hesap anahtarı](account-identity.md) alır. Hesap anahtarı oturumdan okunur; tarayıcıya yalnız seçilen metin gider. Ortak saatlik önbellek kaynak menüsünü tutar. Kişisel yorum her API isteğinde ortak menü üzerinden seçilir; HTTP yanıtı `Cache-Control: no-store` taşır.

| Sorumluluk | Sahip |
| --- | --- |
| Yemek birliktelikleri | [pairs.ts](../../src/lib/meals/commentary/pairs.ts) |
| Tekil yemekler | [dishes.ts](../../src/lib/meals/commentary/dishes.ts) |
| Sofra sahneleri | [scenes.ts](../../src/lib/meals/commentary/scenes.ts) |
| Tek güncel havuz | [catalogue.ts](../../src/lib/meals/commentary/catalogue.ts) |
| Yemek adı eşdeğerlikleri | [foods.ts](../../src/lib/meals/commentary/foods.ts) |
| Arama normalizasyonu ve Wikipedia aday planı | [normalize.ts](../../src/lib/meals/normalize.ts) |
| Menüye uygun senaryolar ve rol koşulları | [matching.ts](../../src/lib/meals/commentary/matching.ts) |
| Hesap/tarih bazlı seçim ve not kimliği | [commentary.ts](../../src/lib/meals/commentary.ts) |

Her senaryoda 2–3 bağımsız bütün metin bulunur; her metin 1–2 cümle ve en çok 160 karakterdir. Güncel senaryo ve yorum sayıları aşağıdaki `validate` komutundan alınır. Dil, mizah ve sahne sürekliliği [ton rehberinde](../brand/pofi-tone-guide.md#birleşmiş-notu-okuma) yönetilir. Kalori, kullanıcı tercihi, geçmiş tüketim ve kaynakta belirtilmeyen tat/porsiyon bilgisi metinlere eklenmez.

Yemek adları Türkçe harf dönüşümü, Unicode ve boşluk/nokta aralığı normalizasyonundan sonra incelenmiş tam adlarla eşleşir. Yemek ailesi adları yorum eşleştirmesinde kullanılır; ekranda kaynak adı ve vejetaryen işareti korunur. İki yemek gerektiren senaryo iki ayrı öğe ister.

Somut koşullar:

- 23 Nisan'da kuru ve taze fasulye birlikte bulunur; `beans-fresh-beans` uygundur.
- 5 Mayıs'ta ana seçenekte Bafra pidesi, yanında Adana böreği vardır; `bafra-adana` uygundur.
- 22 Nisan'da mantı diğer seçeneklerdedir; `manti-extra` uygundur. Ana yemeğe taşınan mantı bu senaryoyu açmaz.
- 14 Mayıs'ta nohut ve turşu birlikte bulunur; `chickpeas-pickles` uygundur. 20 Mayıs'ta yan yemekte pilav ve tatlıda sütlaç vardır; `rice-sutlac` uygundur.
- 20 Ekim'de fasulye/pilav, lahmacun/limon ve cacık/enginar senaryoları uygundur.
- 17 Ekim'de tek ana yemek vardır; çoklu seçim veya ortak yan yemek hikâyesi açılmaz.
- Tanınmayan kaynak düzeninde yalnız menü geneline ait sofra sahneleri uygundur. Boş menüde not dönmez.

Seçim aşağıdaki ilk dolu gruptan yapılır:

1. Eşleşen yemek birliktelikleri.
2. Ana yemek veya vejetaryen alternatif için tekil yorumlar.
3. Diğer yemekler için tekil yorumlar.
4. İçecek yorumları.
5. Sofra sahneleri.

Rol koşulu belirtilmeyen tekil yorumlar da yemek ana seçeneklerde veya vejetaryen alternatifte eşleşiyorsa ana yemek grubuna alınır.

Senaryo kararlı kimliklerin hesap/tarih hash'iyle, varyant ise hesap/senaryo başlangıcı ve gün sayısıyla seçilir. Aynı hesap, tarih, menü ve katalog aynı sonucu verir. Aynı senaryo ardışık günlerde seçilirse varyant ilerler. Senaryoların dosyadaki sırası seçimi etkilemez; yeni içerik veya eşleştirme değişikliği geçmiş tarihlerin sonucunu da etkileyebilir. Kullanıcıların aynı yorumu seçmesi mümkündür.

Yeni içerikte gerçek menüdeki ad/rol koşulunu belirle, gerekiyorsa `foods.ts` içine incelenmiş tam adı ekle. İlgili içerik dosyasına kararlı kimlik ve her biri bağımsız bütün metin olan 2–3 varyant yaz. Metinde adı geçen her yemeği senaryonun eşleşme koşullarıyla karşılaştır. Varyantların kendi sahnesini taşımasını ve havuzdaki eylem çeşitliliğini [ton rehberindeki editoryal ölçütlerle](../brand/pofi-tone-guide.md#birleşmiş-notu-okuma) incele.

```powershell
bun scripts/meal-commentary.ts validate
bun scripts/meal-commentary.ts preview --date 2026-05-05 --key ornek-hesap
bun test src/lib/meals src/server/meals.test.ts src/server/meals-route.test.ts
bun run typecheck
```

[Yerel araç](../../scripts/meal-commentary.ts) arşivde eşleşme kapsamını ve 100 örnek hesabın seçimini inceler; `preview` aynı günün farklı kaynak kayıtlarını ayrı gösterir. Tarihsel arşiv çalışma zamanına yüklenmez; bu nedenle menünün yeniden gelmesi veya uzun süredir bulunmaması hakkında yorum seçilmez.

## İçerik araştırma verisi

20 Eylül–20 Ekim 2026 arasındaki [31 günlük kaynak kaydı](../../src/lib/meals/history-sample.json), Pofi metin çalışmaları ve yemek API testi için korunur.

Pofi içerik çalışmaları için 20 Nisan–20 Ekim 2026 aralığındaki [altı aylık arşiv](../../data/meals/history.json), 184 gün ve 186 kayıt içerir. [Toplama durumu](../../data/meals/collection.json) kaynak, tarih aralığı ve gün bazında sonucu korur. Aynı günün farklı kayıtları birlikte saklanır. [Sıklık listesi](../../data/meals/frequencies.json) her öğenin bulunduğu farklı gün sayısına göre çoktan aza sıralıdır. Bu arşiv uygulamanın çalışma zamanı verisine dâhil değildir. [Toplama](../../scripts/collect-meal-history.ts) ve [özetleme](../../scripts/summarize-meal-history.ts) betikleri araştırma verisini üretir.

[Normalizasyon sahibi](../../src/lib/meals/normalize.ts) ekrandaki kaynak metni değiştirmeden yemekhane kısaltmalarını ve gözlenen yazım hatalarını ortak arama anahtarında birleştirir.

## Yemek görselleri (yerel katalog ve web yedeklemesi)

- **Yerel katalog (`public/meals/`):** [Yerel görsel sahibi](../../src/lib/meals/images.ts) (`findLocalMealImage`), normalize edilmiş yemek adını ve gerektiğinde baştaki niteleyicileri düşürülmüş temel adını (`Kremalı Domates Çorba` → `Domates Çorba`) [görsel kataloğuyla](../../src/lib/meals/image-catalog.json) eşleştirip ağ isteği yapmadan `/meals/<assetId>.webp` yolunu döndürür. Yapılandırılmış çorba satırı aramalarında (`{ soup: true }`) `Çorba` sözcüğü eksiltilen adlar (`Süzme Mercimek`, `Kremalı Mantar`) ham malzeme veya sebze yemeği yerine öncelikle çorba görseline çözülür. Özgür lisanslı dosyaların yazar ve lisans atıfları [atıf listesinde](../../public/meals/CREDITS.md) saklanır.
- **Yalnız eksikler için web yedeklemesi:** [Sunucu görsel çözücüsü](../../src/server/meal-images.ts) (`resolveMealImage`) önce yerel kataloğu dener, genel kalemleri (`İçecek`, `Meyve`, `Tatlı`, `Karışık Yeşillik`) atlar ve yalnızca yerelde bulunmayan yeni/nadir yemekler için 4 sn zaman aşımıyla Wikimedia Commons (`commonsFiles`) ve `tr.wikipedia.org` üzerinden özgür lisanslı görsel arar. Çiğ bitki/botanik tür maddeleri (`familyasından`, `bitki türü` vb.) yemek başlığı/bağlamı taşımıyorsa reddedilir; çorba satırı kalemleri web aramasında `Çorba` ekiyle sorgulanır. Sonuçları bellek içi sınırlı TTL önbelleğinde (24 saat isabet / 6 saat boş sonuç, en fazla 500 kayıt) tutar; `429` veya ağ/HTTP hatasında `Retry-After` ve üstel geri çekilme (`5 dk → 15 dk → 30 dk`) ile devre kesici uygulayıp sessizce `null` döner. [Görsel rotası](../../src/app/api/meals/image/route.ts) (`GET /api/meals/image?name=...`) oturum doğrulamasıyla `{ image }` döndürür.
- **Modalda sunum (İki bölgeli düzen + Çapalı Önizleme):** [Modal](../../src/components/meals/menu-modal.tsx) üst başlığında **Yemek menüsü** ve altında bugünün formatlı tarihini sunar. Günün menüsü iki bölgede akar: ana yemeklerle vejetaryen seçeneği `56×42` küçük görselli odak kartları olarak sunar; çorba, yanında ve alt seçenekler ise tekdüzen `.meal-sides-list` satırlarında listelenip görseli bulunan kalemlerde ince noktalı alt çizgili önizleme tetikleyicisi verir, Pofi notu ise altta çerçevesiz `68×68` Pofi çizimi ve yumuşak lavanta konuşma balonu olarak yer alır. Bir öğeye üzerine gelindiğinde (`160 ms`), tıklandığında veya klavyeyle odaklanıldığında [önizleme kartı](../../src/components/meals/dish-preview-popover.tsx) diyalogun üst katmanında (`popover="manual"`, `role="tooltip"`) çerçevesiz (`padding: 0`) tam görsel olarak düzen akışını bozmadan tetikleyicinin hemen bitişiğinde (`6 px`) açılır; fotoğrafa/dışarıya tıklama, imleç ayrılması veya `Escape` ile kapanıp odağı tetikleyiciye döndürür. Genel veya eşleşmeyen kalemler sade metin kalır. [İstemci görsel kancası](../../src/data/use-meal-images.ts) yerel kataloğu önceler, oturumsuz/demo modunda web yedeğine istek atmaz, web isteklerini en fazla `2` eşzamanlı çağrıyla sınırlar, başarısız aramalarda 5 dakika istemci soğuması uygular ve bozuk görselleri sessizce düşürür.
- **Katalog üretimi:** [Görsel aracı](../../scripts/meal-images.ts) (`probe`, `download`, `sheets`, `publish`) Wikimedia Commons, `tr.wikipedia.org` ve `en.wikipedia.org` adaylarını [araştırma kataloğuna](../../data/meals/wiki-catalog.json) çıkarır, `work/meal-images/` altına indirir, iletişim tablolarıyla görsel doğrulamaya hazırlar ve tekilleştirilmiş `280×210` WebP dosyalarını `public/meals/` altına üretir.
