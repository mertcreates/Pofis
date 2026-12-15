import { expect, test } from "bun:test";
import { NextRequest } from "next/server";
import { CookieJar } from "tough-cookie";
import { GET } from "@/app/api/annual-leave/route";
import { POST } from "@/app/api/annual-leave/connect/route";
import { createDemoAnnualLeaveData } from "@/demo/annual-leave";
import { KkysError } from "./kkys";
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
    createKkysClient: () => {
      const kkysClient = {
        signal: undefined as AbortSignal | undefined,
        async login(_username: string, password: string) {
          if (kkysPasswordReject || password !== "kkys-secret") {
            throw new KkysError("KKYS reddetti", "KKYS_AUTH_FAILED", 401);
          }
          kkysExpired = false;
        },
        async fetchAnnualLeave() {
          lastSignal = kkysClient.signal;
          if (kkysExpired) {
            throw new KkysError("KKYS süresi doldu", "KKYS_SESSION_EXPIRED", 401);
          }
          return sample;
        },
      };
      return kkysClient as never;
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

    // Farklı kullanıcı adı verilirse 403 KKYS_ACCOUNT_MISMATCH döner ve PDKS oturumu korunur
    const mismatch = await POST(
      new NextRequest("http://localhost/api/annual-leave/connect", {
        method: "POST",
        headers: { Cookie: cookieHeader, "Content-Type": "application/json" },
        body: JSON.stringify({ username: "baska.kullanici", password: "kkys-secret" }),
      }),
    );
    expect(mismatch.status).toBe(403);
    expect(await mismatch.json()).toMatchObject({ code: "KKYS_ACCOUNT_MISMATCH" });

    // Yanlış KKYS parolası 401 KKYS_AUTH_FAILED döner ve PDKS oturumunu kapatmaz
    kkysPasswordReject = true;
    const wrongPass = await POST(
      new NextRequest("http://localhost/api/annual-leave/connect", {
        method: "POST",
        headers: { Cookie: cookieHeader, "Content-Type": "application/json" },
        body: JSON.stringify({ password: "wrong" }),
      }),
    );
    expect(wrongPass.status).toBe(401);
    expect(await wrongPass.json()).toMatchObject({ code: "KKYS_AUTH_FAILED" });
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

    // KKYS oturumu düşerse GET 200 { connected: false, reason: "kkys-session-expired" } döner ve PDKS yaşar
    kkysExpired = true;
    const expiredGet = await GET(
      new NextRequest("http://localhost/api/annual-leave", {
        headers: { Cookie: cookieHeader },
      }),
    );
    expect(expiredGet.status).toBe(200);
    expect(await expiredGet.json()).toEqual({
      connected: false,
      reason: "kkys-session-expired",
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

test("diskten geri yüklenen oturumlarda ham kullanıcı adı diskte saklanmaz ve requiresUsername: true döner", async () => {
  const sample = createDemoAnnualLeaveData("2026-12-15");
  const records = new Map<string, unknown>();
  const storage = {
    read: async (id: string) => structuredClone(records.get(id) || null),
    save: async (id: string, record: unknown) => {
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
  expect(JSON.stringify([...records.values()])).not.toContain("mert.ercan");

  const restoredManager = createSessionManager({
    storage,
    createClient: makePdksClientFactory(),
    createKkysClient: () =>
      ({
        signal: undefined as AbortSignal | undefined,
        async login() {},
        async fetchAnnualLeave() {
          return sample;
        },
      }) as never,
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
  });
});
