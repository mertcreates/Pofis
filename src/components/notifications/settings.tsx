"use client";

import { product, ui } from "../../lib/ui-text.js";

import { useEffect, useId, useRef, useState } from "react";
import Icon from "../ui-icon.js";
import { TelegramSetup } from "./telegram-setup";
import {
  formatMealNotification,
  formatMealSummary,
  formatMealText,
  type MealMenu,
} from "@/lib/meals/presentation";
import { MEAL_CITIES, parseMealCity } from "@/lib/meals/cities";
import type { NotificationSettingsActions, NotificationStatus } from "@/desktop/notification-contract";
import {
  defaultNotificationPreferences,
  isValidNotificationClock,
  NOTIFICATION_POLICY,
  type NotificationChannel,
  type NotificationKind,
  type NotificationPreferences,
} from "@/domain/rules/notifications";
import "./settings.css";

export type NotificationPreviewKind = NotificationKind | "telegramCommands";

export type NotificationPreviewData = {
  title: string;
  body: string;
  telegramBody?: string;
  time: string;
  channels: readonly NotificationChannel[];
};

const PREVIEW_MEAL_SAMPLE: MealMenu = {
  date: "2026-10-14T00:00:00",
  city: "ISTANBUL",
  dishes: [
    { name: "EZOGELİN ÇORBA", calorie: 120 },
    { name: "ORMAN KEBABI (SEÇ.) HÜNKAR BEĞENDİ", calorie: 480 },
    { name: "VJT. MUSAKKA - PİRİNÇ PİLAVI", calorie: 350 },
    { name: "SÜTLAÇ - İÇECEK", calorie: 200 },
    { name: "CACIK", calorie: 90 },
    { name: "MEVSİM SALATA", calorie: 60 },
  ],
};

function subtractClockMinutes(hour: number, minute: number, deltaMinutes: number): string {
  const totalMinutes = (((hour * 60 + minute - deltaMinutes) % (24 * 60)) + 24 * 60) % (24 * 60);
  const hh = String(Math.floor(totalMinutes / 60)).padStart(2, "0");
  const mm = String(totalMinutes % 60).padStart(2, "0");
  return `${hh}:${mm}`;
}

export function buildNotificationPreview(
  kind: NotificationPreviewKind,
  { leadMinutes, mealTime }: { leadMinutes: number; mealTime: string },
): NotificationPreviewData {
  const safeLead = Number.isInteger(leadMinutes) &&
      leadMinutes >= NOTIFICATION_POLICY.minLeadMinutes &&
      leadMinutes <= NOTIFICATION_POLICY.maxLeadMinutes
    ? leadMinutes
    : NOTIFICATION_POLICY.defaultLeadMinutes;
  const safeMealTime = isValidNotificationClock(mealTime)
    ? mealTime
    : NOTIFICATION_POLICY.defaultMealTime;

  switch (kind) {
    case "morningBriefing":
      return {
        title: ui.notificationMessages.morningBriefingTitle,
        body: ui.notificationMessages.morningBriefingBody(
          "09:00",
          "17:00",
          null,
          formatMealSummary(PREVIEW_MEAL_SAMPLE),
          "Cumhuriyet Bayramı",
        ),
        time: "09:00",
        channels: ["native", "telegram"],
      };
    case "approaching":
      return {
        title: ui.notificationMessages.approachingTitle,
        body: ui.notificationMessages.approachingBody("17:00", safeLead),
        time: subtractClockMinutes(17, 0, safeLead),
        channels: ["native", "telegram"],
      };
    case "reached":
      return {
        title: ui.notificationMessages.reachedTitle,
        body: ui.notificationMessages.reachedBody("17:00"),
        time: "17:00",
        channels: ["native", "telegram"],
      };
    case "catchUpReached":
      return {
        title: ui.notificationMessages.catchUpReachedTitle,
        body: ui.notificationMessages.catchUpReachedBody("17:45"),
        time: "17:45",
        channels: ["native", "telegram"],
      };
    case "weeklyReached":
      return {
        title: ui.notificationMessages.weeklyReachedTitle,
        body: ui.notificationMessages.weeklyReachedBody("17:00", `40 ${ui.units.hour}`),
        time: "17:00",
        channels: ["native", "telegram"],
      };
    case "dailyMeal":
      return {
        title: ui.notificationMessages.dailyMealTitle,
        body: formatMealNotification(PREVIEW_MEAL_SAMPLE) ?? "",
        telegramBody: formatMealText(PREVIEW_MEAL_SAMPLE) ?? "",
        time: safeMealTime,
        channels: ["native", "telegram"],
      };
    case "telegramCommands":
      return {
        title: ui.telegramCommandReplies.statusTitle,
        body: `${ui.todayWork}: 5 ${ui.units.hour} 20 ${ui.units.minute} (${ui.mesaiOngoing})\n${ui.targetExit}: 17:00 · 2 ${ui.units.hour} 40 ${ui.units.minute} kaldı\n(${ui.notifications.previewCommandHint("/durum")})`,
        time: "14:20",
        channels: ["telegram"],
      };
  }
}

