import { createHash } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, stat, unlink, writeFile } from "node:fs/promises";
import { extname, resolve } from "node:path";
import sharp from "sharp";
import { identifyFood } from "../src/lib/meals/commentary/foods";
import { normalizeMealLookupKey, planWikipediaLookup } from "../src/lib/meals/normalize";

const USER_AGENT = "Pofis/1.4 (meal-image-research; +https://github.com/mert/pofis)";
const TR_WIKI_API = "https://tr.wikipedia.org/w/api.php";
const EN_WIKI_API = "https://en.wikipedia.org/w/api.php";
const COMMONS_API = "https://commons.wikimedia.org/w/api.php";

const FREQUENCIES_PATH = resolve(import.meta.dir, "../data/meals/frequencies.json");
const CATALOG_PATH = resolve(import.meta.dir, "../data/meals/wiki-catalog.json");
const WORK_DIR = resolve(import.meta.dir, "../work/meal-images");
const SHEETS_DIR = resolve(WORK_DIR, "sheets");
const PUBLIC_MEALS_DIR = resolve(import.meta.dir, "../public/meals");
const IMAGE_CATALOG_PATH = resolve(import.meta.dir, "../src/lib/meals/image-catalog.json");
const CREDITS_PATH = resolve(PUBLIC_MEALS_DIR, "CREDITS.md");

interface FrequencyFile {
  from: string;
  to: string;
  menuDays: number;
  menuRecords: number;
  distinctItems: number;
  items: Array<{
    name: string;
    count: number;
    sourceNames: string[];
  }>;
}

interface CanonicalItem {
  key: string;
  slug: string;
  displayName: string;
  count: number;
  supplemental: boolean;
  rawNames: string[];
  sourceNames: string[];
  foodIds: string[];
  commonsFiles: string[];
  exactTitles: string[];
  enTitles: string[];
  searchQueries: string[];
  skipReason?: "generic";
}

const SUPPLEMENTAL_DISHES: readonly string[] = [
  "Kıbrıs Tatlısı",
  "Köz Biber Çorba",
  "Sucuklu Pide",
  "Kaşarlı Pide",
  "Karışık Pide",
  "Ekmek Kadayıfı",
  "Revani",
  "Baklava",
  "Cevizli Baklava",
  "Fıstıklı Baklava",
  "Tulumba",
  "Kalburabastı",
  "Şambali",
  "Lokma",
  "Künefe",
  "Tel Kadayıf",
  "Güllaç",
  "Tavuk Göğsü",
  "Kabak Tatlısı",
  "Ayva Tatlısı",
  "İncir Uyutması",
  "Un Helvası",
  "Ekler",
  "Sufle",
  "Cheesecake",
  "San Sebastian",
  "Bülbül Yuvası",
  "Halka Tatlısı",
  "Vezir Parmağı",
  "Brownie",
  "Magnolya",
  "Puding",
  "Kakaolu Puding",
  "Brokoli Çorba",
  "Kremalı Brokoli Çorba",
  "Balkabağı Çorba",
  "İşkembe Çorba",
  "Kelle Paça Çorba",
  "Yuvalama Çorba",
  "Analı Kızlı",
  "Lebeniye Çorba",
  "Tutmaç Çorba",
  "Hamsi Tava",
  "Kapuska",
  "Kıymalı Kapuska",
  "Sulu Köfte",
  "Terbiyeli Köfte",
  "Kuru Köfte",
  "İskender Kebap",
  "Adana Kebap",
  "Urfa Kebap",
  "Beyti Kebap",
  "Ali Nazik",
  "Patlıcan Kebabı",
  "Kuzu Kapama",
  "Dalyan Köfte",
  "Tepsi Kebabı",
  "Tavuk Şinitzel",
  "Tavuk Pane",
  "Sigara Böreği",
  "Paçanga Böreği",
  "Börek",
  "Ispanaklı Börek",
  "Patatesli Börek",
  "Peynirli Börek",
  "Lazanya",
  "Fırında Makarna",
  "Kıymalı Makarna",
  "Pırasa Yemeği",
  "Kereviz Yemeği",
  "Etli Kereviz",
  "Humus",
  "Muhammara",
  "Fava",
  "Borani",
  "Mevsim Salata",
  "Akdeniz Salata",
  "Sezar Salata",
  "Rus Salatası",
  "Patates Kızartması",
  "Patates Püresi",
  "Ayran",
  "Şalgam",
  "Süzme Mercimek",
  "Ezogelin",
  "Tarhana",
  "Yayla",
  "Çeşminigar",
  "İşkembe",
  "Kelle Paça",
  "Lebeniye",
  "Tutmaç",
  "Tavuk Suyu",
  "Ayran Aşı",
  "Yuvalama",
  "Lahana Turşusu",
  "Musakka",
];

interface WikiPageResult {
  title: string;
  pageid?: number;
  missing?: boolean;
  pageprops?: Record<string, unknown>;
  thumbnail?: {
    source: string;
    width: number;
    height: number;
  };
  pageimage?: string;
  extract?: string;
}

interface WikiQueryResponse {
  query?: {
    normalized?: Array<{ from: string; to: string }>;
    redirects?: Array<{ from: string; to: string }>;
    pages?: WikiPageResult[];
    search?: Array<{ title: string; snippet?: string }>;
  };
}

interface CommonsImageInfoResponse {
  query?: {
    normalized?: Array<{ from: string; to: string }>;
    pages?: Array<{
      title: string;
      missing?: boolean;
      imageinfo?: Array<{
        url?: string;
        thumburl?: string;
        descriptionurl?: string;
        width?: number;
        height?: number;
        mime?: string;
        extmetadata?: Record<string, { value?: string }>;
      }>;
    }>;
  };
}

interface LicenseInfo {
  commonsFound: boolean;
  freeLicense: boolean;
  licenseShortName: string | null;
  licenseUrl: string | null;
  artist: string | null;
  descriptionUrl: string | null;
  thumbUrl: string | null;
  originalUrl: string | null;
  mime: string | null;
  width: number | null;
  height: number | null;
}

type MatchStatus =
  | "matched"
  | "skipped-generic"
  | "no-image"
  | "rejected-irrelevant"
  | "not-found";

type MatchStage = "commons" | "exact" | "en-wiki" | "search" | null;

interface CatalogEntry {
  key: string;
  slug: string;
  displayName: string;
  count: number;
  rawNames: string[];
  sourceNames: string[];
  foodIds: string[];
  status: MatchStatus;
  matchStage: MatchStage;
  matchedQuery: string | null;
  wikiTitle: string | null;
  wikiUrl: string | null;
  extract: string | null;
  imageFile: string | null;
  thumbUrl: string | null;
  freeLicense: boolean;
  licenseShortName: string | null;
  licenseUrl: string | null;
  artist: string | null;
  attributionUrl: string | null;
  mime: string | null;
  width: number | null;
  height: number | null;
  rejectionReason: string | null;
}

interface WikiCatalogFile {
  generatedAt: string;
  archiveRange: { from: string; to: string; menuDays: number; menuRecords: number };
  minCount: number;
  summary: {
    rawItems: number;
    canonicalItems: number;
    skippedGeneric: number;
    searchableItems: number;
    matched: number;
    freeLicenseMatched: number;
    nonFreeOrLocalImage: number;
    noImage: number;
    rejectedIrrelevant: number;
    notFound: number;
    allOccurrences: number;
    culinaryOccurrences: number;
    matchedAllOccurrences: number;
    freeMatchedAllOccurrences: number;
    matchedCulinaryOccurrences: number;
    freeMatchedCulinaryOccurrences: number;
    matchedAllPct: number;
    freeMatchedAllPct: number;
    matchedCulinaryPct: number;
    freeMatchedCulinaryPct: number;
    stageBreakdown: Record<string, number>;
    licenseBreakdown: Record<string, number>;
  };
  items: CatalogEntry[];
}

