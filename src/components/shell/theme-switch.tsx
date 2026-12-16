"use client";

import { useEffect, useId, useRef, useState, type CSSProperties } from "react";
import { Check, Monitor, Moon, Sun } from "lucide-react";
import type { useAppearance } from "@/data/use-appearance";
import {
  DEFAULT_PALETTE_ID,
  THEME_CATALOG,
  isDualModePalette,
  supportsThemeMode,
  type ThemeMode,
} from "@/lib/theme";
import { ui } from "@/lib/ui-text.js";
import "./theme-switch.css";

export type ShellAppearance = Pick<
  ReturnType<typeof useAppearance>,
  "theme" | "ready" | "error" | "save"
> &
  Partial<Omit<ReturnType<typeof useAppearance>, "theme" | "ready" | "error" | "save">>;

export default function ThemeSwitch({ appearance }: { appearance: ShellAppearance }) {
  const id = useId();
  const popoverRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const mode = appearance.mode ?? appearance.theme;
  const palettes = appearance.palettes ?? THEME_CATALOG;
  const lightPalette = appearance.lightPalette ?? DEFAULT_PALETTE_ID;
  const darkPalette = appearance.darkPalette ?? DEFAULT_PALETTE_ID;
  const activePalette =
    appearance.activePalette ?? (appearance.theme === "dark" ? darkPalette : lightPalette);
  const isDefaultPalettes =
    appearance.isDefaultPalettes ??
    (lightPalette === DEFAULT_PALETTE_ID && darkPalette === DEFAULT_PALETTE_ID);

  const [open, setOpen] = useState(false);
  const [splitModes, setSplitModes] = useState(lightPalette !== darkPalette);
  const [editingMode, setEditingMode] = useState<ThemeMode>(appearance.theme);
  const [position, setPosition] = useState({ left: 16, top: 16 });

  useEffect(() => {
    const close = () => popoverRef.current?.hidePopover?.();
    const onScroll = (event: Event) => {
      if (!popoverRef.current?.contains(event.target as Node)) close();
    };
    window.addEventListener("resize", close);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, []);

  const dark = appearance.theme === "dark";
  const CurrentIcon = dark ? Moon : Sun;
  const displayMode: ThemeMode = splitModes ? editingMode : appearance.theme;
  const selectedId = splitModes
    ? editingMode === "dark"
      ? darkPalette
      : lightPalette
    : activePalette;

  const availablePalettes = palettes.filter((palette) => supportsThemeMode(palette, displayMode));
  const dualPalettes = availablePalettes.filter(isDualModePalette);
  const modeOnlyPalettes = availablePalettes.filter((palette) => !isDualModePalette(palette));
  const paletteGroups = [
    { label: ui.theme.dualModeGroup, items: dualPalettes },
    {
      label: displayMode === "dark" ? ui.theme.darkOnlyGroup : ui.theme.lightOnlyGroup,
      items: modeOnlyPalettes,
    },
  ].filter((group) => group.items.length > 0);

  function toggleSplitModes() {
    if (splitModes) {
      setSplitModes(false);
      const current = palettes.find((palette) => palette.id === activePalette);
      if (current && isDualModePalette(current)) {
        appearance.setPalette?.(activePalette);
      }
    } else {
      setEditingMode(appearance.theme);
      setSplitModes(true);
    }
  }

  function selectPalette(paletteId: string) {
    if (splitModes) {
      if (editingMode === "dark") {
        appearance.setDarkPalette?.(paletteId);
      } else {
        appearance.setLightPalette?.(paletteId);
      }
    } else {
      appearance.setPalette?.(paletteId);
    }
  }

  function handleReset() {
    appearance.resetPalettes?.();
    setSplitModes(false);
  }

  return (
    <>
      <button
        ref={triggerRef}
        className="theme-switch"
        type="button"
        popoverTarget={id}
        aria-controls={id}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ui.theme.openAppearance}
        title={ui.theme.openAppearance}
        disabled={!appearance.ready}
        onClick={(event) => {
          const bounds = event.currentTarget.getBoundingClientRect();
          const clientWidth = document.documentElement.clientWidth;
          const panelWidth = Math.min(320, clientWidth - 32);
          const preferLeftAlign =
            bounds.left < clientWidth / 2 && bounds.left + panelWidth <= clientWidth - 16;
          const left = preferLeftAlign
            ? Math.max(16, bounds.left)
            : Math.max(16, Math.min(bounds.right - panelWidth, clientWidth - panelWidth - 16));
          const top = Math.max(16, bounds.bottom + 8);
          setPosition({ left, top });
        }}
      >
        <CurrentIcon size={17} strokeWidth={1.75} aria-hidden="true" />
        <span className="theme-switch-dot" aria-hidden="true" />
      </button>

      <div
        id={id}
        ref={popoverRef}
        className="appearance-popover"
        popover="auto"
        role="dialog"
        aria-label={ui.theme.panelTitle}
        style={
          {
            left: position.left,
            top: position.top,
            "--appearance-popover-top": `${position.top}px`,
          } as CSSProperties
        }
        onToggle={(event) => {
          const isOpen = event.newState === "open";
          setOpen(isOpen);
          if (isOpen) {
            setSplitModes(lightPalette !== darkPalette);
            setEditingMode(appearance.theme);
          }
        }}
      >
        <div className="appearance-section">
          <span className="appearance-section-label">{ui.theme.modeLabel}</span>
          <div className="appearance-segmented" role="group" aria-label={ui.theme.modeLabel}>
            {(
              [
                ["system", Monitor],
                ["light", Sun],
                ["dark", Moon],
              ] as const
            ).map(([value, ModeIcon]) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => appearance.save(value)}
              >
                <ModeIcon size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>{ui.theme.modes[value]}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="appearance-section">
          <div className="appearance-section-head">
            <span className="appearance-section-label">{ui.theme.paletteLabel}</span>
            <button
              type="button"
              role="switch"
              aria-checked={splitModes}
              className="appearance-split-switch"
              onClick={toggleSplitModes}
            >
              <span>{ui.theme.separateModes}</span>
              <span className="appearance-switch-track" aria-hidden="true" />
            </button>
          </div>

          {splitModes && (
            <div className="appearance-split-controls">
              <div
                className="appearance-segmented appearance-segmented-two"
                role="group"
                aria-label={ui.theme.editTargetLabel}
              >
                <button
                  type="button"
                  aria-pressed={editingMode === "light"}
                  onClick={() => setEditingMode("light")}
                >
                  <Sun size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>{ui.theme.editingLight}</span>
                </button>
                <button
                  type="button"
                  aria-pressed={editingMode === "dark"}
                  onClick={() => setEditingMode("dark")}
                >
                  <Moon size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>{ui.theme.editingDark}</span>
                </button>
              </div>
              {editingMode !== appearance.theme && (
                <p className="appearance-hint">{ui.theme.editingInactiveHint(editingMode)}</p>
              )}
            </div>
          )}

          {paletteGroups.map((group) => (
            <div key={group.label} className="appearance-palette-group">
              <span className="appearance-group-label">{group.label}</span>
              <div className="appearance-palette-grid" role="group" aria-label={group.label}>
                {group.items.map((palette) => {
                  const selected = selectedId === palette.id;
                  const tokens = palette.modes[displayMode]!;
                  return (
                    <button
                      key={palette.id}
                      type="button"
                      className="appearance-palette-tile"
                      aria-pressed={selected}
                      onClick={() => selectPalette(palette.id)}
                    >
                      <span className="appearance-swatch" aria-hidden="true">
                        <span
                          className="appearance-swatch-sidebar"
                          style={{ backgroundColor: tokens.sidebar }}
                        />
                        <span
                          className="appearance-swatch-room"
                          style={{ backgroundColor: tokens.surface }}
                        >
                          <span
                            className="appearance-swatch-accent"
                            style={{ backgroundColor: tokens.accent }}
                          />
                        </span>
                      </span>
                      <span className="appearance-palette-name">{palette.name}</span>
                      {selected && (
                        <Check
                          size={14}
                          strokeWidth={2.25}
                          className="appearance-palette-check"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {!isDefaultPalettes && (
          <div className="appearance-footer">
            <button type="button" className="appearance-reset" onClick={handleReset}>
              {ui.theme.resetPalettes}
            </button>
          </div>
        )}
      </div>
    </>
  );
}
