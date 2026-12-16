import { memo, useEffect, useRef } from "react";
import { clockSurpriseAt } from "@/domain/rules/pofi-surprises";
import { discoverClockSurpriseMoment, type PofiMomentRecord } from "@/domain/rules/pofi-moments";
import { product, ui } from "@/lib/ui-text.js";
import { type DayReport } from "@/domain/attendance";
import { formatClock } from "@/domain/time";
import PofiIdle from "../pofi/idle";
type SpecialNoteHint = { date: string; theme?: string } | null;
type Props = {
  day: DayReport;
  now: number;
  specialNote?: SpecialNoteHint;
  onOpen: () => void;
  onOpenNotes?: () => void;
  onMomentDiscovered?: (moments: PofiMomentRecord[]) => void;
};
function arePofiPanelPropsEqual(prev: Props, next: Props): boolean {
  return (
    prev.now === next.now &&
    prev.onOpen === next.onOpen &&
    prev.onOpenNotes === next.onOpenNotes &&
    prev.onMomentDiscovered === next.onMomentDiscovered &&
    prev.specialNote?.date === next.specialNote?.date &&
    prev.specialNote?.theme === next.specialNote?.theme &&
    prev.day.source.pofi.state === next.day.source.pofi.state &&
    prev.day.source.pofi.title === next.day.source.pofi.title &&
    prev.day.source.pofi.message === next.day.source.pofi.message &&
    prev.day.source.pofi.basis === next.day.source.pofi.basis &&
    prev.day.source.pofi.asset === next.day.source.pofi.asset
  );
}
export const PofiPanel = memo(function PofiPanel({
  day,
  now,
  specialNote = null,
  onOpen,
  onOpenNotes,
  onMomentDiscovered,
}: Props) {
  const minuteNow = Math.floor(now / 60_000) * 60_000;
  const pofiText = day.source.pofi;
  const surprise = clockSurpriseAt(minuteNow);
  const lastSurpriseKey = useRef<string | null>(null);
  useEffect(() => {
    if (!onMomentDiscovered || pofiText.state === "error") return;
    const moment = discoverClockSurpriseMoment(minuteNow);
    if (!moment) return;
    const key = moment.occurrences[0] ?? `${moment.date}:${moment.detail}`;
    if (lastSurpriseKey.current === key) return;
    lastSurpriseKey.current = key;
    onMomentDiscovered([moment]);
  }, [minuteNow, pofiText.state, onMomentDiscovered]);
  const surpriseMessage = surprise === "sequence"
    ? ui.pofi.clockSurprises.sequence(formatClock(minuteNow, false))
    : surprise ? ui.pofi.clockSurprises[surprise] : null;
  const pofiMessage = surpriseMessage && pofiText.state !== "error"
    ? surpriseMessage : pofiText.message;
  const message = pofiText.basis === "live" && pofiText.title
    ? `${pofiText.title} ${pofiMessage}` : pofiMessage;
  return (
    <section className="dashboard-card pofi-panel" data-state={pofiText.state}>
      <header className="panel-heading">
        <h2>{product.mascotName}</h2>
      </header>
      <div className="pofi-content">
        <div className="pofi-stage">
          <button
            className="pofi-trigger"
            type="button"
            aria-haspopup="dialog"
            onClick={onOpen}
            aria-label={ui.pofiRoom.open}
            onKeyDown={(event) => {
              if (event.repeat) event.preventDefault();
            }}
          >
            {pofiText.state === "idle" ? (
              <PofiIdle
                className="pofi-hero"
                alt=""
                width={152}
                height={152}
                fetchPriority="high"
              />
            ) : (
              <img
                src={day.source.pofi.asset}
                className="pofi-hero"
                alt=""
                width={156}
                height={156}
                fetchPriority="high"
              />
            )}
          </button>
        </div>
        <div className="pofi-message">
          {pofiText.basis !== "live" && <p className="pofi-message-title">{pofiText.title}</p>}
          <p className="pofi-message-copy">{message}</p>
          {specialNote && pofiText.state !== "error" && (
            <button
              type="button"
              className="text-button pofi-special-cue"
              onClick={onOpenNotes ?? onOpen}
            >
              {specialNote.theme
                ? ui.pofi.specialNoteCue(specialNote.theme)
                : ui.pofi.specialNoteFallback}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}, arePofiPanelPropsEqual);
