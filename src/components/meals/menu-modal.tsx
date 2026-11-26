"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import Modal from "@/components/modal.js";
import { useMealMenu, useMealWeek, type MealDemoLoader } from "@/data/use-meal-menu";
import { TIME_ZONE, weekStart } from "@/domain/rules/calendar";
import { getMealDateRange } from "@/lib/meals/dates";
import { presentMeal, type MealSide } from "@/lib/meals/presentation";
import { ui } from "@/lib/ui-text.js";
import { MealDatePicker } from "./date-picker";
import { preserveMealHeight } from "./menu-height";
import { MealMenuSkeleton } from "./menu-skeleton";
import "./menu.css";

const weekdayFormatter = new Intl.DateTimeFormat("tr-TR", { weekday: "short", day: "numeric", month: "short", timeZone: TIME_ZONE });
const fullDayFormatter = new Intl.DateTimeFormat("tr-TR", { weekday: "long", day: "numeric", month: "long", timeZone: TIME_ZONE });

function formatSummaryDate(date: string) {
  return weekdayFormatter.format(new Date(`${date}T12:00:00Z`));
}

function formatAccessibleDay(date: string) {
  return fullDayFormatter.format(new Date(`${date}T12:00:00Z`));
}

function MealWeekSkeleton() {
  return (
    <div className="meal-week-summary meal-week-summary-skeleton" aria-hidden="true">
      {Array.from({ length: 5 }, (_, index) => (
        <div className="meal-week-summary-row is-skeleton" key={index}>
          <span className="meal-skeleton-line meal-skeleton-week-date" />
          <div className="meal-week-summary-copy">
            <span className="meal-skeleton-line meal-skeleton-week-main" />
            <span className="meal-skeleton-line meal-skeleton-week-sub" />
          </div>
        </div>
      ))}
    </div>
  );
}

function hasSingleDishName(name: string) {
  return !/\(\s*SEÇ\.?\s*\)|\s+-\s*|\s*-\s+/iu.test(name);
}

function MealSideCard({ side, label = side.label, showItems = false }: { side: MealSide; label?: string; showItems?: boolean }) {
  const items = showItems ? side.items : [side.name];
  return (
    <section className={`meal-side-card${showItems ? " meal-side-card--finish" : ""}${side.kind === "dessert" ? " meal-side-card--dessert" : ""}`} aria-label={label}>
      <div className="meal-side-card-heading">
        <span className="meal-side-label">{label}</span>
        {!showItems && side.calorie !== null && <span className="meal-calorie">{side.calorie} {ui.units.calorie}</span>}
      </div>
      <ul className={showItems ? "meal-side-card-items" : "meal-side-card-featured"}>
        {items.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}
      </ul>
    </section>
  );
}

