import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { WeekPicker } from "./week-picker";

test("geçmiş haftadayken Bu haftaya dön kısayolu görünür, güncel haftada gizlenir", () => {
  const past = load(renderToStaticMarkup(
    <WeekPicker week="2026-10-05" today="2026-10-15" firstWeek="2026-09-21" onSelect={() => {}} />,
  ));
  expect(past(".week-current-shortcut").text()).toContain("Bu haftaya dön");

  const current = load(renderToStaticMarkup(
    <WeekPicker week="2026-10-12" today="2026-10-15" firstWeek="2026-09-21" onSelect={() => {}} />,
  ));
  expect(current(".week-current-shortcut")).toHaveLength(0);
});
