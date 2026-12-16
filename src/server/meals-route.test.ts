import { expect, spyOn, test } from "bun:test";
import { NextRequest } from "next/server";
import { GET } from "../app/api/meals/route";
import mealSamples from "../lib/meals/history-sample.json";
import { getMealPofiCommentary } from "../lib/meals/commentary";
import { presentMeal } from "../lib/meals/presentation";
import { createNoteCatalogue } from "../lib/pofi-notes/catalogue";
import { POFI_NOTE_THEMES } from "../lib/pofi-notes/themes/index.js";
import { POFI_SPECIAL_NOTES } from "../lib/pofi-notes/specials.js";
import * as meals from "./meals";
import { PdksError } from "./pdks.js";

test("meal route uses session identity and returns only chosen text with the source menu", async () => {
  const symbol = Symbol.for("pofis.session-manager:account-key-v3");
  const globals = globalThis as typeof globalThis & Record<symbol, unknown>;
  const previous = globals[symbol];
  const menu = mealSamples.find((m) => m.date.startsWith("2026-10-20"))!;
  const dates = await import("../lib/meals/dates");
  const istanbulSpy = spyOn(dates, "getIstanbulDate").mockReturnValue("2026-10-20");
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
    const issues: string[] = [];
    for (let n = 0; n < 20; n++) {
      const accountKey = n.toString(16).padStart(64, "0");
      const response = await GET(request(accountKey));
      if (response.status !== 200) issues.push(`key ${n}: status=${response.status}`);
      if (response.headers.get("cache-control") !== "no-store") issues.push(`key ${n}: cache-control=${response.headers.get("cache-control")}`);
      const body = await response.json();
      const expectedCommentary = getMealPofiCommentary(presentMeal(menu), { date: "2026-10-20", accountKey })!.text;
      if (JSON.stringify(body) !== JSON.stringify({ menu, commentary: expectedCommentary })) {
        issues.push(`key ${n}: body mismatch`);
      }
      if (JSON.stringify(body).includes(accountKey)) issues.push(`key ${n}: leaked accountKey`);
      if (body.scenarios !== undefined) issues.push(`key ${n}: unexpected scenarios`);
      selected.add(body.commentary);
    }
    expect(issues).toEqual([]);
    expect(selected.size).toBeGreaterThan(5);
    expect(menu).not.toHaveProperty("commentary");
    expect(source.mock.calls.every((args) => args.length === 2 && args[0] === "2026-10-20" && args[1] === "istanbul")).toBe(true);

    source.mockResolvedValueOnce(null);
    expect(await (await GET(request("a".repeat(64)))).json()).toEqual({ menu: null, commentary: null });

    // ?date belirtilmediğinde İstanbul'un bugünkü tarihi ve varsayılan istanbul şehri kullanılır.
    source.mockClear();
    const defaultRes = await GET(new NextRequest(
      "http://localhost/api/meals",
      { headers: { Cookie: `fixture-account=${"a".repeat(64)}` } },
    ));
    expect(defaultRes.status).toBe(200);
    expect(source.mock.calls).toEqual([["2026-10-20", "istanbul"]]);

    // ?city parametresi büyük/küçük harf duyarsız kabul edilir; geçersiz şehir 400 döner.
    source.mockClear();
    const cityRes = await GET(new NextRequest(
      "http://localhost/api/meals?date=2026-10-20&city=IZMIR",
      { headers: { Cookie: `fixture-account=${"a".repeat(64)}` } },
    ));
    expect(cityRes.status).toBe(200);
    expect(source.mock.calls).toEqual([["2026-10-20", "izmir"]]);

    source.mockClear();
    const badCityRes = await GET(new NextRequest(
      "http://localhost/api/meals?date=2026-10-20&city=bursa",
      { headers: { Cookie: `fixture-account=${"a".repeat(64)}` } },
    ));
    expect(badCityRes.status).toBe(400);
    expect(await badCityRes.json()).toMatchObject({ code: "INVALID_INPUT" });
    expect(source).not.toHaveBeenCalled();

    // Geçersiz date ve kaldırılan ?week parametresi kaynağa gitmeden 400 döner.
    source.mockClear();
    const badDateRes = await GET(request("a".repeat(64), "invalid"));
    expect(badDateRes.status).toBe(400);
    expect(await badDateRes.json()).toMatchObject({ code: "INVALID_INPUT" });
    const weekRes = await GET(new NextRequest(
      "http://localhost/api/meals?week=2026-10-19",
      { headers: { Cookie: `fixture-account=${"a".repeat(64)}` } },
    ));
    expect(weekRes.status).toBe(400);
    expect(await weekRes.json()).toMatchObject({ code: "INVALID_INPUT" });
    expect(source).not.toHaveBeenCalled();

    // Kaynaktan gelen farklı gün hatası 400 INVALID_INPUT döner.
    source.mockRejectedValueOnce(new meals.MealInputError("only today"));
    const nonTodayRes = await GET(request("a".repeat(64), "2026-10-19"));
    expect(nonTodayRes.status).toBe(400);
    expect(await nonTodayRes.json()).toMatchObject({ code: "INVALID_INPUT" });
  } finally {
    source.mockRestore();
    istanbulSpy.mockRestore();
    globals[symbol] = previous;
  }
});

test("meal response rechecks a revoked session after source success and failure", async () => {
  const symbol = Symbol.for("pofis.session-manager:account-key-v3");
  const globals = globalThis as typeof globalThis & Record<symbol, unknown>;
  for (const outcome of ["success", "failure"] as const) {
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
  }
});

test("createNoteCatalogue tembel çözünürlükle yeni kopya döner ve getMealPofiCommentary tüm örneklerde kararlıdır", () => {
  const catalogue = createNoteCatalogue({ themes: POFI_NOTE_THEMES, specials: POFI_SPECIAL_NOTES });
  const pool = catalogue.createPool();
  expect(pool.length).toBeGreaterThan(100);
  const id = pool[0]!;
  expect(catalogue.has(id)).toBe(true);
  expect(catalogue.has("missing:theme:a:b")).toBe(false);
  const first = catalogue.resolve(id);
  first.parts.push("mutated");
  expect(catalogue.resolve(id).parts).toHaveLength(3);

  const sampleIssues: string[] = [];
  for (const sample of mealSamples) {
    const commentary = getMealPofiCommentary(presentMeal(sample), {
      date: sample.date.slice(0, 10),
      accountKey: "a".repeat(64),
    });
    if (commentary !== null && typeof commentary.text !== "string") {
      sampleIssues.push(`${sample.date}: invalid commentary`);
    }
  }
  expect(sampleIssues).toEqual([]);
});
