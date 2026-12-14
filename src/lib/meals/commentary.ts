import { ui } from "../ui-text.js";
import { createHash } from "node:crypto";
import { isDateKey } from "../../domain/rules/calendar";
import type { MealPresentation } from "./presentation";
import { mealScenarios } from "./commentary/catalogue";
import { matchingScenariosFromItems, collectFoodItems } from "./commentary/matching";
import type { MealCommentary } from "./commentary/types";

function hash(parts: readonly string[]): number {
  return createHash("sha256").update(JSON.stringify(["pofi-meals:v1", ...parts])).digest().readUInt32BE(0);
}

function index(value: number, length: number): number {
  return ((value % length) + length) % length;
}

/** Server selection; account keys and the full catalogue stay outside the client response. */
export function getMealPofiCommentary(
  meal: MealPresentation,
  { date, accountKey }: { date: string; accountKey: string },
): MealCommentary | null {
  if (!isDateKey(date)) throw new RangeError(ui.internalErrors.invalidMealCommentaryDate);
  if (typeof accountKey !== "string" || !accountKey.trim()) throw new Error(ui.internalErrors.missingPofiAccountKey);
  const items = meal.kind === "structured" ? collectFoodItems(meal) : [];
  const candidates = matchingScenariosFromItems(meal, items, mealScenarios);
  if (!candidates.length) return null;

  const day = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
  const dishes = candidates.filter((scenario) => scenario.kind === "dish");
  const mainItems = meal.kind === "structured"
    ? items.filter((item) => item.role === "main" || item.role === "vegetarian")
    : [];
  const mainDishes = meal.kind === "structured" && mainItems.length
    ? matchingScenariosFromItems({ ...meal, sides: [] }, mainItems, dishes)
    : [];
  const priorities = [
    candidates.filter((scenario) => scenario.kind === "pair"),
    mainDishes,
    dishes.filter((scenario) => scenario.requires[0].food !== "drink"),
    dishes,
  ];
  const eligible = priorities.find((pool) => pool.length) ?? candidates;

  // Rank stable IDs so rearranging content files doesn't change the chosen scenario.
  let scenario = eligible[0];
  let bestRank = hash([accountKey, date, scenario.id]);
  for (let i = 1; i < eligible.length; i++) {
    const item = eligible[i];
    const rank = hash([accountKey, date, item.id]);
    if (rank > bestRank || (rank === bestRank && item.id < scenario.id)) {
      scenario = item;
      bestRank = rank;
    }
  }
  const variant = index(day + hash([accountKey, scenario.id, "variant"]), scenario.variants.length);
  return {
    id: `meal:${scenario.id}:v${variant + 1}`,
    scenario: scenario.id,
    kind: scenario.kind,
    text: scenario.variants[variant],
  };
}
