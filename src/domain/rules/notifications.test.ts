import { expect, test } from "bun:test";
import {
  channelMealNotification,
  channelMesaiNotifications,
  channelMorningBriefingNotification,
  defaultNotificationPreferences,
  isValidNotificationClock,
  mesaiNotifications,
  morningBriefingTomorrowNote,
  readNotificationPreferences,
} from "./notifications";
import { changeWeekPlan, emptyWorkPlans } from "./work-plan";

const at = (clock: string) => Date.parse(`2026-10-21T${clock}+03:00`);
const goal = { date: "2026-10-21", at: at("17:00:00") };
const preferences = defaultNotificationPreferences();

test("tüm türler ve kanallar kullanıcı açana kadar kapalıdır; süre sınırı ve eski kayıt uyumu doğrulanır", () => {
  expect(preferences).toEqual({
    leadMinutes: 10,
    approaching: { native: false, telegram: false },
    reached: { native: false, telegram: false },
    catchUpReached: { native: false, telegram: false },
    weeklyReached: { native: false, telegram: false },
    dailyMeal: { native: false, telegram: false },
    morningBriefing: { native: false, telegram: false },
    mealTime: "11:30",
    mealCity: "istanbul",
    telegramCommands: false,
  });
  // catchUpReached, weeklyReached, dailyMeal, morningBriefing, mealTime, mealCity ve telegramCommands olmayan eski v1 kayıtlar varsayılan değerle okunur.
  expect(readNotificationPreferences({
    leadMinutes: 15,
    approaching: { native: true, telegram: false },
    reached: { native: false, telegram: true },
  })).toEqual({
    leadMinutes: 15,
    approaching: { native: true, telegram: false },
    reached: { native: false, telegram: true },
    catchUpReached: { native: false, telegram: false },
    weeklyReached: { native: false, telegram: false },
    dailyMeal: { native: false, telegram: false },
    morningBriefing: { native: false, telegram: false },
    mealTime: "11:30",
    mealCity: "istanbul",
    telegramCommands: false,
  });
  expect(readNotificationPreferences({ ...preferences, mealCity: "ANKARA" }).mealCity).toBe("ankara");
  for (const mealCity of ["", "bursa", 123, null]) {
    expect(() => readNotificationPreferences({ ...preferences, mealCity })).toThrow();
  }
  for (const leadMinutes of [0, 121, 1.5, NaN]) expect(() => readNotificationPreferences({ ...preferences, leadMinutes })).toThrow();
  expect(() => readNotificationPreferences({ ...preferences, reached: { native: true } })).toThrow();
  expect(() => readNotificationPreferences({ ...preferences, catchUpReached: { native: true } })).toThrow();
  expect(() => readNotificationPreferences({ ...preferences, weeklyReached: { native: true } })).toThrow();
  expect(() => readNotificationPreferences({ ...preferences, dailyMeal: { native: true } })).toThrow();
  expect(() => readNotificationPreferences({ ...preferences, morningBriefing: { native: true } })).toThrow();
  for (const mealTime of ["", "24:00", "11:60", "1130", 1130]) {
    expect(isValidNotificationClock(mealTime)).toBe(false);
    expect(() => readNotificationPreferences({ ...preferences, mealTime })).toThrow();
  }
  expect(() => readNotificationPreferences({ ...preferences, telegramCommands: "yes" })).toThrow();
});

