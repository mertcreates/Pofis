# Mesaim demosu

Paketli uygulamada ana pencere, Pofi Mini ve menü çubuğunu birlikte denemek için [paketli senaryo modunu](desktop.md#paketli-senaryo-modu) kullan. Bu sayfadaki web demosu kendi kontrollerini ve kayıtlarını kullanmayı sürdürür.

Yerel adres: http://127.0.0.1:3000/demo. Sayfa giriş gerektirmeden Mesaim'i örnek kayıtlarla açar. Canlı ekranla aynı [bileşenleri](architecture/ui-components.md) ve [ürün kurallarını](rules/README.md) kullanır. Yerleşim ve etkileşimlerin sahibi [DESIGN](../DESIGN.md) belgesidir.

## Demo kontrolleri

### Mesaim önizlemesi

Mesaim, Pofi Mini, Hata ekranları ve Durumlar sekmeleri arasında seçimler korunur. **Pofi Mini** sekmesinde gerçek kartın önizlemesi ve tek dokunuşla 30 Eylül’de gerçek açık kapatmayı gösteren **Canlı + açık kapatma (30 Eyl)** hızlı önizlemesi bulunur. Üst menüdeki **Yemek menüsü** [demo yemek adaptörü](../src/demo/meals.ts) üzerinden seçili demo gününün ve 8 şehrin örnek menüsünü yerel yemek görselleriyle açar, yan menüdeki **Yıllık izin** [demo yıllık izin adaptörü](../src/demo/annual-leave.ts) üzerinden örnek izin kayıtları ve köprü önerileriyle çalışır. Mesaim'de iki önizleme vardır:

| Önizleme | Kontrol ve sonuç |
| --- | --- |
| Gün | Pazartesi–Cuma seçicisi günü sanal “bugün” yapar. Günün akışı, rapordaki “Bugün”, Pofi durumu ve [odadaki faaliyetler](pofi-notes.md#pofinin-mesaisi) aynı günü kullanır. |
| Geçmiş hafta | “Hazır senaryo → Geçmiş hafta” önceki haftanın tüm kayıtlarını sabit önizleme saatiyle açar. Gün ve ek süre kontrolleri gizlenir. Hafta seçiciyle diğer geçmiş haftalara geçilebilir; başlangıç haftasına geçmek veya gün senaryosu seçmek gün önizlemesine döner. |

Gün senaryoları: Hedefin altında → 15 Ekim; Tekrarlanan geçiş → 7 Ekim; Kayıt olmayan gün → 9 Ekim; Devam eden mesai → 15 Ekim'e 120 dakika sanal ek süre; Kayıtsız önceki gün (tek) → 15 Ekim'de 14 Ekim kayıtları gizlenir; Kayıtsız önceki günler (çoklu) → 15 Ekim'de 12 ve 14 Ekim kayıtları gizlenir. Hedef farkı kayıtlı demo planına göre hesaplanır. Elle seçim bir senaryoyla eşleşmezse “Özel seçim” görünür.

“Demoyu sıfırla” başlangıç gününü sıfır ek süreyle açar; hata önizlemesini bağlantı, durum mesajı önizlemesini çıkış hatasına döndürür. Kayıtlı planlar ve görünüm tercihi korunur. Sayfa yenilenince geçici seçimler sıfırlanır.

[Demo kontrolleri](../src/demo/controls.tsx) sekmeleri ve sıfırlamayı sunar; durum [demo istemcisinde](../src/demo/dashboard.tsx) tutulur.

## Haftalık planlayıcı

Mesai planı → Bu hafta → düzenlenebilir gün → Planlayıcı, canlı ekranla aynı [PlanTimePlanner](../src/components/plan-time-planner.tsx) bileşenini açar. Saat girişi, girersem/çıkmak için seçimi, karşı saat ve gün adı, temizleme ve klavyeyle düzenleme burada denenir. Etkileşim ve kayıt sözleşmesi [mesai planı sahibindedir](rules/work-plan.md#haftalık-girişçıkış-saati).

Seçilen saat, yalnız seçili hafta/gün için demo plan deposuna kaydedilir; canlı planları değiştirmez. Yerel hata senaryoları aynı bileşeni bellek içi durumla kullanır.

Mesai planı → **Planlama** sekmesinde demo kayıtlarıyla **Bu hafta** veya çalışma düzeninden başlayan **Yeni hafta** denenebilir. **Bu hafta** değişiklikleri **Bu haftaya uygula** ile demo plan deposuna kaydedilebilir. Yeni hafta taslağı demo deposunda saklanır ve sayfa yenilendiğinde geri gelir. Taslağı temizlemek için Yeni hafta içindeki **Hesabı sıfırla** eylemini kullan. [Planlama kuralları](rules/week-schedule.md).

## Mesai bildirimi ayarları

Yan menüdeki Bildirimler, Electron ile aynı [NotificationSettings](../src/components/notifications/settings.tsx) ekranını açar. Kontroller, satır içi **Örnek** önizlemeleri, açık kaydetme eylemi ve Telegram kurulumu aynı bileşenden gelir.

[Demo adaptörü](../src/demo/use-notifications.ts), işlemleri bellekte örnek sonuçlarla tamamlar. Tercihler başlangıçta kapalıdır; süre/kanal kaydı, örnek sohbet keşfi, Telegram bağlantısı/kaldırma ve deneme gönderimi yapılabilir. Formda örnek token kullanın. Tercihler ve bağlantı sayfa yenilenince sıfırlanır; gerçek sağlayıcı, Electron ve kalıcı profil kabulü [bildirim sözleşmesine](rules/notifications.md) göre yapılır.

## Hata ekranları ve durum mesajları

Senaryolar canlı ekranlarla aynı [hata bileşenini](../src/components/request-error.js), [teknik ayrıntıları](../src/components/request-error-details.tsx) ve [kompakt durum mesajlarını](../src/components/inline-notice.tsx) kullanır. Hata sınıfları, İz kaydı ve toparlanma kuralları [hata sözleşmesinde](pdks-errors.md) yönetilir; demo yalnız örnek girdileri sağlar.

| Önizleme | Etkileşim ve sınır |
| --- | --- |
| Bağlantı/DNS, kaynak HTTP 500, uygulama hatası | Ortak Pofi sahnesi ve açık teknik ayrıntılar; kopyalama izinli alanları ve özgün zaman damgasını taşır |
| Girişe dön | Örnek formu açar; gönderim formu temizleyip seçili örnek hatayı gösterir. API/PDKS isteği göndermez |
| 404 | Canlı [NotFoundState](../src/components/not-found-state.tsx); Mesaim bağlantısı demoya döner |
| Uygulama içi hata | Ortak runtime hata görünümünün sunumu; framework yeniden denemesi kontrollü gerçek istisna senaryosuyla doğrulanır |
| Rapor yenileme/çıkış hatası | Rapor üzerinde ortak bildirim; yeniden deneme yalnız örnek hatanın zamanını yeniler |
| Tema/plan depolama ve eski rapor | Kompakt bildirim. Eski rapor senaryosu durum mesajıdır; tazelik durum makinesini çalıştırmaz |
| Plan süre sınırları | “Planı aç” gerçek PlanEditor'ü açar; serbest süre girişi, 30 dakikalık +/- çizgileri, manuel kilit, İzin/Aç, kilitli günden açık günlere uygulama, iki Tamamla seçeneği ve manuel kilidi kaldıran Sıfırla denenir. Günlük sınır 0–16 saattir. |
| Plan kayıt hatası | Yazma reddedilir, son örnek plan korunur |
| Haftalık izin uyarısı | Güncel haftada PDKS geçişiyle çakışan izin uyarısını (**İzni kaldır** / **Mesai planı** ile açılan gerçek `PlanEditor`), kapatılabilir hafta hatırlatmasını ve bugün izinli durumunu dener |
| Yıllık izin · durumlar | ÖHT/KKYS (yıllık + sendikal, telafi, **Planlanan**) ve **AA Portalı** (**Devir** kırılımı, **Mazeret İzni**, **İptal onayı bekliyor**) önizlemeleriyle planda kalmış iptal/red uyarısı, **Plana ekle** / **Plandan çıkar** + **Geri al** etkileşimi ve yükleme/bağlantı/hata durumları |
| Yemek menüsü · durumlar | Yalnızca bugünün menüsünü gösteren `MealMenuModal`’ı 8 şehir seçimi, yerel yemek görselleri, dolu menü, boş menü ve bağlantı hatası durumlarında açar |
| Eksik Pofi notu | “Not defterini aç” gerçek Notebook/Modal'ı açar; ilk seçilecek günün notu önizleme girdisinden çıkarılır, tarih ve gezinme korunur |

Yerel modal ve örnek plan senaryo/sekme değişiminde sıfırlanır. Bu örneklerin saklama alanı yalnız süreç belleğidir.

Önizleme sahipleri: [hatalar](../src/demo/error-preview.tsx), [durum mesajları](../src/demo/notice-preview.tsx), [yerel modal senaryoları](../src/demo/local-preview.tsx).

## Veri ve zaman

[Demo verisindeki](../src/demo/passages.json) her hareket `date`, `time` ve `direction` alanlarını taşır. Ekranda “Örnek kullanıcı” görünür.

Başlangıç günü 16 Ekim 2026, saati 11:24 Europe/Istanbul'dur. Bir gün seçildiğinde demo o günü “bugün” kabul eder. Normal görünümde önceki günler İstanbul saatinde 23:59:59, başlangıç günü ise 11:24 olarak gösterilir. Anlık ek süre seçildiğinde yalnız seçili günün sanal saati, o günün son geçerli hareketinden seçilen süre kadar sonrasına alınır. Son hareket çıkışsa aynı saniyeye demo amaçlı açık giriş eklenir; veri kümesindeki hareketler ve kayıtlı toplam değişmez. Süre 15 dakika adımlıdır, gün sonunu aşamaz ve seçili gün değişince sıfırlanır. Hareketi olmayan veya güvenilir açık giriş kurulamayan günlerde kontrol kapalıdır. Önceki eşleşmeyen çıkış güvenilir son girişi engellemez. Bilgisayarın tarihi sonucu etkilemez. Seçilen tarihten sonraki hareketler ve Pofi notları önizleme girdisine katılmaz; fixture korunur. Böylece haftalık toplam yalnız seçilen güne kadarki kayıtlardan oluşur.

Dört hafta arasında gezinilir; veri aralığı dışındaki haftalar seçilmez. Haftayı değiştirince haftanın aynı günü korunur; başlangıç haftasında gerekirse son kullanılabilir hafta içi gün seçilir. Kayıtsız hafta içi günler de seçilebilir. Raporu yenile, aynı günün demo raporunu yeniden sunar. Gün gezintisi canlı Mesaim'de gösterilmez.

Pozitif ek sürede sanal saat saniyede bir ilerler; sayaçlar, haftalık toplam ve Pofi aynı saati kullanır. Sekmeye dönüşte geçen süre yansır. Saat 23:59:59'da durur; sıfır ek süre ve “Demoyu sıfırla” çalışan saati durdurur. Geçmiş hafta önizlemesi tüm haftayı sabit önizleme saatiyle değerlendirir.

| Haftanın başlangıcı | Hareket | Kayıtlı süre |
| --- | ---: | ---: |
| 21 Eylül | 74 | 36:55:54 |
| 28 Eylül | 81 | 35:33:29 |
| 5 Ekim | 84 | 32:07:40 |
| 12 Ekim | 58 | 30:01:01 |

Gün önizlemesinde örnekler:

- 9 Ekim: kayıtsız çalışma günü; geçmiş iş günü satır içi izin işaretleme ve haftalık toplam görünümünü örnekler.
- 15 Ekim: 04:51:52 kayıtlı süre; varsayılan 8 saat hedefe göre eksik.
- 7 Ekim: 09:15:58 kayıtlı süre; 13:11:58'de arada çıkış kaydı olmadan yeni giriş vardır. Tekrar uyarısı saatiyle gösterilir; günlük hedef farkı ve Pofi ilerlemesi kayıtlı süreyi kullanır. Ek süre seçimi de açıktır.
- 28 Eylül: eşleşmeyen ara hareketler; ham hareketler ve ilk giriş–son çıkış özeti birlikte korunuyor.
- 30 Eylül: varsayılan planda günlük hedef çıkış 14:45:10, önceki günlerin açığı 1 sa 48 dk 20 sn, açığı bugün kapatma saati 16:33:30. [Açık kapatma kabulü](verification.md#açığı-bugün-kapatma-kabulü).
- 14 Ekim: 05:57:32 erken giriş; İstanbul saatinde gösteriliyor.
- 15 Ekim: 2 saatlik ek süre seçimi 04:51:52 kayıtlı süreyi korur ve 02:00:00 anlık tahmin üretir.
- 16 Ekim: henüz giriş yok; 17–18 Ekim gelecek gün.

Veri kümesinde son hareketi giriş olan gün bulunmuyor. Demo ek süre seçeneği son hareket saatinde sanal açık giriş kurarak ortak süre hesabını örnekler; canlı PDKS açık girişi, eskimiş rapor, ağ hatası ve oturum bitişi gerçek kaynak kabulünde kontrol edilir. İlgili kural/oturum testleri kendi davranış sözleşmelerini doğrular.

## Sahiplik ve kalıcılık

- [Sunucu adaptörü](../src/demo/report.ts) fixture'ı ortak rapor sözleşmesiyle doğrular, haftalara böler ve mevcut Pofi not üreticisini sabit örnek anahtarla kullanır.
- [Demo gezinti sahibi](../src/demo/navigation.ts) kullanılabilir günleri, sabit önizleme saatini, seçilen tarihe kadarki raporu ve geçerli son harekete bağlı sanal açık girişi yönetir. Takvim işlemleri [ortak takvim sahibinden](rules/calendar.md) gelir; süre/plan/Pofi formülleri [ortak rapor hazırlığında](../src/domain/report.ts) kendi kural sahiplerinden alınır.
- Ek süre adımı `EXTRA_TIME_STEP_MINUTES` ile gezinti sahibinde yönetilir; hesap doğrulaması, gün sonu sınırı ve gün seçicinin `step`/kapalı kontrol üst sınırı bu değeri kullanır.
- [Demo istemcisi](../src/demo/dashboard.tsx) seçili günü, geçici ek süreyi ve demo yemek/kampanya/yıllık izin/ofis ritmi adaptörlerini tutar; hafta ve sanal saat bu seçimden türetilir. [Gün seçici](../src/demo/day-picker.tsx) gün/süre kontrollerini ve açıklamaları sunar. [Ortak DashboardView](../src/components/dashboard/view.tsx) demo istemcisinin `data` içinde geçirdiği adaptörleri ve children içeriğini sunar; böylece canlı ana sayfa demo modüllerini yüklemez ve hafta seçicinin üst sınırı başlangıç tarihidir. Canlı [Dashboard](../src/components/dashboard.tsx) kendi saatini ve PDKS hook'unu yönetir.
- [Plan depolama adaptörü](../src/data/work-plans.ts) demo anahtarlarını `demo:` önekiyle ayırır. Demo planları tarayıcıda saklanır; kayıt ve hata davranışı [plan sözleşmesindedir](rules/work-plan.md#kalıcılık-ve-navigasyon). Görünüm tercihi uygulama genelinde paylaşılır.
- [Route](../src/app/demo/page.tsx) statik üretilir; gezinme ve yenileme fixture üzerinde çalışır.

`/demo` uygulamayla birlikte sunulan, oturumsuz erişilebilir bir sayfadır. `noindex, nofollow` arama motoru tercihidir; erişim kısıtı sağlamaz. Dağıtım kapsamını [dağıtım rehberi](deployment.md) açıklar.

## Veriyi güncelleme

Demo verisini güncellerken fixture'ın `from`, `to`, `capturedAt` ve hareketlerini birlikte değiştirin. Hareketleri tarih/saat sırasıyla, aynı üç alanla koruyun. Ekrandaki tarih açıklamasını [metin sahibinde](../src/lib/ui-text.js), değişen simülasyon senaryolarını [demo davranış testlerinde](../src/demo/navigation.test.ts) güncelleyin. Ardından test, tür kontrolü, üretim derlemesi ve tarayıcıda hafta/kayıt/plan kabulünü çalıştırın.

[Doğrulama rehberi](verification.md) · [Gezinti testleri](../src/demo/navigation.test.ts)
