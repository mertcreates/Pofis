"use client";

import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type FocusEvent as ReactFocusEvent, type PointerEvent as ReactPointerEvent } from "react";
import { ChevronRight, Image as ImageIcon } from "lucide-react";
import Modal from "@/components/modal.js";
import { collectMenuDishNames, useMealImages } from "@/data/use-meal-images";
import { useMealMenu, useMealWeek, type MealDemoLoader } from "@/data/use-meal-menu";
import { TIME_ZONE, weekStart } from "@/domain/rules/calendar";
import { getMealDateRange } from "@/lib/meals/dates";
import type { ResolvedMealImage } from "@/lib/meals/images";
import { presentMeal, type MealPresentation, type MealSide } from "@/lib/meals/presentation";
import { ui } from "@/lib/ui-text.js";
import { MealDatePicker } from "./date-picker";
import { DishPreviewPopover } from "./dish-preview-popover";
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

interface PreviewTarget {
  dish: string;
  anchor: HTMLElement;
  preferredSide: "top" | "bottom";
}

export interface MealTrayViewProps {
  meal: MealPresentation;
  getImage: (dishName: string) => ResolvedMealImage | null;
  activeDish: string | null;
  pinnedDish: string | null;
  onDishClick?: (dishName: string, anchor: HTMLElement, preferredSide: "top" | "bottom") => void;
  onDishPointerEnter?: (dishName: string, anchor: HTMLElement, preferredSide: "top" | "bottom", pointerType: string) => void;
  onDishPointerLeave?: (pointerType: string) => void;
  onDishFocus?: (dishName: string, anchor: HTMLElement, preferredSide: "top" | "bottom") => void;
  onDishBlur?: (event: ReactFocusEvent<HTMLElement>) => void;
  onImageError?: (src: string) => void;
}

function DishLabelWithIcon({ name }: { name: string }) {
  const trimmed = name.trim();
  const splitAt = trimmed.lastIndexOf(" ");
  const icon = <ImageIcon size={12} strokeWidth={1.75} className="meal-dish-cam-icon" aria-hidden="true" />;
  if (splitAt <= 0) {
    return <span className="meal-dish-tail">{trimmed}{icon}</span>;
  }
  const head = trimmed.slice(0, splitAt + 1);
  const tail = trimmed.slice(splitAt + 1);
  return (
    <>
      {head}
      <span className="meal-dish-tail">{tail}{icon}</span>
    </>
  );
}

function DishTrigger({
  name,
  preferredSide,
  viewProps,
}: {
  name: string;
  preferredSide: "top" | "bottom";
  viewProps: Omit<MealTrayViewProps, "meal">;
}) {
  const image = viewProps.getImage(name);
  if (!image) {
    return <span className="meal-dish-plain">{name}</span>;
  }
  const isActive = viewProps.activeDish === name;
  const isPinned = viewProps.pinnedDish === name;
  return (
    <button
      type="button"
      className={`meal-dish-trigger${isActive ? " is-preview-active" : ""}`}
      data-dish-preview={name}
      aria-pressed={isPinned}
      onClick={(event) => viewProps.onDishClick?.(name, event.currentTarget, preferredSide)}
      onPointerEnter={(event) => viewProps.onDishPointerEnter?.(name, event.currentTarget, preferredSide, event.pointerType)}
      onPointerLeave={(event) => viewProps.onDishPointerLeave?.(event.pointerType)}
      onFocus={(event) => viewProps.onDishFocus?.(name, event.currentTarget, preferredSide)}
      onBlur={(event) => viewProps.onDishBlur?.(event)}
    >
      <DishLabelWithIcon name={name} />
    </button>
  );
}

