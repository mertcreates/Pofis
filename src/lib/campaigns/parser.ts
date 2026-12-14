import { isDateKey } from "@/domain/rules/calendar";
import { ui } from "../ui-text.js";
import type {
  CampaignCode,
  CampaignEmail,
  CampaignFile,
  CampaignItem,
  CampaignOffer,
  CampaignPhone,
} from "./types";
import { buildCampaignPortalUrl, extractSafeHttpsUrl, formatDisplayUrl } from "./urls";

export { extractSafeHttpsUrl };

const MAX_RAW_CAMPAIGN_ENTRIES = 5000;
const MAX_CAMPAIGN_ITEMS = 1000;
const MAX_DESCRIPTION_CHARS = 200_000;
const ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF]/g;
const NBSP_RE = /\u00A0/g;
const INLINE_SECTION_SPLIT_RE =
  /\s+(?=(?:[İIıi]ndirim\s+Oran(?:ı|ları)|(?:Anlaşma|Kampanya|Fırsat)\s+(?:Detay(?:ı|ları)|Koşul(?:u|ları))|(?:[İIıi]ndirim|[Kk]upon|[Kk]ampanya|[Pp]romosyon)\s+[Kk]odu|[İIıi]letişim)\s*:\s*$)/iu;
const STYLE_CLOSE_RE = /<\/style\b[^>]*>/gi;
const SCRIPT_CLOSE_RE = /<\/script\b[^>]*>/gi;
const CLICK_LINK_TEXT_RE = /^(?:tıklayınız\.?|linkten|buraya\s+tıklayınız\.?)$/iu;
const JOINED_URL_ADDRESS_RE = /(https?:\/\/[^\s/]+)\/(adres(?:inde|inden|ine))\b/gi;
const TRT_HR_FOOTER_RE = /^TRT\s+[İI]nsan\s+Kaynakları\s+Dairesi\s+Başkanlığı/iu;
const DETAILS_HEADER_RE = /^Detaylar:?$/iu;
const HTML_ENTITY_RE = /&(?:#x([0-9a-fA-F]{1,6})|#(\d{1,7})|([a-zA-Z][a-zA-Z0-9]{1,15}));/g;
const BLOCK_CLOSE_TAGS = new Set(["p", "div", "li", "h1", "h2", "h3", "h4", "h5", "h6", "tr"]);
const PARAGRAPH_BREAKING_OPEN_TAGS = new Set([
  "p", "div", "ul", "ol", "li", "table", "tr", "td", "th", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote",
]);
const CELL_TAGS = new Set(["td", "th"]);
const WIN1252_C1: Record<number, string> = {
  0x80: "\u20AC", 0x82: "\u201A", 0x83: "\u0192", 0x84: "\u201E", 0x85: "\u2026",
  0x86: "\u2020", 0x87: "\u2021", 0x88: "\u02C6", 0x89: "\u2030", 0x8a: "\u0160",
  0x8b: "\u2039", 0x8c: "\u0152", 0x8e: "\u017D", 0x91: "\u2018", 0x92: "\u2019",
  0x93: "\u201C", 0x94: "\u201D", 0x95: "\u2022", 0x96: "\u2013", 0x97: "\u2014",
  0x98: "\u02DC", 0x99: "\u2122", 0x9a: "\u0161", 0x9b: "\u203A", 0x9c: "\u0153",
  0x9e: "\u017E", 0x9f: "\u0178",
};
const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00A0",
  ensp: "\u2002", emsp: "\u2003", thinsp: "\u2009",
  ndash: "\u2013", mdash: "\u2014", lsquo: "\u2018", rsquo: "\u2019",
  sbquo: "\u201A", ldquo: "\u201C", rdquo: "\u201D", bdquo: "\u201E",
  bull: "\u2022", hellip: "\u2026", copy: "\u00A9", reg: "\u00AE",
  trade: "\u2122", deg: "\u00B0", times: "\u00D7", divide: "\u00F7",
  plusmn: "\u00B1", euro: "\u20AC", pound: "\u00A3", yen: "\u00A5",
  cent: "\u00A2", sect: "\u00A7", para: "\u00B6", middot: "\u00B7",
  laquo: "\u00AB", raquo: "\u00BB", shy: "",
  ccedil: "\u00E7", Ccedil: "\u00C7", ouml: "\u00F6", Ouml: "\u00D6",
  uuml: "\u00FC", Uuml: "\u00DC", acirc: "\u00E2", Acirc: "\u00C2",
  ecirc: "\u00EA", Ecirc: "\u00CA", icirc: "\u00EE", Icirc: "\u00CE",
  ocirc: "\u00F4", Ocirc: "\u00D4", ucirc: "\u00FB", Ucirc: "\u00DB",
  aacute: "\u00E1", Aacute: "\u00C1", eacute: "\u00E9", Eacute: "\u00C9",
  iacute: "\u00ED", Iacute: "\u00CD", oacute: "\u00F3", Oacute: "\u00D3",
  uacute: "\u00FA", Uacute: "\u00DA", agrave: "\u00E0", egrave: "\u00E8",
  igrave: "\u00EC", ograve: "\u00F2", ugrave: "\u00F9", ntilde: "\u00F1",
  Ntilde: "\u00D1", szlig: "\u00DF", gbreve: "\u011F", Gbreve: "\u011E",
  scedil: "\u015F", Scedil: "\u015E", Idot: "\u0130", inodot: "\u0131",
  frac12: "\u00BD", frac14: "\u00BC", frac34: "\u00BE",
};
const EMAIL_TOKEN_RE = /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/gi;
const HAS_EMAIL_RE = /\b[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/i;
const CONTACT_LABEL_PREFIX_RE =
  /^(?:telefon|tel|[İIıi]letişim|rezervasyon|e[\s-]*posta|eposta|mail|bilgi)(?:\s+ve)?\s*[:：]?\s*/iu;
const PHONE_NUMBER_RE =
  /(?:\+?90\s*)?(?:\b0\s*(?:\([2358]\d{2}\)|[2358]\d{2})[\s.-]*\d{3}[\s.-]*\d{2}[\s.-]*\d{2}|\b0\s*850[\s.-]*\d{3}[\s.-]*\d[\s.-]*\d{3}|\b444(?:[\s.-]*\d){4}\b)/g;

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

function toIsoTimestamp(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString();
}

function decodeHtmlEntities(input: string): string {
  if (!input.includes("&")) return input;
  return input.replace(HTML_ENTITY_RE, (full, hex, dec, named) => {
    if (hex || dec) {
      const cp = parseInt(hex ?? dec, hex ? 16 : 10);
      if (cp in WIN1252_C1) return WIN1252_C1[cp];
      if (cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return "\uFFFD";
      return String.fromCodePoint(cp);
    }
    return NAMED_HTML_ENTITIES[named] ?? full;
  });
}

function isAsciiLetter(code: number): boolean {
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122);
}

function isHtmlSpace(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 12 || code === 13;
}

function extractHrefAttribute(rawTag: string, start: number): string | null {
  let pos = start;
  const len = rawTag.length;
  while (pos < len) {
    while (pos < len && (isHtmlSpace(rawTag.charCodeAt(pos)) || rawTag.charCodeAt(pos) === 47)) {
      pos++;
    }
    if (pos >= len) break;
    const nameStart = pos;
    while (
      pos < len &&
      !isHtmlSpace(rawTag.charCodeAt(pos)) &&
      rawTag.charCodeAt(pos) !== 61 &&
      rawTag.charCodeAt(pos) !== 47
    ) {
      pos++;
    }
    const attrName = rawTag.slice(nameStart, pos).toLowerCase();
    while (pos < len && isHtmlSpace(rawTag.charCodeAt(pos))) pos++;
    let attrValue = "";
    if (pos < len && rawTag.charCodeAt(pos) === 61) {
      pos++;
      while (pos < len && isHtmlSpace(rawTag.charCodeAt(pos))) pos++;
      if (pos < len && (rawTag.charCodeAt(pos) === 34 || rawTag.charCodeAt(pos) === 39)) {
        const quote = rawTag.charCodeAt(pos++);
        const valStart = pos;
        while (pos < len && rawTag.charCodeAt(pos) !== quote) pos++;
        attrValue = rawTag.slice(valStart, pos);
        if (pos < len) pos++;
      } else {
        const valStart = pos;
        while (pos < len && !isHtmlSpace(rawTag.charCodeAt(pos))) pos++;
        attrValue = rawTag.slice(valStart, pos);
      }
    }
    if (attrName === "href") {
      return decodeHtmlEntities(attrValue);
    }
  }
  return null;
}

function extractLinesFromHtml(html: string): { lines: string[]; links: string[] } {
  const boundedHtml = html.length > MAX_DESCRIPTION_CHARS ? html.slice(0, MAX_DESCRIPTION_CHARS) : html;
  if (!boundedHtml) return { lines: [], links: [] };

  const links: string[] = [];
  const seenLinks = new Set<string>();
  const len = boundedHtml.length;

  let out = "";
  let inAnchor = false;
  let anchorHref: string | null = null;
  let anchorBuf = "";
  let inParagraph = false;
  let inListItem = false;
  let inCell = false;
  let inRow = false;
  let i = 0;

  const append = (text: string) => {
    if (!text) return;
    if (inAnchor) anchorBuf += text;
    else out += text;
  };

  const flushAnchor = () => {
    if (!inAnchor) return;
    const visibleText = cleanText(anchorBuf);
    const safeUrl = visibleText && anchorHref ? extractSafeHttpsUrl(anchorHref) : null;
    if (safeUrl && !seenLinks.has(safeUrl)) {
      seenLinks.add(safeUrl);
      links.push(safeUrl);
    }
    if (safeUrl && CLICK_LINK_TEXT_RE.test(visibleText)) {
      out += ` ${safeUrl} `;
    } else {
      out += anchorBuf;
    }
    inAnchor = false;
    anchorHref = null;
    anchorBuf = "";
  };

  while (i < len) {
    const lt = boundedHtml.indexOf("<", i);
    if (lt === -1) {
      append(decodeHtmlEntities(boundedHtml.slice(i)));
      break;
    }
    if (lt > i) {
      append(decodeHtmlEntities(boundedHtml.slice(i, lt)));
    }
    if (lt + 1 >= len) {
      append("<");
      break;
    }

    const nextCode = boundedHtml.charCodeAt(lt + 1);
    if (nextCode === 33) {
      // Skip comments and DOCTYPE/CDATA declarations.
      if (boundedHtml.startsWith("<!--", lt)) {
        const end = boundedHtml.indexOf("-->", lt + 4);
        i = end === -1 ? len : end + 3;
      } else {
        const end = boundedHtml.indexOf(">", lt + 2);
        i = end === -1 ? len : end + 1;
      }
      continue;
    }
    if (nextCode === 63) {
      const end = boundedHtml.indexOf(">", lt + 2);
      i = end === -1 ? len : end + 1;
      continue;
    }

    const isClose = nextCode === 47;
    const tagStart = isClose ? lt + 2 : lt + 1;
    if (tagStart >= len || !isAsciiLetter(boundedHtml.charCodeAt(tagStart))) {
      append("<");
      i = lt + 1;
      continue;
    }

    let gt = tagStart + 1;
    let quote = 0;
    while (gt < len) {
      const ch = boundedHtml.charCodeAt(gt);
      if (quote !== 0) {
        if (ch === quote) quote = 0;
      } else if (ch === 34 || ch === 39) {
        quote = ch;
      } else if (ch === 62) {
        break;
      }
      gt++;
    }
    if (gt >= len) {
      append(decodeHtmlEntities(boundedHtml.slice(lt)));
      break;
    }

    const rawTag = boundedHtml.slice(lt + 1, gt);
    i = gt + 1;

    let nameEnd = isClose ? 1 : 0;
    while (
      nameEnd < rawTag.length &&
      !isHtmlSpace(rawTag.charCodeAt(nameEnd)) &&
      rawTag.charCodeAt(nameEnd) !== 47
    ) {
      nameEnd++;
    }
    const tag = rawTag.slice(isClose ? 1 : 0, nameEnd).toLowerCase();
    const isSelfClosing = !isClose && rawTag.trimEnd().endsWith("/");

    if (!isClose && !isSelfClosing && (tag === "style" || tag === "script")) {
      const closeRe = tag === "style" ? STYLE_CLOSE_RE : SCRIPT_CLOSE_RE;
      closeRe.lastIndex = i;
      const closeMatch = closeRe.exec(boundedHtml);
      i = closeMatch ? closeMatch.index + closeMatch[0].length : len;
      continue;
    }

    if (!isClose) {
      if (inParagraph && PARAGRAPH_BREAKING_OPEN_TAGS.has(tag)) {
        append("\n");
        inParagraph = false;
      }
      if (tag === "br") {
        append("\n");
      } else if (tag === "p") {
        inParagraph = true;
      } else if (tag === "li") {
        if (inListItem) append("\n");
        inListItem = true;
      } else if (tag === "tr") {
        if (inRow || inCell) append("\n");
        inRow = true;
        inCell = false;
      } else if (CELL_TAGS.has(tag)) {
        if (inCell) append(" ");
        inCell = true;
        inRow = true;
      } else if (tag === "a") {
        flushAnchor();
        const href = extractHrefAttribute(rawTag, nameEnd);
        if (!isSelfClosing) {
          inAnchor = true;
          anchorHref = href;
          anchorBuf = "";
        }
      }
    } else if (tag === "a") {
      flushAnchor();
    } else if (CELL_TAGS.has(tag)) {
      append(" ");
      inCell = false;
      inParagraph = false;
    } else if (tag === "p") {
      append("\n");
      inParagraph = false;
    } else if (tag === "li") {
      append("\n");
      inListItem = false;
    } else if (tag === "tr") {
      inCell = false;
      inParagraph = false;
      inRow = false;
      append("\n");
    } else if (tag === "table") {
      if (inRow || inCell || inParagraph) append("\n");
      inCell = false;
      inParagraph = false;
      inRow = false;
    } else if (BLOCK_CLOSE_TAGS.has(tag)) {
      inParagraph = false;
      append("\n");
    }
  }

  flushAnchor();

  const lines: string[] = [];
  for (const raw of out.split("\n")) {
    const cleaned = cleanText(raw).replace(JOINED_URL_ADDRESS_RE, "$1/ $2");
    if (!cleaned || TRT_HR_FOOTER_RE.test(cleaned)) continue;
    for (const part of cleaned.split(INLINE_SECTION_SPLIT_RE)) {
      const cleanedPart = cleanText(part);
      if (cleanedPart) lines.push(cleanedPart);
    }
  }

  if (lines[0] && DETAILS_HEADER_RE.test(lines[0])) lines.shift();
  return { lines, links };
}

type SectionKind = "intro" | "offers" | "details" | "contact" | "code";

function isGenericIntroSentence(line: string): boolean {
  const lower = cleanText(line).toLocaleLowerCase("tr-TR").replace(/\.+$/, "").trim();
  return lower.endsWith("özel fırsatlar sunmaktadır");
}

function classifySectionHeading(line: string): SectionKind | null {
  if (/\d|%/.test(line)) return null;
  if (line.includes(":") && !line.endsWith(":")) return null;
  const trimmed = line.replace(/:+$/, "").trim();
  if (trimmed.length > 48) return null;
  const lower = trimmed.toLocaleLowerCase("tr-TR");
  if (/^(?:.*?\s+)?(?:indirim\s+oran(?:ı|ları)|avantaj(?:ı|ları)|fırsat(?:ı|ları))$/.test(lower)) {
    return "offers";
  }
  if (/^(?:anlaşma|kampanya|fırsat|katılım|kullanım)\s+(?:detay(?:ı|ları)|koşul(?:u|ları)|şart(?:ı|ları))$/.test(lower)) {
    return "details";
  }
  if (/^(?:indirim|kupon|kampanya|promosyon)\s+kodu$/.test(lower)) return "code";
  if (/^(?:(?:iletişim|adres)(?:\s+ve\s+(?:iletişim|adres))?(?:\s+bilgileri|\s+detayları)?|şube\s+bilgileri|geçerli\s+şubeler)$/.test(lower)) {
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
  const codePatterns = [
    /(?:[İIıi]ndirim|[Kk]upon|[Kk]ampanya|[Pp]romosyon)\s*[Kk]odu\s*[:：]\s*([^\n.,;)]+)/gu,
    /(?:^|[\s(])[Kk]od\s*[:：]\s*([^\n.,;)]+)/gu,
  ];

  const pushCode = (rawToken: string, note: string | null) => {
    const trimmedRaw = cleanText(rawToken).replace(
      /\s+(?:kodu|kodunu|kodlarıyla|ile|olarak|girilerek|kullanarak|kullanılarak|yazılarak)\b.*$/iu,
      "",
    );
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
    for (const codePattern of codePatterns) {
      let match: RegExpExecArray | null;
      codePattern.lastIndex = 0;
      while ((match = codePattern.exec(line)) !== null) {
        const before = cleanText(line.slice(0, match.index).replace(/[(\s]+$/, ""));
        const previous = i > 0 ? lines[i - 1] : "";
        const note = before
          ? before
          : (previous && !classifySectionHeading(previous) && previous.length <= 50 && /%|indirim/i.test(previous)
            ? previous
            : null);
        pushCode(match[1], note);
      }
    }
  }

  for (const line of codeSectionLines) {
    if (!codePatterns.some((pattern) => {
      pattern.lastIndex = 0;
      return pattern.test(line);
    }) && isValidCodeToken(line)) {
      pushCode(line, null);
    }
  }

  return codes;
}

function formatPercent(value: number): string {
  return `%${String(value).replace(".", ",")}`;
}

function normalizePercentNumber(raw: string): number {
  return Number(raw.replace(",", "."));
}

function extractReplacementPrice(line: string): { rate: string; text: string } | null {
  const match = line.match(
    /((?:ayda|aylık)\s+)?\d[\d.]*(?:,\d+)?\s*TL\s+yerine\s+(\d[\d.]*(?:,\d+)?)\s*TL/iu,
  );
  if (!match) return null;
  const suffix = match[1] ? "/ay" : "";
  return { rate: `${match[2]} TL${suffix}`, text: line };
}

function extractDiscountTlRate(line: string): string | null {
  const lower = line.toLocaleLowerCase("tr-TR");
  const suffixMatch = lower.match(/(\d[\d.]*(?:,\d+)?)\s*tl(?:'lik|\s+değerinde)?\s+indirim/);
  if (suffixMatch) return `${suffixMatch[1]} TL`;
  const prefixMatch = lower.match(
    /indirim(?:\s+tutar[ıi])?\s*[:：]\s*(\d[\d.]*(?:,\d+)?)\s*tl(?!\s*ve\s+üzeri)/,
  );
  if (prefixMatch) return `${prefixMatch[1]} TL`;
  return null;
}

function extractFirstRateToken(line: string): { rate: string | null; text: string; ratePromotable: boolean } {
  const percentMatch = line.match(/(?:%\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*%)/);
  if (percentMatch) {
    const num = normalizePercentNumber(percentMatch[1] || percentMatch[2]);
    return {
      rate: Number.isFinite(num) ? formatPercent(num) : `%${percentMatch[1] || percentMatch[2]}`,
      text: line,
      ratePromotable: true,
    };
  }
  const replacement = extractReplacementPrice(line);
  if (replacement) {
    return { rate: replacement.rate, text: line, ratePromotable: true };
  }
  const explicitDiscountTl = extractDiscountTlRate(line);
  if (explicitDiscountTl) {
    return { rate: explicitDiscountTl, text: line, ratePromotable: true };
  }
  const generalTlMatch = line.match(/(\d[\d.]*(?:,\d+)?)\s*TL\b/iu);
  if (generalTlMatch) {
    return { rate: `${generalTlMatch[1]} TL`, text: line, ratePromotable: false };
  }
  if (/ücretsiz/i.test(line.toLocaleLowerCase("tr-TR"))) {
    return { rate: "Ücretsiz", text: line, ratePromotable: true };
  }
  return { rate: null, text: line, ratePromotable: false };
}

function isBoilerplateFileReference(line: string): boolean {
  if (line.length > 260) return false;
  const lower = line.toLocaleLowerCase("tr-TR");
  return /\b(?:ekte(?:\s+yer\s+almakta(?:dır)?|\s+bulabilirsiniz|\s+görüntüleyebilirsiniz)?|ektedir|tıklayınız)\.?$/.test(
    lower,
  );
}

function isStandaloneFileBoilerplate(line: string): boolean {
  if (line.length > 260) return false;
  const lower = line.toLocaleLowerCase("tr-TR").replace(/\.+$/, "").trim();
  if (lower.includes(".")) return false;
  const endsWithAttachmentPhrase =
    /(?:ekte|ektedir|ekte\s+yer\s+almakta(?:dır)?|ekte\s+görüntüleyebilirsiniz|ekte\s+bulabilirsiniz)$/.test(
      lower,
    );
  if (!endsWithAttachmentPhrase) return false;
  return /^(?:indirim\s+oranlar[ıi]|detaylar|mağaza\s+bilgileri|şube\s+bilgileri|adres\s+bilgileri|fiyat\s+listesi|ücret\s+tarifesi|üyelik\s+adımlar[ıi](?:n[ıi])?|yetkili\s+kişilerin\s+iletişim\s+bilgileri|randevu\b)/.test(
    lower,
  );
}

function isPureCodeLine(line: string): boolean {
  if (/https?:\/\//i.test(line)) return false;
  if (/^(?:[İIıi]ndirim|[Kk]upon|[Kk]ampanya|[Pp]romosyon)\s*[Kk]odu\s*[:：]/u.test(line)) {
    return line.length <= 48;
  }
  return (
    /(?:[İIıi]ndirim|[Kk]upon|[Kk]ampanya|[Pp]romosyon)\s*[Kk]odu\s*[:：]/u.test(line)
    && !extractFirstRateToken(line).rate
  );
}

function buildOffersAndSummary(
  offerLines: readonly string[],
  detailLines: readonly string[],
  fileCount: number,
): { offers: CampaignOffer[]; rateSummary: string | null; rateInFile: boolean } {
  const cleanedOfferLines = offerLines.filter(
    (line) => !isPureCodeLine(line) && !/\btıklayınız\b/iu.test(line),
  );

  let offerEntries = cleanedOfferLines
    .filter((line) => !isBoilerplateFileReference(line))
    .map((line) => extractFirstRateToken(line));

  if (offerEntries.length === 0) {
    const detailRateCandidates = detailLines
      .filter((line) => !isPureCodeLine(line))
      .map((line) => extractFirstRateToken(line))
      .filter((entry) => entry.rate !== null);
    if (detailRateCandidates.length > 0) {
      offerEntries = [detailRateCandidates[0]];
    }
  }

  const offers: CampaignOffer[] = offerEntries.map(({ rate, text }) => ({ rate, text }));
  const percentValues: number[] = [];
  let hasExtraPercent = false;
  const promotableTlValues: string[] = [];
  let hasFree = false;

  for (const entry of offerEntries) {
    const lower = entry.text.toLocaleLowerCase("tr-TR");
    if (/\bek\s*%/.test(lower)) hasExtraPercent = true;
    for (const m of entry.text.matchAll(/%\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*%/g)) {
      const n = normalizePercentNumber(m[1] || m[2]);
      if (Number.isFinite(n) && !percentValues.includes(n)) percentValues.push(n);
    }
    if (entry.ratePromotable && entry.rate && entry.rate.includes("TL")) {
      if (!promotableTlValues.includes(entry.rate)) promotableTlValues.push(entry.rate);
    }
    if (entry.rate === "Ücretsiz") hasFree = true;
  }

  let rateSummary: string | null = null;
  if (percentValues.length === 1) {
    rateSummary = formatPercent(percentValues[0]);
  } else if (percentValues.length === 2) {
    if (hasExtraPercent) {
      rateSummary = `${formatPercent(percentValues[0])} + ${formatPercent(percentValues[1])}`;
    } else {
      const sorted = [...percentValues].sort((a, b) => b - a);
      rateSummary = `${formatPercent(sorted[0])} / ${formatPercent(sorted[1])}`;
    }
  } else if (percentValues.length >= 3) {
    const min = Math.min(...percentValues);
    const max = Math.max(...percentValues);
    rateSummary = `${formatPercent(min)}–${formatPercent(max)}`;
  } else if (promotableTlValues.length > 0) {
    rateSummary = promotableTlValues[0];
  } else if (hasFree) {
    rateSummary = "Ücretsiz";
  }

  const mentionsFileInOffers = offerLines.some((line) => isBoilerplateFileReference(line));
  const rateInFile = rateSummary === null && offers.length === 0 && (mentionsFileInOffers || fileCount > 0);

  return { offers, rateSummary, rateInFile };
}

function cleanContactLabel(raw: string): string | null {
  let stripped = cleanText(raw.replace(EMAIL_TOKEN_RE, " "));
  for (let step = 0; step < 4; step++) {
    const next = stripped.replace(CONTACT_LABEL_PREFIX_RE, "");
    if (next === stripped) break;
    stripped = next;
  }
  stripped = stripped
    .replace(/^ve\s+/iu, "")
    .replace(/\s+(?:telefon|tel|[İIıi]letişim|rezervasyon)$/iu, "")
    .replace(/[:：\-\/|]+$/g, "")
    .trim();
  if (!stripped || stripped.length > 36) return null;
  if (
    /\b(?:için|durumunda|adresinden|üzerinden|iletebilirsiniz|oluşturabilirsiniz|yapmanız|gerekmektedir|faydalanabilirsiniz)\b/.test(
      stripped.toLocaleLowerCase("tr-TR"),
    )
  ) {
    return null;
  }
  return stripped;
}

function looksLikePhysicalAddress(line: string): boolean {
  if (!line || line.length < 12 || extractSafeHttpsUrl(line) || HAS_EMAIL_RE.test(line)) {
    return false;
  }
  const lower = line.toLocaleLowerCase("tr-TR");
  return /\b(?:mah\.?|mahallesi|cad\.?|caddesi|sok\.?|sokak|blv\.?|bulvar[ıi]|no\s*:)/.test(lower)
    || /\/\s*(?:istanbul|ankara|izmir|antalya|bursa)\b/.test(lower);
}

function extractContactInfo(
  rawContact: string,
  rawAddress: string,
  contactLines: readonly string[],
  detailLines: readonly string[],
): { phones: CampaignPhone[]; emails: CampaignEmail[]; address: string | null; contactWebsite: string | null } {
  const phones: CampaignPhone[] = [];
  const emails: CampaignEmail[] = [];
  const seenDigits = new Set<string>();
  const seenEmails = new Set<string>();
  const addressParts: string[] = [];
  const seenAddresses = new Set<string>();
  let contactWebsite: string | null = null;

  const pushAddress = (candidate: string) => {
    const cleaned = cleanText(candidate);
    if (!cleaned || addressParts.length >= 4) return;
    const key = cleaned.toLocaleLowerCase("tr-TR");
    if (seenAddresses.has(key)) return;
    for (const existing of seenAddresses) {
      if (existing.includes(key)) return;
    }
    seenAddresses.add(key);
    addressParts.push(cleaned);
  };

  const collectEmails = (line: string, allowLabel: boolean) => {
    let cursor = 0;
    for (const match of line.matchAll(EMAIL_TOKEN_RE)) {
      const value = cleanText(match[0]);
      const lower = value.toLocaleLowerCase("en-US");
      const matchEnd = (match.index ?? 0) + match[0].length;
      if (seenEmails.has(lower)) {
        cursor = matchEnd;
        continue;
      }
      seenEmails.add(lower);

      let label: string | null = null;
      if (allowLabel) {
        const beforeRaw = line.slice(cursor, match.index).replace(PHONE_NUMBER_RE, " ");
        label = cleanContactLabel(beforeRaw);
        const afterParen = line.slice(matchEnd).match(/^\s*(\([^)]{2,24}\))/);
        if (label && afterParen) {
          label = `${label} ${cleanText(afterParen[1])}`;
        }
      }

      emails.push({ label, value });
      cursor = matchEnd;
    }
  };

  const inspectContactLine = (line: string, source: "rawContact" | "rawAddress" | "contactSection") => {
    if (!line) return;
    const maybeUrl = extractSafeHttpsUrl(line);
    if (maybeUrl) {
      if (source === "contactSection" && !contactWebsite) {
        const host = new URL(maybeUrl).hostname.toLowerCase();
        if (!/^kurumsal\d*\.trt\.net\.tr$/i.test(host)) contactWebsite = maybeUrl;
      }
      return;
    }

    collectEmails(line, source !== "rawAddress");

    PHONE_NUMBER_RE.lastIndex = 0;
    const matches = [...line.matchAll(PHONE_NUMBER_RE)];
    if (matches.length > 0) {
      const hasAdresPrefix = /^adres\s*[:：]/iu.test(line);
      if (hasAdresPrefix) {
        const withoutPhones = cleanText(line.replace(PHONE_NUMBER_RE, "").replace(/^adres\s*[:：]\s*/iu, ""));
        if (withoutPhones.length > 8 && !HAS_EMAIL_RE.test(withoutPhones)) {
          pushAddress(withoutPhones);
        }
      }

      let cursor = 0;
      for (let i = 0; i < matches.length; i++) {
        const match = matches[i]!;
        const value = cleanText(match[0]);
        const digits = value.replace(/\D/g, "");
        const matchEnd = (match.index ?? 0) + match[0].length;
        if (digits.length < 7 || seenDigits.has(digits)) {
          cursor = matchEnd;
          continue;
        }
        seenDigits.add(digits);
        const beforeSlice = cleanText(line.slice(cursor, match.index));
        let label: string | null = null;
        if (i === 0 && !hasAdresPrefix && looksLikePhysicalAddress(beforeSlice)) {
          const strippedAddress = cleanText(
            beforeSlice.replace(/^adres\s*[:：]\s*/iu, "").replace(EMAIL_TOKEN_RE, ""),
          );
          if (strippedAddress && !extractSafeHttpsUrl(strippedAddress)) {
            pushAddress(strippedAddress);
          }
        } else {
          label = cleanContactLabel(beforeSlice);
        }
        phones.push({ label, value });
        cursor = matchEnd;
      }
      return;
    }

    const strippedLine = cleanText(line.replace(/^adres\s*[:：]\s*/iu, ""));
    if (!strippedLine) return;

    const lineWithoutEmails = cleanText(strippedLine.replace(EMAIL_TOKEN_RE, ""));
    if (/^adres\s*[:：]/iu.test(line)) {
      if (lineWithoutEmails && !extractSafeHttpsUrl(lineWithoutEmails)) {
        pushAddress(strippedLine);
      }
      return;
    }

    if (source === "rawAddress") {
      if (!isBoilerplateFileReference(strippedLine) && lineWithoutEmails && !extractSafeHttpsUrl(lineWithoutEmails)) {
        pushAddress(strippedLine);
      }
      return;
    }

    if (source === "contactSection" && looksLikePhysicalAddress(strippedLine)) {
      pushAddress(strippedLine);
    }
  };

  inspectContactLine(rawContact, "rawContact");
  inspectContactLine(rawAddress, "rawAddress");
  for (const line of contactLines) inspectContactLine(line, "contactSection");
  for (const line of detailLines) collectEmails(line, false);

  return {
    phones,
    emails,
    address: addressParts.length > 0 ? addressParts.join("\n") : null,
    contactWebsite,
  };
}

function normalizeOfferSummaryLine(line: string, rateSummary: string | null): string | null {
  const cleaned = cleanText(line);
  if (!cleaned) return null;
  const lower = cleaned.toLocaleLowerCase("tr-TR");
  const normalizedRate = rateSummary?.replace(/\s+/g, "").toLocaleLowerCase("tr-TR") ?? "";
  const compactLine = lower.replace(/\s+/g, "").replace(/[.:]/g, "");
  if (
    normalizedRate &&
    (compactLine === `${normalizedRate}indirim`
      || compactLine === `indirim${normalizedRate}`
      || compactLine === `indirimoranı${normalizedRate}`
      || compactLine === `indirimorani${normalizedRate}`)
  ) {
    return null;
  }
  if (/^(?:%?\s*\d+(?:[.,]\d+)?%?\s*indirim\.?|indirim\s*(?:oranı)?\s*[:：]?\s*%?\s*\d+(?:[.,]\d+)?%?\.?)$/iu.test(cleaned)) {
    return null;
  }
  return cleaned.replace(/%\s+(\d)/g, "%$1");
}

function isGenericIdCardReminder(line: string): boolean {
  const lower = cleanText(line).toLocaleLowerCase("tr-TR");
  return /^(?:indirimden\s+faydalanabilmeniz\s+için\s+)?trt\s+kurum\s+kimlik\s+kartınızı\s+ibraz\s+etmeniz\s+yeterlidir\.?$/.test(
    lower,
  );
}

function shortenSummaryUrls(line: string): string {
  return cleanText(
    line
      .replace(/https?:\/\/[^\s)]+/gi, (rawUrl) => {
        const trailing = rawUrl.match(/[.,;:!?]+$/)?.[0] ?? "";
        const core = trailing ? rawUrl.slice(0, -trailing.length) : rawUrl;
        return `${formatDisplayUrl(core)}${trailing}`;
      })
      .replace(/%\s+(\d)/g, "%$1"),
  );
}

function deriveQuickFacts(options: {
  allText: string;
  bodyText: string;
  category: string;
  codes: readonly CampaignCode[];
  city: string | null;
  address: string | null;
  website: string | null;
}): { eligibility: string; requirement: string | null; channel: string | null } {
  const lowerAll = options.allText.toLocaleLowerCase("tr-TR");
  const lowerBody = options.bodyText.toLocaleLowerCase("tr-TR");

  let eligibility = "TRT çalışanları";
  if (/1\.\s*derece\s+yakın/.test(lowerAll)) {
    eligibility = "TRT çalışanları ve 1. derece yakınları";
  } else if (/\b(?:aile\w*|eş\s+ve\s+çocuk\w*|yakınlar\w*)\b/.test(lowerAll)) {
    eligibility = "TRT çalışanları ve yakınları";
  }

  const hasIdCard = /kimlik\s*kart/.test(lowerBody);
  const hasCorpMail =
    /(?:kurumsal|kurum|resmi\s+domain)\s*(?:\([^)]+\)\s*)?(?:e-?posta|uzantılı\s+(?:e-?posta|mail))|trt\.net\.tr\s+uzantılı/iu.test(
      lowerBody,
    );
  const hasMembershipSignup = /üyelik\s+(?:kaydı|adımlar|işlem|oluştur)|üye\s+olunması\s+gerekmektedir/iu.test(lowerBody);

  let requirement: string | null = null;
  if (hasIdCard && options.codes.length > 0) requirement = "Kurum kimliği · İndirim kodu";
  else if (hasCorpMail && options.codes.length > 0) requirement = "Kurumsal e-posta · İndirim kodu";
  else if (hasIdCard && hasCorpMail) requirement = "Kurum kimliği · Kurumsal e-posta";
  else if (hasIdCard) requirement = "TRT Kurum kimlik kartı";
  else if (hasCorpMail) requirement = "Kurumsal e-posta ile üyelik";
  else if (options.codes.length > 0) requirement = "İndirim kodu";
  else if (hasMembershipSignup) requirement = "Üyelik kaydı";

  const lowerStoreText = `${options.category} ${options.allText}`
    .toLocaleLowerCase("tr-TR")
    .replace(/(?:online|internet)\s+mağaza\w*/g, " ")
    .replace(/(?:müşteri|web|online|çağrı)\s+servis\w*/g, " ");
  const hasStoreSignal =
    Boolean(options.address)
    || options.city !== null
    || /(?:^|[\s.,;(\/'’"-])(?:mağaza|şube|klinik|poliklini|hastane|tıp\s+merkez|göz\s+merkez|sağlık\s+merkez|otel|hotel|resort|palace|restoran|steakhouse|kebap|pizza|kafe(?![sş])|coffee|okul|kolej|üniversite|eğitim\s+kurum|dil\s+kurs|veteriner|kuru\s+temizleme|servis|sports?\s*club|spor\s+salon|kasada|yüz\s+yüze)/.test(
      lowerStoreText,
    );

  const onlineNegated = /\bonline\b[^\n.]*\bgeçerli\s+değil/.test(lowerBody);
  const explicitOnlineOnly = /(?:yalnızca|sadece)\s+(?:[a-z0-9çğıöşü.-]+\s+){0,2}(?:online|internet\s+(?:mağaza|site))/i.test(lowerBody);
  const hasOnlineKeyword =
    (!onlineNegated && (/\bonline\b/.test(lowerBody) || /\binternet\s+(?:mağaza|mağazacılık|site|alışveriş)/.test(lowerBody)))
    || /\bmobil\s+uygulama/.test(lowerBody)
    || /\bweb\s+sitesi\w*/.test(lowerBody)
    || /\bsepet(?:te|lerde)?\b/.test(lowerBody)
    || /(?:adresinde|adresinden)\s+[^\n.]*(?:geçerli|alışveriş|üye|yapılacak)/.test(lowerBody);
  const hasOnlineSignal =
    !onlineNegated
    && (hasOnlineKeyword
      || options.codes.length > 0
      || options.category === "TRT Markaları"
      || (Boolean(options.website) && !hasStoreSignal));

  const isRetailCategory = ["Giyim", "Kozmetik", "Mobilya", "Market", "TRT Markaları"].includes(options.category);
  let channel: string | null = null;
  if (explicitOnlineOnly) {
    channel = "Online";
  } else if (hasOnlineSignal && hasStoreSignal) {
    channel = isRetailCategory ? "Online ve mağazalar" : "Online ve şubeler";
  } else if (hasOnlineSignal) {
    channel = "Online";
  } else if (/tüm\s+şube/i.test(lowerBody)) {
    channel = "Tüm şubeler";
  } else if (options.city) {
    channel = /şube/i.test(lowerBody) ? `${options.city} şubeleri` : options.city;
  } else if (hasStoreSignal) {
    channel = ui.campaigns.cityGeneral;
  }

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

function buildCardSummary(options: {
  offers: readonly CampaignOffer[];
  details: readonly string[];
  files: readonly CampaignFile[];
  rateSummary: string | null;
  rateInFile: boolean;
}): string {
  const usefulOffers = options.offers
    .map((offer) => normalizeOfferSummaryLine(offer.text, options.rateSummary))
    .filter((text): text is string => Boolean(text));

  if (usefulOffers.length >= 2) {
    const joined = `${usefulOffers[0]}, ${usefulOffers[1]}`;
    if (joined.length <= 90) return joined;
  }
  if (usefulOffers.length > 0) {
    return shortenSummaryUrls(usefulOffers[0]);
  }

  const informativeDetail = options.details.find(
    (line) => !isBoilerplateFileReference(line) && !isGenericIdCardReminder(line),
  );
  if (informativeDetail) return shortenSummaryUrls(informativeDetail);

  const nonBoilerplateDetail = options.details.find((line) => !isBoilerplateFileReference(line));
  if (nonBoilerplateDetail) return shortenSummaryUrls(nonBoilerplateDetail);

  if (options.rateInFile && options.files.length > 0) return ui.campaigns.rateInFileNotice;
  if (options.offers.length > 0) return shortenSummaryUrls(options.offers[0].text);
  return "";
}

export function parseCampaignsPayload(value: unknown, todayKey: string): CampaignItem[] {
  if (!Array.isArray(value)) {
    throw new Error(ui.campaignErrors.unexpectedResponse);
  }

  const items: CampaignItem[] = [];

  for (const entry of value.slice(0, MAX_RAW_CAMPAIGN_ENTRIES)) {
    if (items.length >= MAX_CAMPAIGN_ITEMS) break;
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
    const createdAt = toIsoTimestamp(raw.created_at) ?? toIsoTimestamp(raw.start_date);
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
      if (currentSection === "code" && !isPureCodeLine(line) && !isValidCodeToken(line)) {
        sections.details.push(line);
      }
    }

    const introFallbackLines =
      sections.offers.length === 0 && sections.details.length === 0
        ? sections.intro.filter((line) => !isGenericIntroSentence(line))
        : [];
    const detailCandidateLines =
      sections.details.length > 0 ? sections.details : introFallbackLines;

    const files = parseFiles(raw.files);
    const codes = extractCodes(lines, sections.code);
    const { offers, rateSummary, rateInFile } = buildOffersAndSummary(
      sections.offers,
      detailCandidateLines,
      files.length,
    );

    const offerTexts = new Set(offers.map((offer) => offer.text));
    const detailLines = (
      detailCandidateLines.length > 0
        ? detailCandidateLines
        : sections.offers.filter((line) => !offerTexts.has(line))
    ).filter((line) => {
      if (isPureCodeLine(line)) return false;
      if (offerTexts.has(line)) return false;
      if (/\btıklayınız\b/iu.test(line) && !/https:\/\//i.test(line)) return false;
      if (files.length > 0 && isStandaloneFileBoilerplate(line)) return false;
      return true;
    });

    const { phones, emails, address, contactWebsite } = extractContactInfo(
      cleanText(raw.contact),
      cleanText(raw.address),
      sections.contact,
      detailLines,
    );

    const explicitWebsite = extractSafeHttpsUrl(raw.web_site);
    const candidateLinks = links.filter((href) => {
      const host = new URL(href).hostname.toLowerCase();
      return !/^kurumsal\d*\.trt\.net\.tr$/i.test(host);
    });
    const fallbackWebsite =
      candidateLinks.find((href) => new URL(href).hostname.toLowerCase() !== "trt.sh")
      ?? contactWebsite
      ?? candidateLinks[0]
      ?? null;
    const website = explicitWebsite ?? fallbackWebsite;

    const hasMeaningfulContent =
      offers.length > 0
      || detailLines.length > 0
      || codes.length > 0
      || files.length > 0
      || phones.length > 0
      || emails.length > 0
      || Boolean(address)
      || Boolean(website);
    if (!hasMeaningfulContent) continue;

    const allText = [rawTitle, ...lines].join(" ");
    const bodyText = lines.join(" ");
    const { eligibility, requirement, channel } = deriveQuickFacts({
      allText,
      bodyText,
      category,
      codes,
      city,
      address,
      website,
    });
    const cardSummary = buildCardSummary({
      offers,
      details: detailLines,
      files,
      rateSummary,
      rateInFile,
    });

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
      createdAt,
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
      emails,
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
