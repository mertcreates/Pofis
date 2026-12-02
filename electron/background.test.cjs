const { expect, test } = require("bun:test");
const { EventEmitter } = require("node:events");
const { installBackground, showWindow, registerMiniShortcut } = require("./background.cjs");

const fixtureImage = () => ({ resize() { return this; }, toPNG() { return Buffer.alloc(0); },
  addRepresentation() {}, setTemplateImage() {} });

test.each([false, "throw"])("global kısayol kaydı %s sonucunda açılışı kesmez ve tanı yazılır", result => {
  const warnings = [];
  let toggles = 0;
  const registered = registerMiniShortcut({ register() {
    if (result === "throw") throw new Error("Platform registration failed");
    return result;
  } }, () => toggles++, warning => warnings.push(warning));
  expect(registered).toBe(false);
  expect(toggles).toBe(0);
  expect(warnings).toEqual(["Pofi Mini global kısayolu kaydedilemedi. Pofi Mini’yi menüden açabilirsin."]);
});

test("global kısayol başarıyla kaydolduğunda Mini eylemini çalıştırır", () => {
  let callback, toggles = 0;
  const warnings = [];
  const registered = registerMiniShortcut({ register(accelerator, action) {
    expect(accelerator).toBe("CommandOrControl+Alt+P");
    callback = action;
    return true;
  } }, () => toggles++, warning => warnings.push(warning));
  expect(registered).toBe(true);
  expect(toggles).toBe(0);
  callback();
  expect(toggles).toBe(1);
  expect(warnings).toEqual([]);
});

test.each(["win32", "darwin", "linux"])("%s açılış isteği gizli/küçültülmüş pencereyi gösterir ve odaklar", platform => {
  let appHidden = platform === "darwin", minimized = true, visible = false, focused = false;
  const window = {
    isMinimized: () => minimized,
    restore() { minimized = false; },
    show() { visible = !appHidden && !minimized; },
    focus() { focused = visible; },
  };
  const app = { show() { appHidden = false; } };
  showWindow({ app, window, platform });
  expect({ appHidden, minimized, visible, focused }).toEqual({ appHidden: false, minimized: false, visible: true, focused: true });
});

test.each(["win32", "darwin", "linux"])("%s Pofi Mini sol tıkta, ana uygulama menüden açılır; çıkış süreci kapatır", platform => {
  const window = new EventEmitter();
  let hidden = 0, prevented = 0, quit = 0, shown = 0, mini = 0, destroyed = 0, quitting = false;
  window.hide = () => hidden++;
  let menu, tray;
  let bounds = { x: 1, y: 2, width: 18, height: 18 };
  class Tray extends EventEmitter {
    constructor() { super(); tray = this; }
    setToolTip() {} setTitle() {}
    setIgnoreDoubleClickEvents(ignore) { expect(platform).toBe("darwin"); expect(ignore).toBe(true); }
    getBounds() { return bounds; }
    setContextMenu(value) { menu = value; }
    popUpContextMenu(value) { menu = value; }
    destroy() { destroyed++; }
  }
  const background = installBackground({ app: { quit() { quit++; quitting = true; } }, window, Tray,
    Menu: { buildFromTemplate: value => value }, nativeImage: { createFromPath: fixtureImage },
    icon: "fixture", platform, showWindow: () => shown++, toggleMini: () => mini++, isQuitting: () => quitting });
  expect(background.getBounds()).toEqual(bounds);
  bounds = { x: 0, y: 0, width: 0, height: 0 };
  expect(background.getBounds()).toBeUndefined();
  tray.emit("click");
  expect(mini).toBe(1);
  if (platform === "darwin") tray.emit("right-click");
  expect(menu[0].label).toBe("Pofi Mini");
  menu[1].click(); expect(shown).toBe(1);
  window.emit("close", { preventDefault: () => prevented++ });
  expect([hidden, prevented, quit]).toEqual([1, 1, 0]);
  menu.at(-1).click();
  window.emit("close", { preventDefault: () => prevented++ });
  expect([hidden, prevented, quit]).toEqual([1, 1, 1]);
  window.emit("query-session-end"); expect(quit).toBe(2);
  background.stop(); expect(destroyed).toBe(1);
});

