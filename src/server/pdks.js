import { SOURCE_POLICY } from "../domain/rules/source-policy";
import { REPORT_ACCESS, isOwnReport } from "../domain/rules/report-access";
import { accountUsername } from "../domain/rules/account-identity";
import { ui } from "../lib/ui-text.js";
import { isSessionExpired } from "../lib/pdks-failure";
import { load } from "cheerio";
import { CookieJar } from "tough-cookie";
import { createHash } from "node:crypto";
import { dateKey, sourceTimestamp } from "../domain/rules/calendar";

export const PDKS_ORIGIN = SOURCE_POLICY.origin;
export const PASSAGES_PATH =
  "/PizzyKurumWeb/KurumIdare/Raporlar/GecisRaporlari/GenelRaporlar/TarihKisiBazliTumGecisler.aspx";
const LOGIN_PATH = "/PizzyKurumWeb/Giris.aspx";
const PROFILE_PATH = "/PizzyKurumWeb/PizzyMain.aspx";
const REPORT_RECOVERY_COOLDOWN_MS = SOURCE_POLICY.recoveryCooldownMs;
const PASSAGES_GRID = "ASPxRoundPanel1_CBPItems_gridListe";
const pdksErrorIdentity = Symbol.for("pofis.pdks-error");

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

function hasLoginRedirectCandidate(html) {
  if (!/<script\b/i.test(html) || !/location/i.test(html)) return false;
  const lower = html.toLowerCase();
  let pos = 0;
  while ((pos = lower.indexOf("<script", pos)) !== -1) {
    const after = lower.charCodeAt(pos + 7);
    if (
      !Number.isNaN(after) &&
      after !== 62 &&
      after !== 47 &&
      after !== 32 &&
      after !== 9 &&
      after !== 10 &&
      after !== 13
    ) {
      pos += 7;
      continue;
    }
    let gt = pos + 7;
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
    const endTag = lower.indexOf("</script", gt + 1);
    const body =
      endTag === -1 ? html.slice(gt + 1) : html.slice(gt + 1, endTag);
    if (STANDALONE_LOCATION_REDIRECT_RE.test(body)) return true;
    if (endTag === -1) break;
    pos = endTag + 9;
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
  const $ = load(html);
  if ($('input[name="tbPassword"], input[name$="$tbPassword"]').length)
    return true;
  // Expired WebForms sessions return HTTP 200 with a standalone frame redirect.
  return $("script:not([src])")
    .toArray()
    .some((script) => {
      const match = STANDALONE_LOCATION_REDIRECT_RE.exec($(script).text());
      if (!match) return false;
      try {
        return isLoginUrl(new URL(match[2], url));
      } catch {
        return false;
      }
    });
}

const PROFILE_SPAN_RE =
  /<span\b[^>]*\bid=(["'])([^"']*_RPPersonel_LblKisiAdiSoyadi)\1[^>]*>([\s\S]*?)<\/span>/gi;

function extractProfileName(html) {
  if (!html.includes("_RPPersonel_LblKisiAdiSoyadi")) return "";
  if (html.split("_RPPersonel_LblKisiAdiSoyadi").length === 2) {
    PROFILE_SPAN_RE.lastIndex = 0;
    const match = PROFILE_SPAN_RE.exec(html);
    if (match && !PROFILE_SPAN_RE.exec(html)) {
      const body = match[3];
      if (!body.includes("<") && !body.includes("&")) return body.trim();
    }
  }
  const $ = load(html);
  const names = $('span[id$="_RPPersonel_LblKisiAdiSoyadi"]');
  return names.length === 1 ? names.text().trim() : "";
}

function inlineScripts($) {
  return $("script:not([src])")
    .map((_, script) => $(script).text())
    .get();
}

function collectFieldNames($, root) {
  const names = new Set();
  root.find("input[name], select[name], textarea[name]").each((_, element) => {
    const attribs = element.attribs ?? {};
    const type = (attribs.type || "").toLowerCase();
    if (
      "disabled" in attribs ||
      ["submit", "button", "image", "file", "reset"].includes(type)
    )
      return;
    if ((type === "checkbox" || type === "radio") && !("checked" in attribs))
      return;
    const name = attribs.name;
    if (name !== undefined) names.add(name);
  });
  return names;
}

function collectFormFields($, root, fallback = null) {
  const entries = [];
  let hasEmptyHiddenField = false;
  root.find("input[name], select[name], textarea[name]").each((_, element) => {
    const attribs = element.attribs ?? {};
    const type = (attribs.type || "").toLowerCase();
    if (
      "disabled" in attribs ||
      ["submit", "button", "image", "file", "reset"].includes(type)
    )
      return;
    if ((type === "checkbox" || type === "radio") && !("checked" in attribs))
      return;
    const name = attribs.name;
    if (name === undefined) return;
    const value =
      element.name === "input"
        ? (attribs.value ??
          (type === "checkbox" || type === "radio" ? "on" : ""))
        : $(element).val();
    for (const item of Array.isArray(value) ? value : [value ?? ""]) {
      entries.push([name, item]);
      if (name.endsWith("$I") && !item) hasEmptyHiddenField = true;
    }
  });
  // DevExpress fills hidden field values on submit; the original HTML leaves them empty.
  if (hasEmptyHiddenField) {
    const scripts = [...inlineScripts($)];
    if (fallback?.$ && fallback.$ !== $) {
      scripts.push(...(fallback.scripts ??= inlineScripts(fallback.$)));
    }
    for (const entry of entries) {
      const [name, value] = entry;
      if (!name.endsWith("$I") || value) continue;
      const id = name.slice(0, -2).replaceAll("$", "_");
      const script = scripts.find((text) =>
        text.includes(`new ASPxClientHiddenField('${id}')`),
      );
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
  return entries;
}

function extractForm($, url) {
  const form = $("form").first();
  if (!form.length)
    throw new PdksError(ui.sourceErrors.formUnreadable, "SOURCE_CHANGED");
  const fields = new URLSearchParams();
  for (const [name, value] of collectFormFields($, form)) {
    fields.append(name, value);
  }
  const formAction = form.attr("action") || "";
  return {
    $,
    view$: $,
    scripts: null,
    fields,
    url: readSourceUrl(formAction || url, url).href,
    formAction,
    knownTargets: new Map(),
  };
}

export function readForm(html, url) {
  return extractForm(load(html), url);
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
  const fragment$ = load(result.html);

  if (skipFormUpdate) {
    return {
      $: form.$,
      view$: fragment$,
      scripts: form.scripts,
      fields: form.fields,
      url: response.url,
      formAction: form.formAction,
      knownTargets: form.knownTargets,
    };
  }

  const knownTargets = form.knownTargets ?? new Map();
  let previousNames = knownTargets.get(id);
  if (!previousNames) {
    let target$ = form.view$ ?? form.$;
    let target = target$(`[id="${id}"]`);
    if (target.length === 0 && form.$ && target$ !== form.$) {
      target$ = form.$;
      target = target$(`[id="${id}"]`);
    }
    if (target.length !== 1)
      throw new PdksError(ui.sourceErrors.callbackAreaMissing, "SOURCE_CHANGED");
    let scope = target;
    if (grid) {
      const cell = target
        .children("tbody")
        .children("tr")
        .first()
        .children("td")
        .first();
      if (cell.length) scope = cell;
    }
    previousNames = collectFieldNames(target$, scope);
  }

  const fragmentEntries = collectFormFields(fragment$, fragment$.root(), form);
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
  const formAction =
    form.formAction ?? (form.$("form").first().attr("action") || "");
  return {
    $: form.$,
    view$: fragment$,
    scripts: form.scripts,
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

function tableFor($, suffix) {
  const table = $(`table[id$="${suffix}_DXMainTable"]`).first();
  if (!table.length)
    throw new PdksError(
      ui.sourceErrors.reportStructureChanged,
      "SOURCE_CHANGED",
    );
  return table;
}

function headersFor($, table) {
  return table
    .find('tr[id*="DXHeadersRow"]')
    .first()
    .children("td, th")
    .map((_, cell) => $(cell).text().trim())
    .get();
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

function nodeText(node) {
  if (!node) return "";
  if (node.type === "text") return node.data || "";
  const children = node.children;
  if (!children?.length) return "";
  let text = "";
  for (let i = 0; i < children.length; i++) text += nodeText(children[i]);
  return text;
}

function parsePassagesFromForm(form) {
  const $ = form.view$ ?? form.$;
  const table = tableFor($, PASSAGES_GRID);
  const headers = headersFor($, table);
  const dateIndex = column(headers, ["tarih"]);
  const directionIndex = column(headers, ["islemturu"]);
  const dataRows = table.find('tr[id*="DXDataRow"]');
  const rows = [];
  for (let i = 0; i < dataRows.length; i++) {
    const children = dataRows[i].children || [];
    const cells = [];
    for (let j = 0; j < children.length; j++) {
      const child = children[j];
      if (child.type === "tag" && child.name === "td") cells.push(child);
    }
    const match = /^(\d{2})\.(\d{2})\.(\d{4}) (\d{2}:\d{2}:\d{2})$/.exec(
      nodeText(cells[dateIndex]).trim(),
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
    const rawDirection = nodeText(cells[directionIndex]).trim();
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

  const id = table.attr("id").replace(/_DXMainTable$/, "");
  const pager = $(
    `[id="${id}_DXPagerBottom"], [id="${id}_DXPagerTop"]`,
  ).first();
  if (pager.length) {
    const pagerText = pager.text();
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
  let script = $("script:not([src])")
    .map((_, node) => $(node).text())
    .get()
    .find((text) => text.includes(needle));
  if (!script && form.$ && form.$ !== $) {
    script = form
      .$("script:not([src])")
      .map((_, node) => form.$(node).text())
      .get()
      .find((text) => text.includes(needle));
  }
  const readNumber = (name) => {
    const match = new RegExp(`dxo\\.${name}\\s*=\\s*(\\d+)\\s*;`).exec(
      script || "",
    );
    if (!match)
      throw new PdksError(
        ui.sourceErrors.reportPagesIncomplete,
        "SOURCE_CHANGED",
      );
    return Number(match[1]);
  };
  const pageIndex = readNumber("pageIndex");
  const pages = Math.max(1, readNumber("pageCount"));
  if (readNumber("pageRowCount") !== rows.length || pageIndex >= pages)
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
    const page = await this.request(LOGIN_PATH);
    const form = readForm(page.html, page.url);
    form.fields.set("tbUserName", username);
    form.fields.set("tbPassword", password);
    form.fields.set("__CALLBACKID", "CbpLogin");
    form.fields.set("__CALLBACKPARAM", "c0:login");
    try {
      await this.request(form.url, form.fields);
      await this.verify();
      this.self.accountKey = createHash("sha256")
        .update(JSON.stringify(["pofis:pofi-account:v1", this.origin, accountUsername(username)]))
        .digest("hex");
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

  report(id, from, to, { signal } = {}) {
    if (!isOwnReport(id))
      return Promise.reject(
        new PdksError(ui.apiErrors.invalidPerson, "INVALID_INPUT", 400),
      );
    if (signal?.aborted) return Promise.reject(signal.reason);
    const now = this.clock();
    const key = JSON.stringify([id, from, to, dateKey(now)]);
    const cached = this.reportCacheMap?.get(key);
    if (cached) {
      if (cached.expiresAt > now) {
        this.reportCacheMap.delete(key);
        this.reportCacheMap.set(key, cached);
        this.reportCache = cached;
        return Promise.resolve(structuredClone(cached.value));
      }
      this.reportCacheMap.delete(key);
    } else if (this.reportCache?.key === key && this.reportCache.expiresAt > now) {
      return Promise.resolve(structuredClone(this.reportCache.value));
    }
    const pending = (this.pendingReports ||= new Map());
    let entry = pending.get(key);
    if (!entry) {
      const controller = new AbortController();
      const promise = this.run(async () => {
        const person = await this.personalProfile(controller.signal);
        const passages = await this.personalPassages(from, to, controller.signal);
        return {
          person: {
            id,
            name: person.name,
            unit: person.unit,
            title: person.title,
          },
          from,
          to,
          passages,
          fetchedAt: new Date(this.clock()).toISOString(),
        };
      }, controller.signal)
        .then((value) => {
          if (!this.signal?.aborted && !controller.signal.aborted) {
            const cacheEntry = {
              key,
              expiresAt: this.clock() + SOURCE_POLICY.reportCacheMs,
              value,
            };
            const map = (this.reportCacheMap ||= new Map());
            for (const [k, item] of map) {
              if (item.expiresAt <= this.clock()) map.delete(k);
            }
            map.delete(key);
            if (map.size >= 16) {
              const oldest = map.keys().next().value;
              if (oldest !== undefined) map.delete(oldest);
            }
            map.set(key, cacheEntry);
            this.reportCache = cacheEntry;
          }
          return value;
        })
        .finally(() => {
          if (pending.get(key) === entry) pending.delete(key);
        });
      promise.catch(() => {});
      entry = { promise, controller, subscribers: 0 };
      pending.set(key, entry);
    }
    entry.subscribers++;
    if (!signal) {
      return entry.promise.then((value) => structuredClone(value));
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const onAbort = () => {
        if (settled) return;
        settled = true;
        entry.subscribers--;
        if (entry.subscribers <= 0) {
          if (pending.get(key) === entry) pending.delete(key);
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
          resolve(structuredClone(value));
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
    const button = form.$(`input[name="${prefix}$btnGoruntule"]`).attr("name");
    if (!button || !fields.has(`${prefix}$cbTumIslemNoktalari`))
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
