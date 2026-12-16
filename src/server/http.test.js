import { expect, spyOn, test } from "bun:test";
import { NextRequest } from "next/server";
import { GET as healthGet } from "../app/api/health/route";
import { version } from "../../package.json";
import { failure, readBody, sessionCookieOptions } from "./http.js";
import { PdksError } from "./pdks.js";
import { validDates } from "./session.js";

test("JSON gövde sınırı ve tarih filtresi sınırları doğrulanır", async () => {
  {
    const request = (body, headers = {}) =>
      new NextRequest("http://localhost:3000/api/session", {
        method: "POST",
        body,
        headers: { "Content-Type": "application/json", ...headers },
      });
    expect(await readBody(request('{"username":"fixture"}'))).toEqual({
      username: "fixture",
    });
    await expect(readBody(request("[]"))).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await expect(readBody(request("{invalid"))).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await expect(readBody(request("x".repeat(32769)))).rejects.toMatchObject({
      status: 413,
    });
  }
  {
    expect(() => validDates("2026-02-30", "2026-03-01")).toThrow();
    expect(() => validDates("2026-10-16", "2026-10-12")).toThrow();
    expect(() => validDates("2026-01-01", "2026-04-03")).not.toThrow();
    expect(() => validDates("2026-01-01", "2026-04-04")).toThrow();
  }
});

test("oturum çerezi doğrudan HTTP/HTTPS ve TLS ingress X-Forwarded-Proto protokolünü izler", () => {
  for (const [protocol, secure] of [
    ["http", false],
    ["https", true],
  ]) {
    const request = new NextRequest(
      `${protocol}://pofis.example.internal/api/session`,
    );
    expect(sessionCookieOptions(request)).toEqual({
      secure,
      httpOnly: true,
      sameSite: "strict",
      path: "/",
    });
  }
  for (const [protocol, secure] of [
    ["https", true],
    ["https, http", true],
    ["http", false],
  ]) {
    const request = new NextRequest("http://pofis:3000/api/session", {
      headers: { "X-Forwarded-Proto": protocol },
    });
    expect(sessionCookieOptions(request)).toMatchObject({
      secure,
      httpOnly: true,
      sameSite: "strict",
    });
  }
  const directHttps = new NextRequest(
    "https://pofis.example.internal/api/session",
    { headers: { "X-Forwarded-Proto": "http" } },
  );
  expect(sessionCookieOptions(directHttps).secure).toBe(true);
});

test("API hata yanıtı izinli tanıyı korur, yeniden yüklenen PdksError kimliğini taşır ve ham hatayı gizler", async () => {
  {
    const request = new NextRequest("http://localhost:3000/api/session?private=value", { method: "POST" });
    const response = await failure(new PdksError("Giriş bilgilerini kontrol et.", "AUTH_FAILED", 401, {
      username: "secret-user", password: "secret-password", body: "secret-body",
      apiPath: "/spoofed", apiMethod: "DELETE", diagnostic: "safe diagnostic",
    }), request);
    const body = await response.json();
    expect(response.status).toBe(401);
    expect(body).toMatchObject({ code: "AUTH_FAILED", details: {
      apiPath: "/api/session", apiMethod: "POST", diagnostic: "safe diagnostic", type: "PdksError",
    } });
    expect(JSON.stringify(body)).not.toContain("secret");
    expect(JSON.stringify(body)).not.toContain("private");
    expect(response.cookies.getAll()).toHaveLength(0);
  }
  {
    const logger = spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await failure(new Error("secret fixture"), new NextRequest("http://localhost:3000/api/report"));
      expect(response.status).toBe(500);
      const body = await response.json();
      expect(body).toMatchObject({ code: "INTERNAL_ERROR" });
      expect(JSON.stringify(body)).not.toContain("secret fixture");
      expect(JSON.stringify(logger.mock.calls)).not.toContain("secret fixture");
    } finally { logger.mockRestore(); }
  }
  {
    const { PdksError: ReloadedPdksError } = await import("./pdks.js?reload-regression");
    expect(ReloadedPdksError).not.toBe(PdksError);
    for (const [code, status] of [
      ["CONNECTION_FAILED", 502],
      ["INVALID_INPUT", 400],
      ["AUTH_FAILED", 401],
    ]) {
      const error = new ReloadedPdksError("safe fixture", code, status, { method: "GET", path: "/PizzyKurumWeb/Giris.aspx" });
      const response = await failure(error, new NextRequest("http://localhost:3000/api/session", { method: "POST" }));
      expect(response.status).toBe(status);
      expect(await response.json()).toMatchObject({ code, details: { type: "PdksError", method: "GET", path: "/PizzyKurumWeb/Giris.aspx" } });
    }
  }
  {
    const logger = spyOn(console, "error").mockImplementation(() => {});
    try {
      const error = Object.assign(new Error("private fixture"), { code: "CONNECTION_FAILED", status: 502, details: { diagnostic: "private fixture" } });
      const response = await failure(error, new NextRequest("http://localhost:3000/api/session", { method: "POST" }));
      expect(response.status).toBe(500);
      expect(await response.json()).toMatchObject({ code: "INTERNAL_ERROR", details: { type: "UnexpectedError" } });
    } finally { logger.mockRestore(); }
  }
});

test("sağlık yanıtı masaüstü kimliğini yalnız ilgili süreçte taşır", async () => {
  const original = process.env.POFIS_DESKTOP_TOKEN;
  try {
    delete process.env.POFIS_DESKTOP_TOKEN;
    expect(healthGet().headers.has("X-Pofis-Desktop")).toBe(false);
    process.env.POFIS_DESKTOP_TOKEN = "isolated-fixture-token";
    const response = healthGet();
    expect(response.headers.get("X-Pofis-Desktop")).toBe("isolated-fixture-token");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual({ status: "ok", version, dataSource: "pdks" });
  } finally {
    if (original === undefined) delete process.env.POFIS_DESKTOP_TOKEN;
    else process.env.POFIS_DESKTOP_TOKEN = original;
  }
});
