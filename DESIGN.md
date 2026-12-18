---
name: Pofis
description: Mesaiye biraz Pofi
colors:
  primary: "#1b52c2"
  primary-hover: "#14409c"
  primary-content: "#ffffff"
  soft: "#e3eefc"
  accent-text: "#143f99"
  duration-recorded: "#1b52c2"
  duration-estimated: "#16829b"
  dark-duration-recorded: "#6cc5f0"
  dark-duration-estimated: "#5e92d9"
  page: "#f2f5fa"
  sidebar: "#142034"
  surface: "#ffffff"
  subtle: "#e6ecf5"
  border: "#d5dfee"
  control-border: "#72849e"
  text: "#121d2e"
  secondary: "#475973"
  muted: "#576a85"
  success: "#15795b"
  warning: "#a65308"
  error: "#b6494f"
  dark-page: "#0c0f14"
  dark-sidebar: "#112442"
  dark-surface: "#141820"
  dark-subtle: "#1e2430"
  dark-border: "#2b3342"
  dark-control-border: "#77879c"
  dark-text: "#f2f5fa"
  dark-secondary: "#b2bfcf"
  dark-muted: "#92a2b5"
  dark-primary: "#6cc5f0"
  dark-primary-hover: "#8fd4f5"
  dark-primary-content: "#0a1624"
  dark-soft: "#162d47"
  dark-accent-text: "#b3e3fc"
  dark-success: "#81c9a6"
  dark-warning: "#e8ae72"
  dark-error: "#ea9a9d"
typography:
  body:
    fontFamily: "Figtree Variable, sans-serif"
    fontSize: "14px"
    lineHeight: 1.5
  page-title:
    fontFamily: "Figtree Variable, sans-serif"
    fontSize: "30px"
    fontWeight: 700
    lineHeight: 1.2
  section-title:
    fontFamily: "Figtree Variable, sans-serif"
    fontSize: "18px"
    fontWeight: 600
    lineHeight: 1.3
  modal-title:
    fontFamily: "Figtree Variable, sans-serif"
    fontSize: "20px"
    fontWeight: 600
    lineHeight: 1.3
  label:
    fontFamily: "Figtree Variable, sans-serif"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: 1.4
  helper:
    fontFamily: "Figtree Variable, sans-serif"
    fontSize: "12px"
    lineHeight: 1.4
  compact:
    fontFamily: "Figtree Variable, sans-serif"
    fontSize: "13px"
    lineHeight: 1.4
  card-title:
    fontFamily: "Figtree Variable, sans-serif"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: 1.4
  character-title:
    fontFamily: "Figtree Variable, sans-serif"
    fontSize: "26px"
    fontWeight: 600
  identity-name:
    fontFamily: "Figtree Variable, sans-serif"
    fontSize: "24px"
    fontWeight: 600
  metric:
    fontFamily: "Figtree Variable, sans-serif"
    fontSize: "29px"
    fontWeight: 700
    fontVariantNumeric: "tabular-nums"
    lineHeight: 1.15
  metric-unit:
    fontFamily: "Figtree Variable, sans-serif"
    fontSize: "15px"
    fontWeight: 500
    fontVariantNumeric: "tabular-nums"
rounded:
  indicator: "4px"
  control: "8px"
  panel: "12px"
  modal: "16px"
  pill: "999px"
spacing:
  xs: "4px"
  sm: "8px"
  control: "12px"
  md: "16px"
  panel: "24px"
  lg: "32px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-content}"
    rounded: "{rounded.control}"
    height: "40px"
    padding: "8px 16px"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    height: "40px"
    padding: "8px 16px"
  control-compact:
    height: "36px"
  control-small:
    height: "28px"
  icon-button-small:
    width: "32px"
    height: "32px"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.panel}"
    padding: "24px"
---

# Pofis — Tasarım sözleşmesi

## Overview

Pofis'in görsel karakteri sakin, özenli ve hafif oyuncudur. Nötr, hafif kırık beyaz yüzeyler ve koyu metinler arayüzün omurgasıdır. Renkler tutarlı rollerle kullanılır:

- **Marka vurgusu (varsayılan Amiral’de lacivert/kobalt):** Marka kimliği, seçili durum, odak ve birincil eylem.
- **Nötr tonlar:** İçerik, raporlar, formlar ve boşluklar.
- **Yeşil:** Başarılı işlem veya bağlı durum.
- **Turuncu:** Dikkat gerektiren durum.
- **Kırmızı:** Hata veya başarısız işlem. Mesai farkları süreye ait nötr/marka rollerini kullanır.

Durumlar renk yanında metin, simge veya dokuyla da anlaşılır.

## Colors

| Rol | Kullanım |
| --- | --- |
| `page` / `dark-page` | Sayfa zemini. |
| `sidebar` / `dark-sidebar` | Varsayılan Amiral’de açıkta derin lacivert (`#142034`), koyuda derin mücevher laciverti (`#112442`) yan menü ve ince sağ ayraç; tüm temalarda yan menü ile oda yüzeyi ayrımını koruyan dokuz `--sidebar-*` token’ıyla çalışır (giriş/public görünümünde `.app-shell-public .app-header` bunları yeniden `--surface` üzerine sıfırlar). |
| `surface` / `dark-surface` | Kart, modal ve form yüzeyleri. |
| `subtle` / `dark-subtle` | Yardımcı yüzey, hover zemini, pasif ilerleme izi. |
| `border` / `dark-border` | Dekoratif ayraçlar ve kart sınırları; düşük kontrast bilinçlidir. |
| `control-border` / `dark-control-border` | Boş metin/sayı alanının veya seçicinin varlığını tanımlayan gerekli sınır. |
| `text` / `dark-text` | Ana içerik, süre, yemek adı, hesap sonucu. |
| `secondary` / `dark-secondary` | Etiketler, destekleyici simgeler ve ikincil açıklamalar; hafif lacivert-arduvaz alt tonlu nötr gri. |
| `muted` / `dark-muted` | Okunur kontrastı koruyan yardımcı metin, tarih, birim ve düşük öncelikli bilgi. |
| `primary` / `dark-primary` | Birincil buton, seçili kontrol, vurgu. |
| `primary-content` / `dark-primary-content` | Dolgulu birincil butonun **üzerindeki metin/simge**. |
| `soft` / `dark-soft` | Seçili satır, hafif vurgu etkileşim zemini, Pofi'ye ait küçük ayrıntılar. |
| `accent-text` / `dark-accent-text` | `soft` yüzey üzerindeki metin ve bağlantılar. |
| `success`, `warning`, `error` | Yalnızca gerçek durum semantiği; koyu temada `dark-*` eşleri. |

Metin hiyerarşisi `text → secondary → muted` sırasını izler. `secondary`, varsayılan Amiral’de açık temada `#475973`, koyu temada `#b2bfcf` olarak ortak token üzerinden uygulanır. Marka vurgusu `primary` ve `accent-text`, süre çubuğunun tahmin dolgusu ise `duration-estimated` rolündedir.

**Tema kuralı:** Açık ve koyu tokenlar aynı anlamsal rolleri sürdürür. Koyu temada parlak vurgu dolgulu butonların metin/simgesi `dark-primary-content` kullanır.

Kontrol sınırı bileşenin rolüne göre seçilir:

| Bileşen | Sınır ve durum |
| --- | --- |
| Kart/panel | Dekoratif `border`. |
| Segmentli seçim kapsayıcısı | `border` veya `subtle` yüzey. |
| Metinli ikincil buton, +/−, kapatma | Metin/simge kontrolü tanımlar; hafif `border`, sade yüzey veya çerçevesiz görünüm. |
| Boş input/select | `control-border`; sınırın komşu zemine kontrastı en az 3:1. |
| Seçilebilir gün | Nötr sınır; seçimde `soft`, `accent-text`, gerektiğinde `primary`; seçimi erişilebilir durum ve işaret de bildirir. |
| Klavye odağı | Kontrolün sınır rengi, zemini, metin rengi veya alt çizgisiyle görünür olur. |

Mevcut `muted` ve koyu tema paleti korunur. Sınır kuralları ve hedef boyutları [WCAG 1.4.11](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html) ve [WCAG 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) ayrımını izler.

Açık temada `control-border`, varsayılan Amiral’de `surface` üzerinde 3,81:1, `page` üzerinde 3,49:1 ve `subtle` üzerinde 3,21:1 kontrast verir; `auditModeTokens` tüm 14 temada `surface` ve `page` üzerinde en az 3:1 kontrastı doğrular. Plan süre alanının çevresini stepper'ın `surface` zemini sağlar; +/- butonları kendi hafif yüzeylerini kullanır.

### Kayıtlı ve tahmini süre

[Kayıtlı süre ve anlık tahmin](docs/rules/duration.md) görsel olarak şu rollerle ayrılır:

