# Yemek menüsü

Ana ekrandaki **Yemek menüsü** yalnız açık oturumda görünür ve yalnızca İstanbul takvimine göre bugünün menüsünü sunar. Menü ortak `https://kurumsal.trt.net.tr/api/meal?city=<şehir>&date=YYYY-MM-DD` kaynağından seçili şehir için bugünün tarihiyle alınır. Desteklenen 8 şehir ([şehir kataloğu](../../src/lib/meals/cities.ts): varsayılan `istanbul`, ayrıca `ankara`, `izmir`, `antalya`, `cukurova`, `diyarbakir`, `erzurum`, `trabzon`) küçük harf `city` parametresiyle sorgulanır. [Sunucu adaptörü](../../src/server/meals.ts) (`getMealForDate`) şehri, bugünün tarihini ve yanıt dizisini doğrular; aynı şehir ve gün için eşzamanlı istekleri birleştirir ve başarılı yanıtı (boş gün dâhil) şehir bazında ayrı tutarak bir saat süreç belleğinde önbellekler. İstanbul gece yarısı geçtiğinde önceki günün önbelleği düşer. Kaynak HTTP hatası, ağ hatası veya TRT’nin döndürdüğü JSON hata nesnesi önbelleğe alınmaz ve `MealSourceError` fırlatır. Yeniden başlatmada süreç belleği sıfırlanır.

[Yemek ve takvim yardımcıları](../../src/lib/meals/dates.ts) İstanbul tarihini, gün/ay kaydırmayı ve ortak takvim ızgarasını sağlar; gün ve saat dilimi ortak [takvim sahibinden](calendar.md) gelir. [Modal](../../src/components/meals/menu-modal.tsx) başlıkta **Yemek menüsü**, alt başlıkta bugünün Türkçe tarihini ve sağ üst eylem alanında 8 şehirlik şehir seçicisini (`<select>`) gösterir; ayrıca tarih seçici veya haftalık görünüm anahtarı taşımaz. Kullanıcının şehir tercihi [şehir deposu](../../src/data/meal-city.ts) (`pofis.meal.city.v1`) üzerinden hesap ve oturum kapsamıyla saklanır; Yemek menüsü modalı, Pofi Mini, bildirim tercihleri (`mealCity`) ve demo aynı tercihle eşzamanlı güncellenir.

[Ayrıştırıcı](../../src/lib/meals/presentation.ts), gözlenen altı satırlı İstanbul düzeninde ana yemek seçeneklerini, `VJT.` işaretli vejetaryen yemeği, ortak pilavı/yan yemeği ve alt seçenekleri ayırır; ilk satırdaki çorbayı (`Süzme Mercimek`, `Şehriyeli Tavuk Suyu` gibi `Çorba` sözcüğü eksiltilen adlar dâhil) ve salata barındaki yeşillikleri (`Göbek`, `Aysberg`, `K.Lahana`) tanır. İstanbul dışındaki 4–6 satırlı çorba başlangıçlı şehir menüleri ile ilk satırı ana yemek olup kalan satırları açık yan kategorilere uyan 3–5 satırlı çorbasız bölge menüleri (ör. Diyarbakır) aynı iki bölgeli `structured` düzene ayrıştırılır: satır sonu kalori ekleri (`(189 KAL)`, `(633 Kal)`, `(75 KALORİ)`) sayısal kaloriye (`kcal`) çıkarılır; `/` ile ayrılan ana yemek çiftleri iki odak kartına bölünürken `Yumurtalı/Yumurtasız` gibi Türkçe `-lı/-sız` seçenek çiftleri bölünmeden tek öğede korunur; salata, tatlı/içecek, yan yemek ve diğer seçenekler sözcük sınırına duyarlı Türkçe anahtar sözcüklerle ilgili satırlara yerleştirilir ve Türkçe başlık düzeni (`ZYT.` açılımı ve noktalı kaynak kısaltmaları korunarak) uygulanır. Tanınmayan sıra/işaret düzenindeki menüler `kind: "source"` dalına düşer; `/` ve `-` ayırıcılarıyla birleşen öğeler ayrı yemek tetikleyicilerine (`items`) bölünür, çorba satırı öğeleri `isSoup` ile işaretlenir, `(SEÇ.)` satırları bölünmeden sade metin (`isChoice`) kalır. Kaynak kayıtları korunur; eksik harf veya yazım hatası tahminle tamamlanmaz. Birleşik satırın kalorisi seçeneklere paylaştırılmaz. Aynı modül Pofi Mini için `buildMealHighlightRows`, sabah özeti için `formatMealSummary`, masaüstü yemek bildirimi için `formatMealNotification` ve tam Telegram menüsü için `formatMealText` çıktılarının tek sahibidir.