export function MealMenuModal({ today, onClose, onSessionExpired, loader }: {
  today: string;
  onClose: () => void;
  onSessionExpired: (error: unknown) => Promise<void>;
  loader?: MealDemoLoader;
}) {
  const { minDate, maxDate } = getMealDateRange(today);
  const [selectedDate, setSelectedDate] = useState(today);
  const [viewMode, setViewMode] = useState<"daily" | "weekly">("daily");
  const { state, retry } = useMealMenu(selectedDate, onSessionExpired, loader?.loadDay);
  const selectedWeek = weekStart(selectedDate);
  const { state: weekState, retry: retryWeek } = useMealWeek(selectedWeek, viewMode === "weekly", onSessionExpired, loader?.loadWeek);
  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (viewportRef.current && contentRef.current) {
      return preserveMealHeight(viewportRef.current, contentRef.current);
    }
  }, [viewMode]);
  const meal = state.kind === "loaded" && state.menu ? presentMeal(state.menu) : null;
  const pofiCommentary = state.kind === "loaded" ? state.commentary : null;
  const soup = meal?.kind === "structured" ? meal.sides.find((side) => side.kind === "soup") : undefined;
  const accompaniment = meal?.kind === "structured" ? meal.sides.find((side) => side.kind === "accompaniment") : undefined;
  const finishKinds = ["extras", "salad", "dessert"] as const;
  const finishSides = meal?.kind === "structured"
    ? finishKinds.flatMap((kind) => meal.sides.filter((side) => side.kind === kind))
    : [];
  const busy = viewMode === "weekly" ? weekState.kind === "loading" : state.kind === "loading";
  const allWeekDaysEmpty = weekState.kind === "loaded" && weekState.days.every(day => !day.menu && !day.unavailable);
  return (
    <Modal title={ui.meals.title} description={
      <MealDatePicker
        value={selectedDate}
        today={today}
        minDate={minDate}
        maxDate={maxDate}
        hideDays={viewMode === "weekly"}
        onChange={setSelectedDate}
        leadingControl={
          <div className="meal-view-switch" role="group" aria-label={ui.meals.viewLabel}>
            <button
              type="button"
              aria-pressed={viewMode === "daily"}
              onClick={() => setViewMode("daily")}
            >
              {ui.meals.dailyView}
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "weekly"}
              onClick={() => setViewMode("weekly")}
            >
              {ui.meals.weeklyView}
            </button>
          </div>
        }
      />
    } className="meal-menu-modal" initialFocus="title" onClose={onClose}>
      <p className="visually-hidden" role="status">{busy ? ui.meals.loading : ""}</p>
      <div ref={viewportRef} className="meal-menu-content" aria-busy={busy}>
        <div ref={contentRef} className="meal-layout">
          {viewMode === "weekly" ? (
            <div className="meal-menu-column">
              {weekState.kind === "loading" ? (
                <MealWeekSkeleton />
              ) : weekState.kind === "error" ? (
                <div className="meal-request-error" role="alert">
                  <p>{ui.meals.unavailable}</p>
                  <button type="button" className="text-button" onClick={retryWeek}>{ui.meals.retry}</button>
                </div>
              ) : allWeekDaysEmpty ? (
                <p className="meal-empty" role="status">{ui.meals.weeklyEmpty}</p>
              ) : (
                <section className="meal-week-summary" aria-label={ui.meals.weeklyView}>
                  {weekState.days.map((entry) => {
                    const presented = entry.menu ? presentMeal(entry.menu) : null;
                    const rowDisabled = entry.outOfRange || entry.date < minDate || entry.date > maxDate;
                    const primaryLine = presented?.kind === "structured"
                      ? [...presented.mains, ...(presented.vegetarian ? [presented.vegetarian.name] : [])].join(" · ")
                      : presented?.kind === "source"
                        ? presented.dishes.slice(0, 2).map(d => d.name).join(" · ")
                        : null;
                    const secondaryLine = presented?.kind === "structured"
                      ? presented.sides
                        .filter(side => side.kind === "soup" || side.kind === "accompaniment")
                        .map(side => side.name)
                        .join(" · ")
                      : null;
                    const emptyText = entry.unavailable ? ui.meals.weeklyDayUnavailable : ui.meals.weeklyDayEmpty;
                    return (
                      <button
                        type="button"
                        key={entry.date}
                        className="meal-week-summary-row"
                        aria-current={entry.date === today ? "date" : undefined}
                        aria-label={ui.meals.openDayMenu(formatAccessibleDay(entry.date))}
                        disabled={rowDisabled}
                        onClick={() => {
                          setSelectedDate(entry.date);
                          setViewMode("daily");
                        }}
                      >
                        <span className="meal-week-summary-date">
                          <strong>{formatSummaryDate(entry.date)}</strong>
                          {entry.date === today && <small>{ui.today}</small>}
                        </span>
                        <span className="meal-week-summary-copy">
                          {primaryLine ? (
                            <>
                              <strong>{primaryLine}</strong>
                              {secondaryLine && <small>{secondaryLine}</small>}
                            </>
                          ) : (
                            <span className="meal-week-summary-empty">{emptyText}</span>
                          )}
                        </span>
                        {!rowDisabled && <ChevronRight size={16} aria-hidden="true" className="meal-week-summary-chevron" />}
                      </button>
                    );
                  })}
                </section>
              )}
            </div>
          ) : (
            <>
          <div className="meal-menu-column">
            {state.kind === "loading" ? (
              <MealMenuSkeleton />
            ) : state.kind === "error" ? (
              <div className="meal-request-error" role="alert">
                <p>{ui.meals.unavailable}</p>
                <button type="button" className="text-button" onClick={retry}>{ui.meals.retry}</button>
              </div>
            ) : meal?.kind === "structured" ? (
              <section className="meal-tray" aria-label={ui.mealLabels.menu}>
                <section className="meal-main-group" aria-label={ui.mealLabels.mains}>
                  <div className="meal-main-header">
                    <div className="meal-main-heading-copy">
                      <span className="meal-main-label">{ui.mealLabels.main}</span>
                    </div>
                    {meal.mainCalorie !== null && <span className="meal-calorie">{meal.mainCalorie} {ui.units.calorie}</span>}
                  </div>
                  <ul className="meal-main-options">
                    {meal.mains.map((name, index) => <li className="meal-main-option-row" key={`${name}-${index}`}>
                      <span className="meal-main-choice-line"><span className="meal-main-choice">{name}</span></span>
                    </li>)}
                    {meal.vegetarian && <li className="meal-main-option-row" key="vegetarian-choice">
                      <span className="meal-main-choice-line">
                        <span className="meal-main-choice">{meal.vegetarian.name}</span>
                        <span className="meal-main-choice-meta">{ui.mealLabels.vegetarian}</span>
                      </span>
                    </li>}
                  </ul>
                </section>
                <div className={`meal-top-cards${soup && accompaniment ? "" : " meal-top-cards--single"}`}>
                  {soup && <MealSideCard side={soup} />}
                  {accompaniment && <MealSideCard side={accompaniment} label={ui.mealLabels.alongside} />}
                </div>
                <div className="meal-finishes">
                  {finishSides.map((side) => <MealSideCard side={side} showItems key={side.kind} />)}
                </div>
              </section>
            ) : meal?.kind === "source" && meal.dishes.length > 0 ? (
              <section className="meal-source-menu" aria-label={ui.mealLabels.list}>
                {meal.dishes.map((dish, index) => <div className="meal-source-row" key={index}>
                  <span>{dish.name}</span>{dish.calorie !== null && hasSingleDishName(dish.name) && <span className="meal-calorie">{dish.calorie} {ui.units.calorie}</span>}
                </div>)}
              </section>
            ) : (
              <p className="meal-empty" role="status">{ui.meals.empty}</p>
            )}
          </div>
          {pofiCommentary && <aside className="meal-pofi-note" aria-label={ui.mealLabels.pofiNote}>
            <img className="meal-pofi" src="/pofi/pofi-meal.webp" width={40} height={40} alt={ui.mealLabels.pofiAlt} />
            <p>{pofiCommentary}</p>
          </aside>}
            </>
          )}
        </div>
      </div>
    </Modal>
  );
}
