import { expect, test } from "bun:test";
import { api } from "./api-client.js";
import { readSessionResponse } from "./session-response.js";

test("oturum yanıtı geçerli durumları doğrular ve geçersiz başarılı yanıtları reddeder", async () => {
  for (const [method, connected] of [["GET", false], ["GET", true], ["POST", true], ["DELETE", false]] as const) {
    const value = await api("/api/session", { method }, async () => Response.json({ connected }));
    expect(readSessionResponse(value, "/api/session", method)).toBe(connected);
  }
});

test("oturum işleminde yanlış başarılı yanıtlar INVALID_RESPONSE ile reddedilir", () => {
  const issues: string[] = [];
  for (const [method, value] of [
    ["GET", {}], ["GET", { connected: "false" }], ["GET", []],
    ["POST", { connected: false }], ["DELETE", { connected: true }], ["DELETE", {}],
  ] as const) {
    try {
      readSessionResponse(value, "/api/session", method);
      issues.push(`${method} ${JSON.stringify(value)}: beklenmedik başarı`);
    } catch (error) {
      const candidate = error as { code?: string; details?: { apiPath?: string; apiMethod?: string } };
      if (candidate.code !== "INVALID_RESPONSE" || candidate.details?.apiPath !== "/api/session" || candidate.details?.apiMethod !== method) {
        issues.push(`${method} ${JSON.stringify(value)}: hatalı detay ${JSON.stringify(candidate)}`);
      }
    }
  }
  expect(issues).toEqual([]);
});
