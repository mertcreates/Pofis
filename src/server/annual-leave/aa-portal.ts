import { Parser } from "htmlparser2";
import { parseInputValuesMap } from "../html-parse";
import { accountUsername, loginUsername } from "@/domain/rules/account-identity";
import {
  ANNUAL_LEAVE_SOURCES,
  type AnnualLeaveData,
  type AnnualLeaveOtherBalance,
  type AnnualLeaveRecord,
  type AnnualLeaveStatusKind,
  type AnnualLeaveSummary,
} from "@/domain/rules/annual-leave";
import { dateKey, isDateKey } from "@/domain/rules/calendar";
import { ui } from "@/lib/ui-text.js";
import {
  AnnualLeaveError,
  type AnnualLeaveFetchOptions,
  type AnnualLeaveProvider,
  type AnnualLeaveProviderDeps,
} from "./contract";
import {
  CachedAnnualLeaveProvider,
  combineAbortSignals,
  readSourceUrl,
  sourceChanged,
  type RawResponse,
} from "./shared";

const AA_POLICY = ANNUAL_LEAVE_SOURCES["aa-portal"];
const CSRF_PATH = "/api/auth/csrf";
const LOGIN_CALLBACK_PATH = "/api/auth/callback/credentials";
const LEAVES_PAGE_PATH = "/leaves";
const LEAVES_API_PATH = "/api/leaves";
const PROFILE_PAGE_PATH = "/profile";
const SESSION_COOKIE_RE = /^(?:__Secure-)?next-auth\.session-token(?:\.\d+)?$/;
const FLIGHT_PUSH_PREFIX = "self.__next_f.push(";

const AA_STATUS_MAP: Readonly<
  Record<string, { status: AnnualLeaveStatusKind; statusLabel: string }>
> = {
  APPROVED: { status: "approved", statusLabel: "Onaylandı" },
  PENDING: { status: "pending", statusLabel: "Onay bekliyor" },
  CANCEL_PENDING: { status: "cancel-pending", statusLabel: "İptal onayı bekliyor" },
  REJECTED: { status: "rejected", statusLabel: "Reddedildi" },
  CANCELLED: { status: "cancelled", statusLabel: "İptal edildi" },
};

type RawAaBalance = {
  code: string;
  name: string;
  entitlement: number;
  carryOver: number;
  adjustment: number;
  used: number;
  reserved: number;
};

type ParsedDomBalanceCard =
  | { missing: true }
  | {
      missing: false;
      remaining: number;
      totalEntitlement: number | null;
      used: number;
      pendingDays: number;
    };

function roundDays(value: number): number {
  return Math.round(value * 100) / 100;
}

function tryReadApiErrorCode(text: string): string | null {
  if (!text || text[0] !== "{") return null;
  try {
    const parsed = JSON.parse(text) as { code?: unknown };
    return typeof parsed?.code === "string" ? parsed.code : null;
  } catch {
    return null;
  }
}

function isMaintenanceResponse(status: number, text: string): boolean {
  return status === 503 || tryReadApiErrorCode(text) === "MAINTENANCE";
}

function maintenanceError(path: string, sourceStatus = 503): AnnualLeaveError {
  return new AnnualLeaveError(ui.annualLeaveErrors.maintenance, "LEAVE_MAINTENANCE", 503, {
    path,
    sourceStatus,
  });
}

function isRedirectStatus(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

function parseAaTurkishNumber(raw: string): number | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.replace(/\u00A0/g, " ").trim();
  if (!trimmed) return null;
  let normalized: string;
  if (trimmed.includes(",")) {
    if (!/^-?\d{1,3}(?:\.\d{3})*,\d+$/.test(trimmed) && !/^-?\d+,\d+$/.test(trimmed)) {
      return null;
    }
    normalized = trimmed.replaceAll(".", "").replace(",", ".");
  } else if (/^-?\d{1,3}(?:\.\d{3})+$/.test(trimmed)) {
    normalized = trimmed.replaceAll(".", "");
  } else if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    normalized = trimmed;
  } else {
    return null;
  }
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

/**
 * Extracts a balanced JSON array/object slice starting at `startIndex` while skipping string literals cleanly.
 */
function extractJsonSlice(source: string, startIndex: number, openChar: "[" | "{", closeChar: "]" | "}"): string | null {
  if (source[startIndex] !== openChar) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = startIndex; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === openChar) {
      depth++;
    } else if (ch === closeChar) {
      depth--;
      if (depth === 0) return source.slice(startIndex, i + 1);
    }
  }
  return null;
}

