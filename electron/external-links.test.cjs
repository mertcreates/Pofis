const { test, expect } = require("bun:test");
const { createWindowOpenHandler } = require("./external-links.cjs");

function fixture(openExternal) {
  const opened = [], errors = [];
  const handler = createWindowOpenHandler({
    openExternal: openExternal || (async url => { opened.push(url); }),
    onError: error => errors.push(error),
  });
  return { handler, opened, errors };
}

test("gerçek footer ve izinli herkese açık HTTPS adresleri tarayıcıya aktarılır; Electron penceresi açılmaz", async () => {
  const { product } = await import("../src/lib/ui-text.js");
  const credit = fixture();
  expect(credit.handler({ url: product.creditUrl })).toEqual({ action: "deny" });
  expect(credit.opened).toEqual(["https://mertercan.com/"]);

  const issues = [];
  for (const url of [
    "https://mertercan.com/about?from=pofis#contact",
    "https://kurumsal.trt.net.tr/bize-ozel/isbir-yatak-dan-bize-ozel-indirim",
    "https://www.isbiryatak.com/",
    "https://hidoctor.health/",
  ]) {
    const f = fixture();
    const action = f.handler({ url });
    if (action.action !== "deny" || f.opened.length !== 1 || f.opened[0] !== url) {
      issues.push(`${url}: action=${JSON.stringify(action)} opened=${JSON.stringify(f.opened)}`);
    }
  }
  expect(issues).toEqual([]);
});

test("güvenli olmayan veya yerel hedefler işletim sistemine aktarılmaz", () => {
  const blocked = [
    "https://mertercan.com@evil.example",
    "https://user:pass@mertercan.com",
    "https://mertercan.com:444",
    "http://mertercan.com",
    "http://127.0.0.1:3210/demo",
    "https://localhost/bize-ozel",
    "https://app.localhost/",
    "https://printer.local/",
    "https://example.invalid/",
    "https://service.internal/",
    "https://qa.test/",
    "https://site.example/",
    "https://home.lan/",
    "https://.mertercan.com/",
    "https://mertercan.com./",
    "https://sub..mertercan.com/",
    "https://127.0.0.1/",
    "https://192.168.1.1/",
    "https://10.0.0.1/",
    "https://[::1]/",
    "https://intranet/",
    "file:///C:/Windows/notepad.exe",
    "javascript:alert(1)",
    "mailto:hello@example.com",
    "ms-settings:display",
    "about:blank",
    "invalid",
  ];
  const issues = [];
  for (const url of blocked) {
    const f = fixture();
    const action = f.handler({ url });
    if (action.action !== "deny" || f.opened.length > 0 || f.errors.length > 0) {
      issues.push(`${url}: action=${JSON.stringify(action)} opened=${JSON.stringify(f.opened)} errors=${f.errors.length}`);
    }
  }
  expect(issues).toEqual([]);
});

test("tarayıcı açılışı başarısız olursa hata bildirilir", async () => {
  const error = new Error("No browser available");
  const f = fixture(async () => { throw error; });
  expect(f.handler({ url: "https://mertercan.com" })).toEqual({ action: "deny" });
  await Promise.resolve();
  expect(f.errors).toEqual([error]);
});
