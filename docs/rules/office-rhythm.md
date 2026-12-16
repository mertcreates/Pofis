# Ofis ritmi

[Kural haritası](README.md) · [Rapor erişimi](report-access.md) · [Resmî tatiller](public-holidays.md) · [Terimler](../../GLOSSARY.md)

## Tek sahip

- Kural ve hesap: [office-rhythm.ts](../../src/domain/rules/office-rhythm.ts)
- İstemci yükleyici ve oturum önbelleği: [use-office-rhythm.ts](../../src/data/use-office-rhythm.ts)
- Günlük yerel önbellek: [office-rhythm-cache.ts](../../src/data/office-rhythm-cache.ts)
- Demo adaptörü: [rhythm.ts](../../src/demo/rhythm.ts)

Arayüz: `OFFICE_RHYTHM_POLICY`, `officeRhythmRange`, `officeYearRange`, `availableRhythmYears`, `splitDateRange`, `splitChunkInHalf`, `summarizeOfficeRhythm`.

## Sözleşme

Ofis ritmi, kullanıcı [Pofi odasından](../../src/components/pofi/room.js) **Ofis ritmi** kartını açtığında **Son 90 gün** (`OFFICE_RHYTHM_POLICY.preferredDays`) veya seçilen takvim yılı için **Ofis Yılı Özeti** (`officeYearRange`: `YYYY-01-01`–`min(YYYY-12-31, today)`) üzerinden tamamen cihaz içinde hesaplanır.

### Parçalı çekim, ikili bölme ve önbellek

- Canlı sorgular `splitDateRange` ile en fazla `chunkDays = 60` günlük bitişik dilimlere bölünür ve dilimler arasında `chunkDelayMs = 400` ms aralıkla sırayla çekilir.
- `TOO_MANY_RESULTS` → ilgili dilim `splitChunkInHalf` ile ikiye bölünür ve yeniden denenir; ilerleme bilgisi yükleme ekranında gösterilir.
- Sunucu kapalı gün belleği 400 gün tutar ([source-policy.md](source-policy.md)); bellekteki geçmiş günler aynı oturumdaki dönem geçişlerinde doğrudan önbellekten okunur.
- `availableRhythmYears` mevcut yıla ek olarak önceki takvim yılını resmî tatil kataloğunda yer alıyorsa döndürür.
- İstemci oturum belleği (`use-office-rhythm.ts`) hesap, tarih, dönem ve tatil katalog imzası anahtarıyla en fazla 12 özet tutar. Canlı oturumlarda [office-rhythm-cache.ts](../../src/data/office-rhythm-cache.ts) (`pofis:office-rhythm:v1`) hesap başına en fazla 6 dönem için yalnızca hesaplanmış özet alanlarını o gün boyunca tarayıcıda saklar; İstanbul günü veya tatil katalog imzası değiştiğinde eski kayıtlar düşürülür. **Yenile** dönem belleğini ve yerel önbellek kaydını temizleyip ilk başarılı dilimde tek seferlik `refresh=1` gönderir; **Yeniden dene** mevcut sunucu belleğini kullanır.

### Ortalamalar, yarım günler ve yıllık metrikler

- Tamamlanmış özet metrikleri (`average*`, `recordedDays`, `earliestEntry`, `latestExit`, `longestDay`, `clockSurpriseCount`) `completedTo = min(to, today - 1)` sınırına kadar olan geçerli günlerden hesaplanır.
- Eksik çıkışlı veya geçersiz kayıtlı tamamlanmış günler `uncertainDayCount` sayacında toplanır.
- `earliestEntry` ve `latestExit` değerlerinde saat ve dakika (`HH:MM`) eşitliğinde ilk tarih korunur.
- Resmî yarım gün arifeleri (`arifeDayCount`) ile 4 saatin altındaki kısa hafta içi günleri `shortWeekdayCount` olarak sayılır; `recordedDays` ve `totalSeconds` içinde görünür, ancak en az bir tam (`≥ 4 sa`) hafta içi günü varsa hafta içi ortalamalarını ve gün çubuklarını aşağı çekmez.
- Hafta içi (`Pzt–Cum`) ortalamaları hafta sonu ziyaretlerinden etkilenmez; hafta sonu ziyareti `weekendDays` ve `totalSeconds` toplamında gösterilir (yalnız hafta sonu çalışması varsa ortalamalar tüm kaydedilmiş günlerden alınır).
- Aktif hafta içi havuzu (en az bir tam `≥ 4 sa` hafta içi günü varsa tam hafta içi günleri, aksi hâlde tüm tamamlanmış hafta içi günleri) 8 ve üzerindeyken, en uzun gün / en erken çıkış günü ve karşılaştırma gözlemleri için her hafta içi gününde en az `minWeekdaySamples = 2` örnek aranır (en az iki gün bu koşulu sağlıyorsa).
- Aylık akış (`months`) aralıktaki her ay için gün ve toplam süreyi üretir; aylık ortalamalar genel özetle aynı üç basamaklı önceliği izler (`tam hafta içi → tüm hafta içi → tüm günler`). En az iki aktif ay varsa en yüksek toplam süreli (eşitlikte en çok gün, sonra en erken) ay `busiestMonth` seçilir.
- `longestDay` en yüksek tamamlanmış günlük süreyi; `longestStreak` ise hafta sonlarını ve tam gün resmî tatilleri atlayarak kesintisiz devam eden en uzun geçerli iş günü serisini (en az `minStreakDays = 3` gün; belirsiz geçmiş günler ve kayıtsız iş günleri seriyi bozar) döndürür.
- Aralık `[from..completedTo]` içinde [resmî tatil kataloğu](public-holidays.md) dışında kalan yıllar `uncoveredHolidayYears` alanında bildirilir; bu aralıkta `longestStreak` `null`, `arifeDayCount` `0` döndürülür ve arayüzde kapsam uyarısı gösterilir.
- `observationKind` öncelik sırası:
  1. `recordedDays < 3`: `insufficient`
  2. Cuma (≥ eşik örnekli) ortalama çıkışı, en az iki günlü (≥ eşik örnekli) Pazartesi–Perşembe ortalamasından ≥ 15 dk erken: `friday-early`
  3. Eşik örnekli en uzun gün ile en erken çıkış günü farklı ve aradaki süre farkı ≥ 20 dk: `contrast`
  4. Hafta içi ortalama girişi 08:30’dan önce: `early-bird`
  5. Ayırt edici saat sürprizleri (`double` ve `consecutive` hariç benzersiz `tarih:SS:DD`) `max(5, ceil(recordedDays / 5))` ve üzeri: `surprises`
  6. Diğer tüm profiller: `steady`

## Bağımlılıklar

- [Takvim ve kaynak saati](calendar.md)
- [Turnikeden günlük özet ve kayıtlı süre](recorded-time.md)
- [Turnike geçişleri](passages.md)
- [Pofi sürprizleri](pofi-surprises.md)
- [Resmî tatiller ve arife günleri](public-holidays.md)
- [Kendi raporu ve tarih aralığı](report-access.md)

## Testler

- [office-rhythm.test.ts](../../src/domain/rules/office-rhythm.test.ts)
- [use-office-rhythm.test.ts](../../src/data/use-office-rhythm.test.ts)
- [rules.test.ts](../../src/domain/rules/rules.test.ts): kural sahipliği.
