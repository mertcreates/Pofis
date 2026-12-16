import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  APPEARANCE_STORAGE_KEY,
  DEFAULT_PALETTE_ID,
  DEFAULT_PALETTE_PREFERENCES,
  THEME_CATALOG,
  THEME_RUNTIME_STYLE_ID,
  THEME_STORAGE_KEY,
  THEME_TOKEN_CSS_VARS,
  THEME_TOKEN_KEYS,
  applyAppearanceToDocument,
  auditModeTokens,
  buildThemeCssText,
  getPalettesForMode,
  getThemePalette,
  getThemePaletteForMode,
  isDefaultPalettePreferences,
  isDualModePalette,
  normalizePalettePreferences,
  resolveModeTokens,
  resolveThemeCssVariables,
  sanitizeTokenOverrides,
  serializePalettePreferences,
  supportsThemeMode,
  themeInitScript,
  themePreference,
  type ModeTokens,
} from "./index";

const REPO_ROOT = resolve(import.meta.dir, "../../..");

function extractLightDarkVars(css: string): Map<string, { light: string; dark: string }> {
  const map = new Map<string, { light: string; dark: string }>();
  const re = /(--[a-z-]+):\s*light-dark\(\s*([^,]+?)\s*,\s*(.+?)\s*\)\s*;/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(css)) !== null) {
    map.set(match[1], { light: match[2].trim(), dark: match[3].trim() });
  }
  return map;
}

function extractDesignColors(markdown: string): Record<string, string> {
  const frontmatterMatch = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown);
  if (!frontmatterMatch) throw new Error("Missing DESIGN.md frontmatter");
  const lines = frontmatterMatch[1].split(/\r?\n/);
  const colors: Record<string, string> = {};
  let inColors = false;
  for (const line of lines) {
    if (line === "colors:") {
      inColors = true;
      continue;
    }
    if (inColors) {
      if (!line.startsWith("  ")) break;
      const entry = /^\s{2}([a-z-]+):\s*"([^"]+)"\s*$/.exec(line);
      if (entry) colors[entry[1]] = entry[2];
    }
  }
  return colors;
}

function createFakeDomHarness(initialStorage: Record<string, string> = {}) {
  const store = new Map(Object.entries(initialStorage));
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };

  type FakeStyleNode = {
    id: string;
    textContent: string;
    parentNode: FakeContainer | null;
    remove: () => void;
  };
  type FakeContainer = {
    children: FakeStyleNode[];
    appendChild: (node: FakeStyleNode) => FakeStyleNode;
  };

  const styles = new Map<string, FakeStyleNode>();
  const head: FakeContainer = {
    children: [],
    appendChild(node: FakeStyleNode) {
      node.parentNode = head;
      head.children.push(node);
      if (node.id) styles.set(node.id, node);
      return node;
    },
  };
  const root = {
    dataset: {} as Record<string, string | undefined>,
    appendChild(node: FakeStyleNode) {
      return head.appendChild(node);
    },
  };

  const document = {
    documentElement: root,
    head,
    getElementById(id: string) {
      return styles.get(id) ?? null;
    },
    createElement(_tag: string): FakeStyleNode {
      const node: FakeStyleNode = {
        id: "",
        textContent: "",
        parentNode: null,
        remove() {
          if (node.id) styles.delete(node.id);
          if (node.parentNode) {
            node.parentNode.children = node.parentNode.children.filter((child) => child !== node);
            node.parentNode = null;
          }
        },
      };
      return node;
    },
  };

  return { document, localStorage, root, head };
}

test("every registered palette satisfies WCAG AA contrast rules and low-contrast tokens are flagged", () => {
  expect(THEME_CATALOG).toHaveLength(14);
  expect(getPalettesForMode("light")).toHaveLength(10);
  expect(getPalettesForMode("dark")).toHaveLength(10);

  for (const palette of THEME_CATALOG) {
    expect(supportsThemeMode(palette, "light") || supportsThemeMode(palette, "dark")).toBe(true);
    if (palette.modes.light) {
      expect(auditModeTokens(palette.modes.light), `${palette.id}.light contrast audit`).toEqual([]);
    }
    if (palette.modes.dark) {
      expect(auditModeTokens(palette.modes.dark), `${palette.id}.dark contrast audit`).toEqual([]);
    }
  }

  const baseLight = getThemePalette(DEFAULT_PALETTE_ID).modes.light!;
  const broken: ModeTokens = {
    ...baseLight,
    muted: "#d8d6e0",
    accentContent: "#b89ae0",
    durationEstimated: "#e0dce8",
    sidebarInk: "#35264a",
    sidebarActiveText: "#4f3a6e",
  };
  const violations = auditModeTokens(broken);
  expect(violations.map((v) => v.pair)).toEqual([
    "muted/paper",
    "muted/surface",
    "accentContent/accent",
    "accentContent/accentHover",
    "durationEstimated/surfaceSubtle",
    "sidebarInk/sidebar",
    "sidebarInk/sidebarHover",
    "sidebarActiveText/sidebarActive",
  ]);
});

