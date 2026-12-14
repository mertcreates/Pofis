import { expect, test } from "bun:test";
import { demoCampaigns } from "@/demo/campaigns";
import {
  buildSafeMailtoHref,
  buildSafeTelHref,
  cityLabel,
  daysUntilCampaignEnd,
  filterCampaigns,
  formatCampaignEndDate,
  formatCampaignUpdatedTime,
  formatEmailDisplay,
  formatFileSize,
  formatPhoneDisplay,
  groupCampaignSections,
  summarizeCategories,
  summarizeCategoryCounts,
  summarizeCities,
} from "./formatting";
import { CampaignResponseError, readCampaignsApiResponse } from "./response";
import { formatDisplayUrl, tokenizeDetailLinks } from "./urls";

test("Türkçe arama, kapsayıcı şehir ve dinamik kategori filtreleri tutarlı çalışır", () => {
  expect(cityLabel(null)).toBe("Türkiye geneli");
  expect(cityLabel("Ankara")).toBe("Ankara");
  expect(formatCampaignEndDate("2026-12-31")).toBe("31 Ara 2026");
  expect(formatCampaignUpdatedTime("2026-10-16T09:00:00.000Z")).toBe("12:00");
  expect(formatCampaignUpdatedTime("gecersiz")).toBeNull();
  expect(daysUntilCampaignEnd("2026-12-31", "2026-12-31")).toBe(0);
  expect(daysUntilCampaignEnd("2026-12-31", "2026-12-30")).toBe(1);
  expect(daysUntilCampaignEnd("2026-12-31", "2026-12-20")).toBe(11);
  expect(daysUntilCampaignEnd("bad-date", "2026-12-20")).toBeNull();

  expect(formatPhoneDisplay("Telefon", "0312 582 60 00")).toBe("0312 582 60 00");
  expect(formatPhoneDisplay("Skyland Şubesi", "0212 699 52 52")).toBe("Skyland Şubesi: 0212 699 52 52");
  expect(buildSafeTelHref("0312 582 60 00")).toBe("tel:03125826000");
  expect(buildSafeTelHref("+90 (212) 699 52 52")).toBe("tel:+902126995252");
  expect(buildSafeTelHref("123")).toBeNull();

  expect(formatEmailDisplay("E-posta", "bilgi@ornek.com.tr")).toBe("bilgi@ornek.com.tr");
  expect(formatEmailDisplay("Emine Toklu (Ankara)", "emine@ornek.com.tr"))
    .toBe("Emine Toklu (Ankara): emine@ornek.com.tr");
  expect(buildSafeMailtoHref("bilgi@ornek.com.tr")).toBe("mailto:bilgi@ornek.com.tr");
  expect(buildSafeMailtoHref("gecersiz\nadres@x.com")).toBeNull();

  const newestSorted = filterCampaigns(demoCampaigns, {
    query: "",
    category: "all",
    city: "all",
    sortBy: "newest",
  });
  for (let i = 1; i < newestSorted.length; i++) {
    const prev = newestSorted[i - 1]!;
    const curr = newestSorted[i]!;
    const prevDate = prev.createdAt ?? `${prev.startDate}T00:00:00.000Z`;
    const currDate = curr.createdAt ?? `${curr.startDate}T00:00:00.000Z`;
    const cmp = currDate.localeCompare(prevDate) || prev.brand.localeCompare(curr.brand, "tr");
    expect(cmp).toBeLessThanOrEqual(0);
  }

  expect(formatFileSize(79736)).toBe("78 KB");
  expect(formatFileSize(1572864)).toBe("1,5 MB");
  expect(formatFileSize(null)).toBeNull();

  const categories = summarizeCategories(demoCampaigns);
  expect(categories[0]).toEqual(["Sağlık", 4]);
  expect(summarizeCities(demoCampaigns)).toEqual(["Ankara", "İstanbul"]);

  const ankaraExclusiveContext = filterCampaigns(demoCampaigns, {
    query: "",
    category: "all",
    city: "Ankara",
    cityExclusive: true,
  });
  const dynamicCounts = summarizeCategoryCounts(demoCampaigns, ankaraExclusiveContext);
  expect(dynamicCounts[0]).toEqual(["Sağlık", 0]);
  expect(dynamicCounts.find(([name]) => name === "Araç Hizmetleri")).toEqual(["Araç Hizmetleri", 1]);

  expect(filterCampaigns(demoCampaigns, { query: "işbir", category: "all", city: "all" })
    .map((item) => item.id)).toEqual(["6e7a9f65-169d-4d15-944c-6d3a0e1d5bed"]);
  // Arama samanlığı WeakMap önbelleğinden gelirken Türkçe İ/ı katlama sonucu aynı kalır.
  expect(filterCampaigns(demoCampaigns, { query: "İŞBİR", category: "all", city: "all" })
    .map((item) => item.id)).toEqual(["6e7a9f65-169d-4d15-944c-6d3a0e1d5bed"]);

  const endingSoonSorted = filterCampaigns(demoCampaigns, {
    query: "",
    category: "all",
    city: "all",
    sortBy: "ending-soon",
  });
  for (let i = 1; i < endingSoonSorted.length; i++) {
    const prev = endingSoonSorted[i - 1]!;
    const curr = endingSoonSorted[i]!;
    const cmp = prev.endDate.localeCompare(curr.endDate) || prev.brand.localeCompare(curr.brand, "tr");
    expect(cmp).toBeLessThanOrEqual(0);
  }

  // Şehir seçilince yerel fırsatlar önce, Türkiye geneli fırsatlar arkada birlikte gelir.
  expect(filterCampaigns(demoCampaigns, { query: "", category: "Sağlık", city: "İstanbul" })
    .map((item) => item.brand)).toEqual([
      "Esnan Dental Clinics",
      "Üsküdar Üniversitesi Diş Hastanesi",
      "Veni Vidi Göz Merkezi",
      "Hi Doctor Online Psikolog",
    ]);

  // İsteğe bağlı yalnızca şehir seçimi Türkiye genelini dışlar.
  expect(filterCampaigns(demoCampaigns, {
    query: "",
    category: "Sağlık",
    city: "İstanbul",
    cityExclusive: true,
  }).map((item) => item.brand)).toEqual([
    "Esnan Dental Clinics",
    "Üsküdar Üniversitesi Diş Hastanesi",
  ]);

  expect(filterCampaigns(demoCampaigns, { query: "TRT300", category: "all", city: "general" })
    .map((item) => item.brand)).toEqual(["Züber"]);

  const withCodes = filterCampaigns(demoCampaigns, {
    query: "",
    category: "all",
    city: "all",
    codesOnly: true,
  });
  expect(withCodes.length).toBeGreaterThan(0);
  expect(withCodes.every((item) => item.codes.length > 0)).toBe(true);

  const favIds = new Set(demoCampaigns.slice(0, 2).map((item) => item.id));
  expect(
    filterCampaigns(demoCampaigns, {
      query: "",
      category: "all",
      city: "all",
      favoritesOnly: true,
      favoriteIds: favIds,
    }).map((item) => item.id),
  ).toEqual([...favIds]);

  expect(
    filterCampaigns(demoCampaigns, {
      query: "",
      category: "all",
      city: "all",
      favoritesOnly: true,
    }),
  ).toEqual([]);

  const endingSoon = filterCampaigns(demoCampaigns, {
    query: "",
    category: "all",
    city: "all",
    sortBy: "ending-soon",
  });
  for (let i = 1; i < endingSoon.length; i++) {
    const prev = endingSoon[i - 1]!;
    const curr = endingSoon[i]!;
    const cmp = prev.endDate.localeCompare(curr.endDate) || prev.brand.localeCompare(curr.brand, "tr");
    expect(cmp).toBeLessThanOrEqual(0);
  }
});

