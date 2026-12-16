import { useMemo, useState } from "react";
import {
  emptyWorkPlans,
  hasSpecialWeek,
  changeWeekPlan,
  changeDefaultPlan,
  changeWeekLockedDays,
  changeWeekTime,
  clearConflictingLeaveDays,
  resolveWeekTimes,
  resolveStoredPlan,
  resolveStoredTarget,
  resolveLeaveDays,
  resolveHalfLeaveDays,
  resolveZeroOpenDays,
  resolveUserLockedDays,
  type WorkPlans,
} from "@/domain/rules/work-plan";
import {
  applyLeaveDatesToPlans,
  buildLeavePlanSuggestions,
  findStalePlanLeaves,
  removeLeaveDatesFromPlans,
  type LeavePlanDateMode,
} from "@/domain/rules/annual-leave";
import { defaultNotebookDate, pofiNotebookDates } from "@/domain/rules/notebook-calendar";
import type { OfficeRhythmSummary } from "@/domain/rules/office-rhythm";
import { releaseHighlights } from "@/domain/changelog";
import { addDays, weekStart } from "@/domain/rules/calendar";
import { presentReport, type Report } from "@/domain/report";
import { changelog as bundledChangelog } from "@/data/changelog";
import type { AnnualLeaveState } from "@/data/use-annual-leave";
import type { CampaignsState } from "@/data/use-campaigns";
import type { MealDemoLoader } from "@/data/use-meal-menu";
import type { OfficeRhythmState } from "@/data/use-office-rhythm";
import { AnnualLeaveView } from "@/components/annual-leave/annual-leave-page";
import { formatCompactDateList } from "@/components/annual-leave/format";
import { CampaignsView } from "@/components/campaigns/campaigns-page";
import { WeekLeaveBanner } from "@/components/dashboard/week-leave-banner";
import { MealMenuModal } from "@/components/meals/menu-modal";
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
import { createDemoAaAnnualLeaveData, createDemoAnnualLeaveData } from "./annual-leave";
import { demoCampaigns } from "./campaigns";
import { createDemoMealLoader, findDemoMealMenu } from "./meals";
import { ui } from "@/lib/ui-text.js";
import "@/components/pofi/room.css";
import "@/components/campaigns/campaigns.css";
import "@/components/annual-leave/annual-leave.css";

type DemoLocalScenario =
  | "plan-holidays"
  | "plan-holiday-uncovered"
  | "plan-storage"
  | "week-leave-banner"
  | "notebook"
  | "moments-empty"
  | "rhythm-states"
  | "campaigns-states"
  | "annual-leave-states"
  | "desktop-update"
  | "meal-states";

type RhythmPreviewMode = "loading" | "insufficient" | "error";
type CampaignPreviewMode = "loading" | "error" | "refreshError" | "empty";
type WeekLeavePreviewMode = "conflict" | "reminder" | "today";
type AnnualLeavePreviewMode = "stalePlan" | "aaPortal" | "loading" | "connect" | "error" | "refreshError";
type MealPreviewMode = "loaded" | "empty" | "error";

const WEEK_LEAVE_PREVIEW_WEEK = "2026-10-12";
const WEEK_LEAVE_PREVIEW_TODAY = "2026-10-15";
const WEEK_LEAVE_PREVIEW_NOW = Date.parse("2026-10-15T14:00:00+03:00");

function seedWeekLeavePlans(mode: WeekLeavePreviewMode): WorkPlans {
  const date = mode === "conflict" ? "2026-10-13" : mode === "today" ? "2026-10-15" : "2026-10-16";
  return applyLeaveDatesToPlans(emptyWorkPlans(), [date]);
}

function seedAnnualLeavePlans(today: string): WorkPlans {
  const data = createDemoAnnualLeaveData(today);
  const cancelled = data.records.find((record) => record.id === "demo-leave-cancelled");
  if (!cancelled) return emptyWorkPlans();
  return applyLeaveDatesToPlans(emptyWorkPlans(), [cancelled.startDate, addDays(cancelled.startDate, 1)]);
}

