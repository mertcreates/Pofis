import { findLocalMealImage, type ResolvedMealImage } from "@/lib/meals/images";
import { planWikipediaLookup } from "@/lib/meals/normalize";

export const MEAL_IMAGE_USER_AGENT = "Pofis/1.5 (meal-image-fallback; +https://pofis.app; https://github.com/mertcreates/Pofis)";
const TR_WIKI_API = "https://tr.wikipedia.org/w/api.php";
const COMMONS_API = "https://commons.wikimedia.org/w/api.php";

const HIT_TTL_MS = 24 * 60 * 60 * 1000;
const MISS_TTL_MS = 6 * 60 * 60 * 1000;
export const MEAL_IMAGE_UPSTREAM_BACKOFF_MS = [5 * 60 * 1000, 15 * 60 * 1000, 30 * 60 * 1000] as const;
const MAX_RETRY_AFTER_MS = 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 500;
const FETCH_TIMEOUT_MS = 4000;

const NON_PHOTO_FILE_PATTERN = /\.(?:svg|ogg|ogv|webm|pdf)$/iu;
const NON_FOOD_IMAGE_NAME_PATTERN =
  /(?:^|_)(?:flag_of|map|locator|commons-logo|symbol|ambox|question_book|edit-clear|wiki|coat_of_arms|diagram|chart|logo)(?:_|\.|$)/iu;
const LIST_OR_REGIONAL_TITLE_PATTERN = /(?:listesi|mutfağı|yemekleri|çorbalar)$/iu;
const OVERLY_GENERIC_TITLES = new Set(["çorba", "salata", "sos", "sebze", "yemek", "tatlı"]);
const CULINARY_CONTEXT_PATTERN =
  /yemek|mutfak|çorba|salata|tatlı|meze|kebap|köfte|pilav|makarna|börek|pide|hamur|sebze|meyve|baklagil|(?<![\p{L}\p{N}])et(?![\p{L}\p{N}])|kuzu|dana|tavuk|balık|sütlü|şerbet|zeytinyağ|turşu|kızartma|haşlama|fırın|pişir|kahvaltı|aperatif|garnitür|(?<![\p{L}\p{N}])sos(?![\p{L}\p{N}])|içecek|bitki|baharat|tarif|gıda|yiyecek|besin|pirinç|bulgur|fasulye|nohut|mercimek|patlıcan|kabak|ıspanak|brokoli|enginar|kereviz|karnabahar|lahana|marul|havuç|roka|domates|salatalık|biber|mantar|muhallebi|helva|keşkül|sütlaç|tiramisu|pasta|dondurma|kuskus|mantı|sarma|dolma|musakka|oturtma|borani|tarator|cacık|haydari|yoğurt|humus|babagannuş|şakşuka|mücver|ezme|piyaz|kısır|trileçe|revani|profiterol|supangle|limon|şekerpare|kemalpaşa|ekmek|lavaş|tantuni|döner|lahmacun|rosto|kavurma|sote|tirit|keşkek|aşure|ciğer|semizotu|börülce|pırasa|bezelye|patates|sığır|zeytin|mısır/iu;
const NON_FOOD_ARTICLE_PATTERN =
  /futbolcu|oyuncu|şarkıcı|müzisyen|albüm|stüdyo albümü|film|dizi|ilçesi|belediyesi|siyasetçi|milletvekili|yazar|tarihçi|padişah|imparator|krallık|gezegen|takımyıldız|kimyasal|element|mitoloji|roman|tiyatro|rotifer/iu;
const RAW_BOTANICAL_EXTRACT_PATTERN =
  /familyasından|familyasına ait|cinsinden|cinsine ait|bitki türü|otsu bitki|tek yıllık|çok yıllık|kültür bitkisi|tarım bitkisi|botanik|tohumlu bitki|çiçekli bitki|baklagiller/iu;
const PREPARED_DISH_CONTEXT_PATTERN =
  /yemektir|yemeğidir|yemek|çorba|salata|tatlı|meze|kebap|köfte|pilav|makarna|börek|pide|dolma|sarma|musakka|oturtma|borani|tarator|cacık|haydari|humus|babagannuş|şakşuka|mücver|ezme|piyaz|kısır|trileçe|revani|profiterol|supangle|şekerpare|kemalpaşa|tantuni|döner|lahmacun|kavurma|sote|tirit|keşkek|aşure|baklava|künefe|güllaç|sütlaç|muhallebi|helva|keşkül|kazandibi|dondurma|turşu|içecek|pişirilerek|haşlanarak|kızartılarak|fırınlanarak|mutfağ/iu;
