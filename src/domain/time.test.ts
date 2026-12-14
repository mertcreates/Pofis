import { expect, test } from "bun:test";
import { ui } from "../lib/ui-text.js";
import { formatClock, formatDate, formatDateLabel, weekLabel } from "./time";
import {
  addDays,
  clockSeconds,
  dateKey,
  isDateKey,
  sourceTimestamp,
  weekday,
  weekStart,
} from "@/domain/rules/calendar";

test("kaynak saatini İstanbul'un tarihsel UTC farkı ve yaz saati geçişleriyle korur; var olmayan yerel saati reddeder", () => {
  expect(sourceTimestamp("2026-10-16", "08:00:00")).toBe(
    Date.parse("2026-10-16T05:00:00Z"),
  );
  expect(sourceTimestamp("2015-01-05", "08:00:00")).toBe(
    Date.parse("2015-01-05T06:00:00Z"),
  );
  expect(formatClock(sourceTimestamp("2015-01-05", "08:00:00"))).toBe(
    "08:00:00",
  );

  const issues: string[] = [];
  for (const [date, clock, utc] of [
    ["2015-03-29", "01:30:00", "2015-03-28T23:30:00Z"],
    ["2015-03-29", "02:30:00", "2015-03-29T00:30:00Z"],
    ["2015-03-29", "02:59:59", "2015-03-29T00:59:59Z"],
    ["2015-03-29", "04:00:00", "2015-03-29T01:00:00Z"],
    ["2016-03-27", "02:30:00", "2016-03-27T00:30:00Z"],
    ["2016-03-27", "04:00:00", "2016-03-27T01:00:00Z"],
  ] as const) {
    const expected = Date.parse(utc);
    if (dateKey(expected) !== date) issues.push(`${date} ${clock} dateKey=${dateKey(expected)}`);
    if (formatClock(expected) !== clock) issues.push(`${date} ${clock} formatClock=${formatClock(expected)}`);
    if (sourceTimestamp(date, clock) !== expected) issues.push(`${date} ${clock} sourceTimestamp=${sourceTimestamp(date, clock)}`);
  }
  for (const date of ["2015-03-29", "2016-03-27"]) {
    const actual = sourceTimestamp(date, "03:30:00");
    if (actual !== null) issues.push(`${date} 03:30:00 beklenmedik değer=${actual}`);
  }
  expect(issues).toEqual([]);
});

test("takvim haftası pazartesi başlar, gece yarısı ile yıl/artık gün sınırlarını aşar ve geçersiz takvim gününü reddeder", () => {
  expect(dateKey(Date.parse("2026-10-14T21:30:00Z"))).toBe("2026-10-15");
  expect(weekStart(dateKey(Date.parse("2026-10-18T21:01:00Z")))).toBe(
    "2026-10-19",
  );
  expect(weekStart("2027-01-01")).toBe("2026-12-28");
  expect(addDays("2026-12-28", 7)).toBe("2027-01-04");
  expect(weekday("2026-10-18")).toBe(6);
  expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
  expect(isDateKey("2026-02-30")).toBe(false);
  expect(isDateKey("2026-2-2")).toBe(false);
});

test("05:57:32 girişi, hızlı UTC+3 sınırı (2016-10-29 / 2016-10-30), Date nesneleri, artık yıllar ve NaN korunur", () => {
  {
    const entry = sourceTimestamp("2026-10-19", "05:57:32");
    expect(entry).toBe(Date.parse("2026-10-19T02:57:32Z"));
    if (entry === null) throw new Error("Expected a valid source timestamp");
    expect(formatClock(entry)).toBe("05:57:32");
    expect(clockSeconds(entry)).toBe(5 * 3600 + 57 * 60 + 32);
    expect(dateKey(entry)).toBe("2026-10-19");
    expect(weekStart(dateKey(entry))).toBe("2026-10-19");
    expect(dateKey(Date.parse("2026-10-18T20:59:59Z"))).toBe("2026-10-18");
    expect(dateKey(Date.parse("2026-10-18T21:00:00Z"))).toBe("2026-10-19");
  }
  {
    const beforeThreshold = Date.parse("2016-10-29T20:59:59Z");
    const atThreshold = Date.parse("2016-10-29T21:00:00Z");
    expect(dateKey(beforeThreshold)).toBe("2016-10-29");
    expect(clockSeconds(beforeThreshold)).toBe(23 * 3600 + 59 * 60 + 59);
    expect(dateKey(atThreshold)).toBe("2016-10-30");
    expect(clockSeconds(atThreshold)).toBe(0);
    expect(sourceTimestamp("2016-10-29", "23:59:59")).toBe(beforeThreshold);
    expect(sourceTimestamp("2016-10-30", "00:00:00")).toBe(atThreshold);

    const sampleDate = new Date("2026-10-19T05:30:45.900+03:00");
    expect(dateKey(sampleDate)).toBe("2026-10-19");
    expect(clockSeconds(sampleDate)).toBe(5 * 3600 + 30 * 60 + 45);

    expect(isDateKey("2000-02-29")).toBe(true);
    expect(isDateKey("2024-02-29")).toBe(true);
    expect(isDateKey("1900-02-29")).toBe(false);
    expect(isDateKey("2026-02-29")).toBe(false);

    expect(() => dateKey(Number.NaN)).toThrow();
    expect(() => clockSeconds(Number.NaN)).toThrow();
    expect(() => dateKey(new Date(Number.NaN))).toThrow();
  }
});

test("formatClock hızlı UTC+3 yolu gece yarısı ve geçersiz girdilerde Intl çıktısıyla eşleşir", () => {
  expect(formatClock(Date.parse("2016-10-29T20:59:59Z"))).toBe("23:59:59");
  expect(formatClock(Date.parse("2016-10-29T21:00:00Z"))).toBe("00:00:00");
  expect(formatClock(Date.parse("2016-10-29T21:00:00Z"), false)).toBe("00:00");
  expect(formatClock(Date.parse("2026-12-14T00:05:09Z"))).toBe("03:05:09");
  expect(formatClock(Date.parse("2026-12-14T00:05:09Z"), false)).toBe("03:05");
  expect(formatClock(null)).toBe(ui.time.empty);
  expect(formatClock(Number.NaN)).toBe(ui.time.empty);
  expect(formatClock(9e15)).toBe(ui.time.empty);

  expect(formatDate("2026-12-14")).toBe("14 Aralık");
  expect(formatDateLabel("2026-12-14", "2026-12-10")).toBe("14 Aralık");
  expect(formatDateLabel("2025-12-14", "2026-12-10")).toBe("14 Aralık 2025");
  const longExpected = new Intl.DateTimeFormat("tr-TR", {
    day: "numeric",
    month: "long",
    timeZone: "Europe/Istanbul",
  })
    .formatRange(new Date("2026-12-07T12:00:00Z"), new Date("2026-12-13T12:00:00Z"))
    .replace(/\s+/g, " ");
  const shortYearExpected = new Intl.DateTimeFormat("tr-TR", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Europe/Istanbul",
  })
    .formatRange(new Date("2026-12-07T12:00:00Z"), new Date("2026-12-13T12:00:00Z"))
    .replace(/\s+/g, " ");
  expect(weekLabel("2026-12-07", false, "2026-12-10")).toBe(longExpected);
  expect(weekLabel("2026-12-07", false, "2026-12-11")).toBe(longExpected);
  expect(weekLabel("2026-12-07", true, "2025-12-10")).toBe(shortYearExpected);
  expect(shortYearExpected).toContain("2026");
});
