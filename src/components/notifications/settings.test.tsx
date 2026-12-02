import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { NotificationSettings } from "./settings";

test("NotificationSettings yinelenen açıklamaları gizler ve Telegram komutlarını chiplerle gösterir", () => {
  const html = load(renderToStaticMarkup(
    <NotificationSettings
      visible
      source={{ mode: "web", status: null, actions: null, error: "" }}
    />,
  ));

  for (const id of ["notification-approaching", "notification-reached", "notification-weeklyReached"]) {
    expect(html(`#${id}`).closest(".notification-event-heading").find("p")).toHaveLength(0);
  }

  for (const id of [
    "notification-morningBriefing",
    "notification-catchUpReached",
    "notification-dailyMeal",
    "notification-telegram-commands",
  ]) {
    expect(html(`#${id}`).closest(".notification-event-heading").find("p")).toHaveLength(1);
  }

  expect(html(".notification-command-list code").map((_, el) => html(el).text()).get())
    .toEqual(["/durum", "/hafta", "/yemek"]);

  const commandsSection = html("#notification-telegram-commands").closest(".notification-event");
  expect(commandsSection.find(".notification-switch-label").text()).toBe("Telegram");
});