function MainFocusCard({
  name,
  isVegetarian = false,
  viewProps,
}: {
  name: string;
  isVegetarian?: boolean;
  viewProps: Omit<MealTrayViewProps, "meal">;
}) {
  const image = viewProps.getImage(name);
  const isActive = viewProps.activeDish === name;
  const isPinned = viewProps.pinnedDish === name;
  const copy = (
    <span className="meal-main-focus-copy">
      <span className="meal-main-focus-name">{name}</span>
      {isVegetarian && <span className="meal-vjt-badge">{ui.mealLabels.vegetarian}</span>}
    </span>
  );

  if (!image) {
    return (
      <div className={`meal-main-focus-card meal-main-focus-card--plain${isVegetarian ? " meal-main-focus-card--vjt" : ""}`}>
        {copy}
      </div>
    );
  }

  return (
    <button
      type="button"
      className={`meal-main-focus-card${isVegetarian ? " meal-main-focus-card--vjt" : ""}${isActive ? " is-preview-active" : ""}`}
      data-dish-preview={name}
      aria-pressed={isPinned}
      onClick={(event) => viewProps.onDishClick?.(name, event.currentTarget, "bottom")}
      onPointerEnter={(event) => viewProps.onDishPointerEnter?.(name, event.currentTarget, "bottom", event.pointerType)}
      onPointerLeave={(event) => viewProps.onDishPointerLeave?.(event.pointerType)}
      onFocus={(event) => viewProps.onDishFocus?.(name, event.currentTarget, "bottom")}
      onBlur={(event) => viewProps.onDishBlur?.(event)}
    >
      <img
        className="meal-main-focus-thumb"
        src={image.src}
        width={68}
        height={51}
        alt=""
        decoding="async"
        onError={() => viewProps.onImageError?.(image.src)}
      />
      {copy}
    </button>
  );
}

function MealSideCard({
  side,
  label = side.label,
  showItems = false,
  preferredSide,
  viewProps,
}: {
  side: MealSide;
  label?: string;
  showItems?: boolean;
  preferredSide: "top" | "bottom";
  viewProps: Omit<MealTrayViewProps, "meal">;
}) {
  return (
    <section
      className={`meal-side-card${showItems ? " meal-side-card--finish" : ""}${side.kind === "dessert" ? " meal-side-card--dessert" : ""}`}
      aria-label={label}
    >
      <div className="meal-side-card-heading">
        <span className="meal-side-label">{label}</span>
        {!showItems && side.calorie !== null && <span className="meal-calorie">{side.calorie} {ui.units.calorie}</span>}
      </div>
      <ul className={showItems ? "meal-side-card-items" : "meal-side-card-featured"}>
        {showItems ? (
          side.items.map((item, index) => (
            <li key={`${item}-${index}`}>
              <DishTrigger name={item} preferredSide={preferredSide} viewProps={viewProps} />
            </li>
          ))
        ) : (
          <li>
            {side.items.map((item, index) => (
              <Fragment key={`${item}-${index}`}>
                {index > 0 && <span className="meal-dish-sep" aria-hidden="true"> · </span>}
                <DishTrigger name={item} preferredSide={preferredSide} viewProps={viewProps} />
              </Fragment>
            ))}
          </li>
        )}
      </ul>
    </section>
  );
}

/**
 * Pure presentation of a day's meal tray using the A1 hero-mains + inline side-trigger hierarchy.
 */
