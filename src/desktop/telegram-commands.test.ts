import { expect, test } from "bun:test";
import { emptyWorkPlans } from "@/domain/rules/work-plan";
import type { Report } from "@/domain/report";
import {
  formatTelegramHelpReply,
  formatTelegramMealReply,
  formatTelegramStatusReply,
  formatTelegramWeekReply,
  parseTelegramCommand,
} from "./telegram-commands";

const at = (clock: string) => Date.parse(`2026-10-21T${clock}+03:00`);

const sampleReport = (): Report => ({
  person: { id: "self", name: "Örnek", title: "", unit: "" },
  from: "2026-10-19",
  to: "2026-10-25",
  fetchedAt: new Date(at("14:00:00")).toISOString(),
  passages: [
    { date: "2026-10-19", time: "09:00:00", direction: "in" },
    { date: "2026-10-19", time: "17:00:00", direction: "out" },
    { date: "2026-10-20", time: "09:00:00", direction: "in" },
    { date: "2026-10-20", time: "16:30:00", direction: "out" },
    { date: "2026-10-21", time: "09:00:00", direction: "in" },
  ],
});

test("parseTelegramCommand komutları, bot sonekini ve komut dışı metinleri doğru ayırır", () => {
  expect(parseTelegramCommand("/durum")).toBe("status");
  expect(parseTelegramCommand("  /DURUM@pofis_bot extra  ")).toBe("status");
  expect(parseTelegramCommand("/mesai")).toBe("status");
  expect(parseTelegramCommand("/hafta")).toBe("week");
  expect(parseTelegramCommand("/yemek")).toBe("meal");
  expect(parseTelegramCommand("/menü")).toBe("meal");
  expect(parseTelegramCommand("/yardım")).toBe("help");
  expect(parseTelegramCommand("/help")).toBe("help");
  expect(parseTelegramCommand("/start")).toBe("help");
  expect(parseTelegramCommand("merhaba")).toBeNull();
  expect(parseTelegramCommand("/bilinmeyen")).toBeNull();
});

test("Telegram komut yanıtlayıcıları günlük durum, haftalık özet ve yemek menüsünü biçimler", () => {
  const plans = emptyWorkPlans();
  const report = sampleReport();
  const now = at("14:00:00");

  const status = formatTelegramStatusReply(report, plans, now);
  expect(status.title).toBe("Bugünkü durum");
  expect(status.body).toContain("5 sa");
  expect(status.body).toContain("Hedef çıkış: 17:00");
  expect(status.body).toContain("17:30");

  const week = formatTelegramWeekReply(report, plans, now);
  expect(week.title).toBe("Haftalık özet");
  expect(week.body).toContain("20 sa 30 dk / 40 sa");
  expect(week.body).toContain("Hedefe kalan: 19 sa 30 dk");

  expect(formatTelegramStatusReply(null, plans, now).body).toContain("Henüz mesai verisi alınamadı");
  expect(formatTelegramWeekReply(report, null, now).body).toContain("Henüz mesai verisi alınamadı");

  expect(formatTelegramMealReply({ summary: "Orman Kebabı", detail: "Ana yemek: Orman Kebabı\nÇorba: Mercimek" }))
    .toEqual({ title: "Bugünün yemeği", body: "Ana yemek: Orman Kebabı\nÇorba: Mercimek" });
  expect(formatTelegramMealReply(null)).toEqual({ title: "Bugünün yemeği", body: "Bugün için yemek menüsü bulunamadı." });
  expect(formatTelegramMealReply(null, true)).toEqual({ title: "Bugünün yemeği", body: "Yemek menüsü şu an alınamadı." });

  expect(formatTelegramHelpReply().body).toContain("/durum");
  expect(formatTelegramHelpReply().body).toContain("/hafta");
  expect(formatTelegramHelpReply().body).toContain("/yemek");
});
