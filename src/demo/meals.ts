import { getMealPofiCommentary } from "@/lib/meals/commentary";
import { DEFAULT_MEAL_CITY, mealCityOption, type MealCityId } from "@/lib/meals/cities";
import { weekday } from "@/domain/rules/calendar";
import rawMealSamples from "@/lib/meals/history-sample.json";
import { presentMeal } from "@/lib/meals/presentation";
import type { MealDemoLoader } from "@/data/use-meal-menu";
import type { MealDish, MealMenu } from "@/lib/meals/presentation";

const mealSamples: readonly MealMenu[] = rawMealSamples;

const DEMO_ACCOUNT_KEY = "pofis-demo";

const DEMO_CITY_DISHES: Record<Exclude<MealCityId, "istanbul">, readonly MealDish[]> = {
  ankara: [
    { name: "EZOGELİN ÇORBA", calorie: 145 },
    { name: "ORMAN KEBABI", calorie: 460 },
    { name: "LAVAŞ-PATATES", calorie: 240 },
    { name: "MEVSİM SALATA-PANCAR TURŞU-TERE-ROKA", calorie: 70 },
    { name: "SÜTLAÇ", calorie: 265 },
  ],
  izmir: [
    { name: "TARHANA ÇORBA (189 KAL)", calorie: null },
    { name: "EV YAPIMI MANTI (EL YAPIMI) (633 Kal)", calorie: null },
    { name: "ZYT. TAZE FASULYE (155 KAL)", calorie: null },
    { name: "MEVSİM SALATA (75 KALORİ)", calorie: null },
  ],
  antalya: [
    { name: "YAYLA ÇORBA", calorie: 160 },
    { name: "KİLİS TAVA/TIRNAK PİDE", calorie: 540 },
    { name: "MEYHANE PİLAVI", calorie: 270 },
    { name: "MEVSİM SALATA / YOĞURT", calorie: 110 },
  ],
  cukurova: [
    { name: "MERCİMEK ÇORBA", calorie: 150 },
    { name: "TEPSİ KEBAP", calorie: 510 },
    { name: "PİRİNÇ PİLAVI", calorie: 280 },
    { name: "BAKLAVA / AYRAN / ŞALGAM", calorie: 320 },
  ],
  diyarbakir: [
    { name: "TERB. MANTARÇORBA", calorie: 165 },
    { name: "TAVUK SOTE", calorie: 390 },
    { name: "BULGUR PİLAVI", calorie: 250 },
    { name: "CACIK", calorie: 95 },
  ],
  erzurum: [
    { name: "AYRAN AŞI ÇORBA", calorie: 175 },
    { name: "ET HAŞLAMA", calorie: 430 },
    { name: "ŞEHRİYELİ PİRİNÇ PİLAVI", calorie: 260 },
    { name: "KADAYIF DOLMASI", calorie: 340 },
  ],
  trabzon: [
    { name: "KREMALI MANTAR ÇORBASI", calorie: null },
    { name: "ETLİ TÜRLÜ YEMEĞİ", calorie: null },
    { name: "PİLAV", calorie: null },
    { name: "SEBZE SALATASI", calorie: null },
    { name: "MEŞRUBAT", calorie: null },
  ],
};

export function findDemoMealMenu(date: string, city: MealCityId = DEFAULT_MEAL_CITY): MealMenu | null {
  if (city === "istanbul") {
    return mealSamples.find((entry) => entry.date.startsWith(date)) ?? null;
  }
  if (weekday(date) >= 5) {
    return null;
  }
  return {
    date: `${date}T00:00:00`,
    city: mealCityOption(city).apiCity,
    dishes: DEMO_CITY_DISHES[city].map((dish) => ({ ...dish })),
  };
}

export function createDemoMealLoader(): MealDemoLoader {
  return async (date: string, city: MealCityId = DEFAULT_MEAL_CITY) => {
    const menu = findDemoMealMenu(date, city);
    const commentary = menu
      ? getMealPofiCommentary(presentMeal(menu), { date, accountKey: DEMO_ACCOUNT_KEY })?.text ?? null
      : null;
    return { menu, commentary };
  };
}
