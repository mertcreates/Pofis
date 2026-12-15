import { useMemo } from "react";
import RequestError from "@/components/request-error.js";
import { toRequestFailure } from "@/lib/pdks-failure";
import { ui } from "@/lib/ui-text.js";
import { InlineNotice } from "@/components/inline-notice";
import type { Report } from "@/domain/report";
import dynamic from "next/dynamic";

const DemoLocalPreview = dynamic(() => import("./local-preview").then(module => module.DemoLocalPreview));

export type NoticeGroupId = keyof typeof ui.demo.notices.groups;
export type NoticeScenario = keyof typeof ui.demo.notices.scenarios;

export const DEMO_NOTICE_GROUPS: readonly {
  id: NoticeGroupId;
  scenarios: readonly NoticeScenario[];
}[] = [
  { id: "alerts", scenarios: ["request-notice", "stale", "storage-warning"] },
  { id: "plans", scenarios: ["plan-holidays", "plan-holiday-uncovered", "plan-storage", "week-leave-banner"] },
  { id: "features", scenarios: ["moments-empty", "rhythm-states", "campaigns-states", "annual-leave-states", "notebook"] },
  { id: "modals", scenarios: ["desktop-update", "meal-states"] },
];

export type NoticePreviewState = {
  scenario: NoticeScenario;
  attempt: number;
};

export const initialNoticePreview: NoticePreviewState = {
  scenario: "request-notice", attempt: 0,
};

export function DemoNoticeControls({ state, onChange }: {
  state: NoticePreviewState;
  onChange: (state: NoticePreviewState) => void;
}) {
  const text = ui.demo.notices;
  const activeGroup = DEMO_NOTICE_GROUPS.find(group =>
    group.scenarios.includes(state.scenario),
  ) ?? DEMO_NOTICE_GROUPS[0];

  return <>
    <div className="demo-notice-controls">
      <div className="demo-group-tabs" role="group" aria-label={text.scenario}>
        {DEMO_NOTICE_GROUPS.map(group => (
          <button
            key={group.id}
            type="button"
            aria-pressed={group.id === activeGroup.id}
            onClick={() => onChange({ scenario: group.scenarios[0], attempt: 0 })}
          >
            {text.groups[group.id]}
          </button>
        ))}
      </div>
      <div className="demo-scenario-chips" role="group" aria-label={text.groups[activeGroup.id]}>
        {activeGroup.scenarios.map(scenario => (
          <button
            key={scenario}
            type="button"
            aria-pressed={state.scenario === scenario}
            onClick={() => onChange({ scenario, attempt: 0 })}
          >
            {text.scenarios[scenario]}
          </button>
        ))}
      </div>
    </div>
    <p className="demo-notice-help">{text.notice}</p>
  </>;
}

export function DemoNoticePreview({ state, onChange, today, notes }: {
  state: NoticePreviewState;
  onChange: (state: NoticePreviewState) => void;
  today: string;
  notes: Report["pofiNotes"];
}) {
  const text = ui.demo.notices;
  const error = useMemo(() => {
    if (state.scenario !== "request-notice") return null;
    return toRequestFailure({
      code: "CONNECTION_FAILED", status: 502,
      details: {
        apiPath: "/api/report",
        apiMethod: "GET",
        type: "PdksError", causeCode: "ETIMEDOUT",
        diagnostic: ui.demoMessages.sourceTimeout,
        occurredAt: new Date(Date.UTC(2026, 9, 17, 8, 34, 40) + state.attempt * 1000).toISOString(),
      },
    }, "report");
  }, [state.scenario, state.attempt]);

  switch (state.scenario) {
    case "stale":
      return <div className="demo-notice-preview"><InlineNotice>{ui.staleReport}</InlineNotice></div>;
    case "storage-warning":
      return <div className="demo-notice-preview"><InlineNotice tone="warning">{ui.storageWriteError}</InlineNotice></div>;
    case "plan-holidays":
    case "plan-holiday-uncovered":
    case "plan-storage":
    case "week-leave-banner":
    case "moments-empty":
    case "rhythm-states":
    case "campaigns-states":
    case "annual-leave-states":
    case "notebook":
    case "desktop-update":
    case "meal-states":
      return <div className="demo-notice-preview"><DemoLocalPreview key={state.scenario}
        scenario={state.scenario} today={today} notes={notes} /></div>;
  }

  return <div className="demo-notice-preview">
    {error && <RequestError error={error} variant="notice"
      onRetry={() => onChange({ ...state, attempt: state.attempt + 1 })} />}
    {state.attempt > 0 && <p className="demo-notice-help" role="status">{text.attempts(state.attempt)}</p>}
  </div>;
}
