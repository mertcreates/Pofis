import { expect, test } from "bun:test";
import {
  analyticsUserIdForAccount,
  notificationSession,
  validPlanHash,
  workPlanSessionId,
} from "./identities";

test("account identity is stable across sessions and independent of session tokens and display names", () => {
  const account = "a".repeat(64);
  const first = analyticsUserIdForAccount(account);
  expect(first).toBe("pofis_ga_v1_855bd4006c45cfaf82050ac46e59315b30fd592409969b7ba4a7f158796dccbe");
  expect(analyticsUserIdForAccount(account)).toBe(first);
  expect(analyticsUserIdForAccount("b".repeat(64))).not.toBe(first);
  expect(first).not.toContain(account);
});

test("invalid account key is an invariant failure", () => {
  for (const value of ["", " ", null, undefined]) {
    expect(() => analyticsUserIdForAccount(value as string)).toThrow("Analitik hesap anahtarı bulunamadı.");
  }
});

test("bildirim kimliği hesapta sabittir; hesaplar ayrılır ve yalnız sabit TTL dışarı çıkar", () => {
  const session = (key: string, expiresAt: number) => ({ expiresAt, client: { self: { accountKey: key } } });
  const first = notificationSession(session("private-account-one", 1000));
  const renewed = notificationSession(session("private-account-one", 2000));
  const other = notificationSession(session("private-account-two", 1000));
  expect(first.accountId).toMatch(/^[a-f0-9]{64}$/);
  expect(renewed.accountId).toBe(first.accountId);
  expect(other.accountId).not.toBe(first.accountId);
  expect(renewed.expiresAt).toBe(2000);
  expect(Object.keys(first).sort()).toEqual(["accountId", "expiresAt"]);
  expect(JSON.stringify(first)).not.toContain("private-account-one");
});

test("plan hash biçimi ve oturum bağlayıcısı oturum kimliğini sızdırmaz", () => {
  const token = "a".repeat(64);
  expect(validPlanHash(token)).toBe(true);
  expect(validPlanHash("short")).toBe(false);
  const bound = workPlanSessionId({ id: token });
  expect(validPlanHash(bound)).toBe(true);
  expect(bound).not.toBe(token);
  const fixed = workPlanSessionId({ id: "c".repeat(64) });
  expect(fixed).toBe("a1a2fb3a364e175a90a6403219ac8651dfed5bcdb025d6aa445d6a158c4418ce");
  expect(fixed).not.toBe("c".repeat(64));
  expect(workPlanSessionId({ id: "d".repeat(64) })).not.toBe(fixed);
  expect(() => workPlanSessionId({ id: "bad" })).toThrow();
});
