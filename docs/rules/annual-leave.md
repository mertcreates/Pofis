# Yıllık izin durumu (KKYS ve AA Portalı)

[Kural haritası](README.md) · [Terimler](../../GLOSSARY.md) · [ADR 0001](../adr/0001-lazy-isolated-kkys-session.md) · [ADR 0002](../adr/0002-multi-source-annual-leave-providers.md)

## Tek sahip

[src/domain/rules/annual-leave.ts](../../src/domain/rules/annual-leave.ts)

Arayüz: `ANNUAL_LEAVE_SOURCES`, `isAnnualLeaveSourceId`, `parseKkysDate`, `parseKkysNumber`, `classifyLeaveStatus`, `calendarSpanDays`, `isBulkLeaveAdjustment`, `isAnnualLeaveType`, `hasEntitlementMilestone`, `shouldShowOtherBalances`, `shouldShowUnionLeave`, `shouldShowCompTime`, `totalRemainingLeaveDays`, `totalRemainingAfterPlannedDays`, `simulateAnnualLeaveRange`, `summarizeHolidayNames`, `findUpcomingBridgeOpportunities`, `summarizeAnnualLeaveYear`, `recordMatchesMonth`, `findNextUpcomingLeave`, `collectActiveRecordDates`, `getRecordPlanState`, `buildLeavePlanSuggestions`, `findStalePlanLeaves`, `applyLeaveDatesToPlans`, `removeLeaveDatesFromPlans`.

## Kaynaklar ve oturum sınırları

`ANNUAL_LEAVE_SOURCES` iki kapalı kaynağı tanımlar (`"kkys" | "aa-portal"`):

| Kaynak | Origin | İstek zaman aşımı | Önbellek | En fazla sayfa / yönlendirme |
| --- | --- | --- | --- | --- |
| `kkys` (ÖHT / Memur) | `https://kkys.trt.net.tr` | 30 saniye | 15 dakika / İstanbul günü | 20 / 6 |
| `aa-portal` (AA) | `https://yenimedya.trt.net.tr` | 20 saniye | 15 dakika / İstanbul günü | 20 / 4 |

- **Tembel ve yalıtılmış bağlantı:** Yıllık izin oturumu PDKS girişinde açılmaz; yalnız kullanıcı **Yıllık izin** menüsünü açtığında kurulur ([ADR 0001](../adr/0001-lazy-isolated-kkys-session.md), [ADR 0002](../adr/0002-multi-source-annual-leave-providers.md)). Yıllık izin verisi sayfa açılışında ve **Yenile** eyleminde okunur; oturum ortak **Bağlantıyı kes** eylemiyle sonlanır. Herhangi bir kaynak hatası (`LEAVE_AUTH_FAILED`, `LEAVE_ACCOUNT_MISMATCH`, `LEAVE_WRONG_SOURCE`, `LEAVE_UNASSIGNED_ORGANIZATION`, `LEAVE_SESSION_EXPIRED`, `LEAVE_MAINTENANCE`, `LEAVE_UNAVAILABLE`, `LEAVE_SOURCE_CHANGED`) aktif PDKS oturumunu kapatmaz ve masaüstündeki `remembered-session.bin` kaydını silmez.
- **Otomatik kaynak algılama ve saklama ([resolver.ts](../../src/server/annual-leave/resolver.ts), [source-store.ts](../../src/server/annual-leave/source-store.ts)):** İlk bağlantıda önce KKYS denenir; başarılıysa `accountKey → "kkys"` kaydedilir. Yalnız `LEAVE_AUTH_FAILED` veya boş kimlikli `LEAVE_WRONG_SOURCE` durumunda AA Portalı denenir; başarılıysa `accountKey → "aa-portal"` `annual-leave-sources.json` dosyasına kaydedilir (parola/PII yazılmaz). Kadro geçişinde `LEAVE_WRONG_SOURCE` alınırsa diğer kaynak otomatik denenip eşleme güncellenir.
- **KKYS doğrulaması ([kkys.ts](../../src/server/annual-leave/kkys.ts)):** `login.aspx` formunu denetler, `POST /login.aspx/LogIn` ile giriş yapar ve `home.aspx` kullanıcı adının giriş adıyla eşleştiğini doğrular. `LeaveStatus.Show` yanıtındaki `Sicil` değeri sunucuda tutulup `MyLeaveDemandsCollection.Show` satırlarının `Sicil Numarası` sütunuyla karşılaştırılır; uyumsuzluk `LEAVE_SOURCE_CHANGED` üretir.
- **AA Portalı doğrulaması ([aa-portal.ts](../../src/server/annual-leave/aa-portal.ts)):** `GET /api/auth/csrf` ve `POST /api/auth/callback/credentials` (`@trt.net.tr` kurumsal e-posta) ile oturum açar; `/leaves` ve sayfalı `/api/leaves` yanıtlarını paralel okur. `/izin-bilgilendirme` yönlendirmesi `LEAVE_WRONG_SOURCE`, `/profile` yönlendirmesi `LEAVE_UNASSIGNED_ORGANIZATION`, bakım modu `LEAVE_MAINTENANCE` üretir. Bakiyeler RSC Flight yükünden okunup `PrimaryLeaveBalanceCard` HTML çıktısıyla çapraz doğrulanır; her kayıt `userId.email` ile doğrulanır ve boş kayıt listesinde `/profile` üzerinden kimlik teyit edilir.
- **Ortak taşıma ve önbellek ([shared.ts](../../src/server/annual-leave/shared.ts), [contract.ts](../../src/server/annual-leave/contract.ts)):** Tüm kaynaklar FIFO istek kuyruğu, çok aboneli single-flight birleştirme, `AbortSignal` iptali ve 15 dakikalık/İstanbul gün değişimli oturum içi önbelleği paylaşır; disk kalıcılığı yapılmaz.

