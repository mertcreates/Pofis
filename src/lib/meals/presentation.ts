import { ui } from "../ui-text.js";
export interface MealDish {
  name: string;
  calorie: number | null;
}

export interface MealMenu {
  date: string;
  city: string;
  dishes: MealDish[];
}

export type MealSideKind = "soup" | "accompaniment" | "dessert" | "extras" | "salad";

export interface MealSide extends MealDish {
  kind: MealSideKind;
  label: string;
  items: string[];
}

export type MealHighlightRow = {
  label: string;
  value: string;
  tone: "main" | "vegetarian" | "side";
};

export type MealPresentation = {
  kind: "structured";
  mains: string[];
  mainCalorie: number | null;
  vegetarian: MealDish | null;
  sides: MealSide[];
  sharedCalorie: MealDish | null;
} | {
  kind: "source";
  dishes: MealDish[];
};

function displayItem(name: string) {
  return name.normalize("NFC").trim().replace(/ZYT\.\s*/giu, ui.mealLabels.oliveOil)
    .replace(/\p{L}+/gu, (word, offset, source) => {
      // Keep source abbreviations such as K.Lahana and Şhr.Pirinç intact.
      if (source[offset + word.length] === ".") return word;
      return word[0].toLocaleUpperCase("tr-TR") + word.slice(1).toLocaleLowerCase("tr-TR");
    });
}

function parseMenuItems(name: string): string[] | null {
  // Kaynakta hem " - " hem "- " var. Sözcük içindeki tireyi koru.
  const items = name.trim().split(/\s+-\s*|\s*-\s+/u).map((item) => item.trim());
  if (items.some((item) => !item)) return null;
  return items.map(displayItem);
}

function displayItems(items: string[]) {
  return items.join(" · ");
}

const SOUP_PATTERN =
  /çorba|tavuk\s+suyu|mercimek|ezogelin|tarhana|yayla|şehriye|ayran\s*aşı|ayranaşı|düğün|kremalı|işkembe|kelle\s+paça|beyran|analı\s+kızlı|yuvalama|lebeniye|tutmaç/iu;
const SALAD_PATTERN = /salata|limon|göbek|k\.?\s*lahana|roka|turşu|yeşillik/iu;
const MAIN_CHOICE_PATTERN = /\(\s*SEÇ\.?\s*\)/iu;
const VEGETARIAN_PREFIX_PATTERN = /^VJT\.\s*/iu;

function isLikelySoup(name: string) {
  return !/köfte/iu.test(name) && SOUP_PATTERN.test(name);
}

