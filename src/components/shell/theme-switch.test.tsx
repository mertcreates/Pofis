import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import {
  DEFAULT_PALETTE_ID,
  THEME_CATALOG,
  getPalettesForMode,
  isDualModePalette,
} from "@/lib/theme";
import { ui } from "@/lib/ui-text.js";
import ThemeSwitch, { type ShellAppearance } from "./theme-switch";

function renderSwitch(overrides: Partial<ShellAppearance> = {}) {
  const appearance: ShellAppearance = {
    theme: "light",
    mode: "system",
    ready: true,
    error: "",
    save: () => true,
    palettes: THEME_CATALOG,
    lightPalette: DEFAULT_PALETTE_ID,
    darkPalette: DEFAULT_PALETTE_ID,
    activePalette: DEFAULT_PALETTE_ID,
    isDefaultPalettes: true,
    setLightPalette: () => true,
    setDarkPalette: () => true,
    setPalette: () => true,
    resetPalettes: () => true,
    ...overrides,
  };
  return load(renderToStaticMarkup(<ThemeSwitch appearance={appearance} />));
}

test("ThemeSwitch renders accessible popover trigger and Sistem / Açık / Koyu mode buttons", () => {
  const html = renderSwitch({ theme: "dark", mode: "dark" });
  const trigger = html("button.theme-switch");
  const popover = html(".appearance-popover");

  expect(trigger).toHaveLength(1);
  expect(popover).toHaveLength(1);
  expect(trigger.attr("popovertarget")).toBe(popover.attr("id"));
  expect(trigger.attr("aria-controls")).toBe(popover.attr("id"));
  expect(trigger.attr("aria-haspopup")).toBe("dialog");
  expect(trigger.attr("aria-expanded")).toBe("false");
  expect(popover.attr("popover")).toBe("auto");
  expect(popover.attr("role")).toBe("dialog");

  const modeButtons = html(`.appearance-segmented[aria-label="${ui.theme.modeLabel}"] button`);
  expect(modeButtons).toHaveLength(3);
  expect(html(".appearance-section-label").map((_, el) => html(el).text().trim()).get()).toEqual([
    ui.theme.paletteLabel,
  ]);
  expect(
    modeButtons
      .map((_, el) => ({ text: html(el).text().trim(), pressed: html(el).attr("aria-pressed") }))
      .get(),
  ).toEqual([
    { text: ui.theme.modes.system, pressed: "false" },
    { text: ui.theme.modes.light, pressed: "false" },
    { text: ui.theme.modes.dark, pressed: "true" },
  ]);
});

