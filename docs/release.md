# Pofis sürüm yayını

[Release workflow'u](../.github/workflows/desktop-release.yml), `mertcreates/pofis-landing` deposunun GitHub Releases bölümüne paketleri aktarır; installer, manifest ve manuel sürüm geçmişini bu deponun `main` dalına gönderir. Cloudflare Workers Git entegrasyonu landing sitesini yayımlar.

Linux hedefi için ortak macOS / Ubuntu sekmesi ve güncel doğrulama betiği landing kaynaklarında bulunmalıdır. Begin işi, paket üretiminden ve taslak oluşturmadan önce ortak Unix/Windows komut sözleşmesini kontrol eder. Landing kaynakları eskiyse önce bunların kullanıcı yetkisiyle yayımlanması gerekir; release yalnız aşağıda tanımlanan public dağıtım dosyalarını günceller.

Begin işi landing `main` dalının güncel commit'ini seçip tüm işlere sabitler; landing kaynak değişiklikleri sürümü durdurmaz. Prepare ve publish adımları çalışma kopyasındaki değişiklikleri yalnız yedi üretilen public dosyayla sınırlar. İçerik kataloğu veri nesnesi olarak okunur; yayın token'ıyla landing modülü çalıştırılmaz. Tüm action referansları tam commit SHA'sına sabitlenir.

## Bir kez yapılacak kurulum

1. Bağımsız landing projesinin incelenmiş içeriğini `mertcreates/pofis-landing` public deposunun `main` dalına yayımla. Paket arşivlerini GitHub Releases varlıklarında tut.
2. GitHub'da yalnız bu public depoya erişen, **Contents: read and write** yetkili fine-grained PAT oluştur. Uygulama deposunda Settings → Secrets and variables → Actions → Repository secrets altında **POFIS_RELEASE_TOKEN** adıyla secret ekle. Workflow token'ı bu repository secret üzerinden okur. Yayın workflow'u ve betik yalnız `master` dalında elle başlatılan çalıştırmayı kabul eder; token süresi veya depo koruma kuralları yayını durdurabilir.
3. [Cloudflare Workers bağlantısı](#cloudflare-workers-bağlantısı) yalnız public landing deposunu yayımlar. `pofis.app` bağlantısı hazırdır; release mevcut Git entegrasyonunu kullanır.
4. Uygulama deposunda GitHub Actions kullanımını aç; hesap bütçesini ve runner kullanımını GitHub kullanım ekranından izle. Paketleri sürüm varlıklarında sakla.
5. Bu depodaki incelenmiş workflow ve betikleri `master` dalına gönder. Bu kurulum adımlarını ilgili GitHub ve Cloudflare hesaplarında tamamla.

## Landing geliştirme ve dağıtım hazırlığı

Yan yana duran `Pofis/` ve `pofis-landing/` yerleşiminde landing projesinde Bun 1.4.3 ile `bun install --frozen-lockfile`, `bun run dev`, `bun run typecheck` ve `bun run build` kullanılır. Geliştirme adresi `http://localhost:3001`, statik yayın çıktısı `out/` dizinidir. Next.js static export çıktısını Cloudflare Workers sunar.

Build, dağıtım girdilerini ve üretilen statik dosyaları doğrular: manifest biçimi, paket adresinin hedef GitHub deposuna ait olması, siteye yanlışlıkla ZIP/tar.gz/EXE/özel dosya konması ve statik dosya sınırı kontrol edilir. Canlı paketin yayımlandığı ayrıca doğrulanır. Ana uygulamadan installer ve manifest hazırlama komutlarının sahibi [masaüstü rehberidir](desktop.md).

## Cloudflare Workers bağlantısı

Cloudflare Workers, public landing deposunun `main` dalını `pofis.app` adresinde yayımlar.

Build komutu `bun install --frozen-lockfile && bun run build`, statik çıktı `out/` dizinidir. Release otomasyonu ana uygulama deposunda, site yayını Workers Git entegrasyonunda çalışır.

Landing'in `public/_headers` dosyası installer, manifest ve sürüm geçmişine `Cache-Control: no-store` uygular. Sürüm geçmişi ayrıca `application/json` ve `X-Content-Type-Options: nosniff` başlıklarıyla sunulur. Canlı HTTPS kabulü bu başlıkları doğrular. Uygulama ZIP'leri GitHub Releases üzerinden sunulur.

Paketli Electron uygulaması açılışta bu manifestlerden kendi hedefine ait olanı kullanır. Yeni sürüm bildirimi ve kurulum komutunu kopyalama davranışı [masaüstü sözleşmesinde](desktop.md#açılışta-sürüm-denetimi) yönetilir.

## Sürüm ve manifest

Uygulama sürümünün sahibi [package.json](../package.json) dosyasıdır; footer bu sürümü gösterir. Yeni paket içeriği yeni bir `x.y.z` sürümüyle yayımlanır; landing projesinin paket sürümü bundan bağımsızdır.

Otomasyon dört doğrulanmış paketten `latest.json` manifestlerini üretir; dosyalar paketler anonim indirilebildikten sonra canlıya gönderilir. İlk yayın manifesti oluşturur; sonraki yayınlarda mevcut manifest üzerinden sürüm düşürme koruması uygulanır.

Paket üretimi, site hazırlığı, yayın ve uygulamadaki güncelleme denetimi [ortak manifest kurallarını](../electron/release-manifest.cjs) kullanır: hedef ve şema eşleşmeli, sürümün her bölümü sıfır veya başında sıfır bulunmayan güvenli bir sayı olmalı, boyut pozitif ve 2 GiB'den küçük, SHA-256 değeri 64 küçük harfli hex karakter olmalıdır. Yerel arşiv adresi hazırlıkta, public GitHub adresi yayın ve güncelleme denetiminde ayrıca doğrulanır.

Installer sürüm düşürmez. Daha yüksek sürümlü bir geliştirme paketinden düşük sürüme geçiş gerekiyorsa önce normal kaldırma yolu kullanılır; kullanıcı profili korunur.

### Uygulama içi sürüm geçmişi

[Manuel katalog](../src/data/changelog.json), uygulamadaki **Sürüm geçmişi** ekranının tek içerik sahibidir. Yalnız yayımlanacak veya daha önce yayımlanmış sürümleri yeniden eskiye taşır; her kayıtta sürüm, yayın tarihi, isteğe bağlı tek cümlelik `summary` özeti ve en az bir **Yenilikler**, **Düzeltmeler** veya **Bakım** maddesi bulunur. Metinler kullanıcıya yönelik doğal Türkçeyle düz metin dizileri olarak elle yazılır; eski istemcilerle uyumluluk ve GitHub sürüm notlarındaki Markdown kaçışlaması nedeniyle ham Markdown sözdizimi yazılmaz. Uygulama içi gösterimdeki [not ayrıştırıcısı](../src/domain/changelog.ts) (`parseChangelogNote`) kısa `Konu: açıklama` ön eklerini, klavye kısayollarını (`Command+Alt+P` vb.) ve Telegram komutlarını (`/durum` vb.) otomatik biçimlendirir; sürüm notları commit geçmişinden veya GitHub Release gövdesinden üretilmez.

Yeni sürüm hazırlanırken `package.json` ile kataloğun ilk kaydı aynı sürüm olmalıdır. Tarih `YYYY-MM-DD` biçiminde geçerli bir takvim günüdür; hazırlıkta planlanan tarih yazılır ve yayın başka güne kalırsa yayımdan önce güncellenir. Geçmiş kayıtlar Git geçmişi ve gerçek yayın bilgileriyle karşılaştırılarak elle düzenlenir; küçük değişiklikler kullanıcıya etkisine göre birleştirilir.

Son yayımlanan sürümden bu yana kullanıcıya yansıyan değişiklikleri anlat. Yeni özellikleri yayıma hazır hâliyle yaz. **Düzeltmeler** bölümünde önceki sürümde kullanıcıyı etkileyen sorunların çözümünü belirt.

Begin sürüm eşleşmesini ve katalog biçimini taslak oluşturmadan önce doğrular. Uygulama ve yayın hazırlığı aynı [katalog doğrulayıcısını](../src/domain/changelog.ts) kullanır. Uygulama gösterim için madde metinlerinin çevresindeki boşluğu temizler; prepare özgün kataloğu `public/releases/changelog.json` yoluna kopyalar. Publish hazırlanan dosyanın kaynakla tam eşleşmesini sürümü yayımlamadan önce kontrol eder. Canlı HTTPS kabulü de aynı içerikle birlikte yukarıdaki başlıkları doğrular.

Sürüm geçmişini destekleyen uygulamalar `/api/changelog` üzerinden public kataloğu okur; [sunucu adaptörü](../src/server/changelog.ts) yanıtı 6 saat önbellekte tutar, `ETag` (`If-None-Match` / `304`) ile yeniler ve ağ/HTTP hatasında üstel geri çekilme (`15 dk → 1 sa → 6 sa`) uygular. Public kataloğun ilk sürümü paket kataloğundaki ilk sürümle aynı veya daha yeniyse public içerik kullanılır. Daha eski katalog, ağ veya içerik hatasında son bilinen geçerli içerik ya da paketle gelen geçmiş korunur. Görünüm ve gezinme [tasarım rehberindedir](../DESIGN.md#sürüm-geçmişi).

### GitHub sürüm notları

Sürüm taslağı oluşturulurken [yayın betiği](../scripts/electron/publish.cjs), doğrulanmış kataloğun ilk kaydını [not biçimlendiricisiyle](../scripts/electron/release-notes.cjs) GitHub sürüm açıklamasına aktarır. Uygulamadakiyle aynı **Yenilikler**, **Düzeltmeler** ve **Bakım** başlıkları kullanılır; boş bölümler gösterilmez ve metin Markdown için kaçışlanır.

Yeni taslakta `GITHUB_SHA` ile checkout'un kaynak commit'i eşleşmelidir. Aynı sürüm ve kaynak commit ile tekrar çalıştırmak mevcut taslağın notlarını korur. Kaynak doğrulaması sürüm etiketi ve otomasyonun kaynak commit alt bilgisi üzerinden yapılır; açıklamanın kullanıcıya yönelik kısmı düzenlenebilir. Alt bilgiyi koru.

## Yayın sonrası HTTPS kabulü

1. `https://pofis.app/` sayfasını, macOS / Ubuntu ve Windows PowerShell sekmelerini, iki komutu ve kopyalama düğmesini kontrol et. macOS/Ubuntu ortak komutu: `curl -fsSL https://pofis.app/install.sh | bash`.
2. `https://pofis.app/install.ps1` ve `https://pofis.app/install.sh` düz metin ve UTF-8, dört `https://pofis.app/releases/<hedef>/latest.json` adresi JSON dönmeli. Installer ve manifestlerde `Cache-Control: no-store` bulunmalı; içerikler beklenen dosyalarla eşleşmeli. `https://pofis.app/releases/changelog.json` içeriğini ve başlıklarını [katalog sözleşmesine](#uygulama-içi-sürüm-geçmişi) göre kontrol et.
3. Public manifestlerdeki dört paket arşivini (Windows/macOS ZIP, Linux tar.gz) anonim indir; boyut ve SHA-256 değerlerini karşılaştır.
4. Windows'ta `irm https://pofis.app/install.ps1 | iex` komutuyla kurulum → otomatik açılış → simgeden açılış → aynı komutla güncel sürüm kontrolünü tamamla. Yeni sürümde [onaylı kapanışın](desktop.md#açık-uygulamada-onaylı-güncelleme) iptal, normal kapanış ve ayrı zorla kapatma onayını; veri koruma, eski sürüm temizliği ve kaldırmayı doğrula. macOS'ta aynı kapanış zincirini `curl -fsSL https://pofis.app/install.sh | bash` üzerinden doğrula.

Bu adımlar canlı hosting ve paket yayını sonrasında uygulanır. Yerel hazırlığın kanıt sınırı aşağıda açıklanır.

## Bir sürüm yayımlama

1. `package.json` sürümünü yeni `x.y.z` değerine getir; [manuel kataloğun](#uygulama-içi-sürüm-geçmişi) ilk kaydını aynı sürüm ve yayın tarihiyle hazırla. Değişiklikleri inceleyip `master` dalına gönder.
2. GitHub → Actions → **Pofis sürümünü yayımla** → Run workflow; `master` dalını seç. Sürüm, çalıştırılan commit'in `package.json` dosyasından otomatik alınır ve tüm platformlara aktarılır.
3. Akışın tür kontrolü, testler ve platform paket kabullerini tamamlamasını bekle. Actions yalnız elle başlatılan bu sürüm akışını çalıştırır. Günlük geliştirme kontrollerini [yerelde](verification.md#yerel-kontroller) çalıştır.

Paket üretimini ve kabul sürelerini ölçmek için **Paketler doğrulandıktan sonra sürümü yayımla** seçimini kapat. Bu çalıştırma sürüm taslağı/kurtarma/aktarım ve site yayını adımlarını atlayıp dört paketi yeniden üretir. Süreler Actions adımlarında ve özetinde görünür; normal yayında seçim açıktır.

Ölçüm mevcut `package.json` sürümüyle çalışır; sürüm artırmak gerekmez. İlk kontrol yalnız sürüm biçimini ve `package.json` eşleşmesini doğrular. Yayımlanmış sürümün kaynak commit'ini kontrol eden `publish.cjs` adımları ölçümde çalışmaz. Her job temiz çalışma alanında yeni yerel paket üretir. Workflow değişikliği `master` dalına gönderildikten sonra GitHub arayüzünden seçim kapatılabilir veya şu komut kullanılabilir:

```sh
gh workflow run desktop-release.yml --repo mertcreates/Pofis --ref master -f publish=false
```

Electron sürümü değiştiğinde workflow öncesinde [motor geçişi kabulünü](desktop.md#motor-geçişi-kabulü) hedef cihazlarda tamamlayın. Intel paketi CI'da statik olarak doğrulanır. Yayın seçeneği açık workflow, testten sonra otomatik yayın ve landing push adımlarına ilerler. Dört hedef aynı tam Electron sürümünü kullanır; motor düşürülse de yeni paket daha yüksek Pofis sürümüyle yayımlanır.

| Hedef | Derleme ortamı | Dağıtım dosyası |
| --- | --- | --- |
| Windows x64 | `windows-2022` | `Pofis-<sürüm>-win32-x64.zip` |
| macOS Apple Silicon | `macos-15` | `Pofis-<sürüm>-darwin-arm64.zip` |
| macOS Intel | Aynı `macos-15` runner, ARM64 Bun ve x64 Electron | `Pofis-<sürüm>-darwin-x64.zip` |
| Ubuntu x64 | Aynı `macos-15` runner, ARM64 Bun ve Linux x64 Electron; statik kabul | `Pofis-<sürüm>-linux-x64.tar.gz` |

Dört hedef [aynı build betiğini](../scripts/electron/ci-build.cjs) kullanır. Windows ve ARM64'te pano, gerçek paket/pencere/süreç, görsel dosyası ve font kabulü; Windows'ta ayrıca gerçek ZIP ve landing komutuyla installer kabulü çalışır. Mini kabulü pencere açılışını, sabitlemeyi ve ana pencereye dönüşü sınar. Intel ve Linux statik kontrolleri aşağıda açıklanır. Paketleyicinin stdout'a yazdığı tam klasör yolu sonraki aşamalara aktarılır. Temiz cihaz kabulünü indirilen paketle hedef cihazda yap.

Pano kabulü içeren `build` ve `package` işlemlerini izole CI/VM masaüstünde `POFIS_ISOLATED_DESKTOP=1` ile çalıştırın; workflow bu değeri kendi runner'ında tanımlar.

Paket içeriği, macOS imzalama ve installer davranışı [masaüstü rehberinde](desktop.md#ortak-platform-sözleşmesi) yönetilir. ARM64 installer kabulü gerçek ZIP ile çalışır; Gatekeeper temiz hedef cihazda doğrulanır.

## Cache ve süre ölçümü

Windows ZIP üretimi ve ASAR düzeni [paket sözleşmesinde](desktop.md#ortak-platform-sözleşmesi), kurulum/güncelleme/onarım testlerinin süreç ve arşiv kapsamı [tekrarlanabilir kabulde](desktop.md#tekrarlanabilir-kabul) yönetilir.

Uygulama ve masaüstü birim testleri (`./src`, `./electron`, `./scripts/electron`) runner'ın çekirdek sayısına göre sınırlandırılmış tek işçi havuzunda (`testParallelism`, en fazla 4; 3 çekirdekli macOS runner'da 3, 4 çekirdekli Windows runner'da 4) çalışır. Böylece eşzamanlı runner aşımı ve CPU baskısı önlenir; Next standalone derlemesi test kapısı geçtikten sonra başlar. Bütün kontroller ve Next tamamlanmadan pano kabulü veya paketleme başlamaz. Bildirim ve preload dosyaları standalone derlemesinde bir kez üretilir; pano kabulü ve paketleme hazır çıktıyı kullanır. Her kontrolün hatası paketlemeyi durdurur. Next derlemesi aynı `tsconfig.json` kapsamındaki kaynak ve testlerin tür kontrolünü de yapar; tür hatası paketlemeyi durdurur. Yerel kontrol `bun run typecheck` komutudur.

Paket aktarımı arşiv boyutunu, SHA-256 değerini ve manifesti doğrular; landing dosyalarını yeniden üretmez. Ortak site hazırlığı, hedeflerin aktarımı tamamlandıktan sonra installer ve public manifestleri yazar.

Windows kurulum kabulünde her zincir kendi geçici kurulumunu ve profilini kullanır; 3210 portundaki dış sürecin korunduğu doğrulanır.

Tek Apple Silicon runner kaynakları ve ARM64 Next cache’ini hazırlar. [Koordinatör](../scripts/electron/macos-ci.cjs), ARM64 paket üretimiyle Intel ve Linux çalışma dizinlerinin kilitli bağımlılık kurulumlarını birlikte başlatır. Next bir kez ARM64 Bun ile derlenir; iki x64 paket aynı çıktıyı `POFIS_SHARED_STANDALONE` üzerinden kullanır. [Taşınabilirlik kontrolü](../scripts/electron/standalone.cjs) her ortak sunucu kopyasında native dosyaları reddeder. SWC derleme aracıdır; sharp/libvips masaüstü trace’lerinden çıkarılır. Kaynaklar, Electron kurulumu, landing dosyaları ve süre özetleri hedefler için ayrı tutulur. Bun ve paketleme araçları runner mimarisinde kalır; Electron indirme platformu/mimarisi hedefe göre seçilir. ARM64 paketi taslaktan kurtarıldığında doğrulanmış ZIP bir kez açılır ve sunucu iki hedef için paylaşılır. Kurtarılan hedefler yeniden üretilmez. Üç zincirin tamamı başarılı olunca paket aktarımı başlar.

Intel paketi [statik kontrolden](../scripts/electron/macos-static-check.cjs) geçer: zorunlu dosyalar, tüm Mach-O dosyalarında x86_64, derin imza ve ZIP bütünlüğü doğrulanır. Linux paketi [statik kontrolden](../scripts/electron/linux-static-check.cjs) geçer: kilitli Electron sürümü, ELF64 little-endian x86_64 mimarisi, helper’lar, çalıştırma izinleri, preload/bildirim çıktısı ve taşınabilir sunucu doğrulanır. macOS üzerinde tar.gz üretilir ve arşiv okunabilirliği kontrol edilir; site hazırlığı boyut/SHA-256 ve manifesti doğrular. Linux ikilisi macOS üzerinde çalıştırılmaz. Tür/birim testleri ve gerçek uygulama kabulü Windows ve ARM64’te sürer; Linux ve Intel gerçek cihaz kabulleri ayrıca izlenir. Ubuntu paket açılışı, installer ve bildirim kabulü [doğrulama rehberindedir](verification.md#linux-ve-ortak-unix-installer-kabulü).

`actions/cache` Bun paketlerini ve Electron indirmelerini runner'ın geçici dizininde saklar. Windows ile macOS indirmeleri ayrıdır; macOS indirme cache'i iki macOS mimarisi ve Linux x64 arşivlerini içerir. İndirme anahtarı Bun sürümü, hedef ve kilit dosyasına bağlıdır; aynı bağımlılıklarda commit başına yeniden yüklenmez. Kurtarma tüm hedefler için önce ana çalışma dizininde tamamlanır. Hiçbir hedef yeniden üretilmeyecekse indirme cache'i yüklenmez; Intel/Linux çalışma dizinleri yalnız ilgili hedef yeniden üretilecekse oluşturulur. Next cache'i yalnız native hedef yeniden derlenecekse yüklenir; mimari, Bun sürümü, kilit dosyası ve kaynak commit'iyle anahtarlanır. Next yalnız aynı kilit dosyasıyla önceki commit'ten geri yüklenir. `node_modules`, standalone çıktısı, profil ve dağıtım paketi cache'e eklenmez.

Build betiği aşamaları duvar saatiyle ölçer; alt süreç çıktıları loga anında aktarılır. Electron kurulumu, uygulama ve masaüstü testleri, pano, Next, paketleme/imza, paket kabulü, arşiv/manifest ve installer kabulü ayrı görünür. Paket açılış/statik kontrol ile arşiv üretimi aynı mühürlenmiş paketi okuyarak birlikte ilerler; ikisi tamamlanınca installer kabulüne geçilir. Hatalar aşama süresiyle raporlanır ve aktarımı durdurur. `package` komutu installer kabulü öncesinde durur; `accept` hazır arşivin kurulum kabulünü çalıştırır; `build` ikisini tamamlar. Cache aktarımı, paket zinciri ve yayın sürelerini aynı runner ve kabul kapsamıyla ayrı karşılaştırın.

## Yayın sırası ve hata davranışı

[Yayın betiği](../scripts/electron/publish.cjs):

1. Sürümü, public hedef depoyu, uygulamanın `master` dalını ve sürüm düşürülmediğini doğrular; draft release açar.
2. Windows ve macOS işleri dört hedefin doğrulanmış paketlerini draft'a yükler. macOS koordinatörü iki macOS hedefi ve Linux hedefinin ayrı asset'lerini paralel aktarır; her hedef kendi manifestini en son yükler. Windows `install.ps1`, macOS işi iki mimari için mimariyle adlandırılan `install-darwin-<mimari>.sh` asset'lerini yükler. İki macOS installer'ının aynı canonical kaynakla eşleşmesi doğrulanır; macOS işi Linux hedefi için `install-linux-x64.sh` kaynak asset’ini de yükler. Ortak public installer’ın sahibi [Unix kurulum sözleşmesidir](desktop.md#ubuntu-2404-lts-x64-ve-ortak-unix-kurulumu).
3. Tüm işler başarılıysa `prepare` dört hedef paketi paralel indirip boyut/SHA-256 ile doğrular; dört public manifest, iki installer ve manuel sürüm geçmişi hazırlanır. Yalnız bu yedi küçük dosya bir günlük immutable artifact'e konur. `validate_site` aynı commit, artifact ve Bun indirme cache'iyle typecheck/static build çalıştırır; bu runner yayın token'ını almaz. Site derleme çıktısı yayın işine aktarılmaz.
4. Temiz `publish` runner'ı aynı commit'i ve `prepare` tarafından üretilen artifact kimliğini kullanır; installer'ları canonical kaynaklarla, manifestleri sürüm asset'leriyle ve sürüm geçmişini kaynak katalogla karşılaştırır. Release yayımlanır. Dört paket arşivi anonim HTTPS üzerinden paralel indirilip doğrulanır. Bu kontrol geçerse landing değişiklikleri commit edilip `main` dalına gönderilir. Git'e yalnız yedi izinli public dosya girebilir; kaynak ve paket arşivi aktarımı reddedilir. Site doğrulaması ve yayın koordinasyonu (`begin`, `cleanup`, `prepare`, `validate_site`, `publish`) ayrı `ubuntu-latest` işlerinde koşar; site kodu yayın token'ına erişemez.
5. Cloudflare commit'i yayımlar. Betik en fazla beş dakika HTTPS landing, dört manifest, iki installer ve manuel kataloğun içerik ve başlıklarını paralel isteklerle kontrol eder; tüm kontroller geçince beklemeden tamamlanır. Installer metni BOM olmadan LF ile hazırlanır; karşılaştırma CRLF/LF farkını yok sayar, gerçek içerik değişikliğini reddeder. Her başarısız denemede bekleme nedeni loga yazılır. Süre dolarsa workflow başarısız olur; mevcut paketi silmez veya başarı göstermez.

Release işlemleri ortak concurrency grubunda sıralanır. Bir build hedefi başarısızsa matrix diğer runner'daki işi iptal eder. Build sonucu başarısız veya iptal olduğunda `cleanup`, aynı sürüm ve kaynak commit'ine ait otomasyon taslağını yüklenen paketleriyle birlikte siler. Yayımlanmış sürümler ve başka kaynak commit'ine ait taslaklar silinmez; silme hatası görünür biçimde işi başarısız yapar. Sonraki denemede **Run workflow** veya **Re-run all jobs** ile tüm akış başlatılır; bu seçim tüm kurtarma ve birleştirme adımlarını çalıştırır. Taslak silinmiş ve sürüm henüz yayımlanmamışsa düzeltme commit'i aynı sürüm numarasıyla yeni taslak oluşturabilir.

macOS koordinatörü ilk hedef hatasında kardeş üretimleri iptal eder. Çalışan komutların kapanışını bekleyip özgün hatayı döndürür. İç CI komutları üst komutun POSIX grubunda çalışır. CI çalıştırıcısı `POFIS_CI_PROCESS_GROUP` işaretini kendisi okur. İptal ve zaman aşımında `/bin/ps`, komutun PID/üst PID zincirini ve varsa kendi grubunu takip eder. Kapanış için 15 saniye tanınır. Kalan sahipli süreçler zorla kapatılıp yeniden kontrol edilir. Süreç tablosu veya sinyal hatası işi durdurur.

macOS kurulum kabulü, LaunchServices ile açılan test uygulamasının ana ve yardımcı süreçlerini geçici paketteki tam çalıştırılabilir dosya yollarıyla takip eder. Test adımları arasında installer ile aynı AppleScript `quit` isteğini tam paket yoluna gönderir, ana süreç açık kaldıkça isteği yineler ve süreçlerin bitmesi için 15 saniye bekler. CI ve kurulum kabulü, süreç tablosunda kalan zombie süreçleri bitmiş sayar. Zaman aşımı son gözlenen test süreçlerinin PID’lerini bildirir. Son temizlik gerekirse test süreçlerini zorla kapatır. Temizlik başarısızsa geçici paket korunur.

Yerel kabulde bekleyen kontroller süre sonunda kesilir. HTTP başlık ve gövde okumaları iptal edilebilir. CI alt komutları en fazla 10 dakika, paket açılış kabulü 2 dakika, kurulum ve güncelleme kabulü 5 dakika çalışır. Süreç temizliği bu sınırlara eklenebilir. Native derleme ve koordinasyon adımı ayrıca 12 dakika ile sınırlıdır. macOS kurulum kabulü açılış veya kapanış hatasında, son temizlikten önce kendi geçici Pofis sürecinin kısa yığın örneğini loga yazar.

Taslağın korunduğu diğer hata durumlarında yeniden deneme aynı **sürüm ve kaynak commit'i** ile devam eder: tamamlanmış platform paketleri hash doğrulanarak draft/yayımlanmış release'den alınır ve aynı doğrulanmış paketlerle devam edilir. Platform kurtarma adımı yalnız otomasyonun kendi draft'ında ilgili platformun eksik dosyalarını temizler. Son birleştirme aşaması ve yayımlanmış release mevcut dosyaları korur. Yeni kaynak içeriği yeni sürüm numarasıyla yayımlanır. Release gövdesi [katalogdaki sürüm notlarını](#github-sürüm-notları), kurulum bağlantısını, platformları ve kaynak commit alt bilgisini içerir.

Final yayın tüm hedeflerin başarıyla tamamlanmasına bağlıdır. Release yayımlandıktan sonra anonim indirme veya Workers/push başarısız olursa önceki canlı manifest korunur; son adımlardan sonra Workers gecikirse workflow başarısız raporlanır. Aynı sürümle yeniden çalıştırma yayımlanmış paketleri kullanıp kalan yayın adımlarını tamamlar. Branch koruması, yetki hatası veya çakışmada akış durur ve çözüm için açık hata verir.

## Kanıt sınırı

Yerel birim testleri sürüm/manifest, public dosya sınırı, kaynak commit eşleşmesi ve bozuk indirme reddini doğrular. Native paketler CI'da, yayımlanan dosyalar anonim indirme ve Workers HTTPS adımlarında doğrulanır. Cihaz kapsamı [masaüstü rehberinde](desktop.md), kontrol yöntemleri [doğrulama rehberindedir](verification.md#masaüstü-kabulü).

## Kaynaklar

- [GitHub native runner'ları](https://docs.github.com/en/actions/reference/runners/github-hosted-runners)
- [GitHub Actions cache](https://github.com/actions/cache)
- [Bun indirme cache'i](https://bun.sh/docs/install/cache)
- [Next CI build cache'i](https://nextjs.org/docs/app/guides/ci-build-caching)
- [GitHub Actions kullanım ücretleri ve kotaları](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
- [GitHub kimlik doğrulama](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/about-authentication-to-github)
- [Cloudflare Workers Git entegrasyonu](https://developers.cloudflare.com/workers/ci-cd/builds/git-integration/)
- [bsdtar arşiv güvenliği](https://github.com/libarchive/libarchive/blob/master/tar/bsdtar.1)
- [macOS mv -h bağlantı değiştirme](https://github.com/apple-oss-distributions/file_cmds/blob/main/mv/mv.1)
