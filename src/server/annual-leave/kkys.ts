import {
  isKkysLoginPageHtml,
  parseHtmlFormAndGrid,
  parseInputValuesMap,
  parseKkysHomeIdentity,
  parseKkysLoginForm,
} from "../html-parse";
import { accountUsername, loginUsername } from "@/domain/rules/account-identity";
import {
  ANNUAL_LEAVE_SOURCES,
  classifyLeaveStatus,
  isBulkLeaveAdjustment,
  parseKkysDate,
  parseKkysNumber,
  type AnnualLeaveData,
  type AnnualLeaveRecord,
  type AnnualLeaveSummary,
} from "@/domain/rules/annual-leave";
import { dateKey } from "@/domain/rules/calendar";
import { ui } from "@/lib/ui-text.js";
import {
  AnnualLeaveError,
  type AnnualLeaveFetchOptions,
  type AnnualLeaveProvider,
  type AnnualLeaveProviderDeps,
} from "./contract";
import { CachedAnnualLeaveProvider, readSourceUrl, sourceChanged } from "./shared";

const KKYS_POLICY = ANNUAL_LEAVE_SOURCES.kkys;
const LOGIN_PATH = "/login.aspx";
const LOGIN_API_PATH = "/login.aspx/LogIn";
const HOME_PATH = "/home.aspx";
const LEAVE_STATUS_PATH = "/XMLCard.aspx?CommandName=LeaveStatus.Show&M=1&MenuId=302595";
const LEAVE_LIST_PATH = "/MainList.aspx?CommandName=MyLeaveDemandsCollection.Show&M=1&MenuId=302597";

