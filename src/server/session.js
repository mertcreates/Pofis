import { REPORT_ACCESS, reportRangeIssue } from "../domain/rules/report-access";
import { isAccountKey } from "../domain/rules/account-identity";
import { homedir } from "node:os";
import { join } from "node:path";
import { createSessionManager } from "./session-manager.js";
import { createSessionStorage } from "./session-storage.js";
import { createAnnualLeaveSourceStore } from "./annual-leave/source-store";
import { PdksError } from "./pdks.js";
import { ui } from "../lib/ui-text.js";
export {
  SESSION_COOKIE,
  SESSION_SECONDS,
} from "./session-manager.js";

// A new identity contract must also replace cached clients and their login factory.
const key = Symbol.for("pofis.session-manager:account-key-v3");
function manager() {
  const sessionDir = process.env.POFIS_SESSION_DIR || join(homedir(), ".pofis", "sessions");
  return (globalThis[key] ||= createSessionManager({
    storage: createSessionStorage(sessionDir),
    annualLeaveSourceStore: createAnnualLeaveSourceStore(sessionDir),
  }));
}
export async function sessionFor(request) {
  const session = await manager().sessionFor(request);
  // Next dev can retain a manager created before the account-key contract changed.
  if (!isAccountKey(session?.client?.self?.accountKey)) return null;
  return session;
}
export async function requireSession(request) {
  const session = await sessionFor(request);
  if (!session)
    throw new PdksError(ui.apiErrors.sessionRequired, "SESSION_EXPIRED", 401);
  return session;
}
export const replaceSession = (request, body) =>
  manager().replaceSession(request, body);
export const disconnect = (request) => manager().disconnect(request);
export const assertSessionActive = (session) => manager().assertActive(session);
export const commitWhileSessionActive = (session, action) => manager().commitWhileActive(session, action);
export const heartbeat = (request) => manager().heartbeat(request);
export const getAnnualLeave = (session, options) => manager().getAnnualLeave(session, options);
export const connectAnnualLeave = (session, body, options) => manager().connectAnnualLeave(session, body, options);

export function validDates(from, to) {
  const issue = reportRangeIssue(from, to);
  if (issue)
    throw new PdksError(
      issue === "too-long"
        ? ui.apiErrors.dateRangeTooLong(REPORT_ACCESS.maxDays)
        : ui.apiErrors.invalidDateRange,
      "INVALID_INPUT",
      400,
    );
}
