# KKYS oturumunun tembel ve PDKS'den yalıtılmış yönetimi

> **Güncelleme ([ADR 0002](0002-multi-source-annual-leave-providers.md)):** Çok kaynaklı yıllık izin yapısı eklendikten sonra buradaki tembel oturum ve PDKS yalıtımı kuralları hem **KKYS** (ÖHT/Memur) hem **AA Portalı** (AA) için ortak `LEAVE_*` hata sözleşmesiyle uygulanır. Doğrulanmış kişisel Telegram sohbetinden `/izin` komutu göndermek de **Yıllık izin** sayfasını açmak gibi açık kullanıcı niyeti sayılır; arka planda kendiliğinden bağlantı kurulmaz.

Pofis, KKYS'den (`https://kkys.trt.net.tr`) salt okunur **Yıllık izin durumu** okumak için PDKS'den ayrı bir oturum açar; ancak bu oturumu PDKS giriş anında değil, yalnız kullanıcı **Yıllık izin** sayfasını açtığında veya doğrulanmış kişisel Telegram sohbetinden `/izin` komutu gönderdiğinde tembel (istek anında) kurar ve PDKS oturumundan yalıtık yönetir. Böylece PDKS giriş hızı, kararlılığı ve Active Directory hesap güvenliği KKYS'ye bağımlı hâle gelmez.

## Değerlendirilen seçenekler

- **PDKS girişi sonrası otomatik KKYS bağlantısı:** Web ve hatırlamasız masaüstünde ikinci kez parola istemezdi; ancak kullanıcı izin sayfasını hiç açmasa bile her Pofis girişinde KKYS'ye ek ağ isteği ve gecikme ekler, KKYS kesintisinde giriş deneyimini kırılganlaştırır. PDKS doğrulaması tamamlanmadan paralel deneme ise yanlış parolada kurumsal hesap kilidi riskini ikiye katlar.
- **Yalnız masaüstü ve Beni hatırla:** Web ve hatırlamasız masaüstü kullanıcılarını özellik dışında bırakırdı.
- **KKYS için arka plan keepalive:** Yıllık izin verisi gün içinde nadiren değiştiği hâlde KKYS'ye gereksiz periyodik istek üretirdi.

## Sonuçlar

- **PDKS yalıtımı:** KKYS ağ hatası, kesintisi veya `AUTH_FAILED` yanıtı hiçbir koşulda aktif PDKS oturumunu kapatmaz ve masaüstündeki şifreli `remembered-session.bin` kaydını silmez.
- **Masaüstü (Beni hatırla açık):** Menüden **Yıllık izin** sayfasını açmak veya Telegram’da `/izin` göndermek açık kullanıcı niyeti sayılır; kayıtlı kurumsal bilgilerle yıllık izin oturumu açılır ve oturum düştüğünde yeniden bağlanılır. `/izin` akışında kimlik veya kaynak eşleşme hatası (`LEAVE_AUTH_FAILED`, `LEAVE_ACCOUNT_MISMATCH`, `LEAVE_WRONG_SOURCE`, `LEAVE_UNASSIGNED_ORGANIZATION`) alınırsa tekrarlanan `/izin` komutlarının aynı hatalı girişi yineleyip hesap kilitlemesini önlemek için bellek içi otomatik bağlantı kilidi açılır; kullanıcı yeniden giriş yaptığında, bağlantıyı kestiğinde veya **Yıllık izin** ekranından başarıyla bağlandığında sıfırlanır. Giriş ekranındaki **Beni hatırla** açıklaması PDKS ve yıllık izin kapsamını açıkça belirtir.
- **Web ve hatırlamasız masaüstü:** **Yıllık izin** ilk açıldığında tek seferlik parola onayı istenir. Uzantısız kurumsal giriş adı parola olmadan yerel v1 oturum dosyasında `loginName` alanında tutulur ve süreç belleğinde `WeakMap` ile taşınır; sunucu yeniden başlatılıp oturum diskten geri yüklendiğinde `self.accountKey` ile doğrulanarak yalnız şifre istenmesini sağlar. `loginName` içermeyen eski veya uyumsuz oturum kayıtlarında kullanıcı adı da istenir ve doğrulanan ad oturum kaydına geri yazılır. Her durumda aktif PDKS oturumunun **Hesap anahtarı** (`accountKey`) ile eşleşme zorunludur.
- **Önbellek ve tazelik:** KKYS için arka plan keepalive çalıştırılmaz; veri sayfa açılışında ve **Yenile** eyleminde çekilir, oturum içinde 15 dakika veya İstanbul gün değişimine kadar önbelleklenir.
- **Kapsam sınırı:** Yalnız oturumu açan kullanıcının kendi verisi okunur (`Sicil` yalnız sunucu doğrulamasında tutulur, arayüzde gösterilmez; sendikal izin yalnız `0`'dan büyükse yıllık izin toplamı ve kırılımıyla birlikte gösterilir). Onaylı ve **Onay Yolunda** izin tarihleri yerel mesai planına otomatik yazılmaz; yalnızca kullanıcı onayıyla **İzinli gün** önerisi olarak sunulur.
