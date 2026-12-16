export type ThemeMode = "light" | "dark";
export type ThemePreference = ThemeMode | "system";

export interface ModeTokens {
  readonly ink: string;
  readonly secondary: string;
  readonly muted: string;
  readonly accent: string;
  readonly accentHover: string;
  readonly accentContent: string;
  readonly accentVisual: string;
  readonly accentSoft: string;
  readonly accentText: string;
  readonly durationRecorded: string;
  readonly durationEstimated: string;
  readonly sidebar: string;
  readonly sidebarInk: string;
  readonly sidebarSecondary: string;
  readonly sidebarMuted: string;
  readonly sidebarLine: string;
  readonly sidebarHover: string;
  readonly sidebarActive: string;
  readonly sidebarActiveText: string;
  readonly sidebarAccent: string;
  readonly sidebarAccentContent: string;
  readonly paper: string;
  readonly surface: string;
  readonly surfaceSubtle: string;
  readonly surfaceHover: string;
  readonly segmentActive: string;
  readonly segmentActiveBorder: string;
  readonly line: string;
  readonly control: string;
  readonly track: string;
  readonly success: string;
  readonly successSoft: string;
  readonly warning: string;
  readonly warningSoft: string;
  readonly error: string;
  readonly errorSoft: string;
}

export type ThemeCustomOverrides = {
  light?: Partial<ModeTokens>;
  dark?: Partial<ModeTokens>;
};

export type ThemePaletteModes =
  | { readonly light: Readonly<ModeTokens>; readonly dark: Readonly<ModeTokens> }
  | { readonly light: Readonly<ModeTokens>; readonly dark?: undefined }
  | { readonly light?: undefined; readonly dark: Readonly<ModeTokens> };

export interface ThemePaletteDefinition {
  readonly id: string;
  readonly name: string;
  readonly modes: ThemePaletteModes;
}

export function supportsThemeMode(palette: ThemePaletteDefinition, mode: ThemeMode): boolean {
  return Boolean(palette.modes[mode]);
}

export function isDualModePalette(palette: ThemePaletteDefinition): boolean {
  return Boolean(palette.modes.light && palette.modes.dark);
}

export const THEME_TOKEN_CSS_VARS: Readonly<Record<keyof ModeTokens, string>> = {
  ink: "--ink",
  secondary: "--secondary",
  muted: "--muted",
  accent: "--accent",
  accentHover: "--accent-hover",
  accentContent: "--accent-content",
  accentVisual: "--accent-visual",
  accentSoft: "--accent-soft",
  accentText: "--accent-text",
  durationRecorded: "--duration-recorded",
  durationEstimated: "--duration-estimated",
  sidebar: "--sidebar",
  sidebarInk: "--sidebar-ink",
  sidebarSecondary: "--sidebar-secondary",
  sidebarMuted: "--sidebar-muted",
  sidebarLine: "--sidebar-line",
  sidebarHover: "--sidebar-hover",
  sidebarActive: "--sidebar-active",
  sidebarActiveText: "--sidebar-active-text",
  sidebarAccent: "--sidebar-accent",
  sidebarAccentContent: "--sidebar-accent-content",
  paper: "--paper",
  surface: "--surface",
  surfaceSubtle: "--surface-subtle",
  surfaceHover: "--surface-hover",
  segmentActive: "--segment-active",
  segmentActiveBorder: "--segment-active-border",
  line: "--line",
  control: "--control",
  track: "--track",
  success: "--success",
  successSoft: "--success-soft",
  warning: "--warning",
  warningSoft: "--warning-soft",
  error: "--error",
  errorSoft: "--error-soft",
};

export const THEME_TOKEN_KEYS = Object.keys(THEME_TOKEN_CSS_VARS) as readonly (keyof ModeTokens)[];

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const RGB_ALPHA_COLOR_RE =
  /^rgb\(\s*(\d{1,3})\s+(\d{1,3})\s+(\d{1,3})\s*\/\s*(\d{1,3}(?:\.\d+)?)\s*%\s*\)$/;