export function MealTrayView({ meal, ...viewProps }: MealTrayViewProps) {
  if (meal.kind === "source") {
    return (
      <section className="meal-source-menu" aria-label={ui.mealLabels.list}>
        {meal.dishes.map((dish, index) => (
          <div className="meal-source-row" key={index}>
            {hasSingleDishName(dish.name)
              ? <DishTrigger name={dish.name} preferredSide="bottom" viewProps={viewProps} />
              : <span>{dish.name}</span>}
            {dish.calorie !== null && hasSingleDishName(dish.name) && (
              <span className="meal-calorie">{dish.calorie} {ui.units.calorie}</span>
            )}
          </div>
        ))}
      </section>
    );
  }

  const soup = meal.sides.find((side) => side.kind === "soup");
  const accompaniment = meal.sides.find((side) => side.kind === "accompaniment");
  const finishKinds = ["extras", "salad", "dessert"] as const;
  const finishSides = finishKinds.flatMap((kind) => meal.sides.filter((side) => side.kind === kind));
  const singleMainGrid = meal.mains.length <= 1;

  return (
    <section className="meal-tray" aria-label={ui.mealLabels.menu}>
      <section className="meal-main-group" aria-label={ui.mealLabels.mains}>
        <div className="meal-main-header">
          <div className="meal-main-heading-copy">
            <span className="meal-main-label">{ui.mealLabels.main}</span>
          </div>
          {meal.mainCalorie !== null && <span className="meal-calorie">{meal.mainCalorie} {ui.units.calorie}</span>}
        </div>
        <div className={`meal-main-focus-grid${singleMainGrid ? " meal-main-focus-grid--single" : ""}`}>
          {meal.mains.map((name, index) => (
            <MainFocusCard key={`${name}-${index}`} name={name} viewProps={viewProps} />
          ))}
          {meal.vegetarian && (
            <MainFocusCard name={meal.vegetarian.name} isVegetarian viewProps={viewProps} />
          )}
        </div>
      </section>
      <div className={`meal-top-cards${soup && accompaniment ? "" : " meal-top-cards--single"}`}>
        {soup && <MealSideCard side={soup} preferredSide="bottom" viewProps={viewProps} />}
        {accompaniment && <MealSideCard side={accompaniment} label={ui.mealLabels.alongside} preferredSide="bottom" viewProps={viewProps} />}
      </div>
      <div className="meal-finishes">
        {finishSides.map((side) => (
          <MealSideCard side={side} showItems preferredSide="top" viewProps={viewProps} key={side.kind} />
        ))}
      </div>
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

  const [pinnedPreview, setPinnedPreview] = useState<PreviewTarget | null>(null);
  const [hoverPreview, setHoverPreview] = useState<PreviewTarget | null>(null);
  const hoverOpenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerInPopoverRef = useRef(false);
  const pinnedRef = useRef<PreviewTarget | null>(null);
  pinnedRef.current = pinnedPreview;

  useLayoutEffect(() => {
    if (viewportRef.current && contentRef.current) {
      return preserveMealHeight(viewportRef.current, contentRef.current);
    }
  }, [viewMode]);

  const clearHoverTimers = useCallback(() => {
    if (hoverOpenTimerRef.current !== null) {
      clearTimeout(hoverOpenTimerRef.current);
      hoverOpenTimerRef.current = null;
    }
    if (hoverCloseTimerRef.current !== null) {
      clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  }, []);

  const closePreview = useCallback(() => {
    clearHoverTimers();
    pointerInPopoverRef.current = false;
    setPinnedPreview(null);
    setHoverPreview(null);
  }, [clearHoverTimers]);

  useEffect(() => () => clearHoverTimers(), [clearHoverTimers]);

  useEffect(() => {
    closePreview();
  }, [selectedDate, viewMode, closePreview]);

  const meal = state.kind === "loaded" && state.menu ? presentMeal(state.menu) : null;
  const pofiCommentary = state.kind === "loaded" ? state.commentary : null;
  const dishNames = collectMenuDishNames(meal);
  const { getImage, markBroken } = useMealImages(dishNames, { allowWebFallback: !loader });

  const candidatePreview = pinnedPreview ?? hoverPreview;
  const activePreviewImage = candidatePreview ? getImage(candidatePreview.dish) : null;
  const activePreview = candidatePreview && activePreviewImage && candidatePreview.anchor.isConnected
    ? { ...candidatePreview, image: activePreviewImage }
    : null;

  useEffect(() => {
    if (!activePreview) return;
    const anchor = activePreview.anchor;

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      closePreview();
      if (anchor.isConnected) anchor.focus({ preventScroll: true });
    };

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      if (target.closest(".meal-dish-popover") || target.closest("[data-dish-preview]")) return;
      closePreview();
    };

    document.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
      document.removeEventListener("pointerdown", handlePointerDown, true);
    };
  }, [activePreview, closePreview]);

  const handleDishClick = useCallback((dish: string, anchor: HTMLElement, preferredSide: "top" | "bottom") => {
    clearHoverTimers();
    pointerInPopoverRef.current = false;
    setHoverPreview(null);
    setPinnedPreview((current) =>
      current?.dish === dish && current.anchor === anchor
        ? null
        : { dish, anchor, preferredSide },
    );
  }, [clearHoverTimers]);

  const handleDishPointerEnter = useCallback((
    dish: string,
    anchor: HTMLElement,
    preferredSide: "top" | "bottom",
    pointerType: string,
  ) => {
    if (pointerType !== "mouse") return;
    const currentPin = pinnedRef.current;
    if (currentPin && (currentPin.dish !== dish || currentPin.anchor !== anchor)) return;
    clearHoverTimers();
    hoverOpenTimerRef.current = setTimeout(() => {
      setHoverPreview({ dish, anchor, preferredSide });
    }, 160);
  }, [clearHoverTimers]);

  const handleDishPointerLeave = useCallback((pointerType: string) => {
    if (pointerType !== "mouse") return;
    clearHoverTimers();
    hoverCloseTimerRef.current = setTimeout(() => {
      if (!pointerInPopoverRef.current) setHoverPreview(null);
    }, 140);
  }, [clearHoverTimers]);

  const handleDishFocus = useCallback((dish: string, anchor: HTMLElement, preferredSide: "top" | "bottom") => {
    try {
      if (!anchor.matches(":focus-visible")) return;
    } catch {
      return;
    }
    clearHoverTimers();
    setHoverPreview({ dish, anchor, preferredSide });
  }, [clearHoverTimers]);

  const handleDishBlur = useCallback((event: ReactFocusEvent<HTMLElement>) => {
    const related = event.relatedTarget;
    if (related instanceof Element && related.closest(".meal-dish-popover")) return;
    if (!pinnedRef.current) setHoverPreview(null);
  }, []);

  const handlePopoverPointerEnter = useCallback(() => {
    pointerInPopoverRef.current = true;
    clearHoverTimers();
  }, [clearHoverTimers]);

  const handlePopoverPointerLeave = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    pointerInPopoverRef.current = false;
    if (event.pointerType !== "mouse" || pinnedRef.current) return;
    clearHoverTimers();
    hoverCloseTimerRef.current = setTimeout(() => {
      if (!pointerInPopoverRef.current) setHoverPreview(null);
    }, 140);
  }, [clearHoverTimers]);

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
                ) : meal && (meal.kind === "structured" || meal.dishes.length > 0) ? (
                  <MealTrayView
                    meal={meal}
                    getImage={getImage}
                    activeDish={activePreview?.dish ?? null}
                    pinnedDish={pinnedPreview?.dish ?? null}
                    onDishClick={handleDishClick}
                    onDishPointerEnter={handleDishPointerEnter}
                    onDishPointerLeave={handleDishPointerLeave}
                    onDishFocus={handleDishFocus}
                    onDishBlur={handleDishBlur}
                    onImageError={markBroken}
                  />
                ) : (
                  <p className="meal-empty" role="status">{ui.meals.empty}</p>
                )}
              </div>
              {pofiCommentary && (
                <aside className="meal-pofi-note" aria-label={ui.mealLabels.pofiNote}>
                  <img className="meal-pofi" src="/pofi/pofi-meal.webp" width={40} height={40} alt={ui.mealLabels.pofiAlt} />
                  <p>{pofiCommentary}</p>
                </aside>
              )}
            </>
          )}
        </div>
      </div>
      {activePreview && (
        <DishPreviewPopover
          dishName={activePreview.dish}
          image={activePreview.image}
          anchor={activePreview.anchor}
          preferredSide={activePreview.preferredSide}
          onClose={closePreview}
          onPointerEnter={handlePopoverPointerEnter}
          onPointerLeave={handlePopoverPointerLeave}
          onImageError={markBroken}
        />
      )}
    </Modal>
  );
}
