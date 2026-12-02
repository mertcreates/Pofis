"use client";

import Icon from "../ui-icon.js";
import PofiIdle from "./idle";
import type { PofiMomentId, PofiMomentRecord } from "@/domain/rules/pofi-moments";
import { formatDateLabel, weekLabel } from "@/domain/time";
import { product, ui } from "@/lib/ui-text.js";

function momentNote(id: PofiMomentId, detail: string): string {
  const item = ui.pofiRoom.moments.items[id];
  return typeof item.note === "function" ? item.note(detail) : item.note;
}

export function PofiMoments({
  moments,
  today,
  onOpenRhythm,
}: {
  moments: readonly PofiMomentRecord[];
  today: string;
  onOpenRhythm?: () => void;
}) {
  const copy = ui.pofiRoom.moments;

  if (moments.length === 0) {
    return (
      <div className="pofi-moments-empty">
        <PofiIdle width={88} height={88} alt={product.mascotName} />
        <div className="pofi-moments-empty-copy">
          <h3>{copy.emptyTitle}</h3>
          <p>{copy.emptyNote}</p>
        </div>
        {onOpenRhythm && (
          <div className="pofi-moments-empty-actions">
            <button
              type="button"
              className="pofi-moments-scan"
              onClick={onOpenRhythm}
            >
              <Icon name="bars" />
              {copy.scanAction}
            </button>
            <small>{copy.scanHint}</small>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="pofi-moments-view">
      <div className="pofi-moments-grid">
        {moments.map((moment) => {
          const entry = ui.pofiRoom.moments.items[moment.id];
          const count = moment.occurrences.length;
          return (
            <article key={moment.id} className="pofi-moment-card">
              <div className="pofi-moment-top">
                <h3>{entry.title}</h3>
                <span className="pofi-moment-detail">{moment.detail}</span>
              </div>
              <p className="pofi-moment-note">{momentNote(moment.id, moment.detail)}</p>
              <p className="pofi-moment-meta">
                <time dateTime={moment.date}>
                  {moment.id === "exact-target-week"
                    ? weekLabel(moment.date, true, today)
                    : formatDateLabel(moment.date, today)}
                </time>
                {moment.id !== "earliest-entry" && count > 1 && (
                  <span> · {copy.occurrences(count)}</span>
                )}
              </p>
            </article>
          );
        })}
      </div>
      <div className="pofi-moments-footer">
        <span>{copy.footerNote(moments.length, Object.keys(copy.items).length)}</span>
        {onOpenRhythm && (
          <button
            type="button"
            className="text-button pofi-moments-scan-link"
            onClick={onOpenRhythm}
          >
            {copy.scanAction}
          </button>
        )}
      </div>
    </div>
  );
}
