import { expect, test } from "bun:test";
import { NextRequest } from "next/server";
import { CookieJar } from "tough-cookie";
import { GET } from "@/app/api/annual-leave/route";
import { POST } from "@/app/api/annual-leave/connect/route";
import { createDemoAnnualLeaveData } from "@/demo/annual-leave";
import { AnnualLeaveError } from "./annual-leave/contract";
import { createAnnualLeaveSourceStore } from "./annual-leave/source-store";
import { deriveAccountKey, PDKS_ORIGIN } from "./pdks.js";
import { createSessionManager, SESSION_COOKIE } from "./session-manager.js";

function withGlobalManager(manager: unknown, fn: () => Promise<void>) {
  const symbol = Symbol.for("pofis.session-manager:account-key-v3");
  const globals = globalThis as typeof globalThis & Record<symbol, unknown>;
  const previous = globals[symbol];
  globals[symbol] = manager;
  return fn().finally(() => {
    globals[symbol] = previous;
  });
}

function makePdksClientFactory() {
  return (() => ({
    origin: PDKS_ORIGIN,
    jar: new CookieJar(),
    self: null as null | Record<string, string>,
    lastRequestAt: Date.now(),
    async login(username: string) {
      this.self = {
        id: "self",
        name: "MERT ERCAN",
        accountKey: deriveAccountKey(PDKS_ORIGIN, username),
      };
    },
    async run<T>(action: () => Promise<T>) {
      return action();
    },
  })) as never;
}

test("GET ve POST /api/annual-leave oturumsuz istekte 401 SESSION_EXPIRED döner", async () => {
  const manager = createSessionManager({ createClient: makePdksClientFactory() });
  await withGlobalManager(manager, async () => {
    const getRes = await GET(new NextRequest("http://localhost/api/annual-leave"));
    expect(getRes.status).toBe(401);
    expect(await getRes.json()).toMatchObject({ code: "SESSION_EXPIRED" });

    const postRes = await POST(
      new NextRequest("http://localhost/api/annual-leave/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: "secret" }),
      }),
    );
    expect(postRes.status).toBe(401);
    expect(await postRes.json()).toMatchObject({ code: "SESSION_EXPIRED" });
  });
});

