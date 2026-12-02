import { expect, test } from "bun:test";
import { demoCampaigns } from "@/demo/campaigns";
import {
  cityLabel,
  filterCampaigns,
  formatCampaignEndDate,
  formatFileSize,
  summarizeCategories,
  summarizeCities,
} from "./formatting";
import { CampaignResponseError, readCampaignsApiResponse } from "./response";

test("Türkçe arama, kategori, şehir filtreleri ve özetler tutarlı çalışır", () => {
  expect(cityLabel(null)).toBe("Genel");
  expect(cityLabel("Ankara")).toBe("Ankara");
  expect(formatCampaignEndDate("2026-12-31")).toBe("31 Ara 2026");
  expect(formatFileSize(79736)).toBe("78 KB");
  expect(formatFileSize(1572864)).toBe("1,5 MB");
  expect(formatFileSize(null)).toBeNull();

  const categories = summarizeCategories(demoCampaigns);
  expect(categories[0]).toEqual(["Sağlık", 4]);
  expect(summarizeCities(demoCampaigns)).toEqual(["Ankara", "İstanbul"]);

  expect(filterCampaigns(demoCampaigns, { query: "işbir", category: "all", city: "all" })
    .map((item) => item.id)).toEqual(["6e7a9f65-169d-4d15-944c-6d3a0e1d5bed"]);

  expect(filterCampaigns(demoCampaigns, { query: "", category: "Sağlık", city: "İstanbul" })
    .map((item) => item.brand)).toEqual(["Esnan Dental Clinics", "Üsküdar Üniversitesi Diş Hastanesi"]);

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
});
