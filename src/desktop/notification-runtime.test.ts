import { expect, spyOn, test } from "bun:test";
import { createNotificationRuntime } from "./notification-runtime";
import { createNotificationStore, emptyNotificationAccount, type NotificationAccount, type NotificationStore } from "./notification-store";
import { changeWeekPlan, emptyWorkPlans } from "@/domain/rules/work-plan";
import { defaultNotificationPreferences, type NotificationGoal } from "@/domain/rules/notifications";
import type { AnnualLeaveSnapshotResult } from "./telegram-commands";
import type { NotificationReport, NotificationSession, NotificationStatus } from "./notification-contract";
import { createTelegram, DeliveryError } from "./telegram";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

const at = (time: string) => Date.parse(`2026-10-21T${time}+03:00`);
const plans = JSON.stringify(emptyWorkPlans());

test("ilk oturum hatası toparlanması, rapor bağlantı hatası, bitiş olayı ve Keychain reddi yönetilir", async () => {
  {
    const f = fixture();
    const read = f.deps.readSession;
    f.deps.readSession = async () => { throw new Error("offline"); };
    await expect(f.runtime.sync(plans)).rejects.toThrow("offline");
    f.deps.readSession = read;
    f.time("16:40:31"); await f.runtime.tick();
    await Bun.sleep(0);
    expect(f.runtime.status().active).toBe(true);
    f.runtime.pause();
    f.time("16:41:31"); await f.runtime.tick();
    expect(f.runtime.status().active).toBe(false);
  }

  {
    const f = fixture();
    let unavailable = 0;
    const runtime = createNotificationRuntime({ ...f.deps,
      readReport: async () => { throw Object.assign(new Error("fixture offline"), { code: "CONNECTION_FAILED" }); },
      onUnavailable: () => { unavailable++; },
    });
    await runtime.sync(plans);
    await runtime.refresh();
    expect(runtime.status().active).toBe(true);
    expect(unavailable).toBe(1);
    expect(runtime.status().refreshError).not.toBe("");
    runtime.pause();
  }

  {
    const f = fixture();
    let expired = 0;
    const runtime = createNotificationRuntime({ ...f.deps, onExpired: () => { expired++; } });
    await runtime.sync(plans); await runtime.refresh();
    f.identity(null);
    await runtime.sync(plans);
    expect(runtime.status().active).toBe(false);
    expect(expired).toBe(1);
    runtime.pause();
  }

  {
    const f = fixture(); await f.runtime.sync(plans);
    f.deps.seal = () => { throw new Error("Keychain access denied"); };
    await expect(f.runtime.connectTelegram({})).rejects.toThrow("Keychain access denied");
    expect(f.runtime.status().telegram.connected).toBe(false);
    expect(f.records.get("a".repeat(64))?.telegram).toBeUndefined();
    f.deps.seal = () => "encrypted";
    await f.runtime.connectTelegram({});
    expect(f.records.get("a".repeat(64))?.telegram).toBe("encrypted");
  }
});

test("bağlantı kaldırılırken süren Telegram doğrulaması ve eski gönderim sonucu tercihleri bozmaz", async () => {
  {
    const f = fixture(); await f.runtime.sync(plans);
    let release!: () => void;
    f.deps.verifyTelegram = async () => {
      await new Promise<void>(resolve => { release = resolve; });
      return { token: "fixture", chatId: "12345", label: "@fixture" };
    };
    const connecting = f.runtime.connectTelegram({});
    const rejected = connecting.catch(error => error);
    await f.runtime.disconnectTelegram(); release();
    expect((await rejected).message).toContain("bağlantısı değişti");
    expect(f.runtime.status().telegram.connected).toBe(false);
    expect(f.records.get("a".repeat(64))?.telegram).toBeUndefined();
  }

  {
    const f = fixture(); await f.runtime.sync(plans); await f.enable();
    let release!: () => void;
    let started!: () => void;
    const sending = new Promise<void>(resolve => { started = resolve; });
    f.deps.sendNative = async () => { started(); await new Promise<void>(resolve => { release = resolve; }); };
    f.time("16:50:00"); const tick = f.runtime.tick(); await sending;
    f.runtime.pause(); await f.runtime.sync(plans);
    await f.runtime.save({ ...defaultNotificationPreferences(), leadMinutes: 25 });
    release(); await tick;
    const stored = f.records.get("a".repeat(64))!;
    expect(stored.preferences.leadMinutes).toBe(25);
    expect(stored.preferences.approaching.native).toBe(false);
    expect(stored.deliveries["2026-10-21:approaching:native"]).toBeUndefined();
  }
});

test("hesap değişimi bellek ve disk yazması sırasındaki eski gönderim sonucunu korur", async () => {
  for (const storage of ["bellek", "disk"] as const) {
    const directory = await mkdtemp(join(tmpdir(), "pofis-notification-queue-"));
    const f = fixture();
    if (storage === "disk") f.deps.store = createNotificationStore(directory);
    try {
      await f.runtime.sync(plans); await f.runtime.refresh(); await f.enable();
      let releaseSend!: () => void;
      let startedSend!: () => void;
      const sending = new Promise<void>(resolve => { startedSend = resolve; });
      f.deps.sendNative = async () => { startedSend(); await new Promise<void>(resolve => { releaseSend = resolve; }); };
      f.time("16:50:00");
      const tick = f.runtime.tick(); await sending;

      let releaseSave!: () => void;
      let startedSave!: () => void;
      const saving = new Promise<void>(resolve => { startedSave = resolve; });
      const originalSave = f.deps.store.save;
      f.deps.store.save = async (id, value) => {
        if (id === "a".repeat(64)) {
          startedSave(); await new Promise<void>(resolve => { releaseSave = resolve; });
        }
        await originalSave(id, value);
      };
      const save = f.runtime.save(f.runtime.status().preferences).catch(error => error);
      await saving;
      releaseSend();
      await Bun.sleep(0); // The send result queues behind the unfinished save.
      f.identity({ accountId: "b".repeat(64), expiresAt: at("23:59:00") });
      await f.runtime.sync(plans);
      f.deps.store.save = originalSave;
      releaseSave();
      await save; await tick;
      const oldAccount = await f.deps.store.load("a".repeat(64));
      const newAccount = await f.deps.store.load("b".repeat(64));
      expect(oldAccount.deliveries["2026-10-21:approaching:native"]?.state).toBe("accepted");
      expect(newAccount.deliveries).toEqual({});
      expect(f.runtime.status().recordError).toBe("");
    } finally {
      f.runtime.pause();
      await rm(directory, { recursive: true, force: true });
    }
  }
});

function fixture() {
  let clock = at("16:40:00");
  let identity: NotificationSession | null = { accountId: "a".repeat(64), expiresAt: at("23:59:00") };
  let offline = false;
  const records = new Map<string, NotificationAccount>();
  const sent: string[] = [];
  const goals: (NotificationGoal | null)[] = [];
  const changes: NotificationStatus[] = [];
  let reports = 0;
  const report: NotificationReport = {
    person: { id: "self", name: "Fixture", title: "", unit: "" }, from: "2026-10-19", to: "2026-10-25",
    fetchedAt: new Date(clock).toISOString(), notificationSession: identity,
    passages: [
      { date: "2026-10-19", time: "09:00:00", direction: "in" }, { date: "2026-10-19", time: "17:00:00", direction: "out" },
      { date: "2026-10-20", time: "09:00:00", direction: "in" }, { date: "2026-10-20", time: "17:00:00", direction: "out" },
      { date: "2026-10-21", time: "09:00:00", direction: "in" },
    ],
  };
  const store: NotificationStore = {
    async load(id) { return structuredClone(records.get(id) ?? emptyNotificationAccount()); },
    async save(id, value) { records.set(id, structuredClone(value)); },
  };
  const deps = {
    store, now: () => clock, nativeSupported: true, secureStorageAvailable: () => true,
    async readSession() { return identity; },
    async readReport() {
      reports++; if (offline) throw new Error("offline");
      return structuredClone({ ...report, notificationSession: identity });
    },
    seal: () => "encrypted", unseal: () => ({ token: "fixture", chatId: "12345", label: "@fixture" }),
    async verifyTelegram() { return { token: "fixture", chatId: "12345", label: "@fixture" }; },
    async sendNative(_title: string, _body: string) { sent.push("native"); },
    async sendTelegram() { sent.push("telegram"); },
    onChange(status: NotificationStatus) { changes.push(status); }, onReport() {}, onGoal(goal: NotificationGoal | null) { goals.push(goal); },
  };
  const runtime = createNotificationRuntime(deps);
  const enable = async () => runtime.save({ ...defaultNotificationPreferences(), approaching: { native: true, telegram: true }, reached: { native: true, telegram: true } });
  return { runtime, deps, report, records, sent, goals, changes, enable,
    time: (value: string) => { clock = at(value); }, offline: () => { offline = true; },
    identity: (value: NotificationSession | null) => { identity = value; }, reports: () => reports };
}