function createRichDemoAnnualLeaveData(today: string) {
  const base = createDemoAnnualLeaveData(today);
  return {
    ...base,
    summary: {
      ...base.summary,
      unionLeaveRemainingDays: 2,
      compTime: {
        earnedDays: 1,
        usedDays: 0,
        status: "Aktif",
        lastUseDate: `${today.slice(0, 4)}-12-31`,
      },
    },
  };
}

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
  const [weekLeaveMode, setWeekLeaveMode] = useState<WeekLeavePreviewMode>("conflict");
  const [weekLeavePlans, setWeekLeavePlans] = useState<WorkPlans>(() => seedWeekLeavePlans("conflict"));
  const [weekLeaveDismissed, setWeekLeaveDismissed] = useState<readonly number[] | null>(null);
  const [weekLeaveStatus, setWeekLeaveStatus] = useState("");
  const [weekLeavePlanDate, setWeekLeavePlanDate] = useState<string | null>(null);
  const [leaveMode, setLeaveMode] = useState<AnnualLeavePreviewMode>("stalePlan");
  const [leavePlans, setLeavePlans] = useState<WorkPlans>(() => seedAnnualLeavePlans(today));
  const [dismissedLeaveIds, setDismissedLeaveIds] = useState<readonly string[]>([]);
  const [leaveShowCancelled, setLeaveShowCancelled] = useState(false);
  const [leaveAppliedMessage, setLeaveAppliedMessage] = useState("");
  const [leaveUndoState, setLeaveUndoState] = useState<{ recordId: string; dates: string[] } | null>(null);
  const [leaveConnectNote, setLeaveConnectNote] = useState("");
  const [mealMode, setMealMode] = useState<MealPreviewMode>("loaded");
  const [mealModalOpen, setMealModalOpen] = useState(false);
  const [changelogVersion, setChangelogVersion] = useState<string | null>(null);
  const text = ui.demo.notices;

  const weekLeavePresentation = useMemo(() => {
    const previewReport: Report = {
      person: { id: "demo", name: ui.demoMessages.person, title: "", unit: "" },
      from: WEEK_LEAVE_PREVIEW_WEEK,
      to: addDays(WEEK_LEAVE_PREVIEW_WEEK, 6),
      fetchedAt: new Date(WEEK_LEAVE_PREVIEW_NOW).toISOString(),
      passages: [
        { date: "2026-10-12", time: "08:50:00", direction: "in" },
        { date: "2026-10-12", time: "16:50:00", direction: "out" },
        { date: "2026-10-13", time: "08:50:00", direction: "in" },
        { date: "2026-10-13", time: "16:50:00", direction: "out" },
        { date: "2026-10-14", time: "08:50:00", direction: "in" },
        { date: "2026-10-14", time: "16:50:00", direction: "out" },
      ],
    };
    return presentReport(
      previewReport,
      resolveStoredPlan(weekLeavePlans, WEEK_LEAVE_PREVIEW_WEEK),
      WEEK_LEAVE_PREVIEW_NOW,
      false,
    );
  }, [weekLeavePlans]);

  const richLeaveData = useMemo(() => createRichDemoAnnualLeaveData(today), [today]);
  const aaLeaveData = useMemo(() => createDemoAaAnnualLeaveData(today), [today]);

  if (scenario === "week-leave-banner") {
    const currentLeaveDays = resolveLeaveDays(weekLeavePlans, WEEK_LEAVE_PREVIEW_WEEK);
    const currentTargetSeconds = resolveStoredTarget(weekLeavePlans, WEEK_LEAVE_PREVIEW_WEEK);
    const resetWeekLeavePreview = (mode: WeekLeavePreviewMode) => {
      setWeekLeaveMode(mode);
      setWeekLeavePlans(seedWeekLeavePlans(mode));
      setWeekLeaveDismissed(null);
      setWeekLeaveStatus("");
      setWeekLeavePlanDate(null);
    };

    return (
      <>
        <div className="demo-rhythm-state-switch" role="group" aria-label={text.scenarios["week-leave-banner"]}>
          {(["conflict", "reminder", "today"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={weekLeaveMode === mode}
              onClick={() => resetWeekLeavePreview(mode)}
            >
              {text.weekLeaveModes[mode]}
            </button>
          ))}
        </div>
        <div className="demo-local-surface">
          <WeekLeaveBanner
            days={weekLeavePresentation.days}
            week={WEEK_LEAVE_PREVIEW_WEEK}
            today={WEEK_LEAVE_PREVIEW_TODAY}
            isCurrent
            targetSeconds={currentTargetSeconds}
            defaultPlan={weekLeavePlans.defaultPlan}
            leaveDays={currentLeaveDays}
            dismissedDays={weekLeaveDismissed}
            onClearConflicts={(conflictDays) => {
              setWeekLeavePlans((current) =>
                clearConflictingLeaveDays(current, WEEK_LEAVE_PREVIEW_WEEK, conflictDays),
              );
              setWeekLeaveStatus(text.weekLeaveConflictCleared);
            }}
            onOpenPlan={(date) => setWeekLeavePlanDate(date)}
            onDismiss={(days) => {
              setWeekLeaveDismissed([...days]);
              setWeekLeaveStatus(text.weekLeaveDismissed);
            }}
          />
        </div>
        <p className="demo-notice-help">{text.localHelp}</p>
        <p className="demo-notice-help">{text.weekLeaveBannerHelp}</p>
        {weekLeaveStatus && (
          <p className="demo-notice-help" role="status">{weekLeaveStatus}</p>
        )}
        {(weekLeaveStatus || currentLeaveDays.length === 0) && (
          <button
            className="demo-preview-open"
            type="button"
            onClick={() => resetWeekLeavePreview(weekLeaveMode)}
          >
            {text.weekLeaveReset}
          </button>
        )}
        {weekLeavePlanDate && (
          <PlanEditor
            week={WEEK_LEAVE_PREVIEW_WEEK}
            today={WEEK_LEAVE_PREVIEW_TODAY}
            initialDate={weekLeavePlanDate}
            plan={resolveStoredPlan(weekLeavePlans, WEEK_LEAVE_PREVIEW_WEEK)}
            defaultPlan={weekLeavePlans.defaultPlan}
            days={weekLeavePresentation.days}
            targetSeconds={currentTargetSeconds}
            leaveDays={currentLeaveDays}
            halfLeaveDays={resolveHalfLeaveDays(weekLeavePlans, WEEK_LEAVE_PREVIEW_WEEK)}
            zeroOpenDays={resolveZeroOpenDays(weekLeavePlans, WEEK_LEAVE_PREVIEW_WEEK)}
            userLockedDays={resolveUserLockedDays(weekLeavePlans, WEEK_LEAVE_PREVIEW_WEEK)}
            times={resolveWeekTimes(weekLeavePlans, WEEK_LEAVE_PREVIEW_WEEK)}
            onSetTime={(day, time) => {
              setWeekLeavePlans((current) => changeWeekTime(current, WEEK_LEAVE_PREVIEW_WEEK, day, time));
              return true;
            }}
            onSetLockedDays={(days, nextPlan) => {
              setWeekLeavePlans((current) =>
                changeWeekLockedDays(current, WEEK_LEAVE_PREVIEW_WEEK, days, nextPlan),
              );
              return true;
            }}
            special={hasSpecialWeek(weekLeavePlans, WEEK_LEAVE_PREVIEW_WEEK)}
            ready
            error=""
            onClose={() => setWeekLeavePlanDate(null)}
            onSave={(next, nextTarget, nextLeaves, nextHalfLeaves) => {
              setWeekLeavePlans((current) =>
                changeWeekPlan(current, WEEK_LEAVE_PREVIEW_WEEK, next, [], nextTarget, nextLeaves, nextHalfLeaves),
              );
              setWeekLeaveDismissed(null);
              setWeekLeaveStatus("");
              return true;
            }}
            onSaveDefault={(next) => {
              setWeekLeavePlans((current) => changeDefaultPlan(current, next, WEEK_LEAVE_PREVIEW_WEEK));
              return true;
            }}
            onReset={() => {
              setWeekLeavePlans((current) => changeWeekPlan(current, WEEK_LEAVE_PREVIEW_WEEK, null));
              setWeekLeaveDismissed(null);
              setWeekLeaveStatus("");
              return true;
            }}
          />
        )}
      </>
    );
  }

  if (scenario === "annual-leave-states") {
    const activeData = leaveMode === "aaPortal" ? aaLeaveData : richLeaveData;
    const leaveState: AnnualLeaveState = leaveMode === "loading"
      ? { kind: "loading" }
      : leaveMode === "connect"
        ? {
            kind: "connect",
            reason: "not-connected",
            requiresUsername: false,
            ...(leaveConnectNote ? { errorMessage: leaveConnectNote } : {}),
          }
        : leaveMode === "error"
          ? { kind: "error", message: ui.annualLeave.unavailable }
          : { kind: "loaded", data: activeData };

    const suggestions = buildLeavePlanSuggestions({
      records: activeData.records,
      plans: leavePlans,
      today,
      dismissedIds: new Set(dismissedLeaveIds),
    });
    const stalePlanLeaves = findStalePlanLeaves({
      records: activeData.records,
      plans: leavePlans,
      today,
    });

    const todayYear = /^\d{4}-/.test(today) ? Number(today.slice(0, 4)) : undefined;

    const applyLeaveDates = (
      recordId: string,
      dates: readonly string[],
      leaveMode: LeavePlanDateMode = "full",
    ) => {
      if (dates.length === 0) return;
      setLeavePlans((current) => applyLeaveDatesToPlans(current, dates, undefined, leaveMode));
      setLeaveUndoState({ recordId, dates: [...dates] });
      setLeaveAppliedMessage(
        ui.annualLeave.suggestionApplied(formatCompactDateList(dates, todayYear)),
      );
    };

    const removeLeaveDates = (
      recordId: string,
      dates: readonly string[],
      options?: { suppressSuggestion?: boolean },
    ) => {
      if (dates.length === 0) return;
      const suppressSuggestion = options?.suppressSuggestion ?? true;
      setLeavePlans((current) => removeLeaveDatesFromPlans(current, dates));
      setDismissedLeaveIds((current) =>
        suppressSuggestion
          ? (current.includes(recordId) ? current : [...current, recordId])
          : current.filter((item) => item !== recordId),
      );
      setLeaveUndoState(null);
      setLeaveAppliedMessage(
        ui.annualLeave.suggestionRemoved(formatCompactDateList(dates, todayYear)),
      );
    };

    return (
      <>
        <div className="demo-rhythm-state-switch" role="group" aria-label={text.scenarios["annual-leave-states"]}>
          {(["stalePlan", "aaPortal", "loading", "connect", "error", "refreshError"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={leaveMode === mode}
              onClick={() => {
                setLeaveMode(mode);
                setLeaveConnectNote("");
                setLeaveAppliedMessage("");
                setLeaveUndoState(null);
              }}
            >
              {text.annualLeaveStates[mode]}
            </button>
          ))}
        </div>
        <div className="demo-local-surface">
          <AnnualLeaveView
            visible
            today={today}
            state={leaveState}
            refreshing={false}
            refreshError={leaveMode === "refreshError" ? ui.annualLeave.refreshFailed : ""}
            connecting={false}
            plans={leavePlans}
            suggestions={suggestions}
            stalePlanLeaves={stalePlanLeaves}
            appliedMessage={leaveAppliedMessage}
            appliedUndoLabel={leaveUndoState ? ui.annualLeave.undoAction : undefined}
            showCancelled={leaveShowCancelled}
            onToggleCancelled={() => setLeaveShowCancelled((prev) => !prev)}
            onConnect={async () => {
              setLeaveConnectNote(text.annualLeaveConnectDemoNote);
            }}
            onRetry={() => setLeaveMode("stalePlan")}
            onRefresh={() => setLeaveMode("stalePlan")}
            onApplySuggestion={(suggestion) =>
              applyLeaveDates(suggestion.recordId, suggestion.dates, suggestion.leaveMode)
            }
            onApplyRecordDates={(recordId, dates, mode) => applyLeaveDates(recordId, dates, mode)}
            onRemoveRecordDates={(recordId, dates, options) => removeLeaveDates(recordId, dates, options)}
            onDismissSuggestion={(recordId) =>
              setDismissedLeaveIds((current) => (current.includes(recordId) ? current : [...current, recordId]))
            }
            onUndoApplied={
              leaveUndoState
                ? () =>
                    removeLeaveDates(leaveUndoState.recordId, leaveUndoState.dates, {
                      suppressSuggestion: false,
                    })
                : undefined
            }
            onDismissAppliedMessage={() => {
              setLeaveAppliedMessage("");
              setLeaveUndoState(null);
            }}
          />
        </div>
      </>
    );
  }

  if (scenario === "meal-states") {
    const mealDate = findDemoMealMenu(today) ? today : "2026-10-16";
    const demoMealLoader = createDemoMealLoader();
    const mealPreviewLoader: MealDemoLoader = mealMode === "loaded"
      ? demoMealLoader
      : mealMode === "empty"
        ? async () => ({ menu: null, commentary: null })
        : async () => {
            throw new Error(ui.mealErrors.sourceFailed);
          };

    return (
      <>
        <div className="demo-rhythm-state-switch" role="group" aria-label={text.scenarios["meal-states"]}>
          {(["loaded", "empty", "error"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              aria-pressed={mealMode === mode}
              onClick={() => setMealMode(mode)}
            >
              {text.mealStates[mode]}
            </button>
          ))}
        </div>
        <p className="demo-notice-help">{text.localHelp}</p>
        <p className="demo-notice-help">{text.mealStatesHelp}</p>
        <button
          className="demo-preview-open"
          type="button"
          onClick={() => setMealModalOpen(true)}
        >
          {text.openMeal}
        </button>
        {mealModalOpen && (
          <MealMenuModal
            key={mealMode}
            today={mealDate}
            loader={mealPreviewLoader}
            onClose={() => setMealModalOpen(false)}
            onSessionExpired={async () => {}}
          />
        )}
      </>
    );
  }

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
      ? "2029-01-02"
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
