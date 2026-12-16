import { expect, test } from "bun:test";
import { REPORT_ACCESS } from "@/domain/rules/report-access";
import { createClosedWeekCache, isClosedWeek } from "./closed-week-cache";
import { createPdksLifecycle } from "./pdks-lifecycle";

const aliceSessionKey = `notif:${"a".repeat(64)}:9999999999999`;
const aliceNotification = { accountId: "a".repeat(64), expiresAt: 9_999_999_999_999 };
const bobNotification = { accountId: "b".repeat(64), expiresAt: 9_999_999_999_999 };

const sampleResponse = (
  week: string,
  fetchedAt = "2026-12-01T10:00:00.000Z",
  notificationSession: { accountId: string; expiresAt: number } | null = aliceNotification,
) => ({
  person: { id: REPORT_ACCESS.person, name: "Örnek", title: "", unit: "" },
  from: week,
  to: week === "2026-11-23" ? "2026-11-29" : week === "2026-11-16" ? "2026-11-22" : "2026-11-15",
  fetchedAt,
  ...(notificationSession ? { notificationSession } : {}),
  passages: [{ date: week, time: "09:00:00", direction: "in" }],
});

test("createClosedWeekCache TTL, saat sıçraması, LRU sınırı ve oturum ayrımını korur", () => {
  let time = 1_000_000;
  const cache = createClosedWeekCache({ ttlMs: 60_000, maxEntries: 2, now: () => time });

  expect(isClosedWeek("2026-11-23", "2026-11-30")).toBe(true);
  expect(isClosedWeek("2026-11-25", "2026-11-30")).toBe(false);
  expect(isClosedWeek("2026-11-30", "2026-11-30")).toBe(false);
  expect(isClosedWeek("2026-12-07", "2026-11-30")).toBe(false);

  const w1 = sampleResponse("2026-11-09");
  const w2 = sampleResponse("2026-11-16");
  const w3 = sampleResponse("2026-11-23");

  // null oturum kimliği asla önbelleğe yazılmaz ve okunmaz.
  cache.set("2026-11-09", null, w1 as any, w1);
  expect(cache.get("2026-11-09", aliceSessionKey)).toBeNull();
  expect(cache.get("2026-11-09", null)).toBeNull();

  cache.set("2026-11-09", aliceSessionKey, w1 as any, w1);
  cache.set("2026-11-16", aliceSessionKey, w2 as any, w2);
  // w1 okunduğunda LRU sırası yenilenir; w3 eklenince en eski olan w2 düşer.
  expect(cache.get("2026-11-09", aliceSessionKey)?.report.from).toBe("2026-11-09");
  cache.set("2026-11-23", aliceSessionKey, w3 as any, w3);
  expect(cache.get("2026-11-16", aliceSessionKey)).toBeNull();
  expect(cache.get("2026-11-09", aliceSessionKey)).not.toBeNull();

  // Daha eski fetchedAt değerine sahip yanıt yeniyi ezmez.
  const olderW3 = sampleResponse("2026-11-23", "2026-12-01T08:00:00.000Z");
  cache.set("2026-11-23", aliceSessionKey, olderW3 as any, olderW3);
  expect(cache.get("2026-11-23", aliceSessionKey)?.report.fetchedAt).toBe("2026-12-01T10:00:00.000Z");

  // Farklı oturum anahtarı önbelleği paylaşmaz ve temizler.
  expect(cache.get("2026-11-09", `plan:${"a".repeat(64)}`)).toBeNull();

  // Geri saat sıçraması kaydı düşürür.
  time -= 1;
  expect(cache.get("2026-11-23", aliceSessionKey)).toBeNull();

  // TTL dolunca kayıt düşer.
  cache.set("2026-11-23", aliceSessionKey, w3 as any, w3);
  time += 60_000;
  expect(cache.get("2026-11-23", aliceSessionKey)).toBeNull();

  // İstanbul günü değiştiğinde (gece yarısı geçişinde) TTL dolmasa bile bayat pofiNotes kalmaması için kayıt düşer.
  const evening = Date.parse("2026-11-30T23:55:00+03:00");
  time = evening;
  cache.set("2026-11-23", aliceSessionKey, w3 as any, w3);
  time = evening + 10_000;
  expect(cache.get("2026-11-23", aliceSessionKey)).not.toBeNull();
  time = Date.parse("2026-12-01T00:01:00+03:00");
  expect(cache.get("2026-11-23", aliceSessionKey)).toBeNull();
});

