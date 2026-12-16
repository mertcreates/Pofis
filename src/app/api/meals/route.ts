import type { NextRequest } from "next/server";
import { ui } from "@/lib/ui-text.js";
import { isDateKey } from "@/domain/rules/calendar";
import { json, failure } from "@/server/http.js";
import { requireSession, assertSessionActive } from "@/server/session.js";
import { getMealForDate, MealInputError, MealSourceError } from "@/server/meals";
import { getIstanbulDate } from "@/lib/meals/dates";
import { getMealPofiCommentary } from "@/lib/meals/commentary";
import { presentMeal } from "@/lib/meals/presentation";
import { DEFAULT_MEAL_CITY, parseMealCity } from "@/lib/meals/cities";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await requireSession(request);
    if (request.nextUrl.searchParams.has("week")) {
      throw new MealInputError(ui.mealErrors.onlyTodayAllowed);
    }

    const requestedDate = request.nextUrl.searchParams.get("date");
    if (requestedDate !== null && !isDateKey(requestedDate)) {
      throw new MealInputError(ui.mealErrors.onlyTodayAllowed);
    }

    const requestedCity = request.nextUrl.searchParams.get("city");
    const city = requestedCity === null ? DEFAULT_MEAL_CITY : parseMealCity(requestedCity);
    if (!city) {
      throw new MealInputError(ui.mealErrors.invalidCity);
    }

    const date = requestedDate ?? getIstanbulDate();
    let menu;
    try {
      menu = await getMealForDate(date, city);
    } catch (error) {
      assertSessionActive(session);
      throw error;
    }
    assertSessionActive(session);
    const note = menu ? getMealPofiCommentary(presentMeal(menu), {
      date, accountKey: session.client.self.accountKey,
    }) : null;
    return json({ menu, commentary: note?.text ?? null });
  } catch (error) {
    if (error instanceof MealInputError) {
      const message = error.message === ui.mealErrors.invalidCity ? ui.meals.invalidCity : ui.meals.invalidDate;
      return json({ error: message, code: "INVALID_INPUT" }, 400);
    }
    if (error instanceof MealSourceError) {
      console.error(ui.serverDiagnostics.mealSourceFailed, error.message);
      return json({ error: ui.meals.unavailable, code: "MEAL_SOURCE_UNAVAILABLE" }, 502);
    }
    return failure(error, request);
  }
}
