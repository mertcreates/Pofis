import { summaryRecord } from "./recorded-time.js";
import { dateKey, clockSeconds, secondsOf } from "./calendar";
import { targetProgress } from "./progress.js";
import { passageDay } from "./passages.js";

export function dailyRecordState(day) {
  const { record } = summaryRecord(day);
  if (
    record === "recorded" &&
    (!Number.isFinite(day.duration) || day.duration < 0)
  )
    return "uncertain";
  return record;
}

/**
 * @param {object} params
 * @param {any} params.day
 * @param {number} params.dailySeconds
 * @param {boolean} params.isToday
 * @param {Date | number} params.now
 * @param {boolean} [params.stale]
 * @param {readonly any[]} params.passages
 * @param {ReturnType<typeof passageDay>} [params.passage]
 */
export function dailyDurationState({
  day,
  dailySeconds,
  isToday,
  now,
  stale = false,
  passages,
  passage,
}) {
  const record = dailyRecordState(day);
  let fallback = { seconds: null, basis: "unknown" };
  if (record === "recorded") {
    fallback = {
      seconds: day.duration,
      basis: "recorded",
      ...targetProgress(day.duration, dailySeconds),
    };
  }
  if (!["open", "recorded"].includes(record) || !isToday || stale || !now)
    return fallback;
  const resolvedPassage = passage ?? passageDay(passages, day.date, day.date);
  if (!resolvedPassage.hasReliableOpenEntry) return fallback;
  const seconds = liveElapsedSeconds(day.date, day.firstEntry, now);
  if (seconds === null) return fallback;
  if (
    (record === "recorded" && seconds < day.duration) ||
    secondsOf(day.firstEntry) + seconds < resolvedPassage.openEntry
  )
    return fallback;
  return { seconds, basis: "live", ...targetProgress(seconds, dailySeconds) };
}

function liveElapsedSeconds(date, firstEntry, now) {
  const start = secondsOf(firstEntry);
  if (start === null || date !== dateKey(now)) return null;
  const elapsed = clockSeconds(now) - start;
  return elapsed < 0 ? null : elapsed;
}

export function durationTotals(recordedSeconds, duration) {
  const recorded = recordedSeconds ?? 0;
  const total = duration.basis === "live" ? duration.seconds : recorded;
  return { recorded, estimated: Math.max(0, total - recorded), total };
}
