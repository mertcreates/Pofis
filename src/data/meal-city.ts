import { DEFAULT_MEAL_CITY, parseMealCity, type MealCityId } from "@/lib/meals/cities";
import {
  readScopedJson,
  removeScopedKey,
  writeScopedJson,
  type ReadStorage,
  type RemoveStorage,
  type StorageScope,
  type WriteStorage,
} from "./scoped-storage";

const MEAL_CITY_KEY = "pofis.meal.city.v1";
const MEAL_CITY_EVENT = "pofis:meal-city-changed";

/** Reads the saved meal menu city for the active scope/account, defaulting to İstanbul. */
export function readMealCity(
  scope: StorageScope = "live",
  accountKey?: string | null,
  storage?: ReadStorage,
): MealCityId {
  return parseMealCity(readScopedJson(MEAL_CITY_KEY, scope, accountKey, storage)) ?? DEFAULT_MEAL_CITY;
}

/** Persists the selected meal menu city for the active scope/account and notifies local listeners. */
export function writeMealCity(
  city: MealCityId,
  scope: StorageScope = "live",
  accountKey?: string | null,
  storage?: WriteStorage,
): boolean {
  const validCity = parseMealCity(city);
  if (!validCity) return false;
  const saved = writeScopedJson(MEAL_CITY_KEY, validCity, scope, accountKey, storage);
  if (saved && typeof window !== "undefined" && typeof CustomEvent === "function") {
    window.dispatchEvent(new CustomEvent(MEAL_CITY_EVENT, { detail: { scope, accountKey: accountKey ?? null, city: validCity } }));
  }
  return saved;
}

/** Clears the stored meal menu city for the active scope/account and notifies listeners. */
export function clearMealCity(
  scope: StorageScope = "live",
  accountKey?: string | null,
  storage?: RemoveStorage,
): boolean {
  const removed = removeScopedKey(MEAL_CITY_KEY, scope, accountKey, storage);
  if (removed && typeof window !== "undefined" && typeof CustomEvent === "function") {
    window.dispatchEvent(new CustomEvent(MEAL_CITY_EVENT, { detail: { scope, accountKey: accountKey ?? null, city: DEFAULT_MEAL_CITY } }));
  }
  return removed;
}

/** Subscribes to both cross-window storage changes and in-window meal city updates. */
export function subscribeMealCity(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (!event.key || event.key.startsWith(MEAL_CITY_KEY)) {
      onChange();
    }
  };
  const onCustom = () => onChange();
  window.addEventListener("storage", onStorage);
  window.addEventListener(MEAL_CITY_EVENT, onCustom);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(MEAL_CITY_EVENT, onCustom);
  };
}
