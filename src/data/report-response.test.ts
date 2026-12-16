import { expect, test } from "bun:test";
import { readReportResponse } from "./report-response";

const from = "2026-10-12";
const to = "2026-10-18";
const report = {
  from, to, fetchedAt: "2026-10-17T08:00:00Z",
  person: { id: "self", name: "Fixture", unit: "", title: "" },
  passages: [{ date: from, time: "08:00:00", direction: "in" as const }],
};

test("geçerli rapor ve boş kayıt listesi korunur", () => {
  const withNotes = {
    ...report,
    pofiNotes: [{ date: from, id: "special:republic-day:v1", theme: "29 Ekim · Cumhuriyet Bayramı", parts: ["Not."] }],
  };
  expect(readReportResponse(withNotes, from, to)).toBe(withNotes);
  expect(readReportResponse({ ...report, passages: [] }, from, to).passages).toEqual([]);
  const paired = {
    ...report,
    passages: [
      ...report.passages,
      { date: from, time: "12:00:00", direction: "out" as const },
    ],
  };
  expect(readReportResponse(paired, from, to)).toBe(paired);
});

test("geçersiz yön türü, uyuşmayan kişi/tarih/kayıt yapısı ve var olmayan takvim günü reddedilir", () => {
  for (const { direction } of [{ direction: ["in"] }, { direction: ["out"] }, { direction: null }, { direction: 1 }, { direction: "unknown" }]) {
    expect(() => readReportResponse({ ...report, passages: [{ ...report.passages[0], direction }] }, from, to)).toThrow();
  }
  for (const value of [
    null,
    { ...report, person: { ...report.person, id: "another-person" } },
    { ...report, from: "2026-10-05" },
    { ...report, passages: undefined },
    { ...report, passages: null },
    { ...report, passages: [{ ...report.passages[0], date: "2026-10-11" }] },
    { ...report, passages: [{ ...report.passages[0], date: "2026-10-19" }] },
    { ...report, passages: [{ ...report.passages[0], time: "25:00:00" }] },
    { ...report, pofiNotes: [{ date: from, id: "fixture", parts: [42] }] },
    { ...report, pofiNotes: [{ date: from, id: "fixture", theme: 42, parts: ["x"] }] },
  ]) {
    expect(() => readReportResponse(value, from, to)).toThrow();
  }
  const febFrom = "2026-02-23";
  const febTo = "2026-03-01";
  expect(() => readReportResponse({
    ...report,
    from: febFrom,
    to: febTo,
    passages: [{ date: "2026-02-30", time: "08:00:00", direction: "in" }],
  }, febFrom, febTo)).toThrow();
});

test("tarihsel ileri saat geçişinde var olan saatler korunur, atlanan yerel saat reddedilir", () => {
  const dstFrom = "2015-03-23";
  const dstTo = "2015-03-29";
  for (const time of ["02:30:00", "04:00:00"]) {
    const historical = {
      ...report,
      from: dstFrom,
      to: dstTo,
      passages: [{ date: dstTo, time, direction: "in" as const }],
    };
    expect(readReportResponse(historical, dstFrom, dstTo)).toBe(historical);
  }
  expect(() => readReportResponse({
    ...report,
    from: dstFrom,
    to: dstTo,
    passages: [{ date: dstTo, time: "03:30:00", direction: "in" }],
  }, dstFrom, dstTo)).toThrow();
});
