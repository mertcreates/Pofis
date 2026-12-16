"use client";

import { useCallback, useEffect, useMemo, useReducer, useState, type ReactNode } from "react";
import { DashboardView } from "@/components/dashboard/view";
import { formatMiniMealLine, MiniDashboardCard } from "@/components/mini/mini-dashboard";
import { clearPromptedMissingDates } from "@/data/missing-leave-prompt";
import { clearDismissedLeaveIds } from "@/data/annual-leave-dismissed";
import { clearWeekLeaveNotice } from "@/data/week-leave-notice";
import { clearPofiMoments } from "@/data/pofi-moments";
import { clearMealCity, readMealCity, subscribeMealCity } from "@/data/meal-city";
import { clearOfficeRhythmCache } from "@/data/use-office-rhythm";
import { useWorkPlans } from "@/data/use-work-plans";
import { addDays, dateKey, weekday, weekStart } from "@/domain/rules/calendar";
import type { demoData } from "./report";
import { demoDays, previewDemoDay } from "./navigation";
import { createDemoCampaignLoader, resetDemoCampaignState, seedDemoSeenCampaigns } from "./campaigns";
import { createDemoAnnualLeaveLoader } from "./annual-leave";
import { createDemoMealLoader, findDemoMealMenu } from "./meals";
import { createDemoRhythmLoader } from "./rhythm";
import { useDemoClock } from "./use-demo-clock";
import { useDemoNotifications } from "./use-notifications";
import { DemoDayPicker } from "./day-picker";
import { DemoControls, initialErrorPreview, type DemoView, type ErrorPreviewState } from "./controls";
import { DemoNoticeControls, DemoNoticePreview, initialNoticePreview, type NoticePreviewState } from "./notice-preview";
import dynamic from "next/dynamic";
import { ui } from "@/lib/ui-text.js";
import "./error-preview.css";

const DemoErrorPreview = dynamic(() => import("./error-preview").then(module => module.DemoErrorPreview));

const attendancePresets = {
  shortfall: { date: "2026-10-15", minutes: 0, omittedDates: [] as readonly string[] },
  warning: { date: "2026-10-07", minutes: 0, omittedDates: [] as readonly string[] },
  empty: { date: "2026-10-09", minutes: 0, omittedDates: [] as readonly string[] },
  ongoing: { date: "2026-10-15", minutes: 120, omittedDates: [] as readonly string[] },
  catchUp: { date: "2026-09-30", minutes: 30, omittedDates: [] as readonly string[] },
  missingDays: { date: "2026-10-15", minutes: 0, omittedDates: ["2026-10-12", "2026-10-14"] as readonly string[] },
};

const demoMealLoader = createDemoMealLoader();
const demoCampaignLoader = createDemoCampaignLoader();

