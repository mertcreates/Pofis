import { afterEach, expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AnnualLeaveData, AnnualLeaveSourceId } from "@/domain/rules/annual-leave";
import { AnnualLeaveError, type AnnualLeaveProvider } from "./contract";
import { resolveAndConnectAnnualLeave } from "./resolver";
import { createAnnualLeaveSourceStore } from "./source-store";

const ACCOUNT_A = "a".repeat(64);
const ACCOUNT_B = "b".repeat(64);
const tempDirs: string[] = [];

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

async function createTempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "pofis-source-store-"));
  tempDirs.push(dir);
  return dir;
}

function makeLeaveData(source: AnnualLeaveSourceId): AnnualLeaveData {
  return {
    source,
    fetchedAt: "2026-12-16T08:00:00.000Z",
    summary: {
      entitlementBasisDate: source === "kkys" ? "2023-11-08" : null,
      seniorityYears: source === "kkys" ? 3 : null,
      earnedDays: 20,
      usedDays: 5,
      pendingApprovalDays: 0,
      remainingDays: 15,
      plannedDays: source === "kkys" ? 0 : null,
      remainingAfterPlannedDays: 15,
      nextEarnDate: source === "kkys" ? "2027-11-08" : null,
      unionLeaveRemainingDays: 0,
      compTime: { earnedDays: 0, usedDays: 0, status: "", lastUseDate: null },
      balanceMissing: false,
      balanceBreakdown: null,
      otherBalances: [],
    },
    records: [],
  };
}

function makeFakeProvider(
  source: AnnualLeaveSourceId,
  calls: AnnualLeaveSourceId[],
  behavior: {
    login?: (username: string, password: string) => Promise<void> | void;
    fetch?: () => Promise<AnnualLeaveData> | AnnualLeaveData;
  },
): AnnualLeaveProvider {
  return {
    source,
    async login(username, password) {
      calls.push(source);
      await behavior.login?.(username, password);
    },
    async fetchAnnualLeave() {
      return behavior.fetch ? await behavior.fetch() : makeLeaveData(source);
    },
  };
}

test("createAnnualLeaveSourceStore kaynak tercihlerini diske atomik yazar, bozuk JSON'u toparlar ve parola/kimlik saklamaz", async () => {
  const dir = await createTempDir();
  const store = createAnnualLeaveSourceStore(dir);

  await store.set(ACCOUNT_A, "aa-portal");
  await store.set("invalid-short-key", "kkys");
  expect(await store.get(ACCOUNT_A)).toBe("aa-portal");
  expect(await store.get("invalid-short-key")).toBeNull();

  const raw = await readFile(join(dir, "annual-leave-sources.json"), "utf8");
  expect(JSON.parse(raw)).toEqual({ version: 1, sources: { [ACCOUNT_A]: "aa-portal" } });
  expect(raw).not.toContain("@");

  // Başka store örneği diskten okur; remove siler
  const reopened = createAnnualLeaveSourceStore(dir);
  expect(await reopened.get(ACCOUNT_A)).toBe("aa-portal");
  await reopened.set(ACCOUNT_B, "kkys");
  await reopened.remove(ACCOUNT_A);
  expect(await reopened.get(ACCOUNT_A)).toBeNull();
  expect(await reopened.get(ACCOUNT_B)).toBe("kkys");

  // Bozuk dosya durumunda hata fırlatmaz
  await writeFile(join(dir, "annual-leave-sources.json"), "{corrupt json", "utf8");
  expect(await reopened.get(ACCOUNT_B)).toBeNull();
});

test("resolveAndConnectAnnualLeave ÖHT kullanıcısında tek denemede KKYS bağlar ve AA kaynağını çağırmaz", async () => {
  const store = createAnnualLeaveSourceStore(null);
  const calls: AnnualLeaveSourceId[] = [];

  const result = await resolveAndConnectAnnualLeave({
    accountKey: ACCOUNT_A,
    username: "oht.user",
    password: "secret",
    sourceStore: store,
    createProvider: (source) =>
      makeFakeProvider(source, calls, {
        fetch: () => makeLeaveData(source),
      }),
  });

  expect(result.source).toBe("kkys");
  expect(calls).toEqual(["kkys"]);
  expect(await store.get(ACCOUNT_A)).toBe("kkys");
});

test("resolveAndConnectAnnualLeave KKYS auth/empty-identity reddi sonrası AA Portalını dener ve sonraki girişte KKYS atlar", async () => {
  for (const kkysRejection of ["LEAVE_AUTH_FAILED", "LEAVE_WRONG_SOURCE"] as const) {
    const store = createAnnualLeaveSourceStore(null);
    const calls: AnnualLeaveSourceId[] = [];

    const first = await resolveAndConnectAnnualLeave({
      accountKey: ACCOUNT_A,
      username: "aa.user",
      password: "secret",
      sourceStore: store,
      createProvider: (source) =>
        makeFakeProvider(source, calls, {
          login() {
            if (source === "kkys" && kkysRejection === "LEAVE_AUTH_FAILED") {
              throw new AnnualLeaveError("KKYS reddetti", "LEAVE_AUTH_FAILED", 401);
            }
          },
          fetch() {
            if (source === "kkys" && kkysRejection === "LEAVE_WRONG_SOURCE") {
              throw new AnnualLeaveError("KKYS sicil boş", "LEAVE_WRONG_SOURCE", 409, {
                suggestedSource: "aa-portal",
              });
            }
            return makeLeaveData(source);
          },
        }),
    });

    expect(first.source).toBe("aa-portal");
    expect(calls).toEqual(["kkys", "aa-portal"]);
    expect(await store.get(ACCOUNT_A)).toBe("aa-portal");

    // İkinci bağlantı kayıtlı "aa-portal" kaynağını doğrudan kullanır
    calls.length = 0;
    const second = await resolveAndConnectAnnualLeave({
      accountKey: ACCOUNT_A,
      username: "aa.user",
      password: "secret",
      sourceStore: store,
      createProvider: (source) => makeFakeProvider(source, calls, {}),
    });
    expect(second.source).toBe("aa-portal");
    expect(calls).toEqual(["aa-portal"]);
  }
});