test("default admiral catalog stays synchronized with globals.css, current-contracts.css, and DESIGN.md", () => {
  const admiral = getThemePalette(DEFAULT_PALETTE_ID);
  expect(admiral.id).toBe("admiral");
  expect(isDualModePalette(admiral)).toBe(true);
  const admiralLight = admiral.modes.light!;
  const admiralDark = admiral.modes.dark!;

  const globalsCss = readFileSync(resolve(REPO_ROOT, "src/app/globals.css"), "utf8");
  const contractsCss = readFileSync(resolve(REPO_ROOT, "src/app/current-contracts.css"), "utf8");
  const designMd = readFileSync(resolve(REPO_ROOT, "DESIGN.md"), "utf8");

  const globalVars = extractLightDarkVars(globalsCss);
  const contractVars = extractLightDarkVars(contractsCss);
  const allCssVars = new Map([...globalVars, ...contractVars]);

  for (const key of THEME_TOKEN_KEYS) {
    const cssVar = THEME_TOKEN_CSS_VARS[key];
    const parsed = allCssVars.get(cssVar);
    expect(parsed, `Missing CSS variable ${cssVar}`).toEqual({
      light: admiralLight[key],
      dark: admiralDark[key],
    });
  }

  const designColors = extractDesignColors(designMd);
  const designMapping: Record<string, ["light" | "dark", keyof ModeTokens]> = {
    primary: ["light", "accent"],
    "primary-hover": ["light", "accentHover"],
    "primary-content": ["light", "accentContent"],
    soft: ["light", "accentSoft"],
    "accent-text": ["light", "accentText"],
    "duration-recorded": ["light", "durationRecorded"],
    "duration-estimated": ["light", "durationEstimated"],
    page: ["light", "surface"],
    sidebar: ["light", "sidebar"],
    surface: ["light", "paper"],
    subtle: ["light", "surfaceSubtle"],
    border: ["light", "line"],
    "control-border": ["light", "control"],
    text: ["light", "ink"],
    secondary: ["light", "secondary"],
    muted: ["light", "muted"],
    success: ["light", "success"],
    warning: ["light", "warning"],
    error: ["light", "error"],
    "dark-primary": ["dark", "accent"],
    "dark-primary-hover": ["dark", "accentHover"],
    "dark-primary-content": ["dark", "accentContent"],
    "dark-soft": ["dark", "accentSoft"],
    "dark-accent-text": ["dark", "accentText"],
    "dark-duration-recorded": ["dark", "durationRecorded"],
    "dark-duration-estimated": ["dark", "durationEstimated"],
    "dark-page": ["dark", "surface"],
    "dark-sidebar": ["dark", "sidebar"],
    "dark-surface": ["dark", "paper"],
    "dark-subtle": ["dark", "surfaceSubtle"],
    "dark-border": ["dark", "line"],
    "dark-control-border": ["dark", "control"],
    "dark-text": ["dark", "ink"],
    "dark-secondary": ["dark", "secondary"],
    "dark-muted": ["dark", "muted"],
    "dark-success": ["dark", "success"],
    "dark-warning": ["dark", "warning"],
    "dark-error": ["dark", "error"],
  };

  for (const [designKey, [mode, tokenKey]] of Object.entries(designMapping)) {
    const modeTokens = mode === "light" ? admiralLight : admiralDark;
    expect(designColors[designKey], `DESIGN.md color mismatch for ${designKey}`).toBe(
      modeTokens[tokenKey],
    );
  }
});

