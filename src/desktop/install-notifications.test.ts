import { expect, spyOn, test } from "bun:test";
import { EventEmitter } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { installDesktopNotifications } from "./install-notifications";
import { emptyWorkPlans } from "@/domain/rules/work-plan";
import { defaultNotificationPreferences, NOTIFICATION_POLICY } from "@/domain/rules/notifications";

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

test("/izin komutu aktif izin oturumu, Beni hatırla otomatik bağlantısı ve bakım/kapalı durumlarını yalıtarak yönetir", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pofis-install-leave-cmd-"));
  const origin = "http://127.0.0.1:3210";
  const mainEvents: string[] = [];
  const main = {
    mainFrame: { url: `${origin}/` },
    isDestroyed: () => false,
    send(name: string) { mainEvents.push(name); },
  };
  const handlers = new Map<string, (event: unknown, value?: unknown) => Promise<any>>();
  let fixedNow = Date.parse("2026-10-21T10:00:00+03:00");
  const epoch = Math.floor(fixedNow / 1000);
  let annualLeaveConnected = true;
  let annualLeaveConnectCalls = 0;
  let pdksSessionRecoveries = 0;
  let pdksSessionConnected = true;
  let annualLeaveGetStatus = 200;
  let annualLeaveGetOverride: Response | null = null;
  let annualLeaveConnectStatus = 200;
  let annualLeaveConnectOverride: unknown = null;
  let holdConnect: ((signal?: AbortSignal) => Promise<Response>) | null = null;
  const annualLeaveSuccessBody = {
    connected: true,
    data: {
      source: "kkys",
      fetchedAt: "2026-10-21T09:50:00.000Z",
      summary: {
        entitlementBasisDate: null,
        seniorityYears: null,
        earnedDays: 20,
        usedDays: 5,
        pendingApprovalDays: 0,
        remainingDays: 15,
        plannedDays: null,
        remainingAfterPlannedDays: 15,
        nextEarnDate: null,
        unionLeaveRemainingDays: 0,
        compTime: { earnedDays: 0, usedDays: 0, status: "", lastUseDate: null },
      },
      records: [
        {
          id: "lv-1",
          leaveType: "Yıllık İzin",
          requestedDate: null,
          startDate: "2026-11-02",
          endDate: "2026-11-04",
          days: 3,
          status: "approved",
          statusLabel: "Onaylı",
          isBulkAdjustment: false,
        },
      ],
    },
  };
  let annualLeaveBody: unknown = annualLeaveSuccessBody;

  let queuedTelegramUpdates: unknown[] = [];
  const sentTelegramTexts: string[] = [];
  let waitNextSend: (() => void) | null = null;
  let waitNextPollDone: (() => void) | null = null;
  let nextUpdateId = 100;

  let scheduledTick: (() => void) | null = null;
  const originalSetInterval = globalThis.setInterval;
  const intervalSpy = spyOn(globalThis, "setInterval").mockImplementation(((fn: () => void, ms?: number) => {
    if (ms === NOTIFICATION_POLICY.tickMs) {
      scheduledTick = fn;
      return originalSetInterval(() => {}, 60_000);
    }
    return originalSetInterval(fn, ms);
  }) as typeof setInterval);

  const notification = installDesktopNotifications({
    app: { getPath: () => directory },
    ipcMain: { handle: (name: string, handler: (event: unknown, value?: unknown) => Promise<unknown>) => handlers.set(name, handler) },
    now: () => fixedNow,
    session: {
      async fetch(url: string, options: RequestInit = {}) {
        const path = new URL(url).pathname;
        if (path === "/api/session") {
          if (options.method === "POST") {
            pdksSessionRecoveries++;
            pdksSessionConnected = true;
          }
          return Response.json({
            connected: pdksSessionConnected,
            notificationSession: { accountId: "a".repeat(64), expiresAt: fixedNow + 3_600_000 },
          });
        }
        if (path === "/api/session/heartbeat") {
          return Response.json({ ok: true });
        }
        if (path === "/api/annual-leave/connect") {
          annualLeaveConnectCalls++;
          if (holdConnect) {
            return holdConnect(options.signal ?? undefined);
          }
          if (annualLeaveConnectStatus !== 200) {
            return Response.json(annualLeaveConnectOverride ?? annualLeaveBody, { status: annualLeaveConnectStatus });
          }
          annualLeaveConnected = true;
          return Response.json(annualLeaveBody);
        }
        if (path === "/api/annual-leave") {
          if (annualLeaveGetOverride) {
            const next = annualLeaveGetOverride;
            annualLeaveGetOverride = null;
            return next;
          }
          if (annualLeaveGetStatus !== 200) {
            return Response.json(annualLeaveBody, { status: annualLeaveGetStatus });
          }
          return Response.json(
            annualLeaveConnected
              ? annualLeaveBody
              : { connected: false, reason: "not-connected", requiresUsername: false },
          );
        }
        return Response.json({
          person: { id: "self", name: "Fixture", unit: "", title: "" },
          from: "2026-10-19",
          to: "2026-10-25",
          fetchedAt: new Date(fixedNow).toISOString(),
          passages: [],
          notificationSession: { accountId: "a".repeat(64), expiresAt: fixedNow + 3_600_000 },
        });
      },
    },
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
    showWindow() {},
    rememberEnabled: true,
    telegramFetch: (async (url: string, init: RequestInit) => {
      const method = String(url).split("/").pop();
      if (method === "getMe") return Response.json({ ok: true, result: { is_bot: true, username: "fixture_bot" } });
      if (method === "getChat") return Response.json({ ok: true, result: { type: "private", id: 12345678 } });
      if (method === "getUpdates") {
        const updates = queuedTelegramUpdates;
        queuedTelegramUpdates = [];
        return Response.json({ ok: true, result: updates });
      }
      if (method === "sendMessage") {
        const parsed = JSON.parse(String(init.body ?? "{}")) as { text?: string };
        sentTelegramTexts.push(parsed.text ?? "");
        waitNextSend?.();
        waitNextSend = null;
        waitNextPollDone?.();
        waitNextPollDone = null;
        return Response.json({ ok: true, result: { message_id: sentTelegramTexts.length } });
      }
      return Response.json({ ok: false, error_code: 404 }, { status: 404 });
    }) as unknown as typeof fetch,
  } as unknown as Parameters<typeof installDesktopNotifications>[0]);

  const invoke = (name: string, input?: unknown) =>
    handlers.get(name)!({ sender: main, senderFrame: main.mainFrame }, input);

  const sendIzinCommand = async (text = "/izin") => {
    const wait = new Promise<void>(resolve => { waitNextSend = resolve; });
    queuedTelegramUpdates = [{
      update_id: nextUpdateId++,
      message: { chat: { id: 12345678, type: "private" }, text, date: epoch },
    }];
    scheduledTick!();
    await wait;
    await Bun.sleep(0);
  };

  try {
    await invoke("pofis:notifications:sync", { plans: JSON.stringify(emptyWorkPlans()), session: null });
    await invoke("pofis:notifications:connectTelegram", { token: "123456:abcdefghijklmnopqrstuvwxyzABCDEF", chatId: "12345678" });
    await invoke("pofis:notifications:save", { ...defaultNotificationPreferences(), telegramCommands: true });

    // İlk tick offset senkronizasyonu (-1) yapar.
    scheduledTick!();
    await Bun.sleep(0);
    expect(sentTelegramTexts).toHaveLength(0);

    // 1) Yıllık izin zaten bağlıyken doğrudan yanıt verir.
    await sendIzinCommand();
    expect(sentTelegramTexts.at(-1)).toBe(
      "Yıllık izin\n\nKalan izin: 15 gün\nSıradaki izin: 2–4 Kas (3 gün) · 12 gün sonra",
    );
    expect(annualLeaveConnectCalls).toBe(0);

    // 2) Bağlı değil ve henüz hatırlanan kimlik yok -> yönlendirme mesajı döner.
    annualLeaveConnected = false;
    await sendIzinCommand();
    expect(sentTelegramTexts.at(-1)).toContain("Yıllık izin ekranından bağlandıktan sonra /izin");
    expect(annualLeaveConnectCalls).toBe(0);

    // 3) Beni hatırla kayıtlıysa yalnızca /izin sırasında tembel /api/annual-leave/connect çağırır.
    const rememberedConnect = await invoke("pofis:remembered:connect", { username: "u", password: "p", remember: true });
    expect(rememberedConnect).toEqual({ ok: true, value: { remembered: true } });
    const recoveriesBeforeIsolationChecks = pdksSessionRecoveries;
    await sendIzinCommand();
    expect(annualLeaveConnectCalls).toBe(1);
    expect(sentTelegramTexts.at(-1)).toContain("Kalan izin: 15 gün");

    // 4) Bakım hatası (503 LEAVE_MAINTENANCE) kullanıcıya bakım mesajı döner ve PDKS'i etkilemez.
    annualLeaveGetStatus = 503;
    annualLeaveBody = { code: "LEAVE_MAINTENANCE", error: "Bakımda" };
    await sendIzinCommand();
    expect(sentTelegramTexts.at(-1)).toBe("Yıllık izin\n\nYıllık izin sistemi şu anda bakımda. Biraz sonra yeniden dene.");
    expect(mainEvents.filter(e => e === "pofis:notifications:expired")).toHaveLength(0);
    expect(pdksSessionRecoveries).toBe(recoveriesBeforeIsolationChecks);

    // 5) GET 401 LEAVE_SESSION_EXPIRED PDKS SESSION_EXPIRED sayılmaz.
    annualLeaveGetStatus = 401;
    annualLeaveBody = { code: "LEAVE_SESSION_EXPIRED", error: "İzin oturumu doldu" };
    await sendIzinCommand();
    expect(sentTelegramTexts.at(-1)).toBe("Yıllık izin\n\nYıllık izin bilgisi şu an alınamadı.");
    expect(mainEvents.filter(e => e === "pofis:notifications:expired")).toHaveLength(0);
    expect(pdksSessionRecoveries).toBe(recoveriesBeforeIsolationChecks);

    // 6) Bozuk 200 JSON ve JSON olmayan 500 yanıtı unavailable döner ve PDKS'i etkilemez.
    annualLeaveGetStatus = 200;
    annualLeaveBody = annualLeaveSuccessBody;
    annualLeaveGetOverride = Response.json({ connected: true, data: "broken" });
    await sendIzinCommand();
    expect(sentTelegramTexts.at(-1)).toBe("Yıllık izin\n\nYıllık izin bilgisi şu an alınamadı.");
    annualLeaveGetOverride = new Response("gateway error", { status: 500 });
    await sendIzinCommand();
    expect(sentTelegramTexts.at(-1)).toBe("Yıllık izin\n\nYıllık izin bilgisi şu an alınamadı.");
    expect(mainEvents.filter(e => e === "pofis:notifications:expired")).toHaveLength(0);

    // 7) Bağlantı 401 LEAVE_AUTH_FAILED veya 403 LEAVE_ACCOUNT_MISMATCH verirse:
    //    PDKS oturumu korunur, kullanıcı şifre hatası görür ve sonraki /izin isteği tekrar parola denemez.
    annualLeaveConnected = false;
    annualLeaveConnectStatus = 401;
    annualLeaveConnectOverride = { code: "LEAVE_AUTH_FAILED", error: "Şifre hatalı" };
    const callsBeforeAuthFail = annualLeaveConnectCalls;
    await sendIzinCommand();
    expect(annualLeaveConnectCalls).toBe(callsBeforeAuthFail + 1);
    expect(sentTelegramTexts.at(-1)).toContain("Kayıtlı şifreyle yıllık izin doğrulaması yapılamadı");
    expect(mainEvents.filter(e => e === "pofis:notifications:expired")).toHaveLength(0);
    expect(pdksSessionRecoveries).toBe(recoveriesBeforeIsolationChecks);

    await sendIzinCommand();
    expect(annualLeaveConnectCalls).toBe(callsBeforeAuthFail + 1);
    expect(sentTelegramTexts.at(-1)).toContain("Kayıtlı şifreyle yıllık izin doğrulaması yapılamadı");

    // Yeniden hatırlama bağlantısı kilidi temizler; 403 LEAVE_ACCOUNT_MISMATCH de kilidi yeniden kurar.
    await invoke("pofis:remembered:connect", { username: "u", password: "p2", remember: true });
    annualLeaveConnectStatus = 403;
    annualLeaveConnectOverride = { code: "LEAVE_ACCOUNT_MISMATCH", error: "Farklı sicil" };
    await sendIzinCommand();
    expect(annualLeaveConnectCalls).toBe(callsBeforeAuthFail + 2);
    expect(sentTelegramTexts.at(-1)).toContain("Kayıtlı şifreyle yıllık izin doğrulaması yapılamadı");
    await sendIzinCommand();
    expect(annualLeaveConnectCalls).toBe(callsBeforeAuthFail + 2);

    // 8) LEAVE_WRONG_SOURCE / LEAVE_UNASSIGNED_ORGANIZATION ayrı mesaj verir ve tekrarı kilitler.
    await invoke("pofis:remembered:connect", { username: "u", password: "p2", remember: true });
    annualLeaveConnectStatus = 403;
    annualLeaveConnectOverride = { code: "LEAVE_UNASSIGNED_ORGANIZATION", error: "Kadro yok" };
    await sendIzinCommand();
    expect(annualLeaveConnectCalls).toBe(callsBeforeAuthFail + 3);
    expect(sentTelegramTexts.at(-1)).toContain("Yıllık izin kaynağı bu hesap için otomatik doğrulanamadı");
    await sendIzinCommand();
    expect(annualLeaveConnectCalls).toBe(callsBeforeAuthFail + 3);

    // 9) pause() yavaş süren bağlantıyı AbortSignal ile iptal eder, mesaj göndermez ve kilit kurmaz.
    await invoke("pofis:remembered:connect", { username: "u", password: "p2", remember: true });
    annualLeaveConnectStatus = 200;
    annualLeaveConnectOverride = null;
    let connectStarted!: () => void;
    const connectStartGate = new Promise<void>(resolve => { connectStarted = resolve; });
    let capturedAbortSignal: AbortSignal | undefined;
    let connectSignalAborted = false;
    holdConnect = (sig) => {
      capturedAbortSignal = sig;
      connectStarted();
      return new Promise<Response>((_resolve, reject) => {
        sig?.addEventListener("abort", () => {
          connectSignalAborted = true;
          reject(new DOMException("Aborted", "AbortError"));
        }, { once: true });
      });
    };
    const textsBeforeAbort = sentTelegramTexts.length;
    queuedTelegramUpdates = [{
      update_id: nextUpdateId++,
      message: { chat: { id: 12345678, type: "private" }, text: "/Izin", date: epoch },
    }];
    scheduledTick!();
    await connectStartGate;
    notification.pause();
    await Bun.sleep(10);
    holdConnect = null;
    expect(Boolean(capturedAbortSignal)).toBe(true);
    expect(connectSignalAborted).toBe(true);
    expect(sentTelegramTexts).toHaveLength(textsBeforeAbort);

    // Yeniden sync + Telegram sonrası kilit yoktur; bağlantı yeniden çalışır.
    await invoke("pofis:notifications:sync", { plans: JSON.stringify(emptyWorkPlans()), session: null });
    scheduledTick!();
    await Bun.sleep(0);
    annualLeaveConnected = false;
    await sendIzinCommand("/Izin");
    expect(sentTelegramTexts.at(-1)).toContain("Kalan izin: 15 gün");

    // 10) Gerçek PDKS 401 SESSION_EXPIRED (GET ve connect) pofis:notifications:expired yayar ve mesaj göndermez.
    const textsBeforePdksExpire = sentTelegramTexts.length;
    const expiredBeforeGet = mainEvents.filter(e => e === "pofis:notifications:expired").length;
    annualLeaveGetStatus = 401;
    annualLeaveBody = { code: "SESSION_EXPIRED", error: "Oturum doldu" };
    queuedTelegramUpdates = [{
      update_id: nextUpdateId++,
      message: { chat: { id: 12345678, type: "private" }, text: "/izin", date: epoch },
    }];
    scheduledTick!();
    await Bun.sleep(20);
    expect(mainEvents.filter(e => e === "pofis:notifications:expired").length).toBeGreaterThan(expiredBeforeGet);
    expect(sentTelegramTexts).toHaveLength(textsBeforePdksExpire);

    await invoke("pofis:notifications:sync", { plans: JSON.stringify(emptyWorkPlans()), session: null });
    scheduledTick!();
    await Bun.sleep(0);
    annualLeaveGetStatus = 200;
    annualLeaveBody = annualLeaveSuccessBody;
    annualLeaveConnected = false;
    annualLeaveConnectStatus = 401;
    annualLeaveConnectOverride = { code: "SESSION_EXPIRED", error: "Oturum doldu" };
    const expiredBeforeConnect = mainEvents.filter(e => e === "pofis:notifications:expired").length;
    queuedTelegramUpdates = [{
      update_id: nextUpdateId++,
      message: { chat: { id: 12345678, type: "private" }, text: "/izin", date: epoch },
    }];
    scheduledTick!();
    await Bun.sleep(20);
    expect(mainEvents.filter(e => e === "pofis:notifications:expired").length).toBeGreaterThan(expiredBeforeConnect);
    expect(sentTelegramTexts).toHaveLength(textsBeforePdksExpire);
  } finally {
    intervalSpy.mockRestore();
    notification.stop();
    await rm(directory, { recursive: true, force: true });
  }
});
