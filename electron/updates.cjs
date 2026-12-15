const { readFileSync, writeFileSync, renameSync, mkdirSync, rmSync } = require("node:fs");
const { dirname } = require("node:path");
const { ui } = require("./ui-text.cjs");
const { versionParts, validReleaseManifest, archiveName } = require("./release-manifest.cjs");

const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
const FAILURE_COOLDOWN_MS = 10 * 60 * 1000;
const FAILURE_BACKOFF_MS = [FAILURE_COOLDOWN_MS, FAILURE_COOLDOWN_MS * 3, FAILURE_COOLDOWN_MS * 12];
const MAX_MANIFEST_BYTES = 64 * 1024;

async function readBoundedManifest(response) {
  const contentLength = Number(response.headers?.get?.("content-length") ?? "");
  if (Number.isFinite(contentLength) && contentLength > MAX_MANIFEST_BYTES) {
    throw new Error(ui.desktop.invalidVersionInfo);
  }
  const reader = response.body?.getReader?.();
  if (!reader) {
    const text = await response.text();
    if (Buffer.byteLength(text, "utf8") > MAX_MANIFEST_BYTES) {
      throw new Error(ui.desktop.invalidVersionInfo);
    }
    return JSON.parse(text);
  }
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_MANIFEST_BYTES) {
      await reader.cancel().catch(() => {});
      throw new Error(ui.desktop.invalidVersionInfo);
    }
    chunks.push(value);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function checkForUpdates({ target, currentVersion, isActive,
  fetchManifest = globalThis.fetch, timeoutMs = 5000, etagState }) {
  if (!isActive()) return;
  const directory = target.releaseDirectory.replaceAll("\\", "/");
  const headers = etagState?.etag ? { "If-None-Match": etagState.etag } : undefined;
  const response = await fetchManifest(`https://pofis.app/releases/${directory}/latest.json`, {
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    ...(headers ? { headers } : {}),
  });
  if (response.status === 304 && etagState) {
    etagState.etag = response.headers?.get?.("etag") ?? etagState.etag;
    return isActive() ? etagState.lastResult : undefined;
  }
  if (!response.ok) throw new Error(ui.desktop.versionUnavailable);
  const manifest = await readBoundedManifest(response);
  const current = versionParts(currentVersion);
  const next = versionParts(manifest?.version);
  if (!current || !next) throw new Error(ui.desktop.invalidVersion);
  if (!validReleaseManifest(manifest, target) ||
      manifest.url !== `https://github.com/mertcreates/pofis-landing/releases/download/v${manifest.version}/${archiveName(target, manifest.version)}`) {
    throw new Error(ui.desktop.invalidVersionInfo);
  }
  const difference = next.findIndex((part, index) => part !== current[index]);
  if (!isActive()) return;
  const result = difference === -1 || next[difference] < current[difference]
    ? undefined
    : { currentVersion, version: manifest.version, platform: target.platform };
  if (etagState) {
    etagState.etag = response.headers?.get?.("etag") ?? null;
    etagState.lastResult = result;
  }
  return result;
}