test("independent light and dark palette preferences compile dark sidebars and mode-only themes to light-dark()", () => {
  expect(isDefaultPalettePreferences(DEFAULT_PALETTE_PREFERENCES)).toBe(true);
  expect(resolveThemeCssVariables(DEFAULT_PALETTE_PREFERENCES)).toEqual({});
  expect(buildThemeCssText(DEFAULT_PALETTE_PREFERENCES)).toBe("");

  expect(isDualModePalette(getThemePalette("admiral"))).toBe(true);
  expect(isDualModePalette(getThemePalette("botanical"))).toBe(true);
  expect(isDualModePalette(getThemePalette("coral"))).toBe(true);
  expect(isDualModePalette(getThemePalette("library"))).toBe(false);
  expect(supportsThemeMode(getThemePalette("library"), "dark")).toBe(false);
  expect(isDualModePalette(getThemePalette("lagoon"))).toBe(false);
  expect(supportsThemeMode(getThemePalette("lagoon"), "dark")).toBe(false);
  expect(isDualModePalette(getThemePalette("bordeaux"))).toBe(false);
  expect(supportsThemeMode(getThemePalette("bordeaux"), "light")).toBe(false);

  const mixed = {
    lightPalette: "library",
    darkPalette: "obsidian",
    custom: {},
  };
  expect(isDefaultPalettePreferences(mixed)).toBe(false);

  const vars = resolveThemeCssVariables(mixed);
  const libraryLight = getThemePalette("library").modes.light!;
  const obsidianDark = getThemePalette("obsidian").modes.dark!;
  expect(Object.keys(vars)).toHaveLength(THEME_TOKEN_KEYS.length);
  expect(vars["--sidebar"]).toBe(`light-dark(${libraryLight.sidebar}, ${obsidianDark.sidebar})`);
  expect(vars["--sidebar-ink"]).toBe(`light-dark(${libraryLight.sidebarInk}, ${obsidianDark.sidebarInk})`);
  expect(vars["--sidebar-accent"]).toBe(`light-dark(${libraryLight.sidebarAccent}, ${obsidianDark.sidebarAccent})`);
  expect(vars["--surface"]).toBe(`light-dark(${libraryLight.surface}, ${obsidianDark.surface})`);
  expect(vars["--segment-active-border"]).toBe(
    `light-dark(${libraryLight.segmentActiveBorder}, ${obsidianDark.segmentActiveBorder})`,
  );

  const cssText = buildThemeCssText(mixed);
  expect(cssText.startsWith(":root {\n")).toBe(true);
  expect(cssText).toContain(
    `--duration-recorded: light-dark(${libraryLight.durationRecorded}, ${obsidianDark.durationRecorded});`,
  );
  expect(cssText).toContain(
    `--duration-estimated: light-dark(${libraryLight.durationEstimated}, ${obsidianDark.durationEstimated});`,
  );

  const pairedCases = [
    ["admiral", "twilight"],
    ["botanical", "bordeaux"],
    ["paper", "aurora"],
    ["lagoon", "coral"],
    ["nord", "lavender"],
  ] as const;
  for (const [lightId, darkId] of pairedCases) {
    const resolved = resolveThemeCssVariables({ lightPalette: lightId, darkPalette: darkId, custom: {} });
    const l = getThemePalette(lightId).modes.light!;
    const d = getThemePalette(darkId).modes.dark!;
    expect(resolved["--accent"]).toBe(`light-dark(${l.accent}, ${d.accent})`);
    expect(resolved["--sidebar"]).toBe(`light-dark(${l.sidebar}, ${d.sidebar})`);
  }
});

test("custom token overrides merge cleanly while rejecting unsafe CSS payloads and unknown keys", () => {
  const sanitized = sanitizeTokenOverrides({
    accent: "#1144AA",
    sidebarInk: "#FEF8F0",
    ink: "red; background-image: url(https://evil.invalid)",
    paper: "expression(alert(1))",
    control: "#123",
    segmentActiveBorder: "rgb(17 28 24 / 12%)",
    unknownKey: "#ffffff",
  });

  expect(sanitized).toEqual({
    accent: "#1144aa",
    sidebarInk: "#fef8f0",
    segmentActiveBorder: "rgb(17 28 24 / 12%)",
  });

  const rejectedRgb = sanitizeTokenOverrides({
    segmentActiveBorder: "rgb(300 0 0 / 50%)",
    accent: "rgb(10 20 30 / 10%)",
  });
  expect(rejectedRgb).toEqual({});

  const merged = resolveModeTokens("library", "light", {
    accent: "#7A2F0C",
    paper: "invalid-payload",
  } as Partial<ModeTokens>);
  const base = getThemePalette("library").modes.light!;
  expect(merged.accent).toBe("#7a2f0c");
  expect(merged.paper).toBe(base.paper);
});

