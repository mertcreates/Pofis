import { expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { installDesktopNotifications } from "./install-notifications";
import { emptyWorkPlans } from "@/domain/rules/work-plan";
import { defaultNotificationPreferences } from "@/domain/rules/notifications";

test("bildirim sahibi canlı pencereye durum gönderir; yok edilmiş pencere ve durdurulmuş köprüye erişmez", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pofis-notification-lifecycle-"));
  let destroyed = false;
  const sent: string[] = [];
  const frame = { url: "http://127.0.0.1:3210/" };
  const contents = { mainFrame: frame, isDestroyed: () => false, send: (name: string) => sent.push(name) };
  const window = { isDestroyed: () => destroyed, get webContents() {
    if (destroyed) throw new Error("Object has been destroyed");
    return contents;
  } };
  const handlers = new Map<string, (event: unknown) => Promise<unknown>>();
  const powerMonitor = new EventEmitter();
  const notification = installDesktopNotifications({
    app: { getPath: () => directory },
    ipcMain: { handle: (name: string, handler: (event: unknown) => Promise<unknown>) => handlers.set(name, handler) },
    session: { fetch: () => { throw new Error("This lifecycle test must not contact a source"); } },
    safeStorage: { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => "gnome_libsecret" },
    Notification: { isSupported: () => true }, powerMonitor, getWindow: () => window,
    origin: "http://127.0.0.1:3210", showWindow() {},
  } as unknown as Parameters<typeof installDesktopNotifications>[0]);
  try {
    notification.pause();
    expect(sent).toEqual(["pofis:notifications:status"]);
    destroyed = true;
    const event = { sender: contents, senderFrame: frame };
    expect(await handlers.get("pofis:notifications:get")!(event)).toEqual({ ok: false, error: "Bildirim isteğine izin verilmedi." });
    expect(() => notification.stop()).not.toThrow();
    expect(sent).toHaveLength(1);
    expect(powerMonitor.listenerCount("suspend")).toBe(0);
    expect(powerMonitor.listenerCount("resume")).toBe(0);
    destroyed = false;
    expect(await handlers.get("pofis:notifications:get")!(event)).toEqual({ ok: false, error: "Bildirim isteğine izin verilmedi." });
  } finally {
    destroyed = false;
    notification.stop();
    await rm(directory, { recursive: true, force: true });
  }
});

