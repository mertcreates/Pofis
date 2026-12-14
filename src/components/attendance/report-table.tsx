"use client";
import { memo, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import Icon from "../ui-icon.js";
import { ui } from "@/lib/ui-text.js";
import type { DayReport } from "@/domain/attendance";
import { weekday } from "@/domain/rules/calendar";
import { publicHolidayForDate } from "@/domain/rules/public-holidays";
import { WORKING_DAY_COUNT } from "@/domain/rules/work-plan";
import {
  durationText,
  formatClock,
  formatDate,
} from "@/domain/time";
import { stateLabel } from "./labels";
import { RawPassages } from "./records";

export type ReportTableHandle = { openDay: (date: string) => void };
type DayRowHandle = { open: () => void };

const DayRow = memo(function DayRow({
  day,
  target,
  working,
  today,
  compact,
  onLeave,
  halfLeave,
  canToggleLeave,
  planBusy,
  onToggleLeave,
  ref,
}: {
  day: DayReport;
  target: number | null;
  working: boolean;
  today: string;
  compact: boolean;
  onLeave: boolean;
  halfLeave: boolean;
  canToggleLeave: boolean;
  planBusy: boolean;
  onToggleLeave?: (date: string, leave: boolean) => void;
  ref: Ref<DayRowHandle>;
}) {
  const [expanded, setExpanded] = useState(false);
  const [detailsLoaded, setDetailsLoaded] = useState(false);
  const row = useRef<HTMLElement>(null);
  useImperativeHandle(ref, () => ({
    open() {
      if (day.date > today || !row.current) return;
      setExpanded(true);
      setDetailsLoaded(true);
      if (row.current instanceof HTMLDetailsElement) row.current.open = true;
      const target = row.current.querySelector<HTMLElement>("summary, .report-day-toggle, .report-inline-leave-btn, .report-inline-leave") ?? row.current;
      target.focus({ preventScroll: true });
      row.current.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    },
  }), [day.date, today]);
  const id = `day-passages-${day.date}`;
  const label = formatDate(day.date);
  const weekdayLong = formatDate(day.date, { weekday: "long" });
  const dayFullName = `${label} ${weekdayLong}`;
  const holiday = publicHolidayForDate(day.date);
  const fullHolidayLeave = onLeave && holiday?.kind === "full";
  const halfHolidayLabel = halfLeave && holiday?.kind === "half"
    ? `${holiday.name} · ${ui.planner.halfPublicHoliday}`
    : ui.planner.halfLeave;
  if (onLeave || day.date > today) {
    const statusText = onLeave
      ? (fullHolidayLeave ? `${holiday!.name} · ${ui.planner.publicHoliday}` : ui.planner.onLeave)
      : ui.reportFutureDay;
    const content = <div className="report-future-day">
      <span className="report-accordion-date">{label} <small>{weekdayLong}</small></span>
      <span className="report-future-actions">
        <span className="report-status">{statusText}</span>
        {onLeave && canToggleLeave && onToggleLeave && (
          <button
            type="button"
            className="report-inline-leave"
            aria-label={ui.planner.removeLeaveForDate(dayFullName)}
            disabled={planBusy}
            onClick={() => onToggleLeave(day.date, false)}
          >
            {fullHolidayLeave ? ui.planner.openWorkday : ui.planner.removeLeave}
          </button>
        )}
      </span>
    </div>;
    return compact
      ? <div ref={node => { row.current = node; }} tabIndex={-1} className="report-accordion-day future-row">{content}</div>
      : <tr ref={node => { row.current = node; }} tabIndex={-1} className="future-row"><th colSpan={6} className="report-future-cell">{content}</th></tr>;
  }
  const hasDetails = day.records.length > 0 || day.state === "uncertain" || day.recordIssues.length > 0;
  const canMarkMissingLeave = canToggleLeave && !!onToggleLeave && !hasDetails && day.date < today && day.state === "missing";
  const detailLabel = day.records.length > 0 ? ui.recordsForDate(label) : ui.recordStatus;
  const delta =
    (working || day.state === "recorded") &&
    day.state !== "uncertain" &&
    target !== null &&
    day.recordedSeconds !== null
      ? day.recordedSeconds - target
      : null;
  const difference = delta === null
    ? ui.emptyValue
    : delta === 0
      ? ui.targetEqual
      : `${durationText(Math.abs(delta))} ${delta > 0 ? "fazla" : "eksik"}`;
  if (compact && canMarkMissingLeave) {
    return (
      <div ref={node => { row.current = node; }} tabIndex={-1} className="report-accordion-day report-missing-row">
        <div className="report-future-day">
          <span className="report-accordion-date">
            {label} <small>{weekdayLong}</small>
          </span>
          <span className="report-future-actions">
            <span className="report-status">{stateLabel(day, false)}</span>
            <button
              type="button"
              className="report-inline-leave-btn"
              aria-label={ui.planner.markLeaveForDate(dayFullName)}
              disabled={planBusy}
              onClick={() => onToggleLeave!(day.date, true)}
            >
              {ui.planner.markLeave}
            </button>
          </span>
        </div>
      </div>
    );
  }
  if (compact) {
    const live = day.liveSeconds !== null;
    const seconds = live ? day.source.total : day.recordedSeconds;
    return (
      <details ref={node => { row.current = node; }} className={`report-accordion-day${day.date === today ? " is-today" : ""}`}
        onToggle={event => { if (event.currentTarget.open) setDetailsLoaded(true); }}>
        <summary>
          <span className="report-accordion-heading">
            <span className="report-accordion-date">
              {label}{" "}
              <small>
                {weekdayLong}
                {day.date === today && <> · {ui.today}</>}
                {halfLeave && <> · {holiday?.kind === "half" ? holiday.name : ui.planner.halfLeave}</>}
              </small>
            </span>
            <span className="report-accordion-clocks">
              <span>{ui.firstEntry}{" "}<time>{formatClock(day.firstEntry)}</time></span>
              <span>{ui.lastExit}{" "}<time>{formatClock(day.lastExit)}</time></span>
            </span>
          </span>
          <span className="report-accordion-total"><span className="report-duration">{seconds === null ? ui.emptyValue : durationText(seconds)}</span><small>{live ? ui.live : ui.recordedTime}</small></span>
          <Icon name="chevron-down" />
        </summary>
        <div className="report-accordion-detail">
          <dl className="report-day-facts">
            <div><dt>{ui.recordedTime}</dt><dd>{day.recordedSeconds === null ? ui.emptyValue : durationText(day.recordedSeconds)}</dd></div>
            <div><dt>{ui.targetDifference}</dt><dd>{difference}</dd></div>
            <div><dt>{ui.recordStatus}</dt><dd>{stateLabel(day)}{halfLeave && <small>{halfHolidayLabel}</small>}{!working && day.records.length > 0 && <small>{ui.nonWorkingDay}</small>}</dd></div>
          </dl>
          {detailsLoaded && day.records.length > 0 && <div className="day-passages"><h3>{ui.recordsForDate(label)}</h3><RawPassages day={day} /></div>}
        </div>
      </details>
    );
  }
  return (
    <>
      <tr
        ref={node => { row.current = node; }} tabIndex={-1}
        className={day.date === today ? "today-row" : ""}
      >
        <th scope="row">
          <div className="report-day">
            <div>
              <span>{label}</span>
              <small>
                {weekdayLong}
                {day.date === today && <> · {ui.today}</>}
              </small>
            </div>
            {hasDetails && (
              <button
                type="button"
                className="report-day-toggle"
                aria-expanded={expanded}
                aria-controls={id}
                aria-label={detailLabel}
                onClick={() => setExpanded(!expanded)}
              >
                <span>{day.records.length > 0 ? ui.passageCount(day.records.length) : ui.recordStatus}</span>
                <Icon name="chevron-down" />
              </button>
            )}
          </div>
        </th>
        <td data-label={ui.firstEntry}>{formatClock(day.firstEntry)}</td>
        <td data-label={ui.lastExit}>{formatClock(day.lastExit)}</td>
        <td className="report-duration" data-label={ui.recordedTime}>
          {day.recordedSeconds === null
            ? ui.emptyValue
            : durationText(day.recordedSeconds)}
        </td>
        <td className="report-difference" data-label={ui.targetDifference}>
          {difference}
        </td>
        <td data-label={ui.recordStatus}>
          <div className="report-status-cell">
            <span className="report-status">{stateLabel(day, false)}</span>
            {halfLeave && <small>{halfHolidayLabel}</small>}
            {!working && day.records.length > 0 && (
              <small>{ui.nonWorkingDay}</small>
            )}
            {canMarkMissingLeave && (
              <button
                type="button"
                className="report-inline-leave-btn"
                aria-label={ui.planner.markLeaveForDate(dayFullName)}
                disabled={planBusy}
                onClick={() => onToggleLeave!(day.date, true)}
              >
                {ui.planner.markLeave}
              </button>
            )}
          </div>
        </td>
      </tr>
      {hasDetails && (
        <tr className="report-detail-row" hidden={!expanded}>
          <td colSpan={6}>
            <div className="day-passages" id={id}>
              {expanded && (
                <>
                  <h3>{detailLabel}</h3>
                  {(day.state === "uncertain" || day.recordIssues.length > 0) && <p className="report-detail-status">{stateLabel(day)}</p>}
                  {day.records.length > 0 && <RawPassages day={day} />}
                </>
              )}
            </div>
          </td>
        </tr>
      )}
    </>
  );
});
export const ReportTable = memo(function ReportTable({
  days,
  today,
  compact = false,
  leaveDays,
  halfLeaveDays = [],
  lockedDays,
  userLockedDays = [],
  planBusy = false,
  onToggleLeave,
  ref,
}: {
  days: DayReport[];
  today: string;
  compact?: boolean;
  leaveDays: readonly number[];
  halfLeaveDays?: readonly number[];
  lockedDays?: readonly boolean[];
  userLockedDays?: readonly number[];
  planBusy?: boolean;
  onToggleLeave?: (date: string, leave: boolean) => void;
  ref?: Ref<ReportTableHandle>;
}) {
  const rows = useRef(new Map<string, DayRowHandle>());
  const rowRefs = useRef(new Map<string, (handle: DayRowHandle | null) => void>());
  useEffect(() => {
    if (rowRefs.current.size <= 14) return;
    const active = new Set(days.map((d) => d.date));
    for (const date of rowRefs.current.keys()) {
      if (!active.has(date)) rowRefs.current.delete(date);
    }
  }, [days]);
  const getRowRef = (date: string) => {
    let cb = rowRefs.current.get(date);
    if (!cb) {
      cb = (handle: DayRowHandle | null) => {
        if (handle) rows.current.set(date, handle);
        else rows.current.delete(date);
      };
      rowRefs.current.set(date, cb);
    }
    return cb;
  };
  useImperativeHandle(ref, () => ({ openDay: date => rows.current.get(date)?.open() }), []);
  const dayRows = days.filter(day => weekday(day.date) < WORKING_DAY_COUNT || day.records.length > 0 || day.recordedSeconds !== null || day.liveSeconds !== null).map(day => {
    const dayIndex = weekday(day.date);
    const onLeave = leaveDays.includes(dayIndex);
    const dayLocked = lockedDays ? Boolean(lockedDays[dayIndex]) : (day.date < today && (day.records.length > 0 || day.recordedSeconds !== null));
    const canToggleLeave = dayIndex < WORKING_DAY_COUNT && !dayLocked && !userLockedDays.includes(dayIndex);
    return (
      <DayRow key={day.date} day={day} today={today} compact={compact}
        ref={getRowRef(day.date)}
        onLeave={onLeave}
        halfLeave={!onLeave && halfLeaveDays.includes(dayIndex)}
        canToggleLeave={canToggleLeave}
        planBusy={planBusy}
        onToggleLeave={onToggleLeave}
        working={day.source.workingDay} target={day.source.dailyGoalSeconds} />
    );
  });
  return (
    <section
      className={`records${compact ? " records-compact" : ""}`}
      id="entry-exit-report"
      aria-labelledby="records-title"
    >
      <div className="records-title">
        <h2 id="records-title">{ui.entryExitReport}</h2>
      </div>
      {compact ? <div className="report-accordion">
        {dayRows}
      </div> : <table className="daily-report-table" aria-labelledby="records-title">
        <thead>
          <tr>
            {[
              ui.day,
              ui.firstEntry,
              ui.lastExit,
              ui.recordedTime,
              ui.targetDifference,
              ui.recordStatus,
            ].map((label) => (
              <th scope="col" key={label}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {dayRows}
        </tbody>
      </table>}
    </section>
  );
});