test("groupCampaignSections öne çıkanları ayırır ve tüm kategorileri tekilleri birleştirmeden gruplar", () => {
  const sections = groupCampaignSections(demoCampaigns);
  expect(sections.map((section) => ({
    id: section.id,
    kind: section.kind,
    title: section.title,
    count: section.items.length,
    hideCategoryInItem: section.hideCategoryInItem,
  }))).toEqual([
    { id: "featured", kind: "featured", title: "Öne çıkanlar", count: 3, hideCategoryInItem: false },
    { id: "cat:Sağlık", kind: "category", title: "Sağlık", count: 3, hideCategoryInItem: true },
    { id: "cat:Araç Hizmetleri", kind: "category", title: "Araç Hizmetleri", count: 1, hideCategoryInItem: true },
    { id: "cat:Giyim", kind: "category", title: "Giyim", count: 1, hideCategoryInItem: true },
    { id: "cat:Kozmetik", kind: "category", title: "Kozmetik", count: 1, hideCategoryInItem: true },
    { id: "cat:Mobilya", kind: "category", title: "Mobilya", count: 1, hideCategoryInItem: true },
    { id: "cat:Spor", kind: "category", title: "Spor", count: 1, hideCategoryInItem: true },
    { id: "cat:Yeme & İçme", kind: "category", title: "Yeme & İçme", count: 1, hideCategoryInItem: true },
  ]);

  expect(sections[0]!.items.map((item) => item.brand)).toEqual([
    "Divarese",
    "Züber",
    "Veni Vidi Göz Merkezi",
  ]);
  expect(sections[1]!.items.map((item) => item.brand)).toEqual([
    "Hi Doctor Online Psikolog",
    "Esnan Dental Clinics",
    "Üsküdar Üniversitesi Diş Hastanesi",
  ]);

  // Tekil kategori seçimi gibi separateFeatured: false durumunda öne çıkanlar da kategori içinde sıralanır.
  const giyimOnly = filterCampaigns(demoCampaigns, { query: "", category: "Giyim", city: "all" });
  const giyimSections = groupCampaignSections(giyimOnly, { separateFeatured: false });
  expect(giyimSections.map((s) => ({ title: s.title, brands: s.items.map((i) => i.brand) }))).toEqual([
    { title: "Giyim", brands: ["Divarese", "Beymen"] },
  ]);

  // "Diğer" kategorisi her zaman en sona yerleşir.
  const withLiteralOther = [
    { ...demoCampaigns[3]!, id: "o1", featured: false, category: "Diğer" },
    { ...demoCampaigns[4]!, id: "o2", featured: false, category: "Diğer" },
    { ...demoCampaigns[5]!, id: "z1", featured: false, category: "Zzz" },
  ];
  expect(groupCampaignSections(withLiteralOther).map((s) => [s.title, s.items.length])).toEqual([
    ["Zzz", 1],
    ["Diğer", 2],
  ]);
});

