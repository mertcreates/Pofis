import type { MealPresentation } from "../presentation";
import { identifyFood, type FoodId } from "./foods";
import type { FoodReference, MealRole, MealScenario, SceneCondition } from "./types";

type FoodItem = { role: MealRole; foods: ReadonlySet<FoodId> };

function collectFoodItems(meal: MealPresentation): FoodItem[] {
  if (meal.kind === "source") return [];
  const items: FoodItem[] = [];
  for (const name of meal.mains) items.push({ role: "main", foods: identifyFood(name) });
  if (meal.vegetarian) items.push({ role: "vegetarian", foods: identifyFood(meal.vegetarian.name) });
  for (const side of meal.sides) {
    for (const name of side.items) items.push({ role: side.kind, foods: identifyFood(name) });
  }
  return items;
}

function indexByFood(items: readonly FoodItem[]): Map<FoodId, number[]> {
  const byFood = new Map<FoodId, number[]>();
  for (let i = 0; i < items.length; i++) {
    for (const food of items[i].foods) {
      let indices = byFood.get(food);
      if (!indices) {
        indices = [];
        byFood.set(food, indices);
      }
      indices.push(i);
    }
  }
  return byFood;
}

export function matchingScenariosFromItems(
  meal: MealPresentation,
  items: readonly FoodItem[],
  scenarios: readonly MealScenario[],
): MealScenario[] {
  if (meal.kind === "source") {
    return meal.dishes.length === 0 ? [] : scenarios.filter((scenario) =>
      scenario.kind === "scene" && (scenario.when === "menu" || scenario.when === "source"));
  }
  if (!items.length) return [];

  const byFood = indexByFood(items);
  const conditions: Record<SceneCondition, boolean> = {
    menu: true,
    source: false,
    alternatives: meal.mains.length + Number(Boolean(meal.vegetarian)) > 1,
    "single-main": meal.mains.length === 1 && !meal.vegetarian,
    "shared-side": meal.mains.length + Number(Boolean(meal.vegetarian)) > 1 && meal.sides.some((s) => s.kind === "accompaniment"),
    soup: meal.sides.some((s) => s.kind === "soup"),
  };

  const used = new Uint8Array(items.length);

  function hasDistinctItems(
    references: readonly FoodReference[],
    depth: number,
  ): boolean {
    if (depth === references.length) return true;
    const reference = references[depth];
    const indices = byFood.get(reference.food);
    if (!indices) return false;
    for (let i = 0; i < indices.length; i++) {
      const index = indices[i];
      if (used[index]) continue;
      if (reference.role && reference.role !== items[index].role) continue;
      used[index] = 1;
      const matched = hasDistinctItems(references, depth + 1);
      used[index] = 0;
      if (matched) return true;
    }
    return false;
  }

  return scenarios.filter((scenario) => scenario.kind === "scene"
    ? conditions[scenario.when]
    : hasDistinctItems(scenario.requires, 0));
}

export function matchingScenarios(meal: MealPresentation, scenarios: readonly MealScenario[]): MealScenario[] {
  if (meal.kind === "source") {
    return matchingScenariosFromItems(meal, [], scenarios);
  }
  return matchingScenariosFromItems(meal, collectFoodItems(meal), scenarios);
}

export { collectFoodItems, type FoodItem };
