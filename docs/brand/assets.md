# Pofi görsel kaynakları

[Marka kiti](../../extras/pofis-brand-kit/README.md) özgün karakter kaynağıdır. Aşağıdaki tablo etkin uygulama dosyalarını ve korunmuş referansları ayırır.

Görsellerin lisans kapsamı ve üçüncü taraf bildirimleri [görsel lisans bildiriminde](../../ASSET-LICENSE.md) tanımlıdır.

| Uygulama dosyası | Kaynak ve kullanım |
| --- | --- |
| `public/pofi/pofi-mark-256.png` | Üst marka, favicon, Apple simgesi ve Electron pencere/uygulama simgesinin kaynağı |
| `public/pofi/pofi-full.webp` | [Pofi bekleme görselinin](../../src/components/pofi/idle.tsx) taban çizimi |
| `public/pofi/pofi-blink-patch-v1.webp` | Göz kırpma sırasında göz alanını temizleyen 470×190, 54,6 KB kayıpsız WebP katmanı |
| `public/brand/pofi-full-512.webp` | Marka kitinden korunmuş görsel referans |
| `public/pofi/states/*.webp` | Durum paneli ve albümde kullanılan durum görselleri |
| `public/pofi/pofi-meal.webp` | Yemek menüsündeki Pofi notu ve fotoğraf albümündeki “Yemeği beklerken” sahnesi |
| `public/meals/*.webp` | Stil A (`280×210` WebP) yerel yemek görselleri; kaynak manifesti [yemek kataloğunda](../../data/meals/dish-catalog.json), yayın dizini [görsel kataloğunda](../../src/lib/meals/image-catalog.json), üretim aracı [meal-images.ts](../../scripts/meal-images.ts) |
| `public/pofi/` | Uygulamada kullanılan Pofi görselleri |
| `public/icons/` | Uygulama ikonları; lisans aynı klasörde |

Durum görsellerinin seçim koşulları [Pofi kuralında](../rules/pofi.md) yönetilir.

[İnceleme setleri](pofi-review-2026-10-15/README.md) etkin dosyalardan ayrı tutulur. Yeni görseller uygulamaya alınmadan önce karakter kuralları ve kullanıcı seçimiyle değerlendirilir.