test("tokenizeDetailLinks yalnız güvenli herkese açık HTTPS alan adlarını bağlar", () => {
  expect(formatDisplayUrl("https://www.divarese.com.tr/")).toBe("divarese.com.tr");
  expect(formatDisplayUrl("https://www.modadil.com/subelerimiz")).toBe("modadil.com/subelerimiz");

  expect(tokenizeDetailLinks("İndirim, https://www.kukumav.com.tr/ adresinde geçerlidir.")).toEqual([
    { type: "text", text: "İndirim, " },
    { type: "link", label: "kukumav.com.tr", href: "https://www.kukumav.com.tr/" },
    { type: "text", text: " adresinde geçerlidir." },
  ]);

  expect(tokenizeDetailLinks("Mağazalarda ve divarese.com.tr’de geçerlidir.")).toEqual([
    { type: "text", text: "Mağazalarda ve " },
    { type: "link", label: "divarese.com.tr", href: "https://divarese.com.tr/" },
    { type: "text", text: "’de geçerlidir." },
  ]);

  expect(tokenizeDetailLinks("my.network.com.tr ve venividigoz.com/merkezlerimiz adreslerinden ulaşılır.")).toEqual([
    { type: "link", label: "my.network.com.tr", href: "https://my.network.com.tr/" },
    { type: "text", text: " ve " },
    { type: "link", label: "venividigoz.com/merkezlerimiz", href: "https://venividigoz.com/merkezlerimiz" },
    { type: "text", text: " adreslerinden ulaşılır." },
  ]);

  expect(
    tokenizeDetailLinks("destek@trt.net.tr, http://insecure.example, https://localhost/test, Oranlar.pdf ve 1.derece bağlanmaz."),
  ).toEqual([
    {
      type: "text",
      text: "destek@trt.net.tr, http://insecure.example, https://localhost/test, Oranlar.pdf ve 1.derece bağlanmaz.",
    },
  ]);
});

