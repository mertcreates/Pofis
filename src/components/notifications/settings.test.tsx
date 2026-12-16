import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { defaultNotificationPreferences } from "@/domain/rules/notifications";
import { ui } from "@/lib/ui-text.js";
import {
  buildNotificationPreview,
  NotificationInlinePreview,
  NotificationSettings,
} from "./settings";

test("NotificationSettings yinelenen açıklamaları gizler ve tüm satırlarda kapalı satır içi Örnek açıcısı sunar", () => {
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

  // Başlangıçta sağ sütun önizleme kartı yoktur ve satır içi örnekler kapalıdır.
  expect(html(".notification-preview")).toHaveLength(0);
  expect(html(".notification-preview-inline")).toHaveLength(0);

  const toggles = html(".notification-preview-toggle");
  expect(toggles).toHaveLength(7);
  expect(toggles.map((_, el) => html(el).attr("aria-expanded")).get()).toEqual([
    "false", "false", "false", "false", "false", "false", "false",
  ]);
  expect(toggles.map((_, el) => html(el).attr("aria-controls")).get()).toEqual([
    "notification-preview-morningBriefing",
    "notification-preview-approaching",
    "notification-preview-reached",
    "notification-preview-catchUpReached",
    "notification-preview-weeklyReached",
    "notification-preview-dailyMeal",
    "notification-preview-telegramCommands",
  ]);

  // Web salt okunur modda tercih anahtarları kilitli kalırken Örnek açıcıları erişilebilir kalır.
  expect(toggles.filter("[disabled]")).toHaveLength(0);
  expect(html('.notification-reminders input[role="switch"][disabled]').length).toBeGreaterThan(0);
  expect(html("#notification-meal-city").attr("disabled")).toBe("disabled");
  expect(html("#notification-meal-city option")).toHaveLength(8);

  // Masaüstü aktif durumda sağ sütunda yalnızca Bildirim kanalları yer alır ve seçili şehir yansır.
  const desktopHtml = load(renderToStaticMarkup(
    <NotificationSettings
      visible
      source={{
        mode: "desktop",
        status: {
          active: true,
          preferences: { ...defaultNotificationPreferences(), leadMinutes: 25, mealTime: "12:15", mealCity: "izmir" },
          telegram: { connected: true, label: "@pofis_test_bot" },
          nativeSupported: true,
          secureStorageAvailable: true,
          lastRefreshAt: null,
          refreshError: "",
          recordError: "",
          deliveryErrors: {},
        },
        actions: null,
        error: "",
      }}
    />,
  ));
  expect(desktopHtml(".notification-layout > *")).toHaveLength(2);
  expect(desktopHtml(".notification-layout > .notification-channels h2").text()).toBe(ui.notifications.channelsTitle);
  expect(desktopHtml('#notification-meal-city option[selected]').attr("value")).toBe("izmir");
});

