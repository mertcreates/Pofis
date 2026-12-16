import { expect, spyOn, test } from "bun:test";
import { NextRequest } from "next/server";
import { GET } from "../app/api/meals/image/route";
import * as mealImages from "./meal-images";
import {
  MEAL_IMAGE_UPSTREAM_BACKOFF_MS,
  MEAL_IMAGE_USER_AGENT,
  createMealImageResolver,
} from "./meal-images";
import { clearWebMealImageCacheForTests, resolveWebMealImage } from "@/data/use-meal-images";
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

  const suzmeHit = await resolve("Süzme Mercimek");
  expect(suzmeHit?.source).toBe("local");
  expect(suzmeHit?.src).toBe("/meals/mercimek-corba.webp");

  expect(await resolve("İçecek")).toBeNull();
  expect(await resolve("Meyve")).toBeNull();
  expect(await resolve("  ")).toBeNull();
  expect(fetchCalls).toBe(0);
});

test("yerelde olmayan yemek Wikipedia + Commons üzerinden çözülür, önbelleğe alınır ve eşzamanlı istekleri birleştirir", async () => {
  let now = Date.parse("2026-12-02T09:00:00Z");
  const urls: string[] = [];
  const agents: string[] = [];
  const resolve = createMealImageResolver(async (url, init) => {
    urls.push(url.toString());
    agents.push(String((init.headers as Record<string, string>)?.["User-Agent"] ?? ""));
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
  expect(agents).toEqual([MEAL_IMAGE_USER_AGENT, MEAL_IMAGE_USER_AGENT]);
  expect(MEAL_IMAGE_USER_AGENT).toBe(
    "Pofis/1.5 (meal-image-fallback; +https://pofis.app; https://github.com/mertcreates/Pofis)",
  );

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

  const rawPlant = createMealImageResolver(async () =>
    jsonResponse({
      query: {
        pages: [
          {
            title: "Mercimek",
            pageimage: "Lentils.jpg",
            thumbnail: { source: "https://thumb.example/lentils.jpg" },
            extract:
              "Mercimek (Lens culinaris), baklagiller (Fabaceae) familyasından tek yıllık bir kültür bitkisidir. Tohumları çorba ve yemeklerde kullanılır.",
          },
        ],
      },
    }),
  );
  expect(await rawPlant("Nadir Mercimek Denemesi")).toBeNull();

  let clock = 1_700_000_000_000;
  let failingCalls = 0;
  let failureMode: "timeout" | "429" | "ok" = "timeout";
  const failing = createMealImageResolver(async () => {
    failingCalls++;
    if (failureMode === "429") {
      return new Response("rate limited", { status: 429, headers: { "Retry-After": "900" } });
    }
    if (failureMode === "ok") {
      return jsonResponse({ query: { pages: [{ title: "Yeni Nadir Yemek", missing: true }] } });
    }
    throw new Error("network timeout");
  }, () => clock);

  expect(MEAL_IMAGE_UPSTREAM_BACKOFF_MS).toEqual([5 * 60 * 1000, 15 * 60 * 1000, 30 * 60 * 1000]);
  expect(await failing("Yeni Nadir Yemek")).toBeNull();
  expect(failingCalls).toBe(1);

  // İlk hatadan sonra 5 dakikalık devre kesici içinde Wikimedia tekrar aranmaz.
  clock += 4 * 60 * 1000;
  expect(await failing("Başka Nadir Yemek")).toBeNull();
  expect(failingCalls).toBe(1);

  // 5 dakika sonra 429 Retry-After (900 sn = 15 dk) ile 15 dakika engellenir.
  clock += 60 * 1000;
  failureMode = "429";
  expect(await failing("Yeni Nadir Yemek")).toBeNull();
  expect(failingCalls).toBe(2);

  clock += 14 * 60 * 1000;
  expect(await failing("Yeni Nadir Yemek")).toBeNull();
  expect(failingCalls).toBe(2);

  // Backoff süresi dolduktan sonra toparlanır ve miss önbelleği zehirlenmez.
  clock += 60 * 1000;
  failureMode = "ok";
  expect(await failing("Yeni Nadir Yemek")).toBeNull();
  expect(failingCalls).toBe(3);
});

test("resolveWebMealImage istemci hata soğumasını uygular ve süre dolunca önbelleği zehirlemeden dener", async () => {
  clearWebMealImageCacheForTests();
  try {
    let clock = 1_700_000_000_000;
    let calls = 0;
    let fail = true;
    const fetcher = (async () => {
      calls++;
      if (fail) return new Response("error", { status: 503 });
      return jsonResponse({ image: null });
    }) as unknown as typeof fetch;

    expect(await resolveWebMealImage("Nadir Bir Yemek", fetcher, undefined, () => clock)).toBeNull();
    expect(calls).toBe(1);

    clock += 4 * 60 * 1000;
    expect(await resolveWebMealImage("Nadir Bir Yemek", fetcher, undefined, () => clock)).toBeNull();
    expect(calls).toBe(1);

    clock += 60 * 1000;
    fail = false;
    expect(await resolveWebMealImage("Nadir Bir Yemek", fetcher, undefined, () => clock)).toBeNull();
    expect(calls).toBe(2);
  } finally {
    clearWebMealImageCacheForTests();
  }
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