const CALLBACK_ESCAPES: Record<string, string> = {
  n: "\n",
  r: "\r",
  t: "\t",
  b: "\b",
  f: "\f",
  v: "\v",
  "0": "\0",
  "\\": "\\",
};
const HEX_4 = /^[0-9a-f]{4}$/i;
const HEX_2 = /^[0-9a-f]{2}$/i;
const CHK_LDAP_SCRIPT_RE = /getElementById\(\s*['"]chkLdap['"]\s*\)\.checked\s*=\s*true/i;
const PAGER_SUMMARY_RE = /(?:Sayfa|Page)\s+(\d+)\s*(?:of|\/)\s*(\d+)\s*\(\s*(\d+)\s*(?:öğe|items|adet)?\s*\)/i;
const JS_STRING_FIELD_RES = new Map<string, RegExp>();

function isLoginPathname(pathname: string): boolean {
  return pathname.toLowerCase() === LOGIN_PATH;
}

function isLoginPageHtml(html: string): boolean {
  if (!/frmLogin|tbxPassword/i.test(html)) return false;
  return isKkysLoginPageHtml(html);
}

/** Parses KKYS `LeaveStatus.Show` HTML into internal register code + sanitized summary metrics. */
export function parseLeaveStatusHtml(html: string): { registerCode: string; summary: AnnualLeaveSummary } {
  const { byId, byInputName } = parseInputValuesMap(html);
  const hasInput = (id: string, name: string): boolean => byId.has(id) || byInputName.has(name);
  const readInputValue = (id: string, name: string): string =>
    byId.has(id) ? byId.get(id)! : (byInputName.get(name) ?? "");

  const hasRegisterInput = hasInput("TPnControl_bte_RegisterCode_I", "TPnControl$bte_RegisterCode");
  const hasNameInput = hasInput("TPnControl_txt_RegisterName_I", "TPnControl$txt_RegisterName");
  const hasSurnameInput = hasInput("TPnControl_txt_RegisterSurname_I", "TPnControl$txt_RegisterSurname");

  if (!hasRegisterInput || !hasNameInput || !hasSurnameInput) {
    throw sourceChanged("missing-leave-status-identity");
  }

  const registerCode = readInputValue("TPnControl_bte_RegisterCode_I", "TPnControl$bte_RegisterCode");
  const firstName = readInputValue("TPnControl_txt_RegisterName_I", "TPnControl$txt_RegisterName");
  const lastName = readInputValue("TPnControl_txt_RegisterSurname_I", "TPnControl$txt_RegisterSurname");

  if (!registerCode || !firstName || !lastName) {
    throw new AnnualLeaveError(
      ui.annualLeaveErrors.wrongSource(ui.annualLeave.sourceLabel["aa-portal"]),
      "LEAVE_WRONG_SOURCE",
      409,
      { suggestedSource: "aa-portal", diagnostic: "empty-leave-status-identity" },
    );
  }

  const requiredNumber = (id: string, name: string, field: string): number => {
    if (!hasInput(id, name)) throw sourceChanged(`missing-field:${field}`);
    const parsed = parseKkysNumber(readInputValue(id, name));
    if (parsed === null) throw sourceChanged(`invalid-number:${field}`);
    return parsed;
  };

  const seniorityYears = requiredNumber("TPnControl_spn_SvrYearCount_I", "TPnControl$spn_SvrYearCount", "seniority");
  const earnedDays = requiredNumber("TPnControl_spn_Earned_I", "TPnControl$spn_Earned", "earned");
  const usedDays = requiredNumber("TPnControl_spn_Used_I", "TPnControl$spn_Used", "used");
  const pendingApprovalDays = requiredNumber(
    "TPnControl_spn_WayToApproval_I",
    "TPnControl$spn_WayToApproval",
    "pending",
  );
  const remainingDays = requiredNumber(
    "TPnControl_spn_UsedRemaining_I",
    "TPnControl$spn_UsedRemaining",
    "remaining",
  );
  const plannedDays = requiredNumber(
    "TPnControl_spn_UnExpiredDayCount_I",
    "TPnControl$spn_UnExpiredDayCount",
    "planned",
  );
  const remainingAfterPlannedDays = requiredNumber(
    "TPnControl_spn_Remaining_I",
    "TPnControl$spn_Remaining",
    "remainingAfterPlanned",
  );

  const entitlementBasisDate = parseKkysDate(
    readInputValue("TPnControl_dte_AstartDate_I", "TPnControl$dte_AstartDate"),
  );
  const nextEarnDate = parseKkysDate(
    readInputValue("TPnControl_dte_NextEarnDate_I", "TPnControl$dte_NextEarnDate"),
  );

  const unionLeaveRemainingDays =
    parseKkysNumber(readInputValue("TPnControl_spn_TrtUnionLeaveRemand_I", "TPnControl$spn_TrtUnionLeaveRemand")) ??
    0;

  const compTimeEarned =
    parseKkysNumber(readInputValue("TPnControl_spn_WorkCompeEarnDay_I", "TPnControl$spn_WorkCompeEarnDay")) ?? 0;
  const compTimeUsed =
    parseKkysNumber(readInputValue("TPnControl_spn_WorkCompeUseDay_I", "TPnControl$spn_WorkCompeUseDay")) ?? 0;
  const compTimeStatus = readInputValue(
    "TPnControl_txt_WorkCompeStatus_I",
    "TPnControl$txt_WorkCompeStatus",
  ).replace(/\s+/g, " ");
  const compTimeLastUseDate = parseKkysDate(
    readInputValue("TPnControl_txt_WorkCompeLastUseDate_I", "TPnControl$txt_WorkCompeLastUseDate"),
  );

  return {
    registerCode,
    summary: {
      entitlementBasisDate,
      seniorityYears,
      earnedDays,
      usedDays,
      pendingApprovalDays,
      remainingDays,
      plannedDays,
      remainingAfterPlannedDays,
      nextEarnDate,
      unionLeaveRemainingDays,
      compTime: {
        earnedDays: compTimeEarned,
        usedDays: compTimeUsed,
        status: compTimeStatus,
        lastUseDate: compTimeLastUseDate,
      },
      balanceMissing: false,
      balanceBreakdown: null,
      otherBalances: [],
    },
  };
}

function readJsStringField(payload: string, fieldName: string): { found: boolean; value: string; endIndex: number } {
  let pattern = JS_STRING_FIELD_RES.get(fieldName);
  if (!pattern) {
    pattern = new RegExp(`['"]${fieldName}['"]\\s*:\\s*(['"])`);
    JS_STRING_FIELD_RES.set(fieldName, pattern);
  }
  const match = pattern.exec(payload);
  if (!match) return { found: false, value: "", endIndex: -1 };

  const quote = match[1];
  let result = "";
  let start = match.index + match[0].length;

  for (let i = start; i < payload.length; i++) {
    const ch = payload[i];
    if (ch === quote) {
      result += payload.slice(start, i);
      return { found: true, value: result, endIndex: i + 1 };
    }
    if (ch !== "\\") continue;
    result += payload.slice(start, i);
    const next = payload[++i];
    if (next === undefined) throw sourceChanged("unterminated-callback-escape");
    if (next === "\r") {
      if (payload[i + 1] === "\n") i++;
    } else if (next === "\n" || next === "\u2028" || next === "\u2029") {
      // JS line continuations omit the backslash and line terminator.
    } else if (Object.hasOwn(CALLBACK_ESCAPES, next)) {
      result += CALLBACK_ESCAPES[next];
    } else if (next === "u" || next === "x") {
      const count = next === "u" ? 4 : 2;
      const hex = payload.slice(i + 1, i + 1 + count);
      if (!(count === 4 ? HEX_4 : HEX_2).test(hex)) throw sourceChanged("invalid-callback-hex");
      result += String.fromCharCode(parseInt(hex, 16));
      i += count;
    } else {
      result += next;
    }
    start = i + 1;
  }

  throw sourceChanged("unterminated-callback-string");
}

function tryReadOptionalStringField(payload: string, fieldName: string): string | null {
  try {
    const field = readJsStringField(payload, fieldName);
    return field.found && field.value ? field.value : null;
  } catch {
    return null;
  }
}

/** Extracts HTML and optional callbackState from a DevExpress `/*DX*\/(...)` response without executing scripts. */
export function parseDevExpressCallback(raw: string): { html: string; callbackState: string | null } {
  const markerIndex = raw.indexOf("/*DX*/(");
  if (markerIndex === -1 || markerIndex > 16_384) {
    throw sourceChanged("missing-dx-marker");
  }
  const payload = raw.slice(markerIndex + 7);
  const htmlField = readJsStringField(payload, "html");
  const resultField = htmlField.found ? htmlField : readJsStringField(payload, "result");
  if (!resultField.found) {
    const redirectField = readJsStringField(payload, "redirect");
    if (redirectField.found && redirectField.value) {
      const redirectUrl = readSourceUrl(redirectField.value, KKYS_POLICY.origin);
      if (isLoginPathname(redirectUrl.pathname)) {
        throw new AnnualLeaveError(ui.annualLeaveErrors.sessionExpired, "LEAVE_SESSION_EXPIRED", 401, {
          path: redirectUrl.pathname,
        });
      }
    }
    throw sourceChanged("missing-dx-html");
  }

  const callbackState =
    tryReadOptionalStringField(resultField.value, "callbackState") ??
    tryReadOptionalStringField(payload.slice(resultField.endIndex), "callbackState");
  return {
    html: resultField.value,
    callbackState,
  };
}

function normalizeHeader(text: string): string {
  return text
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("tr-TR")
    .replaceAll("ı", "i");
}

function parsePagerSummary(text: string): { current: number; totalPages: number; totalCount: number } | null {
  const clean = text.replace(/\s+/g, " ").trim();
  const match = PAGER_SUMMARY_RE.exec(clean);
  if (!match) return null;
  const current = Number(match[1]);
  const totalPages = Number(match[2]);
  const totalCount = Number(match[3]);
  if (!Number.isInteger(current) || !Number.isInteger(totalPages) || !Number.isInteger(totalCount)) return null;
  return { current, totalPages, totalCount };
}

/** Parses KKYS `myListPage` grid fragment and verifies every row belongs to `expectedRegisterCode`. */
export function parseLeaveGridHtml(
  innerHtml: string,
  expectedRegisterCode: string,
): { records: AnnualLeaveRecord[]; page: { current: number; totalPages: number; totalCount: number } } {
  const expected = expectedRegisterCode.trim();
  if (!expected) throw sourceChanged("missing-expected-register-code");

  const parsed = parseHtmlFormAndGrid(innerHtml, {
    requireForm: false,
    collectFields: false,
    trackCallbackTargets: false,
    gridTableMatch: (id) => id.includes("DXMainTable"),
    pagerMode: "kkys",
  });
  const grid = parsed.grid;
  if (!grid) throw sourceChanged("missing-grid-table");
  if (grid.headers.length === 0) throw sourceChanged("missing-grid-headers");

  const headerIndex = new Map<string, number>();
  for (let idx = 0; idx < grid.headers.length; idx++) {
    const key = normalizeHeader(grid.headers[idx]);
    if (key && !headerIndex.has(key)) headerIndex.set(key, idx);
  }

  const requireCol = (key: string): number => {
    const idx = headerIndex.get(normalizeHeader(key));
    if (idx === undefined) throw sourceChanged(`missing-grid-column:${key}`);
    return idx;
  };

  const colId = requireCol("Id");
  const colRegister = requireCol("Sicil Numarası");
  const colType = requireCol("İzin Türü Adı");
  const colStart = requireCol("Çıkış Tarihi");
  const colEnd = requireCol("İzin Bitiş Tarihi");
  const colDays = requireCol("Gün Sayısı");
  const colStatus = requireCol("Onay Durumu");
  const colRequested = headerIndex.get(normalizeHeader("Talep Tarihi"));
  const maxRequiredCol = Math.max(colId, colRegister, colType, colStart, colEnd, colDays, colStatus);

  if (grid.rows.length === 0) {
    if (!grid.hasEmptyRow) throw sourceChanged("missing-empty-or-data-rows");
    return { records: [], page: { current: 1, totalPages: 1, totalCount: 0 } };
  }

  const records: AnnualLeaveRecord[] = [];
  for (let r = 0; r < grid.rows.length; r++) {
    const cells = grid.rows[r];
    if (cells.length <= maxRequiredCol) throw sourceChanged("truncated-grid-row");
    const cellText = (idx: number) => cells[idx].replace(/\s+/g, " ").trim();

    const rowRegister = cellText(colRegister);
    if (rowRegister !== expected) {
      throw sourceChanged("cross-register-mismatch");
    }

    const id = cellText(colId);
    const leaveType = cellText(colType);
    const startDate = parseKkysDate(cellText(colStart));
    const endDate = parseKkysDate(cellText(colEnd));
    const days = parseKkysNumber(cellText(colDays));
    const statusLabel = cellText(colStatus);
    const requestedDate =
      colRequested !== undefined && colRequested < cells.length
        ? parseKkysDate(cellText(colRequested))
        : null;

    if (!id || !leaveType || !startDate || !endDate || days === null || !statusLabel) {
      throw sourceChanged("invalid-grid-row-fields");
    }

    records.push({
      id,
      leaveType,
      requestedDate,
      startDate,
      endDate,
      days,
      status: classifyLeaveStatus(statusLabel),
      statusLabel,
      isBulkAdjustment: isBulkLeaveAdjustment(startDate, endDate, days),
    });
  }

  const summaryText = parsed.kkysPagerText ?? "";
  const parsedPager = summaryText ? parsePagerSummary(summaryText) : null;
  if (parsedPager) {
    if (parsedPager.current < 1 || parsedPager.totalPages < parsedPager.current || parsedPager.totalCount < records.length) {
      throw sourceChanged("inconsistent-grid-pager");
    }
    return { records, page: parsedPager };
  }

  if (summaryText.trim()) {
    throw sourceChanged("unreadable-grid-pager");
  }

  return {
    records,
    page: { current: 1, totalPages: 1, totalCount: records.length },
  };
}

function collectListForm(html: string, pageUrl: string): { actionUrl: string; fields: URLSearchParams } {
  const parsed = parseHtmlFormAndGrid(html, {
    requireForm: true,
    collectFields: true,
    trackCallbackTargets: false,
    skipEmptyFieldNames: true,
  });
  if (!parsed.foundForm) throw sourceChanged("missing-list-form");

  const fields = new URLSearchParams();
  for (const [name, value] of parsed.entries) {
    fields.append(name, value);
  }

  return {
    actionUrl: readSourceUrl(parsed.formAction || pageUrl, pageUrl).href,
    fields,
  };
}

/** Read-only KKYS (`kkys.trt.net.tr`) annual-leave provider adapter. */
export class KkysProvider extends CachedAnnualLeaveProvider implements AnnualLeaveProvider {
  readonly source = "kkys" as const;

  constructor(deps: AnnualLeaveProviderDeps = {}) {
    super(KKYS_POLICY, deps);
  }

  private async request(
    path: string,
    {
      method = "GET",
      body,
      contentType,
      signal,
      allowLoginPage = false,
      referer,
    }: {
      method?: "GET" | "POST";
      body?: string;
      contentType?: string;
      signal?: AbortSignal;
      allowLoginPage?: boolean;
      referer?: string;
    } = {},
  ): Promise<{ text: string; url: string; status: number }> {
    let url = readSourceUrl(path, this.origin);
    let currentMethod = method;
    let currentBody = body;

    for (let hop = 0; hop < KKYS_POLICY.maxRedirectHops; hop++) {
      const { response, text } = await this.requestRaw(url, {
        method: currentMethod,
        body: currentBody,
        contentType,
        signal,
        referer,
      });

      if (!allowLoginPage && response.status === 401) {
        throw new AnnualLeaveError(ui.annualLeaveErrors.sessionExpired, "LEAVE_SESSION_EXPIRED", 401, {
          sourceStatus: response.status,
          path: url.pathname,
        });
      }

      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location) throw sourceChanged("missing-redirect-location");
        const nextUrl = readSourceUrl(location, url);
        if (nextUrl.origin !== this.origin) throw sourceChanged("cross-origin-redirect");
        if (!allowLoginPage && isLoginPathname(nextUrl.pathname)) {
          throw new AnnualLeaveError(ui.annualLeaveErrors.sessionExpired, "LEAVE_SESSION_EXPIRED", 401, {
            sourceStatus: response.status,
            path: url.pathname,
          });
        }
        url = nextUrl;
        if ([301, 302, 303].includes(response.status)) {
          currentMethod = "GET";
          currentBody = undefined;
        }
        continue;
      }

      if (!allowLoginPage && (isLoginPathname(url.pathname) || (response.ok && isLoginPageHtml(text)))) {
        throw new AnnualLeaveError(ui.annualLeaveErrors.sessionExpired, "LEAVE_SESSION_EXPIRED", 401, {
          sourceStatus: response.status,
          path: url.pathname,
        });
      }

      if (!response.ok) {
        throw new AnnualLeaveError(ui.annualLeaveErrors.unavailable, "LEAVE_UNAVAILABLE", 502, {
          sourceStatus: response.status,
          path: url.pathname,
        });
      }

      return { text, url: url.href, status: response.status };
    }

    throw sourceChanged("too-many-redirects");
  }

  async login(rawUsername: string, rawPassword: string, { signal }: { signal?: AbortSignal } = {}): Promise<void> {
    let username: string | undefined = loginUsername(rawUsername);
    let password: string | undefined = rawPassword;
    try {
      if (!username || !password) {
        throw new AnnualLeaveError(ui.apiErrors.credentialsRequired, "INVALID_INPUT", 400);
      }

      await this.run(async () => {
        this.resetSessionState();
        const loginPage = await this.request(LOGIN_PATH, { allowLoginPage: true, signal });
        const loginForm = parseKkysLoginForm(loginPage.text);

        if (!loginForm.hasLoginForm || !loginForm.hasUsernameInput || !loginForm.hasPasswordInput) {
          throw sourceChanged("login-form-changed");
        }
        if (loginForm.hasCaptchaInput) {
          throw sourceChanged("captcha-required");
        }

        const ldap =
          !loginForm.hasChkLdap ||
          loginForm.chkLdapChecked ||
          CHK_LDAP_SCRIPT_RE.test(loginPage.text);
        const payload = JSON.stringify({
          username,
          password,
          ldap,
          captchacode: null,
        });

        const authResponse = await this.request(LOGIN_API_PATH, {
          method: "POST",
          body: payload,
          contentType: "application/json; charset=utf-8",
          allowLoginPage: true,
          referer: loginPage.url,
          signal,
        });

        let outer: unknown;
        let inner: unknown;
        try {
          outer = JSON.parse(authResponse.text);
          const rawInner = outer && typeof outer === "object" && "d" in outer ? (outer as { d: unknown }).d : null;
          inner = typeof rawInner === "string" ? JSON.parse(rawInner) : null;
        } catch {
          throw sourceChanged("unreadable-login-json");
        }

        if (!inner || typeof inner !== "object" || Array.isArray(inner)) {
          throw sourceChanged("invalid-login-payload");
        }
        const auth = inner as {
          LoggedIn?: unknown;
          SMSLoggedIn?: unknown;
          FaceRecognitionLoggedIn?: unknown;
          GoogleAuthLoggedIn?: unknown;
        };

        if (auth.SMSLoggedIn || auth.FaceRecognitionLoggedIn || auth.GoogleAuthLoggedIn) {
          throw sourceChanged("mfa-required");
        }
        if (auth.LoggedIn !== true) {
          throw new AnnualLeaveError(ui.annualLeaveErrors.authFailed, "LEAVE_AUTH_FAILED", 401);
        }

        const homePage = await this.request(HOME_PATH, { signal });
        const { username: homeUsername, displayName: homeDisplayName } = parseKkysHomeIdentity(homePage.text);

        if (!homeUsername || !homeDisplayName || accountUsername(homeUsername) !== accountUsername(username!)) {
          throw sourceChanged("home-identity-mismatch");
        }
      }, signal);
    } finally {
      username = undefined;
      password = undefined;
    }
  }

  fetchAnnualLeave(options: AnnualLeaveFetchOptions = {}): Promise<AnnualLeaveData> {
    return this.fetchCached(async (signal) => {
      const pairController = new AbortController();
      const pairSignal = AbortSignal.any([signal, pairController.signal]);
      const abortSibling = (error: unknown) => {
        pairController.abort(error);
        throw error;
      };
      const [statusRes, listPageRes] = await Promise.all([
        this.request(LEAVE_STATUS_PATH, { signal: pairSignal }).catch(abortSibling),
        this.request(LEAVE_LIST_PATH, { signal: pairSignal }).catch(abortSibling),
      ]);
      const { registerCode, summary } = parseLeaveStatusHtml(statusRes.text);
      const { actionUrl, fields: baseFields } = collectListForm(listPageRes.text, listPageRes.url);

      const firstFields = new URLSearchParams(baseFields);
      firstFields.set("__CALLBACKID", "myListPage");
      firstFields.set("__CALLBACKPARAM", "c0:GB|20;12|CUSTOMCALLBACK0|;");
      const firstCallbackRes = await this.request(actionUrl, {
        method: "POST",
        body: firstFields.toString(),
        referer: listPageRes.url,
        signal,
      });

      const firstDx = parseDevExpressCallback(firstCallbackRes.text);
      const firstGrid = parseLeaveGridHtml(firstDx.html, registerCode);

      const totalPages = firstGrid.page.totalPages;
      const totalCount = firstGrid.page.totalCount;
      if (totalPages > KKYS_POLICY.maxPages) {
        throw sourceChanged("too-many-leave-pages");
      }

      const recordsById = new Map<string, AnnualLeaveRecord>();
      for (const rec of firstGrid.records) {
        recordsById.set(rec.id, rec);
      }

      let callbackState = firstDx.callbackState;
      for (let pageIndex = 1; pageIndex < totalPages; pageIndex++) {
        const pageFields = new URLSearchParams(baseFields);
        if (callbackState) pageFields.set("myListPage$CallbackState", callbackState);
        pageFields.set("__CALLBACKID", "myListPage");
        pageFields.set("__CALLBACKPARAM", `c0:GB|20;12|PAGERONCLICK3|PN${pageIndex};`);

        const pageRes = await this.request(actionUrl, {
          method: "POST",
          body: pageFields.toString(),
          referer: listPageRes.url,
          signal,
        });
        const pageDx = parseDevExpressCallback(pageRes.text);
        const parsedPage = parseLeaveGridHtml(pageDx.html, registerCode);

        if (parsedPage.page.current !== pageIndex + 1 || parsedPage.page.totalPages !== totalPages) {
          throw sourceChanged("inconsistent-pagination-state");
        }
        for (const rec of parsedPage.records) {
          recordsById.set(rec.id, rec);
        }
        if (pageDx.callbackState) callbackState = pageDx.callbackState;
      }

      if (recordsById.size !== totalCount) {
        throw sourceChanged("incomplete-leave-records");
      }

      const records = [...recordsById.values()].sort(
        (left, right) =>
          right.startDate.localeCompare(left.startDate) ||
          right.endDate.localeCompare(left.endDate) ||
          right.id.localeCompare(left.id),
      );

      return {
        source: "kkys",
        fetchedAt: new Date(this.clock()).toISOString(),
        summary,
        records,
      };
    }, options);
  }
}