test("Telegram bekleme taşması disk kaydını bozmaz ve erken göndermez", async () => {
  for (const seconds of [1e306, 9_007_000_000_000]) {
    const directory = await mkdtemp(join(tmpdir(), "pofis-notification-rate-limit-"));
    const f = fixture();
    const store = createNotificationStore(directory);
    f.deps.store = store;
    const telegram = createTelegram(async () => Response.json({ ok: false, error_code: 429, parameters: { retry_after: seconds } }, { status: 429 }));
    f.deps.sendTelegram = async () => {
      f.sent.push("telegram");
      await telegram.send({ token: "fixture", chatId: "12345", label: "@fixture" }, "Başlık", "Gövde");
    };
    try {
      await f.runtime.sync(plans);
      await f.runtime.connectTelegram({});
      await f.runtime.save({ ...defaultNotificationPreferences(), approaching: { native: false, telegram: true } });
      await f.runtime.refresh();
      f.time("16:50:00"); await f.runtime.tick();
      const delivery = (await store.load("a".repeat(64))).deliveries["2026-10-21:approaching:telegram"];
      expect(delivery).toMatchObject({ state: "failed", attempts: 1, retryAt: Number.MAX_SAFE_INTEGER });
      f.time("16:50:30"); await f.runtime.tick();
      expect(f.sent).toEqual(["telegram"]);
      expect((await store.load("a".repeat(64))).deliveries["2026-10-21:approaching:telegram"]).toEqual(delivery);
    } finally { f.runtime.pause(); await rm(directory, { recursive: true, force: true }); }
  }
});

test("geciken eski plan hatası ve bağlantısız senkronizasyon yeni oturumu/planı bozamaz", async () => {
  for (const code of ["NETWORK_ERROR", "SESSION_EXPIRED"]) {
    const f = fixture(); await f.runtime.sync(plans); await f.runtime.refresh();
    const read = f.deps.readSession;
    let rejectOld!: (error: Error) => void;
    f.deps.readSession = () => new Promise((_resolve, reject) => { rejectOld = reject; });
    const old = f.runtime.sync(plans).catch(error => error);
    let sessionReads = 0;
    f.deps.readSession = async () => { sessionReads++; return read(); };
    const nextPlans = JSON.stringify({ defaultPlan: [480, 480, 540, 480, 480, 0, 0], weekOverrides: {} });
    await f.runtime.sync(nextPlans);
    rejectOld(Object.assign(new Error("offline"), { code })); await old;
    f.time("16:40:31"); await f.runtime.tick(); await Bun.sleep(0);
    expect(f.goals.at(-1)?.at).toBe(at("18:00:00"));
    expect(f.runtime.status().active).toBe(true);
    expect(sessionReads).toBe(1);
    f.runtime.pause();
  }

  {
    const f = fixture(); await f.runtime.sync(plans); await f.runtime.refresh();
    const read = f.deps.readSession;
    let release!: (value: NotificationSession | null) => void;
    f.deps.readSession = () => new Promise(resolve => { release = resolve; });
    const old = f.runtime.sync(plans);
    f.deps.readSession = read;
    await f.runtime.sync(plans);
    release(null); await old;
    expect(f.runtime.status().active).toBe(true);
    expect(f.goals.at(-1)?.at).toBe(at("17:00:00"));
    f.runtime.pause();
  }
});

test("oturum yenilenirken önce/sonra başlayan eski rapor ve eski heartbeat hatası yeni oturumu kapatmaz", async () => {
  for (const order of ["önce", "sonra"] as const) {
    const f = fixture(); await f.runtime.sync(plans); await f.runtime.refresh();
    const renewed = { accountId: "a".repeat(64), expiresAt: at("23:59:30") };
    let releaseReport: ((value: NotificationReport) => void) | undefined;
    f.deps.readReport = () => new Promise(resolve => { releaseReport = resolve; });
    let pendingReport = order === "önce" ? f.runtime.refresh() : undefined;
    let releaseSync!: (value: NotificationSession | null) => void;
    f.deps.readSession = () => new Promise(resolve => { releaseSync = resolve; });
    const pendingSync = f.runtime.sync(plans);
    if (order === "sonra") pendingReport = f.runtime.refresh();
    releaseReport?.({ ...f.report, notificationSession: renewed });
    await pendingReport;
    releaseSync(renewed); await pendingSync;
    expect(f.runtime.status().active).toBe(true);
    f.runtime.pause();
  }

  {
    const f = fixture();
    let rejectHeartbeat!: (error: Error) => void;
    let expired = 0;
    const deps = { ...f.deps,
      heartbeat: () => new Promise<void>((_resolve, reject) => { rejectHeartbeat = reject; }),
      onExpired: () => { expired++; },
    };
    const runtime = createNotificationRuntime(deps);
    await runtime.sync(plans); await runtime.refresh(); await runtime.tick();
    let releaseSync!: (value: NotificationSession | null) => void;
    deps.readSession = () => new Promise(resolve => { releaseSync = resolve; });
    const pendingSync = runtime.sync(plans);
    rejectHeartbeat(Object.assign(new Error("old session"), { code: "SESSION_EXPIRED" }));
    await Bun.sleep(0);
    const renewed = { accountId: "a".repeat(64), expiresAt: at("23:59:30") };
    f.identity(renewed); releaseSync(renewed); await pendingSync;
    expect(runtime.status().active).toBe(true);
    expect(expired).toBe(0);
    runtime.pause();
  }
});

test("son bilinen açık girişte yenileme hatası, opt-in/30dk yenilemesi ve çıkışta iptal yönetilir", async () => {
  {
    const f = fixture(); await f.runtime.sync(plans); await f.runtime.connectTelegram({}); await f.enable();
    f.time("16:50:00"); await f.runtime.tick();
    f.offline(); f.time("17:00:00"); await f.runtime.refresh(); await f.runtime.tick();
    expect(f.sent).toEqual(["native", "telegram", "native", "telegram"]);
    expect(f.runtime.status().refreshError).toContain("son alınan kayıt");
    await f.runtime.tick(); expect(f.sent).toHaveLength(4);
    f.runtime.pause();
  }

  {
    const f = fixture(); await f.runtime.sync(plans);
    f.time("16:50:00"); await f.runtime.tick(); expect(f.sent).toEqual([]);
    expect(f.reports()).toBe(1);
    f.time("17:10:00"); await f.runtime.tick(); expect(f.reports()).toBe(2);
    await f.runtime.tick(); expect(f.reports()).toBe(2);
    f.runtime.pause();
  }

  {
    const f = fixture(); await f.runtime.sync(plans); await f.enable();
    f.report.passages.push({ date: "2026-10-21", time: "16:45:00", direction: "out" });
    await f.runtime.refresh(); f.time("16:50:00"); await f.runtime.tick();
    expect(f.sent).toEqual([]);
    f.runtime.pause();
  }
});

test("plan değişikliğinde rapor/oturum hatası ve gönderim kaydı yarışı eski hedefi göndermez", async () => {
  {
    const f = fixture(); await f.runtime.sync(plans); await f.enable(); f.offline();
    await f.runtime.sync(JSON.stringify({ defaultPlan: [480, 480, 540, 480, 480, 0, 0], weekOverrides: {} }));
    f.time("16:50:00"); await f.runtime.tick(); expect(f.sent).toEqual([]);
    f.time("17:50:00"); await f.runtime.tick(); expect(f.sent).toEqual(["native"]);
    f.runtime.pause();
  }

  {
    const f = fixture();
    const session = "1".repeat(64);
    f.identity({ accountId: "a".repeat(64), expiresAt: at("23:59:00"), workPlanSession: session });
    await f.runtime.sync(plans, session); await f.runtime.refresh(); await f.enable();
    const read = f.deps.readSession;
    const nextPlans = JSON.stringify({ defaultPlan: [480, 480, 540, 480, 480, 0, 0], weekOverrides: {} });
    f.deps.readSession = async () => { throw new Error("offline"); };
    f.time("16:49:55");
    await expect(f.runtime.sync(nextPlans, session)).rejects.toThrow("offline");
    expect(f.goals.at(-1)).toBeNull();
    f.time("16:50:00"); await f.runtime.tick();
    expect(f.sent).toEqual([]);

    f.deps.readSession = read;
    f.time("16:50:26"); await f.runtime.tick(); await Bun.sleep(0);
    await f.runtime.refresh();
    f.time("17:50:00"); await f.runtime.tick();
    expect(f.sent).toEqual(["native"]);
    f.runtime.pause();
  }

  {
    const f = fixture();
    const session = "1".repeat(64);
    const identity = { accountId: "a".repeat(64), expiresAt: at("23:59:00"), workPlanSession: session };
    f.identity(identity);
    await f.runtime.sync(plans, session); await f.runtime.refresh(); await f.enable();
    let releaseSave!: () => void;
    let startedSave!: () => void;
    const saving = new Promise<void>(resolve => { startedSave = resolve; });
    const heldSave = new Promise<void>(resolve => { releaseSave = resolve; });
    const save = f.deps.store.save;
    f.deps.store.save = async (id, value) => {
      if (Object.values(value.deliveries).some(delivery => delivery.state === "pending")) {
        startedSave(); await heldSave;
      }
      await save(id, value);
    };
    f.time("16:50:00");
    const tick = f.runtime.tick(); await saving;
    let releaseSession!: (value: NotificationSession) => void;
    f.deps.readSession = () => new Promise(resolve => { releaseSession = resolve; });
    const nextPlans = JSON.stringify({ defaultPlan: [480, 480, 540, 480, 480, 0, 0], weekOverrides: {} });
    const sync = f.runtime.sync(nextPlans, session);
    releaseSave(); await tick;
    expect(f.sent).toEqual([]);
    expect(f.records.get(identity.accountId)?.deliveries["2026-10-21:approaching:native"]).toBeUndefined();
    releaseSession(identity); await sync;
    f.runtime.pause();
  }
});

