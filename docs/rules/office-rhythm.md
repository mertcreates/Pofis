# Ofis ritmi

[Kural haritası](README.md) · [Rapor erişimi](report-access.md) · [Resmî tatiller](public-holidays.md) · [Terimler](../../GLOSSARY.md)

## Tek sahip

- Kural ve hesap: [office-rhythm.ts](../../src/domain/rules/office-rhythm.ts)
- İstemci yükleyici ve oturum önbelleği: [use-office-rhythm.ts](../../src/data/use-office-rhythm.ts)
- Demo adaptörü: [rhythm.ts](../../src/demo/rhythm.ts)

Arayüz: `OFFICE_RHYTHM_POLICY`, `officeRhythmRange`, `officeYearRange`, `availableRhythmYears`, `splitDateRange`, `splitChunkInHalf`, `summarizeOfficeRhythm`.

## Sözleşme

Ofis ritmi, kullanıcı [Pofi odasından](../../src/components/pofi/room.js) **Ofis ritmi** kartını açtığında **Son 90 gün** (`OFFICE_RHYTHM_POLICY.preferredDays`) veya seçilen takvim yılı için **Ofis Yılı Özeti** (`officeYearRange`: `YYYY-01-01`–`min(YYYY-12-31, today)`) üzerinden tamamen cihaz içinde hesaplanır.

### Parçalı çekim, ikili bölme ve önbellek

- Canlı sorgular `REPORT_ACCESS.maxDays` sınırına ve 20 sayfalık PDKS sınırına takılmamak için istemcide en fazla `chunkDays = 28` günlük bitişik dilimlere (`splitDateRange`) bölünerek sırayla çekilir.
- Herhangi bir dilimde PDKS `TOO_MANY_RESULTS` döndürürse istemci o dilimi `splitChunkInHalf` ile ikiye bölerek yeniden dener; böylece günler atlanmadan eksiksiz birleştirilir. İlerleme bilgisi yükleme ekranında gösterilir.
- Sunucu tarafındaki kapalı gün belleği 400 güne çıkarılmıştır; aynı oturumda **Son 90 gün** ile **Mevcut yıl özeti** arasındaki geçişlerde kapanmış geçmiş günler yeniden PDKS isteği tetiklemez (önceki tam yıl gibi 400 günü aşan geçişler yalnız kapsam dışı kalan eski günleri ister).
- `availableRhythmYears` önceki takvim yılını yalnızca resmî tatil kataloğunda kapsamı varsa listeler; kataloğu olmayan önceki yıl seçiciye eklenmez.
- Sonuç oturum belleğinde (`use-office-rhythm.ts`) hesap/tarih/dönem ve resmî tatil katalog sürümü anahtarıyla en fazla 12 giriş olarak saklanır. **Yenile** tek atımlık sunucu önbellek atlama (`refresh=1`, ilk başarılı dilime kadar) gönderir; hata sonrası **Yeniden dene** sunucu belleğini korur ve resmî tatil kataloğu güncellendiğinde istemci belleği kendiliğinden tazelenir.

### Ortalamalar, yarım günler ve yıllık metrikler

- Devam eden gün (`today`) ve geleceğe taşan tarihler tamamlanmış özet ortalamalarına, `recordedDays`, `earliestEntry`, `latestExit`, `longestDay` ve `clockSurpriseCount` hesabına katılmaz.
- Kaydı bulunup eksik çıkış veya geçersiz kayıt nedeniyle belirsiz kalan tamamlanmış geçmiş günler `uncertainDayCount` sayacında izlenir; ortalamalara ve saat sürprizlerine katılmaz.
- `earliestEntry` ve `latestExit` değerlerinde saat ve dakika (`HH:MM`) eşitliğinde ilk tarih korunur.
- Resmî yarım gün arifeleri (`arifeDayCount`) ile 4 saatin altındaki kısa hafta içi günleri `shortWeekdayCount` olarak sayılır; `recordedDays` ve `totalSeconds` içinde görünür, ancak en az bir tam (`≥ 4 sa`) hafta içi günü varsa hafta içi ortalamalarını ve gün çubuklarını aşağı çekmez.
- Hafta içi (`Pzt–Cum`) ortalamaları hafta sonu ziyaretlerinden etkilenmez; hafta sonu ziyareti `weekendDays` ve `totalSeconds` toplamında gösterilir (yalnız hafta sonu çalışması varsa ortalamalar tüm kaydedilmiş günlerden alınır).
- Aktif hafta içi havuzu (en az bir tam `≥ 4 sa` hafta içi günü varsa tam hafta içi günleri, aksi hâlde tüm tamamlanmış hafta içi günleri) 8 ve üzerindeyken, en uzun gün / en erken çıkış günü ve karşılaştırma gözlemleri için her hafta içi gününde en az `minWeekdaySamples = 2` örnek aranır (en az iki gün bu koşulu sağlıyorsa).
- Aylık akış (`months`) aralıktaki her ay için gün ve toplam süreyi üretir; aylık ortalamalar genel özetle aynı üç basamaklı önceliği izler (`tam hafta içi → tüm hafta içi → tüm günler`). En az iki aktif ay varsa en yüksek toplam süreli (eşitlikte en çok gün, sonra en erken) ay `busiestMonth` seçilir.
- `longestDay` en yüksek tamamlanmış günlük süreyi; `longestStreak` ise hafta sonlarını ve tam gün resmî tatilleri atlayarak kesintisiz devam eden en uzun geçerli iş günü serisini (en az `minStreakDays = 3` gün; belirsiz geçmiş günler ve kayıtsız iş günleri seriyi bozar) döndürür.
- Aralık `[from..completedTo]` içinde [resmî tatil kataloğunda](public-holidays.md) bulunmayan bir takvim yılı varsa o yıllar `uncoveredHolidayYears` içinde bildirilir; eksik tatil bilgisiyle yanlış seri veya arife sayısı üretmemek için `longestStreak` `null`, `arifeDayCount` `0` döndürülür ve arayüzde kapsam uyarısı gösterilir.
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
