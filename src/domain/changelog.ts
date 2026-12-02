export const CHANGELOG_SEEN_KEY = "pofis:changelog-seen";
export const UPDATE_DISMISSED_KEY = "pofis:update-dismissed:v1";

export type ChangelogRelease = {
  version: string;
  publishedOn: string;
  summary?: string;
  features?: readonly string[];
  fixes?: readonly string[];
  maintenance?: readonly string[];
};

export type ChangelogNoteSegment =
  | { kind: "text"; value: string }
  | { kind: "kbd"; value: string }
  | { kind: "code"; value: string };

export type ParsedChangelogNote = {
  lead: string | null;
  body: readonly ChangelogNoteSegment[];
};

const VERSION_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const GROUPS = ["features", "fixes", "maintenance"] as const;

function versionParts(version: string) {
  return version.split(".").map(Number);
}

export function compareChangelogVersions(left: string, right: string) {
  const leftParts = versionParts(left);
  const rightParts = versionParts(right);
  for (let index = 0; index < 3; index++) {
    if (leftParts[index] !== rightParts[index]) return leftParts[index] - rightParts[index];
  }
  return 0;
}

function releaseFrom(value: unknown): ChangelogRelease {
  if (!value || typeof value !== "object") throw new Error("Sürüm geçmişi kaydı geçersiz.");
  const release = value as Record<string, unknown>;
  if (typeof release.version !== "string" || release.version.trim() !== release.version || !VERSION_PATTERN.test(release.version) ||
      !versionParts(release.version).every(Number.isSafeInteger) ||
      typeof release.publishedOn !== "string" || !DATE_PATTERN.test(release.publishedOn) ||
      !Number.isFinite(Date.parse(`${release.publishedOn}T00:00:00Z`)) ||
      new Date(`${release.publishedOn}T00:00:00Z`).toISOString().slice(0, 10) !== release.publishedOn) {
    throw new Error("Sürüm geçmişi kimliği veya tarihi geçersiz.");
  }
  const parsed: ChangelogRelease = { version: release.version, publishedOn: release.publishedOn };
  if (release.summary !== undefined) {
    if (typeof release.summary !== "string" || !release.summary.trim()) {
      throw new Error("Sürüm geçmişi özeti geçersiz.");
    }
    parsed.summary = release.summary.trim();
  }
  let itemCount = 0;
  for (const group of GROUPS) {
    const items = release[group];
    if (items === undefined) continue;
    if (!Array.isArray(items) || !items.length || items.some(item => typeof item !== "string" || !item.trim())) {
      throw new Error(`Sürüm geçmişinin ${group} alanı geçersiz.`);
    }
    parsed[group] = items.map(item => item.trim());
    itemCount += items.length;
  }
  if (!itemCount) throw new Error("Sürüm geçmişi kaydı değişiklik içermiyor.");
  return parsed;
}

export function parseChangelog(value: unknown): readonly ChangelogRelease[] {
  if (!Array.isArray(value) || !value.length) throw new Error("Sürüm geçmişi bulunamadı.");
  const releases = value.map(releaseFrom);
  const versions = new Set<string>();
  for (let index = 0; index < releases.length; index++) {
    const release = releases[index];
    if (versions.has(release.version)) throw new Error("Sürüm geçmişinde yinelenen sürüm var.");
    versions.add(release.version);
    if (index > 0 && compareChangelogVersions(releases[index - 1].version, release.version) <= 0) {
      throw new Error("Sürüm geçmişi yeniden eskiye sıralanmalı.");
    }
  }
  return releases;
}

export function releaseHighlights(
  releases: readonly ChangelogRelease[],
  version: string,
  limit = 3,
): { items: string[]; totalCount: number; hasMore: boolean } {
  const release = releases.find(entry => entry.version === version);
  if (!release || limit <= 0) {
    return { items: [], totalCount: 0, hasMore: false };
  }
  const all = [
    ...(release.features ?? []),
    ...(release.fixes ?? []),
    ...(release.maintenance ?? []),
  ];
  return {
    items: all.slice(0, limit),
    totalCount: all.length,
    hasMore: all.length > limit,
  };
}

export function shouldShowWhatsNew(currentVersion: string, seenVersion: string | null): boolean {
  if (typeof seenVersion !== "string" || !VERSION_PATTERN.test(seenVersion) || !VERSION_PATTERN.test(currentVersion)) {
    return false;
  }
  return compareChangelogVersions(currentVersion, seenVersion) > 0;
}

const LEAD_DISALLOWED_RE = /[.!?“”"/]/;
const MAX_LEAD_LENGTH = 42;
const INLINE_TOKEN_RE =
  /(?<![\p{L}\p{N}])(?:Command|Cmd|Ctrl|Control|Alt|Option|Shift)(?:\+(?:Command|Cmd|Ctrl|Control|Alt|Option|Shift|F(?:1\d|2[0-4]|[1-9])|Space|Enter|Escape|Esc|Tab|Backspace|Delete|Up|Down|Left|Right|[A-Z0-9]))+(?![\p{L}\p{N}])|(?<![\p{L}\p{N}/])\/[a-zçğıöşü][a-z0-9çğıöşü_-]{1,24}(?![\p{L}\p{N}/])(?!\.[a-zA-Z0-9])/gu;

/**
 * Tek satırlık sürüm notu metnini isteğe bağlı kalın konu başlığına ve
 * klavye kısayolu / komut parçalarına ayırır; birleşik metni değiştirmez.
 */
export function parseChangelogNote(text: string): ParsedChangelogNote {
  const colonIndex = text.indexOf(": ");
  const candidate = colonIndex > 0 && colonIndex <= MAX_LEAD_LENGTH ? text.slice(0, colonIndex).trim() : "";
  const tail = colonIndex > 0 ? text.slice(colonIndex + 2) : "";
  const hasLead = candidate.length > 0 && !LEAD_DISALLOWED_RE.test(candidate) && tail.trim().length > 0;
  const lead = hasLead ? candidate : null;
  const rest = hasLead ? tail : text;

  const body: ChangelogNoteSegment[] = [];
  let cursor = 0;
  for (const match of rest.matchAll(INLINE_TOKEN_RE)) {
    const start = match.index ?? 0;
    const token = match[0];
    if (start > cursor) {
      body.push({ kind: "text", value: rest.slice(cursor, start) });
    }
    body.push({
      kind: token.startsWith("/") ? "code" : "kbd",
      value: token,
    });
    cursor = start + token.length;
  }
  if (cursor < rest.length || body.length === 0) {
    body.push({ kind: "text", value: rest.slice(cursor) });
  }
  return { lead, body };
}
