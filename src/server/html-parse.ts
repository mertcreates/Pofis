import { Parser } from "htmlparser2";

const PARSER_OPTIONS = {
  decodeEntities: true,
  lowerCaseTags: true,
  lowerCaseAttributeNames: true,
} as const;

const EXCLUDED_INPUT_TYPES = new Set(["submit", "button", "image", "file", "reset"]);

/** Decodes HTML character references in raw text (e.g. `<textarea>` RCDATA content). */
function decodeTextareaValue(raw: string): string {
  if (!raw.includes("&")) return raw;
  let decoded = "";
  const parser = new Parser(
    {
      ontext(chunk) {
        decoded += chunk;
      },
    },
    PARSER_OPTIONS,
  );
  // Prevent `<` inside RCDATA from opening tags during entity decoding.
  parser.write(raw.replaceAll("<", "&lt;"));
  parser.end();
  return decoded;
}

export function hasClassToken(classAttr: string | undefined, target: string): boolean {
  if (!classAttr || !classAttr.includes(target)) return false;
  let start = 0;
  for (let i = 0; i <= classAttr.length; i++) {
    const code = i < classAttr.length ? classAttr.charCodeAt(i) : 32;
    if (code === 32 || code === 9 || code === 10 || code === 13 || code === 12) {
      if (i > start && i - start === target.length && classAttr.slice(start, i) === target) {
        return true;
      }
      start = i + 1;
    }
  }
  return false;
}

/**
 * Checks in a single pass whether HTML contains a WebForms password input or a standalone
 * inline redirect script matching `isRedirectScript`.
 */
export function hasPasswordInputOrRedirectScript(
  html: string,
  isRedirectScript: (scriptBody: string) => boolean,
): boolean {
  let matched = false;
  let scriptDepth = 0;
  let scriptBody = "";
  const stack: string[] = [];

  const parser = new Parser(
    {
      onopentag(name, attribs) {
        if (matched) return;
        stack.push(name);
        if (name === "input") {
          const fieldName = attribs.name;
          if (fieldName === "tbPassword" || (fieldName !== undefined && fieldName.endsWith("$tbPassword"))) {
            matched = true;
            parser.pause();
            return;
          }
        }
        if (name === "script" && attribs.src === undefined && scriptDepth === 0) {
          scriptDepth = stack.length;
          scriptBody = "";
        }
      },
      ontext(chunk) {
        if (!matched && scriptDepth > 0) {
          scriptBody += chunk;
        }
      },
      onclosetag(name) {
        if (matched) return;
        const idx = stack.lastIndexOf(name);
        if (idx === -1) return;
        if (scriptDepth > 0 && idx < scriptDepth) {
          const completed = scriptBody;
          scriptDepth = 0;
          scriptBody = "";
          if (isRedirectScript(completed)) {
            matched = true;
            parser.pause();
            return;
          }
        }
        stack.length = idx;
      },
    },
    PARSER_OPTIONS,
  );

  parser.write(html);
  if (!matched) parser.end();
  return matched;
}

/** Finds text inside a unique `<span id="...${idSuffix}">` element without building a full DOM. */
export function findUniqueSpanTextByIdSuffix(
  html: string,
  idSuffix: string,
): { count: number; text: string } {
  let count = 0;
  let activeSpanDepth = 0;
  let text = "";
  const stack: string[] = [];

  const parser = new Parser(
    {
      onopentag(name, attribs) {
        stack.push(name);
        if (name === "span" && attribs.id !== undefined && attribs.id.endsWith(idSuffix)) {
          count++;
          if (count > 1) {
            parser.pause();
            return;
          }
          activeSpanDepth = stack.length;
          text = "";
        }
      },
      ontext(chunk) {
        if (activeSpanDepth > 0) {
          text += chunk;
        }
      },
      onclosetag(name) {
        if (count > 1) return;
        const idx = stack.lastIndexOf(name);
        if (idx === -1) return;
        if (activeSpanDepth > 0 && idx < activeSpanDepth) {
          activeSpanDepth = 0;
        }
        stack.length = idx;
      },
    },
    PARSER_OPTIONS,
  );

  parser.write(html);
  if (count <= 1) parser.end();
  return { count, text: count === 1 ? text : "" };
}