test("kalıcı gönderim kaydı korunur; ön süre ve kanal değişikliği sıfırlar, aynı tercih değiştirmez", async () => {
  {
    const f = fixture(); await f.runtime.sync(plans); await f.enable();
    f.time("16:50:00"); await f.runtime.tick();
    expect(f.sent).toEqual(["native"]);
    const reopened = createNotificationRuntime(f.deps);
    await reopened.sync(plans); await reopened.tick();
    expect(f.sent).toEqual(["native"]);
    expect(f.records.get("a".repeat(64))!.deliveries["2026-10-21:approaching:native"].state).toBe("accepted");
    f.runtime.pause(); reopened.pause();
  }

  {
    const f = fixture();
    const accountId = "a".repeat(64);
    const previous = emptyNotificationAccount();
    previous.deliveries["2026-10-20:approaching:telegram"] = { state: "accepted", attempts: 1, retryAt: 0 };
    f.records.set(accountId, previous);
    f.time("14:00:00");
    await f.runtime.sync(plans); await f.runtime.refresh(); await f.runtime.connectTelegram({});
    const preferences = { ...defaultNotificationPreferences(), leadMinutes: 45, approaching: { native: true, telegram: true } };
    await f.runtime.save(preferences);
    f.time("16:15:00"); await f.runtime.tick();
    expect(f.sent).toEqual(["native", "telegram"]);
    f.time("16:20:00"); await f.runtime.save({ ...preferences, leadMinutes: 25 });
    expect(Object.keys(f.records.get(accountId)!.deliveries)).toEqual(["2026-10-20:approaching:telegram"]);
    const reopened = createNotificationRuntime(f.deps);
    await reopened.sync(plans); await reopened.refresh();
    f.time("16:35:00"); await reopened.tick(); await reopened.tick();
    expect(f.sent).toEqual(["native", "telegram", "native", "telegram"]);
    f.runtime.pause(); reopened.pause();
  }

  {
    const f = fixture(); await f.runtime.sync(plans); await f.runtime.refresh(); await f.enable();
    const preferences = f.runtime.status().preferences;
    f.time("16:50:10"); await f.runtime.save(preferences); await f.runtime.tick();
    expect(f.sent).toEqual(["native"]);
    const deliveries = structuredClone(f.records.get("a".repeat(64))!.deliveries);
    await f.runtime.save(preferences); await f.runtime.tick();
    expect(f.records.get("a".repeat(64))!.deliveries).toEqual(deliveries);
    expect(f.sent).toEqual(["native"]);
    f.runtime.pause();
  }

  {
    const f = fixture(); await f.runtime.sync(plans); await f.runtime.refresh(); await f.enable();
    f.time("16:50:00"); await f.runtime.tick();
    const preferences = f.runtime.status().preferences;
    f.time("16:50:10");
    await f.runtime.save({ ...preferences, approaching: { ...preferences.approaching, telegram: false } });
    await f.runtime.tick();
    expect(f.sent).toEqual(["native"]);
    expect(f.records.get("a".repeat(64))!.deliveries).toEqual({});
    await f.runtime.sync(JSON.stringify({ defaultPlan: [480, 480, 490, 480, 480, 0, 0], weekOverrides: {} }));
    f.time("17:00:00"); await f.runtime.tick();
    expect(f.sent).toEqual(["native", "native"]);
    f.runtime.pause();
  }
});

test("ayar değişirken eski gönderim yazılmaz; tercih kayıt hatası ve disk sıfırlaması korunur", async () => {
  for (const outcome of ["başarılı", "hatalı"] as const) {
    const f = fixture(); await f.runtime.sync(plans); await f.runtime.refresh(); await f.runtime.connectTelegram({}); await f.enable();
    let release!: () => void;
    let started!: () => void;
    const sending = new Promise<void>(resolve => { started = resolve; });
    f.deps.sendNative = async () => {
      f.sent.push("native"); started();
      await new Promise<void>(resolve => { release = resolve; });
      if (outcome === "hatalı") throw new DeliveryError("old delivery failed", null, true);
    };
    f.time("16:50:00"); const tick = f.runtime.tick(); await sending;
    f.time("16:51:00"); await f.runtime.save({ ...f.runtime.status().preferences, leadMinutes: 5 });
    release(); await tick;
    expect(f.sent).toEqual(["native"]);
    expect(f.records.get("a".repeat(64))!.deliveries).toEqual({});
    expect(f.runtime.status().deliveryErrors).toEqual({});
    f.deps.sendNative = async () => { f.sent.push("native"); };
    f.time("16:55:00"); await f.runtime.tick();
    expect(f.sent).toEqual(["native", "native", "telegram"]);
    f.runtime.pause();
  }

  {
    const f = fixture(); await f.runtime.sync(plans); await f.runtime.refresh(); await f.enable();
    f.time("16:50:00"); await f.runtime.tick();
    const preferences = f.runtime.status().preferences;
    const stored = structuredClone(f.records.get("a".repeat(64))!);
    const save = f.deps.store.save;
    f.deps.store.save = async () => { throw new Error("disk"); };
    await expect(f.runtime.save({ ...preferences, leadMinutes: 5 })).rejects.toThrow("disk");
    f.deps.store.save = save;
    expect(f.runtime.status().preferences).toEqual(preferences);
    expect(f.records.get("a".repeat(64))).toEqual(stored);
    await f.runtime.tick(); expect(f.sent).toEqual(["native"]);
    f.runtime.pause();
  }

  {
    const directory = await mkdtemp(join(tmpdir(), "pofis-notification-reset-"));
    const f = fixture();
    f.deps.store = createNotificationStore(directory);
    try {
      await f.runtime.sync(plans); await f.runtime.refresh(); await f.enable();
      let release!: () => void;
      let started!: () => void;
      const sending = new Promise<void>(resolve => { started = resolve; });
      f.deps.sendNative = async () => { f.sent.push("native"); started(); await new Promise<void>(resolve => { release = resolve; }); };
      f.time("16:50:00"); const tick = f.runtime.tick(); await sending;
      f.runtime.pause(); await f.runtime.sync(plans);
      f.time("16:51:00"); await f.runtime.save({ ...f.runtime.status().preferences, leadMinutes: 5 });
      release(); await tick;
      const stored = await f.deps.store.load("a".repeat(64));
      expect(stored.preferences.leadMinutes).toBe(5);
      expect(stored.deliveries).toEqual({});
      f.deps.sendNative = async () => { f.sent.push("native"); };
      const reopened = createNotificationRuntime(f.deps);
      await reopened.sync(plans); await reopened.refresh();
      f.time("16:55:00"); await reopened.tick(); await reopened.tick();
      expect(f.sent).toEqual(["native", "native"]);
      reopened.pause();
    } finally {
      f.runtime.pause();
      await rm(directory, { recursive: true, force: true });
    }
  }
});

test("uyku dönüşü, hesap değişimi/TTL ayrımı ve eski oturum/rapor izolasyonu korunur", async () => {
  {
    const f = fixture(); await f.runtime.sync(plans); await f.enable();
    f.time("16:50:20"); await f.runtime.resume(); expect(f.sent).toEqual([]);
    f.time("17:00:00"); await f.runtime.tick(); expect(f.sent).toEqual(["native"]);
    f.runtime.pause();
  }

  {
    const f = fixture(); await f.runtime.sync(plans); await f.enable();
    f.identity({ accountId: "b".repeat(64), expiresAt: at("16:55:00") }); await f.runtime.sync(plans);
    expect(f.runtime.status().preferences.reached.native).toBe(false);
    await f.enable(); f.time("17:00:00"); await f.runtime.tick(); expect(f.sent).toEqual([]);
    expect(f.runtime.status().active).toBe(false);
    f.runtime.pause();
  }

  {
    const f = fixture();
    const firstSession = "1".repeat(64);
    const secondSession = "2".repeat(64);
    f.identity({ accountId: "a".repeat(64), expiresAt: at("23:59:00"), workPlanSession: firstSession });
    await f.runtime.sync(plans, firstSession);
    await f.runtime.refresh();
    expect(f.goals.at(-1)?.at).toBe(at("17:00:00"));

    f.identity({ accountId: "b".repeat(64), expiresAt: at("23:59:00"), workPlanSession: secondSession });
    await expect(f.runtime.sync(plans, firstSession)).rejects.toThrow();
    expect(f.runtime.status().active).toBe(false);
    expect(f.goals.at(-1)).toBeNull();

    const nextPlans = JSON.stringify({ defaultPlan: [480, 480, 540, 480, 480, 0, 0], weekOverrides: {} });
    await f.runtime.sync(nextPlans, secondSession);
    await f.runtime.refresh();
    expect(f.goals.at(-1)?.at).toBe(at("18:00:00"));

    await expect(f.runtime.sync(plans, firstSession)).rejects.toThrow();
    expect(f.runtime.status().active).toBe(true);
    expect(f.goals.at(-1)?.at).toBe(at("18:00:00"));
    f.runtime.pause();
    expect(f.goals.at(-1)).toBeNull();
  }

  {
    const f = fixture();
    const current = { accountId: "a".repeat(64), expiresAt: at("23:59:00"), workPlanSession: "2".repeat(64) };
    f.identity(current);
    await f.runtime.sync(plans, current.workPlanSession);
    await f.runtime.refresh();
    f.deps.readReport = async () => ({ ...f.report,
      notificationSession: { ...current, workPlanSession: "1".repeat(64) } });
    await f.runtime.refresh();
    expect(f.runtime.status().active).toBe(false);
    expect(f.goals.at(-1)).toBeNull();
    f.runtime.pause();
  }
});