- **Bugünün menüsü (`GET /api/meals` / `GET /api/meals?date=YYYY-MM-DD&city=<şehir>`):** [API](../../src/app/api/meals/route.ts), isteğe bağlı `date` parametresi verilmediğinde İstanbul’un bugünkü tarihini, `city` parametresi verilmediğinde `istanbul` değerini kullanır (`city` büyük/küçük harf duyarsızdır); bugünden farklı bir tarih, geçersiz `city` veya kaldırılan `?week=` parametresi verildiğinde kaynağa gitmeden `400 INVALID_INPUT` döndürür. Başarılı yanıtta menüyle birlikte oturumdaki hesap anahtarı ve gün için sunucuda seçilen `commentary` metni döner; boş günün yorumu `null` olur. [İstemci doğrulayıcı](../../src/lib/meals/response.ts) (`readMealApiResponse`) menüdeki `city` değerinin istenen şehirle eşleştiğini, tarihi ve yorumu birlikte denetler. [Veri kancası](../../src/data/use-meal-menu.ts) (`useMealMenu`) geç kalan yanıtları gösterime almaz ve [demo yemek adaptörü](../../src/demo/meals.ts) gibi isteğe bağlı `MealDemoLoader` ile çalışabilir.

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
| Yemek adı normalizasyonu ve niteleyici düşürme | [normalize.ts](../../src/lib/meals/normalize.ts) |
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

## Yemek görselleri

