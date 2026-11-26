import { expect, test } from "bun:test";
import { readMealApiResponse, readMealWeekApiResponse, MealResponseError } from "./response";

const date = "2026-10-20";
const menu = { date: `${date}T00:00:00`, city: "ISTANBUL", dishes: [{ name: "Yeni yemek", calorie: null }] };

test("API response keeps selected menu and server commentary together", () => {
  expect(readMealApiResponse({ menu, commentary: "Peçeteyi katladım." }, date)).toEqual({ menu, commentary: "Peçeteyi katladım." });
  expect(readMealApiResponse({ menu: null, commentary: null }, date)).toEqual({ menu: null, commentary: null });
});

test("haftalık yemek yanıtı beş iş günüyle eşleşir ve bozuk günü/yorumunu reddeder", () => {
  const week = "2026-10-19";
  const tuesday = "2026-10-20";
  const validWeek = {
    week,
    days: [
      { date: "2026-10-19", outOfRange: false, unavailable: false, menu: null },
      { date: tuesday, outOfRange: false, unavailable: false, menu },
      { date: "2026-10-21", outOfRange: false, unavailable: true, menu: null },
      { date: "2026-10-22", outOfRange: true, unavailable: false, menu: null },
      { date: "2026-10-23", outOfRange: false, unavailable: false, menu: null },
    ],
  };
  expect(readMealWeekApiResponse(validWeek, week)).toEqual(validWeek);
  expect(() => readMealWeekApiResponse({ week, days: validWeek.days.slice(0, 4) }, week)).toThrow(MealResponseError);
  expect(() => readMealWeekApiResponse({
    week,
    days: [{ date: "2026-10-19", outOfRange: false, menu, commentary: null }, ...validWeek.days.slice(1)],
  }, week)).toThrow(MealResponseError);
  expect(() => readMealWeekApiResponse({
    week,
    days: [{ date: "2026-10-19", outOfRange: false, unavailable: false, menu: { ...menu, date: "2026-10-21T00:00:00" } }, ...validWeek.days.slice(1)],
  }, week)).toThrow(MealResponseError);
});

test("invalid commentary, wrong dates and notes without a menu cannot become loaded state", () => {
  for (const invalid of [
    { menu }, { menu, commentary: " " }, { menu, commentary: 5 },
    { menu, commentary: "x".repeat(161) },
    { menu: null, commentary: "Yemek varmış." },
    { menu: { ...menu, dishes: [] }, commentary: "Yemek varmış." },
    { menu: { ...menu, date: "2026-10-19T00:00:00" }, commentary: "Peçeteyi katladım." },
  ]) expect(() => readMealApiResponse(invalid, date)).toThrow(MealResponseError);
});