test("Telegram reddi native gönderimi durdurmaz; hız sınırı beklemesi ve üç deneme sınırı uygulanır", async () => {
  {
    const f = fixture();
    f.deps.sendTelegram = async () => { f.sent.push("telegram-attempt"); throw new DeliveryError("timeout", null, true); };
    await f.runtime.sync(plans); await f.runtime.connectTelegram({}); await f.enable();
    f.time("16:50:00"); await f.runtime.tick(); await f.runtime.tick();
    expect(f.sent).toEqual(["native", "telegram-attempt"]);
    expect(f.records.get("a".repeat(64))!.deliveries["2026-10-21:approaching:telegram"].state).toBe("unknown");
    f.runtime.pause();
  }

  {
    const f = fixture();
    f.deps.sendTelegram = async () => { f.sent.push("attempt"); throw new DeliveryError("rate limit", 1000); };
    await f.runtime.sync(plans); await f.runtime.connectTelegram({}); await f.enable();
    for (const time of ["16:50:00", "16:50:00", "16:50:01", "16:50:02", "16:50:03"]) { f.time(time); await f.runtime.tick(); }
    expect(f.sent).toEqual(["native", "attempt", "attempt", "attempt"]);
    f.runtime.pause();
  }
});

test("aynı hesaba yeniden bağlanırken accepted/failed/unknown gönderim sonuçları korunur", async () => {
  for (const outcome of ["accepted", "failed", "unknown"] as const) {
    const directory = await mkdtemp(join(tmpdir(), "pofis-notification-retry-"));
    const f = fixture();
    f.deps.store = createNotificationStore(directory);
    try {
      await f.runtime.sync(plans); await f.runtime.refresh(); await f.runtime.connectTelegram({});
      await f.runtime.save({ ...defaultNotificationPreferences(), approaching: { native: false, telegram: true } });
      let release!: () => void;
      let started!: () => void;
      const sending = new Promise<void>(resolve => { started = resolve; });
      f.deps.sendTelegram = async () => {
        f.sent.push("telegram");
        if (f.sent.length === 1) {
          started(); await new Promise<void>(resolve => { release = resolve; });
          if (outcome === "failed") throw new DeliveryError("rate limit", 1000);
          if (outcome === "unknown") throw new DeliveryError("timeout", null, true);
        }
      };
      f.time("16:50:00");
      const first = f.runtime.tick(); await sending;
      f.runtime.pause(); await f.runtime.sync(plans); await f.runtime.refresh();
      release(); await first;
      expect((await f.deps.store.load("a".repeat(64))).deliveries["2026-10-21:approaching:telegram"].state).toBe(outcome);
      f.time("16:50:01"); await f.runtime.tick();
      expect(f.sent).toEqual(outcome === "failed" ? ["telegram", "telegram"] : ["telegram"]);
      expect((await f.deps.store.load("a".repeat(64))).deliveries["2026-10-21:approaching:telegram"].state)
        .toBe(outcome === "unknown" ? "unknown" : "accepted");
    } finally {
      f.runtime.pause();
      await rm(directory, { recursive: true, force: true });
    }
  }
});

test("kayıt yazma hatası ve hesap değişirken başarısız/tamamlanan eski kayıt yeni oturumu etkilemez", async () => {
  {
    const f = fixture(); await f.runtime.sync(plans); await f.runtime.refresh(); await f.enable();
    const save = f.deps.store.save;
    f.deps.store.save = async () => { throw new Error("disk"); };
    f.time("16:50:00"); await f.runtime.tick();
    expect(f.sent).toEqual([]);
    expect(f.runtime.status().refreshError).toBe("");
    expect(f.runtime.status().recordError).toContain("yazılamadı");
    expect(f.changes.at(-1)?.recordError).toContain("yazılamadı");

    await f.runtime.refresh();
    expect(f.runtime.status().recordError).toContain("yazılamadı");
    f.deps.store.save = save;
    await f.runtime.tick();
    expect(f.sent).toEqual(["native"]);
    expect(f.runtime.status().recordError).toBe("");
    expect(f.changes.at(-1)?.recordError).toBe("");
    f.runtime.pause();
  }

  for (const outcome of ["başarısız", "tamamlanan"] as const) {
    const f = fixture();
    const changes: NotificationStatus[] = [];
    const runtime = createNotificationRuntime({ ...f.deps, onChange: status => { changes.push(status); } });
    const warn = spyOn(console, "warn").mockImplementation(() => {});
    let started!: () => void;
    let release!: () => void;
    let reject!: (error: Error) => void;
    const writing = new Promise<void>(resolve => { started = resolve; });
    const blocked = new Promise<void>((resolve, fail) => { release = resolve; reject = fail; });
    let tick: Promise<void> | undefined;
    try {
      await runtime.sync(plans); await runtime.refresh();
      await runtime.save({ ...defaultNotificationPreferences(), approaching: { native: true, telegram: false } });
      const save = f.deps.store.save;
      f.deps.store.save = async (id, value) => {
        if (id === "a".repeat(64)) { started(); await blocked; }
        await save(id, value);
      };
      f.time("16:50:00"); tick = runtime.tick(); await writing;
      f.identity({ accountId: "b".repeat(64), expiresAt: at("23:59:00") });
      await runtime.sync(plans); await runtime.refresh();
      const newSessionChanges = changes.length;
      if (outcome === "başarısız") reject(new Error("fixture disk failure")); else release();
      await tick;
      expect(runtime.status().active).toBe(true);
      expect(runtime.status().refreshError).toBe("");
      expect(runtime.status().recordError).toBe("");
      expect(changes.slice(newSessionChanges).every(status => status.refreshError === "" && status.recordError === "")).toBe(true);
      expect(f.sent).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(outcome === "başarısız" ? 1 : 0);
      await runtime.save({ ...defaultNotificationPreferences(), reached: { native: true, telegram: false } });
      f.time("17:00:00"); await runtime.tick();
      expect(f.sent).toEqual(["native"]);
    } finally {
      release();
      await tick;
      runtime.pause();
      warn.mockRestore();
    }
  }
});

test("geciken/yanıt vermeyen rapor, menü çubuğu hedefi ve onProgress yaşam döngüsü tutarlıdır", async () => {
  {
    const f = fixture(); await f.runtime.sync(plans); await f.enable();
    let release!: (value: Awaited<ReturnType<typeof f.deps.readReport>>) => void;
    f.deps.readReport = () => new Promise(resolve => { release = resolve; });
    const pending = f.runtime.refresh(); await new Promise(resolve => setTimeout(resolve, 0));
    f.runtime.pause(); release(f.report); await pending;
    expect(f.runtime.status().active).toBe(false); f.time("16:50:00"); await f.runtime.tick(); expect(f.sent).toEqual([]);
  }

  {
    const f = fixture(); await f.runtime.sync(plans); await f.runtime.refresh(); await f.enable();
    let release!: (value: Awaited<ReturnType<typeof f.deps.readReport>>) => void;
    f.deps.readReport = () => new Promise(resolve => { release = resolve; });
    const pending = f.runtime.refresh();
    f.time("16:50:00"); await f.runtime.tick();
    expect(f.sent).toEqual(["native"]);
    release(f.report); await pending;
    f.runtime.pause();
  }

  {
    const f = fixture();
    await f.runtime.sync(plans);
    await f.runtime.refresh();
    expect(f.goals.at(-1)).toEqual({ date: "2026-10-21", at: at("17:00:00"), firstEntry: at("09:00:00") });
    f.time("16:59:00");
    await f.runtime.tick();
    expect(f.goals.at(-1)?.at).toBe(at("17:00:00"));
    f.report.passages.push({ date: "2026-10-21", time: "16:59:30", direction: "out" });
    await f.runtime.refresh();
    expect(f.goals.at(-1)).toBeNull();
    f.runtime.pause();
    expect(f.goals.at(-1)).toBeNull();
  }

  {
    const f = fixture();
    const snapshots: unknown[] = [];
    const runtime = createNotificationRuntime({
      ...f.deps,
      onProgress: snapshot => snapshots.push(snapshot),
    });
    await runtime.sync(plans);
    await runtime.refresh();
    expect(snapshots.at(-1)).toMatchObject({
      date: "2026-10-21",
      running: true,
      dailyGoalSeconds: 8 * 3600,
      weeklyTargetSeconds: 40 * 3600,
    });
    runtime.pause();
    expect(snapshots.at(-1)).toBeNull();
  }
});