test("KKYS bağlantısı ve hataları PDKS oturumundan tamamen yalıtılmıştır", async () => {
  const sample = createDemoAnnualLeaveData("2026-12-15");
  let kkysExpired = false;
  let kkysPasswordReject = false;
  let lastSignal: AbortSignal | undefined;

  const manager = createSessionManager({
    createClient: makePdksClientFactory(),
    annualLeaveSourceStore: createAnnualLeaveSourceStore(null),
    createAnnualLeaveProvider: (source) => {
      const provider = {
        source,
        signal: undefined as AbortSignal | undefined,
        async login(_username: string, password: string) {
          if (kkysPasswordReject || password !== "kkys-secret") {
            throw new AnnualLeaveError("Kimlik doğrulanamadı", "LEAVE_AUTH_FAILED", 401);
          }
          kkysExpired = false;
        },
        async fetchAnnualLeave() {
          lastSignal = provider.signal;
          if (kkysExpired) {
            throw new AnnualLeaveError("Oturum süresi doldu", "LEAVE_SESSION_EXPIRED", 401);
          }
          return sample;
        },
      };
      return provider;
    },
  });

  const sessionId = await manager.connect({
    username: "mert.ercan@trt.net.tr",
    password: "pdks-password",
  });
  const cookieHeader = `${SESSION_COOKIE}=${sessionId}`;

  await withGlobalManager(manager, async () => {
    // Başlangıçta KKYS bağlı değil, ancak PDKS oturumu loginName bildiğinden requiresUsername: false
    const initial = await GET(
      new NextRequest("http://localhost/api/annual-leave", {
        headers: { Cookie: cookieHeader },
      }),
    );
    expect(initial.status).toBe(200);
    expect(initial.headers.get("cache-control")).toBe("no-store");
    expect(await initial.json()).toEqual({
      connected: false,
      reason: "not-connected",
      requiresUsername: false,
    });

    // Farklı kullanıcı adı verilirse 403 LEAVE_ACCOUNT_MISMATCH döner ve PDKS oturumu korunur
    const mismatch = await POST(
      new NextRequest("http://localhost/api/annual-leave/connect", {
        method: "POST",
        headers: { Cookie: cookieHeader, "Content-Type": "application/json" },
        body: JSON.stringify({ username: "baska.kullanici", password: "kkys-secret" }),
      }),
    );
    expect(mismatch.status).toBe(403);
    expect(await mismatch.json()).toMatchObject({ code: "LEAVE_ACCOUNT_MISMATCH" });

    // Yanlış parola 401 LEAVE_AUTH_FAILED döner ve PDKS oturumunu kapatmaz
    kkysPasswordReject = true;
    const wrongPass = await POST(
      new NextRequest("http://localhost/api/annual-leave/connect", {
        method: "POST",
        headers: { Cookie: cookieHeader, "Content-Type": "application/json" },
        body: JSON.stringify({ password: "wrong" }),
      }),
    );
    expect(wrongPass.status).toBe(401);
    expect(await wrongPass.json()).toMatchObject({ code: "LEAVE_AUTH_FAILED" });
    expect(
      await manager.sessionFor({
        cookies: { get: (name: string) => (name === SESSION_COOKIE ? { value: sessionId } : undefined) },
      }),
    ).not.toBeNull();

    // Doğru parolayla yalnız loginName üzerinden bağlanır
    kkysPasswordReject = false;
    const okConnect = await POST(
      new NextRequest("http://localhost/api/annual-leave/connect", {
        method: "POST",
        headers: { Cookie: cookieHeader, "Content-Type": "application/json" },
        body: JSON.stringify({ password: "kkys-secret" }),
      }),
    );
    expect(okConnect.status).toBe(200);
    expect(await okConnect.json()).toEqual({ connected: true, data: sample });

    // Kaynak oturumu düşerse GET 200 { connected: false, reason: "source-session-expired" } döner ve PDKS yaşar
    kkysExpired = true;
    const expiredGet = await GET(
      new NextRequest("http://localhost/api/annual-leave", {
        headers: { Cookie: cookieHeader },
      }),
    );
    expect(expiredGet.status).toBe(200);
    expect(await expiredGet.json()).toEqual({
      connected: false,
      reason: "source-session-expired",
      requiresUsername: false,
    });
    expect(
      await manager.sessionFor({
        cookies: { get: (name: string) => (name === SESSION_COOKIE ? { value: sessionId } : undefined) },
      }),
    ).not.toBeNull();

    // Yeniden bağlandıktan sonra PDKS çıkışı KKYS sinyalini iptal eder
    await POST(
      new NextRequest("http://localhost/api/annual-leave/connect", {
        method: "POST",
        headers: { Cookie: cookieHeader, "Content-Type": "application/json" },
        body: JSON.stringify({ password: "kkys-secret" }),
      }),
    );
    const signalBeforeDisconnect = lastSignal;
    expect(signalBeforeDisconnect?.aborted).toBe(false);
    await manager.disconnect(new NextRequest("http://localhost/api/session", { headers: { Cookie: cookieHeader } }));
    expect(signalBeforeDisconnect?.aborted).toBe(true);
  });
});

