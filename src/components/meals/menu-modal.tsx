"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FocusEvent as ReactFocusEvent, type PointerEvent as ReactPointerEvent } from "react";
import Modal from "@/components/modal.js";
import Icon from "@/components/ui-icon.js";
import { collectMenuSoupNames, useMealImages } from "@/data/use-meal-images";
import { useMealMenu, type MealDemoLoader } from "@/data/use-meal-menu";
import { TIME_ZONE } from "@/domain/rules/calendar";
import { DEFAULT_MEAL_CITY, MEAL_CITIES, parseMealCity, type MealCityId } from "@/lib/meals/cities";
import type { MealImageLookupOptions, ResolvedMealImage } from "@/lib/meals/images";
import { presentMeal, type MealPresentation, type MealSide } from "@/lib/meals/presentation";
import { ui } from "@/lib/ui-text.js";
import { DishPreviewPopover } from "./dish-preview-popover";
import { MealMenuSkeleton } from "./menu-skeleton";
import "./menu.css";

const fullDayFormatter = new Intl.DateTimeFormat("tr-TR", { weekday: "long", day: "numeric", month: "long", timeZone: TIME_ZONE });

function formatMealDate(date: string) {
  return fullDayFormatter.format(new Date(`${date}T12:00:00Z`));
}

interface PreviewTarget {
  dish: string;
  anchor: HTMLElement;
  preferredSide: "top" | "bottom";
}

export interface MealTrayViewProps {
  meal: MealPresentation;
  getImage: (dishName: string, options?: MealImageLookupOptions) => ResolvedMealImage | null;
  activeDish: string | null;
  pinnedDish: string | null;
  onDishClick?: (dishName: string, anchor: HTMLElement, preferredSide: "top" | "bottom") => void;
  onDishPointerEnter?: (dishName: string, anchor: HTMLElement, preferredSide: "top" | "bottom", pointerType: string) => void;
  onDishPointerLeave?: (pointerType: string) => void;
  onDishFocus?: (dishName: string, anchor: HTMLElement, preferredSide: "top" | "bottom") => void;
  onDishBlur?: (event: ReactFocusEvent<HTMLElement>) => void;
  onImageError?: (src: string) => void;
}

function DishTrigger({
  name,
  preferredSide,
  isSoup = false,
  viewProps,
}: {
  name: string;
  preferredSide: "top" | "bottom";
  isSoup?: boolean;
  viewProps: Omit<MealTrayViewProps, "meal">;
}) {
  const image = viewProps.getImage(name, isSoup ? { soup: true } : undefined);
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
      {name}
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
        width={56}
        height={42}
        alt=""
        decoding="async"
        onError={() => viewProps.onImageError?.(image.src)}
      />
      {copy}
    </button>
  );
}

const SIDE_ORDER: readonly {
  kind: MealSide["kind"];
  preferredSide: "top" | "bottom";
  useAlongsideLabel?: boolean;
}[] = [
  { kind: "soup", preferredSide: "bottom" },
  { kind: "accompaniment", preferredSide: "bottom", useAlongsideLabel: true },
  { kind: "extras", preferredSide: "top" },
  { kind: "salad", preferredSide: "top" },
  { kind: "dessert", preferredSide: "top" },
];

/**
 * Pure presentation of a day's meal tray using the simplified two-region hierarchy.
 */
