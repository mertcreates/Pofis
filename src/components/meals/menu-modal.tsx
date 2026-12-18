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

const SOURCE_HOVER_OPEN_DELAY_MS = 380;
const SOURCE_HOVER_SKIP_DELAY_MS = 100;
const SOURCE_HOVER_CLOSE_DELAY_MS = 200;

const fullDayFormatter = new Intl.DateTimeFormat("tr-TR", { weekday: "long", day: "numeric", month: "long", timeZone: TIME_ZONE });

function formatMealDate(date: string) {
  return fullDayFormatter.format(new Date(`${date}T12:00:00Z`));
}

interface PreviewTarget {
  dish: string;
  anchor: HTMLElement;
  preferredSide: "top" | "bottom";
  lookupOptions?: MealImageLookupOptions;
}

export interface MealTrayViewProps {
  meal: MealPresentation;
  getImage: (dishName: string, options?: MealImageLookupOptions) => ResolvedMealImage | null;
  activeDish: string | null;
  pinnedDish: string | null;
  activeIsVegetarian?: boolean;
  pinnedIsVegetarian?: boolean;
  onDishClick?: (dishName: string, anchor: HTMLElement, preferredSide: "top" | "bottom", lookupOptions?: MealImageLookupOptions) => void;
  onDishPointerEnter?: (dishName: string, anchor: HTMLElement, preferredSide: "top" | "bottom", pointerType: string, lookupOptions?: MealImageLookupOptions) => void;
  onDishPointerLeave?: (pointerType: string) => void;
  onDishFocus?: (dishName: string, anchor: HTMLElement, preferredSide: "top" | "bottom", lookupOptions?: MealImageLookupOptions) => void;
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
  const lookupOpts: MealImageLookupOptions = { soup: isSoup };
  const image = viewProps.getImage(name, lookupOpts);
  if (!image) {
    return <span className="meal-dish-plain">{name}</span>;
  }
  const isActive = viewProps.activeDish === name && viewProps.activeIsVegetarian !== true;
  const isPinned = viewProps.pinnedDish === name && viewProps.pinnedIsVegetarian !== true;
  return (
    <button
      type="button"
      className={`meal-dish-trigger${isActive ? " is-preview-active" : ""}`}
      data-dish-preview={name}
      aria-pressed={isPinned}
      onClick={(event) => viewProps.onDishClick?.(name, event.currentTarget, preferredSide, lookupOpts)}
      onPointerEnter={(event) => viewProps.onDishPointerEnter?.(name, event.currentTarget, preferredSide, event.pointerType, lookupOpts)}
      onPointerLeave={(event) => viewProps.onDishPointerLeave?.(event.pointerType)}
      onFocus={(event) => viewProps.onDishFocus?.(name, event.currentTarget, preferredSide, lookupOpts)}
      onBlur={(event) => viewProps.onDishBlur?.(event)}
    >
      {name}
    </button>
  );
}

function MainFocusCard({
  name,
  isVegetarian = false,
  isFeature = false,
  calorie = null,
  viewProps,
}: {
  name: string;
  isVegetarian?: boolean;
  isFeature?: boolean;
  calorie?: number | null;
  viewProps: Omit<MealTrayViewProps, "meal">;
}) {
  const lookupOptions: MealImageLookupOptions = { soup: false, vegetarian: isVegetarian };
  const image = viewProps.getImage(name, lookupOptions);
  const isActive =
    viewProps.activeDish === name &&
    (viewProps.activeIsVegetarian === undefined || viewProps.activeIsVegetarian === isVegetarian);
  const isPinned =
    viewProps.pinnedDish === name &&
    (viewProps.pinnedIsVegetarian === undefined || viewProps.pinnedIsVegetarian === isVegetarian);
  const showCalorie = !isVegetarian && calorie != null;
  const hasInlineMeta = isVegetarian || showCalorie;
  const modifier = isVegetarian
    ? " meal-main-focus-card--vertical meal-main-focus-card--vjt"
    : isFeature
      ? " meal-main-focus-card--feature"
      : " meal-main-focus-card--vertical";
  const copy = (
    <span className={`meal-main-focus-copy${hasInlineMeta ? " meal-main-focus-copy--row" : ""}`}>
      <span className="meal-main-focus-name">{name}</span>
      {isVegetarian && <span className="meal-vjt-badge">{ui.mealLabels.vegetarian}</span>}
      {showCalorie && <span className="meal-calorie">{calorie} {ui.units.calorie}</span>}
    </span>
  );

  if (!image) {
    return (
      <div className={`meal-main-focus-card meal-main-focus-card--plain${modifier}`}>
        {copy}
      </div>
    );
  }

  return (
    <button
      type="button"
      className={`meal-main-focus-card${modifier}${isActive ? " is-preview-active" : ""}`}
      data-dish-preview={name}
      aria-pressed={isPinned}
      onClick={(event) => viewProps.onDishClick?.(name, event.currentTarget, "bottom", lookupOptions)}
    >
      <img
        className="meal-main-focus-thumb"
        src={image.src}
        width={isFeature ? 132 : 280}
        height={isFeature ? 92 : 210}
        alt=""
        decoding="async"
        onError={() => viewProps.onImageError?.(image.src)}
      />
      {copy}
    </button>
  );
}

