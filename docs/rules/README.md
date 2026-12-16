# Ürün kuralları

Her kuralın bir kod sahibi vardır. Görünümler, route'lar ve depolama adaptörleri bu sahiplerin arayüzlerini kullanır. Bu sayfalar sahipliği, sözleşmeyi ve değişiklik etkisini açıklar; çalıştırılan kurallar koddan gelir. Her formül ve ayar kendi sahibinde yönetilir.

[Terimler](../../GLOSSARY.md) · [Ürün](../../PRODUCT.md) · [Doğrulama rehberi](../verification.md)

## Sahip haritası

| Kural                                              | Kod sahibi                                                          |
| -------------------------------------------------- | ------------------------------------------------------------------- |
| [Hesap kimliği](account-identity.md) | [account-identity.ts](../../src/domain/rules/account-identity.ts) |
| [Mesai bildirimleri](notifications.md) | [notifications.ts](../../src/domain/rules/notifications.ts) |
| [Takvim ve kaynak saati](calendar.md)              | [calendar.ts](../../src/domain/rules/calendar.ts)                   |
| [Turnikeden günlük özet ve kayıtlı süre](recorded-time.md) | [recorded-time.js](../../src/domain/rules/recorded-time.js)         |
| [Turnike geçişleri](passages.md)                   | [passages.js](../../src/domain/rules/passages.js)                   |
| [Günlük kayıt durumu](record-status.md)            | [record-status.ts](../../src/domain/rules/record-status.ts)         |
| [Anlık tahmin ve süre bölümleri](duration.md)      | [duration.js](../../src/domain/rules/duration.js)                   |
| [Hedef ilerlemesi ve grafik ölçeği](progress.md)   | [progress.js](../../src/domain/rules/progress.js)                   |
| [Mesai planı ve çıkış hedefi](work-plan.md)        | [work-plan.ts](../../src/domain/rules/work-plan.ts)                 |
| [Resmî tatiller ve arife günleri](public-holidays.md) | [public-holidays.ts](../../src/domain/rules/public-holidays.ts)     |
| [Haftalık saat denemesi](week-schedule.md) | [week-schedule.ts](../../src/domain/rules/week-schedule.ts) |
| [Plan süresi girişi](plan-duration.md)            | [plan-duration.ts](../../src/domain/rules/plan-duration.ts)         |
| [Görünen haftalık toplam](week.md)                 | [week.ts](../../src/domain/rules/week.ts)                           |
| [Pofi durum seçimi](pofi.md)                       | [pofi.js](../../src/domain/rules/pofi.js)                           |
| [Not defteri takvimi](notebook-calendar.md)        | [notebook-calendar.ts](../../src/domain/rules/notebook-calendar.ts) |
| [Pofi sürprizleri](pofi-surprises.md)              | [pofi-surprises.ts](../../src/domain/rules/pofi-surprises.ts)       |
| [Yakalanan anlar](pofi-moments.md)                 | [pofi-moments.ts](../../src/domain/rules/pofi-moments.ts)           |
| [Ofis ritmi](office-rhythm.md)                     | [office-rhythm.ts](../../src/domain/rules/office-rhythm.ts)         |
| [Oturum politikası](session-policy.md)             | [session-policy.ts](../../src/domain/rules/session-policy.ts); masaüstü hatırlama [remembered-session.ts](../../src/desktop/remembered-session.ts) |
| [Kendi raporu ve tarih aralığı](report-access.md)  | [report-access.ts](../../src/domain/rules/report-access.ts)         |
| [PDKS erişimi ve HTTP sınırları](source-policy.md) | [source-policy.ts](../../src/domain/rules/source-policy.ts)         |
| [Yıllık izin durumu](annual-leave.md)              | [annual-leave.ts](../../src/domain/rules/annual-leave.ts)         |

## Hesap bağımlılıkları

Turnike hareketleri ve takvim, günlük özet ile geçişleri belirler. Bu sonuçlar süre, kayıt durumu, mesai planı ve Pofi durumunda kullanılır. Rapor uyarlaması sonuçları sahiplerinden alıp DTO'yu ekran modeline çevirir; ekranlar ve haftalık toplam bu modeli kullanır. UI renkleri ve yerleşimi [DESIGN](../../DESIGN.md) belgesinde, bileşen sorumlulukları [arayüz sahiplerinde](../architecture/ui-components.md) yönetilir.

