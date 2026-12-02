import { expect, spyOn, test } from "bun:test";
import { createNotificationRuntime } from "./notification-runtime";
import { createNotificationStore, emptyNotificationAccount, type NotificationAccount, type NotificationStore } from "./notification-store";
import { emptyWorkPlans } from "@/domain/rules/work-plan";
import { defaultNotificationPreferences, type NotificationGoal } from "@/domain/rules/notifications";
import type { NotificationReport, NotificationSession, NotificationStatus } from "./notification-contract";
import { createTelegram, DeliveryError } from "./telegram";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

const at = (time: string) => Date.parse(`2026-10-21T${time}+03:00`);
const plans = JSON.stringify(emptyWorkPlans());

test("ilk oturum okumasındaki geçici hata ana süreç döngüsünde toparlanır; çıkış yeniden bağlamaz", async () => {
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
});

test("arka plan raporundaki kaynak bağlantı hatası mevcut oturumu koruyup yeniden giriş isteği üretir", async () => {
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
});

test("bağlantı kaldırılırken süren Telegram doğrulaması bağlantıyı geri getirmez", async () => {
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
});

test("eski gönderim sonucu aynı hesaba yeniden bağlandıktan sonraki tercihleri ezmez", async () => {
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
});

test.each(["bellek", "disk"])("hesap değişimi yazma sırasındaki tamamlanmış eski gönderim sonucunu korur (%s)", async storage => {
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

test.each([1e306, 9_007_000_000_000])("Telegram bekleme taşması %s disk kaydını bozmaz ve erken göndermez", async seconds => {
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
});

test.each(["NETWORK_ERROR", "SESSION_EXPIRED"])("geciken eski plan hatası yeni planı veya oturumu bozamaz (%s)", async code => {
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
});

test("eski senkronizasyonun bağlantısız yanıtı yeni doğrulanmış oturumu kapatamaz", async () => {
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
});

test.each(["önce", "sonra"])("oturum yenilenirken %s başlayan eski rapor yeni bildirim eşitlemesini iptal etmez", async order => {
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
});

test("oturum eşitlemesinden önce başlayan heartbeat hatası yeni oturumu kapatmaz", async () => {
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
});

test("etkin oturum eşitlemede bulunamazsa otomatik giriş için bitiş olayı üretilir", async () => {
  const f = fixture();
  let expired = 0;
  const runtime = createNotificationRuntime({ ...f.deps, onExpired: () => { expired++; } });
  await runtime.sync(plans); await runtime.refresh();
  f.identity(null);
  await runtime.sync(plans);
  expect(runtime.status().active).toBe(false);
  expect(expired).toBe(1);
  runtime.pause();
});

test("Keychain şifrelemeyi reddederse Telegram bağlantısı veya açık token kaydedilmez", async () => {
  const f = fixture(); await f.runtime.sync(plans);
  f.deps.seal = () => { throw new Error("Keychain access denied"); };
  await expect(f.runtime.connectTelegram({})).rejects.toThrow("Keychain access denied");
  expect(f.runtime.status().telegram.connected).toBe(false);
  expect(f.records.get("a".repeat(64))?.telegram).toBeUndefined();
  f.deps.seal = () => "encrypted";
  await f.runtime.connectTelegram({});
  expect(f.records.get("a".repeat(64))?.telegram).toBe("encrypted");
});

test("son bilinen açık girişte yenileme hatası iki kanalın hedef bildirimini durdurmaz", async () => {
  const f = fixture(); await f.runtime.sync(plans); await f.runtime.connectTelegram({}); await f.enable();
  f.time("16:50:00"); await f.runtime.tick();
  f.offline(); f.time("17:00:00"); await f.runtime.refresh(); await f.runtime.tick();
  expect(f.sent).toEqual(["native", "telegram", "native", "telegram"]);
  expect(f.runtime.status().refreshError).toContain("son alınan kayıt");
  await f.runtime.tick(); expect(f.sent).toHaveLength(4);
});

test("opt-in olmadan göndermez; 30 dakika yenilemesi seçili görünümden bağımsızdır", async () => {
  const f = fixture(); await f.runtime.sync(plans);
  f.time("16:50:00"); await f.runtime.tick(); expect(f.sent).toEqual([]);
  expect(f.reports()).toBe(1);
  f.time("17:10:00"); await f.runtime.tick(); expect(f.reports()).toBe(2);
  await f.runtime.tick(); expect(f.reports()).toBe(2);
});

test("başarılı yenilemede çıkış kaydı bekleyen bildirimi kaldırır", async () => {
  const f = fixture(); await f.runtime.sync(plans); await f.enable();
  f.report.passages.push({ date: "2026-10-21", time: "16:45:00", direction: "out" });
  await f.runtime.refresh(); f.time("16:50:00"); await f.runtime.tick();
  expect(f.sent).toEqual([]);
});

test("plan değişince yeni hedefi kullanır; rapor erişimi başarısız olsa da plan günceldir", async () => {
  const f = fixture(); await f.runtime.sync(plans); await f.enable(); f.offline();
  await f.runtime.sync(JSON.stringify({ defaultPlan: [480, 480, 540, 480, 480, 0, 0], weekOverrides: {} }));
  f.time("16:50:00"); await f.runtime.tick(); expect(f.sent).toEqual([]);
  f.time("17:50:00"); await f.runtime.tick(); expect(f.sent).toEqual(["native"]);
});

test("yeni planın oturum okuması başarısızsa eski hedef gönderilmez ve tekrar denemede yeni hedef kullanılır", async () => {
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
});

test("plan eşitlemesi gönderim kaydı sürerken başlarsa eski hedef gönderilmez", async () => {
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
});

test("kalıcı gönderim kaydı yeniden açılış ve aynı hedefte ikinci gönderimi engeller", async () => {
  const f = fixture(); await f.runtime.sync(plans); await f.enable();
  f.time("16:50:00"); await f.runtime.tick();
  expect(f.sent).toEqual(["native"]);
  const reopened = createNotificationRuntime(f.deps);
  await reopened.sync(plans); await reopened.tick();
  expect(f.sent).toEqual(["native"]);
  expect(f.records.get("a".repeat(64))!.deliveries["2026-10-21:approaching:native"].state).toBe("accepted");
});

test("ön süre değişikliği bugünkü iki kanalın kaydını sıfırlar; yeni eşik yeniden açılıştan sonra da gönderilir", async () => {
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
});

test("aynı tercihleri kaydetmek gönderim kaydını ve yaklaşan eşiğin uygunluğunu değiştirmez", async () => {
  const f = fixture(); await f.runtime.sync(plans); await f.runtime.refresh(); await f.enable();
  const preferences = f.runtime.status().preferences;
  f.time("16:50:10"); await f.runtime.save(preferences); await f.runtime.tick();
  expect(f.sent).toEqual(["native"]);
  const deliveries = structuredClone(f.records.get("a".repeat(64))!.deliveries);
  await f.runtime.save(preferences); await f.runtime.tick();
  expect(f.records.get("a".repeat(64))!.deliveries).toEqual(deliveries);
  expect(f.sent).toEqual(["native"]);
});

test("kanal tercihi değişikliği tekrar kaydını sıfırlar; geçmiş eşik hemen gönderilmez", async () => {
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
});

test.each(["başarılı", "hatalı"])("ayar değişirken tamamlanan eski gönderim kaydı veya hatayı geri yazmaz (%s)", async outcome => {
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
});

test("tercih kaydı başarısızsa mevcut tercihler ve gönderim engeli korunur", async () => {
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
});

test("tercih sıfırlaması diskte korunur; eski gönderimin sonucu yeniden bağlanınca kaydı geri getirmez", async () => {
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
  } finally {
    f.runtime.pause();
    await rm(directory, { recursive: true, force: true });
  }
});

test("uyku dönüşünde eski eşikleri göndermez; sonraki hedef çalışır", async () => {
  const f = fixture(); await f.runtime.sync(plans); await f.enable();
  f.time("16:50:20"); await f.runtime.resume(); expect(f.sent).toEqual([]);
  f.time("17:00:00"); await f.runtime.tick(); expect(f.sent).toEqual(["native"]);
});

test("hesap değişiminde tercihler ayrılır; TTL ve çıkış bütün gönderimleri durdurur", async () => {
  const f = fixture(); await f.runtime.sync(plans); await f.enable();
  f.identity({ accountId: "b".repeat(64), expiresAt: at("16:55:00") }); await f.runtime.sync(plans);
  expect(f.runtime.status().preferences.reached.native).toBe(false);
  await f.enable(); f.time("17:00:00"); await f.runtime.tick(); expect(f.sent).toEqual([]);
  expect(f.runtime.status().active).toBe(false);
});

test("eski oturumun planı yeni hesaba veya yeniden açılmış oturuma uygulanmaz", async () => {
  const f = fixture();
  const firstSession = "1".repeat(64);
  const secondSession = "2".repeat(64);
  f.identity({ accountId: "a".repeat(64), expiresAt: at("23:59:00"), workPlanSession: firstSession });
  await f.runtime.sync(plans, firstSession);
  await f.runtime.refresh();
  expect(f.goals.at(-1)?.at).toBe(at("17:00:00"));

  // Even if the browser now sends B's cookie, A's delayed plan cannot become B's target.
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
});

test("aynı hesabın eski oturumundan gelen rapor yeni planla birleştirilmez", async () => {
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
});

test("Telegram reddi native gönderimi durdurmaz; belirsiz sonuç otomatik tekrarlanmaz", async () => {
  const f = fixture();
  f.deps.sendTelegram = async () => { f.sent.push("telegram-attempt"); throw new DeliveryError("timeout", null, true); };
  await f.runtime.sync(plans); await f.runtime.connectTelegram({}); await f.enable();
  f.time("16:50:00"); await f.runtime.tick(); await f.runtime.tick();
  expect(f.sent).toEqual(["native", "telegram-attempt"]);
  expect(f.records.get("a".repeat(64))!.deliveries["2026-10-21:approaching:telegram"].state).toBe("unknown");
});

test("hız sınırında bekleme ve üç deneme sınırı bildirim geçerliliği içinde uygulanır", async () => {
  const f = fixture();
  f.deps.sendTelegram = async () => { f.sent.push("attempt"); throw new DeliveryError("rate limit", 1000); };
  await f.runtime.sync(plans); await f.runtime.connectTelegram({}); await f.enable();
  for (const time of ["16:50:00", "16:50:00", "16:50:01", "16:50:02", "16:50:03"]) { f.time(time); await f.runtime.tick(); }
  expect(f.sent).toEqual(["native", "attempt", "attempt", "attempt"]);
});

test.each(["accepted", "failed", "unknown"] as const)("aynı hesaba yeniden bağlanırken tamamlanan gönderim sonucu korunur (%s)", async outcome => {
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
});

test("bildirim kaydı yazılamıyorsa göndermez; rapor yenilemesi hatayı gizlemez ve başarılı kayıt temizler", async () => {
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
});

test.each(["başarısız", "tamamlanan"])("hesap değişirken %s eski kayıt yeni oturumu etkilemez", async outcome => {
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
});

test("geciken rapor yanıtı durdurulmuş oturumu canlandıramaz", async () => {
  const f = fixture(); await f.runtime.sync(plans); await f.enable();
  let release!: (value: Awaited<ReturnType<typeof f.deps.readReport>>) => void;
  f.deps.readReport = () => new Promise(resolve => { release = resolve; });
  const pending = f.runtime.refresh(); await new Promise(resolve => setTimeout(resolve, 0));
  f.runtime.pause(); release(f.report); await pending;
  expect(f.runtime.status().active).toBe(false); f.time("16:50:00"); await f.runtime.tick(); expect(f.sent).toEqual([]);
});

test("yanıt vermeyen rapor yenilemesi hedef anındaki bildirimi bekletemez", async () => {
  const f = fixture(); await f.runtime.sync(plans); await f.runtime.refresh(); await f.enable();
  let release!: (value: Awaited<ReturnType<typeof f.deps.readReport>>) => void;
  f.deps.readReport = () => new Promise(resolve => { release = resolve; });
  const pending = f.runtime.refresh();
  f.time("16:50:00"); await f.runtime.tick();
  expect(f.sent).toEqual(["native"]);
  release(f.report); await pending;
});

test("menü çubuğu hedefi bildirimlerin ortak planından gelir, çıkış ve oturum sonunda silinir", async () => {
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
});

test("açığı kapatma hedefi saatinde tetiklenir, erken çıkışta iptal edilir ve gece yarısında üretilmez", async () => {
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

  // 17:45:00 anında canlı tahmin "closed" olsa bile çıkış kaydı yoksa catchUpReached yine tetiklenir.
  f.time("17:45:00");
  await f.runtime.tick();
  expect(delivered).toHaveLength(2);
  expect(delivered[1].title).toBe("Haftalık açığın kapandı");
  expect(delivered[1].body).toContain("17:45");

  // Yeni günde/erken çıkışta iptal ve gece yarısı taşması kontrolü:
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
  midnight.report.passages[1].time = "09:30:00"; // 7 sa 30 dk açık -> 00:30 ertesi gün
  await midnight.runtime.sync(plans);
  await midnight.runtime.refresh();
  expect(midnight.goals.at(-1)).toEqual({ date: "2026-10-21", at: at("17:00:00"), firstEntry: at("09:00:00") });
  f.runtime.pause();
  early.runtime.pause();
  midnight.runtime.pause();
});

test("bir dakikadan yakın hedef ve açığı kapatma yalnız iki bildirim de açıkken tek mesajda birleşir", async () => {
  const f = fixture();
  f.report.passages[1].time = "16:59:30"; // 30 sn açık -> 17:00:00 ve 17:00:30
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

  // Çıkış bildirimi kapalıyken yalnızca açığı kapatma açıksa kendi mesajını üretir.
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
});

test("Cuma günü haftalık 40 saat hedefine erken ulaşma, çakışma birleştirme ve hedef zaten dolduğunda atlama", async () => {
  const friday = (time: string) => Date.parse(`2026-10-23T${time}+03:00`);
  const createFridayFixture = (priorExtraMinutes: number) => {
    let clock = friday("09:00:00");
    const identity: NotificationSession = { accountId: "a".repeat(64), expiresAt: friday("23:59:00") };
    const records = new Map<string, NotificationAccount>();
    const delivered: { title: string; body: string }[] = [];
    const goals: (NotificationGoal | null)[] = [];
    // Pzt–Per toplamı: 32 saat + priorExtraMinutes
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

  // Pzt–Per 2 saat fazla mesai -> Cuma günlük hedef 17:00, haftalık 40 saat hedefi 15:00.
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

  // Tercih değişiminde bugünün weekly-reached kaydı da sıfırlanır.
  await early.runtime.save({
    ...defaultNotificationPreferences(),
    reached: { native: false, telegram: false },
    weeklyReached: { native: true, telegram: false },
  });
  expect(early.records.get("a".repeat(64))?.deliveries["2026-10-23:weekly-reached:native"]).toBeUndefined();

  // Pzt–Per tam 32 saat -> Cuma 17:00 günlük ve haftalık hedef tek birleşik bildirim üretir.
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

  // Haftalık hedef önceki günlerde zaten dolduysa weeklyAt üretilmez.
  const alreadyDone = createFridayFixture(480);
  await alreadyDone.runtime.sync(plans);
  await alreadyDone.runtime.refresh();
  expect(alreadyDone.goals.at(-1)?.weeklyAt).toBeUndefined();

  early.runtime.pause();
  aligned.runtime.pause();
  alreadyDone.runtime.pause();
});

test("onProgress rapor yüklendiğinde ilerleme özeti yayınlar, oturum durunca temizler", async () => {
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
});

test("günün yemek menüsü kullanıcı saatinde gönderilir; açık giriş gerekmez ve boş menüde bildirim atılmaz", async () => {
  const f = fixture();
  f.report.passages = [];
  const delivered: { title: string; body: string }[] = [];
  let currentMeal: { summary: string; detail: string } | null = {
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
  });

  await runtime.sync(plans);
  await runtime.refresh();
  f.time("09:00:00");
  await runtime.save({
    ...defaultNotificationPreferences(),
    dailyMeal: { native: true, telegram: false },
    mealTime: "12:15",
  });

  // Saat gelmeden yemek kaynağına istek atılmaz ve bildirim gitmez.
  f.time("12:14:00");
  await runtime.tick();
  expect(mealReads).toBe(0);
  expect(delivered).toHaveLength(0);

  // Menü boşsa kalıcı kabul kaydı yazılmaz.
  currentMeal = null;
  f.time("12:15:05");
  await runtime.tick();
  expect(mealReads).toBe(1);
  expect(delivered).toHaveLength(0);
  expect(f.records.get("a".repeat(64))?.deliveries["2026-10-21:daily-meal:native"]).toBeUndefined();

  // Yeni günde menü doluyken seçilen saatte gönderilir ve aynı gün tekrarlanmaz.
  currentMeal = { summary: "Orman Kebabı · Hünkar Beğendi", detail: "Ana yemek: Orman Kebabı · Hünkar Beğendi" };
  f.time("12:15:20");
  await runtime.tick();
  expect(delivered).toEqual([{ title: "Bugünün yemeği", body: "Orman Kebabı · Hünkar Beğendi" }]);
  expect(f.records.get("a".repeat(64))?.deliveries["2026-10-21:daily-meal:native"]?.state).toBe("accepted");

  f.time("12:15:40");
  await runtime.tick();
  expect(delivered).toHaveLength(1);
  runtime.pause();
});

test("Telegram hızlı sorgu yalnız açıkken ve doğrulanmış taze kişisel sohbet komutlarını yanıtlar", async () => {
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

  // Varsayılan kapalıyken Telegram polling yapılmaz.
  await runtime.tick();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(polls).toHaveLength(0);

  // İlk açılışta offset -1 ile eski yığın atlanır.
  queuedUpdates = [
    { updateId: 10, chatId: "12345", chatType: "private", text: "/durum", date: freshEpoch },
  ];
  await runtime.save({
    ...defaultNotificationPreferences(),
    telegramCommands: true,
  });
  await runtime.tick();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(polls).toEqual([-1]);
  expect(sentMessages).toHaveLength(0);

  // Sonraki turda yalnız taze ve doğrulanmış private chatId komutları yanıtlanır; eski ve metinsiz güncellemeler offset'i ilerletir.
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
  expect(sentMessages.map(m => m.title)).toEqual([
    "Bugünkü durum",
    "Haftalık özet",
    "Bugünün yemeği",
  ]);
  expect(sentMessages[0].body).toContain("Hedef çıkış: 17:00");
  expect(sentMessages[1].body).toContain("40 sa");
  expect(sentMessages[2].body).toContain("Orman Kebabı");

  // Sonraki poll metinsiz güncellemeden ilerleyen 18 offset'ini kullanır.
  await runtime.tick();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(polls).toEqual([-1, 11, 18]);

  // Sadece telegramCommands değiştirildiğinde bugünün bildirim teslim kayıtları korunur.
  await f.records.get("a".repeat(64));
  runtime.pause();
});

test("Telegram 409 çakışması durumu bildirir, telegramCommands değişimi bugünkü teslimleri silmez ve süresi dolan bekleme geri alınır", async () => {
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

  // 16:50'de yaklaşan bildirim gönderilir.
  f.time("16:50:00");
  await runtime.tick();
  expect(f.records.get("a".repeat(64))?.deliveries["2026-10-21:approaching:native"]?.state).toBe("accepted");

  // Yalnız telegramCommands açıldığında bugünkü teslim kaydı korunur ve 409 hata durumu görünür.
  await runtime.save({
    ...defaultNotificationPreferences(),
    approaching: { native: true, telegram: false },
    telegramCommands: true,
  });
  expect(f.records.get("a".repeat(64))?.deliveries["2026-10-21:approaching:native"]?.state).toBe("accepted");

  await runtime.tick();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(runtime.status().deliveryErrors.telegram).toBe("Başka istemci kullanıyor");

  // 5 dakikalık beklemeden önce tekrar poll edilmez; sonrasında başarıyla temizlenir.
  pollError = null;
  await runtime.tick();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(runtime.status().deliveryErrors.telegram).toBe("Başka istemci kullanıyor");

  f.time("16:56:00");
  await runtime.tick();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(runtime.status().deliveryErrors.telegram).toBeUndefined();
  runtime.pause();

  // Teslim öncesi saat penceresi dolduğunda kayıt "pending" olarak kalmaz ve önceki durum geri yüklenir.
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
});

test("giriş alındığında günün özeti giriş, çıkış, açık ve varsa öğle yemeğini tek seferde gönderir", async () => {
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
  let mealThrows = false;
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
    readMeal: async () => {
      if (mealThrows) throw new Error("meal down");
      return mealResult;
    },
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

  // Açılıştan sonra 08:47 girişi geldiğinde brifing yemekle birlikte gönderilir ve tekrarlanmaz.
  clock = at("08:48:00");
  passages.push({ date: "2026-10-21", time: "08:47:00", direction: "in" });
  await runtime.refresh();
  await runtime.tick();
  expect(delivered).toEqual([{
    title: "Giriş alındı",
    body: "08:47 giriş alındı · Çıkış 16:47 (açıkla 17:02) · Öğle: Izgara Köfte",
  }]);
  expect(records.get("a".repeat(64))?.deliveries["2026-10-21:morning-briefing:telegram"]?.state).toBe("accepted");

  clock = at("08:50:00");
  await runtime.tick();
  expect(delivered).toHaveLength(1);

  // Tercih kaydından önce kalan giriş için geriye dönük gönderim yapılmaz.
  clock = at("09:00:00");
  await runtime.save({
    ...defaultNotificationPreferences(),
    morningBriefing: { native: true, telegram: false },
  });
  await runtime.tick();
  expect(delivered).toHaveLength(1);
  runtime.pause();

  // Yemek kaynağı başarısız olsa da brifing yemek satırı olmadan gönderilir.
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
});
