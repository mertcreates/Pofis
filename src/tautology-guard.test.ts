import { expect, test } from "bun:test";
import { resolve } from "node:path";

const guard = require("../scripts/electron/tautology-guard.cjs") as {
  findTautologicalTests: (source: string, filename?: string) => string[];
  auditTestSuite: (rootDir?: string) => Promise<string[]>;
};

const { findTautologicalTests, auditTestSuite } = guard;

test("tautology guard rejects every banned tautological and vacuous unit test pattern", () => {
  const badSuite = `
    import { expect, test } from "bun:test";
    import { compute } from "./prod";
    const localHelper = (x: number) => x + 1;

    test("identical operands", () => {
      const value = compute(1);
      expect(value).toBe(value);
    });

    test("literal subject", () => {
      expect(compute(1)).toBe(2);
      expect(1 + 1).toBe(2);
    });

    test("expect anything", () => {
      expect(compute(1)).toEqual(expect.anything());
    });

    test("assertion free", () => {
      compute(1);
    });

    test("weak only", () => {
      expect(() => compute(1)).not.toThrow();
      expect(compute(1)).toBeDefined();
    });

    test("vacuous try catch", () => {
      expect(compute(1)).toBe(2);
      try {
        compute(-1);
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
      }
    });

    test("no production code", () => {
      expect(localHelper(1)).toBe(2);
    });

    test("callback only assert", () => {
      compute(1, { onResult(result: number) { expect(result).toBe(2); } });
    });
  `;

  const violations = findTautologicalTests(badSuite, "synthetic.test.ts");
  for (const rule of [
    "identical-operands",
    "literal-subject",
    "expect-anything",
    "assertion-free-test",
    "weak-only-test",
    "vacuous-try-catch",
    "no-production-code",
    "callback-only-assert",
  ]) {
    expect(violations.some(line => line.includes(`[${rule}]`)), `missing rule ${rule} in ${JSON.stringify(violations)}`).toBe(true);
  }

  const goodSuite = `
    import { expect, test } from "bun:test";
    import { compute } from "./prod";

    test("substantive production checks pass", async () => {
      const cases = [[1, 2], [2, 4]] as const;
      expect(cases.map(([n]) => compute(n))).toEqual(cases.map(([, out]) => out));
      expect(compute(5 + 1)).toBe(compute(5));
      try {
        compute(-1);
        throw new Error("expected failure");
      } catch (error) {
        expect((error as Error).message).toContain("invalid");
      }
    });
  `;
  expect(findTautologicalTests(goodSuite, "valid.test.ts")).toEqual([]);
});

test("repository test suite contains zero tautological or assertion-free tests", async () => {
  const rootDir = resolve(import.meta.dir, "..");
  const violations = await auditTestSuite(rootDir);
  expect(violations).toEqual([]);
});
