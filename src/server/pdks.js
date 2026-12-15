import { SOURCE_POLICY } from "../domain/rules/source-policy";
import { REPORT_ACCESS, isOwnReport } from "../domain/rules/report-access";
import { accountUsername } from "../domain/rules/account-identity";
import { ui } from "../lib/ui-text.js";
import { isSessionExpired } from "../lib/pdks-failure";
import {
  findUniqueSpanTextByIdSuffix,
  hasPasswordInputOrRedirectScript,
  parseHtmlFormAndGrid,
} from "./html-parse";
import { CookieJar } from "tough-cookie";
import { createHash } from "node:crypto";
import { addDays, dateKey, isDateKey, sourceTimestamp } from "../domain/rules/calendar";

export const PDKS_ORIGIN = SOURCE_POLICY.origin;
export const PASSAGES_PATH =
  "/PizzyKurumWeb/KurumIdare/Raporlar/GecisRaporlari/GenelRaporlar/TarihKisiBazliTumGecisler.aspx";
const LOGIN_PATH = "/PizzyKurumWeb/Giris.aspx";
const PROFILE_PATH = "/PizzyKurumWeb/PizzyMain.aspx";
const REPORT_RECOVERY_COOLDOWN_MS = SOURCE_POLICY.recoveryCooldownMs;
const PASSAGES_GRID = "ASPxRoundPanel1_CBPItems_gridListe";
const PASSAGES_TABLE_SUFFIX = `${PASSAGES_GRID}_DXMainTable`;
const MAX_REPORT_CACHE_ENTRIES = 16;
const MAX_CLOSED_DAY_CACHE_ENTRIES = 180;
const CLOSED_DAY_SAFETY_LAG_DAYS = 2;
const DX_PAGE_INDEX_RE = /dxo\.pageIndex\s*=\s*(\d+)\s*;/;
const DX_PAGE_COUNT_RE = /dxo\.pageCount\s*=\s*(\d+)\s*;/;
const DX_PAGE_ROW_COUNT_RE = /dxo\.pageRowCount\s*=\s*(\d+)\s*;/;
const pdksErrorIdentity = Symbol.for("pofis.pdks-error");

export function deriveAccountKey(origin, username) {
  return createHash("sha256")
    .update(JSON.stringify(["pofis:pofi-account:v1", origin, accountUsername(username)]))
    .digest("hex");
}

export class PdksError extends Error {
  // Session clients survive Next dev module reloads; constructor identity does not.
  static [Symbol.hasInstance](value) {
    return value instanceof Error && value[pdksErrorIdentity] === true;
  }

