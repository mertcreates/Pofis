import { expect, test } from "bun:test";
import {
  MISSING_LEAVE_PROMPT_KEY,
  clearPromptedMissingDates,
  markPromptedMissingDates,
  readPromptedMissingDates,
} from "./missing-leave-prompt";

function memoryStorage(initial: Record<string, string> = {}) {
  const values = new Map<string, string>(Object.entries(initial));
  return {
    values,
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    removeItem(key: string) {
      values.delete(key);
    },
  };
}

test("eksik gün istemi aynı hafta içinde tarihleri sıralı, tekil ve kapsamlı saklar", () => {
  const storage = memoryStorage();
  expect(readPromptedMissingDates("2026-10-12", "live", storage)).toEqual([]);

  expect(markPromptedMissingDates("2026-10-12", ["2026-10-14", "2026-10-12", "2026-10-14"], "live", storage))
    .toEqual(["2026-10-12", "2026-10-14"]);
  expect(readPromptedMissingDates("2026-10-12", "live", storage)).toEqual(["2026-10-12", "2026-10-14"]);

  expect(markPromptedMissingDates("2026-10-12", ["2026-10-15"], "live", storage))
    .toEqual(["2026-10-12", "2026-10-14", "2026-10-15"]);
  expect(storage.values.has(MISSING_LEAVE_PROMPT_KEY)).toBe(true);
  expect(storage.values.has(`demo:${MISSING_LEAVE_PROMPT_KEY}`)).toBe(false);
});

test("önceki hafta kayıtlarını yoksayar, yeni haftada temizler ve demo ile canlıyı ayırır", () => {
  const storage = memoryStorage({
    [MISSING_LEAVE_PROMPT_KEY]: JSON.stringify({ week: "2026-10-05", dates: ["2026-10-05"] }),
  });

  expect(readPromptedMissingDates("2026-10-12", "live", storage)).toEqual([]);
  expect(markPromptedMissingDates("2026-10-12", ["2026-10-13", "2026-10-05", "gecersiz"], "live", storage))
    .toEqual(["2026-10-13"]);
  expect(JSON.parse(storage.getItem(MISSING_LEAVE_PROMPT_KEY)!)).toEqual({
    week: "2026-10-12",
    dates: ["2026-10-13"],
  });

  expect(readPromptedMissingDates("2026-10-12", "demo", storage)).toEqual([]);
  markPromptedMissingDates("2026-10-12", ["2026-10-12"], "demo", storage);
  expect(readPromptedMissingDates("2026-10-12", "demo", storage)).toEqual(["2026-10-12"]);
  expect(readPromptedMissingDates("2026-10-12", "live", storage)).toEqual(["2026-10-13"]);
});

test("bozuk kayıtları ve erişilemeyen depolamayı sessizce toparlar", () => {
  const corrupt = memoryStorage({
    [MISSING_LEAVE_PROMPT_KEY]: "{not-json",
    [`demo:${MISSING_LEAVE_PROMPT_KEY}`]: JSON.stringify({ week: "2026-10-12", dates: "bad" }),
  });
  expect(readPromptedMissingDates("2026-10-12", "live", corrupt)).toEqual([]);
  expect(readPromptedMissingDates("2026-10-12", "demo", corrupt)).toEqual([]);

  const broken = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
    removeItem() { throw new Error("blocked"); },
  };
  expect(readPromptedMissingDates("2026-10-12", "live", broken)).toEqual([]);
  expect(markPromptedMissingDates("2026-10-12", ["2026-10-12"], "live", broken)).toEqual(["2026-10-12"]);
  expect(() => clearPromptedMissingDates("demo", broken)).not.toThrow();

  const scoped = memoryStorage();
  markPromptedMissingDates("2026-10-12", ["2026-10-12"], "live", scoped);
  markPromptedMissingDates("2026-10-12", ["2026-10-14"], "demo", scoped);
  clearPromptedMissingDates("demo", scoped);
  expect(readPromptedMissingDates("2026-10-12", "demo", scoped)).toEqual([]);
  expect(readPromptedMissingDates("2026-10-12", "live", scoped)).toEqual(["2026-10-12"]);
});
