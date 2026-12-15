import { expect, test } from "bun:test";
import { GET } from "./route";
import {
  BUNDLED_PUBLIC_HOLIDAY_CATALOG,
  getPublicHolidayCatalog,
  parsePublicHolidayCatalog,
  resetPublicHolidayCatalog,
} from "@/domain/rules/public-holidays";
import {
  PUBLIC_HOLIDAYS_CACHE_MS,
  PUBLIC_HOLIDAYS_FAILURE_BACKOFF_MS,
  PUBLIC_HOLIDAYS_URL,
  createPublicHolidaysSource,
  resetPublicHolidaysCache,
} from "@/server/public-holidays";

const newerRevisionCatalog = parsePublicHolidayCatalog({
  ...BUNDLED_PUBLIC_HOLIDAY_CATALOG,
  revision: BUNDLED_PUBLIC_HOLIDAY_CATALOG.revision + 1,
  updatedAt: "2027-02-20",
  years: [2026, 2027, 2028, 2029],
  holidays: [
    ...BUNDLED_PUBLIC_HOLIDAY_CATALOG.holidays.filter((h) => h.date !== "2027-03-08"),
    { date: "2027-03-08", name: "Ramazan İdari İzni (Arife)", kind: "full" as const },
    { date: "2027-03-12", name: "Ramazan İdari İzni", kind: "full" as const },
    { date: "2029-01-01", name: "Yılbaşı", kind: "full" as const },
  ],
});

const sameRevisionNewerDateCatalog = parsePublicHolidayCatalog({
  ...BUNDLED_PUBLIC_HOLIDAY_CATALOG,
  updatedAt: "2026-12-20",
  holidays: [
    ...BUNDLED_PUBLIC_HOLIDAY_CATALOG.holidays,
    { date: "2026-12-31", name: "Yılbaşı İdari İzni", kind: "full" as const },
  ],
});

const olderRevisionCatalog = {
  ...BUNDLED_PUBLIC_HOLIDAY_CATALOG,
  revision: BUNDLED_PUBLIC_HOLIDAY_CATALOG.revision,
  updatedAt: "2026-12-01",
  holidays: [
    { date: "2026-01-01", name: "Yılbaşı", kind: "full" as const },
    { date: "2027-01-01", name: "Yılbaşı", kind: "full" as const },
    { date: "2028-01-01", name: "Yılbaşı", kind: "full" as const },
  ],
};

test("uzaktan gelen güncel resmî tatil kataloğu kullanılır; eski, bozuk veya erişilemeyen yanıtta paket korunur", async () => {
  expect(PUBLIC_HOLIDAYS_URL).toBe("https://pofis.app/releases/public-holidays.json");
  const previousFetch = globalThis.fetch;
  const previousWarn = console.warn;
  const warnings: unknown[][] = [];
  console.warn = (...args) => {
    warnings.push(args);
  };

  try {
    for (const [remote, expected] of [
      [newerRevisionCatalog, newerRevisionCatalog],
      [sameRevisionNewerDateCatalog, sameRevisionNewerDateCatalog],
      [olderRevisionCatalog, BUNDLED_PUBLIC_HOLIDAY_CATALOG],
      [{ ...newerRevisionCatalog, updatedAt: "2026-02-31" }, BUNDLED_PUBLIC_HOLIDAY_CATALOG],
    ] as const) {
      resetPublicHolidaysCache();
      resetPublicHolidayCatalog();
      globalThis.fetch = (async (url: RequestInfo | URL, options?: RequestInit) => {
        expect(String(url)).toBe(PUBLIC_HOLIDAYS_URL);
        expect(options?.cache).toBe("no-store");
        expect(options?.credentials).toBe("omit");
        expect(options?.redirect).toBe("error");
        expect(options?.signal).toBeInstanceOf(AbortSignal);
        return Response.json(remote);
      }) as unknown as typeof fetch;

      const response = await GET();
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect((await response.json()).catalog).toEqual(expected);
    }

    const oversized = new Response(" ".repeat(300 * 1024), {
      headers: { "content-length": String(300 * 1024) },
    });
    for (const failure of [
      oversized,
      new Response("unavailable", { status: 503 }),
      new Error("offline"),
    ]) {
      resetPublicHolidaysCache();
      resetPublicHolidayCatalog();
      globalThis.fetch = (async () => {
        if (failure instanceof Error) throw failure;
        return failure;
      }) as unknown as typeof fetch;
      expect((await (await GET()).json()).catalog).toEqual(BUNDLED_PUBLIC_HOLIDAY_CATALOG);
    }
    expect(warnings).toHaveLength(4);
  } finally {
    resetPublicHolidaysCache();
    resetPublicHolidayCatalog();
    globalThis.fetch = previousFetch;
    console.warn = previousWarn;
  }
});

