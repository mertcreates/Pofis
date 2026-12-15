const { test, expect } = require("bun:test");
const { EventEmitter } = require("node:events");
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const {
  checkForUpdates,
  createUpdateScheduler,
  createUpdateNotifier,
  UPDATE_CHECK_INTERVAL_MS,
  FAILURE_BACKOFF_MS,
} = require("./updates.cjs");
const { platformTarget } = require("./platform.cjs");
const { installUpdateBridge, UPDATE_BRIDGE_KEYS } = require("./update-bridge.cjs");
const { execFile } = require("../scripts/electron/exec-file.cjs");
const { ORIGIN } = require("./server.cjs");

function fixture(platform = "win32", arch = "x64", version = "0.1.1") {
  const target = platformTarget(platform, arch);
  const manifest = { schemaVersion: 1, platform, arch, version, size: 42, sha256: "a".repeat(64),
    url: `https://github.com/mertcreates/pofis-landing/releases/download/v${version}/Pofis-${version}-${target.id}.${target.archiveExtension}` };
  const requests = [];
  const options = { target, currentVersion: "0.1.0", isActive: () => true,
    fetchManifest: async (...request) => { requests.push(request); return Response.json(manifest); } };
  return { manifest, requests, options };
}
test("platform manifest URL ve sayısal sürüm karşılaştırması; kapalı/iptal/boyut/biçim/ağ sınırları", async () => {
  for (const [platform, arch, path] of [
    ["win32", "x64", "windows"],
    ["darwin", "arm64", "macos/arm64"],
    ["darwin", "x64", "macos/x64"],
    ["linux", "x64", "linux/x64"],
  ]) {
    const f = fixture(platform, arch);
    expect(await checkForUpdates(f.options)).toEqual({ currentVersion: "0.1.0", version: "0.1.1", platform });
    expect(f.requests[0][0]).toBe(`https://pofis.app/releases/${path}/latest.json`);
    expect(f.requests[0][1]).toMatchObject({ cache: "no-store", credentials: "omit", redirect: "error" });
    expect(f.requests[0][1].signal).toBeInstanceOf(AbortSignal);
  }

  for (const version of ["0.1.0", "0.0.9", "0.0.99"]) {
    expect(await checkForUpdates(fixture("win32", "x64", version).options)).toBeUndefined();
  }
  for (const [current, next] of [["0.1.9", "0.1.10"], ["0.9.99", "0.10.0"], ["0.99.99", "1.0.0"]]) {
    const f = fixture("win32", "x64", next);
    expect(await checkForUpdates({ ...f.options, currentVersion: current })).toMatchObject({ version: next });
  }

  {
    const f = fixture();
    expect(await checkForUpdates({ ...f.options, isActive: () => false })).toBeUndefined();
    expect(f.requests).toHaveLength(0);
    let active = true;
    expect(await checkForUpdates({ ...f.options, isActive: () => active,
      fetchManifest: async () => { active = false; return Response.json(f.manifest); } })).toBeUndefined();

    const etagState = { etag: null, lastResult: undefined };
    let fetchCalls = 0;
    const conditionalRequests = [];
    const conditionalFetch = async (url, options) => {
      fetchCalls++;
      conditionalRequests.push({ url, headers: options?.headers });
      if (fetchCalls === 1) {
        return new Response(JSON.stringify(f.manifest), {
          status: 200,
          headers: { "Content-Type": "application/json", etag: '"manifest-1"' },
        });
      }
      return new Response(null, { status: 304, headers: { etag: '"manifest-1"' } });
    };
    expect(await checkForUpdates({ ...f.options, fetchManifest: conditionalFetch, etagState })).toEqual({
      currentVersion: "0.1.0",
      version: "0.1.1",
      platform: "win32",
    });
    expect(await checkForUpdates({ ...f.options, fetchManifest: conditionalFetch, etagState })).toEqual({
      currentVersion: "0.1.0",
      version: "0.1.1",
      platform: "win32",
    });
    expect(conditionalRequests[1].headers).toEqual({ "If-None-Match": '"manifest-1"' });
  }
});