test("preference normalization enforces mode availability and recovers gracefully from invalid inputs", () => {
  expect(themePreference("light")).toBe("light");
  expect(themePreference("dark")).toBe("dark");
  expect(themePreference("sepia")).toBe("system");
  expect(themePreference(null)).toBe("system");

  expect(normalizePalettePreferences("{broken-json")).toEqual(DEFAULT_PALETTE_PREFERENCES);
  expect(normalizePalettePreferences("[]")).toEqual(DEFAULT_PALETTE_PREFERENCES);

  expect(getThemePaletteForMode("obsidian", "light").id).toBe(DEFAULT_PALETTE_ID);
  expect(getThemePaletteForMode("bordeaux", "light").id).toBe(DEFAULT_PALETTE_ID);
  expect(getThemePaletteForMode("library", "dark").id).toBe(DEFAULT_PALETTE_ID);

  expect(
    normalizePalettePreferences({
      lightPalette: "obsidian",
      darkPalette: "library",
      custom: { light: { accent: "#ABCDEF" }, dark: { accent: "bad" } },
    }),
  ).toEqual({
    lightPalette: DEFAULT_PALETTE_ID,
    darkPalette: DEFAULT_PALETTE_ID,
    custom: { light: { accent: "#abcdef" } },
  });

  expect(
    normalizePalettePreferences({
      lightPalette: "library",
      darkPalette: "bordeaux",
      custom: {},
    }),
  ).toEqual({
    lightPalette: "library",
    darkPalette: "bordeaux",
    custom: {},
  });

  const compact = serializePalettePreferences({
    lightPalette: "admiral",
    darkPalette: "coral",
    custom: {},
  });
  expect(JSON.parse(compact)).toEqual({ lightPalette: "admiral", darkPalette: "coral" });
});

test("themeInitScript and applyAppearanceToDocument apply valid palettes and reject mode-incompatible stored choices", () => {
  const runInit = (storage: Record<string, string>) => {
    const harness = createFakeDomHarness(storage);
    const runner = new Function("document", "localStorage", themeInitScript);
    runner(harness.document, harness.localStorage);
    return harness;
  };

  const defaultRun = runInit({
    [THEME_STORAGE_KEY]: "dark",
  });
  expect(defaultRun.root.dataset.theme).toBe("dark");
  expect(defaultRun.root.dataset.paletteLight).toBeUndefined();
  expect(defaultRun.document.getElementById(THEME_RUNTIME_STYLE_ID)).toBeNull();

  const incompatibleRun = runInit({
    [THEME_STORAGE_KEY]: "light",
    [APPEARANCE_STORAGE_KEY]: JSON.stringify({
      lightPalette: "bordeaux",
      darkPalette: "library",
    }),
  });
  expect(incompatibleRun.root.dataset.paletteLight).toBeUndefined();
  expect(incompatibleRun.root.dataset.paletteDark).toBeUndefined();
  expect(incompatibleRun.document.getElementById(THEME_RUNTIME_STYLE_ID)).toBeNull();

  const customPrefs = {
    lightPalette: "library",
    darkPalette: "bordeaux",
    custom: { light: { accent: "#7A2F0C" } },
  };
  const customRun = runInit({
    [THEME_STORAGE_KEY]: "light",
    [APPEARANCE_STORAGE_KEY]: JSON.stringify(customPrefs),
  });
  expect(customRun.root.dataset.theme).toBe("light");
  expect(customRun.root.dataset.paletteLight).toBe("library");
  expect(customRun.root.dataset.paletteDark).toBe("bordeaux");
  const injected = customRun.document.getElementById(THEME_RUNTIME_STYLE_ID);
  expect(injected?.textContent).toBe(buildThemeCssText(customPrefs));

  applyAppearanceToDocument(
    "dark",
    { lightPalette: "lagoon", darkPalette: "twilight", custom: {} },
    customRun.document as unknown as Document,
  );
  expect(customRun.root.dataset.theme).toBe("dark");
  expect(customRun.root.dataset.paletteLight).toBe("lagoon");
  expect(customRun.root.dataset.paletteDark).toBe("twilight");
  expect(customRun.document.getElementById(THEME_RUNTIME_STYLE_ID)?.textContent).toBe(
    buildThemeCssText({ lightPalette: "lagoon", darkPalette: "twilight", custom: {} }),
  );

  applyAppearanceToDocument(
    "system",
    DEFAULT_PALETTE_PREFERENCES,
    customRun.document as unknown as Document,
  );
  expect(customRun.root.dataset.paletteLight).toBeUndefined();
  expect(customRun.root.dataset.paletteDark).toBeUndefined();
  expect(customRun.document.getElementById(THEME_RUNTIME_STYLE_ID)).toBeNull();
});