export function isSafeHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX_COLOR_RE.test(value);
}

export function isSafeCssColor(value: unknown): value is string {
  if (isSafeHexColor(value)) return true;
  if (typeof value !== "string") return false;
  const match = RGB_ALPHA_COLOR_RE.exec(value.trim());
  if (!match) return false;
  const r = Number(match[1]);
  const g = Number(match[2]);
  const b = Number(match[3]);
  const a = Number(match[4]);
  return r >= 0 && r <= 255 && g >= 0 && g <= 255 && b >= 0 && b <= 255 && a >= 0 && a <= 100;
}

/** Validates and normalizes user-supplied token overrides to prevent CSS injection. */
export function sanitizeTokenOverrides(input: unknown): Partial<ModeTokens> {
  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return {};
  }
  const source = input as Record<string, unknown>;
  const result: Partial<Record<keyof ModeTokens, string>> = {};
  for (const key of THEME_TOKEN_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(source, key)) continue;
    const raw = source[key];
    if (key === "segmentActiveBorder") {
      if (isSafeHexColor(raw)) result[key] = raw.toLowerCase();
      else if (isSafeCssColor(raw)) result[key] = raw.trim();
    } else if (isSafeHexColor(raw)) {
      result[key] = raw.toLowerCase();
    }
  }
  return result as Partial<ModeTokens>;
}

export function relativeLuminance(hex: string): number {
  if (!isSafeHexColor(hex)) {
    throw new Error(`Invalid hex color for luminance calculation: ${hex}`);
  }
  const numeric = parseInt(hex.slice(1), 16);
  const channels = [(numeric >> 16) & 255, (numeric >> 8) & 255, numeric & 255].map((value) => {
    const linear = value / 255;
    return linear <= 0.03928 ? linear / 12.92 : Math.pow((linear + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export type ContrastViolation = {
  pair: string;
  ratio: number;
  minimum: number;
};

const CONTRAST_RULES: readonly (readonly [keyof ModeTokens, keyof ModeTokens, number])[] = [
  ["ink", "paper", 4.5],
  ["ink", "surface", 4.5],
  ["secondary", "paper", 4.5],
  ["secondary", "surface", 4.5],
  ["muted", "paper", 4.5],
  ["muted", "surface", 4.5],
  ["accentContent", "accent", 4.5],
  ["accentContent", "accentHover", 4.5],
  ["accent", "paper", 4.5],
  ["accentText", "accentSoft", 4.5],
  ["control", "paper", 3.0],
  ["control", "surface", 3.0],
  ["durationRecorded", "surfaceSubtle", 3.0],
  ["durationEstimated", "surfaceSubtle", 3.0],
  ["success", "paper", 4.5],
  ["warning", "paper", 4.5],
  ["error", "paper", 4.5],
  ["sidebarInk", "sidebar", 4.5],
  ["sidebarSecondary", "sidebar", 4.5],
  ["sidebarMuted", "sidebar", 4.5],
  ["sidebarInk", "sidebarHover", 4.5],
  ["sidebarActiveText", "sidebarActive", 4.5],
  ["sidebarAccent", "sidebar", 4.5],
  ["sidebarAccentContent", "sidebarAccent", 4.5],
];

/** Audits a resolved mode token set against Pofis's WCAG AA contrast contract. */
export function auditModeTokens(tokens: ModeTokens): ContrastViolation[] {
  const violations: ContrastViolation[] = [];
  for (const [foreground, background, minimum] of CONTRAST_RULES) {
    const ratio = contrastRatio(tokens[foreground], tokens[background]);
    if (ratio < minimum) {
      violations.push({
        pair: `${foreground}/${background}`,
        ratio: Number(ratio.toFixed(2)),
        minimum,
      });
    }
  }
  return violations;
}
