import { createRoot } from "react-dom/client";
import { ui } from "@/lib/ui-text.js";
import { DemoDashboard } from "../dashboard";
import { demoData } from "../report";

const uncaughtErrors: string[] = [];

window.addEventListener("error", (event) => {
  const message =
    event.error instanceof Error ? event.error.message : String(event.message || event.error);
  uncaughtErrors.push(message);
});

window.addEventListener("unhandledrejection", (event) => {
  const message =
    event.reason instanceof Error ? event.reason.message : String(event.reason);
  uncaughtErrors.push(message);
});

const rootElement = document.getElementById("root")!;
const root = createRoot(rootElement, {
  onUncaughtError(error) {
    uncaughtErrors.push(error instanceof Error ? error.message : String(error));
  },
});

root.render(<DemoDashboard {...demoData()} />);

const wait = async (condition: () => boolean) => {
  const start = performance.now();
  while (!condition()) {
    if (uncaughtErrors.length > 0) {
      throw new Error(uncaughtErrors[0]);
    }
    if (performance.now() - start > 4000) {
      throw new Error(`Timed out waiting for: ${condition}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  if (uncaughtErrors.length > 0) {
    throw new Error(uncaughtErrors[0]);
  }
};

function findViewButton(label: string): HTMLButtonElement | undefined {
  return Array.from(document.querySelectorAll<HTMLButtonElement>(".demo-view-switch button"))
    .find((button) => button.textContent?.trim() === label);
}

function activeViewLabel(): string | undefined {
  return document
    .querySelector<HTMLButtonElement>('.demo-view-switch button[aria-pressed="true"]')
    ?.textContent?.trim();
}

(window as unknown as { runLifecycle(): Promise<object> }).runLifecycle = async () => {
  const views = ui.demo.controls.views;

  await wait(() => activeViewLabel() === views.attendance && !!document.querySelector(".demo-preset-row"));

  findViewButton(views.errors)!.click();
  await wait(() => activeViewLabel() === views.errors && !!document.querySelector(".demo-error-workbench"));

  findViewButton(views.notices)!.click();
  await wait(() => activeViewLabel() === views.notices && !!document.querySelector(".demo-stage"));

  findViewButton(views.mini)!.click();
  await wait(() => activeViewLabel() === views.mini && !!document.querySelector(".demo-mini-workbench"));

  findViewButton(views.attendance)!.click();
  await wait(() => activeViewLabel() === views.attendance && !!document.querySelector(".demo-preset-row"));

  root.unmount();

  return {
    attendance: true,
    errors: true,
    notices: true,
    mini: true,
    returnedToAttendance: true,
    uncaughtErrors,
  };
};
