import { TIME_ZONE } from "@/domain/rules/calendar";
import { ui } from "../ui-text.js";
import type { CampaignItem } from "./types";

const endDateFormatter = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: TIME_ZONE,
});

export function cityLabel(city: string | null): string {
  return city ?? ui.campaigns.cityGeneral;
}

export function formatCampaignEndDate(dateKey: string): string {
  return endDateFormatter.format(new Date(`${dateKey}T12:00:00Z`));
}

export function formatFileSize(sizeBytes: number | null): string | null {
  if (sizeBytes === null || !Number.isFinite(sizeBytes) || sizeBytes <= 0) return null;
  if (sizeBytes < 1024) return `${sizeBytes} B`;
  const kb = sizeBytes / 1024;
  if (kb < 1024) return `${Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1).replace(".", ",")} MB`;
}

export function summarizeCategories(campaigns: readonly CampaignItem[]): Array<[string, number]> {
  const counts = new Map<string, number>();
  for (const item of campaigns) {
    counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "tr"));
}

export function summarizeCities(campaigns: readonly CampaignItem[]): string[] {
  const cities = new Set<string>();
  for (const item of campaigns) {
    if (item.city) cities.add(item.city);
  }
  return [...cities].sort((a, b) => a.localeCompare(b, "tr"));
}

export type CampaignSortMode = "default" | "ending-soon";

export function filterCampaigns(
  campaigns: readonly CampaignItem[],
  filters: {
    query: string;
    category: string;
    city: string;
    codesOnly?: boolean;
    favoritesOnly?: boolean;
    favoriteIds?: ReadonlySet<string>;
    sortBy?: CampaignSortMode;
  },
): CampaignItem[] {
  const query = filters.query.trim().toLocaleLowerCase("tr-TR");
  const matched = campaigns.filter((item) => {
    if (filters.codesOnly && item.codes.length === 0) return false;
    if (filters.favoritesOnly && !(filters.favoriteIds?.has(item.id) ?? false)) return false;
    if (filters.category !== "all" && item.category !== filters.category) return false;
    if (filters.city === "general" && item.city !== null) return false;
    if (filters.city !== "all" && filters.city !== "general" && item.city !== filters.city) return false;
    if (!query) return true;
    const haystack = [
      item.brand,
      item.rawTitle,
      item.category,
      cityLabel(item.city),
      item.rateSummary ?? "",
      item.cardSummary,
      item.codes.map((c) => c.code).join(" "),
      item.details.join(" "),
      item.address ?? "",
    ]
      .join(" ")
      .toLocaleLowerCase("tr-TR");
    return haystack.includes(query);
  });
  if (filters.sortBy === "ending-soon") {
    return [...matched].sort(
      (a, b) => a.endDate.localeCompare(b.endDate) || a.brand.localeCompare(b.brand, "tr"),
    );
  }
  return matched;
}