test("bozuk/hedef-dışı manifest, HTTP/JSON/boyut/ağ hatası ve zaman aşımı reddedilir; geçerli sınır kabul edilir", async () => {
  const f = fixture();
  for (const invalid of [null, {}, { ...f.manifest, schemaVersion: 2 },
    { ...f.manifest, platform: "darwin" }, { ...f.manifest, arch: "arm64" },
    { ...f.manifest, version: "0.1.2-beta" }, { ...f.manifest, version: "0.01.2" },
    { ...f.manifest, version: "9007199254740992.0.0" }, { ...f.manifest, size: -1 },
    { ...f.manifest, size: 2 ** 31 }, { ...f.manifest, size: 1.5 },
    { ...f.manifest, sha256: "bad" }, { ...f.manifest, url: "https://example.com/app.zip" }]) {
    await expect(checkForUpdates({ ...f.options, fetchManifest: async () => Response.json(invalid) })).rejects.toThrow();
  }

  f.manifest.size = 2 ** 31 - 1;
  expect(await checkForUpdates(f.options)).toMatchObject({ version: "0.1.1" });

  for (const fetchManifest of [async () => new Response("missing", { status: 404 }),
    async () => new Response("not json"),
    async () => new Response("{}", { headers: { "content-length": String(70 * 1024) } }),
    async () => { throw new Error("offline"); }]) {
    await expect(checkForUpdates({ ...fixture().options, fetchManifest })).rejects.toThrow();
  }

  await expect(checkForUpdates({ ...fixture().options, timeoutMs: 50,
    fetchManifest: (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }) })).rejects.toThrow();
}, 1000);

function bridgeFixture(platform = "win32", isPackaged = true, checkForUpdate) {
  const handlers = {}, copies = [], events = [];
  const contents = { isDestroyed: () => false, mainFrame: { url: ORIGIN }, send: (...args) => events.push(args) };
  const publish = installUpdateBridge({ ipcMain: { handle: (name, handler) => { handlers[name] = handler; } },
    getWindow: () => ({ webContents: contents }), isPackaged, platform, writeClipboard: value => copies.push(value),
    checkForUpdate });
  return { handlers, copies, events, contents, event: { sender: contents, senderFrame: contents.mainFrame }, publish };
}
test("köprü platform komutunu yalnız kullanıcı isteğinde kopyalar; yabancı pencere/origin/dev IPC reddedilir", () => {
  for (const [platform, command] of [
    ["win32", "irm https://pofis.app/install.ps1 | iex"],
    ["darwin", "curl -fsSL https://pofis.app/install.sh | bash"],
    ["linux", "curl -fsSL https://pofis.app/install.sh | bash"],
  ]) {
    const f = bridgeFixture(platform);
    expect(f.handlers["pofis:update:get"](f.event)).toBeNull();
    expect(() => f.handlers["pofis:update:copy"](f.event)).toThrow();
    f.publish({ version: "0.1.1", currentVersion: "0.1.0", platform, command: "untrusted" });
    expect(f.copies).toEqual([]);
    expect(f.events).toEqual([["pofis:update:available", { version: "0.1.1", currentVersion: "0.1.0", platform, command }]]);
    expect(f.handlers["pofis:update:get"](f.event)).toEqual(f.events[0][1]);
    f.handlers["pofis:update:copy"](f.event);
    expect(f.copies).toEqual([command]);
  }

  const f = bridgeFixture();
  f.publish({ version: "0.1.1" });
  for (const event of [{ ...f.event, sender: {} }, { ...f.event, senderFrame: { url: ORIGIN } }])
    for (const handler of Object.values(f.handlers)) expect(() => handler(event)).toThrow();
  f.contents.mainFrame.url = "https://example.com";
  for (const handler of Object.values(f.handlers)) expect(() => handler(f.event)).toThrow();
  f.contents.mainFrame.url = ORIGIN;
  f.contents.isDestroyed = () => true;
  for (const handler of Object.values(f.handlers)) expect(() => handler(f.event)).toThrow();
  const dev = bridgeFixture("win32", false);
  for (const handler of Object.values(dev.handlers)) expect(() => handler(dev.event)).toThrow();
  expect(f.copies).toEqual([]);
});

