import { load } from "cheerio";
import { isDateKey } from "@/domain/rules/calendar";
import { ui } from "../ui-text.js";
import type {
  CampaignCode,
  CampaignFile,
  CampaignItem,
  CampaignOffer,
  CampaignPhone,
} from "./types";
import { buildCampaignPortalUrl, extractSafeHttpsUrl } from "./urls";

export { extractSafeHttpsUrl };

const MAX_CAMPAIGN_ITEMS = 1000;
const MAX_DESCRIPTION_CHARS = 200_000;
const ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF]/g;
const NBSP_RE = /\u00A0/g;

export function cleanText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(ZERO_WIDTH_RE, "")
    .replace(NBSP_RE, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const CORPORATE_SUFFIX_REPLACEMENTS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\s+Eğitim\s+Kurumlarından$/iu, " Eğitim Kurumları"],
  [/\s+Hastanelerinden$/iu, " Hastaneleri"],
  [/\s+Hastanesinden$/iu, " Hastanesi"],
  [/\s+Merkezlerinden$/iu, " Merkezleri"],
  [/\s+Mağazalarından$/iu, " Mağazaları"],
  [/\s+Şubelerinden$/iu, " Şubeleri"],
  [/\s+Platformundan$/iu, " Platformu"],
  [/\s+Kurslarından$/iu, " Kursları"],
  [/\s+Kursundan$/iu, " Kursu"],
  [/\s+Kurumlarından$/iu, " Kurumları"],
  [/\s+(?:Hizmetinden|Hizmetlerinden)$/iu, ""],
];