  constructor(message, code = "SOURCE_ERROR", status = 502, details = {}) {
    super(message);
    Object.defineProperty(this, pdksErrorIdentity, { value: true });
    this.name = "PdksError";
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

function readSourceUrl(value, base) {
  try {
    return new URL(value, base);
  } catch {
    throw new PdksError(ui.sourceErrors.sourceAddressUnreadable, "SOURCE_CHANGED");
  }
}

const CALLBACK_ESCAPES = {
  n: "\n",
  r: "\r",
  t: "\t",
  b: "\b",
  f: "\f",
  "\\": "\\",
  "'": "'",
  '"': '"',
  "/": "/",
  "-": "-",
};
const HEX_4 = /^[0-9a-f]{4}$/i;
const HEX_2 = /^[0-9a-f]{2}$/i;

const STANDALONE_LOCATION_REDIRECT_RE =
  /^\s*(?:window\.)?(?:(?:parent|top|self)\.)?location(?:\.href)?\s*=\s*(['"])([^'"]+)\1\s*;?\s*$/;
const SCRIPT_OPEN_RE = /<script(?=[\s/>]|$)/gi;
const SCRIPT_CLOSE_RE = /<\/script\b/gi;

function hasLoginRedirectCandidate(html) {
  if (!/<script\b/i.test(html) || !/location/i.test(html)) return false;
  SCRIPT_OPEN_RE.lastIndex = 0;
  let openMatch;
  while ((openMatch = SCRIPT_OPEN_RE.exec(html)) !== null) {
    let gt = openMatch.index + 7;
    let quote = 0;
    while (gt < html.length) {
      const ch = html.charCodeAt(gt);
      if (quote !== 0) {
        if (ch === quote) quote = 0;
      } else if (ch === 34 || ch === 39) {
        quote = ch;
      } else if (ch === 62) {
        break;
      }
      gt++;
    }
    if (gt >= html.length) break;
    SCRIPT_CLOSE_RE.lastIndex = gt + 1;
    const closeMatch = SCRIPT_CLOSE_RE.exec(html);
    const body = closeMatch ? html.slice(gt + 1, closeMatch.index) : html.slice(gt + 1);
    if (STANDALONE_LOCATION_REDIRECT_RE.test(body)) return true;
    if (!closeMatch) break;
    SCRIPT_OPEN_RE.lastIndex = closeMatch.index + closeMatch[0].length;
  }
  return false;
}

function isLoginResponse(html, url) {
  const isLoginUrl = (target) =>
    target.origin === url.origin &&
    target.pathname.toLowerCase() === LOGIN_PATH.toLowerCase();
  if (isLoginUrl(url)) return true;
  const maybePassword = /tbPassword/i.test(html) && /<input\b/i.test(html);
  const maybeRedirect = !maybePassword && hasLoginRedirectCandidate(html);
  if (!maybePassword && !maybeRedirect) return false;
  // Expired WebForms sessions return HTTP 200 with a standalone frame redirect.
  return hasPasswordInputOrRedirectScript(html, (scriptBody) => {
    const match = STANDALONE_LOCATION_REDIRECT_RE.exec(scriptBody);
    if (!match) return false;
    try {
      return isLoginUrl(new URL(match[2], url));
    } catch {
      return false;
    }
  });
}

function extractProfileName(html) {
  if (!html.includes("_RPPersonel_LblKisiAdiSoyadi")) return "";
  const { count, text } = findUniqueSpanTextByIdSuffix(
    html,
    "_RPPersonel_LblKisiAdiSoyadi",
  );
  return count === 1 ? text.trim() : "";
}

function resolveDevExpressHiddenFields(entries, primaryScripts, fallbackScripts) {
  let hasEmptyHiddenField = false;
  for (let i = 0; i < entries.length; i++) {
    const [name, value] = entries[i];
    if (name.endsWith("$I") && !value) {
      hasEmptyHiddenField = true;
      break;
    }
  }
  // DevExpress fills hidden field values on submit; the original HTML leaves them empty.
  if (!hasEmptyHiddenField) return;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const [name, value] = entry;
    if (!name.endsWith("$I") || value) continue;
    const id = name.slice(0, -2).replaceAll("$", "_");
    const marker = `new ASPxClientHiddenField('${id}')`;
    const script =
      primaryScripts.find((text) => text.includes(marker)) ??
      fallbackScripts.find((text) => text.includes(marker));
    if (!script) continue;
    const mode =
      /dxo\.properties\s*=\s*\{\s*'dxpmode'\s*:\s*(\d+)\s*\}\s*;/.exec(
        script,
      )?.[1];
    if (mode !== undefined && /'dxpmode'\s*:\s*18/.test(script))
      entry[1] = `12|#|mode|18|${mode.length}|${mode}#`;
    else if (!/dxo\.properties\s*=/.test(script)) entry[1] = "12|#|#";
    else
      throw new PdksError(
        ui.sourceErrors.formStateUnreadable,
        "SOURCE_CHANGED",
      );
  }
}

export function readForm(html, url) {
  const parsed = parseHtmlFormAndGrid(html, {
    requireForm: true,
    collectFields: true,
    trackCallbackTargets: true,
    gridTableMatch: (id) => id.endsWith(PASSAGES_TABLE_SUFFIX),
    pagerMode: "pdks",
  });
  if (!parsed.foundForm)
    throw new PdksError(ui.sourceErrors.formUnreadable, "SOURCE_CHANGED");
  resolveDevExpressHiddenFields(parsed.entries, parsed.inlineScripts, []);
  const fields = new URLSearchParams();
  for (const [name, value] of parsed.entries) {
    fields.append(name, value);
  }
  const targetInfo = {
    idCounts: parsed.idCounts,
    fieldsById: parsed.fieldsById,
    gridCellFieldsById: parsed.gridCellFieldsById,
    hasGridFirstCell: parsed.hasGridFirstCell,
  };
  return {
    parsed,
    initialTarget: targetInfo,
    viewTarget: targetInfo,
    scripts: parsed.inlineScripts,
    fragmentScripts: parsed.inlineScripts,
    inputNames: parsed.inputNames,
    fields,
    url: readSourceUrl(parsed.formAction || url, url).href,
    formAction: parsed.formAction,
    knownTargets: new Map(),
  };
}

// Decode only a DevExpress string literal; never execute source scripts.
export function readCallback(body) {
  const prefix = /^(\d+)\|/.exec(body);
  let validation;
  if (prefix) {
    const length = Number(prefix[1]);
    validation = body.slice(prefix[0].length, prefix[0].length + length);
    body = body.slice(prefix[0].length + length);
  }
  const match = /^\/\*DX\*\/\(\{[^]*?['"]result['"]\s*:\s*(['"])/.exec(body);
  if (!match)
    throw new PdksError(
      ui.sourceErrors.callbackResponseUnreadable,
      "SOURCE_CHANGED",
    );
  const quote = match[1];
  let result = "";
  let start = match[0].length;
  for (let i = start; i < body.length; i++) {
    const char = body[i];
    if (char === quote) {
      result += body.slice(start, i);
      return { html: result, validation };
    }
    if (char !== "\\") continue;
    result += body.slice(start, i);
    const next = body[++i];
    if (Object.hasOwn(CALLBACK_ESCAPES, next)) result += CALLBACK_ESCAPES[next];
    else if (next === "u" || next === "x") {
      const count = next === "u" ? 4 : 2;
      const hex = body.slice(i + 1, i + 1 + count);
      if (!(count === 4 ? HEX_4 : HEX_2).test(hex))
        throw new PdksError(
          ui.sourceErrors.callbackEncodingUnreadable,
          "SOURCE_CHANGED",
        );
      result += String.fromCharCode(parseInt(hex, 16));
      i += count;
    } else
      throw new PdksError(
        ui.sourceErrors.callbackEncodingUnreadable,
        "SOURCE_CHANGED",
      );
    start = i + 1;
  }
  throw new PdksError(
    ui.sourceErrors.callbackResponseIncomplete,
    "SOURCE_CHANGED",
  );
}

async function callback(
  client,
  form,
  id,
  argument,
  grid = false,
  { signal, skipFormUpdate = false } = {},
) {
  const fields = new URLSearchParams(form.fields);
  fields.set("__EVENTTARGET", "");
  fields.set("__EVENTARGUMENT", "");
  fields.set("__CALLBACKID", id.replaceAll("_", "$"));
  fields.set("__CALLBACKPARAM", `c0:${argument}`);
  const response = await client.request(form.url, fields, { signal });
  const result = readCallback(response.html);
  const fragmentParsed = parseHtmlFormAndGrid(result.html, {
    requireForm: false,
    collectFields: !skipFormUpdate,
    trackCallbackTargets: !skipFormUpdate,
    gridTableMatch: (tableId) => tableId.endsWith(PASSAGES_TABLE_SUFFIX),
    pagerMode: "pdks",
  });

  if (skipFormUpdate) {
    return {
      parsed: fragmentParsed,
      initialTarget: form.initialTarget,
      viewTarget: form.viewTarget,
      scripts: form.scripts,
      fragmentScripts: fragmentParsed.inlineScripts,
      inputNames: form.inputNames,
      fields: form.fields,
      url: response.url,
      formAction: form.formAction,
      knownTargets: form.knownTargets,
    };
  }

  const knownTargets = form.knownTargets ?? new Map();
  let previousNames = knownTargets.get(id);
  if (!previousNames) {
    let sourceTarget = form.viewTarget ?? form.initialTarget;
    let targetCount = sourceTarget?.idCounts.get(id) ?? 0;
    if (targetCount === 0 && form.initialTarget && sourceTarget !== form.initialTarget) {
      sourceTarget = form.initialTarget;
      targetCount = sourceTarget.idCounts.get(id) ?? 0;
    }
    if (targetCount !== 1)
      throw new PdksError(ui.sourceErrors.callbackAreaMissing, "SOURCE_CHANGED");
    previousNames =
      (grid && sourceTarget.hasGridFirstCell.has(id)
        ? sourceTarget.gridCellFieldsById.get(id)
        : sourceTarget.fieldsById.get(id)) ?? new Set();
  }

  const fragmentEntries = fragmentParsed.entries;
  resolveDevExpressHiddenFields(
    fragmentEntries,
    fragmentParsed.inlineScripts,
    form.scripts ?? [],
  );
  const nextNames = new Set();
  for (const [name] of fragmentEntries) nextNames.add(name);
  const nextFields = new URLSearchParams();
  for (const [name, value] of form.fields) {
    if (!previousNames.has(name) && !nextNames.has(name)) {
      nextFields.append(name, value);
    }
  }
  for (const [name, value] of fragmentEntries) {
    nextFields.append(name, value);
  }
  if (result.validation && nextFields.has("__EVENTVALIDATION")) {
    nextFields.set("__EVENTVALIDATION", result.validation);
  }

  const nextKnownTargets = new Map(knownTargets);
  nextKnownTargets.set(id, nextNames);
  const formAction = form.formAction ?? "";
  return {
    parsed: fragmentParsed,
    initialTarget: form.initialTarget,
    viewTarget: {
      idCounts: fragmentParsed.idCounts,
      fieldsById: fragmentParsed.fieldsById,
      gridCellFieldsById: fragmentParsed.gridCellFieldsById,
      hasGridFirstCell: fragmentParsed.hasGridFirstCell,
    },
    scripts: form.scripts,
    fragmentScripts: fragmentParsed.inlineScripts,
    inputNames: form.inputNames,
    fields: nextFields,
    url: readSourceUrl(formAction || response.url, response.url).href,
    formAction,
    knownTargets: nextKnownTargets,
  };
}

async function callbackPage(client, form, id, index, options = {}) {
  const name = id.replaceAll("_", "$");
  const command = `8|GOTOPAGE${String(index).length}|${index}`;
  const arg = (key, value) => (value ? `${key}|${value.length};${value};` : "");
  const argument =
    arg("SR", form.fields.get(`${name}$DXSelInput`)) +
    arg("KV", form.fields.get(`${name}$DXKVInput`)) +
    arg("FR", form.fields.get(`${name}$DXFocusedRowInput`)) +
    arg("GB", command);
  return callback(client, form, id, argument, true, options);
}



const normalize = (value) =>
  value
    .toLocaleLowerCase("tr-TR")
    .replaceAll("ı", "i")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");

function column(headers, names) {
  const index = headers.findIndex((header) =>
    names.includes(normalize(header)),
  );
  if (index < 0)
    throw new PdksError(ui.sourceErrors.reportColumnMissing, "SOURCE_CHANGED");
  return index;
}

function parsePassagesFromForm(form) {
  const parsed = form.parsed;
  const grid = parsed?.grid;
  if (!grid)
    throw new PdksError(
      ui.sourceErrors.reportStructureChanged,
      "SOURCE_CHANGED",
    );
  const headers = grid.headers.map((cell) => cell.trim());
  const dateIndex = column(headers, ["tarih"]);
  const directionIndex = column(headers, ["islemturu"]);
  const rows = [];
  for (let i = 0; i < grid.rows.length; i++) {
    const cells = grid.rows[i];
    const match = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}:\d{2}:\d{2})$/.exec(
      (cells[dateIndex] ?? "").trim(),
    );
    if (!match)
      throw new PdksError(
        ui.sourceErrors.reportDateUnreadable,
        "SOURCE_CHANGED",
      );
    const [, day, month, year, time] = match;
    const date = `${year}-${month}-${day}`;
    if (sourceTimestamp(date, time) === null)
      throw new PdksError(
        ui.sourceErrors.reportDateUnreadable,
        "SOURCE_CHANGED",
      );
    const rawDirection = (cells[directionIndex] ?? "").trim();
    let direction;
    if (rawDirection === "Giriş") direction = "in";
    else if (rawDirection === "Çıkış") direction = "out";
    else {
      const sourceDirection = normalize(rawDirection);
      if (sourceDirection === "giris") direction = "in";
      else if (sourceDirection === "cikis") direction = "out";
      else
        throw new PdksError(
          ui.sourceErrors.passageDirectionUnreadable,
          "SOURCE_CHANGED",
        );
    }
    rows.push({ date, time, direction });
  }

  const id = grid.tableId.replace(/_DXMainTable$/, "");
  const bottomId = `${id}_DXPagerBottom`;
  const topId = `${id}_DXPagerTop`;
  const pager = parsed.pagers.find(
    (entry) => entry.id === bottomId || entry.id === topId,
  );
  if (pager) {
    const pagerText = pager.text;
    const match =
      /Page\s+(\d+)\s+of\s+(\d+)\s*\((\d+)\s+items\)/i.exec(pagerText) ||
      /Sayfa\s+(\d+)\s*\/\s*(\d+)\s*\((\d+)\s+öğe\)/i.exec(pagerText);
    if (!match)
      throw new PdksError(
        ui.sourceErrors.reportPagesIncomplete,
        "SOURCE_CHANGED",
      );
    const current = Number(match[1]);
    const pages = Number(match[2]);
    const total = Number(match[3]);
    if (current < 1 || pages < current || total < rows.length)
      throw new PdksError(
        ui.sourceErrors.reportPagesIncomplete,
        "SOURCE_CHANGED",
      );
    return { rows, page: { id, current, pages, total }, form };
  }
  const needle = `new ASPxClientGridView('${id}')`;
  const fragmentScripts = form.fragmentScripts ?? parsed.inlineScripts ?? [];
  let script = fragmentScripts.find((text) => text.includes(needle));
  if (!script && form.scripts && form.scripts !== fragmentScripts) {
    script = form.scripts.find((text) => text.includes(needle));
  }
  const readNumber = (pattern) => {
    const match = pattern.exec(script || "");
    if (!match)
      throw new PdksError(
        ui.sourceErrors.reportPagesIncomplete,
        "SOURCE_CHANGED",
      );
    return Number(match[1]);
  };
  const pageIndex = readNumber(DX_PAGE_INDEX_RE);
  const pages = Math.max(1, readNumber(DX_PAGE_COUNT_RE));
  if (readNumber(DX_PAGE_ROW_COUNT_RE) !== rows.length || pageIndex >= pages)
    throw new PdksError(
      ui.sourceErrors.reportPagesIncomplete,
      "SOURCE_CHANGED",
    );
  return {
    rows,
    page: { id, current: pageIndex + 1, pages, total: null },
    form,
  };
}

export function parsePassages(html, url) {
  return parsePassagesFromForm(readForm(html, url));
}

function dateFields(form, from, to) {
  const fields = new URLSearchParams(form.fields);
  for (const [suffix, iso] of [
    ["deTarihBaslangic", from],
    ["deTarihBitis", to],
  ]) {
    const name = [...fields.keys()].find((key) => key.endsWith(`$${suffix}`));
    if (!name)
      throw new PdksError(
        ui.sourceErrors.dateFilterUnreadable,
        "SOURCE_CHANGED",
      );
    const [year, month, day] = iso.split("-");
    fields.set(name, `${day}.${month}.${year}`);
    fields.set(
      `${name.replaceAll("$", "_")}_Raw`,
      String(Date.UTC(Number(year), Number(month) - 1, Number(day))),
    );
  }
  return fields;
}

export class PdksClient {
  constructor({
    origin = PDKS_ORIGIN,
    fetchImpl = fetch,
    clock = Date.now,
  } = {}) {
    this.origin = origin;
    this.fetchImpl = fetchImpl;
    this.clock = clock;
    this.jar = new CookieJar();
    this.self = null;
    this.queue = Promise.resolve();
    this.lastRequestAt = this.clock();
    this._dirtyVersion = 0;
    this._savedDirtyVersion = 0;
    this.closedDaysCache = new Map();
  }

  clearCaches() {
    this.reportCacheMap?.clear();
    this.reportCache = undefined;
    this.closedDaysCache.clear();
  }

  _setClosedDay(date, passages, fetchedAt, fetchedAtMs) {
    this.closedDaysCache.delete(date);
    while (this.closedDaysCache.size >= MAX_CLOSED_DAY_CACHE_ENTRIES) {
      const oldest = this.closedDaysCache.keys().next().value;
      if (oldest === undefined) break;
      this.closedDaysCache.delete(oldest);
    }
    this.closedDaysCache.set(date, { passages, fetchedAt, fetchedAtMs });
  }

  _touchClosedDay(date) {
    const entry = this.closedDaysCache.get(date);
    if (!entry) return undefined;
    this.closedDaysCache.delete(date);
    this.closedDaysCache.set(date, entry);
    return entry;
  }

  _collectDateRange(from, to) {
    if (!isDateKey(from) || !isDateKey(to) || from > to) return null;
    const span =
      Math.round(
        (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
          86_400_000,
      ) + 1;
    if (span <= 0 || span > MAX_CLOSED_DAY_CACHE_ENTRIES) return null;
    const dates = new Array(span);
    let cursor = from;
    for (let i = 0; i < span; i++) {
      dates[i] = cursor;
      cursor = addDays(cursor, 1);
    }
    return dates;
  }

  run(action, signal) {
    if (signal?.aborted) return Promise.reject(signal.reason);
    let removeAbortListener;
    const abortPromise = signal
      ? new Promise((_, reject) => {
          const onAbort = () => reject(signal.reason);
          signal.addEventListener("abort", onAbort, { once: true });
          removeAbortListener = () => signal.removeEventListener("abort", onAbort);
        })
      : null;
    const flushState = async () => {
      const version = this._dirtyVersion;
      if (version === this._savedDirtyVersion) return;
      await this.onStateChange?.();
      this._savedDirtyVersion = Math.max(this._savedDirtyVersion, version);
    };
    const result = this.queue
      .then(() => {
        signal?.throwIfAborted();
        return action();
      })
      .then(
        async (value) => {
          await flushState();
          return value;
        },
        async (error) => {
          try {
            await flushState();
          } catch {
            // The persistence hook logs its failure; preserve the original action error.
          }
          throw error;
        },
      );
    this.queue = result.catch(() => {});
    if (!abortPromise) return result;
    result.catch(() => {});
    return Promise.race([result, abortPromise]).finally(() => removeAbortListener?.());
  }

  async request(path, fields, { signal, probeSession = true } = {}) {
    if (this.signal)
      signal = signal ? AbortSignal.any([signal, this.signal]) : this.signal;
    let url = new URL(path, this.origin);
    const loginRequest = url.pathname.toLowerCase().endsWith("/giris.aspx");
    const sessionCheck =
      url.pathname.toLowerCase() === PROFILE_PATH.toLowerCase();
    let method = fields ? "POST" : "GET";
    let body = fields?.toString();
    let persistenceError;
    for (let hop = 0; hop < SOURCE_POLICY.maxRedirectHops; hop++) {
      if (
        url.origin !== this.origin ||
        !url.pathname.toLowerCase().startsWith("/pizzykurumweb/")
      )
        throw new PdksError(
          ui.sourceErrors.unexpectedRedirect,
          "SOURCE_CHANGED",
        );
      let response;
      let html;
      const cookie = await this.jar.getCookieString(url.href);
      signal?.throwIfAborted();
      this.lastRequestAt = this.clock();
      ++this._dirtyVersion;
      this.onRequest?.();
      try {
        response = await this.fetchImpl(url, {
          method,
          body,
          redirect: "manual",
          signal: signal
            ? AbortSignal.any([
                signal,
                AbortSignal.timeout(SOURCE_POLICY.requestTimeoutMs),
              ])
            : AbortSignal.timeout(SOURCE_POLICY.requestTimeoutMs),
          headers: {
            Cookie: cookie,
            ...(fields && {
              "Content-Type": "application/x-www-form-urlencoded",
              Origin: this.origin,
              Referer: url.href,
            }),
          },
        });
        html = await response.text();
      } catch (error) {
        if (signal?.aborted) throw signal.reason;
        // Bun exposes transport codes directly; Node fetch uses Error.cause.
        const causeCode = error.code ?? error.cause?.code;
        throw new PdksError(
          ui.sourceErrors.connectionFailed,
          "CONNECTION_FAILED",
          502,
          {
            method,
            path: url.pathname,
            diagnostic:
              causeCode === "ENOTFOUND"
                ? ui.sourceErrors.connectionNameUnresolved
                : error.name === "TimeoutError"
                ? ui.sourceErrors.connectionTimeout
                : ui.sourceErrors.connectionUnavailable,
            causeCode: [
              "ENOTFOUND",
              "ECONNREFUSED",
              "ECONNRESET",
              "ETIMEDOUT",
              "CERT_HAS_EXPIRED",
              "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
            ].includes(causeCode)
              ? causeCode
              : undefined,
          },
        );
      }
      const cookies = response.headers.getSetCookie();
      for (const cookie of cookies) await this.jar.setCookie(cookie, url.href);
      if (cookies.length) {
        const cookieVersion = ++this._dirtyVersion;
        try {
          await this.onStateChange?.();
          this._savedDirtyVersion = Math.max(this._savedDirtyVersion, cookieVersion);
        } catch (error) {
          // Classify the source response before surfacing a secondary disk error.
          persistenceError ||= error;
        }
      }
      if (!loginRequest && response.status === 401)
        throw new PdksError(
          ui.sourceErrors.sessionExpired,
          "SESSION_EXPIRED",
          401,
          { sourceStatus: response.status, method, path: url.pathname },
        );
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location)
          throw new PdksError(
            ui.sourceErrors.redirectAddressMissing,
            "SOURCE_CHANGED",
          );
        url = readSourceUrl(location, url);
        if ([301, 302, 303].includes(response.status)) {
          method = "GET";
          body = undefined;
        }
        continue;
      }

      if (response.ok && !loginRequest && isLoginResponse(html, url))
        throw new PdksError(
          ui.sourceErrors.sessionExpired,
          "SESSION_EXPIRED",
          401,
          { sourceStatus: response.status, method, path: url.pathname },
        );
      if (!response.ok) {
        const diagnostic =
          /Invalid postback or callback argument|Validation of viewstate MAC failed|Invalid viewstate|Input string was not in a correct format|ArgumentOutOfRangeException|ArgumentException|FormatException|NullReferenceException/i.exec(
            html,
          )?.[0] || "unclassified";
        let stage = "open-report";
        if (loginRequest) stage = "login";
        if (sessionCheck) stage = "check-session";
        if (fields && !loginRequest) {
          stage = this.postbackStage(fields);
        }
        const details = {
          sourceStatus: response.status,
          stage,
          method,
          path: url.pathname,
          diagnostic:
            diagnostic === "unclassified"
              ? ui.sourceErrors.unknownException
              : diagnostic,
        };
        const retryAfter = response.headers.get("retry-after");
        if (retryAfter !== null) {
          const delay = /^\d+$/.test(retryAfter)
            ? Number(retryAfter) * 1000
            : Date.parse(retryAfter) - this.clock();
          details.retryAfterMs = Number.isFinite(delay)
            ? Math.max(0, delay)
            : 0;
        }
        if (
          probeSession &&
          !loginRequest &&
          !sessionCheck &&
          response.status === 500
        ) {
          try {
            details.sessionCheckStatus = await this.checkSession(signal);
            details.sessionCheck = "active";
          } catch (error) {
            details.sessionCheck = "unverified";
            details.sessionCheckCode = error.code || error.name;
            if (error.details?.sourceStatus)
              details.sessionCheckStatus = error.details.sourceStatus;
            if (error instanceof PdksError && isSessionExpired(error))
              throw new PdksError(
                ui.sourceErrors.sessionExpired,
                "SESSION_EXPIRED",
                401,
                {
                  ...details,
                  sessionCheck: "expired",
                  diagnostic: ui.sourceErrors.sessionExpired,
                },
              );
            // An inconclusive check preserves the original report failure.
          }
        }
        console.error(
          ui.serverDiagnostics.pdksUpstreamFailure,
          stage,
          response.status,
          diagnostic,
          { ...details },
        );
        throw new PdksError(
          ui.sourceErrors.httpFailure(response.status),
          "SOURCE_ERROR",
          502,
          details,
        );
      }
      if (persistenceError) throw persistenceError;
      return { html, url: url.href, status: response.status };
    }
    throw new PdksError(ui.sourceErrors.redirectFailed, "SOURCE_CHANGED");
  }

  async checkSession(signal) {
    const page = await this.request(PROFILE_PATH, undefined, { signal });
    const name = extractProfileName(page.html);
    if (!name || !this.self?.name || name !== this.self.name)
      throw new PdksError(
        ui.sourceErrors.selfReportUnverified,
        "SOURCE_CHANGED",
        502,
        { sourceStatus: page.status },
      );
    return page.status;
  }

  async openReport(path, signal) {
    try {
      return await this.request(path, undefined, { signal });
    } catch (error) {
      if (
        !(error instanceof PdksError) ||
        error.code !== "SOURCE_ERROR" ||
        error.details.sourceStatus !== 500 ||
        error.details.method !== "GET" ||
        error.details.sessionCheck !== "active" ||
        error.details.retryAfterMs !== undefined ||
        this.clock() < (this.reportRecoveryAfter || 0)
      )
        throw error;
      this.reportRecoveryAfter = this.clock() + REPORT_RECOVERY_COOLDOWN_MS;
      try {
        return await this.request(path, undefined, { signal, probeSession: false });
      } catch (retryError) {
        if (retryError instanceof PdksError) {
          retryError.details.recoveryAttempts = 1;
          if (!isSessionExpired(retryError)) {
            retryError.details.sessionCheck = error.details.sessionCheck;
            retryError.details.sessionCheckStatus =
              error.details.sessionCheckStatus;
          }
        }
        throw retryError;
      }
    }
  }

  async verify() {
    try {
      await this.personalProfile();
    } catch (error) {
      if (error instanceof PdksError && isSessionExpired(error))
        throw new PdksError(ui.sourceErrors.authFailed, "AUTH_FAILED", 401);
      throw error;
    }
  }

  async login(username, password) {
    this.self = null;
    this.clearCaches();
    const page = await this.request(LOGIN_PATH);
    const form = readForm(page.html, page.url);
    form.fields.set("tbUserName", username);
    form.fields.set("tbPassword", password);
    form.fields.set("__CALLBACKID", "CbpLogin");
    form.fields.set("__CALLBACKPARAM", "c0:login");
    try {
      await this.request(form.url, form.fields);
      await this.verify();
      this.self.accountKey = deriveAccountKey(this.origin, username);
    } finally {
      form.fields.delete("tbUserName");
      form.fields.delete("tbPassword");
      username = undefined;
      password = undefined;
    }
  }

  async personalProfile(signal) {
    if (this.self?.name) return this.self;
    const main = await this.request(PROFILE_PATH, undefined, { signal });
    const name = extractProfileName(main.html);
    if (!name)
      throw new PdksError(
        ui.sourceErrors.selfReportUnverified,
        "SOURCE_CHANGED",
      );
    this.self = {
      id: REPORT_ACCESS.person,
      name,
      unit: "",
      title: "",
    };
    return this.self;
  }

  postbackStage(fields) {
    const argument = fields.get("__CALLBACKPARAM");
    if (argument === "c0:List")
      return "report-submit";
    if (argument?.includes("8|GOTOPAGE"))
      return "pagination";
    return "postback";
  }

  report(id, from, to, { signal, bypassCache = false, clone = true } = {}) {
    if (!isOwnReport(id))
      return Promise.reject(
        new PdksError(ui.apiErrors.invalidPerson, "INVALID_INPUT", 400),
      );
    if (signal?.aborted) return Promise.reject(signal.reason);
    const maybeClone = (value) => (clone ? structuredClone(value) : value);
    const now = this.clock();
    const today = dateKey(now);
    const closedCutoff = addDays(today, -CLOSED_DAY_SAFETY_LAG_DAYS);
    const dates = this._collectDateRange(from, to);
    const key = JSON.stringify([id, from, to, today]);

    if (!bypassCache) {
      const cached = this.reportCacheMap?.get(key);
      if (cached) {
        if (cached.expiresAt > now) {
          this.reportCacheMap.delete(key);
          this.reportCacheMap.set(key, cached);
          this.reportCache = cached;
          return Promise.resolve(maybeClone(cached.value));
        }
        this.reportCacheMap.delete(key);
      } else if (this.reportCache?.key === key && this.reportCache.expiresAt > now) {
        return Promise.resolve(maybeClone(this.reportCache.value));
      }

      if (
        this.self?.name &&
        dates &&
        to <= closedCutoff &&
        dates.every((d) => this.closedDaysCache.has(d))
      ) {
        const passages = [];
        let maxFetchedAtMs = -1;
        let maxFetchedAt = new Date(now).toISOString();
        for (let i = 0; i < dates.length; i++) {
          const entry = this._touchClosedDay(dates[i]);
          if (entry.passages.length > 0) passages.push(...entry.passages);
          if (entry.fetchedAtMs > maxFetchedAtMs) {
            maxFetchedAtMs = entry.fetchedAtMs;
            maxFetchedAt = entry.fetchedAt;
          }
        }
        return Promise.resolve(
          maybeClone({
            person: {
              id,
              name: this.self.name,
              unit: this.self.unit,
              title: this.self.title,
            },
            from,
            to,
            passages,
            fetchedAt: maxFetchedAt,
          }),
        );
      }
    }

    const pendingKey = bypassCache ? `bypass:${key}` : key;
    const pending = (this.pendingReports ||= new Map());
    let entry = pending.get(pendingKey);
    if (!entry) {
      const controller = new AbortController();
      const promise = this.run(async () => {
        const runToday = dateKey(this.clock());
        const runClosedCutoff = addDays(runToday, -CLOSED_DAY_SAFETY_LAG_DAYS);
        const person = await this.personalProfile(controller.signal);
        let fetchFrom = from;
        let fetchTo = to;
        if (!bypassCache && dates) {
          let firstMissing = null;
          let lastMissing = null;
          for (let i = 0; i < dates.length; i++) {
            const d = dates[i];
            if (d > runClosedCutoff || !this.closedDaysCache.has(d)) {
              if (firstMissing === null) firstMissing = d;
              lastMissing = d;
            }
          }
          fetchFrom = firstMissing;
          fetchTo = lastMissing;
        }

        let passages;
        let fresh = [];
        let assembledFromCacheOnly = false;
        let cacheOnlyFetchedAt = "";
        if (fetchFrom === null || fetchTo === null) {
          assembledFromCacheOnly = true;
          passages = [];
          let maxFetchedAtMs = -1;
          for (let i = 0; i < dates.length; i++) {
            const cachedDay = this._touchClosedDay(dates[i]);
            if (cachedDay?.passages.length) passages.push(...cachedDay.passages);
            if (cachedDay && cachedDay.fetchedAtMs > maxFetchedAtMs) {
              maxFetchedAtMs = cachedDay.fetchedAtMs;
              cacheOnlyFetchedAt = cachedDay.fetchedAt;
            }
          }
        } else {
          fresh = await this.personalPassages(fetchFrom, fetchTo, controller.signal);
          if (!dates || (fetchFrom === from && fetchTo === to)) {
            passages = fresh;
          } else {
            passages = [];
            let insertedFresh = false;
            for (let i = 0; i < dates.length; i++) {
              const d = dates[i];
              if (d < fetchFrom || d > fetchTo) {
                const cachedDay = this._touchClosedDay(d);
                if (cachedDay?.passages.length) passages.push(...cachedDay.passages);
              } else if (!insertedFresh) {
                insertedFresh = true;
                if (fresh.length) passages.push(...fresh);
              }
            }
          }
        }

        const completedAtMs = this.clock();
        const fetchedAt =
          assembledFromCacheOnly && cacheOnlyFetchedAt
            ? cacheOnlyFetchedAt
            : new Date(completedAtMs).toISOString();
        const value = {
          person: {
            id,
            name: person.name,
            unit: person.unit,
            title: person.title,
          },
          from,
          to,
          passages,
          fetchedAt,
        };
        return {
          value,
          fetchFrom,
          fetchTo,
          fresh,
          closedCutoff: runClosedCutoff,
          completedAtMs,
          assembledFromCacheOnly,
        };
      }, controller.signal)
        .then((outcome) => {
          if (!this.signal?.aborted && !controller.signal.aborted) {
            const nowAfter = this.clock();
            if (!outcome.assembledFromCacheOnly) {
              const cacheEntry = {
                key,
                expiresAt: nowAfter + SOURCE_POLICY.reportCacheMs,
                value: outcome.value,
              };
              const map = (this.reportCacheMap ||= new Map());
              if (bypassCache) {
                map.clear();
                this.reportCache = undefined;
                this.closedDaysCache.clear();
              } else {
                for (const [k, item] of map) {
                  if (item.expiresAt <= nowAfter) map.delete(k);
                }
              }
              map.delete(key);
              if (map.size >= MAX_REPORT_CACHE_ENTRIES) {
                const oldest = map.keys().next().value;
                if (oldest !== undefined) map.delete(oldest);
              }
              map.set(key, cacheEntry);
              this.reportCache = cacheEntry;
            }

            if (
              outcome.fetchFrom !== null &&
              outcome.fetchTo !== null &&
              outcome.fetchFrom <= outcome.closedCutoff
            ) {
              const storeEnd =
                outcome.fetchTo < outcome.closedCutoff
                  ? outcome.fetchTo
                  : outcome.closedCutoff;
              const storeDates = this._collectDateRange(
                outcome.fetchFrom,
                storeEnd,
              );
              if (storeDates) {
                const grouped = new Map();
                for (let i = 0; i < outcome.fresh.length; i++) {
                  const row = outcome.fresh[i];
                  if (row.date < outcome.fetchFrom || row.date > storeEnd) continue;
                  let list = grouped.get(row.date);
                  if (!list) {
                    list = [];
                    grouped.set(row.date, list);
                  }
                  list.push(row);
                }
                for (let i = 0; i < storeDates.length; i++) {
                  const d = storeDates[i];
                  this._setClosedDay(
                    d,
                    grouped.get(d) ?? [],
                    outcome.value.fetchedAt,
                    outcome.completedAtMs,
                  );
                }
              }
            }
          }
          return outcome.value;
        })
        .finally(() => {
          if (pending.get(pendingKey) === entry) pending.delete(pendingKey);
        });
      promise.catch(() => {});
      entry = { promise, controller, subscribers: 0 };
      pending.set(pendingKey, entry);
    }
    entry.subscribers++;
    if (!signal) {
      return entry.promise.then((value) => maybeClone(value));
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const onAbort = () => {
        if (settled) return;
        settled = true;
        entry.subscribers--;
        if (entry.subscribers <= 0) {
          if (pending.get(pendingKey) === entry) pending.delete(pendingKey);
          entry.controller.abort(signal.reason);
        }
        reject(signal.reason);
      };
      signal.addEventListener("abort", onAbort, { once: true });
      entry.promise.then(
        (value) => {
          if (settled) return;
          settled = true;
          signal.removeEventListener("abort", onAbort);
          resolve(maybeClone(value));
        },
        (error) => {
          if (settled) return;
          settled = true;
          signal.removeEventListener("abort", onAbort);
          reject(error);
        },
      );
    });
  }

