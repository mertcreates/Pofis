# Doğrulama rehberi

Kontrolü değişen davranışa göre seçin. Beklenen sonucu ürün sözleşmesinden alın; otomatik test, fixture tarayıcı kabulü ve gerçek kaynak kabulünün kapsamlarını ayrı belirtin.

## Yerel kontroller

Geliştirme kontrolleri yerelde çalıştırılır. GitHub Actions'ta elle başlatılan [sürüm akışı](release.md#bir-sürüm-yayımlama), tür kontrolünü, davranış testlerini ve platform paket kabullerini çalıştırır.

```powershell
bun run test:all
bun run typecheck
bun run build
```

Önce etkilenen test dosyalarını çalıştırın. `bun run test:all`, `src`, `electron` ve `scripts/electron` dizinlerini `--parallel=8` ile birlikte koşar; `bunfig.toml` test kökü `src` olduğundan yalın `bun test` yalnız bu dizini kapsar. Hesap ve ortak politika değişikliklerinde ilgili bağımlı davranışları da kontrol edin. Üretim derlemesi, derleme veya çalışma zamanı etkisi olan değişikliklerin son kontrolüdür; görsel iterasyon `bun run dev` ile yapılır.

`bun run typecheck`, `bun check` ile `tsconfig.json` kapsamını denetler; Next.js derlemesi ve editör TypeScript bağımlılığını kullanır. Test seçme, sadeleştirme ve hız ölçütleri [test bakım rehberindedir](test-value.md).