- **Kayıtlı:** Marka kobalt mavisi, `duration-recorded` (`#1B52C2`).
- **Tahmini:** Komşu petrol-turkuaz tonu, `duration-estimated`.
- Diğer atmosferik temalarda kayıtlı ve tahmini dilimler komşu iki uyumlu tonla ayrılabilir; her iki ton da `surface-subtle` üzerinde en az 3:1 kontrastı korur.
- Koyu temada `dark-duration-recorded` ve `dark-duration-estimated` kullanılır.
- Süre çubuklarında kayıtlı ve tahmini bölümleri bitişik, kesintisiz iki düz tonla göster. Günün akışında lejant `Kayıtlı / Tahmini` etiketlerini gösterir. Toplam süre ana okumada yer alır; günlük süre ve hedef fare, klavye ve dokunmayla açılan tooltip'te sunulur.
- Zemin ile anlamlı grafik bölümleri arasında en az **3:1** kontrast hedefle. Dolgu anlamları lejant etiketleriyle açıklanır.
- Yüzdeler %100'ü aşabilir; ilerleme çubuğunun genişliği en fazla %100'dür. Hedef üzerindeki süre aynı süre paletini kullanır.
- Hesaplarda saniye hassasiyetini koru. Büyük sayıda saat/dakika baskın, saniye ve birimler ikincil kalsın.

Renk değerleri frontmatter'da, uygulama karşılıkları ortak süre tokenlarındadır.

## Typography

- **Sayfa başlığı:** `page-title`; sayfa başına bir ana başlık.
- **Bölüm başlığı:** `section-title`; gerektiğinde semantik hiyerarşi korunarak daha küçük kart başlığı kullanılabilir.
- **Dashboard kart başlıkları:** Günün akışı, Haftalık toplam, Giriş-çıkış raporu ve Pofi aynı `h2` rolünü kullanır: `section-title` (18 px/600, 1.3), doğal harf aralığı, `ink` rengi ve sıfır dış boşluk. Tarih ve yüzde ayrı ikincil bilgi olarak kalır. Ortak stil [dashboard stillerinde](src/app/pofis.css) tanımlıdır.
- **Modal başlığı:** `modal-title` (20 px/600, 1.3); bölüm başlığından ayrı basamaktır.
- **Ana metin:** `body` (14 px).
- **Etiket/kontrol metni:** `label`.
- **Yardımcı metin:** `helper` (12 px), yalnızca gerçekten ikincil bilgi.
- **Metrikler:** `metric`; sayıların arasında genişlik atlamaması için `tabular-nums`.
- **Metrik birimi:** büyük metriklerde `metric-unit` (15 px/500); kompakt veya dar kartlarda ana rakama göre 12–13 px olabilir. Saniye ikincil hiyerarşisini korur.
- Yazı ağırlıkları: gövde ve menü seçenekleri **400**, etiket ve düğmeler **500**, bölüm/modal başlıkları ve kısa vurgular **600**, sayfa başlıkları ve ana metrikler **700**. Marka yazısı kendi çizimini korur. `card-title` iç içe kart başlıkları ve ikincil metriklerde, `compact` kısa destek bilgisinde kullanılır. `character-title` Pofi odasının karşılama başlığına, `identity-name` kimlik kartındaki ada aittir.
- Form metni masaüstünde `body` ölçüsünü kullanır. Dokunmatik kullanımda düzenlenebilir alanlar 16 px'e çıkar; bu, küçük yazılı alanlarda otomatik odak yakınlaşması yapan mobil tarayıcılar için ürün tercihidir. Tarayıcı yakınlaştırması açık kalır.

Metin, kullanıcının mevcut bilgiyi anlamasına veya sonraki eylemi seçmesine yardım eder. Sistem ve Pofi sesleri [ton rehberinde](docs/brand/pofi-tone-guide.md) yönetilir.

## Layout

- **4 / 8 / 12 / 16 / 24 / 32 px** ortak aralık ölçeğidir. Grafik konumu, ikon hizası ve metin ölçüleri kendi geometrisini korur. Bileşen istisnasını kendi CSS sahibinde gerekçesiyle yönet; aynı ihtiyaç tekrarlandığında ortak role taşı.
- Kart iç boşluğu varsayılan `spacing.panel` (24 px). Büyük modal veya geniş alanlarda gerekirse 32 px kullanılır.
- Mesaim kartları ve rapor satırları 1170 px ve altında 16 px iç boşlukla aynı çizgiden başlar. Kartlar arasında yatay ve dikey 16 px, 520 px ve altında 8 px boşluk kalır. Haftalık izin uyarısında simge ilk metin satırının ortasına hizalanır. Eylemler alta geçtiğinde metnin başladığı çizgiden devam eder.
- Yıllık izin dağılımında aylar için 308 px alan kalmadığında ay şeridi altışarlı iki satıra geçer.
- Başlık ile açıklama arasında çoğunlukla 4–8 px; açıklama ile ilgili kontrol arasında 12–16 px.
- Aynı kontrol grubunda 8–12 px; ayrı içerik gruplarında 24–32 px.
- Input ve ana kontrol için varsayılan minimum yükseklik 40 px, kompakt kontrol için 36 px, küçük metinli kontrol için 28 px'tir. İkon butonu varsayılan 40 px; modal kapatma/geri ve kompakt +/- için küçük basamak 32 px'tir. Metin büyüdüğünde kontroller içerikle uzar. Görsel boyut ile tıklama hedefi ayrı değerlendirilir: WCAG 2.5.8 hedefi en az 24×24 CSS px veya geçerli istisnadır. Pofis'in dokunmatik kullanım tercihi 44 px hedeftir.
- Kartlar içerik kadar uzar.
- Kart, modal ve kontrol radius'ları kendi rollerinde tutarlı kalır. Rozetler/pill'ler yalnızca anlamlı bir seçili durum için kullanılabilir.
- Sütun sayısını ve içerik genişliğini göreve ve okunabilirliğe göre seç.
- Yedi sütunlu tarih seçiminde hücreler en az 24 px genişlik ve standart kontrol yüksekliğini sağlar. Dokunmatikte 44 px yükseklik korunur; yedi hücre yatay kaydırma gerektirmeden ekrana sığar.

## Elevation & Depth