test("macOS hızlı tıklamaların her birini Mini'ye bir kez iletir; sağ tık yalnız menüyü açar", () => {
  const window = new EventEmitter();
  const bounds = { x: 900, y: 0, width: 18, height: 20 };
  let tray, menu;
  const anchors = [];
  class Tray extends EventEmitter {
    constructor() { super(); tray = this; this.ignoreDoubleClicks = false; }
    setToolTip() {} setTitle() {} destroy() {}
    setIgnoreDoubleClickEvents(ignore) { this.ignoreDoubleClicks = ignore; }
    getBounds() { return bounds; }
    popUpContextMenu(value) { menu = value; }
    physicalClick(count) {
      // Electron 43.8.1 TrayIconCocoa::handleClickNotifications uses AppKit's clickCount.
      if (count === 1 || this.ignoreDoubleClicks) this.emit("click", {}, bounds);
      else if (count === 2) this.emit("double-click", {}, bounds);
    }
  }
  const background = installBackground({ app: { quit() {} }, window, Tray,
    Menu: { buildFromTemplate: value => value }, nativeImage: { createFromPath: fixtureImage },
    icon: "fixture", platform: "darwin", showWindow() {}, isQuitting: () => false,
    toggleMini: anchor => anchors.push(anchor) });
  try {
    for (let count = 1; count <= 5; count++) {
      tray.physicalClick(count);
      expect(anchors).toHaveLength(count);
      expect(anchors.at(-1)).toEqual(bounds);
    }
    tray.emit("right-click");
    expect(menu[0].label).toBe("Pofi Mini");
    expect(anchors).toHaveLength(5);
    // The event bounds may be absent; use the tray's current position.
    tray.emit("click");
    expect(anchors).toHaveLength(6);
    expect(anchors.at(-1)).toEqual(bounds);
  } finally { background.stop(); }
});

test("macOS oturum açılışında başlatma kullanıcı tercihiyle değişir", () => {
  const window = new EventEmitter(); window.hide = () => {};
  let menu; let enabled = false; let tray;
  class Tray extends EventEmitter {
    constructor() { super(); tray = this; }
    setIgnoreDoubleClickEvents() {}
    setToolTip() {} setTitle() {} popUpContextMenu(value) { menu = value; }
    getBounds() { return { x: 0, y: 0, width: 16, height: 16 }; }
    destroy() {}
  }
  installBackground({ app: { quit() {} }, window, Tray,
    Menu: { buildFromTemplate: value => value },
    nativeImage: { createFromPath: fixtureImage },
    icon: "fixture", platform: "darwin", showWindow() {}, toggleMini() {},
    isQuitting: () => false, login: { get: () => enabled, set: value => { enabled = value; } } });
  expect(enabled).toBe(false);
  tray.emit("right-click");
  const item = () => menu.find(value => value.label === "Oturum açılışında başlat");
  expect(item().checked).toBe(false);
  item().click({ checked: true });
  expect(enabled).toBe(true);
  tray.emit("right-click");
  expect(item().checked).toBe(true);
});

