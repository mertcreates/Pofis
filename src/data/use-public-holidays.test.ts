import { expect, test } from "bun:test";
import {
  BUNDLED_PUBLIC_HOLIDAY_CATALOG,
  getPublicHolidayCatalog,
  isPublicHolidayYearCovered,
  parsePublicHolidayCatalog,
  publicHolidayForDate,
  resetPublicHolidayCatalog,
} from "@/domain/rules/public-holidays";
import {
  PUBLIC_HOLIDAYS_STORAGE_KEY,
  hydratePublicHolidaysFromStorage,
  refreshPublicHolidays,
  resetPublicHolidaysClientState,
} from "./use-public-holidays";

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    dump() {
      return map;
    },
  };
}

const remoteCatalog = {
  ...BUNDLED_PUBLIC_HOLIDAY_CATALOG,
  revision: 2,
  updatedAt: "2027-02-20",
  years: [2026, 2027, 2028],
  holidays: [
    ...BUNDLED_PUBLIC_HOLIDAY_CATALOG.holidays,
    { date: "2027-03-12", name: "Ramazan Bayramı İdari İzni", kind: "full" as const },
    { date: "2028-01-01", name: "Yılbaşı", kind: "full" as const },
  ],
};

test("hydratePublicHolidaysFromStorage yalnızca geçerli ve güncel kataloğu uygular", () => {
  try {
    const storage = makeMemoryStorage();
    expect(hydratePublicHolidaysFromStorage(storage)).toBe(false);

    storage.setItem(PUBLIC_HOLIDAYS_STORAGE_KEY, "{bozuk-json");
    expect(hydratePublicHolidaysFromStorage(storage)).toBe(false);

    storage.setItem(
      PUBLIC_HOLIDAYS_STORAGE_KEY,
      JSON.stringify({ ...BUNDLED_PUBLIC_HOLIDAY_CATALOG, updatedAt: "2026-12-01" }),
    );
    expect(hydratePublicHolidaysFromStorage(storage)).toBe(false);

    storage.setItem(PUBLIC_HOLIDAYS_STORAGE_KEY, JSON.stringify(remoteCatalog));
    expect(hydratePublicHolidaysFromStorage(storage)).toBe(true);
    expect(getPublicHolidayCatalog().revision).toBe(2);
    expect(publicHolidayForDate("2027-03-12")?.name).toBe("Ramazan Bayramı İdari İzni");
    expect(isPublicHolidayYearCovered(2028)).toBe(true);
  } finally {
    resetPublicHolidaysClientState();
    resetPublicHolidayCatalog();
  }
});

test("refreshPublicHolidays güncel kataloğu uygulayıp saklar, bekleme süresini korur ve ağ hatasında sessiz kalır", async () => {
  try {
    const storage = makeMemoryStorage();
    let now = 1_700_000_000_000;
    let calls = 0;
    let release!: (response: Response) => void;

    const first = refreshPublicHolidays({
      storage,
      now: () => now,
      fetchImpl: () => {
        calls++;
        return new Promise<Response>((resolve) => {
          release = resolve;
        });
      },
    });
    const concurrent = refreshPublicHolidays({
      storage,
      now: () => now,
      fetchImpl: () => {
        calls++;
        return Promise.resolve(Response.json({ catalog: remoteCatalog }));
      },
    });
    expect(calls).toBe(1);
    release(Response.json({ catalog: remoteCatalog }));
    expect(await Promise.all([first, concurrent])).toEqual([true, true]);
    expect(getPublicHolidayCatalog().revision).toBe(2);
    expect(JSON.parse(storage.dump().get(PUBLIC_HOLIDAYS_STORAGE_KEY)!)).toEqual(
      parsePublicHolidayCatalog(remoteCatalog),
    );

    // Cooldown içinde gereksiz istek yapılmaz.
    now += 5 * 60 * 1000;
    expect(
      await refreshPublicHolidays({
        storage,
        now: () => now,
        fetchImpl: () => {
          calls++;
          return Promise.resolve(Response.json({ catalog: remoteCatalog }));
        },
      }),
    ).toBe(false);
    expect(calls).toBe(1);

    // Cooldown sonrası çevrimdışı hata mevcut kataloğu bozmaz ve reject etmez.
    now += 15 * 60 * 1000;
    expect(
      await refreshPublicHolidays({
        storage,
        now: () => now,
        fetchImpl: () => Promise.reject(new Error("offline")),
      }),
    ).toBe(false);
    expect(getPublicHolidayCatalog().revision).toBe(2);
  } finally {
    resetPublicHolidaysClientState();
    resetPublicHolidayCatalog();
  }
});
