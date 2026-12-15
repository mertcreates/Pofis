import { expect, test } from "bun:test";
import { clearPofiMoments, POFI_MOMENTS_KEY, readPofiMoments, writePofiMoments } from "./pofi-moments";
import { mergePofiMoments, type PofiMomentRecord } from "@/domain/rules/pofi-moments";

function memoryStorage() {
  const store = new Map<string, string>();
  return {
    store,
    getItem(key: string) { return store.get(key) ?? null; },
    setItem(key: string, value: string) { store.set(key, value); },
    removeItem(key: string) { store.delete(key); },
  };
}

test("yakalanan anlar hesap ve demo kapsamına göre ayrılır ve idempotent birleşir", () => {
  const storage = memoryStorage();
  const sample: PofiMomentRecord[] = [
    { id: "earliest-entry", date: "2026-10-20", detail: "08:05", occurrences: ["2026-10-20:08:05"], sortValue: 29100 },
  ];

  expect(writePofiMoments(sample, "live", "acc-1", storage)).toBe(true);
  expect(storage.store.has(`${POFI_MOMENTS_KEY}:acc-1`)).toBe(true);
  expect(readPofiMoments("live", "acc-2", storage)).toEqual([]);
  expect(readPofiMoments("demo", "acc-1", storage)).toEqual([]);

  const merged = mergePofiMoments(readPofiMoments("live", "acc-1", storage), [
    { id: "weekend-visit", date: "2026-10-24", detail: "10:15", occurrences: ["2026-10-24"] },
  ]);
  expect(writePofiMoments(merged, "live", "acc-1", storage)).toBe(true);
  expect(readPofiMoments("live", "acc-1", storage).map(m => m.id)).toEqual(["earliest-entry", "weekend-visit"]);

  storage.store.set(`${POFI_MOMENTS_KEY}:acc-2`, "{broken");
  expect(readPofiMoments("live", "acc-2", storage)).toEqual([]);

  writePofiMoments(sample, "demo", null, storage);
  expect(storage.store.has(`demo:${POFI_MOMENTS_KEY}`)).toBe(true);
  clearPofiMoments("demo", null, storage);
  expect(readPofiMoments("demo", null, storage)).toEqual([]);
});