function createUpdateScheduler({
  check,
  onUpdate,
  onError = () => {},
  initialDelayMs = 3000,
  initialJitterMs = 0,
  random = Math.random,
  intervalMs = UPDATE_CHECK_INTERVAL_MS,
  failureCooldownMs = FAILURE_COOLDOWN_MS,
  failureBackoffMs = [failureCooldownMs, failureCooldownMs * 3, failureCooldownMs * 12],
  stateFilePath = null,
  currentVersion = null,
  warn = console.warn,
  now = Date.now,
  setTimeoutFn = setTimeout,
  clearTimeoutFn = clearTimeout,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
}) {
  let stopped = false;
  let inFlight = null;
  let lastCheckedAt = 0;
  let lastCheckFailed = false;
  let failureCount = 0;
  let hadUpdate = false;
  let initialPending = true;
  let initialCleared = false;

  if (stateFilePath) {
    try {
      const saved = JSON.parse(readFileSync(stateFilePath, "utf8"));
      const savedCheckedAt = typeof saved?.lastCheckedAt === "number" && Number.isFinite(saved.lastCheckedAt)
        ? saved.lastCheckedAt : 0;
      const versionMatches = !currentVersion || !saved?.checkedVersion || saved.checkedVersion === currentVersion;
      if (savedCheckedAt > 0 && savedCheckedAt <= now() && versionMatches) {
        lastCheckedAt = savedCheckedAt;
        lastCheckFailed = Boolean(saved?.lastCheckFailed);
        failureCount = Number.isInteger(saved?.failureCount) && saved.failureCount > 0 ? saved.failureCount : 0;
        hadUpdate = Boolean(saved?.hadUpdate);
      }
    } catch (error) {
      if (error.code !== "ENOENT") warn("Pofis güncelleme denetim kaydı okunamadı.");
    }
  }

  function failureDelay() {
    if (!Array.isArray(failureBackoffMs) || failureBackoffMs.length === 0) return failureCooldownMs;
    const index = Math.min(Math.max(0, failureCount - 1), failureBackoffMs.length - 1);
    return failureBackoffMs[index];
  }

  function saveState() {
    if (!stateFilePath) return;
    const temp = `${stateFilePath}.${process.pid}.tmp`;
    try {
      mkdirSync(dirname(stateFilePath), { recursive: true });
      writeFileSync(temp, JSON.stringify({
        lastCheckedAt,
        lastCheckFailed,
        failureCount,
        hadUpdate,
        ...(currentVersion ? { checkedVersion: currentVersion } : {}),
      }), { mode: 0o600 });
      renameSync(temp, stateFilePath);
    } catch {
      try { rmSync(temp, { force: true }); } catch {}
      warn("Pofis güncelleme denetim kaydı yazılamadı.");
    }
  }

  const jitter = initialJitterMs > 0 ? Math.floor(Math.max(0, Math.min(1, random())) * initialJitterMs) : 0;
  const baseDelay = initialDelayMs + jitter;
  let startupDelay = baseDelay;
  if (lastCheckedAt > 0 && !hadUpdate) {
    const requiredGap = lastCheckFailed ? failureDelay() : intervalMs;
    const remaining = requiredGap - (now() - lastCheckedAt);
    if (remaining > 0) startupDelay = Math.max(baseDelay, remaining);
  }

  const initialTimer = setTimeoutFn(() => {
    initialPending = false;
    void checkNow();
  }, startupDelay);
  initialTimer?.unref?.();

  function checkNow() {
    if (stopped) return Promise.resolve({ status: "up-to-date", update: null });
    if (initialPending && !initialCleared) {
      initialPending = false;
      initialCleared = true;
      clearTimeoutFn(initialTimer);
    }
    if (inFlight) return inFlight;
    const run = Promise.resolve()
      .then(() => check())
      .then(result => {
        lastCheckedAt = now();
        lastCheckFailed = false;
        failureCount = 0;
        hadUpdate = Boolean(result);
        saveState();
        if (stopped) return { status: "up-to-date", update: null };
        if (result) {
          onUpdate(result);
          return { status: "available", update: result };
        }
        return { status: "up-to-date", update: null };
      })
      .catch(error => {
        lastCheckedAt = now();
        lastCheckFailed = true;
        failureCount++;
        saveState();
        if (!stopped) onError(error);
        return { status: "error", update: null };
      })
      .finally(() => {
        if (inFlight === run) inFlight = null;
      });
    inFlight = run;
    return run;
  }

  const periodicTimer = setIntervalFn(() => {
    void checkNow();
  }, intervalMs);
  periodicTimer?.unref?.();

  return {
    checkNow,
    onResume() {
      if (stopped) return;
      const requiredGap = lastCheckFailed ? failureDelay() : intervalMs;
      if (lastCheckedAt > 0 && now() - lastCheckedAt < requiredGap) return;
      void checkNow();
    },
    stop() {
      stopped = true;
      if (!initialCleared) {
        initialCleared = true;
        clearTimeoutFn(initialTimer);
      }
      clearIntervalFn(periodicTimer);
    },
  };
}

function createUpdateNotifier({
  filePath,
  Notification,
  onOpen = () => {},
  warn = console.warn,
}) {
  let lastVersion = null;
  if (filePath) {
    try {
      const saved = JSON.parse(readFileSync(filePath, "utf8"));
      if (typeof saved?.version === "string" && saved.version.trim()) {
        lastVersion = saved.version.trim();
      }
    } catch (error) {
      if (error.code !== "ENOENT") warn("Pofis güncelleme bildirim kaydı okunamadı.");
    }
  }

  return {
    notify(update) {
      const version = typeof update?.version === "string" ? update.version.trim() : "";
      if (!version || lastVersion === version || !Notification?.isSupported?.()) return false;
      try {
        const notification = new Notification({
          title: ui.desktopUpdate.notificationTitle(version),
          body: ui.desktopUpdate.notificationBody,
        });
        notification.on?.("click", () => {
          try {
            onOpen();
          } catch (error) {
            warn(ui.diagnostics.updateCheckFailed, error?.message || "");
          }
        });
        notification.show();
      } catch {
        warn(ui.diagnostics.updateCheckFailed);
        return false;
      }

      lastVersion = version;
      if (filePath) {
        const temp = `${filePath}.${process.pid}.tmp`;
        try {
          mkdirSync(dirname(filePath), { recursive: true });
          writeFileSync(temp, JSON.stringify({ version }), { mode: 0o600 });
          renameSync(temp, filePath);
        } catch {
          try { rmSync(temp, { force: true }); } catch {}
          warn("Pofis güncelleme bildirim kaydı yazılamadı.");
        }
      }
      return true;
    },
  };
}

module.exports = { checkForUpdates, createUpdateScheduler, createUpdateNotifier, UPDATE_CHECK_INTERVAL_MS, FAILURE_COOLDOWN_MS, FAILURE_BACKOFF_MS };
