"use client";
import Room from "./pofi/room.js";
import Notebook from "./pofi/notebook.js";
import { PofiMoments } from "./pofi/moments";
import { PofiRhythm } from "./pofi/rhythm";
import type { Report } from "@/domain/report";
import type { PofiMomentRecord } from "@/domain/rules/pofi-moments";
import type { OfficeRhythmLoader } from "@/data/use-office-rhythm";
import type { PlanScope } from "@/data/work-plans";
import { pofiWork } from "@/lib/pofi-work";

export function PofiRoom({
  today,
  rhythmToday = today,
  notes,
  moments = [],
  scope = "live",
  accountKey,
  weeklyTargetSeconds,
  onSessionExpired,
  rhythmLoader,
  onMomentsDiscovered,
  onClose,
}: {
  today: string;
  rhythmToday?: string;
  notes?: Report["pofiNotes"];
  moments?: readonly PofiMomentRecord[];
  scope?: PlanScope;
  accountKey?: string | null;
  weeklyTargetSeconds?: number | ((weekStartKey: string) => number);
  onSessionExpired?: (error: unknown) => Promise<void>;
  rhythmLoader?: OfficeRhythmLoader;
  onMomentsDiscovered?: (discovered: PofiMomentRecord[]) => void;
  onClose: () => void;
}) {
  const handleExpired = onSessionExpired ?? (async () => {});
  return (
    <Room
      onClose={onClose}
      work={pofiWork.forDate(today)}
      momentsCount={moments.length}
      renderMoments={(openRhythm: () => void) => (
        <PofiMoments
          moments={moments}
          today={today}
          onOpenRhythm={openRhythm}
        />
      )}
      rhythmContent={
        <PofiRhythm
          today={rhythmToday}
          cacheKey={scope === "demo" ? "demo" : (accountKey ?? "default")}
          weeklyTargetSeconds={weeklyTargetSeconds}
          onSessionExpired={handleExpired}
          loader={rhythmLoader}
          onMomentsDiscovered={onMomentsDiscovered}
        />
      }
    >
      <Notebook key={today} today={today} notes={notes} />
    </Room>
  );
}