export function extractBrandName(rawTitle: string): string {
  let text = cleanText(rawTitle);
  text = text.replace(
    /\s+Bize\s+[Öö]zel\s+(?:[İIiı]ndirim(?:ler[iı]?)?m?|Fırsat(?:lar[ıi]?)?|Kampanya(?:lar[ıi]?)?|Avantaj(?:lar[ıi]?)?)\s*$/u,
    "",
  );
  text = text.replace(/\s*['’](?:nden|ndan|den|dan|ten|tan)$/iu, "");
  for (const [pattern, replacement] of CORPORATE_SUFFIX_REPLACEMENTS) {
    if (pattern.test(text)) {
      text = text.replace(pattern, replacement);
      break;
    }
  }
  return cleanText(text) || cleanText(rawTitle);
}

function toDatePrefix(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const match = raw.trim().match(/^(\d{4}-\d{2}-\d{2})/);
  if (!match) return null;
  return isDateKey(match[1]) ? match[1] : null;
}

function extractLinesFromHtml(html: string): { lines: string[]; links: string[] } {
  const boundedHtml = html.length > MAX_DESCRIPTION_CHARS ? html.slice(0, MAX_DESCRIPTION_CHARS) : html;
  const $ = load(boundedHtml || "");
  $("style, script").remove();

  const links: string[] = [];
  const seenLinks = new Set<string>();
  $("a[href]").each((_, element) => {
    const safeUrl = extractSafeHttpsUrl($(element).attr("href"));
    if (safeUrl && !seenLinks.has(safeUrl)) {
      seenLinks.add(safeUrl);
      links.push(safeUrl);
    }
  });

  $("br").replaceWith("\n");
  $("p, div, li, h1, h2, h3, h4, h5, h6, tr").each((_, element) => {
    $(element).append("\n");
  });

  const lines = $.root()
    .text()
    .split("\n")
    .map(cleanText)
    .filter((line) => line && !/^TRT\s+[İI]nsan\s+Kaynakları\s+Dairesi\s+Başkanlığı/iu.test(line));

  if (lines[0] && /^Detaylar:?$/iu.test(lines[0])) lines.shift();
  return { lines, links };
}

type SectionKind = "intro" | "offers" | "details" | "contact" | "code";

function classifySectionHeading(line: string): SectionKind | null {
  if (/\d|%/.test(line)) return null;
  if (line.includes(":") && !line.endsWith(":")) return null;
  const trimmed = line.replace(/:+$/, "").trim();
  if (trimmed.length > 48) return null;
  const lower = trimmed.toLocaleLowerCase("tr-TR");
  if (/^(?:.*?\s+)?indirim\s+oran(?:ı|ları)$/.test(lower)) return "offers";
  if (/^anlaşma\s+detay(?:ı|ları)$/.test(lower)) return "details";
  if (/^indirim\s+kodu$/.test(lower)) return "code";
  if (/^(?:(?:iletişim|adres)(?:\s+ve\s+(?:iletişim|adres))?(?:\s+bilgileri|\s+detayları)?|şube\s+bilgileri)$/.test(lower)) {
    return "contact";
  }
  return null;
}

function isValidCodeToken(token: string): boolean {
  if (!token || token.length < 3 || token.length > 28) return false;
  if (/^https?:\/\//i.test(token) || token.includes("/") || token.includes(":") || token.includes("@")) return false;
  if (token.split(/\s+/).length > 2) return false;
  if (/^(?:yoktur|belirtilmemiştir|sms|mevcut değildir)$/iu.test(token)) return false;
  return /[A-Z0-9]/i.test(token);
}

function extractCodes(
  lines: readonly string[],
  codeSectionLines: readonly string[],
): CampaignCode[] {
  const codes: CampaignCode[] = [];
  const seen = new Set<string>();
  const codePattern = /(?:[İIıi]ndirim|[Kk]upon|[Kk]ampanya)\s*[Kk]odu\s*[:：]\s*([^\n.,;)]+)/g;

  const pushCode = (rawToken: string, note: string | null) => {
    const trimmedRaw = cleanText(rawToken);
    if (!trimmedRaw || /https?:\/\/|^www\./i.test(trimmedRaw)) return;
    for (const part of trimmedRaw.split(/\s*[&/]\s*/)) {
      const candidate = cleanText(part).replace(/^["'“”]+|["'“”]+$/g, "");
      if (!isValidCodeToken(candidate)) continue;
      if (seen.has(candidate)) continue;
      seen.add(candidate);
      codes.push({ code: candidate, note });
    }
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let match: RegExpExecArray | null;
    codePattern.lastIndex = 0;
    while ((match = codePattern.exec(line)) !== null) {
      const before = cleanText(line.slice(0, match.index).replace(/\($/, ""));
      const previous = i > 0 ? lines[i - 1] : "";
      const note = before
        ? before
        : (previous && !classifySectionHeading(previous) && previous.length <= 50 && /%|indirim/i.test(previous)
          ? previous
          : null);
      pushCode(match[1], note);
    }
  }

  for (const line of codeSectionLines) {
    if (!codePattern.test(line) && isValidCodeToken(line)) {
      pushCode(line, null);
    }
    codePattern.lastIndex = 0;
  }

  return codes;
}

function extractFirstRateToken(line: string): { rate: string | null; text: string } {
  const percentMatch = line.match(/(?:%\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*%)/);
  if (percentMatch) {
    const num = (percentMatch[1] || percentMatch[2]).replace(",", ".");
    return { rate: `%${num}`, text: line };
  }
  const tlMatch = line.match(/(\d[\d.]*)\s*TL(?:\s+indirim)?/i);
  if (tlMatch) {
    return { rate: `${tlMatch[1]} TL`, text: line };
  }
  if (/ücretsiz/i.test(line.toLocaleLowerCase("tr-TR"))) {
    return { rate: "Ücretsiz", text: line };
  }
  return { rate: null, text: line };
}

function isBoilerplateFileReference(line: string): boolean {
  const lower = line.toLocaleLowerCase("tr-TR");
  return /^(?:indirim\s+oranları|detaylar|mağaza\s+bilgileri)?.*?(?:ekte\s+yer\s+almakta|ektedir|tıklayınız)\.?$/i.test(lower);
}

function isPureCodeLine(line: string): boolean {
  return /^(?:[İIıi]ndirim|[Kk]upon|[Kk]ampanya)\s*[Kk]odu\s*[:：]/u.test(line);
}

function buildOffersAndSummary(
  offerLines: readonly string[],
  detailLines: readonly string[],
  fileCount: number,
): { offers: CampaignOffer[]; rateSummary: string | null; rateInFile: boolean } {
  const cleanedOfferLines = offerLines.filter(
    (line) => !isPureCodeLine(line) && !/tıklayınız/i.test(line.toLocaleLowerCase("tr-TR")),
  );

  let offers: CampaignOffer[] = cleanedOfferLines
    .filter((line) => !isBoilerplateFileReference(line))
    .map((line) => extractFirstRateToken(line));

  if (offers.length === 0) {
    const detailRateCandidates = detailLines
      .map((line) => extractFirstRateToken(line))
      .filter((entry) => entry.rate !== null);
    if (detailRateCandidates.length > 0) {
      offers = [detailRateCandidates[0]];
    }
  }

  const percentValues: number[] = [];
  let hasExtraPercent = false;
  const tlValues: string[] = [];
  let hasFree = false;

  for (const offer of offers) {
    const lower = offer.text.toLocaleLowerCase("tr-TR");
    if (/\bek\s*%/.test(lower)) hasExtraPercent = true;
    for (const m of offer.text.matchAll(/%\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*%/g)) {
      const n = Number((m[1] || m[2]).replace(",", "."));
      if (Number.isFinite(n) && !percentValues.includes(n)) percentValues.push(n);
    }
    const tlMatch = offer.text.match(/(\d[\d.]*)\s*TL\s+indirim/i) || offer.text.match(/(\d[\d.]*)\s*TL/i);
    if (tlMatch && !tlValues.includes(`${tlMatch[1]} TL`)) tlValues.push(`${tlMatch[1]} TL`);
    if (offer.rate === "Ücretsiz") hasFree = true;
  }

  let rateSummary: string | null = null;
  if (percentValues.length === 1) {
    rateSummary = `%${percentValues[0]}`;
  } else if (percentValues.length >= 2) {
    if (hasExtraPercent) {
      rateSummary = `%${percentValues[0]} + %${percentValues[1]}`;
    } else {
      const sorted = [...percentValues].sort((a, b) => b - a);
      rateSummary = `%${sorted[0]} / %${sorted[1]}`;
    }
  } else if (tlValues.length > 0) {
    rateSummary = tlValues[0];
  } else if (hasFree) {
    rateSummary = "Ücretsiz";
  }

  const mentionsFileInOffers = offerLines.some((line) => isBoilerplateFileReference(line));
  const rateInFile = rateSummary === null && (mentionsFileInOffers || fileCount > 0);

  return { offers, rateSummary, rateInFile };
}

function extractPhonesAndAddress(
  rawContact: string,
  rawAddress: string,
  contactLines: readonly string[],
): { phones: CampaignPhone[]; address: string | null } {
  const phones: CampaignPhone[] = [];
  const seenDigits = new Set<string>();
  const addressParts: string[] = [];

  const phoneRegex = /(?:\+?90\s*)?(?:\b0\s*[2358]\d{2}[\s.-]*\d{3}[\s.-]*\d{2}[\s.-]*\d{2}|\b444[\s.-]*\d[\s.-]*\d{3})\b/g;

  const inspectLine = (line: string, isAddressField = false) => {
    if (!line || extractSafeHttpsUrl(line)) return;
    const matches = [...line.matchAll(phoneRegex)];
    if (matches.length > 0) {
      let cursor = 0;
      for (const match of matches) {
        const value = cleanText(match[0]);
        const digits = value.replace(/\D/g, "");
        if (digits.length < 7 || seenDigits.has(digits)) {
          cursor = (match.index ?? 0) + match[0].length;
          continue;
        }
        seenDigits.add(digits);
        const beforeRaw = cleanText(line.slice(cursor, match.index));
        const label = beforeRaw
          .replace(/^(?:telefon|tel|iletişim)\s*[:：]?\s*/iu, "")
          .replace(/[:：\-\/|]+$/, "")
          .trim() || null;
        phones.push({ label: label && label.length <= 40 ? label : null, value });
        cursor = (match.index ?? 0) + match[0].length;
      }
      if (/^adres\s*[:：]/iu.test(line)) {
        const withoutPhones = cleanText(line.replace(phoneRegex, "").replace(/^adres\s*[:：]\s*/iu, ""));
        if (withoutPhones.length > 8) addressParts.push(withoutPhones);
      }
      return;
    }

    if (/^adres\s*[:：]/iu.test(line)) {
      const stripped = cleanText(line.replace(/^adres\s*[:：]\s*/iu, ""));
      if (stripped) addressParts.push(stripped);
      return;
    }

    if (isAddressField && !isBoilerplateFileReference(line)) {
      addressParts.push(line);
    }
  };

  inspectLine(rawContact, false);
  inspectLine(rawAddress, true);
  for (const line of contactLines) inspectLine(line, false);

  return {
    phones,
    address: addressParts[0] ?? null,
  };
}

function deriveQuickFacts(
  allText: string,
  codes: readonly CampaignCode[],
  city: string | null,
  website: string | null,
): { eligibility: string; requirement: string; channel: string } {
  const lower = allText.toLocaleLowerCase("tr-TR");
  const eligibility = /1\.\s*derece\s+yakın/i.test(lower)
    ? "TRT çalışanları ve 1. derece yakınları"
    : "TRT çalışanları";

  const hasIdCard = /kimlik\s*kart/i.test(lower);
  const hasCorpMail = /kurumsal\s+e-?posta/i.test(lower);
  let requirement = "TRT Kurum kimlik kartı";
  if (hasIdCard && codes.length > 0) requirement = "Kurum kimliği · İndirim kodu";
  else if (hasCorpMail && codes.length > 0) requirement = "Kurumsal e-posta · İndirim kodu";
  else if (hasCorpMail) requirement = "Kurumsal e-posta ile üyelik";
  else if (codes.length > 0) requirement = "İndirim kodu";

  const hasWeb = Boolean(website) || /\b(?:online|internet\s+mağaza)\b/i.test(lower);
  const hasStore = /\b(?:mağaza|şube|klinik|hastane|merkez|otel|restoran|kafe)\b/i.test(lower);
  let channel = city ? `${city} şubeleri` : ui.campaigns.cityGeneral;
  if (hasWeb && hasStore) channel = "Online ve mağazalar";
  else if (hasWeb && !hasStore) channel = "Online";
  else if (/tüm\s+şube/i.test(lower)) channel = "Tüm şubeler";

  return { eligibility, requirement, channel };
}

function parseFiles(rawFiles: unknown): CampaignFile[] {
  if (!Array.isArray(rawFiles)) return [];
  const files: CampaignFile[] = [];
  for (const entry of rawFiles) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    const id = cleanText(record.id);
    const name = cleanText(record.file_name);
    if (!id || !name) continue;
    const size = typeof record.size === "number" && Number.isFinite(record.size) && record.size > 0
      ? record.size
      : null;
    files.push({ id, name, sizeBytes: size });
  }
  return files;
}

function buildCardSummary(
  offers: readonly CampaignOffer[],
  details: readonly string[],
  files: readonly CampaignFile[],
  rateInFile: boolean,
): string {
  if (offers.length > 0) return offers[0].text;
  const meaningfulDetail = details.find((line) => !isBoilerplateFileReference(line));
  if (meaningfulDetail) return meaningfulDetail;
  if (rateInFile && files.length > 0) return ui.campaigns.rateInFileNotice;
  return "";
}

export function parseCampaignsPayload(value: unknown, todayKey: string): CampaignItem[] {
  if (!Array.isArray(value)) {
    throw new Error(ui.campaignErrors.unexpectedResponse);
  }

  const items: CampaignItem[] = [];

  for (const entry of value.slice(0, MAX_CAMPAIGN_ITEMS)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const raw = entry as Record<string, unknown>;
    if (raw.is_active !== true) continue;

    const startDate = toDatePrefix(raw.start_date);
    const endDate = toDatePrefix(raw.end_date);
    if (!startDate || !endDate || startDate > todayKey || endDate < todayKey) continue;

    const id = cleanText(raw.id);
    const rawTitle = cleanText(raw.title);
    const rewrite = cleanText(raw.rewrite);
    const portalUrl = buildCampaignPortalUrl(rewrite);
    if (!id || !rawTitle || !rewrite || !portalUrl) continue;

    const categoryObj = raw.category && typeof raw.category === "object" && !Array.isArray(raw.category)
      ? (raw.category as Record<string, unknown>)
      : null;
    const category = cleanText(categoryObj?.title) || cleanText(raw.category) || ui.campaigns.otherCategory;
    const city = cleanText(raw.city) || null;
    const featured = raw.featured === true;
    const brand = extractBrandName(rawTitle);

    const description = typeof raw.description === "string" ? raw.description : "";
    const { lines, links } = extractLinesFromHtml(description);

    const sections: Record<SectionKind, string[]> = {
      intro: [],
      offers: [],
      details: [],
      contact: [],
      code: [],
    };
    let currentSection: SectionKind = "intro";
    for (const line of lines) {
      const heading = classifySectionHeading(line);
      if (heading) {
        currentSection = heading;
        continue;
      }
      sections[currentSection].push(line);
    }

    const files = parseFiles(raw.files);
    const codes = extractCodes(lines, sections.code);
    const { offers, rateSummary, rateInFile } = buildOffersAndSummary(
      sections.offers,
      sections.details,
      files.length,
    );

    const detailLines = (sections.details.length > 0 ? sections.details : sections.offers)
      .filter((line) => !isPureCodeLine(line));

    const explicitWebsite = extractSafeHttpsUrl(raw.web_site);
    const fallbackWebsite = links.find((href) => new URL(href).hostname.toLowerCase() !== "kurumsal.trt.net.tr") ?? null;
    const website = explicitWebsite ?? fallbackWebsite;

    const { phones, address } = extractPhonesAndAddress(
      cleanText(raw.contact),
      cleanText(raw.address),
      sections.contact,
    );

    const allText = [rawTitle, ...lines].join(" ");
    const { eligibility, requirement, channel } = deriveQuickFacts(allText, codes, city, website);
    const cardSummary = buildCardSummary(offers, detailLines, files, rateInFile);

    items.push({
      id,
      rewrite,
      rawTitle,
      brand,
      category,
      city,
      featured,
      startDate,
      endDate,
      rateSummary,
      rateInFile,
      cardSummary,
      eligibility,
      requirement,
      channel,
      offers,
      codes,
      details: detailLines,
      files,
      phones,
      address,
      website,
      portalUrl,
    });
  }

  items.sort((a, b) => {
    if (a.featured !== b.featured) return a.featured ? -1 : 1;
    return a.brand.localeCompare(b.brand, "tr");
  });

  return items;
}
