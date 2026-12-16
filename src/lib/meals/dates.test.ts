import { expect, test } from "bun:test";
import { getMealCalendarDates, shiftMealCalendarMonth, shiftMealDate } from "./dates";

test("month changes clamp to the last valid day and preserve leap years", () => {
  expect(shiftMealDate("2026-03-31", { months: -1 })).toBe("2026-02-28");
  expect(shiftMealDate("2024-03-31", { months: -1 })).toBe("2024-02-29");
  expect(shiftMealDate("2026-12-25", { days: 15 })).toBe("2027-01-09");
});

test("calendar starts Monday and includes only dates in its month", () => {
  expect(getMealCalendarDates("2026-10").slice(0, 4)).toEqual([null, null, null, "2026-10-01"]);
  expect(getMealCalendarDates("2026-10").at(-1)).toBe("2026-10-31");
  expect(shiftMealCalendarMonth("2026-12", 1)).toBe("2027-01");
});