## Diğer tek sahipler

| Alan | Sahip ve görev |
| --- | --- |
| Rapor hazırlığı ve saat izdüşümü | [report.ts](../../src/domain/report.ts): kaynak ve planı ekran modeline uyarlar; hesapları ilgili kurallardan alır |
| Pofi notları | [İçerik yönetim rehberi](../pofi-notes.md): not defteri ve odadaki günlük faaliyet kayıtlarının içerik/seçim sahipleri; [sunucu](../../src/server/pofi-notes.js) ortak hesap anahtarını defter seçimine bağlar |
| Yakalanan anlar depolaması | [pofi-moments.ts](../../src/data/pofi-moments.ts): `pofis:pofi-moments:v1` yerel hatıra rafı depolaması; [sözleşme](pofi-moments.md) |
| Ofis ritmi adaptörü | [use-office-rhythm.ts](../../src/data/use-office-rhythm.ts) dönem ve yıl özetlerini 60 günlük sıralı/aralıklı dilim çekimi, oturum önbelleği ve [günlük özet önbelleğiyle](../../src/data/office-rhythm-cache.ts) (`pofis:office-rhythm:v1`) yükler; [demo](../../src/demo/rhythm.ts), [sözleşme](office-rhythm.md) |
| Plan kalıcılığı | [work-plan](../../src/domain/rules/work-plan.ts) plan bütünlüğü; [plan-storage](../../src/lib/plan-storage.js) JSON ve depolama sınırı; [work-plans](../../src/data/work-plans.ts) web/demo, [work-plan-storage](../../src/server/work-plan-storage.js) Electron hesap dosyaları; [identities](../../src/server/identities.ts) oturum bağlayıcısı; [desktop-work-plans](../../src/data/desktop-work-plans.ts) ve [use-work-plans](../../src/data/use-work-plans.ts) oturuma bağlı istemci durumu; [sözleşme](work-plan.md#kalıcılık-ve-navigasyon) |
| Kayıtsız gün izin istemi | [missing-leave-prompt](../../src/data/missing-leave-prompt.ts): güncel haftada sorulan kayıtsız önceki günlerin `pofis:missing-leave-prompt:v1` (`demo:` önekli) depolaması; [sözleşme](work-plan.md#güncel-haftada-kayıtsız-önceki-günler-için-izin-önerisi) |
| Sürüm geçmişi takibi | [changelog.ts](../../src/domain/changelog.ts) uygulama ve yayın için katalog doğrulama, sıralama ve `pofis:changelog-seen` depolama anahtarı; [app-footer.js](../../src/components/shell/app-footer.js) okundu durumunu günceller |
| Tema | [theme](../../src/lib/theme/index.ts) tercih değerleri, 16 temalık (8 çift modlu, 4 açık, 4 koyu özel) katalog, dokuz `--sidebar-*` yan menü tokenı, 24 kurallı WCAG kontrast denetimi, `pofis:theme:v1` ile `pofis:appearance:v1` depolama anahtarları ve ilk boyama betiği; [use-appearance](../../src/data/use-appearance.ts) işletim sistemi ve depolama olayları |
| Kullanım ölçümü | [analytics](../../src/lib/analytics.ts): sabit GA4 alanları ve başlangıç; [ölçüm sözleşmesi](../analytics.md) akış ayarlarını ve veri sınırlarını yönetir |
| Metin ve marka | [ui-text](../../src/lib/ui-text.js), [ton rehberi](../brand/pofi-tone-guide.md) ve [görsel kaynaklar](../brand/assets.md) |
| Kaynak tazeliği ve istek yaşamı | [pdks-lifecycle](../../src/data/pdks-lifecycle.ts) istek paylaşımı, geç yanıtların elenmesi ve [kapanmış hafta önbelleği](../../src/data/closed-week-cache.ts); [pdks-state](../../src/data/pdks-state.ts) rapor tazeliği ve oturum durumları; [hata sözleşmesi](../pdks-errors.md#kullanıcı-davranışı) |
| PDKS hata sözleşmesi | [pdks-failure](../../src/lib/pdks-failure.ts): ortak sınıflandırma ve toparlanma; [hata sözleşmesi](../pdks-errors.md) taşıma, durum ve sunum sahiplerini açıklar |
| Telegram girdileri | [telegram-input](../../src/lib/telegram-input.ts): token ve kişisel sohbet kimliği biçimi; form, keşif ve sağlayıcı adaptörü aynı sahibi kullanır |
| Demo verisi ve saati | [Demo rehberi](../demo.md): veri, gezinti ve istemci sahipleri; canlı görünümle ortak hesaplar |
| Yemek menüsü | [Menü sözleşmesi](meal-menu.md): TRT kaynağı, 8 şehir seçimi, tarih sınırı, önbellek, kategori ayrıştırma ve yerel Stil A görsel kataloğu; [şehirler](../../src/lib/meals/cities.ts), [şehir tercihi](../../src/data/meal-city.ts), [sunucu](../../src/server/meals.ts), [sunum](../../src/lib/meals/presentation.ts), [normalizasyon](../../src/lib/meals/normalize.ts), [yerel görseller](../../src/lib/meals/images.ts), [görsel kancası](../../src/data/use-meal-images.ts) ve [modal](../../src/components/meals/menu-modal.tsx) |
| Resmî tatil güncellemesi | [Resmî tatil sözleşmesi](public-holidays.md#uzaktan-güncelleme): paket içi [katalog](../../src/domain/rules/public-holidays.json), GitHub ham JSON [sunucu adaptörü](../../src/server/public-holidays.ts), [API](../../src/app/api/public-holidays/route.ts) ve [istemci eşitleme](../../src/data/use-public-holidays.ts) |
| Bize Özel avantajlar | [Avantaj sözleşmesi](campaigns.md): TRT kampanya kaynağı, HTML temizleme, saatlik önbellek ve dinamik yükleme; [sunucu](../../src/server/campaigns.ts), [ayrıştırıcı](../../src/lib/campaigns/parser.ts) ve [sayfa/modal](../../src/components/campaigns/campaigns-page.tsx) |
| Yıllık izin | [Yıllık izin sözleşmesi](annual-leave.md): çok kaynaklı tembel oturum ve salt okunur okuma; [ortak sözleşme](../../src/server/annual-leave/contract.ts), [KKYS](../../src/server/annual-leave/kkys.ts), [AA Portalı](../../src/server/annual-leave/aa-portal.ts), [çözümleyici](../../src/server/annual-leave/resolver.ts), [API](../../src/app/api/annual-leave/route.ts), [yanıt doğrulayıcı](../../src/lib/annual-leave/response.ts), [veri kancası](../../src/data/use-annual-leave.ts), [gizlenen öneriler](../../src/data/annual-leave-dismissed.ts), [sayfa](../../src/components/annual-leave/annual-leave-page.tsx), [telegram-commands.ts](../../src/desktop/telegram-commands.ts) ve [install-notifications.ts](../../src/desktop/install-notifications.ts) |

`prepareReport` günlük özetleri, hedefleri ve geçiş analizini bir kez hazırlar; dönen fonksiyon saat değişiminde bugünün süre/Pofi sonucunu günceller. [DashboardView](../../src/components/dashboard/view.tsx), rapor/plan/İstanbul tarihi/tazelik değiştiğinde hazırlığı yeniler. [ReportContent](../../src/components/dashboard/report-content.tsx) güncel haftada canlı açık giriş varken saniyelik, diğer durumlarda dakikalık saatle çalışır; [Dashboard](../../src/components/dashboard.tsx) İstanbul gün değişimini yönetir; demo kendi sanal saatini sağlar. `presentReport` tek çağrıda aynı yolu kullanır. Sabit alanların korunması [rapor testleriyle](../../src/domain/report.test.ts) denetlenir.

## Kural değiştirirken

İlgili belgeden kod sahibine ve kullanan yerlere git; değişikliği o sahibinde uygula. Sözleşmeyi ve somut beklentili davranış testlerini birlikte güncelle. Belge/kod sahipliği kontrolü ve diğer kanıtlar [doğrulama rehberinde](../verification.md) açıklanır.
