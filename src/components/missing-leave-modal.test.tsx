import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { DEFAULT_WORK_PLAN } from "@/domain/rules/work-plan";
import { MissingLeaveModal } from "./missing-leave-modal";

const lockedNone = [false, false, false, false, false, false, false];

test("MissingLeaveModal seçimsiz başlar, onay olmadan kaydetmeyi kapatır ve kayıt/hata durumunu yansıtır", () => {
  const idle = load(renderToStaticMarkup(
    <MissingLeaveModal
      dates={["2026-10-12", "2026-10-14"]}
      today="2026-10-15"
      plan={DEFAULT_WORK_PLAN}
      defaultPlan={DEFAULT_WORK_PLAN}
      targetSeconds={144000}
      leaveDays={[]}
      locked={lockedNone}
      userLockedDays={[]}
      saving={false}
      error=""
      onConfirm={() => true}
      onDismiss={() => {}}
    />,
  ));

  expect(idle('input[type="checkbox"]')).toHaveLength(2);
  expect(idle('input[type="checkbox"]:checked')).toHaveLength(0);
  expect(idle('button[type="submit"]').attr("disabled")).toBeDefined();

  const saving = load(renderToStaticMarkup(
    <MissingLeaveModal
      dates={["2026-10-12"]}
      today="2026-10-14"
      plan={DEFAULT_WORK_PLAN}
      defaultPlan={DEFAULT_WORK_PLAN}
      targetSeconds={144000}
      leaveDays={[]}
      locked={lockedNone}
      userLockedDays={[]}
      saving
      error="Mesai planın kaydedilemedi."
      onConfirm={() => false}
      onDismiss={() => {}}
    />,
  ));

  expect(saving(".inline-notice-warning").text()).toBe("Mesai planın kaydedilemedi.");
  expect(saving('button[type="submit"]').attr("disabled")).toBeDefined();
  expect(saving(".missing-leave-dismiss").attr("disabled")).toBeDefined();
});