test("Mini güncel raporu, hesap geçişini ve oturum bitişini alır; yalnız yenileme çağırabilir", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pofis-mini-session-"));
  const origin = "http://127.0.0.1:3210";
  const makeContents = (path: string) => ({
    mainFrame: { url: `${origin}${path}` }, isDestroyed: () => false,
    sent: [] as { name: string; value: any }[],
    send(name: string, value: unknown) { this.sent.push({ name, value }); },
  });
  const main = makeContents("/"), mini = makeContents("/mini");
  let miniDestroyed = false;
  const miniWindow = { isDestroyed: () => miniDestroyed, get webContents() {
    if (miniDestroyed) throw new Error("destroyed mini");
    return mini;
  } };
  let identity = { accountId: "a".repeat(64), expiresAt: Date.now() + 60_000 };
  let reportVersion = 0;
  const handlers = new Map<string, (event: unknown, value?: unknown) => Promise<any>>();
  const notification = installDesktopNotifications({
    app: { getPath: () => directory },
    ipcMain: { handle: (name: string, handler: (event: unknown, value?: unknown) => Promise<unknown>) => handlers.set(name, handler) },
    session: { async fetch(path: string) {
      const url = new URL(path);
      return Response.json(url.pathname === "/api/session" ? { connected: true, notificationSession: identity }
        : { person: { id: "self", name: `Fixture ${reportVersion}`, unit: "", title: "" },
          from: url.searchParams.get("from"), to: url.searchParams.get("to"),
          fetchedAt: new Date().toISOString(), passages: [], notificationSession: identity });
    } },
    safeStorage: { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => "gnome_libsecret" },
    Notification: { isSupported: () => true }, powerMonitor: new EventEmitter(),
    getWindow: () => ({ isDestroyed: () => false, webContents: main }), getMiniWindow: () => miniWindow,
    origin, showWindow() {},
  } as unknown as Parameters<typeof installDesktopNotifications>[0]);
  const invoke = (contents: typeof main, name: string, value?: unknown, frame = contents.mainFrame) =>
    handlers.get(`pofis:notifications:${name}`)!({ sender: contents, senderFrame: frame }, value);
  const plans = { plans: JSON.stringify(emptyWorkPlans()), session: null };
  try {
    expect((await invoke(main, "sync", plans)).ok).toBe(true);
    expect((await invoke(main, "refresh")).ok).toBe(true);
    expect(mini.sent.filter(item => item.name === "pofis:notifications:report").at(-1)?.value.person.name).toBe("Fixture 0");
    reportVersion++;
    expect((await invoke(mini, "refresh")).ok).toBe(true);
    expect(mini.sent.filter(item => item.name === "pofis:notifications:report").at(-1)?.value.person.name).toBe("Fixture 1");
    for (const operation of ["get", "sync", "pause", "save", "connectTelegram", "disconnectTelegram", "test", "telegramChats"]) {
      expect((await invoke(mini, operation, plans)).ok).toBe(false);
    }
    expect((await invoke(mini, "refresh", undefined, { url: `${origin}/mini` })).ok).toBe(false);
    const before = mini.sent.length;
    identity = { ...identity, accountId: "b".repeat(64) };
    await invoke(main, "sync", plans); await invoke(main, "refresh");
    const transition = mini.sent.slice(before);
    expect(transition.filter(item => item.name === "pofis:notifications:status").map(item => item.value.active)).toEqual([false, true, true]);
    expect(transition.find(item => item.name === "pofis:notifications:report")?.value.notificationSession.accountId).toBe("b".repeat(64));
    await invoke(main, "pause");
    expect(mini.sent.at(-1)?.value.active).toBe(false);
    identity.expiresAt = Date.now() - 1;
    await invoke(main, "sync", plans);
    expect(mini.sent.at(-1)?.name).toBe("pofis:notifications:expired");
    const count = mini.sent.length;
    mini.mainFrame.url = "";
    expect(() => notification.pause()).not.toThrow();
    expect(mini.sent).toHaveLength(count);
    mini.mainFrame.url = "https://example.invalid/mini";
    notification.pause();
    expect(mini.sent).toHaveLength(count);
    expect((await invoke(mini, "refresh")).ok).toBe(false);
    miniDestroyed = true;
    expect(() => notification.pause()).not.toThrow();
    notification.stop();
    expect((await invoke(mini, "refresh")).ok).toBe(false);
  } finally {
    notification.stop();
    await rm(directory, { recursive: true, force: true });
  }
});

test("hatırlama IPC'si yalnız ana pencereye giriş/çıkış yetkisi verir ve kimlik bilgilerini geri döndürmez", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pofis-remember-ipc-"));
  const origin = "http://127.0.0.1:3210";
  const contents = (path: string) => ({ mainFrame: { url: `${origin}${path}` }, isDestroyed: () => false, send() {} });
  const main = contents("/"), mini = contents("/mini"), foreign = contents("/");
  const handlers = new Map<string, (event: unknown, value?: unknown) => Promise<any>>();
  let connected = false, logins = 0;
  const notification = installDesktopNotifications({
    app: { getPath: () => directory },
    ipcMain: { handle: (name: string, handler: (event: unknown, value?: unknown) => Promise<unknown>) => handlers.set(name, handler) },
    session: { async fetch(_path: string, options: RequestInit) {
      if (options.method === "POST") { logins++; connected = true; }
      if (options.method === "DELETE") connected = false;
      return Response.json({ connected });
    } },
    safeStorage: { isEncryptionAvailable: () => true, getSelectedStorageBackend: () => "gnome_libsecret",
      isAsyncEncryptionAvailable: async () => true,
      encryptStringAsync: async (value: string) => Buffer.from(`v11${Buffer.from(value).toString("base64")}`),
      decryptStringAsync: async (value: Buffer) => ({ result: Buffer.from(value.subarray(3).toString(), "base64").toString(), shouldReEncrypt: false }),
    },
    Notification: { isSupported: () => true }, powerMonitor: new EventEmitter(),
    getWindow: () => ({ isDestroyed: () => false, webContents: main }),
    getMiniWindow: () => ({ isDestroyed: () => false, webContents: mini }),
    origin, showWindow() {}, rememberEnabled: true,
  } as unknown as Parameters<typeof installDesktopNotifications>[0]);
  const invoke = (sender: typeof main, name: string, input?: unknown, frame = sender.mainFrame) =>
    handlers.get(`pofis:remembered:${name}`)!({ sender, senderFrame: frame }, input);
  const input = { username: "fixture-user", password: "fixture-password", remember: true };
  try {
    expect((await invoke(mini, "connect", input)).ok).toBe(false);
    expect((await invoke(foreign, "connect", input)).ok).toBe(false);
    expect((await invoke(main, "connect", input, { url: `${origin}/` })).ok).toBe(false);
    expect(logins).toBe(0);
    const result = await invoke(main, "connect", input);
    expect(result).toEqual({ ok: true, value: { remembered: true } });
    expect(JSON.stringify(result)).not.toContain(input.password);
    expect((await invoke(mini, "disconnect")).ok).toBe(false);
    expect((await invoke(mini, "recover", true)).ok).toBe(true);
    expect(logins).toBe(2);
    expect((await invoke(main, "disconnect")).ok).toBe(true);
    expect(connected).toBe(false);
  } finally {
    notification.stop();
    await rm(directory, { recursive: true, force: true });
  }
});