test("pofis:update:check güncel, yeni sürüm ve hata durumlarını döndürür; çift bildirim yaymaz", async () => {
  const upToDate = bridgeFixture("win32", true, async () => ({ status: "up-to-date", update: null }));
  expect(await upToDate.handlers["pofis:update:check"](upToDate.event)).toEqual({ status: "up-to-date", update: null });

  const errored = bridgeFixture("win32", true, async () => ({ status: "error", update: null }));
  expect(await errored.handlers["pofis:update:check"](errored.event)).toEqual({ status: "error", update: null });

  const unPublished = bridgeFixture("win32", true, async () => ({
    status: "available",
    update: { version: "0.2.0", currentVersion: "0.1.0", platform: "win32" },
  }));
  const first = await unPublished.handlers["pofis:update:check"](unPublished.event);
  expect(first).toEqual({
    status: "available",
    update: {
      version: "0.2.0",
      currentVersion: "0.1.0",
      platform: "win32",
      command: "irm https://pofis.app/install.ps1 | iex",
    },
  });
  expect(unPublished.events).toHaveLength(1);

  let publishFromCheck = null;
  const prePublished = bridgeFixture("darwin", true, async () => {
    const update = { version: "0.2.1", currentVersion: "0.1.0", platform: "darwin" };
    publishFromCheck(update);
    return { status: "available", update };
  });
  publishFromCheck = prePublished.publish;
  const second = await prePublished.handlers["pofis:update:check"](prePublished.event);
  expect(second).toEqual({
    status: "available",
    update: {
      version: "0.2.1",
      currentVersion: "0.1.0",
      platform: "darwin",
      command: "curl -fsSL https://pofis.app/install.sh | bash",
    },
  });
  expect(prePublished.events).toHaveLength(1);
});

test("createUpdateScheduler açılış, 24 saatlik periyot, uyandırma kısıtı, tekilleştirme ve stop davranışını yönetir", async () => {
  let clock = 10_000_000;
  const timeouts = [];
  const intervals = [];
  const clearedTimeouts = [];
  const clearedIntervals = [];
  let checkCalls = 0;
  let nextResult = undefined;
  let nextError = null;
  let pendingResolve = null;
  const updates = [];
  const errors = [];

  const scheduler = createUpdateScheduler({
    check: () => {
      checkCalls++;
      if (pendingResolve) return pendingResolve;
      if (nextError) return Promise.reject(nextError);
      return Promise.resolve(nextResult);
    },
    onUpdate: update => updates.push(update),
    onError: error => errors.push(error),
    now: () => clock,
    setTimeoutFn: (fn, ms) => {
      const id = { kind: "timeout", ms, fn };
      timeouts.push(id);
      return id;
    },
    clearTimeoutFn: id => clearedTimeouts.push(id),
    setIntervalFn: (fn, ms) => {
      const id = { kind: "interval", ms, fn };
      intervals.push(id);
      return id;
    },
    clearIntervalFn: id => clearedIntervals.push(id),
  });

  const flush = () => new Promise(resolve => setTimeout(resolve, 0));

  expect(UPDATE_CHECK_INTERVAL_MS).toBe(24 * 60 * 60 * 1000);
  expect(timeouts).toHaveLength(1);
  expect(timeouts[0].ms).toBe(3000);
  expect(intervals).toHaveLength(1);
  expect(intervals[0].ms).toBe(UPDATE_CHECK_INTERVAL_MS);

  // İlk zamanlayıcı çalışır ve 24 saat geçmeden uyandırma yeni kontrol başlatmaz.
  timeouts[0].fn();
  await flush();
  expect(checkCalls).toBe(1);

  clock += UPDATE_CHECK_INTERVAL_MS - 1;
  scheduler.onResume();
  await flush();
  expect(checkCalls).toBe(1);

  // 24 saat dolunca uyandırma kontrol başlatır ve yeni sürümü bildirir.
  clock += 1;
  nextResult = { currentVersion: "0.1.0", version: "0.2.0", platform: "win32" };
  scheduler.onResume();
  await flush();
  expect(checkCalls).toBe(2);
  expect(updates).toEqual([nextResult]);

  // Periyodik zamanlayıcı da aynı kontrolü tetikler; hata 24 saat boyunca uyandırmayı kilitlemez (10 dk soğuma).
  nextResult = undefined;
  nextError = new Error("offline");
  intervals[0].fn();
  await flush();
  expect(checkCalls).toBe(3);
  expect(errors).toHaveLength(1);
  scheduler.onResume();
  await flush();
  expect(checkCalls).toBe(3);
  clock += 10 * 60 * 1000;
  nextError = null;
  scheduler.onResume();
  await flush();
  expect(checkCalls).toBe(4);

  // Eşzamanlı checkNow çağrıları tek kontrolü paylaşır.
  nextError = null;
  let releasePending;
  pendingResolve = new Promise(resolve => { releasePending = resolve; });
  const firstInFlight = scheduler.checkNow();
  const secondInFlight = scheduler.checkNow();
  expect(firstInFlight).toBe(secondInFlight);
  await Promise.resolve();
  expect(checkCalls).toBe(5);
  releasePending({ currentVersion: "0.1.0", version: "0.2.1", platform: "win32" });
  expect(await firstInFlight).toEqual({
    status: "available",
    update: { currentVersion: "0.1.0", version: "0.2.1", platform: "win32" },
  });
  pendingResolve = null;

  // stop() zamanlayıcıları temizler, sonraki çağrıları ve geç gelen sonucu durdurur.
  let releaseLate;
  pendingResolve = new Promise(resolve => { releaseLate = resolve; });
  const late = scheduler.checkNow();
  await Promise.resolve();
  scheduler.stop();
  expect(clearedTimeouts).toEqual([timeouts[0]]);
  expect(clearedIntervals).toEqual([intervals[0]]);
  releaseLate({ currentVersion: "0.1.0", version: "9.9.9", platform: "win32" });
  expect(await late).toEqual({ status: "up-to-date", update: null });
  expect(updates).toHaveLength(2);
  expect(await scheduler.checkNow()).toEqual({ status: "up-to-date", update: null });
  clock += UPDATE_CHECK_INTERVAL_MS * 2;
  scheduler.onResume();
  expect(checkCalls).toBe(6);
});