function collectInlineScripts(html: string): string[] {
  const scripts: string[] = [];
  let inInlineScript = false;
  let scriptBody = "";
  const parser = new Parser(
    {
      onopentag(name, attribs) {
        if (name === "script" && attribs.src === undefined && !inInlineScript) {
          inInlineScript = true;
          scriptBody = "";
        }
      },
      ontext(chunk) {
        if (inInlineScript) scriptBody += chunk;
      },
      onclosetag(name) {
        if (name === "script" && inInlineScript) {
          scripts.push(scriptBody);
          inInlineScript = false;
          scriptBody = "";
        }
      },
    },
    { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true },
  );
  parser.write(html);
  parser.end();
  return scripts;
}

function extractFlightRows(html: string): Map<string, string> {
  const chunks: string[] = [];
  for (const script of collectInlineScripts(html)) {
    let cursor = 0;
    while (true) {
      const callIdx = script.indexOf(FLIGHT_PUSH_PREFIX, cursor);
      if (callIdx === -1) break;
      let start = callIdx + FLIGHT_PUSH_PREFIX.length;
      while (start < script.length && /\s/.test(script[start])) start++;
      const arraySlice = extractJsonSlice(script, start, "[", "]");
      if (!arraySlice) {
        cursor = callIdx + FLIGHT_PUSH_PREFIX.length;
        continue;
      }
      try {
        const parsed = JSON.parse(arraySlice);
        if (Array.isArray(parsed) && parsed[0] === 1 && typeof parsed[1] === "string") {
          chunks.push(parsed[1]);
        }
      } catch {
        // Skip unrelated push calls cleanly.
      }
      cursor = start + arraySlice.length;
    }
  }

  const stream = chunks.join("");
  const rows = new Map<string, string>();
  let pos = 0;
  while (pos < stream.length) {
    const colonIdx = stream.indexOf(":", pos);
    if (colonIdx === -1) break;
    const rowId = stream.slice(pos, colonIdx);
    const newlineIdx = stream.indexOf("\n", colonIdx + 1);
    const lineEnd = newlineIdx === -1 ? stream.length : newlineIdx;
    if (/^[0-9a-f]+$/i.test(rowId)) {
      const payload = stream.slice(colonIdx + 1, lineEnd);
      // Skip binary/raw `T<hexLen>,...` text chunks whose byte length spans across newlines.
      if (payload.startsWith("T")) {
        const commaIdx = payload.indexOf(",");
        if (commaIdx > 1 && /^[0-9a-f]+$/i.test(payload.slice(1, commaIdx))) {
          const byteLen = parseInt(payload.slice(1, commaIdx), 16);
          const prefixStart = colonIdx + 2 + commaIdx;
          const remaining = Buffer.from(stream.slice(prefixStart), "utf8");
          if (byteLen <= remaining.byteLength) {
            const consumedChars = remaining.subarray(0, byteLen).toString("utf8").length;
            pos = prefixStart + consumedChars;
            if (stream[pos] === "\n") pos++;
            continue;
          }
        }
      }
      rows.set(rowId, payload);
    }
    pos = lineEnd + 1;
  }
  return rows;
}

function resolveFlightRef(value: unknown, rows: Map<string, string>, visited = new Set<string>()): unknown {
  if (typeof value !== "string" || !value.startsWith("$")) return value;
  const ref = value.slice(1);
  if (!/^[0-9a-f]+$/i.test(ref) || visited.has(ref)) return value;
  const raw = rows.get(ref);
  if (!raw) return value;
  visited.add(ref);
  try {
    return JSON.parse(raw);
  } catch {
    return value;
  }
}

