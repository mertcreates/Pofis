import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { DEFAULT_WORK_PLAN, weeklyTarget } from "@/domain/rules/work-plan";
import { PlanEditor } from "./plan-editor";
import { PlanSummary } from "./plan-summary";

test.each([
  [39, "Hedefe kalan"],
  [41, "Hedefi aşan"],
] as const)("%s saatlik beklenen toplamda fark ortak üst özette gösterilir", (hours, label) => {
  const html = load(renderToStaticMarkup(<PlanSummary targetSeconds={40 * 3600} totalSeconds={hours * 3600} />));
  expect(html("dt").map((_, el) => html(el).text()).get()).toEqual(["Haftalık hedef", "Beklenen toplam", label]);
  expect(html(".work-plan-difference dd").text()).toBe("1 sa");
});

test("bilinmeyen toplamda toplam ve fark üretilmez; eşitlikte fark satırı gerekmez", () => {
  const unknown = load(renderToStaticMarkup(<PlanSummary targetSeconds={144000} totalSeconds={null} />));
  expect(unknown("dt").text()).toBe("Haftalık hedef");
  const equal = load(renderToStaticMarkup(<PlanSummary targetSeconds={144000} totalSeconds={144000} />));
  expect(equal("dt")).toHaveLength(2);
});

test("PlanEditor kapsam dışı resmî tatil yılında bilgi notu gösterir, kapsam içi yılda göstermez", () => {
  const uncovered = load(renderToStaticMarkup(
    <PlanEditor
      plan={DEFAULT_WORK_PLAN}
      defaultPlan={DEFAULT_WORK_PLAN}
      days={[]}
      special={false}
      ready
      week="2028-01-03"
      today="2028-01-04"
      error=""
      targetSeconds={weeklyTarget(DEFAULT_WORK_PLAN)}
      onSave={() => true}
      onSaveDefault={() => true}
      onReset={() => true}
      onClose={() => {}}
    />,
  ));
  expect(uncovered(".inline-notice-info").text()).toContain("2028 resmî tatil takvimi henüz dahil değil (mevcut kapsam: 2026–2027).");

  const covered = load(renderToStaticMarkup(
    <PlanEditor
      plan={DEFAULT_WORK_PLAN}
      defaultPlan={DEFAULT_WORK_PLAN}
      days={[]}
      special={false}
      ready
      week="2026-10-26"
      today="2026-10-26"
      error=""
      targetSeconds={weeklyTarget(DEFAULT_WORK_PLAN)}
      onSave={() => true}
      onSaveDefault={() => true}
      onReset={() => true}
      onClose={() => {}}
    />,
  ));
  expect(covered(".inline-notice-info")).toHaveLength(0);
});