test("açığı kapatma hedefi, yakın eşik birleştirme ve Cuma haftalık 40 saat hedefi çalışır", async () => {
  {
    const f = fixture();
    f.report.passages[1].time = "16:15:00"; // Pazartesi 45 dk açık -> Çarşamba kapanış 17:45:00
    const delivered: { title: string; body: string }[] = [];
    f.deps.sendNative = async (title, body) => { delivered.push({ title, body }); };
    await f.runtime.sync(plans);
    await f.runtime.refresh();
    expect(f.goals.at(-1)).toEqual({ date: "2026-10-21", at: at("17:00:00"), firstEntry: at("09:00:00"), catchUpAt: at("17:45:00") });

    await f.runtime.save({
      ...defaultNotificationPreferences(),
      reached: { native: true, telegram: false },
      catchUpReached: { native: true, telegram: false },
    });
    f.time("17:00:00");
    await f.runtime.tick();
    expect(delivered).toHaveLength(1);
    expect(delivered[0].title).toBe("Hedef çıkış saatin geldi");

    f.time("17:45:00");
    await f.runtime.tick();
    expect(delivered).toHaveLength(2);
    expect(delivered[1].title).toBe("Haftalık açığın kapandı");
    expect(delivered[1].body).toContain("17:45");

    const early = fixture();
    early.report.passages[1].time = "16:15:00";
    await early.runtime.sync(plans);
    await early.runtime.refresh();
    await early.runtime.save({ ...defaultNotificationPreferences(), catchUpReached: { native: true, telegram: false } });
    early.report.passages.push({ date: "2026-10-21", time: "17:20:00", direction: "out" });
    await early.runtime.refresh();
    expect(early.goals.at(-1)).toBeNull();
    early.time("17:45:00");
    await early.runtime.tick();
    expect(early.sent).toEqual([]);

    const midnight = fixture();
    midnight.report.passages[1].time = "09:30:00";
    await midnight.runtime.sync(plans);
    await midnight.runtime.refresh();
    expect(midnight.goals.at(-1)).toEqual({ date: "2026-10-21", at: at("17:00:00"), firstEntry: at("09:00:00") });
    f.runtime.pause();
    early.runtime.pause();
    midnight.runtime.pause();
  }

  {
    const f = fixture();
    f.report.passages[1].time = "16:59:30";
    const delivered: { title: string; body: string }[] = [];
    f.deps.sendNative = async (title, body) => { delivered.push({ title, body }); };
    await f.runtime.sync(plans);
    await f.runtime.refresh();
    await f.runtime.save({
      ...defaultNotificationPreferences(),
      reached: { native: true, telegram: false },
      catchUpReached: { native: true, telegram: false },
    });
    f.time("17:00:30");
    await f.runtime.tick();
    expect(delivered).toHaveLength(1);
    expect(delivered[0].title).toBe("Hedef çıkış ve açık tamamlandı");
    f.time("17:00:45");
    await f.runtime.tick();
    expect(delivered).toHaveLength(1);

    const onlyCatchUp = fixture();
    onlyCatchUp.report.passages[1].time = "16:59:30";
    const single: string[] = [];
    onlyCatchUp.deps.sendNative = async (title) => { single.push(title); };
    await onlyCatchUp.runtime.sync(plans);
    await onlyCatchUp.runtime.refresh();
    await onlyCatchUp.runtime.save({
      ...defaultNotificationPreferences(),
      reached: { native: false, telegram: false },
      catchUpReached: { native: true, telegram: false },
    });
    onlyCatchUp.time("17:00:30");
    await onlyCatchUp.runtime.tick();
    expect(single).toEqual(["Haftalık açığın kapandı"]);
    f.runtime.pause();
    onlyCatchUp.runtime.pause();
  }

  {
    const friday = (time: string) => Date.parse(`2026-10-23T${time}+03:00`);
    const createFridayFixture = (priorExtraMinutes: number) => {
      let clock = friday("09:00:00");
      const identity: NotificationSession = { accountId: "a".repeat(64), expiresAt: friday("23:59:00") };
      const records = new Map<string, NotificationAccount>();
      const delivered: { title: string; body: string }[] = [];
      const goals: (NotificationGoal | null)[] = [];
      const thursdayExitHour = 17 + Math.floor(priorExtraMinutes / 60);
      const thursdayExitMinute = String(priorExtraMinutes % 60).padStart(2, "0");
      const report: NotificationReport = {
        person: { id: "self", name: "Fixture", title: "", unit: "" },
        from: "2026-10-19",
        to: "2026-10-25",
        fetchedAt: new Date(clock).toISOString(),
        notificationSession: identity,
        passages: [
          { date: "2026-10-19", time: "09:00:00", direction: "in" }, { date: "2026-10-19", time: "17:00:00", direction: "out" },
          { date: "2026-10-20", time: "09:00:00", direction: "in" }, { date: "2026-10-20", time: "17:00:00", direction: "out" },
          { date: "2026-10-21", time: "09:00:00", direction: "in" }, { date: "2026-10-21", time: "17:00:00", direction: "out" },
          { date: "2026-10-22", time: "09:00:00", direction: "in" }, { date: "2026-10-22", time: `${String(thursdayExitHour).padStart(2, "0")}:${thursdayExitMinute}:00`, direction: "out" },
          { date: "2026-10-23", time: "09:00:00", direction: "in" },
        ],
      };
      const runtime = createNotificationRuntime({
        store: {
          async load(id) { return structuredClone(records.get(id) ?? emptyNotificationAccount()); },
          async save(id, value) { records.set(id, structuredClone(value)); },
        },
        now: () => clock,
        nativeSupported: true,
        secureStorageAvailable: () => true,
        async readSession() { return identity; },
        async readReport() { return structuredClone(report); },
        seal: () => "encrypted",
        unseal: () => ({ token: "fixture", chatId: "12345", label: "@fixture" }),
        async verifyTelegram() { return { token: "fixture", chatId: "12345", label: "@fixture" }; },
        async sendNative(title, body) { delivered.push({ title, body }); },
        async sendTelegram() {},
        onChange() {},
        onReport() {},
        onGoal(goal) { goals.push(goal); },
      });
      return { runtime, delivered, goals, records, time: (value: string) => { clock = friday(value); } };
    };

    const early = createFridayFixture(120);
    await early.runtime.sync(plans);
    await early.runtime.refresh();
    expect(early.goals.at(-1)).toEqual({
      date: "2026-10-23",
      at: friday("17:00:00"),
      firstEntry: friday("09:00:00"),
      weeklyAt: friday("15:00:00"),
      weeklyTargetSeconds: 40 * 3600,
    });
    await early.runtime.save({
      ...defaultNotificationPreferences(),
      reached: { native: true, telegram: false },
      weeklyReached: { native: true, telegram: false },
    });
    early.time("15:00:05");
    await early.runtime.tick();
    expect(early.delivered).toEqual([{
      title: "Haftalık hedefin tamamlandı",
      body: expect.stringContaining("40 sa"),
    }]);
    expect(early.records.get("a".repeat(64))?.deliveries["2026-10-23:weekly-reached:native"]?.state).toBe("accepted");
    early.time("17:00:05");
    await early.runtime.tick();
    expect(early.delivered).toHaveLength(2);
    expect(early.delivered[1].title).toBe("Hedef çıkış saatin geldi");

    await early.runtime.save({
      ...defaultNotificationPreferences(),
      reached: { native: false, telegram: false },
      weeklyReached: { native: true, telegram: false },
    });
    expect(early.records.get("a".repeat(64))?.deliveries["2026-10-23:weekly-reached:native"]).toBeUndefined();

    const aligned = createFridayFixture(0);
    await aligned.runtime.sync(plans);
    await aligned.runtime.refresh();
    await aligned.runtime.save({
      ...defaultNotificationPreferences(),
      reached: { native: true, telegram: false },
      weeklyReached: { native: true, telegram: false },
    });
    aligned.time("17:00:05");
    await aligned.runtime.tick();
    expect(aligned.delivered).toEqual([{
      title: "Günlük ve haftalık hedefin tamamlandı",
      body: expect.stringContaining("40 sa"),
    }]);

    const alreadyDone = createFridayFixture(480);
    await alreadyDone.runtime.sync(plans);
    await alreadyDone.runtime.refresh();
    expect(alreadyDone.goals.at(-1)?.weeklyAt).toBeUndefined();

    early.runtime.pause();
    aligned.runtime.pause();
    alreadyDone.runtime.pause();
  }
});

