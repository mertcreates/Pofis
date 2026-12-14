"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, RefreshCw, Search, SlidersHorizontal, Star, X } from "lucide-react";
import { InlineNotice } from "@/components/inline-notice";
import {
  readCampaignFavorites,
  toggleCampaignFavorite,
  writeCampaignFavorites,
  type FavoriteScope,
} from "@/data/campaign-favorites";
import {
  detectNewCampaignIds,
  readSeenCampaignIds,
  writeSeenCampaignIds,
} from "@/data/campaign-seen";
import { useCampaigns, type CampaignDemoLoader, type CampaignsState } from "@/data/use-campaigns";
import {
  cityLabel,
  countCampaignCategories,
  daysUntilCampaignEnd,
  filterCampaigns,
  formatCampaignEndDate,
  formatCampaignUpdatedTime,
  groupCampaignSections,
  sortCampaigns,
  summarizeCategories,
  summarizeCities,
  type CampaignSortMode,
} from "@/lib/campaigns/formatting";
import type { CampaignItem } from "@/lib/campaigns/types";
import { ui } from "@/lib/ui-text.js";
import { CampaignDetailModal } from "./campaign-detail-modal";
import "./campaigns.css";

const MAX_SEGMENTED_CITIES = 4;
const ENDING_SOON_DAYS = 14;

const CampaignCard = memo(function CampaignCard({
  item,
  headingTag,
  hideCategory,
  hideFeaturedTag,
  isFavorite,
  isNew,
  today,
  onOpen,
  onToggleFavorite,
}: {
  item: CampaignItem;
  headingTag: "h2" | "h3";
  hideCategory?: boolean;
  hideFeaturedTag?: boolean;
  isFavorite: boolean;
  isNew: boolean;
  today?: string;
  onOpen: (item: CampaignItem) => void;
  onToggleFavorite: (id: string) => void;
}) {
  const Heading = headingTag;
  const favLabel = isFavorite
    ? ui.campaigns.removeFavoriteFor(item.brand)
    : ui.campaigns.addFavoriteFor(item.brand);
  const formattedEnd = formatCampaignEndDate(item.endDate);
  const daysLeft = daysUntilCampaignEnd(item.endDate, today);
  const isEndingSoon = daysLeft !== null && daysLeft >= 0 && daysLeft <= ENDING_SOON_DAYS;
  const endLabel = isEndingSoon
    ? daysLeft === 0
      ? ui.campaigns.endingToday
      : daysLeft === 1
        ? ui.campaigns.endingTomorrow
        : ui.campaigns.endingInDays(daysLeft)
    : ui.campaigns.endDateMeta(formattedEnd);
  const metaLocation = hideCategory
    ? cityLabel(item.city)
    : `${item.category} · ${cityLabel(item.city)}`;

  return (
    <article
      className={`campaign-card${item.featured ? " campaign-card--featured" : ""}`}
    >
      <div className="campaign-card-body">
        <div className="campaign-card-top">
          <Heading className="campaign-brand-heading">
            <button
              type="button"
              className="campaign-card-open"
              onClick={() => onOpen(item)}
            >
              <span className="campaign-brand">{item.brand}</span>
            </button>
          </Heading>
          <div className="campaign-card-top-right">
            <span className={`campaign-rate${item.rateSummary ? "" : " campaign-rate--muted"}`}>
              {item.rateSummary ?? ui.campaigns.specialRate}
            </span>
            <button
              type="button"
              className="campaign-fav-btn"
              data-favorited={isFavorite || undefined}
              aria-pressed={isFavorite}
              aria-label={favLabel}
              title={favLabel}
              onClick={() => onToggleFavorite(item.id)}
            >
              <Star size={15} fill={isFavorite ? "currentColor" : "none"} aria-hidden="true" />
            </button>
          </div>
        </div>
        {item.cardSummary && <p className="campaign-summary">{item.cardSummary}</p>}
      </div>
      <div className="campaign-card-meta">
        <span className="campaign-meta-left">{metaLocation}</span>
        <span className="campaign-meta-right">
          {item.featured && !hideFeaturedTag && (
            <span className="campaign-featured-tag">{ui.campaigns.featuredLabel}</span>
          )}
          {isNew && (
            <span className="campaign-new-badge">{ui.campaigns.newBadge}</span>
          )}
          {item.codes.length > 0 && (
            <span className="campaign-code-hint">{ui.campaigns.codeBadge}</span>
          )}
          <span
            className={`campaign-end-date${isEndingSoon ? " campaign-end-date--soon" : ""}`}
            title={ui.campaigns.validUntil(formattedEnd)}
          >
            {endLabel}
          </span>
        </span>
      </div>
    </article>
  );
});

