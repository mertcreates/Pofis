import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { presentReport, type Report } from "@/domain/report";
import { DEFAULT_WORK_PLAN } from "@/domain/rules/work-plan";
import { ReportTable } from "./report-table";

test("izinli günler geçmiş, bugün ve gelecekte masaüstü ve kompakt görünümde sade durum satırı gösterir", () => {
  for (const compact of [true, false]) {
    const now = Date.parse("2026-10-14T18:00:00+03:00");
    const report: Report = {
      person: { id: "self", name: "Örnek kullanıcı", title: "", unit: "" },
      from: "2026-10-12", to: "2026-10-18", fetchedAt: new Date(now).toISOString(),
      passages: [
        { date: "2026-10-12", time: "08:00:00", direction: "in" },
        { date: "2026-10-12", time: "10:00:00", direction: "out" },
      ],
    };
    const { days } = presentReport(report, DEFAULT_WORK_PLAN, now, false);
    const html = load(renderToStaticMarkup(<ReportTable days={days} today="2026-10-14" compact={compact} leaveDays={[0, 2, 4]} />));
    const rows = compact ? html(".report-accordion > *") : html("tbody > tr:not(.report-detail-row)");
    expect(rows).toHaveLength(5);
    for (const index of [0, 2, 4]) {
      const row = rows.eq(index);
      expect(row.find(".report-status").text()).toBe("İzinli");
      expect(row.find("time, summary, button, .report-accordion-clocks, .report-accordion-total, .report-duration, .report-day-facts")).toHaveLength(0);
      expect(row.text()).not.toContain("İlk giriş");
      expect(row.text()).not.toContain("Son çıkış");
    }
    for (const index of [1, 3]) expect(rows.eq(index).text()).not.toContain("İzinli");
    const regular = load(renderToStaticMarkup(<ReportTable days={days} today="2026-10-14" compact={compact} leaveDays={[]} />));
    expect(regular(".report-accordion, tbody").text()).toContain("08:00");
    expect(regular(".report-accordion, tbody").text()).toContain("10:00");
    expect(regular(".report-accordion, tbody").text()).toContain("2 sa");
  }
});

test("kayıtsız geçmiş iş gününde satır içi İzinli işaretle, İzni kaldır, yarım izin ve kilit koruması çalışır", () => {
  for (const compact of [true, false]) {
    const now = Date.parse("2026-10-14T18:00:00+03:00");
    const report: Report = {
      person: { id: "self", name: "Örnek kullanıcı", title: "", unit: "" },
      from: "2026-10-12", to: "2026-10-18", fetchedAt: new Date(now).toISOString(),
      passages: [
        { date: "2026-10-14", time: "09:00:00", direction: "in" },
        { date: "2026-10-14", time: "13:00:00", direction: "out" },
      ],
    };
    const { days } = presentReport(report, [480, 0, 240, 480, 480, 0, 0], now, false);
    const html = load(renderToStaticMarkup(
      <ReportTable
        days={days}
        today="2026-10-14"
        compact={compact}
        leaveDays={[1]}
        halfLeaveDays={[2]}
        lockedDays={[false, false, false, false, false, false, false]}
        userLockedDays={[]}
        onToggleLeave={() => {}}
      />,
    ));
    const rows = compact ? html(".report-accordion > *") : html("tbody > tr:not(.report-detail-row)");
    // Pazartesi (0): kayıtsız geçmiş gün -> İzinli işaretle; kompakt modda <summary> içinde düğme yok.
    const markBtn = rows.eq(0).find(".report-inline-leave-btn");
    expect(markBtn.text()).toBe("İzinli işaretle");
    expect(markBtn.attr("aria-label")).toBe("12 Ekim Pazartesi: İzinli işaretle");
    if (compact) expect(html("summary button")).toHaveLength(0);
    // Salı (1): izinli düzenlenebilir gün -> İzni kaldır
    const removeBtn = rows.eq(1).find(".report-inline-leave");
    expect(removeBtn.text()).toBe("İzni kaldır");
    expect(removeBtn.attr("aria-label")).toBe("13 Ekim Salı: İzni kaldır");
    expect(removeBtn.hasClass("text-button")).toBe(false);
    // Çarşamba (2): yarım izin etiketi
    expect(rows.eq(2).text()).toContain("Yarım gün izin");

    // Kullanıcı kilidi açıkken satır içi izin eylemleri gizlenir.
    const lockedHtml = load(renderToStaticMarkup(
      <ReportTable
        days={days}
        today="2026-10-14"
        compact={compact}
        leaveDays={[1]}
        lockedDays={[true, false, false, false, false, false, false]}
        userLockedDays={[1]}
        onToggleLeave={() => {}}
      />,
    ));
    expect(lockedHtml(".report-inline-leave-btn")).toHaveLength(0);
    expect(lockedHtml(".report-inline-leave")).toHaveLength(0);
  }
});