test("fetchOrigin, bypassCustomProtocolHandlers, async decryptStringAsync ve workPlanSession aktarımı çalışır", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pofis-install-async-"));
  const origin = "http://127.0.0.1:3210";
  const fetchOrigin = "http://127.0.0.1:4567";
  const main = { mainFrame: { url: `${origin}/` }, isDestroyed: () => false, send() {} };
  const handlers = new Map<string, (event: unknown, value?: unknown) => Promise<any>>();
  const fetchCalls: { url: string; bypass?: unknown }[] = [];
  let secureChecks = 0;
  const workPlanSession = "f".repeat(64);
  const sessionExpiresAt = Date.now() + 60_000;
  const notification = installDesktopNotifications({
    app: { getPath: () => directory },
    ipcMain: { handle: (name: string, handler: (event: unknown, value?: unknown) => Promise<unknown>) => handlers.set(name, handler) },
    session: { async fetch(url: string, options: RequestInit & { bypassCustomProtocolHandlers?: boolean }) {
      fetchCalls.push({ url, bypass: options.bypassCustomProtocolHandlers });
      const requestUrl = new URL(url);
      const path = requestUrl.pathname;
      if (path === "/api/session") {
        return Response.json({
          connected: true,
          workPlanSession,
          notificationSession: { accountId: "a".repeat(64), expiresAt: sessionExpiresAt, workPlanSession },
        });
      }
      return Response.json({
        person: { id: "self", name: "Fixture", unit: "", title: "" },
        from: requestUrl.searchParams.get("from") ?? "2026-10-19",
        to: requestUrl.searchParams.get("to") ?? "2026-10-25",
        fetchedAt: "2026-12-15T12:00:00.000Z",
        passages: [],
        notificationSession: { accountId: "a".repeat(64), expiresAt: sessionExpiresAt, workPlanSession },
      });
    } },
    safeStorage: {
      isEncryptionAvailable: () => { secureChecks++; return true; },
      getSelectedStorageBackend: () => "gnome_libsecret",
      isAsyncEncryptionAvailable: async () => true,
      encryptStringAsync: async (value: string) => Buffer.from(`v11${Buffer.from(value).toString("base64")}`),
      decryptStringAsync: async (value: Buffer) => ({
        result: Buffer.from(value.subarray(3).toString(), "base64").toString(),
        shouldReEncrypt: false,
      }),
    },
    Notification: { isSupported: () => true },
    powerMonitor: new EventEmitter(),
    getWindow: () => ({ isDestroyed: () => false, webContents: main }),
    origin,
    fetchOrigin,
    bypassCustomProtocolHandlers: true,
    showWindow() {},
    rememberEnabled: true,
    telegramFetch: (async (url: string) => {
      if (String(url).endsWith("getMe")) return Response.json({ ok: true, result: { is_bot: true, username: "fixture_bot" } });
      return Response.json({ ok: true, result: { type: "private", id: 12345678 } });
    }) as unknown as typeof fetch,
  } as unknown as Parameters<typeof installDesktopNotifications>[0]);
  const invoke = (name: string, input?: unknown) =>
    handlers.get(name)!({ sender: main, senderFrame: main.mainFrame }, input);
  try {
    const connected = await invoke("pofis:remembered:connect", { username: "u", password: "p", remember: true });
    expect(connected).toEqual({ ok: true, value: { remembered: true, workPlanSession } });
    expect(fetchCalls[0]).toEqual({ url: `${fetchOrigin}/api/session`, bypass: true });

    await invoke("pofis:notifications:sync", { plans: JSON.stringify(emptyWorkPlans()), session: workPlanSession });
    await invoke("pofis:notifications:connectTelegram", { token: "123456:abcdefghijklmnopqrstuvwxyzABCDEF", chatId: "12345678" });
    await invoke("pofis:notifications:refresh");
    const afterInitialRefresh = fetchCalls.filter(call => new URL(call.url).pathname === "/api/report").length;
    await invoke("pofis:notifications:refresh", { fetchedAt: "2026-12-15T12:00:00.000Z" });
    expect(fetchCalls.filter(call => new URL(call.url).pathname === "/api/report")).toHaveLength(afterInitialRefresh);
    await invoke("pofis:notifications:refresh", { fetchedAt: "2026-12-15T12:00:01.000Z" });
    expect(fetchCalls.filter(call => new URL(call.url).pathname === "/api/report")).toHaveLength(afterInitialRefresh + 1);

    const savedPrefs = await invoke("pofis:notifications:save", {
      ...defaultNotificationPreferences(),
      leadMinutes: 25,
      approaching: { native: true, telegram: false },
    });
    expect(savedPrefs).toMatchObject({ ok: true, value: { preferences: { leadMinutes: 25 } } });

    await invoke("pofis:notifications:get");
    await invoke("pofis:notifications:get");
    // secureStorageAvailable true olduğunda önbellekten gelir.
    const checksAfterConnect = secureChecks;
    await invoke("pofis:notifications:get");
    expect(secureChecks).toBe(checksAfterConnect);
    // Yeniden oluşturulan örnek diskten encrypted Telegram kaydını decryptStringAsync({ result }) ile açar.
    const handlers2 = new Map<string, (event: unknown, value?: unknown) => Promise<any>>();
    const notification2 = installDesktopNotifications({
      app: { getPath: () => directory },
      ipcMain: { handle: (name: string, handler: (event: unknown, value?: unknown) => Promise<unknown>) => handlers2.set(name, handler) },
      session: { async fetch(url: string) {
        const path = new URL(url).pathname;
        if (path === "/api/session") {
          return Response.json({
            connected: true,
            workPlanSession,
            notificationSession: { accountId: "a".repeat(64), expiresAt: Date.now() + 60_000, workPlanSession },
          });
        }
        return Response.json({
          person: { id: "self", name: "Fixture", unit: "", title: "" },
          from: "2026-10-19",
          to: "2026-10-25",
          fetchedAt: new Date().toISOString(),
          passages: [],
          notificationSession: { accountId: "a".repeat(64), expiresAt: Date.now() + 60_000, workPlanSession },
        });
      } },
      safeStorage: {
        isEncryptionAvailable: () => true,
        getSelectedStorageBackend: () => "gnome_libsecret",
        isAsyncEncryptionAvailable: async () => true,
        encryptStringAsync: async (value: string) => Buffer.from(`v11${Buffer.from(value).toString("base64")}`),
        decryptStringAsync: async (value: Buffer) => ({
          result: Buffer.from(value.subarray(3).toString(), "base64").toString(),
          shouldReEncrypt: false,
        }),
      },
      Notification: { isSupported: () => true },
      powerMonitor: new EventEmitter(),
      getWindow: () => ({ isDestroyed: () => false, webContents: main }),
      origin,
      fetchOrigin,
      bypassCustomProtocolHandlers: true,
      showWindow() {},
    } as unknown as Parameters<typeof installDesktopNotifications>[0]);
    try {
      const reloaded = await handlers2.get("pofis:notifications:sync")!(
        { sender: main, senderFrame: main.mainFrame },
        { plans: JSON.stringify(emptyWorkPlans()), session: workPlanSession },
      );
      expect(reloaded.value.telegram).toEqual({ connected: true, label: "@fixture_bot" });
    } finally {
      notification2.stop();
    }
  } finally {
    notification.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
