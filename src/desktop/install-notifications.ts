import { ui } from "../lib/ui-text.js";
import { SESSION_POLICY } from "@/domain/rules/session-policy";
import { REPORT_ACCESS } from "@/domain/rules/report-access";
import { isSessionExpired, readDiagnosticDetails } from "@/lib/pdks-failure";
import { ApiError } from "@/lib/api-client.js";
import { join } from "node:path";
import type { App, IpcMain, Session, BrowserWindow, PowerMonitor, SafeStorage, Notification as ElectronNotification } from "electron";
import { DEFAULT_MEAL_CITY } from "@/lib/meals/cities";
import { formatMealNotification, formatMealSummary, formatMealText } from "@/lib/meals/presentation";
import { readMealApiResponse } from "@/lib/meals/response";
import { readAnnualLeaveApiResponse } from "@/lib/annual-leave/response";
import type { NativePermission } from "./notification-contract";
import { createNotificationRuntime } from "./notification-runtime";
import { type DesktopProgressSnapshot } from "./notification-report";
import { createNotificationStore } from "./notification-store";
import { secureStorageAvailable } from "./secure-storage";
import { isAnnualLeaveSourceId } from "@/domain/rules/annual-leave";
import { createRememberedSession, createRememberedStore } from "./remembered-session";
import { createTelegram, DeliveryError, type TelegramCredentials } from "./telegram";
import { type AnnualLeaveSnapshotResult } from "./telegram-commands";
import { readTelegramInput } from "@/lib/telegram-input";
import { NOTIFICATION_POLICY, type NotificationChannel, type NotificationGoal } from "@/domain/rules/notifications";
import type { NotificationPreferences } from "@/domain/rules/notifications";

