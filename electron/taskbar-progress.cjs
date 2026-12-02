const { readFileSync, writeFileSync, renameSync, mkdirSync, rmSync } = require("node:fs");
const { dirname } = require("node:path");

const TASKBAR_PROGRESS_MODES = ["off", "daily", "weekly"];
const istanbulDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit",
});

function dateKey(now) {
  const parts = istanbulDate.formatToParts(now);
  const part = type => parts.find(item => item.type === type).value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

function computeTaskbarProgress(snapshot, mode, now = Date.now()) {
  if (mode !== "daily" && mode !== "weekly") return -1;
  if (!snapshot || snapshot.date !== dateKey(now)) return -1;
  const elapsed = snapshot.running && Number.isFinite(snapshot.snapshotAt)
    ? Math.max(0, (now - snapshot.snapshotAt) / 1000)
    : 0;
  const rawSeconds = mode === "daily" ? snapshot.dailySeconds : snapshot.weeklySeconds;
  const goalSeconds = mode === "daily" ? snapshot.dailyGoalSeconds : snapshot.weeklyTargetSeconds;
  if (typeof rawSeconds !== "number" || !Number.isFinite(rawSeconds) ||
      typeof goalSeconds !== "number" || !Number.isFinite(goalSeconds) || goalSeconds <= 0) {
    return -1;
  }
  const ratio = Math.min(1, Math.max(0, (rawSeconds + elapsed) / goalSeconds));
  return Math.round(ratio * 100) / 100;
}

function createTaskbarProgressPreference(file) {
  let mode = "off";
  try {
    const saved = JSON.parse(readFileSync(file, "utf8"));
    if (TASKBAR_PROGRESS_MODES.includes(saved?.mode)) mode = saved.mode;
  } catch (error) {
    if (error.code !== "ENOENT") console.warn("Pofis görev çubuğu ilerleme tercihi okunamadı.");
  }
  return {
    get: () => mode,
    set(value) {
      if (!TASKBAR_PROGRESS_MODES.includes(value)) return;
      const temp = `${file}.${process.pid}.tmp`;
      mkdirSync(dirname(file), { recursive: true });
      try {
        writeFileSync(temp, JSON.stringify({ mode: value }), { mode: 0o600 });
        renameSync(temp, file);
        mode = value;
      } catch (error) {
        try { rmSync(temp, { force: true }); } catch {}
        throw error;
      }
    },
  };
}

module.exports = { TASKBAR_PROGRESS_MODES, computeTaskbarProgress, createTaskbarProgressPreference };
