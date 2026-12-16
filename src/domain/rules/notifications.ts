import { ui } from "../../lib/ui-text.js";
import { DEFAULT_MEAL_CITY, parseMealCity, type MealCityId } from "../../lib/meals/cities";
import { addDays, isDateKey, sourceTimestamp, TIME_ZONE, weekStart, weekday } from "./calendar";
import { publicHolidayForDate } from "./public-holidays";
import { resolveHalfLeaveDays, resolveLeaveDays, WORKING_DAY_COUNT, type WorkPlans } from "./work-plan";
export const NOTIFICATION_POLICY = Object.freeze({
  minLeadMinutes: 1,
  maxLeadMinutes: 120,
  defaultLeadMinutes: 10,
  defaultMealTime: "11:30",
  defaultMealCity: DEFAULT_MEAL_CITY,
  mealTimePresets: Object.freeze(["11:00", "11:30", "12:00", "12:30"] as const),
  briefingWindowMs: 2 * 60 * 60_000,
  refreshMs: 30 * 60_000,
  tickMs: 15_000,
  lateMs: 60_000,
  maxAttempts: 3,
});

export type NotificationChannel = "native" | "telegram";
export type NotificationKind = "approaching" | "reached" | "catchUpReached" | "weeklyReached" | "dailyMeal" | "morningBriefing";
export type NotificationPreferences = {
  leadMinutes: number;
  approaching: Record<NotificationChannel, boolean>;
  reached: Record<NotificationChannel, boolean>;
  catchUpReached: Record<NotificationChannel, boolean>;
  weeklyReached: Record<NotificationChannel, boolean>;
  dailyMeal: Record<NotificationChannel, boolean>;
  morningBriefing: Record<NotificationChannel, boolean>;
  mealTime: string;
  mealCity: MealCityId;
  telegramCommands: boolean;
};
export type NotificationGoal = {
  date: string;
  at: number;
  firstEntry?: number | null;
  catchUpAt?: number | null;
  weeklyAt?: number | null;
  weeklyTargetSeconds?: number | null;
};
export type MesaiNotification = {
  key: string;
  kind: NotificationKind;
  title: string;
  body: string;
  dueAt: number;
  expiresAt: number;
};

