import { expect, test } from "bun:test";
import { mkdtemp, rm, writeFile, readdir, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join, relative } from "node:path";
import { CookieJar } from "tough-cookie";
import { SESSION_POLICY } from "../domain/rules/session-policy";
import { createSessionStorage } from "./session-storage.js";
import { createSessionManager, SESSION_COOKIE } from "./session-manager.js";

const request = (id) => ({
  cookies: {
    get: (name) => (name === SESSION_COOKIE ? { value: id } : undefined),
  },
});
const aliceAccountKey = "a".repeat(64);
const bobAccountKey = "b".repeat(64);
const record = () => ({
  expiresAt: Date.now() + 60_000,
  jar: new CookieJar().serializeSync(),
  self: { accountKey: aliceAccountKey },
});

test("geçersiz/eksik hesap anahtarı ve disk okuma/silme hatası oturum yöneticisi sözleşmesini korur", async () => {
  {
    const id = "f".repeat(64);
    for (const accountKey of [undefined, "", "  ", 123, "invalid", "a".repeat(63), "A".repeat(64), "g".repeat(64)]) {
      const stored = { ...record(), self: { pofiKey: "old-account", planKey: "a".repeat(64), accountKey } };
      const removed = [];
      const manager = createSessionManager({ storage: {
        read: async () => stored,
        save: async () => { throw new Error("Must not rewrite old identity"); },
        remove: async (targetId) => { removed.push(targetId); },
      } });
      expect(await manager.sessionFor(request(id))).toBeNull();
      expect(removed).toContain(id);
      await expect(manager.requireSession(request(id))).rejects.toMatchObject({ code: "SESSION_EXPIRED", status: 401 });
      await expect(manager.heartbeat(request(id))).rejects.toMatchObject({ code: "SESSION_EXPIRED", status: 401 });
    }
  }
  {
    const reads = [];
    const manager = createSessionManager({
      storage: {
        read: async (id) => {
          reads.push(id);
          throw Object.assign(new Error("fixture"), { code: "EACCES" });
        },
        save: async () => {},
        remove: async () => {},
      },
    });
    const id = "d".repeat(64);
    await expect(manager.sessionFor(request(id))).rejects.toMatchObject({
      code: "EACCES",
    });
    expect(reads).toEqual([id]);
  }
  {
    let fail = true;
    let reads = 0;
    const manager = createSessionManager({
      storage: {
        read: async () => {
          reads++;
          return record();
        },
        save: async () => {},
        remove: async () => {
          if (fail) throw Object.assign(new Error("fixture"), { code: "EACCES" });
        },
      },
    });
    const id = "f".repeat(64);
    const session = await manager.requireSession(request(id));
    await expect(manager.disconnect(request(id))).rejects.toMatchObject({
      code: "EACCES",
    });
    expect(await manager.sessionFor(request(id))).toBeNull();
    expect(() => manager.assertActive(session)).toThrow();
    expect(session.client.signal.aborted).toBe(true);
    expect(reads).toBe(1);
    fail = false;
    await manager.disconnect(request(id));
  }
});

test("yazma sırası ve silme atomik dosya değiştirme ile korunur; silinen oturum geri oluşmaz", async () => {
  const root = resolve(tmpdir());
  const directory = await mkdtemp(join(root, "pofis-async-sessions-"));
  try {
    const storage = createSessionStorage(directory);
    const id = "a".repeat(64);
    await Promise.all([
      storage.save(id, record()),
      storage.save(id, { ...record(), self: { accountKey: bobAccountKey } }),
    ]);
    expect((await storage.read(id)).self.accountKey).toBe(bobAccountKey);
    await Promise.all([storage.save(id, record()), storage.remove(id)]);
    expect(await storage.read(id)).toBeNull();
    expect(await readdir(directory)).toEqual([]);
    const bad = "b".repeat(64);
    await writeFile(join(directory, `${bad}.json`), "{broken");
    expect(await storage.read(bad)).toBeNull();
    await storage.save(id, record());
    expect((await storage.read(id)).self.accountKey).toBe(aliceAccountKey);
    const expired = "e".repeat(64);
    await storage.save(expired, { ...record(), expiresAt: Date.now() - 1 });
    await storage.pruneExpired(Date.now());
    expect(await storage.read(expired)).toBeNull();
    expect(await readdir(directory)).toEqual([`${id}.json`]);
    expect((await storage.read(id)).self.accountKey).toBe(aliceAccountKey);
    expect(await storage.read("../escape")).toBeNull();

    // Bellek içi aktif oturumlar soğuk dosya temizlik taramasında okunmadan atlanır.
    const activeExpiredId = "1".repeat(64);
    await storage.save(activeExpiredId, { ...record(), expiresAt: Date.now() - 1 });
    await storage.pruneExpired(Date.now(), new Set([activeExpiredId, id]));
    expect((await readdir(directory)).sort()).toEqual([`${activeExpiredId}.json`, `${id}.json`].sort());
  } finally {
    const child = relative(root, directory);
    if (!child || child.startsWith("..") || resolve(root, child) !== directory)
      throw new Error("Invalid fixture directory");
    await rm(directory, { recursive: true, force: true });
  }
});

test("aynı oturumun ilk okumaları birleşir; disk okumasıyla yarışan çıkış geri yüklemeyi iptal eder", async () => {
  let release;
  let reads = 0;
  const pending = new Promise((resolve) => {
    release = resolve;
  });
  const manager = createSessionManager({
    storage: {
      read: async () => {
        reads++;
        return pending;
      },
      save: async () => {},
      remove: async () => {},
    },
  });
  const id = "c".repeat(64);
  const first = manager.sessionFor(request(id));
  const second = manager.sessionFor(request(id));
  await manager.disconnect(request(id));
  release(record());
  expect(await first).toBeNull();
  expect(await second).toBeNull();
  expect(reads).toBe(1);
});

test("pruneExpired mtimeCutoff aşan eski dosyaları okumadan siler, taze geçerli kayıtları korur", async () => {
  const root = resolve(tmpdir());
  const directory = await mkdtemp(join(root, "pofis-async-prune-mtime-"));
  const consoleSpy = (() => {
    const errors = [];
    const original = console.error;
    console.error = (...args) => errors.push(args);
    return { errors, restore: () => { console.error = original; } };
  })();
  try {
    const storage = createSessionStorage(directory);
    const now = Date.now();
    const staleId = "1".repeat(64);
    const recentExpiredId = "2".repeat(64);
    const validId = "3".repeat(64);

    // Eski dosya bozuk JSON bile olsa mtime cutoff sayesinde okunmadan (hata logu basmadan) silinir.
    const stalePath = join(directory, `${staleId}.json`);
    await writeFile(stalePath, "{corrupt-should-not-parse", { mode: 0o600 });
    const oldTime = new Date(now - (SESSION_POLICY.ttlSeconds + 120) * 1000);
    await utimes(stalePath, oldTime, oldTime);

    await storage.save(recentExpiredId, { ...record(), expiresAt: now - 1000 });
    await storage.save(validId, { ...record(), expiresAt: now + 60_000 });

    await storage.pruneExpired(now);
    expect(consoleSpy.errors).toEqual([]);
    expect(await readdir(directory)).toEqual([`${validId}.json`]);
  } finally {
    consoleSpy.restore();
    const child = relative(root, directory);
    if (!child || child.startsWith("..") || resolve(root, child) !== directory)
      throw new Error("Invalid fixture directory");
    await rm(directory, { recursive: true, force: true });
  }
});
