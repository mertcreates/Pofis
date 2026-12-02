import { expect, spyOn, test } from "bun:test";
import { NextRequest } from "next/server";
import { GET } from "../app/api/meals/image/route";
import * as mealImages from "./meal-images";
import { createMealImageResolver } from "./meal-images";
import { PdksError } from "./pdks.js";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("yerel katalogdaki yemekler ve genel kalemler sıfır ağ isteği ile çözülür", async () => {
  let fetchCalls = 0;
  const resolve = createMealImageResolver(async () => {
    fetchCalls++;
    throw new Error("Ağ isteği beklenmiyordu");
  });

  const localHit = await resolve("K.Lahana Salata");
  expect(localHit?.source).toBe("local");
  expect(localHit?.src).toMatch(/^\/meals\/.*\.webp$/u);

  expect(await resolve("İçecek")).toBeNull();
  expect(await resolve("Meyve")).toBeNull();
  expect(await resolve("  ")).toBeNull();
  expect(fetchCalls).toBe(0);
});

test("yerelde olmayan yemek Wikipedia + Commons üzerinden çözülür, önbelleğe alınır ve eşzamanlı istekleri birleştirir", async () => {
  let now = Date.parse("2026-12-02T09:00:00Z");
  const urls: string[] = [];
  const resolve = createMealImageResolver(async (url) => {
    urls.push(url.toString());
    if (url.hostname === "tr.wikipedia.org") {
      return jsonResponse({
        query: {
          pages: [
            {
              title: "Alinazik kebabı",
              pageimage: "Alinazik.jpg",
              thumbnail: { source: "https://thumb.example/330px-Alinazik.jpg" },
              extract: "Alinazik kebabı Türk mutfağında közlenmiş patlıcanla yapılan bir kebaptır.",
            },
          ],
        },
      });
    }
    return jsonResponse({
      query: {
        pages: [
          {
            title: "File:Alinazik.jpg",
            imageinfo: [
              {
                thumburl: "https://commons.example/330px-Alinazik.jpg",
                descriptionurl: "https://commons.wikimedia.org/wiki/File:Alinazik.jpg",
                extmetadata: {
                  LicenseShortName: { value: "CC BY-SA 4.0" },
                  LicenseUrl: { value: "https://creativecommons.org/licenses/by-sa/4.0" },
                  Artist: { value: "<span>Ornek Yazar</span>" },
                },
              },
            ],
          },
        ],
      },
    });
  }, () => now);

  const [first, second] = await Promise.all([
    resolve("Alinazik Kebabı"),
    resolve("alinazik kebabı"),
  ]);
  expect(first).toEqual({
    source: "web",
    src: "https://commons.example/330px-Alinazik.jpg",
    wikiTitle: "Alinazik kebabı",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0",
    artist: "Ornek Yazar",
    attributionUrl: "https://commons.wikimedia.org/wiki/File:Alinazik.jpg",
  });
  expect(second).toEqual(first);
  expect(urls).toHaveLength(2);

  // Cache hit within 24h makes no new fetch calls.
  await resolve("Alinazik Kebabı");
  expect(urls).toHaveLength(2);

  // After 24h TTL expires, it fetches again.
  now += 24 * 60 * 60 * 1000 + 1;
  await resolve("Alinazik Kebabı");
  expect(urls).toHaveLength(4);
});

