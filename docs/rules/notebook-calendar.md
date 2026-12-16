# Not defteri takvimi

[Kural haritası](README.md) · [Terimler](../../GLOSSARY.md)

## Tek sahip

[src/domain/rules/notebook-calendar.ts](../../src/domain/rules/notebook-calendar.ts)

Arayüz: `RECENT_SPECIAL_CARRY_DAYS`, `isNotebookDate(date, specialDates)`, `pofiNotebookDates(today, specialDates)`, `defaultNotebookDate`.

## Sözleşme

Takvim; son 3 takvim günü içinden önceki haftada kalmış özel gün tarihlerini ve mevcut haftanın `today` dâhil hafta içi veya özel tarihe denk gelen günlerini seçer (`date <= today`). Gelecek hafta içi günleri vaktinden önce döndürülmez. Özel tarih parametresi hem sabit `"AA-GG"` hem hareketli tam `"YYYY-AA-GG"` biçimlerini kabul eder. [Not motoru](../../src/lib/pofi-notes/notebook.ts) [özel gün listesini](../../src/lib/pofi-notes/special-days.ts) ve [resmî tatil bayram eşleştiricisini](../../src/lib/pofi-notes/special-days.ts#L22), ekran ise sunucudan dönen notların özel/hafta sonu tarihlerini bu parametreye verir. Bugün listede değilse son hafta içi (veya mevcut son) günü açılır. Takvim kişinin çalışma planından bağımsızdır. Güncel havuz ve seçim davranışı [Pofi notları rehberinde](../pofi-notes.md) yönetilir.

## Arayüz davranışı

Seçilen tarihte not bulunamazsa defter tarihini ve gezinme kontrollerini korur; not alanında nötr durum mesajı gösterilir. Özel gün notlarında varsa `theme` başlığı rozet olarak sunulur; aynı gün Pofi panelinde ve Pofi odası not kartında da özel not bağlantısı gösterilir. Hafta değiştiğinde eski seçim kullanılabilir tarihler arasında değilse aynı takvim sahibinin varsayılan günü gösterilir.

Normal tema havuzu boşken motor yalnız özel tarihlere ait notları döndürür. Normal günlerin notsuz olması takvimdeki hafta içi tarihlerini kaldırmaz; özel hafta sonu tarihleri dönen özel notlarla takvime katılır.

## Bağımlılıklar

- [Takvim ve kaynak saati](calendar.md)

## Kullanan yerler

- [index.ts](../../src/lib/pofi-notes/index.ts)
- [pofi-notes.js](../../src/server/pofi-notes.js)
- [notebook.js](../../src/components/pofi/notebook.js)

## Testler

- [rules.test.ts](../../src/domain/rules/rules.test.ts)
- [report.test.ts](../../src/domain/report.test.ts)