// Gözlenen altı satırlı TRT formatı. Tanınmayan düzeni kaynak haliyle göster.
export function presentMeal(menu: MealMenu): MealPresentation {
  const [soup, main, third, dessert, cold, salad] = menu.dishes;
  const source: MealPresentation = { kind: "source", dishes: menu.dishes };
  if (menu.dishes.length !== 6 || menu.dishes.some((dish) => !dish.name.trim())) return source;

  const hasMainChoice = MAIN_CHOICE_PATTERN.test(main.name);
  const hasVegetarianPrefix = VEGETARIAN_PREFIX_PATTERN.test(third.name.trim());
  const hasSoupRow =
    isLikelySoup(soup.name) ||
    (hasMainChoice && hasVegetarianPrefix && !/köfte/iu.test(soup.name) && !/\s+-\s*|\s*-\s+/u.test(soup.name));

  if (
    !hasSoupRow ||
    !dessert.name.toLocaleLowerCase("tr-TR").includes("içecek") ||
    !SALAD_PATTERN.test(salad.name)
  ) {
    return source;
  }

  // İşaretler beklenen satırda değilse sıra üzerinden kategori atama.
  if (/VJT\./iu.test(main.name) || /SEÇ/iu.test(third.name)
    || [soup, dessert, cold, salad].some((dish) => /VJT\.|\(\s*SEÇ/iu.test(dish.name))) return source;

  const soupItems = parseMenuItems(soup.name);
  const dessertItems = parseMenuItems(dessert.name);
  const coldItems = parseMenuItems(cold.name);
  const saladItems = parseMenuItems(salad.name);
  if (soupItems === null || dessertItems === null || coldItems === null || saladItems === null) return source;

  const mains = main.name.trim().split(MAIN_CHOICE_PATTERN).map((name) => name.trim());
  if (mains.length > 2 || mains.some((name) => !name)) return source;

  const thirdName = third.name.trim();
  const isVegetarian = VEGETARIAN_PREFIX_PATTERN.test(thirdName);
  if (/VJT\./iu.test(thirdName) && !isVegetarian) return source;
  const thirdNames = parseMenuItems(thirdName.replace(VEGETARIAN_PREFIX_PATTERN, ""));
  if (!thirdNames || (isVegetarian && thirdNames.length > 2)) return source;

  const vegetarian = isVegetarian ? {
    name: thirdNames[0],
    calorie: thirdNames.length === 1 ? third.calorie : null,
  } : null;
  const accompaniment = isVegetarian ? thirdNames.slice(1) : thirdNames;
  const sharedCalorie = isVegetarian && accompaniment.length > 0 && third.calorie !== null
    ? { name: thirdName.replace(/^VJT\.\s*/iu, ""), calorie: third.calorie }
    : null;

  return {
    kind: "structured",
    mains: mains.map(displayItem),
    mainCalorie: main.calorie,
    vegetarian,
    sharedCalorie,
    sides: [
      { ...soup, name: displayItems(soupItems), items: soupItems, kind: "soup", label: ui.mealLabels.soup },
      ...(accompaniment.length > 0 ? [{
        kind: "accompaniment" as const,
        label: ui.mealLabels.accompaniment,
        name: displayItems(accompaniment),
        calorie: isVegetarian ? null : third.calorie,
        items: accompaniment,
      }] : []),
      { ...dessert, name: displayItems(dessertItems), items: dessertItems, kind: "dessert", label: ui.mealLabels.dessert },
      { ...cold, name: displayItems(coldItems), items: coldItems, kind: "extras", label: ui.mealLabels.extras },
      { ...salad, name: displayItems(saladItems), items: saladItems, kind: "salad", label: ui.mealLabels.salad },
    ],
  };
}

/**
 * Builds the primary dish highlight rows (main, vegetarian, soup, accompaniment)
 * for compact structured views such as Pofi Mini.
 */
export function buildMealHighlightRows(menu: MealMenu | null): MealHighlightRow[] {
  if (!menu || menu.dishes.length === 0) return [];
  const presented = presentMeal(menu);
  if (presented.kind !== "structured") return [];
  const rows: MealHighlightRow[] = [];
  if (presented.mains.length > 0) {
    rows.push({ label: ui.mealLabels.main, value: presented.mains.join(" · "), tone: "main" });
  }
  if (presented.vegetarian) {
    rows.push({ label: ui.mealLabels.vegetarian, value: presented.vegetarian.name, tone: "vegetarian" });
  }
  const soup = presented.sides.find((side) => side.kind === "soup");
  if (soup) {
    rows.push({ label: soup.label, value: soup.name, tone: "side" });
  }
  const accompaniment = presented.sides.find((side) => side.kind === "accompaniment");
  if (accompaniment) {
    rows.push({ label: accompaniment.label, value: accompaniment.name, tone: "side" });
  }
  return rows;
}

export function formatMealSummary(menu: MealMenu | null): string | null {
  if (!menu || menu.dishes.length === 0) return null;
  const presented = presentMeal(menu);
  if (presented.kind === "structured") {
    const parts: string[] = [];
    if (presented.mains.length > 0) parts.push(presented.mains.join(" · "));
    if (presented.vegetarian) parts.push(`${ui.mealLabels.vegetarian}: ${presented.vegetarian.name}`);
    const raw = parts.length > 0
      ? parts.join(" · ")
      : presented.sides.slice(0, 2).map((side) => side.name).join(" · ");
    const summary = raw.trim();
    return summary || null;
  }
  const raw = presented.dishes.slice(0, 2).map((dish) => dish.name.trim()).filter(Boolean).join(" · ");
  const summary = raw.trim();
  return summary || null;
}

/**
 * Formats a compact multi-line summary (main, vegetarian, soup & accompaniment)
 * sized for OS desktop notifications without exceeding banner truncation limits.
 */
export function formatMealNotification(menu: MealMenu | null): string | null {
  if (!menu || menu.dishes.length === 0) return null;
  const presented = presentMeal(menu);
  if (presented.kind === "structured") {
    const lines: string[] = [];
    if (presented.mains.length > 0) {
      lines.push(`${ui.mealLabels.main}: ${presented.mains.join(" · ")}`);
    }
    if (presented.vegetarian) {
      lines.push(`${ui.mealLabels.vegetarian}: ${presented.vegetarian.name}`);
    }
    const companions = presented.sides
      .filter((side) => side.kind === "soup" || side.kind === "accompaniment")
      .map((side) => `${side.label}: ${side.name}`);
    if (companions.length > 0) {
      lines.push(companions.join(" · "));
    }
    if (lines.length === 0) {
      for (const side of presented.sides.slice(0, 2)) {
        lines.push(`${side.label}: ${side.name}`);
      }
    }
    return lines.length > 0 ? lines.join("\n") : null;
  }
  const lines = presented.dishes.slice(0, 3).map((dish) => dish.name.trim()).filter(Boolean);
  return lines.length > 0 ? lines.join("\n") : null;
}

export function formatMealText(menu: MealMenu | null): string | null {
  if (!menu || menu.dishes.length === 0) return null;
  const presented = presentMeal(menu);
  if (presented.kind === "structured") {
    const lines: string[] = [];
    if (presented.mains.length > 0) {
      lines.push(`${ui.mealLabels.main}: ${presented.mains.join(" · ")}`);
    }
    if (presented.vegetarian) {
      lines.push(`${ui.mealLabels.vegetarian}: ${presented.vegetarian.name}`);
    }
    for (const side of presented.sides) {
      lines.push(`${side.label}: ${side.name}`);
    }
    return lines.length > 0 ? lines.join("\n") : null;
  }
  const lines = presented.dishes.map((dish) => dish.name.trim()).filter(Boolean);
  return lines.length > 0 ? lines.join("\n") : null;
}