test("özgür olmayan lisans, anlam ayrımı, alakasız sayfa ve ağ hatasında sessizce null döner", async () => {
  const nonFree = createMealImageResolver(async (url) => {
    if (url.hostname === "tr.wikipedia.org") {
      return jsonResponse({
        query: {
          pages: [
            {
              title: "Özel Yemek X",
              pageimage: "Ozel_X.jpg",
              thumbnail: { source: "https://thumb.example/x.jpg" },
              extract: "Özel Yemek X bir yemektir.",
            },
          ],
        },
      });
    }
    return jsonResponse({
      query: {
        pages: [
          {
            title: "File:Ozel_X.jpg",
            missing: true,
          },
        ],
      },
    });
  });
  expect(await nonFree("Özel Yemek X")).toBeNull();

  const disambig = createMealImageResolver(async () =>
    jsonResponse({
      query: {
        pages: [
          {
            title: "Özel Yemek Y",
            pageprops: { disambiguation: "" },
            pageimage: "Disambig.jpg",
            thumbnail: { source: "https://thumb.example/d.jpg" },
            extract: "Yemek terimi anlam ayrımı.",
          },
        ],
      },
    }),
  );
  expect(await disambig("Özel Yemek Y")).toBeNull();

  const irrelevant = createMealImageResolver(async () =>
    jsonResponse({
      query: {
        pages: [
          {
            title: "Bilinmeyen Şarkıcı",
            pageimage: "Singer.jpg",
            thumbnail: { source: "https://thumb.example/s.jpg" },
            extract: "Türk pop şarkıcısı ve albüm yapımcısıdır.",
          },
        ],
      },
    }),
  );
  expect(await irrelevant("Bilinmeyen Şarkıcı")).toBeNull();

  let failingCalls = 0;
  const failing = createMealImageResolver(async () => {
    failingCalls++;
    throw new Error("network timeout");
  });
  expect(await failing("Yeni Nadir Yemek")).toBeNull();
  // Transient failures do not poison the miss cache.
  expect(await failing("Yeni Nadir Yemek")).toBeNull();
  expect(failingCalls).toBe(2);
});

test("GET /api/meals/image oturum, girdi doğrulama ve iptal kontrolünü uygular", async () => {
  const symbol = Symbol.for("pofis.session-manager:account-key-v3");
  const globals = globalThis as typeof globalThis & Record<symbol, unknown>;
  const previous = globals[symbol];
  let active = true;
  const started = Promise.withResolvers<void>();
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof mealImages.resolveMealImage>>>();

  const spy = spyOn(mealImages, "resolveMealImage");
  globals[symbol] = {
    sessionFor: async (request: NextRequest) => {
      return request.cookies.get("fixture-account")?.value
        ? { client: { self: { accountKey: "a".repeat(64) } } }
        : null;
    },
    disconnect: async () => {},
    assertActive: () => {
      if (!active) throw new PdksError("Fixture session expired", "SESSION_EXPIRED", 401);
    },
  };

  try {
    expect((await GET(new NextRequest("http://localhost/api/meals/image?name=Lahmacun"))).status).toBe(401);
    expect(spy).not.toHaveBeenCalled();

    const makeAuthReq = (query: string) =>
      new NextRequest(`http://localhost/api/meals/image${query}`, {
        headers: { Cookie: "fixture-account=ok" },
      });

    expect((await GET(makeAuthReq(""))).status).toBe(400);
    expect((await GET(makeAuthReq("?name=%20%20"))).status).toBe(400);
    expect((await GET(makeAuthReq(`?name=${"a".repeat(121)}`))).status).toBe(400);

    const mockImage = {
      source: "local" as const,
      src: "/meals/lahmacun.webp",
      assetId: "lahmacun",
      wikiTitle: "Lahmacun",
      license: "CC BY-SA 3.0",
      licenseUrl: null,
      artist: null,
      attributionUrl: null,
    };
    spy.mockResolvedValueOnce(mockImage);
    const okRes = await GET(makeAuthReq("?name=Lahmacun"));
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("cache-control")).toBe("no-store");
    expect(await okRes.json()).toEqual({ image: mockImage });

    // Session revoked while awaiting image resolution must return 401.
    spy.mockImplementationOnce(() => {
      started.resolve();
      return pending.promise;
    });
    const slowPromise = GET(makeAuthReq("?name=YeniYemek"));
    await started.promise;
    active = false;
    pending.resolve(null);
    const revokedRes = await slowPromise;
    expect(revokedRes.status).toBe(401);
  } finally {
    spy.mockRestore();
    globals[symbol] = previous;
  }
});
