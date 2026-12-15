const { readFileSync, writeFileSync, renameSync, mkdirSync, rmSync } = require("node:fs");
const { dirname } = require("node:path");

// The target exit is computed by the existing notification/report engine.
const ISTANBUL_FIXED_OFFSET_MS = 3 * 3600_000;
const ISTANBUL_FIXED_FROM_MS = Date.UTC(2016, 9, 30, 0, 0, 0);
const istanbulDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit",
});
const istanbulClock = new Intl.DateTimeFormat("tr-TR", {
  timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
const pad2 = value => (value < 10 ? `0${value}` : String(value));
function dateKey(now) {
  if (Number.isFinite(now) && now >= ISTANBUL_FIXED_FROM_MS) {
    const d = new Date(now + ISTANBUL_FIXED_OFFSET_MS);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  }
  const parts = istanbulDate.formatToParts(now);
  const part = type => parts.find(item => item.type === type).value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
function formatIstanbulClock(at) {
  if (Number.isFinite(at) && at >= ISTANBUL_FIXED_FROM_MS) {
    const sec = Math.floor((at + ISTANBUL_FIXED_OFFSET_MS) / 1000);
    const minute = Math.floor(sec / 60) % 60;
    const hour = Math.floor(sec / 3600) % 24;
    return `${pad2(hour)}:${pad2(minute)}`;
  }
  return istanbulClock.format(at);
}
function formatTrayCountdown(goal, now = Date.now()) {
  if (!goal || !Number.isFinite(goal.at) || goal.date !== dateKey(now)) return "";
  const remaining = goal.at - now;
  const minutes = Math.ceil(Math.abs(remaining) / 60000);
  const hours = Math.floor(minutes / 60);
  const clock = `${hours}:${String(minutes % 60).padStart(2, "0")}`;
  return remaining < 0 ? `+${clock}` : clock;
}
function formatDurationMinutes(minutes) {
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (hours > 0 && remainder > 0) return `${hours} sa ${remainder} dk`;
  if (hours > 0) return `${hours} sa`;
  return `${remainder} dk`;
}
function formatTrayTooltip(goal, fallback, now = Date.now()) {
  if (!goal || !Number.isFinite(goal.at) || goal.date !== dateKey(now)) return fallback;
  const exitClock = formatIstanbulClock(goal.at);
  const remaining = goal.at - now;
  if (remaining > 0) {
    return `Pofis · Çıkış ${exitClock} · ${formatDurationMinutes(Math.ceil(remaining / 60000))} kaldı`;
  }
  const overMinutes = Math.floor(Math.abs(remaining) / 60000);
  if (overMinutes === 0) return `Pofis · Çıkış ${exitClock} · Hedef tamamlandı`;
  return `Pofis · Çıkış ${exitClock} · +${formatDurationMinutes(overMinutes)}`;
}
function createJsonPreference(file, { defaultValue, parse, normalize, serialize, invalidWarning }) {
  let current = defaultValue;
  try {
    const parsed = parse(JSON.parse(readFileSync(file, "utf8")));
    if (parsed !== undefined) current = parsed;
  } catch (error) {
    // Preserve an unreadable file; an absent or malformed preference uses the default.
    if (error.code !== "ENOENT") console.warn(invalidWarning);
  }
  return {
    get: () => current,
    set(value) {
      const next = normalize(value);
      if (next === undefined) return;
      const temp = `${file}.${process.pid}.tmp`;
      mkdirSync(dirname(file), { recursive: true });
      try {
        writeFileSync(temp, JSON.stringify(serialize(next)), { mode: 0o600 });
        renameSync(temp, file);
        current = next;
      } catch (error) {
        try { rmSync(temp, { force: true }); } catch {}
        throw error;
      }
    },
  };
}
function createMenuClockPreference(file) {
  return createJsonPreference(file, {
    defaultValue: true,
    parse: saved => (typeof saved.enabled === "boolean" ? saved.enabled : undefined),
    normalize: value => Boolean(value),
    serialize: enabled => ({ enabled }),
    invalidWarning: "Pofis menü çubuğu tercihi okunamadı.",
  });
}
module.exports = { dateKey, formatTrayCountdown, formatTrayTooltip, createJsonPreference, createMenuClockPreference };
