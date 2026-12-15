import { changelog } from "@/data/changelog";
import { compareChangelogVersions, parseChangelog, type ChangelogRelease } from "@/domain/changelog";
import { ui } from "@/lib/ui-text.js";
import { createCachedJsonSource, type RemoteJsonFetch } from "./remote-json";

const PUBLIC_CHANGELOG = "https://pofis.app/releases/changelog.json";
export const CHANGELOG_CACHE_MS = 6 * 60 * 60 * 1000;
export const CHANGELOG_FAILURE_BACKOFF_MS = [
  15 * 60 * 1000,
  60 * 60 * 1000,
  6 * 60 * 60 * 1000,
] as const;
const MAX_RESPONSE_BYTES = 256 * 1024;

/**
 * Creates a 6h TTL-cached, ETag-conditional, backoff-protected changelog loader
 * with bundled offline fallback and bounded JSON validation.
 */
export function createChangelogSource(
  fetchImpl?: RemoteJsonFetch,
  clock: () => number = Date.now,
) {
  return createCachedJsonSource<readonly ChangelogRelease[]>({
    url: PUBLIC_CHANGELOG,
    fallback: changelog,
    cacheMs: CHANGELOG_CACHE_MS,
    failureBackoffMs: CHANGELOG_FAILURE_BACKOFF_MS,
    maxBytes: MAX_RESPONSE_BYTES,
    parse(raw) {
      const remote = parseChangelog(raw);
      return compareChangelogVersions(remote[0].version, changelog[0].version) >= 0
        ? remote
        : changelog;
    },
    warnMessage: ui.serverDiagnostics.changelogRefreshFailed,
    fetchImpl,
    clock,
  });
}

const defaultChangelogSource = createChangelogSource();

export function getChangelogReleases(): Promise<readonly ChangelogRelease[]> {
  return defaultChangelogSource.get();
}

export function resetChangelogCache(): void {
  defaultChangelogSource.reset();
}
