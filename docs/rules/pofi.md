# Pofi durum seçimi

[Kural haritası](README.md) · [Terimler](../../GLOSSARY.md)

## Tek sahip

[src/domain/rules/pofi.js](../../src/domain/rules/pofi.js)

Arayüz: `POFI_ASSETS`, `pofiNote`.

## Sözleşme

İlerleme [süre sahibinden](duration.md), etkin görseller [görsel kaynaklardan](../brand/assets.md) alınır. Başlıklar ve mesajlar [ui-text.js](../../src/lib/ui-text.js) sahibinde [ton rehberine](../brand/pofi-tone-guide.md) göre yönetilir: başlık kayıt/hedef durumunu belirtir; Pofi'nin kısa mesajı kendi küçük gözlemini veya davranışını anlatır. Giriş/çıkışı okunamayan veya süresi hesaplanamayan günde “Giriş–çıkış kaydı eksik.” başlığı ve kayıt kontrol yönlendirmesi kullanılır.

Günlük hedef [plan sahibinin](work-plan.md) etkin hedefidir; son açık gündeki devir Pofi'ye de yansır. Devirle hedef sıfırsa geçerli süre %100 kabul edilir: açık girişte `working`, tamamlanmış kayıtta `completed`. Kayıt okuma sorunu yoksa plan dışı gün `idle` kalır.

| Koşul | Durum |
| --- | --- |
| Okunamayan kayıt (`invalid-record`), süresi hesaplanamayan özet (`record === "uncertain"`) veya geçmiş günde çıkışsız kayıt | `error` |
| Plan dışı gün veya giriş kaydı yok | `idle` |
| Bugün son hareket çıkış, kayıtlı hedef henüz tamamlanmamış | `break` |
| Hedef öncesinde ilerleme `%80` altında | `working` |
| Hedef öncesinde ilerleme `%80` ve üzerinde | `tired` |
| Canlı tahmin hedefe ulaşmış, gösterilen ilerleme `%115` altında | `working` |
| Kayıtlı hedef tamamlanmış, gösterilen ilerleme `%115` altında | `completed` |
| Canlı veya kayıtlı hedef tamamlanmış, gösterilen ilerleme `%115` ve üzerinde | `overworked` |

Kayıt geçerliliği ve plan kapsamı kontrolleri ilerleme durumlarından önce gelir. Canlı hedefe ulaşınca Pofi açık giriş durumunda kalır. `overworked` kendi görselini, başlık ve mesajını kullanır. Yüzde yuvarlaması [ilerleme sahibinden](progress.md), molalar dahil süre hesabı [süre sahibinden](duration.md) gelir.

İlk girişi ve son çıkışı belli günlerde Pofi, süre sahibinin canlı/kayıtlı ilerlemesini kullanır ve turnike tekrar uyarıları raporda korunur. Okunamayan hareket (`invalid-record`), özet belirsizliği veya hiç çıkışı bulunmayan geçmiş giriş `error` durumunu verir.

8 saat hedef, 08:00 ilk giriş: 14:24 canlı tahmin → `tired`; 16:00 → `working`; 17:07:12 (`%114`) → `working`; 17:12 (`%115`) → `overworked`. Son hareket 16:00 çıkışsa `completed`, 17:12 çıkışsa `overworked` gösterilir. Eski raporda durum kayıtlı süreye göre seçilir.

## Bağımlılıklar

- [Anlık tahmin ve süre bölümleri](duration.md)
- [Turnike geçişleri](passages.md)
- [Hedef ilerlemesi ve grafik ölçeği](progress.md)

## Kullanan yerler

- [report.ts](../../src/domain/report.ts)
- [room.js](../../src/components/pofi/room.js)

## Testler

- [rules.test.ts](../../src/domain/rules/rules.test.ts)
- [report.test.ts](../../src/domain/report.test.ts)
