const { expect, test } = require("bun:test");
const { existsSync, mkdtempSync, readFileSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { buildDesktopEntry, createLoginItem, linuxAutostartPath } = require("./login-item.cjs");

test("darwin ve win32 oturum açılışı tercihi Electron login ayarlarına bağlanır", () => {
  for (const platform of ["darwin", "win32"]) {
    let openAtLogin = false;
    const calls = [];
    const app = {
      getLoginItemSettings: () => ({ openAtLogin }),
      setLoginItemSettings: next => {
        calls.push(next);
        openAtLogin = next.openAtLogin;
      },
    };
    const item = createLoginItem({ platform, app });
    expect(item.get()).toBe(false);
    item.set(true);
    expect(item.get()).toBe(true);
    item.set(false);
    expect(item.get()).toBe(false);
    expect(calls).toEqual([{ openAtLogin: true }, { openAtLogin: false }]);
  }
});

test("Linux oturum açılışı XDG autostart desktop dosyasını oluşturur ve kaldırır", () => {
  const folder = mkdtempSync(join(tmpdir(), "pofis-login-item-"));
  try {
    const item = createLoginItem({
      platform: "linux",
      app: {},
      execPath: "/opt/Pofis Test/pofis",
      configHome: folder,
    });
    const desktopFile = linuxAutostartPath(folder);
    expect(item.get()).toBe(false);
    item.set(true);
    expect(item.get()).toBe(true);
    expect(existsSync(desktopFile)).toBe(true);
    const content = readFileSync(desktopFile, "utf8");
    expect(content).toContain("Name=Pofis");
    expect(content).toContain('Exec="/opt/Pofis Test/pofis"');
    expect(content).toContain("X-GNOME-Autostart-enabled=true");
    item.set(false);
    expect(item.get()).toBe(false);
    expect(existsSync(desktopFile)).toBe(false);

    // Kontrol karakterleri ve göreli XDG_CONFIG_HOME reddedilir; % ve kaçışlar korunur.
    expect(() => buildDesktopEntry("/opt/pofis\nName=Evil")).toThrow();
    const escaped = buildDesktopEntry("/opt/foo%u$bar/pofis", ["--user-data-dir=/tmp/profile"]);
    expect(escaped).toContain('Exec="/opt/foo%%u\\\\$bar/pofis" "--user-data-dir=/tmp/profile"');
    expect(linuxAutostartPath(undefined, { XDG_CONFIG_HOME: "relative/path" })).not.toContain("relative");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
