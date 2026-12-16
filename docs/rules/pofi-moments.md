# Yakalanan anlar

[Kural haritası](README.md) · [Pofi sürprizleri](pofi-surprises.md) · [Terimler](../../GLOSSARY.md)

## Tek sahip

- Kural ve keşif: [pofi-moments.ts](../../src/domain/rules/pofi-moments.ts)
- İstemci depolaması: [pofi-moments.ts](../../src/data/pofi-moments.ts)

Arayüz: `POFI_MOMENT_ORDER`, `MAX_MOMENT_OCCURRENCES`, `discoverClockSurpriseMoment`, `discoverMomentsFromPassages`, `mergePofiMoments`, `normalizePofiMoments`.

## Sözleşme

Yakalanan anlar rafı puan, rozet veya oyunlaştırma baskısı üretmez; yalnız PDKS geçiş kayıtlarından ve açık paneldeki saat sürprizlerinden denk gelen küçük anları cihazda sessizce saklar.

### An türleri

1. **`earliest-entry`:** Güvenilir çıkışa bağlanmış tamamlanmış günlerdeki en erken ilk giriş saati (saat ve dakika eşitliğinde ilk tarih korunur; eski sürümde saniye biriminde saklanmış yerel kayıtlar okuma sırasında dakika birimine dönüştürülür).
2. **`mirrored-day`:** [Pofi sürprizleri](pofi-surprises.md) palindrom kuralına göre tamamlanmış bir günde ilk giriş ve son çıkış saati tersten de aynı okunan gün.
3. **`exact-target-week`:** Tamamlanmış geçmiş bir haftada belirsiz kayıt olmadan, o haftanın kayıtlı hedef/izin planına (`resolveStoredTarget`) göre hedefe (±60 saniye içinde) ulaşılan hafta.
4. **`clock-surprise`:** Belirsiz olmayan günlerin turnike geçişlerinde veya paneldeki canlı saatte örüntü yakalanan anlar (öncelik sırası [Pofi sürprizleri](pofi-surprises.md) tablosunu izler; tüm benzersiz tekrarlar `MAX_MOMENT_OCCURRENCES` sınırına kadar sayılır).
5. **`arife-workday`:** [Resmî tatil takvimindeki](public-holidays.md) yarım gün arifelerde güvenilir giriş kaydı bulunan gün.
6. **`weekend-visit`:** Cumartesi veya Pazar günü güvenilir giriş kaydı bulunan gün.
7. **`quiet-steady-day`:** Tamamlanmış günlerde en az 4 saatlik, tek giriş–çıkış aralığından oluşan eksiksiz hafta içi günü.

### Saklama ve sınırlar

- Hesap anahtarı varsa canlı kayıtlar `pofis:pofi-moments:v1:<hesap>` altında, demo kayıtları `demo:pofis:pofi-moments:v1` altında yalnız `localStorage`'da tutulur; sunucuya gönderilmez.
- Bozuk JSON veya geçersiz kayıtlar sessizce elenir; birleştirme idempotenttir.

## Bağımlılıklar

- [Takvim ve kaynak saati](calendar.md)
- [Turnikeden günlük özet ve kayıtlı süre](recorded-time.md)
- [Turnike geçişleri](passages.md)
- [Resmî tatiller ve arife günleri](public-holidays.md)
- [Mesai planı ve çıkış hedefi](work-plan.md)

## Testler

- [pofi-moments.test.ts](../../src/domain/rules/pofi-moments.test.ts)
- [pofi-moments.test.ts](../../src/data/pofi-moments.test.ts)
- [rules.test.ts](../../src/domain/rules/rules.test.ts): kural sahipliği.
