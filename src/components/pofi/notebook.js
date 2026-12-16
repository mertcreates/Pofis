"use client";

import { useMemo, useState } from "react";
import Icon from "../ui-icon.js";
import { formatDateLabel } from "@/domain/time";
import { weekday } from "@/domain/rules/calendar";
import {
  pofiNotebookDates,
  defaultNotebookDate,
} from "@/domain/rules/notebook-calendar";
import { ui } from "@/lib/ui-text.js";

/**
 * @param {{
 *   today: string,
 *   notes?: any[],
 *   initialDate?: string | null,
 * }} props
 */
export default function PofiNotebook({ today, notes, initialDate = null }) {
  const dates = useMemo(
    () =>
      pofiNotebookDates(
        today,
        (notes ?? [])
          .filter((note) => note.id?.startsWith("special:") || weekday(note.date) >= 5)
          .map((note) => note.date),
      ),
    [today, notes],
  );
  const currentDate = defaultNotebookDate(today, dates);
  const startDate = initialDate && dates.includes(initialDate) ? initialDate : currentDate;
  const [selectedDate, setSelectedDate] = useState(startDate);
  const activeDate = dates.includes(selectedDate) ? selectedDate : currentDate;
  const index = dates.indexOf(activeDate);
  const selectedWeekday = weekday(activeDate);
  const copy = ui.pofiRoom;
  const note = notes?.find((item) => item.date === activeDate);
  const isSpecial = Boolean(note?.id?.startsWith("special:"));

  return (
    <div className="pofi-room-notes">
      <article aria-live="polite" aria-atomic="true">
        <div className="pofi-notes-date">
          <time dateTime={activeDate}>
            {formatDateLabel(activeDate, today)} ·{" "}
            {ui.weekdays[selectedWeekday].long}
          </time>
          {(activeDate === currentDate || (isSpecial && note?.theme)) && (
            <span className="pofi-notes-meta">
              {isSpecial && note?.theme && (
                <span className="pofi-notes-special">{note.theme}</span>
              )}
              {activeDate === currentDate && (
                <span>
                  {activeDate === today ? ui.today : copy.latestWeekdayNote}
                </span>
              )}
            </span>
          )}
        </div>
        <p>{note ? note.parts.join("\n\n") : copy.notesUnavailable}</p>
      </article>
      <nav className="pofi-notes-nav" aria-label={copy.notebookNavigation}>
        <button
          type="button"
          disabled={index <= 0}
          onClick={() => setSelectedDate(dates[index - 1])}
        >
          <Icon name="arrow" className="pofi-notes-previous" />
          {copy.previousNote}
        </button>
        <span>
          {index + 1} / {dates.length}
        </span>
        <button
          type="button"
          disabled={index < 0 || index >= dates.length - 1}
          onClick={() => setSelectedDate(dates[index + 1])}
        >
          {copy.nextNote}
          <Icon name="arrow" />
        </button>
      </nav>
    </div>
  );
}