test("createUpdateNotifier her sürümü yalnız bir kez bildirir, tıklamada onOpen çağırır ve bozuk kaydı toparlar", () => {
  const dir = mkdtempSync(join(tmpdir(), "pofis-update-notifier-"));
  try {
    const filePath = join(dir, "notified-update.json");
    writeFileSync(filePath, "{bozuk json");
    const warnings = [];
    const shown = [];
    let opens = 0;

    class FakeNotification extends EventEmitter {
      constructor(options) {
        super();
        this.options = options;
      }
      static isSupported() {
        return true;
      }
      show() {
        shown.push(this);
      }
    }

    const first = createUpdateNotifier({
      filePath,
      Notification: FakeNotification,
      onOpen: () => opens++,
      warn: message => warnings.push(message),
    });
    expect(warnings).toHaveLength(1);
    expect(first.notify({ version: "1.4.0" })).toBe(true);
    expect(shown).toHaveLength(1);
    expect(shown[0].options.title).toBe("Pofis v1.4.0 hazır");
    expect(JSON.parse(readFileSync(filePath, "utf8"))).toEqual({ version: "1.4.0" });

    expect(first.notify({ version: "1.4.0" })).toBe(false);
    expect(shown).toHaveLength(1);

    shown[0].emit("click");
    expect(opens).toBe(1);

    // Yeniden başlatmada aynı sürüm yinelenmez, yeni sürüm bildirilir.
    const second = createUpdateNotifier({
      filePath,
      Notification: FakeNotification,
      onOpen: () => opens++,
      warn: message => warnings.push(message),
    });
    expect(second.notify({ version: "1.4.0" })).toBe(false);
    expect(second.notify({ version: "1.4.1" })).toBe(true);
    expect(shown).toHaveLength(2);

    const unsupported = createUpdateNotifier({
      filePath: join(dir, "unsupported.json"),
      Notification: { isSupported: () => false },
    });
    expect(unsupported.notify({ version: "1.4.1" })).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("update-bridge Mini penceresine yalnız okuma, yayın ve açma izni verir; kopyalama ve kontrolü ana pencerede tutar", async () => {
  const handlers = {};
  const mainEvents = [];
  const miniEvents = [];
  let opened = 0;
  const mainContents = { isDestroyed: () => false, mainFrame: { url: ORIGIN }, send: (...args) => mainEvents.push(args) };
  const miniContents = { isDestroyed: () => false, mainFrame: { url: ORIGIN }, send: (...args) => miniEvents.push(args) };

  const publish = installUpdateBridge({
    ipcMain: { handle: (name, handler) => { handlers[name] = handler; } },
    getWindow: () => ({ isDestroyed: () => false, webContents: mainContents }),
    getMiniWindow: () => ({ isDestroyed: () => false, webContents: miniContents }),
    isPackaged: true,
    platform: "win32",
    writeClipboard: () => {},
    checkForUpdate: async () => ({ status: "up-to-date", update: null }),
    onOpenUpdate: () => opened++,
  });

  const miniEvent = { sender: miniContents, senderFrame: miniContents.mainFrame };
  const mainEvent = { sender: mainContents, senderFrame: mainContents.mainFrame };

  expect(handlers["pofis:update:open"](miniEvent)).toBe(false);
  expect(publish.openModal()).toBe(false);

  publish({ currentVersion: "1.3.0", version: "1.4.0", platform: "win32" });
  expect(mainEvents).toHaveLength(1);
  expect(miniEvents).toHaveLength(1);
  expect(handlers["pofis:update:get"](miniEvent).version).toBe("1.4.0");
  expect(handlers["pofis:update:open"](miniEvent)).toBe(true);
  expect(opened).toBe(1);

  expect(() => handlers["pofis:update:copy"](miniEvent)).toThrow();
  expect(() => handlers["pofis:update:check"](miniEvent)).toThrow();

  expect(publish.openModal()).toBe(true);
  expect(mainEvents.at(-1)).toEqual(["pofis:update:open"]);
  expect(miniEvents).toHaveLength(1);
  expect(handlers["pofis:update:get"](mainEvent).version).toBe("1.4.0");
});

test("preload pofisUpdates köprüsü UPDATE_BRIDGE_KEYS sözleşmesiyle eşleşir", async () => {
  const { stdout } = await execFile(process.execPath, ["-e", `
    const { mock } = require("bun:test");
    const exposed = {};
    mock.module("electron", () => ({
      contextBridge: { exposeInMainWorld: (name, api) => { exposed[name] = api; } },
      ipcRenderer: { invoke: () => {}, on: () => {}, removeListener: () => {}, sendSync: () => ({}) },
    }));
    require(${JSON.stringify(resolve(__dirname, "preload.cjs"))});
    console.log(JSON.stringify(Object.keys(exposed.pofisUpdates).sort()));
  `], { windowsHide: true });
  expect(JSON.parse(stdout.trim())).toEqual(UPDATE_BRIDGE_KEYS);
});

test("createUpdateScheduler kalıcı durum, başlangıç jitter ve üstel hata backoff uygular", async () => {
  expect(FAILURE_BACKOFF_MS).toEqual([10 * 60 * 1000, 30 * 60 * 1000, 120 * 60 * 1000]);
  const dir = mkdtempSync(join(tmpdir(), "pofis-update-state-"));
  const stateFilePath = join(dir, "update-check-state.json");
  const flush = () => new Promise(resolve => setTimeout(resolve, 0));

  try {
    let clock = 100_000_000;
    let checkCalls = 0;
    let nextResult = undefined;
    let nextError = null;
    const timeouts = [];
    const clearedTimeouts = [];

    const first = createUpdateScheduler({
      check: () => {
        checkCalls++;
        if (nextError) return Promise.reject(nextError);
        return Promise.resolve(nextResult);
      },
      onUpdate: () => {},
      onError: () => {},
      initialDelayMs: 3000,
      initialJitterMs: 10_000,
      random: () => 0.5,
      stateFilePath,
      currentVersion: "1.5.0",
      now: () => clock,
      setTimeoutFn: (fn, ms) => { const id = { fn, ms }; timeouts.push(id); return id; },
      clearTimeoutFn: id => clearedTimeouts.push(id),
      setIntervalFn: fn => ({ fn }),
      clearIntervalFn: () => {},
    });

    // Jitter: 3000 + Math.floor(0.5 * 10000) = 8000 ms.
    expect(timeouts[0].ms).toBe(8000);
    timeouts[0].fn();
    await flush();
    expect(checkCalls).toBe(1);
    first.stop();

    // 1 saat sonra yeniden açılışta kalan 23 saat beklenir; elle checkNow bekleyen timer'ı iptal edip hemen çalışır.
    clock += 60 * 60 * 1000;
    const second = createUpdateScheduler({
      check: () => {
        checkCalls++;
        if (nextError) return Promise.reject(nextError);
        return Promise.resolve(nextResult);
      },
      onUpdate: () => {},
      onError: () => {},
      initialDelayMs: 3000,
      initialJitterMs: 10_000,
      random: () => 0.5,
      stateFilePath,
      currentVersion: "1.5.0",
      now: () => clock,
      setTimeoutFn: (fn, ms) => { const id = { fn, ms }; timeouts.push(id); return id; },
      clearTimeoutFn: id => clearedTimeouts.push(id),
      setIntervalFn: fn => ({ fn }),
      clearIntervalFn: () => {},
    });
    expect(timeouts[1].ms).toBe(23 * 60 * 60 * 1000);
    await second.checkNow();
    expect(checkCalls).toBe(2);
    expect(clearedTimeouts).toContain(timeouts[1]);

    // Ardışık hatalar üstel backoff uygular: 10 dk -> 30 dk -> 2 sa.
    nextError = new Error("offline");
    await second.checkNow();
    expect(checkCalls).toBe(3);
    clock += 10 * 60 * 1000;
    second.onResume();
    await flush();
    expect(checkCalls).toBe(4);
    clock += 29 * 60 * 1000;
    second.onResume();
    await flush();
    expect(checkCalls).toBe(4);
    clock += 60 * 1000;
    second.onResume();
    await flush();
    expect(checkCalls).toBe(5);
    clock += 119 * 60 * 1000;
    second.onResume();
    await flush();
    expect(checkCalls).toBe(5);
    clock += 60 * 1000;
    nextError = null;
    second.onResume();
    await flush();
    expect(checkCalls).toBe(6);
    second.stop();

    // Uygulama sürümü değiştiğinde eski durum sıfırlanır ve açılışta bekletilmez.
    clock += 5 * 60 * 1000;
    const upgraded = createUpdateScheduler({
      check: () => Promise.resolve(undefined),
      onUpdate: () => {},
      initialDelayMs: 3000,
      initialJitterMs: 10_000,
      random: () => 0.5,
      stateFilePath,
      currentVersion: "1.5.1",
      now: () => clock,
      setTimeoutFn: (fn, ms) => { const id = { fn, ms }; timeouts.push(id); return id; },
      clearTimeoutFn: () => {},
      setIntervalFn: fn => ({ fn }),
      clearIntervalFn: () => {},
    });
    expect(timeouts[2].ms).toBe(8000);
    upgraded.stop();

    // Önceki denetim yeni sürüm bulduysa (hadUpdate: true) bellek dışı köprüyü doldurmak için açılışta beklenir.
    nextResult = { currentVersion: "1.5.1", version: "1.6.0", platform: "win32" };
    const found = createUpdateScheduler({
      check: () => Promise.resolve(nextResult),
      onUpdate: () => {},
      initialDelayMs: 3000,
      initialJitterMs: 10_000,
      random: () => 0.5,
      stateFilePath,
      currentVersion: "1.5.1",
      now: () => clock,
      setTimeoutFn: (fn, ms) => { const id = { fn, ms }; timeouts.push(id); return id; },
      clearTimeoutFn: () => {},
      setIntervalFn: fn => ({ fn }),
      clearIntervalFn: () => {},
    });
    await found.checkNow();
    found.stop();

    clock += 60_000;
    const reopenedWithUpdate = createUpdateScheduler({
      check: () => Promise.resolve(nextResult),
      onUpdate: () => {},
      initialDelayMs: 3000,
      initialJitterMs: 10_000,
      random: () => 0.5,
      stateFilePath,
      currentVersion: "1.5.1",
      now: () => clock,
      setTimeoutFn: (fn, ms) => { const id = { fn, ms }; timeouts.push(id); return id; },
      clearTimeoutFn: () => {},
      setIntervalFn: fn => ({ fn }),
      clearIntervalFn: () => {},
    });
    expect(timeouts.at(-1).ms).toBe(8000);
    reopenedWithUpdate.stop();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
