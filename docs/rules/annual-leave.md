# Yıllık izin durumu (KKYS)

[Kural haritası](README.md) · [Terimler](../../GLOSSARY.md) · [ADR 0001](../adr/0001-lazy-isolated-kkys-session.md)

## Tek sahip

[src/domain/rules/annual-leave.ts](../../src/domain/rules/annual-leave.ts)

Arayüz: `KKYS_POLICY`, `parseKkysDate`, `parseKkysNumber`, `classifyLeaveStatus`, `calendarSpanDays`, `isBulkLeaveAdjustment`, `isAnnualLeaveType`, `shouldShowUnionLeave`, `shouldShowCompTime`, `totalRemainingLeaveDays`, `totalRemainingAfterPlannedDays`, `simulateAnnualLeaveRange`, `findUpcomingBridgeOpportunities`, `summarizeAnnualLeaveYear`, `recordMatchesMonth`, `findNextUpcomingLeave`, `collectActiveRecordDates`, `getRecordPlanState`, `buildLeavePlanSuggestions`, `findStalePlanLeaves`, `applyLeaveDatesToPlans`, `removeLeaveDatesFromPlans`.

## Kaynak ve oturum sınırları

`KKYS_POLICY` değerleri:

| Ayar | Değer |
| --- | --- |
| Kaynak origin | `https://kkys.trt.net.tr` |
| HTTP isteği zaman aşımı | 30 saniye |
| Oturum içi önbellek | 15 dakika (veya İstanbul gün değişimi) |
| En fazla sayfa / yönlendirme | 20 / 6 |

- **Tembel ve yalıtılmış bağlantı:** KKYS oturumu PDKS girişinde açılmaz; yalnız kullanıcı **Yıllık izin** menüsünü açtığında kurulur ([ADR 0001](../adr/0001-lazy-isolated-kkys-session.md)). KKYS için arka plan keepalive çalıştırılmaz ve arayüzde ayrı KKYS bağlantısını kes düğmesi sunulmaz; oturum ortak **Bağlantıyı kes** eylemiyle temizlenir. Herhangi bir KKYS hatası (`KKYS_AUTH_FAILED`, `KKYS_ACCOUNT_MISMATCH`, `KKYS_SESSION_EXPIRED`, `KKYS_UNAVAILABLE`, `KKYS_SOURCE_CHANGED`) aktif PDKS oturumunu kapatmaz ve masaüstündeki `remembered-session.bin` kaydını silmez.
- **Giriş ve kimlik doğrulama:** [KKYS adaptörü](../../src/server/kkys.ts) `login.aspx` formunu (`chkLdap` varsayılanı ve captcha yokluğu) denetler, `POST /login.aspx/LogIn` ile giriş yapar ve `home.aspx` üzerinden dönen kullanıcı adının giriş adıyla eşleştiğini doğrular. Web veya **Beni hatırla** kapalı masaüstünde kullanıcı adı ayrıca verilirse aktif PDKS oturumunun [hesap anahtarıyla](account-identity.md) eşleşmesi zorunludur; uzantısız kullanıcı adı `PdksClient` nesnesine veya disk oturum dosyasına yazılmadan yalnızca sunucu süreç belleğinde tutulur (diskten geri yüklenen oturumlarda kullanıcı adı + şifre istenir).
- **Yalnız kendi kaydı:** `LeaveStatus.Show` yanıtındaki `Sicil` değeri sunucu içinde okunup `MyLeaveDemandsCollection.Show` grid'indeki her satırın `Sicil Numarası` sütunuyla karşılaştırılır; uyumsuzluk `KKYS_SOURCE_CHANGED` üretir. `Sicil` değeri istemci API yanıtına eklenmez.
- **Paralel veri okuma ve tek geçişli ayrıştırma:** Oturum ve kimlik doğrulaması sonrası `LeaveStatus.Show` ve `MyLeaveDemandsCollection.Show` ilk sayfa `GET` istekleri paralel başlatılır (bir taraf başarısız olursa eş isteğin sinyali iptal edilir) ve ortak tek geçişli `htmlparser2` tarayıcılarıyla ([html-parse.ts](../../src/server/html-parse.ts)) ayrıştırılır; sayfalama callback'leri sıralı durum zincirini korur ve API serileştirme yolu `clone: false` kullanabilir. Ön yükleme veya disk kalıcılığı yapılmaz ([ADR 0001](../adr/0001-lazy-isolated-kkys-session.md)).

## Gösterim, izin planlayıcı ve Mesai planı önerileri