export type NotificationSettingsSource = {
  mode: "desktop" | "web";
  status: NotificationStatus | null;
  actions: NotificationSettingsActions | null;
  error: string;
};

const webStatus: NotificationStatus = {
  active: true, preferences: defaultNotificationPreferences(),
  telegram: { connected: false, label: "" }, nativeSupported: false,
  secureStorageAvailable: false, lastRefreshAt: null, refreshError: "", recordError: "", deliveryErrors: {},
};

type FeedbackTarget = "save" | "settings" | NotificationChannel;
type Feedback = { kind: "success" | "error"; message: string };

export function NotificationSettings({ source, visible }: {
  source: NotificationSettingsSource; visible: boolean;
}) {
  const { status, error: connectionError, mode, actions } = source;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (visible) heading.current?.focus(); }, [visible]);
  return <section className="notification-page" hidden={!visible} aria-labelledby="notifications-title">
    <h1 id="notifications-title" ref={heading} tabIndex={-1}>{ui.notifications.title}</h1>
    {mode === "web" && <p className="notification-context">{ui.notifications.desktopRequired}</p>}
    {(mode === "web" || status?.active) ? <NotificationForm key={mode} status={status ?? webStatus} actions={actions} mode={mode} visible={visible} connectionError={connectionError} />
      : <p role="status">{connectionError || ui.notifications.preparing}</p>}
  </section>;
}

