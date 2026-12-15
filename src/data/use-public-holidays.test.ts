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
  PUBLIC_HOLIDAYS_FAILURE_COOLDOWN_MS,
  PUBLIC_HOLIDAYS_REFRESH_COOLDOWN_MS,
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
  years: [2026, 2027, 2028, 2029],
  holidays: [
    ...BUNDLED_PUBLIC_HOLIDAY_CATALOG.holidays,
    { date: "2027-03-12", name: "Ramazan Bayramı İdari İzni", kind: "full" as const },
    { date: "2029-01-01", name: "Yılbaşı", kind: "full" as const },
  ],
};

test("hydratePublicHolidaysFromStorage hem eski düz kaydı hem yeni checkedAt zarfını doğrular", () => {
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

    // Eski sürümden kalan düz katalog biçimi desteklenir.
    storage.setItem(PUBLIC_HOLIDAYS_STORAGE_KEY, JSON.stringify(remoteCatalog));
    expect(hydratePublicHolidaysFromStorage(storage)).toBe(true);
    expect(getPublicHolidayCatalog().revision).toBe(2);
    expect(publicHolidayForDate("2027-03-12")?.name).toBe("Ramazan Bayramı İdari İzni");
    expect(isPublicHolidayYearCovered(2029)).toBe(true);

    // Yeni zarf biçimi de okunur.
    resetPublicHolidayCatalog();
    storage.setItem(
      PUBLIC_HOLIDAYS_STORAGE_KEY,
      JSON.stringify({ catalog: remoteCatalog, checkedAt: 1_700_000_000_000 }),
    );
    expect(hydratePublicHolidaysFromStorage(storage, () => 1_700_000_060_000)).toBe(true);
    expect(getPublicHolidayCatalog().revision).toBe(2);
  } finally {
    resetPublicHolidaysClientState();
    resetPublicHolidayCatalog();
  }
});

test("refreshPublicHolidays kalıcı 24 saat bekleme, hata soğuması, yeniden açılış koruması ve saat sapması korumasını uygular", async () => {
  try {
    expect(PUBLIC_HOLIDAYS_REFRESH_COOLDOWN_MS).toBe(24 * 60 * 60 * 1000);
    expect(PUBLIC_HOLIDAYS_FAILURE_COOLDOWN_MS).toBe(15 * 60 * 1000);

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
    expect(JSON.parse(storage.dump().get(PUBLIC_HOLIDAYS_STORAGE_KEY)!)).toEqual({
      catalog: parsePublicHolidayCatalog(remoteCatalog),
      checkedAt: 1_700_000_000_000,
    });

    // Uygulama yeniden açılsa bile (bellek sıfırlansa dahi) 24 saat içinde yeniden istek atılmaz.
    resetPublicHolidaysClientState();
    now += 12 * 60 * 60 * 1000;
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

    // 24 saat dolunca ağ hatasında mevcut kayıt korunur ve 15 dakikalık hata soğuması uygulanır.
    now += 12 * 60 * 60 * 1000;
    expect(
      await refreshPublicHolidays({
        storage,
        now: () => now,
        fetchImpl: () => {
          calls++;
          return Promise.reject(new Error("offline"));
        },
      }),
    ).toBe(false);
    expect(calls).toBe(2);
    expect(getPublicHolidayCatalog().revision).toBe(2);
    expect(JSON.parse(storage.dump().get(PUBLIC_HOLIDAYS_STORAGE_KEY)!).checkedAt).toBe(1_700_000_000_000);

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
    expect(calls).toBe(2);

    // 15 dakikalık hata soğuması dolduktan sonra veya force:true ile istek atılabilir.
    now += 10 * 60 * 1000;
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
    expect(calls).toBe(3);

    // İleri tarihli bozuk checkedAt değerine güvenilmez; saat geri alınsa bile kilitlenmez.
    resetPublicHolidaysClientState();
    storage.setItem(
      PUBLIC_HOLIDAYS_STORAGE_KEY,
      JSON.stringify({ catalog: remoteCatalog, checkedAt: now + 60_000 }),
    );
    await refreshPublicHolidays({
      storage,
      now: () => now,
      fetchImpl: () => {
        calls++;
        return Promise.resolve(Response.json({ catalog: remoteCatalog }));
      },
    });
    expect(calls).toBe(4);
  } finally {
    resetPublicHolidaysClientState();
    resetPublicHolidayCatalog();
  }
});
