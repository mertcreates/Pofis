import { expect, test } from "bun:test";
import { clearMealCity, readMealCity, subscribeMealCity, writeMealCity } from "./meal-city";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    },
    removeItem: (key: string) => {
      values.delete(key);
    },
  };
}

test("readMealCity, writeMealCity ve clearMealCity kapsamları yalıtır ve geçersiz değerleri istanbul sayar", () => {
  const storage = memoryStorage();

  expect(readMealCity("live", "acc-1", storage)).toBe("istanbul");
  expect(writeMealCity("ankara", "live", "acc-1", storage)).toBe(true);
  expect(readMealCity("live", "acc-1", storage)).toBe("ankara");
  expect(readMealCity("live", "acc-2", storage)).toBe("istanbul");
  expect(readMealCity("demo", undefined, storage)).toBe("istanbul");

  expect(writeMealCity("izmir", "demo", undefined, storage)).toBe(true);
  expect(readMealCity("demo", undefined, storage)).toBe("izmir");
  expect(clearMealCity("demo", undefined, storage)).toBe(true);
  expect(readMealCity("demo", undefined, storage)).toBe("istanbul");
  expect(readMealCity("live", "acc-1", storage)).toBe("ankara");

  storage.setItem("pofis.meal.city.v1:live:acc-3", JSON.stringify("bursa"));
  expect(readMealCity("live", "acc-3", storage)).toBe("istanbul");
  expect(writeMealCity("bursa" as never, "live", "acc-3", storage)).toBe(false);
});

test("subscribeMealCity pencere ve depolama olaylarında dinleyicileri bilgilendirir", () => {
  const listeners = new Map<string, Set<(event: unknown) => void>>();
  const previousWindow = globalThis.window;
  const storage = memoryStorage();
  globalThis.window = {
    addEventListener(type: string, fn: (event: unknown) => void) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(fn);
    },
    removeEventListener(type: string, fn: (event: unknown) => void) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(event: { type: string }) {
      for (const fn of listeners.get(event.type) ?? []) fn(event);
      return true;
    },
  } as unknown as Window & typeof globalThis;

  try {
    let notifications = 0;
    const unsubscribe = subscribeMealCity(() => {
      notifications++;
    });

    writeMealCity("trabzon", "live", "acc-1", storage);
    expect(notifications).toBe(1);

    globalThis.window.dispatchEvent(new Event("storage"));
    expect(notifications).toBe(2);

    unsubscribe();
    clearMealCity("live", "acc-1", storage);
    expect(notifications).toBe(2);
  } finally {
    globalThis.window = previousWindow;
  }
});
