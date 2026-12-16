import {
  DEFAULT_PALETTE_ID,
  THEME_CATALOG,
  isRegisteredPaletteForMode,
  resolveModeTokens,
} from "./catalog";
import {
  THEME_TOKEN_CSS_VARS,
  THEME_TOKEN_KEYS,
  sanitizeTokenOverrides,
  type ThemeCustomOverrides,
  type ThemePreference,
} from "./tokens";

export const THEME_STORAGE_KEY = "pofis:theme:v1";
export const APPEARANCE_STORAGE_KEY = "pofis:appearance:v1";
export const THEME_RUNTIME_STYLE_ID = "pofis-theme-runtime";
export const APPEARANCE_EVENT = "pofis:appearance-change";

export type PalettePreferences = {
  lightPalette: string;
  darkPalette: string;
  custom: ThemeCustomOverrides;
};

export const DEFAULT_PALETTE_PREFERENCES: PalettePreferences = {
  lightPalette: DEFAULT_PALETTE_ID,
  darkPalette: DEFAULT_PALETTE_ID,
  custom: {},
};

export function themePreference(value: unknown): ThemePreference {
  if (value === "light" || value === "dark") return value;
  return "system";
}

function parseAppearanceRaw(raw: unknown): Record<string, unknown> | null {
  if (typeof raw === "string") {
    try {
      const parsed: unknown = JSON.parse(raw);
      return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  if (typeof raw === "object" && raw !== null && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return null;
}

export function normalizePalettePreferences(raw: unknown): PalettePreferences {
  const parsed = parseAppearanceRaw(raw);
  if (!parsed) {
    return { lightPalette: DEFAULT_PALETTE_ID, darkPalette: DEFAULT_PALETTE_ID, custom: {} };
  }
  const lightPalette = isRegisteredPaletteForMode(parsed.lightPalette, "light")
    ? parsed.lightPalette
    : DEFAULT_PALETTE_ID;
  const darkPalette = isRegisteredPaletteForMode(parsed.darkPalette, "dark")
    ? parsed.darkPalette
    : DEFAULT_PALETTE_ID;

  const custom: ThemeCustomOverrides = {};
  if (typeof parsed.custom === "object" && parsed.custom !== null && !Array.isArray(parsed.custom)) {
    const customInput = parsed.custom as Record<string, unknown>;
    const lightCustom = sanitizeTokenOverrides(customInput.light);
    const darkCustom = sanitizeTokenOverrides(customInput.dark);
    if (Object.keys(lightCustom).length > 0) custom.light = lightCustom;
    if (Object.keys(darkCustom).length > 0) custom.dark = darkCustom;
  }

  return { lightPalette, darkPalette, custom };
}

export function serializePalettePreferences(prefs: PalettePreferences): string {
  const normalized = normalizePalettePreferences(prefs);
  const payload: {
    lightPalette: string;
    darkPalette: string;
    custom?: ThemeCustomOverrides;
  } = {
    lightPalette: normalized.lightPalette,
    darkPalette: normalized.darkPalette,
  };
  if (normalized.custom.light || normalized.custom.dark) {
    payload.custom = normalized.custom;
  }
  return JSON.stringify(payload);
}

export function isDefaultPalettePreferences(prefs: PalettePreferences): boolean {
  return (
    prefs.lightPalette === DEFAULT_PALETTE_ID &&
    prefs.darkPalette === DEFAULT_PALETTE_ID &&
    !prefs.custom.light &&
    !prefs.custom.dark
  );
}

export function resolveThemeCssVariables(prefs: PalettePreferences): Record<string, string> {
  if (isDefaultPalettePreferences(prefs)) return {};
  const lightTokens = resolveModeTokens(prefs.lightPalette, "light", prefs.custom.light);
  const darkTokens = resolveModeTokens(prefs.darkPalette, "dark", prefs.custom.dark);
  const vars: Record<string, string> = {};
  for (const key of THEME_TOKEN_KEYS) {
    vars[THEME_TOKEN_CSS_VARS[key]] = `light-dark(${lightTokens[key]}, ${darkTokens[key]})`;
  }
  return vars;
}

export function buildThemeCssText(prefs: PalettePreferences): string {
  const vars = resolveThemeCssVariables(prefs);
  const entries = Object.entries(vars);
  if (entries.length === 0) return "";
  const declarations = entries.map(([prop, value]) => `  ${prop}: ${value};`).join("\n");
  return `:root {\n${declarations}\n}`;
}

/** Applies active theme mode and dynamic palette tokens to a document root without inline attribute clutter. */
export function applyAppearanceToDocument(
  mode: ThemePreference,
  palettes: PalettePreferences,
  doc: Document | undefined = typeof document !== "undefined" ? document : undefined,
): void {
  if (!doc) return;
  const root = doc.documentElement;
  root.dataset.theme = mode;
  if (palettes.lightPalette === DEFAULT_PALETTE_ID) {
    delete root.dataset.paletteLight;
  } else {
    root.dataset.paletteLight = palettes.lightPalette;
  }
  if (palettes.darkPalette === DEFAULT_PALETTE_ID) {
    delete root.dataset.paletteDark;
  } else {
    root.dataset.paletteDark = palettes.darkPalette;
  }

  const cssText = buildThemeCssText(palettes);
  const existing = doc.getElementById(THEME_RUNTIME_STYLE_ID);
  if (!cssText) {
    existing?.remove();
    return;
  }
  const styleNode = existing ?? doc.createElement("style");
  styleNode.id = THEME_RUNTIME_STYLE_ID;
  styleNode.textContent = cssText;
  if (!existing) {
    (doc.head || root).appendChild(styleNode);
  }
}

/** Generates the blocking pre-paint initialization script so selected palettes apply with zero FOUC. */
export function buildThemeInitScript(): string {
  const embeddedPalettes = Object.fromEntries(
    THEME_CATALOG.map((palette) => [palette.id, palette.modes]),
  );
  return `(() => {
  let preference = 'system';
  try {
    const savedTheme = localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});
    if (savedTheme === 'light' || savedTheme === 'dark') preference = savedTheme;
  } catch {
    // Browser colors still apply when storage is unavailable.
  }
  const root = document.documentElement;
  root.dataset.theme = preference;

  try {
    const raw = localStorage.getItem(${JSON.stringify(APPEARANCE_STORAGE_KEY)});
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;

    const palettes = ${JSON.stringify(embeddedPalettes)};
    const defaultId = ${JSON.stringify(DEFAULT_PALETTE_ID)};
    const vars = ${JSON.stringify(THEME_TOKEN_CSS_VARS)};
    const keys = Object.keys(vars);
    const hexRe = /^#[0-9a-fA-F]{6}$/;
    const rgbRe = /^rgb\\(\\s*(\\d{1,3})\\s+(\\d{1,3})\\s+(\\d{1,3})\\s*\\/\\s*(\\d{1,3}(?:\\.\\d+)?)\\s*%\\s*\\)$/;

    const isSafeRgb = (value) => {
      if (typeof value !== 'string') return false;
      const m = rgbRe.exec(value.trim());
      if (!m) return false;
      const r = Number(m[1]), g = Number(m[2]), b = Number(m[3]), a = Number(m[4]);
      return r >= 0 && r <= 255 && g >= 0 && g <= 255 && b >= 0 && b <= 255 && a >= 0 && a <= 100;
    };

    const sanitize = (input) => {
      const out = {};
      if (!input || typeof input !== 'object' || Array.isArray(input)) return out;
      for (const key of keys) {
        if (!Object.prototype.hasOwnProperty.call(input, key)) continue;
        const val = input[key];
        if (key === 'segmentActiveBorder') {
          if (typeof val === 'string' && hexRe.test(val)) out[key] = val.toLowerCase();
          else if (isSafeRgb(val)) out[key] = val.trim();
        } else if (typeof val === 'string' && hexRe.test(val)) {
          out[key] = val.toLowerCase();
        }
      }
      return out;
    };

    const lightId = typeof parsed.lightPalette === 'string' && Object.prototype.hasOwnProperty.call(palettes, parsed.lightPalette) && palettes[parsed.lightPalette].light
      ? parsed.lightPalette : defaultId;
    const darkId = typeof parsed.darkPalette === 'string' && Object.prototype.hasOwnProperty.call(palettes, parsed.darkPalette) && palettes[parsed.darkPalette].dark
      ? parsed.darkPalette : defaultId;
    const customInput = parsed.custom && typeof parsed.custom === 'object' && !Array.isArray(parsed.custom) ? parsed.custom : {};
    const customLight = sanitize(customInput.light);
    const customDark = sanitize(customInput.dark);

    if (lightId !== defaultId) root.dataset.paletteLight = lightId;
    if (darkId !== defaultId) root.dataset.paletteDark = darkId;

    const hasCustomLight = Object.keys(customLight).length > 0;
    const hasCustomDark = Object.keys(customDark).length > 0;
    if (lightId === defaultId && darkId === defaultId && !hasCustomLight && !hasCustomDark) return;

    const lightTokens = Object.assign({}, palettes[lightId].light, customLight);
    const darkTokens = Object.assign({}, palettes[darkId].dark, customDark);
    const lines = keys.map((key) => '  ' + vars[key] + ': light-dark(' + lightTokens[key] + ', ' + darkTokens[key] + ');').join('\\n');
    const styleId = ${JSON.stringify(THEME_RUNTIME_STYLE_ID)};
    const style = document.getElementById(styleId) || document.createElement('style');
    style.id = styleId;
    style.textContent = ':root {\\n' + lines + '\\n}';
    if (!style.parentNode) (document.head || root).appendChild(style);
  } catch {
    // Fallback to static stylesheet defaults if appearance preferences fail to parse.
  }
})();`;
}

export const themeInitScript = buildThemeInitScript();