- **Birleşik kullanılabilir izin ve ikincil haklar:** `totalRemainingLeaveDays` ve `totalRemainingAfterPlannedDays` yıllık izne pozitif sendikal izni (`unionLeaveRemainingDays`) ekler; arayüz sendikal izni ayrı alt kart yerine ana kalan toplamı ve `X yıllık + Y sendikal` kırılımıyla birlikte gösterir, **Telafi izni** ise yalnız `earnedDays > 0 || usedDays > 0` olduğunda alt kartta açılır.
- **İzin planlayıcı ve uzun tatil fırsatları:** `simulateAnnualLeaveRange` en fazla 180 günlük bir aralığı [resmî tatiller](public-holidays.md), varsayılan çalışma şablonu ve `totalRemainingAfterPlannedDays` bakiyesine göre değerlendirir: hafta sonu ve kapalı günleri düşer, yarım gün arifeleri `0,5` gün sayar, bitişik tatil/hafta sonlarını en fazla 14 gün öne/arkaya genişleterek toplam tatil aralığını ve gün türlerini hesaplar, kapsam dışındaki yıllar için bilgi notu üretir. `findUpcomingBridgeOpportunities` önümüzdeki 366 gün içindeki tatil kümelerinde `0,5–3` iş günü izinle en az 4 günlük (ve oran ≥ 3) tatil fırsatlarını bulur; 8+ gün ve en fazla `2,5` gün izin gerektiren tam bayram dönemlerini öne alır (**Az izinle uzun tatiller**). Görünüm `usePublicHolidaysVersion()` üzerinden uzaktan gelen tatil güncellemelerini anlık yansıtır.
- **Yıllık dağılım, ay filtresi ve geçmiş görünümü:** `summarizeAnnualLeaveYear` aktif ve devir olmayan kayıtları `annualDays`, `otherDays` ve 12 aylık diziye böler; `recordMatchesMonth` aylık şerit tıklamasını süzmek için aynı etkin kayıt ölçütünü kullanır. `isAnnualLeaveType` yıllık ve yıllık dışı kayıtları ayırır; geçmiş tablosunda ek `Yıllık izinden düşmez` satır altı metni gösterilmez ve `Talep:` bilgisi yalnızca onay bekleyen kayıtlarda görünür. `findNextUpcomingLeave` sürmekte olan veya sıradaki aktif kaydı, `getRecordPlanState` ise ilgili kaydın **Mesai planı** durumunu belirler.
- **İptal/Reddedilen kayıtlar:** `İptal Edildi` ve `Reddedildi` kayıtları geçmiş listesinde varsayılan olarak gizlidir ve **İptal edilenleri göster** anahtarıyla açılır; asla **Mesai planı** önerisi üretmez. Ancak önceden **Mesai planı** içine eklenmiş kişisel izin tarihleri varsa (`activeDates` içinde başka etkin bir kayıtla kaplı olmayan günler için), `findStalePlanLeaves` bu durumu **Yıllık izin** ekranında uyarı paneli ve geçmiş satırında tek tıkla **Plandan çıkar** eylemiyle gösterir; plan sessizce otomatik değiştirilmez.
- **Mesai planına ekleme ve geri çıkarma:** `buildLeavePlanSuggestions` yalnızca güncel haftadan (`weekStart(today)`) itibaren bitişi bugünün haftasında veya sonrasında olan, tam gün (`days >= 0.99`), devir olmayan (`!isBulkAdjustment`), hem `Onaylandı` hem de `Onay Yolunda` kayıtları değerlendirir. Hafta sonları, şablonda kapalı günler, tam [resmî tatiller](public-holidays.md), planda zaten **İzinli gün** işaretli günler, manuel kilitli günler, PDKS geçişi nedeniyle kilitlenmiş tamamlanmış günler ve kullanıcı tarafından gizlenmiş (`dismissedIds`) kayıtlar elenir. Onaylanan tarihler `applyLeaveDatesToPlans` ile ilgili haftaların [mesai planına](work-plan.md) uygulanır; güncel haftadaki PDKS kilitleri ve tamamlanma işaretleri korunur. Eklenen veya çakışan tarihler kullanıcı tarafından **Plandan çıkar** ya da geçici **Geri al** eylemiyle `removeLeaveDatesFromPlans` (`clearConflictingLeaveDays`) üzerinden çok haftalı olarak geri alınabilir: tam resmî tatiller korunur, arife günleri `half` varsayılanına döner, kullanıcı kilitli ve diğer tamamlanmış günler korunur.
- **Demo ve senaryo modu:** [Demo adaptörü](../../src/demo/annual-leave.ts) ve [paketli senaryo runtime'ı](../../src/desktop/scenario-runtime.ts) gerçek KKYS isteği göndermeden aynı arayüzü örnek verilerle sunar.

## API ve istemci sahipleri

- [GET /api/annual-leave](../../src/app/api/annual-leave/route.ts), [POST /api/annual-leave/connect](../../src/app/api/annual-leave/connect/route.ts)
- [Oturum yöneticisi](../../src/server/session-manager.js), [PDKS adaptörü](../../src/server/pdks.js)
- [Yanıt doğrulayıcı](../../src/lib/annual-leave/response.ts), [veri kancası](../../src/data/use-annual-leave.ts), [gizlenen öneri deposu](../../src/data/annual-leave-dismissed.ts)
- [AnnualLeavePage](../../src/components/annual-leave/annual-leave-page.tsx), [LeaveDatePicker](../../src/components/annual-leave/leave-date-picker.tsx), [biçim yardımcıları](../../src/components/annual-leave/format.ts)

## Testler

- [Kural testleri](../../src/domain/rules/annual-leave.test.ts)
- [KKYS adaptör testleri](../../src/server/kkys.test.ts)
- [API ve oturum yalıtım testleri](../../src/server/annual-leave-route.test.ts)
- [Masaüstü hatırlama testleri](../../src/desktop/remembered-session.test.ts)
- [Arayüz testleri](../../src/components/annual-leave/annual-leave-page.test.tsx)
