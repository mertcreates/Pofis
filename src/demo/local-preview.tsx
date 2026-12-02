import { useState } from "react";
import { emptyWorkPlans, hasSpecialWeek, changeWeekPlan, changeDefaultPlan, changeWeekLockedDays, changeWeekTime, resolveWeekTimes, resolveStoredPlan, resolveStoredTarget, resolveLeaveDays, resolveHalfLeaveDays, resolveZeroOpenDays, resolveUserLockedDays } from "@/domain/rules/work-plan";
import { defaultNotebookDate, pofiNotebookDates } from "@/domain/rules/notebook-calendar";
import type { OfficeRhythmSummary } from "@/domain/rules/office-rhythm";
import { releaseHighlights } from "@/domain/changelog";
import { weekStart } from "@/domain/rules/calendar";
import type { Report } from "@/domain/report";
import { changelog as bundledChangelog } from "@/data/changelog";
import type { CampaignsState } from "@/data/use-campaigns";
import type { OfficeRhythmState } from "@/data/use-office-rhythm";
import { CampaignsView } from "@/components/campaigns/campaigns-page";
import { PlanEditor } from "@/components/plan-editor";
import { PofiMoments } from "@/components/pofi/moments";
import { PofiRhythmView } from "@/components/pofi/rhythm";
import Notebook from "@/components/pofi/notebook.js";
import Modal from "@/components/modal.js";
import {
  DesktopUpdateBanner,
  DesktopUpdateModal,
  WhatsNewBanner,
  type DesktopUpdate,
} from "@/components/shell/desktop-update";
import { demoCampaigns } from "./campaigns";
import { ui } from "@/lib/ui-text.js";
import "@/components/pofi/room.css";
import "@/components/campaigns/campaigns.css";

type DemoLocalScenario =
  | "plan-holidays"
  | "plan-holiday-uncovered"
  | "plan-storage"
  | "notebook"
  | "moments-empty"
  | "rhythm-states"
  | "campaigns-states"
  | "desktop-update";

type RhythmPreviewMode = "loading" | "insufficient" | "error";
type CampaignPreviewMode = "loading" | "error" | "refreshError" | "empty";

const SAMPLE_DESKTOP_UPDATE: DesktopUpdate = {
  currentVersion: "1.3.0",
  version: "1.4.0",
  platform: "win32",
  command: "irm https://pofis.app/install.ps1 | iex",
};

function createInsufficientRhythmState(today: string): OfficeRhythmState {
  const from = "2026-08-02";
  const summary: OfficeRhythmSummary = {
    from,
    to: today,
    spanDays: 90,
    recordedDays: 2,
    weekdayRecordedDays: 2,
    weekendDays: 0,
    totalSeconds: 16 * 3600,
    averageDailySeconds: 8 * 3600,
    averageEntrySeconds: 9 * 3600,
    averageExitSeconds: 17 * 3600,
    earliestEntry: { date: today, clock: "08:50", seconds: 8 * 3600 + 50 * 60 },
    latestExit: { date: today, clock: "17:10", seconds: 17 * 3600 + 10 * 60 },
    weekdays: ([0, 1, 2, 3, 4] as const).map((dayIndex) => ({
      dayIndex,
      count: dayIndex < 2 ? 1 : 0,
      averageDurationSeconds: dayIndex < 2 ? 8 * 3600 : null,
      averageEntrySeconds: dayIndex < 2 ? 9 * 3600 : null,
      averageExitSeconds: dayIndex < 2 ? 17 * 3600 : null,
    })),
    longestWeekday: null,
    earliestExitWeekday: null,
    clockSurpriseCount: 0,
    mirroredDayCount: 0,
    steadyDayCount: 2,
    observationKind: "insufficient",
  };
  return {
    kind: "loaded",
    report: {
      person: { id: "demo", name: ui.demoMessages.person, unit: "", title: "" },
      from,
      to: today,
      fetchedAt: new Date(0).toISOString(),
      passages: [],
    },
    summary,
    rangeDays: 90,
    reducedRange: false,
  };
}