test("macOS menü çubuğu canlı süreyi günceller, tercih kaydedilir ve çıkışta timer temizlenir", () => {
  const window = new EventEmitter(); window.hide = () => {};
  let tray, menu, clockTick, cleaned = 0, enabled = true;
  let now = Date.parse("2026-10-23T16:00:00+03:00");
  const titles = [];
  class Tray extends EventEmitter {
    constructor() { super(); tray = this; }
    setIgnoreDoubleClickEvents() {}
    setToolTip() {}
    setTitle(title, options) { titles.push([title, options]); }
    popUpContextMenu(value) { menu = value; }
    getBounds() { return { x: 0, y: 0, width: 16, height: 16 }; }
    destroy() {}
  }
  const background = installBackground({ app: { quit() {} }, window, Tray,
    Menu: { buildFromTemplate: value => value },
    nativeImage: { createFromPath: fixtureImage },
    icon: "fixture", platform: "darwin", showWindow() {}, toggleMini() {},
    isQuitting: () => false, menuClock: { get: () => enabled, set: value => { enabled = value; } },
    now: () => now, interval: fn => { clockTick = fn; return { unref() {} }; },
    cancelInterval: () => cleaned++ });
  background.setGoal({ date: "2026-10-23", at: Date.parse("2026-10-23T17:00:00+03:00") });
  expect(titles.at(-1)).toEqual(["1:00", { fontType: "monospacedDigit" }]);
  const before = titles.length;
  // Model both 15-second owners: countdown timer and notification goal publication.
  for (let second = 15; second <= 60; second += 15) {
    now += 15_000;
    clockTick();
    background.setGoal({ date: "2026-10-23", at: Date.parse("2026-10-23T17:00:00+03:00") });
  }
  expect(titles.length - before).toBe(1);
  const afterMinute = titles.length;
  clockTick(); background.setGoal({ date: "2026-10-23", at: Date.parse("2026-10-23T17:00:00+03:00") });
  expect(titles.length).toBe(afterMinute);
  now = Date.parse("2026-10-23T16:00:00+03:00");
  now += 61_000; clockTick();
  expect(titles.at(-1)[0]).toBe("0:59");
  tray.emit("right-click");
  const item = menu.find(value => value.label === "Hedefe kalan süreyi göster");
  expect(item.checked).toBe(true);
  item.click({ checked: false });
  expect(enabled).toBe(false);
  expect(titles.at(-1)[0]).toBe("");
  item.click({ checked: true });
  expect(titles.at(-1)[0]).toBe("0:59");
  background.setGoal(null);
  expect(titles.at(-1)[0]).toBe("");
  const withoutGoal = titles.length;
  clockTick(); background.setGoal(null);
  expect(titles.length).toBe(withoutGoal);
  background.stop();
  expect(cleaned).toBe(1);
});

test.each(["win32", "linux"])("%s tepsi tooltipi dinamik güncellenir ve başlangıç menüsü yenilenir", platform => {
  const window = new EventEmitter();
  window.hide = () => {};
  const tooltips = [];
  const menus = [];
  let enabled = false;
  let now = Date.parse("2026-10-23T15:55:00+03:00");
  let tick;
  let cleaned = 0;
  class Tray extends EventEmitter {
    setToolTip(value) { tooltips.push(value); }
    setTitle() {}
    getBounds() { return { x: 0, y: 0, width: 16, height: 16 }; }
    setContextMenu(value) { menus.push(value); }
    destroy() {}
  }
  const background = installBackground({
    app: { quit() {} },
    window,
    Tray,
    Menu: { buildFromTemplate: value => value },
    nativeImage: { createFromPath: fixtureImage },
    icon: "fixture",
    platform,
    showWindow() {},
    toggleMini() {},
    isQuitting: () => false,
    login: { get: () => enabled, set: value => { enabled = value; } },
    now: () => now,
    interval: fn => { tick = fn; return { unref() {} }; },
    cancelInterval: () => cleaned++,
  });
  expect(tooltips.at(-1)).toBe("Pofis · Mesaiye biraz Pofi.");
  background.setGoal({ date: "2026-10-23", at: Date.parse("2026-10-23T17:15:00+03:00") });
  expect(tooltips.at(-1)).toBe("Pofis · Çıkış 17:15 · 1 sa 20 dk kaldı");
  now += 60_000;
  tick();
  expect(tooltips.at(-1)).toBe("Pofis · Çıkış 17:15 · 1 sa 19 dk kaldı");

  const loginItem = menus.at(-1).find(item => item.label === "Oturum açılışında başlat");
  expect(loginItem.checked).toBe(false);
  loginItem.click({ checked: true });
  expect(enabled).toBe(true);
  expect(menus.at(-1).find(item => item.label === "Oturum açılışında başlat").checked).toBe(true);

  background.stop();
  expect(cleaned).toBe(1);
});

