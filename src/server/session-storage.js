import { ui } from "../lib/ui-text.js";
import { SESSION_POLICY } from "../domain/rules/session-policy";
import {
  mkdir,
  chmod,
  readFile,
  writeFile,
  rename,
  rm,
  opendir,
  stat,
} from "node:fs/promises";
import { join, format } from "node:path";
import { randomBytes } from "node:crypto";

export const validSessionId = (id) =>
  typeof id === "string" &&
  id.length === SESSION_POLICY.tokenBytes * 2 &&
  /^[a-f0-9]+$/.test(id);

export function createSessionStorage(directory) {
  const pending = new Map();
  let ready;
  // These JSON files are runtime state. A dynamic path.join(..., `${id}.json`)
  // is treated as a project-wide JSON asset glob by Turbopack.
  const sessionFile = (id) => format({ dir: directory, name: id, ext: ".json" });
  function serialize(id, action) {
    if (!validSessionId(id))
      return Promise.reject(new Error(ui.internalErrors.invalidSessionId));
    const result = (pending.get(id) || Promise.resolve()).then(action);
    // The caller receives failures; the internal queue remains usable for logout/retry.
    const settled = result
      .catch(() => {})
      .finally(() => {
        if (pending.get(id) === settled) pending.delete(id);
      });
    pending.set(id, settled);
    return result;
  }
  function prepare() {
    return (ready ||= mkdir(directory, { recursive: true, mode: 0o700 })
      .then(() => chmod(directory, 0o700))
      .catch((error) => {
        ready = null;
        throw error;
      }));
  }
  async function readRawRecord(id) {
    let text;
    try {
      text = await readFile(sessionFile(id), "utf8");
    } catch (error) {
      if (error.code === "ENOENT") return { status: "missing" };
      throw error;
    }
    try {
      const record = JSON.parse(text);
      if (
        record.version !== 1 ||
        !Number.isFinite(record.expiresAt) ||
        !record.jar ||
        !record.self
      )
        throw new Error(ui.internalErrors.invalidSessionRecord);
      return { status: "ok", record };
    } catch {
      return { status: "corrupt" };
    }
  }
  return {
    async read(id) {
      if (!directory || !validSessionId(id)) return null;
      return serialize(id, async () => {
        const result = await readRawRecord(id);
        if (result.status === "ok") return result.record;
        if (result.status === "corrupt") {
          console.error(
            ui.serverDiagnostics.invalidPdksSessionRecordReauthenticationRequired,
          );
        }
        return null;
      });
    },
    async save(id, record) {
      if (!directory) return;
      // Capture before entering the queue so later caller mutations cannot alter this write.
      const text = JSON.stringify({ ...record, version: 1 });
      return serialize(id, async () => {
        await prepare();
        const temporary = join(
          directory,
          `${id}.${randomBytes(8).toString("hex")}.tmp`,
        );
        let renamed = false;
        try {
          await writeFile(temporary, text, { mode: 0o600, flag: "wx" });
          await rename(temporary, sessionFile(id));
          renamed = true;
        } finally {
          if (!renamed) await rm(temporary, { force: true });
        }
      });
    },
    async pruneExpired(now, activeIds) {
      if (!directory) return;
      let entries;
      try {
        entries = await opendir(directory);
      } catch (error) {
        if (error.code === "ENOENT") return;
        throw error;
      }
      const candidates = [];
      for await (const file of entries) {
        const id = file.name.replace(/\.json$/, "");
        if (!file.isFile() || file.name !== `${id}.json` || !validSessionId(id))
          continue;
        if (activeIds?.has(id)) continue;
        candidates.push(id);
      }
      if (!candidates.length) return;
      const expireCutoffMs = now - (SESSION_POLICY.ttlSeconds + 60) * 1000;
      const concurrency = Math.min(16, candidates.length);
      let cursor = 0;
      const worker = async () => {
        while (cursor < candidates.length) {
          const id = candidates[cursor++];
          try {
            await serialize(id, async () => {
              const path = sessionFile(id);
              try {
                const info = await stat(path);
                if (info.mtimeMs <= expireCutoffMs) {
                  await rm(path, { force: true });
                  return;
                }
              } catch (error) {
                if (error.code === "ENOENT") return;
                throw error;
              }
              const result = await readRawRecord(id);
              if (result.status === "corrupt") {
                console.error(
                  ui.serverDiagnostics.invalidPdksSessionRecordReauthenticationRequired,
                );
                await rm(path, { force: true });
                return;
              }
              if (result.status === "ok" && result.record.expiresAt <= now) {
                await rm(path, { force: true });
              }
            });
          } catch (error) {
            console.warn(
              ui.serverDiagnostics.pdksSessionDiskCleanupFailed,
              error?.code || error?.name || "UnknownError",
            );
          }
        }
      };
      await Promise.all(Array.from({ length: concurrency }, worker));
    },
    async remove(id) {
      if (directory && validSessionId(id))
        return serialize(id, () =>
          rm(sessionFile(id), { force: true }),
        );
    },
  };
}