export function DemoDashboard({
  now: capturedAt,
  firstWeek,
  reports,
}: ReturnType<typeof demoData>) {
  const capturedDate = dateKey(capturedAt);
  const [date, setDate] = useState(capturedDate);
  const [extraMinutes, setExtraMinutes] = useState(0);
  const [omittedDates, setOmittedDates] = useState<readonly string[]>([]);
  const [promptReset, setPromptReset] = useState(0);
  const [historical, setHistorical] = useState(false);
  const [view, setView] = useState<DemoView>("attendance");
  const [miniPinned, setMiniPinned] = useState(false);
  const [miniShowMeal, setMiniShowMeal] = useState(true);
  const [errorPreview, setErrorPreview] = useState<ErrorPreviewState>(initialErrorPreview);
  const [noticePreview, setNoticePreview] = useState<NoticePreviewState>(initialNoticePreview);
  const notifications = useDemoNotifications();

  useEffect(() => {
    seedDemoSeenCampaigns();
  }, []);
  const week = weekStart(date);
  const dates = demoDays(week, capturedAt);
  const selectWeek = useCallback(
    (next: string) => {
      if (!reports.some((report) => report.from === next)) return;
      if (next === weekStart(capturedDate)) setHistorical(false);
      const available = demoDays(next, capturedAt);
      const matchingDay = addDays(next, weekday(date));
      const nextDate = available.includes(matchingDay)
        ? matchingDay
        : available[available.length - 1];
      if (nextDate !== date) setExtraMinutes(0);
      setOmittedDates([]);
      setDate(nextDate);
    },
    [reports, capturedAt, capturedDate, date],
  );
  const [revision, refresh] = useReducer((value: number) => value + 1, 0);
  const workPlans = useWorkPlans(week, "demo");
  const report = useMemo(() => {
    const captured = reports.find((report) => report.from === week);
    if (!captured)
      throw new Error(ui.demoMessages.weekUnavailable);
    if (historical) return { report: captured, now: capturedAt, maxExtraMinutes: 0 };
    const preview = previewDemoDay(captured, date, capturedAt, extraMinutes);
    if (omittedDates.length === 0) return preview;
    return {
      ...preview,
      report: {
        ...preview.report,
        passages: preview.report.passages.filter(event => !omittedDates.includes(event.date)),
      },
    };
  }, [reports, week, date, capturedAt, extraMinutes, omittedDates, revision, historical]);
  const now = useDemoClock(
    report.now,
    !historical && extraMinutes > 0 && (view === "attendance" || view === "mini"),
  );
  const todayDate = dateKey(now);
  const [demoMealCity, setDemoMealCity] = useState(() => readMealCity("demo"));
  useEffect(() => {
    setDemoMealCity(readMealCity("demo"));
    return subscribeMealCity(() => {
      setDemoMealCity(readMealCity("demo"));
    });
  }, []);
  const miniMealLine = useMemo(
    () => (miniShowMeal ? formatMiniMealLine(findDemoMealMenu(todayDate, demoMealCity)) : null),
    [miniShowMeal, todayDate, demoMealCity],
  );
  const demoAnnualLeaveLoader = useMemo(
    () => createDemoAnnualLeaveLoader(capturedDate),
    [capturedDate],
  );
  const demoRhythmLoader = useMemo(
    () => (reports.length ? createDemoRhythmLoader(reports, capturedDate) : undefined),
    [reports, capturedDate],
  );
  function selectDate(next: string) {
    const nextWeek = weekStart(next);
    if (
      !reports.some((report) => report.from === nextWeek) ||
      !demoDays(nextWeek, capturedAt).includes(next)
    )
      return;
    if (next !== date) setExtraMinutes(0);
    setOmittedDates([]);
    setDate(next);
  }

  function resetPreview() {
    setDate(capturedDate);
    setExtraMinutes(0);
    setOmittedDates([]);
    clearPromptedMissingDates("demo");
    clearDismissedLeaveIds("demo");
    clearWeekLeaveNotice("demo");
    clearPofiMoments("demo");
    clearOfficeRhythmCache();
    clearMealCity("demo");
    setDemoMealCity(readMealCity("demo"));
    resetDemoCampaignState();
    notifications.reset();
    setMiniPinned(false);
    setMiniShowMeal(true);
    setPromptReset(value => value + 1);
    setHistorical(false);
    setErrorPreview(initialErrorPreview);
    setNoticePreview(initialNoticePreview);
    setView("attendance");
  }
  const selectedPreset = historical ? "historical" : Object.entries(attendancePresets).find(
    ([, preset]) => preset.date === date && preset.minutes === extraMinutes &&
      preset.omittedDates.length === omittedDates.length &&
      preset.omittedDates.every((item, index) => item === omittedDates[index]),
  )?.[0] ?? "custom";
  const controls = (children: ReactNode) => (
    <DemoControls view={view} onViewChange={setView} onReset={resetPreview}>{children}</DemoControls>
  );

  if (view === "errors") return (
    <DemoErrorPreview state={errorPreview} onChange={setErrorPreview} controls={controls} />
  );

  const scenarioSelector = (
    <div className="demo-preset-row">
      <label className="demo-control-select">
        <span>{ui.demo.controls.scenario}</span>
        <select value={selectedPreset} onChange={event => {
          const past = event.currentTarget.value === "historical";
          setHistorical(past);
          if (past) {
            setDate(addDays(weekStart(capturedDate), -7));
            setExtraMinutes(0);
            setOmittedDates([]);
            return;
          }
          const preset = attendancePresets[event.currentTarget.value as keyof typeof attendancePresets];
          setDate(preset.date);
          setExtraMinutes(preset.minutes);
          setOmittedDates(preset.omittedDates);
          if (preset.omittedDates.length > 0) {
            clearPromptedMissingDates("demo");
            setPromptReset(value => value + 1);
          }
        }}>
          <option value="custom" disabled>{ui.demo.controls.custom}</option>
          <option value="historical">{ui.demo.controls.historical}</option>
          {(Object.keys(attendancePresets) as (keyof typeof attendancePresets)[]).map(key => (
            <option key={key} value={key}>{ui.demo.controls.presets[key]}</option>
          ))}
        </select>
      </label>
      <p className="demo-notice">{ui.demo.notice}</p>
    </div>
  );

  const dateControls = controls(<>
    {scenarioSelector}
    {!historical && <DemoDayPicker
      dates={dates}
      selected={date}
      now={now}
      capturedAt={capturedAt}
      extraMinutes={extraMinutes}
      maxExtraMinutes={report.maxExtraMinutes}
      onExtraMinutesChange={setExtraMinutes}
      onSelect={selectDate}
    />}
  </>);

  return (
    <DashboardView
      now={now}
      week={week}
      onWeekChange={selectWeek}
      data={{
        kind: "demo",
        report: report.report,
        reports,
        mealLoader: demoMealLoader,
        campaignLoader: demoCampaignLoader,
        annualLeaveLoader: demoAnnualLeaveLoader,
        rhythmLoader: demoRhythmLoader,
        refresh,
        firstWeek,
        capturedDate,
        notifications,
      }}
      workPlans={workPlans}
      promptReset={promptReset}
      hideReport={view !== "attendance"}
    >
      {view === "mini" ? <>
        {dateControls}
        <div className="demo-mini-workbench">
          <div className="demo-mini-frame">
            <MiniDashboardCard
              now={now}
              today={todayDate}
              week={week}
              report={report.report}
              connected={true}
              stale={false}
              failure={null}
              plansReady={workPlans.ready}
              plan={workPlans.plan}
              targetSeconds={workPlans.targetSeconds}
              zeroOpenDays={workPlans.zeroOpenDays}
              userLockedDays={workPlans.userLockedDays}
              planError={workPlans.error}
              pinned={miniPinned}
              showMeal={miniShowMeal}
              mealLine={miniMealLine}
              onToggleMeal={() => setMiniShowMeal(current => !current)}
              onTogglePin={() => setMiniPinned(current => !current)}
              onRefresh={refresh}
              onOpenMain={() => setView("attendance")}
            />
          </div>
        </div>
      </> : view === "notices" ? <>
        {controls(<DemoNoticeControls state={noticePreview} onChange={setNoticePreview} />)}
        <div className="demo-stage">
          <DemoNoticePreview state={noticePreview} onChange={setNoticePreview} today={date} notes={report.report.pofiNotes} />
        </div>
      </> : dateControls}
    </DashboardView>
  );
}