const PREPARED_DISH_TITLE_PATTERN =
  /çorba|salata|tatlı|yemeği|yemek|kebap|kebabı|köfte|pilav|börek|böreği|pide|dolma|sarma|meze|turşu|helva|pasta|kek|ezme|tarator|borani/iu;
const FREE_LICENSE_PATTERN =
  /^(?:CC0|CC-Zero|Public domain|PD[- ]|CC BY(?:-SA)?(?:\s*\d|\b)|Attribution|GFDL)/iu;

type MealFetch = (url: URL, init: RequestInit) => Promise<Response>;

interface WikiPageResult {
  title: string;
  missing?: boolean;
  pageprops?: Record<string, unknown>;
  thumbnail?: { source: string };
  pageimage?: string;
  extract?: string;
}

interface WikiQueryResponse {
  query?: {
    normalized?: Array<{ from: string; to: string }>;
    redirects?: Array<{ from: string; to: string }>;
    pages?: WikiPageResult[];
  };
}

interface CommonsPageEntry {
  title: string;
  missing?: boolean;
  imageinfo?: Array<{
    thumburl?: string;
    descriptionurl?: string;
    extmetadata?: Record<string, { value?: string }>;
  }>;
}

interface CommonsResponse {
  query?: {
    normalized?: Array<{ from: string; to: string }>;
    pages?: CommonsPageEntry[];
  };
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

function isValidWikiPage(page: WikiPageResult | undefined, itemKey: string): page is WikiPageResult {
  if (!page || page.missing) return false;
  if (page.pageprops && "disambiguation" in page.pageprops) return false;
  if (!page.thumbnail?.source || !page.pageimage) return false;
  if (NON_PHOTO_FILE_PATTERN.test(page.pageimage) || NON_FOOD_IMAGE_NAME_PATTERN.test(page.pageimage)) {
    return false;
  }
  const normalizedTitle = page.title.toLocaleLowerCase("tr-TR");
  if (OVERLY_GENERIC_TITLES.has(normalizedTitle) && !OVERLY_GENERIC_TITLES.has(itemKey)) return false;
  if (LIST_OR_REGIONAL_TITLE_PATTERN.test(normalizedTitle)) return false;
  const context = `${page.title} ${page.extract ?? ""}`;
  if (NON_FOOD_ARTICLE_PATTERN.test(context) && !CULINARY_CONTEXT_PATTERN.test(context)) return false;
  if (
    RAW_BOTANICAL_EXTRACT_PATTERN.test(context) &&
    (!PREPARED_DISH_CONTEXT_PATTERN.test(context) || !PREPARED_DISH_TITLE_PATTERN.test(page.title))
  ) {
    return false;
  }
  return CULINARY_CONTEXT_PATTERN.test(context);
}

function resolveRedirectedPage(data: WikiQueryResponse, titles: string[], itemKey: string): WikiPageResult | null {
  const normalized = new Map((data.query?.normalized ?? []).map((e) => [e.from, e.to]));
  const redirects = new Map((data.query?.redirects ?? []).map((e) => [e.from, e.to]));
  const pages = new Map((data.query?.pages ?? []).map((p) => [p.title, p]));

  for (const rawTitle of titles) {
    let resolved = normalized.get(rawTitle) ?? rawTitle;
    const seen = new Set<string>();
    while (redirects.has(resolved) && !seen.has(resolved)) {
      seen.add(resolved);
      resolved = redirects.get(resolved)!;
    }
    const page = pages.get(resolved);
    if (isValidWikiPage(page, itemKey)) return page;
  }
  return null;
}

function parseRetryAfterMs(response: Response, now: number): number | null {
  const raw = response.headers?.get("retry-after")?.trim();
  if (!raw) return null;
  if (/^\d+$/u.test(raw)) {
    const seconds = Number(raw);
    if (!Number.isFinite(seconds) || seconds < 0) return null;
    return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
  }
  const parsed = Date.parse(raw);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, Math.min(parsed - now, MAX_RETRY_AFTER_MS));
}