test("resmî tatil kaynağı 24 saat önbellek, ETag/304, eşzamanlı birleştirme ve üstel hata backoff uygular", async () => {
  const previousWarn = console.warn;
  const warnings: unknown[][] = [];
  console.warn = (...args) => {
    warnings.push(args);
  };

  try {
    let now = 1_700_000_000_000;
    const requests: Array<HeadersInit | undefined> = [];
    let release!: (response: Response) => void;
    let mode: "hold" | "ok" | "not-modified" | "fail" = "hold";

    const source = createPublicHolidaysSource(
      (_url, init) => {
        requests.push(init?.headers);
        if (mode === "hold") {
          return new Promise<Response>((resolve) => {
            release = resolve;
          });
        }
        if (mode === "not-modified") {
          return Promise.resolve(new Response(null, { status: 304, headers: { etag: '"rev-2"' } }));
        }
        if (mode === "fail") {
          return Promise.resolve(new Response("unavailable", { status: 503 }));
        }
        return Promise.resolve(Response.json(newerRevisionCatalog, { headers: { etag: '"rev-2"' } }));
      },
      () => now,
    );

    expect(PUBLIC_HOLIDAYS_CACHE_MS).toBe(24 * 60 * 60 * 1000);
    expect(PUBLIC_HOLIDAYS_FAILURE_BACKOFF_MS).toEqual([15 * 60 * 1000, 60 * 60 * 1000, 6 * 60 * 60 * 1000]);

    const first = source.get();
    const second = source.get();
    expect(requests).toHaveLength(1);
    release(Response.json(newerRevisionCatalog, { headers: { etag: '"rev-2"' } }));
    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(firstResult.revision).toBe(newerRevisionCatalog.revision);
    expect(secondResult.revision).toBe(newerRevisionCatalog.revision);

    // 24 saat TTL içinde yeniden ağ isteği yapılmaz.
    now += 12 * 60 * 60 * 1000;
    mode = "ok";
    expect((await source.get()).revision).toBe(newerRevisionCatalog.revision);
    expect(requests).toHaveLength(1);

    // 24 saat dolunca If-None-Match gönderilir ve 304 ile 24 saatlik önbellek uzatılır.
    now += PUBLIC_HOLIDAYS_CACHE_MS;
    mode = "not-modified";
    expect((await source.get()).revision).toBe(newerRevisionCatalog.revision);
    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual({ "If-None-Match": '"rev-2"' });
    now += 12 * 60 * 60 * 1000;
    expect((await source.get()).revision).toBe(newerRevisionCatalog.revision);
    expect(requests).toHaveLength(2);

    // TTL sonrası geçici hata son geçerli kataloğu korur ve üstel backoff (15 dk → 60 dk) uygular.
    now += PUBLIC_HOLIDAYS_CACHE_MS;
    mode = "fail";
    expect((await source.get()).revision).toBe(newerRevisionCatalog.revision);
    expect(requests).toHaveLength(3);
    expect(warnings).toHaveLength(1);

    now += 14 * 60 * 1000;
    mode = "ok";
    expect((await source.get()).revision).toBe(newerRevisionCatalog.revision);
    expect(requests).toHaveLength(3);

    now += 60 * 1000;
    mode = "fail";
    expect((await source.get()).revision).toBe(newerRevisionCatalog.revision);
    expect(requests).toHaveLength(4);
    expect(warnings).toHaveLength(2);

    now += 59 * 60 * 1000;
    mode = "ok";
    expect((await source.get()).revision).toBe(newerRevisionCatalog.revision);
    expect(requests).toHaveLength(4);

    now += 60 * 1000;
    expect((await source.get()).revision).toBe(newerRevisionCatalog.revision);
    expect(requests).toHaveLength(5);

    // reset() çağrısı uçuşta olan eski yanıtın yeni önbelleği veya domain deposunu zehirlemesini önler.
    now += PUBLIC_HOLIDAYS_CACHE_MS + 1000;
    mode = "hold";
    const staleInFlight = source.get();
    source.reset();
    resetPublicHolidayCatalog();
    mode = "ok";
    const freshAfterReset = await source.get();
    expect(freshAfterReset.revision).toBe(newerRevisionCatalog.revision);
    release(Response.json(olderRevisionCatalog));
    await staleInFlight;
    expect(getPublicHolidayCatalog().revision).toBe(newerRevisionCatalog.revision);
  } finally {
    resetPublicHolidaysCache();
    resetPublicHolidayCatalog();
    console.warn = previousWarn;
  }
});
