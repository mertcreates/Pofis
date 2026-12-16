import { expect, test } from "bun:test";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { summarize } from "./recorded-time.js";
import { dailyDurationState, durationTotals } from "./duration.js";
import { targetProgress, percentage, chartMaximum } from "./progress.js";
import {
  readDayPlan,
  weeklyTarget,
  targetExitAt,
} from "./work-plan";
import { pofiNote } from "./pofi.js";
import { pofiNotebookDates, defaultNotebookDate } from "./notebook-calendar";
import { accountUsername, isAccountKey, loginUsername } from "./account-identity";
import { presentReport, type Report } from "../report";
import { summarizeWeek } from "./week";

const today = "2026-10-16";
const at = (clock: string) => new Date(`${today}T${clock}+03:00`);
const passages = [
  { date: today, time: "08:00:00", direction: "in" },
  { date: today, time: "12:00:00", direction: "out" },
  { date: today, time: "13:00:00", direction: "in" },
];

const ruleTranspiler = new Bun.Transpiler({ loader: "ts" });
function assertRuleImports(source: string) {
  for (const { path } of ruleTranspiler.scanImports(source)) {
    if (/(?:server|components|data|next|react|attendance)/.test(path))
      throw new Error(`Kural çalışma zamanı bağımlılığı: ${path}`);
  }
}

test("tahmin koşulları ve canlı/kayıtlı Pofi temeli birlikte tutarlıdır", () => {
  const day = summarize(passages, today, today, today).days[0];
  const results = ([
    ["15:00:00", false, 3, "live", 25200, 10800, 87],
    ["16:00:00", false, 3, "live", 28800, 14400, 100],
    ["15:00:00", true, 3, "recorded", 14400, 0, 50],
    ["15:00:00", false, 2, "recorded", 14400, 0, 50],
    ["12:30:00", false, 3, "recorded", 14400, 0, 50],
  ] as const).map(([clock, stale, count]) => {
    const result = dailyDurationState({
      day,
      dailySeconds: 28800,
      isToday: true,
      now: at(clock),
      stale,
      passages: passages.slice(0, count),
    });
    const pofi = pofiNote({
      day,
      dailySeconds: 28800,
      workingDay: true,
      isToday: true,
      now: at(clock),
      stale,
      passages: passages.slice(0, count),
      today,
    });
    return {
      clock,
      stale,
      count,
      basis: result.basis,
      totals: durationTotals(day.duration, result),
      pofiBasis: pofi.basis,
      pofiPercentage: pofi.percentage,
    };
  });
  expect(results).toEqual([
    { clock: "15:00:00", stale: false, count: 3, basis: "live", totals: { recorded: 14400, estimated: 10800, total: 25200 }, pofiBasis: "live", pofiPercentage: 87 },
    { clock: "16:00:00", stale: false, count: 3, basis: "live", totals: { recorded: 14400, estimated: 14400, total: 28800 }, pofiBasis: "live", pofiPercentage: 100 },
    { clock: "15:00:00", stale: true, count: 3, basis: "recorded", totals: { recorded: 14400, estimated: 0, total: 14400 }, pofiBasis: "recorded", pofiPercentage: 50 },
    { clock: "15:00:00", stale: false, count: 2, basis: "recorded", totals: { recorded: 14400, estimated: 0, total: 14400 }, pofiBasis: "recorded", pofiPercentage: 50 },
    { clock: "12:30:00", stale: false, count: 3, basis: "recorded", totals: { recorded: 14400, estimated: 0, total: 14400 }, pofiBasis: "recorded", pofiPercentage: 50 },
  ]);
});

test("haftalık hedef, seçili/eksik gün ve son çalışma günü aynı plan sahibinden çözülür", () => {
  {
    const report: Report = {
      person: { id: "self", name: "Fixture", title: "", unit: "" },
      from: "2026-10-12",
      to: "2026-10-18",
      fetchedAt: at("15:00:00").toISOString(),
      passages: [
        ...[12, 13, 14, 15].flatMap((day) => [
          { date: `2026-10-${day}`, time: "08:00:00", direction: "in" as const },
          { date: `2026-10-${day}`, time: "16:00:00", direction: "out" as const },
        ]),
        ...(passages as Report["passages"]),
      ],
    };
    const shorter = readDayPlan([480, 480, 480, 480, 480, 0, 0])!;
    const longer = readDayPlan([540, 540, 540, 540, 540, 0, 0])!;
    const small = presentReport(report, shorter, at("15:00:00").getTime(), false);
    const large = presentReport(report, longer, at("15:00:00").getTime(), false);
    expect(small.days[4].source.dailyGoalSeconds).toBe(28800);
    expect(large.days[4].source.dailyGoalSeconds).toBe(46800);
    expect(small.days[4].source.exitGoalSeconds).toBe(28800);
    expect(large.days[4].source.exitGoalSeconds).toBe(46800);
    expect(small.days[4].source.pofi.state).toBe("tired");
    expect(large.days[4].source.pofi.state).toBe("working");
    for (const view of [small, large]) {
      expect(view.days[4].source.total).toBe(25200);
      expect(view.days[4].source.estimated).toBe(10800);
      expect(summarizeWeek(view.days, today).totalSeconds).toBe(140400);
    }
  }

  {
    const plan = readDayPlan([480, 0, 480, 0, 480, 0, 0])!;
    const summary = summarize(
      [
        { date: "2026-10-12", time: "08:00:00", direction: "in" },
        { date: "2026-10-12", time: "17:00:00", direction: "out" },
        { date: "2026-10-14", time: "08:00:00", direction: "in" },
        { date: "2026-10-14", time: "16:00:00", direction: "out" },
        ...passages,
      ],
      "2026-10-12",
      "2026-10-18",
      today,
    );
    expect(weeklyTarget(plan)).toBe(86400);
    const report: Report = {
      person: { id: "self", name: "Fixture", title: "", unit: "" },
      from: "2026-10-12", to: "2026-10-18", fetchedAt: at("15:00:00").toISOString(),
      passages: summary.days.flatMap(day => day.firstEntry && day.lastExit ? [
        { date: day.date, time: day.firstEntry, direction: "in" as const },
        { date: day.date, time: day.lastExit, direction: "out" as const },
      ] : []),
    };
    const view = presentReport(report, plan, at("15:00:00").getTime(), false);
    expect(view).toMatchObject({ blocked: false });
    expect(view.days[4].source.exitGoalSeconds).toBe(28800);
    expect(targetExitAt(at("08:00:00").getTime(), 28800)).toBe(at("16:00:00").getTime());
    const missing = presentReport({ ...report, passages: passages as Report["passages"] }, plan, at("15:00:00").getTime(), false);
    expect(missing.blocked).toBe(false);
    expect(missing.days[4].source.exitGoalSeconds).toBe(28800);
  }
});

