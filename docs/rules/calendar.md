# Takvim ve kaynak saati

[Kural haritası](README.md) · [Terimler](../../GLOSSARY.md)

## Tek sahip

[src/domain/rules/calendar.ts](../../src/domain/rules/calendar.ts)

Arayüz: `TIME_ZONE`, `dateKey`, `secondsOf`, `sourceTimestamp`, `weekday`, `weekStart`, `weekDates`, `addDays`, `isDateKey`, `clockSeconds`.

## Sözleşme

İstanbul takvimi kullanılır; hafta pazartesi başlar. Kaynak tarih/saatinin UTC karşılığı o tarihteki İstanbul farkından üretilir. Gerçek olmayan tarih ve saatler reddedilir. UTC ISO aktarım zamanları açıkça İstanbul saat dilimini kullanan formatlayıcıyla gösterilir. Docker çalışma zamanı ayrıca `TZ=Europe/Istanbul` tanımlar.

Tarihsel ileri saat geçişinde, geçiş öncesi kaynak saatleri eski UTC farkını korur. Örneğin 29 Mart 2015 02:30 İstanbul saati `2015-03-29T00:30:00Z` olur; atlanan 03:30 yerel saati `null` döndürür. Çözülen zaman damgası aynı kaynak tarih ve saatine geri dönmelidir. `Europe/Istanbul` saat diliminde `2016-10-30` ve sonrası sabit UTC+3 hesabıyla çözülür; daha eski tarihler ve farklı saat dilimleri tarihsel geçişler için `Intl.DateTimeFormat` yolunu kullanır.

## Kullanan yerler

- [report.ts](../../src/domain/report.ts)
- [pdks.js](../../src/server/pdks.js)
- [report-response.ts](../../src/data/report-response.ts)
- [week-calendar.ts](../../src/components/dashboard/week-calendar.ts), [WeekPicker](../../src/components/dashboard/week-picker.tsx): ay gezinmesi ve ayla kesişen pazartesiler.
- [time.ts](../../src/domain/time.ts): tarih ve tarih aralığı etiketleri; başka yıl ve yıl sınırında açık yıl gösterimi, `2016-10-30` sonrası sabit UTC+3 `formatClock` hızlı yolu ve sınırlı çıktı önbelleği.
- [clock.ts](../../src/data/clock.ts) ve [use-clock.ts](../../src/data/use-clock.ts): saniyelik, dakikalık veya İstanbul gece yarısına ayarlı istemci saati. Ana ekran ve Pofi Mini canlı açık giriş varken saniyelik, diğer durumlarda dakikalık veya günlük kadansla çalışır. Belge gizliyken timer kurulmaz; `visibilitychange` ile görünür olduğunda gerçek saat okunur ve timer yeniden kurulur. Abonelik kaldırıldığında timer ve görünürlük dinleyicisi temizlenir.
- [Yemek ve takvim tarihleri](../../src/lib/meals/dates.ts) ve [LeaveDatePicker](../../src/components/annual-leave/leave-date-picker.tsx): ortak saat dilimi ve ay takvimi hücreleri; yemek menüsü davranışının sahibi [menü sözleşmesindedir](meal-menu.md).

## Testler

- [time.test.ts](../../src/domain/time.test.ts)
