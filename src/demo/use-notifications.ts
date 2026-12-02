"use client";

import { ui } from "../lib/ui-text.js";

import { useCallback, useMemo, useRef, useState } from "react";
import type { NotificationSettingsSource } from "@/components/notifications/settings";
import type { NotificationSettingsActions, NotificationStatus } from "@/desktop/notification-contract";
import { defaultNotificationPreferences, readNotificationPreferences } from "@/domain/rules/notifications";

function createInitialDemoNotificationStatus(): NotificationStatus {
  return {
    active: true,
    preferences: defaultNotificationPreferences(),
    telegram: { connected: false, label: "" },
    nativeSupported: true,
    secureStorageAvailable: true,
    lastRefreshAt: null,
    refreshError: "",
    recordError: "",
    deliveryErrors: {},
  };
}

export function useDemoNotifications(): NotificationSettingsSource & { reset: () => void } {
  const [status, setStatus] = useState<NotificationStatus>(createInitialDemoNotificationStatus);
  const statusRef = useRef(status);
  statusRef.current = status;

  const actions = useMemo<NotificationSettingsActions>(() => ({
    async save(preferences) {
      const next = { ...statusRef.current, preferences: readNotificationPreferences(preferences) };
      statusRef.current = next;
      setStatus(next);
      return next;
    },
    async telegramChats() {
      return [{ id: "123456789", name: ui.demoMessages.person }];
    },
    async connectTelegram() {
      const next = { ...statusRef.current, telegram: { connected: true, label: ui.demoMessages.bot } };
      statusRef.current = next;
      setStatus(next);
      return next;
    },
    async disconnectTelegram() {
      const next = { ...statusRef.current, telegram: { connected: false, label: "" } };
      statusRef.current = next;
      setStatus(next);
      return next;
    },
    async test() {
      // Demo delivery succeeds locally without contacting a provider.
    },
  }), []);

  const reset = useCallback(() => {
    const initial = createInitialDemoNotificationStatus();
    statusRef.current = initial;
    setStatus(initial);
  }, []);

  return { mode: "desktop", status, actions, error: "", reset };
}
