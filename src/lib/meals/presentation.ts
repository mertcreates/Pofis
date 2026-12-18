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
const SALAD_PATTERN = /salata|limon|göbek|aysberg|iceberg|k\.?\s*lahana|roka|turşu|yeşillik/iu;
const MAIN_CHOICE_PATTERN = /\(\s*SEÇ\.?\s*\)/iu;
const VEGETARIAN_PREFIX_PATTERN = /^VJT\.\s*/iu;
const INLINE_CALORIE_PATTERN = /\s*\(\s*(\d{1,4})\s*(?:kcal|kalor[iİı]|kal\.?)\s*\)\s*$/iu;
const REGIONAL_SALAD_PATTERN = /salata|limon|göbek|aysberg|iceberg|k\.?\s*lahana|roka|turşu|yeşillik|söğüş|piyaz|çoban/u;
const REGIONAL_DESSERT_DRINK_PATTERN =
  /içecek|meşrubat|ayran|şalgam|komposto|hoşaf|limonata|meyve\s*suyu|meyve|tatlı|baklava|tiramisu|helva|sütlaç|revani|kadayıf|künefe|keşkül|kazandibi|profiterol|trileçe|traliçe|kurabiye|puding|aşure|irmik|tulumba|şekerpare|kemalpaşa|güllaç|magnolia|supangle|dondurma|hayrabolu|kalburabastı|laz\s*böreği|mozaik|(?<![\p{L}])(?:kola|fanta|gazoz|soda|elma(?!\s+dilim)|portakal|mandalina|muz|armut|çilek|kavun|karpuz|üzüm|kiraz|ekler|pasta|kek|lokma|burma)(?![\p{L}])/u;
const REGIONAL_ACCOMPANIMENT_PATTERN =
  /pilav|makarna|erişte|spagetti|spaghetti|lazanya|börek|lavaş|pide|ekmek|patates|püre|kuskus|mantı|mücver|bulgur|keşkek|fettuc|penne|burgu|fiyonk/u;
const REGIONAL_COLD_EXTRA_PATTERN = /yoğurt|cacık|haydari|ezme|tarator|borani|humus|şakşuka|meze|zeytinyağlı|^zyt\./u;
const BARE_STARCH_SIDE_PATTERN =
  /^(?:(?:pirinç|bulgur|şehriyeli|sebzeli|meyhane|iç)\s+)?pilavı?$|^makarna$|^spagetti$|^erişte$|^lavaş$/u;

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

function isTurkishToggleSlash(leftWord: string, rightWord: string): boolean {
  const left = leftWord.normalize("NFC").toLocaleLowerCase("tr-TR");
  const right = rightWord.normalize("NFC").toLocaleLowerCase("tr-TR");
  const matchLeft = left.match(/^([\p{L}]{2,})(l[ıiuü]|s[ıiuü]z)$/u);
  const matchRight = right.match(/^([\p{L}]{2,})(l[ıiuü]|s[ıiuü]z)$/u);
  return Boolean(matchLeft && matchRight && matchLeft[1] === matchRight[1] && matchLeft[2] !== matchRight[2]);
}

function splitCleanItems(text: string): string[] {
  const parts: string[] = [];
  let start = 0;
  for (const match of text.matchAll(/\s*(?:\/|-)\s*/gu)) {
    const idx = match.index ?? 0;
    const sep = match[0];
    if (sep.includes("/")) {
      const before = text.slice(0, idx).match(/[\p{L}]+$/u)?.[0] ?? "";
      const after = text.slice(idx + sep.length).match(/^[\p{L}]+/u)?.[0] ?? "";
      if (before && after && isTurkishToggleSlash(before, after)) {
        continue;
      }
    }
    const piece = text.slice(start, idx).trim();
    if (piece) parts.push(piece);
    start = idx + sep.length;
  }
  const tail = text.slice(start).trim();
  if (tail) parts.push(tail);
  const raw = parts.length > 0 ? parts : (text ? [text] : []);
  return raw.map(displayItem);
}

function parseRegionalMains(baseText: string): string[] | null {
  let rawMains: string[];
  if (MAIN_CHOICE_PATTERN.test(baseText)) {
    const split = baseText.split(MAIN_CHOICE_PATTERN).map((part) => part.trim()).filter(Boolean);
    if (split.length === 0 || split.length > 2) return null;
    rawMains = split;
  } else if (baseText.includes("/")) {
    const split = baseText.split(/\s*\/\s*/u).map((part) => part.trim()).filter(Boolean);
    rawMains = split.length >= 1 && split.length <= 2 ? split : [baseText];
  } else {
    rawMains = [baseText];
  }
  const mains = rawMains.map(displayItem);
  return mains.length > 0 && mains.every(Boolean) ? mains : null;
}

