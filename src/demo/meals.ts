import { getMealPofiCommentary } from "@/lib/meals/commentary";
import rawMealSamples from "@/lib/meals/history-sample.json";
import { presentMeal } from "@/lib/meals/presentation";
import type { MealDemoLoader } from "@/data/use-meal-menu";
import type { MealMenu } from "@/lib/meals/presentation";

const mealSamples: readonly MealMenu[] = rawMealSamples;

const DEMO_ACCOUNT_KEY = "pofis-demo";

export function findDemoMealMenu(date: string): MealMenu | null {
  return mealSamples.find((entry) => entry.date.startsWith(date)) ?? null;
}

export function createDemoMealLoader(): MealDemoLoader {
  return async (date: string) => {
    const menu = findDemoMealMenu(date);
    const commentary = menu
      ? getMealPofiCommentary(presentMeal(menu), { date, accountKey: DEMO_ACCOUNT_KEY })?.text ?? null
      : null;
    return { menu, commentary };
  };
}
