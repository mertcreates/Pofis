import { expect, spyOn, test } from "bun:test";
import { NextRequest } from "next/server";
import { GET } from "../app/api/campaigns/route";
import { demoCampaigns } from "../demo/campaigns";
import * as campaigns from "./campaigns";
import { PdksError } from "./pdks.js";

test("campaigns rotası açık oturum ister ve no-store ile temizlenmiş listeyi döndürür", async () => {
  const symbol = Symbol.for("pofis.session-manager:account-key-v3");
  const globals = globalThis as typeof globalThis & Record<symbol, unknown>;
  const previous = globals[symbol];
  const sample = { fetchedAt: "2026-12-01T10:00:00.000Z", campaigns: demoCampaigns.slice(0, 2) };
  const source = spyOn(campaigns, "getCampaigns").mockResolvedValue(sample);

  globals[symbol] = {
    sessionFor: async (request: NextRequest) => {
      const accountKey = request.cookies.get("fixture-account")?.value;
      return accountKey ? { client: { self: { accountKey } } } : null;
    },
    disconnect: async () => {},
    assertActive: () => {},
  };

  try {
    const denied = await GET(new NextRequest("http://localhost/api/campaigns"));
    expect(denied.status).toBe(401);
    expect(source).not.toHaveBeenCalled();

    const validKey = "a".repeat(64);
    const ok = await GET(new NextRequest("http://localhost/api/campaigns", {
      headers: { Cookie: `fixture-account=${validKey}` },
    }));
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("no-store");
    expect(await ok.json()).toEqual(sample);

    source.mockRejectedValueOnce(new campaigns.CampaignSourceError("upstream failed"));
    const unavailable = await GET(new NextRequest("http://localhost/api/campaigns", {
      headers: { Cookie: `fixture-account=${validKey}` },
    }));
    expect(unavailable.status).toBe(502);
    expect(await unavailable.json()).toMatchObject({ code: "CAMPAIGN_SOURCE_UNAVAILABLE" });
  } finally {
    source.mockRestore();
    globals[symbol] = previous;
  }
});

test.each(["success", "failure"])("kampanya isteği sırasında iptal edilen oturum %s durumunda 401 önceliğini korur", async (outcome) => {
  const symbol = Symbol.for("pofis.session-manager:account-key-v3");
  const globals = globalThis as typeof globalThis & Record<symbol, unknown>;
  const previous = globals[symbol];
  const session = { client: { self: { accountKey: "a".repeat(64) } } };
  let active = true;
  const started = Promise.withResolvers<void>();
  const pending = Promise.withResolvers<Awaited<ReturnType<typeof campaigns.getCampaigns>>>();

  const source = spyOn(campaigns, "getCampaigns").mockImplementation(() => {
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
    const responsePromise = GET(new NextRequest("http://localhost/api/campaigns"));
    await started.promise;
    active = false;
    if (outcome === "success") pending.resolve({ fetchedAt: "2026-12-01T10:00:00.000Z", campaigns: [] });
    else pending.reject(new campaigns.CampaignSourceError("upstream failed"));

    const response = await responsePromise;
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "SESSION_EXPIRED" });
  } finally {
    source.mockRestore();
    globals[symbol] = previous;
  }
});
