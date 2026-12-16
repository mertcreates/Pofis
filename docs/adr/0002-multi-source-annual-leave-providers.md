# Çok kaynaklı yıllık izin sağlayıcıları (KKYS ve AA Portalı)

Pofis, iki farklı çalışan grubunun yıllık izin verilerini ortak **Yıllık izin** ekranında sunar: **ÖHT / Memur** personeli için KKYS (`https://kkys.trt.net.tr`) ve **AA** personeli için Yeni Medya AA Portalı (`https://yenimedya.trt.net.tr`). [ADR 0001](0001-lazy-isolated-kkys-session.md) ile belirlenen tembel bağlantı ve PDKS oturum yalıtımı her iki kaynak için aynen korunur.

## Bağlam ve kısıtlar

- AA Portalı deposu (`trtworld/web-intranet-portal`) değiştirilmeden ve ayrı servis/veritabanı kurulmadan çalışılmalıdır.
- AA Portalı'nın izin bakiyeleri (`/leaves`) ve izin kayıtları (`/api/leaves`) doğrudan kendi PostgreSQL veritabanında tutulur; arkasında ayrı bir İK API'si yoktur.
- AA Portalı'nın `user-sync` akışı, daha önce sistemde kaydı olmayan `@trt.net.tr` kullanıcıları ilk kez giriş yaptığında veritabanında `organizationCode: "UNASSIGNED"` ile yeni kullanıcı oluşturur; bu nedenle ÖHT kullanıcılarının şifrelerini körü körüne AA Portalı'na göndermek hem veritabanı kirliliği hem de yanlış parolada çift Active Directory denemesi yaratırdı.

## Kararlar

- **Ortak derin modül dikişi ([contract.ts](../../src/server/annual-leave/contract.ts)):** Dış katmanlar ([session-manager.js](../../src/server/session-manager.js), API route'ları ve arayüz) yalnızca `AnnualLeaveProvider` arayüzü, `AnnualLeaveData` modeli ve kaynak-bağımsız `LEAVE_*` hata kodlarıyla konuşur. Queue, 15 dakikalık/günlük önbellek, single-flight birleştirme ve güvenli çerez/zaman aşımı altyapısı [shared.ts](../../src/server/annual-leave/shared.ts) içinde toplanır.
- **AA Portalı sıfır-dokunuş okuması ([aa-portal.ts](../../src/server/annual-leave/aa-portal.ts)):** NextAuth v4 CSRF + Credentials akışıyla oturum açılır; `/leaves` (`307 /izin-bilgilendirme` veya `/profile` yönlendirmeleri dâhil) ve sayfalı `/api/leaves` JSON ucu paralel okunur. Yıllık ve diğer bakiyeler Next.js RSC Flight verisinden çıkarılıp `PrimaryLeaveBalanceCard` HTML çıktısıyla çapraz doğrulanır (Flight yapısı değişirse DOM yedek okuyucu devralır). Her kayıt oturumdaki kurumsal e-postaya (`userId.email`) göre sunucuda doğrulanır; boş listede `/profile` üzerinden kimlik teyit edilir.
- **Tek seferlik otomatik algılama ve hesap bazlı saklama ([resolver.ts](../../src/server/annual-leave/resolver.ts), [source-store.ts](../../src/server/annual-leave/source-store.ts)):**
  - Bilinmeyen bir `accountKey` ilk kez bağlanırken önce **KKYS** denenir.
  - KKYS başarılı olursa `accountKey → "kkys"` kaydedilir; **AA Portalı'na hiç istek atılmaz**.
  - KKYS geçici/ağ hatası (`LEAVE_UNAVAILABLE`) verirse durulur; yalnız `LEAVE_AUTH_FAILED` veya boş kimlikli `LEAVE_WRONG_SOURCE` durumunda **AA Portalı** denenir ve başarılı olursa `accountKey → "aa-portal"` kalıcı olarak (`annual-leave-sources.json`) saklanır.
  - Kayıtlı kaynak varken yalnız o kaynağa istek gönderilir; kadro geçişinde kaynak `LEAVE_WRONG_SOURCE` döndürürse diğer kaynak otomatik denenip eşleme güncellenir.
- **Dürüst veri temsili:** AA Portalı’nın sunmadığı kıdem yılı, sonraki hak ediş tarihi ve KKYS planlanan gün alanları `null` taşır; arayüz hak ediş kartını yalnızca veri varken çizer, avans/negatif bakiyeyi ve `CANCEL_PENDING` (`İptal onayı bekliyor`) durumunu destekler.

## Sonuçlar

- Kullanıcı masaüstünde (*Beni hatırla* açık) ilk açılışta otomatik olarak kendi kaynağına bağlanır; sonraki açılışlarda doğrudan kayıtlı kaynağa tek istek atar.
- Yeni bir izin kaynağı eklemek yalnızca yeni bir `AnnualLeaveProvider` adaptörü yazmayı gerektirir.
