import { useState } from "react";
import { emptyWorkPlans, hasSpecialWeek, changeWeekPlan, changeDefaultPlan, changeWeekLockedDays, changeWeekTime, resolveWeekTimes, resolveStoredPlan, resolveStoredTarget, resolveLeaveDays, resolveZeroOpenDays, resolveUserLockedDays } from "@/domain/rules/work-plan";
import { defaultNotebookDate, pofiNotebookDates } from "@/domain/rules/notebook-calendar";
import type { OfficeRhythmSummary } from "@/domain/rules/office-rhythm";
import { weekStart } from "@/domain/rules/calendar";
import type { Report } from "@/domain/report";
import type { OfficeRhythmState } from "@/data/use-office-rhythm";
import { PlanEditor } from "@/components/plan-editor";
import { PofiMoments } from "@/components/pofi/moments";
import { PofiRhythmView } from "@/components/pofi/rhythm";
import Notebook from "@/components/pofi/notebook.js";
import Modal from "@/components/modal.js";
import { ui } from "@/lib/ui-text.js";
import "@/components/pofi/room.css";

type DemoLocalScenario =
  | "plan-validation"
  | "plan-storage"
  | "plan-holiday-uncovered"
  | "notebook"
  | "moments-empty"
  | "rhythm-states";

type RhythmPreviewMode = "loading" | "insufficient" | "error";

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
        <div className="demo-rhythm-state-switch" role="group" aria-label={ui.demo.notices.scenario}>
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

  const holidayUncovered = scenario === "plan-holiday-uncovered";
  const activeToday = holidayUncovered ? "2028-01-04" : today;
  const week = weekStart(activeToday);
  const plan = resolveStoredPlan(plans, week);
  const notebook = scenario === "notebook";
  const notebookSection = ui.pofiRoom.sections.find(section => section.id === "notes")!;
  const unavailableDate = defaultNotebookDate(today, pofiNotebookDates(today,
    (notes ?? []).map(note => note.date.slice(5))));

  return <>
    <p className="demo-notice-help">{text.localHelp}</p>
    <p className="demo-notice-help">{notebook ? text.notebookHelp
      : holidayUncovered ? text.holidayUncoveredHelp
        : scenario === "plan-storage" ? text.storageHelp : text.validationHelp}</p>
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
        onClose={() => setOpen(false)} onSave={(next, targetSeconds, leaveDays) => {
          if (scenario === "plan-storage") return false;
          setPlans(current => changeWeekPlan(current, week, next, [], targetSeconds, leaveDays));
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
