import { expect, test } from "bun:test";
import { createNoteCatalogue } from "./catalogue";
import { pofiNoteCatalogue, pofiNotebook } from "./index";
import { createPofiNotebook } from "./notebook";
import { DYNAMIC_SPECIAL_DAYS, SPECIAL_DAYS, resolveHolidaySpecialDay } from "./special-days";
import { POFI_SPECIAL_NOTES } from "./specials.js";
import { POFI_NOTE_THEMES } from "./themes/index.js";

test("Pofi not defteri sabit ve hareketli resmî bayram günlerini çözer, geleceği açmaz ve son 3 günü taşır", () => {
  const ramazanWeek = pofiNotebook.notesForWeek("2026-03-20", "audit-user");
  expect(ramazanWeek.map((note) => note.date)).toEqual([
    "2026-03-16",
    "2026-03-17",
    "2026-03-18",
    "2026-03-19",
    "2026-03-20",
  ]);
  const ramazanFirst = ramazanWeek.find((note) => note.date === "2026-03-20");
  expect(ramazanFirst?.id).toMatch(/^special:ramazan-feast:v[1-4]$/);
  expect(ramazanFirst?.theme).toBe("Ramazan Bayramı");
  expect(ramazanWeek.find((note) => note.date === "2026-03-19")?.id.startsWith("special:")).toBe(false);
  expect(ramazanWeek.filter((note) => note.date > "2026-03-20")).toEqual([]);

  // 2027-05-16 Pazar Kurban Bayramı (1. Gün) yeni hafta başında da (2027-05-17 Pzt) taşınır.
  const kurbanCarry = pofiNotebook.notesForWeek("2027-05-17", "audit-user");
  expect(kurbanCarry.map((note) => note.date)).toEqual(["2027-05-16", "2027-05-17"]);
  expect(kurbanCarry[0].id).toMatch(/^special:kurban-feast:v[1-4]$/);
  expect(kurbanCarry[0].theme).toBe("Kurban Bayramı");

  // Sabit SPECIAL_DAYS girdisi dinamik çözücüye göre önceliklidir.
  const overrideAttempt = createPofiNotebook(
    pofiNoteCatalogue,
    SPECIAL_DAYS,
    () => ({ note: "ramazan-feast" }),
    DYNAMIC_SPECIAL_DAYS,
  );
  const may19 = overrideAttempt.noteForDate("2026-05-19", "audit-user");
  expect(may19.id).toMatch(/^special:youth-day:v[1-4]$/);

  expect(() =>
    createPofiNotebook(
      pofiNoteCatalogue,
      SPECIAL_DAYS,
      resolveHolidaySpecialDay,
      [{ note: "missing-dynamic-note" }],
    ),
  ).toThrow();

  const catalogue = createNoteCatalogue({ themes: POFI_NOTE_THEMES, specials: POFI_SPECIAL_NOTES });
  const pool = catalogue.createPool();
  expect(pool.length).toBeGreaterThan(100);
  const id = pool[0]!;
  expect(catalogue.has(id)).toBe(true);
  expect(catalogue.has("missing:theme:a:b")).toBe(false);
  const first = catalogue.resolve(id);
  first.parts.push("mutated");
  expect(catalogue.resolve(id).parts).toHaveLength(3);
});