async function fetchCommonsPages(
  fileTitles: string[],
  fetchImpl: MealFetch,
  clock: () => number,
): Promise<{
  ok: boolean;
  retryAfterMs?: number | null;
  normalized: Map<string, string>;
  pages: Map<string, CommonsPageEntry>;
}> {
  const commonsUrl = new URL(COMMONS_API);
  commonsUrl.searchParams.set("action", "query");
  commonsUrl.searchParams.set("format", "json");
  commonsUrl.searchParams.set("formatversion", "2");
  commonsUrl.searchParams.set("titles", fileTitles.slice(0, 20).join("|"));
  commonsUrl.searchParams.set("prop", "imageinfo");
  commonsUrl.searchParams.set("iiprop", "url|extmetadata");
  commonsUrl.searchParams.set("iiurlwidth", "330");

  let commonsResponse: Response;
  try {
    commonsResponse = await fetchImpl(commonsUrl, {
      headers: { "User-Agent": MEAL_IMAGE_USER_AGENT, Accept: "application/json" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    return { ok: false, retryAfterMs: null, normalized: new Map(), pages: new Map() };
  }
  if (!commonsResponse.ok) {
    return {
      ok: false,
      retryAfterMs: parseRetryAfterMs(commonsResponse, clock()),
      normalized: new Map(),
      pages: new Map(),
    };
  }

  let commonsData: CommonsResponse;
  try {
    commonsData = (await commonsResponse.json()) as CommonsResponse;
  } catch {
    return { ok: false, retryAfterMs: null, normalized: new Map(), pages: new Map() };
  }

  const normalized = new Map((commonsData.query?.normalized ?? []).map((e) => [e.from, e.to]));
  const pages = new Map((commonsData.query?.pages ?? []).map((p) => [p.title, p]));
  return { ok: true, normalized, pages };
}

function buildCommonsResolvedImage(
  commonsPage: CommonsPageEntry | undefined,
  wikiTitle: string,
  fallbackThumbUrl: string | null,
  fallbackAttributionUrl: string | null,
): ResolvedMealImage | null {
  const info = commonsPage?.imageinfo?.[0];
  if (!commonsPage || commonsPage.missing || !info) return null;

  const meta = info.extmetadata ?? {};
  const license = stripHtml(meta.LicenseShortName?.value);
  const isFree = Boolean(
    license &&
      FREE_LICENSE_PATTERN.test(license) &&
      !/non-commercial|no-derivatives|fair use/iu.test(license),
  );
  const src = info.thumburl ?? fallbackThumbUrl;
  if (!isFree || !license || !src) return null;

  return {
    source: "web",
    src,
    wikiTitle,
    license,
    licenseUrl: meta.LicenseUrl?.value?.trim() || null,
    artist: stripHtml(meta.Artist?.value),
    attributionUrl: info.descriptionurl ?? fallbackAttributionUrl,
  };
}

/**
 * Creates a local-first meal image resolver that checks the bundled WebP
 * catalog first and only queries Wikimedia Commons / Turkish Wikipedia for
 * unknown dishes, keeping an in-memory bounded TTL cache.
 */
export function createMealImageResolver(fetchImpl: MealFetch = fetch, clock: () => number = Date.now) {
  const cache = new Map<string, { expiresAt: number; image: ResolvedMealImage | null }>();
  const inFlight = new Map<string, Promise<ResolvedMealImage | null>>();
  let upstreamFailures = 0;
  let upstreamBlockedUntil = 0;

  function recordUpstreamFailure(retryAfterMs: number | null | undefined, at: number) {
    const baseBackoff =
      MEAL_IMAGE_UPSTREAM_BACKOFF_MS[Math.min(upstreamFailures, MEAL_IMAGE_UPSTREAM_BACKOFF_MS.length - 1)];
    upstreamFailures++;
    upstreamBlockedUntil = Math.max(upstreamBlockedUntil, at + Math.max(baseBackoff, retryAfterMs ?? 0));
  }

  function clearUpstreamFailures() {
    upstreamFailures = 0;
    upstreamBlockedUntil = 0;
  }

  function setCache(key: string, image: ResolvedMealImage | null, now: number) {
    for (const [k, entry] of cache) {
      if (entry.expiresAt <= now) cache.delete(k);
    }
    if (cache.size >= MAX_CACHE_ENTRIES) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, {
      expiresAt: now + (image ? HIT_TTL_MS : MISS_TTL_MS),
      image,
    });
  }

  async function lookupCommonsFiles(commonsFiles: string[], displayTitle: string): Promise<{
    cacheable: boolean;
    retryAfterMs?: number | null;
    image: ResolvedMealImage | null;
  }> {
    if (commonsFiles.length === 0) return { cacheable: true, image: null };
    const requestedTitles = commonsFiles.map((file) => `File:${file}`);
    const fetched = await fetchCommonsPages(requestedTitles, fetchImpl, clock);
    if (!fetched.ok) return { cacheable: false, retryAfterMs: fetched.retryAfterMs, image: null };

    for (const title of requestedTitles) {
      const resolvedTitle = fetched.normalized.get(title) ?? title;
      const page = fetched.pages.get(resolvedTitle) ?? fetched.pages.get(title);
      const image = buildCommonsResolvedImage(page, displayTitle, null, null);
      if (image) return { cacheable: true, image };
    }
    return { cacheable: true, image: null };
  }

  async function lookupOnWeb(titles: string[], itemKey: string): Promise<{
    cacheable: boolean;
    retryAfterMs?: number | null;
    image: ResolvedMealImage | null;
  }> {
    if (titles.length === 0) return { cacheable: true, image: null };

    const wikiUrl = new URL(TR_WIKI_API);
    wikiUrl.searchParams.set("action", "query");
    wikiUrl.searchParams.set("format", "json");
    wikiUrl.searchParams.set("formatversion", "2");
    wikiUrl.searchParams.set("redirects", "1");
    wikiUrl.searchParams.set("titles", titles.slice(0, 20).join("|"));
    wikiUrl.searchParams.set("prop", "pageimages|extracts|pageprops");
    wikiUrl.searchParams.set("piprop", "thumbnail|name");
    wikiUrl.searchParams.set("pithumbsize", "330");
    wikiUrl.searchParams.set("exintro", "1");
    wikiUrl.searchParams.set("explaintext", "1");
    wikiUrl.searchParams.set("exsentences", "2");

    let wikiResponse: Response;
    try {
      wikiResponse = await fetchImpl(wikiUrl, {
        headers: { "User-Agent": MEAL_IMAGE_USER_AGENT, Accept: "application/json" },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
    } catch {
      return { cacheable: false, retryAfterMs: null, image: null };
    }
    if (!wikiResponse.ok) {
      return { cacheable: false, retryAfterMs: parseRetryAfterMs(wikiResponse, clock()), image: null };
    }

    let wikiData: WikiQueryResponse;
    try {
      wikiData = (await wikiResponse.json()) as WikiQueryResponse;
    } catch {
      return { cacheable: false, retryAfterMs: null, image: null };
    }

    const page = resolveRedirectedPage(wikiData, titles, itemKey);
    if (!page || !page.pageimage) return { cacheable: true, image: null };

    const fileTitle = `File:${page.pageimage}`;
    const fetched = await fetchCommonsPages([fileTitle], fetchImpl, clock);
    if (!fetched.ok) return { cacheable: false, retryAfterMs: fetched.retryAfterMs, image: null };

    const resolvedTitle = fetched.normalized.get(fileTitle) ?? fileTitle;
    const commonsPage = fetched.pages.get(resolvedTitle) ?? fetched.pages.get(fileTitle);
    const fallbackUrl = `https://tr.wikipedia.org/wiki/${encodeURIComponent(page.title.replace(/ /gu, "_"))}`;
    const image = buildCommonsResolvedImage(
      commonsPage,
      page.title,
      page.thumbnail?.source ?? null,
      fallbackUrl,
    );
    return { cacheable: true, image };
  }

  return async function resolveMealImage(dishName: string): Promise<ResolvedMealImage | null> {
    const local = findLocalMealImage(dishName);
    if (local) return local;

    const plan = planWikipediaLookup(dishName);
    if (!plan.key || plan.skipReason === "generic") return null;

    const now = clock();
    const cached = cache.get(plan.key);
    if (cached && cached.expiresAt > now) return cached.image;
    if (cached) cache.delete(plan.key);

    const pending = inFlight.get(plan.key);
    if (pending) return pending;

    if (upstreamBlockedUntil > 0 && now < upstreamBlockedUntil) return null;

    const task = (async () => {
      if (plan.commonsFiles.length > 0) {
        const commonsOutcome = await lookupCommonsFiles(plan.commonsFiles, plan.displayName);
        if (!commonsOutcome.cacheable) {
          recordUpstreamFailure(commonsOutcome.retryAfterMs, clock());
          return null;
        }
        clearUpstreamFailures();
        if (commonsOutcome.image) {
          setCache(plan.key, commonsOutcome.image, clock());
          return commonsOutcome.image;
        }
      }

      const wikiOutcome = await lookupOnWeb(plan.exactTitles, plan.key);
      if (!wikiOutcome.cacheable) {
        recordUpstreamFailure(wikiOutcome.retryAfterMs, clock());
        return null;
      }
      clearUpstreamFailures();
      setCache(plan.key, wikiOutcome.image, clock());
      return wikiOutcome.image;
    })().finally(() => inFlight.delete(plan.key));

    inFlight.set(plan.key, task);
    return task;
  };
}

export const resolveMealImage = createMealImageResolver();
