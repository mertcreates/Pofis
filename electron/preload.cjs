const { ui } = require("../src/lib/ui-text.js");
const { contextBridge, ipcRenderer } = require("electron");

if (process.argv.includes("--pofis-scenarios")) {
  const seed = ipcRenderer.sendSync("pofis:scenario:clock");
  if (!seed) throw new Error("Senaryo saati alınamadı.");
  contextBridge.exposeInMainWorld("pofisScenario", {
    seed: { revision: seed.revision, clock: seed.clock, plans: seed.plans },
    onRefresh: callback => {
      const listener = () => callback();
      ipcRenderer.on("pofis:scenario:refresh", listener);
      return () => ipcRenderer.removeListener("pofis:scenario:refresh", listener);
    },
  });
}

const invokeNotification = async (name, input) => {
  const result = await ipcRenderer.invoke(`pofis:notifications:${name}`, input);
  if (!result?.ok) throw new Error(result?.error || ui.notificationErrors.bridgeFailed);
  return result.value;
};
const subscribeNotification = (name, callback) => {
  const listener = (_event, value) => callback(value);
  ipcRenderer.on(`pofis:notifications:${name}`, listener);
  return () => ipcRenderer.removeListener(`pofis:notifications:${name}`, listener);
};
contextBridge.exposeInMainWorld("pofisNotifications", {
  get: () => invokeNotification("get"),
  sync: (plans, session) => invokeNotification("sync", { plans, session }),
  pause: () => invokeNotification("pause"),
  refresh: options => invokeNotification("refresh", options),
  save: preferences => invokeNotification("save", preferences),
  connectTelegram: input => invokeNotification("connectTelegram", input),
  telegramChats: token => invokeNotification("telegramChats", token),
  disconnectTelegram: () => invokeNotification("disconnectTelegram"),
  refreshNativePermission: () => invokeNotification("refreshNativePermission"),
  openNotificationSettings: () => invokeNotification("openNotificationSettings"),
  test: channel => invokeNotification("test", channel),
  subscribe: callback => subscribeNotification("status", callback),
  onReport: callback => subscribeNotification("report", callback),
  onExpired: callback => subscribeNotification("expired", callback),
});

if (!process.argv.includes("--pofis-scenarios")) {
  const invokeRemembered = (name, input) => ipcRenderer.invoke(`pofis:remembered:${name}`, input);
  const subscribeRemembered = (name, callback) => {
    const listener = (_event, value) => callback(value);
    ipcRenderer.on(`pofis:remembered:${name}`, listener);
    return () => ipcRenderer.removeListener(`pofis:remembered:${name}`, listener);
  };
  contextBridge.exposeInMainWorld("pofisRememberedSession", {
    connect: input => invokeRemembered("connect", input),
    disconnect: () => invokeRemembered("disconnect"),
    recover: force => invokeRemembered("recover", force),
    connectAnnualLeave: source => invokeRemembered("connectAnnualLeave", source),
    onRecovered: callback => subscribeRemembered("recovered", callback),
    onInvalid: callback => subscribeRemembered("invalid", callback),
  });
}

contextBridge.exposeInMainWorld("pofisMini", {
  get: () => ipcRenderer.invoke("pofis:mini:get"),
  pin: () => ipcRenderer.invoke("pofis:mini:pin"),
  openMain: () => ipcRenderer.invoke("pofis:mini:open-main"),
  resize: height => ipcRenderer.invoke("pofis:mini:resize", height),
});

contextBridge.exposeInMainWorld("pofisUpdates", {
  get: () => ipcRenderer.invoke("pofis:update:get"),
  copyCommand: () => ipcRenderer.invoke("pofis:update:copy"),
  check: () => ipcRenderer.invoke("pofis:update:check"),
  open: () => ipcRenderer.invoke("pofis:update:open"),
  subscribe: callback => {
    const listener = (_event, update) => callback(update);
    ipcRenderer.on("pofis:update:available", listener);
    return () => ipcRenderer.removeListener("pofis:update:available", listener);
  },
  onOpen: callback => {
    const listener = () => callback();
    ipcRenderer.on("pofis:update:open", listener);
    return () => ipcRenderer.removeListener("pofis:update:open", listener);
  },
});
