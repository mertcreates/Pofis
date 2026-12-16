import { expect, test } from "bun:test";
import { createMealSource, MealInputError, MealSourceError, readMealSourceResponse } from "./meals";

const date = "2026-10-20";
const recordFor = (day: string, city = "ISTANBUL") => ({
  date: `${day}T00:00:00`,
  city,
  dishes: [{ name: "Tavuk Suyu Çorba", calorie: 120 }],
});
const responseFor = (day: string, city = "ISTANBUL") => new Response(JSON.stringify([recordFor(day, city)]), { status: 200 });

test("same day is fetched once within an hour, defaults to today, then refreshes", async () => {
  let now = Date.parse("2026-10-20T09:00:00Z");
  const requests: string[] = [];
  const source = createMealSource(async (url) => {
    requests.push(url.toString());
    return responseFor(date);
  }, () => now);

  const first = await source(date);
  expect(first?.dishes[0]).toEqual({ name: "Tavuk Suyu Çorba", calorie: 120 });
  expect(await source(date)).toBe(first);
  expect(await source()).toBe(first);
  expect(requests).toEqual([`https://kurumsal.trt.net.tr/api/meal?city=istanbul&date=${date}`]);

  now += 60 * 60 * 1000;
  await source(date);
  expect(requests).toHaveLength(2);
});

test("concurrent requests share one source call and empty days are cached", async () => {
  let calls = 0;
  const source = createMealSource(async () => {
    calls++;
    await Promise.resolve();
    return new Response("[]", { status: 200 });
  }, () => Date.parse("2026-10-20T09:00:00Z"));

  expect(await Promise.all([source(date), source(date), source()])).toEqual([null, null, null]);
  expect(await source(date)).toBeNull();
  expect(calls).toBe(1);
});

test("non-today dates are rejected before contacting TRT and midnight rollover fetches the new day", async () => {
  let now = Date.parse("2026-10-20T20:55:00Z"); // 23:55 Europe/Istanbul
  const requests: string[] = [];
  const source = createMealSource(async (url) => {
    requests.push(url.toString());
    const targetDay = url.searchParams.get("date") ?? date;
    const city = (url.searchParams.get("city") ?? "istanbul").toUpperCase();
    return responseFor(targetDay, city);
  }, () => now);

  for (const invalid of ["2026-10-19", "2026-10-21", "2026-10-20x", "2026-02-30"]) {
    await expect(source(invalid)).rejects.toBeInstanceOf(MealInputError);
  }
  expect(requests).toHaveLength(0);

  const oct20 = await source(date);
  expect(oct20?.date).toBe("2026-10-20T00:00:00");
  now = Date.parse("2026-10-20T21:05:00Z"); // 00:05 Oct 21 Europe/Istanbul
  await expect(source(date)).rejects.toBeInstanceOf(MealInputError);
  const oct21 = await source();
  expect(oct21?.date).toBe("2026-10-21T00:00:00");
  expect(requests).toEqual([
    "https://kurumsal.trt.net.tr/api/meal?city=istanbul&date=2026-10-20",
    "https://kurumsal.trt.net.tr/api/meal?city=istanbul&date=2026-10-21",
  ]);
});

test("source HTTP and JSON error payloads are exposed and retried instead of cached", async () => {
  let calls = 0;
  const source = createMealSource(async () => {
    calls++;
    if (calls === 1) return new Response("unavailable", { status: 503 });
    if (calls === 2) {
      return new Response(JSON.stringify({ error: "Yalnızca bugünün yemek listesine erişilebilir." }), { status: 200 });
    }
    return responseFor(date);
  }, () => Date.parse("2026-10-20T09:00:00Z"));

  await expect(source(date)).rejects.toBeInstanceOf(MealSourceError);
  await expect(source(date)).rejects.toBeInstanceOf(MealSourceError);
  expect((await source(date))?.dishes[0]?.name).toBe("Tavuk Suyu Çorba");
  expect(calls).toBe(3);
});

test("unexpected source shape never becomes a guessed menu", () => {
  const rec = recordFor(date);
  expect(() => readMealSourceResponse([{ ...rec, date: "2026-10-19T00:00:00" }], date)).toThrow(MealSourceError);
  expect(() => readMealSourceResponse([rec, rec], date)).toThrow(MealSourceError);
  expect(() => readMealSourceResponse({ error: "Yalnızca bugünün yemek listesine erişilebilir." }, date)).toThrow(MealSourceError);
  expect(() => readMealSourceResponse([recordFor(date, "ANKARA")], date, "izmir")).toThrow(MealSourceError);
  expect(readMealSourceResponse([], date)).toBeNull();
});

test("different cities cache and coalesce independently and reject unsupported cities", async () => {
  const now = Date.parse("2026-10-20T09:00:00Z");
  const requests: string[] = [];
  const source = createMealSource(async (url) => {
    requests.push(url.toString());
    await Promise.resolve();
    const city = (url.searchParams.get("city") ?? "istanbul").toUpperCase();
    return responseFor(date, city);
  }, () => now);

  await expect(source(date, "bursa" as never)).rejects.toBeInstanceOf(MealInputError);
  expect(requests).toHaveLength(0);

  const [istanbulA, istanbulB, ankara] = await Promise.all([
    source(date, "istanbul"),
    source(date, "istanbul"),
    source(date, "ankara"),
  ]);
  expect(istanbulA).toBe(istanbulB);
  expect(ankara?.city).toBe("ANKARA");
  expect(await source(date, "ankara")).toBe(ankara);
  expect(requests).toEqual([
    `https://kurumsal.trt.net.tr/api/meal?city=istanbul&date=${date}`,
    `https://kurumsal.trt.net.tr/api/meal?city=ankara&date=${date}`,
  ]);
});
