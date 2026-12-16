"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  APPEARANCE_EVENT,
  APPEARANCE_STORAGE_KEY,
  DEFAULT_PALETTE_PREFERENCES,
  THEME_CATALOG,
  THEME_STORAGE_KEY,
  applyAppearanceToDocument,
  getThemePalette,
  getThemePaletteForMode,
  isDefaultPalettePreferences,
  normalizePalettePreferences,
  sanitizeTokenOverrides,
  serializePalettePreferences,
  themePreference,
  type ModeTokens,
  type PalettePreferences,
  type ThemeCustomOverrides,
  type ThemeMode,
  type ThemePreference,
} from "@/lib/theme";
import { ui } from "@/lib/ui-text.js";

function resolveThemeMode(pref: ThemePreference, systemDark: boolean): ThemeMode {
  if (pref === "dark") return "dark";
  if (pref === "light") return "light";
  return systemDark ? "dark" : "light";
}

export function useAppearance() {
  const [theme, setTheme] = useState<ThemeMode>("light");
  const [mode, setMode] = useState<ThemePreference>("system");
  const [palettesState, setPalettesState] = useState<PalettePreferences>(DEFAULT_PALETTE_PREFERENCES);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const preference = useRef<ThemePreference>("system");
  const palettesRef = useRef<PalettePreferences>(DEFAULT_PALETTE_PREFERENCES);

  useEffect(() => {
    if (ready) {
      applyAppearanceToDocument(theme, palettesState);
    }
  }, [theme, palettesState, ready]);

  useEffect(() => {
    const scheme = matchMedia("(prefers-color-scheme: dark)");
    const applyResolvedTheme = () => {
      setTheme(resolveThemeMode(preference.current, scheme.matches));
    };
    const loadFromStorage = () => {
      try {
        const storedTheme = localStorage.getItem(THEME_STORAGE_KEY);
        preference.current = themePreference(storedTheme);
        setMode(preference.current);
        const storedAppearance = localStorage.getItem(APPEARANCE_STORAGE_KEY);
        palettesRef.current = normalizePalettePreferences(storedAppearance);
        setPalettesState(palettesRef.current);
      } catch {
        setError(ui.themeReadError);
      }
      applyResolvedTheme();
    };

    loadFromStorage();
    setReady(true);

    const onStorage = (event: StorageEvent) => {
      if (event.key === null) {
        loadFromStorage();
        return;
      }
      if (event.key === THEME_STORAGE_KEY) {
        preference.current = themePreference(event.newValue);
        setMode(preference.current);
        applyResolvedTheme();
      } else if (event.key === APPEARANCE_STORAGE_KEY) {
        palettesRef.current = normalizePalettePreferences(event.newValue);
        setPalettesState(palettesRef.current);
      }
    };
    const onLocalSync = () => {
      loadFromStorage();
    };

    scheme.addEventListener("change", applyResolvedTheme);
    window.addEventListener("storage", onStorage);
    window.addEventListener(APPEARANCE_EVENT, onLocalSync);
    return () => {
      scheme.removeEventListener("change", applyResolvedTheme);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(APPEARANCE_EVENT, onLocalSync);
    };
  }, []);

  const save = useCallback((next: ThemePreference): boolean => {
    const normalizedMode = themePreference(next);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, normalizedMode);
      preference.current = normalizedMode;
      setMode(normalizedMode);
      const systemDark = matchMedia("(prefers-color-scheme: dark)").matches;
      setTheme(resolveThemeMode(normalizedMode, systemDark));
      setError("");
      window.dispatchEvent(new Event(APPEARANCE_EVENT));
      return true;
    } catch {
      setError(ui.themeWriteError);
      return false;
    }
  }, []);

  const savePalettes = useCallback((next: PalettePreferences): boolean => {
    const normalized = normalizePalettePreferences(next);
    try {
      if (isDefaultPalettePreferences(normalized)) {
        localStorage.removeItem(APPEARANCE_STORAGE_KEY);
      } else {
        localStorage.setItem(APPEARANCE_STORAGE_KEY, serializePalettePreferences(normalized));
      }
      palettesRef.current = normalized;
      setPalettesState(normalized);
      setError("");
      window.dispatchEvent(new Event(APPEARANCE_EVENT));
      return true;
    } catch {
      setError(ui.themeWriteError);
      return false;
    }
  }, []);

  const setLightPalette = useCallback(
    (id: string) =>
      savePalettes({
        ...palettesRef.current,
        lightPalette: getThemePaletteForMode(id, "light").id,
      }),
    [savePalettes],
  );

  const setDarkPalette = useCallback(
    (id: string) =>
      savePalettes({
        ...palettesRef.current,
        darkPalette: getThemePaletteForMode(id, "dark").id,
      }),
    [savePalettes],
  );

  const setPalette = useCallback(
    (id: string, target?: ThemeMode) => {
      if (target === "light") return setLightPalette(id);
      if (target === "dark") return setDarkPalette(id);
      const palette = getThemePalette(id);
      return savePalettes({
        ...palettesRef.current,
        lightPalette: palette.modes.light ? palette.id : palettesRef.current.lightPalette,
        darkPalette: palette.modes.dark ? palette.id : palettesRef.current.darkPalette,
      });
    },
    [savePalettes, setDarkPalette, setLightPalette],
  );

  const setCustomTokens = useCallback(
    (targetMode: ThemeMode, overrides: Partial<ModeTokens> | null) => {
      const nextCustom: ThemeCustomOverrides = { ...palettesRef.current.custom };
      if (overrides === null) {
        delete nextCustom[targetMode];
      } else {
        const clean = sanitizeTokenOverrides(overrides);
        if (Object.keys(clean).length === 0) {
          delete nextCustom[targetMode];
        } else {
          nextCustom[targetMode] = clean;
        }
      }
      return savePalettes({
        ...palettesRef.current,
        custom: nextCustom,
      });
    },
    [savePalettes],
  );

  const resetPalettes = useCallback(
    () => savePalettes(DEFAULT_PALETTE_PREFERENCES),
    [savePalettes],
  );

  return {
    theme,
    mode,
    ready,
    error,
    save,
    lightPalette: palettesState.lightPalette,
    darkPalette: palettesState.darkPalette,
    activePalette: theme === "dark" ? palettesState.darkPalette : palettesState.lightPalette,
    custom: palettesState.custom,
    palettes: THEME_CATALOG,
    isDefaultPalettes: isDefaultPalettePreferences(palettesState),
    setLightPalette,
    setDarkPalette,
    setPalette,
    setCustomTokens,
    resetPalettes,
  };
}
