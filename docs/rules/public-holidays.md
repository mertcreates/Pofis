# Resmî tatiller ve arife günleri

[Kural haritası](README.md) · [Mesai planı](work-plan.md) · [Takvim](calendar.md)

## Sahiplik

[public-holidays.ts](../../src/domain/rules/public-holidays.ts) ve paketle gelen [public-holidays.json](../../src/domain/rules/public-holidays.json) kataloğu Türkiye resmî tatil ve arife takviminin tek sahibidir:

- `BUNDLED_PUBLIC_HOLIDAY_CATALOG`, `PUBLIC_HOLIDAYS`, `PUBLIC_HOLIDAY_YEARS`, `PUBLIC_HOLIDAY_MIN_YEAR`, `PUBLIC_HOLIDAY_MAX_YEAR`: Paketle gelen varsayılan 2026–2028 tam gün (`full`), yarım gün arife (`half`) ve 2026 Kurban Bayramı kamu idari izin takvimini sabitler.
- `parsePublicHolidayCatalog(raw)` ve `isPreferredPublicHolidayCatalog(candidate, baseline)`: Uzaktan gelen JSON kataloğunun şemasını (`schemaVersion: 1`, `revision >= 1`, `YYYY-MM-DD`, yinelenen tarih yok, her yıl için geçerli tatil kaydı) ve öncelik sırasını (`revision`, eşitlikte `updatedAt`) doğrular.
- `getPublicHolidayCatalog()`, `getPublicHolidays()`, `getPublicHolidayYears()`, `getPublicHolidayCatalogVersion()`, `applyPublicHolidayCatalog(catalog)`, `resetPublicHolidayCatalog()`, `subscribePublicHolidays(listener)`: Etkin takvimi ve bileşen aboneliklerini yönetir; yeni katalog uygulandığında hafta önbellekleri temizlenir ve dinleyiciler yenilenir.
- `isPublicHolidayYearCovered(yearOrDate)` ve `weekHolidayCoverageIssue(week)`: Etkin takvimin kapsadığı yılları kontrol eder; kapsam dışındaki haftalarda [PlanEditor](../../src/components/plan-editor.tsx) bilgilendirme notu gösterir.
- `publicHolidayForDate(date)`: Verilen tarihteki resmî tatili veya `null` döner.
- `weekPublicHolidays(week)`: Pazartesi (`week`) başlayan haftanın iş günleri (`0..4`) için resmî tatil eşlemesini döner.
- `weekHolidayLeaveDays(week)`: Haftanın iş günlerindeki tam (`full`) ve yarım (`half`) tatil gün indekslerini döner; cumartesi/pazar tatilleri hafta sonu kapalı gün modelinde kaldığı için çalışma günü listesine katılmaz.

## Uzaktan güncelleme

Uygulama sürümü çıkmadan (örneğin bir bayramın idari izinle 9 güne uzatılması veya sonraki yıl tatillerinin eklenmesi durumunda) takvim tanıtım sitesinde yayımlanan JSON dosyasından güncellenir:

- **Kaynak dosya:** `mertcreates/pofis-landing` deposunda `public/releases/public-holidays.json` (`revision` artırılarak `https://pofis.app/releases/public-holidays.json` adresinde sunulur).
- **Sunucu adaptörü ([public-holidays.ts](../../src/server/public-holidays.ts)) ve API ([route.ts](../../src/app/api/public-holidays/route.ts)):** `PUBLIC_HOLIDAYS_URL` üzerinden 256 KB boyut ve 5 saniye zaman aşımı sınırıyla, kimlik bilgisiz (`credentials: "omit"`), yönlendirmesiz (`redirect: "error"`) ve koşullu `If-None-Match` (`ETag` / `304`) ile çekilir; 24 saat TTL (`PUBLIC_HOLIDAYS_CACHE_MS`) ile önbelleklenir, ağ veya HTTP hatasında üstel geri çekilme (`15 dk → 1 sa → 6 sa`) uygulanarak son geçerli katalog ya da paket içi katalog korunur.
- **İstemci eşitleme ([use-public-holidays.ts](../../src/data/use-public-holidays.ts)):** Canlı oturumda `pofis:public-holidays:v1` yerel önbelleğinden `{ catalog, checkedAt }` zarfıyla (önceki düz kayıtlarla uyumlu biçimde) anında yüklenir; kalıcı `checkedAt` damgası sayesinde yeniden açılışlarda da korunan 24 saatlik bekleme süresi dolduğunda `/api/public-holidays` üzerinden arka planda tazelenir, geçici hatalarda 15 dakikalık soğuma uygulanır ve mevcut kayıt korunur. [DashboardView](../../src/components/dashboard/view.tsx), [useWorkPlans](../../src/data/use-work-plans.ts), [PlanEditor](../../src/components/plan-editor.tsx), [AnnualLeavePage](../../src/components/annual-leave/annual-leave-page.tsx) ve [LeaveDatePicker](../../src/components/annual-leave/leave-date-picker.tsx) bileşenleri `usePublicHolidaysVersion()` ile güncel kataloğu anlık uygular.

## Plan ve izinlerle ilişkisi

[Mesai planı](work-plan.md), haftalık şablonda açık olan (`defaultPlan[day] > 0`) resmî tatil günlerini varsayılan olarak tam izin, arife günlerini yarım izin kabul eder. Böylece resmî tatiller haftalık hedeften otomatik düşülür ve kayıtsız geçmiş gün izin önerisi modalı bu günlerde tetiklenmez. Kullanıcı [PlanEditor](../../src/components/plan-editor.tsx) veya rapor satırı üzerinden ilgili günü **Mesai | Yarım izin | İzinli** ile üzerine yazabilir; bu tercih `weekHolidayOverrides` içinde saklanır ve **Sıfırla** ile tamamlanmamış günler yeniden tatil varsayılanına döner. [Yıllık izin](annual-leave.md) ekranındaki izin planlayıcı, yaklaşan köprü fırsatları ve tarih seçici de aynı etkin kataloğu kullanır.

## Testler

- [Kural ve katalog şema testleri](../../src/domain/rules/public-holidays.test.ts)
- [Resmî tatil API ve sunucu önbelleği testleri](../../src/app/api/public-holidays/route.test.ts)
- [İstemci önbellek ve eşitleme testleri](../../src/data/use-public-holidays.test.ts)