function SideTileCard({
  side,
  label,
  preferredSide,
  layout = "vertical",
  selectedIndex,
  onSelectItem,
  viewProps,
}: {
  side: MealSide;
  label: string;
  preferredSide: "top" | "bottom";
  layout?: "vertical" | "horizontal";
  selectedIndex: number | undefined;
  onSelectItem: (index: number) => void;
  viewProps: Omit<MealTrayViewProps, "meal">;
}) {
  const layoutClass = layout === "horizontal" ? " meal-side-tile--horizontal" : "";
  const isSoup = side.kind === "soup";
  const lookupOpts: MealImageLookupOptions = { soup: isSoup };
  const resolvedItems = side.items.map((name) => ({
    name,
    image: viewProps.getImage(name, lookupOpts),
  }));

  if (resolvedItems.length === 1) {
    const entry = resolvedItems[0]!;
    const meta = (
      <span className="meal-side-tile-meta">
        <span className="meal-side-label">{label}</span>
        {side.calorie !== null && <span className="meal-calorie">{side.calorie} {ui.units.calorie}</span>}
      </span>
    );
    if (!entry.image) {
      return (
        <div className={`meal-side-tile meal-side-tile--${side.kind} meal-side-tile--plain${layoutClass}`}>
          <div className="meal-side-tile-body">
            {meta}
            <span className="meal-side-tile-name meal-dish-plain">{entry.name}</span>
          </div>
        </div>
      );
    }
    const isActive = viewProps.activeDish === entry.name && viewProps.activeIsVegetarian !== true;
    const isPinned = viewProps.pinnedDish === entry.name && viewProps.pinnedIsVegetarian !== true;
    return (
      <button
        type="button"
        className={`meal-side-tile meal-side-tile--${side.kind} meal-side-tile--interactive meal-dish-trigger${layoutClass}${isActive ? " is-preview-active" : ""}`}
        data-dish-preview={entry.name}
        aria-pressed={isPinned}
        onClick={(event) => viewProps.onDishClick?.(entry.name, event.currentTarget, preferredSide, lookupOpts)}
      >
        <img
          className="meal-side-tile-thumb"
          src={entry.image.src}
          width={280}
          height={210}
          alt=""
          decoding="async"
          onError={() => viewProps.onImageError?.(entry.image!.src)}
        />
        <span className="meal-side-tile-body">
          {meta}
          <span className="meal-side-tile-name">{entry.name}</span>
        </span>
      </button>
    );
  }

  const firstImageIndex = resolvedItems.findIndex((entry) => entry.image !== null);
  const matchedPreviewIndex = resolvedItems.findIndex(
    (entry) =>
      entry.image !== null &&
      ((viewProps.activeDish === entry.name && viewProps.activeIsVegetarian !== true) ||
        (viewProps.pinnedDish === entry.name && viewProps.pinnedIsVegetarian !== true)),
  );
  const activeIndex =
    selectedIndex !== undefined && resolvedItems[selectedIndex]?.image
      ? selectedIndex
      : matchedPreviewIndex >= 0
        ? matchedPreviewIndex
        : firstImageIndex >= 0
          ? firstImageIndex
          : 0;
  const activeEntry = resolvedItems[activeIndex] ?? resolvedItems[0]!;

  return (
    <div className={`meal-side-tile meal-side-tile--${side.kind}${layoutClass}${!activeEntry?.image ? " meal-side-tile--plain" : ""}`}>
      {activeEntry?.image && (
        <button
          type="button"
          className="meal-side-tile-media"
          data-dish-tile-media="1"
          aria-label={activeEntry.name}
          onClick={(event) => viewProps.onDishClick?.(activeEntry.name, event.currentTarget, preferredSide, lookupOpts)}
        >
          <img
            className="meal-side-tile-thumb"
            src={activeEntry.image.src}
            width={280}
            height={210}
            alt=""
            decoding="async"
            onError={() => viewProps.onImageError?.(activeEntry.image!.src)}
          />
        </button>
      )}
      <div className="meal-side-tile-body">
        <div className="meal-side-tile-meta">
          <span className="meal-side-label">{label}</span>
          {side.calorie !== null && <span className="meal-calorie">{side.calorie} {ui.units.calorie}</span>}
        </div>
        <div className="meal-side-tile-list">
          {resolvedItems.map((entry, entryIndex) => {
            if (!entry.image) {
              return (
                <span className="meal-side-item meal-side-item--plain meal-dish-plain" key={`${entry.name}-${entryIndex}`}>
                  <span className="meal-side-item-dot" aria-hidden="true" />
                  <span className="meal-side-item-text">{entry.name}</span>
                </span>
              );
            }
            const isActive = viewProps.activeDish === entry.name && viewProps.activeIsVegetarian !== true;
            const isPinned = viewProps.pinnedDish === entry.name && viewProps.pinnedIsVegetarian !== true;
            const isSelected = entryIndex === activeIndex;
            return (
              <button
                type="button"
                key={`${entry.name}-${entryIndex}`}
                className={`meal-side-item meal-dish-trigger${isSelected ? " is-tile-selected" : ""}${isActive ? " is-preview-active" : ""}`}
                data-dish-preview={entry.name}
                aria-pressed={isPinned}
                onClick={(event) => {
                  onSelectItem(entryIndex);
                  viewProps.onDishClick?.(entry.name, event.currentTarget, preferredSide, lookupOpts);
                }}
                onPointerEnter={(event) => {
                  if (event.pointerType === "mouse") onSelectItem(entryIndex);
                }}
                onFocus={() => onSelectItem(entryIndex)}
              >
                <span className="meal-side-item-dot" aria-hidden="true" />
                <span className="meal-side-item-text">{entry.name}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

const PRIMARY_SIDE_KINDS = new Set<MealSide["kind"]>(["soup", "accompaniment"]);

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
 * Pure presentation of a day's meal tray using visual hero cards and category photo tiles.
 */
export function MealTrayView({ meal, ...viewProps }: MealTrayViewProps) {
  const [selectedTileItem, setSelectedTileItem] = useState<Record<string, number>>({});

  useEffect(() => {
    setSelectedTileItem({});
  }, [meal]);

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
  const primarySides = orderedSides.filter(({ side }) => PRIMARY_SIDE_KINDS.has(side.kind));
  const secondarySides = orderedSides.filter(({ side }) => !PRIMARY_SIDE_KINDS.has(side.kind));
  const splitSides = primarySides.length > 0 && secondarySides.length > 0 && orderedSides.length >= 4;
  const mainCardCount = meal.mains.length + (meal.vegetarian ? 1 : 0);
  const isSingleFeature = meal.mains.length <= 1 && !meal.vegetarian;
  const focusGridClass =
    mainCardCount <= 1
      ? "meal-main-focus-grid meal-main-focus-grid--single"
      : mainCardCount === 3
        ? "meal-main-focus-grid meal-main-focus-grid--three"
        : "meal-main-focus-grid";

  const renderSideTile = (
    { side, preferredSide, useAlongsideLabel }: (typeof orderedSides)[number],
    rowIndex: number,
    prefix: string,
    layout: "vertical" | "horizontal",
  ) => {
    const label = useAlongsideLabel ? ui.mealLabels.alongside : side.label;
    const tileKey = `${prefix}-${side.kind}-${rowIndex}`;
    return (
      <SideTileCard
        key={tileKey}
        side={side}
        label={label}
        preferredSide={preferredSide}
        layout={layout}
        selectedIndex={selectedTileItem[tileKey]}
        onSelectItem={(index) => setSelectedTileItem((current) => ({ ...current, [tileKey]: index }))}
        viewProps={viewProps}
      />
    );
  };

  return (
    <section className="meal-tray" aria-label={ui.mealLabels.menu}>
      <section className="meal-main-group" aria-label={ui.mealLabels.mains}>
        <div className={focusGridClass}>
          {meal.mains.map((name, index) => (
            <MainFocusCard
              key={`${name}-${index}`}
              name={name}
              isFeature={isSingleFeature}
              calorie={meal.mains.length === 1 ? meal.mainCalorie : null}
              viewProps={viewProps}
            />
          ))}
          {meal.vegetarian && (
            <MainFocusCard name={meal.vegetarian.name} isVegetarian viewProps={viewProps} />
          )}
        </div>
      </section>
      {splitSides ? (
        <div className="meal-sides-stack">
          <section className="meal-sides-grid meal-sides-grid--primary" data-count={primarySides.length} aria-label={ui.mealLabels.alongside}>
            {primarySides.map((entry, rowIndex) => renderSideTile(entry, rowIndex, "primary", "horizontal"))}
          </section>
          <section className="meal-sides-grid meal-sides-grid--secondary" data-count={secondarySides.length} aria-label={ui.mealLabels.list}>
            {secondarySides.map((entry, rowIndex) => renderSideTile(entry, rowIndex, "secondary", "vertical"))}
          </section>
        </div>
      ) : (
        <section className="meal-sides-grid" data-count={orderedSides.length} aria-label={ui.mealLabels.list}>
          {orderedSides.map((entry, rowIndex) => renderSideTile(entry, rowIndex, "all", "vertical"))}
        </section>
      )}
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
  const hoverPreviewRef = useRef<PreviewTarget | null>(null);
  hoverPreviewRef.current = hoverPreview;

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
    ? getImage(
        candidatePreview.dish,
        candidatePreview.lookupOptions ?? (soupNames.has(candidatePreview.dish) ? { soup: true } : undefined),
      )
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
      if (target.closest(".meal-dish-popover") || target.closest("[data-dish-preview]") || target.closest("[data-dish-tile-media]")) return;
      closePreview();
    };

    document.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("pointerdown", handlePointerDown, true);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
      document.removeEventListener("pointerdown", handlePointerDown, true);
    };
  }, [activePreview, closePreview]);

  const handleDishClick = useCallback((dish: string, anchor: HTMLElement, preferredSide: "top" | "bottom", lookupOptions?: MealImageLookupOptions) => {
    clearHoverTimers();
    pointerInPopoverRef.current = false;
    setHoverPreview(null);
    setPinnedPreview((current) =>
      current?.dish === dish && current.anchor === anchor
        ? null
        : { dish, anchor, preferredSide, lookupOptions },
    );
  }, [clearHoverTimers]);

  const handleDishPointerEnter = useCallback((
    dish: string,
    anchor: HTMLElement,
    preferredSide: "top" | "bottom",
    pointerType: string,
    lookupOptions?: MealImageLookupOptions,
  ) => {
    if (pointerType !== "mouse") return;
    const currentPin = pinnedRef.current;
    if (currentPin && (currentPin.dish !== dish || currentPin.anchor !== anchor)) return;
    clearHoverTimers();
    const delay = hoverPreviewRef.current ? SOURCE_HOVER_SKIP_DELAY_MS : SOURCE_HOVER_OPEN_DELAY_MS;
    hoverOpenTimerRef.current = setTimeout(() => {
      setHoverPreview({ dish, anchor, preferredSide, lookupOptions });
    }, delay);
  }, [clearHoverTimers]);

  const handleDishPointerLeave = useCallback((pointerType: string) => {
    if (pointerType !== "mouse") return;
    clearHoverTimers();
    hoverCloseTimerRef.current = setTimeout(() => {
      if (!pointerInPopoverRef.current) setHoverPreview(null);
    }, SOURCE_HOVER_CLOSE_DELAY_MS);
  }, [clearHoverTimers]);

  const handleDishFocus = useCallback((dish: string, anchor: HTMLElement, preferredSide: "top" | "bottom", lookupOptions?: MealImageLookupOptions) => {
    try {
      if (!anchor.matches(":focus-visible")) return;
    } catch {
      return;
    }
    clearHoverTimers();
    setHoverPreview({ dish, anchor, preferredSide, lookupOptions });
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
    }, SOURCE_HOVER_CLOSE_DELAY_MS);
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
                activeIsVegetarian={activePreview ? Boolean(activePreview.lookupOptions?.vegetarian) : undefined}
                pinnedIsVegetarian={pinnedPreview ? Boolean(pinnedPreview.lookupOptions?.vegetarian) : undefined}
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
