import { dateKey, isDateKey, TIME_ZONE } from "@/domain/rules/calendar";
import { ui } from "../ui-text.js";
import type { CampaignItem } from "./types";

const MAX_CACHE = 512;
const trCollator = new Intl.Collator("tr");
const endDateCache = new Map<string, string>();
const dayNoonMsCache = new Map<string, number>();
const searchHaystackCache = new WeakMap<CampaignItem, string>();

const endDateFormatter = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: TIME_ZONE,
});

const updatedTimeFormatter = new Intl.DateTimeFormat("tr-TR", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: TIME_ZONE,
});

const GENERIC_PHONE_LABELS = new Set(["telefon", "tel", "tel.", "telefon:"]);
const GENERIC_EMAIL_LABELS = new Set(["e-posta", "e posta", "eposta", "mail", "email"]);
const SAFE_EMAIL_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i;

function setBoundedNumber(cache: Map<string, number>, key: string, value: number) {
  if (cache.size >= MAX_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

function setBoundedString(cache: Map<string, string>, key: string, value: string) {
  if (cache.size >= MAX_CACHE) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

function parseDayNoonMs(dateKeyValue: string): number {
  const cached = dayNoonMsCache.get(dateKeyValue);
  if (cached !== undefined) return cached;
  const ms = Date.parse(`${dateKeyValue}T12:00:00Z`);
  setBoundedNumber(dayNoonMsCache, dateKeyValue, ms);
  return ms;
}

export function cityLabel(city: string | null): string {
  return city ?? ui.campaigns.cityGeneral;
}

export function formatCampaignEndDate(dateKeyValue: string): string {
  const cached = endDateCache.get(dateKeyValue);
  if (cached !== undefined) return cached;
  const formatted = endDateFormatter.format(new Date(`${dateKeyValue}T12:00:00Z`));
  setBoundedString(endDateCache, dateKeyValue, formatted);
  return formatted;
}

export function formatCampaignUpdatedTime(iso: string): string | null {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return null;
  return updatedTimeFormatter.format(parsed);
}

export function daysUntilCampaignEnd(endDateKey: string, todayKey?: string): number | null {
  if (!isDateKey(endDateKey)) return null;
  const base = todayKey && isDateKey(todayKey) ? todayKey : dateKey(new Date());
  return Math.round((parseDayNoonMs(endDateKey) - parseDayNoonMs(base)) / 86_400_000);
}

export function formatPhoneDisplay(label: string | null, value: string): string {
  const trimmed = typeof label === "string" ? label.trim() : "";
  if (!trimmed || GENERIC_PHONE_LABELS.has(trimmed.toLocaleLowerCase("tr-TR"))) {
    return value;
  }
  return ui.campaigns.copyPhoneLabel(trimmed, value);
}

export function buildSafeTelHref(value: string): string | null {
  const trimmed = value.trim();
  const prefix = trimmed.startsWith("+") ? "+" : "";
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length < 7) return null;
  return `tel:${prefix}${digits}`;
}

export function formatEmailDisplay(label: string | null, value: string): string {
  const trimmed = typeof label === "string" ? label.trim() : "";
  if (!trimmed || GENERIC_EMAIL_LABELS.has(trimmed.toLocaleLowerCase("tr-TR"))) {
    return value;
  }
  return ui.campaigns.copyEmailLabel(trimmed, value);
}

export function buildSafeMailtoHref(value: string): string | null {
  const trimmed = value.trim();
  if (!SAFE_EMAIL_RE.test(trimmed)) return null;
  return `mailto:${trimmed}`;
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
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || trCollator.compare(a[0], b[0]));
}

export function countCampaignCategories(
  baseCategories: readonly (readonly [string, number])[],
  contextCampaigns: readonly CampaignItem[],
): Array<[string, number]> {
  const contextCounts = new Map<string, number>();
  for (const item of contextCampaigns) {
    contextCounts.set(item.category, (contextCounts.get(item.category) ?? 0) + 1);
  }
  return baseCategories.map(([name]) => [name, contextCounts.get(name) ?? 0]);
}

export function summarizeCategoryCounts(
  allCampaigns: readonly CampaignItem[],
  contextCampaigns: readonly CampaignItem[],
): Array<[string, number]> {
  return countCampaignCategories(summarizeCategories(allCampaigns), contextCampaigns);
}

export function summarizeCities(campaigns: readonly CampaignItem[]): string[] {
  const cities = new Set<string>();
  for (const item of campaigns) {
    if (item.city) cities.add(item.city);
  }
  return [...cities].sort((a, b) => trCollator.compare(a, b));
}

function getSearchHaystack(item: CampaignItem): string {
  let haystack = searchHaystackCache.get(item);
  if (haystack === undefined) {
    haystack = [
      item.brand,
      item.rawTitle,
      item.category,
      cityLabel(item.city),
      item.rateSummary ?? "",
      item.cardSummary,
      item.codes.map((c) => c.code).join(" "),
      item.details.join(" "),
      item.emails.map((e) => e.value).join(" "),
      item.address ?? "",
    ]
      .join(" ")
      .toLocaleLowerCase("tr-TR");
    searchHaystackCache.set(item, haystack);
  }
  return haystack;
}

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function sortCampaigns(campaigns: readonly CampaignItem[], sortBy: CampaignSortMode): CampaignItem[] {
  if (sortBy === "newest") {
    return [...campaigns].sort((a, b) => {
      const aDate = a.createdAt ?? `${a.startDate}T00:00:00.000Z`;
      const bDate = b.createdAt ?? `${b.startDate}T00:00:00.000Z`;
      return compareAscii(bDate, aDate) || trCollator.compare(a.brand, b.brand);
    });
  }
  if (sortBy === "ending-soon") {
    return [...campaigns].sort(
      (a, b) => compareAscii(a.endDate, b.endDate) || trCollator.compare(a.brand, b.brand),
    );
  }
  return [...campaigns];
}

export type CampaignSortMode = "default" | "newest" | "ending-soon";

export function filterCampaigns(
  campaigns: readonly CampaignItem[],
  filters: {
    query: string;
    category: string;
    city: string;
    cityExclusive?: boolean;
    codesOnly?: boolean;
    favoritesOnly?: boolean;
    favoriteIds?: ReadonlySet<string>;
    sortBy?: CampaignSortMode;
  },
): CampaignItem[] {
  const query = filters.query.trim().toLocaleLowerCase("tr-TR");
  const isSpecificCity = filters.city !== "all" && filters.city !== "general";
  const matched = campaigns.filter((item) => {
    if (filters.codesOnly && item.codes.length === 0) return false;
    if (filters.favoritesOnly && !(filters.favoriteIds?.has(item.id) ?? false)) return false;
    if (filters.category !== "all" && item.category !== filters.category) return false;
    if (filters.city === "general" && item.city !== null) return false;
    if (isSpecificCity) {
      if (filters.cityExclusive) {
        if (item.city !== filters.city) return false;
      } else if (item.city !== filters.city && item.city !== null) {
        return false;
      }
    }
    if (!query) return true;
    return getSearchHaystack(item).includes(query);
  });
  if (filters.sortBy === "newest" || filters.sortBy === "ending-soon") {
    return sortCampaigns(matched, filters.sortBy);
  }
  if (isSpecificCity && !filters.cityExclusive) {
    const local: CampaignItem[] = [];
    const general: CampaignItem[] = [];
    for (const item of matched) {
      if (item.city === filters.city) local.push(item);
      else general.push(item);
    }
    return [...local, ...general];
  }
  return matched;
}

export interface CampaignSection {
  id: string;
  kind: "featured" | "category";
  title: string;
  items: CampaignItem[];
  hideCategoryInItem: boolean;
}

function sortCategoryBuckets(buckets: Map<string, CampaignItem[]>): Array<[string, CampaignItem[]]> {
  return [...buckets.entries()].sort((a, b) => {
    const aIsOther = a[0] === ui.campaigns.otherCategory;
    const bIsOther = b[0] === ui.campaigns.otherCategory;
    if (aIsOther !== bIsOther) return aIsOther ? 1 : -1;
    return b[1].length - a[1].length || trCollator.compare(a[0], b[0]);
  });
}

/**
 * Groups campaigns by featured spotlight (when enabled) and category, keeping category sections
 * intact even when filters narrow results down to single-item categories.
 */
export function groupCampaignSections(
  campaigns: readonly CampaignItem[],
  options?: { separateFeatured?: boolean },
): CampaignSection[] {
  const separateFeatured = options?.separateFeatured ?? true;
  const featured: CampaignItem[] = [];
  const buckets = new Map<string, CampaignItem[]>();

  for (const item of campaigns) {
    if (separateFeatured && item.featured) {
      featured.push(item);
      continue;
    }
    const bucket = buckets.get(item.category);
    if (bucket) {
      bucket.push(item);
    } else {
      buckets.set(item.category, [item]);
    }
  }

  const sections: CampaignSection[] = [];

  if (separateFeatured && featured.length > 0) {
    sections.push({
      id: "featured",
      kind: "featured",
      title: ui.campaigns.featuredHeading,
      items: featured,
      hideCategoryInItem: false,
    });
  }

  for (const [category, items] of sortCategoryBuckets(buckets)) {
    sections.push({
      id: `cat:${category}`,
      kind: "category",
      title: category,
      items,
      hideCategoryInItem: true,
    });
  }

  return sections;
}