/** Checks in a single pass whether HTML matches a KKYS login page (`#frmLogin`, `#tbxPassword`, or `input[name="tbxPassword"]`). */
export function isKkysLoginPageHtml(html: string): boolean {
  let matched = false;
  const parser = new Parser(
    {
      onopentag(name, attribs) {
        if (matched) return;
        const id = attribs.id;
        if (id === "frmLogin" || id === "tbxPassword" || (name === "input" && attribs.name === "tbxPassword")) {
          matched = true;
          parser.pause();
        }
      },
    },
    PARSER_OPTIONS,
  );
  parser.write(html);
  if (!matched) parser.end();
  return matched;
}

export type KkysLoginFormState = {
  hasLoginForm: boolean;
  hasUsernameInput: boolean;
  hasPasswordInput: boolean;
  hasCaptchaInput: boolean;
  hasChkLdap: boolean;
  chkLdapChecked: boolean;
};

/** Inspects KKYS `login.aspx` form presence, captcha absence, and default `chkLdap` state in one pass. */
export function parseKkysLoginForm(html: string): KkysLoginFormState {
  const result: KkysLoginFormState = {
    hasLoginForm: false,
    hasUsernameInput: false,
    hasPasswordInput: false,
    hasCaptchaInput: false,
    hasChkLdap: false,
    chkLdapChecked: false,
  };

  const parser = new Parser(
    {
      onopentag(_name, attribs) {
        const id = attribs.id;
        if (id === "frmLogin") result.hasLoginForm = true;
        else if (id === "tbxUsername") result.hasUsernameInput = true;
        else if (id === "tbxPassword") result.hasPasswordInput = true;
        else if (id === "txtCaptchaCode") result.hasCaptchaInput = true;
        else if (id === "chkLdap") {
          result.hasChkLdap = true;
          if ("checked" in attribs) result.chkLdapChecked = true;
        }
      },
    },
    PARSER_OPTIONS,
  );

  parser.write(html);
  parser.end();
  return result;
}

/** Reads username and display name from KKYS `home.aspx` in one pass. */
export function parseKkysHomeIdentity(html: string): { username: string; displayName: string } {
  let exactUserFound = false;
  let exactUserText = "";
  let suffixUserFound = false;
  let suffixUserText = "";
  let exactDisplayFound = false;
  let exactDisplayText = "";
  let suffixDisplayFound = false;
  let suffixDisplayText = "";

  const activeTargets: Array<{
    stackDepth: number;
    kind: "exactUser" | "suffixUser" | "exactDisplay" | "suffixDisplay";
  }> = [];
  const stack: string[] = [];

  const parser = new Parser(
    {
      onopentag(name, attribs) {
        stack.push(name);
        const id = attribs.id;
        if (!id) return;
        const depth = stack.length;
        if (id === "ctl20_lblHUserName" && !exactUserFound) {
          exactUserFound = true;
          activeTargets.push({ stackDepth: depth, kind: "exactUser" });
        }
        if (name === "span" && id.endsWith("_lblHUserName") && !suffixUserFound) {
          suffixUserFound = true;
          activeTargets.push({ stackDepth: depth, kind: "suffixUser" });
        }
        if (id === "ctl20_lblHUser" && !exactDisplayFound) {
          exactDisplayFound = true;
          activeTargets.push({ stackDepth: depth, kind: "exactDisplay" });
        }
        if (name === "span" && id.endsWith("_lblHUser") && !suffixDisplayFound) {
          suffixDisplayFound = true;
          activeTargets.push({ stackDepth: depth, kind: "suffixDisplay" });
        }
      },
      ontext(chunk) {
        for (let i = 0; i < activeTargets.length; i++) {
          const kind = activeTargets[i].kind;
          if (kind === "exactUser") exactUserText += chunk;
          else if (kind === "suffixUser") suffixUserText += chunk;
          else if (kind === "exactDisplay") exactDisplayText += chunk;
          else suffixDisplayText += chunk;
        }
      },
      onclosetag(name) {
        const idx = stack.lastIndexOf(name);
        if (idx === -1) return;
        const targetDepth = idx + 1;
        for (let i = activeTargets.length - 1; i >= 0; i--) {
          if (activeTargets[i].stackDepth >= targetDepth) {
            activeTargets.splice(i, 1);
          }
        }
        stack.length = idx;
      },
    },
    PARSER_OPTIONS,
  );

  parser.write(html);
  parser.end();

  const username = ((exactUserFound ? exactUserText : "") || (suffixUserFound ? suffixUserText : "")).trim();
  const displayName = ((exactDisplayFound ? exactDisplayText : "") || (suffixDisplayFound ? suffixDisplayText : "")).trim();
  return { username, displayName };
}