test("günün yemek menüsü ve giriş alındığında günün özeti bildirimleri tek seferde gönderilir", async () => {
  {
    const f = fixture();
    f.report.passages = [];
    const delivered: { title: string; body: string }[] = [];
    let currentMeal: { summary: string; brief?: string; detail: string } | null = {
      summary: "Orman Kebabı · Hünkar Beğendi",
      detail: "Ana yemek: Orman Kebabı · Hünkar Beğendi",
    };
    let mealReads = 0;
    const runtime = createNotificationRuntime({
      ...f.deps,
      readMeal: async () => {
        mealReads++;
        return currentMeal;
      },
      sendNative: async (title, body) => {
        delivered.push({ title, body });
      },
      sendTelegram: async (_creds, title, body) => {
        delivered.push({ title, body });
      },
    });

    await runtime.sync(plans);
    await runtime.refresh();
    f.time("09:00:00");
    await runtime.save({
      ...defaultNotificationPreferences(),
      dailyMeal: { native: true, telegram: false },
      mealTime: "12:15",
    });

    f.time("12:14:00");
    await runtime.tick();
    expect(mealReads).toBe(0);
    expect(delivered).toHaveLength(0);

    currentMeal = null;
    f.time("12:15:05");
    await runtime.tick();
    expect(mealReads).toBe(1);
    expect(delivered).toHaveLength(0);
    expect(f.records.get("a".repeat(64))?.deliveries["2026-10-21:daily-meal:native"]).toBeUndefined();

    // Boş menü sonucu 15 dakika önbellekte tutulur; sonraki tick'lerde gereksiz readMeal yapılmaz.
    currentMeal = {
      summary: "Orman Kebabı · Hünkar Beğendi · Vejetaryen: Musakka",
      brief: "Ana yemek: Orman Kebabı · Hünkar Beğendi\nVejetaryen: Musakka",
      detail: "Ana yemek: Orman Kebabı · Hünkar Beğendi\nVejetaryen: Musakka\nÇorba: Ezogelin Çorba",
    };
    f.time("12:15:20");
    await runtime.tick();
    expect(mealReads).toBe(1);
    expect(delivered).toHaveLength(0);

    await runtime.connectTelegram({});
    await runtime.save({
      ...defaultNotificationPreferences(),
      dailyMeal: { native: true, telegram: true },
      mealTime: "12:35",
    });
    f.time("12:35:05");
    await runtime.tick();
    expect(mealReads).toBe(2);
    expect(delivered).toEqual([
      { title: "Bugünün yemeği", body: "Ana yemek: Orman Kebabı · Hünkar Beğendi\nVejetaryen: Musakka" },
      { title: "Bugünün yemeği", body: "Ana yemek: Orman Kebabı · Hünkar Beğendi\nVejetaryen: Musakka\nÇorba: Ezogelin Çorba" },
    ]);
    expect(f.records.get("a".repeat(64))?.deliveries["2026-10-21:daily-meal:native"]?.state).toBe("accepted");
    expect(f.records.get("a".repeat(64))?.deliveries["2026-10-21:daily-meal:telegram"]?.state).toBe("accepted");

    f.time("12:35:40");
    await runtime.tick();
    expect(delivered).toHaveLength(2);
    runtime.pause();
  }

  {
    let clock = at("08:30:00");
    const records = new Map<string, NotificationAccount>();
    const delivered: { title: string; body: string }[] = [];
    let passages = [
      { date: "2026-10-19", time: "09:00:00", direction: "in" as const },
      { date: "2026-10-19", time: "16:45:00", direction: "out" as const },
      { date: "2026-10-20", time: "09:00:00", direction: "in" as const },
      { date: "2026-10-20", time: "17:00:00", direction: "out" as const },
    ];
    let identity: NotificationSession = { accountId: "a".repeat(64), expiresAt: at("23:59:00") };
    let mealResult: { summary: string; detail: string } | null = {
      summary: "Izgara Köfte",
      detail: "Ana yemek: Izgara Köfte",
    };
    const runtime = createNotificationRuntime({
      store: {
        async load(id) { return structuredClone(records.get(id) ?? emptyNotificationAccount()); },
        async save(id, value) { records.set(id, structuredClone(value)); },
      },
      now: () => clock,
      nativeSupported: true,
      secureStorageAvailable: () => true,
      readSession: async () => identity,
      readReport: async () => ({
        person: { id: "self", name: "Fixture", title: "", unit: "" },
        from: "2026-10-19",
        to: "2026-10-25",
        fetchedAt: new Date(clock).toISOString(),
        notificationSession: identity,
        passages: structuredClone(passages),
      }),
      readMeal: async () => mealResult,
      seal: () => "encrypted",
      unseal: () => ({ token: "fixture", chatId: "12345", label: "@fixture" }),
      verifyTelegram: async () => ({ token: "fixture", chatId: "12345", label: "@fixture" }),
      sendNative: async (title, body) => { delivered.push({ title, body }); },
      sendTelegram: async (_creds, title, body) => { delivered.push({ title, body }); },
      onChange() {},
      onReport() {},
    });

    await runtime.sync(plans);
    await runtime.connectTelegram({});
    await runtime.save({
      ...defaultNotificationPreferences(),
      morningBriefing: { native: false, telegram: true },
    });
    await runtime.tick();
    expect(delivered).toHaveLength(0);

    clock = at("08:48:00");
    passages.push({ date: "2026-10-21", time: "08:47:00", direction: "in" });
    await runtime.refresh();
    await runtime.tick();
    expect(delivered).toEqual([{
      title: "Giriş alındı",
      body: "08:47 giriş alındı · Çıkış 16:47 (açıkla 17:02)\nÖğle: Izgara Köfte",
    }]);
    expect(records.get("a".repeat(64))?.deliveries["2026-10-21:morning-briefing:telegram"]?.state).toBe("accepted");

    clock = at("08:50:00");
    await runtime.tick();
    expect(delivered).toHaveLength(1);

    clock = at("09:00:00");
    await runtime.save({
      ...defaultNotificationPreferences(),
      morningBriefing: { native: true, telegram: false },
    });
    await runtime.tick();
    expect(delivered).toHaveLength(1);
    runtime.pause();

    let noMealClock = at("08:30:00");
    const noMealDelivered: { title: string; body: string }[] = [];
    const noMealRecords = new Map<string, NotificationAccount>();
    const noMealPassages = [...passages.slice(0, 4)];
    const noMealRuntime = createNotificationRuntime({
      store: {
        async load(id) { return structuredClone(noMealRecords.get(id) ?? emptyNotificationAccount()); },
        async save(id, value) { noMealRecords.set(id, structuredClone(value)); },
      },
      now: () => noMealClock,
      nativeSupported: true,
      secureStorageAvailable: () => true,
      readSession: async () => identity,
      readReport: async () => ({
        person: { id: "self", name: "Fixture", title: "", unit: "" },
        from: "2026-10-19",
        to: "2026-10-25",
        fetchedAt: new Date(noMealClock).toISOString(),
        notificationSession: identity,
        passages: structuredClone(noMealPassages),
      }),
      readMeal: async () => { throw new Error("meal down"); },
      seal: () => "encrypted",
      unseal: () => ({ token: "fixture", chatId: "12345", label: "@fixture" }),
      verifyTelegram: async () => ({ token: "fixture", chatId: "12345", label: "@fixture" }),
      sendNative: async (title, body) => { noMealDelivered.push({ title, body }); },
      sendTelegram: async (_creds, title, body) => { noMealDelivered.push({ title, body }); },
      onChange() {},
      onReport() {},
    });
    await noMealRuntime.sync(plans);
    await noMealRuntime.save({
      ...defaultNotificationPreferences(),
      morningBriefing: { native: true, telegram: false },
    });
    noMealClock = at("09:11:00");
    noMealPassages.push({ date: "2026-10-21", time: "09:10:00", direction: "in" });
    await noMealRuntime.refresh();
    await noMealRuntime.tick();
    expect(noMealDelivered).toEqual([{
      title: "Giriş alındı",
      body: "09:10 giriş alındı · Çıkış 17:10 (açıkla 17:25)",
    }]);
    noMealRuntime.pause();
  }
});

