import { expect, test } from "bun:test";
import { GET } from "./route";
import { changelog } from "@/data/changelog";
import { createChangelogSource, resetChangelogCache } from "@/server/changelog";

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

test("changelog kaynağı TTL içinde önbellekten döner, eşzamanlı istekleri birleştirir ve hataları önbelleklemez", async () => {
  const previousWarn = console.warn;
  const warnings: unknown[][] = [];
  console.warn = (...args) => { warnings.push(args); };
  try {
    let now = 1_700_000_000_000;
    let calls = 0;
    let release!: (response: Response) => void;
    let mode: "hold" | "ok" | "fail" = "hold";
    const newer = [{ version: "999.0.0", publishedOn: "2026-10-23", features: ["Önbellekli sürüm"] }, ...changelog];
    const source = createChangelogSource(
      () => {
        calls++;
        if (mode === "hold") {
          return new Promise<Response>((resolve) => {
            release = resolve;
          });
        }
        if (mode === "fail") {
          return Promise.resolve(new Response("unavailable", { status: 503 }));
        }
        return Promise.resolve(Response.json(newer));
      },
      () => now,
    );

    const first = source.get();
    const second = source.get();
    expect(calls).toBe(1);
    release(Response.json(newer));
    expect(await Promise.all([first, second])).toEqual([newer, newer]);

    now += 10 * 60 * 1000;
    mode = "ok";
    expect(await source.get()).toEqual(newer);
    expect(calls).toBe(1);

    now += 6 * 60 * 1000;
    mode = "fail";
    expect(await source.get()).toEqual(changelog);
    expect(calls).toBe(2);
    expect(warnings).toHaveLength(1);

    // Başarısız yanıt önbelleğe yazılmadığı için sonraki istek hemen yeniden dener.
    mode = "ok";
    expect(await source.get()).toEqual(newer);
    expect(calls).toBe(3);

    // reset() çağrısı uçuşta olan eski yanıtın yeni önbelleği zehirlemesini önler.
    now += 20 * 60 * 1000;
    mode = "hold";
    const staleInFlight = source.get();
    source.reset();
    mode = "ok";
    const freshAfterReset = source.get();
    expect(await freshAfterReset).toEqual(newer);
    release(Response.json(changelog.slice(1)));
    await staleInFlight;
    expect(await source.get()).toEqual(newer);
    expect(calls).toBe(5);
  } finally {
    console.warn = previousWarn;
  }
});
