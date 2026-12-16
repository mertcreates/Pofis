import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { isAccountKey } from "@/domain/rules/account-identity";
import { isAnnualLeaveSourceId, type AnnualLeaveSourceId } from "@/domain/rules/annual-leave";

const FILE_NAME = "annual-leave-sources.json";
const MAX_ENTRIES = 200;

export type AnnualLeaveSourceStore = {
  get(accountKey: string): Promise<AnnualLeaveSourceId | null>;
  set(accountKey: string, source: AnnualLeaveSourceId): Promise<void>;
  remove(accountKey: string): Promise<void>;
};

function sanitizeSourcesMap(raw: unknown): Map<string, AnnualLeaveSourceId> {
  const result = new Map<string, AnnualLeaveSourceId>();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return result;
  const record = raw as Record<string, unknown>;
  const sourceObj =
    record.version === 1 && record.sources && typeof record.sources === "object" && !Array.isArray(record.sources)
      ? (record.sources as Record<string, unknown>)
      : null;
  if (!sourceObj) return result;
  for (const [key, value] of Object.entries(sourceObj)) {
    if (isAccountKey(key) && isAnnualLeaveSourceId(value)) {
      result.set(key, value);
    }
  }
  while (result.size > MAX_ENTRIES) {
    const oldest = result.keys().next().value;
    if (oldest === undefined) break;
    result.delete(oldest);
  }
  return result;
}

/**
 * Stores per-account (`accountKey`) annual-leave source bindings (`kkys` | `aa-portal`)
 * with atomic writes, serialized mutations, and zero credential/PII storage.
 */
export function createAnnualLeaveSourceStore(directory: string | null): AnnualLeaveSourceStore {
  const memory = new Map<string, AnnualLeaveSourceId>();
  let queue: Promise<unknown> = Promise.resolve();

  function enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = queue.then(task);
    queue = next.catch(() => {});
    return next;
  }

  async function readDiskMap(): Promise<Map<string, AnnualLeaveSourceId>> {
    if (!directory) return new Map(memory);
    try {
      const content = await readFile(join(directory, FILE_NAME), "utf8");
      return sanitizeSourcesMap(JSON.parse(content));
    } catch {
      return new Map();
    }
  }

  async function writeDiskMap(map: Map<string, AnnualLeaveSourceId>): Promise<void> {
    while (map.size > MAX_ENTRIES) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
    if (!directory) {
      memory.clear();
      for (const [k, v] of map) memory.set(k, v);
      return;
    }
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const destination = join(directory, FILE_NAME);
    const temp = join(directory, `${FILE_NAME}.${process.pid}.${randomUUID()}.tmp`);
    const payload = JSON.stringify({ version: 1, sources: Object.fromEntries(map) });
    try {
      await writeFile(temp, payload, { encoding: "utf8", mode: 0o600 });
      await rename(temp, destination);
    } catch (error) {
      await unlink(temp).catch(() => {});
      throw error;
    }
  }

  return {
    get(accountKey) {
      if (!isAccountKey(accountKey)) return Promise.resolve(null);
      return enqueue(async () => {
        const map = await readDiskMap();
        return map.get(accountKey) ?? null;
      });
    },
    set(accountKey, source) {
      if (!isAccountKey(accountKey) || !isAnnualLeaveSourceId(source)) {
        return Promise.resolve();
      }
      return enqueue(async () => {
        const map = await readDiskMap();
        if (map.get(accountKey) === source) return;
        // Re-insert so recently updated entries stay at the tail of eviction order.
        map.delete(accountKey);
        map.set(accountKey, source);
        await writeDiskMap(map);
      });
    },
    remove(accountKey) {
      if (!isAccountKey(accountKey)) return Promise.resolve();
      return enqueue(async () => {
        const map = await readDiskMap();
        if (!map.delete(accountKey)) return;
        await writeDiskMap(map);
      });
    },
  };
}