Yüzeyler zemin ve ince sınırla ayrılır. Kartın hafif gölgesi, popover ve modal gölgesi ortak CSS tokenlarından gelir: `--card-shadow`, `--popover-shadow`, `--modal-shadow`. Odak ve kontrol sınırları [etkileşim kurallarını](#etkileşim-ve-formlar) kullanır.

## Shapes

Kontroller `rounded.control` (`--radius-control`), paneller `rounded.panel` (`--radius`), modallar `rounded.modal` (`--radius-modal`) kullanır. Grafik uçları, tablo lejantı ve küçük işaretler `rounded.indicator` (`--radius-indicator`) basamağındadır. İç içe sınırların optik hizası için dış radius eksi sınır kalınlığı hesaplanabilir. Daireler ve kapsül biçimleri işaret, anahtar ve belirgin gezinme kontrollerinde kullanılır.

Yerel görsel ölçüler: haftalık grafik sütunlarının üst köşeleri 5 px, Pofi not defterinin önceki/sonraki gezinme düğmeleri 24 px radius kullanır. Dar ekran marka yazısı 23 px'tir; bu ölçü metin hiyerarşisinden ayrı marka yerleşimine aittir.

## Components

### Etkileşim ve formlar

- **Eylem hiyerarşisi:** Birincil eylem vurgu dolgulu; ikincil eylem hafif çerçeveli veya sade metin; tehlikeli eylem kırmızıdır.
- **Seçili durum:** `soft` yüzey + `accent-text` ve gerektiğinde birincil kontur; erişilebilir seçim durumu ve görünür işaret.
- **Hover:** Hafif yüzey veya `primary-hover`; kontrolün konumu ve boyutu değişmez.
- **Metin butonu:** [Ortak `.text-button` stili](src/app/globals.css) varsayılan olarak 8 px dikey, 12 px yatay iç boşluk kullanır; hover zemini bu alanı doldurur. Footer'daki kompakt güncelleme eylemi 4 px dikey, 8 px yatay boşluk ve küçük kontrol yüksekliğini kullanır. Satır içi bağlantılar renk ve alt çizgiyle geri bildirim verir. İkon kontrolleri kendi kare tıklama alanını korur.
- **Focus-visible:** Klavyeyle erişilebilen kontrollerde mevcut sınır rengi, zemin, metin rengi veya alt çizgi değişerek odağı belirginleştirir. Gölge yüzey derinliği için kullanılır.
- **Input:** `surface` zemini, `control-border` sınırı, tutarlı etiket ve yardımcı metin. Metin, sayı ve seçim alanları hem fare hem klavye odağında mevcut sınırı `accent-text`, zemini `soft` yapar; boyut ve sınır kalınlığı değişmez. Birimli alanlarda odak görünümünü dış kontrol taşır, iç input saydam kalır. Hatalı alanın odağı kırmızı sınır ve `error-soft` zeminle gösterilir. Sayı alanları ortak form stillerini ve erişilebilir giriş davranışını kullanır.
- **Segmented control:** Hazır seçenekleri tek grupta göster. `Özel` gibi ek değer girişlerini aynı gruba bağlı popover'da sun.
- **Checkbox / switch:** Checkbox çoklu seçimi, switch açık/kapalı tercihi gösterir. Tercihin uygulanma anını ilgili kaydetme akışı belirler.
- **Popover / modal:** Yerel, kısa seçim popover'da; çok adımlı bağlantı/kurulum akışı modaldadır. Kapatma, Escape, klavye odağı ve dar ekran davranışı net olmalıdır.
- **Durum geri bildirimi:** `Kaydedildi`, `Bağlandı`, `Hata` gibi ifadeleri gerçek işlem sonucuyla ilgili eylemin yanında göster.

### Görsel yön ve sahipler

Sakin, anlaşılır ve kullanıcıyı yargılamayan mesai ekranı. Açık yüzeyler, ölçülü marka vurgusu ve özgün Pofi karakteri kullanılır. Sistem sayısal gerçeği söyler; Pofi ona eşlik eder.

Görsel kararlar bu belgede yönetilir. [Arayüz sahipleri](docs/architecture/ui-components.md), [görsel kaynaklar](docs/brand/assets.md) ve [ton rehberi](docs/brand/pofi-tone-guide.md) ilgili kod ve içerik sahiplerini gösterir.

| Alan | Yürütülen kaynak |
| --- | --- |
| Tema motoru, token kataloğu ve WCAG denetimi | [src/lib/theme/](src/lib/theme/index.ts) |
| Görünüm seçici popover’ı | [theme-switch.css](src/components/shell/theme-switch.css) |
| Semantik renkler, metin seçimi ve ortak odak | [globals.css](src/app/globals.css) |
| Yerleşim, kartlar ve duyarlı kırılımlar | [pofis.css](src/app/pofis.css) |
| Süre ve grafik görünümü | [current-contracts.css](src/app/current-contracts.css) |
| Dialog | [modal.css](src/app/modal.css) |
| Plan kontrolleri | [plan-editor.css](src/components/plan-editor.css) |
| Pofi odası | [room.css](src/components/pofi/room.css) |
| Yıllık izin | [annual-leave.css](src/components/annual-leave/annual-leave.css) |
| Yemek menüsü | [menu.css](src/components/meals/menu.css) |
| Bize Özel | [campaigns.css](src/components/campaigns/campaigns.css) |
| Bildirimler | [settings.css](src/components/notifications/settings.css) |

Renkler `light-dark()` ve semantik CSS değişkenlerinden gelir. `html[data-theme]` açık/koyu/sistem tercihini taşır; modüler tema altyapısı ([src/lib/theme/](src/lib/theme/index.ts)) bağımsız açık/koyu palet seçimlerini ve isteğe bağlı özel token geçersiz kılmalarını `pofis:appearance:v1` üzerinden ilk boyamadan önce `light-dark()` olarak uygular. Figtree yerel paketten yüklenir. Statik görseller boyutları belirtilmiş standart `<img>` ile sunulur; Next görsel optimizasyonu kapalıdır. Ana giriş/panel Pofi görseli yüksek yükleme önceliği kullanır. Hareketler reduced-motion tercihine uyar.

### Yerleşim

- **Giriş ve hata:** üst marka ve içerik ortak 920px alana hizalanır. Kenar boşluğu masaüstünde 32px, 780px altında 16px'tir.
- **Güncel hafta:** üst sırada Günün akışı ve Haftalık toplam, ikinci sırada haftalık grafik ve Pofi bulunur. Giriş-çıkış raporu en altta tam genişlikte açılır.
- **Geçmiş hafta:** güncel haftayla aynı iki sütunlu üst satırda günlük dağılım grafiği ve haftalık toplam; altında açılır günlük kayıt raporu. Hedef ve hedef farkı toplam kartında bir kez gösterilir. Toplam kartı içeriği kadar yükselir; grafiğe esnemez. Geçmiş haftada günlük cetvel gösterilmez; mobilde toplam kartı grafikten önce gelir.
- **Duyarlı düzen:** masaüstünde 230px sol menü ve en fazla 1530px ana alan; 1170px altında orta satır tek sütun, 1000px altında menü üstte açılır, 700px altında üst kartlar tek sütun olur. Kart yüksekliği içeriği izler. Diğer ölçüler CSS sahibinde tutulur.

Canlı ve demo saatinin kod sahipleri [arayüz haritasındadır](docs/architecture/ui-components.md). Gizli sekmeden dönüşte gerçek saat okunur. Ayarlar ve Pofi odası doğrudan yüklenir.

### Sayılar ve süreler

Sayısal veriler tabular gösterilir. Saat/dakika baskın, saniye ikincildir. Birimli süreler `8 sa 3 dk 31 sn` biçimindedir; sıfır birimler atlanır, tam sıfır `0 sn`, bilinmeyen süre çizgiyle gösterilir. Giriş-çıkış raporundaki saatler `HH:mm:ss` biçimini korur. Plan kontrolleri [güvenli dakika gösterimini](docs/rules/plan-duration.md#güvenli-dakika-gösterimi) kullanır; günlük kart ve süre alanı aynı yuvarlamayı izler. Sıfır süreli açık gün `0 sa` görünür. Haftalık özet, hedefi ve beklenen toplamı farkla aynı saniye hassasiyetinde gösterir. Tarihler İstanbul takviminden gelir; seçili aralık başka yıldaysa yıl görünür.

#### Günün akışı

[DayFlow](src/components/attendance/day-flow.tsx), “Bugünkü mesai” değerini üstte, “Hedefe kalan / Hedefi aşan” farkını yanında ikincil bilgi olarak gösterir; hedef tam karşılanınca “Hedefle aynı” görünür. Tarih başlık yanındadır. Dar kapsayıcıda üst bilgiler alt alta geçer.

- Ortak [DurationTrack](src/components/primitives.tsx), [kayıtlı/tahmini süre](#kayıtlı-ve-tahmini-süre) rollerini kullanır. Hedef nötr çizgidir.
- “Şimdi” etiketi ve saati canlı süre çubuğunun ucunu takip eder; çıkış kaydında “Son çıkış” olur. “Hedef çıkış” etiketi ve saati kendi hedef işaretine bağlıdır; hedef aşılana kadar eksenin sonunda, aşıldığında geride kalır. İlk giriş bilgisi eksenin başındadır. Çıkış kaydı günün tamamlandığını söylemez. Sıfır olmayan saniyeler saat/dakikadan daha küçük, ikincil renkle görünür; tam değer erişilebilir ad ve başlıkta korunur. Hedef başka güne geçerse tarihi ayrıca gösterilir.
- İşaret çizgileri gerçek zaman konumunu korur. Ölçek ilk girişten kayıtlı/canlı süre ile hedefin en ilerisine uzanır. Hedef nötr kesik çizgi, mevcut süre ucu vurgu çizgisidir. Etiketler kendi işaretlerini takip eder; kenarlarda metin kapsayıcı içine kayar. Canlı etiket üstte, hedef etiketi çubuğun hemen altındadır. İlk giriş başlangıçta kalır; hedef ilk beşte birlik alandaysa veya kapsayıcı 360 piksel ve altındaysa olası çakışmayı önlemek için hedef etiketi sonraki satıra geçer. Etiketler normal akışta içerikleri kadar yükseklik alır; sabit üst/alt dolgu ile boş alan ayrılmaz. Hedef saat üst özette tekrar edilmez.
- Giriş kaydı ve bilinen süre yoksa grafik, sıfır süre ve lejant gösterilmez; kısa kayıt durumu kalır. Süre bilinmese de ilk girişten hesaplanabilen hedef çıkış korunur; bilinmeyen mesai süresi çizgidir, kalan süre üretilmez.
- Gün akışında süresi hesaplanamayan veya okunamayan kayıt oluştuğunda kısa neden (“Çıkış kaydı yok”, “Giriş kaydı yok”, “Kayıt okunamadı” ya da “Eksik giriş-çıkış”) ve “Kayıtları aç” gösterilir; eylem bugünün rapor satırını açıp odaklar. Lejant mevcut kayıtlı/anlık bölümleri gösterir.

[Süre](docs/rules/duration.md), [hedef](docs/rules/work-plan.md) ve [ölçek](docs/rules/progress.md) hesapları kural sahiplerinden gelir. [Yerleşim stilleri](src/components/attendance/day-flow.css) demo ve canlıda ortaktır.

#### Haftalık toplam ve grafik

[WeeklyTotal](src/components/dashboard/weekly-total.tsx), “toplam / hedef” değerlerini aynı satırda, yüzdeyi başlıkta dolgusuz vurgu metniyle sunar. Güncel haftada özet ve kartlardan önce ortak [WeekLeaveBanner](src/components/dashboard/week-leave-banner.tsx) yer alır: haftada resmî tatil dışı izin gününe PDKS hareketi düşmüşse (geçmiş gün olsa bile) kapatılamayan `InlineNotice` uyarısı ve tek tıkla **İzni kaldır** / **Mesai planı** eylemleri; çakışma yoksa o haftanın izin gün kümesi değişene kadar kapatılabilir sakin `--surface-subtle` hatırlatma şeridi ve **Planı kontrol et** bağlantısı gösterilir. Hedef farkı kartın altındadır. Güncel haftada **Haftalık hedefe kalan**, geçmiş haftada **Hedefin altında**, eşitlikte **Hedefle aynı** görünür ve haftanın bilinen/anlık sürelerinden hesaplanarak her zaman gösterilir.

Küçük bir boşlukla ayrılan açık grubunda önce **Önceki günlerin açığı** görünür. İlk girişle birlikte kapatma saati ve varsa **Bugüne sığmayan açık** altta yer alır. Etiketler sola, değerler sağa hizalanır ve yazı boyutu haftalık farkla aynıdır. Grup tam kapanışta durum metnini, eşik aşıldığında açığı kapattıktan sonraki fazla mesaiyi gösterir. Canlı tahmine dayalı fazla süre etikette belirtilir. [Hesap ve gösterim koşulları](docs/rules/work-plan.md#açığı-bugün-kapatma-saati).

Yalnız güncel haftada gösterilen cetvelde açık ve izinli günler takvim sırasıyla eşit genişliktedir. İzinli gün nötr zeminli, kenarlıksız ve “İzinli” yazan dolgusuz bölüm olarak görünür; gün adı altında korunur. Normal kapalı günler eklenmez. Çubuklar üst kenardan, gün adları ortak satırdan hizalanır; ek süre bilgisi bu hizayı değiştirmeden aşağı doğru büyür. İzinli günde bilinen pozitif çalışma süresi varsa gün adının altında 12 piksel ikincil metinle saat/dakika olarak görünür; bir dakikanın altındaki pozitif süre “< 1 dk” gösterilir. Tam saniyeli süre tooltip ve erişilebilir etikette korunur. İzin işareti haftalık toplam veya hedef hesabını değiştirmez. Bölümler [ortak ilerleme ölçeğiyle](docs/rules/progress.md) kendi sınırlarında dolar. Sıfır süreli açık gün görünür kalır. Bugünün gün adı koyu ve 600 ağırlığındadır; tooltip başlığı ve erişilebilir etiketi Bugün bilgisini içerir. Kaydı olmayan gelecek günlerin çubuğu nötrdür; tooltip ve erişilebilir etikette “Planlanan · 8 sa” gibi gereken süre görünür. Gelecek izinli günün öncelikli durumu İzinli olarak kalır. Gün adı ortak tooltip başlığındadır; gerçekleşen veya bugünkü günlerde süre ile hedef, “Çalışılan” ve “Hedef” satırlarında etiket ve sağda belirgin değer olarak sunulur. İzinli günde hedef satırı gösterilmez; bilinen süre varsa Çalışılan satırı korunur. Kayıtsız veya çıkış/girişi eksik geçmiş günler boş çubuk kullanır; tooltip kısa kayıt durumunu (`Kayıt bulunamadı`, `Çıkış kaydı yok`, `Giriş kaydı yok`) sunar. Bar ve gün adını birlikte kapsayan alan en az 44 piksel yüksekliğinde tek bir yerel düğmedir. Gün düğmelerinde hover çerçevesi gösterilmez; klavye odağında görünür sınır korunur. Tooltip hover veya klavye odağıyla açılır. Tıklama, tek dokunma, Enter veya Space geçmiş günün giriş-çıkış raporunu açar; bugün ve gelecek günlerde Mesai planını ilgili gün seçili olarak açar. Tarih ayrımı kayıt durumundan bağımsızdır: kayıtsız veya eksik geçmiş gün rapora, çıkış kaydı bulunan bugün plana gider. İzinli gelecek gün doğrudan seçilebilir. Rapor günü açılıp odaklanır ve görünür alana kaydırılır; azaltılmış hareket tercihinde kaydırma anlıktır. Aynı gün tekrar seçildiğinde yeniden açılır; saniyelik saat güncellemesi gün açmaz veya kaydırmaz. Plan kapanınca odak kaynak gün düğmesine döner.

[Haftalık grafik](src/components/attendance/week-chart.tsx) güncel ve geçmiş haftalarda günlük süre sütunlarını gösterir. Güncel haftada üst sırada Günün akışı ve Haftalık toplam, ikinci sırada haftalık grafik ve Pofi yer alır. Giriş-çıkış raporu en altta tam genişlikte gösterilir. İzinli günler “Henüz gelmedi” satırıyla aynı sade düzeni kullanır: solda tarih ve gün, sağda “İzinli” görünür. Bu satırlarda giriş-çıkış saatleri, süreler ve açılır ayrıntı gösterilmez. Dar ekranda kartlar aynı sırayla alt alta akar. Geçmiş günler `--chart-past`, bugün `--accent` kullanır; ölçek yalnız görünen sürelerden gelir. Canlı girdi verildiğinde kayıtlı bölümün üstüne açık tahmin eklenir; tooltip kayıtlı süre ve canlı toplamı ayırır. Lejant “Günlük kayıtlı süre”dir. 400 px ve altında sütunların süre metni komşu sütuna taşmaması için gizlenir; tam süre klavye ve dokunmayla açılan tooltip ile erişilebilir etikette korunur.

### Gezinme ve kontroller

- **Görünüm ve gezinme:** Görünüm düğmesi giriş ekranında, masaüstü yan menü başında ve mobil üst çubukta `Pofis.` logosunun karşısında tek konumda bulunur (`17 px` güneş/ay ikonu ve aktif vurgu noktası; girişte ve mobilde `40×40 px`, masaüstünde `36×36 px`, dokunmatikte `44×44 px`). Tıklandığında arka planı karartmayan yerel `Görünüm` popover’ını (`popover="auto"`) açar: üstte `Sistem | Açık | Koyu` mod seçimi, altında `Tema` satırıyla seçili modun desteklediği temaları ilk bölümde **Çift modlu** (6 — varsayılan **Amiral**), ince bir ayırıcı altında da **Açık/Koyu temaya özel** (4+4) grubuyla 3 parçalı mini oda önizlemeleri olarak sunan 14 temalık katalog (`THEME_CATALOG`), isteğe bağlı **Açık ve koyu ayrı** anahtarı (etkinken alt çizgili `Açık tema | Koyu tema` sekmeleri) ve varsayılan dışında **Varsayılana dön** eylemi yer alır; seçili olmayan karolar dinlenme hâlinde çerçevesiz kalır ve değişiklikler canlı arka plan üzerinde anında önizlenir. Klavye odağı tema renginde belirgindir; tercihler `pofis:theme:v1` ve `pofis:appearance:v1` sahiplerinde tutulur. Bağlı oturumda yan menü üstte tam sayfa geçişlerini (`Mesaim`, `Yıllık izin`, `Bize Özel`, `Bildirimler`), altında `Hızlı erişim` ayracıyla modal açan araçları (`Yemek menüsü`, `Mesai planı`) ve altta tek satırlık eylem bölmesini (`header-actions`) gösterir: masaüstünde güncelleme denetimi/bildirimi yanında simge biçimli **Bağlantıyı kes** düğmesi, web/demoda etiketli **Bağlantıyı kes** düğmesi yer alır ve çıkış eylemi yalnızca hover/odakta uyarı tonuna geçer.
- **Giriş:** kullanıcı adı ve boş parola alanının placeholder'ı 14 px/400 ağırlık ve doğal harf aralığı kullanır; placeholder rengi `muted` tokenıdır. Kullanıcı adı ve açığa çıkarılan parola aynı 14 px/400 metin stilini korur. Yazılmış gizli parolanın maskesindeki noktalar 12 px görünür ve aralıklıdır. Şifre alanının sağındaki göz düğmesi şifreyi gösterir/gizler. Başlangıçta ve form gönderildiğinde şifre gizlidir. Düğme mevcut ikon, tema ve klavye odağı dilini kullanır; erişilebilir adı yapacağı eylemi söyler. Oturum doğrulanırken alan ve düğme devre dışıdır.
- **Beni hatırla:** yalnız Electron girişinde, şifre alanının altında seçilmemiş onay kutusu bulunur. Etiket şifrenin cihazda saklanacağını açıklar; güvenli saklama hatası formda gösterilir. Saklama ve yeniden giriş [oturum politikasındadır](docs/rules/session-policy.md#electronda-beni-hatırla).
- **Hafta seçici:** aylık native popover, ayla kesişen pazartesi haftaları ve güncel hafta dışındayken `< | hafta | >` kontrollerinin yanında tek dokunuşluk **Bu haftaya dön** kısayolu. Gelecek haftalar kapalıdır; demo veri aralığıyla sınırlıdır. Seçim kapanır ve odağı tetikleyiciye döndürür.
- **Demo:** gün seçimi, sanal saat, hata ve durum mesajı senaryoları [demo rehberinde](docs/demo.md) yönetilir. Karşılaştırma demoları karar sonrasında temizlenir; durum demoları korunur.
- **Bildirim bağlantısı:** uygulamadaki Telegram kurulumu ortak modalda açılır. Yardım, token, sohbet seçimi ve işlem geri bildirimi aynı modalda yer alır; Escape ve kapatma odağı başlatan düğmeye döndürür.
- **Plan:** [PlanEditor](src/components/plan-editor.tsx), varsayılan plan ve tarih etiketli hafta sekmelerini üstte gösterir; seçilen kapsama ait bilgilendirme sekmelerin altında, çalışma günlerinden önce yer alır. Hafta ve şablon kapsamı [plan sözleşmesindedir](docs/rules/work-plan.md#kalıcılık-ve-navigasyon). Özel hafta noktası sekmededir. Pazartesi–cuma kartları tek sırada kalır. Açık gün nötr, gerçekleşmiş veya elle kilitlenmiş gün hafif nötr zemin ve kilit ikonlu, kapalı gün sakin nötrdür. Vurgu zemini, vurgu kenarlığı ve vurgu metni yalnız seçili güne aittir. Seçili olmayan kilitli günün süre ve kilit ikonu ikincil renktedir; klavye odağı seçim rengine boyanmadan kenarlıkla görünür.
- **Plan düzenleme:** Gün adı, üç durumlu izin seçimi (**Mesai | Yarım gün | İzinli**) ve Planlayıcı eylemi solda; süreyi kilitleme düğmesi, serbest süre girişi ile +/- sağdadır. Yarım gün izni günün gereken süresini varsayılan şablonunun yarısına düşürür ve serbest süre girişini açık bırakır; haftanın diğer günlerindeki otomatik devir dondurulmaz. Kontroller kompakt 36 piksel yüksekliğinde hizalanır; seçili Yarım gün/İzinli/Kilitli durumu ve açık Planlayıcı yumuşak vurgu zemini kullanır. Gün adıyla eylemler arasında 12 piksel boşluk bulunur. Gün adı, eylemler ve süre kontrolü aynı üst satırda dikey ortalanır. Açık günlere uygula, ayrı alt satırda süre kontrolünün altında sağa hizalı, 12 piksel vurgu metni eylemidir; üst satırın dikey hizasını değiştirmez; süreyle aynı yatay alanı paylaşmaz. Zemin normal, hover ve odak durumlarında şeffaf kalır; klavye odağı kenarlık ve alt çizgiyle görünür. Dokunmatik hedef yüksekliği 44 pikseldir. Giriş tam dakika kabul eder; +/- 30 dakikalık çizgilere ilerler. Varsayılan sekmesinde Kapat–Aç kullanılır. Haftalık kart ve süre alanı aynı gereken süreyi gösterir. İzinli gün “İzinli”, şablondan kapalı gün “Kapalı”, sıfır süreli açık gün `0 sa` der. Kullanıcı kilidi süre kontrolünün yanındaki ikonlu düğmeyle yönetilir. Açık kilit düzenlenebilir, vurgulu kapalı kilit kilitli durumu gösterir. Düğmenin açıklaması ve erişilebilir adı Süreyi kilitle / Kilidi aç olur. Sabit düğme genişliği masaüstünde 36, dokunmatikte 44 pikseldir; durum değişimi düğmenin ölçüsünü değiştirmez. Kilitli günde süre düzenleyicisinin yerinde sabit süre görünür. Süre alanının ortak minimum yüksekliği düzenlenebilir, kilitli, izinli ve kapalı görünümde korunur; süre inputu genel form alanlarının üst marjını sıfırlar, kilitleme satır yüksekliğini değiştirmez. İzinli seçeneği seçiliyse sağdaki süre alanı boş kalır, minimum yüksekliği korunur ve aynı durum metni tekrarlanmaz. Geçmiş turnike kaydı bulunan gün ayrı kilitli gösterilir; gerçekleşen süre hesaplanamıyorsa “Süre eksik” görünür. Kayıtlı plan ve farklıysa şablon alt bilgide görünür.
- **Plan toplamları:** Modalın adı “Mesai planı”, genel şablon sekmesinin adı “Çalışma düzeni”dir. Haftalık sekme güncel haftada “Bu hafta”, diğer haftalarda “Seçili hafta” ve tarih aralığını gösterir. Çalışma düzenindeki şablon toplamı “Haftalık süre”, seçili haftadaki izin sonrası referans “Haftalık hedef” olarak adlandırılır. Seçili haftada günlerden önce çerçevesiz tek özette “Haftalık hedef”, “Beklenen toplam” ve fark varsa “Hedefe kalan” veya “Hedefi aşan” bulunur. Hedef izin sonrası referanstır; kayıtlı özel hedef değişse de karşılaştırmanın dayanağı görünür kalır. Etiketler 12 piksel normal ağırlıkta, sağa hizalı süreler 14 piksel ve 600 ağırlığındadır; bütün değerler saniye hassasiyetindedir. Dar ekranda etiketler gizlenmez. Alt eylem alanı nötrdür; ana düğme 14 piksel ve vurgu rengindedir. Eylem sırası Planı sıfırla → hedefe düzenlemedir. Beklenen toplam hedefin altındaysa “40 saate tamamla”, hedefte veya üzerindeyse “40 saate ayarla” kullanılır; eşit toplam ve eşit kayıtlı hedefte ana eylem görünmez. Düğme iki dağıtım seçeneğini üstünde popover olarak açar; seçim, dışarı tıklama, odak çıkışı veya Escape kapatır. Kapasite yetmiyorsa eylem devre dışıdır; açıklaması altında sağa hizalanır. Üstte yalnız depolama hatası veya dağıtılamayan süre gibi sorunlar gösterilir. Görünürlük, hesap ve kayıt koşulları [plan sözleşmesindedir](docs/rules/work-plan.md).
- **Mobil plan:** kontroller ve eylemler satır kırabilir; sayı ile birimi birlikte, üç durumlu izin kapsülü ise tek satırda kalır. Dokunmatik kontroller 44px olur; diğer ölçüler plan CSS sahibindedir. Tam süreler erişilebilir etiketlerde korunur.
- **Plan saati:** “Planlayıcı” düğmesi, seçili günün İzin eylemlerinin sağında aynı eylem grubunda yer alır. Bölüm açıldığında “[saat]’te girersem” veya “[saat]’te çıkmak için” cümlesi içinde saat/dakika alanı ve temizleme doğrudan görünür. Saat alanının altında tek bir girersem/çıkmak için seçimi bulunur ve geçerli saat girilene kadar sonuç gizlidir. Kontroller içerik kadar geniş, ek çerçeve veya kapsayıcı zemin olmadan durur; saat alanı kalan boşluğu dolduracak şekilde büyümez. Saatin altındaki girersem/çıkmak için seçimi alt çizgiyle belirtilir. Karşı saat, “14:30’da çıkarım” veya “10:00’da girmeliyim” biçiminde yazarken güncellenen cümle sonucudur; satırın sağına, saat/sonuç/gün farkı kendi içinde sağa hizalanır. Saat/dakika bölümlerinin çevresindeki boşluğa tıklamak en yakın bölümü odaklar; bölüm hedefleri masaüstünde en az 36 piksel genişlikte, dokunmatikte en az 44 × 44 pikseldir. Odaklanan bölümün zemini vurgulanır ve içeriği seçilir. Gece yarısı aşımında sonuç cümlesinde ilgili günün tam adı görünür: Perşembe için “22:30’da / Çarşamba girmeliyim” veya “04:00’te / Cuma çıkarım”. Sonuç iki satırda kalır. Seçim ve odak `--accent-soft` / `--accent-text` kullanır. Dar ekranda kontroller ve sonuç satır kırar; sonuç sağ hizada kalır. [Düzenleme, görünürlük ve hafta bazında kayıt](docs/rules/work-plan.md#haftalık-girişçıkış-saati) plan sahibindedir.
- **Rapor:** bugün ve geçmiş günler bağımsız native akordeondur. Kapalı satır gün, süre ve ilk giriş/son çıkış özetini gösterir. Gelecek günler her iki rapor görünümünde yalnız tarih, gün adı ve “Henüz gelmedi” yazan, açılmayan sade satırdır; haftalık planda izinli işaretlenmiş gelecek günlerde bu etiket “İzinli”, düzenlenebilir izinli satırlarda yanında 28 piksel (dokunmatikte 44 piksel), tarih erişilebilir adlı sakin “İzni kaldır” eylemi yer alır. Kayıtsız geçmiş iş günlerinde doğrudan **İzinli işaretle** düğmesi (aynı basamakta çerçeveli ve tarih erişilebilir adlı; kompakt görünümde `<summary>` dışında) sunulur; kullanıcı kilidiyle kilitlenen günlerde gizlenir. Yarım gün izinli satırlarda süre yanında “Yarım gün izin” bilgisi görünür. Saat, süre, hedef farkı ve detay oku izinli/gelecek satırlarda gösterilmez. İstanbul takviminde gün geldiğinde normal rapor satırına geçer. Turnike uyarıları, hedef farkı, kayıtlı süre, durum ve ham hareketler ayrıntıdadır. Geniş tablonun ana satırında kısa kayıt durumu, açılan ayrıntısında turnike uyarıları bulunur. Hafta sonları yalnız kayıt/süre verisi varsa görünür. Ham liste ilk açılışta oluşturulur ve korunur. [Kayıt durumu sözleşmesi](docs/rules/record-status.md) ortaktır.
- **Pofi:** Panel görseli 152px, dar görünümde 132px; ortak başlık/mesaj düzeni korunur. Kartta yalnız `idle` durumunda, bağlantı formu hazırken, yüklemede ve oda karşılama/kimlik görünümlerinde ortak Pofi bekleme görseli kullanılır. Nefes, hafif salınım ve otomatik göz kırpma görsel ve sekme görünürken çalışır; azaltılmış harekette durur. Göz kırpma onaylanan kapanış şeklini kullanır ve 300 ms sürer. Oda karşılama görseli erişilebilir bir düğmedir; fare veya klavyeyle her etkinleştirmede, azaltılmış hareket açıkken de bir kez göz kırpar. Fareyle üzerine gelindiğinde ve basıldığında normal görünümünü ve varsayılan imleci korur; çerçevesizdir. Klavye odağı maskot siluetinde hafif gölgeyle görünür. Diğer durum görselleri ve albüm statiktir. Durum metni görselin altındadır; kart başlığı yalnız Pofi adını gösterir. Panelde maskota basınca oda açılır. Albüm, notlar, kart, Pofi mesaisi ve sürprizler kendi sahiplerini kullanır.

### Odak, modal ve tooltip

Masaüstü güncellemesi ortak modalı kullanır. Stil sahibi [desktop-update.css](src/components/shell/desktop-update.css), düğme ve komut akışının sahibi [masaüstü sözleşmesidir](docs/desktop.md#açılışta-sürüm-denetimi).

Seçim vurgusu `--accent` zemin ve `--accent-content` metin kullanır; bilgi kutularının `--accent-soft` zemini üzerinde de ayırt edilir. Metin seçimi normal bağlantılar, açıklamalar, girdiler ve teknik ayrıntılarda açıktır; buton ve `.button-link` üzerinde kapalıdır. Rapor akordeonunda klavye odağı metin rengi, zemin ve alt çizgi değişimiyle tüm satırda görünür; ortak odak kuralı [etkileşim ve formlar](#etkileşim-ve-formlar) bölümündedir.

Ortak [Modal](src/components/modal.js) native dialog kullanır: Escape, dış alana tıklama, kapatma düğmesi, açan kontrole odak dönüşü ve içeride kaydırma. Masaüstünde (700 px ve üzeri) yatayda ortalanır, üst kenarı ekranın üstünden 32 px uzaklıkta sabit kalır; sekme ve içerik değişimleri aşağı doğru büyür. Alt kenarda en az 32 px boşluk kalır, uzun içerik modal içinde kayar. Varsayılan başlangıç odağı kapatma düğmesinde, plan ve yemek menüsü modallarında başlıktadır. Yemek menüsü modalı kapatma düğmesinin yanında üst başlıkta 8 şehirlik kompakt şehir seçicisi sunar; görsel tepsi ızgarası, kategori karoları ve çapalı tam görsel önizleme kartı [menü sözleşmesinde](docs/rules/meal-menu.md#yemek-görselleri) tanımlıdır. Mobil tutamak aşağı sürükleyerek kapatır. Modal köşeleri `rounded.modal`, başlıkları `modal-title` ölçüsünü taşır; tüm modallar masaüstünde 24 px, mobilde 16 px yatay başlık/gövde hizasını ve başlıkla dikey ortalanan dairesel 32 px (dokunmatikte 44 px) geri ile kapatma düğmelerini paylaşır. Pofi odası alt görünümleri 880 px oda genişliğinde bu hizayla başlar. Pofi odasında ve alt görünümlerinde içerik, üst ve alt kenarlarda gölge olmadan kayar.

Güncelleme modalında kopyalama sonucu kalıcı `role="status"` alanıyla duyurulur. Başarı duyurusu görsel olarak gizlidir; hata açıklaması komutun altında görünür. Dar menüden açılan modal kapanınca odak menü düğmesine döner.

Güncel haftada kayıtsız geçmiş iş günleri için [MissingLeaveModal](src/components/missing-leave-modal.tsx) masaüstünde en fazla 420 px genişliğinde, `initialFocus="title"` ile açılan kompakt bir ortak modaldır. Ürün istisnası olarak yalnızca güncel haftada ve her kayıtsız gün için en fazla bir kez otomatik açılır; başka modal veya alt görünüm açıkken görünmez. Tek veya birden çok kayıtsız gün aynı başlangıçta seçimsiz onay kutusu listesinde sunulur; gün adı solda, tarih sağdadır ve en az bir gün seçilmeden **İzinli işaretle** etkinleşmez. Seçimle değişen hedef tek satırlık **Haftalık hedef** özetinde (`40 sa → 32 sa`) gösterilir; ikincil **İzinli değilim** eylemi modalı kapatır ve aynı günler için yeniden açılmayı durdurur. Açık ve koyu temada semantik yüzey, `accent-soft`/`accent-text` seçim vurgusu ve 44 px dokunmatik hedefler korunur.

Ortak [Tooltip](src/components/tooltip.tsx) portal üzerinden çizilir. Fare/klavye odağıyla açılır; yalnız bilgi veren tetikleyici dokunmayla açılıp kapanır. Eylemli tetikleyici yerel düğmedir; ilk dokunuş eylemi çalıştırır ve tooltip kapanır. Escape ve dışarı dokunma kapatır. Ekran kenarında yatay kayar, üstte yer yoksa alta açılır. Kaydırma, boyut ve canlı içerik değişiminde yeniden ölçülür; dinleyiciler içerik değişiminde yeniden kurulmaz. Grafik sütununun tamamı tetikleyicidir; konum görünen bölümden ölçülür. [Konum hesabı](src/components/tooltip-position.ts) ve [tema stilleri](src/components/tooltip.css) ortaktır.

### Hata ve yardımcı ekranlar

Giriş, hata, yükleme ve 404 ortak shell/temayı kullanır. Beklenen giriş hatası formda; sistem hatası normal hata ekranında; rapor varken yenileme hatası rapor üzerinde sunulur. Yerel plan/tema sorunları kompakt [InlineNotice](src/components/inline-notice.tsx) kullanır; simge metnin ilk satırına hizalanır. `InlineNotice` kendi alt dış boşluğunu grid ve flex kapsayıcıların boşluk kuralları içinde sıfırlar; böylece ikincil bildirimlerde çift dikey boşluk oluşmaz.

[RequestError](src/components/request-error.js) vurgu tonlu Pofi sahnesini, işleme uygun eylemi ve sürekli açık İz kaydını sunar. Tam sayfada Pofi masaüstünde sağda, dar ekranda üsttedir; bildirimde küçük Pofi sağda kalır. Teknik ayrıntılar kutusuz gruplar kullanır, uzun değerler satır kırar. Demo ve canlı ekranlar aynı bileşenleri kullanır.

Hata sınıfları, form odağı, eski rapor, kopyalama ve yeniden deneme davranışı [hata sözleşmesinde](docs/pdks-errors.md); doğrulama yöntemi [doğrulama rehberinde](docs/verification.md) yönetilir.

### Bildirim kontrolleri

Bildirim ekranı masaüstü, web ve demoda ortak `NotificationSettings` bileşenini kullanır. Demo aynı kontrolleri ve akışları bellekte çalışan örnek bağlantı/kayıt işlemleriyle sunar. Geniş ekranda solda **Hatırlatmalar**, sağda yapışkan **Bildirim kanalları** (`65/35` oranı), `1100 px` altında ise tek sütun görünür. Her hatırlatmanın (**Sabah özeti**, **Hedef çıkışa yaklaşınca**, **Hedef çıkış saatinde**, **Açığı kapatma saatinde**, **Haftalık hedef tamamlanınca**, **Günün yemek menüsü**, **Telegram komutları**) sağ üstünde sakin bir satır içi **Örnek** açıcısı (`aria-expanded`, tek seferde bir satır açık) ve altında desteklenen kanal switch’leri bulunur; hover veya odak satır vurgusunu ya da açık örneği değiştirmez. Açılan örnek bölmesi `Masaüstü | Telegram` geçişiyle ilgili bildirimin gerçek başlık/gövdesini seçilen ön süre ve yemek saatiyle gösterir; yalnızca Telegram’a açık komut satırında kanal seçicisi gizlenir ve web salt okunur modunda da örnekler açılıp incelenebilir. Telegram bağlantısı yalnız Bildirim kanalları bölümünden açılır. Bağlı olmayan Telegram, hatırlatmalar altında pasif kanal seçeneği olarak görünür; kayıtlı tercihler korunur. Hatırlatma öncesi tek segmented control içinde 5 / 10 / 15 / 30 dakika ve Özel seçenekleri bulunur; Özel, tetikleyiciye bağlı küçük giriş popover’ı açar. Hatırlatma süreleri, yemek saati/şehri (`Günün yemek menüsü` altında) ve kanal tercihleri mevcut açık kaydetme eylemini kullanır; yemek şehri değişikliği Yemek menüsü modalı ve Pofi Mini ile eşzamanlı kalır. Telegram kurulumu masaüstünde en fazla 480 px genişliğindeki ortak modalda kademeli açılır: önce token ve Sohbeti bul, ardından sohbet seçimi ve Bağla. Elle sohbet kimliği girişi gerektiğinde açılır; hatalar ilgili formda kalır. [Davranış sahibi](docs/rules/notifications.md).

### Sürüm geçmişi

Sürüm geçmişi footer sürümünden ve güncelleme modalından açılan bağımsız bir okuma yüzeyidir. Genişliği giriş ekranının içerik genişliğiyle aynıdır. Başlangıçta en güncel beş sürüm gösterilir; daha eski sürümler **Daha eski sürümleri göster** düğmesiyle açılır. Daha eski bir sürüm hedeflenerek açıldığında tüm geçmiş açılır, ilgili durak vurgulanır, o durağa kaydırılır ve odak sürüm başlığına gider; en güncel veya katalogda bulunmayan hedefte sayfanın başı gösterilir ve odak sayfa başlığına gider. Geçmiş açıkken footer ekranın altında kalır. Footer'daki sürüm butonunda yeni sürüm açılana kadar beliren sakin bir vurgu noktası yer alır; tıklandığında okundu kaydedilir ve nokta kalkar.

Katalogdaki sürümler yeniden eskiye dikey zaman çizgisinde gösterilir. Masaüstünde (760 px üzeri) üç sütunlu düzen kullanılır: solda yapışkan sürüm numarası, yayın tarihi ve varsa **Bu sürüm** veya **Yeni sürüm** rozeti; ortada ince nötr çizgi ve işaretler; sağda isteğe bağlı tek cümlelik sürüm özetiyle en fazla `66ch` okuma ölçüsünde **Yenilikler**, **Düzeltmeler** ve **Bakım** grupları akar. 760 px altında meta blok sağ sütunun üstüne geçer ve çizgi solda sürer. En yeni veya doğrudan hedeflenen sürüm vurgu rengini kullanır. Madde başındaki kısa `Konu:` ön ekleri kalın, klavye kısayolları `<kbd>` ve Telegram eğik çizgi komutları `<code>` olarak biçimlendirilir; aynı satır içi biçimlendirme güncelleme modalındaki öne çıkan maddelerde de kullanılır. Giriş ekranından footer ile açıldığında **Girişe dön** eylemi görünür.

### Yıllık izin

[AnnualLeavePage](src/components/annual-leave/annual-leave-page.tsx) üst başlığında **Yıllık izin** başlığını, etkin kaynağa göre yeni sekmede açılan `KKYS’de aç` veya `AA Portalı’nda aç` dış bağlantısını, ipucunda son güncelleme saatini taşıyan **Yenile** düğmesini ve ortak `Modal` içinde hesaplayıcıyı açan **İzin planla** düğmesini taşır.

- **Bağlantı ekranı:** Parola doğrulaması gerektiğinde ortalanmış tek `--paper` kartında (`max-width: 400 px`) Pofi görseli altında kısa başlık ve şifre formu sunulur.
- **Özet kartları ve koşullu haklar:** Üst başlığın hemen altında iki sütunlu özet ızgarası (hem yaklaşan izin hem hak ediş bilgisi yoksa tek sütunlu tam genişlik düzeni) gelir. Soldaki **Kalan izin** kartı ana rakam olarak kalan toplam kullanılabilir izni (yıllık + sendikal, avans/negatif bakiye dâhil), sendikal izin pozitifse altında `X yıllık + Y sendikal` kırılımını, yıl içi bakiye tanımlanmamışsa bilgilendirme notunu sunar. Alt satırda **Hak ediş**, varsa **Devir**/**Düzeltme**, **Kullanılan** ile yalnızca sıfırdan büyükse **Onayda** ve **Planlanan** (ipucunda planlama sonrası kalan değer) yer alır; **Telafi izni** veya **Diğer izin bakiyeleri** varsa ayrı kartlar yerine bu kartın altında tek `1 px` ayraçla kalan odaklı kompakt yatay satır (`1,5 gün kalan · 0,5 kullanıldı · Son gün 31 Ara` veya `4 gün kalan · 1 kullanıldı`; kullanım `0` iken yalnızca `X gün kalan`) olarak görünür. Sağ kartta yaklaşan etkin izin varsa **Sıradaki izin** öne çıkar (tarih aralığı, gün sayısı, geri sayım, durum rozeti ve **Plana ekle** / **Plandan çıkar** eylemi) ve varsa altta **Sonraki hak ediş** (`8 Kas 2027 · 1 yıl 2 ay 23 gün` gibi tüm sıfır olmayan birimlerle, `kaldı` eki olmadan) ile **Kıdem** bilgileri eşlik eder; yaklaşan izin yokken yalnızca hak ediş/kıdem gösterilir.
- **Mesai planı eşitlemesi, uyarılar ve İzin planla modalı:** Özet ızgarasının hemen altında **Mesai planı** eşitleme alanı (kapatılabilir ve geçici **Geri al** destekli `--success-soft` onay çubuğu, planda kalmış iptal/red kayıtlarında `--warning-soft` uyarı şeridi — tek kayıtta gerçek duruma göre tek satır metin + **Plandan çıkar**, çok kayıtta duruma uygun başlık ve satırlar — ve planda kalmış uyarı yoksa **Sıradaki izin** dışında kalan uygulanabilir kayıtları sunan sakin `--surface-subtle` **Mesai planına eklenebilecek izinler** paneli) yer alır. Başlıktaki **İzin planla** düğmesi ortak `Modal` (`--paper` yüzeyinde özel Türkçe [LeaveDatePicker](src/components/annual-leave/leave-date-picker.tsx), renk körü dostu 3 satırlı gün kutuları ve en fazla 3 **Az izinle uzun tatiller** fırsatı; fazlası **Tümünü göster** düğmesiyle açılır) içinde açılır ve sayfada doğrudan **İzin geçmişi** kartı devam eder.
- **İzin geçmişi ve öneri ayrıntıları:** Uygun onaylı ve onay yolundaki kayıtlar öneri panelinde uygulanabilir ardışık günleri tek kompakt tarih aralığında birleştirir (`19–20 Eki` gibi; başka yıldaysa yılı yazar) ve ikincil çerçeveli **Plana ekle** ile sakin **Gizle** düğmelerini kullanır. Hata durumları `InlineNotice` uyarısında kalır. **İzin geçmişi** başlıkta birden çok yıl varken yıl düğmelerini, aktif filtre varken eşleşen/toplam sayacını ve iptal kayıtları varken sabit **İptal edilenler (N)** anahtarını sunar; seçili yıl özeti ve tıklanabilir 12 aylık filtre şeridi ile (yalnız devir kaydı bulunan yıllarda bilgi satırı) kayıt tablosunu tek kartta birleştirir. Tablo ve özetlerde içinde bulunulan yıl gizlenir, başka yıllar gösterilir; tür etiketlerinde tekrarlayan `ÖHT ` öneki kaldırılır (ham ad ipucunda korunur). `Talep:` satırı yalnızca onay bekleyen kayıtlarda görünür, plandaki veya sahipsiz iptal kayıtlarında satır içi **Plandan çıkar** eylemi sunulur ve yıllık dışı kayıtlar ikincil gün tonunu kullanır. (`LeaveDatePicker` açılır penceresi kapsayan `dialog` katmanında açılır, önce doğal yüksekliğiyle ölçülür ve yalnızca viewport sınırına çarparsa `data-scrollable="true"` ile kaydırılabilir olur.)

### Pofi Mini

Panel başlığında ürün adı **Pofis** bulunur; özellik adı menülerde **Pofi Mini** olarak kalır. Günlük içerik mevcut rapor ve plan sonuçlarına göre biçim değiştirir:

- Planlı mesai yoksa **Bugün planlı mesai yok.** özeti görünür; boş mesai/hedef kutuları gösterilmez ve o gün çalışma varsa süresi yazılır.
- Mesai gününde bugünkü süre, kayıt durumu, hedef çıkış ve hedef farkı görünür. Bugünkü süre bütün günlük görünümlerde `7 sa 59 dk 43 sn` biçiminde yazılır; sıfır birimler atlanır. Hedef çıkış günün saati olarak `16:00:17` biçimini korur. Bu alanlar ek kartlara bölünmez.
- Güncel ve süresi hesaplanabilen veride günlük hedefe ulaşıldığında **Bugünkü hedef tamamlandı.** ve bugünkü süre görünür; hedef çıkış/fark alanları kaldırılır. Günlük hedef tamamlansa bile önceki günlerden kalan açığın bugünkü sığan kapanış saati (ve kapanmamış açık tutarı) alt satırda görünmeye devam eder. Güncel olmayan veya giriş-çıkışı eksik kayıtta normal metrikler ve kayıt durumu korunur.

Başlıktaki **Raporu yenile**, **Bugünün yemeğini göster/gizle** ve sabitleme düğmeleri yalnız ikondur; kalıcı çerçeve veya zemin kullanmaz. Üzerine gelindiğinde hafif vurgu zemini görünür, sabitlenmiş durumda sabitleme ikonu vurgu rengini alır. 32 px tıklama alanı, açıklama balonu, erişilebilir ad, basılı/meşgul durumu ve görünür klavye odağı korunur.

Haftalık toplam, ilerleme ve **Pofis’i aç** eylemi bütün günlük görünümlerde kalır. Haftalık bölüm toplamı, ilerleme çubuğunu ve hedefe ulaşıldığında **Haftalık hedef tamamlandı** bilgisini gösterir. İçerik tek yüzeyde akar; günlük ve haftalık bilgiler kart zemini, çevre çerçevesi veya yuvarlatılmış kapsayıcı kullanmaz. Başlık ve haftalık bölüm ince ayraçlarla ayrılır; renkler ve tipografi mevcut tema tokenlarını kullanır. Ana eylem içeriği izler, pencerenin altına itilmez. Pencere genişliği sabit, yüksekliği içeriğe bağlıdır; [boyut sınırları](docs/desktop.md#pofi-mini-ve-macos-menü-çubuğu) ana süreçte uygulanır.

## Bileşen kabulü

### Bileşen kalitesi ve tutarlılık

1. Mevcut kart, input, buton, navigasyon ve overlay bileşenlerini kullan; yeni ihtiyaçta ilgili sahibini genişlet.
2. Yemek, durum ve bilgi satırlarında içerik görünümünü; işlem yapılan yerde kontrol görünümünü kullan.
3. Bölümlerin önemini sıralama, tipografi ve boşlukla anlat. Pofi ana mesai bilgisini destekleyen alanda kalır.
4. Masaüstü ve mobilde aynı bilgi hiyerarşisini koru; dar ekranda içeriği yeniden akıt.
5. Ortak roller için mevcut tokenları kullan; değişiklikten önce kullanan bileşenleri kontrol et.
6. Vurgu ve seçili durumları tek kenarlı şerit yerine yüzey tonu, tam çerçeve veya metin hiyerarşisiyle kur.

### Kabul kriterleri

- Normal metin için en az **4.5:1**, büyük metin için en az **3:1** kontrast; anlamlı kontroller/grafik işaretleri için en az **3:1** hedeflenir.
- Kontrast ölçümünde kontrolü veya durumu tanımlayan gerekli sınır ve işaretleri değerlendirin; kart ayraçları dekoratif roldedir.
- Açık ve koyu temada gerçek bileşenlerin metin, kontrol ve durum kontrastını ölç; durumları metin/simgeyle de doğrula.
- Hızlı taranabilirlik korunur: önce içerik/mesai bilgisi, sonra ayarlar ve yardımcı açıklamalar.
- %200 metin büyütmede içerik ve eylemler korunur. 320 CSS px genişlikte (1280 px pencerenin %400 yakınlaştırılmasına eşdeğer yeniden akış genişliği) sayfa iki yönde kaydırma gerektirmez; anlamı için iki boyut isteyen içerik ayrı değerlendirilir. [Metin büyütme](https://www.w3.org/WAI/WCAG22/Understanding/resize-text.html) ve [yeniden akış](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) kabulde ayrı kontrol edilir.
- Klavye ile menü, form, modal ve tooltip'e ulaşılır; odak görünür kalır ve kapatmada anlamlı yere döner. Grafik bilgisi lejant ve metinlerle açıklanır. `prefers-reduced-motion` altında açılma/kapanma sonucu animasyona bağlı değildir.

### Mesai planında saat denemesi

Mesai planındaki üçüncü sekme “Planlama”, tek tıklamayla geçilen kompakt “Bu hafta / Yeni hafta” kontrolünü kullanır. Native radyo alanları klavye oklarıyla da seçilebilir. Kontrol ana sekmelerden daha düşük görsel ağırlıkta, gölgesiz ve 12 px metinlidir. Kontrolün yanında tarih veya açıklama tekrarlanmaz. Hafta görünümü ve Planlama, ortak [PlanSummary](src/components/plan-summary.tsx) ile üstte Haftalık hedef, Beklenen toplam ve varsa Hedefe kalan/Hedefi aşan bilgisini aynı sırada gösterir. Hedef farkı altta tekrar edilmez. İki akışın saat taslakları ayrıdır. Elle saat taslağı bulunan günün başlığında küçük, erişilebilir adlı bir sıfırlama ikonu yalnız başlangıç saatleri veya izin durumundan farklıysa görünür; yalnız o günü sıfırlar. Başlangıca dönüldüğünde ikon gizlenir ve alan grubundan çıkıldığında eşdeğer saat taslağı kaldırılır. Mevcut modal genişliği ve beş günlük seçici korunur. Hafta görünümünde ve Planlama’da seçili günün detayı çerçevesiz, yuvarlatmasız ve iç dolgusuz olarak modalın içerik hizasında akar; gün adı, İzin eylemi, süre ve sıfırlama ikonu başlık satırında kalır. Gruplama boşlukla sağlanır; açılan Planlayıcı bölümünde üst ayraç kullanılmaz. Saat kontrollerinin alt çizgileri ve odak görünümü korunur. Planlama gün kartları sürenin altında bilinen giriş ve çıkış saatlerini gösterir. Dar ekranda saatler iki satıra geçebilir. Saatler seçili günün bölümlü saat/dakika kontrolünde düzenlenir. Planlama detayında “Giriş saati” ve “Çıkış saati” etiketleri kullanılır. Kullanıcının belirlediği saati temizleyen × düğmesi, normal Planlayıcı ile aynı kontrolü kullanır. Normal hafta Planlayıcısında bugünün kayıtlı giriş saati devre dışı alanda, ek etiketsiz görünür. Geçmiş günlerin ilk girişi ve son çıkışı aynı formatta, salt okunur gösterilir. Eksik saat boş kalır; plan saatinden üretilmez. İlk giriş ve tamamlanmış günler sabittir. “Çalışma düzeni” ve hafta sekmeleri mevcut düzenleyicileri açar. Yeni hafta taslağı kapatma ve yeniden başlatma sonrasında korunur; yalnız Hesabı sıfırla ile güncel çalışma düzeninden başlatılır. Bu hafta denemesi geçicidir; hesap ve saklama davranışı [saat denemesi sözleşmesindedir](docs/rules/week-schedule.md).

İzin eylemi hafta görünümünde ve Planlama’da ortak [PlanDayAction](src/components/plan-day-action.tsx) ve `work-plan-day-options` stilini kullanır. İzinli durumda başlık yanındaki eylem vurgu zeminde “İzinli” olur; altında durum metni veya boş saat alanları tekrarlanmaz.

Planlama’da saat ve izin değişiklikleri diğer günlere otomatik aktarılmaz. Üstteki farkın altında mevcut hafta görünümüyle ortak [PlanCompletion](src/components/plan-completion.tsx) düğmesi ve dağıtım seçenekleri kullanılır. Dağıtım kullanıcının seçimiyle önizlemeye uygulanır. **Bu hafta** sekmesinde değişiklik oluştuğunda tek birincil eylem olarak **Bu haftaya uygula** etkinleşir (PlanCompletion bu sekmede sakin ikincil roldedir); onaylandığında saatler, izinler ve güncel günlük dağılım seçili haftanın planına atomik olarak kaydedilir ve kısa onay durumu bildirilir.
