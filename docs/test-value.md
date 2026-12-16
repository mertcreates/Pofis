# Test değeri ve bakım maliyeti

Testler yanlış hesap, veri kaybı, hesaplar arası sızıntı ve bozuk kullanıcı akışlarını yakalamalıdır. Çalıştırma komutları ve kabul zincirleri [doğrulama rehberinde](verification.md), davranışların sahipleri [kural haritasındadır](rules/README.md).

## Test eklerken veya sadeleştirirken

1. Korunan davranışı ve yanlış sonuçta hangi beklentinin başarısız olacağını belirleyin. Beklenen sonucu sözleşmedeki somut senaryodan alın.
2. Gerçek üretim fonksiyonunu veya bileşenini çalıştırın; fixture yalnız dış bağımlılığı sağlasın.
3. Tekrarı kaldırırken aynı riski koruyan testi gösterin. Farklı sınır, hata yolu, tüketici ve kalıcılık aşamalarını ayrı değerlendirin.
4. Kullanıcı akışlarında görünür durum ve eylem sonuçlarını sınayın. İç sınıf, ikon veya çocuk düğüm sayısını yalnız kullanıcı sözleşmesi gerektiriyorsa sabitleyin.
5. Veri tablolarını ve geniş koleksiyon denetimlerini ayrı küçük `test.each` veya döngü içi `expect()` çağrıları yerine bağlamlı ihlal toplayıcılarıyla (`expect(issues).toEqual([])`) senaryo testlerinde gruplayın; kapsamı azaltmadan test ve `expect()` gürültüsünü önleyin.

Test kapsamını risk ve davranış üzerinden değerlendirin. Aynı yardımcıya yönelen hesap, adaptör ve kalıcılık testleri farklı hataları yakalayabilir.

## Yasaklanan totolojik testler

Davranışı doğrulamayıp kendi kendisini, sabitleri veya yalnızca test içi yardımcıları sınayan birim testler yasaktır:

- Aynı ifadeyi kendisiyle veya sabit literalleri sınayan beklentiler (`expect(x).toBe(x)`, `expect(true).toBe(true)`, `expect.anything()`).
- Beklentisiz veya yalnızca zayıf doğrulama içeren testler (yalnız `.not.toThrow()`, `.toBeDefined()`, `.toBeTruthy()`, `.toBeFalsy()`).
- Hata fırlatılmazsa sessizce geçen korumasız `try/catch` blokları ve yalnızca üretim geri çağrısının içine gizlenmiş `expect()` çağrıları.
- İçe aktarılan üretim kodunu veya gerçek alt süreci çalıştırmayıp yalnızca test dosyasında tanımlı yerel yardımcıyı sınayan testler.

Bu kurallar [totoloji denetleyicisi](../scripts/electron/tautology-guard.cjs) ve [totoloji kapısı](../src/tautology-guard.test.ts) tarafından `bun test` ve `bun run test:all` içinde otomatik denetlenir.

## Korunan riskler

| Alan | Davranış ve test sahibi |
| --- | --- |
| Mesai ve plan | [Plan](../src/domain/rules/work-plan.test.ts), [saniyeli hesaplar](../src/domain/rules/work-plan-audit.test.ts), [kilitler](../src/domain/rules/work-plan-locks.test.ts), [izin](../src/domain/rules/work-plan-leave.test.ts), [açık günler](../src/domain/rules/work-plan-open-days.test.ts), [fazla süre](../src/domain/rules/work-plan-surplus.test.ts) |
| Kayıt ve rapor | [Turnike özeti](../src/domain/rules/recorded-time.test.ts), [kayıt durumu](../src/domain/rules/record-status.test.ts), [rapor tüketimi](../src/domain/report.test.ts) |
| Ortak kural sahipliği | [Mimari sınırlar](../src/domain/rules/rules.test.ts), [politika tüketicileri](../src/domain/rules/policy-consumers.test.ts), [adaptörler](../src/domain/rules/policy-adapters.test.ts) |
| Oturum ve kaynak | [Hesap izolasyonu](../src/server/session-manager.test.js), [disk kaydı](../src/server/session-storage.test.js), [eşzamanlı istekler](../src/server/pdks-concurrency.test.js), [HTTP akışı](../src/server/routes.test.js) |
| İstemci yaşam döngüsü | [Yanıt yarışları ve temizleme](../src/data/pdks-lifecycle.test.ts), [durum geçişleri](../src/data/pdks-state.test.ts), [plan depolama](../src/data/work-plans.test.ts) |
| Yemek menüsü ve görselleri | [API](../src/server/meals-route.test.ts), [kaynak adaptörü](../src/server/meals.test.ts), [istemci doğrulama](../src/lib/meals/response.test.ts), [sunum](../src/lib/meals/presentation.test.ts), [normalizasyon](../src/lib/meals/normalize.test.ts), [yerel katalog](../src/lib/meals/images.test.ts), [şehir tercihi](../src/data/meal-city.test.ts), [modal](../src/components/meals/menu-modal.test.tsx) |
| Ölçüm | [GA4 veri alanları](../src/lib/analytics.test.ts) |
| Tema ve görünüm | [Tema motoru ve WCAG denetimi](../src/lib/theme/theme.test.ts), [Görünüm seçici](../src/components/shell/theme-switch.test.tsx) |
| Masaüstü güven sınırları | [Pencere ve IPC](../electron/mini-window.test.cjs), [izinler](../electron/permissions.test.cjs), [taşıma](../electron/transport.test.cjs), [bildirim zamanı ve hesap ayrımı](../src/desktop/notification-runtime.test.ts) |
| Paketleme ve kurulum | [Arşiv sınırları](../scripts/electron/install-archive.test.cjs), [süreç temizliği](../scripts/electron/ci-processes.test.cjs), [kurulumda kapanış](../scripts/electron/install-close.test.cjs), [profil koruma](../scripts/electron/uninstall.test.cjs), [yayın girdileri](../scripts/electron/publish.test.cjs) |

