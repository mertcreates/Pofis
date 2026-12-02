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

test("gerçek footer adresi tarayıcıya aktarılır; Electron penceresi açılmaz", async () => {
  const { product } = await import("../src/lib/ui-text.js");
  const f = fixture();
  expect(f.handler({ url: product.creditUrl })).toEqual({ action: "deny" });
  expect(f.opened).toEqual(["https://mertercan.com/"]);
});

test.each([
  "https://mertercan.com/about?from=pofis#contact",
  "https://kurumsal.trt.net.tr/bize-ozel/isbir-yatak-dan-bize-ozel-indirim",
  "https://www.isbiryatak.com/",
  "https://hidoctor.health/",
])("izinli herkese açık HTTPS adresi açılır: %s", url => {
  const f = fixture();
  expect(f.handler({ url })).toEqual({ action: "deny" });
  expect(f.opened).toEqual([url]);
});

test.each([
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
])("güvenli olmayan veya yerel hedefler işletim sistemine aktarılmaz: %s", url => {
  const f = fixture();
  expect(f.handler({ url })).toEqual({ action: "deny" });
  expect(f.opened).toEqual([]);
  expect(f.errors).toEqual([]);
});

test("tarayıcı açılışı başarısız olursa hata bildirilir", async () => {
  const error = new Error("No browser available");
  const f = fixture(async () => { throw error; });
  expect(f.handler({ url: "https://mertercan.com" })).toEqual({ action: "deny" });
  await Promise.resolve();
  expect(f.errors).toEqual([error]);
});
