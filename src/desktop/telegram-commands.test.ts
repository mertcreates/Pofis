import { expect, test } from "bun:test";
import { emptyWorkPlans } from "@/domain/rules/work-plan";
import type { AnnualLeaveData } from "@/domain/rules/annual-leave";
import type { Report } from "@/domain/report";
import {
  formatTelegramHelpReply,
  formatTelegramLeaveReply,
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
  expect(parseTelegramCommand("/MESAI")).toBe("status");
  expect(parseTelegramCommand("/hafta")).toBe("week");
  expect(parseTelegramCommand("/yemek")).toBe("meal");
  expect(parseTelegramCommand("/menü")).toBe("meal");
  expect(parseTelegramCommand("/izin")).toBe("leave");
  expect(parseTelegramCommand("/Izin")).toBe("leave");
  expect(parseTelegramCommand("/İZİN")).toBe("leave");
  expect(parseTelegramCommand("  /IZIN@pofis_bot  ")).toBe("leave");
  expect(parseTelegramCommand("/yıllık")).toBe("leave");
  expect(parseTelegramCommand("/YILLIK")).toBe("leave");
  expect(parseTelegramCommand("/yillik")).toBe("leave");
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
  expect(formatTelegramHelpReply().body).toContain("/izin");
});

const sampleAnnualLeaveData = (
  overrides: Partial<AnnualLeaveData["summary"]> = {},
  records: AnnualLeaveData["records"] = [],
): AnnualLeaveData => ({
  source: "kkys",
  fetchedAt: "2026-10-21T08:30:00.000Z",
  summary: {
    entitlementBasisDate: null,
    seniorityYears: null,
    earnedDays: 20,
    usedDays: 6,
    pendingApprovalDays: 0,
    remainingDays: 14,
    plannedDays: null,
    remainingAfterPlannedDays: 14,
    nextEarnDate: null,
    unionLeaveRemainingDays: 0,
    compTime: { earnedDays: 0, usedDays: 0, status: "", lastUseDate: null },
    ...overrides,
  },
  records,
});

test("formatTelegramLeaveReply izin bakiyesini, sendikal kırılımı, sıradaki izni ve hata durumlarını biçimler", () => {
  const now = at("10:00:00");

  const withUnionAndUpcoming = formatTelegramLeaveReply(
    {
      kind: "ok",
      data: sampleAnnualLeaveData(
        {
          remainingDays: 12,
          unionLeaveRemainingDays: 2,
          pendingApprovalDays: 3,
          plannedDays: 3,
          remainingAfterPlannedDays: 9,
        },
        [
          {
            id: "old",
            leaveType: "Yıllık İzin",
            requestedDate: null,
            startDate: "2026-09-01",
            endDate: "2026-09-03",
            days: 3,
            status: "approved",
            statusLabel: "Onaylı",
            isBulkAdjustment: false,
          },
          {
            id: "next",
            leaveType: "Yıllık İzin",
            requestedDate: null,
            startDate: "2026-11-02",
            endDate: "2026-11-06",
            days: 5,
            status: "approved",
            statusLabel: "Onaylı",
            isBulkAdjustment: false,
          },
        ],
      ),
    },
    now,
  );
  expect(withUnionAndUpcoming.title).toBe("Yıllık izin");
  expect(withUnionAndUpcoming.body).toBe(
    "Kalan izin: 14 gün (12 yıllık + 2 sendikal)\nOnayda: 3 gün\nPlanlama sonrası: 11 gün\nSıradaki izin: 2–6 Kas (5 gün) · 12 gün sonra",
  );

  const ongoingPending = formatTelegramLeaveReply(
    {
      kind: "ok",
      data: sampleAnnualLeaveData(
        { remainingDays: 7.5 },
        [
          {
            id: "cur",
            leaveType: "Yıllık İzin",
            requestedDate: null,
            startDate: "2026-10-21",
            endDate: "2026-10-23",
            days: 3,
            status: "pending",
            statusLabel: "Amir Onayında",
            isBulkAdjustment: false,
          },
        ],
      ),
    },
    now,
  );
  expect(ongoingPending.body).toBe(
    "Kalan izin: 7,5 gün\nSıradaki izin: 21–23 Eki (3 gün · Amir Onayında) · Devam ediyor",
  );

  const missingBalanceNoUpcoming = formatTelegramLeaveReply(
    {
      kind: "ok",
      data: sampleAnnualLeaveData({ balanceMissing: true, remainingDays: 0 }, []),
    },
    now,
  );
  expect(missingBalanceNoUpcoming.body).toBe("İzin bakiyesi tanımlanmamış.\nYaklaşan izin yok.");

  expect(formatTelegramLeaveReply({ kind: "not-connected" }, now)).toEqual({
    title: "Yıllık izin",
    body: "Yıllık izin bağlantısı açık değil. Pofis’te Yıllık izin ekranından bağlandıktan sonra /izin kullanabilirsin.",
  });
  expect(formatTelegramLeaveReply({ kind: "auth-failed" }, now)).toEqual({
    title: "Yıllık izin",
    body: "Kayıtlı şifreyle yıllık izin doğrulaması yapılamadı. Pofis’te Yıllık izin ekranından giriş bilgilerini kontrol edip bağlanabilirsin.",
  });
  expect(formatTelegramLeaveReply({ kind: "source-error" }, now)).toEqual({
    title: "Yıllık izin",
    body: "Yıllık izin kaynağı bu hesap için otomatik doğrulanamadı. Pofis’te Yıllık izin ekranından kontrol edebilirsin.",
  });
  expect(formatTelegramLeaveReply({ kind: "maintenance" }, now)).toEqual({
    title: "Yıllık izin",
    body: "Yıllık izin sistemi şu anda bakımda. Biraz sonra yeniden dene.",
  });
  expect(formatTelegramLeaveReply({ kind: "unavailable" }, now)).toEqual({
    title: "Yıllık izin",
    body: "Yıllık izin bilgisi şu an alınamadı.",
  });
});
