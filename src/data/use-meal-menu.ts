"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api-client.js";
import { readMealApiResponse, readMealWeekApiResponse, type MealMenuResponse, type MealWeekApiResponse } from "@/lib/meals/response";
import { isSessionExpired } from "@/lib/pdks-failure";

type MealMenuState =
  | { date: string; kind: "loading" }
  | ({ date: string; kind: "loaded" } & MealMenuResponse)
  | { date: string; kind: "error" };

type MealWeekState =
  | { week: string; kind: "loading" }
  | ({ week: string; kind: "loaded" } & MealWeekApiResponse)
  | { week: string; kind: "error" };

export type MealDemoLoader = {
  loadDay(date: string): Promise<MealMenuResponse>;
  loadWeek(week: string): Promise<MealWeekApiResponse>;
};

export function useMealMenu(
  date: string,
  onSessionExpired: (error: unknown) => Promise<void>,
  loadDay?: MealDemoLoader["loadDay"],
) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<MealMenuState>({ date, kind: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    setState({ date, kind: "loading" });
    const request = loadDay
      ? loadDay(date)
      : api(`/api/meals?${new URLSearchParams({ date })}`, { signal: controller.signal });
    void request
      .then((result) => {
        if (!controller.signal.aborted) {
          setState({ date, kind: "loaded", ...readMealApiResponse(result, date) });
        }
      })
      .catch(async (error) => {
        if (controller.signal.aborted) return;
        if (isSessionExpired(error)) await onSessionExpired(error);
        if (!controller.signal.aborted) setState({ date, kind: "error" });
      });
    return () => controller.abort();
  }, [date, attempt, onSessionExpired, loadDay]);

  return {
    state: state.date === date ? state : { date, kind: "loading" } as const,
    retry: () => setAttempt((current) => current + 1),
  };
}

export function useMealWeek(
  week: string,
  enabled: boolean,
  onSessionExpired: (error: unknown) => Promise<void>,
  loadWeek?: MealDemoLoader["loadWeek"],
) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<MealWeekState>({ week, kind: "loading" });

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setState({ week, kind: "loading" });
    const request = loadWeek
      ? loadWeek(week)
      : api(`/api/meals?${new URLSearchParams({ week })}`, { signal: controller.signal });
    void request
      .then((result) => {
        if (!controller.signal.aborted) {
          const loaded = readMealWeekApiResponse(result, week);
          setState({ kind: "loaded", week: loaded.week, days: loaded.days });
        }
      })
      .catch(async (error) => {
        if (controller.signal.aborted) return;
        if (isSessionExpired(error)) await onSessionExpired(error);
        if (!controller.signal.aborted) setState({ week, kind: "error" });
      });
    return () => controller.abort();
  }, [week, enabled, attempt, onSessionExpired, loadWeek]);

  return {
    state: state.week === week ? state : { week, kind: "loading" } as const,
    retry: () => setAttempt((current) => current + 1),
  };
}
