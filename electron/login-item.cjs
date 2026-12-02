const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const AUTOSTART_FILE = "app.pofis.client.desktop";
const CONTROL_CHAR_RE = /[\x00-\x1f\x7f]/;

function linuxAutostartPath(configHome, env = process.env) {
  const envConfig = typeof env?.XDG_CONFIG_HOME === "string" && path.isAbsolute(env.XDG_CONFIG_HOME)
    ? env.XDG_CONFIG_HOME
    : "";
  const base = configHome || envConfig || path.join(os.homedir(), ".config");
  return path.join(base, "autostart", AUTOSTART_FILE);
}

function formatDesktopExecArg(value) {
  const text = String(value);
  if (CONTROL_CHAR_RE.test(text)) {
    throw new Error("Oturum açılışı komutu geçersiz kontrol karakteri içeriyor.");
  }
  const execEscaped = `"${text.replace(/%/g, "%%").replace(/(["\\$`])/g, "\\$1")}"`;
  // Desktop Entry string values unescape backslashes before Exec parsing.
  return execEscaped.replace(/\\/g, "\\\\");
}

function buildDesktopEntry(execPath, args = []) {
  const execParts = [execPath, ...(Array.isArray(args) ? args : [])].map(formatDesktopExecArg);
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Version=1.0",
    "Name=Pofis",
    `Exec=${execParts.join(" ")}`,
    "Terminal=false",
    "X-GNOME-Autostart-enabled=true",
    "",
  ].join("\n");
}

function createLoginItem({
  platform,
  app,
  execPath = process.execPath,
  args,
  configHome,
  env = process.env,
  fsImpl = fs,
}) {
  const validArgs = Array.isArray(args) && args.length > 0 ? args.map(String) : null;
  if (platform === "darwin" || platform === "win32") {
    return {
      get: () => Boolean(app.getLoginItemSettings().openAtLogin),
      set: enabled => app.setLoginItemSettings({
        openAtLogin: Boolean(enabled),
        ...(platform === "win32" && validArgs ? { args: validArgs } : {}),
      }),
    };
  }
  if (platform === "linux") {
    const file = linuxAutostartPath(configHome, env);
    return {
      get: () => fsImpl.existsSync(file),
      set: enabled => {
        if (enabled) {
          const directory = path.dirname(file);
          const temp = `${file}.${process.pid}.tmp`;
          const entry = buildDesktopEntry(execPath, validArgs || []);
          fsImpl.mkdirSync(directory, { recursive: true });
          try {
            fsImpl.writeFileSync(temp, entry, { mode: 0o600 });
            fsImpl.renameSync(temp, file);
          } catch (error) {
            try { fsImpl.rmSync(temp, { force: true }); } catch {}
            throw error;
          }
        } else {
          fsImpl.rmSync(file, { force: true });
        }
      },
    };
  }
  return null;
}

module.exports = { createLoginItem, linuxAutostartPath, buildDesktopEntry };
