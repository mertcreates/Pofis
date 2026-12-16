import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { DEFAULT_WORK_PLAN } from "@/domain/rules/work-plan";
import { MissingLeaveModal } from "./missing-leave-modal";

const lockedNone = [false, false, false, false, false, false, false];

test("tek kayıtsız günde de seçimsiz onay kutusu ve sade haftalık hedef gösterir", () => {
  const html = load(renderToStaticMarkup(
    <MissingLeaveModal
      dates={["2026-10-12"]}
      today="2026-10-14"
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

  expect(html(".app-modal-header h2").text()).toBe("İzinli miydin?");
  expect(html(".app-modal-header p").text()).toBe("Bu gün için giriş-çıkış kaydı yok.");
  expect(html('input[type="checkbox"]')).toHaveLength(1);
  expect(html('input[type="checkbox"]:checked')).toHaveLength(0);
  expect(html(".missing-leave-day-name").text()).toBe("Pazartesi");
  expect(html(".missing-leave-day-date").text()).toBe("12 Ekim");
  expect(html(".missing-leave-summary dt").text()).toBe("Haftalık hedef");
  expect(html(".missing-leave-summary dd").text()).toBe("40 sa");
  expect(html(".missing-leave-dismiss").text()).toBe("İzinli değilim");
  const submit = html('button[type="submit"]');
  expect(submit.text()).toBe("İzinli işaretle");
  expect(submit.attr("disabled")).toBeDefined();
  expect(html("dialog").text()).not.toContain("−8 sa");
  expect(html("dialog").text()).not.toContain("Mesai planından");
});

test("birden çok kayıtsız günde seçimsiz onay kutuları sunar ve seçim olmadan kaydetmeyi kapatır", () => {
  const html = load(renderToStaticMarkup(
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

  expect(html(".app-modal-header h2").text()).toBe("İzinli miydin?");
  expect(html(".app-modal-header p").text()).toBe("Bu günler için giriş-çıkış kaydı yok.");
  expect(html('input[type="checkbox"]')).toHaveLength(2);
  expect(html('input[type="checkbox"]:checked')).toHaveLength(0);
  expect(html(".missing-leave-day-name").map((_, el) => html(el).text()).get())
    .toEqual(["Pazartesi", "Çarşamba"]);
  expect(html(".missing-leave-day-date").map((_, el) => html(el).text()).get())
    .toEqual(["12 Ekim", "14 Ekim"]);
  expect(html(".missing-leave-summary dt").text()).toBe("Haftalık hedef");
  expect(html(".missing-leave-summary dd").text()).toBe("40 sa");
  const submit = html('button[type="submit"]');
  expect(submit.text()).toBe("İzinli işaretle");
  expect(submit.attr("disabled")).toBeDefined();
});

test("hata mesajını ve kayıt sırasında devre dışı durumu gösterir", () => {
  const html = load(renderToStaticMarkup(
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

  expect(html(".inline-notice-warning").text()).toBe("Mesai planın kaydedilemedi.");
  expect(html('button[type="submit"]').text()).toBe("Kaydediliyor…");
  expect(html('button[type="submit"]').attr("disabled")).toBeDefined();
  expect(html(".missing-leave-dismiss").attr("disabled")).toBeDefined();
});