export function installDesktopNotifications({ app, ipcMain, session, safeStorage, Notification, powerMonitor, getWindow, getMiniWindow, origin, fetchOrigin = origin, bypassCustomProtocolHandlers = false, showWindow, nativeSettings, onGoal, onProgress, telegramFetch, now, rememberEnabled = false }: {
  app: App; ipcMain: IpcMain; session: Session; safeStorage: SafeStorage;
  Notification: typeof ElectronNotification; powerMonitor: PowerMonitor;
  getWindow(): BrowserWindow | undefined; origin: string; fetchOrigin?: string; bypassCustomProtocolHandlers?: boolean; showWindow(): void;
  getMiniWindow?(): BrowserWindow | undefined;
  onGoal?: (goal: NotificationGoal | null) => void;
  onProgress?: (snapshot: DesktopProgressSnapshot | null) => void;
  telegramFetch?: Parameters<typeof createTelegram>[0];
  now?: () => number;
  nativeSettings?: { read(): Promise<NativePermission>; open(): Promise<void> };
  rememberEnabled?: boolean;
}) {
  const telegram = createTelegram(telegramFetch);
  const shown = new Set<ElectronNotification>();
  let stopped = false;
  function applicationContents() {
    if (stopped) return;
    const window = getWindow();
    if (!window || window.isDestroyed()) return;
    return window.webContents;
  }
  function emit(name: string, value: unknown) {
    if (stopped) return;
    for (const window of [getWindow(), getMiniWindow?.()]) {
      if (!window || window.isDestroyed()) continue;
      const contents = window.webContents;
      if (!contents.isDestroyed() && URL.canParse(contents.mainFrame.url) &&
          new URL(contents.mainFrame.url).origin === origin) contents.send(name, value);
    }
  }
  const customProtocolOption = bypassCustomProtocolHandlers ? { bypassCustomProtocolHandlers: true } : {};
  let cachedSecureStorageAvailable = false;

  async function request(path: string, signal: AbortSignal, method = "GET") {
    const response = await session.fetch(`${fetchOrigin}${path}`, {
      credentials: "include", cache: "no-store", redirect: "error",
      method,
      ...customProtocolOption,
      signal: AbortSignal.any([signal, AbortSignal.timeout(path === "/api/session/heartbeat" ? SESSION_POLICY.heartbeatTimeoutMs : 90_000)]),
    });
    const data = await response.json();
    if (isSessionExpired({ status: response.status, code: data?.code }))
      throw Object.assign(new Error(ui.internalErrors.sessionExpired), { code: "SESSION_EXPIRED" });
    if (!response.ok) {
      if (response.status === 502 && data?.code === "CONNECTION_FAILED")
        throw Object.assign(new Error(ui.notificationErrors.reportFailed), { code: "CONNECTION_FAILED" });
      throw new Error(ui.notificationErrors.reportFailed);
    }
    return data;
  }
  const remembered = rememberEnabled ? createRememberedSession({
    store: createRememberedStore(app.getPath("userData"), safeStorage),
    fetch: (path, options) => session.fetch(`${fetchOrigin}${path}`, {
      ...options, ...customProtocolOption, credentials: "include", cache: "no-store", redirect: "error",
      signal: options.signal
        ? AbortSignal.any([options.signal, AbortSignal.timeout(90_000)])
        : AbortSignal.timeout(90_000),
    }),
    onRecovered: () => emit("pofis:remembered:recovered", null),
    onInvalid: cleanupFailed => emit("pofis:remembered:invalid", cleanupFailed),
  }) : null;
  let annualLeaveAutoConnectBlocked: "auth-failed" | "source-error" | null = null;
  let annualLeaveAutoConnectInFlight: { token: symbol; promise: Promise<AnnualLeaveSnapshotResult> } | null = null;
  function clearAnnualLeaveInFlight(token: symbol) {
    if (annualLeaveAutoConnectInFlight?.token === token) {
      annualLeaveAutoConnectInFlight = null;
    }
  }
  async function runAnnualLeaveAutoConnect(requestSignal: AbortSignal, token: symbol): Promise<AnnualLeaveSnapshotResult> {
    if (!remembered) return { kind: "not-connected" };
    try {
      const auto = await remembered.connectAnnualLeave(undefined, requestSignal);
      if (requestSignal.aborted) return { kind: "unavailable" };
      if (!auto.connected) return { kind: "not-connected" };
      let connected;
      try {
        connected = readAnnualLeaveApiResponse(auto.payload);
      } catch {
        return { kind: "unavailable" };
      }
      if (connected.connected) {
        annualLeaveAutoConnectBlocked = null;
        return { kind: "ok", data: connected.data };
      }
      return { kind: "not-connected" };
    } catch (error) {
      if (error instanceof ApiError) {
        if (isSessionExpired(error)) {
          throw Object.assign(new Error(ui.internalErrors.sessionExpired), { code: "SESSION_EXPIRED" });
        }
        if (error.code === "LEAVE_MAINTENANCE") return { kind: "maintenance" };
        if (error.code === "LEAVE_AUTH_FAILED" || error.code === "LEAVE_ACCOUNT_MISMATCH") {
          annualLeaveAutoConnectBlocked = "auth-failed";
          return { kind: "auth-failed" };
        }
        if (error.code === "LEAVE_WRONG_SOURCE" || error.code === "LEAVE_UNASSIGNED_ORGANIZATION") {
          annualLeaveAutoConnectBlocked = "source-error";
          return { kind: "source-error" };
        }
      }
      return { kind: "unavailable" };
    } finally {
      clearAnnualLeaveInFlight(token);
    }
  }
  function connectRememberedAnnualLeave(requestSignal: AbortSignal): Promise<AnnualLeaveSnapshotResult> {
    if (!remembered) return Promise.resolve({ kind: "not-connected" });
    if (annualLeaveAutoConnectBlocked !== null) {
      return Promise.resolve({ kind: annualLeaveAutoConnectBlocked });
    }
    if (annualLeaveAutoConnectInFlight) {
      return annualLeaveAutoConnectInFlight.promise;
    }
    const token = Symbol("annual-leave-connect");
    const promise = runAnnualLeaveAutoConnect(requestSignal, token);
    annualLeaveAutoConnectInFlight = { token, promise };
    return promise;
  }
  if (remembered) {
    for (const name of ["connect", "disconnect", "recover", "connectAnnualLeave"] as const) {
      ipcMain.handle(`pofis:remembered:${name}`, async (event, input) => {
        const main = applicationContents();
        const miniWindow = !stopped && name === "recover" ? getMiniWindow?.() : undefined;
        const mini = miniWindow && !miniWindow.isDestroyed() ? miniWindow.webContents : undefined;
        const sender = event.sender === main ? main : event.sender === mini ? mini : undefined;
        if (!sender || sender.isDestroyed() || event.senderFrame !== sender.mainFrame ||
            !URL.canParse(event.senderFrame.url) || new URL(event.senderFrame.url).origin !== origin)
          return { ok: false, error: { code: "INTERNAL_ERROR", status: 0, details: {} } };
        try {
          if (name === "connect") {
            if (!input || typeof input !== "object" || typeof input.remember !== "boolean") throw new Error();
            const value = await remembered.connect({ username: input.username, password: input.password }, input.remember);
            annualLeaveAutoConnectBlocked = null;
            return { ok: true, value };
          }
          if (name === "disconnect") {
            annualLeaveAutoConnectBlocked = null;
            await remembered.disconnect();
            return { ok: true, value: undefined };
          }
          if (name === "connectAnnualLeave") {
            if (input !== undefined && input !== "auto" && !isAnnualLeaveSourceId(input)) {
              throw new Error();
            }
            const value = await remembered.connectAnnualLeave(input);
            if (value.connected) annualLeaveAutoConnectBlocked = null;
            return { ok: true, value };
          }
          if (typeof input !== "boolean") throw new Error();
          return { ok: true, value: await remembered.recoverWithSession(input) };
        } catch (error) {
          return { ok: false, error: error instanceof ApiError
            ? { code: error.code, status: error.status, details: readDiagnosticDetails(error.details) }
            : { code: "INTERNAL_ERROR", status: 0, details: {} } };
        }
      });
    }
  }
  const runtime = createNotificationRuntime({
    now,
    store: createNotificationStore(join(app.getPath("userData"), "notifications")),
    nativeSupported: Notification.isSupported(),
    readNativePermission: nativeSettings?.read,
    secureStorageAvailable: () => {
      if (cachedSecureStorageAvailable) return true;
      cachedSecureStorageAvailable = secureStorageAvailable(safeStorage);
      return cachedSecureStorageAvailable;
    },
    seal: async value => (await safeStorage.encryptStringAsync(JSON.stringify(value))).toString("base64"),
    unseal: async value => {
      const { result } = await safeStorage.decryptStringAsync(Buffer.from(value, "base64"));
      const decoded = JSON.parse(result);
      return { ...readTelegramInput(decoded), label: typeof decoded.label === "string" ? decoded.label.slice(0, 100) : ui.telegramErrors.botLabel };
    },
    async readSession(signal) {
      const data = await request("/api/session", signal);
      if (typeof data?.connected !== "boolean") throw new Error(ui.notificationErrors.sessionUnreadable);
      return data.connected === true ? {
        ...data.notificationSession,
        ...(data.workPlanSession !== undefined ? { workPlanSession: data.workPlanSession } : {}),
      } : null;
    },
    readReport: (from, to, signal) => request(`/api/report?${new URLSearchParams({ person: REPORT_ACCESS.person, from, to })}`, signal),
    readMeal: async (date, signal, city = DEFAULT_MEAL_CITY) => {
      const data = await request(`/api/meals?${new URLSearchParams({ date, city })}`, signal);
      const parsed = readMealApiResponse(data, date, city);
      const summary = formatMealSummary(parsed.menu);
      const brief = formatMealNotification(parsed.menu);
      const detail = formatMealText(parsed.menu);
      return summary && brief && detail ? { summary, brief, detail } : null;
    },
    readAnnualLeave: async (signal): Promise<AnnualLeaveSnapshotResult> => {
      const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(35_000)]);
      let response: Response;
      try {
        response = await session.fetch(`${fetchOrigin}/api/annual-leave`, {
          credentials: "include", cache: "no-store", redirect: "error",
          method: "GET",
          ...customProtocolOption,
          signal: requestSignal,
        });
      } catch {
        return { kind: "unavailable" };
      }
      let data: unknown = null;
      try { data = await response.json(); } catch { /* Non-JSON error body handled below. */ }
      const code =
        data && typeof data === "object" && !Array.isArray(data) && typeof (data as { code?: unknown }).code === "string"
          ? (data as { code: string }).code
          : undefined;
      if (isSessionExpired({ status: response.status, code })) {
        throw Object.assign(new Error(ui.internalErrors.sessionExpired), { code: "SESSION_EXPIRED" });
      }
      if (!response.ok) {
        return code === "LEAVE_MAINTENANCE" ? { kind: "maintenance" } : { kind: "unavailable" };
      }
      let parsed;
      try {
        parsed = readAnnualLeaveApiResponse(data);
      } catch {
        return { kind: "unavailable" };
      }
      if (parsed.connected) {
        annualLeaveAutoConnectBlocked = null;
        return { kind: "ok", data: parsed.data };
      }
      return connectRememberedAnnualLeave(requestSignal);
    },
    heartbeat: async signal => { await request("/api/session/heartbeat", signal, "POST"); },
    onExpired: () => {
      emit("pofis:notifications:expired", null);
      if (remembered) void remembered.recover().catch(() => {}); // The coordinator retries transient failures.
    },
    onUnavailable: () => {
      if (remembered) void remembered.recover(true).catch(() => {}); // The coordinator retries transient failures.
    },
    verifyTelegram: (input, signal) => telegram.verify(input, signal),
    sendTelegram: (credentials: TelegramCredentials, title, body, signal) => telegram.send(credentials, title, body, signal),
    pollTelegram: (credentials: TelegramCredentials, offset, signal) => telegram.poll(credentials, offset, signal),
    sendNative: (title, body) => new Promise<void>((resolve, reject) => {
      const notification = new Notification({ title, body,
        ...(process.platform === "darwin" ? {} : { icon: join(app.getAppPath(), "public", "pofi", "pofi-mark-256.png") }),
      });
      shown.add(notification);
      const timer = setTimeout(() => reject(new DeliveryError(ui.notificationErrors.nativeUnconfirmed, null, true)), 5000);
      notification.once("show", () => { clearTimeout(timer); resolve(); });
      notification.once("failed", () => {
        clearTimeout(timer); shown.delete(notification);
        reject(new DeliveryError(ui.notificationErrors.nativeFailed));
      });
      notification.once("close", () => shown.delete(notification));
      notification.once("click", showWindow);
      notification.show();
    }),
    onChange: status => emit("pofis:notifications:status", status),
    onReport: report => emit("pofis:notifications:report", report),
    onGoal,
    onProgress,
  });
  const operations = {
    get: () => runtime.status(),
    refreshNativePermission: async () => { await runtime.refreshNativePermission(); },
    openNotificationSettings: async () => {
      if (!nativeSettings || !runtime.status().active) throw new Error(ui.notificationErrors.forbidden);
      try { await nativeSettings.open(); }
      catch { throw new Error(ui.notificationErrors.nativeSettingsFailed); }
    },
    sync: (input: unknown) => {
      if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error(ui.notificationErrors.plansUnreadable);
      const { plans, session } = input as { plans?: unknown; session?: unknown };
      if (typeof plans !== "string" || (session !== null && typeof session !== "string"))
        throw new Error(ui.notificationErrors.plansUnreadable);
      return runtime.sync(plans, session);
    },
    pause: () => runtime.pause(),
    refresh: (input: unknown) => {
      const rawFetchedAt =
        input && typeof input === "object" && !Array.isArray(input) && "fetchedAt" in input
          ? (input as { fetchedAt?: unknown }).fetchedAt
          : undefined;
      const minFetchedAt =
        typeof rawFetchedAt === "string" && rawFetchedAt.length <= 64 && Number.isFinite(Date.parse(rawFetchedAt))
          ? rawFetchedAt
          : undefined;
      return runtime.refresh(minFetchedAt ? { minFetchedAt } : undefined);
    },
    save: (preferences: NotificationPreferences) => runtime.save(preferences),
    connectTelegram: (input: unknown) => runtime.connectTelegram(input), disconnectTelegram: () => runtime.disconnectTelegram(),
    test: (channel: NotificationChannel) => runtime.test(channel),
    telegramChats: (token: string) => {
      if (!runtime.status().active) throw new Error(ui.notificationErrors.signInRequired);
      return telegram.chats(token);
    },
  };
  for (const [name, operation] of Object.entries(operations)) {
    ipcMain.handle(`pofis:notifications:${name}`, async (event, input) => {
      const contents = applicationContents();
      const mini = !stopped && name === "refresh" ? getMiniWindow?.() : undefined;
      const miniContents = mini && !mini.isDestroyed() ? mini.webContents : undefined;
      const sender = event.sender === contents ? contents : event.sender === miniContents ? miniContents : undefined;
      if (!sender || sender.isDestroyed() || event.senderFrame !== sender.mainFrame ||
          typeof event.senderFrame?.url !== "string" || !URL.canParse(event.senderFrame.url) ||
          new URL(event.senderFrame.url).origin !== origin) return { ok: false, error: ui.notificationErrors.forbidden };
      try { return { ok: true, value: await (operation as (input: unknown) => unknown)(input) }; }
      catch (error) {
        // Only our public errors reach the renderer; native filesystem/network errors can carry sensitive paths or URLs.
        const message = error instanceof Error && !/(?:ENOENT|EACCES|EPERM|[\\/].*\.json|https?:)/.test(error.message)
          ? error.message : ui.notificationErrors.operationFailed;
        return { ok: false, error: message };
      }
    });
  }
  let suspended = false;
  const interval = setInterval(() => {
    if (!suspended) void runtime.tick().catch(() => console.warn(ui.diagnostics.notificationTickFailed));
  }, NOTIFICATION_POLICY.tickMs);
  const suspend = () => { suspended = true; };
  const resume = () => {
    suspended = false;
    void runtime.resume().catch(() => console.warn(ui.diagnostics.resumeRefreshFailed));
  };
  powerMonitor.on("suspend", suspend);
  powerMonitor.on("resume", resume);
  return {
    pause: runtime.pause,
    refresh: runtime.refresh,
    stop() {
      if (stopped) return;
      stopped = true;
      annualLeaveAutoConnectBlocked = null;
      annualLeaveAutoConnectInFlight = null;
      remembered?.stop();
      clearInterval(interval); runtime.pause();
      powerMonitor.removeListener("suspend", suspend); powerMonitor.removeListener("resume", resume);
      for (const notification of shown) notification.close();
      shown.clear();
    },
  };
}