export function DemoLocalPreview({ scenario, today, notes }: {
  scenario: DemoLocalScenario;
  today: string;
  notes: Report["pofiNotes"];
}) {
  const [open, setOpen] = useState(false);
  const [plans, setPlans] = useState(emptyWorkPlans);
  const [rhythmMode, setRhythmMode] = useState<RhythmPreviewMode>("loading");
  const [campaignMode, setCampaignMode] = useState<CampaignPreviewMode>("loading");
  const [changelogVersion, setChangelogVersion] = useState<string | null>(null);
  const text = ui.demo.notices;

  if (scenario === "moments-empty") {
    return (
      <div className="demo-local-surface">
        <PofiMoments moments={[]} today={today} onOpenRhythm={() => {}} />
      </div>
    );
  }

  if (scenario === "rhythm-states") {
    const previewState: OfficeRhythmState = rhythmMode === "loading"
      ? { kind: "loading" }
      : rhythmMode === "error"
        ? { kind: "error", message: ui.pofiRoom.rhythm.error }
        : createInsufficientRhythmState(today);
    return (
      <>
        <div className="demo-rhythm-state-switch" role="group" aria-label={text.scenarios["rhythm-states"]}>
          {(["loading", "insufficient", "error"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={rhythmMode === mode}
              onClick={() => setRhythmMode(mode)}
            >
              {text.rhythmStates[mode]}
            </button>
          ))}
        </div>
        <div className="demo-local-surface">
          <PofiRhythmView
            state={previewState}
            today={today}
            onRetry={() => setRhythmMode("loading")}
            onRefresh={() => setRhythmMode("loading")}
          />
        </div>
      </>
    );
  }

  if (scenario === "campaigns-states") {
    const campaignState: CampaignsState = campaignMode === "loading"
      ? { kind: "loading" }
      : campaignMode === "error"
        ? { kind: "error" }
        : campaignMode === "refreshError"
          ? {
              kind: "loaded",
              data: { fetchedAt: "2026-10-16T09:00:00.000Z", campaigns: demoCampaigns.slice(0, 2) },
            }
          : {
              kind: "loaded",
              data: { fetchedAt: "2026-10-16T09:00:00.000Z", campaigns: [] },
            };
    return (
      <>
        <div className="demo-rhythm-state-switch" role="group" aria-label={text.scenarios["campaigns-states"]}>
          {(["loading", "error", "refreshError", "empty"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={campaignMode === mode}
              onClick={() => setCampaignMode(mode)}
            >
              {text.campaignStates[mode]}
            </button>
          ))}
        </div>
        <div className="demo-local-surface">
          <CampaignsView
            visible
            state={campaignState}
            refreshing={false}
            refreshError={campaignMode === "refreshError"}
            favoriteIds={[]}
            onToggleFavorite={() => {}}
            onRetry={() => setCampaignMode("loading")}
            onRefresh={() => setCampaignMode("loading")}
          />
        </div>
      </>
    );
  }

  if (scenario === "desktop-update") {
    const sampleHighlights = releaseHighlights(bundledChangelog, SAMPLE_DESKTOP_UPDATE.version, 3).items;
    return (
      <>
        <div className="demo-local-surface">
          <DesktopUpdateBanner
            update={SAMPLE_DESKTOP_UPDATE}
            teaser={sampleHighlights[0]}
            onOpenUpdate={() => {
              setChangelogVersion(null);
              setOpen(true);
            }}
            onOpenChangelog={(version) => setChangelogVersion(version)}
            onDismiss={() => setChangelogVersion(null)}
          />
          <WhatsNewBanner
            version={SAMPLE_DESKTOP_UPDATE.version}
            onOpenChangelog={(version) => setChangelogVersion(version)}
            onDismiss={() => setChangelogVersion(null)}
          />
        </div>
        <p className="demo-notice-help">{text.localHelp}</p>
        <p className="demo-notice-help">{text.updateHelp}</p>
        <button
          className="demo-preview-open"
          type="button"
          onClick={() => {
            setChangelogVersion(null);
            setOpen(true);
          }}
        >
          {text.openUpdate}
        </button>
        {changelogVersion && (
          <p className="demo-notice-help" role="status">{text.changelogOpened(changelogVersion)}</p>
        )}
        {open && (
          <DesktopUpdateModal
            update={SAMPLE_DESKTOP_UPDATE}
            highlights={sampleHighlights}
            onCopyCommand={async () => {
              await navigator.clipboard?.writeText(SAMPLE_DESKTOP_UPDATE.command).catch(() => {});
            }}
            onOpenChangelog={(version) => {
              setOpen(false);
              setChangelogVersion(version);
            }}
            onClose={() => setOpen(false)}
          />
        )}
      </>
    );
  }

  const activeToday = scenario === "plan-holidays"
    ? "2026-10-27"
    : scenario === "plan-holiday-uncovered"
      ? "2028-01-04"
      : today;
  const week = weekStart(activeToday);
  const plan = resolveStoredPlan(plans, week);
  const notebook = scenario === "notebook";
  const notebookSection = ui.pofiRoom.sections.find(section => section.id === "notes")!;
  const unavailableDate = defaultNotebookDate(today, pofiNotebookDates(today,
    (notes ?? []).map(note => note.date.slice(5))));

  return <>
    <p className="demo-notice-help">{text.localHelp}</p>
    <p className="demo-notice-help">{notebook ? text.notebookHelp
      : scenario === "plan-holidays" ? text.holidaysHelp
        : scenario === "plan-holiday-uncovered" ? text.holidayUncoveredHelp
          : text.storageHelp}</p>
    <button className="demo-preview-open" type="button" onClick={() => setOpen(true)}>
      {notebook ? text.openNotebook : text.openPlan}
    </button>
    {open && (notebook ? <Modal title={notebookSection.heading!} description={notebookSection.subtitle}
      className="pofi-room-modal" onClose={() => setOpen(false)}>
      <Notebook today={today} notes={notes?.filter(note => note.date !== unavailableDate)} />
    </Modal>
      : <PlanEditor week={week} today={activeToday} plan={plan} defaultPlan={plans.defaultPlan} days={[]}
        targetSeconds={resolveStoredTarget(plans, week)}
        leaveDays={resolveLeaveDays(plans, week)}
        halfLeaveDays={resolveHalfLeaveDays(plans, week)}
        zeroOpenDays={resolveZeroOpenDays(plans, week)}
        userLockedDays={resolveUserLockedDays(plans, week)}
        times={resolveWeekTimes(plans, week)}
        onSetTime={(day, time) => {
          if (scenario === "plan-storage") return false;
          setPlans(current => changeWeekTime(current, week, day, time));
          return true;
        }}
        onSetLockedDays={(days, plan) => {
          if (scenario === "plan-storage") return false;
          setPlans(current => changeWeekLockedDays(current, week, days, plan));
          return true;
        }}
        special={hasSpecialWeek(plans, week)} ready
        error={scenario === "plan-storage" ? ui.storageWriteError : ""}
        onClose={() => setOpen(false)} onSave={(next, targetSeconds, leaveDays, halfLeaveDays) => {
          if (scenario === "plan-storage") return false;
          setPlans(current => changeWeekPlan(current, week, next, [], targetSeconds, leaveDays, halfLeaveDays));
          return true;
        }} onSaveDefault={next => {
          if (scenario === "plan-storage") return false;
          setPlans(current => changeDefaultPlan(current, next, week));
          return true;
        }} onReset={() => {
          if (scenario === "plan-storage") return false;
          setPlans(current => changeWeekPlan(current, week, null));
          return true;
        }} />)}
  </>;
}
