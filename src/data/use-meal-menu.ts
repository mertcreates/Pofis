"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api-client.js";
import type { MealCityId } from "@/lib/meals/cities";
import { readMealApiResponse, type MealMenuResponse } from "@/lib/meals/response";
import { isSessionExpired } from "@/lib/pdks-failure";

type MealMenuState =
  | { date: string; city: MealCityId; kind: "loading" }
  | ({ date: string; city: MealCityId; kind: "loaded" } & MealMenuResponse)
  | { date: string; city: MealCityId; kind: "error" };

export type MealDemoLoader = (date: string, city?: MealCityId) => Promise<MealMenuResponse>;

export function useMealMenu(
  date: string,
  city: MealCityId,
  onSessionExpired: (error: unknown) => Promise<void>,
  loader?: MealDemoLoader,
) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<MealMenuState>({ date, city, kind: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    setState({ date, city, kind: "loading" });
    const request = loader
      ? loader(date, city)
      : api(`/api/meals?${new URLSearchParams({ date, city })}`, { signal: controller.signal });
    void request
      .then((result) => {
        if (!controller.signal.aborted) {
          setState({ date, city, kind: "loaded", ...readMealApiResponse(result, date, city) });
        }
      })
      .catch(async (error) => {
        if (controller.signal.aborted) return;
        if (isSessionExpired(error)) await onSessionExpired(error);
        if (!controller.signal.aborted) setState({ date, city, kind: "error" });
      });
    return () => controller.abort();
  }, [date, city, attempt, onSessionExpired, loader]);

  return {
    state: state.date === date && state.city === city ? state : { date, city, kind: "loading" } as const,
    retry: () => setAttempt((current) => current + 1),
  };
}
