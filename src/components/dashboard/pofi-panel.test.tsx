import { expect, test } from "bun:test";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { prepareReport, type Report } from "@/domain/report";
import { summarizeWeek } from "@/domain/rules/week";
import { DEFAULT_WORK_PLAN } from "@/domain/rules/work-plan";
import { WeekChart } from "../attendance/week-chart";
import { PofiPanel } from "./pofi-panel";
import { WeeklyTotal } from "./weekly-total";

test("canlı saniye tiklerinde PofiPanel gereksiz yeniden çizimden kaçınır, haftalık bileşenler yalnız bugünü günceller", () => {
  const report: Report = {
    person: { id: "self", name: "Örnek", title: "", unit: "" },
    from: "2026-10-12",
    to: "2026-10-18",
    fetchedAt: "2026-10-14T11:00:00.000Z",
    passages: [
      { date: "2026-10-12", time: "09:00:00", direction: "in" },
      { date: "2026-10-12", time: "17:00:00", direction: "out" },
      { date: "2026-10-14", time: "09:00:00", direction: "in" },
    ],
  };
  const project = prepareReport(report, DEFAULT_WORK_PLAN, "2026-10-14", false);
  const t1 = Date.parse("2026-10-14T14:00:00+03:00");
  const t2 = Date.parse("2026-10-14T14:00:01+03:00");
  const tCompleted = Date.parse("2026-10-14T17:05:00+03:00");

  const first = project(t1);
  const second = project(t2);
  const completed = project(tCompleted);

  expect(first.days[0]).toBe(second.days[0]);
  expect(first.days[1]).toBe(second.days[1]);
  expect(first.days[2]).not.toBe(second.days[2]);
  expect(second.days[2].source.total).toBe(5 * 3600 + 1);

  type PofiProps = ComponentProps<typeof PofiPanel>;
  const compare = (PofiPanel as unknown as { compare?: (prev: PofiProps, next: PofiProps) => boolean }).compare;
  expect(typeof compare).toBe("function");

  const noopOpen = () => {};
  const minuteNow = Math.floor(t1 / 60_000) * 60_000;
  const props1: PofiProps = { day: first.days[2], now: minuteNow, onOpen: noopOpen };
  const props2: PofiProps = { day: second.days[2], now: minuteNow, onOpen: noopOpen };
  const propsCompleted: PofiProps = {
    day: completed.days[2],
    now: Math.floor(tCompleted / 60_000) * 60_000,
    onOpen: noopOpen,
  };

  expect(compare!(props1, props2)).toBe(true);
  expect(compare!(props2, propsCompleted)).toBe(false);

  const pofiHtml = load(renderToStaticMarkup(<PofiPanel {...props2} />));
  expect(pofiHtml(".pofi-message-copy").text()).toContain(first.days[2].source.pofi.message);

  const chartHtml = load(renderToStaticMarkup(
    <WeekChart days={second.days} today="2026-10-14" start="2026-10-12" current />,
  ));
  expect(chartHtml(".chart-column.today strong").text()).toBe("05:00:01");

  const summary = summarizeWeek(second.days, "2026-10-14");
  const totalHtml = load(renderToStaticMarkup(
    <WeeklyTotal
      days={second.days}
      target={40 * 3600}
      summary={summary}
      isCurrent
      leaveDays={[]}
      today="2026-10-14"
      onSelectDay={() => {}}
    />,
  ));
  expect(totalHtml(".weekly-total-reading .metric-value").text()).toBe("13 sa 1 sn");
  expect(totalHtml(".weekly-ruler-day.is-today").length).toBe(1);
});
