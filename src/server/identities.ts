import { createHash } from "node:crypto";
import { ui } from "../lib/ui-text.js";

function sha256Scoped(scope: string, value: string): string {
  return createHash("sha256")
    .update(JSON.stringify([scope, value]))
    .digest("hex");
}

export function notificationSession(session: {
  expiresAt: number;
  client: { self: { accountKey: string } };
}) {
  return {
    accountId: sha256Scoped("pofis:notifications:v1", session.client.self.accountKey),
    expiresAt: session.expiresAt,
  };
}

export function analyticsUserIdForAccount(accountKey: string): string {
  if (typeof accountKey !== "string" || !accountKey.trim()) {
    throw new Error(ui.internalErrors.missingAnalyticsAccountKey);
  }
  return `pofis_ga_v1_${sha256Scoped("pofis:analytics-user:v1", accountKey)}`;
}

export function validPlanHash(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

export function workPlanSessionId(session: { id?: unknown } | null | undefined): string {
  if (!validPlanHash(session?.id)) throw new Error(ui.apiErrors.requestFailed);
  return sha256Scoped("pofis:work-plan-session:v1", session.id);
}
