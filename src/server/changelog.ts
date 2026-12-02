import { changelog } from "@/data/changelog";
import { compareChangelogVersions, parseChangelog, type ChangelogRelease } from "@/domain/changelog";
import { ui } from "@/lib/ui-text.js";

const PUBLIC_CHANGELOG = "https://pofis.app/releases/changelog.json";
const CACHE_MS = 15 * 60 * 1000;
const MAX_RESPONSE_BYTES = 256 * 1024;

type ChangelogFetch = (url: string | URL, init?: RequestInit) => Promise<Response>;

async function readBoundedJson(response: Response, maxBytes: number): Promise<unknown> {
  const contentLength = Number(response.headers?.get("content-length") ?? "");
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new Error(`Response exceeded ${maxBytes} bytes`);
  }
  const reader = response.body?.getReader();
  if (!reader) {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > maxBytes) {
      throw new Error(`Response exceeded ${maxBytes} bytes`);
    }
    return JSON.parse(text);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new Error(`Response exceeded ${maxBytes} bytes`);
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

export function createChangelogSource(
  fetchImpl?: ChangelogFetch,
  clock: () => number = Date.now,
) {
  let cache: { cachedAt: number; expiresAt: number; releases: readonly ChangelogRelease[] } | null = null;
  let inFlight: Promise<readonly ChangelogRelease[]> | null = null;
  let resetGeneration = 0;

  async function get(): Promise<readonly ChangelogRelease[]> {
    const now = clock();
    if (cache && now >= cache.cachedAt && now < cache.expiresAt) {
      return cache.releases;
    }
    if (inFlight) {
      return inFlight;
    }

    const activeFetch = fetchImpl ?? globalThis.fetch;
    const requestGeneration = resetGeneration;
    const request = (async () => {
      try {
        const response = await activeFetch(PUBLIC_CHANGELOG, {
          cache: "no-store",
          credentials: "omit",
          redirect: "error",
          signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const remote = parseChangelog(await readBoundedJson(response, MAX_RESPONSE_BYTES));
        const releases = compareChangelogVersions(remote[0].version, changelog[0].version) >= 0
          ? remote
          : changelog;
        const cachedAt = clock();
        if (requestGeneration === resetGeneration) {
          cache = { cachedAt, expiresAt: cachedAt + CACHE_MS, releases };
        }
        return releases;
      } catch (error) {
        console.warn(
          ui.serverDiagnostics.changelogRefreshFailed,
          error instanceof Error ? error.message : "UnknownError",
        );
        return changelog;
      }
    })().finally(() => {
      if (inFlight === request) inFlight = null;
    });

    inFlight = request;
    return request;
  }

  function reset() {
    resetGeneration++;
    cache = null;
    inFlight = null;
  }

  return { get, reset };
}

const defaultChangelogSource = createChangelogSource();

export function getChangelogReleases(): Promise<readonly ChangelogRelease[]> {
  return defaultChangelogSource.get();
}

export function resetChangelogCache(): void {
  defaultChangelogSource.reset();
}
