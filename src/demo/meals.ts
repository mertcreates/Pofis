import { getMealPofiCommentary } from "@/lib/meals/commentary";
import { getMealDateRange, getMealWeekDates } from "@/lib/meals/dates";
import { mealSamples } from "@/lib/meals/history-sample";
import { presentMeal } from "@/lib/meals/presentation";
import type { MealDemoLoader } from "@/data/use-meal-menu";
import type { MealMenu } from "@/lib/meals/presentation";

const DEMO_ACCOUNT_KEY = "pofis-demo";

export function findDemoMealMenu(date: string): MealMenu | null {
  return mealSamples.find((entry) => entry.date.startsWith(date)) ?? null;
}

export function createDemoMealLoader(today: string): MealDemoLoader {
  return {
    async loadDay(date: string) {
      const menu = findDemoMealMenu(date);
      const commentary = menu
        ? getMealPofiCommentary(presentMeal(menu), { date, accountKey: DEMO_ACCOUNT_KEY })?.text ?? null
        : null;
      return { menu, commentary };
    },
    async loadWeek(week: string) {
      const dates = getMealWeekDates(week).slice(0, 5);
      const { minDate, maxDate } = getMealDateRange(today);
      return {
        week: dates[0],
        days: dates.map((date) => {
          const outOfRange = date < minDate || date > maxDate;
          return {
            date,
            outOfRange,
            unavailable: false,
            menu: outOfRange ? null : findDemoMealMenu(date),
          };
        }),
      };
    },
  };
}