function parseRawAaBalances(
  rawList: unknown,
  rows: Map<string, string>,
): RawAaBalance[] | null {
  const resolvedList = resolveFlightRef(rawList, rows);
  if (!Array.isArray(resolvedList)) return null;

  const balances: RawAaBalance[] = [];
  for (const rawItem of resolvedList) {
    const item = resolveFlightRef(rawItem, rows);
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const record = item as Record<string, unknown>;
    const entitlement = record.entitlement;
    const carryOver = record.carryOver;
    const adjustment = record.adjustment;
    const used = record.used;
    const reserved = record.reserved;
    if (
      typeof entitlement !== "number" || !Number.isFinite(entitlement) ||
      typeof carryOver !== "number" || !Number.isFinite(carryOver) ||
      typeof adjustment !== "number" || !Number.isFinite(adjustment) ||
      typeof used !== "number" || !Number.isFinite(used) ||
      typeof reserved !== "number" || !Number.isFinite(reserved)
    ) {
      return null;
    }
    const leaveType = resolveFlightRef(record.leaveTypeId, rows);
    if (!leaveType || typeof leaveType !== "object" || Array.isArray(leaveType)) return null;
    const lt = leaveType as Record<string, unknown>;
    const code = typeof lt.code === "string" ? lt.code.trim() : "";
    const name = typeof lt.name === "string" ? lt.name.trim() : "";
    if (!code || !name) return null;
    balances.push({ code, name, entitlement, carryOver, adjustment, used, reserved });
  }
  return balances;
}

function findBalancesInFlightValue(
  node: unknown,
  rows: Map<string, string>,
  seen = new Set<unknown>(),
): RawAaBalance[] | null {
  if (!node || typeof node !== "object" || seen.has(node)) return null;
  seen.add(node);
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findBalancesInFlightValue(item, rows, seen);
      if (found) return found;
    }
    return null;
  }
  const obj = node as Record<string, unknown>;
  if ("balances" in obj && "types" in obj) {
    const parsed = parseRawAaBalances(obj.balances, rows);
    if (parsed) return parsed;
  }
  for (const val of Object.values(obj)) {
    const found = findBalancesInFlightValue(val, rows, seen);
    if (found) return found;
  }
  return null;
}

function extractFlightBalances(rows: Map<string, string>): RawAaBalance[] | null {
  for (const payload of rows.values()) {
    if (!payload || (payload[0] !== "[" && payload[0] !== "{")) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(payload);
    } catch {
      continue;
    }
    const found = findBalancesInFlightValue(parsed, rows);
    if (found) return found;
  }
  return null;
}

/** Extracts `PrimaryLeaveBalanceCard` numbers from `/leaves` HTML via `htmlparser2`. */
export function parsePrimaryBalanceCardHtml(html: string): ParsedDomBalanceCard | null {
  let foundCard = false;
  let cardDepth = 0;
  let strongDepth = 0;
  let strongText = "";
  let cardText = "";
  const stack: string[] = [];

  const parser = new Parser(
    {
      onopentag(name, attribs) {
        stack.push(name);
        if (!foundCard && attribs["data-tour"] === "leave-balance") {
          foundCard = true;
          cardDepth = stack.length;
        }
        if (foundCard && cardDepth > 0 && name === "strong" && strongDepth === 0) {
          strongDepth = stack.length;
        }
      },
      ontext(chunk) {
        if (cardDepth <= 0) return;
        cardText += `${chunk} `;
        if (strongDepth > 0) strongText += chunk;
      },
      onclosetag(name) {
        const idx = stack.lastIndexOf(name);
        if (idx === -1) return;
        const targetDepth = idx + 1;
        if (strongDepth >= targetDepth) strongDepth = 0;
        if (cardDepth >= targetDepth) {
          cardDepth = 0;
          parser.pause();
        }
        stack.length = idx;
      },
    },
    { decodeEntities: true, lowerCaseTags: true, lowerCaseAttributeNames: true },
  );
  parser.write(html);
  if (cardDepth > 0 || !foundCard) parser.end();
  if (!foundCard) return null;

  const clean = cardText.replace(/\s+/g, " ").trim();
  if (clean.includes("İzin bakiyesi tanımlanmamış")) {
    return { missing: true };
  }

  const remaining = parseAaTurkishNumber(strongText);
  if (remaining === null) return null;

  const totalMatch = /\/\s*([\d.,-]+)\s*gün\b/i.exec(clean);
  const totalEntitlement = totalMatch ? parseAaTurkishNumber(totalMatch[1]) : null;
  const countsMatch = /([\d.,-]+)\s*gün\s*kullanıldı\s*·\s*([\d.,-]+)\s*gün\s*bekliyor/i.exec(clean);
  if (!countsMatch) return null;

  const used = parseAaTurkishNumber(countsMatch[1]);
  const pendingDays = parseAaTurkishNumber(countsMatch[2]);
  if (used === null || pendingDays === null) return null;

  return {
    missing: false,
    remaining,
    totalEntitlement,
    used,
    pendingDays,
  };
}

