import { expect, test } from "bun:test";
import { GET } from "./route";
import {
  BUNDLED_PUBLIC_HOLIDAY_CATALOG,
  getPublicHolidayCatalog,
  parsePublicHolidayCatalog,
  resetPublicHolidayCatalog,
} from "@/domain/rules/public-holidays";
import {
  PUBLIC_HOLIDAYS_URL,
  createPublicHolidaysSource,
  resetPublicHolidaysCache,
} from "@/server/public-holidays";

const newerRevisionCatalog = parsePublicHolidayCatalog({
  ...BUNDLED_PUBLIC_HOLIDAY_CATALOG,
  revision: BUNDLED_PUBLIC_HOLIDAY_CATALOG.revision + 1,
  updatedAt: "2027-02-20",
  years: [2026, 2027, 2028],
  holidays: [
    ...BUNDLED_PUBLIC_HOLIDAY_CATALOG.holidays.filter((h) => h.date !== "2027-03-08"),
    { date: "2027-03-08", name: "Ramazan İdari İzni (Arife)", kind: "full" as const },
    { date: "2027-03-12", name: "Ramazan İdari İzni", kind: "full" as const },
    { date: "2028-01-01", name: "Yılbaşı", kind: "full" as const },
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
  ],
};

test("uzaktan gelen güncel resmî tatil kataloğu kullanılır; eski, bozuk veya erişilemeyen yanıtta paket korunur", async () => {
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

test("resmî tatil kaynağı TTL içinde önbellekten döner, eşzamanlı istekleri birleştirir ve son geçerli kataloğu korur", async () => {
  const previousWarn = console.warn;
  const warnings: unknown[][] = [];
  console.warn = (...args) => {
    warnings.push(args);
  };

  try {
    let now = 1_700_000_000_000;
    let calls = 0;
    let release!: (response: Response) => void;
    let mode: "hold" | "ok" | "fail" = "hold";

    const source = createPublicHolidaysSource(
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
        return Promise.resolve(Response.json(newerRevisionCatalog));
      },
      () => now,
    );

    const first = source.get();
    const second = source.get();
    expect(calls).toBe(1);
    release(Response.json(newerRevisionCatalog));
    const [firstResult, secondResult] = await Promise.all([first, second]);
    expect(firstResult.revision).toBe(newerRevisionCatalog.revision);
    expect(secondResult.revision).toBe(newerRevisionCatalog.revision);

    // TTL içinde yeniden ağ isteği yapılmaz.
    now += 10 * 60 * 1000;
    mode = "ok";
    expect((await source.get()).revision).toBe(newerRevisionCatalog.revision);
    expect(calls).toBe(1);

    // TTL dolduktan sonraki geçici ağ hatasında son bilinen geçerli katalog korunur ve hata önbelleklenmez.
    now += 6 * 60 * 1000;
    mode = "fail";
    expect((await source.get()).revision).toBe(newerRevisionCatalog.revision);
    expect(calls).toBe(2);
    expect(warnings).toHaveLength(1);

    mode = "ok";
    expect((await source.get()).revision).toBe(newerRevisionCatalog.revision);
    expect(calls).toBe(3);

    // reset() çağrısı uçuşta olan eski yanıtın yeni önbelleği veya domain deposunu zehirlemesini önler.
    now += 20 * 60 * 1000;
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
