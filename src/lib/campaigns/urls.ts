const PORTAL_HOST = "kurumsal.trt.net.tr";
const PORTAL_PREFIX = "/bize-ozel/";
const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const DNS_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const PUBLIC_TLD_RE = /^(?:[a-z]{2,63}|xn--[a-z0-9]{2,59})$/;
const BLOCKED_TLDS = new Set([
  "local",
  "localhost",
  "internal",
  "invalid",
  "test",
  "example",
  "arpa",
  "lan",
  "corp",
  "home",
  "intranet",
  "localdomain",
]);

function normalizeText(value: unknown): string {
  if (typeof value !== "string") return "";
  return value.replace(/[\u200B-\u200D\uFEFF]/g, "").replace(/\u00A0/g, " ").trim();
}

export function isPublicHttpsHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (!lower || lower.length > 253) return false;
  if (lower.startsWith(".") || lower.endsWith(".") || lower.includes("..")) return false;
  if (lower === "localhost" || lower.startsWith("[") || lower.includes(":") || IPV4_RE.test(lower)) {
    return false;
  }

  const labels = lower.split(".");
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!DNS_LABEL_RE.test(label)) return false;
  }

  const tld = labels[labels.length - 1]!;
  if (!PUBLIC_TLD_RE.test(tld) || BLOCKED_TLDS.has(tld)) return false;
  return true;
}

export function extractSafeHttpsUrl(raw: unknown): string | null {
  const cleaned = normalizeText(raw);
  if (!cleaned) return null;
  let candidate = cleaned;
  if (/^www\./i.test(candidate)) candidate = `https://${candidate}`;
  if (!/^https:\/\//i.test(candidate)) return null;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port !== "") {
      return null;
    }
    if (!isPublicHttpsHostname(parsed.hostname)) return null;
    const host = parsed.hostname.toLowerCase();
    // Eski SharePoint /birimler/... ek bağlantıları harici olarak erişilemediği için link sayılmaz.
    if (/^kurumsal\d*\.trt\.net\.tr$/i.test(host) && /^\/birimler\//i.test(parsed.pathname)) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

/**
 * Formats an HTTPS URL into a concise domain/path label for inline copy and card summaries.
 */
export function formatDisplayUrl(href: string): string {
  return href
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .replace(/^([^/?#]+)\/$/, "$1");
}

export function buildCampaignPortalUrl(rawRewrite: unknown): string | null {
  const rewrite = normalizeText(rawRewrite);
  if (!rewrite || rewrite === "." || rewrite === ".." || /[/?#\\]/.test(rewrite)) {
    return null;
  }
  return `https://${PORTAL_HOST}${PORTAL_PREFIX}${encodeURIComponent(rewrite)}`;
}

export function isSafeCampaignPortalUrl(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port !== "") {
      return false;
    }
    if (parsed.hostname.toLowerCase() !== PORTAL_HOST) return false;
    if (!parsed.pathname.startsWith(PORTAL_PREFIX)) return false;
    const slug = parsed.pathname.slice(PORTAL_PREFIX.length);
    if (!slug || slug.includes("/") || slug === "." || slug === "..") return false;
    let decoded: string;
    try {
      decoded = decodeURIComponent(slug);
    } catch {
      return false;
    }
    if (!decoded || decoded === "." || decoded === ".." || decoded.includes("/") || decoded.includes("\\")) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export type DetailTextToken =
  | { type: "text"; text: string }
  | { type: "link"; label: string; href: string };

const DETAIL_LINK_CANDIDATE_RE =
  /(?:[a-z][a-z0-9+.-]*:\/\/[^\s<>"')]+|(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s<>"')]*)?)/gi;
const FILE_EXTENSION_TLDS = new Set([
  "pdf",
  "doc",
  "docx",
  "xls",
  "xlsx",
  "ppt",
  "pptx",
  "png",
  "jpg",
  "jpeg",
  "gif",
  "webp",
  "svg",
  "zip",
  "rar",
  "csv",
  "txt",
]);
const COMMON_BARE_WEB_TLDS = new Set([
  "com",
  "net",
  "org",
  "edu",
  "gov",
  "tr",
  "health",
  "io",
  "co",
  "app",
  "dev",
  "ai",
  "me",
  "info",
  "biz",
  "club",
  "store",
  "shop",
  "online",
  "site",
  "tv",
  "eu",
]);

function splitCandidateTrailing(rawMatch: string): { candidate: string; trailing: string } {
  let candidate = rawMatch;
  let trailing = "";
  while (candidate) {
    const punctMatch = candidate.match(/[.,;:!?)}\]]+$/);
    if (punctMatch) {
      const suffix = punctMatch[0];
      candidate = candidate.slice(0, -suffix.length);
      trailing = suffix + trailing;
      continue;
    }
    const trSuffixMatch = candidate.match(/['’][a-zçğıöşü]+$/i);
    if (trSuffixMatch) {
      const suffix = trSuffixMatch[0];
      candidate = candidate.slice(0, -suffix.length);
      trailing = suffix + trailing;
      continue;
    }
    break;
  }
  return { candidate, trailing };
}

function isAcceptableBareDomain(candidate: string): boolean {
  const hostPart = candidate.split("/")[0]?.toLowerCase() ?? "";
  const labels = hostPart.split(".");
  if (labels.length < 2) return false;
  if (/^\d+$/.test(labels[0]!)) return false;
  const tld = labels[labels.length - 1]!;
  if (FILE_EXTENSION_TLDS.has(tld)) return false;
  if (candidate.startsWith("www.") || candidate.includes("/")) return true;
  return COMMON_BARE_WEB_TLDS.has(tld);
}

function pushTextToken(tokens: DetailTextToken[], text: string) {
  if (!text) return;
  const last = tokens[tokens.length - 1];
  if (last && last.type === "text") {
    last.text += text;
  } else {
    tokens.push({ type: "text", text });
  }
}

/**
 * Splits a campaign detail sentence into plain text and validated public HTTPS link tokens.
 */
export function tokenizeDetailLinks(text: string): DetailTextToken[] {
  const tokens: DetailTextToken[] = [];
  let cursor = 0;

  for (const match of text.matchAll(DETAIL_LINK_CANDIDATE_RE)) {
    const start = match.index ?? 0;
    const rawMatch = match[0];

    if (start > cursor) {
      pushTextToken(tokens, text.slice(cursor, start));
    }

    const prevChar = start > 0 ? text[start - 1]! : "";
    if (prevChar && /[@:\wçğıöşüÇĞİÖŞÜ]/.test(prevChar)) {
      pushTextToken(tokens, rawMatch);
      cursor = start + rawMatch.length;
      continue;
    }

    const { candidate, trailing } = splitCandidateTrailing(rawMatch);
    const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(candidate);
    const isAllowed =
      candidate.length > 0 &&
      (hasScheme ? /^https:\/\//i.test(candidate) : isAcceptableBareDomain(candidate));
    const safeHref = isAllowed
      ? extractSafeHttpsUrl(hasScheme ? candidate : `https://${candidate}`)
      : null;

    if (safeHref) {
      tokens.push({ type: "link", label: hasScheme ? formatDisplayUrl(safeHref) : candidate, href: safeHref });
      pushTextToken(tokens, trailing);
    } else {
      pushTextToken(tokens, rawMatch);
    }

    cursor = start + rawMatch.length;
  }

  if (cursor < text.length) {
    pushTextToken(tokens, text.slice(cursor));
  }

  return tokens.length > 0 ? tokens : [{ type: "text", text }];
}
