# PDKS erişimi ve HTTP sınırları

[Kural haritası](README.md) · [Terimler](../../GLOSSARY.md)

## Tek sahip

[src/domain/rules/source-policy.ts](../../src/domain/rules/source-policy.ts)

Arayüz: `SOURCE_POLICY`, `HTTP_POLICY`.

## Sözleşme

`SOURCE_POLICY` kaynak erişimini, `HTTP_POLICY` API gövde sınırını tanımlar:

| Ayar | Değer |
| --- | --- |
| Kaynak origin | `https://pdks.trt.net.tr` |
| HTTP isteği zaman aşımı | 30 saniye |
| Rapor önbelleği | 20 saniye |
| Kurtarma bekleme süresi | 60 saniye |
| En fazla sayfa / yönlendirme | 20 / 6 |
| En fazla JSON gövdesi | 32.768 bayt |

UI kaynak bağlantısı aynı origin üzerinden üretilir. WebForms alan/sütun adları, callback kodlaması ve tek geçişli `htmlparser2` HTML ayrıştırması ([html-parse.ts](../../src/server/html-parse.ts)) kaynak adaptöründe yönetilir.

Mesai raporunun tek veri kaynağı kişisel turnike geçişleridir. `PdksClient` tarih aralığını, tam gün saat filtresini ve tüm işlem noktalarını seçer; ardından bütün sayfaları toplar. Sayfa kimliği/sayısı, sıra ve toplam kayıt sayısı tutarlı olmalı; bütün hareketler istenen aralıkta kalmalıdır. Eksik veya değişen sayfalama `SOURCE_CHANGED` üretir ve başarı önbelleğine girmez. API raporu zorunlu `passages` listesini taşır; günlük ilk giriş–son çıkış hesabı [kayıtlı süre sahibindedir](recorded-time.md).

Arayüz haftalık sorgular. Sayfa boyutu kurumun DevExpress ayarıdır; uygulama kaynağın Türkçe `Sayfa 1 / 2 (4 öğe)` veya İngilizce `Page 1 of 2 (4 items)` sayfalama bilgisini izler. Sayfalayıcı görünmüyorsa grid metaverisi okunur.

Giriş doğrulaması `PizzyMain.aspx` profilinde tek ve boş olmayan kişi adını doğrular. Yönetici hesapları dâhil kişisel turnike raporu doğrudan açılır. Rapor yalnız `self` kişisine açılır; kaynak kişi kapsamını kendi oturumundan belirler. [Hesap anahtarı](account-identity.md) başarılı girişten sonra kaynak adaptöründe üretilir.

Farklı oturumların kaynak istekleri bağımsız başlar. Aynı oturumdaki WebForms işlemleri kendi istemcisinin `run` kuyruğunda yürür; böylece çerez ve form durumu tutarlı kalır. Her HTTP isteği politika zaman aşımını ve oturum iptal sinyalini kullanır.

Kaynak HTTP hatası, bağlantı hatası, oturum bitişi, iptal ve bozuk kaynak yapısının sınıflandırması [ortak hata sözleşmesindedir](../pdks-errors.md).

Oturuma ait PDKS istemcisi iki katmanlı süreç içi bellek önbelleği kullanır: kısa süreli rapor önbelleği (`reportCacheMap`) en fazla 16 tarih aralığını `reportCacheMs` (20 saniye) boyunca tutar; ayrıca istemci oturumu süreç belleğinde en fazla 400 gün tutan kapalı gün LRU önbelleği (`closedDaysCache`) barındırır. Kapalı gün sınırı `addDays(today, -2)` olup dün ve bugün her zaman açık kalır. Önbellekteki kapalı günlerden oluşan aralıklar ek PDKS isteği atmadan bellekten döner; kapalı ve eksik/açık günleri birleştiren karma istekler yalnızca bitişik eksik/açık alt aralığı (`[firstMissing..lastMissing]`) kaynaktan çekip kapalı günlerle sıralı birleştirir. Açıkça yenileme (`?refresh=1` / `bypassCache: true`) iki önbelleği de atlayarak taze raporu çeker ve başarıyla tamamlandığında eski 20 saniyelik rapor ile kapalı gün önbelleklerini temizleyip çekilen kapalı günleri yeniden yazar. Kapalı gün önbelleği yalnız süreç belleğinde yaşar (diske geçiş kaydı yazılmaz), yeni girişte ve `clearCaches()` çağrısında temizlenir ve yalnız durum/çerez kalıcılığı başarıyla tamamlandıktan sonra doldurulur. Anahtar kişi kapsamı, tarih aralığı ve İstanbul gününü içerir. Aynı anahtarın eşzamanlı çağrıları tek işe birleşir; bağlı HTTP isteği sonlandığında yalnızca tüm eşzamanlı aboneler iptal ederse kaynak işi kesilir. Özgün alınma zamanı korunur; varsayılan `report()` çağrısı bağımsız kopya (`clone: true`) döndürürken API serileştirme yolu `clone: false` kullanabilir. İstemcinin rapor önbelleği, son istek zamanı ve kurtarma beklemesi aynı saat kaynağını kullanır. HTTP yanıtı `Cache-Control: no-store` taşır.

Giriş, heartbeat ve çıkış uçları Origin/Sec-Fetch-Site değerlerinden bağımsız çalışır. Kimlik doğrulama ve kişi kapsamı [oturum politikasına](session-policy.md) aittir. HTTPS çerezinin proxy protokolüne uyarlanması [dağıtım rehberinde](../deployment.md) açıklanır.

## Bağımlılıklar

Önbellek gün anahtarı [İstanbul takvimine](calendar.md) bağlıdır.

## Kullanan yerler

- [pdks.js](../../src/server/pdks.js)
- [html-parse.ts](../../src/server/html-parse.ts)
- [http.js](../../src/server/http.js)
- [ui-text.js](../../src/lib/ui-text.js)

## Testler

- [pdks-concurrency.test.js](../../src/server/pdks-concurrency.test.js)
- [pdks.test.js](../../src/server/pdks.test.js)
- [http.test.js](../../src/server/http.test.js)
