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

export interface MealSourceDish extends MealDish {
  items: string[];
  isSoup: boolean;
  isChoice: boolean;
}

export type MealPresentation = {
  kind: "structured";
  mains: string[];
  mainCalorie: number | null;
  vegetarian: MealDish | null;
  sides: MealSide[];
  sharedCalorie: MealDish | null;
} | {
  kind: "source";
  dishes: MealSourceDish[];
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
const INLINE_CALORIE_PATTERN = /\s*\(\s*(\d{1,4})\s*(?:kcal|kalor[iİı]|kal\.?)\s*\)\s*$/iu;
const SOURCE_SPLIT_PATTERN = /\s*(?:\/|-)\s*/u;
const REGIONAL_SALAD_PATTERN = /salata|limon|göbek|k\.?\s*lahana|roka|turşu|yeşillik|söğüş|piyaz|çoban/u;
const REGIONAL_DESSERT_DRINK_PATTERN =
  /içecek|meşrubat|ayran|şalgam|komposto|hoşaf|limonata|kola|fanta|gazoz|soda|meyve\s*suyu|meyve|elma|portakal|mandalina|muz|armut|çilek|kavun|karpuz|üzüm|kiraz|tatlı|baklava|tiramisu|helva|sütlaç|revani|kadayıf|künefe|keşkül|kazandibi|profiterol|trileçe|traliçe|ekler|pasta|kek|kurabiye|puding|aşure|irmik|lokma|tulumba|şekerpare|kemalpaşa|güllaç|magnolia|supangle|dondurma|hayrabolu|kalburabastı|laz\s*böreği|mozaik/u;
const REGIONAL_ACCOMPANIMENT_PATTERN =
  /pilav|makarna|erişte|spagetti|spaghetti|lazanya|börek|lavaş|pide|ekmek|patates|püre|kuskus|mantı|mücver|bulgur|keşkek|fettuc|penne|burgu|fiyonk/u;
const REGIONAL_COLD_EXTRA_PATTERN = /yoğurt|cacık|haydari|ezme|tarator|borani|humus|şakşuka|meze|zeytinyağlı|^zyt\./u;

function isLikelySoup(name: string) {
  const lower = name.toLocaleLowerCase("tr-TR");
  return !/köfte/iu.test(lower) && SOUP_PATTERN.test(lower);
}

function cleanRawDish(dish: MealDish): { baseText: string; calorie: number | null } {
  const trimmed = dish.name.trim();
  const calorieMatch = trimmed.match(INLINE_CALORIE_PATTERN);
  const rawWithoutCalorie = calorieMatch
    ? trimmed.slice(0, calorieMatch.index).trim()
    : trimmed;
  const baseText = rawWithoutCalorie || trimmed;
  const calorie = dish.calorie ?? (calorieMatch ? Number.parseInt(calorieMatch[1], 10) : null);
  return { baseText, calorie };
}

function splitCleanItems(text: string): string[] {
  const split = text.split(SOURCE_SPLIT_PATTERN).map((part) => part.trim()).filter(Boolean);
  const raw = split.length > 0 ? split : (text ? [text] : []);
  return raw.map(displayItem);
}

function classifyRegionalSide(
  baseText: string,
  items: string[],
  calorie: number | null,
  rowIndex: number,
): MealSide {
  const lower = baseText.toLocaleLowerCase("tr-TR");
  let kind: MealSide["kind"];
  let label: string;

  if (REGIONAL_SALAD_PATTERN.test(lower)) {
    kind = "salad";
    label = ui.mealLabels.salad;
  } else if (REGIONAL_DESSERT_DRINK_PATTERN.test(lower)) {
    kind = "dessert";
    label = ui.mealLabels.dessert;
  } else if (REGIONAL_ACCOMPANIMENT_PATTERN.test(lower)) {
    kind = "accompaniment";
    label = ui.mealLabels.accompaniment;
  } else if (rowIndex === 2 && !REGIONAL_COLD_EXTRA_PATTERN.test(lower)) {
    kind = "accompaniment";
    label = ui.mealLabels.accompaniment;
  } else {
    kind = "extras";
    label = ui.mealLabels.extras;
  }

  return { kind, label, name: displayItems(items), items, calorie };
}

function presentSourceDishes(dishes: readonly MealDish[]): MealPresentation {
  return {
    kind: "source",
    dishes: dishes.map((dish) => {
      const { baseText, calorie } = cleanRawDish(dish);
      const isChoice = MAIN_CHOICE_PATTERN.test(baseText);
      const items = isChoice
        ? (baseText ? [displayItem(baseText)] : [])
        : splitCleanItems(baseText);
      const name = items.length > 0 ? displayItems(items) : displayItem(dish.name);
      return {
        name,
        calorie,
        items: items.length > 0 ? items : [name],
        isSoup: isLikelySoup(baseText),
        isChoice,
      };
    }),
  };
}

function presentRegionalMeal(menu: MealMenu): MealPresentation | null {
  if (menu.dishes.length < 4 || menu.dishes.length > 6 || menu.dishes.some((dish) => !dish.name.trim())) {
    return null;
  }
  const cleaned = menu.dishes.map(cleanRawDish);
  const [soup, main, row2, ...rest] = cleaned;

  if (!isLikelySoup(soup.baseText) || /VJT\.|\(\s*SEÇ/iu.test(soup.baseText)) return null;
  if (/VJT\./iu.test(main.baseText)) return null;
  if (/SEÇ/iu.test(row2.baseText) || (/VJT\./iu.test(row2.baseText) && !VEGETARIAN_PREFIX_PATTERN.test(row2.baseText))) {
    return null;
  }
  if (rest.some((dish) => /VJT\.|\(\s*SEÇ/iu.test(dish.baseText))) return null;

  let rawMains: string[];
  if (MAIN_CHOICE_PATTERN.test(main.baseText)) {
    const split = main.baseText.split(MAIN_CHOICE_PATTERN).map((part) => part.trim()).filter(Boolean);
    if (split.length === 0 || split.length > 2) return null;
    rawMains = split;
  } else if (main.baseText.includes("/")) {
    const split = main.baseText.split(/\s*\/\s*/u).map((part) => part.trim()).filter(Boolean);
    rawMains = split.length >= 1 && split.length <= 2 ? split : [main.baseText];
  } else {
    rawMains = [main.baseText];
  }
  const mains = rawMains.map(displayItem);
  if (mains.length === 0 || mains.some((name) => !name)) return null;

  const soupItems = splitCleanItems(soup.baseText);
  if (soupItems.length === 0) return null;

  let vegetarian: MealDish | null = null;
  let sharedCalorie: MealDish | null = null;
  const sides: MealSide[] = [
    {
      kind: "soup",
      label: ui.mealLabels.soup,
      name: displayItems(soupItems),
      items: soupItems,
      calorie: soup.calorie,
    },
  ];

  if (VEGETARIAN_PREFIX_PATTERN.test(row2.baseText)) {
    const vegBody = row2.baseText.replace(VEGETARIAN_PREFIX_PATTERN, "").trim();
    if (!vegBody) return null;
    const vegItems = splitCleanItems(vegBody);
    if (vegItems.length === 0 || vegItems.length > 2) return null;
    vegetarian = {
      name: vegItems[0],
      calorie: vegItems.length === 1 ? row2.calorie : null,
    };
    const accompaniment = vegItems.slice(1);
    if (accompaniment.length > 0) {
      sides.push({
        kind: "accompaniment",
        label: ui.mealLabels.accompaniment,
        name: displayItems(accompaniment),
        items: accompaniment,
        calorie: null,
      });
      if (row2.calorie !== null) {
        sharedCalorie = { name: vegBody, calorie: row2.calorie };
      }
    }
  } else {
    const row2Items = splitCleanItems(row2.baseText);
    if (row2Items.length === 0) return null;
    sides.push(classifyRegionalSide(row2.baseText, row2Items, row2.calorie, 2));
  }

  for (let idx = 0; idx < rest.length; idx++) {
    const row = rest[idx];
    const items = splitCleanItems(row.baseText);
    if (items.length === 0) return null;
    sides.push(classifyRegionalSide(row.baseText, items, row.calorie, idx + 3));
  }

  return {
    kind: "structured",
    mains,
    mainCalorie: main.calorie,
    vegetarian,
    sharedCalorie,
    sides,
  };
}

// Gözlenen altı satırlı İstanbul düzeni ve 4–6 satırlı bölge menüleri; tanınmayan düzeni temizlenmiş kaynak biçiminde göster.
export function presentMeal(menu: MealMenu): MealPresentation {
  const isIstanbul = menu.city.trim().toUpperCase() === "ISTANBUL";
  if (menu.dishes.length !== 6 || menu.dishes.some((dish) => !dish.name.trim())) {
    if (!isIstanbul) {
      const regional = presentRegionalMeal(menu);
      if (regional) return regional;
    }
    return presentSourceDishes(menu.dishes);
  }
  const [soup, main, third, dessert, cold, salad] = menu.dishes;

  const fallback = () => (!isIstanbul ? presentRegionalMeal(menu) : null) ?? presentSourceDishes(menu.dishes);

  const hasMainChoice = MAIN_CHOICE_PATTERN.test(main.name);
  const hasVegetarianPrefix = VEGETARIAN_PREFIX_PATTERN.test(third.name.trim());
  const hasSoupRow =
    isLikelySoup(soup.name) ||
    (hasMainChoice && hasVegetarianPrefix && !/köfte/iu.test(soup.name) && !/\s+-\s*|\s*-\s+/u.test(soup.name));

  if (
    !hasSoupRow ||
    !dessert.name.toLocaleLowerCase("tr-TR").includes("içecek") ||
    !SALAD_PATTERN.test(salad.name.toLocaleLowerCase("tr-TR"))
  ) {
    return fallback();
  }

  // İşaretler beklenen satırda değilse sıra üzerinden kategori atama.
  if (/VJT\./iu.test(main.name) || /SEÇ/iu.test(third.name)
    || [soup, dessert, cold, salad].some((dish) => /VJT\.|\(\s*SEÇ/iu.test(dish.name))) {
    return fallback();
  }

  const soupItems = parseMenuItems(soup.name);
  const dessertItems = parseMenuItems(dessert.name);
  const coldItems = parseMenuItems(cold.name);
  const saladItems = parseMenuItems(salad.name);
  if (soupItems === null || dessertItems === null || coldItems === null || saladItems === null) {
    return fallback();
  }

  const mains = main.name.trim().split(MAIN_CHOICE_PATTERN).map((name) => name.trim());
  if (mains.length > 2 || mains.some((name) => !name)) return fallback();

  const thirdName = third.name.trim();
  const isVegetarian = VEGETARIAN_PREFIX_PATTERN.test(thirdName);
  if (/VJT\./iu.test(thirdName) && !isVegetarian) return fallback();
  const thirdNames = parseMenuItems(thirdName.replace(VEGETARIAN_PREFIX_PATTERN, ""));
  if (!thirdNames || (isVegetarian && thirdNames.length > 2)) return fallback();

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
