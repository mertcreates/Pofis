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
    // Eski SharePoint /birimler/... ek bağlantıları harici olarak erişilemediği için link sayılmaz.
    if (parsed.hostname.toLowerCase() === PORTAL_HOST && /^\/birimler\//i.test(parsed.pathname)) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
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
