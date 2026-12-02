import { expect, test } from "bun:test";
import {
  compareChangelogVersions,
  parseChangelog,
  parseChangelogNote,
  releaseHighlights,
  shouldShowWhatsNew,
} from "./changelog";

const entry = { version: "0.8.0", publishedOn: "2026-10-23", features: ["Yeni görünüm"] };

test("sürümler sayısal olarak yeniden eskiye sıralanır ve boş gruplar reddedilir", () => {
  expect(compareChangelogVersions("0.10.0", "0.9.0")).toBeGreaterThan(0);
  expect(parseChangelog([{ ...entry, features: ["  Yeni görünüm  "] }])[0].features).toEqual(["Yeni görünüm"]);
  for (const value of [[], [entry, entry], [entry, { ...entry, version: "0.9.0" }],
    [{ ...entry, features: [] }], [{ ...entry, features: [" "] }],
    [{ ...entry, features: undefined }], [{ ...entry, version: "00.8.0" }], [{ ...entry, version: "0.8.0\n" }],
    [{ ...entry, version: "9007199254740992.0.0" }]]) {
    expect(() => parseChangelog(value)).toThrow();
  }
});

test("geçerli takvim tarihi gerekir; artık gün yalnız artık yılda kabul edilir", () => {
  expect(parseChangelog([{ ...entry, publishedOn: "2024-02-29" }])[0].publishedOn).toBe("2024-02-29");
  for (const publishedOn of ["2026-02-29", "2026-02-31", "2026-13-01", "2026-00-01", "2026-10-00", "2026-1-01"]) {
    expect(() => parseChangelog([{ ...entry, publishedOn }])).toThrow();
  }
});

test("releaseHighlights maddeleri features → fixes → maintenance sırasıyla sınırlar", () => {
  const releases = parseChangelog([
    {
      version: "1.4.0",
      publishedOn: "2026-12-01",
      features: ["Özellik 1", "Özellik 2"],
      fixes: ["Düzeltme 1"],
      maintenance: ["Bakım 1"],
    },
  ]);

  expect(releaseHighlights(releases, "1.4.0", 3)).toEqual({
    items: ["Özellik 1", "Özellik 2", "Düzeltme 1"],
    totalCount: 4,
    hasMore: true,
  });
  expect(releaseHighlights(releases, "1.4.0", 4)).toEqual({
    items: ["Özellik 1", "Özellik 2", "Düzeltme 1", "Bakım 1"],
    totalCount: 4,
    hasMore: false,
  });
  expect(releaseHighlights(releases, "9.9.9")).toEqual({
    items: [],
    totalCount: 0,
    hasMore: false,
  });
});

test("shouldShowWhatsNew yalnızca kayıtlı eski sürümden yükseltmede true döner", () => {
  expect(shouldShowWhatsNew("1.4.0", null)).toBe(false);
  expect(shouldShowWhatsNew("1.4.0", "")).toBe(false);
  expect(shouldShowWhatsNew("1.4.0", "invalid")).toBe(false);
  expect(shouldShowWhatsNew("1.4.0", "1.4.0")).toBe(false);
  expect(shouldShowWhatsNew("1.4.0", "1.5.0")).toBe(false);
  expect(shouldShowWhatsNew("1.4.0", "1.3.0")).toBe(true);
});

test("isteğe bağlı summary alanını doğrular ve boş değerleri reddeder", () => {
  expect(parseChangelog([{ ...entry, summary: "  Kısa sürüm özeti  " }])[0].summary).toBe("Kısa sürüm özeti");
  for (const summary of ["", "   ", 42]) {
    expect(() => parseChangelog([{ ...entry, summary }])).toThrow();
  }
});

test("parseChangelogNote konu başlığını, kısayolları ve slash komutlarını güvenli biçimde ayırır", () => {
  expect(parseChangelogNote("Bize Özel: Çalışan indirimlerini süzebilirsin.")).toEqual({
    lead: "Bize Özel",
    body: [{ kind: "text", value: "Çalışan indirimlerini süzebilirsin." }],
  });

  expect(parseChangelogNote("Mesai planına “8:13” gibi süreler yazılabilir.")).toEqual({
    lead: null,
    body: [{ kind: "text", value: "Mesai planına “8:13” gibi süreler yazılabilir." }],
  });
  expect(parseChangelogNote("“Alıntı: başlık” bölünmemeli.")).toEqual({
    lead: null,
    body: [{ kind: "text", value: "“Alıntı: başlık” bölünmemeli." }],
  });
  expect(parseChangelogNote("Bu konu başlığı kırk iki karakter sınırının oldukça üzerinde kalıyor: açıklanır."))
    .toEqual({
      lead: null,
      body: [{
        kind: "text",
        value: "Bu konu başlığı kırk iki karakter sınırının oldukça üzerinde kalıyor: açıklanır.",
      }],
    });

  expect(parseChangelogNote("Pofi Mini: Command+Alt+P / Ctrl+Alt+P ve Command+Shift+P desteklenir.")).toEqual({
    lead: "Pofi Mini",
    body: [
      { kind: "kbd", value: "Command+Alt+P" },
      { kind: "text", value: " / " },
      { kind: "kbd", value: "Ctrl+Alt+P" },
      { kind: "text", value: " ve " },
      { kind: "kbd", value: "Command+Shift+P" },
      { kind: "text", value: " desteklenir." },
    ],
  });

  expect(parseChangelogNote(
    "Bildirimler: /durum, /hafta ve /yardim. Açık/koyu tema ile https://pofis.app/install.sh korunur.",
  )).toEqual({
    lead: "Bildirimler",
    body: [
      { kind: "code", value: "/durum" },
      { kind: "text", value: ", " },
      { kind: "code", value: "/hafta" },
      { kind: "text", value: " ve " },
      { kind: "code", value: "/yardim" },
      { kind: "text", value: ". Açık/koyu tema ile https://pofis.app/install.sh korunur." },
    ],
  });
});