test("ilerleme, grafik ölçeği ve not defteri tarihleri ortak kuralı izler", () => {
  expect(targetProgress(28799, 28800)).toEqual({ percentage: 99, remaining: 1 });
  expect(percentage(29000, 28800)).toBe(101);
  expect(percentage(0, 0)).toBe(100);
  expect(chartMaximum([])).toBe(36000);
  expect(chartMaximum([0])).toBe(36000);
  expect(chartMaximum([45000])).toBe(50400);

  const dates = pofiNotebookDates("2029-12-08", ["12-08"]);
  expect(dates).toEqual([
    "2029-12-03",
    "2029-12-04",
    "2029-12-05",
    "2029-12-06",
    "2029-12-07",
    "2029-12-08",
  ]);
  expect(defaultNotebookDate("2029-12-08", dates)).toBe("2029-12-08");
  expect(defaultNotebookDate("2029-12-09", dates)).toBe("2029-12-07");

  // Gelecek hafta içi günleri açılmaz; önceki haftanın son 3 günündeki özel gün (örn. 30 Ağustos Pazar / 8 Ağustos Cumartesi) yeni haftaya taşınır.
  expect(pofiNotebookDates("2026-08-10", ["08-08"])).toEqual(["2026-08-08", "2026-08-10"]);
  expect(pofiNotebookDates("2026-08-31", ["08-30"])).toEqual(["2026-08-30", "2026-08-31"]);
  expect(pofiNotebookDates("2026-03-20", ["2026-03-20"])).toEqual([
    "2026-03-16",
    "2026-03-17",
    "2026-03-18",
    "2026-03-19",
    "2026-03-20",
  ]);
});

test("her kural sahibi belgelenir ve çalışma zamanı UI/sunucu orkestrasyonuna bağımlı olmaz", () => {
  const directory = import.meta.dir;
  const docs = resolve(directory, "../../../docs/rules");
  const modules = readdirSync(directory).filter(
    (file) => /\.(ts|js)$/.test(file) && !file.endsWith(".test.ts"),
  );
  const issues: string[] = [];
  for (const file of modules) {
    const name = file.replace(/\.(ts|js)$/, "");
    if (!existsSync(resolve(docs, `${name}.md`))) issues.push(`missing doc: ${name}.md`);
    try {
      assertRuleImports(readFileSync(resolve(directory, file), "utf8"));
    } catch (error) {
      issues.push(`${file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  for (const file of readdirSync(docs).filter((name) => name.endsWith(".md"))) {
    const path = resolve(docs, file);
    const links = [
      ...readFileSync(path, "utf8").matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g),
    ];
    for (const [, link] of links) {
      if (!existsSync(resolve(dirname(path), link))) issues.push(`${file}: broken link ${link}`);
    }
  }
  expect(issues).toEqual([]);
});

test("giriş adı PDKS'ye gönderilecek biçimde ayrılır; hesap adı yalnız ASCII harflerini küçültür ve anahtar 64 hex karakterdir", () => {
  expect(loginUsername("  ISMAIL.ERCAN@trt.net.tr  ")).toBe("ISMAIL.ERCAN");
  expect(accountUsername("  ISMAIL.ERCAN@trt.net.tr  ")).toBe("ismail.ercan");
  expect(accountUsername("  ismail.ercan  ")).toBe("ismail.ercan");
  expect(accountUsername("İSMAİL.ŞAHİN")).toBe("İsmaİl.Şahİn");
  expect(accountUsername("ısmaıl.şahin")).toBe("ısmaıl.şahin");
  expect(loginUsername("@trt.net.tr")).toBe("");
  expect(loginUsername(null)).toBe("");

  expect(isAccountKey("a1".repeat(32))).toBe(true);
  for (const value of [null, "", "a".repeat(63), "a".repeat(65), "A".repeat(64), "g".repeat(64)]) {
    expect(isAccountKey(value)).toBe(false);
  }
});