/** Parses AA Portal `/leaves` HTML using Flight balance data cross-checked with the rendered card. */
export function parseAaLeavesPageHtml(html: string): AnnualLeaveSummary {
  const rows = extractFlightRows(html);
  const flightBalances = extractFlightBalances(rows);
  const domCard = parsePrimaryBalanceCardHtml(html);

  if (flightBalances !== null) {
    const annual = flightBalances.find((item) => item.code.toUpperCase() === "ANNUAL") ?? null;
    const otherBalances: AnnualLeaveOtherBalance[] = [];
    for (const item of flightBalances) {
      if (item === annual) continue;
      const totalDays = roundDays(item.entitlement + item.carryOver + item.adjustment);
      const remainingDays = roundDays(totalDays - item.used - item.reserved);
      if (totalDays === 0 && item.used === 0 && item.reserved === 0) continue;
      otherBalances.push({
        code: item.code,
        name: item.name,
        totalDays,
        usedDays: roundDays(item.used),
        pendingDays: roundDays(item.reserved),
        remainingDays,
      });
    }

    if (!annual) {
      return {
        entitlementBasisDate: null,
        seniorityYears: null,
        earnedDays: 0,
        usedDays: 0,
        pendingApprovalDays: 0,
        remainingDays: 0,
        plannedDays: null,
        remainingAfterPlannedDays: 0,
        nextEarnDate: null,
        unionLeaveRemainingDays: 0,
        compTime: { earnedDays: 0, usedDays: 0, status: "", lastUseDate: null },
        balanceMissing: true,
        balanceBreakdown: null,
        otherBalances,
      };
    }

    const totalEntitlement = roundDays(annual.entitlement + annual.carryOver);
    const remaining = roundDays(totalEntitlement + annual.adjustment - annual.used - annual.reserved);
    if (domCard && !domCard.missing && Math.abs(domCard.remaining - remaining) > 0.1) {
      throw sourceChanged("aa-balance-mismatch");
    }

    const pendingDays = domCard && !domCard.missing ? domCard.pendingDays : roundDays(annual.reserved);
    return {
      entitlementBasisDate: null,
      seniorityYears: null,
      earnedDays: roundDays(annual.entitlement),
      usedDays: roundDays(annual.used),
      pendingApprovalDays: roundDays(pendingDays),
      remainingDays: remaining,
      plannedDays: null,
      remainingAfterPlannedDays: remaining,
      nextEarnDate: null,
      unionLeaveRemainingDays: 0,
      compTime: { earnedDays: 0, usedDays: 0, status: "", lastUseDate: null },
      balanceMissing: false,
      balanceBreakdown: {
        entitlement: roundDays(annual.entitlement),
        carryOver: roundDays(annual.carryOver),
        adjustment: roundDays(annual.adjustment),
      },
      otherBalances,
    };
  }

  if (domCard) {
    if (domCard.missing) {
      return {
        entitlementBasisDate: null,
        seniorityYears: null,
        earnedDays: 0,
        usedDays: 0,
        pendingApprovalDays: 0,
        remainingDays: 0,
        plannedDays: null,
        remainingAfterPlannedDays: 0,
        nextEarnDate: null,
        unionLeaveRemainingDays: 0,
        compTime: { earnedDays: 0, usedDays: 0, status: "", lastUseDate: null },
        balanceMissing: true,
        balanceBreakdown: null,
        otherBalances: [],
      };
    }
    const earned = domCard.totalEntitlement ?? roundDays(domCard.remaining + domCard.used + domCard.pendingDays);
    return {
      entitlementBasisDate: null,
      seniorityYears: null,
      earnedDays: earned,
      usedDays: domCard.used,
      pendingApprovalDays: domCard.pendingDays,
      remainingDays: domCard.remaining,
      plannedDays: null,
      remainingAfterPlannedDays: domCard.remaining,
      nextEarnDate: null,
      unionLeaveRemainingDays: 0,
      compTime: { earnedDays: 0, usedDays: 0, status: "", lastUseDate: null },
      balanceMissing: false,
      balanceBreakdown: null,
      otherBalances: [],
    };
  }

  throw sourceChanged("missing-aa-balance");
}