test("ThemeSwitch groups palettes into 6+4 splits and renders 3-part miniature room swatches", () => {
  const lightHtml = renderSwitch({
    theme: "light",
    mode: "light",
    lightPalette: "paper",
    darkPalette: "paper",
    activePalette: "paper",
    isDefaultPalettes: false,
  });

  const lightGroups = lightHtml(".appearance-palette-group");
  expect(lightGroups).toHaveLength(2);
  expect(
    lightGroups
      .map((_, el) => lightHtml(el).find(".appearance-palette-grid").attr("aria-label"))
      .get(),
  ).toEqual([ui.theme.dualModeGroup, ui.theme.lightOnlyGroup]);
  expect(
    lightHtml(".appearance-group-label").map((_, el) => lightHtml(el).text().trim()).get(),
  ).toEqual([ui.theme.lightOnlyGroup]);
  expect(lightGroups.eq(0).find(".appearance-palette-tile")).toHaveLength(6);
  expect(lightGroups.eq(1).find(".appearance-palette-tile")).toHaveLength(4);
  expect(lightHtml(".appearance-palette-check")).toHaveLength(0);

  const expectedLightPalettes = [
    ...getPalettesForMode("light").filter(isDualModePalette),
    ...getPalettesForMode("light").filter((p) => !isDualModePalette(p)),
  ];
  const lightTiles = lightHtml(".appearance-palette-grid .appearance-palette-tile");
  expect(lightTiles).toHaveLength(10);
  expect(
    lightTiles
      .map((_, el) => {
        const tile = lightHtml(el);
        return {
          name: tile.find(".appearance-palette-name").text().trim(),
          pressed: tile.attr("aria-pressed"),
          sidebar: tile.find(".appearance-swatch-sidebar").attr("style"),
          room: tile.find(".appearance-swatch-room").attr("style"),
          accent: tile.find(".appearance-swatch-accent").attr("style"),
        };
      })
      .get(),
  ).toEqual(
    expectedLightPalettes.map((palette) => {
      const tokens = palette.modes.light!;
      return {
        name: palette.name,
        pressed: String(palette.id === "paper"),
        sidebar: `background-color:${tokens.sidebar}`,
        room: `background-color:${tokens.surface}`,
        accent: `background-color:${tokens.accent}`,
      };
    }),
  );
  expect(lightHtml(".appearance-split-switch").attr("aria-checked")).toBe("false");
  expect(lightHtml(`.appearance-target-tabs[aria-label="${ui.theme.editTargetLabel}"]`)).toHaveLength(0);

  const darkHtml = renderSwitch({
    theme: "dark",
    mode: "dark",
    lightPalette: "library",
    darkPalette: "bordeaux",
    activePalette: "bordeaux",
    isDefaultPalettes: false,
  });

  const darkGroups = darkHtml(".appearance-palette-group");
  expect(darkGroups).toHaveLength(2);
  expect(
    darkGroups
      .map((_, el) => darkHtml(el).find(".appearance-palette-grid").attr("aria-label"))
      .get(),
  ).toEqual([ui.theme.dualModeGroup, ui.theme.darkOnlyGroup]);
  expect(
    darkHtml(".appearance-group-label").map((_, el) => darkHtml(el).text().trim()).get(),
  ).toEqual([ui.theme.darkOnlyGroup]);
  expect(darkGroups.eq(0).find(".appearance-palette-tile")).toHaveLength(6);
  expect(darkGroups.eq(1).find(".appearance-palette-tile")).toHaveLength(4);

  const expectedDarkPalettes = [
    ...getPalettesForMode("dark").filter(isDualModePalette),
    ...getPalettesForMode("dark").filter((p) => !isDualModePalette(p)),
  ];
  const darkTiles = darkHtml(".appearance-palette-grid .appearance-palette-tile");
  expect(darkTiles).toHaveLength(10);
  expect(
    darkTiles
      .map((_, el) => ({
        name: darkHtml(el).find(".appearance-palette-name").text().trim(),
        pressed: darkHtml(el).attr("aria-pressed"),
      }))
      .get(),
  ).toEqual(
    expectedDarkPalettes.map((palette) => ({
      name: palette.name,
      pressed: String(palette.id === "bordeaux"),
    })),
  );
});

test("ThemeSwitch exposes split-mode editor and reset action for mode-only light and dark pairs", () => {
  const defaultHtml = renderSwitch();
  expect(defaultHtml(".appearance-reset")).toHaveLength(0);

  const splitHtml = renderSwitch({
    theme: "light",
    mode: "system",
    lightPalette: "library",
    darkPalette: "obsidian",
    activePalette: "library",
    isDefaultPalettes: false,
  });

  expect(splitHtml(".appearance-split-switch").attr("aria-checked")).toBe("true");
  const targetButtons = splitHtml(
    `.appearance-target-tabs[aria-label="${ui.theme.editTargetLabel}"] button`,
  );
  expect(targetButtons).toHaveLength(2);
  expect(
    targetButtons
      .map((_, el) => ({ text: splitHtml(el).text().trim(), pressed: splitHtml(el).attr("aria-pressed") }))
      .get(),
  ).toEqual([
    { text: ui.theme.editingLight, pressed: "true" },
    { text: ui.theme.editingDark, pressed: "false" },
  ]);
  expect(splitHtml(".appearance-reset").text().trim()).toBe(ui.theme.resetPalettes);
  expect(
    splitHtml('.appearance-palette-tile[aria-pressed="true"] .appearance-palette-name')
      .text()
      .trim(),
  ).toBe("Kütüphane");
});
