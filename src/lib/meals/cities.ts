export const MEAL_CITIES = [
  { id: "istanbul", label: "İstanbul", apiCity: "ISTANBUL" },
  { id: "ankara", label: "Ankara", apiCity: "ANKARA" },
  { id: "izmir", label: "İzmir", apiCity: "IZMIR" },
  { id: "antalya", label: "Antalya", apiCity: "ANTALYA" },
  { id: "cukurova", label: "Çukurova", apiCity: "CUKUROVA" },
  { id: "diyarbakir", label: "Diyarbakır", apiCity: "DIYARBAKIR" },
  { id: "erzurum", label: "Erzurum", apiCity: "ERZURUM" },
  { id: "trabzon", label: "Trabzon", apiCity: "TRABZON" },
] as const;

export type MealCityOption = (typeof MEAL_CITIES)[number];
export type MealCityId = MealCityOption["id"];

export const DEFAULT_MEAL_CITY: MealCityId = "istanbul";

const CITY_BY_ID = new Map<string, MealCityOption>(
  MEAL_CITIES.map((option) => [option.id, option]),
);

/** Returns true when the given string is a supported TRT meal city identifier. */
export function isMealCityId(value: string): value is MealCityId {
  return CITY_BY_ID.has(value);
}

/** Parses an external city identifier into a validated MealCityId, or null when unsupported. */
export function parseMealCity(value: unknown): MealCityId | null {
  if (typeof value !== "string") return null;
  const normalized = value.trim().toLowerCase();
  return isMealCityId(normalized) ? normalized : null;
}

/** Returns the display label and upstream API token for a supported meal city. */
export function mealCityOption(city: MealCityId): MealCityOption {
  return CITY_BY_ID.get(city) ?? MEAL_CITIES[0];
}