test("Telegram hızlı sorgu komutları, 409 çakışması/pencere dolumu, plan önbelleği ve poll backoff yönetilir", async () => {
  {
    const f = fixture();
    const sentMessages: { chatId: string; title: string; body: string }[] = [];
    const polls: (number | undefined)[] = [];
    let queuedUpdates: { updateId: number; chatId: string; chatType: string; text: string; date: number }[] = [];
    let queuedNextOffset: number | null = null;
    const freshEpoch = Math.floor(at("16:40:00") / 1000);

    const runtime = createNotificationRuntime({
      ...f.deps,
      readMeal: async () => ({
        summary: "Orman Kebabı",
        detail: "Ana yemek: Orman Kebabı\nÇorba: Ezogelin Çorba",
      }),
      pollTelegram: async (_creds, offset) => {
        polls.push(offset);
        const batch = queuedUpdates;
        const nextOffset = queuedNextOffset ?? (batch.length > 0 ? Math.max(...batch.map(u => u.updateId)) + 1 : null);
        queuedUpdates = [];
        queuedNextOffset = null;
        return { messages: batch, nextOffset };
      },
      sendTelegram: async (creds, title, body) => {
        sentMessages.push({ chatId: creds.chatId, title, body });
      },
    });

    await runtime.sync(plans);
    await runtime.refresh();
    await runtime.connectTelegram({ token: "123:abc", chatId: "12345" });

    await runtime.tick();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(polls).toHaveLength(0);

    queuedUpdates = [{ updateId: 10, chatId: "12345", chatType: "private", text: "/durum", date: freshEpoch }];
    await runtime.save({ ...defaultNotificationPreferences(), telegramCommands: true });
    await runtime.tick();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(polls).toEqual([-1]);
    expect(sentMessages).toHaveLength(0);

    queuedUpdates = [
      { updateId: 11, chatId: "99999", chatType: "private", text: "/durum", date: freshEpoch },
      { updateId: 12, chatId: "-12345", chatType: "group", text: "/hafta", date: freshEpoch },
      { updateId: 13, chatId: "12345", chatType: "private", text: "nasılsın", date: freshEpoch },
      { updateId: 130, chatId: "12345", chatType: "private", text: "/durum", date: freshEpoch - 3600 },
      { updateId: 14, chatId: "12345", chatType: "private", text: "/durum", date: freshEpoch },
      { updateId: 15, chatId: "12345", chatType: "private", text: "/hafta", date: freshEpoch },
      { updateId: 16, chatId: "12345", chatType: "private", text: "/yemek", date: freshEpoch },
    ];
    queuedNextOffset = 18;
    await runtime.tick();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(polls).toEqual([-1, 11]);
    expect(sentMessages.map(m => m.title)).toEqual(["Bugünkü durum", "Haftalık özet", "Bugünün yemeği"]);
    expect(sentMessages[0].body).toContain("Hedef çıkış: 17:00");
    expect(sentMessages[1].body).toContain("40 sa");
    expect(sentMessages[2].body).toContain("Orman Kebabı");

    await runtime.tick();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(polls).toEqual([-1, 11, 18]);
    await f.records.get("a".repeat(64));
    runtime.pause();
  }

  {
    const f = fixture();
    const requestedCities: (string | undefined)[] = [];
    const delivered: { title: string; body: string }[] = [];
    let queuedUpdates: { updateId: number; chatId: string; chatType: string; text: string; date: number }[] = [];

    const runtime = createNotificationRuntime({
      ...f.deps,
      readMeal: async (_date, _signal, city) => {
        requestedCities.push(city);
        return city === "ankara"
          ? { summary: "Orman Kebabı", brief: "Orman Kebabı", detail: "Orman Kebabı" }
          : { summary: "Tarhana Çorba", brief: "Tarhana Çorba", detail: "Tarhana Çorba" };
      },
      pollTelegram: async () => {
        const batch = queuedUpdates;
        queuedUpdates = [];
        return { messages: batch, nextOffset: null };
      },
      sendNative: async (title, body) => {
        delivered.push({ title, body });
      },
      sendTelegram: async (_creds, title, body) => {
        delivered.push({ title, body });
      },
    });

    await runtime.sync(plans);
    await runtime.refresh();
    await runtime.connectTelegram({ token: "123:abc", chatId: "12345" });
    f.time("12:00:00");
    await runtime.save({
      ...defaultNotificationPreferences(),
      approaching: { native: true, telegram: false },
      dailyMeal: { native: true, telegram: false },
      mealTime: "12:15",
      mealCity: "izmir",
      telegramCommands: true,
    });

    f.time("12:15:05");
    await runtime.tick();
    expect(requestedCities).toEqual(["izmir"]);
    expect(delivered).toEqual([{ title: "Bugünün yemeği", body: "Tarhana Çorba" }]);
    expect(f.records.get("a".repeat(64))?.deliveries["2026-10-21:daily-meal:native"]?.state).toBe("accepted");

    f.time("16:50:00");
    await runtime.tick();
    expect(f.records.get("a".repeat(64))?.deliveries["2026-10-21:approaching:native"]?.state).toBe("accepted");

    // mealCity değiştiğinde önbellek temizlenir ve /yemek yeni şehri ister; mesai teslimatı korunur.
    await runtime.save({
      ...runtime.status().preferences,
      mealCity: "ankara",
    });
    expect(runtime.status().preferences.mealCity).toBe("ankara");
    expect(f.records.get("a".repeat(64))?.deliveries["2026-10-21:approaching:native"]?.state).toBe("accepted");
    expect(f.records.get("a".repeat(64))?.deliveries["2026-10-21:daily-meal:native"]?.state).toBe("accepted");

    const laterEpoch = Math.floor(at("16:51:00") / 1000);
    await runtime.tick(); // İlk Telegram poll (initial sync -1)
    queuedUpdates = [{ updateId: 21, chatId: "12345", chatType: "private", text: "/yemek", date: laterEpoch }];
    f.time("16:51:00");
    await runtime.tick();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(requestedCities).toEqual(["izmir", "ankara"]);
    expect(delivered[delivered.length - 1]).toEqual({ title: "Bugünün yemeği", body: "Orman Kebabı" });
    runtime.pause();
  }

  {
    const f = fixture();
    let pollError: Error | null = new DeliveryError("Başka istemci kullanıyor", null, false, 409);
    const statuses: NotificationStatus[] = [];
    const runtime = createNotificationRuntime({
      ...f.deps,
      onChange(s) { statuses.push(s); },
      pollTelegram: async () => {
        if (pollError) throw pollError;
        return { messages: [], nextOffset: null };
      },
    });

    await runtime.sync(plans);
    await runtime.refresh();
    await runtime.connectTelegram({ token: "123:abc", chatId: "12345" });
    await runtime.save({
      ...defaultNotificationPreferences(),
      approaching: { native: true, telegram: false },
      telegramCommands: false,
    });

    f.time("16:50:00");
    await runtime.tick();
    expect(f.records.get("a".repeat(64))?.deliveries["2026-10-21:approaching:native"]?.state).toBe("accepted");

    await runtime.save({
      ...defaultNotificationPreferences(),
      approaching: { native: true, telegram: false },
      telegramCommands: true,
    });
    expect(f.records.get("a".repeat(64))?.deliveries["2026-10-21:approaching:native"]?.state).toBe("accepted");

    await runtime.tick();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(runtime.status().deliveryErrors.telegram).toBe("Başka istemci kullanıyor");

    pollError = null;
    await runtime.tick();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(runtime.status().deliveryErrors.telegram).toBe("Başka istemci kullanıyor");

    f.time("16:56:00");
    await runtime.tick();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(runtime.status().deliveryErrors.telegram).toBeUndefined();
    runtime.pause();

    const f2 = fixture();
    let tickRuntime!: ReturnType<typeof createNotificationRuntime>;
    const origSave = f2.deps.store.save;
    f2.deps.store.save = async (id, val) => {
      await origSave(id, val);
      if (val.deliveries["2026-10-21:approaching:native"]?.state === "pending") {
        f2.time("17:05:00");
      }
    };
    tickRuntime = createNotificationRuntime(f2.deps);
    await tickRuntime.sync(plans);
    await tickRuntime.refresh();
    await tickRuntime.save({ ...defaultNotificationPreferences(), approaching: { native: true, telegram: false } });
    f2.time("16:50:05");
    await tickRuntime.tick();
    expect(f2.sent).toHaveLength(0);
    expect(f2.records.get("a".repeat(64))?.deliveries["2026-10-21:approaching:native"]).toBeUndefined();
    tickRuntime.pause();
  }

  {
    const f = fixture();
    const session = "1".repeat(64);
    f.identity({ accountId: "a".repeat(64), expiresAt: at("23:59:00"), workPlanSession: session });
    await f.runtime.sync(plans, session);
    await f.runtime.refresh();
    expect(f.reports()).toBe(1);

    const updatedPlans = JSON.stringify({ defaultPlan: [480, 480, 540, 480, 480, 0, 0], weekOverrides: {} });
    await f.runtime.sync(updatedPlans, session);
    await Bun.sleep(0);
    expect(f.reports()).toBe(1);
    expect(f.goals.at(-1)?.at).toBe(at("18:00:00"));
    f.runtime.pause();
  }

  {
    const f = fixture();
    let failPoll = true;
    let pollCalls = 0;
    const runtime = createNotificationRuntime({
      ...f.deps,
      pollTelegram: async (_creds, offset) => {
        pollCalls++;
        if (failPoll) throw new Error("transient poll error");
        return { messages: [], nextOffset: offset === -1 ? 10 : null };
      },
    });
    await runtime.sync(plans);
    await runtime.refresh();
    await runtime.connectTelegram({ token: "123:abc", chatId: "12345" });
    await runtime.save({ ...defaultNotificationPreferences(), telegramCommands: true });

    f.time("16:40:00");
    await runtime.tick();
    expect(pollCalls).toBe(1);

    f.time("16:40:29");
    await runtime.tick();
    expect(pollCalls).toBe(1);
    f.time("16:40:30");
    await runtime.tick();
    expect(pollCalls).toBe(2);

    f.time("16:41:29");
    await runtime.tick();
    expect(pollCalls).toBe(2);
    failPoll = false;
    f.time("16:41:30");
    await runtime.tick();
    expect(pollCalls).toBe(3);

    failPoll = true;
    f.time("16:41:31");
    await runtime.tick();
    expect(pollCalls).toBe(4);
    f.time("16:42:00");
    await runtime.tick();
    expect(pollCalls).toBe(4);
    f.time("16:42:01");
    await runtime.tick();
    expect(pollCalls).toBe(5);
    runtime.pause();
  }

  {
    const f = fixture();
    await f.runtime.sync(plans);
    await f.runtime.refresh();
    expect(f.reports()).toBe(1);

    // Eşit veya daha eski fetchedAt varken ve refreshError yokken yinelenen rapor isteği atlanir.
    await f.runtime.refresh({ minFetchedAt: new Date(at("16:40:00")).toISOString() });
    await f.runtime.refresh({ minFetchedAt: new Date(at("16:39:00")).toISOString() });
    expect(f.reports()).toBe(1);

    // Daha yeni fetchedAt veya parametresiz refresh yeniden çeker.
    await f.runtime.refresh({ minFetchedAt: new Date(at("16:40:01")).toISOString() });
    expect(f.reports()).toBe(2);
    await f.runtime.refresh();
    expect(f.reports()).toBe(3);

    // Hata durumu varken minFetchedAt eşit olsa bile kurtarma için yeniden dener.
    const fErr = fixture();
    let errAttempts = 0;
    const errRuntime = createNotificationRuntime({
      ...fErr.deps,
      readReport: async () => {
        errAttempts++;
        if (errAttempts === 1) {
          throw Object.assign(new Error("offline"), { code: "CONNECTION_FAILED" });
        }
        return fErr.deps.readReport();
      },
    });
    await errRuntime.sync(plans);
    await errRuntime.refresh();
    expect(errRuntime.status().refreshError).not.toBe("");
    await errRuntime.refresh({ minFetchedAt: new Date(at("16:00:00")).toISOString() });
    expect(errRuntime.status().refreshError).toBe("");
    errRuntime.pause();
    f.runtime.pause();
  }

  {
    // Aynı oturumda sync() sürerken gelen refresh({ minFetchedAt }) kaybolmaz, sync bitince çalışır.
    const f = fixture();
    const emitted: NotificationReport[] = [];
    const currentIdentity = { accountId: "a".repeat(64), expiresAt: at("23:59:00") };
    let currentFetchedAt = new Date(at("16:40:00")).toISOString();
    let holdSession: Promise<void> | null = null;
    let sessionStarted!: () => void;
    let releaseSession!: () => void;
    const runtime = createNotificationRuntime({
      ...f.deps,
      onReport: value => emitted.push(value),
      async readSession() {
        sessionStarted?.();
        if (holdSession) await holdSession;
        return currentIdentity;
      },
      async readReport() {
        const base = await f.deps.readReport();
        return { ...base, fetchedAt: currentFetchedAt, notificationSession: currentIdentity };
      },
    });
    await runtime.sync(plans);
    await runtime.refresh();
    expect(emitted.at(-1)?.fetchedAt).toBe(currentFetchedAt);

    holdSession = new Promise<void>(resolve => { releaseSession = resolve; });
    const sessionGate = new Promise<void>(resolve => { sessionStarted = resolve; });
    const updatedAt = new Date(at("16:40:05")).toISOString();
    const pendingSync = runtime.sync(plans);
    await sessionGate;
    currentFetchedAt = updatedAt;
    await runtime.refresh({ minFetchedAt: updatedAt });
    holdSession = null;
    releaseSession();
    await pendingSync;
    await Bun.sleep(0);
    expect(emitted.at(-1)?.fetchedAt).toBe(updatedAt);

    // Aynı oturumda süren refresh() sync() ile kesilirse sync bitince otomatik tazelenir.
    let releaseOldReport!: () => void;
    let reportStarted!: () => void;
    let blockNextReport = true;
    const preemptedAt = new Date(at("16:40:10")).toISOString();
    const runtimePreempt = createNotificationRuntime({
      ...f.deps,
      onReport: value => emitted.push(value),
      async readSession() {
        sessionStarted?.();
        if (holdSession) await holdSession;
        return currentIdentity;
      },
      async readReport() {
        if (blockNextReport) {
          blockNextReport = false;
          reportStarted();
          await new Promise<void>(resolve => { releaseOldReport = resolve; });
          const old = await f.deps.readReport();
          return { ...old, fetchedAt: updatedAt, notificationSession: currentIdentity };
        }
        const next = await f.deps.readReport();
        return { ...next, fetchedAt: preemptedAt, notificationSession: currentIdentity };
      },
    });
    await runtimePreempt.sync(plans);
    blockNextReport = false;
    await runtimePreempt.refresh();
    blockNextReport = true;
    const reportGate = new Promise<void>(resolve => { reportStarted = resolve; });
    const staleRefresh = runtimePreempt.refresh();
    await reportGate;
    holdSession = new Promise<void>(resolve => { releaseSession = resolve; });
    const sessionGate2 = new Promise<void>(resolve => { sessionStarted = resolve; });
    const nextSync = runtimePreempt.sync(plans);
    await sessionGate2;
    releaseOldReport();
    await staleRefresh;
    holdSession = null;
    releaseSession();
    await nextSync;
    await Bun.sleep(0);
    expect(emitted.at(-1)?.fetchedAt).toBe(preemptedAt);
    runtimePreempt.pause();
    runtime.pause();
  }
});