test("diskten geri yüklenen oturumlarda uzantısız loginName accountKey ile doğrulanıp yalnız şifre ister; eski/uyumsuz kayıtta yedek yol çalışır", async () => {
  const sample = createDemoAnnualLeaveData("2026-12-15");
  const records = new Map<string, Record<string, unknown>>();
  const storage = {
    read: async (id: string) => structuredClone(records.get(id) || null),
    save: async (id: string, record: Record<string, unknown>) => {
      records.set(id, structuredClone(record));
    },
    remove: async (id: string) => {
      records.delete(id);
    },
  } as never;

  const firstManager = createSessionManager({
    storage,
    createClient: makePdksClientFactory(),
  });
  const sessionId = await firstManager.connect({
    username: "mert.ercan@trt.net.tr",
    password: "pdks-password",
  });
  expect(records.get(sessionId)?.loginName).toBe("mert.ercan");
  expect(JSON.stringify(records.get(sessionId))).not.toContain("pdks-password");

  const providerCalls: Array<{ username: string; password: string }> = [];
  const createAnnualLeaveProvider = (source: "kkys" | "aa-portal") => ({
    source,
    signal: undefined as AbortSignal | undefined,
    async login(username: string, password: string) {
      providerCalls.push({ username, password });
    },
    async fetchAnnualLeave() {
      return sample;
    },
  });

  // 1. Yeni oturum diskten yüklendiğinde requiresUsername: false döner ve yalnız şifre ile bağlanır.
  const restoredManager = createSessionManager({
    storage,
    createClient: makePdksClientFactory(),
    annualLeaveSourceStore: createAnnualLeaveSourceStore(null),
    createAnnualLeaveProvider,
  });

  await withGlobalManager(restoredManager, async () => {
    const res = await GET(
      new NextRequest("http://localhost/api/annual-leave", {
        headers: { Cookie: `${SESSION_COOKIE}=${sessionId}` },
      }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      connected: false,
      reason: "not-connected",
      requiresUsername: false,
    });

    const connectRes = await POST(
      new NextRequest("http://localhost/api/annual-leave/connect", {
        method: "POST",
        headers: {
          Cookie: `${SESSION_COOKIE}=${sessionId}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ password: "kkys-secret" }),
      }),
    );
    expect(connectRes.status).toBe(200);
    expect(await connectRes.json()).toEqual({ connected: true, data: sample });
    expect(providerCalls).toEqual([{ username: "mert.ercan", password: "kkys-secret" }]);
  });

  // 2. Eski (loginName içermeyen) veya accountKey ile uyuşmayan loginName taşıyan kayıtlarda güvenli yedek yol devreye girer.
  for (const mutatedLoginName of [undefined, "baska.kullanici"]) {
    const record = structuredClone(records.get(sessionId)!);
    if (mutatedLoginName === undefined) delete record.loginName;
    else record.loginName = mutatedLoginName;
    records.set(sessionId, record);

    const legacyRestored = createSessionManager({
      storage,
      createClient: makePdksClientFactory(),
      annualLeaveSourceStore: createAnnualLeaveSourceStore(null),
      createAnnualLeaveProvider,
    });

    await withGlobalManager(legacyRestored, async () => {
      const res = await GET(
        new NextRequest("http://localhost/api/annual-leave", {
          headers: { Cookie: `${SESSION_COOKIE}=${sessionId}` },
        }),
      );
      expect(await res.json()).toEqual({
        connected: false,
        reason: "not-connected",
        requiresUsername: true,
      });

      const connectRes = await POST(
        new NextRequest("http://localhost/api/annual-leave/connect", {
          method: "POST",
          headers: {
            Cookie: `${SESSION_COOKIE}=${sessionId}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ username: "mert.ercan", password: "kkys-secret" }),
        }),
      );
      expect(connectRes.status).toBe(200);
      expect(await connectRes.json()).toEqual({ connected: true, data: sample });
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(records.get(sessionId)?.loginName).toBe("mert.ercan");
    });
  }

  // Geri yazım sonrası yeni geri yüklemede artık kullanıcı adı istenmez.
  const migratedRestored = createSessionManager({
    storage,
    createClient: makePdksClientFactory(),
    annualLeaveSourceStore: createAnnualLeaveSourceStore(null),
    createAnnualLeaveProvider,
  });
  await withGlobalManager(migratedRestored, async () => {
    const res = await GET(
      new NextRequest("http://localhost/api/annual-leave", {
        headers: { Cookie: `${SESSION_COOKIE}=${sessionId}` },
      }),
    );
    expect(await res.json()).toEqual({
      connected: false,
      reason: "not-connected",
      requiresUsername: false,
    });
  });
});