/** Parses one `/api/leaves` page response and verifies every item belongs to `expectedEmail`. */
export function parseAaLeavesApiPage(
  payload: unknown,
  expectedEmail: string,
): { records: AnnualLeaveRecord[]; nextCursor: string | null; hasMore: boolean } {
  const expected = expectedEmail.trim().toLowerCase();
  if (!expected) throw sourceChanged("missing-expected-email");
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw sourceChanged("invalid-aa-leaves-payload");
  }
  const data = payload as Record<string, unknown>;
  if (!Array.isArray(data.items) || !data.pageInfo || typeof data.pageInfo !== "object") {
    throw sourceChanged("invalid-aa-leaves-shape");
  }

  const pageInfo = data.pageInfo as Record<string, unknown>;
  const hasMore = Boolean(pageInfo.hasMore);
  const nextCursor = typeof pageInfo.nextCursor === "string" && pageInfo.nextCursor ? pageInfo.nextCursor : null;

  const records: AnnualLeaveRecord[] = [];
  for (const rawItem of data.items) {
    if (!rawItem || typeof rawItem !== "object" || Array.isArray(rawItem)) {
      throw sourceChanged("invalid-aa-leave-item");
    }
    const item = rawItem as Record<string, unknown>;
    const owner = item.userId as Record<string, unknown> | undefined;
    const ownerEmail = typeof owner?.email === "string" ? owner.email.trim().toLowerCase() : "";
    if (!ownerEmail || ownerEmail !== expected) {
      throw sourceChanged("cross-account-mismatch");
    }

    const id = typeof item._id === "string" ? item._id.trim() : "";
    const leaveTypeObj = item.leaveTypeId as Record<string, unknown> | undefined;
    const leaveType = typeof leaveTypeObj?.name === "string" ? leaveTypeObj.name.trim() : "";
    const leaveTypeCode = typeof leaveTypeObj?.code === "string" ? leaveTypeObj.code.trim() : null;
    const startDate = typeof item.startDate === "string" ? item.startDate : "";
    const endDate = typeof item.endDate === "string" ? item.endDate : "";
    const days = typeof item.days === "number" ? item.days : NaN;
    const rawStatus = typeof item.status === "string" ? item.status : "";
    const mappedStatus = AA_STATUS_MAP[rawStatus];

    if (
      !id ||
      !leaveType ||
      !isDateKey(startDate) ||
      !isDateKey(endDate) ||
      endDate < startDate ||
      !Number.isFinite(days) ||
      days < 0 ||
      !mappedStatus
    ) {
      throw sourceChanged("invalid-aa-leave-fields");
    }

    let requestedDate: string | null = null;
    if (typeof item.createdAt === "string") {
      const createdMs = Date.parse(item.createdAt);
      if (Number.isFinite(createdMs)) requestedDate = dateKey(createdMs);
    }

    records.push({
      id,
      leaveType,
      leaveTypeCode,
      requestedDate,
      startDate,
      endDate,
      days,
      status: mappedStatus.status,
      statusLabel: mappedStatus.statusLabel,
      isBulkAdjustment: false,
    });
  }

  return { records, nextCursor, hasMore };
}

function findProfileEmailInFlightValue(
  node: unknown,
  rows: Map<string, string>,
  seen = new Set<unknown>(),
): string | null {
  if (!node || typeof node !== "object" || seen.has(node)) return null;
  seen.add(node);
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findProfileEmailInFlightValue(item, rows, seen);
      if (found) return found;
    }
    return null;
  }
  const obj = node as Record<string, unknown>;
  const userObj = resolveFlightRef(obj.user, rows);
  if (userObj && typeof userObj === "object" && !Array.isArray(userObj)) {
    const email = (userObj as Record<string, unknown>).email;
    if (typeof email === "string" && email.includes("@")) return email.trim().toLowerCase();
  }
  for (const val of Object.values(obj)) {
    const found = findProfileEmailInFlightValue(val, rows, seen);
    if (found) return found;
  }
  return null;
}

function extractAaProfileEmail(html: string): string | null {
  const inputEmail = parseInputValuesMap(html).byInputName.get("email")?.trim().toLowerCase();
  if (inputEmail && inputEmail.includes("@")) return inputEmail;
  const rows = extractFlightRows(html);
  for (const payload of rows.values()) {
    if (!payload || (payload[0] !== "[" && payload[0] !== "{")) continue;
    try {
      const found = findProfileEmailInFlightValue(JSON.parse(payload), rows);
      if (found) return found;
    } catch {
      continue;
    }
  }
  return null;
}