test("createPdksLifecycle kapanmış haftayı önbellekler, önceki haftayı ön yükler ve bypassCache ile tazeler", async () => {
  (globalThis as { window?: unknown }).window ??= {};
  const currentWeek = "2026-11-30";
  const calls: string[] = [];
  let failPrefetch = false;

  const lifecycle = createPdksLifecycle({
    fetchImpl: (async (input: RequestInfo | URL) => {
      const url = String(input);
      calls.push(url);
      const from = new URL(url, "http://127.0.0.1").searchParams.get("from")!;
      if (failPrefetch && from === "2026-11-09") {
        throw new Error("network error");
      }
      return Response.json(sampleResponse(from));
    }) as typeof fetch,
  });

  const loadedWeeks: string[] = [];
  const handlers = {
    started: () => {},
    loaded: (report: { from: string }) => loadedWeeks.push(report.from),
    failed: (error: unknown) => { throw error; },
  };

  // İlk kapanmış hafta ağdan gelir ve önbelleğe alınır.
  await lifecycle.loadReport("2026-11-23", null, handlers, { currentWeek });
  expect(loadedWeeks).toEqual(["2026-11-23"]);
  expect(calls).toHaveLength(1);

  // Bir önceki hafta arka planda ön yüklenir; sonraki geçişte ağ isteği atılmaz.
  await lifecycle.prefetchClosedWeek("2026-11-16", null, currentWeek);
  expect(calls).toHaveLength(2);

  await lifecycle.loadReport("2026-11-16", null, handlers, { currentWeek });
  expect(loadedWeeks).toEqual(["2026-11-23", "2026-11-16"]);
  expect(calls).toHaveLength(2);

  // bypassCache=true ile kullanıcı yenilemesinde yeniden istek atılır.
  await lifecycle.loadReport("2026-11-16", null, handlers, { bypassCache: true, currentWeek });
  expect(calls).toHaveLength(3);

  // Güncel hafta önbelleğe alınmaz ve ön yüklenmez.
  await lifecycle.prefetchClosedWeek(currentWeek, null, currentWeek);
  expect(calls).toHaveLength(3);

  // Ön yükleme hatası sessizdir.
  failPrefetch = true;
  await lifecycle.prefetchClosedWeek("2026-11-09", null, currentWeek);
  expect(calls).toHaveLength(4);

  // invalidate() önbelleği temizler.
  lifecycle.invalidate();
  await lifecycle.loadReport("2026-11-23", null, handlers, { currentWeek });
  expect(calls).toHaveLength(5);
});

test("Web modunda çıkış veya hesap değişiminde eski hesabın kapanmış hafta önbelleği sızmaz", async () => {
  (globalThis as { window?: unknown }).window ??= {};
  const currentWeek = "2026-11-30";
  const previousFetch = globalThis.fetch;
  let sessionBody: Record<string, unknown> = { connected: true, notificationSession: aliceNotification };
  let activeReportUser = aliceNotification;
  let reportCalls = 0;

  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.startsWith("/api/session")) return Response.json(sessionBody);
    throw new Error(`unexpected global fetch ${url}`);
  }) as unknown as typeof fetch;

  try {
    const lifecycle = createPdksLifecycle({
      fetchImpl: (async (input: RequestInfo | URL) => {
        reportCalls++;
        const from = new URL(String(input), "http://127.0.0.1").searchParams.get("from")!;
        return Response.json({
          ...sampleResponse(from, "2026-12-01T10:00:00.000Z", activeReportUser),
          person: {
            id: REPORT_ACCESS.person,
            name: activeReportUser.accountId === aliceNotification.accountId ? "Alice" : "Bob",
            title: "",
            unit: "",
          },
        });
      }) as typeof fetch,
    });

    const loadedNames: string[] = [];
    const handlers = {
      started: () => {},
      loaded: (report: { person: { name: string } }) => loadedNames.push(report.person.name),
      failed: (error: unknown) => { throw error; },
    };

    await lifecycle.checkSession(undefined, {
      started: () => {},
      checked: () => {},
      failed: (e) => { throw e; },
    });
    await lifecycle.loadReport("2026-11-23", null, handlers, { currentWeek });
    expect(loadedNames).toEqual(["Alice"]);
    expect(reportCalls).toBe(1);

    // Aynı hesap önbellekten okunur.
    await lifecycle.loadReport("2026-11-23", null, handlers, { currentWeek });
    expect(reportCalls).toBe(1);

    // Başka kullanıcı bağlandığında checkSession önbelleği temizler.
    sessionBody = { connected: true, notificationSession: bobNotification };
    activeReportUser = bobNotification;
    await lifecycle.checkSession(undefined, {
      started: () => {},
      checked: () => {},
      failed: (e) => { throw e; },
    });
    await lifecycle.loadReport("2026-11-23", null, handlers, { currentWeek });
    expect(loadedNames).toEqual(["Alice", "Alice", "Bob"]);
    expect(reportCalls).toBe(2);

    // Çıkışta da önbellek temizlenir.
    sessionBody = { connected: false };
    await lifecycle.checkSession(undefined, {
      started: () => {},
      checked: () => {},
      failed: (e) => { throw e; },
    });
    sessionBody = { connected: true, notificationSession: bobNotification };
    await lifecycle.checkSession(undefined, {
      started: () => {},
      checked: () => {},
      failed: (e) => { throw e; },
    });
    await lifecycle.loadReport("2026-11-23", null, handlers, { currentWeek });
    expect(reportCalls).toBe(3);
  } finally {
    globalThis.fetch = previousFetch;
  }
});