function CampaignsSkeleton() {
  return (
    <div className="campaigns-grid-wrap" aria-hidden="true">
      <div className="campaigns-grid">
        {Array.from({ length: 6 }, (_, index) => (
          <div className="campaign-skeleton-card" key={index}>
            <div className="campaign-card-body">
              <div className="campaign-skeleton-row">
                <span className="campaign-skeleton-line campaign-skeleton-brand" />
                <span className="campaign-skeleton-line campaign-skeleton-rate" />
              </div>
              <span className="campaign-skeleton-line campaign-skeleton-summary" />
            </div>
            <span className="campaign-skeleton-line campaign-skeleton-meta" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function CampaignsView({
  visible,
  state,
  refreshing,
  refreshError,
  favoriteIds,
  newIds = [],
  today,
  onSelectCampaign,
  onToggleFavorite,
  onMarkAllSeen,
  onRetry,
  onRefresh,
}: {
  visible: boolean;
  state: CampaignsState;
  refreshing: boolean;
  refreshError: boolean;
  favoriteIds: readonly string[];
  newIds?: readonly string[];
  today?: string;
  onSelectCampaign?: (item: CampaignItem) => void;
  onToggleFavorite: (id: string) => void;
  onMarkAllSeen?: () => void;
  onRetry: () => void;
  onRefresh: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const wasRefreshingRef = useRef(refreshing);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [city, setCity] = useState("all");
  const [cityExclusive, setCityExclusive] = useState(false);
  const [codesOnly, setCodesOnly] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sortBy, setSortBy] = useState<CampaignSortMode>("default");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState("");

  const campaigns = useMemo(() => (state.kind === "loaded" ? state.data.campaigns : []), [state]);
  const selected = useMemo(
    () => (selectedId ? campaigns.find((item) => item.id === selectedId) ?? null : null),
    [campaigns, selectedId],
  );

  useEffect(() => {
    if (visible) {
      headingRef.current?.focus();
    } else {
      setSelectedId(null);
    }
  }, [visible]);

  useEffect(() => {
    const prev = wasRefreshingRef.current;
    wasRefreshingRef.current = refreshing;
    if (prev && !refreshing && !refreshError && state.kind === "loaded") {
      setStatusMessage(ui.campaigns.refreshedAnnouncement);
    } else if (refreshing) {
      setStatusMessage("");
    }
  }, [refreshing, refreshError, state.kind]);

  useEffect(() => {
    if (!visible || selected) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      const active = document.activeElement as HTMLElement | null;
      const tag = active?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || active?.isContentEditable) return;
      if (!searchInputRef.current) return;
      event.preventDefault();
      searchInputRef.current.focus();
      searchInputRef.current.select();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [visible, selected]);

  const favoriteSet = useMemo(() => new Set(favoriteIds), [favoriteIds]);
  const newSet = useMemo(() => new Set(newIds), [newIds]);
  const favoriteCount = useMemo(
    () => campaigns.filter((item) => favoriteSet.has(item.id)).length,
    [campaigns, favoriteSet],
  );
  const cities = useMemo(() => summarizeCities(campaigns), [campaigns]);
  const isSpecificCity = city !== "all" && city !== "general";

  const activeFavoriteSet = favoritesOnly ? favoriteSet : undefined;
  const baseCategories = useMemo(() => summarizeCategories(campaigns), [campaigns]);

  const contextForCategories = useMemo(
    () =>
      filterCampaigns(campaigns, {
        query,
        category: "all",
        city,
        cityExclusive,
        codesOnly,
        favoritesOnly,
        favoriteIds: activeFavoriteSet,
      }),
    [campaigns, query, city, cityExclusive, codesOnly, favoritesOnly, activeFavoriteSet],
  );
  const categories = useMemo(
    () => countCampaignCategories(baseCategories, contextForCategories),
    [baseCategories, contextForCategories],
  );

  const filtered = useMemo(() => {
    const byCategory = category === "all"
      ? contextForCategories
      : contextForCategories.filter((item) => item.category === category);
    return sortBy === "default" ? byCategory : sortCampaigns(byCategory, sortBy);
  }, [contextForCategories, category, sortBy]);

  const cityOptions = useMemo(() => {
    const options = [
      { value: "all", label: ui.campaigns.cityAll },
      { value: "general", label: ui.campaigns.cityGeneral },
    ];
    for (const item of cities) options.push({ value: item, label: item });
    return options;
  }, [cities]);

  function handleCityChange(nextCity: string) {
    setCity(nextCity);
    if (nextCity === "all" || nextCity === "general") {
      setCityExclusive(false);
    }
  }

  function resetFilters() {
    setQuery("");
    setCategory("all");
    setCity("all");
    setCityExclusive(false);
    setCodesOnly(false);
    setFavoritesOnly(false);
    setMobileFiltersOpen(false);
    if (typeof window !== "undefined") {
      window.requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }

  const activeChips = useMemo(() => {
    const chips: Array<{ id: string; label: string; onRemove: () => void }> = [];
    const trimmedQuery = query.trim();
    if (trimmedQuery) {
      chips.push({ id: "query", label: `“${trimmedQuery}”`, onRemove: () => setQuery("") });
    }
    if (category !== "all") {
      chips.push({ id: "category", label: category, onRemove: () => setCategory("all") });
    }
    if (city === "general") {
      chips.push({ id: "city", label: ui.campaigns.cityGeneral, onRemove: () => handleCityChange("all") });
    } else if (isSpecificCity) {
      chips.push({
        id: "city",
        label: cityExclusive ? ui.campaigns.cityOnlyToggle(city) : ui.campaigns.cityWithGeneral(city),
        onRemove: () => handleCityChange("all"),
      });
    }
    if (codesOnly) {
      chips.push({ id: "codes", label: ui.campaigns.codesOnly, onRemove: () => setCodesOnly(false) });
    }
    if (favoritesOnly) {
      chips.push({ id: "favorites", label: ui.campaigns.favoritesOnly, onRemove: () => setFavoritesOnly(false) });
    }
    return chips;
  }, [query, category, city, isSpecificCity, cityExclusive, codesOnly, favoritesOnly]);

  const mobileSecondaryFilterCount =
    (category !== "all" ? 1 : 0) +
    (city !== "all" ? 1 : 0) +
    (codesOnly ? 1 : 0) +
    (favoritesOnly ? 1 : 0);

  const loading = state.kind === "loading" || state.kind === "idle";
  const countText =
    state.kind !== "loaded"
      ? ""
      : filtered.length === campaigns.length
        ? ui.campaigns.activeCount(campaigns.length)
        : ui.campaigns.filteredCount(filtered.length, campaigns.length);
  const updatedTime = state.kind === "loaded" ? formatCampaignUpdatedTime(state.data.fetchedAt) : null;

  const useGroupedSections = sortBy === "default";
  const sections = useMemo(
    () =>
      useGroupedSections
        ? groupCampaignSections(filtered, { separateFeatured: category === "all" })
        : [],
    [useGroupedSections, filtered, category],
  );
  const displayOrder = useMemo(
    () => (useGroupedSections ? sections.flatMap((section) => section.items) : filtered),
    [useGroupedSections, sections, filtered],
  );

  const selectedIndex = selected ? displayOrder.findIndex((item) => item.id === selected.id) : -1;
  const hasPrev = selectedIndex > 0;
  const hasNext = selectedIndex >= 0 && selectedIndex < displayOrder.length - 1;
  const positionLabel =
    selectedIndex >= 0 && displayOrder.length > 1 ? `${selectedIndex + 1} / ${displayOrder.length}` : undefined;

  const openCampaign = useCallback((item: CampaignItem) => {
    setSelectedId(item.id);
    onSelectCampaign?.(item);
  }, [onSelectCampaign]);

  return (
    <section
      className="campaigns-page"
      hidden={!visible}
      aria-labelledby="campaigns-title"
      aria-busy={state.kind === "loading" || refreshing}
    >
      <header className="campaigns-header">
        <h1 id="campaigns-title" ref={headingRef} tabIndex={-1}>
          {ui.campaigns.title}
        </h1>
        <div className="campaigns-header-meta">
          {countText && (
            <span className="campaigns-count" aria-live="polite" aria-atomic="true">
              {countText}
            </span>
          )}
          {updatedTime && (
            <span className="campaigns-updated">{ui.campaigns.updatedAt(updatedTime)}</span>
          )}
          <button
            type="button"
            className="campaigns-refresh-btn"
            onClick={onRefresh}
            disabled={loading || refreshing}
            aria-busy={refreshing || undefined}
          >
            <RefreshCw size={14} className={refreshing ? "is-spinning" : undefined} aria-hidden="true" />
            <span>{refreshing ? ui.campaigns.refreshing : ui.campaigns.refresh}</span>
          </button>
        </div>
      </header>

      <p className="visually-hidden" role="status">
        {state.kind === "loading" ? ui.campaigns.loading : statusMessage}
      </p>

      {refreshError && state.kind === "loaded" && (
        <div className="campaigns-refresh-notice">
          <InlineNotice tone="warning">
            <span className="campaigns-notice-row">
              <span>{ui.campaigns.refreshFailed}</span>
              <button
                type="button"
                className="campaigns-notice-retry"
                onClick={onRefresh}
                disabled={refreshing}
              >
                {ui.campaigns.retry}
              </button>
            </span>
          </InlineNotice>
        </div>
      )}

      {loading ? (
        <CampaignsSkeleton />
      ) : state.kind === "error" ? (
        <div className="campaigns-state-box" role="alert">
          <p>{ui.campaigns.unavailable}</p>
          <button type="button" className="text-button" onClick={onRetry}>
            {ui.campaigns.retry}
          </button>
        </div>
      ) : campaigns.length === 0 ? (
        <div className="campaigns-state-box" role="status">
          <p>{ui.campaigns.emptySource}</p>
        </div>
      ) : (
        <>
          <div className="campaigns-filters">
            <div className="campaigns-toolbar-primary">
              <div className="campaigns-search-wrap">
                <span className="campaigns-search-icon" aria-hidden="true">
                  <Search size={16} />
                </span>
                <input
                  ref={searchInputRef}
                  type="search"
                  className="campaigns-search-input"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={ui.campaigns.searchPlaceholder}
                  aria-label={ui.campaigns.searchLabel}
                />
                {query ? (
                  <button
                    type="button"
                    className="campaigns-search-clear"
                    aria-label={ui.campaigns.clearSearch}
                    onClick={() => {
                      setQuery("");
                      searchInputRef.current?.focus();
                    }}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                ) : (
                  <kbd className="campaigns-search-kbd" aria-hidden="true">/</kbd>
                )}
              </div>

              <button
                type="button"
                className="campaigns-mobile-filter-btn"
                aria-expanded={mobileFiltersOpen}
                aria-controls="campaigns-filter-panel"
                onClick={() => setMobileFiltersOpen((open) => !open)}
              >
                <SlidersHorizontal size={14} aria-hidden="true" />
                <span>
                  {mobileSecondaryFilterCount > 0
                    ? ui.campaigns.filterButtonWithCount(mobileSecondaryFilterCount)
                    : ui.campaigns.filterButton}
                </span>
              </button>

              <div className="campaigns-sort-wrap">
                <label htmlFor="campaigns-sort" className="campaigns-sort-label">
                  {ui.campaigns.sortLabel}
                </label>
                <div className="campaigns-select-box">
                  <select
                    id="campaigns-sort"
                    className="campaigns-sort-select"
                    value={sortBy}
                    onChange={(event) => setSortBy(event.target.value as CampaignSortMode)}
                    aria-label={ui.campaigns.sortLabel}
                  >
                    <option value="default">{ui.campaigns.sortDefault}</option>
                    <option value="newest">{ui.campaigns.sortNewest}</option>
                    <option value="ending-soon">{ui.campaigns.sortEndingSoon}</option>
                  </select>
                  <span className="campaigns-select-chevron" aria-hidden="true">
                    <ChevronDown size={15} />
                  </span>
                </div>
              </div>

              <div
                id="campaigns-filter-panel"
                className="campaigns-filter-panel"
                data-open={mobileFiltersOpen || undefined}
              >
                <div className="campaigns-category-wrap">
                  <select
                    className="campaigns-category-select"
                    value={category}
                    onChange={(event) => setCategory(event.target.value)}
                    aria-label={ui.campaigns.categoryLabel}
                  >
                    <option value="all">{ui.campaigns.allCategories()}</option>
                    {categories.map(([name, count]) => (
                      <option value={name} key={name} disabled={count === 0 && category !== name}>
                        {name} ({count})
                      </option>
                    ))}
                  </select>
                  <span className="campaigns-select-chevron" aria-hidden="true">
                    <ChevronDown size={15} />
                  </span>
                </div>

                {cityOptions.length <= MAX_SEGMENTED_CITIES ? (
                  <div className="campaigns-city-segment" role="group" aria-label={ui.campaigns.cityLabel}>
                    {cityOptions.map((option) => (
                      <button
                        type="button"
                        key={option.value}
                        aria-pressed={city === option.value}
                        onClick={() => handleCityChange(option.value)}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="campaigns-city-wrap">
                    <select
                      className="campaigns-city-select"
                      value={city}
                      onChange={(event) => handleCityChange(event.target.value)}
                      aria-label={ui.campaigns.cityLabel}
                    >
                      {cityOptions.map((option) => (
                        <option value={option.value} key={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <span className="campaigns-select-chevron" aria-hidden="true">
                      <ChevronDown size={15} />
                    </span>
                  </div>
                )}

                <div className="campaigns-toolbar-secondary">
                  <div className="campaigns-quick-toggles">
                    <button
                      type="button"
                      className="campaigns-toggle-btn"
                      aria-pressed={codesOnly}
                      onClick={() => setCodesOnly((current) => !current)}
                    >
                      {ui.campaigns.codesOnly}
                    </button>
                    <button
                      type="button"
                      className="campaigns-toggle-btn"
                      aria-pressed={favoritesOnly}
                      onClick={() => setFavoritesOnly((current) => !current)}
                    >
                      <Star size={13} fill={favoritesOnly ? "currentColor" : "none"} aria-hidden="true" />
                      <span>
                        {favoriteCount > 0 ? `${ui.campaigns.favoritesOnly} (${favoriteCount})` : ui.campaigns.favoritesOnly}
                      </span>
                    </button>
                    {isSpecificCity && (
                      <button
                        type="button"
                        className="campaigns-toggle-btn campaigns-toggle-btn--sub"
                        aria-pressed={cityExclusive}
                        onClick={() => setCityExclusive((current) => !current)}
                      >
                        {ui.campaigns.cityOnlyToggle(city)}
                      </button>
                    )}
                  </div>

                  {newIds.length > 0 && onMarkAllSeen && (
                    <button
                      type="button"
                      className="campaigns-mark-seen-btn"
                      onClick={onMarkAllSeen}
                    >
                      {ui.campaigns.markAllSeen}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {activeChips.length > 0 && filtered.length > 0 && (
              <div className="campaigns-active-filters" role="region" aria-label={ui.campaigns.activeFiltersLabel}>
                {activeChips.map((chip) => (
                  <button
                    type="button"
                    key={chip.id}
                    className="campaigns-active-chip"
                    aria-label={ui.campaigns.removeFilter(chip.label)}
                    onClick={chip.onRemove}
                  >
                    <span>{chip.label}</span>
                    <X size={12} aria-hidden="true" />
                  </button>
                ))}
                <button type="button" className="campaigns-clear-inline" onClick={resetFilters}>
                  {ui.campaigns.clearFilters}
                </button>
              </div>
            )}
          </div>

          {filtered.length === 0 ? (
            <div className="campaigns-state-box" role="status">
              <p>
                {favoritesOnly && favoriteCount === 0 && activeChips.length === 1
                  ? ui.campaigns.emptyFavorites
                  : activeChips.length > 0
                    ? ui.campaigns.emptyFilteredWithSummary(activeChips.map((chip) => chip.label).join(" · "))
                    : ui.campaigns.emptyFiltered}
              </p>
              {activeChips.length > 1 && (
                <div className="campaigns-active-filters">
                  {activeChips.map((chip) => (
                    <button
                      type="button"
                      key={chip.id}
                      className="campaigns-active-chip"
                      aria-label={ui.campaigns.removeFilter(chip.label)}
                      onClick={chip.onRemove}
                    >
                      <span>{chip.label}</span>
                      <X size={12} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              )}
              <button type="button" onClick={resetFilters}>
                {ui.campaigns.clearFilters}
              </button>
            </div>
          ) : useGroupedSections ? (
            <div className="campaigns-sections">
              {sections.map((section, sectionIndex) => {
                const headingId = `campaigns-section-${sectionIndex}`;
                return (
                  <section className="campaigns-section" key={section.id} aria-labelledby={headingId}>
                    <header className="campaigns-section-header">
                      <h2 id={headingId} className="campaigns-section-title">{section.title}</h2>
                      <span className="campaigns-section-count">{section.items.length}</span>
                    </header>
                    <div className="campaigns-grid-wrap">
                      <div className="campaigns-grid">
                        {section.items.map((item) => (
                          <CampaignCard
                            key={item.id}
                            item={item}
                            headingTag="h3"
                            hideCategory={section.hideCategoryInItem}
                            hideFeaturedTag={section.kind === "featured"}
                            isFavorite={favoriteSet.has(item.id)}
                            isNew={newSet.has(item.id)}
                            today={today}
                            onOpen={openCampaign}
                            onToggleFavorite={onToggleFavorite}
                          />
                        ))}
                      </div>
                    </div>
                  </section>
                );
              })}
            </div>
          ) : (
            <div className="campaigns-grid-wrap">
              <div className="campaigns-grid">
                {filtered.map((item) => (
                  <CampaignCard
                    key={item.id}
                    item={item}
                    headingTag="h2"
                    hideCategory={false}
                    hideFeaturedTag={false}
                    isFavorite={favoriteSet.has(item.id)}
                    isNew={newSet.has(item.id)}
                    today={today}
                    onOpen={openCampaign}
                    onToggleFavorite={onToggleFavorite}
                  />
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {selected && (
        <CampaignDetailModal
          campaign={selected}
          isFavorite={favoriteSet.has(selected.id)}
          onToggleFavorite={() => onToggleFavorite(selected.id)}
          onPrev={hasPrev ? () => openCampaign(displayOrder[selectedIndex - 1]!) : undefined}
          onNext={hasNext ? () => openCampaign(displayOrder[selectedIndex + 1]!) : undefined}
          positionLabel={positionLabel}
          onClose={() => setSelectedId(null)}
        />
      )}
    </section>
  );
}

export function CampaignsPage({
  visible,
  onSessionExpired,
  loader,
  today,
  accountKey,
  onNewCountChange,
}: {
  visible: boolean;
  onSessionExpired: (error: unknown) => Promise<void>;
  loader?: CampaignDemoLoader;
  today?: string;
  accountKey?: string | null;
  onNewCountChange?: (count: number) => void;
}) {
  const favoriteScope: FavoriteScope = loader ? "demo" : "live";
  const { state, refreshing, refreshError, retry, refresh } = useCampaigns(
    true,
    onSessionExpired,
    loader,
    today,
  );
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [newIds, setNewIds] = useState<string[]>([]);

  useEffect(() => {
    setFavoriteIds(readCampaignFavorites(favoriteScope, undefined, accountKey));
    setNewIds([]);
  }, [favoriteScope, accountKey]);

  const loadedCampaignIds = useMemo(
    () => (state.kind === "loaded" ? state.data.campaigns.map((item) => item.id) : null),
    [state],
  );

  useEffect(() => {
    if (!loadedCampaignIds) return;
    const stored = readSeenCampaignIds(favoriteScope, undefined, accountKey);
    if (stored === null) {
      if (loadedCampaignIds.length > 0) {
        writeSeenCampaignIds(loadedCampaignIds, favoriteScope, undefined, accountKey);
      }
      setNewIds([]);
      return;
    }
    const currentSet = new Set(loadedCampaignIds);
    const fresh = detectNewCampaignIds(loadedCampaignIds, stored);
    setNewIds((previous) => {
      const merged = new Set(previous.filter((id) => currentSet.has(id)));
      for (const id of fresh) merged.add(id);
      return [...merged];
    });
  }, [loadedCampaignIds, favoriteScope, accountKey]);

  useEffect(() => {
    onNewCountChange?.(newIds.length);
  }, [newIds.length, onNewCountChange]);

  function handleSelectCampaign(item: CampaignItem) {
    if (!newIds.includes(item.id)) return;
    const stored = readSeenCampaignIds(favoriteScope, undefined, accountKey) ?? [];
    writeSeenCampaignIds([...stored, item.id], favoriteScope, undefined, accountKey);
    setNewIds((current) => current.filter((id) => id !== item.id));
  }

  function handleMarkAllSeen() {
    if (!loadedCampaignIds || loadedCampaignIds.length === 0) return;
    const stored = readSeenCampaignIds(favoriteScope, undefined, accountKey) ?? [];
    writeSeenCampaignIds([...stored, ...loadedCampaignIds], favoriteScope, undefined, accountKey);
    setNewIds([]);
  }

  function handleToggleFavorite(id: string) {
    setFavoriteIds((current) => {
      const next = toggleCampaignFavorite(current, id);
      writeCampaignFavorites(next, favoriteScope, undefined, accountKey);
      return next;
    });
  }

  return (
    <CampaignsView
      visible={visible}
      state={state}
      refreshing={refreshing}
      refreshError={refreshError}
      favoriteIds={favoriteIds}
      newIds={newIds}
      today={today}
      onSelectCampaign={handleSelectCampaign}
      onToggleFavorite={handleToggleFavorite}
      onMarkAllSeen={handleMarkAllSeen}
      onRetry={retry}
      onRefresh={refresh}
    />
  );
}
