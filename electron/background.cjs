const { ui } = require("./ui-text.cjs");
const { formatTrayCountdown, formatTrayTooltip } = require("./menu-clock.cjs");
const { computeTaskbarProgress } = require("./taskbar-progress.cjs");

function showWindow({ app, window, platform }) {
  if (platform === "darwin") app.show();
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

function installBackground({ app, window, Tray, Menu, nativeImage, icon, platform, showWindow,
  toggleMini = showWindow, isQuitting, login = null, menuClock = null, taskbarProgress = null, checkUpdate = null, openUpdate = null, now = Date.now,
  interval = setInterval, cancelInterval = clearInterval, extraMenu = () => [] }) {
  const source = nativeImage.createFromPath(icon);
  const image = platform === "win32" ? source : source.resize({ width: platform === "darwin" ? 18 : 24 });
  if (platform === "darwin") {
    image.addRepresentation({ scaleFactor: 2, buffer: source.resize({ width: 36 }).toPNG() });
    image.setTemplateImage(true);
  }
  const tray = new Tray(image);
  // Deliver every macOS click, including those AppKit groups as a double/triple click.
  if (platform === "darwin") tray.setIgnoreDoubleClickEvents(true);
  let stopped = false;
  let goal = null;
  let progress = null;
  let availableUpdate = null;
  let lastTitle;
  let lastTooltip;
  let lastProgressBar = -1;
  function updateStatus(forceProgress = false) {
    if (stopped) return;
    const current = now();
    if (platform === "darwin") {
      const title = menuClock?.get() === false ? "" : formatTrayCountdown(goal, current);
      if (title !== lastTitle) {
        tray.setTitle(title, { fontType: "monospacedDigit" });
        lastTitle = title;
      }
    }
    const tooltip = formatTrayTooltip(goal, ui.desktop.trayTooltip, current);
    if (tooltip !== lastTooltip) {
      tray.setToolTip(tooltip);
      lastTooltip = tooltip;
    }
    if (taskbarProgress && !window.isDestroyed?.()) {
      const nextProgress = computeTaskbarProgress(progress, taskbarProgress.get(), current);
      if (forceProgress ? nextProgress !== -1 : nextProgress !== lastProgressBar) {
        window.setProgressBar?.(nextProgress);
        lastProgressBar = nextProgress;
      }
    }
  }
  const timer = interval(updateStatus, 15000);
  timer?.unref?.();
  function setTaskbarProgress(mode) {
    if (stopped) return;
    try { taskbarProgress.set(mode); }
    catch { console.warn("Pofis görev çubuğu ilerleme tercihi kaydedilemedi."); }
    if (platform !== "darwin") tray.setContextMenu(menu());
    updateStatus();
  }
  const menu = () => Menu.buildFromTemplate([
    { label: ui.desktop.mini, click: () => toggleMini(tray.getBounds()) },
    { label: ui.desktop.open, click: showWindow },
    ...(menuClock ? [
      { type: "separator" },
      { label: ui.desktop.showRemainingInMenu, type: "checkbox", checked: menuClock.get(),
        click: item => {
          try { menuClock.set(item.checked); }
          catch { item.checked = menuClock.get(); console.warn("Pofis menü çubuğu tercihi kaydedilemedi."); }
          updateStatus();
        } },
    ] : []),
    ...(taskbarProgress ? [{
      label: ui.desktop.taskbarProgress,
      submenu: [
        { label: ui.desktop.taskbarProgressOff, type: "radio", checked: taskbarProgress.get() === "off", click: () => setTaskbarProgress("off") },
        { label: ui.desktop.taskbarProgressDaily, type: "radio", checked: taskbarProgress.get() === "daily", click: () => setTaskbarProgress("daily") },
        { label: ui.desktop.taskbarProgressWeekly, type: "radio", checked: taskbarProgress.get() === "weekly", click: () => setTaskbarProgress("weekly") },
      ],
    }] : []),
    ...(login ? [
      { type: "separator" },
      { label: ui.desktop.startAtLogin, type: "checkbox", checked: login.get(),
        click: item => {
          try { login.set(item.checked); }
          catch { item.checked = login.get(); console.warn("Pofis oturum açılışı tercihi kaydedilemedi."); }
          if (platform !== "darwin") tray.setContextMenu(menu());
          updateStatus();
        } },
    ] : []),
    ...extraMenu(),
    ...(availableUpdate && openUpdate ? [
      { type: "separator" },
      { label: ui.desktopUpdate.trayAvailable(availableUpdate.version), click: () => void openUpdate() },
    ] : checkUpdate ? [
      { type: "separator" },
      { label: ui.desktopUpdate.check, click: () => void checkUpdate() },
    ] : []),
    { type: "separator" },
    { label: ui.desktop.quit, click: () => app.quit() },
  ]);
  // On macOS the left click opens Pofi Mini and right click opens native actions.
  // Installing a permanent context menu would consume the left click on macOS.
  if (platform === "darwin") tray.on("right-click", () => tray.popUpContextMenu(menu()));
  else tray.setContextMenu(menu());
  tray.on("click", (_event, bounds) => toggleMini(bounds || tray.getBounds()));
  const onShow = () => { if (!stopped) updateStatus(true); };
  window.on("show", onShow);
  window.on("close", event => {
    if (isQuitting()) return;
    event.preventDefault();
    window.hide();
  });
  window.on("query-session-end", () => app.quit());
  updateStatus();
  return {
    getBounds() {
      if (stopped) return undefined;
      const bounds = tray.getBounds();
      return bounds.width > 0 && bounds.height > 0 ? bounds : undefined;
    },
    setGoal(value) { if (stopped) return; goal = value; updateStatus(); },
    setProgress(value) { if (stopped) return; progress = value; updateStatus(); },
    setUpdate(value) {
      if (stopped) return;
      availableUpdate = value?.version ? value : null;
      if (platform !== "darwin") tray.setContextMenu(menu());
    },
    stop() {
      if (stopped) return;
      stopped = true;
      window.removeListener?.("show", onShow);
      if (timer !== null) cancelInterval(timer);
      if (lastProgressBar !== -1 && !window.isDestroyed?.()) {
        window.setProgressBar?.(-1);
        lastProgressBar = -1;
      }
      tray.destroy();
    },
  };
}

function registerMiniShortcut(globalShortcut, toggleMini, warn = console.warn) {
  try {
    if (globalShortcut.register("CommandOrControl+Alt+P", () => void toggleMini())) return true;
  } catch {
    // A shortcut is optional; a platform registration error must not abort startup.
  }
  warn(ui.diagnostics.miniShortcutUnavailable);
  return false;
}

module.exports = { installBackground, showWindow, registerMiniShortcut };
