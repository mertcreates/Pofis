# Resmî tatiller ve arife günleri

[Kural haritası](README.md) · [Mesai planı](work-plan.md) · [Takvim](calendar.md)

## Sahiplik

[public-holidays.ts](../../src/domain/rules/public-holidays.ts), Türkiye resmî tatil ve arife takviminin tek sahibidir:

- `PUBLIC_HOLIDAYS`: 2026 ve 2027 yıllarına ait tam gün (`full`) ve yarım gün arife (`half`) tatil tarihlerini `Europe/Istanbul` takviminde (`YYYY-MM-DD`) tutar.
- `PUBLIC_HOLIDAY_YEARS`, `PUBLIC_HOLIDAY_MIN_YEAR`, `PUBLIC_HOLIDAY_MAX_YEAR`: Takvimin kapsadığı yılları sabitler; `isPublicHolidayYearCovered(yearOrDate)` verilen yıl veya tarihin kapsanıp kapsanmadığını, `weekHolidayCoverageIssue(week)` iş günleri kapsam dışına çıkan haftanın yılını döner. Kapsam dışındaki haftalarda [PlanEditor](../../src/components/plan-editor.tsx) bilgilendirme notu gösterir.
- `publicHolidayForDate(date)`: Verilen tarihteki resmî tatili veya `null` döner.
- `weekPublicHolidays(week)`: Pazartesi (`week`) başlayan haftanın iş günleri (`0..4`) için resmî tatil eşlemesini döner.
- `weekHolidayLeaveDays(week)`: Haftanın iş günlerindeki tam (`full`) ve yarım (`half`) tatil gün indekslerini döner; cumartesi/pazar tatilleri hafta sonu kapalı gün modelinde kaldığı için çalışma günü listesine katılmaz.

## Planla ilişkisi

[Mesai planı](work-plan.md), haftalık şablonda açık olan (`defaultPlan[day] > 0`) resmî tatil günlerini varsayılan olarak tam izin, arife günlerini yarım izin kabul eder. Böylece resmî tatiller haftalık hedeften otomatik düşülür ve kayıtsız geçmiş gün izin önerisi modalı bu günlerde tetiklenmez. Kullanıcı [PlanEditor](../../src/components/plan-editor.tsx) veya rapor satırı üzerinden ilgili günü **Mesai | Yarım izin | İzinli** ile üzerine yazabilir; bu tercih `weekHolidayOverrides` içinde saklanır ve **Sıfırla** ile tamamlanmamış günler yeniden tatil varsayılanına döner.