test("readCampaignsApiResponse geçerli yanıtı doğrular ve bozuk yapıları reddeder", () => {
  const valid = { fetchedAt: "2026-12-01T10:00:00.000Z", campaigns: demoCampaigns };
  expect(readCampaignsApiResponse(valid)).toEqual(valid);

  expect(() => readCampaignsApiResponse(null)).toThrow(CampaignResponseError);
  expect(() => readCampaignsApiResponse({ fetchedAt: "2026-12-01T10:00:00.000Z", campaigns: [{}] }))
    .toThrow(CampaignResponseError);
  expect(() => readCampaignsApiResponse({
    fetchedAt: "2026-12-01T10:00:00.000Z",
    campaigns: [{ ...demoCampaigns[0], portalUrl: "http://insecure.example" }],
  })).toThrow(CampaignResponseError);
  expect(() => readCampaignsApiResponse({
    fetchedAt: "2026-12-01T10:00:00.000Z",
    campaigns: [{ ...demoCampaigns[0], portalUrl: "https://evil.example/bize-ozel/x" }],
  })).toThrow(CampaignResponseError);
  expect(() => readCampaignsApiResponse({
    fetchedAt: "2026-12-01T10:00:00.000Z",
    campaigns: [{ ...demoCampaigns[0], portalUrl: "https://kurumsal.trt.net.tr/bize-ozel/.." }],
  })).toThrow(CampaignResponseError);
  expect(() => readCampaignsApiResponse({
    fetchedAt: "2026-12-01T10:00:00.000Z",
    campaigns: [{ ...demoCampaigns[0], website: "javascript:alert(1)" }],
  })).toThrow(CampaignResponseError);
  expect(() => readCampaignsApiResponse({
    fetchedAt: "2026-12-01T10:00:00.000Z",
    campaigns: [{ ...demoCampaigns[0], website: "https://printer.local/" }],
  })).toThrow(CampaignResponseError);
  expect(() => readCampaignsApiResponse({
    fetchedAt: "2026-12-01T10:00:00.000Z",
    campaigns: [{ ...demoCampaigns[0], createdAt: "gecersiz-tarih" }],
  })).toThrow(CampaignResponseError);
  expect(() => readCampaignsApiResponse({
    fetchedAt: "2026-12-01T10:00:00.000Z",
    campaigns: [{ ...demoCampaigns[0], emails: [{ label: null, value: "not-an-email" }] }],
  })).toThrow(CampaignResponseError);

  const nullableValid = {
    fetchedAt: "2026-12-01T10:00:00.000Z",
    campaigns: [{
      ...demoCampaigns[0]!,
      createdAt: null,
      requirement: null,
      channel: null,
      emails: [{ label: "Bilgi", value: "bilgi@ornek.com.tr" }],
    }],
  };
  expect(readCampaignsApiResponse(nullableValid)).toEqual(nullableValid);
});