test("POST /api/annual-leave/connect AA çalışanını otomatik algılar ve LEAVE_WRONG_SOURCE suggestedSource bilgisini döndürür", async () => {
  const aaSample = { ...createDemoAnnualLeaveData("2026-12-15"), source: "aa-portal" as const };
  const sourceStore = createAnnualLeaveSourceStore(null);
  const calls: string[] = [];

  const manager = createSessionManager({
    createClient: makePdksClientFactory(),
    annualLeaveSourceStore: sourceStore,
    createAnnualLeaveProvider: (source) => ({
      source,
      async login() {
        calls.push(source);
        if (source === "kkys") {
          throw new AnnualLeaveError("KKYS reddetti", "LEAVE_AUTH_FAILED", 401);
        }
      },
      async fetchAnnualLeave() {
        if (source === "kkys") {
          throw new AnnualLeaveError("AA kullanıcısı", "LEAVE_WRONG_SOURCE", 409, {
            suggestedSource: "aa-portal",
          });
        }
        return aaSample;
      },
    }),
  });

  await withGlobalManager(manager, async () => {
    const sessionId = await manager.connect({ username: "mert.ercan", password: "pw" });
    const cookieHeader = `${SESSION_COOKIE}=${sessionId}`;

    // İlk otomatik bağlantıda KKYS reddedince AA Portalına geçer
    const autoConnect = await POST(
      new NextRequest("http://localhost/api/annual-leave/connect", {
        method: "POST",
        headers: { Cookie: cookieHeader, "Content-Type": "application/json" },
        body: JSON.stringify({ password: "secret" }),
      }),
    );
    expect(autoConnect.status).toBe(200);
    expect(await autoConnect.json()).toEqual({ connected: true, data: aaSample });
    expect(calls).toEqual(["kkys", "aa-portal"]);

    // Açık kaynak seçimi wrong-source döndürürse HTTP 409 + details.suggestedSource korunur
    const explicitKkys = await POST(
      new NextRequest("http://localhost/api/annual-leave/connect", {
        method: "POST",
        headers: { Cookie: cookieHeader, "Content-Type": "application/json" },
        body: JSON.stringify({ password: "secret", source: "kkys" }),
      }),
    );
    expect(explicitKkys.status).toBe(401);

    // Farklı senaryo: fetch aşamasında LEAVE_WRONG_SOURCE details.suggestedSource döner
    const wrongSourceManager = createSessionManager({
      createClient: makePdksClientFactory(),
      annualLeaveSourceStore: createAnnualLeaveSourceStore(null),
      createAnnualLeaveProvider: (source) => ({
        source,
        async login() {},
        async fetchAnnualLeave() {
          throw new AnnualLeaveError("AA Portalında görünüyor", "LEAVE_WRONG_SOURCE", 409, {
            suggestedSource: "aa-portal",
          });
        },
      }),
    });
    await withGlobalManager(wrongSourceManager, async () => {
      const wsSession = await wrongSourceManager.connect({ username: "mert.ercan", password: "pw" });
      const res = await POST(
        new NextRequest("http://localhost/api/annual-leave/connect", {
          method: "POST",
          headers: { Cookie: `${SESSION_COOKIE}=${wsSession}`, "Content-Type": "application/json" },
          body: JSON.stringify({ password: "secret", source: "kkys" }),
        }),
      );
      expect(res.status).toBe(409);
      expect(await res.json()).toMatchObject({
        code: "LEAVE_WRONG_SOURCE",
        details: { suggestedSource: "aa-portal" },
      });
    });
  });
});
