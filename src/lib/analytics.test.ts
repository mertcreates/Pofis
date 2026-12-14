import { afterEach, expect, test } from "bun:test";
import { MEASUREMENT_ID, trackPageView, setAnalyticsUserId } from "./analytics";
import { readAnalyticsUserId } from "./analytics-identity";

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
afterEach(() => {
  if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
  else Reflect.deleteProperty(globalThis, "window");
});

test("identity lifecycle attaches before init, dedupes account switches and clears on sign-out or demo", () => {
  {
    const commands = browser();
    const userId = `pofis_ga_v1_${"a".repeat(64)}`;
    setAnalyticsUserId(userId);
    trackPageView("/");
    expect(commands()[1]).toEqual(["set", expect.objectContaining({ user_id: userId })]);
    expect(commands().at(-1)?.[2]).not.toHaveProperty("user_id");
  }
  {
    const commands = browser();
    trackPageView("/");
    const a = `pofis_ga_v1_${"a".repeat(64)}`;
    const b = `pofis_ga_v1_${"b".repeat(64)}`;
    setAnalyticsUserId(a);
    setAnalyticsUserId(a);
    setAnalyticsUserId(null);
    setAnalyticsUserId(b);
    setAnalyticsUserId(null);
    expect(commands().filter(command => command[0] === "set" && "user_id" in (command[1] as object))).toEqual([
      ["set", { user_id: a }], ["set", { user_id: null }],
      ["set", { user_id: b }], ["set", { user_id: null }],
    ]);
    expect(commands().filter(command => command[1] === "page_view")).toHaveLength(1);
    expect(commands().filter(command => command[1] === "account_identified")).toHaveLength(2);
    expect(commands().filter(command => command[0] === "config")).toHaveLength(1);
  }
  {
    const commands = browser();
    trackPageView("/");
    setAnalyticsUserId(`pofis_ga_v1_${"a".repeat(64)}`);
    trackPageView("/demo");
    expect(window.pofisAnalyticsUserId).toBeNull();
    expect(commands()).toContainEqual(["set", { user_id: null }]);
  }
});

test("only the scoped analytics ID can be used as user_id and report reader rejects person identity fallback", () => {
  const issues: string[] = [];
  for (const value of [undefined, null, "", "Mert Ercan", "private@example.com", "self", "a".repeat(64), 123]) {
    browser();
    const read = readAnalyticsUserId({ analyticsUserId: value });
    setAnalyticsUserId(value as string);
    if (read !== null || window.pofisAnalyticsUserId !== null) {
      issues.push(`${String(value)}: read=${String(read)} window=${String(window.pofisAnalyticsUserId)}`);
    }
  }
  expect(issues).toEqual([]);

  const userId = `pofis_ga_v1_${"a".repeat(64)}`;
  expect(readAnalyticsUserId({ analyticsUserId: userId, person: { id: "self", name: "Private Name" } })).toBe(userId);
  expect(readAnalyticsUserId({ person: { id: "self", name: "Private Name" } })).toBeNull();
});

function browser() {
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    location: { href: "http://127.0.0.1:3210/?email=private@example.com#secret" },
    document: { title: "Özel kişi adı", referrer: "https://internal.example/person/123" },
  } });
  return () => window.dataLayer!.map(command => Array.from(command as ArrayLike<unknown>));
}

test("initializes one tag, sends one sanitized pageview per navigation and keeps private metadata outside analytics", () => {
  {
    const commands = browser();
    trackPageView("/");
    trackPageView("/demo");
    trackPageView("/");
    expect(commands().filter(command => command[0] === "config")).toEqual([
      ["config", MEASUREMENT_ID, {
        send_page_view: false, cookie_domain: "none",
        allow_google_signals: false, allow_ad_personalization_signals: false,
      }],
    ]);
    expect(commands().filter(command => command[0] === "event")).toEqual([
      ["event", "page_view", { page_location: "https://pofis.app/app", page_title: "Pofis", page_referrer: "", app_release: expect.any(String) }],
      ["event", "page_view", { page_location: "https://pofis.app/demo", page_title: "Pofis Demo", page_referrer: "", app_release: expect.any(String) }],
      ["event", "page_view", { page_location: "https://pofis.app/app", page_title: "Pofis", page_referrer: "", app_release: expect.any(String) }],
    ]);
    expect(commands()[1]).toEqual(["set", {
      page_location: "https://pofis.app/app", page_title: "Pofis", page_referrer: "", app_release: expect.any(String),
    }]);
  }
  {
    const commands = browser();
    trackPageView("/person/private@example.com");
    expect(commands().at(-1)).toEqual(["event", "page_view", {
      page_location: "https://pofis.app/other", page_title: "Pofis", page_referrer: "", app_release: expect.any(String),
    }]);
    const payload = JSON.stringify(commands());
    const leaked = ["private@example.com", "secret", "Özel kişi adı", "internal.example", "127.0.0.1"].filter(s => payload.includes(s));
    expect(leaked).toEqual([]);
  }
});