test("günün yemek menüsü seçilen saatte tetiklenir; boş menü ve açılış öncesini atlar", () => {
  const mealOn = {
    ...preferences,
    dailyMeal: { native: true, telegram: false },
    mealTime: "12:15",
  };
  expect(channelMealNotification(goal.date, "Orman Kebabı · Hünkar Beğendi", mealOn, "native", at("12:14:59"), at("09:00:00"))).toBeNull();
  expect(channelMealNotification(goal.date, "Orman Kebabı · Hünkar Beğendi", mealOn, "native", at("12:15:10"), at("09:00:00"))).toEqual({
    key: "2026-10-21:daily-meal",
    kind: "dailyMeal",
    dueAt: at("12:15:00"),
    expiresAt: at("12:16:00"),
    title: "Bugünün yemeği",
    body: "Orman Kebabı · Hünkar Beğendi",
  });
  expect(channelMealNotification(goal.date, "Orman Kebabı", mealOn, "native", at("12:16:00"), at("09:00:00"))).toBeNull();
  expect(channelMealNotification(goal.date, null, mealOn, "native", at("12:15:10"), at("09:00:00"))).toBeNull();
  expect(channelMealNotification(goal.date, "   ", mealOn, "native", at("12:15:10"), at("09:00:00"))).toBeNull();
  expect(channelMealNotification(goal.date, "Orman Kebabı", mealOn, "native", at("12:15:10"), at("12:15:05"))).toBeNull();
  expect(channelMealNotification(goal.date, "Orman Kebabı", mealOn, "telegram", at("12:15:10"), at("09:00:00"))).toBeNull();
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

test("haftalık hedef erken saatte ayrı, günlük hedefle aynı dakikada tek birleşik bildirim üretir", () => {
  const withWeekly = {
    ...preferences,
    reached: { native: true, telegram: false },
    weeklyReached: { native: true, telegram: false },
  };
  const earlyWeeklyGoal = {
    date: goal.date,
    at: at("17:00:00"),
    weeklyAt: at("15:00:00"),
    weeklyTargetSeconds: 40 * 3600,
  };
  expect(channelMesaiNotifications(earlyWeeklyGoal, withWeekly, "native", goal.date, at("15:00:15"), at("09:00:00")))
    .toEqual([{
      key: "2026-10-21:weekly-reached",
      kind: "weeklyReached",
      dueAt: at("15:00:00"),
      expiresAt: at("15:01:00"),
      title: "Haftalık hedefin tamamlandı",
      body: expect.stringContaining("40 sa"),
    }]);
  expect(channelMesaiNotifications(earlyWeeklyGoal, withWeekly, "native", goal.date, at("17:00:15"), at("09:00:00"))
    .map(item => [item.kind, item.key]))
    .toEqual([["reached", "2026-10-21:reached"]]);

  const alignedGoal = {
    date: goal.date,
    at: at("17:00:00"),
    weeklyAt: at("17:00:00"),
    weeklyTargetSeconds: 40 * 3600,
  };
  expect(channelMesaiNotifications(alignedGoal, withWeekly, "native", goal.date, at("17:00:10"), at("09:00:00")))
    .toEqual([{
      key: "2026-10-21:reached",
      kind: "reached",
      dueAt: at("17:00:00"),
      expiresAt: at("17:01:00"),
      title: "Günlük ve haftalık hedefin tamamlandı",
      body: expect.stringContaining("40 sa"),
    }]);

  // Açığı kapatma ve haftalık hedef aynı dakikada ise çift bildirim yerine yalnız haftalık hedef gönderilir.
  const catchUpWeekly = {
    ...preferences,
    catchUpReached: { native: true, telegram: false },
    weeklyReached: { native: true, telegram: false },
  };
  const catchUpAligned = {
    date: goal.date,
    at: at("17:00:00"),
    catchUpAt: at("18:00:00"),
    weeklyAt: at("18:00:00"),
    weeklyTargetSeconds: 40 * 3600,
  };
  expect(channelMesaiNotifications(catchUpAligned, catchUpWeekly, "native", goal.date, at("18:00:10"), at("09:00:00"))
    .map(item => [item.kind, item.key]))
    .toEqual([["weeklyReached", "2026-10-21:weekly-reached"]]);

  // Günlük hedef + açığı kapatma birleşirken yakındaki haftalık hedef ayrıca düşürülmez.
  const allThree = {
    ...preferences,
    reached: { native: true, telegram: false },
    catchUpReached: { native: true, telegram: false },
    weeklyReached: { native: true, telegram: false },
  };
  const allThreeGoal = {
    date: goal.date,
    at: at("17:00:00"),
    catchUpAt: at("17:00:20"),
    weeklyAt: at("17:00:50"),
    weeklyTargetSeconds: 40 * 3600,
  };
  expect(channelMesaiNotifications(allThreeGoal, allThree, "native", goal.date, at("17:00:55"), at("09:00:00"))
    .map(item => item.kind))
    .toEqual(["reached", "weeklyReached"]);
});

test("giriş alındığında günün özeti çıkış, açık kapatma ve varsa yemeği tek mesajda birleştirir", () => {
  const briefingOn = {
    ...preferences,
    morningBriefing: { native: false, telegram: true },
  };
  const baseGoal = {
    date: goal.date,
    firstEntry: at("08:47:00"),
    at: at("17:17:00"),
    catchUpAt: at("17:32:00"),
  };

  expect(channelMorningBriefingNotification(baseGoal, "Izgara Köfte · Vejetaryen: Musakka", briefingOn, "telegram", goal.date, at("08:48:00"), at("08:00:00"))).toEqual({
    key: "2026-10-21:morning-briefing",
    kind: "morningBriefing",
    dueAt: at("08:47:00"),
    expiresAt: at("10:47:00"),
    title: "Giriş alındı",
    body: "08:47 giriş alındı · Çıkış 17:17 (açıkla 17:32)\nÖğle: Izgara Köfte · Vejetaryen: Musakka",
  });

  // Yemek yoksa veya aynı dakikadaki açık varsa sadeleştirilmiş metin üretilir.
  expect(channelMorningBriefingNotification({
    date: goal.date,
    firstEntry: at("08:47:00"),
    at: at("17:17:00"),
    catchUpAt: at("17:17:20"),
  }, null, briefingOn, "telegram", goal.date, at("08:48:00"), at("08:00:00"))?.body)
    .toBe("08:47 giriş alındı · Çıkış 17:17");

  // Açılış veya tercih kaydından önceki giriş ve 2 saatlik pencere sonrası atlanır.
  expect(channelMorningBriefingNotification(baseGoal, "Izgara Köfte", briefingOn, "telegram", goal.date, at("08:48:00"), at("08:47:01"))).toBeNull();
  expect(channelMorningBriefingNotification(baseGoal, "Izgara Köfte", briefingOn, "telegram", goal.date, at("10:47:00"), at("08:00:00"))).toBeNull();
  expect(channelMorningBriefingNotification(baseGoal, "Izgara Köfte", briefingOn, "native", goal.date, at("08:48:00"), at("08:00:00"))).toBeNull();

  // Günlük hedef girişten 1 saat sonraysa pencere goal.at anında kapanır.
  const shortGoal = { date: goal.date, firstEntry: at("16:00:00"), at: at("16:45:00") };
  expect(channelMorningBriefingNotification(shortGoal, null, briefingOn, "telegram", goal.date, at("16:45:00"), at("08:00:00"))).toBeNull();

  // Yarın notu yalnızca yerel plan ve resmî tatil kurallarına göre üretilir.
  expect(
    channelMorningBriefingNotification(
      baseGoal,
      "Izgara Köfte",
      briefingOn,
      "telegram",
      goal.date,
      at("08:48:00"),
      at("08:00:00"),
      "İzinli",
    )?.body,
  ).toBe("08:47 giriş alındı · Çıkış 17:17 (açıkla 17:32)\nÖğle: Izgara Köfte\nYarın: İzinli");
  expect(
    channelMorningBriefingNotification(
      baseGoal,
      null,
      briefingOn,
      "telegram",
      goal.date,
      at("08:48:00"),
      at("08:00:00"),
      "Cumhuriyet Bayramı",
    )?.body,
  ).toBe("08:47 giriş alındı · Çıkış 17:17 (açıkla 17:32)\nYarın: Cumhuriyet Bayramı");
});

test("morningBriefingTomorrowNote planlı tam/yarım izinleri, resmî tatilleri ve geçersiz kılmaları doğru çözer", () => {
  const defaults = emptyWorkPlans();
  expect(morningBriefingTomorrowNote("2026-10-28", defaults)).toBe("Cumhuriyet Bayramı");
  expect(morningBriefingTomorrowNote("2026-10-27", defaults)).toBe("Cumhuriyet Bayramı Arifesi (yarım gün)");
  expect(morningBriefingTomorrowNote("2026-10-27", null)).toBe("Cumhuriyet Bayramı Arifesi (yarım gün)");
  expect(morningBriefingTomorrowNote("2026-10-28", undefined)).toBe("Cumhuriyet Bayramı");
  expect(morningBriefingTomorrowNote("2026-10-23", defaults)).toBeNull();

  const overriddenHolidays = changeWeekPlan(
    defaults,
    "2026-10-26",
    [480, 480, 480, 480, 480, 0, 0],
    [],
    undefined,
    [],
    [],
  );
  expect(morningBriefingTomorrowNote("2026-10-28", overriddenHolidays)).toBeNull();
  expect(morningBriefingTomorrowNote("2026-10-27", overriddenHolidays)).toBeNull();

  const fullOnArife = changeWeekPlan(
    defaults,
    "2026-10-26",
    [480, 480, 0, 0, 480, 0, 0],
    [],
    undefined,
    [2, 3],
    [],
  );
  expect(morningBriefingTomorrowNote("2026-10-27", fullOnArife)).toBe("İzinli");

  const fullLeaveWeek = changeWeekPlan(
    defaults,
    "2026-10-19",
    [480, 480, 480, 0, 480, 0, 0],
    [],
    undefined,
    [3],
    [],
  );
  expect(morningBriefingTomorrowNote("2026-10-21", fullLeaveWeek)).toBe("İzinli");

  const halfLeaveWeek = changeWeekPlan(
    defaults,
    "2026-10-19",
    [480, 480, 480, 240, 480, 0, 0],
    [],
    undefined,
    [],
    [3],
  );
  expect(morningBriefingTomorrowNote("2026-10-21", halfLeaveWeek)).toBe("Yarım gün izin");

  // Yıl geçişi (31 Ara -> 1 Oca), Pazar -> Pazartesi normal/arife günleri, weekZeroOpenDays ve tatilin kapalı şablon günleri:
  expect(morningBriefingTomorrowNote("2026-12-31", defaults)).toBe("Yılbaşı");
  expect(morningBriefingTomorrowNote("2026-10-25", defaults)).toBeNull();
  expect(morningBriefingTomorrowNote("2027-03-07", defaults)).toBe("Ramazan Bayramı Arifesi (yarım gün)");
  expect(morningBriefingTomorrowNote("bad-date", defaults)).toBeNull();

  const zeroOpenOnHoliday = {
    defaultPlan: defaults.defaultPlan,
    weekOverrides: { "2026-10-26": [480, 480, 240, 0, 480, 0, 0] as const },
    weekZeroOpenDays: { "2026-10-26": [3] },
  };
  expect(morningBriefingTomorrowNote("2026-10-28", zeroOpenOnHoliday)).toBeNull();

  const thursdayOffTemplate = {
    defaultPlan: [480, 480, 480, 0, 480, 0, 0] as const,
    weekOverrides: {},
  };
  expect(morningBriefingTomorrowNote("2026-10-28", thursdayOffTemplate)).toBeNull();
  expect(morningBriefingTomorrowNote("2026-10-28", null)).toBe("Cumhuriyet Bayramı");
});