test("sabah özeti yarınki izin satırını arka planda yıllık izin çağırmadan ekler ve /izin tembel okunur", async () => {
  const f = fixture();
  const leavePlans = JSON.stringify(
    changeWeekPlan(emptyWorkPlans(), "2026-10-19", [480, 480, 480, 0, 480, 0, 0], [], undefined, [3], []),
  );
  f.report.passages = [
    { date: "2026-10-19", time: "09:00:00", direction: "in" },
    { date: "2026-10-19", time: "17:00:00", direction: "out" },
    { date: "2026-10-20", time: "09:00:00", direction: "in" },
    { date: "2026-10-20", time: "17:00:00", direction: "out" },
  ];

  const delivered: { channel: string; title: string; body: string }[] = [];
  let queuedUpdates: { updateId: number; chatId: string; chatType: string; text: string; date: number }[] = [];
  let leaveReads = 0;
  let expiredCount = 0;
  let nextLeaveResponse: () => Promise<AnnualLeaveSnapshotResult> = async () => ({
    kind: "ok",
    data: {
      source: "kkys",
      fetchedAt: "2026-10-21T08:48:00.000Z",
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
          id: "rec-1",
          leaveType: "Yıllık İzin",
          requestedDate: null,
          startDate: "2026-10-22",
          endDate: "2026-10-22",
          days: 1,
          status: "approved",
          statusLabel: "Onaylı",
          isBulkAdjustment: false,
        },
      ],
    },
  });

  const runtime = createNotificationRuntime({
    ...f.deps,
    onExpired: () => { expiredCount++; },
    readMeal: async () => ({ summary: "Orman Kebabı", detail: "Ana yemek: Orman Kebabı" }),
    readAnnualLeave: async () => {
      leaveReads++;
      return nextLeaveResponse();
    },
    pollTelegram: async () => {
      const batch = queuedUpdates;
      queuedUpdates = [];
      return { messages: batch, nextOffset: batch.length > 0 ? Math.max(...batch.map(u => u.updateId)) + 1 : null };
    },
    sendNative: async (title, body) => { delivered.push({ channel: "native", title, body }); },
    sendTelegram: async (_creds, title, body) => { delivered.push({ channel: "telegram", title, body }); },
  });

  f.time("08:30:00");
  await runtime.sync(leavePlans);
  await runtime.connectTelegram({});
  await runtime.save({
    ...defaultNotificationPreferences(),
    morningBriefing: { native: true, telegram: false },
    telegramCommands: true,
  });

  f.report.passages.push({ date: "2026-10-21", time: "08:47:00", direction: "in" });
  f.time("08:48:00");
  await runtime.refresh();
  await runtime.tick();
  await new Promise(resolve => setTimeout(resolve, 0));

  expect(leaveReads).toBe(0);
  expect(delivered).toEqual([
    {
      channel: "native",
      title: "Giriş alındı",
      body: "08:47 giriş alındı · Çıkış 16:47\nÖğle: Orman Kebabı\nYarın: İzinli",
    },
  ]);

  const epoch = Math.floor(at("08:49:00") / 1000);
  f.time("08:49:00");
  queuedUpdates = [{ updateId: 1, chatId: "12345", chatType: "private", text: "/izin", date: epoch }];
  await runtime.tick();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(leaveReads).toBe(1);
  expect(delivered.at(-1)).toEqual({
    channel: "telegram",
    title: "Yıllık izin",
    body: "Kalan izin: 15 gün\nSıradaki izin: 22 Eki (1 gün) · Yarın başlıyor",
  });

  nextLeaveResponse = async () => ({ kind: "not-connected" });
  queuedUpdates = [{ updateId: 2, chatId: "12345", chatType: "private", text: "/izin", date: epoch }];
  await runtime.tick();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(delivered.at(-1)).toEqual({
    channel: "telegram",
    title: "Yıllık izin",
    body: "Yıllık izin bağlantısı açık değil. Pofis’te Yıllık izin ekranından bağlandıktan sonra /izin kullanabilirsin.",
  });

  // Yıllık izin okunurken çalışma zamanı duraklatılırsa geciken yanıt gönderilmez.
  const sentBeforePause = delivered.length;
  let releaseStale!: (value: AnnualLeaveSnapshotResult) => void;
  let startedStale!: () => void;
  const staleGate = new Promise<void>(resolve => { startedStale = resolve; });
  nextLeaveResponse = () => {
    startedStale();
    return new Promise<AnnualLeaveSnapshotResult>(resolve => { releaseStale = resolve; });
  };
  queuedUpdates = [{ updateId: 3, chatId: "12345", chatType: "private", text: "/izin", date: epoch }];
  await runtime.tick();
  await staleGate;
  runtime.pause();
  releaseStale({ kind: "not-connected" });
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(delivered).toHaveLength(sentBeforePause);
  expect(expiredCount).toBe(0);

  // readAnnualLeave PDKS SESSION_EXPIRED fırlatırsa expire tetiklenir ve mesaj gönderilmez.
  const fExp = fixture();
  let expExpired = 0;
  let expUpdates: { updateId: number; chatId: string; chatType: string; text: string; date: number }[] = [];
  let expSent = 0;
  const expRuntime = createNotificationRuntime({
    ...fExp.deps,
    onExpired: () => { expExpired++; },
    readAnnualLeave: async () => {
      throw Object.assign(new Error("Oturum sonlandı"), { code: "SESSION_EXPIRED" });
    },
    pollTelegram: async () => {
      const batch = expUpdates;
      expUpdates = [];
      return { messages: batch, nextOffset: batch.length > 0 ? 10 : null };
    },
    sendTelegram: async () => { expSent++; },
  });
  await expRuntime.sync(plans);
  await expRuntime.connectTelegram({});
  await expRuntime.save({ ...defaultNotificationPreferences(), telegramCommands: true });
  fExp.time("08:49:00");
  await expRuntime.tick();
  await new Promise(resolve => setTimeout(resolve, 0));
  expUpdates = [{ updateId: 11, chatId: "12345", chatType: "private", text: "/izin", date: epoch }];
  await expRuntime.tick();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(expExpired).toBe(1);
  expect(expSent).toBe(0);
  expect(expRuntime.status().active).toBe(false);
});
