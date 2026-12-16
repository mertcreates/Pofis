"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { usePublicHolidaysVersion } from "@/data/use-public-holidays";
import { TIME_ZONE, isDateKey, weekday } from "@/domain/rules/calendar";
import { publicHolidayForDate } from "@/domain/rules/public-holidays";
import { getMealCalendarDates, shiftMealCalendarMonth, shiftMealDate } from "@/lib/meals/dates";
import { ui } from "@/lib/ui-text.js";
import { formatShortDate } from "./format";

const WEEKDAY_SHORT = ["Pt", "Sa", "Ça", "Pe", "Cu", "Ct", "Pa"];

const monthHeadingFormatter = new Intl.DateTimeFormat("tr-TR", {
  month: "long",
  year: "numeric",
  timeZone: TIME_ZONE,
});

const fullDayFormatter = new Intl.DateTimeFormat("tr-TR", {
  day: "numeric",
  month: "long",
  year: "numeric",
  weekday: "long",
  timeZone: TIME_ZONE,
});

function formatMonthHeading(month: string): string {
  const [year, m] = month.split("-").map(Number);
  if (!Number.isFinite(year) || !Number.isFinite(m)) return month;
  return monthHeadingFormatter.format(new Date(Date.UTC(year, m - 1, 15, 12)));
}

function formatFullDayLabel(iso: string): string {
  const [year, month, day] = iso.split("-").map(Number);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return iso;
  return fullDayFormatter.format(new Date(Date.UTC(year, month - 1, day, 12)));
}

function getCalendarPosition(
  trigger: { left: number; top: number; bottom: number },
  calendar: { width: number; height: number },
  viewport: { width: number; height: number },
) {
  const horizontalSpace = viewport.width - calendar.width;
  const horizontalGutter = Math.max(4, Math.min(12, horizontalSpace / 2));
  const left = Math.max(horizontalGutter, Math.min(trigger.left, horizontalSpace - horizontalGutter));
  const verticalGutter = 12;
  const gap = 8;
  const spaceAbove = Math.max(0, trigger.top - gap - verticalGutter);
  const spaceBelow = Math.max(0, viewport.height - trigger.bottom - gap - verticalGutter);
  const placeAbove = calendar.height > spaceBelow && spaceAbove > spaceBelow;
  const availableHeight = placeAbove ? spaceAbove : spaceBelow;
  const maxHeight = Math.max(1, Math.min(calendar.height, availableHeight, viewport.height - verticalGutter * 2));
  const top = placeAbove
    ? trigger.top - maxHeight - gap
    : Math.min(trigger.bottom + gap, viewport.height - maxHeight - verticalGutter);

  return { top, left, maxHeight };
}

export type LeaveDatePickerProps = {
  id: string;
  label: string;
  value: string;
  rangeStart?: string;
  rangeEnd?: string;
  minDate?: string;
  maxDate?: string;
  today?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  restoreFocusOnSelect?: boolean;
  existingLeaveDates?: ReadonlySet<string>;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  onChange: (date: string) => void;
};

