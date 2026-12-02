# Ofis ritmi

[Kural haritası](README.md) · [Rapor erişimi](report-access.md) · [Terimler](../../GLOSSARY.md)

## Tek sahip

- Kural ve hesap: [office-rhythm.ts](../../src/domain/rules/office-rhythm.ts)
- İstemci yükleyici ve oturum önbelleği: [use-office-rhythm.ts](../../src/data/use-office-rhythm.ts)
- Demo adaptörü: [rhythm.ts](../../src/demo/rhythm.ts)

Arayüz: `OFFICE_RHYTHM_POLICY`, `officeRhythmRange`, `summarizeOfficeRhythm`.

## Sözleşme

Ofis ritmi, kullanıcı [Pofi odasından](../../src/components/pofi/room.js) **Ofis ritmi** kartını açtığında son 90 gün (`REPORT_ACCESS.maxDays` içinde `Math.min(90, maxDays)`) üzerinden tek istekle hesaplanır; hesaplama tamamen cihaz içinde yapılır.

### Aralık düşürme ve hata davranışı

- Canlı PDKS sorgusu sayfa sınırı nedeniyle `TOO_MANY_RESULTS` dönerse istemci otomatik olarak 60 güne, gerekirse 30 güne iner ve `reducedRange` bayrağını işaretler.
- Sonuç oturum belleğinde (`use-office-rhythm.ts`) en fazla 8 girişle saklanır; elle **Yenile** veya oturum sıfırlama önbelleği temizler.

### Ortalamalar ve gözlem seçimi

- Eksik veya tutarsız günler (`uncertain === true`) ve devam eden açık günler ortalama giriş, çıkış ve süre hesabına katılmaz.
- En erken giriş (`earliestEntry`), geçerli çıkışa gerek duymadan tüm güvenilir girişlerden hesaplanır.
- Hafta içi (`Pzt–Cum`) ortalamaları hafta sonu kısa ziyaretlerinden etkilenmez; hafta sonu ziyareti yalnız `weekendDays` sayacında ve `totalSeconds` toplamında gösterilir (yalnız hafta sonu çalışması varsa ortalamalar tüm kaydedilmiş günlerden alınır).
- `observationKind` öncelik sırası:
  1. `recordedDays < 3`: `insufficient`
  2. Cuma ortalama çıkışı, en az iki güne sahip Pazartesi–Perşembe ortalamasından ≥ 15 dk erken: `friday-early`
  3. En uzun gün ile en erken çıkış günü farklı ve aradaki süre farkı ≥ 20 dk: `contrast`
  4. Hafta içi ortalama girişi 08:30’dan önce: `early-bird`
  5. Benzersiz saat sürprizi sayısı ≥ 5: `surprises`
  6. Diğer tüm profiller: `steady`

## Bağımlılıklar

- [Takvim ve kaynak saati](calendar.md)
- [Turnikeden günlük özet ve kayıtlı süre](recorded-time.md)
- [Turnike geçişleri](passages.md)
- [Pofi sürprizleri](pofi-surprises.md)
- [Kendi raporu ve tarih aralığı](report-access.md)

## Testler

- [office-rhythm.test.ts](../../src/domain/rules/office-rhythm.test.ts)
- [use-office-rhythm.test.ts](../../src/data/use-office-rhythm.test.ts)
- [rules.test.ts](../../src/domain/rules/rules.test.ts): kural sahipliği.