function NotificationForm({ status, connectionError, actions, mode, visible }: {
  status: NotificationStatus; connectionError: string; actions: NotificationSettingsActions | null;
  mode: NotificationSettingsSource["mode"];
  visible: boolean;
}) {
  const [preferences, setPreferences] = useState<NotificationPreferences>(() => structuredClone(status.preferences ?? defaultNotificationPreferences()));
  const [busy, setBusy] = useState("");
  const [feedback, setFeedback] = useState<Partial<Record<FeedbackTarget, Feedback>>>({});
  const [setupOpen, setSetupOpen] = useState(false);
  const [editingLead, setEditingLead] = useState(false);
  const [leadDraft, setLeadDraft] = useState(String(preferences.leadMinutes));
  const [leadError, setLeadError] = useState(false);
  const [previewKind, setPreviewKind] = useState<NotificationPreviewKind | null>(null);
  const [previewChannel, setPreviewChannel] = useState<NotificationChannel>("native");
  const leadErrorId = useId();
  const leadPopover = useRef<HTMLDivElement>(null);
  const leadInput = useRef<HTMLInputElement>(null);
  const leadTrigger = useRef<HTMLButtonElement>(null);
  const cancelLeadEdit = useRef(false);
  const restoreLeadFocus = useRef(false);
  const lastSyncedPrefs = useRef(JSON.stringify(status.preferences));
  const changed = JSON.stringify(preferences) !== JSON.stringify(status.preferences);
  const disabled = !!busy || !status.active || !actions;
  const checkPermission = status.nativePermission !== undefined;
  const permissionDenied = status.nativePermission === "denied";
  const openSettings = actions?.openNotificationSettings;
  useEffect(() => {
    if (!visible || !checkPermission || !actions?.refreshNativePermission) return;
    const refresh = () => {
      setFeedback(current => current.native || current.settings ? { ...current, native: undefined, settings: undefined } : current);
      void actions.refreshNativePermission?.().catch(() => {
        setFeedback(current => ({ ...current, native: { kind: "error", message: ui.notificationErrors.nativePermissionUnknown } }));
      });
    };
    refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [visible, checkPermission, actions]);
  useEffect(() => {
    const incoming = JSON.stringify(status.preferences);
    if (incoming === lastSyncedPrefs.current) return;
    const isDirty = JSON.stringify(preferences) !== lastSyncedPrefs.current;
    lastSyncedPrefs.current = incoming;
    if (!isDirty && status.preferences) {
      setPreferences(structuredClone(status.preferences));
      setLeadDraft(String(status.preferences.leadMinutes));
    }
  }, [status.preferences, preferences]);
  async function perform(target: FeedbackTarget, name: string, operation: () => Promise<unknown>, success: string) {
    if (busy) return;
    setBusy(name);
    setFeedback(current => ({ ...current, [target]: undefined }));
    try {
      await operation();
      if (success) setFeedback(current => ({ ...current, [target]: { kind: "success", message: success } }));
    } catch (error) {
      const message = error instanceof Error ? error.message : ui.notifications.actionFailed;
      setFeedback(current => ({ ...current, [target]: { kind: "error", message } }));
    }
    finally { setBusy(""); }
  }
  function bridge() {
    if (!actions) throw new Error(ui.notifications.desktopRequired);
    return actions;
  }
  function test(channel: NotificationChannel) {
    return perform(channel, `test-${channel}`, () => bridge().test(channel), channel === "native"
      ? ui.notifications.nativeTestSent
      : ui.notifications.telegramTestSent);
  }
  const leadMinutes = preferences.leadMinutes;
  const leadOptions = [5, 10, 15, 30].filter(minutes =>
    minutes >= NOTIFICATION_POLICY.minLeadMinutes && minutes <= NOTIFICATION_POLICY.maxLeadMinutes);
  const customLead = !leadOptions.includes(leadMinutes);
  const parsedLeadDraft = Number(leadDraft);
  const effectiveLeadMinutes = editingLead &&
      Number.isInteger(parsedLeadDraft) &&
      parsedLeadDraft >= NOTIFICATION_POLICY.minLeadMinutes &&
      parsedLeadDraft <= NOTIFICATION_POLICY.maxLeadMinutes
    ? parsedLeadDraft
    : leadMinutes;
  const preview = previewKind
    ? buildNotificationPreview(previewKind, {
      leadMinutes: effectiveLeadMinutes,
      mealTime: preferences.mealTime,
    })
    : null;
  const telegramLabel = status.telegram.connected ? status.telegram.label : "";
  useEffect(() => {
    if (editingLead) {
      leadPopover.current?.showPopover();
      leadInput.current?.focus();
      leadInput.current?.select();
    } else {
      leadPopover.current?.hidePopover();
      if (restoreLeadFocus.current) {
        restoreLeadFocus.current = false;
        leadTrigger.current?.focus({ preventScroll: true });
      }
    }
  }, [editingLead]);
  function selectLead(minutes: number) {
    setPreferences(current => ({ ...current, leadMinutes: minutes }));
    setLeadError(false);
    setEditingLead(false);
  }
  function commitLead(field: HTMLInputElement) {
    if (!field.validity.valid) {
      setLeadError(true);
      return false;
    }
    selectLead(field.valueAsNumber);
    return true;
  }
  function openTelegramSetup() {
    setSetupOpen(true);
    setFeedback(current => ({ ...current, telegram: undefined }));
  }
  async function savePreferences(next = preferences) {
    await perform("save", "save", () => bridge().save(next), ui.notifications.saved);
  }
  return <div className="notification-settings" aria-busy={!!busy}>
    <p className="notification-error notification-connection-feedback" role="status">{connectionError}</p>
    <p className="notification-error notification-connection-feedback" role="status">{status.recordError}</p>
    <div className="notification-layout">
      <form className="notification-reminders-form" onSubmit={event => {
        event.preventDefault();
        if (editingLead && leadInput.current) {
          if (!leadInput.current.validity.valid) {
            setLeadError(true);
            leadPopover.current?.showPopover();
            leadInput.current.focus();
            return;
          }
          const next = { ...preferences, leadMinutes: leadInput.current.valueAsNumber };
          setPreferences(next);
          setEditingLead(false);
          void savePreferences(next);
          return;
        }
        void savePreferences();
      }}>
        <section className="notification-reminders" aria-label={ui.notifications.reminders}>
          <fieldset>
            <legend className="notification-sr-only">{ui.notifications.reminders}</legend>
            {([ ["morningBriefing", ui.notifications.morningBriefingTitle, ui.notifications.morningBriefingDescription],
              ["approaching", ui.notifications.approachingTitle, ui.notifications.approachingDescription],
              ["reached", ui.notifications.reachedTitle, ui.notifications.reachedDescription],
              ["catchUpReached", ui.notifications.catchUpReachedTitle, ui.notifications.catchUpReachedDescription],
              ["weeklyReached", ui.notifications.weeklyReachedTitle, ui.notifications.weeklyReachedDescription],
              ["dailyMeal", ui.notifications.dailyMealTitle, ui.notifications.dailyMealDescription] ] as const).map(([kind, label, description]) =>
              <section
                className="notification-event"
                key={kind}
                aria-labelledby={`notification-${kind}`}
              >
                <div className="notification-event-heading">
                  <div className="notification-event-title-row">
                    <h2 id={`notification-${kind}`}>{label}</h2>
                    <PreviewToggle
                      label={label}
                      open={previewKind === kind}
                      controlsId={`notification-preview-${kind}`}
                      onToggle={() => setPreviewKind(current => current === kind ? null : kind)}
                    />
                  </div>
                  {description && <p>{description}</p>}
                </div>
                {kind === "dailyMeal" && <>
                  <div className="notification-lead">
                    <span>{ui.notifications.mealTimeQuestion}</span>
                    <div className="notification-meal-time-row">
                      <div className="notification-segments" role="group" aria-label={ui.notifications.mealTimeLabel}>
                        {NOTIFICATION_POLICY.mealTimePresets.map(preset => (
                          <button
                            key={preset}
                            type="button"
                            aria-pressed={preferences.mealTime === preset}
                            disabled={disabled}
                            onClick={() => setPreferences(current => ({ ...current, mealTime: preset }))}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                      <input
                        type="time"
                        className="notification-time-input"
                        aria-label={ui.notifications.mealTimeLabel}
                        value={preferences.mealTime}
                        disabled={disabled}
                        onChange={event => {
                          if (isValidNotificationClock(event.target.value)) {
                            setPreferences(current => ({ ...current, mealTime: event.target.value }));
                          }
                        }}
                      />
                    </div>
                  </div>
                  <div className="notification-lead">
                    <label htmlFor="notification-meal-city">{ui.notifications.mealCityQuestion}</label>
                    <span className="notification-chat-select notification-meal-city-select">
                      <select
                        id="notification-meal-city"
                        aria-label={ui.notifications.mealCityLabel}
                        value={preferences.mealCity}
                        disabled={disabled}
                        onChange={event => {
                          const parsed = parseMealCity(event.target.value);
                          if (parsed) {
                            setPreferences(current => ({ ...current, mealCity: parsed }));
                          }
                        }}
                      >
                        {MEAL_CITIES.map(option => (
                          <option key={option.id} value={option.id}>{option.label}</option>
                        ))}
                      </select>
                      <Icon name="chevron-down" />
                    </span>
                  </div>
                </>}
                {kind === "approaching" && <div className="notification-lead">
                  <span>{ui.notifications.leadQuestion}</span>
                  <div className="notification-segments" role="group" aria-label={ui.notifications.leadLabel}>
                    {leadOptions.map(minutes => <button key={minutes} type="button" data-lead-preset
                      aria-label={ui.notifications.minutesBefore(minutes)} aria-pressed={!editingLead && leadMinutes === minutes}
                      disabled={disabled} onClick={() => selectLead(minutes)}>{ui.notifications.minutes(minutes)}</button>)}
                    <button ref={leadTrigger} type="button" className="notification-custom-toggle"
                      aria-expanded={editingLead} aria-controls="notification-custom-lead" aria-haspopup="dialog"
                      aria-pressed={customLead || editingLead} disabled={disabled}
                      onClick={() => {
                        if (editingLead) { setEditingLead(false); return; }
                        setLeadDraft(String(leadMinutes));
                        setLeadError(false);
                        setEditingLead(true);
                      }}>
                      {customLead ? ui.notifications.minutes(leadMinutes) : ui.notifications.custom}
                    </button>
                  </div>
                  <div id="notification-custom-lead" ref={leadPopover} className="notification-custom-popover" popover="auto"
                    role="dialog" aria-label={ui.notifications.customLeadLabel}
                    onToggle={event => {
                      if (event.newState === "closed" && editingLead) {
                        if (!cancelLeadEdit.current && leadInput.current && !leadInput.current.validity.valid) {
                          window.requestAnimationFrame(() => {
                            leadPopover.current?.showPopover();
                            leadInput.current?.focus({ preventScroll: true });
                          });
                          return;
                        }
                        cancelLeadEdit.current = false;
                        setEditingLead(false);
                        setLeadDraft(String(leadMinutes));
                        setLeadError(false);
                      }
                    }}
                    onKeyDown={event => {
                      if (event.key !== "Escape") return;
                      event.preventDefault();
                      event.stopPropagation();
                      cancelLeadEdit.current = true;
                      restoreLeadFocus.current = true;
                      setEditingLead(false);
                      setLeadDraft(String(leadMinutes));
                      setLeadError(false);
                    }}>
                    <label htmlFor="notification-custom-minutes">{ui.notifications.customLeadQuestion}</label>
                    <div className="notification-custom-field" data-invalid={leadError}>
                      <input ref={leadInput} id="notification-custom-minutes" type="number" inputMode="numeric"
                        min={NOTIFICATION_POLICY.minLeadMinutes} max={NOTIFICATION_POLICY.maxLeadMinutes} step="1" required value={leadDraft}
                        aria-invalid={leadError} aria-describedby={leadError ? leadErrorId : undefined} disabled={disabled}
                        onChange={event => { setLeadDraft(event.target.value); setLeadError(false); }}
                        onInvalid={event => { event.preventDefault(); setLeadError(true); }}
                        onBlur={event => {
                          if (cancelLeadEdit.current) {
                            cancelLeadEdit.current = false;
                            return;
                          }
                          if (event.relatedTarget instanceof Element && event.relatedTarget.closest("[data-lead-preset]")) return;
                          commitLead(event.currentTarget);
                        }}
                        onKeyDown={event => {
                          if (event.key === "Enter") {
                            event.preventDefault();
                            if (commitLead(event.currentTarget)) restoreLeadFocus.current = true;
                          }
                        }} />
                      <span aria-hidden="true">{ui.units.minute}</span>
                    </div>
                    {leadError && <p id={leadErrorId} className="notification-error" role="alert">{ui.notifications.leadValidation(NOTIFICATION_POLICY.minLeadMinutes, NOTIFICATION_POLICY.maxLeadMinutes)}</p>}
                  </div>
                </div>}
                <div className="notification-event-footer" role="group" aria-label={ui.notifications.eventChannels(label)}>
                  {(["native", "telegram"] as const).map(channel => <NotificationTarget key={channel} channel={channel}
                    kind={kind} status={status} preferences={preferences} disabled={disabled}
                    onChange={value => {
                      if (previewKind === kind) setPreviewChannel(channel);
                      setPreferences(current => ({ ...current, [kind]: { ...current[kind], [channel]: value } }));
                    }} />)}
                </div>
                {previewKind === kind && preview && (
                  <NotificationInlinePreview
                    id={`notification-preview-${kind}`}
                    preview={preview}
                    channel={previewChannel}
                    telegramLabel={telegramLabel}
                    onChannelChange={setPreviewChannel}
                  />
                )}
              </section>)}
            <section
              className="notification-event"
              aria-labelledby="notification-telegram-commands"
            >
              <div className="notification-event-heading">
                <div className="notification-event-title-row">
                  <h2 id="notification-telegram-commands">{ui.notifications.telegramCommandsTitle}</h2>
                  <PreviewToggle
                    label={ui.notifications.telegramCommandsTitle}
                    open={previewKind === "telegramCommands"}
                    controlsId="notification-preview-telegramCommands"
                    onToggle={() => setPreviewKind(current => current === "telegramCommands" ? null : "telegramCommands")}
                  />
                </div>
                <p>{ui.notifications.telegramCommandsDescription}</p>
              </div>
              <div className="notification-command-list">
                {["/durum", "/hafta", "/yemek", "/izin"].map(command => <code key={command}>{command}</code>)}
              </div>
              <div className="notification-event-footer">
                <label className="notification-channel-switch">
                  <input
                    type="checkbox"
                    role="switch"
                    aria-label={ui.notifications.telegramCommandsSwitch}
                    checked={preferences.telegramCommands}
                    disabled={disabled || (!preferences.telegramCommands && !status.telegram.connected)}
                    onChange={event => {
                      if (previewKind === "telegramCommands") setPreviewChannel("telegram");
                      setPreferences(current => ({ ...current, telegramCommands: event.target.checked }));
                    }}
                  />
                  <span className="notification-switch-label">{ui.notifications.telegram}</span>
                  <span className="notification-switch-track" aria-hidden="true" />
                </label>
              </div>
              {previewKind === "telegramCommands" && preview && (
                <NotificationInlinePreview
                  id="notification-preview-telegramCommands"
                  preview={preview}
                  channel={previewChannel}
                  telegramLabel={telegramLabel}
                  onChannelChange={setPreviewChannel}
                />
              )}
            </section>
            <div className="notification-actions">
              <button className="primary" type="submit" disabled={!changed || disabled} aria-describedby="notification-save-feedback">
                {busy === "save" ? ui.notifications.saving : ui.notifications.save}
              </button>
              {changed && <span className="notification-help">{ui.notifications.unsaved}</span>}
              <ActionFeedback id="notification-save-feedback" result={changed && feedback.save?.kind === "success" ? undefined : feedback.save} />
            </div>
          </fieldset>
        </section>
      </form>
      <section className="notification-channels" aria-labelledby="channels-title">
        <h2 id="channels-title">{ui.notifications.channelsTitle}</h2>
        <div className="notification-channel notification-native-channel">
          <div className="notification-channel-info"><h3>{ui.notifications.native}</h3><span>{status.nativeSupported ? ui.notifications.thisDevice : ui.notifications.unsupported}</span></div>
          {permissionDenied && openSettings ? <button className="text-button" type="button" disabled={disabled}
            aria-describedby="notification-native-feedback"
            onClick={() => void perform("settings", "open-settings", openSettings, "")}>{ui.notifications.openNotificationSettings}</button>
          : <button className="text-button" type="button" disabled={disabled || !status.nativeSupported}
            aria-busy={busy === "test-native"} aria-describedby="notification-native-feedback"
            onClick={() => void test("native")}>{busy === "test-native" ? ui.notifications.sending : ui.notifications.testNative}</button>}
          <ActionFeedback id="notification-native-feedback" result={feedback.native}
            deliveryError={permissionDenied ? (feedback.settings?.message ?? ui.notificationErrors.nativeDenied)
              : busy === "test-native" ? undefined : status.deliveryErrors.native} />
        </div>
        <div className="notification-channel notification-telegram-channel">
          <div className="notification-channel-info"><h3>{ui.notifications.telegram}</h3><span>{status.telegram.connected ? status.telegram.label : ui.notifications.disconnected}</span></div>
          {status.telegram.connected ? <div className="notification-channel-actions">
            <button className="text-button" type="button" disabled={disabled} aria-busy={busy === "test-telegram"} aria-describedby="notification-telegram-feedback"
              onClick={() => void test("telegram")}>{busy === "test-telegram" ? ui.notifications.sending : ui.notifications.testTelegram}</button>
            <button className="text-button" type="button" disabled={disabled} aria-describedby="notification-telegram-feedback"
              onClick={() => void perform("telegram", "disconnect", () => bridge().disconnectTelegram(), ui.notifications.telegramDisconnected)}>{busy === "disconnect" ? ui.notifications.disconnecting : ui.notifications.disconnect}</button>
          </div> : <button className="text-button notification-setup-toggle" type="button" aria-haspopup="dialog"
            disabled={disabled || !status.secureStorageAvailable} onClick={openTelegramSetup}>{ui.notifications.connectTelegram}</button>}
          <ActionFeedback id="notification-telegram-feedback" result={feedback.telegram}
            deliveryError={busy === "test-telegram" || busy === "disconnect" ? undefined : status.deliveryErrors.telegram} />
        </div>
        {visible && setupOpen && actions && <TelegramSetup actions={actions}
          disabled={disabled || !status.secureStorageAvailable}
          connectionError={connectionError || (!status.active ? ui.notifications.sessionRequired : "")}
          onClose={() => setSetupOpen(false)} onConnected={() => {
            setSetupOpen(false);
            setFeedback(current => ({ ...current, telegram: { kind: "success", message: ui.notifications.telegramConnected } }));
          }} />}
        {mode !== "web" && !status.secureStorageAvailable && <p className="notification-error">{ui.notifications.secureStorageUnavailable}</p>}
      </section>
    </div>
  </div>;
}

function PreviewToggle({
  label,
  open,
  controlsId,
  onToggle,
}: {
  label: string;
  open: boolean;
  controlsId: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="notification-preview-toggle"
      aria-expanded={open}
      aria-controls={controlsId}
      aria-label={ui.notifications.previewToggleLabel(label)}
      onClick={onToggle}
    >
      <span>{ui.notifications.previewToggle}</span>
      <Icon name="chevron-down" />
    </button>
  );
}

export function NotificationInlinePreview({
  id,
  preview,
  channel,
  telegramLabel,
  onChannelChange,
}: {
  id: string;
  preview: NotificationPreviewData;
  channel: NotificationChannel;
  telegramLabel: string;
  onChannelChange: (channel: NotificationChannel) => void;
}) {
  const activeChannel = preview.channels.includes(channel) ? channel : preview.channels[0];
  const isTelegram = activeChannel === "telegram";
  const sender = telegramLabel || ui.notifications.previewTelegramSender;
  const body = isTelegram && preview.telegramBody ? preview.telegramBody : preview.body;
  return (
    <div id={id} className="notification-preview-inline">
      {preview.channels.length > 1 && (
        <div className="notification-preview-channels" role="group" aria-label={ui.notifications.previewChannelLabel}>
          {preview.channels.map(option => (
            <button
              key={option}
              type="button"
              aria-pressed={activeChannel === option}
              onClick={() => onChannelChange(option)}
            >
              {option === "native" ? ui.notifications.native : ui.notifications.telegram}
            </button>
          ))}
        </div>
      )}
      <div className={`notification-preview-surface${isTelegram ? " is-telegram" : ""}`}>
        {isTelegram ? (
          <div className="notification-preview-meta">
            <span className="notification-preview-sender">{sender}</span>
            <time>{preview.time}</time>
          </div>
        ) : (
          <div className="notification-preview-meta">
            <span className="notification-preview-brand">
              <img
                className="notification-preview-icon"
                src="/pofi/pofi-mark-256.png"
                alt=""
                width={24}
                height={24}
              />
              <span>{product.name}</span>
            </span>
            <time>{preview.time}</time>
          </div>
        )}
        <p className="notification-preview-title">{preview.title}</p>
        <p className="notification-preview-body">{body}</p>
      </div>
    </div>
  );
}

function ActionFeedback({ id, result, deliveryError }: { id: string; result?: Feedback; deliveryError?: string }) {
  const [dismissed, setDismissed] = useState<Feedback | null>(null);
  useEffect(() => {
    if (result?.kind !== "success") return;
    const timer = window.setTimeout(() => setDismissed(result), 5000);
    return () => window.clearTimeout(timer);
  }, [result]);
  const activeResult = result === dismissed ? undefined : result;
  const message = deliveryError || activeResult?.message || "";
  const isError = !!deliveryError || activeResult?.kind === "error";
  return <p id={id} className={`notification-feedback ${isError ? "notification-error" : "notification-message"}`}
    role="status" aria-live="polite" aria-atomic="true">{message}</p>;
}

function NotificationTarget({ kind, channel, status, preferences, disabled, onChange }: {
  kind: "approaching" | "reached" | "catchUpReached" | "weeklyReached" | "dailyMeal" | "morningBriefing"; channel: NotificationChannel;
  status: NotificationStatus; preferences: NotificationPreferences; disabled: boolean; onChange: (value: boolean) => void;
}) {
  const name = channel === "native" ? ui.notifications.native : ui.notifications.telegram;
  const available = channel === "native" ? status.nativeSupported : status.telegram.connected;
  const checked = preferences[kind][channel];
  const eventTitle = kind === "morningBriefing"
    ? ui.notifications.morningBriefingTitle
    : kind === "approaching"
      ? ui.notifications.approachingTitle
      : kind === "reached"
        ? ui.notifications.reachedTitle
        : kind === "catchUpReached"
          ? ui.notifications.catchUpReachedTitle
          : kind === "weeklyReached"
            ? ui.notifications.weeklyReachedTitle
            : ui.notifications.dailyMealTitle;
  return <label className="notification-channel-switch">
    <input type="checkbox" role="switch"
      aria-label={ui.notifications.targetLabel(eventTitle, name)}
      checked={checked} disabled={disabled || (!checked && !available)} onChange={event => onChange(event.target.checked)} />
    <span className="notification-switch-label">{name}</span>
    <span className="notification-switch-track" aria-hidden="true" />
  </label>;
}
