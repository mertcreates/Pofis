import { mkdir, readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { SafeStorage } from "electron";
import type { AnnualLeaveSourceId } from "@/domain/rules/annual-leave";
import { SESSION_POLICY } from "@/domain/rules/session-policy";
import { ApiError, api } from "@/lib/api-client.js";
import { readSessionResponse } from "@/lib/session-response.js";
import { ui } from "@/lib/ui-text.js";
import { hasSecureStorageBackend } from "./secure-storage";

type Credentials = { username: string; password: string };
type Store = ReturnType<typeof createRememberedStore>;

function storageError() {
  return new ApiError(ui.connectionFields.rememberUnavailable, 0, "REMEMBER_UNAVAILABLE", {});
}

function isCredentialFailure(error: unknown) {
  return error instanceof ApiError && error.code === "AUTH_FAILED" && error.status === 401;
}

function readCredentials(value: unknown): Credentials {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new ApiError(ui.apiErrors.credentialsRequired, 400, "INVALID_INPUT", {});
  const { username, password } = value as Record<string, unknown>;
  if (typeof username !== "string" || !username.trim() || username.length > SESSION_POLICY.maxUsernameLength ||
      typeof password !== "string" || !password || password.length > SESSION_POLICY.maxPasswordLength)
    throw new ApiError(ui.apiErrors.credentialsRequired, 400, "INVALID_INPUT", {});
  return { username, password };
}

export function createRememberedStore(directory: string, storage: SafeStorage, platform = process.platform) {
  const destination = join(directory, "remembered-session.bin");
  async function available() {
    if (!hasSecureStorageBackend(storage, platform)) throw storageError();
    if (!await storage.isAsyncEncryptionAvailable()) throw storageError();
  }
  return {
    async prepare(value: unknown) {
      const credentials = readCredentials(value);
      try {
        await available();
        const encrypted = await storage.encryptStringAsync(JSON.stringify(credentials));
        // Electron 43 uses v10 for the Linux fallback; only the keyring-backed v11 is accepted.
        if (platform === "linux" && encrypted.subarray(0, 3).toString() !== "v11") throw storageError();
        await mkdir(directory, { recursive: true, mode: 0o700 });
        const temporary = join(directory, `remembered-${randomUUID()}.tmp`);
        try { await writeFile(temporary, encrypted, { mode: 0o600, flag: "wx" }); }
        catch (error) {
          await unlink(temporary).catch(cleanup => {
            if (cleanup.code !== "ENOENT") console.warn(ui.diagnostics.rememberCleanupFailed);
          });
          throw error;
        }
        return {
          commit: () => rename(temporary, destination),
          async discard() { await unlink(temporary).catch(error => { if (error.code !== "ENOENT") throw error; }); },
        };
      } catch { throw storageError(); }
    },
    async load() {
      let encrypted: Buffer;
      try { encrypted = await readFile(destination); }
      catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw storageError();
      }
      try {
        if (encrypted.length > 16_384 || (platform === "linux" && encrypted.subarray(0, 3).toString() !== "v11")) throw storageError();
        await available();
        const decoded = await storage.decryptStringAsync(encrypted);
        const credentials = readCredentials(JSON.parse(decoded.result));
        if (decoded.shouldReEncrypt) {
          const replacement = await this.prepare(credentials);
          try { await replacement.commit(); } finally { await replacement.discard(); }
        }
        return credentials;
      } catch { throw storageError(); }
    },
    async clear() {
      try {
        await unlink(destination).catch(error => { if (error.code !== "ENOENT") throw error; });
        const files = await readdir(directory, { withFileTypes: true }).catch(error => {
          if (error.code === "ENOENT") return [];
          throw error;
        });
        for (const file of files) {
          if (!file.isFile() || !/^remembered-[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}\.tmp$/i.test(file.name)) continue;
          await unlink(join(directory, file.name)).catch(error => { if (error.code !== "ENOENT") throw error; });
        }
      } catch { throw storageError(); }
    },
  };
}