/** Read-only AA Yeni Medya Portalı (`yenimedya.trt.net.tr`) annual-leave provider adapter. */
export class AaPortalProvider extends CachedAnnualLeaveProvider implements AnnualLeaveProvider {
  readonly source = "aa-portal" as const;
  private expectedEmail: string | null = null;

  constructor(deps: AnnualLeaveProviderDeps = {}) {
    super(AA_POLICY, deps);
  }

  async login(rawUsername: string, rawPassword: string, { signal }: { signal?: AbortSignal } = {}): Promise<void> {
    let username: string | undefined = loginUsername(rawUsername);
    let password: string | undefined = rawPassword;
    try {
      if (!username || !password) {
        throw new AnnualLeaveError(ui.apiErrors.credentialsRequired, "INVALID_INPUT", 400);
      }

      const email = `${username}@trt.net.tr`;
      const canonicalEmail = `${accountUsername(username)}@trt.net.tr`;

      await this.run(async () => {
        this.expectedEmail = null;
        this.resetSessionState();

        const csrfRes = await this.requestRaw(CSRF_PATH, {
          headers: { Accept: "application/json" },
          signal,
        });
        if (isMaintenanceResponse(csrfRes.response.status, csrfRes.text)) {
          throw maintenanceError(CSRF_PATH, csrfRes.response.status);
        }
        if (!csrfRes.response.ok) {
          if (csrfRes.response.status >= 500) {
            throw new AnnualLeaveError(ui.annualLeaveErrors.unavailable, "LEAVE_UNAVAILABLE", 502, {
              path: CSRF_PATH,
              sourceStatus: csrfRes.response.status,
            });
          }
          throw sourceChanged("csrf-request-failed");
        }

        let csrfToken = "";
        try {
          const parsed = JSON.parse(csrfRes.text) as { csrfToken?: unknown };
          csrfToken = typeof parsed?.csrfToken === "string" ? parsed.csrfToken : "";
        } catch {
          throw sourceChanged("unreadable-csrf-json");
        }
        if (!csrfToken) throw sourceChanged("missing-csrf-token");

        const form = new URLSearchParams({
          csrfToken,
          email,
          password: password!,
          rememberMe: "false",
          json: "true",
          callbackUrl: `${this.origin}${LEAVES_PAGE_PATH}`,
        });

        const authRes = await this.requestRaw(LOGIN_CALLBACK_PATH, {
          method: "POST",
          body: form.toString(),
          contentType: "application/x-www-form-urlencoded; charset=UTF-8",
          headers: { Accept: "application/json" },
          referer: `${this.origin}/login`,
          signal,
        });

        const { response, text } = authRes;
        if (isMaintenanceResponse(response.status, text)) {
          throw maintenanceError(LOGIN_CALLBACK_PATH, response.status);
        }
        if (response.status === 429) {
          throw new AnnualLeaveError(ui.annualLeaveErrors.unavailable, "LEAVE_UNAVAILABLE", 503, {
            path: LOGIN_CALLBACK_PATH,
            diagnostic: "rate-limited",
          });
        }
        if (response.status === 401) {
          throw new AnnualLeaveError(ui.annualLeaveErrors.authFailed, "LEAVE_AUTH_FAILED", 401);
        }
        if (isRedirectStatus(response.status)) {
          const location = response.headers.get("location");
          if (!location) throw sourceChanged("missing-auth-redirect-location");
          const nextUrl = readSourceUrl(location, this.origin);
          if (nextUrl.origin !== this.origin) throw sourceChanged("cross-origin-auth-redirect");
          if (nextUrl.pathname.startsWith("/bakim")) {
            throw maintenanceError(nextUrl.pathname, response.status);
          }
          if (nextUrl.pathname.startsWith("/login") || nextUrl.searchParams.has("error")) {
            throw new AnnualLeaveError(ui.annualLeaveErrors.authFailed, "LEAVE_AUTH_FAILED", 401);
          }
        } else {
          if (!response.ok) {
            throw new AnnualLeaveError(ui.annualLeaveErrors.unavailable, "LEAVE_UNAVAILABLE", 502, {
              path: LOGIN_CALLBACK_PATH,
              sourceStatus: response.status,
            });
          }
          if (text.trim().startsWith("{")) {
            try {
              const payload = JSON.parse(text) as { url?: unknown };
              if (typeof payload.url === "string") {
                const targetUrl = readSourceUrl(payload.url, this.origin);
                if (targetUrl.searchParams.has("error")) {
                  throw new AnnualLeaveError(ui.annualLeaveErrors.authFailed, "LEAVE_AUTH_FAILED", 401);
                }
              }
            } catch (error) {
              if (error instanceof AnnualLeaveError) throw error;
            }
          }
        }

        const cookies = await this.jar.getCookies(this.origin);
        const hasSessionCookie = cookies.some(
          (cookie) => SESSION_COOKIE_RE.test(cookie.key) && Boolean(cookie.value),
        );
        if (!hasSessionCookie) {
          throw new AnnualLeaveError(ui.annualLeaveErrors.authFailed, "LEAVE_AUTH_FAILED", 401, {
            diagnostic: "missing-session-cookie",
          });
        }

        this.expectedEmail = canonicalEmail;
      }, signal);
    } finally {
      username = undefined;
      password = undefined;
    }
  }