test("resolveAndConnectAnnualLeave geçici hata, yanlış parola ve yanlış kaynak durumlarında korumaları uygular", async () => {
  // 1. KKYS 502/unavailable olduğunda AA Portalı denenmez
  const store1 = createAnnualLeaveSourceStore(null);
  const calls1: AnnualLeaveSourceId[] = [];
  await expect(
    resolveAndConnectAnnualLeave({
      accountKey: ACCOUNT_A,
      username: "user",
      password: "pw",
      sourceStore: store1,
      createProvider: (source) =>
        makeFakeProvider(source, calls1, {
          login() {
            throw new AnnualLeaveError("KKYS erişilemiyor", "LEAVE_UNAVAILABLE", 502);
          },
        }),
    }),
  ).rejects.toMatchObject({ code: "LEAVE_UNAVAILABLE" });
  expect(calls1).toEqual(["kkys"]);
  expect(await store1.get(ACCOUNT_A)).toBeNull();

  // 2. Yanlış parolada iki taraf reddeder ve depo boş kalır
  const store2 = createAnnualLeaveSourceStore(null);
  const calls2: AnnualLeaveSourceId[] = [];
  await expect(
    resolveAndConnectAnnualLeave({
      accountKey: ACCOUNT_A,
      username: "user",
      password: "wrong",
      sourceStore: store2,
      createProvider: (source) =>
        makeFakeProvider(source, calls2, {
          login() {
            throw new AnnualLeaveError("Hatalı", "LEAVE_AUTH_FAILED", 401);
          },
        }),
    }),
  ).rejects.toMatchObject({ code: "LEAVE_AUTH_FAILED" });
  expect(calls2).toEqual(["kkys", "aa-portal"]);
  expect(await store2.get(ACCOUNT_A)).toBeNull();

  // 3. AA "LEAVE_WRONG_SOURCE" döndürürse orijinal KKYS hatası korunur ve depo kirletilmez
  const store3 = createAnnualLeaveSourceStore(null);
  const calls3: AnnualLeaveSourceId[] = [];
  await expect(
    resolveAndConnectAnnualLeave({
      accountKey: ACCOUNT_A,
      username: "oht.user",
      password: "wrong",
      sourceStore: store3,
      createProvider: (source) =>
        makeFakeProvider(source, calls3, {
          login() {
            if (source === "kkys") {
              throw new AnnualLeaveError("KKYS kimlik reddetti", "LEAVE_AUTH_FAILED", 401);
            }
          },
          fetch() {
            throw new AnnualLeaveError("ÖHT kullanıcısı", "LEAVE_WRONG_SOURCE", 409, {
              suggestedSource: "kkys",
            });
          },
        }),
    }),
  ).rejects.toMatchObject({ message: "KKYS kimlik reddetti", code: "LEAVE_AUTH_FAILED" });
  expect(await store3.get(ACCOUNT_A)).toBeNull();
});

test("resolveAndConnectAnnualLeave kayıtlı kaynak LEAVE_WRONG_SOURCE verirse otomatik iyileşir ve açık kaynak seçimini uygular", async () => {
  const store = createAnnualLeaveSourceStore(null);
  await store.set(ACCOUNT_A, "aa-portal");
  const calls: AnnualLeaveSourceId[] = [];

  const healed = await resolveAndConnectAnnualLeave({
    accountKey: ACCOUNT_A,
    username: "moved.user",
    password: "secret",
    sourceStore: store,
    createProvider: (source) =>
      makeFakeProvider(source, calls, {
        fetch() {
          if (source === "aa-portal") {
            throw new AnnualLeaveError("KKYS kullanıcısı", "LEAVE_WRONG_SOURCE", 409, {
              suggestedSource: "kkys",
            });
          }
          return makeLeaveData("kkys");
        },
      }),
  });

  expect(healed.source).toBe("kkys");
  expect(calls).toEqual(["aa-portal", "kkys"]);
  expect(await store.get(ACCOUNT_A)).toBe("kkys");

  // Açık kaynak seçimi otomatik algılamayı atlar ve depoyu günceller
  calls.length = 0;
  const explicit = await resolveAndConnectAnnualLeave({
    accountKey: ACCOUNT_A,
    username: "moved.user",
    password: "secret",
    requestedSource: "aa-portal",
    sourceStore: store,
    createProvider: (source) => makeFakeProvider(source, calls, {}),
  });
  expect(explicit.source).toBe("aa-portal");
  expect(calls).toEqual(["aa-portal"]);
  expect(await store.get(ACCOUNT_A)).toBe("aa-portal");
});
