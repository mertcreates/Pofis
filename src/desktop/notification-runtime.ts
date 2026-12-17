import { ui } from "../lib/ui-text.js";
import { dateKey, weekStart, addDays } from "@/domain/rules/calendar";
import {
  channelMealNotification,
  channelMesaiNotifications,
  channelMorningBriefingNotification,
  defaultNotificationPreferences,
  mealNotificationWindow,
  morningBriefingTomorrowNote,
  NOTIFICATION_POLICY,
  readNotificationPreferences,
  type NotificationChannel,
  type NotificationGoal,
} from "@/domain/rules/notifications";
import { readStoredPlans } from "@/lib/plan-storage.js";
import { readReportResponse } from "@/data/report-response";
import type { WorkPlans } from "@/domain/rules/work-plan";
import { createNotificationReportEvaluator, type DesktopProgressSnapshot } from "./notification-report";
import type { NotificationStore, NotificationAccount } from "./notification-store";
import type { NativePermission, NotificationSession, NotificationReport, NotificationStatus } from "./notification-contract";
import { DeliveryError, type TelegramCredentials, type TelegramPollResult } from "./telegram";
import {
  formatTelegramHelpReply,
  formatTelegramLeaveReply,
  formatTelegramMealReply,
  formatTelegramStatusReply,
  formatTelegramWeekReply,
  parseTelegramCommand,
  type AnnualLeaveSnapshotResult,
} from "./telegram-commands";
import { SESSION_POLICY } from "@/domain/rules/session-policy";
import { DEFAULT_MEAL_CITY, type MealCityId } from "@/lib/meals/cities";

type MealSnapshot = { summary: string; brief?: string; detail: string } | null;

const TELEGRAM_COMMAND_MAX_AGE_MS = 5 * 60_000;
const TELEGRAM_CONFLICT_BACKOFF_MS = 5 * 60_000;
const EMPTY_MEAL_CACHE_MS = 15 * 60_000;

type Dependencies = {
  store: NotificationStore;
  now?: () => number;
  readSession(signal: AbortSignal): Promise<NotificationSession | null>;
  readReport(from: string, to: string, signal: AbortSignal): Promise<unknown>;
  readMeal?(date: string, signal: AbortSignal, city?: MealCityId): Promise<MealSnapshot>;
  readAnnualLeave?(signal: AbortSignal): Promise<AnnualLeaveSnapshotResult>;
  heartbeat?(signal: AbortSignal): Promise<void>;
  onExpired?(): void;
  onUnavailable?(): void;
  nativeSupported: boolean;
  readNativePermission?(): Promise<NativePermission>;
  secureStorageAvailable(): boolean;
  seal(value: TelegramCredentials): string | Promise<string>;
  unseal(value: string): TelegramCredentials | Promise<TelegramCredentials>;
  verifyTelegram(input: unknown, signal: AbortSignal): Promise<TelegramCredentials>;
  sendNative(title: string, body: string): Promise<void>;
  sendTelegram(credentials: TelegramCredentials, title: string, body: string, signal: AbortSignal): Promise<void>;
  pollTelegram?(credentials: TelegramCredentials, offset: number | undefined, signal: AbortSignal): Promise<TelegramPollResult>;
  onChange(status: NotificationStatus): void;
  onReport(report: NotificationReport): void;
  onGoal?(goal: NotificationGoal | null): void;
  onProgress?(snapshot: DesktopProgressSnapshot | null): void;
};

class NotificationAccountChanged extends Error {}

function readNotificationSession(value: unknown): NotificationSession {
  const session = value as NotificationSession | null;
  if (!session || !/^[a-f0-9]{64}$/.test(session.accountId) || !Number.isSafeInteger(session.expiresAt) ||
      (session.workPlanSession !== undefined && !/^[a-f0-9]{64}$/.test(session.workPlanSession)))
    throw new Error(ui.notificationErrors.invalidSession);
  return { accountId: session.accountId, expiresAt: session.expiresAt,
    ...(session.workPlanSession ? { workPlanSession: session.workPlanSession } : {}) };
}