  private classifyLeavesPageFailure(raw: RawResponse): never {
    const { response, text } = raw;
    if (isMaintenanceResponse(response.status, text)) {
      throw maintenanceError(LEAVES_PAGE_PATH, response.status);
    }
    if (response.status === 401) {
      throw new AnnualLeaveError(ui.annualLeaveErrors.sessionExpired, "LEAVE_SESSION_EXPIRED", 401);
    }
    if (isRedirectStatus(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw sourceChanged("missing-leaves-redirect-location");
      const nextUrl = readSourceUrl(location, this.origin);
      if (nextUrl.origin !== this.origin) throw sourceChanged("cross-origin-leaves-redirect");
      if (nextUrl.pathname.startsWith("/izin-bilgilendirme")) {
        throw new AnnualLeaveError(
          ui.annualLeaveErrors.wrongSource(ui.annualLeave.sourceLabel.kkys),
          "LEAVE_WRONG_SOURCE",
          409,
          { suggestedSource: "kkys", diagnostic: "redirect-izin-bilgilendirme" },
        );
      }
      if (nextUrl.pathname.startsWith("/login")) {
        throw new AnnualLeaveError(ui.annualLeaveErrors.sessionExpired, "LEAVE_SESSION_EXPIRED", 401);
      }
      if (nextUrl.pathname.startsWith("/bakim")) {
        throw maintenanceError(nextUrl.pathname, response.status);
      }
      if (
        nextUrl.pathname.startsWith("/profile") ||
        nextUrl.pathname.startsWith("/meeting-rooms") ||
        nextUrl.pathname.startsWith("/dashboard")
      ) {
        throw new AnnualLeaveError(
          ui.annualLeaveErrors.unassignedOrganization,
          "LEAVE_UNASSIGNED_ORGANIZATION",
          403,
          { diagnostic: `redirect-${nextUrl.pathname}` },
        );
      }
      throw sourceChanged(`unexpected-leaves-redirect:${nextUrl.pathname}`);
    }
    if (response.status === 403) {
      throw new AnnualLeaveError(
        ui.annualLeaveErrors.unassignedOrganization,
        "LEAVE_UNASSIGNED_ORGANIZATION",
        403,
      );
    }
    throw new AnnualLeaveError(ui.annualLeaveErrors.unavailable, "LEAVE_UNAVAILABLE", 502, {
      path: LEAVES_PAGE_PATH,
      sourceStatus: response.status,
    });
  }

  private classifyApiFailure(raw: RawResponse): never {
    const { response, text } = raw;
    if (isMaintenanceResponse(response.status, text)) {
      throw maintenanceError(LEAVES_API_PATH, response.status);
    }
    if (response.status === 401) {
      throw new AnnualLeaveError(ui.annualLeaveErrors.sessionExpired, "LEAVE_SESSION_EXPIRED", 401);
    }
    if (response.status === 403) {
      throw new AnnualLeaveError(
        ui.annualLeaveErrors.unassignedOrganization,
        "LEAVE_UNASSIGNED_ORGANIZATION",
        403,
      );
    }
    throw new AnnualLeaveError(ui.annualLeaveErrors.unavailable, "LEAVE_UNAVAILABLE", 502, {
      path: LEAVES_API_PATH,
      sourceStatus: response.status,
    });
  }

  private parseJsonResponse(raw: RawResponse, diagnostic: string): unknown {
    try {
      return JSON.parse(raw.text);
    } catch {
      throw sourceChanged(diagnostic);
    }
  }

  fetchAnnualLeave(options: AnnualLeaveFetchOptions = {}): Promise<AnnualLeaveData> {
    if (!this.expectedEmail) {
      return Promise.reject(
        new AnnualLeaveError(ui.annualLeaveErrors.sessionExpired, "LEAVE_SESSION_EXPIRED", 401),
      );
    }
    const expectedEmail = this.expectedEmail;

    return this.fetchCached(async (signal) => {
      const pairController = new AbortController();
      const pairSignal = combineAbortSignals(signal, pairController.signal);

      const leavesPromise = this.requestRaw(LEAVES_PAGE_PATH, { signal: pairSignal }).then(
        (res) => {
          // Preserve `/leaves` redirect classification even if `/api/leaves` returns 403 first.
          if (!res.response.ok) pairController.abort();
          return res;
        },
        (error) => {
          pairController.abort(error);
          throw error;
        },
      );
      const apiPromise = this.requestRaw(`${LEAVES_API_PATH}?pageSize=100`, {
        headers: { Accept: "application/json" },
        signal: pairSignal,
      }).then(
        (res) => {
          if (!res.response.ok && res.response.status !== 403) pairController.abort();
          return res;
        },
        (error) => {
          // Only abort `/leaves` immediately if `/leaves` didn't already drive the abort.
          if (!pairController.signal.aborted) pairController.abort(error);
          throw error;
        },
      );
      apiPromise.catch(() => {});

      const leavesRes = await leavesPromise;
      if (!leavesRes.response.ok) {
        this.classifyLeavesPageFailure(leavesRes);
      }

      const apiRes = await apiPromise;
      if (!apiRes.response.ok) {
        this.classifyApiFailure(apiRes);
      }

      const summary = parseAaLeavesPageHtml(leavesRes.text);
      const firstPage = parseAaLeavesApiPage(
        this.parseJsonResponse(apiRes, "unreadable-aa-leaves-json"),
        expectedEmail,
      );

      const recordsById = new Map<string, AnnualLeaveRecord>();
      for (const rec of firstPage.records) {
        recordsById.set(rec.id, rec);
      }

      let hasMore = firstPage.hasMore;
      let cursor = firstPage.nextCursor;
      const seenCursors = new Set<string>();
      let pageCount = 1;

      while (hasMore && cursor) {
        if (seenCursors.has(cursor)) throw sourceChanged("duplicate-cursor");
        seenCursors.add(cursor);
        pageCount++;
        if (pageCount > AA_POLICY.maxPages) throw sourceChanged("too-many-leave-pages");

        const pageRes = await this.requestRaw(
          `${LEAVES_API_PATH}?pageSize=100&cursor=${encodeURIComponent(cursor)}`,
          { headers: { Accept: "application/json" }, signal },
        );
        if (!pageRes.response.ok) this.classifyApiFailure(pageRes);
        const page = parseAaLeavesApiPage(
          this.parseJsonResponse(pageRes, "unreadable-aa-leaves-page-json"),
          expectedEmail,
        );
        for (const rec of page.records) {
          recordsById.set(rec.id, rec);
        }
        hasMore = page.hasMore;
        cursor = page.nextCursor;
      }

      if (recordsById.size === 0) {
        const profileRes = await this.requestRaw(PROFILE_PAGE_PATH, { signal });
        if (!profileRes.response.ok) {
          if (profileRes.response.status === 401 || isRedirectStatus(profileRes.response.status)) {
            throw new AnnualLeaveError(ui.annualLeaveErrors.sessionExpired, "LEAVE_SESSION_EXPIRED", 401);
          }
          throw sourceChanged("unreadable-aa-profile");
        }
        const profileEmail = extractAaProfileEmail(profileRes.text);
        if (!profileEmail || profileEmail !== expectedEmail) {
          throw sourceChanged("profile-identity-mismatch");
        }
      }

      const records = [...recordsById.values()].sort(
        (left, right) =>
          right.startDate.localeCompare(left.startDate) ||
          right.endDate.localeCompare(left.endDate) ||
          right.id.localeCompare(left.id),
      );

      return {
        source: "aa-portal",
        fetchedAt: new Date(this.clock()).toISOString(),
        summary,
        records,
      };
    }, options);
  }
}
