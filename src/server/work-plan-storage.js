import { createHash, randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { format, join } from "node:path";
import { emptyWorkPlans, readWorkPlans, WorkPlansValidationError } from "../domain/rules/work-plan";
import { isAccountKey } from "../domain/rules/account-identity";
import { ui } from "../lib/ui-text.js";
import { PdksError } from "./pdks.js";
import { validPlanHash } from "./work-plan-identity.js";

const CANONICAL_SYMBOL = Symbol("pofis.work-plan.canonical");
const MAX_CACHE_ENTRIES = 64;

// Object ordering must not turn identical plans into conflicting revisions.
function sorted(value) {
  if (Array.isArray(value)) return value.map(sorted);
  if (!value || typeof value !== "object") return value;
  const keys = Object.keys(value).sort();
  const out = {};
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    out[key] = sorted(value[key]);
  }
  return out;
}

function validatePlans(value) {
  try {
    return readWorkPlans(value);
  } catch (error) {
    if (error instanceof WorkPlansValidationError) throw new Error(ui.planStorageErrors[error.issue]);
    throw error;
  }
}

function snapshotFromValue(value) {
  const normalized = sorted(validatePlans(value));
  const canonical = JSON.stringify(normalized);
  return {
    plans: normalized,
    revision: createHash("sha256").update(canonical).digest("hex"),
    canonical,
  };
}

function snapshot(raw) {
  return snapshotFromValue(JSON.parse(raw));
}

const EMPTY_SNAPSHOT = snapshotFromValue(emptyWorkPlans());

function makePublicResult(entry) {
  const result = { plans: entry.plans, revision: entry.revision };
  Object.defineProperty(result, CANONICAL_SYMBOL, { value: entry.canonical });
  return result;
}

export function getCanonicalWorkPlansJson(result) {
  return result?.[CANONICAL_SYMBOL];
}

export function createWorkPlanStorage(directory, { files = { chmod, mkdir, readFile, rename, rm, writeFile } } = {}) {
  const pending = new Map();
  const canonicalCache = new Map();
  let ready;

  function file(accountKey) {
    if (!isAccountKey(accountKey)) throw new Error(ui.apiErrors.requestFailed);
    // Runtime JSON paths must not be treated as a project-wide Turbopack glob.
    return format({ dir: directory, name: accountKey, ext: ".json" });
  }

  function remember(accountKey, entry) {
    canonicalCache.delete(accountKey);
    if (canonicalCache.size >= MAX_CACHE_ENTRIES) {
      const oldest = canonicalCache.keys().next().value;
      if (oldest !== undefined) canonicalCache.delete(oldest);
    }
    canonicalCache.set(accountKey, entry);
  }

  function serialize(accountKey, action) {
    file(accountKey);
    const result = (pending.get(accountKey) || Promise.resolve()).then(action);
    const settled = result.catch(() => {}).finally(() => {
      if (pending.get(accountKey) === settled) pending.delete(accountKey);
    });
    pending.set(accountKey, settled);
    return result;
  }

  function prepare() {
    return (ready ||= files.mkdir(directory, { recursive: true, mode: 0o700 })
      .then(() => files.chmod(directory, 0o700))
      .catch(error => { ready = null; throw error; }));
  }

  async function read(accountKey) {
    let raw;
    try {
      raw = await files.readFile(file(accountKey), "utf8");
    } catch (error) {
      if (error.code === "ENOENT") {
        canonicalCache.delete(accountKey);
        return EMPTY_SNAPSHOT;
      }
      throw new PdksError(ui.notificationErrors.plansUnreadable, "PLAN_READ_FAILED", 500);
    }
    const cached = canonicalCache.get(accountKey);
    if (cached && raw === cached.canonical) {
      canonicalCache.delete(accountKey);
      canonicalCache.set(accountKey, cached);
      return cached;
    }
    try {
      const parsed = snapshot(raw);
      remember(accountKey, parsed);
      return parsed;
    } catch {
      canonicalCache.delete(accountKey);
      throw new PdksError(ui.planStorageErrors.plan, "PLAN_READ_FAILED", 500);
    }
  }

  return {
    load(accountKey, assertActive) {
      return serialize(accountKey, async () => {
        assertActive();
        const current = await read(accountKey);
        assertActive();
        return makePublicResult(current);
      });
    },
    save(accountKey, plans, revision, { assertActive, commit }) {
      // Capture and validate the input before it enters the queue.
      let next;
      try { next = snapshotFromValue(plans); }
      catch { throw new PdksError(ui.validationErrors.workPlan, "INVALID_INPUT", 400); }
      if (!validPlanHash(revision)) throw new PdksError(ui.apiErrors.requestUnreadable, "INVALID_INPUT", 400);
      return serialize(accountKey, async () => {
        assertActive();
        const current = await read(accountKey);
        if (current.revision !== revision)
          throw new PdksError(ui.apiErrors.requestFailed, "PLAN_CONFLICT", 409);
        const temporary = join(directory, `${randomBytes(16).toString("hex")}.tmp`);
        let renamed = false;
        try {
          await prepare();
          await files.writeFile(temporary, next.canonical, { mode: 0o600, flag: "wx" });
          assertActive();
          await commit(() => files.rename(temporary, file(accountKey)));
          renamed = true;
          remember(accountKey, next);
        } catch (error) {
          canonicalCache.delete(accountKey);
          if (error instanceof PdksError) throw error;
          throw new PdksError(ui.apiErrors.requestFailed, "PLAN_WRITE_FAILED", 500);
        } finally {
          if (!renamed) {
            try { await files.rm(temporary, { force: true }); }
            catch (error) { console.error(ui.serverDiagnostics.pdksApiUnexpectedError, error.code || error.name); }
          }
        }
        return makePublicResult(next);
      });
    },
  };
}
