import { ui } from "../lib/ui-text.js";
import { isDateKey } from "@/domain/rules/calendar";
import { getIstanbulDate } from "@/lib/meals/dates";
import type { MealMenu } from "@/lib/meals/presentation";
import { readMealMenu } from "@/lib/meals/response";

import { DEFAULT_MEAL_CITY, parseMealCity, type MealCityId } from "@/lib/meals/cities";

const SOURCE_URL = "https://kurumsal.trt.net.tr/api/meal";
const CACHE_MS = 60 * 60 * 1000;

export class MealInputError extends Error {}
export class MealSourceError extends Error {}

export function readMealSourceResponse(
  value: unknown,
  requestedDate: string,
  expectedCity: MealCityId = DEFAULT_MEAL_CITY,
): MealMenu | null {
  if (!Array.isArray(value)) throw new MealSourceError(ui.mealErrors.unexpectedResponse);
  if (value.length === 0) return null;
  if (value.length !== 1) throw new MealSourceError(ui.mealErrors.ambiguousResponse);
  try {
    const menu = readMealMenu(value[0], requestedDate, expectedCity);
    if (!menu) throw new Error(ui.internalErrors.emptyMealRecord);
    return menu;
  } catch (error) {
    throw new MealSourceError(ui.mealErrors.invalidMenu, { cause: error });
  }
}

type MealFetch = (url: URL, init: RequestInit) => Promise<Response>;

export function createMealSource(fetchImpl: MealFetch = fetch, clock: () => number = Date.now) {
  const cachedByCity = new Map<MealCityId, { date: string; checkedAt: number; menu: MealMenu | null }>();
  const inFlightByCity = new Map<MealCityId, { date: string; promise: Promise<MealMenu | null> }>();

  return async function getMealForDate(
    requestedDate?: string,
    requestedCity: MealCityId = DEFAULT_MEAL_CITY,
  ): Promise<MealMenu | null> {
    const city = parseMealCity(requestedCity);
    if (!city) {
      throw new MealInputError(ui.mealErrors.invalidCity);
    }

    const now = clock();
    const today = getIstanbulDate(new Date(now));
    const date = requestedDate ?? today;
    if (!isDateKey(date) || date !== today) {
      throw new MealInputError(ui.mealErrors.onlyTodayAllowed);
    }

    const cached = cachedByCity.get(city);
    if (cached) {
      if (cached.date !== today || now - cached.checkedAt >= CACHE_MS) {
        cachedByCity.delete(city);
      } else {
        return cached.menu;
      }
    }

    const inFlight = inFlightByCity.get(city);
    if (inFlight?.date === today) return inFlight.promise;

    const request = (async () => {
      const url = new URL(SOURCE_URL);
      url.searchParams.set("city", city);
      url.searchParams.set("date", today);
      let response: Response;
      try {
        response = await fetchImpl(url, { cache: "no-store", signal: AbortSignal.timeout(8000) });
        if (!response.ok) throw new MealSourceError(ui.mealErrors.sourceStatus(response.status));
        const menu = readMealSourceResponse(await response.json(), today, city);
        const checkedAt = clock();
        if (getIstanbulDate(new Date(checkedAt)) === today) {
          cachedByCity.set(city, { date: today, checkedAt, menu });
        }
        return menu;
      } catch (error) {
        if (error instanceof MealSourceError) throw error;
        throw new MealSourceError(ui.mealErrors.sourceFailed, { cause: error });
      }
    })().finally(() => {
      if (inFlightByCity.get(city)?.promise === request) {
        inFlightByCity.delete(city);
      }
    });
    inFlightByCity.set(city, { date: today, promise: request });
    return request;
  };
}

export const getMealForDate = createMealSource();
