import { dailyDurationState, dailyRecordState } from "./duration.js";
import { passageDay } from "./passages.js";
import { ui } from "../../lib/ui-text.js";

const POFI_THRESHOLDS = Object.freeze({
  tired: 80,
  overworked: 115,
});

export const POFI_ASSETS = Object.freeze({
  idle: "/pofi/states/idle.webp",
  working: "/pofi/states/working.webp",
  break: "/pofi/states/break.webp",
  tired: "/pofi/states/tired.webp",
  completed: "/pofi/states/completed.webp",
  overworked: "/pofi/states/overworked.webp",
  error: "/pofi/states/error.webp",
  meal: "/pofi/pofi-meal.webp",
});

const pofiStates = Object.freeze(
  Object.fromEntries(
    Object.entries(ui.pofi.states).map(([state, copy]) => [
      state,
      Object.freeze({
        state,
        asset: POFI_ASSETS[state] ?? POFI_ASSETS.idle,
        ...copy,
      }),
    ]),
  ),
);

function stateForProgress(progress, { isOpen = false } = {}) {
  if (!progress || !Number.isFinite(progress.percentage)) {
    return isOpen ? "working" : "idle";
  }
  const { percentage, remaining } = progress;
  if (remaining === 0) {
    if (percentage >= POFI_THRESHOLDS.overworked) return "overworked";
    return isOpen ? "working" : "completed";
  }
  if (percentage >= POFI_THRESHOLDS.tired) {
    return "tired";
  }
  return "working";
}

function resolveBreakContext({ passages, passage = undefined, day, today, isToday }) {
  const resolved =
    passage ??
    (Array.isArray(passages) && day?.date
      ? passageDay(passages, day.date, today ?? day.date)
      : null);
  if (!resolved) {
    return { invalid: false, onBreak: false, passage: null };
  }
  const invalid = resolved.issues.some((issue) => issue.kind === "invalid-record");
  if (invalid) {
    return { invalid: true, onBreak: false, passage: resolved };
  }
  const onBreak =
    Boolean(isToday) &&
    resolved.openEntry === null &&
    resolved.intervals.length > 0;
  return { invalid: false, onBreak, passage: resolved };
}

/**
 * @param {string} state
 * @param {Partial<{state: string, asset: string, title: string, message: string, percentage: number, basis: 'recorded' | 'live'}>} overrides
 * @returns {{state: string, asset: string, title: string, message: string, percentage?: number, basis?: 'recorded' | 'live'}}
 */
function buildResult(state, overrides = {}) {
  const base = pofiStates[state] ?? pofiStates.idle;
  return {
    ...base,
    percentage: undefined,
    basis: undefined,
    ...overrides,
  };
}

/**
 * @param {object} params
 * @param {any} params.day
 * @param {number} params.dailySeconds
 * @param {boolean} params.workingDay
 * @param {boolean} params.isToday
 * @param {Date | number} params.now
 * @param {readonly any[]} params.passages
 * @param {string} [params.today]
 * @param {boolean} [params.stale]
 * @param {ReturnType<typeof passageDay>} [params.passage]
 * @param {ReturnType<typeof dailyDurationState>} [params.progress]
 */
export function pofiNote({
  day,
  dailySeconds,
  workingDay,
  isToday,
  now,
  passages,
  today,
  stale = false,
  passage = undefined,
  progress = undefined,
}) {
  const record = dailyRecordState(day);
  const breakContext = resolveBreakContext({ passages, passage, day, today, isToday });

  if (
    record === "uncertain" ||
    (!isToday && record === "open") ||
    breakContext.invalid
  ) {
    return buildResult("error");
  }

  if (!workingDay) {
    return buildResult("idle", {
      title: ui.pofi.nonWorkingTitle,
      message: ui.pofi.nonWorking,
    });
  }

  if (record === "empty") {
    return buildResult("idle");
  }

  const resolvedProgress =
    progress ??
    dailyDurationState({
      day,
      dailySeconds,
      isToday,
      now,
      stale,
      passages,
      passage:
        (today ?? day?.date) === day?.date
          ? (breakContext.passage ?? undefined)
          : undefined,
    });

  if (resolvedProgress?.basis === "recorded") {
    const { percentage, remaining } = resolvedProgress;
    if (remaining === 0) {
      const state = stateForProgress(resolvedProgress, { isOpen: false });
      return buildResult(state, {
        percentage,
        basis: "recorded",
      });
    }

    if (breakContext.onBreak) {
      return buildResult("break", {
        percentage,
        basis: "recorded",
      });
    }

    const state = stateForProgress(resolvedProgress, { isOpen: false });
    return buildResult(state, {
      percentage,
      basis: "recorded",
    });
  }

  if (resolvedProgress?.basis === "live") {
    const { percentage, remaining } = resolvedProgress;
    const state = stateForProgress(resolvedProgress, { isOpen: true });
    if (remaining === 0 && state === "working") {
      return buildResult(state, {
        percentage,
        basis: "live",
        title: "",
        message: ui.pofi.staying,
      });
    }

    return buildResult(state, {
      percentage,
      basis: "live",
    });
  }

  return buildResult("working");
}
