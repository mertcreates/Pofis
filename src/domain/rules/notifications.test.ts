import { expect, test } from "bun:test";
import { channelMesaiNotifications, defaultNotificationPreferences, mesaiNotifications, readNotificationPreferences } from "./notifications";

const at = (clock: string) => Date.parse(`2026-10-21T${clock}+03:00`);
const goal = { date: "2026-10-21", at: at("17:00:00") };
const preferences = defaultNotificationPreferences();

test("tüm türler ve kanallar kullanıcı açana kadar kapalıdır; süre sınırı ve eski kayıt uyumu doğrulanır", () => {
  expect(preferences).toEqual({
    leadMinutes: 10,
    approaching: { native: false, telegram: false },
    reached: { native: false, telegram: false },
    catchUpReached: { native: false, telegram: false },
  });
  // catchUpReached olmayan eski v1 kayıtlar varsayılan kapalı değerle okunur.
  expect(readNotificationPreferences({
    leadMinutes: 15,
    approaching: { native: true, telegram: false },
    reached: { native: false, telegram: true },
  })).toEqual({
    leadMinutes: 15,
    approaching: { native: true, telegram: false },
    reached: { native: false, telegram: true },
    catchUpReached: { native: false, telegram: false },
  });
  for (const leadMinutes of [0, 121, 1.5, NaN]) expect(() => readNotificationPreferences({ ...preferences, leadMinutes })).toThrow();
  expect(() => readNotificationPreferences({ ...preferences, reached: { native: true } })).toThrow();
  expect(() => readNotificationPreferences({ ...preferences, catchUpReached: { native: true } })).toThrow();
});

test("hedef saati ile açığı kapatma saati çakışma ve birleştirme kurallarına uyar", () => {
  const bothOn = {
    ...preferences,
    approaching: { native: true, telegram: false },
    reached: { native: true, telegram: false },
    catchUpReached: { native: true, telegram: false },
  };
  const spacedGoal = { date: goal.date, at: at("17:00:00"), catchUpAt: at("17:45:00") };

  // Açığı kapatma için ayrı ön uyarı üretilmez; hedef saati ile 45 dk aralıkta ayrı iki bildirim üretilir.
  expect(channelMesaiNotifications(spacedGoal, bothOn, "native", goal.date, at("16:50:00"), at("16:00:00")))
    .toEqual([{
      key: "2026-10-21:approaching",
      kind: "approaching",
      dueAt: at("16:50:00"),
      expiresAt: at("16:51:00"),
      title: expect.any(String),
      body: expect.stringContaining("17:00"),
    }]);
  expect(channelMesaiNotifications(spacedGoal, bothOn, "native", goal.date, at("17:35:00"), at("16:00:00")))
    .toEqual([]);
  expect(channelMesaiNotifications(spacedGoal, bothOn, "native", goal.date, at("17:00:15"), at("16:00:00"))
    .map(item => [item.kind, item.key]))
    .toEqual([["reached", "2026-10-21:reached"]]);
  expect(channelMesaiNotifications(spacedGoal, bothOn, "native", goal.date, at("17:45:10"), at("16:00:00"))
    .map(item => [item.kind, item.key, item.body]))
    .toEqual([["catchUpReached", "2026-10-21:catch-up-reached", expect.stringContaining("17:45")]]);

  // 1 dakikadan kısa veya aynı dakikadaki hedef + açık kapatma tek birleşik bildirim üretir.
  const closeGoal = { date: goal.date, at: at("17:00:10"), catchUpAt: at("17:00:45") };
  expect(channelMesaiNotifications(closeGoal, bothOn, "native", goal.date, at("17:00:50"), at("16:00:00")))
    .toEqual([{
      key: "2026-10-21:reached",
      kind: "reached",
      dueAt: at("17:00:45"),
      expiresAt: at("17:01:45"),
      title: "Hedef çıkış ve açık tamamlandı",
      body: expect.stringContaining("17:00"),
    }]);

  // Çıkış bildirimi kapalıyken aynı dakikadaki açığı kapatma yalnız kendi bildirimini üretir.
  const onlyCatchUp = { ...preferences, catchUpReached: { native: true, telegram: false } };
  expect(channelMesaiNotifications(closeGoal, onlyCatchUp, "native", goal.date, at("17:00:50"), at("16:00:00"))
    .map(item => [item.kind, item.key]))
    .toEqual([["catchUpReached", "2026-10-21:catch-up-reached"]]);

  // catchUpAt <= at durumunda ikinci bildirim üretilmez; geçersiz veya aynı/önceki catchUp yok sayılır.
  expect(channelMesaiNotifications({ date: goal.date, at: at("17:00:00"), catchUpAt: at("17:00:00") }, bothOn, "native", goal.date, at("17:00:10"), at("16:00:00"))
    .map(item => item.kind))
    .toEqual(["reached"]);
});

test("16:50 ön bildirimi, 17:00 hedefi ve bir dakikalık geçerlilik bağımsız saatlerle sınanır", () => {
  const run = (time: string) => mesaiNotifications(goal, preferences, goal.date, at(time), at("16:00:00"));
  expect(run("16:49:59")).toEqual([]);
  expect(run("16:50:00")[0]).toMatchObject({ key: "2026-10-21:approaching", dueAt: at("16:50:00"), expiresAt: at("16:51:00") });
  expect(run("16:50:59")[0].body).toContain("17:00");
  expect(run("16:51:00")).toEqual([]);
  expect(run("17:00:00")[0].kind).toBe("reached");
  expect(run("17:01:00")).toEqual([]);
});

test("önceki gün, hedef yokluğu, açılış ve uyanma öncesindeki eşikler atlanır", () => {
  for (const selected of [null, { ...goal, date: "2026-10-20" }])
    expect(mesaiNotifications(selected, preferences, goal.date, at("17:00:10"), at("16:00:00"))).toEqual([]);
  expect(mesaiNotifications(goal, preferences, goal.date, at("17:00:10"), at("17:00:01"))).toEqual([]);
});