## Sadeleştirme örnekleri

- Fazla süre azaltımı, 41:09:17 toplamı ve kalan günlerin beklenen süreleriyle sınanır.
- Eşit ve son güne dağıtım, aynı saniyeli eksik/fazla süre ve kapasite senaryolarında beklenen gün sonuçlarıyla sınanır; izin, kilit ve kaydetme ayrıca doğrulanır.

## Kanıtın sınırı

Statik React sunumu görünür çıktıyı doğrular. Tıklama, odak, effect yaşam döngüsü ve CSS yerleşimi için [tarayıcı kabulü](verification.md#tarayıcı-ve-gerçek-kaynak) gerekir. Hook yaşam döngüsü testleri gerçek React hook'unu izole renderer içinde çalıştırır.

Politika tüketici testleri sahibin değerini bellekte değiştirip gerçek modülün yeni sonucu kullandığını sınar. Kaynak dönüşümü modül yapısına bağlıdır; bu testleri değiştirirken ortak sahipten kopmayı yakaladıklarını kontrol edin.

Ağ, Electron ve sistem adaptörleri taklit edildiğinde sonuç o sınırdaki kararı kanıtlar. Native anahtarlık, pencere, installer ve gerçek PDKS kabulleri [doğrulama rehberindeki](verification.md) hedef ortamda tamamlanır. Yayın testleri fixture token/ağ kullanır; canlı yayın kabulü [sürüm rehberindedir](release.md#yayın-sonrası-https-kabulü).

Duyarlılığı kontrol etmek için uygun bir testte yanlış sonuç üretip beklentinin başarısız olduğunu gözleyin. Kaynak incelemesiyle bulunan kapsamı ve bu deneyle doğrulanan duyarlılığı ayrı bildirin.

## Çalışma hızı

Test veya otomasyon akışı yavaşladığında darboğazı ölçüp kalıcı olarak giderin:

- Aynı dış aracı veya arşivi kullanan senaryoları tek süreç başlangıcında, izole alt kapsamlarda ve paylaşılan salt okunur çıktılarla yürütün.
- Zaman aşımı ve hazır olma kontrollerinde üretim koduna geçirilen kısa test süreleri ile durum bekleyen (`until`) koşullar kullanın.
- Test durumunu geçici dizin ve alt süreç `env` nesnesiyle yalıtarak `test.concurrent` ve `--parallel` ile eşzamanlı çalıştırın; salt okunur büyük ikilileri aynı birimde hardlink ile paylaşın, değiştirilen ikilileri kopyalayın.
- Bağımsız kabul hazırlıklarını önceki doğrulama adımlarıyla eşzamanlı başlatın.
- `bun test` paketlerinde alt süreçleri `node:child_process` çıkış dinleyicileri yerine `Bun.spawn` (`proc.exited` / [alt süreç yardımcısı](../scripts/electron/exec-file.cjs)) üzerinden başlatın; hızlı çıkan süreçlerde macOS yükü altında çıkış olayının kaybolmasını önler.
- CI `--parallel` değerini runner çekirdek sayısıyla sınırlayın; test başına birden çok Chromium/Electron süreci açan gerçek Electron testlerinde `test.concurrent` kullanmayın.
- Aynı Electron/React koşucusunu kullanan bağımsız fixture'ları tek Electron başlangıcında ardışık temiz pencerelerle (`session.defaultSession.clearStorageData()`) ve paralel `Bun.build` ile yürütün.
- Bağımsız alt süreç sınamalarında engelleyici `Bun.spawnSync` yerine [alt süreç yardımcısı](../scripts/electron/exec-file.cjs) ve `Promise.all` kullanın.