function classifyExplicitRegionalSide(
  baseText: string,
  items: string[],
  calorie: number | null,
): MealSide | null {
  const lower = baseText.normalize("NFC").toLocaleLowerCase("tr-TR");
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
  } else if (REGIONAL_COLD_EXTRA_PATTERN.test(lower)) {
    kind = "extras";
    label = ui.mealLabels.extras;
  } else {
    return null;
  }

  return { kind, label, name: displayItems(items), items, calorie };
}

function classifyRegionalSide(
  baseText: string,
  items: string[],
  calorie: number | null,
  rowIndex: number,
): MealSide {
  const explicit = classifyExplicitRegionalSide(baseText, items, calorie);
  if (explicit) return explicit;
  if (rowIndex === 2) {
    return { kind: "accompaniment", label: ui.mealLabels.accompaniment, name: displayItems(items), items, calorie };
  }
  return { kind: "extras", label: ui.mealLabels.extras, name: displayItems(items), items, calorie };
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
  if (menu.dishes.length < 3 || menu.dishes.length > 6 || menu.dishes.some((dish) => !dish.name.trim())) {
    return null;
  }
  const cleaned = menu.dishes.map(cleanRawDish);
  const hasSoupFirst = isLikelySoup(cleaned[0]!.baseText);
  if (hasSoupFirst && menu.dishes.length < 4) {
    return null;
  }
  if (!hasSoupFirst && menu.dishes.length > 5) {
    return null;
  }

  let soup: { baseText: string; calorie: number | null } | null = null;
  let main: { baseText: string; calorie: number | null };
  let firstSide: { baseText: string; calorie: number | null };
  let rest: Array<{ baseText: string; calorie: number | null }>;

  if (hasSoupFirst) {
    [soup, main, firstSide, ...rest] = cleaned;
    if (/VJT\.|\(\s*SEÇ/iu.test(soup.baseText)) return null;
  } else {
    [main, firstSide, ...rest] = cleaned;
    const mainLower = main.baseText.normalize("NFC").toLocaleLowerCase("tr-TR");
    if (
      REGIONAL_SALAD_PATTERN.test(mainLower) ||
      REGIONAL_DESSERT_DRINK_PATTERN.test(mainLower) ||
      REGIONAL_COLD_EXTRA_PATTERN.test(mainLower) ||
      BARE_STARCH_SIDE_PATTERN.test(mainLower)
    ) {
      return null;
    }
  }

  if (/VJT\./iu.test(main.baseText)) return null;
  if (/SEÇ/iu.test(firstSide.baseText) || (/VJT\./iu.test(firstSide.baseText) && !VEGETARIAN_PREFIX_PATTERN.test(firstSide.baseText))) {
    return null;
  }
  if (rest.some((dish) => /VJT\.|\(\s*SEÇ/iu.test(dish.baseText))) return null;

  const mains = parseRegionalMains(main.baseText);
  if (!mains) return null;

  let vegetarian: MealDish | null = null;
  let sharedCalorie: MealDish | null = null;
  const sides: MealSide[] = [];

  if (soup) {
    const soupItems = splitCleanItems(soup.baseText);
    if (soupItems.length === 0) return null;
    sides.push({
      kind: "soup",
      label: ui.mealLabels.soup,
      name: displayItems(soupItems),
      items: soupItems,
      calorie: soup.calorie,
    });
  }

  if (VEGETARIAN_PREFIX_PATTERN.test(firstSide.baseText)) {
    const vegBody = firstSide.baseText.replace(VEGETARIAN_PREFIX_PATTERN, "").trim();
    if (!vegBody) return null;
    const vegItems = splitCleanItems(vegBody);
    if (vegItems.length === 0 || vegItems.length > 2) return null;
    vegetarian = {
      name: vegItems[0],
      calorie: vegItems.length === 1 ? firstSide.calorie : null,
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
      if (firstSide.calorie !== null) {
        sharedCalorie = { name: vegBody, calorie: firstSide.calorie };
      }
    }
  } else {
    const firstSideItems = splitCleanItems(firstSide.baseText);
    if (firstSideItems.length === 0) return null;
    if (hasSoupFirst) {
      sides.push(classifyRegionalSide(firstSide.baseText, firstSideItems, firstSide.calorie, 2));
    } else {
      const explicitFirst = classifyExplicitRegionalSide(firstSide.baseText, firstSideItems, firstSide.calorie);
      if (!explicitFirst) return null;
      sides.push(explicitFirst);
    }
  }

  for (let idx = 0; idx < rest.length; idx++) {
    const row = rest[idx]!;
    const items = splitCleanItems(row.baseText);
    if (items.length === 0) return null;
    if (hasSoupFirst) {
      sides.push(classifyRegionalSide(row.baseText, items, row.calorie, idx + 3));
    } else {
      const explicitSide = classifyExplicitRegionalSide(row.baseText, items, row.calorie);
      if (!explicitSide) return null;
      sides.push(explicitSide);
    }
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
