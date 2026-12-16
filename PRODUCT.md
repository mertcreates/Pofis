# Pofis

<!-- impeccable:product-schema 1 -->

## Platform

web

Pofis web ve Electron masaüstü uygulaması olarak sunulur. Platformlar, kurulum, güncelleme ve kabul durumu [masaüstü rehberindedir](docs/desktop.md).

## Stack

Next.js + React + Bun. [Oturum mimarisi](docs/architecture/multi-user-sessions.md) · [Dağıtım](docs/deployment.md).

## Users

Kendi PDKS hesabıyla günlük ve haftalık mesaisini takip eden kullanıcılar.

## Product Purpose

Kişisel mesaiyi PDKS kayıtlarından hesaplayıp anlaşılır biçimde sunmak. Sistem sayısal gerçeği söyler; Pofi ona eşlik eder.

## Operating Context

Europe/Istanbul takvimi. Güncel haftada canlı tahmin, geçmiş haftalarda kayıtlı özet. Varsayılan plan pazartesi–cuma, toplam 40 saattir; kullanıcı planını değiştirebilir.

## Capabilities and Constraints

- Kişisel turnike kayıtlarından [kayıtlı süre](docs/rules/recorded-time.md), [anlık tahmin](docs/rules/duration.md) ve [kayıt bütünlüğü](docs/rules/record-status.md) gösterilir.
- Kullanıcı [mesai planında](docs/rules/work-plan.md) varsayılan şablonu, haftalık süreleri ve izinli günleri düzenler. Türkiye [resmî tatilleri ve arife günleri](docs/rules/public-holidays.md) haftalık hedefe otomatik yansır ve yeni uygulama sürümü beklemeden uzaktan güncellenebilir. Plan web'de tarayıcı profilinde, masaüstünde hesaba bağlı dosyada saklanır; gerçekleşen süre PDKS'den gelir.
- Kullanıcı **Haftalık toplam** kartında önceki günlerin açığını ve bu açığı bugün kapatabileceği [çıkış saatini](docs/rules/work-plan.md#açığı-bugün-kapatma-saati) görür.
- Kullanıcı **Planlama** sekmesinde raporda açık olan haftayı veya bağımsız bir yeni haftayı saatler üzerinden deneyebilir. Haftalık farkı görüp süreyi istediğinde dağıtır. Yeni hafta taslağı yeniden açıldığında kaldığı yerden devam eder. [Planlama kuralları](docs/rules/week-schedule.md).
- Her kullanıcı kendi PDKS hesabıyla giriş yapar ve yalnız kendi raporunu görür. [Oturum politikası](docs/rules/session-policy.md) ve [kaynak politikası](docs/rules/source-policy.md) kimlik, kalıcılık ve erişim sınırlarını yönetir.
- [Mesaim demosu](docs/demo.md), ortak ekran ve hesapları örnek kayıtlarla giriş gerektirmeden sunar.
- Kullanıcı [Görünüm](DESIGN.md#gezinme-ve-kontroller) menüsünden açık ve koyu modlar için ayrı seçilebilen 16 tema (çift modlu, koyu yan menülü açık ve koyu moda özel temalar) arasında anında geçiş yapar.
- Oturum açmış kullanıcı desteklenen 8 şehir için bugünün [yemek menüsünü](docs/rules/meal-menu.md), yerel yemek görsellerini ve Pofi yorumunu görüntüler.
- Oturum açmış kullanıcı [Bize Özel](docs/rules/campaigns.md) menüsünde çalışanlara özel güncel indirim ve avantajları tıklandığında dinamik olarak yükleyip filtreler ve detaylarını inceler.
- Oturum açmış kullanıcı [Yıllık izin](docs/rules/annual-leave.md) menüsünde hesabına uygun kurumsal kaynaktan (ÖHT/Memur için KKYS, AA için Yeni Medya Portalı) salt okunur yıllık izin özetini ve geçmişini görüntüler; izin planlayıcıyla yaklaşan uzun tatil fırsatlarını dener ve uygun onaylı ya da onay yolundaki izin tarihlerini kendi onayıyla [mesai planına](docs/rules/work-plan.md) ekleyebilir.
- Pofi [durumları](docs/rules/pofi.md), albüm, [not defteri ve günlük faaliyetleri](docs/pofi-notes.md) ve [sürprizleri](docs/rules/pofi-surprises.md) mesai ekranına eşlik eder.
- Masaüstü uygulaması pencere kapatılınca arka planda çalışır. Kullanıcının açtığı masaüstü ve kişisel Telegram kanalları [çıkış hedefini hatırlatır](docs/rules/notifications.md).
- Üretim web ve masaüstü sürümleri [GA4 kullanım ölçümünü](docs/analytics.md) kullanır. Hesap eşleştirmesi ayrı bir takma kimlikle yapılır; PDKS giriş bilgileri ve mesai kayıtları olay alanlarına eklenmez.

## Brand Commitments

Pofis / Pofi / “Mesaiye biraz Pofi”. Özgün karakter ve [ton rehberi](docs/brand/pofi-tone-guide.md) korunur. Görsel roller ve etkileşimler [DESIGN](DESIGN.md), etkin dosyalar [görsel kaynaklar](docs/brand/assets.md) sahibindedir.

## Evidence on Hand

Davranış sözleşmeleri [kural belgelerinde](docs/rules/README.md), kabul durumu ve tekrarlanabilir kontroller [doğrulama rehberinde](docs/verification.md), açık geliştirme işleri [görev listesinde](tasks/todo.md) tutulur.

## Product Principles

Veri dürüstlüğü, düşük bilişsel yük, açık modül sahipliği ve gözlenen bilgiye dayalı doğal Türkçe. Güncel davranış kural belgeleriyle, arayüz DESIGN ile yönetilir. Uygulama kodu açık sınırlar, okunabilir akış ve bağımsız davranış testleriyle geliştirilir.
