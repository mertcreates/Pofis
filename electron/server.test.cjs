const { test, expect } = require("bun:test");
const { EventEmitter } = require("node:events");
const { mkdtemp, copyFile, rm } = require("node:fs/promises");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { createServer } = require("node:net");
const { createDesktopServer } = require("./server.cjs");

async function fixture(mode, run, { timeoutMs = 1800, stopTimeoutMs = 200 } = {}) {
  const root = await mkdtemp(join(tmpdir(), "pofis-desktop-test-"));
  await copyFile(join(__dirname, "fixtures", "next.cjs"), join(root, "server.js"));
  const probe = createServer();
  await new Promise(resolve => probe.listen(0, "127.0.0.1", resolve));
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  const exits = [];
  const fork = (_entry, args, options) => {
    const emitter = new EventEmitter();
    const proc = Bun.spawn([process.execPath, join(root, "server.js"), ...args], {
      cwd: options.cwd, env: { ...options.env, POFIS_DESKTOP_TEST_MODE: mode },
      stdin: "ignore", stdout: "ignore", stderr: "ignore", windowsHide: true, ipc() {},
    });
    emitter.pid = proc.pid;
    emitter.postMessage = message => { try { proc.send(message); } catch {} };
    emitter.kill = signal => { try { proc.kill(signal); } catch {} };
    proc.exited.then(code => emitter.emit("exit", code));
    return emitter;
  };
  const options = { root, fork, sessionDirectory: join(root, "sessions"), planDirectory: join(root, "work-plans"), port,
    timeoutMs, stopTimeoutMs, onUnexpectedExit: error => exits.push(error) };
  const server = createDesktopServer(options);
  try { await run({ server, options, exits }); }
  finally {
    await server.stop();
    await rm(root, { recursive: true, force: true });
  }
}

test.concurrent("hazır olmayı bekler; yalnız kendi sunucusunu açar ve kapatır", () => fixture("ok", async ({ server, options, exits }) => {
  const origin = await server.start();
  const response = await fetch(`${origin}/api/health`);
  const body = await response.json();
  expect(body.directory).toBe(options.sessionDirectory);
  expect(body.planDirectory).toBe(options.planDirectory);
  await Promise.all([server.stop(), server.stop()]);
  expect(() => process.kill(body.pid, 0)).toThrow();
  expect(exits).toEqual([]);
}));

test.concurrent.each(["exit", "hang", "wrong-token"])("başarısız açılışı reddeder: %s", mode =>
  fixture(mode, async ({ server }) => {
    await expect(server.start()).rejects.toThrow(mode === "exit" ? "23" : "hazır olmadı");
  }, { timeoutMs: mode === "exit" ? 1800 : 250 }));

test.concurrent("dolu portta boş port seçer; başka sürece bağlanmaz veya onu kapatmaz", () => fixture("ok", async ({ server, options }) => {
  const occupied = createServer();
  await new Promise(resolve => occupied.listen(options.port, "127.0.0.1", resolve));
  try {
    const origin = await server.start();
    expect(new URL(origin).port).not.toBe(String(options.port));
    expect(await server.isHealthy()).toBe(true);
    await server.stop();
    expect(occupied.listening).toBe(true);
  } finally { await new Promise(resolve => occupied.close(resolve)); }
}));

test.concurrent("başlamadan iptal edildiğinde sunucu oluşturmaz", () => fixture("ok", async ({ server }) => {
  await server.stop();
  await expect(server.start()).rejects.toThrow("iptal");
}));

test.concurrent("çalışan sunucunun beklenmedik kapanışını bildirir", () => fixture("ok", async ({ server, exits }) => {
  const origin = await server.start();
  const body = await (await fetch(`${origin}/api/health`)).json();
  process.kill(body.pid);
  for (let attempt = 0; attempt < 75 && !exits.length; attempt++) await Bun.sleep(20);
  expect(exits).toHaveLength(1);
  expect(exits[0].message).toContain("Pofis sunucusu kapandı");
}));

test.concurrent("eksik standalone sunucu için uygulanabilir hata verir", () => fixture("ok", async ({ options }) => {
  await rm(join(options.root, "server.js"));
  await expect(createDesktopServer(options).start()).rejects.toThrow("Pofis sunucu dosyaları bulunamadı");
}));

test.concurrent("kapanış mesajını ve SIGTERM'i yok sayan sunucuyu zorla kapatır", () => fixture("stubborn", async ({ server }) => {
  const origin = await server.start();
  const body = await (await fetch(`${origin}/api/health`)).json();
  await server.stop();
  expect(() => process.kill(body.pid, 0)).toThrow();
}), 15000);
