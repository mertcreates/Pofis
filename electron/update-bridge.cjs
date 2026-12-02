const { ui } = require("./ui-text.cjs");
const { ORIGIN } = require("./server.cjs");

const UPDATE_BRIDGE_KEYS = ["check", "copyCommand", "get", "onOpen", "open", "subscribe"];

function safeOrigin(url) {
  if (typeof url !== "string" || !URL.canParse(url)) return "";
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}

function allowedTarget(win, event) {
  const contents = win && !win.isDestroyed?.() ? win.webContents : null;
  return Boolean(
    contents &&
    !contents.isDestroyed?.() &&
    event.sender === contents &&
    event.senderFrame === contents.mainFrame &&
    safeOrigin(event.senderFrame?.url) === ORIGIN
  );
}

function installUpdateBridge({
  ipcMain,
  getWindow,
  getMiniWindow = () => null,
  isPackaged,
  platform,
  writeClipboard,
  checkForUpdate,
  onOpenUpdate = () => {},
}) {
  let update = null;
  const command = platform === "win32" ? "irm https://pofis.app/install.ps1 | iex"
    : "curl -fsSL https://pofis.app/install.sh | bash";
  function authorize(event, allowMini = false) {
    if (!isPackaged) throw new Error(ui.desktop.updateForbidden);
    if (allowedTarget(getWindow(), event)) return;
    if (allowMini && allowedTarget(getMiniWindow?.(), event)) return;
    throw new Error(ui.desktop.updateForbidden);
  }
  function publish(next) {
    update = next ? { ...next, command } : null;
    if (!update) return null;
    for (const targetWindow of [getWindow(), getMiniWindow?.()]) {
      const contents = targetWindow && !targetWindow.isDestroyed?.() ? targetWindow.webContents : null;
      if (contents && !contents.isDestroyed?.()) contents.send("pofis:update:available", update);
    }
    return update;
  }
  publish.openModal = () => {
    if (!update) return false;
    const win = getWindow();
    const contents = win && !win.isDestroyed?.() ? win.webContents : null;
    if (!contents || contents.isDestroyed?.()) return false;
    contents.send("pofis:update:open");
    return true;
  };
  ipcMain.handle("pofis:update:get", event => {
    authorize(event, true);
    return update;
  });
  ipcMain.handle("pofis:update:copy", event => {
    authorize(event, false);
    if (!update) throw new Error(ui.desktop.updateMissing);
    writeClipboard(command);
  });
  ipcMain.handle("pofis:update:check", event => {
    authorize(event, false);
    return (async () => {
      if (!checkForUpdate) return { status: update ? "available" : "up-to-date", update };
      const result = await checkForUpdate();
      if (result?.status === "available" && result.update) {
        if (update && update.version === result.update.version) {
          return { status: "available", update };
        }
        return { status: "available", update: publish(result.update) };
      }
      if (result?.status === "error") {
        return { status: "error", update };
      }
      return { status: update ? "available" : "up-to-date", update };
    })();
  });
  ipcMain.handle("pofis:update:open", event => {
    authorize(event, true);
    if (!update) return false;
    onOpenUpdate();
    return true;
  });
  return publish;
}

module.exports = { installUpdateBridge, UPDATE_BRIDGE_KEYS };