- **Yerel katalog (`public/meals/`):** [Yerel görsel sahibi](../../src/lib/meals/images.ts) (`findLocalMealImage`), normalize edilmiş yemek adını (`Tavuk Şinitzel (El Yapımı)` → `tavuk şinitzel` gibi parantez içi notlardan arındırılmış; `Kabuska` → `kapuska` gibi gözlenen yazım eşlemesi ve `Yumurtalı/Yumurtasız` gibi seçenek çifti temizliğiyle), çift yönlü Türkçe iyelik eklerini (`Çorbası` ↔ `Çorba`, `Salatası` ↔ `Salata`, `Kebabı` ↔ `Kebap`, `Balığı` ↔ `Balık`, `Piyazı` ↔ `Piyaz` vb.), ham salata kökleri dışındaki `Yemeği` son ekini (`Etli Türlü Yemeği` → `türlü`) ve gerektiğinde baştaki niteleyicileri, `<şehir/yer> usulü` kalıbını ve sondaki servis niteleyicilerini (`Kremalı Domates Çorba` → `Domates Çorba`, `Antalya Usulü Piyaz Yumurtalı` → `Piyaz`, `Ezme Acılı` → `Ezme`) düşürerek [görsel kataloğuyla](../../src/lib/meals/image-catalog.json) eşleştirip ağ isteği yapmadan (`0` fetch) `/meals/<assetId>.webp` yolunu döndürür. Yapılandırılmış veya `source` biçimindeki çorba satırı aramalarında (`isSoup` / `{ soup: true }`) `Çorba` sözcüğü eksiltilen adlar (`Süzme Mercimek`, `Kremalı Mantar`) ham malzeme veya sebze yemeği yerine öncelikle çorba görseline çözülür. Etli varlıkların `meat` ve varsa `vegetarianFallback` alanları [yemek kataloğu manifestinden](../../data/meals/dish-catalog.json) üretilen [görsel kataloğunda](../../src/lib/meals/image-catalog.json) tek merkezde tutulur; vejetaryen/etsiz bağlamlarda (`{ vegetarian: true }`, `VJT.`, `VJT`, `(Vejetaryen)`, `Etsiz`, `Zeytinyağlı`) tanımlı `vegetarianFallback` görseline yönlendirilir ve et içeren fotoğraflara düşmez (uygun etsiz görsel yoksa sade metin/kart gösterilir). `Patates`, `Pide` ve `Börek` gibi doğrudan anahtarlar yalnız doğrudan eşleşmede kullanılır; niteleyicili bileşimler (`Kremalı Patates`, `Pide Yumurtalı` gibi) yanlışlıkla bu kısa anahtarlara düşmez. Genel kalemler (`Tatlı`, `Karışık Yeşillik`) ve katalog dışı yemekler sade metin kalır.
- **Modalda sunum (Görsel Tepsi Izgarası + Çapalı Önizleme):** [Modal](../../src/components/meals/menu-modal.tsx) masaüstünde standart `760 px` genişliğinde açılır; üst başlığında **Yemek menüsü**, sağında kapatma düğmesiyle hizalı 8 şehirlik şehir seçicisi ve başlık altında bugünün formatlı tarihini sunar. Yapılandırılmış menüler üst bölüm başlığı ve şeritler arası ayraç çizgisi olmadan dikey kaydırma gerektirmeyen simetrik bir ızgarada akar: üst sırada çoklu ana yemek ve varsa vejetaryen seçenek eşit sütunlu (`2` veya `3` sütun; dar ekranda vejetaryen alt satıra tam genişlikte iner) dikey odak kartlarında, tek ana yemekli menüler (`132×92`) ise yemeğin kalorisi kart içinde sağa hizalanarak yatay öne çıkan kartta sunulur; 4 veya daha çok yan kategori içeren menülerde (ör. İstanbul 3 + 2 + 3, Ankara 2 + 2 yan şerit) `Çorba` ve `Yanında` ikili yatay kompakt karolarda (`.meal-sides-grid--primary`), `Diğer seçenekler`, `Salata` ve `Tatlı / içecek` ise alt sırada dikey karolarda (`.meal-sides-grid--secondary`) gösterilir, 3 veya daha az yan kategori içeren menüler tek simetrik `.meal-sides-grid` satırında kalır. Çok öğeli kategorilerde seçenekler çerçevesiz sade satırlarda (`.meal-side-tile-list` / `.meal-side-item`) listelenir; fare üzerine gelindiğinde veya klavye odağında yalnızca o kartın fotoğrafı güncellenir. Tanınmayan düzenler `.meal-source-menu` listesinde çıkarılan kalorileri ve bölünmüş yemek tetikleyicilerini, Pofi notu ise altta ayraç çizgisi olmadan çerçevesiz `58×58` Pofi çizimi ve yumuşak lavanta konuşma balonu olarak yer alır. Görselli kartlarda [önizleme kartı](../../src/components/meals/dish-preview-popover.tsx) (`popover="manual"`, `role="tooltip"`, `padding: 0`) yalnızca tıklama/dokunma veya klavye aktivasyonuyla (`Enter`/`Space`), metin tabanlı `.meal-source-menu` yedek listesinde ise ek olarak `380 ms` hover-intent gecikmesi (`100 ms` `skipDelay`, `200 ms` kapanış toleransı) veya klavye odağıyla tetikleyicinin hemen bitişiğinde (`6 px`) açılır; fotoğrafa/dışarıya tıklama veya `Escape` ile kapanıp odağı tetikleyiciye döndürür. Genel veya eşleşmeyen kalemler sade metin kalır. [İstemci görsel kancası](../../src/data/use-meal-images.ts) yalnızca yerel kataloğu eşzamanlı (`0` ağ isteği) sorgular, canlı ve demo modda birebir aynı davranır ve bozuk görselleri `brokenSrcs` ile sessizce düşürür.
- **Katalog üretimi:** [Görsel aracı](../../scripts/meal-images.ts) (`validate`, `prompts [--grid <id> | --single <assetId>]`, `slice`, `sheets`, `publish`) kilitli `style-a-editorial-studio` standardında [yemek kataloğu manifestinden](../../data/meals/dish-catalog.json) 3×3 ızgara veya `standalone` tekil varlık istemlerini üretir, `work/meal-images/` altındaki ham grid veya tekil görselleri `280×210` WebP karolarına keser, iletişim tablolarıyla görsel doğrulamaya hazırlar ve mevcut `public/meals/*.webp` varlıklarını koruyarak artımlı biçimde `public/meals/` ile [görsel kataloğuna](../../src/lib/meals/image-catalog.json) yayınlar.

```powershell
bun scripts/meal-images.ts validate
bun test src/lib/meals src/data/meal-city.test.ts src/components/meals/menu-modal.test.tsx
```
