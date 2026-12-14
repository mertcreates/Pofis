import { addDays, dateKey, sourceTimestamp } from "@/domain/rules/calendar";

export type ClockCadence = "second" | "minute" | "day";

export function needsSecondTick(
  day: {
    liveSeconds: number | null;
    intervals: readonly { entry: number | null; exit: number | null; unmatched?: boolean }[];
  } | undefined,
  at: number,
): boolean {
  if (!day) return false;
  if (day.liveSeconds !== null) return true;
  return day.intervals.some(
    interval => interval.entry !== null && interval.exit === null && !interval.unmatched && interval.entry > at,
  );
}

export function startClock(onTick: (now: number) => void, cadence: ClockCadence, {
  now = Date.now,
  setTimer = setTimeout,
  clearTimer = clearTimeout,
  isVisible = () => document.visibilityState === "visible",
} = {}) {
  let timer: ReturnType<typeof setTimeout>;
  let stopped = false;

  function wake() {
    if (stopped) return;
    clearTimer(timer);
    if (!isVisible()) return;
    const at = now();
    onTick(at);
    const delay = cadence === "second" ? 1000
      : cadence === "minute" ? (60_000 - (at % 60_000)) + 20
      : sourceTimestamp(addDays(dateKey(at), 1), "00:00:00")! - at;
    timer = setTimer(wake, delay);
  }
  wake();
  return {
    wake,
    stop() {
      stopped = true;
      clearTimer(timer);
    },
  };
}