test("görev çubuğu ilerleme alt menüsü seçili moda göre setProgressBar değerini günceller ve kapanışta temizler", () => {
  const window = new EventEmitter();
  window.hide = () => {};
  window.isDestroyed = () => false;
  const progressBars = [];
  window.setProgressBar = value => progressBars.push(value);
  let mode = "off";
  let tick;
  const menus = [];
  let now = Date.parse("2026-10-23T13:00:00+03:00");
  class Tray extends EventEmitter {
    setToolTip() {}
    setTitle() {}
    getBounds() { return { x: 0, y: 0, width: 16, height: 16 }; }
    setContextMenu(value) { menus.push(value); }
    destroy() {}
  }
  const background = installBackground({
    app: { quit() {} },
    window,
    Tray,
    Menu: { buildFromTemplate: value => value },
    nativeImage: { createFromPath: fixtureImage },
    icon: "fixture",
    platform: "win32",
    showWindow() {},
    toggleMini() {},
    isQuitting: () => false,
    taskbarProgress: { get: () => mode, set: value => { mode = value; } },
    now: () => now,
    interval: fn => { tick = fn; return { unref() {} }; },
    cancelInterval: () => {},
  });

  background.setProgress({
    date: "2026-10-23",
    snapshotAt: now,
    running: true,
    dailySeconds: 4 * 3600,
    dailyGoalSeconds: 8 * 3600,
    weeklySeconds: 36 * 3600,
    weeklyTargetSeconds: 40 * 3600,
  });
  expect(progressBars).toEqual([]);

  const submenu = menus.at(-1).find(item => item.label === "Görev çubuğu ilerlemesi").submenu;
  submenu.find(item => item.label === "Günlük hedef").click();
  expect(mode).toBe("daily");
  expect(progressBars.at(-1)).toBe(0.5);

  now += 2 * 3600 * 1000;
  tick();
  expect(progressBars.at(-1)).toBe(0.75);

  const weeklyMenu = menus.at(-1).find(item => item.label === "Görev çubuğu ilerlemesi").submenu;
  weeklyMenu.find(item => item.label === "Haftalık hedef").click();
  expect(progressBars.at(-1)).toBe(0.95);

  // Pencere gizlenip tekrar açıldığında ilerleme çubuğu yeniden uygulanır.
  const countBeforeShow = progressBars.length;
  window.emit("show");
  expect(progressBars).toHaveLength(countBeforeShow + 1);
  expect(progressBars.at(-1)).toBe(0.95);

  background.stop();
  expect(progressBars.at(-1)).toBe(-1);
  // stop() sonrası geç gelen çağrılar ve show olayı no-op olur.
  background.setGoal(null);
  window.emit("show");
  expect(progressBars.at(-1)).toBe(-1);
});

test.each(["win32", "darwin"])("%s tepsisi yeni sürüm geldiğinde Güncelleme hazır öğesiyle modalı açar ve sıfırlayınca eski öğeye döner", platform => {
  const window = new EventEmitter();
  window.hide = () => {};
  const menus = [];
  let checks = 0;
  let opens = 0;
  let tray;
  class Tray extends EventEmitter {
    constructor() { super(); tray = this; }
    setToolTip() {}
    setTitle() {}
    setIgnoreDoubleClickEvents() {}
    getBounds() { return { x: 0, y: 0, width: 16, height: 16 }; }
    setContextMenu(value) { menus.push(value); }
    popUpContextMenu(value) { menus.push(value); }
    destroy() {}
  }

  const readMenu = () => {
    if (platform === "darwin") tray.emit("right-click");
    return menus.at(-1);
  };

  const background = installBackground({
    app: { quit() {} },
    window,
    Tray,
    Menu: { buildFromTemplate: value => value },
    nativeImage: { createFromPath: fixtureImage },
    icon: "fixture",
    platform,
    showWindow() {},
    isQuitting: () => false,
    checkUpdate: () => checks++,
    openUpdate: () => opens++,
  });

  const checkItem = readMenu().find(item => item.label === "Güncellemeleri denetle");
  expect(checkItem).toBeDefined();
  checkItem.click();
  expect(checks).toBe(1);

  background.setUpdate({ version: "1.4.0" });
  const readyMenu = readMenu();
  expect(readyMenu.find(item => item.label === "Güncellemeleri denetle")).toBeUndefined();
  const readyItem = readyMenu.find(item => item.label === "Güncelleme hazır (v1.4.0)");
  expect(readyItem).toBeDefined();
  readyItem.click();
  expect(opens).toBe(1);

  background.setUpdate(null);
  expect(readMenu().find(item => item.label === "Güncellemeleri denetle")).toBeDefined();
  background.stop();
});