  async personalPassages(from, to, signal) {
    const page = await this.openReport(PASSAGES_PATH, signal);
    const form = readForm(page.html, page.url);
    if (
      new URL(form.url).pathname !==
      new URL(PASSAGES_PATH, this.origin).pathname
    )
      throw new PdksError(
        ui.sourceErrors.reportStructureChanged,
        "SOURCE_CHANGED",
      );
    const fields = dateFields(form, from, to);
    const prefix =
      "ctl00$ContentPlaceHolder1$RpFiltrelemeKurallari$FLSonGecisler";
    if (!form.inputNames.has(`${prefix}$btnGoruntule`) || !fields.has(`${prefix}$cbTumIslemNoktalari`))
      throw new PdksError(
        ui.sourceErrors.reportButtonUnreadable,
        "SOURCE_CHANGED",
      );
    for (const [control, value, raw] of [
      ["teBaslangic", "00:00", Date.UTC(1900, 0, 1)],
      ["teBitis", "23:59", Date.UTC(1900, 0, 1, 23, 59)],
    ]) {
      const name = `${prefix}$${control}`;
      if (!fields.has(name))
        throw new PdksError(
          ui.sourceErrors.dateFilterUnreadable,
          "SOURCE_CHANGED",
        );
      fields.set(name, value);
      fields.set(`${name.replaceAll("$", "_")}_Raw`, String(raw));
    }
    fields.set(`${prefix}$cbTumIslemNoktalari`, "C");
    const panel = "ctl00_ContentPlaceHolder1_ASPxRoundPanel1_CBPItems";
    let current = await callback(this, { ...form, fields }, panel, "List", false, { signal });
    let result = parsePassagesFromForm(current);
    if (result.page.current !== 1)
      throw new PdksError(
        ui.sourceErrors.reportNextPageUnreadable,
        "SOURCE_CHANGED",
        502,
        {
          stage: "passages-list",
          diagnostic: `Beklenen ilk sayfa 1; gelen sayfa ${result.page.current}/${result.page.pages}.`,
        },
      );
    const rows = [...result.rows];
    const count = result.page.pages;
    const gridId = result.page.id;
    const total = result.page.total;
    if (count > SOURCE_POLICY.maxPages)
      throw new PdksError(ui.sourceErrors.tooManyRows, "TOO_MANY_RESULTS", 400);
    for (let index = 1; index < count; index++) {
      current = await callbackPage(this, result.form, result.page.id, index, {
        signal,
        skipFormUpdate: index === count - 1,
      });
      result = parsePassagesFromForm(current);
      if (
        result.page.current !== index + 1 ||
        result.page.pages !== count ||
        result.page.id !== gridId ||
        result.page.total !== total
      )
        throw new PdksError(
          ui.sourceErrors.reportNextPageUnreadable,
          "SOURCE_CHANGED",
          502,
          {
            stage: "passages-pagination",
            diagnostic: `Beklenen sayfa ${index + 1}/${count}; gelen sayfa ${result.page.current}/${result.page.pages}.`,
          },
        );
      rows.push(...result.rows);
    }
    if (result.page.total !== null && rows.length !== result.page.total)
      throw new PdksError(
        ui.sourceErrors.reportPagesIncomplete,
        "SOURCE_CHANGED",
      );
    if (rows.some((row) => row.date < from || row.date > to))
      throw new PdksError(
        ui.sourceErrors.dateRangeNotApplied,
        "SOURCE_CHANGED",
      );
    return rows.sort((a, b) =>
      a.date < b.date ? -1 : a.date > b.date ? 1 : a.time < b.time ? -1 : a.time > b.time ? 1 : 0,
    );
  }
}
