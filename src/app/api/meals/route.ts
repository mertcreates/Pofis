import type { NextRequest } from "next/server";
import { ui } from "@/lib/ui-text.js";
import { isDateKey } from "@/domain/rules/calendar";
import { json, failure } from "@/server/http.js";
import { requireSession, assertSessionActive } from "@/server/session.js";
import { getMealForDate, MealInputError, MealSourceError } from "@/server/meals";
import { getIstanbulDate, getMealDateRange, getMealWeekDates } from "@/lib/meals/dates";
import { getMealPofiCommentary } from "@/lib/meals/commentary";
import { presentMeal } from "@/lib/meals/presentation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const session = await requireSession(request);
    const week = request.nextUrl.searchParams.get("week");
    if (week !== null) {
      if (!isDateKey(week)) throw new MealInputError(ui.mealErrors.missingDate);
      const dates = getMealWeekDates(week).slice(0, 5);
      const { minDate, maxDate } = getMealDateRange(getIstanbulDate());
      const inRange = dates.map(date => date >= minDate && date <= maxDate);
      if (!inRange.some(Boolean)) throw new MealInputError(ui.mealErrors.dateOutsideRange);

      const settled = await Promise.allSettled(
        dates.map((date, index) => inRange[index] ? getMealForDate(date) : Promise.resolve(null)),
      );
      assertSessionActive(session);
      const allSourceFailed = settled.every((result, index) => !inRange[index] || result.status === "rejected");
      if (allSourceFailed) {
        const rejected = settled.find((result, index) => inRange[index] && result.status === "rejected");
        if (rejected?.status === "rejected") throw rejected.reason;
      }
      return json({
        week: dates[0],
        days: dates.map((date, index) => {
          const entry = settled[index];
          return {
            date,
            outOfRange: !inRange[index],
            unavailable: inRange[index] && entry.status === "rejected",
            menu: entry.status === "fulfilled" ? entry.value : null,
          };
        }),
      });
    }

    const date = request.nextUrl.searchParams.get("date");
    if (!date) throw new MealInputError(ui.mealErrors.missingDate);
    let menu;
    try {
      menu = await getMealForDate(date);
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
      return json({ error: ui.meals.invalidDate, code: "INVALID_INPUT" }, 400);
    }
    if (error instanceof MealSourceError) {
      console.error(ui.serverDiagnostics.mealSourceFailed, error.message);
      return json({ error: ui.meals.unavailable, code: "MEAL_SOURCE_UNAVAILABLE" }, 502);
    }
    return failure(error, request);
  }
}
