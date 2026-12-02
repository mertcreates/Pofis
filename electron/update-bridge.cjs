const { ui } = require("./ui-text.cjs");
const { ORIGIN } = require("./server.cjs");

function safeOrigin(url) {
  if (typeof url !== "string" || !URL.canParse(url)) return "";
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
}

function installUpdateBridge({ ipcMain, getWindow, isPackaged, platform, writeClipboard, checkForUpdate }) {
  let update = null;
  const command = platform === "win32" ? "irm https://pofis.app/install.ps1 | iex"
    : "curl -fsSL https://pofis.app/install.sh | bash";
  function authorize(event) {
    const win = getWindow();
    const contents = win && !win.isDestroyed?.() ? win.webContents : null;
    if (!isPackaged || !contents || contents.isDestroyed() || event.sender !== contents ||
        event.senderFrame !== contents.mainFrame || safeOrigin(event.senderFrame?.url) !== ORIGIN) {
      throw new Error(ui.desktop.updateForbidden);
    }
  }
  function publish(next) {
    update = next ? { ...next, command } : null;
    const win = getWindow();
    const contents = win && !win.isDestroyed?.() ? win.webContents : null;
    if (update && contents && !contents.isDestroyed()) contents.send("pofis:update:available", update);
    return update;
  }
  ipcMain.handle("pofis:update:get", event => {
    authorize(event);
    return update;
  });
  ipcMain.handle("pofis:update:copy", event => {
    authorize(event);
    if (!update) throw new Error(ui.desktop.updateMissing);
    writeClipboard(command);
  });
  ipcMain.handle("pofis:update:check", event => {
    authorize(event);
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
  return publish;
}

module.exports = { installUpdateBridge };
