import { expect, test } from "bun:test";
import { api, ApiError, createLatestRequest } from "./api-client.js";
import { readDiagnosticDetails, toRequestFailure } from "./pdks-failure";

test("durum/kod matrisi semantik ve toparlanma sonucunu korur; 403/429 502'den ayrılır", () => {
  const cases = [
    ["AUTH_FAILED", 401, "credentials", "submit"],
    ["SESSION_EXPIRED", 401, "session-expired", "submit"],
    ["SESSION_EXPIRED", 500, "unexpected", "retry"],
    ["INVALID_INPUT", 400, "validation", "none"],
    ["NETWORK_ERROR", 0, "network", "retry"],
    ["CONNECTION_FAILED", 502, "unavailable", "retry"],
    ["SOURCE_CHANGED", 502, "source", "retry"],
    ["SOURCE_ERROR", 502, "upstream", "retry"],
    ["TOO_MANY_RESULTS", 502, "limit", "none"],
    ["UNKNOWN_CODE", 401, "unexpected", "retry"],
    ["INTERNAL_ERROR", 500, "unexpected", "retry"],
  ] as const;
  const issues: string[] = [];
  for (const [code, status, kind, recovery] of cases) {
    const failure = toRequestFailure({ code, status }, "report");
    if (failure.kind !== kind || failure.recovery !== recovery) {
      issues.push(`${code}/${status}: got kind=${failure.kind} recovery=${failure.recovery}`);
    }
  }
  expect(issues).toEqual([]);
  expect(toRequestFailure({ code: "SOURCE_ERROR", status: 502, details: { sourceStatus: 403 } }, "report").kind).toBe("permission");
  expect(toRequestFailure({ code: "SOURCE_ERROR", status: 502, details: { sourceStatus: 429, retryAfterMs: 30000 } }, "report"))
    .toMatchObject({ kind: "rate-limit", details: { retryAfterMs: 30000 } });
});

test("API tanısı izinli alanlarla sınırlıdır; bozuk 401 yanıtı ve beklenmeyen hata oturum bitişi sayılmaz", async () => {
  {
    let error;
    try {
      await api("/api/session?private=value", { method: "POST" }, async () => Response.json({
        code: "AUTH_FAILED", error: "fixture", details: {
          apiPath: "/spoofed", apiMethod: "DELETE", password: "secret", body: "secret",
          diagnostic: "safe fixture", nested: {}, sourceStatus: 200,
        },
      }, { status: 401 }));
    } catch (caught) { error = caught; }
    expect(toRequestFailure(error, "connect")).toEqual({
      kind: "credentials", operation: "connect", recovery: "submit", status: 401, code: "AUTH_FAILED",
      details: { apiPath: "/api/session", apiMethod: "POST", diagnostic: "safe fixture", sourceStatus: 200 },
    });
    expect(readDiagnosticDetails(["not an object"])).toEqual({});
    expect(readDiagnosticDetails({ diagnostic: "x".repeat(2000), sourceStatus: Infinity, type: {} })).toEqual({ diagnostic: "x".repeat(1000) });
  }

  {
    const response = new Response("<html>proxy login</html>", { status: 401 });
    try {
      await api("/api/report", {}, async () => response);
      throw new Error("Expected API failure");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect(toRequestFailure(error, "report")).toMatchObject({ kind: "unexpected", code: "INVALID_RESPONSE", status: 401 });
    }
    expect(JSON.stringify(toRequestFailure(new Error("private runtime message"), "report"))).not.toContain("private runtime message");
  }
});

test("geçersiz JSON şekilleri ve eksik hata sözleşmesi HTTP durumundan tahmin edilmez", async () => {
  for (const value of [null, [], "html", true]) {
    await expect(api("/api/session", {}, async () => Response.json(value))).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  }
  for (const body of [{}, { error: "fixture" }, { code: "AUTH_FAILED" }, { error: "fixture", code: "invalid code" }]) {
    await expect(api("/api/session", {}, async () => Response.json(body, { status: 401 }))).rejects.toMatchObject({ code: "INVALID_RESPONSE", status: 401 });
  }
});

test("ağ hatası, kesilen gövde aktarımı, bozuk JSON ve özel iptal nedeni doğru sınıflandırılır", async () => {
  await expect(api("/api/session", {}, async () => { throw new TypeError("private browser message"); })).rejects.toMatchObject({ code: "NETWORK_ERROR", status: 0 });
  const abort = new DOMException("fixture", "AbortError");
  await expect(api("/api/session", {}, async () => { throw abort; })).rejects.toBe(abort);

  const stream = new ReadableStream({ start(controller) { controller.error(new TypeError("private stream failure")); } });
  await expect(api("/api/report", {}, async () => new Response(stream))).rejects.toMatchObject({
    code: "NETWORK_ERROR", status: 0, details: { apiPath: "/api/report", apiMethod: "GET" },
  });
  await expect(api("/api/report", {}, async () => new Response("invalid JSON"))).rejects.toMatchObject({ code: "INVALID_RESPONSE", status: 200 });

  const controller = new AbortController();
  const reason = new Error("fixture cancellation");
  controller.abort(reason);
  await expect(api("/api/report", { signal: controller.signal }, async () => { throw reason; })).rejects.toBe(reason);
});

test("geciken eski başarısızlık ve iptalden sonra gelen başarılı rapor mevcut isteği veya kişiyi etkilemez", async () => {
  {
    const requests = createLatestRequest();
    let rejectOld!: (error: Error) => void;
    const old = requests.run("/api/report", {}, async () => new Promise<Response>((_, reject) => { rejectOld = reject; }));
    const current = requests.run("/api/report", {}, async () => Response.json({ person: "current" }));
    rejectOld(new ApiError("old session", 401, "SESSION_EXPIRED", {}));
    expect(await old).toBeNull();
    expect(await current).toEqual({ person: "current" });
  }

  {
    const requests = createLatestRequest();
    let resolveOld!: (response: Response) => void;
    let requestSignal!: AbortSignal;
    const pending = requests.run("/api/report", {}, async (_path, options) => {
      requestSignal = options!.signal!;
      return new Promise<Response>(resolve => { resolveOld = resolve; });
    });

    requests.cancel();
    expect(requestSignal.aborted).toBe(true);
    resolveOld(Response.json({ person: { id: "self", name: "Eski kişi" } }));

    expect(await pending).toBeNull();
  }
});
