import { expect, spyOn, test } from "bun:test";
import { NextRequest } from "next/server";
import { GET } from "../app/api/meals/route";
import { mealSamples } from "../lib/meals/history-sample";
import { getMealPofiCommentary } from "../lib/meals/commentary";
import { presentMeal } from "../lib/meals/presentation";
import * as meals from "./meals";
import { PdksError } from "./pdks.js";

test("meal route uses session identity and returns only chosen text with the source menu", async () => {
  const symbol = Symbol.for("pofis.session-manager:account-key-v3");
  const globals = globalThis as typeof globalThis & Record<symbol, unknown>;
  const previous = globals[symbol];
  const menu = mealSamples.find((m) => m.date.startsWith("2026-10-20"))!;
  const source = spyOn(meals, "getMealForDate").mockResolvedValue(menu);
  globals[symbol] = {
    sessionFor: async (request: NextRequest) => {
      const accountKey = request.cookies.get("fixture-account")?.value;
      return accountKey ? { client: { self: { accountKey: accountKey } } } : null;
    },
    disconnect: async () => {},
    assertActive: () => {},
  };
  const request = (key?: string, date = "2026-10-20") => new NextRequest(
    `http://localhost/api/meals?date=${date}&accountKey=untrusted`,
    key ? { headers: { Cookie: `fixture-account=${key}` } } : undefined,
  );
  try {
    const denied = await GET(request());
    expect(denied.status).toBe(401);
    expect(source).not.toHaveBeenCalled();
    const selected = new Set<string>();
    for (let n = 0; n < 20; n++) {
      const accountKey = n.toString(16).padStart(64, "0");
      const response = await GET(request(accountKey));
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      const body = await response.json();
      expect(body).toEqual({
        menu,
        commentary: getMealPofiCommentary(presentMeal(menu), { date: "2026-10-20", accountKey })!.text,
      });
      expect(JSON.stringify(body)).not.toContain(accountKey);
      expect(body.scenarios).toBeUndefined();
      selected.add(body.commentary);
    }
    expect(selected.size).toBeGreaterThan(5);
    expect(menu).not.toHaveProperty("commentary");
    expect(source.mock.calls.every((args) => args.length === 1 && args[0] === "2026-10-20")).toBe(true);

    source.mockResolvedValueOnce(null);
    expect(await (await GET(request("a".repeat(64)))).json()).toEqual({ menu: null, commentary: null });

    source.mockRejectedValueOnce(new meals.MealInputError("bad date"));
    expect((await GET(request("a".repeat(64), "invalid"))).status).toBe(400);
  } finally {
    source.mockRestore();
    globals[symbol] = previous;
  }
});

test.each(["success", "failure"])("meal response rechecks a revoked session after source %s", async (outcome) => {
  const symbol = Symbol.for("pofis.session-manager:account-key-v3");
  const globals = globalThis as typeof globalThis & Record<symbol, unknown>;
  const previous = globals[symbol];
  const session = { client: { self: { accountKey: "b".repeat(64) } } };
  let active = true;
  const started = Promise.withResolvers<void>();
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof meals.getMealForDate>>>();
  const source = spyOn(meals, "getMealForDate").mockImplementation(() => {
    started.resolve();
    return pending.promise;
  });
  globals[symbol] = {
    sessionFor: async () => session,
    disconnect: async () => {},
    assertActive: () => {
      if (!active) throw new PdksError("Fixture session expired", "SESSION_EXPIRED", 401);
    },
  };
  try {
    const responsePromise = GET(new NextRequest("http://localhost/api/meals?date=2026-10-20"));
    await started.promise;
    active = false;
    if (outcome === "success") pending.resolve(mealSamples.find((m) => m.date.startsWith("2026-10-20"))!);
    else pending.reject(new meals.MealSourceError("Fixture source failure"));
    const response = await responsePromise;
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ error: "Fixture session expired", code: "SESSION_EXPIRED" });
  } finally {
    source.mockRestore();
    globals[symbol] = previous;
  }
});

test("haftalık yemek rotası beş iş gününü paralel okur, kısmi hatayı ayırır ve oturum/aralık sınırını korur", async () => {
  const symbol = Symbol.for("pofis.session-manager:account-key-v3");
  const globals = globalThis as typeof globalThis & Record<symbol, unknown>;
  const previous = globals[symbol];
  const dates = await import("../lib/meals/dates");
  const istanbulSpy = spyOn(dates, "getIstanbulDate").mockReturnValue("2026-10-21");
  const source = spyOn(meals, "getMealForDate");
  let active = true;
  globals[symbol] = {
    sessionFor: async () => ({ client: { self: { accountKey: "c".repeat(64) } } }),
    disconnect: async () => {},
    assertActive: () => {
      if (!active) throw new PdksError("Fixture session expired", "SESSION_EXPIRED", 401);
    },
  };
  try {
    expect((await GET(new NextRequest("http://localhost/api/meals?week=bad-date"))).status).toBe(400);
    // Aralık dışı hafta (ör. çok eski bir pazartesi) 400 döner.
    expect((await GET(new NextRequest("http://localhost/api/meals?week=2025-01-06"))).status).toBe(400);

    // Kısmi kaynak hatası: Salı başarılı, Çarşamba hata -> 200 döner ve yalnızca Çarşamba unavailable=true olur.
    const tuesdayMenu = { date: "2026-10-20T00:00:00", city: "ISTANBUL", dishes: [{ name: "Izgara köfte", calorie: 420 }] };
    source.mockImplementation(async (day: string) => {
      if (day === "2026-10-21") throw new meals.MealSourceError("day failed");
      if (day === "2026-10-20") return tuesdayMenu;
      return null;
    });
    const partialResponse = await GET(new NextRequest("http://localhost/api/meals?week=2026-10-21"));
    expect(partialResponse.status).toBe(200);
    const partialBody = await partialResponse.json();
    expect(partialBody.week).toBe("2026-10-19");
    expect(partialBody.days).toHaveLength(5);
    expect(partialBody.days[1]).toEqual({ date: "2026-10-20", outOfRange: false, unavailable: false, menu: tuesdayMenu });
    expect(partialBody.days[2]).toEqual({ date: "2026-10-21", outOfRange: false, unavailable: true, menu: null });

    // Aralık içindeki tüm günler kaynak hatası verirse 502 döner.
    source.mockRejectedValue(new meals.MealSourceError("all failed"));
    expect((await GET(new NextRequest("http://localhost/api/meals?week=2026-10-19"))).status).toBe(502);

    // Oturum sorgu sırasında düşerse 401 önceliğini korur.
    source.mockImplementation(async () => {
      active = false;
      throw new meals.MealSourceError("after expiry");
    });
    expect((await GET(new NextRequest("http://localhost/api/meals?week=2026-10-19"))).status).toBe(401);
  } finally {
    source.mockRestore();
    istanbulSpy.mockRestore();
    globals[symbol] = previous;
  }
});