export function createNotificationRuntime(deps: Dependencies) {
  const now = deps.now ?? Date.now;
  let session: NotificationSession | null = null;
  let account: NotificationAccount | null = null;
  let plans: WorkPlans | null = null;
  let report: NotificationReport | null = null;
  let credentials: TelegramCredentials | null = null;
  let eligibleSince = now();
  let generation = 0;
  let controller = new AbortController();
  let lastRefreshAt: number | null = null;
  let lastAttemptAt = 0;
  let lastHeartbeatAt = 0;
  let refreshError = "";
  let recordError = "";
  let deliveryErrors: NotificationStatus["deliveryErrors"] = {};
  let refreshing: Promise<void> | null = null;
  let ticking = false;
  let mutations: Promise<unknown> = Promise.resolve();
  let pendingSync: { plans: string; session: string | null } | null = null;
  let lastSyncAttempt = 0;
  let syncVersion = 0;
  let syncing = 0;
  let pendingRefreshDuringSync: { force: boolean; minFetchedAt?: string } | null = null;
  let telegramVersion = 0;
  let cachedMeal: { date: string; city: MealCityId; meal: MealSnapshot; fetchedAt: number; failed: boolean } | null = null;
  let mealInFlight: { date: string; city: MealCityId; promise: Promise<{ meal: MealSnapshot; unavailable: boolean }> } | null = null;
  let mealGeneration = 0;
  const reportEvaluator = createNotificationReportEvaluator();
  let telegramPollOffset: number | null = null;
  let activePoll: symbol | null = null;
  let nextTelegramPollAt = 0;
  let telegramPollError = false;
  let telegramPollFailures = 0;

  function activeWeekReport(): NotificationReport | null {
    if (!report) return null;
    const today = dateKey(now());
    return report.from === weekStart(today) && report.to >= today ? report : null;
  }

  let nativePermission: NativePermission | undefined = deps.readNativePermission ? "unknown" : undefined;
  let permissionCheck: Promise<NativePermission> | undefined;
  async function refreshNativePermission() {
    if (!deps.readNativePermission) return;
    // Settings focus and a scheduled reminder can ask for the same system state.
    permissionCheck ??= deps.readNativePermission().catch(() => "unknown" as const)
      .finally(() => { permissionCheck = undefined; });
    const next = await permissionCheck;
    if (nativePermission !== next) {
      nativePermission = next;
      deps.onChange(status());
    }
    return next;
  }
  function status(): NotificationStatus {
    return { active: session !== null, preferences: account?.preferences ?? defaultNotificationPreferences(),
      telegram: { connected: !!credentials, label: credentials?.label ?? "" }, nativeSupported: deps.nativeSupported, nativePermission,
      secureStorageAvailable: deps.secureStorageAvailable(), lastRefreshAt, refreshError, recordError, deliveryErrors: { ...deliveryErrors } };
  }
  const publishGoal = (goal = reportEvaluator.goal(activeWeekReport(), plans, now())) => deps.onGoal?.(goal);
  const publishProgress = (snapshot = reportEvaluator.progress(activeWeekReport(), plans, now())) => deps.onProgress?.(snapshot);
  const publish = (at = now()) => {
    deps.onChange(status());
    const evaluated = reportEvaluator.evaluate(activeWeekReport(), plans, at);
    deps.onGoal?.(evaluated.goal);
    deps.onProgress?.(evaluated.progress);
  };
  function expire() { pause(); deps.onExpired?.(); }
  function pause() {
    pendingSync = null;
    telegramVersion++;
    generation++;
    controller.abort();
    controller = new AbortController();
    session = null; account = null; plans = null; report = null; credentials = null;
    refreshing = null; pendingRefreshDuringSync = null; lastRefreshAt = null; lastAttemptAt = 0; lastHeartbeatAt = 0; refreshError = ""; recordError = ""; deliveryErrors = {};
    cachedMeal = null; mealInFlight = null; telegramPollOffset = null; activePoll = null; nextTelegramPollAt = 0; telegramPollError = false;
    telegramPollFailures = 0;
    eligibleSince = now();
    publish();
  }
  function requireAccount() {
    if (session && session.expiresAt <= now()) expire();
    if (!session || !account) throw new Error(ui.notificationErrors.loginRequired);
    return { session, account, generation, preferencesRevision: account.preferencesRevision ?? 0 };
  }
  async function loadTodayMeal(today: string, city: MealCityId): Promise<{ meal: MealSnapshot; unavailable: boolean }> {
    if (!deps.readMeal) return { meal: null, unavailable: true };
    const currentTime = now();
    if (cachedMeal && cachedMeal.date === today && cachedMeal.city === city) {
      const ttl = cachedMeal.failed ? 60_000 : cachedMeal.meal ? 60 * 60_000 : EMPTY_MEAL_CACHE_MS;
      if (currentTime - cachedMeal.fetchedAt < ttl) {
        return { meal: cachedMeal.meal, unavailable: cachedMeal.failed };
      }
    }
    if (mealInFlight && mealInFlight.date === today && mealInFlight.city === city) return mealInFlight.promise;
    const startGeneration = generation;
    const startMealGeneration = mealGeneration;
    const run = deps.readMeal(today, controller.signal, city)
      .then((meal) => {
        if (startGeneration === generation && startMealGeneration === mealGeneration) {
          cachedMeal = { date: today, city, meal, fetchedAt: now(), failed: false };
        }
        return { meal, unavailable: false };
      })
      .catch((error) => {
        if (startGeneration === generation && startMealGeneration === mealGeneration) {
          const code = (error as { code?: string } | null)?.code;
          if (code === "SESSION_EXPIRED") {
            expire();
          } else {
            if (code === "CONNECTION_FAILED") deps.onUnavailable?.();
            cachedMeal = { date: today, city, meal: null, fetchedAt: now(), failed: true };
          }
        }
        return { meal: null, unavailable: true };
      })
      .finally(() => {
        if (mealInFlight?.promise === run) mealInFlight = null;
      });
    mealInFlight = { date: today, city, promise: run };
    return run;
  }
  async function pollCommands(current: ReturnType<typeof requireAccount>, activeCredentials: TelegramCredentials) {
    if (!deps.pollTelegram || activePoll !== null || now() < nextTelegramPollAt) return;
    const pollStillValid = () =>
      current.generation === generation &&
      session !== null &&
      Boolean(account?.preferences.telegramCommands) &&
      credentials === activeCredentials &&
      (account?.preferencesRevision ?? 0) === current.preferencesRevision;
    if (!pollStillValid()) return;
    const pollToken = Symbol("telegram-poll");
    activePoll = pollToken;
    const isInitialSync = telegramPollOffset === null;
    try {
      const requestedOffset = isInitialSync
        ? -1
        : telegramPollOffset !== null && telegramPollOffset > 0 ? telegramPollOffset : undefined;
      const result = await deps.pollTelegram(activeCredentials, requestedOffset, controller.signal);
      if (activePoll !== pollToken || !pollStillValid()) return;
      telegramPollFailures = 0;
      if (telegramPollError) {
        telegramPollError = false;
        delete deliveryErrors.telegram;
        publish();
      }
      if (result.nextOffset !== null) {
        telegramPollOffset = result.nextOffset;
      } else if (isInitialSync) {
        telegramPollOffset = 0;
      }
      if (isInitialSync) return;

      for (const message of result.messages) {
        if (activePoll !== pollToken || !pollStillValid()) return;
        if (message.chatType !== "private" || message.chatId !== activeCredentials.chatId) continue;
        if (message.date > 0 && now() - message.date * 1000 > TELEGRAM_COMMAND_MAX_AGE_MS) continue;
        const command = parseTelegramCommand(message.text);
        if (!command) continue;

        let reply;
        if (command === "help") {
          reply = formatTelegramHelpReply();
        } else if (command === "meal") {
          const loaded = await loadTodayMeal(dateKey(now()), account?.preferences.mealCity ?? DEFAULT_MEAL_CITY);
          if (activePoll !== pollToken || !pollStillValid()) return;
          reply = formatTelegramMealReply(loaded.meal, loaded.unavailable);
        } else if (command === "leave") {
          let loaded: AnnualLeaveSnapshotResult;
          if (!deps.readAnnualLeave) {
            loaded = { kind: "unavailable" };
          } else {
            try {
              loaded = await deps.readAnnualLeave(controller.signal);
            } catch (error) {
              if (current.generation === generation && (error as { code?: string } | null)?.code === "SESSION_EXPIRED") {
                expire();
                return;
              }
              loaded = { kind: "unavailable" };
            }
          }
          if (activePoll !== pollToken || !pollStillValid()) return;
          reply = formatTelegramLeaveReply(loaded, now());
        } else {
          if (!activeWeekReport() && !syncing) await refresh();
          if (activePoll !== pollToken || !pollStillValid()) return;
          const currentReport = activeWeekReport();
          reply = command === "status"
            ? formatTelegramStatusReply(currentReport, plans, now())
            : formatTelegramWeekReply(currentReport, plans, now());
        }
        await deps.sendTelegram(activeCredentials, reply.title, reply.body, controller.signal);
      }
    } catch (error) {
      if (current.generation !== generation || credentials !== activeCredentials) return;
      const failure = error instanceof DeliveryError ? error : null;
      if (failure && (failure.code === 409 || failure.code === 401)) {
        deliveryErrors.telegram = failure.message;
        telegramPollError = true;
        telegramPollFailures = 0;
        nextTelegramPollAt = now() + TELEGRAM_CONFLICT_BACKOFF_MS;
        publish();
        return;
      }
      telegramPollFailures = Math.min(telegramPollFailures + 1, 5);
      const defaultBackoff = Math.min(30_000 * 2 ** (telegramPollFailures - 1), 5 * 60_000);
      const backoff = failure?.retryAfterMs !== null && failure?.retryAfterMs !== undefined &&
          Number.isSafeInteger(failure.retryAfterMs) && failure.retryAfterMs >= 0
        ? failure.retryAfterMs
        : defaultBackoff;
      nextTelegramPollAt = now() + backoff;
    } finally {
      if (activePoll === pollToken) activePoll = null;
    }
  }
  function persist(update: (value: NotificationAccount) => NotificationAccount, current = requireAccount()) {
    const task = mutations.then(async () => {
      if (current.generation !== generation || !account) throw new NotificationAccountChanged(ui.notificationErrors.accountChanged);
      const next = update(account);
      await deps.store.save(current.session.accountId, next);
      if (current.generation !== generation) throw new NotificationAccountChanged(ui.notificationErrors.accountChanged);
      account = next;
      recordError = "";
    });
    mutations = task.catch(() => {});
    return task;
  }
  function persistDeliveryResult(current: ReturnType<typeof requireAccount>, key: string, result: NotificationAccount["deliveries"][string]) {
    const task = mutations.then(async () => {
      const active = current.generation === generation && account !== null;
      const sameAccount = session?.accountId === current.session.accountId && account !== null;
      const latest = sameAccount ? account! : await deps.store.load(current.session.accountId);
      const samePreferences = (latest.preferencesRevision ?? 0) === current.preferencesRevision;
      if (!samePreferences && !active) return;
      const next = samePreferences ? { ...latest, deliveries: { ...latest.deliveries, [key]: result } } : latest;
      await deps.store.save(current.session.accountId, next);
      if (samePreferences && session?.accountId === current.session.accountId && account &&
          (account.preferencesRevision ?? 0) === current.preferencesRevision) {
        account = { ...account, deliveries: { ...account.deliveries, [key]: result } };
      }
      if (active && current.generation === generation) recordError = "";
    });
    mutations = task.catch(() => {});
    return task;
  }
  async function sync(rawPlans: string, expectedSession: string | null = null) {
    if (typeof rawPlans !== "string" || rawPlans.length > 4 * 1024 * 1024 ||
        (expectedSession !== null && !/^[a-f0-9]{64}$/.test(expectedSession)))
      throw new Error(ui.notificationErrors.plansUnreadable);
    const nextPlans = readStoredPlans(rawPlans);
    const attempt = ++syncVersion;
    syncing = attempt;
    // An old session's delayed sync must not clear the current session's plan.
    if (!session || session.workPlanSession === (expectedSession ?? undefined)) {
      plans = null;
      publishGoal(null);
      publishProgress(null);
    }
    // A report from the old session must not cancel or replace this sync.
    if (refreshing !== null) pendingRefreshDuringSync = { force: true };
    refreshing = null;
    pendingSync = null;
    const version = generation;
    lastSyncAttempt = now();
    let refreshAfterSync = false;
    let syncSucceeded = false;
    try {
      let next;
      try { next = await deps.readSession(controller.signal); }
      catch (error) {
        if (version !== generation || attempt !== syncVersion) return status();
        if ((error as { code?: string }).code === "SESSION_EXPIRED") { expire(); return status(); }
        if (session && session.workPlanSession !== (expectedSession ?? undefined)) pause();
        pendingSync = { plans: rawPlans, session: expectedSession };
        throw error;
      }
      if (version !== generation || attempt !== syncVersion) return status();
      pendingSync = null;
      if (!next) { if (session) expire(); else pause(); return status(); }
      const verified = readNotificationSession(next);
      if (verified.expiresAt <= now()) { expire(); return status(); }
      if ((verified.workPlanSession ?? null) !== expectedSession) {
        if (session && session.workPlanSession !== verified.workPlanSession) pause();
        throw new NotificationAccountChanged(ui.notificationErrors.accountChanged);
      }
      const sessionChanged =
        session?.accountId !== verified.accountId ||
        session?.expiresAt !== verified.expiresAt ||
        session?.workPlanSession !== verified.workPlanSession;
      if (sessionChanged) {
        pause();
        const loadingGeneration = generation;
        const loaded = await deps.store.load(verified.accountId);
        if (loadingGeneration !== generation || attempt !== syncVersion) return status();
        let loadedCredentials: TelegramCredentials | null = null;
        let telegramLoadError: string | null = null;
        if (loaded.telegram) {
          try { loadedCredentials = await deps.unseal(loaded.telegram); }
          catch { telegramLoadError = ui.notificationErrors.telegramUnreadable; }
          if (loadingGeneration !== generation || attempt !== syncVersion) return status();
        }
        account = loaded;
        session = verified;
        credentials = loadedCredentials;
        if (telegramLoadError) deliveryErrors.telegram = telegramLoadError;
      }
      plans = nextPlans;
      publish();
      if (sessionChanged || !activeWeekReport() || Boolean(refreshError)) {
        refreshAfterSync = true;
      }
      syncSucceeded = true;
      return status();
    } finally {
      if (syncing === attempt) {
        syncing = 0;
        const deferred = pendingRefreshDuringSync;
        pendingRefreshDuringSync = null;
        if (syncSucceeded && session) {
          if (refreshAfterSync || deferred?.force) void refresh();
          else if (deferred?.minFetchedAt) void refresh({ minFetchedAt: deferred.minFetchedAt });
        }
      }
    }
  }
  async function refresh(options?: { minFetchedAt?: string }) {
    if (syncing) {
      if (options?.minFetchedAt) {
        const nextMs = Date.parse(options.minFetchedAt);
        if (Number.isFinite(nextMs) && !pendingRefreshDuringSync?.force) {
          const prevMs = pendingRefreshDuringSync?.minFetchedAt
            ? Date.parse(pendingRefreshDuringSync.minFetchedAt)
            : Number.NaN;
          if (!Number.isFinite(prevMs) || nextMs > prevMs) {
            pendingRefreshDuringSync = { force: false, minFetchedAt: options.minFetchedAt };
          }
        }
      } else {
        pendingRefreshDuringSync = { force: true };
      }
      return;
    }
    if (!session) return;
    if (session.expiresAt <= now()) { expire(); return; }
    if (refreshing) return refreshing;
    if (options?.minFetchedAt && !refreshError) {
      const minMs = Date.parse(options.minFetchedAt);
      const existing = activeWeekReport();
      const existingMs = existing ? Date.parse(existing.fetchedAt) : Number.NaN;
      if (Number.isFinite(minMs) && Number.isFinite(existingMs) && existingMs >= minMs) {
        return;
      }
    }
    const current = requireAccount();
    const version = syncVersion;
    const from = weekStart(dateKey(now()));
    lastAttemptAt = now();
    const run = (async () => {
      try {
        const raw = await deps.readReport(from, addDays(from, 6), controller.signal);
        if (current.generation !== generation || version !== syncVersion) return;
        if (current.session.expiresAt <= now()) { expire(); return; }
        const parsed = readReportResponse(raw, from, addDays(from, 6)) as NotificationReport;
        const identity = readNotificationSession(parsed.notificationSession);
        if (identity.accountId !== current.session.accountId || identity.expiresAt !== current.session.expiresAt ||
            identity.workPlanSession !== current.session.workPlanSession) { pause(); return; }
        report = parsed; lastRefreshAt = now(); refreshError = "";
        deps.onReport(parsed);
      } catch (error) {
        if (current.generation !== generation || version !== syncVersion) return;
        if ((error as { code?: string }).code === "SESSION_EXPIRED") { expire(); return; }
        if ((error as { code?: string }).code === "CONNECTION_FAILED") deps.onUnavailable?.();
        refreshError = ui.notificationErrors.refreshFailed;
      }
      publish();
    })();
    refreshing = run;
    try { await run; } finally { if (refreshing === run) refreshing = null; }
  }
  async function tick() {
    if (!ticking && pendingSync !== null && now() - lastSyncAttempt >= 30_000) {
      const retry = pendingSync;
      pendingSync = null;
      void sync(retry.plans, retry.session).catch(() => {}); // sync retains transient failures for the next timed attempt.
    }
    if (syncing || ticking || !session) return;
    if (session.expiresAt <= now()) { expire(); return; }
    ticking = true;
    const tickGeneration = generation;
    const recordErrorAtStart = recordError;
    try {
      if (deps.heartbeat && now() - lastHeartbeatAt >= SESSION_POLICY.heartbeatMs) {
        lastHeartbeatAt = now();
        const version = generation;
        const attempt = syncVersion;
        void deps.heartbeat(controller.signal).catch(error => {
          if (version !== generation || attempt !== syncVersion) return;
          if ((error as { code?: string }).code === "SESSION_EXPIRED") { expire(); return; }
          if ((error as { code?: string }).code === "CONNECTION_FAILED") deps.onUnavailable?.();
          // Temporary transport failures retain the last successful report and fixed TTL.
        });
      }
      const currentNow = now();
      const today = dateKey(currentNow);
      const currentWeek = weekStart(today);
      const reportStaleWeek = Boolean(report && (report.from !== currentWeek || report.to < today));
      if (reportStaleWeek || currentNow - lastAttemptAt >= NOTIFICATION_POLICY.refreshMs) void refresh();
      if (!session || !account) return;
      const current = requireAccount();
      const evaluated = reportEvaluator.evaluate(activeWeekReport(), plans, currentNow);
      const goal = evaluated.goal;
      publishGoal(goal);
      publishProgress(evaluated.progress);

      let dailyMeal: MealSnapshot = null;
      if (deps.readMeal) {
        const mealWindow = mealNotificationWindow(today, account.preferences.mealTime);
        const dailyMealDue = Boolean(
          mealWindow && mealWindow.dueAt >= eligibleSince && now() >= mealWindow.dueAt && now() < mealWindow.expiresAt &&
          (["native", "telegram"] as const).some(channel => {
            if (channel === "native" ? !deps.nativeSupported : !credentials) return false;
            if (!account!.preferences.dailyMeal[channel]) return false;
            const prev = account!.deliveries[`${today}:daily-meal:${channel}`];
            return !prev || (prev.state === "failed" && prev.attempts < NOTIFICATION_POLICY.maxAttempts && prev.retryAt <= now());
          }),
        );
        const morningBriefingDue = (["native", "telegram"] as const).some(channel => {
          if (channel === "native" ? !deps.nativeSupported : !credentials) return false;
          if (!channelMorningBriefingNotification(goal, null, account!.preferences, channel, today, now(), eligibleSince)) return false;
          const prev = account!.deliveries[`${today}:morning-briefing:${channel}`];
          return !prev || (prev.state === "failed" && prev.attempts < NOTIFICATION_POLICY.maxAttempts && prev.retryAt <= now());
        });
        if (dailyMealDue || morningBriefingDue) {
          dailyMeal = (await loadTodayMeal(today, account.preferences.mealCity)).meal;
        }
      }
      if (current.generation !== generation || !account || !session || session.expiresAt <= now()) return;
      for (const channel of ["native", "telegram"] as const) {
        if (channel === "native" ? !deps.nativeSupported : !credentials) continue;
        const currentToday = dateKey(now());
        const mealForToday = currentToday === today ? dailyMeal : null;
        const mealSummaryForToday = mealForToday?.summary ?? null;
        const dailyMealText = channel === "native"
          ? (mealForToday?.brief ?? mealForToday?.summary ?? null)
          : (mealForToday?.detail ?? mealForToday?.summary ?? null);
        const tomorrowNote = morningBriefingTomorrowNote(currentToday, plans);
        const briefingEvent = channelMorningBriefingNotification(
          goal,
          mealSummaryForToday,
          account.preferences,
          channel,
          currentToday,
          now(),
          eligibleSince,
          tomorrowNote,
        );
        const mesaiEvents = channelMesaiNotifications(goal, account.preferences, channel, currentToday, now(), eligibleSince);
        const mealEvent = dailyMealText
          ? channelMealNotification(currentToday, dailyMealText, account.preferences, channel, now(), eligibleSince)
          : null;
        const candidates = [
          ...(briefingEvent ? [briefingEvent] : []),
          ...mesaiEvents,
          ...(mealEvent ? [mealEvent] : []),
        ];
        for (const event of candidates) {
          if (current.generation !== generation || !account || !session || session.expiresAt <= now() ||
              (account.preferencesRevision ?? 0) !== current.preferencesRevision) return;
          if (!account.preferences[event.kind][channel]) continue;
          const key = `${event.key}:${channel}`;
          const previous = account.deliveries[key];
          if (previous && (previous.state !== "failed" || previous.attempts >= NOTIFICATION_POLICY.maxAttempts || previous.retryAt > now())) continue;
          if (channel === "native" && deps.readNativePermission) {
            const permission = await refreshNativePermission();
            if (current.generation !== generation || !session || session.expiresAt <= now() ||
                (account.preferencesRevision ?? 0) !== current.preferencesRevision) return;
            if (permission !== "authorized") break;
          }
          const attempts = (previous?.attempts ?? 0) + 1;
          await persist(value => {
            if ((value.preferencesRevision ?? 0) !== current.preferencesRevision) return value;
            const deliveries = Object.fromEntries(Object.entries(value.deliveries).filter(([entryKey]) => entryKey.slice(0, 10) >= dateKey(now() - 7 * 86400_000)));
            return { ...value, deliveries: { ...deliveries, [key]: { state: "pending", attempts, retryAt: 0 } } };
          }, current);
          if (current.generation !== generation || !session || session.expiresAt <= now() ||
              !account || (account.preferencesRevision ?? 0) !== current.preferencesRevision) return;
          const rollbackDelivery = () => persist(value => {
            if ((value.preferencesRevision ?? 0) !== current.preferencesRevision) return value;
            const deliveries = { ...value.deliveries };
            if (previous) deliveries[key] = previous;
            else delete deliveries[key];
            return { ...value, deliveries };
          }, current);
          if (now() >= event.expiresAt) {
            await rollbackDelivery();
            continue;
          }
          const latestToday = dateKey(now());
          const eventDate = event.key.slice(0, 10);
          let stillValid = false;
          if (latestToday === eventDate && account.preferences[event.kind][channel] &&
              !syncing && pendingSync === null && (channel !== "telegram" || !!credentials)) {
            if (event.kind === "dailyMeal") {
              stillValid = mealNotificationWindow(eventDate, account.preferences.mealTime)?.dueAt === event.dueAt;
            } else {
              const latestGoal = reportEvaluator.goal(activeWeekReport(), plans, now());
              if (event.kind === "morningBriefing") {
                const latestTomorrowNote = morningBriefingTomorrowNote(latestToday, plans);
                const latestBriefing = channelMorningBriefingNotification(
                  latestGoal,
                  mealSummaryForToday,
                  account.preferences,
                  channel,
                  latestToday,
                  now(),
                  eligibleSince,
                  latestTomorrowNote,
                );
                stillValid = Boolean(
                  latestBriefing &&
                  latestBriefing.key === event.key &&
                  latestBriefing.dueAt === event.dueAt &&
                  latestBriefing.title === event.title &&
                  latestBriefing.body === event.body,
                );
              } else {
                const latestEvent = channelMesaiNotifications(
                  latestGoal,
                  account.preferences,
                  channel,
                  latestToday,
                  now(),
                  eligibleSince,
                ).find(candidate => candidate.kind === event.kind && candidate.key === event.key);
                stillValid = Boolean(
                  latestEvent &&
                  latestEvent.dueAt === event.dueAt &&
                  latestEvent.title === event.title &&
                  latestEvent.body === event.body,
                );
              }
            }
          }
          if (!stillValid) {
            await rollbackDelivery();
            continue;
          }
          let result: NotificationAccount["deliveries"][string];
          try {
            if (channel === "native") await deps.sendNative(event.title, event.body);
            else await deps.sendTelegram(credentials!, event.title, event.body, controller.signal);
            result = { state: "accepted", attempts, retryAt: 0 };
            if (current.generation === generation && (account?.preferencesRevision ?? 0) === current.preferencesRevision) {
              if (channel === "telegram") telegramPollError = false;
              delete deliveryErrors[channel];
            }
          } catch (error) {
            const failure = error instanceof DeliveryError ? error : new DeliveryError(ui.notificationErrors.deliveryFailed, null, true);
            const retryAt = failure.retryAfterMs !== null && Number.isSafeInteger(failure.retryAfterMs) && failure.retryAfterMs >= 0
              ? Math.min(Number.MAX_SAFE_INTEGER, now() + failure.retryAfterMs) : Number.MAX_SAFE_INTEGER;
            result = { state: failure.uncertain ? "unknown" : "failed", attempts, retryAt, error: failure.message };
            if (current.generation === generation && (account?.preferencesRevision ?? 0) === current.preferencesRevision) {
              if (channel === "telegram") telegramPollError = false;
              deliveryErrors[channel] = failure.message;
            }
          }
          // Resolve account ownership and preference revision when the queued write runs.
          await persistDeliveryResult(current, key, result);
          publish();
        }
      }
      if (deps.pollTelegram && credentials && account?.preferences.telegramCommands && activePoll === null && now() >= nextTelegramPollAt) {
        void pollCommands(current, credentials);
      }
    } catch (error) {
      if (tickGeneration !== generation) {
        // A cancelled old account cannot set the current account's error state.
        if (!(error instanceof NotificationAccountChanged)) console.warn(ui.diagnostics.notificationTickFailed);
        return;
      }
      recordError = ui.notificationErrors.recordWriteFailed;
    } finally {
      ticking = false;
      if (tickGeneration === generation && recordError !== recordErrorAtStart) publish();
    }
  }
  const implementation = {
    status, sync, pause, refresh, tick, refreshNativePermission,
    async resume() {
      eligibleSince = now();
      lastHeartbeatAt = 0;
      telegramPollOffset = null;
      nextTelegramPollAt = 0;
      void refresh();
      await tick();
    },
    async save(input: unknown) {
      const current = requireAccount();
      const preferences = readNotificationPreferences(input);
      let deliveryChanged = false;
      let commandsChanged = false;
      let mealCityChanged = false;
      await persist(value => {
        deliveryChanged = value.preferences.leadMinutes !== preferences.leadMinutes ||
          value.preferences.mealTime !== preferences.mealTime ||
          (["approaching", "reached", "catchUpReached", "weeklyReached", "dailyMeal", "morningBriefing"] as const).some(kind =>
            value.preferences[kind].native !== preferences[kind].native || value.preferences[kind].telegram !== preferences[kind].telegram);
        commandsChanged = value.preferences.telegramCommands !== preferences.telegramCommands;
        mealCityChanged = value.preferences.mealCity !== preferences.mealCity;
        if (!deliveryChanged && !commandsChanged && !mealCityChanged) return value;
        const today = dateKey(now());
        return {
          ...value,
          preferences,
          preferencesRevision: (value.preferencesRevision ?? 0) + 1,
          deliveries: deliveryChanged
            ? Object.fromEntries(Object.entries(value.deliveries).filter(([key]) => key.slice(0, 10) !== today))
            : value.deliveries,
        };
      }, current);
      if (mealCityChanged) {
        mealGeneration += 1;
        cachedMeal = null;
        mealInFlight = null;
      }
      if (deliveryChanged) eligibleSince = now();
      if (!preferences.telegramCommands) {
        activePoll = null;
        telegramPollOffset = null;
        nextTelegramPollAt = 0;
        telegramPollFailures = 0;
        if (telegramPollError) {
          telegramPollError = false;
          delete deliveryErrors.telegram;
        }
      }
      publish(); return status();
    },
    async connectTelegram(input: unknown) {
      const current = requireAccount();
      const version = ++telegramVersion;
      if (!deps.secureStorageAvailable()) throw new Error(ui.notificationErrors.secureStorageUnavailable);
      const verified = await deps.verifyTelegram(input, controller.signal);
      if (current.generation !== generation || version !== telegramVersion) throw new Error(ui.notificationErrors.telegramChanged);
      const encrypted = await deps.seal(verified);
      if (current.generation !== generation || version !== telegramVersion) throw new Error(ui.notificationErrors.telegramChanged);
      await persist(value => {
        if (version !== telegramVersion) throw new Error(ui.notificationErrors.telegramChanged);
        return { ...value, telegram: encrypted };
      }, current);
      if (version !== telegramVersion) return status();
      credentials = verified;
      telegramPollOffset = null;
      nextTelegramPollAt = 0;
      telegramPollError = false;
      telegramPollFailures = 0;
      delete deliveryErrors.telegram;
      publish();
      return status();
    },
    async disconnectTelegram() {
      const current = requireAccount();
      telegramVersion++;
      await persist(value => { const next = { ...value }; delete next.telegram; return next; }, current);
      credentials = null; activePoll = null; telegramPollOffset = null; nextTelegramPollAt = 0; telegramPollError = false; telegramPollFailures = 0;
      delete deliveryErrors.telegram; publish(); return status();
    },
    async test(channel: NotificationChannel) {
      const current = requireAccount();
      if (channel !== "native" && channel !== "telegram") throw new Error(ui.notificationErrors.invalidChannel);
      if (channel === "native") {
        if (!deps.nativeSupported) throw new Error(ui.notificationErrors.nativeUnsupported);
        if (deps.readNativePermission) {
          const permission = await refreshNativePermission();
          if (requireAccount().generation !== current.generation) throw new NotificationAccountChanged(ui.notificationErrors.accountChanged);
          if (permission === "denied") throw new Error(ui.notificationErrors.nativeDenied);
          if (permission === "undetermined") throw new Error(ui.notificationErrors.nativeUndetermined);
          if (permission !== "authorized") throw new Error(ui.notificationErrors.nativePermissionUnknown);
        }
        await deps.sendNative(ui.notificationMessages.testTitle, ui.notificationMessages.nativeTestBody);
      } else {
        if (!credentials) throw new Error(ui.notificationErrors.telegramRequired);
        await deps.sendTelegram(credentials, ui.notificationMessages.testTitle, ui.notificationMessages.telegramTestBody, controller.signal);
      }
    },
  };
  return implementation;
}
