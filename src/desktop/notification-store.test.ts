import { test, expect } from "bun:test";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createNotificationStore, emptyNotificationAccount } from "./notification-store";

test("sıralı atomik yazılar, hesap ayrımı ve bekleyen gönderimin belirsizliği korunur", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pofis-notifications-"));
  try {
    const store = createNotificationStore(directory);
    const account = "a".repeat(64);
    const value = emptyNotificationAccount();
    expect(await store.load(account)).toEqual(value);
    const first = store.save(account, value);
    value.preferences.reached.native = true;
    value.deliveries["2026-10-21:reached:native"] = { state: "pending", attempts: 1, retryAt: 0 };
    await Promise.all([first, store.save(account, value)]);
    const restored = await store.load(account);
    expect(restored.preferences.reached.native).toBe(true);
    expect(restored.deliveries["2026-10-21:reached:native"].state).toBe("unknown");
    expect((await store.load("b".repeat(64))).preferences.reached.native).toBe(false);
    expect(() => store.save("../outside", value)).toThrow();
    const invalid = "{ broken";
    await writeFile(join(directory, `${account}.json`), invalid);
    await expect(store.load(account)).rejects.toThrow("korunuyor");
    expect(await readFile(join(directory, `${account}.json`), "utf8")).toBe(invalid);

    // Eski v1 dosyada catchUpReached olmasa da okunur ve :catch-up-reached: gönderim kaydı korunur.
    const legacyAccount = "c".repeat(64);
    await writeFile(join(directory, `${legacyAccount}.json`), JSON.stringify({
      version: 1,
      preferences: {
        leadMinutes: 10,
        approaching: { native: true, telegram: false },
        reached: { native: true, telegram: false },
      },
      deliveries: {
        "2026-10-21:catch-up-reached:native": { state: "accepted", attempts: 1, retryAt: 0 },
        "2026-10-23:weekly-reached:native": { state: "accepted", attempts: 1, retryAt: 0 },
        "2026-10-23:daily-meal:telegram": { state: "accepted", attempts: 1, retryAt: 0 },
        "2026-10-23:morning-briefing:native": { state: "accepted", attempts: 1, retryAt: 0 },
      },
    }));
    const legacyLoaded = await store.load(legacyAccount);
    expect(legacyLoaded.preferences.catchUpReached).toEqual({ native: false, telegram: false });
    expect(legacyLoaded.preferences.weeklyReached).toEqual({ native: false, telegram: false });
    expect(legacyLoaded.preferences.dailyMeal).toEqual({ native: false, telegram: false });
    expect(legacyLoaded.preferences.morningBriefing).toEqual({ native: false, telegram: false });
    expect(legacyLoaded.preferences.mealTime).toBe("11:30");
    expect(legacyLoaded.preferences.mealCity).toBe("istanbul");
    expect(legacyLoaded.preferences.telegramCommands).toBe(false);

    await store.save(legacyAccount, {
      ...legacyLoaded,
      preferences: { ...legacyLoaded.preferences, mealCity: "izmir" },
    });
    expect((await store.load(legacyAccount)).preferences.mealCity).toBe("izmir");
    expect(legacyLoaded.deliveries["2026-10-21:catch-up-reached:native"].state).toBe("accepted");
    expect(legacyLoaded.deliveries["2026-10-23:weekly-reached:native"].state).toBe("accepted");
    expect(legacyLoaded.deliveries["2026-10-23:daily-meal:telegram"].state).toBe("accepted");
    expect(legacyLoaded.deliveries["2026-10-23:morning-briefing:native"].state).toBe("accepted");
  } finally { await rm(directory, { recursive: true, force: true }); }
});
