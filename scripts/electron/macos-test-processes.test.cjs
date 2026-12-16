const { test, expect } = require("bun:test");
const { fixtureProcesses } = require("./macos-test-processes.cjs");
const appPath = "/tmp/pofis test/Applications/Pofis.app";
const main = `${appPath}/Contents/MacOS/Pofis`;
const helper = `${appPath}/Contents/Frameworks/Pofis Helper (Renderer).app/Contents/MacOS/Pofis Helper (Renderer)`;

test("normal çıkış installer ile aynı native isteği tam paket yoluna gönderir", async () => {
  let quitting = false, polls = 0;
  const processes = fixtureProcesses({ appPath, profile: "/tmp/profile", timeoutMs: 1000,
    execute: async (command, args) => {
      if (command !== "/bin/ps") {
        expect(command).toBe("/usr/bin/osascript");
        expect(args).toEqual(["-e",
          "on run argv\nwith timeout of 5 seconds\ntell application (item 1 of argv) to quit\nend timeout\nend run", appPath]);
        quitting = true;
        return {};
      }
      if (!quitting) return { stdout: `10 S ${main}\n11 S ${helper}\n` };
      return { stdout: ++polls === 1 ? `11 S ${helper}\n` : "" };
    },
    kill() { throw new Error("Normal çıkış zorla kapatmamalı."); },
  });
  await processes.close();
  expect(quitting).toBe(true);
  expect(polls).toBe(2);
});

test("native kabul normal kapanış için on beş saniye tanır ve bitmiş süreçleri beklemez", async () => {
  const processes = fixtureProcesses({ appPath, profile: "/tmp/profile",
    execute: async (command, args, options) => {
      expect(command).toBe("/bin/ps");
      expect(args).toEqual(["-ww", "-axo", "pid=,stat=,comm="]);
      expect(options.timeout).toBe(15000);
      return { stdout: `10 Z+ ${main}\n11 Z ${helper}\n` };
    },
  });
  await processes.close();
  expect(await processes.list()).toEqual([]);
});

test("ilk osascript çıkışı sessiz kalsa veya geçici hata verse de ana süreç kapanana kadar yeniler", async () => {
  for (const firstOutcome of ["silent", "error"]) {
    let quitCalls = 0;
    let exited = false;
    const processes = fixtureProcesses({ appPath, profile: "/tmp/profile", timeoutMs: 800, retryMs: 20,
      execute: async command => {
        if (command === "/bin/ps") return { stdout: exited ? "" : `10 S ${main}\n11 S ${helper}\n` };
        expect(command).toBe("/usr/bin/osascript");
        quitCalls++;
        if (quitCalls === 1 && firstOutcome === "error") throw new Error("transient osascript timeout");
        if (quitCalls >= 2) exited = true;
        return {};
      },
      kill() { throw new Error("Yeniden deneme ile kapanış zorla sonlandırmamalı."); },
    });
    await processes.close();
    expect(quitCalls).toBe(2);
    expect(exited).toBe(true);
  }
});

test("takılan fixture temizlenir; diğer kurulumlar ve benzer yollar korunur", async () => {
  const owned = new Map([[10, main], [11, helper]]);
  const others = `20 S /Applications/Pofis.app/Contents/MacOS/Pofis\n` +
    `21 S ${appPath}.other/Contents/MacOS/Pofis\n22 S ${appPath}/Contents/Frameworks/Other Helper\n`;
  const killed = [];
  const processes = fixtureProcesses({ appPath, profile: "/tmp/profile", timeoutMs: 10,
    execute: async command => command === "/bin/ps"
      ? { stdout: [...owned].map(([pid, path]) => `${pid} S ${path}\n`).join("") + others }
      : {},
    kill(pid, signal) { expect(signal).toBe("SIGKILL"); killed.push(pid); owned.delete(pid); },
  });
  await expect(processes.close()).rejects.toThrow("Son gözlenen PID’ler: 10 (ana), 11 (yardımcı)");
  expect(killed).toEqual([]);
  await processes.close({ force: true });
  expect(killed).toEqual([10, 11]);
  expect(await processes.list()).toEqual([]);
});

test.each(["denied", "ignored"])("zorla kapatılamayan fixture temizlik hatasını görünür bırakır: %s", async outcome => {
  const processes = fixtureProcesses({ appPath, profile: "/tmp/profile", timeoutMs: 10,
    execute: async () => ({ stdout: `11 S ${helper}\n` }),
    kill() {
      if (outcome === "denied") throw Object.assign(new Error("permission denied"), { code: "EPERM" });
    },
  });
  await expect(processes.close({ force: true })).rejects.toThrow(outcome === "denied" ? "permission denied" : "kapanmadı");
});