export function LeaveDatePicker({
  id,
  label,
  value,
  rangeStart,
  rangeEnd,
  minDate,
  maxDate,
  today,
  open: controlledOpen,
  onOpenChange,
  restoreFocusOnSelect = true,
  existingLeaveDates,
  triggerRef: externalTriggerRef,
  onChange,
}: LeaveDatePickerProps) {
  usePublicHolidaysVersion();
  const anchorDate = isDateKey(value)
    ? value
    : isDateKey(rangeStart)
      ? rangeStart
      : isDateKey(today)
        ? today
        : "2026-01-01";
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : uncontrolledOpen;
  const [viewMonth, setViewMonth] = useState(() => anchorDate.slice(0, 7));
  const [focusedDate, setFocusedDate] = useState(anchorDate);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
    maxHeight: number | null;
  } | null>(null);
  const internalTriggerRef = useRef<HTMLButtonElement>(null);
  const resolvedTriggerRef = externalTriggerRef ?? internalTriggerRef;
  const calendarRef = useRef<HTMLDivElement>(null);
  const focusPendingRef = useRef(false);
  const prevOpenRef = useRef(open);

  const cells = useMemo(() => getMealCalendarDates(viewMonth), [viewMonth]);
  const isEmpty = !isDateKey(value);
  const displayValue = isDateKey(value) ? formatShortDate(value) : ui.annualLeave.pickDate;
  const canJumpToday =
    isDateKey(today) &&
    !(minDate && today < minDate) &&
    !(maxDate && today > maxDate);
  const isViewingTodayMonth = Boolean(canJumpToday && viewMonth === today!.slice(0, 7));
  const hasAnyExistingLeave = Boolean(existingLeaveDates && existingLeaveDates.size > 0);

  function setOpenState(next: boolean) {
    if (!isControlled) setUncontrolledOpen(next);
    onOpenChange?.(next);
  }

  function openCalendar() {
    setViewMonth(anchorDate.slice(0, 7));
    setFocusedDate(anchorDate);
    focusPendingRef.current = true;
    setOpenState(true);
  }

  function closeCalendar(restoreFocus = false) {
    setPosition(null);
    setOpenState(false);
    if (restoreFocus) {
      requestAnimationFrame(() => resolvedTriggerRef.current?.focus({ preventScroll: true }));
    }
  }

  function selectDate(nextDate: string) {
    closeCalendar(restoreFocusOnSelect);
    onChange(nextDate);
  }

  function jumpToToday() {
    if (!canJumpToday || !today) return;
    focusPendingRef.current = true;
    setViewMonth(today.slice(0, 7));
    setFocusedDate(today);
  }

  useLayoutEffect(() => {
    const wasOpen = prevOpenRef.current;
    prevOpenRef.current = open;
    if (open && !wasOpen) {
      setViewMonth(anchorDate.slice(0, 7));
      setFocusedDate(anchorDate);
      focusPendingRef.current = true;
    } else if (!open && wasOpen) {
      setPosition(null);
    }
  }, [open, anchorDate]);

  useLayoutEffect(() => {
    if (!open || !resolvedTriggerRef.current || !calendarRef.current) return;
    const trigger = resolvedTriggerRef.current;
    const calendar = calendarRef.current;

    const update = () => {
      const rect = trigger.getBoundingClientRect();
      const prevMaxHeight = calendar.style.maxHeight;
      calendar.style.maxHeight = "none";
      const calRect = calendar.getBoundingClientRect();
      const width = Math.ceil(calRect.width) || 304;
      const naturalHeight = Math.ceil(calRect.height) || 320;
      calendar.style.maxHeight = prevMaxHeight;

      const next = getCalendarPosition(
        { left: rect.left, top: rect.top, bottom: rect.bottom },
        { width, height: naturalHeight },
        { width: window.innerWidth, height: window.innerHeight },
      );
      const constrained = next.maxHeight < naturalHeight;
      setPosition({
        top: Math.round(next.top),
        left: Math.round(next.left),
        maxHeight: constrained ? Math.floor(next.maxHeight) : null,
      });
    };

    update();
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open, viewMonth]);

  useEffect(() => {
    if (!open || !focusPendingRef.current) return;
    focusPendingRef.current = false;
    const button = calendarRef.current?.querySelector<HTMLButtonElement>(
      `button[data-date="${focusedDate}"]`,
    );
    button?.focus({ preventScroll: true });
  }, [open, focusedDate, viewMonth]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (calendarRef.current?.contains(target) || resolvedTriggerRef.current?.contains(target)) return;
      closeCalendar(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeCalendar(true);
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, restoreFocusOnSelect]);

  function handleDayKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, cellDate: string) {
    let delta = 0;
    if (event.key === "ArrowLeft") delta = -1;
    else if (event.key === "ArrowRight") delta = 1;
    else if (event.key === "ArrowUp") delta = -7;
    else if (event.key === "ArrowDown") delta = 7;
    else return;

    event.preventDefault();
    const nextDate = shiftMealDate(cellDate, { days: delta });
    if (minDate && nextDate < minDate) return;
    if (maxDate && nextDate > maxDate) return;
    focusPendingRef.current = true;
    setViewMonth(nextDate.slice(0, 7));
    setFocusedDate(nextDate);
  }

  return (
    <>
      <button
        ref={resolvedTriggerRef}
        id={id}
        type="button"
        className="leave-date-trigger"
        data-empty={isEmpty ? "true" : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${displayValue}`}
        onClick={() => {
          if (open) closeCalendar(false);
          else openCalendar();
        }}
      >
        <span className="leave-date-trigger-text">{displayValue}</span>
        <CalendarDays size={15} strokeWidth={1.75} aria-hidden="true" />
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={calendarRef}
            role="dialog"
            aria-modal="false"
            aria-label={label}
            className="leave-calendar-popover"
            data-scrollable={position?.maxHeight ? "true" : undefined}
            style={{
              top: position?.top ?? 0,
              left: position?.left ?? 0,
              maxHeight: position?.maxHeight ? `${position.maxHeight}px` : undefined,
              visibility: position ? "visible" : "hidden",
            }}
          >
            <div className="leave-calendar-head">
              <button
                type="button"
                className="leave-calendar-nav"
                aria-label={ui.previousMonth}
                onClick={() => setViewMonth((prev) => shiftMealCalendarMonth(prev, -1))}
              >
                <ChevronLeft size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
              <span className="leave-calendar-month">{formatMonthHeading(viewMonth)}</span>
              <button
                type="button"
                className="leave-calendar-nav"
                aria-label={ui.nextMonth}
                onClick={() => setViewMonth((prev) => shiftMealCalendarMonth(prev, 1))}
              >
                <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>

            <div className="leave-calendar-weekdays" aria-hidden="true">
              {WEEKDAY_SHORT.map((day) => (
                <span key={day}>{day}</span>
              ))}
            </div>

            <div className="leave-calendar-grid">
              {cells.map((cellDate, index) => {
                if (!cellDate) {
                  return <span key={`empty-${index}`} className="leave-calendar-empty" aria-hidden="true" />;
                }
                const wd = weekday(cellDate);
                const isWeekend = wd >= 5;
                const holiday = publicHolidayForDate(cellDate);
                const isExistingLeave = Boolean(existingLeaveDates?.has(cellDate));
                const isSelected = cellDate === value;
                const isToday = cellDate === today;
                const inRange = Boolean(
                  rangeStart && rangeEnd && cellDate >= rangeStart && cellDate <= rangeEnd,
                );
                const isRangeStart = Boolean(rangeStart && cellDate === rangeStart);
                const isRangeEnd = Boolean(rangeEnd && cellDate === rangeEnd);
                const disabled = Boolean(
                  (minDate && cellDate < minDate) || (maxDate && cellDate > maxDate),
                );
                const dayNumber = Number(cellDate.slice(8, 10));
                const fullLabel = formatFullDayLabel(cellDate);
                const details = [
                  holiday
                    ? `${holiday.name}${holiday.kind === "half" ? ` (${ui.annualLeave.halfDaySuffix})` : ""}`
                    : "",
                  isExistingLeave ? ui.annualLeave.existingLeaveLabel : "",
                ].filter(Boolean);
                const detailsText = details.join(" · ");
                const ariaLabel = detailsText ? `${fullLabel} · ${detailsText}` : fullLabel;

                return (
                  <button
                    key={cellDate}
                    type="button"
                    data-date={cellDate}
                    data-selected={isSelected ? "true" : undefined}
                    data-in-range={inRange ? "true" : undefined}
                    data-range-edge={isRangeStart || isRangeEnd ? "true" : undefined}
                    data-existing-leave={isExistingLeave ? "true" : undefined}
                    data-today={isToday ? "true" : undefined}
                    data-weekend={isWeekend ? "true" : undefined}
                    data-holiday={holiday ? holiday.kind : undefined}
                    disabled={disabled}
                    tabIndex={cellDate === focusedDate ? 0 : -1}
                    aria-current={isToday ? "date" : undefined}
                    aria-pressed={isSelected}
                    aria-label={ariaLabel}
                    title={detailsText || undefined}
                    className="leave-calendar-day"
                    onClick={() => selectDate(cellDate)}
                    onKeyDown={(event) => handleDayKeyDown(event, cellDate)}
                  >
                    <span className="leave-calendar-day-num">{dayNumber}</span>
                    {(holiday || isExistingLeave) && (
                      <span className="leave-calendar-day-marks" aria-hidden="true">
                        {holiday && (
                          <span className="leave-calendar-holiday-dot" data-kind={holiday.kind} />
                        )}
                        {isExistingLeave && <span className="leave-calendar-leave-bar" />}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="leave-calendar-footer">
              <div className="leave-calendar-legend" aria-hidden="true">
                <span className="leave-calendar-legend-item">
                  <span className="leave-calendar-holiday-dot" data-kind="full" />
                  {ui.planner.publicHoliday}
                </span>
                <span className="leave-calendar-legend-item">
                  <span className="leave-calendar-holiday-dot" data-kind="half" />
                  {ui.planner.halfPublicHolidayShort}
                </span>
                {hasAnyExistingLeave && (
                  <span className="leave-calendar-legend-item">
                    <span className="leave-calendar-leave-bar" />
                    {ui.annualLeave.existingLeaveLabel}
                  </span>
                )}
                <span className="leave-calendar-legend-item leave-calendar-legend-item--weekend">
                  {ui.annualLeave.dayKindLegend.weekend}
                </span>
              </div>
              {canJumpToday && (
                <button
                  type="button"
                  className="leave-calendar-today"
                  disabled={isViewingTodayMonth}
                  onClick={jumpToToday}
                >
                  {ui.annualLeave.calendarToday}
                </button>
              )}
            </div>
          </div>,
          resolvedTriggerRef.current?.closest("dialog") ?? document.body,
        )}
    </>
  );
}
