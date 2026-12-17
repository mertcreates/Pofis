const { product, ui } = require("./ui-text.cjs");
const { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, session, shell, utilityProcess, Tray, nativeImage, Notification, safeStorage, powerMonitor, globalShortcut, screen } = require("electron");
const { join } = require("node:path");
const { createDesktopServer, ORIGIN } = require("./server.cjs");
const { startupId, writeStartupResult } = require("./startup.cjs");
const { platformTarget } = require("./platform.cjs");
const { checkForUpdates, createUpdateScheduler, createUpdateNotifier } = require("./updates.cjs");
const { installUpdateBridge } = require("./update-bridge.cjs");
const { createWindowOpenHandler } = require("./external-links.cjs");
const { installPermissions } = require("./permissions.cjs");
const { isolateAcceptanceAnalytics } = require("./acceptance-network.cjs");
const { installBackground, showWindow: showNativeWindow, registerMiniShortcut } = require("./background.cjs");
const { createDesktopTransport } = require("./transport.cjs");
const { createMiniWindow } = require("./mini-window.cjs");
const { createMenuClockPreference } = require("./menu-clock.cjs");
const { createLoginItem } = require("./login-item.cjs");
const { createTaskbarProgressPreference } = require("./taskbar-progress.cjs");
const target = platformTarget();
const scenarioMode = process.argv.includes("--pofis-scenarios");
const serverDirectory = app.isPackaged ? join(__dirname, "..", "server") : join(__dirname, "..", ".next", "standalone");
const scenarioLibrary = scenarioMode ? require(join(serverDirectory, "pofis-scenarios.cjs")) : null;
const scenario = scenarioLibrary?.createScenarioRuntime();
const additionalArguments = scenarioMode ? ["--pofis-scenarios"] : [];

// Electron also uses this name in HTTP User-Agent, which must remain ASCII.
app.setName(scenarioMode ? `${product.name} Senaryo` : product.name);
if (target.platform === "linux") app.setDesktopName("app.pofis.client.desktop");
// Development and packaged runtimes own separate Windows shortcut identities.
if (target.platform === "win32") app.setAppUserModelId(app.isPackaged ? "app.pofis.client" : "app.pofis.client.dev");
app.setPath("userData", scenarioMode ? join(app.commandLine.getSwitchValue("user-data-dir") || app.getPath("appData"), "Pofis-Scenarios")
  : app.commandLine.getSwitchValue("user-data-dir") || join(app.getPath("appData"), "Pofis"));

let window;
let server;
let serverOrigin;
let quitting = false;
let reportingFailure = false;
let ready = false;
let updateScheduler;
let updateNotifier;
let notifications;
let background;
let mini;
let miniPrepareTimer;
let stopScenarioClock;
let scenarioReload = Promise.resolve();
const onUpdateResume = () => updateScheduler?.onResume();
const requests = new Set();
const firstRequest = startupId(process.argv);
if (firstRequest) requests.add(firstRequest);

async function report(status, message) {
  const batch = [...requests];
  requests.clear();
  for (const id of batch) {
    await writeStartupResult(app.getPath("userData"), id, {
      status, message, version: app.getVersion(), pid: process.pid,
      executable: process.execPath, origin: serverOrigin, windowReady: status === "ready",
    });
  }
}

async function focusAndReport({ skipHealthCheck = false } = {}) {
  if (!ready || quitting || reportingFailure) return;
  if (!window || window.isDestroyed() || window.webContents.isDestroyed() || (!skipHealthCheck && !(await server.isHealthy()))) {
    await report("error", ui.desktop.notReady);
    return;
  }
  showNativeWindow({ app, window, platform: target.platform });
  await report("ready");
}