test("pendingSession uçuşta iken loadReport önbellekten erken dönüşle oturum kontrolünü bozmaz ve yavaş prefetch iptal edilir", async () => {
  (globalThis as { window?: unknown }).window ??= {};
  const currentWeek = "2026-11-30";
  const previousFetch = globalThis.fetch;
  let releaseSession!: (res: Response) => void;
  let releasePrefetch: ((res: Response) => void) | undefined;
  let holdNext16Prefetch = false;
  let checkedCount = 0;

  globalThis.fetch = (async () => new Promise<Response>((resolve) => {
    releaseSession = resolve;
  })) as unknown as typeof fetch;

  try {
    const lifecycle = createPdksLifecycle({
      fetchImpl: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const from = new URL(String(input), "http://127.0.0.1").searchParams.get("from")!;
        if (from === "2026-11-16" && holdNext16Prefetch) {
          holdNext16Prefetch = false;
          return new Promise<Response>((resolve, reject) => {
            releasePrefetch = resolve;
            init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
          });
        }
        return Response.json(sampleResponse(from, "2026-12-01T12:00:00.000Z"));
      }) as typeof fetch,
    });

    const loaded: string[] = [];
    const handlers = {
      started: () => {},
      loaded: (report: { from: string; fetchedAt: string }) => loaded.push(`${report.from}@${report.fetchedAt}`),
      failed: (error: unknown) => { throw error; },
    };

    // Ön belleği doldur ve 16 Kasım için yavaş prefetch başlat.
    await lifecycle.loadReport("2026-11-23", null, handlers, { currentWeek });
    holdNext16Prefetch = true;
    const slowPrefetch = lifecycle.prefetchClosedWeek("2026-11-16", null, currentWeek);
    // Aynı hafta için bypassCache yüklemesi yavaş prefetch'i iptal etmeli.
    await lifecycle.loadReport("2026-11-16", null, handlers, { bypassCache: true, currentWeek });
    releasePrefetch?.(Response.json(sampleResponse("2026-11-16", "2026-12-01T01:00:00.000Z")));
    await slowPrefetch;
    loaded.length = 0;
    await lifecycle.loadReport("2026-11-16", null, handlers, { currentWeek });
    expect(loaded).toEqual(["2026-11-16@2026-12-01T12:00:00.000Z"]);

    // pendingSession uçuşta iken cache hit olmaz; checkSession tamamlanır.
    const sessionPromise = lifecycle.checkSession(undefined, {
      started: () => {},
      checked: () => { checkedCount++; },
      failed: (e) => { throw e; },
    });
    await lifecycle.loadReport("2026-11-23", null, {
      started: () => {},
      loaded: () => {},
      failed: () => {},
    }, { currentWeek });
    releaseSession(Response.json({ connected: true, notificationSession: aliceNotification }));
    await sessionPromise;
    expect(checkedCount).toBe(0); // loadReport ağa çıktığı için eski check'i geçersiz kıldı; cache'ten erken kesmedi
  } finally {
    globalThis.fetch = previousFetch;
  }
});
