import { ui } from "../ui-text.js";
import { addDays, isDateKey, weekStart, weekday } from "@/domain/rules/calendar";
import {
  RECENT_SPECIAL_CARRY_DAYS,
  isNotebookDate,
  pofiNotebookDates,
} from "@/domain/rules/notebook-calendar";
import type { NoteCatalogue } from "./catalogue";
import type { SpecialDayEntry } from "./special-days";
import type { DatedNote } from "./types";

const STRIDE_CANDIDATES = [1, 3, 5, 7, 9, 11, 13, 17, 19] as const;

function hash(value: string) {
  let result = 2166136261;
  for (const character of value)
    result = Math.imul(result ^ character.charCodeAt(0), 16777619);
  return result >>> 0;
}
function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

export function createPofiNotebook(
  catalogue: NoteCatalogue,
  specialDaySource: Readonly<Record<string, SpecialDayEntry>> = {},
  resolveDynamicSpecial?: (date: string) => SpecialDayEntry | null,
  dynamicSpecialEntries: readonly SpecialDayEntry[] = [],
) {
  const notes = catalogue.createPool();
  if ((notes.length > 0 && notes.length < 5) || new Set(notes).size !== notes.length)
    throw new Error(ui.internalErrors.notePoolTooSmall);
  for (const id of notes) {
    if (id.startsWith("special:"))
      throw new Error(ui.internalErrors.regularPoolContainsSpecialNote(id));
    if (catalogue.has ? !catalogue.has(id) : !catalogue.resolve(id))
      throw new Error(ui.internalErrors.unknownPofiNote(id));
  }

  const specialDays = new Map<
    string,
    { note: string; variants: string[]; sharedVariant?: string }
  >();
  for (const [date, special] of Object.entries(specialDaySource)) {
    if (date.length !== 5 || !isDateKey(`2000-${date}`))
      throw new Error(ui.internalErrors.invalidSpecialDay(date));
    const variants = catalogue.variants(special.note);
    if (special.sharedVariant && !variants.includes(special.sharedVariant))
      throw new Error(ui.internalErrors.unknownSharedVariant(date));
    specialDays.set(date, { ...special, variants });
  }
  for (const special of dynamicSpecialEntries) {
    const variants = catalogue.variants(special.note);
    if (special.sharedVariant && !variants.includes(special.sharedVariant))
      throw new Error(ui.internalErrors.unknownSharedVariant(special.note));
  }

  // A stride coprime to the pool size avoids repeats within a week.
  const strides = STRIDE_CANDIDATES.filter(
    (stride) => stride < notes.length && gcd(stride, notes.length) === 1,
  );
  const specialDates = [...specialDays.keys()];

  function resolveDynamicEntry(date: string) {
    if (!resolveDynamicSpecial) return null;
    const entry = resolveDynamicSpecial(date);
    if (!entry) return null;
    const variants = catalogue.variants(entry.note);
    if (entry.sharedVariant && !variants.includes(entry.sharedVariant))
      throw new Error(ui.internalErrors.unknownSharedVariant(date));
    return { ...entry, variants };
  }

  function specialEntryForDate(date: string) {
    const fixed = specialDays.get(date.slice(5));
    if (fixed) return { entry: fixed, seedKey: date.slice(5) };
    const dynamic = resolveDynamicEntry(date);
    return dynamic ? { entry: dynamic, seedKey: date } : null;
  }

  function noteForDate(date: string, userKey: string): DatedNote {
    if (!isDateKey(date))
      throw new RangeError(ui.internalErrors.invalidPofiNoteDate(date));
    if (typeof userKey !== "string" || !userKey.trim())
      throw new Error(ui.internalErrors.missingPofiUserKey);
    const resolvedSpecial = specialEntryForDate(date);
    const knownSpecials =
      resolvedSpecial && !specialDays.has(date.slice(5))
        ? [...specialDates, date]
        : specialDates;
    if (!isNotebookDate(date, knownSpecials))
      throw new RangeError(
        ui.internalErrors.pofiNotesAreForWeekdaysAndSpecialDates(date),
      );
    let id: string;
    if (resolvedSpecial) {
      const { entry: special, seedKey } = resolvedSpecial;
      const variant =
        special.sharedVariant ??
        special.variants[
          hash(`pofi-notes:v1:${userKey}:${seedKey}`) %
            special.variants.length
        ];
      id = `special:${special.note}:${variant}`;
    } else {
      if (!notes.length) throw new Error(ui.internalErrors.noRegularPofiNotes);
      const seed = hash(`pofi-notes:v1:${userKey}:${weekStart(date)}`);
      const stride = strides[(seed >>> 16) % strides.length];
      id = notes[(seed + weekday(date) * stride) % notes.length];
    }
    return { date, ...catalogue.resolve(id) };
  }

  return {
    noteForDate,
    notesForWeek(today: string, userKey: string): DatedNote[] {
      if (!isDateKey(today))
        throw new RangeError(ui.internalErrors.invalidPofiNoteDate(today));
      if (typeof userKey !== "string" || !userKey.trim())
        throw new Error(ui.internalErrors.missingPofiUserKey);
      const effectiveSpecialDates = [...specialDates];
      if (resolveDynamicSpecial) {
        const carryStart = addDays(today, -RECENT_SPECIAL_CARRY_DAYS);
        const scanEnd = addDays(weekStart(today), 6);
        for (let d = carryStart; d <= scanEnd; d = addDays(d, 1)) {
          if (!specialDays.has(d.slice(5)) && resolveDynamicEntry(d)) {
            effectiveSpecialDates.push(d);
          }
        }
      }
      return pofiNotebookDates(today, effectiveSpecialDates)
        .filter((date) => notes.length > 0 || specialEntryForDate(date) !== null)
        .map((date) => noteForDate(date, userKey));
    },
  };
}