interface PublishedAssetRecord {
  file: string;
  src: string;
  bytes: number;
  wikiTitle: string;
  imageFile: string;
  license: string;
  licenseUrl: string | null;
  artist: string | null;
  attributionUrl: string | null;
}

interface PublishedImageCatalog {
  generatedAt: string;
  assets: Record<string, PublishedAssetRecord>;
  dishes: Record<string, string>;
}

interface DownloadManifestEntry {
  slug: string;
  file: string;
  isNewDownload?: boolean;
  publishedWebp?: string;
  bytes: number;
  sha256: string;
  displayName: string;
  count: number;
  wikiTitle: string;
  wikiUrl: string;
  imageFile: string;
  licenseShortName: string;
  licenseUrl: string | null;
  artist: string | null;
  attributionUrl: string | null;
}

interface DownloadManifest {
  generatedAt: string;
  limit: number | null;
  count: number;
  totalBytes: number;
  coveredOccurrences: number;
  culinaryCoveragePct: number;
  allCoveragePct: number;
  licenseCounts: Record<string, number>;
  items: DownloadManifestEntry[];
}

const NON_PHOTO_FILE_PATTERN = /\.(?:svg|ogg|ogv|webm|pdf)$/iu;
const NON_FOOD_IMAGE_NAME_PATTERN =
  /(?:^|_)(?:flag_of|map|locator|commons-logo|symbol|ambox|question_book|edit-clear|wiki|coat_of_arms|diagram|chart|logo|mallet_bag|roast_pig)(?:_|\.|$)/iu;

const CULINARY_CONTEXT_PATTERN =
  /yemek|mutfak|çorba|salata|tatlı|meze|kebap|köfte|pilav|makarna|börek|pide|hamur|sebze|meyve|baklagil|(?<![\p{L}\p{N}])et(?![\p{L}\p{N}])|kuzu|dana|tavuk|balık|sütlü|şerbet|zeytinyağ|turşu|kızartma|haşlama|fırın|pişir|kahvaltı|aperatif|garnitür|(?<![\p{L}\p{N}])sos(?![\p{L}\p{N}])|içecek|bitki|baharat|tarif|türk mutfağı|osmanlı mutfağı|anadolu|yöresel|gıda|yiyecek|besin|pirinç|bulgur|fasulye|nohut|mercimek|patlıcan|kabak|ıspanak|brokoli|enginar|kereviz|karnabahar|lahana|marul|havuç|roka|domates|salatalık|biber|mantar|muhallebi|helva|keşkül|sütlaç|tiramisu|pasta|dondurma|kuskus|mantı|sarma|dolma|musakka|oturtma|borani|tarator|cacık|haydari|yoğurt|humus|babagannuş|şakşuka|mücver|ezme|piyaz|kısır|trileçe|revani|profiterol|supangle|limon|şekerpare|kemalpaşa|ekmek|lavaş|tantuni|döner|lahmacun|rosto|kavurma|sote|tirit|keşkek|aşure|ciğer|semizotu|börülce|pırasa|bezelye|patates|sığır|zeytin|mısır|soup|salad|dish|food|dessert|pudding|mousse|coleslaw|mushroom|potato|tomato|corn|orzo|custard|cuisine|baked|cooked|pumpkin|brownie|cake|chocolate|meatloaf|pastry|cheese|sweet|syrup/iu;

const NON_FOOD_ARTICLE_PATTERN =
  /futbolcu|oyuncu|şarkıcı|müzisyen|albüm|stüdyo albümü|film|dizi|ilçesi|belediyesi|siyasetçi|milletvekili|yazar|tarihçi|padişah|imparator|krallık|gezegen|takımyıldız|kimyasal|element|mitoloji|roman|tiyatro|rotifer/iu;

const LIST_OR_REGIONAL_TITLE_PATTERN = /(?:listesi|mutfağı|yemekleri|çorbalar)$/iu;
const OVERLY_GENERIC_TITLES = new Set(["çorba", "salata", "sos", "sebze", "yemek", "tatlı"]);
const GENERIC_DISH_WORDS = new Set([
  "çorba", "çorbası", "salata", "salatası", "yemeği", "yemek", "tatlı", "tatlısı",
  "soslu", "fırında", "fırın", "yoğurtlu", "zeytinyağlı", "karışık", "etli",
  "sütlü", "kremalı", "süzme", "köz", "tavuk", "dana", "kuzu", "sebzeli",
  "şehriyeli", "patlıcanlı", "bademli", "cevizli", "mısırlı", "kaşarlı",
]);

const FREE_LICENSE_PATTERN =
  /^(?:CC0|CC-Zero|Public domain|PD[- ]|CC BY(?:-SA)?(?:\s*\d|\b)|Attribution|GFDL)/iu;

function parseArgs(argv: string[]) {
  const command = argv[0];
  const flags = new Map<string, string>();
  const booleans = new Set<string>();
  for (let i = 1; i < argv.length; i++) {
    const token = argv[i];
    if (!token?.startsWith("--")) {
      throw new Error(`Geçersiz seçenek: ${token ?? ""}`);
    }
    if (token === "--all" || token === "--help" || token === "--new") {
      booleans.add(token);
      continue;
    }
    const value = argv[i + 1];
    if (!value || value.startsWith("--")) {
      throw new Error(`Eksik seçenek değeri: ${token}`);
    }
    flags.set(token, value);
    i++;
  }
  return { command, flags, booleans };
}

function stripHtml(value: string | undefined): string | null {
  if (!value) return null;
  const cleaned = value
    .replace(/<[^>]+>/gu, " ")
    .replace(/&nbsp;/gu, " ")
    .replace(/&amp;/gu, "&")
    .replace(/&quot;/gu, '"')
    .replace(/&#39;/gu, "'")
    .replace(/\s+/gu, " ")
    .trim();
  return cleaned || null;
}

function retryAfterDelayMs(response: Response, fallbackMs: number): number {
  const header = response.headers.get("retry-after")?.trim();
  if (!header) return fallbackMs;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.max(fallbackMs, Math.ceil(seconds * 1000));
  }
  const parsedDate = Date.parse(header);
  if (Number.isFinite(parsedDate)) {
    return Math.max(fallbackMs, parsedDate - Date.now());
  }
  return fallbackMs;
}