export function MealTrayView({ meal, ...viewProps }: MealTrayViewProps) {
  if (meal.kind === "source") {
    return (
      <section className="meal-source-menu" aria-label={ui.mealLabels.list}>
        {meal.dishes.map((dish, index) => (
          <div className="meal-source-row" key={index}>
            <span className="meal-source-items">
              {dish.isChoice ? (
                <span className="meal-dish-plain">{dish.name}</span>
              ) : (
                dish.items.map((item, itemIndex) => (
                  <Fragment key={`${item}-${itemIndex}`}>
                    {itemIndex > 0 && <span className="meal-dish-sep" aria-hidden="true"> · </span>}
                    <DishTrigger
                      name={item}
                      preferredSide="bottom"
                      isSoup={dish.isSoup}
                      viewProps={viewProps}
                    />
                  </Fragment>
                ))
              )}
            </span>
            {dish.calorie !== null && !dish.isChoice && (
              <span className="meal-calorie">{dish.calorie} {ui.units.calorie}</span>
            )}
          </div>
        ))}
      </section>
    );
  }

  const orderedSides = SIDE_ORDER.flatMap((entry) =>
    meal.sides
      .filter((item) => item.kind === entry.kind)
      .map((side) => ({ ...entry, side })),
  );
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
      <section className="meal-sides-list" aria-label={ui.mealLabels.list}>
        {orderedSides.map(({ side, preferredSide, useAlongsideLabel }, rowIndex) => {
          const label = useAlongsideLabel ? ui.mealLabels.alongside : side.label;
          return (
            <div
              className={`meal-side-row meal-side-row--${side.kind}${side.calorie === null ? " meal-side-row--no-cal" : ""}`}
              key={`${side.kind}-${rowIndex}`}
            >
              <span className="meal-side-label">{label}</span>
              <span className="meal-side-items">
                {side.items.map((item, index) => (
                  <Fragment key={`${item}-${index}`}>
                    {index > 0 && <span className="meal-dish-sep" aria-hidden="true"> · </span>}
                    <DishTrigger
                      name={item}
                      preferredSide={preferredSide}
                      isSoup={side.kind === "soup"}
                      viewProps={viewProps}
                    />
                  </Fragment>
                ))}
              </span>
              {side.calorie !== null && <span className="meal-calorie">{side.calorie} {ui.units.calorie}</span>}
            </div>
          );
        })}
      </section>
    </section>
  );
}

export function MealMenuModal({ today, city = DEFAULT_MEAL_CITY, onCityChange, onClose, onSessionExpired, loader }: {
  today: string;
  city?: MealCityId;
  onCityChange?: (city: MealCityId) => void;
  onClose: () => void;
  onSessionExpired: (error: unknown) => Promise<void>;
  loader?: MealDemoLoader;
}) {
  const [uncontrolledCity, setUncontrolledCity] = useState<MealCityId>(city);
  useEffect(() => {
    setUncontrolledCity(city);
  }, [city]);
  const activeCity = onCityChange ? city : uncontrolledCity;
  const { state, retry } = useMealMenu(today, activeCity, onSessionExpired, loader);

  const [pinnedPreview, setPinnedPreview] = useState<PreviewTarget | null>(null);
  const [hoverPreview, setHoverPreview] = useState<PreviewTarget | null>(null);
  const hoverOpenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pointerInPopoverRef = useRef(false);
  const pinnedRef = useRef<PreviewTarget | null>(null);
  pinnedRef.current = pinnedPreview;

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
  }, [today, activeCity, closePreview]);

  const handleCityChange = useCallback((nextCity: MealCityId) => {
    closePreview();
    if (onCityChange) onCityChange(nextCity);
    else setUncontrolledCity(nextCity);
  }, [closePreview, onCityChange]);

  const menu = state.kind === "loaded" ? state.menu : null;
  const meal = useMemo(() => (menu ? presentMeal(menu) : null), [menu]);
  const pofiCommentary = state.kind === "loaded" ? state.commentary : null;
  const soupNames = useMemo(() => collectMenuSoupNames(meal), [meal]);
  const { getImage, markBroken } = useMealImages(soupNames);

  const candidatePreview = pinnedPreview ?? hoverPreview;
  const activePreviewImage = candidatePreview
    ? getImage(candidatePreview.dish, soupNames.has(candidatePreview.dish) ? { soup: true } : undefined)
    : null;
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

  const busy = state.kind === "loading";

  return (
    <Modal
      title={ui.meals.title}
      description={formatMealDate(today)}
      className="meal-menu-modal"
      initialFocus="title"
      headerAction={(
        <label className="meal-city-select">
          <span className="visually-hidden">{ui.meals.cityLabel}</span>
          <select
            aria-label={ui.meals.cityLabel}
            value={activeCity}
            onChange={(event) => {
              const parsed = parseMealCity(event.target.value);
              if (parsed) handleCityChange(parsed);
            }}
          >
            {MEAL_CITIES.map((option) => (
              <option key={option.id} value={option.id}>{option.label}</option>
            ))}
          </select>
          <Icon name="chevron-down" />
        </label>
      )}
      onClose={onClose}
    >
      <p className="visually-hidden" role="status">{busy ? ui.meals.loading : ""}</p>
      <div className="meal-menu-content" aria-busy={busy}>
        <div className="meal-layout">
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
              <img className="meal-pofi" src="/pofi/pofi-meal.webp" width={68} height={68} alt={ui.mealLabels.pofiAlt} decoding="async" />
              <div className="meal-pofi-bubble"><p>{pofiCommentary}</p></div>
            </aside>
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
