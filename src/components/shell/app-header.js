"use client";

import { useEffect, useId, useRef, useState } from "react";
import { product, ui } from "@/lib/ui-text.js";
import Icon from "../ui-icon.js";
import ThemeSwitch from "./theme-switch.js";

export default function AppHeader({
  connected,
  busy,
  onDisconnect,
  appearance,
  settingsOpen = false,
  mealsOpen = false,
  showMeals = false,
  showAnnualLeave = false,
  annualLeaveOpen = false,
  showCampaigns = false,
  campaignsOpen = false,
  campaignsNewCount = 0,
  changelogOpen = false,
  onSection,
  onOpenAnnualLeave = undefined,
  onOpenCampaigns,
  updateAvailable = false,
  canCheckUpdate = false,
  updateCheckState = "idle",
  onCheckUpdate,
  onOpenUpdate,
  showNotifications = false,
  notificationsOpen = false,
  onOpenNotifications,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuId = useId();
  const headerRef = useRef(null);
  const menuButton = useRef(null);
  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      menuButton.current?.focus();
    };
    const onPointerDown = (event) => {
      if (headerRef.current?.contains(event.target)) return;
      setMenuOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [menuOpen]);
  function selectSection(nextSection) {
    if (menuOpen) {
      setMenuOpen(false);
      menuButton.current?.focus({ preventScroll: true });
    }
    onSection(nextSection);
  }
  const menuLabel = menuOpen ? ui.closeMenu : ui.openMenu;
  const hasUpdateControl = Boolean(updateAvailable || canCheckUpdate);
  return (
    <header className="app-header" ref={headerRef}>
      <div className="header-brand-row">
        <a className="wordmark" href="/">
          <img src="/pofi/pofi-mark-256.png" width="36" height="36" alt="" />
          <span>
            {product.wordmark}
            <span className="brand-dot">.</span>
          </span>
        </a>
        <div className="header-brand-controls">
          <ThemeSwitch
            theme={appearance.theme}
            ready={appearance.ready}
            onToggle={() =>
              appearance.save(appearance.theme === "dark" ? "light" : "dark")
            }
          />
          {connected && (
            <button
              className="mobile-menu-toggle"
              type="button"
              ref={menuButton}
              aria-label={menuLabel}
              title={menuLabel}
              aria-expanded={menuOpen}
              aria-controls={menuId}
              onClick={() => setMenuOpen((previous) => !previous)}
            >
              <Icon name={menuOpen ? "close" : "menu"} />
            </button>
          )}
        </div>
      </div>
      {connected && (
        <div
          className="header-menu"
          id={menuId}
          data-open={menuOpen}
          onClick={(event) => {
            if (event.target.closest("a")) setMenuOpen(false);
          }}
        >
          <div className="sidebar-menu">
            {(onSection || showAnnualLeave || showCampaigns || showNotifications) && (
              <nav className="sidebar-nav" aria-label={ui.mainMenu}>
                {onSection && (
                  <button
                    type="button"
                    aria-current={!annualLeaveOpen && !notificationsOpen && !campaignsOpen && !changelogOpen ? "page" : undefined}
                    onClick={() => selectSection("overview")}
                  >
                    <Icon name="layout" />
                    {ui.overview}
                  </button>
                )}
                {showAnnualLeave && (
                  <button
                    type="button"
                    aria-current={annualLeaveOpen ? "page" : undefined}
                    onClick={() => {
                      if (menuOpen) {
                        setMenuOpen(false);
                        menuButton.current?.focus({ preventScroll: true });
                      }
                      onOpenAnnualLeave?.();
                    }}
                  >
                    <Icon name="calendar" />
                    <span>{ui.annualLeave.nav}</span>
                  </button>
                )}
                {showCampaigns && (
                  <button
                    type="button"
                    aria-current={campaignsOpen ? "page" : undefined}
                    onClick={() => {
                      if (menuOpen) {
                        setMenuOpen(false);
                        menuButton.current?.focus({ preventScroll: true });
                      }
                      onOpenCampaigns?.();
                    }}
                  >
                    <Icon name="tag" />
                    <span>{ui.campaigns.nav}</span>
                    {campaignsNewCount > 0 && !campaignsOpen && (
                      <span
                        className="sidebar-nav-badge"
                        aria-label={ui.campaigns.newCountLabel(campaignsNewCount)}
                      >
                        {campaignsNewCount}
                      </span>
                    )}
                  </button>
                )}
                {showNotifications && (
                  <button
                    type="button"
                    aria-current={notificationsOpen ? "page" : undefined}
                    onClick={() => {
                      if (menuOpen) menuButton.current?.focus({ preventScroll: true });
                      setMenuOpen(false);
                      onOpenNotifications?.();
                    }}
                  >
                    <Icon name="bell" />
                    {ui.notifications.title}
                  </button>
                )}
              </nav>
            )}
            {onSection && (
              <div className="sidebar-nav sidebar-tools" role="group" aria-label={ui.quickAccess}>
                <span className="sidebar-section-label" aria-hidden="true">{ui.quickAccess}</span>
                {showMeals && (
                  <button
                    type="button"
                    aria-haspopup="dialog"
                    aria-expanded={mealsOpen}
                    onClick={() => selectSection("meals")}
                  >
                    <Icon name="utensils" />
                    {ui.meals.nav}
                  </button>
                )}
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={settingsOpen}
                  onClick={() => selectSection("settings")}
                >
                  <Icon name="calendar" />
                  {ui.settings}
                </button>
              </div>
            )}
          </div>
          {(hasUpdateControl || onDisconnect) && (
            <div className="header-actions">
              {updateAvailable && (
                <button
                  type="button"
                  className="text-button desktop-update-trigger"
                  aria-haspopup="dialog"
                  onClick={() => {
                    if (menuOpen) menuButton.current?.focus({ preventScroll: true });
                    setMenuOpen(false);
                    onOpenUpdate?.();
                  }}
                >
                  <Icon name="refresh" />
                  <span className="header-action-label">{ui.desktopUpdate.available}</span>
                </button>
              )}
              {!updateAvailable && canCheckUpdate && (
                <button
                  type="button"
                  className="text-button desktop-update-check"
                  disabled={updateCheckState === "checking"}
                  aria-live="polite"
                  aria-label={updateCheckState === "idle" ? ui.desktopUpdate.check : undefined}
                  title={ui.desktopUpdate.check}
                  onClick={() => {
                    if (menuOpen) menuButton.current?.focus({ preventScroll: true });
                    setMenuOpen(false);
                    void onCheckUpdate?.();
                  }}
                >
                  <Icon name="refresh" />
                  <span className="header-action-label">
                    {updateCheckState === "checking"
                      ? ui.desktopUpdate.checking
                      : updateCheckState === "up-to-date"
                        ? ui.desktopUpdate.upToDate
                        : updateCheckState === "error"
                          ? ui.desktopUpdate.checkError
                          : ui.desktopUpdate.checkShort}
                  </span>
                </button>
              )}
              {onDisconnect && (
                hasUpdateControl ? (
                  <button
                    className="header-disconnect-icon"
                    onClick={() => {
                      setMenuOpen(false);
                      onDisconnect();
                    }}
                    disabled={!!busy}
                    type="button"
                    aria-label={ui.disconnect}
                    title={ui.disconnect}
                  >
                    <Icon name="logout" />
                  </button>
                ) : (
                  <button
                    className="text-button header-disconnect"
                    onClick={() => {
                      setMenuOpen(false);
                      onDisconnect();
                    }}
                    disabled={!!busy}
                    type="button"
                  >
                    <Icon name="logout" />
                    {ui.disconnect}
                  </button>
                )
              )}
            </div>
          )}
        </div>
      )}
    </header>
  );
}