Release değişikliklerinde `bun test --parallel=4 ./scripts/electron ./electron ./src/desktop` kullanılır. İptal/alt süreç temizliği, yayın kaynağı ve paket sınırları izole testlerle; macOS süreç seçimi ve Keychain reddi adaptörlerle sınanır. Süreç sözleşmesi [yayın rehberinde](release.md#yayın-sırası-ve-hata-davranışı), cihaz kontrolleri aşağıdaki masaüstü kabul bölümlerindedir.

| Değişiklik | Kontrol |
| --- | --- |
| Ürün kuralı | [Kural belgesindeki](rules/README.md) somut senaryolar ve bağımlı davranış testleri |
| Tipli kod | Tür kontrolü |
| Görünür akış | Tarayıcıda ilgili giriş → işlem → sonuç zinciri; etkilenen boş/hata/mobil durumları |
| Oturum veya kaynak erişimi | İzolasyon, iptal/TTL, kalıcılık ve kaynak hata testleri; gerekli gerçek hesap kabulü |
| Dağıtım | [Kurum ortamı kabulü](deployment.md#dağıtım-kabulü) |
| Belge | Diff, yerel bağlantılar, kod sahibiyle tutarlılık ve `bun test src/domain/rules/rules.test.ts` |

### Buton ve bağlantı etkileşimleri

Giriş → footer sürüm numarası → **Girişe dön** zincirini ve güncelleme modalındaki metin eylemlerini açık/koyu temada, masaüstü ve dar ekranda kontrol edin. Hover sırasında kontrolün ölçüsü ve iç boşluğu değişmemeli; zemin, [tasarım sözleşmesindeki](../DESIGN.md#etkileşim-ve-formlar) boşluğu korumalıdır. Tab/Shift+Tab ile odak görünürlüğünü ve Enter/Space ile butonun beklenen eylemini doğrulayın. Bildirim ekranındaki etkin ve devre dışı kontrolleri de karşılaştırın; sayfa yatay taşmamalıdır.

Tema değişikliklerinde `bun test src/lib/theme/theme.test.ts src/components/shell/theme-switch.test.tsx` tüm katalog için 24 kurallı WCAG AA denetimini, `globals.css`/`DESIGN.md` eşleşmesini, mod uyumluluğunu ve ilk boyama betiğini doğrular. Tarayıcıda **Görünüm** popover’ından `Sistem | Açık | Koyu` ve **Açık ve koyu ayrı** geçişlerini, koyu yan menülü bir açık temada giriş ekranı (`.app-shell-public`) ile **Mesai planı** modalı kontrastını ve sayfa yenilemesinde `pofis:appearance:v1` tercihinin kayıpsız korunduğunu kontrol edin.

### Ortak kural ve adaptör testleri

| Test | Kanıtladığı davranış |
| --- | --- |
| [Kural mimarisi](../src/domain/rules/rules.test.ts) | Kural belgeleri, kod bağlantıları ve çalışma zamanı bağımlılık sınırları; değer/yan etki importları, yeniden dışa aktarım, require ve sabit adresli dinamik importlar |
| [Politika tüketicileri](../src/domain/rules/policy-consumers.test.ts) | Sahibin değeri değiştiğinde bildirim formu/varsayılanları, plan ve rapor sınırları, hata metinleri ve yemek takviminin yeni değeri kullanması |
| [Adaptörler](../src/domain/rules/policy-adapters.test.ts) | Web/masaüstü rapor kimliği, demo/profil kimliği, heartbeat iptali, demo süre adımı, Telegram formu/keşfi/girdi sınırı ve masaüstü oturum bitiş koşulu |

Politika testleri gerçek modülleri ayrı Bun süreçlerinde, yalnız sahibin değerlerini bellekte değiştirerek çalıştırır. HTTP ve Electron yanıtları taklittir. Hook kurulmuş oturumla, Telegram formu manuel alan açıkken sunulur. Tarayıcıda bekleyen çıkış → hafta değişimi → geciken rapor yanıtı zincirini ve Telegram modal etkileşimini doğrulayın; React effect yaşam döngüsünün kabulü bu yoldadır.

Test kapsamını yüklenen modüller ve somut davranış beklentileriyle değerlendirin. Belge/kod anlam uyumunu ayrıca inceleyin.

## Günün akışı doğrulaması

Tarayıcı kabulü:

1. Giriş kaydı olmayan gün → kısa durum görünür; mesai sıfırmış gibi gösterilmez, boş grafik ve lejant yoktur. Eski raporda ilk giriş biliniyorsa hedef çıkış korunur; mesai bilinmiyorsa çizgi görünür ve kalan süre üretilmez.
2. Canlı mesai → Bugünkü mesai ve Hedefe kalan/Hedefi aşan üsttedir; tam eşitlikte Hedefle aynı görünür. Şimdi etiketi ve saati ilerleyen çubuğun ucunu takip eder. Hedef çıkış rayın altında kendi işaretine bağlıdır; hedef aşılana kadar eksenin sonunda, aşılınca geride kalır. İlk giriş eksenin başındadır. Çıkış kaydı geldiyse Şimdi yerine Son çıkış görünür; gün tamamlandı denmez. Saniyeler daha küçük ve ikincildir; sıfır olmayan hedef saniyeleri kaybolmaz. Gece yarısını aşan hedefin tarihi görünür.
3. Belirsiz kayıt → kısa uyarı ve Kayıtları aç eylemi görünür. Eylem bugünün rapor satırını açıp odaklamalıdır; ayrıntılı neden oradadır. Önceki kayıtlarda sorun olsa da güvenilir açık girişin canlı süresi devam etmelidir. Haftalık cetvelden bugünü seçmek Mesai planını açmaya devam etmelidir.
4. Dar kapsayıcı, açık/koyu tema ve büyütülmüş metin → üst bilgiler gerektiğinde alt alta geçmeli, etiketler işaretlerini izleyip kenarlarda kapsayıcı içinde kalmalı ve üst üste binmemelidir. Sıfır hedefte ilk giriş ve hedef etiketleri ayrı satırlarda okunmalıdır. Metin taşmamalı ve Kayıtları aç düğmesinin klavye odağı görünmelidir.

## Plan doğrulaması

Beklenen sonuçlar [mesai planı sözleşmesindeki](rules/work-plan.md) somut senaryolardan alınır.

[Paketli senaryo kabulü](../scripts/electron/scenario-acceptance.cjs), gerçek arayüzde önceki haftaya geçer; Mesai planını açıp sekmedeki tarih aralığını, kapatınca rapor haftasının korunduğunu ve Mesaim ile güncel haftaya dönüşü doğrular. Tarayıcıda ayrıca Çalışma düzeni → haftalık plan geçişini ve düzenlemeyi kaydedip yeniden açmayı kontrol edin; kayıt ve yükleme beklentileri [plan sözleşmesindedir](rules/work-plan.md#kalıcılık-ve-navigasyon). [Kapasite örneğinde](rules/work-plan.md#elle-haftalık-düzenleme-ve-sıfırlama) süre alanının ve gün kartının hesaplanan sonuçla eşleştiğini kontrol edin. Kayıtsız geçmiş gün içeren güncel haftada [izin önerisi modalının](rules/work-plan.md#güncel-haftada-kayıtsız-önceki-günler-için-izin-önerisi) her eksik gün için bir kez açıldığını, geçmiş haftalarda açılmadığını ve **İzinli değilim** ya da onay sonrasında aynı gün için tekrar görünmediğini doğrulayın.

Yetkili PDKS hesaplarıyla paketli Electron'da A hesabının planını ve bildirim tercihlerini değiştirip çıkış yapın → aynı cihazda ilk kez açılan B hesabı 40 saatlik şablonla başlar → A'ya dönünce kayıtlı planı ve bildirim tercihleri görünür. A kullanıcı adındaki ASCII harflerin büyük/küçük yazımını değiştirerek tekrar giriş yapın → aynı plan ve tercihler açılır. Pofi notları aynı hesap ve tarihte, yemek yorumu da aynı hesap, tarih ve menüde aynı seçimi kullanır.

Önceki sürümden 1.1.0'a geçişte mevcut oturum yeniden giriş ister; yeni hesap planı 40 saatlik şablonla açılır. Paketli geçişte tema ve tarayıcı kayıtları korunur; sentetik oturumlarla kontrol yöntemi [masaüstü rehberindedir](desktop.md#motor-geçişi-kabulü).

| Otomatik test | Kapsam |
| --- | --- |
| [Plan](../src/domain/rules/work-plan.test.ts) | Sayısal devir, şablon mirası, özel hedef, kilitler, tamamlama ve sınırlar |
| [Manuel kilit](../src/domain/rules/work-plan-locks.test.ts) | Kaydetme/yeniden yükleme, otomatik devir ve iki Tamamla seçeneğinde süreyi koruma; Sıfırla ile kilidi kaldırıp şablona dönüş |
| [Süre girişi](../src/domain/rules/plan-duration.test.ts) | Türkçe/İngilizce birimler, saat:dakika ve ondalık saat biçimleri, geçersiz girişler, +/- çizgileri; plan saatinde `H:mm` / `HH:mm` / dört rakam, `00:00`–`23:59` sınırı, karşı saati hesaplama ve gün sınırı |
| [Plan hesap denetimi](../src/domain/rules/work-plan-audit.test.ts) | İki Tamamla dağıtımında saniyeli eksik/fazla süre, izin ve manuel kilit → kaydetme/yeniden yükleme → tam referans hedef; güvenli dakika gösterimi, tekrar Tamamla ve şablonu 5 × 8 saate sıfırlama |
| [Fazla süre politikası](../src/domain/rules/work-plan-surplus.test.ts) | Güncel ayarda fazla süreyi ayrı tutma, eksik süre dağıtımı, izin, elle düzenleme ve Tamamla; önceki dağıtım testleri azaltma açıkken dönüş sözleşmesini doğrular |
| [İzin ve kapasite](../src/domain/rules/work-plan-leave.test.ts) | Şablon karşılığını düşme, açma/sıfırlama ve kapasite sınırında otomatik dağıtım |
| [Kayıtsız gün izin önerisi](../src/domain/rules/work-plan-missing-leave.test.ts), [istem belleği](../src/data/missing-leave-prompt.test.ts), [izin modalı](../src/components/missing-leave-modal.test.tsx) | Güncel haftada kayıtsız önceki günlerin filtrelenmesi, hedef düşümü, devir/kapatma saatinin korunması, tarih başına tek seferlik depolama ve tek/çoklu gün modal sunumu |
| [Sıfır süreli açık gün](../src/domain/rules/work-plan-open-days.test.ts) | Kaydetme → yeniden yükleme → sonraki gün yeni kayıt → yeniden dengeleme; izin, şablon ve sıfırlama |
| [Depolama](../src/data/work-plans.test.ts) | v1 kayıtlarında plan, izin, açık gün ve kilit bütünlüğü; kalıcılık, yazı hatası ve canlı/demo ayrımı |
| [Hesap kimliği](../src/domain/rules/account-identity.test.ts), [PDKS](../src/server/pdks.test.js), [plan route](../src/server/work-plan-route.test.js) ve [rapor route](../src/server/routes.test.js) | Giriş adı ve ASCII dönüşümü; sahte kaynakla ortak plan, not, bildirim ve analitik kimliği |
| [Electron plan deposu](../src/server/work-plan-storage.test.js), [route](../src/server/work-plan-route.test.js), [oturum](../src/server/desktop-plan-session.test.js) ve [PDKS](../src/server/pdks.test.js) | Hesap ayrımı ve ASCII kullanıcı adı, varsayılan plan, yeniden açılış, geçersiz oturum, revizyon çatışması, bozuk dosya, başarısız yazı ve çıkışla süren kayıt; geçici dizin ve sahte oturum/kaynak |
| [Electron plan istemcisi](../src/data/desktop-work-plans.test.ts) | Hesap değişimi, geciken okuma, yazma hatası ve revizyon çakışması. Sıradaki Yeni hafta düzenlemesinin güncel revizyonla kaydedilmesi ve yeniden açıldığında okunması |
| [Electron React kabulü](../src/data/desktop-work-plans-react.test.ts) ve [rapor bağlayıcısı](../src/data/pdks-plan-session.test.ts) | A → B → A, iki plan tüketicisi, demo ayrımı, geciken rapor ve Dashboard ile Mini’de plan okumayı yeniden deneme. Electron kabulü geçici profil ve sahte HTTP kullanır |
| [Rapor](../src/domain/report.test.ts) | Ortak gereken süre, kayıt durumu, Pofi, hedef çıkış ve önceki günlerin açığı. Haftalık hedef/plan farkıyla dengeleme, cuma kapatma saati, plan sınırı, rapor tazeliği, ilk giriş, canlı eşik ve kayıtla kapanış |
| [Yıllık izin (KKYS ve AA Portalı)](../src/domain/rules/annual-leave.test.ts) | KKYS ve AA Portalı biçim ayrıştırma, otomatik kaynak çözümü/kalıcılığı, ortak önbellek/iptal sözleşmesi, devir ayrımı, birleşik kalan izin ve eksi bakiye hesabı, 180 günlük planlayıcı simülasyonu, uzun tatil fırsatları sıralaması, yıllık/aylık dağılım ve **Mesai planı** önerileri (`bun test src/domain/rules/annual-leave.test.ts src/server/annual-leave/ src/server/annual-leave-route.test.ts src/components/annual-leave/annual-leave-page.test.tsx`) |
| [Resmî tatil kataloğu](../src/domain/rules/public-holidays.test.ts) | JSON şema doğrulama, revizyon/tarih önceliği, GitHub ham JSON adaptörü/API'si ve istemci eşitlemesi (`bun test src/domain/rules/public-holidays.test.ts src/app/api/public-holidays/route.test.ts src/data/use-public-holidays.test.ts`) |
| [Yemek menüsü ve görselleri](../src/lib/meals/images.test.ts) | Manifest, 8 şehir seçimi, normalizasyon/ek çözümleme, sunum ve modal testleri (`bun scripts/meal-images.ts validate` ve `bun test src/lib/meals src/data/meal-city.test.ts src/server/meals.test.ts src/server/meals-route.test.ts src/components/meals/menu-modal.test.tsx`) |
| [Kural mimarisi](../src/domain/rules/rules.test.ts) | Belge/kod sahipliği ve bağımlılık sınırları |

### Açığı bugün kapatma kabulü

[Demo](demo.md) gün önizlemesinde varsayılan 8 saatlik planla başlayın. Beklenen hesabın sahibi [mesai planı sözleşmesidir](rules/work-plan.md#açığı-bugün-kapatma-saati).

1. 16 Ekim Cuma → Haftalık toplam kartı önceki günlerin açığını gösterir. Bugüne ait giriş kaydı olmadığı için kapatma saati alanı gizlidir.
2. 28 Eylül–4 Ekim haftasında 30 Eylül Çarşamba → Günün akışı 14:45:10 hedef çıkışını gösterir. Haftalık toplamda **Haftalık hedefe kalan**, **Önceki günlerin açığı** (1 sa 48 dk 20 sn) ve **Bugün açığı kapatmak için** (16:33:30) bu sırayla görünür. Masaüstünde ve 375 px genişlikte etiketleri soldan, değerleri sağdan hizalı kontrol edin.
3. 30 Eylül’de **Anlık ek süre** kontrolünü 2 sa 45 dk'ya çıkarın → saat yerine **Açığı kapattıktan sonra tahmini fazla mesai** görünür ve 9 dk 37 sn'den itibaren artar. Ek süreyi sıfırlayın → saat yeniden görünür.
4. 7 Ekim Çarşamba → çıkış kaydı açığı 4 dk 46 sn geçtiği için **Açığı kapattıktan sonra fazla mesai** görünür. 9 Ekim Cuma → bilinen önceki günlerin süresiyle haftalık hedef farkı ve açık grubu tutarlı görünür.

### Pofi Mini ve Yıllık izin tarayıcı kabulü

- **Yıllık izin ve tatil planlayıcı:** Menüden **Yıllık izin** açılmadan `/api/annual-leave` isteği gitmemelidir. Açılan **İzin planla** panelinde 3 satırlı gün şeridi renk yanında metin ve kesik çerçeveyle (`İzin`, `½ İzin`, `Tatil`) açık/koyu temada ayırt edilebilmelidir. Windows yüksek DPI ekranda `LeaveDatePicker` açılır penceresi viewport’a sığarken dikey kaydırma çubuğu çıkarmamalıdır.
- **Yıllık izin kaynak hata yalıtımı ve tatil eşitlemesi:** KKYS ve AA Portalı giriş/bağlantı hatalarında etkin PDKS oturumu ve masaüstü hatırlama kaydı korunmalıdır; başarılı kaynak seçimi `annual-leave-sources.json` dosyasında parolasız saklanır ve `LEAVE_WRONG_SOURCE` yanıtında diğer kaynağa geçiş önerisi/otomatik çözümü çalışır. `/api/public-holidays` cevabı veya yerel önbellek daha yeni revizyon içerdiğinde **Mesai planı** ve **Yıllık izin** ekranları yeniden yükleme gerekmeden güncellenmelidir.

### Haftalık cetvelden güne geçiş

Tarayıcı kabulü:

1. Güncel haftanın geçmiş bir gününü cetvelden seçin → giriş-çıkış raporundaki aynı gün açılır, odaklanır ve görünür alana kayar. Günü kapatıp tekrar seçin; yeniden açılmalıdır. Kayıtsız ve belirsiz geçmiş günlerde de kendi kayıt durumu görünmelidir.
2. Bugünü veya gelecek bir günü seçin → Mesai planı o gün seçili açılır. Bugünün çıkış kaydı varsa da plana gidilmelidir. İzinli gelecek günü seçin; izin durumu korunmalıdır. Modalı kapatın → odak cetveldeki kaynak güne dönmelidir.
3. Tab ile günler arasında ilerleyin → tek odak durağı ve bilgi tooltip'i görünür. Enter/Space doğru geçişi yapmalıdır. Dokunmatik cihazda ilk dokunuş geçişi yapmalı; ikinci dokunuş gerekmemelidir. Raporu kapalı bırakıp saatin ilerlemesini bekleyin → gün yeniden açılmamalı ve sayfa kaymamalıdır. Azaltılmış hareket tercihinde kaydırma anlık olmalıdır.

### Planlayıcı etkileşim kabulü

Planlayıcı düzenini haftalık plan modalında masaüstü ve dar ekranda doğrulayın. Beklenen sonuçların sahibi [haftalık saat seçimi sözleşmesidir](rules/work-plan.md#haftalık-girişçıkış-saati). Aşağıdaki zincir doğrulama yöntemidir; otomatik test tablosu tarayıcı kabulünün yapıldığını belirtmez.

1. Modalın adı Mesai planı, genel şablon sekmesi Çalışma düzeni, bu sekmenin toplamı Haftalık süredir. Haftalık sekme güncel haftada Bu hafta, diğer haftalarda Seçili hafta ve tarih aralığını gösterir. Haftalık hedef, beklenen toplam ve fark varsa Hedefe kalan/Hedefi aşan aynı çerçevesiz özette görünür; süreler sağa hizalıdır. Dar ekranda etiketler kaybolmaz. Eksik toplamda Tamamla, fazla toplamda Ayarla yazan ana eylem nötr alt alanda vurgulu kalır. Gerçekleşmiş ve elle kilitlenmiş günler nötr zemin ve kilit ikonuyla, seçili gün lavanta zemin ve mor kenarlıkla ayrışır. Tab ile odaklanan seçili olmayan günün zemini nötr kalır. Modalı açın → Planlayıcı, İzin/Kilitle eylemlerinin sağındadır ve bölümü kapalıdır. Bölümü açın → “[saat]’te girersem” veya “[saat]’te çıkmak için” doğrudan görünür; saat bölümü odaklanır ve karşı saat cümlenin sağa hizalı sonucu olarak kalır. Bugünde ilk giriş kaydı varsa Planlayıcı kayıtlı giriş saatini sabit göstermeli; saat alanları devre dışı, temizleme ve giriş/çıkış seçimi kapalı olmalıdır. Gereken süreyi değiştirin → ilk giriş sabit kalmalı, karşı çıkış saati güncellenmelidir. Henüz giriş yapılmamış bugünde ve gelecek günde saat düzenlemesi açık kalmalıdır. Modal açıkken ilk giriş kaydı geldiğinde kayıtlı saat gösterimine geçilmelidir. Saat/dakika bölümlerinin çevresindeki boşluğa tıklayın → en yakın bölüm odaklanır ve seçilir. Masaüstü ve dokunmatik hedef boyutlarını [DESIGN](../DESIGN.md#gezinme-ve-kontroller) ile karşılaştırın.
2. Gereken süre 8 saatken `6`, `3`, `0` yazın → saat `06:30`, “14:30’da çıkarım” önizlenir; ilk rakamdan sonra dakika bölümü aktiftir. “Çıkmak için” seçip `18:00` girin → “10:00’da girmeliyim” görünür. “Girersem” seçip saati değiştirin; `1`, `8` yazın → `18` tamamlanana kadar saat bölümü aktiftir. `9:00`, `09:00` veya `0900` yapıştırın → “17:00’de çıkarım” önizlenir. Enter → değer kaydedilir, alan görünür kalır. Gruptan odak çıkışı → değişen değer kaydedilir, alan `09:00` olur; dışarıda tıklanan kontrol yer değiştirmez. Grup içindeki girersem/çıkmak için düğmesine geçmek kayıt oluşturmaz. Saat ve dakikayı ayrı silip yeniden yazın; boş dakikada Backspace ve sol ok saate dönmelidir. Saatte `1` ardından `:` → `01:––` olur; eksik dakika kayıt oluşturmaz.
3. Geçerli saatin saat bölümünde ↑ / ↓ → bir saat; dakika bölümünde → bir dakika değişir ve aynı bölüm seçili kalır. `06:59` ↑ → `07:00`, `00:00` ↓ → `23:59`; önizleme güncellenir. Boş veya eksik alanda oklar değer oluşturmaz. `12983`, harf, `24:00` veya `12:60` yapıştırın → giriş reddedilir, önceki taslak ve kayıtlı seçim korunur. Eksik `09:` taslağında Enter ile kaydetmeyi deneyin → hata görünür ve kayıt korunur. Kaydedilmemiş değişiklikte Escape → kayıtlı saat alanına döner ve saat bölümü seçilir; değişiklik yokken Escape → bölüm kapalı. Temizleme düğmesi → yalnız o günün saat seçimi kaldırılır.
4. `00:00`, `23:59` ve gece yarısını aşan 20:00 + 8 saat örneğini kontrol edin → sırasıyla geçerli saatler ve Perşembe için 04:00 sonucunun altında “Cuma çıkarım” görünür. Çıkış 06:30 ve süre 8 saat → 22:30 altında “Çarşamba girmeliyim” görünür. Pazartesi günü önceki güne düşen girişte Pazar adının göründüğünü kontrol edin. Sonuç iki satırda kalır; sayısal gün farkı gösterilmez.
5. Gün değiştirip geri dönün, modalı kapatıp açın → bölüm kapalı başlar. Kaydedilmiş saati aynı gün/haftada yeniden açın; başka gün ve haftanın seçiminin korunmasını, sayfa yenilemesini ve depolama hatasında son başarılı kaydın korunmasını kontrol edin. Planı sıfırla başarılıysa bölümün kapandığını doğrulayın.
6. Gün eylemleri İzin → Kilitle → Planlayıcı sırasındadır. İzin seçildiğinde yalnız soldaki düğme İzinli gösterir; aynı düğme izni kaldırır. Sağdaki süre alanı boş kalır ve minimum yüksekliği korunur. Kilit ikonu seçildiğinde vurgulu kapalı kilit, süre alanında kilit ikonlu sabit süre görünür. Aynı ikon düzenlemeyi yeniden açar; açıklaması ve erişilebilir adı Süreyi kilitle / Kilidi aç olur. İkon düğmesinin ölçüsü ve süre alanının yüksekliği durum değişiminde korunur. Manuel kilitte bölüm açılamaz; tamamlanmış, izinli/kapalı günlerde ve Çalışma düzeni sekmesinde görünmez. Farklı süreli başka açık gün varken Açık günlere uygula, süre kontrolünün altında sağa hizalı görünür. Tıklama sonrasında mor zemin oluşmaz; Tab ile odaklanınca kenarlık ve alt çizgi görünür. Seçili gün kilitliyken toplu uygulama kullanılabilir kalır. Dar ekranda kontrollerin sığmasını ve klavye odağının görünmesini kontrol edin.

### Planlama etkileşim kabulü

Beklenen sonuçlar [Planlama kurallarındaki](rules/week-schedule.md) örneklerden alınır. Demo deposunda gerçek hafta planı alanlarını ve Yeni hafta taslağını ayrı kontrol edin.

1. Mesai planı → Planlama → Bu hafta. Açık rapor haftasının kayıtlarını ve izinlerini kontrol edin. Geçmiş gün kartı ve seçili gün detayı aynı saatleri göstermeli. İzinli ve saat bilgisi olmayan kartlarda saat satırı görünmemeli. Normal hafta Planlayıcısında bugünün kayıtlı girişi devre dışı olmalı ve altında “İlk giriş” etiketi bulunmamalı.
2. Yeni hafta, 8 saatlik gün → giriş 09:00, çıkış 16:00. Kart ve detay aynı saatleri, özet 7 saatlik günün etkisini göstermeli. Çıkışın **×** düğmesine basın → giriş 09:00 kalmalı, çıkış 17:00 hesaplanmalı ve odak çıkışa dönmeli. Ters yönü, tek bölümün silinmesini ve bugünün kayıtlı girişinde temizleme düğmesinin bulunmamasını da kontrol edin.
3. Bir günü iki saatle 7 saate sabitleyin, kalan günlerden birinde yalnız giriş belirleyin. Dağıtımdan önce diğer günlerin süreleri değişmemeli. Eşit dağıtım iki saati belirlenmiş günü korumalı ve uygun tek saatli günün karşı saatini güncellemeli. Aynı girdide son güne dağıtımı ve kapasite yetersizliğini de kontrol edin.
4. Yeni hafta taslağına saat, izin ve dağıtım ekleyin. Sekme, modal ve sayfa yeniden açıldığında taslak geri gelmeli. Masaüstünde aynı hesabı yeniden açın ve başka hesabın taslağı görmediğini doğrulayın. **Hesabı sıfırla** sonrasında boş taslak yeniden yüklemede korunmalı. **Bu hafta** denemesinde **Bu haftaya uygula** seçili haftanın planını güncellemeden çıkmaz ve uygulandı mesajını gösterir; uygulanmayan Bu hafta denemesi modal kapanınca sona ermeli.
5. Dar ekranda karttaki saatlerin, saat/dakika alanlarının ve temizleme düğmelerinin yatay taşma yapmadığını kontrol edin. Klavyeyle temizleme düğmelerine erişin ve alanların açık/kapalı durumunu doğrulayın.
6. Hafta seçici WeekPicker geçmiş haftada **Bu haftaya dön**, Mesai planında **Mesai | Yarım gün | İzinli**, giriş-çıkış raporunda satır içi **İzinli işaretle / İzni kaldır**, [Yemek menüsünde](../src/components/meals/menu-modal.tsx) bugünün menüsü ve [Mini kartta](../src/components/mini/mini-dashboard.tsx) açık kapatma + Yenile düğmesi tarayıcıda ve birim testlerde ([Mini kart](../src/components/mini/mini-dashboard.test.tsx), [yemek yanıtı](../src/lib/meals/response.test.ts), [yemek rotası](../src/server/meals-route.test.ts), [yemek modalı](../src/components/meals/menu-modal.test.tsx), [şehir tercihi](../src/data/meal-city.test.ts), [Planlama](../src/components/week-schedule-preview.test.tsx), [Rapor](../src/components/attendance/report-table.test.tsx)) doğrulanır.

## Tarayıcı ve gerçek kaynak

[Mesaim demosu](demo.md) ortak bileşenleri örnek kayıtlarla incelemek içindir. Arayüz kabulünü ilgili senaryoyu seçip işlem ve sonuç metinlerini, boş/hata durumlarını ve dar ekran yerleşimini tarayıcıda kontrol ederek yapın. Gerçek PDKS erişimi ve kurum kapasitesi için hedef kurum ortamında kaynak kabulünü yapın.

Gerçek kaynak ve dağıtım kabulünde kurum ağı, kullanıcı hesabı ve hedef çalışma ortamı kullanılır. `/api/health` uygulamanın ayakta olduğunu gösterir. PDKS bağlantısını gerçek giriş ve rapor isteğiyle kontrol edin.

Kaynak adaptörü için `bun test ./src/server/pdks.test.js` sahte yanıt ve saatle son istek zamanını, tarihli `Retry-After` hesabını ve rapor kurtarma beklemesini sınar. Beklenen davranış [kaynak politikasındadır](rules/source-policy.md).

Kaynak sayfalaması değiştiğinde birden çok sayfalı kişisel bir haftayı PDKS ve Pofis'te aynı tarih aralığı, tam gün ve tüm işlem noktalarıyla açın. PDKS'nin toplam kayıt sayısı, başarılı `/api/report` yanıtındaki `passages` sayısıyla eşleşmelidir; kaynak arada değişirse iki raporu yeniden alın. Raporun arayüzde açıldığını da kontrol edin. Kişisel kayıtları ve oturum verilerini doğrulama çıktısına taşımayın.

Yerel oturum ölçümü için `bun scripts/benchmark-sessions.ts 100` çalıştırılabilir. [Betik](../scripts/benchmark-sessions.ts) sahte kaynak ve izole oturum dosyaları kullanır; geçici sonuç `work/session-benchmark/latest.json` dosyasına yazılır. Sonuç incelendikten sonra temizlenir; gerçek PDKS iş yükü ayrıca ölçülür.

## Masaüstü kabulü

Paketleme, süreç ve installer kabulünün ayrıntılı kapsamı [masaüstü rehberindedir](desktop.md#tekrarlanabilir-kabul). Değişikliğe göre şu komutları seçin:

| Kontrol | Komut / sınır |
| --- | --- |
| Electron ve bildirim birimleri | `bun run test:desktop` |
| Beni hatırla | `bun test src/desktop/remembered-session.test.ts src/data/remembered-electron.test.ts`; sahte kaynakla eşzamanlı oturum kontrolü, zorunlu yeniden giriş, bekleme süresi ve açık giriş/çıkış yarışı; geçici profille gerçek Electron şifrelemesi, çerez taşıması ve yemek menüsünde oturum bitişinden sonra yeniden giriş. Hedef macOS/Linux anahtarlığı ve gerçek kurum hesabı ayrıca doğrulanır. |
| Hesaba göre Electron planı | `bun test src/server/work-plan-storage.test.js src/server/work-plan-route.test.js src/server/desktop-plan-session.test.js src/server/pdks.test.js src/data/desktop-work-plans.test.ts src/data/desktop-work-plans-react.test.ts src/data/pdks-plan-session.test.ts`; cihaz kabulü [plan doğrulamasındadır](#plan-doğrulaması). |
| Kabuk ve dağıtım betiklerinin tüm birimleri | `bun test ./electron ./scripts/electron`; `.cjs` dosyaları için açık dizin seçimi gerekir |
| Paket açılışı | `bun run test:desktop:smoke <paket-klasörü>` |
| Windows installer | `bun run test:desktop:distribution`; landing komutu için `--site ../pofis-landing` |
| macOS installer | Native ARM64 ortamında `bun scripts/electron/macos-distribution-test.cjs --site ../pofis-landing`; Intel statik kontrolü [yayın rehberinde](release.md#cache-ve-süre-ölçümü) |
| Installer kapanışı | `bun test ./scripts/electron/install-close.test.cjs ./scripts/electron/install-macos.test.cjs`; Windows'ta `POFIS_TEST_BASH` Git Bash yolunu gösterir |
| Windows arşiv sınırları | `bun test ./scripts/electron/install-archive.test.cjs`; sistem aracı ve .NET açıcı |
| Windows ZIP üretimi | `bun test ./scripts/electron/archive.test.cjs`; .NET ZIP çıktısının sistem aracı ve .NET ile açılması, Unicode dosya/klasör adları ve içerik, gizli dosyalar, boş klasörler, `.zip.partial` ve mevcut hedefin korunması |
| Windows sunucu ASAR'ı | `bun test ./scripts/electron/pack-server.test.cjs`; beklenmeyen Next girişinde kaynağı koruyarak durma. Sunucunun bağımlılık/statik dosyalarıyla çalışması ve kapanması gerçek paket açılış kabulünde; eski paketten güncelleme dağıtım kabulünde doğrulanır. |
| Güncelleme arayüzü | Güncel standalone sonrasında `bun scripts/electron/update-demo.cjs --verify`; [senaryolar](desktop.md#güncelleme-bildirimini-deneme) |
| Sürüm geçmişi | Masaüstü ve 390 px genişlikte girişle aynı içerik genişliği, başka bir görünümden veya güncelleme modalından sayfanın başında açılış, açık geçmişte aynı sürüme tekrar basınca konumun korunması, hedef sürümün vurgusu, beş dokunuşluk sürüm notu, başlıktan veya sürümden başka kontrole geçince sayacın sıfırlanması, klavye odağı, açık/koyu tema ve public katalog kesildiğinde paket geçmişine dönüş |
| Bildirim arayüzü ve IPC | Güncel standalone sonrasında `bun scripts/electron/notification-demo.cjs --verify`; sağlayıcılar fixture'dır |
| Bildirim zamanlaması ve tercih sıfırlaması | `bun test src/domain/rules/notifications.test.ts src/desktop/notification-runtime.test.ts src/desktop/notification-store.test.ts src/desktop/telegram.test.ts src/desktop/install-notifications.test.ts src/data/pdks-lifecycle.test.ts`; sahte saat ve sağlayıcı, geçici hesap dosyası. Telegram beklemesi ile hesap ve tercih değişimlerinde gönderim kaydı [bildirim sözleşmesine](rules/notifications.md#gönderim-ve-hesap-ayrımı) göre sınanır. Kayıt hatası Bildirimler'de görünür; Mini raporu kendi durumunu korur. |
| Sistem panosu | Önce `bun run desktop:prepare`, ardından `bun scripts/electron/clipboard-smoke.cjs --isolated-desktop`; panoyu değiştirdiği için yalnız izole CI/VM masaüstünde |
| Electron motor geçişi | Gerçek önceki/yeni paketlerle [motor geçişi kabulü](desktop.md#motor-geçişi-kabulü) |

Genel paket/kurulum kabulleri `POFIS_TEST_BLOCK_ANALYTICS=1` ile Google trafiğini engeller; loopback erişimi sürer. GA4 alanları ve hesap kimliği [ölçüm testlerinde](analytics.md#doğrulama) sahte `window.dataLayer` ile doğrulanır.

Sürüm geçmişinin veri ve yayın kontrolleri: `bun test src/domain/changelog.test.ts src/app/api/changelog/route.test.ts ./scripts/electron/prepare-site.test.cjs ./scripts/electron/release-notes.test.cjs ./scripts/electron/publish.test.cjs`. Geçerli takvim tarihi, sürüm sırası, public katalogda aynı/yeni sürüm seçimi, eski/bozuk katalog ve ağ hatasında paket geçmişi, katalog notlarının taslağa aktarılması, özgün metin ve alanların korunması ve hazırlanan katalog değiştirilince yayından önce reddetme sınanır. Ağ yanıtları fixture, dosyalar geçici dizindir; bu sonuç canlı Cloudflare yayını veya paketli Electron gezinme kabulü sayılmaz.

Windows kapanış testleri izole kurulumdaki süreci sonlandırıp dış sürecin korunduğunu doğrular. macOS fixture testleri sistem işlemlerini taklit eder; native kabul gerçek `osascript`, ZIP ve uygulama süreçlerini kullanır. Gatekeeper, sistem izinleri, bildirim görünümü ve gerçek PDKS akışını hedef cihazda doğrulayın.

## Linux ve ortak Unix installer kabulü

Ortak installer testleri: `bun test ./scripts/electron/unix-installer.test.cjs ./scripts/electron/install-macos.test.cjs ./scripts/electron/install-linux.test.cjs`. Windows’ta POFIS_TEST_BASH Git Bash yolunu, POFIS_TEST_PYTHON Python executable yolunu gösterir; Linux’ta sistem Bash/Python 3 kullanılır. Platform seçiminde karşı işletim sisteminin kodunun çalışmadığı, argüman ve hata kodu korunumu, güvenli arşiv açma, sürüm politikası, yeni pencere hatasında geri alma ve profil koruyan kaldırma izole fixture’larda sınanır. Python fixture’ları Linux süreç/anahtarlık kabulü sayılmaz.

Linux paketi mevcut macOS runner’ında ortak standalone çıktısıyla üretilir; statik kabulün kapsamı [yayın rehberindedir](release.md#cache-ve-süre-ölçümü). Ayrı Linux runner çalıştırılmaz. macOS üzerinde `bun scripts/electron/linux-static-check.cjs <linux-paket-klasörü>` paketin dosya/mimari/izin sözleşmesini kontrol eder; bu sonuç Linux açılış veya anahtarlık kanıtı değildir.

Native kabul için Ubuntu 24.04 LTS x64 cihazı veya izole VM kullanın. Paket çıktısını `dist/linux/Pofis-linux-x64-<kimlik>` altına, sürüm arşivini ve manifesti `dist/releases/linux/x64` altına alın. Kaynak bağımlılıkları ve Electron Linux runtime’ı da kurulmuş olmalıdır. Xvfb, oturum D-Bus’ı, GNOME anahtarlığı ve masaüstü kütüphanelerini hazırlayın. [AppArmor kabul hazırlığı](../scripts/electron/linux-ci.cjs), `bun scripts/electron/linux-ci.cjs sandbox --isolated-desktop` açık seçeneğiyle yalnız izole Ubuntu ortamında bu checkout’un test executable yollarına izin verir; normal kullanıcı kurulumunu installer yönetir.

Aynı D-Bus/anahtarlık oturumunda önce `bun scripts/electron/smoke.cjs <linux-paket-klasörü>`, ardından `bun scripts/electron/linux-distribution-test.cjs --site ../pofis-landing` çalıştırın. Dağıtım kabulü gerçek Electron/Next paketiyle kurulum ve güncelleme zincirini sınar; terminal yanıtları ve önceden yüklenen AppArmor profili test sınırıdır. `bun scripts/electron/notification-demo.cjs --verify` gerçek anahtarlığı kullanır; Telegram sağlayıcısı ve yerel bildirim görüntüleyicisi fixture’dır. Bildirim kabulünde sıfır çıkış kodu ve tamamlanma mesajı birlikte aranır. GNOME tepsisi, sistem bildirimi, ilk AppArmor onayı ve gerçek PDKS oturumu hedef Ubuntu cihazında ayrıca doğrulanır; [destek kapsamı](desktop.md#ubuntu-2404-lts-x64-ve-ortak-unix-kurulumu).

## Sonuçların yönetimi

Her sonucu kullanılan kaynak, paket ve ortamla birlikte bildirin. Motor geçişini gerçek önceki/yeni paketlerle, pencere ve kurulum davranışını hedef işletim sisteminde doğrulayın. Statik paket kontrolü dosya/mimari sözleşmesini, fixture testi kendi senaryosunu kanıtlar.

Sonucu ve kanıtın sınırlarını kullanıcıya bildirin. Tamamlanan doğrulamaların rapor, ekran görüntüsü, `work/` ve `output/` geçici çıktılarını temizleyin (`bun run clean:work`). Geçerli ürün kararlarını ilgili sözleşmeye, açık bulguları görev listesine taşıyın. Davranış testleri ve demo üzerinden elle tarayıcı kabulü doğrulama yönteminin parçasıdır.

## Pofi Mini kabulü

Davranışın sahibi [masaüstü rehberi](desktop.md#pofi-mini-ve-macos-menü-çubuğu), oturum ve rapor yarışlarının sahibi [PDKS hata sözleşmesidir](pdks-errors.md#kullanıcı-davranışı).

### Otomatik kontroller

| Kontrol | Kapsam |
| --- | --- |
| [Pencere](../electron/mini-window.test.cjs) | Gizli hazırlık, gösterme öncesi macOS uygulama odağı, tek yükleme/pencere, hızlı aç/kapat, sabitleme, sınırlar, gecikmiş odak kaybı ve taşınan panelin ekran sınırı değişimindeki konumu, yükleme/renderer hatasından toparlanma, IPC yetkisi ve kapanış |
| [Tray ve menü](../electron/background.test.cjs) | macOS hızlı tıklama adaptörü, sağ tık, ana pencereye dönüş ve çıkış |
| [PDKS yaşam döngüsü](../src/data/pdks-lifecycle.test.ts) | İzole React/Electron ortamında gizli hazırlık, istek paylaşımı, rapor/oturum yarışı ve yeniden yükleme; hafta ve hesap değişimi, başarısız işlemler, oturum bitişi ve dinleyici temizliği |
| [Bildirim adaptörü](../src/desktop/install-notifications.test.ts), [plan depolama](../src/data/work-plans.test.ts), [saat](../src/data/clock.test.ts) | Pencereler arası rapor/plan aktarımı, oturum olayları ve görünürlüğe bağlı saat |
| [Senaryo kabulü](../scripts/electron/scenario-acceptance.cjs) | Yerelde gerçek Electron'da sürüm, uygulama kökü ve simge; gizli hazırlık ve aynı pencerenin gösterilmesi, macOS'ta gizli uygulamadan Mini açılışı, tema/plan senkronizasyonu, sekiz mesai senaryosu, bağlantı/oturum toparlanması, native menü, sandbox ve kapanış |
| [Smoke](../scripts/electron/smoke.cjs) | Mini açılışı, sabitleme, IPC köprüsü ve ana pencereye dönüş |

Güncel paketle senaryo kabulünü çalıştırın:

```sh
bun scripts/electron/scenario-acceptance.cjs <paket-klasörü>
```

Kaynak kabuğunu güncel standalone ile sınamak için:

```sh
bun scripts/electron/build.cjs
bun scripts/electron/scenario-acceptance.cjs --source
```

Senaryo modu geçici profil ve örnek HTTP yanıtları kullanır; profil koşu sonunda temizlenir. Senaryo kabulü yerelde çalıştırılır; sürüm akışında [smoke paket kabulü](release.md#bir-sürüm-yayımlama) çalışır.

macOS koşusu ana pencere kapalıyken ve görünür ana pencereyle uygulama gizlendiğinde Mini'yi yeniden çağırır; panelin görünür ve odakta, ana pencerenin gizli kaldığını doğrular.

### Performans ölçümü

Senaryo kabulü, hazır pencerenin ilk native `show` süresini, beş tekrar açılışı ve gizli renderer'ın kullanım öncesi/sonrası iki saniyelik CPU/working-set örneklerini yazdırır (`preloadedIdle`/`idle`). Tekrar ölçümlerinde panel sabitlenir ve her örnekten önce gizlenir. Sonuçları kullanılan kaynak/paket ve işletim sistemiyle birlikte değerlendirin; fiziksel tıklama ile ilk boyanmış kare arasındaki gecikmeyi cihazda ölçün.

### Cihazda etkileşim ve görünüm

- Intel ve Apple Silicon macOS'ta başka bir uygulama öndeyken, ana pencere Command-W ile kapatılmışken, Command-M ile küçültülmüşken ve görünür ana pencereyle Command-H sonrasında Mini'yi çağırın → panel görünür ve odakta, ana pencere gizli veya küçültülmüş kalır. Mini'den Pofis'i açın → ana pencere görünür, panel gizlenir. Ana pencere açıkken Mini'yi çağırın → ana pencere açık kalır. Gizli panelden başlayarak iki, üç ve beş hızlı sol tıklamayı deneyin → çift sayıda panel gizli, tek sayıda görünür kalır. Hazırlık sürerken de son görünürlük tercihi korunur. Sabitlenmiş paneli taşıyıp yeniden çağırın ve Pofis ile başka bir uygulamanın tam ekranları arasında geçin → panel aynı konumda kalır. Sabitlenmemiş panel dışarı tıklama ve Escape ile gizlenir; sabitlenmiş panel açık kalır. Sağ tık, kısayol ve Dock eylemlerini kontrol edin. Windows'ta tray sol/sağ tık ve ana pencereye dönüşü deneyin.
- Ana pencerede tema veya plan değiştirin → açık Mini güncellenir. Çıkış/hesap değişimi ve oturum bitişinde eski rapor temizlenir; yeni girişte yeni hesabın raporu gelir.
- Canlı mesai, hedefe ulaşma/aşma, izin, kayıtsız gün, belirsiz kayıt ve hata durumlarını kontrol edin. Hedef `16:00:17`, saat `16:00:00` → kalan `17 sn` görünür. Bozuk plan kaydı hata durumuna geçer.
- Açık/koyu tema, kısa ekran ve içerik geçişlerinde pencere içeriğe uyar, çalışma alanında kalır ve yatay taşmaz. Klavye odağı görünürdür. `--capture` seçeneği açık/koyu görüntüleri `dist/electron/checks/preview` altına kaydeder; inceleme sonunda temizleyin.
- macOS geri sayımını hedef öncesi/sonrası, çıkış kaydı ve gün değişiminde kontrol edin. “Hedefe kalan süreyi göster” tercihini değiştirip uygulamayı yeniden başlatın → tercih korunur.