/**
 * Indexes all element `id` and `<input name="...">` values in a single HTML pass.
 * Keeps the first element value seen per key to match `$(selector).first()` semantics.
 */
export function parseInputValuesMap(html: string): {
  byId: Map<string, string>;
  byInputName: Map<string, string>;
} {
  const byId = new Map<string, string>();
  const byInputName = new Map<string, string>();

  const parser = new Parser(
    {
      onopentag(name, attribs) {
        const value = (attribs.value ?? "").trim();
        if (attribs.id && !byId.has(attribs.id)) {
          byId.set(attribs.id, value);
        }
        if (name === "input" && attribs.name && !byInputName.has(attribs.name)) {
          byInputName.set(attribs.name, value);
        }
      },
    },
    PARSER_OPTIONS,
  );

  parser.write(html);
  parser.end();
  return { byId, byInputName };
}

export type FormAndGridOptions = {
  requireForm?: boolean;
  collectFields?: boolean;
  trackCallbackTargets?: boolean;
  gridTableMatch?: (id: string) => boolean;
  pagerMode?: "pdks" | "kkys";
  skipEmptyFieldNames?: boolean;
};

export type ParsedGridData = {
  tableId: string;
  headers: string[];
  rows: string[][];
  hasEmptyRow: boolean;
};

export type ParsedFormAndGrid = {
  foundForm: boolean;
  formAction: string;
  entries: [string, string][];
  inlineScripts: string[];
  inputNames: Set<string>;
  idCounts: Map<string, number>;
  fieldsById: Map<string, Set<string>>;
  gridCellFieldsById: Map<string, Set<string>>;
  hasGridFirstCell: Set<string>;
  grid: ParsedGridData | null;
  pagers: { id: string; text: string }[];
  kkysPagerText: string | null;
};

type TableTargetTracker = {
  id: string;
  tableStackIdx: number;
  state: "seeking-row" | "in-tbody" | "seeking-cell" | "in-first-cell" | "done";
  tbodyStackIdx: number;
  rowStackIdx: number;
  cellStackIdx: number;
};

type SelectOption = {
  stackIdx: number;
  hasSelected: boolean;
  hasValue: boolean;
  valueAttr: string;
  text: string;
};

type ActiveSelect = {
  name: string;
  stackIdx: number;
  multiple: boolean;
  inFormScope: boolean;
  options: SelectOption[];
  currentOption: SelectOption | null;
};

type ActiveTextarea = {
  name: string;
  stackIdx: number;
  text: string;
};

type ActiveGridRow = {
  kind: "header" | "data";
  stackIdx: number;
  cells: string[];
};

type ActiveGridCell = {
  stackIdx: number;
  text: string;
};

/**
 * Single-pass streaming parser replacing multiple `cheerio.load` + CSS selector scans
 * for WebForms/DevExpress form fields, callback targets, inline scripts, grid rows, and pagers.
 */
