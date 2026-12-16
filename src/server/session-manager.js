import { SESSION_POLICY } from "../domain/rules/session-policy";
import { isAccountKey, loginUsername } from "../domain/rules/account-identity";
import { isAnnualLeaveSourceId } from "../domain/rules/annual-leave";
import { randomBytes } from "node:crypto";
import { CookieJar } from "tough-cookie";
import { PdksClient, PdksError, PDKS_ORIGIN, deriveAccountKey } from "./pdks.js";
import { AnnualLeaveError } from "./annual-leave/contract";
import {
  createAnnualLeaveProvider as defaultCreateAnnualLeaveProvider,
  resolveAndConnectAnnualLeave,
} from "./annual-leave/resolver";
import { createAnnualLeaveSourceStore } from "./annual-leave/source-store";
import { createSessionStorage, validSessionId } from "./session-storage.js";
import { ui } from "../lib/ui-text.js";
import { isSessionExpired } from "../lib/pdks-failure";

export const SESSION_COOKIE = SESSION_POLICY.cookie;
export const SESSION_SECONDS = SESSION_POLICY.ttlSeconds;
const KEEP_ALIVE_MS = SESSION_POLICY.keepAliveMs;
const LEASE_MS = SESSION_POLICY.leaseMs;

// Dependencies are explicit so authentication can be proved without a real PDKS session.
export function createSessionManager({
  createClient = () => new PdksClient(),
  createAnnualLeaveProvider = defaultCreateAnnualLeaveProvider,
  annualLeaveSourceStore = createAnnualLeaveSourceStore(null),
  storage = createSessionStorage(null),
  clock = Date.now,
  sessions = new Map(),
  scheduler = { timer: null },
} = {}) {
  const loading = new Map();
  const commits = new WeakMap();
  const annualLeaveLoginNames = new WeakMap();
  let nextDiskCleanup = clock() + SESSION_POLICY.diskCleanupMs;
  let maintenance;
  function saveSession(id, session) {
    const loginName = annualLeaveLoginNames.get(session);
    return storage.save(id, {
      expiresAt: session.expiresAt,
      jar: session.client.jar.serializeSync(),
      self: session.client.self,
      lastRequestAt: session.client.lastRequestAt,
      ...(typeof loginName === "string" && loginName ? { loginName } : {}),
    });
  }

  function attachStorage(id, session) {
    session.controller ||= new AbortController();
    session.client.signal = session.controller.signal;
    session.client.onStateChange = async () => {
      if (sessions.get(id) !== session) return;
      try {
        await saveSession(id, session);
      } catch (error) {
        console.error(
          ui.serverDiagnostics.pdksSessionPersistenceFailed,
          error.code || error.name,
        );
        throw error;
      }
    };
  }

  async function loadSession(id) {
    if (loading.has(id)) return loading.get(id).promise;
    const state = { cancelled: false, promise: null };
    state.promise = (async () => {
      const record = await storage.read(id);
      if (state.cancelled || !record) return null;
      if (!isAccountKey(record.self?.accountKey)) {
        await storage.remove(id).catch(() => {});
        return null;
      }
      if (record.expiresAt <= clock()) {
        await storage.remove(id).catch(() => {});
        return null;
      }
      const client = createClient();
      try {
        client.jar = CookieJar.deserializeSync(record.jar);
      } catch {
        console.error(ui.serverDiagnostics.invalidPdksCookieJarReauthenticationRequired);
        await storage.remove(id).catch(() => {});
        return null;
      }
      client.self = record.self;
      if (Number.isFinite(record.lastRequestAt))
        client.lastRequestAt = record.lastRequestAt;
      const session = { id, client, expiresAt: record.expiresAt };
      const restoredLoginName =
        typeof record.loginName === "string" ? loginUsername(record.loginName) : "";
      if (
        restoredLoginName &&
        restoredLoginName.length <= SESSION_POLICY.maxUsernameLength &&
        deriveAccountKey(client.origin || PDKS_ORIGIN, restoredLoginName) === record.self.accountKey
      ) {
        annualLeaveLoginNames.set(session, restoredLoginName);
      }
      sessions.set(id, session);
      attachStorage(id, session);
      startTimer();
      return session;
    })().finally(() => {
      if (loading.get(id) === state) loading.delete(id);
    });
    loading.set(id, state);
    return state.promise;
  }

  function activeLease(session, now = clock()) {
    return (
      session.expiresAt > now && session.keepAlive?.heartbeatAt > now - LEASE_MS
    );
  }

  function startTimer() {
    if (!scheduler.timer) {
      scheduler.timer = setInterval(
        () =>
          scheduler
            .check()
            .catch((error) =>
              console.error(
                ui.serverDiagnostics.pdksSessionMaintenanceFailed,
                error.code || error.name,
              ),
            ),
        SESSION_POLICY.heartbeatMs,
      );
      scheduler.timer.unref();
    }
  }

  function stopIdleTimer() {
    if (sessions.size) return;
    clearInterval(scheduler.timer);
    scheduler.timer = null;
  }

  async function removeSession(id) {
    if (!validSessionId(id)) return;
    const previous = loading.get(id);
    if (previous?.cancelled && !previous.failed) return previous.promise;
    if (previous) previous.cancelled = true;
    const session = sessions.get(id);
    session?.controller?.abort();
    session?.keepAlive?.controller?.abort();
    session?.annualLeave?.controller?.abort();
    if (session) {
      session.annualLeave = null;
      annualLeaveLoginNames.delete(session);
      session.client.onRequest = undefined;
      session.client.onStateChange = undefined;
    }
    sessions.delete(id);
    stopIdleTimer();
    const pendingCommits = session ? [...(commits.get(session) || [])] : [];
    const state = { cancelled: true, promise: null };
    state.promise = Promise.allSettled(pendingCommits)
      .then(() => storage.remove(id))
      .then(
        () => {
          if (loading.get(id) === state) loading.delete(id);
        },
        (error) => {
          // Keep this process from restoring a revoked session after a failed disk delete.
          state.failed = true;
          state.promise = Promise.resolve(null);
          throw error;
        },
      );
    loading.set(id, state);
    return state.promise;
  }

  function checkDue(session, now = clock()) {
    return (
      activeLease(session, now) &&
      now >=
        Math.max(
          session.client.lastRequestAt + KEEP_ALIVE_MS,
          session.keepAlive.retryAt,
        )
    );
  }

  function checkKeepAlive() {
    if (maintenance) return maintenance;
    maintenance = maintain().finally(() => {
      maintenance = null;
    });
    return maintenance;
  }

  async function maintain() {
    // Expiration removes and aborts sessions before its disk cleanup settles.
    const expiration = expireSessions();
    const due = [];
    for (const [id, session] of sessions) {
      const state = session.keepAlive;
      if (!activeLease(session)) {
        state?.controller?.abort();
        continue;
      }
      if (state.pending || !checkDue(session)) continue;
      state.pending = true;
      due.push({ id, session, state });
    }
    if (due.length) {
      const concurrency = Math.min(32, due.length);
      let cursor = 0;
      const runNext = () => {
        while (cursor < due.length) {
          const { id, session, state } = due[cursor++];
          session.client
            .run(async () => {
              if (sessions.get(id) !== session || !checkDue(session)) return;
              state.checking = true;
              state.controller = new AbortController();
              try {
                await session.client.checkSession(state.controller.signal);
                state.failures = 0;
                state.retryAt = 0;
              } catch (error) {
                if (sessions.get(id) !== session || !activeLease(session)) return;
                if (
                  error instanceof PdksError &&
                  isSessionExpired(error)
                ) {
                  await removeSession(id);
                  return;
                }
                state.failures++;
                const backoff = Math.min(
                  KEEP_ALIVE_MS * 2 ** state.failures,
                  SESSION_POLICY.maxBackoffMs,
                );
                state.retryAt =
                  clock() + Math.max(backoff, error.details?.retryAfterMs || 0);
                console.error(ui.serverDiagnostics.pdksKeepAliveFailed, error.code || error.name);
              } finally {
                state.checking = false;
                state.controller = null;
              }
            })
            .catch((error) => {
              console.error(
                ui.serverDiagnostics.pdksKeepAliveQueueFailed,
                error.code || error.name,
              );
            })
            .finally(() => {
              state.pending = false;
              runNext();
            });
          return;
        }
      };
      for (let i = 0; i < concurrency; i++) runNext();
    }
    await expiration;
    if (clock() >= nextDiskCleanup) {
      nextDiskCleanup = clock() + SESSION_POLICY.diskCleanupMs;
      try {
        await storage.pruneExpired?.(clock(), sessions);
      } catch (error) {
        console.error(
          ui.serverDiagnostics.pdksSessionDiskCleanupFailed,
          error.code || error.name,
        );
      }
    }
    stopIdleTimer();
  }

  // A hot reload updates the callback while retaining the single process timer.
  scheduler.check = checkKeepAlive;

  async function heartbeat(request) {
    const session = await requireSession(request);
    session.client.lastRequestAt ??= clock();
    session.keepAlive ||= {
      heartbeatAt: 0,
      pending: false,
      checking: false,
      failures: 0,
      retryAt: 0,
      controller: null,
    };
    session.keepAlive.heartbeatAt = clock();
    session.client.onRequest = () => {
      if (session.keepAlive.checking) return;
      session.keepAlive.failures = 0;
      session.keepAlive.retryAt = 0;
    };
    startTimer();
    return session;
  }

  async function expireSessions(now = clock()) {
    const expired = [...sessions].filter(
      ([, session]) => session.expiresAt <= now,
    );
    const results = await Promise.allSettled(
      expired.map(([id]) => removeSession(id)),
    );
    for (const result of results) {
      if (result.status === "rejected")
        console.error(
          ui.serverDiagnostics.pdksExpiredSessionCleanupFailed,
          result.reason.code || result.reason.name,
        );
    }
  }

  async function sessionFor(request) {
    const id = request.cookies.get(SESSION_COOKIE)?.value;
    if (!validSessionId(id)) return null;
    if (loading.get(id)?.cancelled) return null;
    const session = sessions.get(id) || (await loadSession(id));
    if (!session || !isAccountKey(session.client.self?.accountKey)) return null;
    if (session.expiresAt <= clock()) {
      await removeSession(id);
      return null;
    }
    return session;
  }

  async function requireSession(request) {
    const session = await sessionFor(request);
    if (!session)
      throw new PdksError(ui.apiErrors.sessionRequired, "SESSION_EXPIRED", 401);
    return session;
  }

  async function connect(body) {
    let username = loginUsername(body.username);
    const usernameLength = typeof body.username === "string" ? body.username.length : 0;
    let password = body.password;
    delete body.username;
    delete body.password;
    let client;
    let verifiedLoginName;
    try {
      if (
        !username ||
        usernameLength > SESSION_POLICY.maxUsernameLength ||
        typeof password !== "string" ||
        !password ||
        password.length > SESSION_POLICY.maxPasswordLength
      )
        throw new PdksError(
          ui.apiErrors.credentialsRequired,
          "INVALID_INPUT",
          400,
        );
      client = createClient();
      await client.login(username, password);
      if (!isAccountKey(client.self?.accountKey))
        throw new Error(ui.internalErrors.invalidSessionRecord);
      verifiedLoginName = username;
    } finally {
      username = undefined;
      password = undefined;
    }
    const id = randomBytes(SESSION_POLICY.tokenBytes).toString("hex");
    const session = { id, client, expiresAt: clock() + SESSION_SECONDS * 1000 };
    if (verifiedLoginName) annualLeaveLoginNames.set(session, verifiedLoginName);
    verifiedLoginName = undefined;
    try {
      await saveSession(id, session);
    } catch (error) {
      annualLeaveLoginNames.delete(session);
      throw error;
    }
    sessions.set(id, session);
    attachStorage(id, session);
    startTimer();
    return id;
  }

  async function disconnect(request) {
    const id = request.cookies.get(SESSION_COOKIE)?.value;
    if (id) await removeSession(id);
  }

  async function replaceSession(request, body) {
    const id = await connect(body);
    try {
      await disconnect(request);
    } catch (error) {
      try {
        await removeSession(id);
      } catch (cleanupError) {
        console.error(
          ui.serverDiagnostics.pdksNewSessionRollbackFailed,
          cleanupError.code || cleanupError.name,
        );
      }
      throw error;
    }
    return id;
  }

  function assertActive(session) {
    if (session.expiresAt <= clock() || sessions.get(session.id) !== session)
      throw new PdksError(ui.apiErrors.sessionRequired, "SESSION_EXPIRED", 401);
  }

  function commitWhileActive(session, action) {
    assertActive(session);
    const commit = Promise.resolve().then(action);
    let pending = commits.get(session);
    if (!pending) { pending = new Set(); commits.set(session, pending); }
    pending.add(commit);
    return commit.finally(() => {
      pending.delete(commit);
      if (!pending.size) commits.delete(session);
    });
  }

  async function getAnnualLeave(session, { signal, bypassCache = false } = {}) {
    assertActive(session);
    const loginName = annualLeaveLoginNames.get(session);
    const requiresUsername = !(typeof loginName === "string" && loginName);
    if (!session.annualLeave) {
      return { connected: false, reason: "not-connected", requiresUsername };
    }
    try {
      const data = await session.annualLeave.client.fetchAnnualLeave({ signal, bypassCache, clone: false });
      assertActive(session);
      return { connected: true, data };
    } catch (error) {
      assertActive(session);
      if (error instanceof AnnualLeaveError && error.code === "LEAVE_SESSION_EXPIRED") {
        session.annualLeave?.controller?.abort();
        session.annualLeave = null;
        return { connected: false, reason: "source-session-expired", requiresUsername };
      }
      throw error;
    }
  }

  async function connectAnnualLeave(session, body, { signal } = {}) {
    assertActive(session);
    const rawUsername = body && typeof body === "object" ? body.username : undefined;
    const rawSource = body && typeof body === "object" ? body.source : undefined;
    let password = body && typeof body === "object" ? body.password : undefined;
    if (body && typeof body === "object") {
      delete body.username;
      delete body.password;
      delete body.source;
    }

    let username;
    let result;
    try {
      if (
        rawSource !== undefined &&
        rawSource !== "auto" &&
        !isAnnualLeaveSourceId(rawSource)
      ) {
        throw new AnnualLeaveError(ui.apiErrors.requestUnreadable, "INVALID_INPUT", 400);
      }
      if (typeof password !== "string" || !password || password.length > SESSION_POLICY.maxPasswordLength) {
        throw new AnnualLeaveError(ui.apiErrors.credentialsRequired, "INVALID_INPUT", 400);
      }

      if (typeof rawUsername === "string" && rawUsername.trim()) {
        if (rawUsername.length > SESSION_POLICY.maxUsernameLength) {
          throw new AnnualLeaveError(ui.apiErrors.credentialsRequired, "INVALID_INPUT", 400);
        }
        const normalized = loginUsername(rawUsername);
        if (!normalized) {
          throw new AnnualLeaveError(ui.apiErrors.credentialsRequired, "INVALID_INPUT", 400);
        }
        const origin = session.client.origin || PDKS_ORIGIN;
        if (deriveAccountKey(origin, normalized) !== session.client.self?.accountKey) {
          throw new AnnualLeaveError(ui.annualLeaveErrors.accountMismatch, "LEAVE_ACCOUNT_MISMATCH", 403);
        }
        username = normalized;
      } else {
        const storedLoginName = annualLeaveLoginNames.get(session);
        if (typeof storedLoginName === "string" && storedLoginName) {
          username = storedLoginName;
        } else {
          throw new AnnualLeaveError(ui.apiErrors.credentialsRequired, "INVALID_INPUT", 400);
        }
      }

      const accountKey = session.client.self?.accountKey;
      if (!isAccountKey(accountKey)) {
        throw new AnnualLeaveError(ui.apiErrors.sessionRequired, "INVALID_INPUT", 400);
      }

      result = await resolveAndConnectAnnualLeave({
        accountKey,
        username,
        password,
        requestedSource: rawSource ?? "auto",
        sourceStore: annualLeaveSourceStore,
        createProvider: createAnnualLeaveProvider,
        signal,
        sessionSignal: session.controller?.signal,
      });
      assertActive(session);

      session.annualLeave?.controller?.abort();
      session.annualLeave = {
        source: result.source,
        client: result.client,
        controller: result.controller,
      };
      if (!annualLeaveLoginNames.get(session) && username) {
        annualLeaveLoginNames.set(session, username);
        void commitWhileActive(session, () => {
          if (sessions.get(session.id) !== session) return;
          return saveSession(session.id, session);
        }).catch(() => {
          // Eski oturum dosyasına loginName geri yazımı başarısız olsa da aktif yıllık izin bağlantısı geçerlidir.
        });
      }
      return { connected: true, data: result.data };
    } catch (error) {
      result?.controller?.abort();
      throw error;
    } finally {
      username = undefined;
      password = undefined;
    }
  }

  return {
    sessionFor,
    requireSession,
    connect,
    replaceSession,
    disconnect,
    heartbeat,
    checkKeepAlive,
    assertActive,
    commitWhileActive,
    getAnnualLeave,
    connectAnnualLeave,
  };
}
