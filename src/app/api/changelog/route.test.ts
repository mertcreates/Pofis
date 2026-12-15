import { expect, test } from "bun:test";
import { GET } from "./route";
import { changelog } from "@/data/changelog";
import {
  CHANGELOG_CACHE_MS,
  CHANGELOG_FAILURE_BACKOFF_MS,
  createChangelogSource,
  resetChangelogCache,
} from "@/server/changelog";

test("public katalog aynı veya yeni sürümse kullanılır; eski, bozuk veya erişilemeyen katalogda paket korunur", async () => {
  const previousFetch = globalThis.fetch;
  const previousWarn = console.warn;
  const warnings: unknown[][] = [];
  console.warn = (...args) => { warnings.push(args); };
  try {
    const sameVersion = [{ ...changelog[0], features: ["Düzeltilmiş yayın metni"] }];
    const newer = [{ version: "999.0.0", publishedOn: "2026-10-23", features: ["Yeni sürüm"] }, ...changelog];
    for (const [remote, expected] of [[sameVersion, sameVersion], [newer, newer],
      [changelog.slice(1), changelog], [[{ ...changelog[0], publishedOn: "2026-02-31" }], changelog]]) {
      resetChangelogCache();
      globalThis.fetch = (async (_url: RequestInfo | URL, options?: RequestInit) => {
        expect(options?.credentials).toBe("omit");
        expect(options?.redirect).toBe("error");
        expect(options?.signal).toBeInstanceOf(AbortSignal);
        return Response.json(remote);
      }) as unknown as typeof fetch;
      const response = await GET();
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect((await response.json()).releases).toEqual(expected);
    }
    for (const failure of [new Response("unavailable", { status: 503 }), new Error("offline")]) {
      resetChangelogCache();
      globalThis.fetch = (async () => {
        if (failure instanceof Error) throw failure;
        return failure;
      }) as unknown as typeof fetch;
      expect((await (await GET()).json()).releases).toEqual(changelog);
    }
    expect(warnings).toHaveLength(3);
  } finally {
    resetChangelogCache();
    globalThis.fetch = previousFetch;
    console.warn = previousWarn;
  }
});

test("changelog kaynağı 6 saat önbellek, ETag/304, eşzamanlı birleştirme ve üstel hata backoff uygular", async () => {
  const previousWarn = console.warn;
  const warnings: unknown[][] = [];
  console.warn = (...args) => { warnings.push(args); };
  try {
    let now = 1_700_000_000_000;
    const requests: Array<HeadersInit | undefined> = [];
    let release!: (response: Response) => void;
    let mode: "hold" | "ok" | "not-modified" | "fail" = "hold";
    const newer = [{ version: "999.0.0", publishedOn: "2026-10-23", features: ["Önbellekli sürüm"] }, ...changelog];
    const source = createChangelogSource(
      (_url, init) => {
        requests.push(init?.headers);
        if (mode === "hold") {
          return new Promise<Response>((resolve) => {
            release = resolve;
          });
        }
        if (mode === "not-modified") {
          return Promise.resolve(new Response(null, { status: 304, headers: { etag: '"cl-1"' } }));
        }
        if (mode === "fail") {
          return Promise.resolve(new Response("unavailable", { status: 503 }));
        }
        return Promise.resolve(Response.json(newer, { headers: { etag: '"cl-1"' } }));
      },
      () => now,
    );

    expect(CHANGELOG_CACHE_MS).toBe(6 * 60 * 60 * 1000);
    expect(CHANGELOG_FAILURE_BACKOFF_MS).toEqual([15 * 60 * 1000, 60 * 60 * 1000, 6 * 60 * 60 * 1000]);

    const first = source.get();
    const second = source.get();
    expect(requests).toHaveLength(1);
    release(Response.json(newer, { headers: { etag: '"cl-1"' } }));
    expect(await Promise.all([first, second])).toEqual([newer, newer]);

    now += 3 * 60 * 60 * 1000;
    mode = "ok";
    expect(await source.get()).toEqual(newer);
    expect(requests).toHaveLength(1);

    // 6 saat dolunca If-None-Match gönderilir ve 304 ile önbellek 6 saat uzatılır.
    now += CHANGELOG_CACHE_MS;
    mode = "not-modified";
    expect(await source.get()).toEqual(newer);
    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual({ "If-None-Match": '"cl-1"' });
    now += 3 * 60 * 60 * 1000;
    expect(await source.get()).toEqual(newer);
    expect(requests).toHaveLength(2);

    // Süre dolduktan sonraki hatada son geçerli katalog korunur ve üstel backoff (15 dk → 60 dk) uygulanır.
    now += CHANGELOG_CACHE_MS;
    mode = "fail";
    expect(await source.get()).toEqual(newer);
    expect(requests).toHaveLength(3);
    expect(warnings).toHaveLength(1);

    now += 14 * 60 * 1000;
    mode = "ok";
    expect(await source.get()).toEqual(newer);
    expect(requests).toHaveLength(3);

    now += 60 * 1000;
    mode = "fail";
    expect(await source.get()).toEqual(newer);
    expect(requests).toHaveLength(4);
    expect(warnings).toHaveLength(2);

    now += 59 * 60 * 1000;
    mode = "ok";
    expect(await source.get()).toEqual(newer);
    expect(requests).toHaveLength(4);

    now += 60 * 1000;
    expect(await source.get()).toEqual(newer);
    expect(requests).toHaveLength(5);

    // reset() çağrısı uçuşta olan eski yanıtın yeni önbelleği zehirlemesini önler.
    now += CHANGELOG_CACHE_MS + 1000;
    mode = "hold";
    const staleInFlight = source.get();
    source.reset();
    mode = "ok";
    const freshAfterReset = source.get();
    expect(await freshAfterReset).toEqual(newer);
    release(Response.json(changelog.slice(1)));
    await staleInFlight;
    expect(await source.get()).toEqual(newer);
    expect(requests).toHaveLength(7);
  } finally {
    console.warn = previousWarn;
  }
});