const clockFormatter = new Intl.DateTimeFormat("tr-TR", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" });

function formatIstanbulClock(at: number): string {
  return clockFormatter.format(at);
}

function isNearNotificationClock(left: number, right: number): boolean {
  return Math.abs(left - right) < NOTIFICATION_POLICY.lateMs || formatIstanbulClock(left) === formatIstanbulClock(right);
}

export function isCatchUpNearTarget(at: number, catchUpAt: number): boolean {
  return catchUpAt - at < NOTIFICATION_POLICY.lateMs || formatIstanbulClock(at) === formatIstanbulClock(catchUpAt);
}

export function isValidNotificationClock(value: unknown): value is string {
  return typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function defaultNotificationPreferences(): NotificationPreferences {
  return {
    leadMinutes: NOTIFICATION_POLICY.defaultLeadMinutes,
    approaching: { native: false, telegram: false },
    reached: { native: false, telegram: false },
    catchUpReached: { native: false, telegram: false },
    weeklyReached: { native: false, telegram: false },
    dailyMeal: { native: false, telegram: false },
    morningBriefing: { native: false, telegram: false },
    mealTime: NOTIFICATION_POLICY.defaultMealTime,
    mealCity: NOTIFICATION_POLICY.defaultMealCity,
    telegramCommands: false,
  };
}

export function readNotificationPreferences(value: unknown): NotificationPreferences {
  const input = value as NotificationPreferences | null;
  const catchUpReached = input?.catchUpReached === undefined
    ? { native: false, telegram: false }
    : input.catchUpReached;
  const weeklyReached = input?.weeklyReached === undefined
    ? { native: false, telegram: false }
    : input.weeklyReached;
  const dailyMeal = input?.dailyMeal === undefined
    ? { native: false, telegram: false }
    : input.dailyMeal;
  const morningBriefing = input?.morningBriefing === undefined
    ? { native: false, telegram: false }
    : input.morningBriefing;
  const mealTime = input?.mealTime === undefined
    ? NOTIFICATION_POLICY.defaultMealTime
    : input.mealTime;
  const mealCity = input?.mealCity === undefined
    ? NOTIFICATION_POLICY.defaultMealCity
    : parseMealCity(input.mealCity);
  const telegramCommands = input?.telegramCommands === undefined
    ? false
    : input.telegramCommands;
  if (!input || !Number.isInteger(input.leadMinutes) || input.leadMinutes < NOTIFICATION_POLICY.minLeadMinutes || input.leadMinutes > NOTIFICATION_POLICY.maxLeadMinutes ||
      !isValidNotificationClock(mealTime) ||
      !mealCity ||
      typeof telegramCommands !== "boolean" ||
      [input.approaching, input.reached, catchUpReached, weeklyReached, dailyMeal, morningBriefing].some(channels => !channels ||
        typeof channels.native !== "boolean" || typeof channels.telegram !== "boolean")) {
    throw new Error(ui.notificationErrors.invalidPreferences(NOTIFICATION_POLICY.minLeadMinutes, NOTIFICATION_POLICY.maxLeadMinutes));
  }
  return {
    leadMinutes: input.leadMinutes,
    approaching: { native: input.approaching.native, telegram: input.approaching.telegram },
    reached: { native: input.reached.native, telegram: input.reached.telegram },
    catchUpReached: { native: catchUpReached.native, telegram: catchUpReached.telegram },
    weeklyReached: { native: weeklyReached.native, telegram: weeklyReached.telegram },
    dailyMeal: { native: dailyMeal.native, telegram: dailyMeal.telegram },
    morningBriefing: { native: morningBriefing.native, telegram: morningBriefing.telegram },
    mealTime,
    mealCity,
    telegramCommands,
  };
}

export function morningBriefingTomorrowNote(
  today: string,
  plans: WorkPlans | null | undefined,
): string | null {
  if (!isDateKey(today)) return null;
  const tomorrow = addDays(today, 1);
  const wd = weekday(tomorrow);
  if (wd >= WORKING_DAY_COUNT) return null;
  const holiday = publicHolidayForDate(tomorrow);
  if (plans) {
    const week = weekStart(tomorrow);
    if (resolveLeaveDays(plans, week).includes(wd)) {
      return holiday?.kind === "full" ? holiday.name : ui.notificationMessages.morningBriefingTomorrowLeave;
    }
    if (resolveHalfLeaveDays(plans, week).includes(wd)) {
      return holiday?.kind === "half"
        ? ui.notificationMessages.morningBriefingTomorrowHalfHoliday(holiday.name)
        : ui.notificationMessages.morningBriefingTomorrowHalfLeave;
    }
    return null;
  }
  if (holiday?.kind === "full") return holiday.name;
  if (holiday?.kind === "half") return ui.notificationMessages.morningBriefingTomorrowHalfHoliday(holiday.name);
  return null;
}

export function channelMorningBriefingNotification(
  goal: NotificationGoal | null,
  mealSummary: string | null | undefined,
  preferences: NotificationPreferences,
  channel: NotificationChannel,
  today: string,
  now: number,
  eligibleSince: number,
  tomorrowNote?: string | null,
): MesaiNotification | null {
  if (!preferences.morningBriefing[channel] || !goal || goal.date !== today || !Number.isFinite(goal.at)) return null;
  if (typeof goal.firstEntry !== "number" || !Number.isFinite(goal.firstEntry)) return null;
  const dueAt = goal.firstEntry;
  const expiresAt = Math.min(goal.at, goal.firstEntry + NOTIFICATION_POLICY.briefingWindowMs);
  if (expiresAt <= dueAt || dueAt < eligibleSince || now < dueAt || now >= expiresAt) return null;
  const entryClock = formatIstanbulClock(goal.firstEntry);
  const exitClock = formatIstanbulClock(goal.at);
  const catchUpAt = validCatchUpAt(goal);
  const catchUpClock = catchUpAt !== null && !isCatchUpNearTarget(goal.at, catchUpAt)
    ? formatIstanbulClock(catchUpAt)
    : null;
  const summary = typeof mealSummary === "string" ? mealSummary.trim() : "";
  const note = typeof tomorrowNote === "string" ? tomorrowNote.trim() : "";
  return {
    key: `${today}:morning-briefing`,
    kind: "morningBriefing",
    dueAt,
    expiresAt,
    title: ui.notificationMessages.morningBriefingTitle,
    body: ui.notificationMessages.morningBriefingBody(entryClock, exitClock, catchUpClock, summary || null, note || null),
  };
}

export function mealNotificationWindow(
  today: string,
  mealTime: string,
): { dueAt: number; expiresAt: number } | null {
  if (!isValidNotificationClock(mealTime)) return null;
  const dueAt = sourceTimestamp(today, `${mealTime}:00`);
  if (dueAt === null) return null;
  return { dueAt, expiresAt: dueAt + NOTIFICATION_POLICY.lateMs };
}

export function channelMealNotification(
  today: string,
  mealSummary: string | null | undefined,
  preferences: NotificationPreferences,
  channel: NotificationChannel,
  now: number,
  eligibleSince: number,
): MesaiNotification | null {
  if (!preferences.dailyMeal[channel]) return null;
  const summary = typeof mealSummary === "string" ? mealSummary.trim() : "";
  if (!summary) return null;
  const window = mealNotificationWindow(today, preferences.mealTime);
  if (!window || window.dueAt < eligibleSince || now < window.dueAt || now >= window.expiresAt) return null;
  return {
    key: `${today}:daily-meal`,
    kind: "dailyMeal",
    dueAt: window.dueAt,
    expiresAt: window.expiresAt,
    title: ui.notificationMessages.dailyMealTitle,
    body: summary,
  };
}

function validCatchUpAt(goal: NotificationGoal): number | null {
  return typeof goal.catchUpAt === "number" && Number.isFinite(goal.catchUpAt) && goal.catchUpAt > goal.at
    ? goal.catchUpAt
    : null;
}

function validWeeklyAt(goal: NotificationGoal): number | null {
  return typeof goal.weeklyAt === "number" && Number.isFinite(goal.weeklyAt)
    ? goal.weeklyAt
    : null;
}

function formatTargetHours(seconds: number | null | undefined): string {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0) return "";
  const totalMinutes = Math.round(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return minutes === 0 ? `${hours} ${ui.units.hour}` : `${hours} ${ui.units.hour} ${minutes} ${ui.units.minute}`;
}

// The host supplies Istanbul's current date and a target computed by the work-plan owner.
export function channelMesaiNotifications(
  goal: NotificationGoal | null,
  preferences: NotificationPreferences,
  channel: NotificationChannel,
  today: string,
  now: number,
  eligibleSince: number,
): MesaiNotification[] {
  if (!goal || goal.date !== today || !Number.isFinite(goal.at)) return [];
  const clock = formatIstanbulClock(goal.at);
  const events: MesaiNotification[] = [];

  if (preferences.approaching[channel]) {
    const dueAt = goal.at - preferences.leadMinutes * 60_000;
    const expiresAt = Math.min(dueAt + NOTIFICATION_POLICY.lateMs, goal.at);
    if (dueAt >= eligibleSince && now >= dueAt && now < expiresAt) {
      events.push({
        key: `${goal.date}:approaching`,
        kind: "approaching",
        dueAt,
        expiresAt,
        title: ui.notificationMessages.approachingTitle,
        body: ui.notificationMessages.approachingBody(clock, preferences.leadMinutes),
      });
    }
  }

  const catchUpAt = validCatchUpAt(goal);
  const nearCatchUp = catchUpAt !== null && isCatchUpNearTarget(goal.at, catchUpAt);
  const weeklyAt = validWeeklyAt(goal);
  const nearWeeklyToTarget = weeklyAt !== null && isNearNotificationClock(goal.at, weeklyAt);
  const nearWeeklyToCatchUp = weeklyAt !== null && catchUpAt !== null && isNearNotificationClock(catchUpAt, weeklyAt);
  const targetHours = formatTargetHours(goal.weeklyTargetSeconds);

  const combinedWithCatchUp = nearCatchUp && preferences.reached[channel] && preferences.catchUpReached[channel];
  const combinedWithWeekly = !combinedWithCatchUp && nearWeeklyToTarget && preferences.reached[channel] && preferences.weeklyReached[channel];

  if (combinedWithCatchUp) {
    const dueAt = catchUpAt!;
    const expiresAt = dueAt + NOTIFICATION_POLICY.lateMs;
    if (dueAt >= eligibleSince && now >= dueAt && now < expiresAt) {
      events.push({
        key: `${goal.date}:reached`,
        kind: "reached",
        dueAt,
        expiresAt,
        title: ui.notificationMessages.reachedWithCatchUpTitle,
        body: ui.notificationMessages.reachedWithCatchUpBody(formatIstanbulClock(dueAt)),
      });
    }
  } else if (combinedWithWeekly) {
    const dueAt = Math.max(goal.at, weeklyAt!);
    const expiresAt = dueAt + NOTIFICATION_POLICY.lateMs;
    if (dueAt >= eligibleSince && now >= dueAt && now < expiresAt) {
      events.push({
        key: `${goal.date}:reached`,
        kind: "reached",
        dueAt,
        expiresAt,
        title: ui.notificationMessages.reachedWithWeeklyTitle,
        body: ui.notificationMessages.reachedWithWeeklyBody(formatIstanbulClock(dueAt), targetHours),
      });
    }
  } else if (preferences.reached[channel]) {
    const dueAt = goal.at;
    const expiresAt = dueAt + NOTIFICATION_POLICY.lateMs;
    if (dueAt >= eligibleSince && now >= dueAt && now < expiresAt) {
      events.push({
        key: `${goal.date}:reached`,
        kind: "reached",
        dueAt,
        expiresAt,
        title: ui.notificationMessages.reachedTitle,
        body: ui.notificationMessages.reachedBody(clock),
      });
    }
  }

  if (catchUpAt !== null && preferences.catchUpReached[channel] && !combinedWithCatchUp && !(nearWeeklyToCatchUp && preferences.weeklyReached[channel])) {
    const dueAt = catchUpAt;
    const expiresAt = dueAt + NOTIFICATION_POLICY.lateMs;
    if (dueAt >= eligibleSince && now >= dueAt && now < expiresAt) {
      events.push({
        key: `${goal.date}:catch-up-reached`,
        kind: "catchUpReached",
        dueAt,
        expiresAt,
        title: ui.notificationMessages.catchUpReachedTitle,
        body: ui.notificationMessages.catchUpReachedBody(formatIstanbulClock(dueAt)),
      });
    }
  }

  if (weeklyAt !== null && preferences.weeklyReached[channel] && !combinedWithWeekly) {
    const dueAt = weeklyAt;
    const expiresAt = dueAt + NOTIFICATION_POLICY.lateMs;
    if (dueAt >= eligibleSince && now >= dueAt && now < expiresAt) {
      events.push({
        key: `${goal.date}:weekly-reached`,
        kind: "weeklyReached",
        dueAt,
        expiresAt,
        title: ui.notificationMessages.weeklyReachedTitle,
        body: ui.notificationMessages.weeklyReachedBody(formatIstanbulClock(dueAt), targetHours),
      });
    }
  }

  return events;
}

export function mesaiNotifications(goal: NotificationGoal | null, preferences: NotificationPreferences,
  today: string, now: number, eligibleSince: number): MesaiNotification[] {
  return channelMesaiNotifications(
    goal,
    {
      ...preferences,
      approaching: { native: true, telegram: true },
      reached: { native: true, telegram: true },
      catchUpReached: { native: true, telegram: true },
      weeklyReached: { native: true, telegram: true },
    },
    "native",
    today,
    now,
    eligibleSince,
  );
}