function extractWorkPlanSession(payload: unknown): string | undefined {
  if (!payload || typeof payload !== "object" || Array.isArray(payload) || !("workPlanSession" in payload)) {
    return undefined;
  }
  const value = (payload as { workPlanSession?: unknown }).workPlanSession;
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value) ? value : undefined;
}

export function createRememberedSession({ store, fetch, onRecovered, onInvalid, setTimer = setTimeout, clearTimer = clearTimeout }: {
  store: Store;
  fetch: (path: string, options: RequestInit) => Promise<Response>;
  onRecovered(): void;
  onInvalid(cleanupFailed: boolean): void;
  setTimer?: typeof setTimeout;
  clearTimer?: typeof clearTimeout;
}) {
  let generation = 0;
  let stopped = false;
  let disabled = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let retryForce = false;
  let tail: Promise<unknown> = Promise.resolve();
  let recovering: { promise: Promise<boolean>; state: { force: boolean; checkedConnected: boolean; workPlanSession?: string } } | null = null;
  const recoveryStateByPromise = new WeakMap<Promise<boolean>, { workPlanSession?: string }>();

  function invalidate() {
    generation++;
    if (timer) clearTimer(timer);
    timer = undefined;
    retryForce = false;
    recovering = null;
    failures = 0;
  }
  function enqueue<T>(action: () => Promise<T>): Promise<T> {
    const next = tail.then(action);
    tail = next.catch(() => {}); // The caller receives the error; later operations remain usable.
    return next;
  }
  async function requestRaw(method: "GET" | "POST" | "DELETE", credentials?: Credentials) {
    const result = await api("/api/session", {
      method,
      ...(credentials ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(credentials) } : {}),
    }, (input, options) => fetch(String(input), options ?? {}));
    return { connected: readSessionResponse(result, "/api/session", method), payload: result };
  }
  async function request(method: "GET" | "POST" | "DELETE", credentials?: Credentials) {
    return (await requestRaw(method, credentials)).connected;
  }
  function scheduleRetry(error: unknown, force: boolean) {
    failures++;
    const retryAfter = error instanceof ApiError && typeof error.details?.retryAfterMs === "number"
      ? Math.min(Math.max(error.details.retryAfterMs, 0), 2_147_483_647) : 0;
    const delay = Math.max(Math.min(30_000 * 2 ** Math.min(failures - 1, 4), 300_000), retryAfter);
    retryForce = force;
    timer = setTimer(() => {
      timer = undefined;
      const force = retryForce;
      retryForce = false;
      void recover(force).catch(() => {});
    }, delay);
  }
  function recover(force = false): Promise<boolean> {
    if (stopped || disabled) return Promise.resolve(false);
    // A late forced request cannot reuse a recovery that only checked the existing session.
    if (recovering && !(force && recovering.state.checkedConnected)) {
      if (force) {
        recovering.state.force = true;
        if (timer) retryForce = true;
      }
      return recovering.promise;
    }
    if (timer) {
      if (force) retryForce = true;
      return Promise.resolve(false);
    }
    const version = generation;
    const state = { force, checkedConnected: false, workPlanSession: undefined as string | undefined };
    const run = enqueue(async () => {
      if (version !== generation || stopped) return false;
      if (!state.force) {
        const checked = await requestRaw("GET");
        if (version !== generation || stopped) return false;
        if (checked.connected && !state.force) {
          state.checkedConnected = true;
          state.workPlanSession = extractWorkPlanSession(checked.payload);
          return true;
        }
      }
      if (version !== generation || stopped) return false;
      const credentials = await store.load();
      if (!credentials || version !== generation || stopped) return false;
      let loginResult: { connected: boolean; payload: unknown };
      try {
        loginResult = await requestRaw("POST", credentials);
      } catch (error) {
        if (version !== generation || stopped) return false;
        if (isCredentialFailure(error)) {
          disabled = true;
          let cleanupFailed = false;
          try { await store.clear(); } catch { cleanupFailed = true; }
          if (version !== generation || stopped) return false;
          onInvalid(cleanupFailed);
        }
        throw error;
      }
      if (version !== generation || stopped) return false;
      state.workPlanSession = loginResult.connected ? extractWorkPlanSession(loginResult.payload) : undefined;
      failures = 0;
      onRecovered();
      return true;
    });
    const result = run.catch(error => {
      if (version === generation && !stopped && !disabled) scheduleRetry(error, state.force);
      throw error;
    }).finally(() => { if (recovering?.state === state) recovering = null; });
    recoveryStateByPromise.set(result, state);
    recovering = { promise: result, state };
    return result;
  }
  async function recoverWithSession(force = false): Promise<{ connected: boolean; workPlanSession?: string }> {
    const promise = recover(force);
    const connected = await promise;
    if (!connected || stopped) return { connected: false };
    const workPlanSession = recoveryStateByPromise.get(promise)?.workPlanSession;
    return workPlanSession ? { connected: true, workPlanSession } : { connected: true };
  }
  return {
    recover,
    recoverWithSession,
    connect(input: unknown, remember: boolean) {
      invalidate();
      const version = generation;
      disabled = true;
      return enqueue(async () => {
        const credentials = readCredentials(input);
        const prepared = remember ? await store.prepare(credentials) : null;
        if (!remember) await store.clear();
        try {
          let loginPayload: unknown;
          try {
            loginPayload = (await requestRaw("POST", credentials)).payload;
          } catch (error) {
            if (remember && version === generation && !stopped && !isCredentialFailure(error)) {
              let saved: Credentials | null = null;
              try { saved = await store.load(); }
              catch { /* Preserve the original login error when the saved credentials cannot be read. */ }
              if (version === generation && !stopped &&
                  saved?.username === credentials.username && saved.password === credentials.password) {
                disabled = false;
                scheduleRetry(error, true);
              }
            }
            throw error;
          }
          const workPlanSession = extractWorkPlanSession(loginPayload);
          if (prepared) {
            try { await prepared.commit(); }
            catch {
              // Do not reuse an older account after a successful account change.
              try {
                await store.clear();
                return { remembered: false, ...(workPlanSession ? { workPlanSession } : {}) };
              } catch {
                return { remembered: false, cleanupFailed: true, ...(workPlanSession ? { workPlanSession } : {}) };
              }
            }
          }
          if (version === generation && !stopped) disabled = false;
          return { remembered: remember, ...(workPlanSession ? { workPlanSession } : {}) };
        } finally {
          if (prepared) await prepared.discard().catch(() => console.warn(ui.diagnostics.rememberCleanupFailed));
        }
      });
    },
    disconnect() {
      invalidate();
      disabled = true;
      return enqueue(async () => { await store.clear(); await request("DELETE"); });
    },
    async connectAnnualLeave(source?: "auto" | AnnualLeaveSourceId, signal?: AbortSignal) {
      if (stopped) return { connected: false as const, hasRemembered: false as const };
      signal?.throwIfAborted();
      let credentials: Credentials | null;
      try {
        credentials = await store.load();
      } catch {
        signal?.throwIfAborted();
        return { connected: false as const, hasRemembered: false as const };
      }
      signal?.throwIfAborted();
      if (!credentials) return { connected: false as const, hasRemembered: false as const };
      try {
        const body =
          source !== undefined
            ? JSON.stringify({ ...credentials, source })
            : JSON.stringify(credentials);
        const payload = await api("/api/annual-leave/connect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          ...(signal ? { signal } : {}),
        }, (input, options) => fetch(String(input), options ?? {}));
        return { connected: true as const, hasRemembered: true as const, payload };
      } finally {
        credentials = null;
      }
    },
    stop() { stopped = true; invalidate(); },
  };
}
