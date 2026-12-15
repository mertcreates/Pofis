import { expect, test } from "bun:test";
import { startSessionHeartbeat } from "./session-heartbeat.js";

test("heartbeat yalnızca doğrulanmış 401 SESSION_EXPIRED durumunda oturum bitişini bildirir", async () => {
  const documentDescriptor = Object.getOwnPropertyDescriptor(globalThis, "document");
  const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  const scenarios = [
    ["expired", 401, { error: "fixture", code: "SESSION_EXPIRED" }, true],
    ["wrong-status", 500, { error: "fixture", code: "SESSION_EXPIRED" }, false],
    ["credentials", 401, { error: "fixture", code: "AUTH_FAILED" }, false],
    ["malformed", 401, {}, false],
    ["invalid-success", 200, { connected: false }, false],
    ["success", 200, { connected: true }, false],
    ["network", 0, {}, false],
  ];
  const issues = [];
  for (const [scenario, status, body, expired] of scenarios) {
    const document = new EventTarget();
    const window = new EventTarget();
    Object.defineProperty(globalThis, "document", { value: document, configurable: true });
    Object.defineProperty(globalThis, "window", { value: window, configurable: true });
    let stop;
    let calls = 0;
    const failures = [];
    try {
      stop = startSessionHeartbeat(error => failures.push(error), async () => {
        calls++;
        if (scenario === "network") throw new TypeError("fixture offline");
        return Response.json(body, { status });
      });
      await new Promise(resolve => setTimeout(resolve, 0));
      if (failures.length !== (expired ? 1 : 0)) issues.push(`${scenario}: ilk failures=${failures.length}`);
      window.dispatchEvent(new Event("pageshow"));
      await new Promise(resolve => setTimeout(resolve, 0));
      if (calls !== (expired ? 1 : 2)) issues.push(`${scenario}: çağrı=${calls}`);
    } finally {
      stop?.();
      if (documentDescriptor) Object.defineProperty(globalThis, "document", documentDescriptor); else delete globalThis.document;
      if (windowDescriptor) Object.defineProperty(globalThis, "window", windowDescriptor); else delete globalThis.window;
    }
  }
  expect(issues).toEqual([]);
});

test("visibilitychange gizlenmede ve kısa aralıkta heartbeat göndermez; 15 sn sonra visible olunca gönderir", async () => {
  const documentDescriptor = Object.getOwnPropertyDescriptor(globalThis, "document");
  const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  const documentTarget = new EventTarget();
  let visibility = "hidden";
  Object.defineProperty(documentTarget, "visibilityState", {
    get: () => visibility,
    configurable: true,
  });
  Object.defineProperty(globalThis, "document", { value: documentTarget, configurable: true });
  Object.defineProperty(globalThis, "window", { value: new EventTarget(), configurable: true });

  let now = 1_000_000;
  let calls = 0;
  let stop;
  try {
    stop = startSessionHeartbeat(
      () => {},
      async () => {
        calls++;
        return Response.json({ connected: true }, { status: 200 });
      },
      () => now,
    );
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(calls).toBe(1);

    // Sekme gizlenirken gönderilmez.
    visibility = "hidden";
    now += 30_000;
    documentTarget.dispatchEvent(new Event("visibilitychange"));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(calls).toBe(1);

    // İlk gönderimden 15 sn dolmadan visible olunca da gönderilmez (sayacı 1_000_000'a sabitleyelim).
    now = 1_010_000;
    visibility = "visible";
    documentTarget.dispatchEvent(new Event("visibilitychange"));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(calls).toBe(1);

    // 15 sn geçtikten sonra visible olunca tek istek gider.
    now = 1_015_000;
    documentTarget.dispatchEvent(new Event("visibilitychange"));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(calls).toBe(2);
  } finally {
    stop?.();
    if (documentDescriptor) Object.defineProperty(globalThis, "document", documentDescriptor); else delete globalThis.document;
    if (windowDescriptor) Object.defineProperty(globalThis, "window", windowDescriptor); else delete globalThis.window;
  }
});