export function parseHtmlFormAndGrid(
  html: string,
  {
    requireForm = false,
    collectFields = true,
    trackCallbackTargets = false,
    gridTableMatch,
    pagerMode,
    skipEmptyFieldNames = false,
  }: FormAndGridOptions = {},
): ParsedFormAndGrid {
  const entries: [string, string][] = [];
  const inlineScripts: string[] = [];
  const inputNames = new Set<string>();
  const idCounts = new Map<string, number>();
  const fieldsById = new Map<string, Set<string>>();
  const gridCellFieldsById = new Map<string, Set<string>>();
  const hasGridFirstCell = new Set<string>();
  const pagers: { id: string; text: string }[] = [];

  let foundForm = false;
  let formAction = "";
  let firstFormStackIdx = -1; // -1: not yet seen; >=0: currently inside first form; -2: first form closed

  const stack: string[] = [];
  const activeIdFrames: { id: string; stackIdx: number }[] = [];
  const activeTableTargets: TableTargetTracker[] = [];
  const activePagers: { slotIdx: number; stackIdx: number }[] = [];

  let activeScriptStackIdx = -1;
  let activeScriptText = "";

  let activeTextarea: ActiveTextarea | null = null;
  let activeSelect: ActiveSelect | null = null;

  let grid: ParsedGridData | null = null;
  let gridTableStackIdx = -1;
  let headersFound = false;
  let activeGridRow: ActiveGridRow | null = null;
  let activeGridCell: ActiveGridCell | null = null;

  let kkysPagerText: string | null = null;
  let kkysPagerStackIdx = -1;
  let kkysPagerDone = false;

  const recordFieldNameForTargets = (name: string) => {
    if (!trackCallbackTargets) return;
    for (let i = 0; i < activeIdFrames.length; i++) {
      const id = activeIdFrames[i].id;
      let set = fieldsById.get(id);
      if (!set) {
        set = new Set<string>();
        fieldsById.set(id, set);
      }
      set.add(name);
    }
    for (let i = 0; i < activeTableTargets.length; i++) {
      const tt = activeTableTargets[i];
      if (tt.state !== "in-first-cell") continue;
      let set = gridCellFieldsById.get(tt.id);
      if (!set) {
        set = new Set<string>();
        gridCellFieldsById.set(tt.id, set);
      }
      set.add(name);
    }
  };

  const popTo = (targetLen: number) => {
    if (activeScriptStackIdx >= targetLen) {
      inlineScripts.push(activeScriptText);
      activeScriptStackIdx = -1;
      activeScriptText = "";
    }
    if (activeTextarea && activeTextarea.stackIdx >= targetLen) {
      entries.push([activeTextarea.name, decodeTextareaValue(activeTextarea.text)]);
      activeTextarea = null;
    }
    if (activeSelect) {
      if (activeSelect.currentOption && activeSelect.currentOption.stackIdx >= targetLen) {
        activeSelect.options.push(activeSelect.currentOption);
        activeSelect.currentOption = null;
      }
      if (activeSelect.stackIdx >= targetLen) {
        if (activeSelect.inFormScope) {
          if (activeSelect.multiple) {
            for (let i = 0; i < activeSelect.options.length; i++) {
              const opt = activeSelect.options[i];
              if (opt.hasSelected) entries.push([activeSelect.name, opt.hasValue ? opt.valueAttr : opt.text]);
            }
          } else {
            const chosen =
              activeSelect.options.find((opt) => opt.hasSelected) ?? activeSelect.options[0];
            entries.push([
              activeSelect.name,
              chosen ? (chosen.hasValue ? chosen.valueAttr : chosen.text) : "",
            ]);
          }
        }
        activeSelect = null;
      }
    }
    if (activeGridCell && activeGridCell.stackIdx >= targetLen) {
      activeGridRow?.cells.push(activeGridCell.text);
      activeGridCell = null;
    }
    if (activeGridRow && activeGridRow.stackIdx >= targetLen) {
      if (grid) {
        if (activeGridRow.kind === "header") grid.headers = activeGridRow.cells;
        else grid.rows.push(activeGridRow.cells);
      }
      activeGridRow = null;
    }
    if (gridTableStackIdx >= targetLen) {
      gridTableStackIdx = -1;
    }
    if (kkysPagerStackIdx >= targetLen) {
      kkysPagerStackIdx = -1;
      kkysPagerDone = true;
    }
    for (let i = activePagers.length - 1; i >= 0; i--) {
      if (activePagers[i].stackIdx >= targetLen) {
        activePagers.splice(i, 1);
      }
    }
    for (let i = activeTableTargets.length - 1; i >= 0; i--) {
      const tt = activeTableTargets[i];
      if (tt.tableStackIdx >= targetLen) {
        activeTableTargets.splice(i, 1);
      } else if (tt.state === "in-first-cell" && tt.cellStackIdx >= targetLen) {
        tt.state = "done";
      } else if (tt.state === "seeking-cell" && tt.rowStackIdx >= targetLen) {
        tt.state = "done";
      } else if (tt.state === "in-tbody" && tt.tbodyStackIdx >= targetLen) {
        tt.state = "seeking-row";
      }
    }
    for (let i = activeIdFrames.length - 1; i >= 0; i--) {
      if (activeIdFrames[i].stackIdx >= targetLen) {
        activeIdFrames.splice(i, 1);
      }
    }
    if (firstFormStackIdx >= targetLen) {
      firstFormStackIdx = -2;
    }
    stack.length = targetLen;
  };

  const parser = new Parser(
    {
      onopentag(name, attribs) {
        const parentStackIdx = stack.length - 1;
        const newStackIdx = stack.length;
        stack.push(name);

        if (name === "form" && firstFormStackIdx === -1) {
          foundForm = true;
          formAction = attribs.action || "";
          firstFormStackIdx = newStackIdx;
        }

        const id = attribs.id;
        if (trackCallbackTargets) {
          for (let i = 0; i < activeTableTargets.length; i++) {
            const tt = activeTableTargets[i];
            if (tt.state === "seeking-row" && parentStackIdx === tt.tableStackIdx) {
              if (name === "tbody") {
                tt.state = "in-tbody";
                tt.tbodyStackIdx = newStackIdx;
              } else if (name === "tr") {
                tt.state = "seeking-cell";
                tt.rowStackIdx = newStackIdx;
              }
            } else if (tt.state === "in-tbody" && parentStackIdx === tt.tbodyStackIdx) {
              if (name === "tr") {
                tt.state = "seeking-cell";
                tt.rowStackIdx = newStackIdx;
              }
            } else if (tt.state === "seeking-cell" && parentStackIdx === tt.rowStackIdx) {
              if (name === "td") {
                tt.state = "in-first-cell";
                tt.cellStackIdx = newStackIdx;
                hasGridFirstCell.add(tt.id);
              }
            }
          }

          if (id !== undefined) {
            idCounts.set(id, (idCounts.get(id) ?? 0) + 1);
            activeIdFrames.push({ id, stackIdx: newStackIdx });
            if (name === "table") {
              activeTableTargets.push({
                id,
                tableStackIdx: newStackIdx,
                state: "seeking-row",
                tbodyStackIdx: -1,
                rowStackIdx: -1,
                cellStackIdx: -1,
              });
            }
          }
        }

        if (name === "script" && attribs.src === undefined && activeScriptStackIdx === -1) {
          activeScriptStackIdx = newStackIdx;
          activeScriptText = "";
        }

        if (name === "input" && attribs.name !== undefined) {
          inputNames.add(attribs.name);
        }

        if (
          (name === "input" || name === "select" || name === "textarea") &&
          attribs.name !== undefined &&
          (collectFields || trackCallbackTargets)
        ) {
          const fieldName = attribs.name;
          const type = (attribs.type || "").toLowerCase();
          const eligible =
            (!skipEmptyFieldNames || Boolean(fieldName)) &&
            !("disabled" in attribs) &&
            !EXCLUDED_INPUT_TYPES.has(type) &&
            ((type !== "checkbox" && type !== "radio") || "checked" in attribs);

          if (eligible) {
            recordFieldNameForTargets(fieldName);
            const inFormScope = collectFields && (!requireForm || firstFormStackIdx >= 0);
            if (name === "input") {
              if (inFormScope) {
                entries.push([
                  fieldName,
                  attribs.value ?? (type === "checkbox" || type === "radio" ? "on" : ""),
                ]);
              }
            } else if (name === "textarea") {
              if (inFormScope && !activeTextarea) {
                activeTextarea = { name: fieldName, stackIdx: newStackIdx, text: "" };
              }
            } else if (name === "select") {
              if (inFormScope && !activeSelect) {
                activeSelect = {
                  name: fieldName,
                  stackIdx: newStackIdx,
                  multiple: "multiple" in attribs,
                  inFormScope: true,
                  options: [],
                  currentOption: null,
                };
              }
            }
          }
        } else if (name === "option" && activeSelect && !activeSelect.currentOption) {
          activeSelect.currentOption = {
            stackIdx: newStackIdx,
            hasSelected: "selected" in attribs,
            hasValue: attribs.value !== undefined,
            valueAttr: attribs.value ?? "",
            text: "",
          };
        }

        if (gridTableMatch) {
          if (grid === null && name === "table" && id !== undefined && gridTableMatch(id)) {
            grid = { tableId: id, headers: [], rows: [], hasEmptyRow: false };
            gridTableStackIdx = newStackIdx;
          } else if (grid !== null && gridTableStackIdx >= 0) {
            if (activeGridRow && !activeGridCell && parentStackIdx === activeGridRow.stackIdx) {
              if (name === "td" || (activeGridRow.kind === "header" && name === "th")) {
                activeGridCell = { stackIdx: newStackIdx, text: "" };
              }
            } else if (name === "tr" && !activeGridRow) {
              const rowId = id || "";
              if (!headersFound && rowId.includes("DXHeadersRow")) {
                headersFound = true;
                activeGridRow = { kind: "header", stackIdx: newStackIdx, cells: [] };
              } else if (rowId.includes("DXDataRow")) {
                activeGridRow = { kind: "data", stackIdx: newStackIdx, cells: [] };
              } else if (rowId.includes("DXEmptyRow") || hasClassToken(attribs.class, "dxgvEmptyDataRow")) {
                grid.hasEmptyRow = true;
              }
            } else if (hasClassToken(attribs.class, "dxgvEmptyDataRow")) {
              grid.hasEmptyRow = true;
            }
          }
        }

        if (
          pagerMode === "pdks" &&
          id !== undefined &&
          (id.endsWith("_DXPagerBottom") || id.endsWith("_DXPagerTop"))
        ) {
          const slotIdx = pagers.length;
          pagers.push({ id, text: "" });
          activePagers.push({ slotIdx, stackIdx: newStackIdx });
        } else if (
          pagerMode === "kkys" &&
          !kkysPagerDone &&
          kkysPagerStackIdx === -1 &&
          hasClassToken(attribs.class, "dxp-summary")
        ) {
          kkysPagerStackIdx = newStackIdx;
          kkysPagerText = "";
        }
      },
      ontext(chunk) {
        if (activeScriptStackIdx >= 0) {
          activeScriptText += chunk;
          return;
        }
        if (activeTextarea) {
          activeTextarea.text += chunk;
          return;
        }
        if (activeSelect?.currentOption) {
          activeSelect.currentOption.text += chunk;
        }
        if (activeGridCell) {
          activeGridCell.text += chunk;
        }
        if (kkysPagerStackIdx >= 0) {
          kkysPagerText += chunk;
        }
        for (let i = 0; i < activePagers.length; i++) {
          pagers[activePagers[i].slotIdx].text += chunk;
        }
      },
      onclosetag(name) {
        const idx = stack.lastIndexOf(name);
        if (idx === -1) return;
        popTo(idx);
      },
    },
    PARSER_OPTIONS,
  );

  parser.write(html);
  parser.end();
  // Drain any unclosed tags at EOF so trailing form/select/row scopes still commit.
  if (stack.length > 0) popTo(0);

  return {
    foundForm,
    formAction,
    entries,
    inlineScripts,
    inputNames,
    idCounts,
    fieldsById,
    gridCellFieldsById,
    hasGridFirstCell,
    grid,
    pagers,
    kkysPagerText,
  };
}