async function fetchJsonWithRetry<T>(url: URL): Promise<T> {
  let delayMs = 500;
  for (let attempt = 0; attempt < 5; attempt++) {
    const response = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(20_000),
    });
    if (response.status === 429 || response.status >= 500) {
      if (attempt === 4) {
        throw new Error(`HTTP ${response.status}: ${url.toString()}`);
      }
      await Bun.sleep(retryAfterDelayMs(response, delayMs));
      delayMs *= 2;
      continue;
    }
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${url.toString()}`);
    }
    return (await response.json()) as T;
  }
  throw new Error(`Beklenmeyen tekrar hatası: ${url.toString()}`);
}

async function fetchWikiPagesBatch(
  titles: string[],
  apiBase: string,
): Promise<Map<string, WikiPageResult>> {
  const result = new Map<string, WikiPageResult>();
  if (titles.length === 0) return result;

  const url = new URL(apiBase);
  url.searchParams.set("action", "query");
  url.searchParams.set("format", "json");
  url.searchParams.set("formatversion", "2");
  url.searchParams.set("redirects", "1");
  url.searchParams.set("titles", titles.join("|"));
  url.searchParams.set("prop", "pageimages|extracts|pageprops");
  url.searchParams.set("piprop", "thumbnail|name");
  url.searchParams.set("pithumbsize", "330");
  url.searchParams.set("exintro", "1");
  url.searchParams.set("explaintext", "1");
  url.searchParams.set("exsentences", "2");

  const data = await fetchJsonWithRetry<WikiQueryResponse>(url);
  const normalized = new Map<string, string>();
  for (const entry of data.query?.normalized ?? []) {
    normalized.set(entry.from, entry.to);
  }
  const redirects = new Map<string, string>();
  for (const entry of data.query?.redirects ?? []) {
    redirects.set(entry.from, entry.to);
  }
  const pagesByTitle = new Map<string, WikiPageResult>();
  for (const page of data.query?.pages ?? []) {
    pagesByTitle.set(page.title, page);
  }

  for (const rawTitle of titles) {
    let resolved = rawTitle;
    if (normalized.has(resolved)) resolved = normalized.get(resolved)!;
    const seen = new Set<string>();
    while (redirects.has(resolved) && !seen.has(resolved)) {
      seen.add(resolved);
      resolved = redirects.get(resolved)!;
    }
    const page = pagesByTitle.get(resolved);
    if (page) result.set(rawTitle, page);
  }
  return result;
}

async function fetchWikiPages(
  titles: string[],
  apiBase = TR_WIKI_API,
): Promise<Map<string, WikiPageResult>> {
  const unique = [...new Set(titles)];
  const batches: string[][] = [];
  for (let i = 0; i < unique.length; i += 20) {
    batches.push(unique.slice(i, i + 20));
  }
  const combined = new Map<string, WikiPageResult>();
  for (let i = 0; i < batches.length; i += 2) {
    const slice = batches.slice(i, i + 2);
    const responses = await Promise.all(slice.map((batch) => fetchWikiPagesBatch(batch, apiBase)));
    for (const map of responses) {
      for (const [k, v] of map) combined.set(k, v);
    }
    if (i + 2 < batches.length) await Bun.sleep(150);
  }
  return combined;
}

async function searchWikiTitles(query: string): Promise<string[]> {
  const url = new URL(TR_WIKI_API);
  url.searchParams.set("action", "query");
  url.searchParams.set("format", "json");
  url.searchParams.set("formatversion", "2");
  url.searchParams.set("list", "search");
  url.searchParams.set("srlimit", "3");
  url.searchParams.set("srsearch", query);

  const data = await fetchJsonWithRetry<WikiQueryResponse>(url);
  return (data.query?.search ?? []).map((item) => item.title);
}

async function fetchCommonsLicenses(imageFiles: string[]): Promise<Map<string, LicenseInfo>> {
  const unique = [...new Set(imageFiles)];
  const results = new Map<string, LicenseInfo>();

  for (let i = 0; i < unique.length; i += 20) {
    const batch = unique.slice(i, i + 20);
    const titles = batch.map((name) => `File:${name}`);
    const url = new URL(COMMONS_API);
    url.searchParams.set("action", "query");
    url.searchParams.set("format", "json");
    url.searchParams.set("formatversion", "2");
    url.searchParams.set("titles", titles.join("|"));
    url.searchParams.set("prop", "imageinfo");
    url.searchParams.set("iiprop", "url|extmetadata|mime|size");
    url.searchParams.set("iiurlwidth", "330");

    const data = await fetchJsonWithRetry<CommonsImageInfoResponse>(url);
    const normalized = new Map<string, string>();
    for (const entry of data.query?.normalized ?? []) {
      normalized.set(entry.from, entry.to);
    }
    const pagesByTitle = new Map<
      string,
      NonNullable<CommonsImageInfoResponse["query"]>["pages"] extends Array<infer T> ? T : never
    >();
    for (const page of data.query?.pages ?? []) {
      pagesByTitle.set(page.title, page);
    }

    for (const name of batch) {
      const requested = `File:${name}`;
      const resolved = normalized.get(requested) ?? requested;
      const page = pagesByTitle.get(resolved);
      const info = page?.imageinfo?.[0];
      if (!page || page.missing || !info) {
        results.set(name, {
          commonsFound: false,
          freeLicense: false,
          licenseShortName: null,
          licenseUrl: null,
          artist: null,
          descriptionUrl: null,
          thumbUrl: null,
          originalUrl: null,
          mime: null,
          width: null,
          height: null,
        });
        continue;
      }

      const meta = info.extmetadata ?? {};
      const licenseShortName = stripHtml(meta.LicenseShortName?.value);
      const licenseUrl = meta.LicenseUrl?.value?.trim() || null;
      const artist = stripHtml(meta.Artist?.value);
      const freeLicense = Boolean(
        licenseShortName &&
          FREE_LICENSE_PATTERN.test(licenseShortName) &&
          !/non-commercial|no-derivatives|fair use/iu.test(licenseShortName),
      );

      results.set(name, {
        commonsFound: true,
        freeLicense,
        licenseShortName,
        licenseUrl,
        artist,
        descriptionUrl: info.descriptionurl ?? null,
        thumbUrl: info.thumburl ?? null,
        originalUrl: info.url ?? null,
        mime: info.mime ?? null,
        width: info.width ?? null,
        height: info.height ?? null,
      });
    }

    if (i + 20 < unique.length) await Bun.sleep(150);
  }

  return results;
}

function hasCoreTitleOverlap(itemKey: string, pageTitle: string): boolean {
  const normalizedTitle = pageTitle.toLocaleLowerCase("tr-TR");
  const titleWords = normalizedTitle.match(/\p{L}+/gu) ?? [];
  const coreWords = (itemKey.match(/\p{L}+/gu) ?? []).filter(
    (word) => word.length >= 3 && !GENERIC_DISH_WORDS.has(word),
  );
  const candidates = coreWords.length > 0 ? coreWords : (itemKey.match(/\p{L}+/gu) ?? []);
  return candidates.some((word) => {
    const stem = word.slice(0, Math.min(4, word.length));
    return titleWords.some((tw) => tw.startsWith(stem));
  });
}

function validateCandidatePage(
  page: WikiPageResult | undefined,
  itemKey: string,
  requireTitleOverlap: boolean,
): { ok: true } | { ok: false; kind: "missing" | "no-image" | "rejected"; reason: string } {
  if (!page || page.missing) {
    return { ok: false, kind: "missing", reason: "Sayfa bulunamadı" };
  }
  if (page.pageprops && "disambiguation" in page.pageprops) {
    return { ok: false, kind: "rejected", reason: "Anlam ayrımı sayfası" };
  }
  if (!page.thumbnail?.source || !page.pageimage) {
    return { ok: false, kind: "no-image", reason: "Sayfada görsel yok" };
  }
  if (NON_PHOTO_FILE_PATTERN.test(page.pageimage)) {
    return { ok: false, kind: "rejected", reason: `Desteklenmeyen görsel türü (${page.pageimage})` };
  }
  if (NON_FOOD_IMAGE_NAME_PATTERN.test(page.pageimage)) {
    return { ok: false, kind: "rejected", reason: `Simge/harita dosyası (${page.pageimage})` };
  }

  const normalizedTitle = page.title.toLocaleLowerCase("tr-TR");
  if (OVERLY_GENERIC_TITLES.has(normalizedTitle) && !OVERLY_GENERIC_TITLES.has(itemKey)) {
    return { ok: false, kind: "rejected", reason: `Aşırı genel madde (${page.title})` };
  }
  if (LIST_OR_REGIONAL_TITLE_PATTERN.test(normalizedTitle)) {
    return { ok: false, kind: "rejected", reason: `Liste/bölge maddesi (${page.title})` };
  }
  if (requireTitleOverlap && !hasCoreTitleOverlap(itemKey, page.title)) {
    return { ok: false, kind: "rejected", reason: `Başlık yemek adıyla uyuşmuyor (${page.title})` };
  }

  const contextText = `${page.title} ${page.extract ?? ""}`;
  if (NON_FOOD_ARTICLE_PATTERN.test(contextText) && !CULINARY_CONTEXT_PATTERN.test(contextText)) {
    return { ok: false, kind: "rejected", reason: `Yemek dışı madde (${page.title})` };
  }
  if (!CULINARY_CONTEXT_PATTERN.test(contextText)) {
    return { ok: false, kind: "rejected", reason: `Mutfak bağlamı bulunamadı (${page.title})` };
  }

  return { ok: true };
}

function buildCanonicalItems(freq: FrequencyFile, minCount: number): {
  allCanonicalCount: number;
  items: CanonicalItem[];
} {
  const groups = new Map<string, {
    key: string;
    count: number;
    supplemental: boolean;
    rawNames: Set<string>;
    sourceNames: Set<string>;
  }>();

  for (const item of freq.items) {
    const key = normalizeMealLookupKey(item.name);
    const existing = groups.get(key) ?? {
      key,
      count: 0,
      supplemental: false,
      rawNames: new Set<string>(),
      sourceNames: new Set<string>(),
    };
    existing.count += item.count;
    existing.rawNames.add(item.name);
    for (const s of item.sourceNames) existing.sourceNames.add(s);
    groups.set(key, existing);
  }

  for (const name of SUPPLEMENTAL_DISHES) {
    const key = normalizeMealLookupKey(name);
    if (!key) continue;
    const existing = groups.get(key);
    if (existing) {
      existing.rawNames.add(name);
    } else {
      groups.set(key, {
        key,
        count: 0,
        supplemental: true,
        rawNames: new Set([name]),
        sourceNames: new Set(),
      });
    }
  }

  const allCanonical = [...groups.values()]
    .map((group): CanonicalItem => {
      const plan = planWikipediaLookup(group.key);
      return {
        key: group.key,
        slug: plan.slug,
        displayName: plan.displayName,
        count: group.count,
        supplemental: group.supplemental,
        rawNames: [...group.rawNames],
        sourceNames: [...group.sourceNames],
        foodIds: [...identifyFood(group.key)],
        commonsFiles: plan.commonsFiles,
        exactTitles: plan.exactTitles,
        enTitles: plan.enTitles,
        searchQueries: plan.searchQueries,
        skipReason: plan.skipReason,
      };
    })
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key, "tr"));

  return {
    allCanonicalCount: allCanonical.length,
    items: allCanonical.filter((item) => item.count >= minCount || item.supplemental),
  };
}

function toWikiUrl(title: string, origin = "https://tr.wikipedia.org"): string {
  return `${origin}/wiki/${encodeURIComponent(title.replace(/ /gu, "_"))}`;
}

function createEmptyEntry(item: CanonicalItem, status: MatchStatus, rejectionReason: string | null): CatalogEntry {
  return {
    key: item.key,
    slug: item.slug,
    displayName: item.displayName,
    count: item.count,
    rawNames: item.rawNames,
    sourceNames: item.sourceNames,
    foodIds: item.foodIds,
    status,
    matchStage: null,
    matchedQuery: null,
    wikiTitle: null,
    wikiUrl: null,
    extract: null,
    imageFile: null,
    thumbUrl: null,
    freeLicense: false,
    licenseShortName: null,
    licenseUrl: null,
    artist: null,
    attributionUrl: null,
    mime: null,
    width: null,
    height: null,
    rejectionReason,
  };
}

async function runProbe(minCount: number) {
  const freq: FrequencyFile = JSON.parse(await readFile(FREQUENCIES_PATH, "utf8"));
  const { allCanonicalCount, items } = buildCanonicalItems(freq, minCount);

  const entries = new Map<string, CatalogEntry>();
  const searchable = items.filter((item) => !item.skipReason);

  for (const item of items) {
    if (item.skipReason === "generic") {
      entries.set(item.key, createEmptyEntry(item, "skipped-generic", "Genel menü öğesi"));
    }
  }

  // Stage 0: Curated Wikimedia Commons filenames (cooked dish upgrades + tr.wiki gaps).
  const stage0Files = searchable.flatMap((item) => item.commonsFiles);
  console.log(`Aşama 0: ${new Set(stage0Files).size} doğrudan Commons dosyası sorgulanıyor...`);
  const stage0Licenses = await fetchCommonsLicenses(stage0Files);

  const remainingAfterStage0: CanonicalItem[] = [];
  for (const item of searchable) {
    let resolvedFile: { file: string; info: LicenseInfo } | null = null;
    for (const file of item.commonsFiles) {
      const info = stage0Licenses.get(file);
      if (info && info.commonsFound && info.freeLicense && info.thumbUrl) {
        resolvedFile = { file, info };
        break;
      }
    }
    if (resolvedFile) {
      entries.set(item.key, {
        ...createEmptyEntry(item, "matched", null),
        matchStage: "commons",
        matchedQuery: resolvedFile.file,
        wikiTitle: item.displayName,
        wikiUrl: resolvedFile.info.descriptionUrl,
        imageFile: resolvedFile.file,
        thumbUrl: resolvedFile.info.thumbUrl,
        freeLicense: true,
        licenseShortName: resolvedFile.info.licenseShortName,
        licenseUrl: resolvedFile.info.licenseUrl,
        artist: resolvedFile.info.artist,
        attributionUrl: resolvedFile.info.descriptionUrl,
        mime: resolvedFile.info.mime,
        width: resolvedFile.info.width,
        height: resolvedFile.info.height,
      });
    } else {
      remainingAfterStage0.push(item);
    }
  }

  // Stage 1: Exact / curated Turkish Wikipedia titles.
  const phase1Titles = remainingAfterStage0.flatMap((item) => item.exactTitles);
  console.log(`Aşama 1: ${remainingAfterStage0.length} yemek için ${new Set(phase1Titles).size} tr.wikipedia başlığı sorgulanıyor...`);
  const phase1Pages = await fetchWikiPages(phase1Titles, TR_WIKI_API);

  const remainingForEn: CanonicalItem[] = [];
  for (const item of remainingAfterStage0) {
    let matchedTitle: string | null = null;
    let matchedPage: WikiPageResult | null = null;
    let sawNoImage = false;
    let lastRejection: string | null = null;

    for (const candidate of item.exactTitles) {
      const page = phase1Pages.get(candidate);
      const check = validateCandidatePage(page, item.key, false);
      if (check.ok && page) {
        matchedTitle = candidate;
        matchedPage = page;
        break;
      }
      if (check.kind === "no-image") sawNoImage = true;
      if (check.kind === "rejected") lastRejection = check.reason;
    }

    if (matchedPage && matchedTitle) {
      entries.set(item.key, {
        ...createEmptyEntry(item, "matched", null),
        matchStage: "exact",
        matchedQuery: matchedTitle,
        wikiTitle: matchedPage.title,
        wikiUrl: toWikiUrl(matchedPage.title, "https://tr.wikipedia.org"),
        extract: matchedPage.extract ?? null,
        imageFile: matchedPage.pageimage ?? null,
        thumbUrl: matchedPage.thumbnail?.source ?? null,
        width: matchedPage.thumbnail?.width ?? null,
        height: matchedPage.thumbnail?.height ?? null,
      });
    } else {
      remainingForEn.push(item);
      entries.set(
        item.key,
        createEmptyEntry(
          item,
          lastRejection ? "rejected-irrelevant" : sawNoImage ? "no-image" : "not-found",
          lastRejection ?? (sawNoImage ? "Sayfada görsel yok" : null),
        ),
      );
    }
  }

  // Stage 2: Curated English Wikipedia titles for items absent from tr.wikipedia.
  const enItems = remainingForEn.filter((item) => item.enTitles.length > 0);
  const enTitles = enItems.flatMap((item) => item.enTitles);
  const unresolvedForSearch: CanonicalItem[] = remainingForEn.filter((item) => item.enTitles.length === 0 && item.count >= 2);
  if (enTitles.length > 0) {
    console.log(`Aşama 2: ${enItems.length} yemek için ${new Set(enTitles).size} en.wikipedia başlığı sorgulanıyor...`);
    const enPages = await fetchWikiPages(enTitles, EN_WIKI_API);
    for (const item of enItems) {
      let matchedTitle: string | null = null;
      let matchedPage: WikiPageResult | null = null;
      for (const candidate of item.enTitles) {
        const page = enPages.get(candidate);
        const check = validateCandidatePage(page, item.key, false);
        if (check.ok && page) {
          matchedTitle = candidate;
          matchedPage = page;
          break;
        }
      }
      if (matchedPage && matchedTitle) {
        entries.set(item.key, {
          ...createEmptyEntry(item, "matched", null),
          matchStage: "en-wiki",
          matchedQuery: matchedTitle,
          wikiTitle: matchedPage.title,
          wikiUrl: toWikiUrl(matchedPage.title, "https://en.wikipedia.org"),
          extract: matchedPage.extract ?? null,
          imageFile: matchedPage.pageimage ?? null,
          thumbUrl: matchedPage.thumbnail?.source ?? null,
          width: matchedPage.thumbnail?.width ?? null,
          height: matchedPage.thumbnail?.height ?? null,
        });
      } else if (item.count >= 2) {
        unresolvedForSearch.push(item);
      }
    }
  }

  // Stage 3: Strict Turkish Wikipedia search for remaining items with count >= 2.
  if (unresolvedForSearch.length > 0) {
    console.log(`Aşama 3: ${unresolvedForSearch.length} eşleşmeyen öğe (count >= 2) için Türkçe Wikipedia araması yapılıyor...`);
    const searchCandidates = new Map<string, Array<{ query: string; titles: string[] }>>();
    for (const item of unresolvedForSearch) {
      const hits: Array<{ query: string; titles: string[] }> = [];
      for (const query of item.searchQueries.slice(0, 2)) {
        const titles = await searchWikiTitles(query);
        if (titles.length > 0) hits.push({ query, titles });
        await Bun.sleep(100);
        if (titles.length > 0) break;
      }
      searchCandidates.set(item.key, hits);
    }

    const searchTitles = [...searchCandidates.values()].flatMap((hits) => hits.flatMap((h) => h.titles));
    const searchPages = await fetchWikiPages(searchTitles, TR_WIKI_API);

    for (const item of unresolvedForSearch) {
      const hits = searchCandidates.get(item.key) ?? [];
      let matched: { query: string; page: WikiPageResult } | null = null;
      let sawNoImage = false;
      let lastRejection: string | null = null;

      for (const hit of hits) {
        for (const title of hit.titles) {
          const page = searchPages.get(title);
          const check = validateCandidatePage(page, item.key, true);
          if (check.ok && page) {
            matched = { query: hit.query, page };
            break;
          }
          if (check.kind === "no-image") sawNoImage = true;
          if (check.kind === "rejected") lastRejection = check.reason;
        }
        if (matched) break;
      }

      if (matched) {
        entries.set(item.key, {
          ...createEmptyEntry(item, "matched", null),
          matchStage: "search",
          matchedQuery: matched.query,
          wikiTitle: matched.page.title,
          wikiUrl: toWikiUrl(matched.page.title, "https://tr.wikipedia.org"),
          extract: matched.page.extract ?? null,
          imageFile: matched.page.pageimage ?? null,
          thumbUrl: matched.page.thumbnail?.source ?? null,
          width: matched.page.thumbnail?.width ?? null,
          height: matched.page.thumbnail?.height ?? null,
        });
      } else {
        const existing = entries.get(item.key)!;
        if (lastRejection) {
          existing.status = "rejected-irrelevant";
          existing.rejectionReason = lastRejection;
        } else if (sawNoImage && existing.status === "not-found") {
          existing.status = "no-image";
          existing.rejectionReason = "Aramada görselli madde bulunamadı";
        }
      }
    }
  }

  // Stage 4: Wikimedia Commons license & canonical thumbnail check for Stages 1-3 matches.
  const filesNeedingLicense = [...entries.values()]
    .filter((entry) => entry.status === "matched" && entry.matchStage !== "commons" && entry.imageFile)
    .map((entry) => entry.imageFile!);
  console.log(`Aşama 4: ${new Set(filesNeedingLicense).size} Wikimedia Commons görsel lisansı sorgulanıyor...`);
  const licenses = await fetchCommonsLicenses(filesNeedingLicense);

  for (const entry of entries.values()) {
    if (entry.status !== "matched" || entry.matchStage === "commons" || !entry.imageFile) continue;
    const info = licenses.get(entry.imageFile);
    if (!info) continue;
    entry.freeLicense = info.freeLicense;
    entry.licenseShortName = info.licenseShortName ?? (info.commonsFound ? "Bilinmeyen" : "Yerel wiki / Commons dışı");
    entry.licenseUrl = info.licenseUrl;
    entry.artist = info.artist;
    entry.attributionUrl = info.descriptionUrl ?? entry.wikiUrl;
    if (info.thumbUrl) entry.thumbUrl = info.thumbUrl;
    entry.mime = info.mime;
    if (info.width) entry.width = info.width;
    if (info.height) entry.height = info.height;
  }

  const orderedEntries = [...entries.values()].sort(
    (a, b) => b.count - a.count || a.key.localeCompare(b.key, "tr"),
  );

  const stageBreakdown: Record<string, number> = {};
  const licenseBreakdown: Record<string, number> = {};
  for (const entry of orderedEntries) {
    if (entry.status !== "matched") continue;
    const stageKey = entry.matchStage ?? "unknown";
    stageBreakdown[stageKey] = (stageBreakdown[stageKey] ?? 0) + 1;
    const licKey = entry.licenseShortName ?? "Bilinmeyen";
    licenseBreakdown[licKey] = (licenseBreakdown[licKey] ?? 0) + 1;
  }

  const skippedGeneric = orderedEntries.filter((e) => e.status === "skipped-generic");
  const matched = orderedEntries.filter((e) => e.status === "matched");
  const freeMatched = matched.filter((e) => e.freeLicense);
  const allOccurrences = orderedEntries.reduce((sum, e) => sum + e.count, 0);
  const culinaryOccurrences = orderedEntries
    .filter((e) => e.status !== "skipped-generic")
    .reduce((sum, e) => sum + e.count, 0);
  const matchedAllOccurrences = matched.reduce((sum, e) => sum + e.count, 0);
  const freeMatchedAllOccurrences = freeMatched.reduce((sum, e) => sum + e.count, 0);
  const pct = (part: number, total: number) => total === 0 ? 0 : Number(((part / total) * 100).toFixed(1));

  const catalog: WikiCatalogFile = {
    generatedAt: new Date().toISOString(),
    archiveRange: {
      from: freq.from,
      to: freq.to,
      menuDays: freq.menuDays,
      menuRecords: freq.menuRecords,
    },
    minCount,
    summary: {
      rawItems: freq.items.length,
      canonicalItems: allCanonicalCount,
      skippedGeneric: skippedGeneric.length,
      searchableItems: orderedEntries.length - skippedGeneric.length,
      matched: matched.length,
      freeLicenseMatched: freeMatched.length,
      nonFreeOrLocalImage: matched.length - freeMatched.length,
      noImage: orderedEntries.filter((e) => e.status === "no-image").length,
      rejectedIrrelevant: orderedEntries.filter((e) => e.status === "rejected-irrelevant").length,
      notFound: orderedEntries.filter((e) => e.status === "not-found").length,
      allOccurrences,
      culinaryOccurrences,
      matchedAllOccurrences,
      freeMatchedAllOccurrences,
      matchedCulinaryOccurrences: matchedAllOccurrences,
      freeMatchedCulinaryOccurrences: freeMatchedAllOccurrences,
      matchedAllPct: pct(matchedAllOccurrences, allOccurrences),
      freeMatchedAllPct: pct(freeMatchedAllOccurrences, allOccurrences),
      matchedCulinaryPct: pct(matchedAllOccurrences, culinaryOccurrences),
      freeMatchedCulinaryPct: pct(freeMatchedAllOccurrences, culinaryOccurrences),
      stageBreakdown,
      licenseBreakdown,
    },
    items: orderedEntries,
  };

  await writeFile(CATALOG_PATH, `${JSON.stringify(catalog, null, 2)}\n`, "utf8");

  console.log("\n=== WIKIPEDIA / COMMONS PROBE ÖZETİ ===");
  console.log(JSON.stringify(catalog.summary, null, 2));

  const unmatched = orderedEntries.filter(
    (e) => e.status !== "matched" && e.status !== "skipped-generic",
  );
  console.log(`\n=== EŞLEŞMEYEN KALANLAR (${unmatched.length}) ===`);
  for (const item of unmatched) {
    console.log(
      `${String(item.count).padStart(3)} | ${item.displayName} (${item.status}${item.rejectionReason ? `: ${item.rejectionReason}` : ""})`,
    );
  }
}

function extensionFromMimeOrUrl(mime: string | null, url: string): string {
  if (mime === "image/jpeg") return ".jpg";
  if (mime === "image/png") return ".png";
  if (mime === "image/webp") return ".webp";
  if (mime === "image/gif") return ".gif";
  const parsedExt = extname(new URL(url).pathname).toLowerCase();
  if ([".jpg", ".jpeg", ".png", ".webp", ".gif"].includes(parsedExt)) {
    return parsedExt === ".jpeg" ? ".jpg" : parsedExt;
  }
  return ".jpg";
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

async function downloadWithRetry(url: string): Promise<Uint8Array> {
  let delayMs = 600;
  for (let attempt = 0; attempt < 5; attempt++) {
    const response = await fetch(url, {
      headers: { "User-Agent": USER_AGENT },
      signal: AbortSignal.timeout(20_000),
    });
    if (response.status === 429 || response.status >= 500) {
      if (attempt === 4) throw new Error(`İndirme hatası HTTP ${response.status}: ${url}`);
      await Bun.sleep(retryAfterDelayMs(response, delayMs));
      delayMs *= 2;
      continue;
    }
    if (!response.ok) throw new Error(`İndirme hatası HTTP ${response.status}: ${url}`);
    return new Uint8Array(await response.arrayBuffer());
  }
  throw new Error(`İndirme başarısız: ${url}`);
}

async function readExistingManifest(): Promise<DownloadManifest | null> {
  const path = resolve(WORK_DIR, "manifest.json");
  try {
    return JSON.parse(await readFile(path, "utf8")) as DownloadManifest;
  } catch {
    return null;
  }
}

async function nonEmptyFileExists(filePath: string): Promise<boolean> {
  try {
    const fileStat = await stat(filePath);
    return fileStat.size > 0;
  } catch {
    return false;
  }
}

async function readPublishedCatalogByImageFile(): Promise<Map<string, {
  assetId: string;
  asset: PublishedAssetRecord;
  diskPath: string;
}>> {
  const map = new Map<string, { assetId: string; asset: PublishedAssetRecord; diskPath: string }>();
  try {
    const raw = JSON.parse(await readFile(IMAGE_CATALOG_PATH, "utf8")) as PublishedImageCatalog;
    for (const [assetId, asset] of Object.entries(raw.assets ?? {})) {
      const diskPath = resolve(PUBLIC_MEALS_DIR, asset.file);
      if (await nonEmptyFileExists(diskPath)) {
        map.set(asset.imageFile, { assetId, asset, diskPath });
      }
    }
  } catch {
    // First publish run or missing catalog.
  }
  return map;
}

async function runDownload(limit: number | null) {
  const catalog: WikiCatalogFile = JSON.parse(await readFile(CATALOG_PATH, "utf8"));
  const allEligible = catalog.items.filter(
    (item) => item.status === "matched" && item.freeLicense && item.thumbUrl && item.imageFile,
  );
  const targets = limit === null ? allEligible : allEligible.slice(0, limit);

  await mkdir(WORK_DIR, { recursive: true });
  const prevManifest = await readExistingManifest();
  const prevBySlug = new Map((prevManifest?.items ?? []).map((entry) => [entry.slug, entry]));
  const publishedByImageFile = await readPublishedCatalogByImageFile();

  const downloadedByImage = new Map<string, string>();
  const manifestEntries: DownloadManifestEntry[] = [];

  let newlyDownloaded = 0;
  let reusedFromDisk = 0;
  let reusedFromPublished = 0;
  let sharedCopies = 0;
  let replacedStale = 0;

  for (const item of targets) {
    const existingPublished = publishedByImageFile.get(item.imageFile!);
    if (existingPublished) {
      reusedFromPublished++;
      manifestEntries.push({
        slug: item.slug,
        file: existingPublished.asset.file,
        isNewDownload: false,
        publishedWebp: existingPublished.diskPath,
        bytes: existingPublished.asset.bytes,
        sha256: "",
        displayName: item.displayName,
        count: item.count,
        wikiTitle: item.wikiTitle!,
        wikiUrl: item.wikiUrl ?? item.attributionUrl ?? "",
        imageFile: item.imageFile!,
        licenseShortName: item.licenseShortName ?? "Bilinmeyen",
        licenseUrl: item.licenseUrl,
        artist: item.artist,
        attributionUrl: item.attributionUrl,
      });
      continue;
    }

    const ext = extensionFromMimeOrUrl(item.mime, item.thumbUrl!);
    const fileName = `${item.slug}${ext}`;
    const filePath = resolve(WORK_DIR, fileName);

    const prevEntry = prevBySlug.get(item.slug);
    const samePreviousAsset =
      prevEntry &&
      prevEntry.imageFile === item.imageFile &&
      prevEntry.file === fileName &&
      (await nonEmptyFileExists(filePath));

    let isNewDownload = true;
    if (samePreviousAsset) {
      reusedFromDisk++;
      isNewDownload = prevEntry.isNewDownload ?? false;
      if (!downloadedByImage.has(item.imageFile!)) {
        downloadedByImage.set(item.imageFile!, filePath);
      }
    } else {
      if (prevEntry && prevEntry.file !== fileName) {
        await unlink(resolve(WORK_DIR, prevEntry.file)).catch(() => {});
      }
      if (prevEntry) replacedStale++;

      if (downloadedByImage.has(item.imageFile!)) {
        await copyFile(downloadedByImage.get(item.imageFile!)!, filePath);
        sharedCopies++;
      } else {
        const bytes = await downloadWithRetry(item.thumbUrl!);
        await writeFile(filePath, bytes);
        downloadedByImage.set(item.imageFile!, filePath);
        newlyDownloaded++;
        await Bun.sleep(300);
      }
    }

    const fileBytes = await readFile(filePath);
    const sha256 = createHash("sha256").update(fileBytes).digest("hex").slice(0, 16);
    manifestEntries.push({
      slug: item.slug,
      file: fileName,
      isNewDownload,
      bytes: fileBytes.byteLength,
      sha256,
      displayName: item.displayName,
      count: item.count,
      wikiTitle: item.wikiTitle!,
      wikiUrl: item.wikiUrl ?? item.attributionUrl ?? "",
      imageFile: item.imageFile!,
      licenseShortName: item.licenseShortName ?? "Bilinmeyen",
      licenseUrl: item.licenseUrl,
      artist: item.artist,
      attributionUrl: item.attributionUrl,
    });
  }

  const uniqueFilesBytes = [...new Set(manifestEntries.map((m) => m.file))].reduce((sum, file) => {
    const entry = manifestEntries.find((m) => m.file === file)!;
    return sum + entry.bytes;
  }, 0);
  const coveredOccurrences = manifestEntries.reduce((sum, m) => sum + m.count, 0);
  const licenseCounts: Record<string, number> = {};
  for (const m of manifestEntries) {
    licenseCounts[m.licenseShortName] = (licenseCounts[m.licenseShortName] ?? 0) + 1;
  }

  const manifest: DownloadManifest = {
    generatedAt: new Date().toISOString(),
    limit,
    count: manifestEntries.length,
    totalBytes: uniqueFilesBytes,
    coveredOccurrences,
    culinaryCoveragePct: Number(((coveredOccurrences / catalog.summary.culinaryOccurrences) * 100).toFixed(1)),
    allCoveragePct: Number(((coveredOccurrences / catalog.summary.allOccurrences) * 100).toFixed(1)),
    licenseCounts,
    items: manifestEntries,
  };

  await writeFile(resolve(WORK_DIR, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  const cardsHtml = manifestEntries
    .map((m) => `
      <article class="card">
        <img src="./${escapeHtml(m.file)}" alt="${escapeHtml(m.displayName)}" loading="lazy" />
        <div class="meta">
          <div class="top">
            <strong>${escapeHtml(m.displayName)}</strong>
            <span class="badge">${m.count} gün</span>
          </div>
          <div class="sub">${escapeHtml(m.wikiTitle)} · ${(m.bytes / 1024).toFixed(1)} KB</div>
          <div class="lic">${escapeHtml(m.licenseShortName)}${m.artist ? ` — ${escapeHtml(m.artist)}` : ""}</div>
        </div>
      </article>`)
    .join("\n");

  const html = `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <title>Pofis — Wikipedia Yemek Görseli Önizleme (${manifestEntries.length})</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 24px; background: #141417; color: #f4f4f6; }
    header { margin-bottom: 20px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 14px; }
    .card { background: #1d1e24; border: 1px solid #2d2f3a; border-radius: 10px; overflow: hidden; display: flex; flex-direction: column; }
    .card img { width: 100%; height: 150px; object-fit: cover; background: #262833; }
    .meta { padding: 10px 12px; display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
    .top { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; font-size: 14px; }
    .badge { background: #2d2f3a; border-radius: 999px; padding: 2px 7px; font-size: 11px; white-space: nowrap; }
    .sub { color: #b6b8c4; }
    .lic { color: #8c90a0; font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  </style>
</head>
<body>
  <header>
    <h1>Pofis — Wikipedia Yemek Görseli Denemesi</h1>
    <p>${manifestEntries.length} yemek · ${(uniqueFilesBytes / 1024).toFixed(1)} KB · Menü kapsamı: %${manifest.culinaryCoveragePct} (genel öğeler hariç) / %${manifest.allCoveragePct} (tümü)</p>
  </header>
  <section class="grid">${cardsHtml}
  </section>
</body>
</html>
`;
  await writeFile(resolve(WORK_DIR, "index.html"), html, "utf8");

  console.log(JSON.stringify({
    count: manifestEntries.length,
    uniqueImages: downloadedByImage.size,
    newlyDownloaded,
    reusedFromDisk,
    reusedFromPublished,
    replacedStale,
    sharedCopies,
    totalKB: Number((uniqueFilesBytes / 1024).toFixed(1)),
    totalMB: Number((uniqueFilesBytes / (1024 * 1024)).toFixed(2)),
    culinaryCoveragePct: manifest.culinaryCoveragePct,
    allCoveragePct: manifest.allCoveragePct,
    licenseCounts,
    previewHtml: resolve(WORK_DIR, "index.html"),
  }, null, 2));
}

async function runSheets(onlySlugs: string[] | null, newOnly = false) {
  const manifest = await readExistingManifest();
  if (!manifest) throw new Error("Önce `bun scripts/meal-images.ts download --all` çalıştırın.");

  const filtered = onlySlugs
    ? manifest.items.filter((item) => onlySlugs.includes(item.slug))
    : newOnly
      ? manifest.items.filter((item) => item.isNewDownload && !item.publishedWebp)
      : manifest.items;

  const grouped = new Map<string, {
    imageFile: string;
    sampleFile: string;
    dishes: string[];
    totalCount: number;
  }>();

  for (const item of filtered) {
    const sampleFile = item.publishedWebp ?? resolve(WORK_DIR, item.file);
    const existing = grouped.get(item.imageFile);
    if (existing) {
      if (!existing.dishes.includes(item.displayName)) {
        existing.dishes.push(item.displayName);
      }
      existing.totalCount += item.count;
    } else {
      grouped.set(item.imageFile, {
        imageFile: item.imageFile,
        sampleFile,
        dishes: [item.displayName],
        totalCount: item.count,
      });
    }
  }

  const tiles = [...grouped.values()];
  if (tiles.length === 0) {
    console.log("İletişim tablosu için görsel bulunamadı.");
    return;
  }

  await mkdir(SHEETS_DIR, { recursive: true });
  if (!onlySlugs) {
    for (const file of await readdir(SHEETS_DIR)) {
      if (/^sheet-\d+\.png$/u.test(file)) {
        await unlink(resolve(SHEETS_DIR, file));
      }
    }
  }

  const payload = {
    sheetsDir: SHEETS_DIR,
    singleFileName: onlySlugs ? "replaced.png" : null,
    tiles,
  };
  const payloadPath = resolve(SHEETS_DIR, "sheets-input.json");
  await writeFile(payloadPath, JSON.stringify(payload), "utf8");

  const pythonScript = `
import json, math, os
from PIL import Image, ImageDraw, ImageFont, ImageOps

with open(r"${payloadPath.replace(/\\/g, "\\\\")}", "r", encoding="utf-8") as f:
    cfg = json.load(f)

tiles = cfg["tiles"]
cols = 4
rows = 5
per_sheet = cols * rows
cell_w, cell_h = 310, 285
img_w, img_h = 290, 200
pad = 16

def load_font(size):
    for candidate in [
        "C:/Windows/Fonts/arial.ttf",
        "C:/Windows/Fonts/segoeui.ttf",
        "C:/Windows/Fonts/DejaVuSans.ttf",
    ]:
        if os.path.exists(candidate):
            return ImageFont.truetype(candidate, size)
    return ImageFont.load_default()

font_title = load_font(15)
font_sub = load_font(12)

def truncate(draw, text, font, max_w):
    if draw.textlength(text, font=font) <= max_w:
        return text
    while len(text) > 3 and draw.textlength(text + "...", font=font) > max_w:
        text = text[:-1]
    return text + "..."

written = []
num_sheets = 1 if cfg["singleFileName"] else math.ceil(len(tiles) / per_sheet)
for s in range(num_sheets):
    chunk = tiles if cfg["singleFileName"] else tiles[s * per_sheet : (s + 1) * per_sheet]
    sheet_rows = math.ceil(len(chunk) / cols)
    canvas_w = pad + cols * (cell_w + pad)
    canvas_h = pad + sheet_rows * (cell_h + pad)
    sheet = Image.new("RGB", (canvas_w, canvas_h), (24, 25, 31))
    draw = ImageDraw.Draw(sheet)

    for idx, tile in enumerate(chunk):
        global_num = (0 if cfg["singleFileName"] else s * per_sheet) + idx + 1
        r, c = divmod(idx, cols)
        x = pad + c * (cell_w + pad)
        y = pad + r * (cell_h + pad)
        draw.rounded_rectangle([x, y, x + cell_w, y + cell_h], radius=10, fill=(36, 38, 46), outline=(58, 60, 74))

        try:
            with Image.open(tile["sampleFile"]) as im:
                im = ImageOps.exif_transpose(im).convert("RGB")
                fitted = ImageOps.fit(im, (img_w, img_h), method=Image.Resampling.LANCZOS)
                sheet.paste(fitted, (x + 10, y + 10))
        except Exception as exc:
            draw.rectangle([x + 10, y + 10, x + 10 + img_w, y + 10 + img_h], fill=(90, 30, 30))
            draw.text((x + 16, y + 20), f"ERR: {exc}", fill=(255, 200, 200), font=font_sub)

        primary = f"#{global_num:02d} {tile['dishes'][0]} ({tile['totalCount']}g)"
        draw.text((x + 10, y + img_h + 18), truncate(draw, primary, font_title, img_w), fill=(244, 244, 248), font=font_title)

        others = ", ".join(tile["dishes"][1:3])
        if len(tile["dishes"]) > 3:
            others += f" (+{len(tile['dishes']) - 3})"
        if others:
            draw.text((x + 10, y + img_h + 40), truncate(draw, others, font_sub, img_w), fill=(180, 185, 200), font=font_sub)

        draw.text((x + 10, y + img_h + 58), truncate(draw, tile["imageFile"], font_sub, img_w), fill=(135, 142, 160), font=font_sub)

    name = cfg["singleFileName"] or f"sheet-{s + 1:02d}.png"
    out_path = os.path.join(cfg["sheetsDir"], name)
    sheet.save(out_path)
    written.append({"file": out_path, "tiles": len(chunk)})

print(json.dumps({"totalTiles": len(tiles), "sheets": written}, indent=2))
`;

  const proc = Bun.spawnSync(["python", "-c", pythonScript], { stdout: "pipe", stderr: "pipe" });
  if (proc.exitCode !== 0) {
    throw new Error(`İletişim tablosu hatası: ${proc.stderr.toString()}`);
  }
  await unlink(payloadPath).catch(() => {});
  console.log(proc.stdout.toString());
}

async function runPublish() {
  const catalog: WikiCatalogFile = JSON.parse(await readFile(CATALOG_PATH, "utf8"));
  const manifest = await readExistingManifest();
  if (!manifest) throw new Error("Önce `bun scripts/meal-images.ts download --all` çalıştırın.");

  const manifestBySlug = new Map(manifest.items.map((item) => [item.slug, item]));
  const existingPublished = await readPublishedCatalogByImageFile();
  const matched = catalog.items.filter(
    (item) => item.status === "matched" && item.freeLicense && item.imageFile,
  );

  // Group matched dishes by unique Commons imageFile, naming each WebP after the most frequent dish.
  const groups = new Map<string, CatalogEntry[]>();
  for (const item of matched) {
    const arr = groups.get(item.imageFile!) ?? [];
    arr.push(item);
    groups.set(item.imageFile!, arr);
  }

  await mkdir(PUBLIC_MEALS_DIR, { recursive: true });

  const usedAssetIds = new Set<string>();
  const assets: Record<string, PublishedAssetRecord> = {};
  const dishes: Record<string, string> = {};
  const creditsRows: Array<{
    file: string;
    dishes: string[];
    wikiTitle: string;
    artist: string;
    license: string;
    sourceUrl: string;
  }> = [];

  for (const [imageFile, group] of groups) {
    group.sort((a, b) => b.count - a.count || a.key.localeCompare(b.key, "tr"));
    const primary = group[0];
    const sourceEntry = group.map((g) => manifestBySlug.get(g.slug)).find(Boolean);
    const prevAsset = existingPublished.get(imageFile);

    let assetId: string;
    let webpName: string;
    let destStatBytes: number;

    if (prevAsset && (!sourceEntry || sourceEntry.publishedWebp || !(await nonEmptyFileExists(resolve(WORK_DIR, sourceEntry.file))))) {
      assetId = prevAsset.assetId;
      let suffix = 2;
      while (usedAssetIds.has(assetId)) {
        assetId = `${prevAsset.assetId}-${suffix++}`;
      }
      usedAssetIds.add(assetId);
      webpName = prevAsset.asset.file;
      destStatBytes = prevAsset.asset.bytes;
    } else {
      if (!sourceEntry) {
        throw new Error(`Yerel indirilen dosya bulunamadı: ${primary.displayName} (${imageFile})`);
      }
      const sourcePath = resolve(WORK_DIR, sourceEntry.file);

      assetId = primary.slug;
      let suffix = 2;
      while (usedAssetIds.has(assetId)) {
        assetId = `${primary.slug}-${suffix++}`;
      }
      usedAssetIds.add(assetId);

      webpName = `${assetId}.webp`;
      const destPath = resolve(PUBLIC_MEALS_DIR, webpName);
      await sharp(sourcePath)
        .rotate()
        .resize(280, 210, { fit: "cover", position: "attention" })
        .webp({ quality: 78 })
        .toFile(destPath);

      destStatBytes = (await stat(destPath)).size;
    }

    assets[assetId] = {
      file: webpName,
      src: `/meals/${webpName}`,
      bytes: destStatBytes,
      wikiTitle: primary.wikiTitle ?? primary.displayName,
      imageFile,
      license: primary.licenseShortName ?? "Bilinmeyen",
      licenseUrl: primary.licenseUrl,
      artist: primary.artist,
      attributionUrl: primary.attributionUrl ?? primary.wikiUrl,
    };

    for (const entry of group) {
      dishes[entry.key] = assetId;
    }

    creditsRows.push({
      file: webpName,
      dishes: group.map((g) => g.displayName),
      wikiTitle: primary.wikiTitle ?? primary.displayName,
      artist: primary.artist ?? "Wikimedia Commons contributor",
      license: primary.licenseShortName ?? "Free license",
      sourceUrl: primary.attributionUrl ?? primary.wikiUrl ?? "",
    });
  }

  for (const existing of await readdir(PUBLIC_MEALS_DIR)) {
    if (existing.endsWith(".webp") && !usedAssetIds.has(existing.slice(0, -5))) {
      await unlink(resolve(PUBLIC_MEALS_DIR, existing));
    }
  }

  const orderedDishes = Object.fromEntries(
    Object.entries(dishes).sort(([a], [b]) => a.localeCompare(b, "tr")),
  );

  await writeFile(
    IMAGE_CATALOG_PATH,
    `${JSON.stringify({
      generatedAt: new Date().toISOString(),
      assets,
      dishes: orderedDishes,
    }, null, 2)}\n`,
    "utf8",
  );

  const creditsLines = [
    "# Yemek görselleri lisans ve atıf listesi",
    "",
    "Bu dizindeki WebP görselleri Wikimedia Commons üzerinden alınan özgür lisanslı fotoğraflardan üretilmiştir.",
    "",
    "| Dosya | Yemekler | Yazar / Sahip | Lisans | Kaynak |",
    "| --- | --- | --- | --- | --- |",
    ...creditsRows.map((row) => {
      const dishesText = row.dishes.slice(0, 4).join(", ") + (row.dishes.length > 4 ? ` (+${row.dishes.length - 4})` : "");
      const safeArtist = row.artist.replaceAll("|", "/");
      const link = row.sourceUrl ? `[Commons](${row.sourceUrl})` : "-";
      return `| \`${row.file}\` | ${dishesText.replaceAll("|", "/")} | ${safeArtist} | ${row.license} | ${link} |`;
    }),
    "",
  ];
  await writeFile(CREDITS_PATH, creditsLines.join("\n"), "utf8");

  const totalBytes = Object.values(assets).reduce((sum, a) => sum + a.bytes, 0);
  console.log(JSON.stringify({
    uniqueAssets: Object.keys(assets).length,
    mappedDishes: Object.keys(orderedDishes).length,
    totalKB: Number((totalBytes / 1024).toFixed(1)),
    totalMB: Number((totalBytes / (1024 * 1024)).toFixed(2)),
    publicDir: PUBLIC_MEALS_DIR,
    catalogJson: IMAGE_CATALOG_PATH,
    creditsMd: CREDITS_PATH,
  }, null, 2));
}

const { command, flags, booleans } = parseArgs(process.argv.slice(2));
if (command === "probe") {
  const minCount = Number(flags.get("--min-count") ?? "1");
  if (!Number.isInteger(minCount) || minCount < 1) {
    throw new Error("--min-count pozitif bir tam sayı olmalı");
  }
  await runProbe(minCount);
} else if (command === "download") {
  const limit = booleans.has("--all")
    ? null
    : Number(flags.get("--limit") ?? "50");
  if (limit !== null && (!Number.isInteger(limit) || limit < 1)) {
    throw new Error("--limit pozitif bir tam sayı olmalı");
  }
  await runDownload(limit);
} else if (command === "sheets") {
  const onlyRaw = flags.get("--only");
  const onlySlugs = onlyRaw
    ? onlyRaw.split(",").map((s) => s.trim()).filter(Boolean)
    : null;
  await runSheets(onlySlugs, booleans.has("--new"));
} else if (command === "publish") {
  await runPublish();
} else {
  console.log("Kullanım: bun scripts/meal-images.ts probe [--min-count 1] | download [--all | --limit 50] | sheets [--only slug1,slug2 | --new] | publish");
  if (command && !booleans.has("--help")) process.exitCode = 1;
}
