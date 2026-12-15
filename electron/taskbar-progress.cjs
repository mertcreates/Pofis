const { dateKey, createJsonPreference } = require("./menu-clock.cjs");

const TASKBAR_PROGRESS_MODES = ["off", "daily", "weekly"];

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
  return createJsonPreference(file, {
    defaultValue: "off",
    parse: saved => (TASKBAR_PROGRESS_MODES.includes(saved?.mode) ? saved.mode : undefined),
    normalize: value => (TASKBAR_PROGRESS_MODES.includes(value) ? value : undefined),
    serialize: mode => ({ mode }),
    invalidWarning: "Pofis görev çubuğu ilerleme tercihi okunamadı.",
  });
}

module.exports = { TASKBAR_PROGRESS_MODES, computeTaskbarProgress, createTaskbarProgressPreference };
