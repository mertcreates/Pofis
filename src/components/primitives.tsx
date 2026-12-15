"use client";

import { durationClock, durationParts, durationText } from "@/domain/time";
import { durationSegments } from "@/domain/rules/progress.js";
import { ui } from "@/lib/ui-text.js";

export function Duration({ seconds }: { seconds: number | null }) {
  if (seconds === null) return <span className="empty-value">{ui.time.empty}</span>;
  const p = durationParts(seconds);
  return (
    <time
      className="duration"
      title={durationClock(seconds)}
      aria-label={durationText(seconds)}
    >
      {p.hours > 0 && <>{p.hours} <small>{ui.units.hour}</small></>}
      {p.minutes > 0 && <>{p.hours > 0 && " "}{p.minutes} <small>{ui.units.minute}</small></>}
      {p.seconds > 0 && (
        <span className="duration-seconds">
          {(p.hours > 0 || p.minutes > 0) && " "}
          {p.seconds} {ui.units.second}
        </span>
      )}
      {p.hours === 0 && p.minutes === 0 && p.seconds === 0 && <>0 <small>{ui.units.second}</small></>}
    </time>
  );
}

export function DurationTrack({
  recorded,
  estimated = 0,
  total,
  target = null,
}: {
  recorded: number;
  estimated?: number;
  total?: number;
  target?: number | null;
}) {
  const segments = durationSegments({ recorded, estimated, total, target });
  return (
    <span
      aria-hidden="true"
      className="duration-track"
    >
      <span
        className="duration-track-recorded"
        style={{ width: `${segments.recorded * 100}%` }}
      />
      <span
        className="duration-track-estimated"
        style={{ width: `${segments.estimated * 100}%` }}
      />
      {segments.target !== null && (
        <span
          className="duration-track-target"
          style={{ left: `${segments.target * 100}%` }}
        />
      )}
    </span>
  );
}