async function fail(error) {
  if (quitting || reportingFailure) return;
  reportingFailure = true;
  clearTimeout(miniPrepareTimer);
  miniPrepareTimer = undefined;
  const installerIsWaiting = requests.size > 0;
  try { await report("error", error.message); }
  catch {
    // A profile write failure must still release the server and single-instance lock.
    console.error(ui.diagnostics.startupReportFailed);
  }
  if (window && !window.isDestroyed()) window.hide();
  if (!installerIsWaiting) await dialog.showMessageBox({ type: "error", title: ui.desktop.startupFailed, message: error.message });
  app.quit();
}

if (!app.requestSingleInstanceLock() || process.argv.includes("--pofis-quit")) {
  app.quit();
} else {
  app.on("second-instance", (_event, argv) => {
    if (argv.includes("--pofis-quit")) { app.quit(); return; }
    const id = startupId(argv);
    if (id) requests.add(id);
    focusAndReport().catch(fail);
  });
  app.on("activate", () => { focusAndReport().catch(fail); });
  if (target.platform === "linux") {
    // The installer requests a graceful quit; the existing handler drains the server.
    process.on("SIGTERM", () => app.quit());
    process.on("SIGINT", () => app.quit());
  }
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", (event) => {
    if (quitting) return;
    event.preventDefault();
    quitting = true;
    clearTimeout(miniPrepareTimer);
    miniPrepareTimer = undefined;
    updateScheduler?.stop();
    powerMonitor.removeListener("resume", onUpdateResume);
    notifications?.stop();
    background?.stop();
    mini?.stop();
    stopScenarioClock?.();
    globalShortcut.unregisterAll();
    if (!server) { app.quit(); return; }
    server.stop().then(() => app.quit()).catch(async () => {
      await dialog.showMessageBox({ type: "error", title: product.name, message:
        ui.desktop.stopFailed });
      app.quit();
    });
  });
  app.whenReady().then(async () => {
    const icon = join(__dirname, "..", "public", "pofi", "pofi-mark-256.png");
    if (target.platform === "darwin") app.setAboutPanelOptions({
      applicationName: product.name, applicationVersion: app.getVersion(),
      copyright: ui.desktop.copyright, credits: ui.desktop.credits,
    });
    if (app.dock) app.dock.setIcon(icon);
    const applicationMenu = target.platform === "darwin" ? [
      { label: product.name, submenu: [
        { label: ui.desktop.about, role: "about" }, { type: "separator" },
        { label: ui.desktop.services, role: "services", submenu: [] }, { type: "separator" },
        { label: ui.desktop.hide, role: "hide" }, { label: ui.desktop.hideOthers, role: "hideOthers" },
        { label: ui.desktop.showAll, role: "unhide" },
        { type: "separator" }, { label: ui.desktop.menuQuit, role: "quit" },
      ] },
      { label: ui.desktop.edit, submenu: [
        { label: ui.desktop.undo, role: "undo" }, { label: ui.desktop.redo, role: "redo" },
        { type: "separator" }, { label: ui.desktop.cut, role: "cut" }, { label: ui.desktop.copy, role: "copy" },
        { label: ui.desktop.paste, role: "paste" }, { label: ui.desktop.selectAll, role: "selectAll" },
      ] },
      { label: ui.desktop.window, role: "windowMenu", submenu: [
        { label: ui.desktop.minimize, role: "minimize" }, { label: ui.desktop.zoom, role: "zoom" },
        { label: ui.desktop.closeWindow, role: "close" },
        { type: "separator" },
        { label: ui.desktop.mini, click: () => void toggleMini() },
        { label: ui.desktop.open, click: () => showWindow() },
        { type: "separator" }, { label: ui.desktop.bringAllToFront, role: "front" },
      ] },
    ] : [];
    const blockAnalytics = process.env.POFIS_TEST_BLOCK_ANALYTICS === "1";
    installPermissions(session.defaultSession, () => (!window || window.isDestroyed() ? null : window.webContents));
    session.defaultSession.on("will-download", (event) => event.preventDefault());
    server = createDesktopServer({
      root: serverDirectory,
      fork: (entry, args, options) => utilityProcess.fork(entry, args, options),
      sessionDirectory: join(app.getPath("userData"), "sessions"),
      planDirectory: join(app.getPath("userData"), "work-plans"),
      onUnexpectedExit: fail,
    });
    const serverReady = server.start();
    // Keep any early startup rejection handled if synchronous setup below throws before await.
    serverReady.catch(() => {});
    const preload = app.isPackaged ? join(__dirname, "..", "server", "preload.cjs")
      : join(__dirname, "..", ".next", "standalone", "preload.cjs");
    const runtimePath = app.isPackaged ? join(__dirname, "..", "server", "pofis-notifications.cjs")
      : join(__dirname, "..", ".next", "standalone", "pofis-notifications.cjs");
    const { installDesktopNotifications } = require(runtimePath);
    const openUpdateModal = () => {
      mini?.hide?.();
      showWindow();
      publishUpdate?.openModal?.();
    };
    updateNotifier = app.isPackaged && !scenarioMode
      ? createUpdateNotifier({
          filePath: join(app.getPath("userData"), "notified-update.json"),
          Notification,
          onOpen: openUpdateModal,
        })
      : null;
    const publishUpdate = installUpdateBridge({ ipcMain, getWindow: () => window, getMiniWindow: () => mini?.getWindow?.() ?? null,
      isPackaged: app.isPackaged && !scenarioMode, platform: target.platform, writeClipboard: text => clipboard.writeText(text),
      onOpenUpdate: openUpdateModal,
      checkForUpdate: () => updateScheduler ? updateScheduler.checkNow() : Promise.resolve({ status: "up-to-date", update: null }) });
    const notifyUpdateAvailable = next => {
      const published = publishUpdate(next);
      if (published) {
        background?.setUpdate(published);
        updateNotifier?.notify(published);
      }
      return published;
    };
    window = new BrowserWindow({
      icon,
      title: scenarioMode ? `${product.name} · Senaryo` : product.name, width: 1280, height: 900, minWidth: 800, minHeight: 600,
      show: false, autoHideMenuBar: true,
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true,
        additionalArguments, preload },
    });
    if (scenario) window.webContents.on("preload-error", (_event, _path, error) => {
      console.error("Senaryo preload yüklenemedi:", error.message);
      void fail(error);
    });
    const showWindow = () => {
      if (quitting || reportingFailure || !window || window.isDestroyed()) return;
      showNativeWindow({ app, window, platform: target.platform });
    };
    mini = createMiniWindow({ app, BrowserWindow, screen, ipcMain, preload,
      platform: target.platform, icon, showMain: showWindow, hideMain: () => window.hide(), isQuitting: () => quitting, additionalArguments,
      getAnchorBounds: () => background?.getBounds() });
    const buildScenarioMenu = () => scenario ? require("./scenarios.cjs").scenarioMenu({
      runtime: scenario, desktopScenarios: scenarioLibrary.desktopScenarios,
      reload: () => {
        rebuildApplicationMenu();
        scenarioReload = scenarioReload.then(async () => {
          if (quitting) return;
          notifications?.pause();
          mini.getWindow()?.destroy();
          await window.loadURL(ORIGIN);
        }).catch(fail);
      },
      refresh: () => {
        rebuildApplicationMenu();
        for (const targetWindow of [window, mini.getWindow()]) {
          if (targetWindow && !targetWindow.isDestroyed() && !targetWindow.webContents.isDestroyed())
            targetWindow.webContents.send("pofis:scenario:refresh");
        }
        void notifications?.refresh().catch(error => console.warn("Senaryo yenilenemedi:", error.message));
      },
    }) : [];
    const rebuildApplicationMenu = () => Menu.setApplicationMenu(applicationMenu.length || scenario
      ? Menu.buildFromTemplate([...applicationMenu, ...buildScenarioMenu()]) : null);
    const toggleMini = bounds => mini.toggle(bounds).catch(error => {
      console.error("Pofi Mini açılamadı:", error);
      showWindow();
    });
    rebuildApplicationMenu();
    // The native menu title uses the same verified goal as notifications.
    const explicitUserDataDir = app.commandLine.hasSwitch("user-data-dir")
      ? app.commandLine.getSwitchValue("user-data-dir")
      : "";
    background = installBackground({ app, window, Tray, Menu, nativeImage, icon,
      platform: target.platform, showWindow, toggleMini, isQuitting: () => quitting,
      extraMenu: buildScenarioMenu, now: scenario?.now,
      menuClock: target.platform === "darwin"
        ? createMenuClockPreference(join(app.getPath("userData"), "menu-clock.json")) : null,
      taskbarProgress: createTaskbarProgressPreference(join(app.getPath("userData"), "taskbar-progress.json")),
      login: !scenarioMode && app.isPackaged ? createLoginItem({
        platform: target.platform,
        app,
        ...(explicitUserDataDir ? { args: [`--user-data-dir=${explicitUserDataDir}`] } : {}),
      }) : null,
      checkUpdate: app.isPackaged && !scenarioMode
        ? () => updateScheduler?.checkNow().then(result => { if (result?.status === "available") openUpdateModal(); })
          .catch(() => console.warn(ui.diagnostics.updateCheckFailed))
        : null,
      openUpdate: app.isPackaged && !scenarioMode ? openUpdateModal : null });
    registerMiniShortcut(globalShortcut, toggleMini);
    // The packaged-app smoke test drives the real menu action through the main inspector.
    if (blockAnalytics)
      app.on("pofis:acceptance:mini", () => void toggleMini());
    if (app.dock) app.dock.setMenu(Menu.buildFromTemplate([
      { label: ui.desktop.mini, click: () => void toggleMini() },
      { label: ui.desktop.open, click: showWindow },
    ]));
    window.webContents.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
      if (isMainFrame && !isInPlace) notifications?.pause();
    });
    window.webContents.setWindowOpenHandler(createWindowOpenHandler({
      openExternal: url => shell.openExternal(url),
      onError: () => {
        console.error(ui.diagnostics.externalLinkFailed);
        const messageOptions = {
          type: "error",
          title: ui.desktop.linkFailedTitle,
          message: ui.desktop.linkFailed,
        };
        const parent = window && !window.isDestroyed() ? window : null;
        (parent ? dialog.showMessageBox(parent, messageOptions) : dialog.showMessageBox(messageOptions))
          .catch(() => console.error(ui.diagnostics.linkDialogFailed));
      },
    }));
    const restrictNavigation = (event, url) => {
      if (!URL.canParse(url) || new URL(url).origin !== ORIGIN) event.preventDefault();
    };
    window.webContents.on("will-navigate", restrictNavigation);
    window.webContents.on("will-redirect", restrictNavigation);
    window.webContents.on("will-attach-webview", (event) => event.preventDefault());
    window.webContents.on("render-process-gone", () => fail(new Error(ui.desktop.rendererClosed)));

    serverOrigin = await serverReady;
    if (quitting) return;
    // Keep Chromium storage on one origin while the server can move to a free port.
    // When serverOrigin === ORIGIN outside scenario mode, Chromium hits localhost directly
    // without a main-process JS protocol proxy hop.
    if (scenario) {
      const transport = createDesktopTransport({ serverOrigin,
        fetch: (url, options) => session.defaultSession.fetch(url, options) });
      session.defaultSession.protocol.handle("http",
        require("./scenarios.cjs").createScenarioTransport({ runtime: scenario, transport, reportAccess: scenarioLibrary.reportAccess }));
      // The isolated profile may load only this app's loopback server, including inner transport hops.
      session.defaultSession.webRequest.onBeforeRequest({ urls: ["http://*/*", "https://*/*"] }, (details, callback) => {
        let allowed = false;
        if (URL.canParse(details.url)) {
          allowed = [ORIGIN, serverOrigin].includes(new URL(details.url).origin);
        }
        callback({ cancel: !allowed });
      });
      stopScenarioClock = require("./scenarios.cjs").installScenarioClock({ ipcMain, runtime: scenario,
        getWindows: () => [window, mini?.getWindow()] });
    } else if (serverOrigin !== ORIGIN) {
      isolateAcceptanceAnalytics(session.defaultSession, blockAnalytics);
      const transport = createDesktopTransport({ serverOrigin,
        fetch: (url, options) => session.defaultSession.fetch(url, options) });
      session.defaultSession.protocol.handle("http", transport);
    } else {
      const urls = blockAnalytics
        ? [
            "http://*/*",
            "https://*.google-analytics.com/*",
            "https://*.googletagmanager.com/*",
            "https://analytics.google.com/*",
          ]
        : ["http://*/*"];
      session.defaultSession.webRequest.onBeforeRequest({ urls }, (details, callback) => {
        if (!URL.canParse(details.url)) {
          callback({ cancel: true });
          return;
        }
        const parsed = new URL(details.url);
        if (parsed.protocol === "http:") {
          callback({ cancel: parsed.origin !== ORIGIN });
          return;
        }
        callback({ cancel: blockAnalytics });
      });
    }
    const nativeSettings = process.platform === "darwin" ? {
      read: () => new Promise(resolve => {
        const readPermission = require(join(app.isPackaged ? __dirname : join(__dirname, "..", ".next"), "notification-permission.node"));
        const timeout = setTimeout(() => resolve("unknown"), 3000);
        readPermission(state => { clearTimeout(timeout); resolve(state); });
      }),
      open: () => shell.openExternal(process.getSystemVersion().startsWith("12.")
        ? "x-apple.systempreferences:com.apple.preference.notifications"
        : "x-apple.systempreferences:com.apple.Notifications-Settings.extension"),
    } : undefined;
    notifications = installDesktopNotifications({ app, ipcMain, session: session.defaultSession, nativeSettings,
      Notification, safeStorage, powerMonitor, getWindow: () => window, getMiniWindow: () => mini.getWindow(), origin: ORIGIN,
      fetchOrigin: scenario ? ORIGIN : serverOrigin, bypassCustomProtocolHandlers: !scenario, showWindow,
      onGoal: goal => background?.setGoal(goal),
      onProgress: snapshot => background?.setProgress(snapshot),
      now: scenario?.now, rememberEnabled: !scenarioMode,
      ...(scenario ? { telegramFetch: async () => { throw new Error("Senaryo modunda Telegram gönderilmez."); } } : {}) });
    await window.loadURL(ORIGIN);
    if (quitting) return;
    // Show the loaded page without waiting for a paint from an initially hidden window.
    ready = true;
    await focusAndReport({ skipHealthCheck: true });
    if (quitting) return;
    if (!reportingFailure && !scenarioMode) {
      miniPrepareTimer = setTimeout(() => {
        miniPrepareTimer = undefined;
        if (quitting || reportingFailure) return;
        void mini?.prepare().catch(error => {
          console.warn("Pofi Mini ön yüklenemedi:", error?.message || error);
        });
      }, 2500);
      miniPrepareTimer.unref?.();
    }
    if (app.isPackaged && !scenarioMode) {
      const updateEtagState = { etag: null, lastResult: undefined };
      updateScheduler = createUpdateScheduler({
        check: () => checkForUpdates({
          target,
          currentVersion: app.getVersion(),
          etagState: updateEtagState,
          isActive: () => !quitting && !reportingFailure && !window.isDestroyed() && !window.webContents.isDestroyed(),
        }),
        onUpdate: notifyUpdateAvailable,
        onError: () => {
          // Update failures are optional diagnostics and must never fail application startup.
          console.warn(ui.diagnostics.updateCheckFailed);
        },
        initialJitterMs: 17_000,
        stateFilePath: join(app.getPath("userData"), "update-check-state.json"),
        currentVersion: app.getVersion(),
      });
      powerMonitor.on("resume", onUpdateResume);
    }
  }).catch(fail);
}
