import { ui } from "../../lib/ui-text.js";
import { TIME_ZONE } from "./calendar";
export const NOTIFICATION_POLICY = Object.freeze({
  minLeadMinutes: 1,
  maxLeadMinutes: 120,
  defaultLeadMinutes: 10,
  refreshMs: 30 * 60_000,
  tickMs: 15_000,
  lateMs: 60_000,
  maxAttempts: 3,
});

export type NotificationChannel = "native" | "telegram";
export type NotificationKind = "approaching" | "reached" | "catchUpReached";
export type NotificationPreferences = {
  leadMinutes: number;
  approaching: Record<NotificationChannel, boolean>;
  reached: Record<NotificationChannel, boolean>;
  catchUpReached: Record<NotificationChannel, boolean>;
};
export type NotificationGoal = { date: string; at: number; catchUpAt?: number | null };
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

export function isCatchUpNearTarget(at: number, catchUpAt: number): boolean {
  return catchUpAt - at < NOTIFICATION_POLICY.lateMs || formatIstanbulClock(at) === formatIstanbulClock(catchUpAt);
}

export function defaultNotificationPreferences(): NotificationPreferences {
  return {
    leadMinutes: NOTIFICATION_POLICY.defaultLeadMinutes,
    approaching: { native: false, telegram: false },
    reached: { native: false, telegram: false },
    catchUpReached: { native: false, telegram: false },
  };
}

export function readNotificationPreferences(value: unknown): NotificationPreferences {
  const input = value as NotificationPreferences | null;
  const catchUpReached = input?.catchUpReached === undefined
    ? { native: false, telegram: false }
    : input.catchUpReached;
  if (!input || !Number.isInteger(input.leadMinutes) || input.leadMinutes < NOTIFICATION_POLICY.minLeadMinutes || input.leadMinutes > NOTIFICATION_POLICY.maxLeadMinutes ||
      [input.approaching, input.reached, catchUpReached].some(channels => !channels ||
        typeof channels.native !== "boolean" || typeof channels.telegram !== "boolean")) {
    throw new Error(ui.notificationErrors.invalidPreferences(NOTIFICATION_POLICY.minLeadMinutes, NOTIFICATION_POLICY.maxLeadMinutes));
  }
  return {
    leadMinutes: input.leadMinutes,
    approaching: { native: input.approaching.native, telegram: input.approaching.telegram },
    reached: { native: input.reached.native, telegram: input.reached.telegram },
    catchUpReached: { native: catchUpReached.native, telegram: catchUpReached.telegram },
  };
}

function validCatchUpAt(goal: NotificationGoal): number | null {
  return typeof goal.catchUpAt === "number" && Number.isFinite(goal.catchUpAt) && goal.catchUpAt > goal.at
    ? goal.catchUpAt
    : null;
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
  const near = catchUpAt !== null && isCatchUpNearTarget(goal.at, catchUpAt);

  if (near && preferences.reached[channel] && preferences.catchUpReached[channel]) {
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
    return events;
  }

  if (preferences.reached[channel]) {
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

  if (catchUpAt !== null && preferences.catchUpReached[channel]) {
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

  return events;
}

export function mesaiNotifications(goal: NotificationGoal | null, preferences: NotificationPreferences,
  today: string, now: number, eligibleSince: number): MesaiNotification[] {
  if (!goal || goal.date !== today || !Number.isFinite(goal.at)) return [];
  const clock = formatIstanbulClock(goal.at);
  const catchUpAt = validCatchUpAt(goal);
  const near = catchUpAt !== null && isCatchUpNearTarget(goal.at, catchUpAt);
  const kinds: NotificationKind[] = ["approaching", "reached", ...(catchUpAt !== null && !near ? ["catchUpReached" as const] : [])];
  return kinds.flatMap(kind => {
    if (kind === "reached" && near && catchUpAt !== null) {
      const dueAt = catchUpAt;
      const expiresAt = dueAt + NOTIFICATION_POLICY.lateMs;
      if (dueAt < eligibleSince || now < dueAt || now >= expiresAt) return [];
      return [{
        key: `${goal.date}:reached`,
        kind: "reached",
        dueAt,
        expiresAt,
        title: ui.notificationMessages.reachedWithCatchUpTitle,
        body: ui.notificationMessages.reachedWithCatchUpBody(formatIstanbulClock(dueAt)),
      }];
    }
    const dueAt = kind === "approaching" ? goal.at - preferences.leadMinutes * 60_000
      : kind === "catchUpReached" ? catchUpAt! : goal.at;
    const expiresAt = Math.min(dueAt + NOTIFICATION_POLICY.lateMs, kind === "approaching" ? goal.at : Infinity);
    if (dueAt < eligibleSince || now < dueAt || now >= expiresAt) return [];
    return [{
      key: kind === "catchUpReached" ? `${goal.date}:catch-up-reached` : `${goal.date}:${kind}`,
      kind,
      dueAt,
      expiresAt,
      title: kind === "approaching" ? ui.notificationMessages.approachingTitle
        : kind === "catchUpReached" ? ui.notificationMessages.catchUpReachedTitle
        : ui.notificationMessages.reachedTitle,
      body: kind === "approaching" ? ui.notificationMessages.approachingBody(clock, preferences.leadMinutes)
        : kind === "catchUpReached" ? ui.notificationMessages.catchUpReachedBody(formatIstanbulClock(dueAt))
        : ui.notificationMessages.reachedBody(clock),
    }];
  });
}