test("NotificationInlinePreview masaüstü ve Telegram kanallarını doğru sunar", () => {
  const sample = { leadMinutes: 25, mealTime: "12:15" };

  const nativeHtml = load(renderToStaticMarkup(
    <NotificationInlinePreview
      id="notification-preview-approaching"
      preview={buildNotificationPreview("approaching", sample)}
      channel="native"
      telegramLabel="@pofis_test_bot"
      onChannelChange={() => {}}
    />,
  ));
  expect(nativeHtml("#notification-preview-approaching")).toHaveLength(1);
  expect(nativeHtml(".notification-preview-channels button").map((_, el) => nativeHtml(el).text()).get())
    .toEqual([ui.notifications.native, ui.notifications.telegram]);
  expect(nativeHtml(".notification-preview-icon").attr("src")).toBe("/pofi/pofi-mark-256.png");
  expect(nativeHtml(".notification-preview-title").text()).toBe(ui.notificationMessages.approachingTitle);
  expect(nativeHtml(".notification-preview-body").text()).toBe(ui.notificationMessages.approachingBody("17:00", 25));

  const mealPreview = buildNotificationPreview("dailyMeal", sample);
  const telegramMealHtml = load(renderToStaticMarkup(
    <NotificationInlinePreview
      id="notification-preview-dailyMeal"
      preview={mealPreview}
      channel="telegram"
      telegramLabel="@pofis_test_bot"
      onChannelChange={() => {}}
    />,
  ));
  expect(mealPreview.telegramBody).toBeTruthy();
  expect(telegramMealHtml(".notification-preview-body").text()).toBe(mealPreview.telegramBody!);

  // Yalnız Telegram destekleyen komut satırında Masaüstü/Telegram seçicisi gizlenir.
  const commandsHtml = load(renderToStaticMarkup(
    <NotificationInlinePreview
      id="notification-preview-telegramCommands"
      preview={buildNotificationPreview("telegramCommands", sample)}
      channel="native"
      telegramLabel="@pofis_test_bot"
      onChannelChange={() => {}}
    />,
  ));
  expect(commandsHtml(".notification-preview-channels")).toHaveLength(0);
  expect(commandsHtml(".notification-preview-surface").hasClass("is-telegram")).toBe(true);
  expect(commandsHtml(".notification-preview-sender").text()).toBe("@pofis_test_bot");
});

test("buildNotificationPreview tüm bildirim türlerini gerçek metin sahiplerinden canlı üretir", () => {
  const sample = { leadMinutes: 25, mealTime: "12:15" };

  expect(buildNotificationPreview("morningBriefing", sample)).toEqual({
    title: ui.notificationMessages.morningBriefingTitle,
    body: ui.notificationMessages.morningBriefingBody(
      "09:00",
      "17:00",
      null,
      "Orman Kebabı · Hünkar Beğendi · Vejetaryen: Musakka",
    ),
    time: "09:00",
    channels: ["native", "telegram"],
  });
  expect(buildNotificationPreview("approaching", sample)).toEqual({
    title: ui.notificationMessages.approachingTitle,
    body: ui.notificationMessages.approachingBody("17:00", 25),
    time: "16:35",
    channels: ["native", "telegram"],
  });
  expect(buildNotificationPreview("reached", sample).body).toBe(ui.notificationMessages.reachedBody("17:00"));
  expect(buildNotificationPreview("catchUpReached", sample).body).toBe(ui.notificationMessages.catchUpReachedBody("17:45"));
  expect(buildNotificationPreview("weeklyReached", sample).body).toBe(
    ui.notificationMessages.weeklyReachedBody("17:00", `40 ${ui.units.hour}`),
  );
  expect(buildNotificationPreview("dailyMeal", sample)).toEqual({
    title: ui.notificationMessages.dailyMealTitle,
    body:
      "Ana yemek: Orman Kebabı · Hünkar Beğendi\n" +
      "Vejetaryen: Musakka\n" +
      "Çorba: Ezogelin Çorba · Yanına: Pirinç Pilavı",
    telegramBody:
      "Ana yemek: Orman Kebabı · Hünkar Beğendi\n" +
      "Vejetaryen: Musakka\n" +
      "Çorba: Ezogelin Çorba\n" +
      "Yanına: Pirinç Pilavı\n" +
      "Tatlı / içecek: Sütlaç · İçecek\n" +
      "Diğer seçenekler: Cacık\n" +
      "Salata: Mevsim Salata",
    time: "12:15",
    channels: ["native", "telegram"],
  });
  expect(buildNotificationPreview("telegramCommands", sample)).toEqual({
    title: ui.telegramCommandReplies.statusTitle,
    body: `${ui.todayWork}: 5 ${ui.units.hour} 20 ${ui.units.minute} (${ui.mesaiOngoing})\n${ui.targetExit}: 17:00 · 2 ${ui.units.hour} 40 ${ui.units.minute} kaldı\n(${ui.notifications.previewCommandHint("/durum")})`,
    time: "14:20",
    channels: ["telegram"],
  });
});