## Gösterim, izin planlayıcı ve Mesai planı önerileri

- **Birleşik kullanılabilir izin, ikincil haklar ve eksi bakiye:** `totalRemainingLeaveDays` ve `totalRemainingAfterPlannedDays` yıllık izne pozitif sendikal izni ekler; AA Portalı'nda izin verilen negatif (avans) bakiyeler de hesaplamalara dâhil edilir. Yaklaşan izin veya `hasEntitlementMilestone` `true` olduğunda özet yanında sağ kart gösterilir (ikisi de yoksa sağ kart gizlenir); **Telafi izni** veya `otherBalances` (`shouldShowOtherBalances`) yalnızca aktif değer varsa bakiye kartı altında satır içi olarak gösterilir.
- **İzin planlayıcı ve uzun tatil fırsatları:** İzin planla modalı açılışta hafta sonu, tam resmî tatil ve aktif izin günlerini atlayarak bir sonraki ilk müsait iş gününü (`resolveDefaultPlannerRange`) seçili getirir; uzun tatil fırsatları ise yan listede tek tıkla denenebilir. `simulateAnnualLeaveRange` en fazla 180 günlük bir aralığı [resmî tatiller](public-holidays.md), varsayılan çalışma şablonu ve `totalRemainingAfterPlannedDays` bakiyesine göre değerlendirir; `findUpcomingBridgeOpportunities` yalnız iki ucu tatil/hafta sonuna bağlı gerçek köprüleri ve `0,5` günlük arife tamamlamalarını (Cuma/Pazartesi tatillerine eklenen tekil 1 günlük hafta sonu uzatmaları hariç, çakışan kümelerden yinelenecek aralıkları tekilleştirerek) çıkarır. Görünüm `usePublicHolidaysVersion()` üzerinden uzaktan gelen tatil güncellemelerini anlık yansıtır.
- **Yıllık dağılım, ay filtresi ve geçmiş görünümü:** `summarizeAnnualLeaveYear` ve `recordMatchesMonth` etkin ve devir olmayan kayıtları kullanır; `isAnnualLeaveType(leaveType, leaveTypeCode)` önce `leaveTypeCode === "ANNUAL"` değerini, yoksa Türkçe ad eşlemesini denetler. AA Portalı'ndaki `CANCEL_PENDING` (`İptal onayı bekliyor`) kayıtları `"cancel-pending"` olarak sınıflandırılır; etkin izin özetlerinde yer alır, planda işaretliyse **Plandan çıkar** eylemi sunar ve yeni **Mesai planı** önerisi oluşturmaz. `findNextUpcomingLeave` ve `getRecordPlanState` satır içi plan durumunu belirler.
- **İptal/Reddedilen kayıtlar:** `İptal Edildi` ve `Reddedildi` kayıtları geçmiş listesinde varsayılan olarak gizlidir; planda kalmış tarihler için `findStalePlanLeaves` uyarı paneli ve **Plandan çıkar** eylemi sunar.
- **Mesai planına ekleme ve geri çıkarma:** `buildLeavePlanSuggestions`, `applyLeaveDatesToPlans` ve `removeLeaveDatesFromPlans` tüm kaynaklarda onaylı ve onay yolundaki tam gün ve tek günlük yarım gün (`0,5`) izinleri çok haftalı olarak [mesai planıyla](work-plan.md) eşitler; normal iş günlerini yarım gün izin (`halfLeaveDays`), arife günlerindeki `0,5` günlük izinleri tam gün olarak işaretler ve çıkarırken çalışma/arife varsayılanlarını korur.
- **Demo ve senaryo modu:** [Demo adaptörü](../../src/demo/annual-leave.ts) (`kkys` ve `aa-portal` verileriyle) ve [paketli senaryo runtime'ı](../../src/desktop/scenario-runtime.ts) gerçek istek göndermeden aynı arayüzü sunar.

## API ve istemci sahipleri

- [GET /api/annual-leave](../../src/app/api/annual-leave/route.ts), [POST /api/annual-leave/connect](../../src/app/api/annual-leave/connect/route.ts)
- [Oturum yöneticisi](../../src/server/session-manager.js), [PDKS adaptörü](../../src/server/pdks.js)
- [Yanıt doğrulayıcı](../../src/lib/annual-leave/response.ts), [veri kancası](../../src/data/use-annual-leave.ts), [gizlenen öneri deposu](../../src/data/annual-leave-dismissed.ts)
- [AnnualLeavePage](../../src/components/annual-leave/annual-leave-page.tsx), [LeaveDatePicker](../../src/components/annual-leave/leave-date-picker.tsx), [biçim yardımcıları](../../src/components/annual-leave/format.ts)

## Testler

- [Kural testleri](../../src/domain/rules/annual-leave.test.ts)
- [Ortak sağlayıcı sözleşme testleri](../../src/server/annual-leave/provider-contract.test.ts)
- [KKYS adaptör testleri](../../src/server/annual-leave/kkys.test.ts) · [AA Portalı adaptör testleri](../../src/server/annual-leave/aa-portal.test.ts) · [Kaynak çözümleyici testleri](../../src/server/annual-leave/resolver.test.ts)
- [API ve oturum yalıtım testleri](../../src/server/annual-leave-route.test.ts)
- [Masaüstü hatırlama testleri](../../src/desktop/remembered-session.test.ts)
- [Arayüz testleri](../../src/components/annual-leave/annual-leave-page.test.tsx)
