"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, RefreshCw, Search, Star, X } from "lucide-react";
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
  filterCampaigns,
  formatCampaignEndDate,
  summarizeCategories,
  summarizeCities,
  type CampaignSortMode,
} from "@/lib/campaigns/formatting";
import type { CampaignItem } from "@/lib/campaigns/types";
import { ui } from "@/lib/ui-text.js";
import { CampaignDetailModal } from "./campaign-detail-modal";
import "./campaigns.css";

function CampaignsSkeleton() {
  return (
    <div className="campaigns-grid" aria-hidden="true">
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
  );
}

export function CampaignsView({
  visible,
  state,
  refreshing,
  refreshError,
  favoriteIds,
  newIds = [],
  onSelectCampaign,
  onToggleFavorite,
  onRetry,
  onRefresh,
}: {
  visible: boolean;
  state: CampaignsState;
  refreshing: boolean;
  refreshError: boolean;
  favoriteIds: readonly string[];
  newIds?: readonly string[];
  onSelectCampaign?: (item: CampaignItem) => void;
  onToggleFavorite: (id: string) => void;
  onRetry: () => void;
  onRefresh: () => void;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [city, setCity] = useState("all");
  const [codesOnly, setCodesOnly] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sortBy, setSortBy] = useState<CampaignSortMode>("default");
  const [selectedId, setSelectedId] = useState<string | null>(null);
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
  const categories = useMemo(() => summarizeCategories(campaigns), [campaigns]);
  const cities = useMemo(() => summarizeCities(campaigns), [campaigns]);
  const filtered = useMemo(
    () => filterCampaigns(campaigns, {
      query,
      category,
      city,
      codesOnly,
      favoritesOnly,
      favoriteIds: favoriteSet,
      sortBy,
    }),
    [campaigns, query, category, city, codesOnly, favoritesOnly, favoriteSet, sortBy],
  );

  const cityOptions = useMemo(() => {
    const options = [
      { value: "all", label: ui.campaigns.cityAll },
      { value: "general", label: ui.campaigns.cityGeneral },
    ];
    for (const item of cities) options.push({ value: item, label: item });
    return options;
  }, [cities]);

  function resetFilters() {
    setQuery("");
    setCategory("all");
    setCity("all");
    setCodesOnly(false);
    setFavoritesOnly(false);
  }

  const loading = state.kind === "loading" || state.kind === "idle";
  const countText = state.kind !== "loaded"
    ? ""
    : filtered.length === campaigns.length
      ? ui.campaigns.activeCount(campaigns.length)
      : ui.campaigns.filteredCount(filtered.length, campaigns.length);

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
          {countText && <span className="campaigns-count">{countText}</span>}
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
        {state.kind === "loading" ? ui.campaigns.loading : ""}
      </p>

      {refreshError && state.kind === "loaded" && (
        <div className="campaigns-refresh-notice">
          <InlineNotice tone="warning">{ui.campaigns.refreshFailed}</InlineNotice>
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
                  onClick={() => setQuery("")}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              ) : (
                <kbd className="campaigns-search-kbd" aria-hidden="true">/</kbd>
              )}
            </div>

            <div className="campaigns-category-wrap">
              <select
                className="campaigns-category-select"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                aria-label={ui.campaigns.categoryLabel}
              >
                <option value="all">{ui.campaigns.allCategories(campaigns.length)}</option>
                {categories.map(([name, count]) => (
                  <option value={name} key={name}>
                    {name} ({count})
                  </option>
                ))}
              </select>
              <span className="campaigns-select-chevron" aria-hidden="true">
                <ChevronDown size={15} />
              </span>
            </div>

            <div className="campaigns-sort-wrap">
              <select
                className="campaigns-sort-select"
                value={sortBy}
                onChange={(event) => setSortBy(event.target.value as CampaignSortMode)}
                aria-label={ui.campaigns.sortLabel}
              >
                <option value="default">{ui.campaigns.sortDefault}</option>
                <option value="ending-soon">{ui.campaigns.sortEndingSoon}</option>
              </select>
              <span className="campaigns-select-chevron" aria-hidden="true">
                <ChevronDown size={15} />
              </span>
            </div>

            <div className="campaigns-city-segment" role="group" aria-label={ui.campaigns.cityLabel}>
              {cityOptions.map((option) => (
                <button
                  type="button"
                  key={option.value}
                  aria-pressed={city === option.value}
                  onClick={() => setCity(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>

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
                <Star size={13} fill={favoritesOnly || favoriteCount > 0 ? "currentColor" : "none"} aria-hidden="true" />
                <span>
                  {favoriteCount > 0 ? `${ui.campaigns.favoritesOnly} (${favoriteCount})` : ui.campaigns.favoritesOnly}
                </span>
              </button>
            </div>
          </div>

          {filtered.length === 0 ? (
            <div className="campaigns-state-box" role="status">
              <p>{ui.campaigns.emptyFiltered}</p>
              <button type="button" onClick={resetFilters}>
                {ui.campaigns.clearFilters}
              </button>
            </div>
          ) : (
            <div className="campaigns-grid">
              {filtered.map((item) => {
                const isFavorite = favoriteSet.has(item.id);
                const isNew = newSet.has(item.id);
                const favLabel = isFavorite ? ui.campaigns.removeFavorite : ui.campaigns.addFavorite;
                return (
                  <article
                    key={item.id}
                    className={`campaign-card${item.featured ? " campaign-card--featured" : ""}`}
                  >
                    <div className="campaign-card-body">
                      <div className="campaign-card-top">
                        <span className="campaign-brand-wrap">
                          {item.featured && (
                            <span
                              className="campaign-featured-dot"
                              title={ui.campaigns.featuredLabel}
                              aria-hidden="true"
                            />
                          )}
                          <button
                            type="button"
                            className="campaign-card-open"
                            onClick={() => {
                              setSelectedId(item.id);
                              onSelectCampaign?.(item);
                            }}
                          >
                            <span className="campaign-brand">{item.brand}</span>
                          </button>
                        </span>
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
                      <span className="campaign-meta-left">
                        {item.category} · {cityLabel(item.city)}
                      </span>
                      <span className="campaign-meta-right">
                        {isNew && (
                          <span className="campaign-new-badge">{ui.campaigns.newBadge}</span>
                        )}
                        {item.codes.length > 0 && (
                          <span className="campaign-code-hint">{ui.campaigns.codeBadge}</span>
                        )}
                        <span>{formatCampaignEndDate(item.endDate)}</span>
                      </span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {selected && (
        <CampaignDetailModal
          campaign={selected}
          isFavorite={favoriteSet.has(selected.id)}
          onToggleFavorite={() => onToggleFavorite(selected.id)}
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
  const wasVisibleRef = useRef(visible);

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
    const previouslyVisible = wasVisibleRef.current;
    wasVisibleRef.current = visible;
    if (previouslyVisible && !visible && loadedCampaignIds && loadedCampaignIds.length > 0) {
      const stored = readSeenCampaignIds(favoriteScope, undefined, accountKey) ?? [];
      writeSeenCampaignIds([...stored, ...loadedCampaignIds], favoriteScope, undefined, accountKey);
      setNewIds([]);
    }
  }, [visible, loadedCampaignIds, favoriteScope, accountKey]);

  useEffect(() => {
    onNewCountChange?.(newIds.length);
  }, [newIds.length, onNewCountChange]);

  function handleSelectCampaign(item: CampaignItem) {
    if (!newIds.includes(item.id)) return;
    const stored = readSeenCampaignIds(favoriteScope, undefined, accountKey) ?? [];
    writeSeenCampaignIds([...stored, item.id], favoriteScope, undefined, accountKey);
    setNewIds((current) => current.filter((id) => id !== item.id));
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
      onSelectCampaign={handleSelectCampaign}
      onToggleFavorite={handleToggleFavorite}
      onRetry={retry}
      onRefresh={refresh}
    />
  );
}
