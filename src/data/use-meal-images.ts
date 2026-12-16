"use client";

import { useCallback, useState } from "react";
import {
  findLocalMealImage,
  type MealImageLookupOptions,
  type ResolvedMealImage,
} from "@/lib/meals/images";
import type { MealPresentation } from "@/lib/meals/presentation";

/**
 * Collects item names from soup rows so soup-only aliases without "Çorba"
 * resolve against soup assets first.
 */
export function collectMenuSoupNames(meal: MealPresentation | null): Set<string> {
  const names = new Set<string>();
  if (!meal) return names;
  if (meal.kind === "structured") {
    for (const side of meal.sides) {
      if (side.kind === "soup") {
        for (const item of side.items) {
          names.add(item);
        }
      }
    }
    return names;
  }
  for (const dish of meal.dishes) {
    if (dish.isSoup && !dish.isChoice) {
      for (const item of dish.items) {
        names.add(item);
      }
    }
  }
  return names;
}

/**
 * Resolves meal photos synchronously from the curated local catalog and drops broken URLs cleanly.
 */
export function useMealImages(soupNames?: ReadonlySet<string>) {
  const [brokenSrcs, setBrokenSrcs] = useState<Record<string, true>>({});

  const getImage = useCallback((
    dishName: string,
    lookupOptions?: MealImageLookupOptions,
  ): ResolvedMealImage | null => {
    const effectiveOptions = lookupOptions ?? (soupNames?.has(dishName) ? { soup: true } : undefined);
    const candidate = findLocalMealImage(dishName, effectiveOptions);
    if (!candidate || brokenSrcs[candidate.src]) return null;
    return candidate;
  }, [soupNames, brokenSrcs]);

  const markBroken = useCallback((src: string) => {
    setBrokenSrcs((current) => (current[src] ? current : { ...current, [src]: true }));
  }, []);

  return { getImage, markBroken };
}
