import { test, expect, spyOn } from "bun:test";
import {
  PdksClient,
  PDKS_ORIGIN,
  PASSAGES_PATH,
  parsePassages,
  readCallback,
  readForm,
} from "./pdks.js";

const name = "Fixture Person";

test("menüsüz yönetici ve ASCII büyük/küçük harf girişleri sabit hesap anahtarı ve kimliği korur", async () => {
  {
    async function login(username, origin = PDKS_ORIGIN) {
      const calls = [];
      const client = new PdksClient({ origin, fetchImpl: async (url) => {
        calls.push(url.pathname);
        if (url.pathname.endsWith("/Giris.aspx"))
          return new Response('<form><input name="tbUserName"><input name="tbPassword"></form>');
        if (url.pathname.endsWith("/PizzyMain.aspx"))
          return new Response('<span id="ctl_RPPersonel_LblKisiAdiSoyadi">Same Name</span>');
        throw new Error("Unexpected request: menu must not be required");
      } });
      await client.login(username, "fixture-password");
      expect(calls).toEqual([
        "/PizzyKurumWeb/Giris.aspx", "/PizzyKurumWeb/Giris.aspx", "/PizzyKurumWeb/PizzyMain.aspx",
      ]);
      expect(JSON.stringify(client)).not.toContain(username.trim());
      expect(JSON.stringify(client)).not.toContain("fixture-password");
      return client.self.accountKey;
    }
    const key = await login("manager-account");
    expect(key).toMatch(/^[a-f0-9]{64}$/);
    expect(await login("  manager-account  ")).toBe(key);
    expect(await login("another-account")).not.toBe(key);
    expect(await login("Manager-account")).toBe(key);
    expect(await login("manager-account", "https://fixture.example")).not.toBe(key);
  }

  {
    const previous = process.env.POFIS_PLAN_DIR;
    process.env.POFIS_PLAN_DIR = "fixture-only";
    async function login(username, origin = PDKS_ORIGIN) {
      let submitted;
      const client = new PdksClient({ origin, fetchImpl: async (url, options) => {
        if (url.pathname.endsWith("/Giris.aspx")) {
          if (options.method === "POST") submitted = new URLSearchParams(options.body).get("tbUserName");
          return new Response('<form><input name="tbUserName"><input name="tbPassword"></form>');
        }
        if (url.pathname.endsWith("/PizzyMain.aspx"))
          return new Response('<span id="ctl_RPPersonel_LblKisiAdiSoyadi">Fixture Person</span>');
        throw new Error("Unexpected fixture request");
      } });
      await client.login(username, "fixture-password");
      expect(submitted).toBe(username);
      expect(JSON.stringify(client)).not.toContain(username.trim());
      expect(JSON.stringify(client)).not.toContain("fixture-password");
      return client.self;
    }
    try {
      const lower = await login("ismail.fixture");
      const upper = await login("ISMAIL.FIXTURE");
      expect(lower.accountKey).toBe("0217f3c9adc70c33c05e6d0f7dcbb50ad8c9939cd7071fb9a7f69ca164e21f72");
      expect(upper.accountKey).toBe(lower.accountKey);
      expect(upper).not.toHaveProperty("pofiKey");
      expect(upper).not.toHaveProperty("planKey");
      expect((await login("  ismail.fixture  ")).accountKey).toBe(lower.accountKey);
      expect((await login("another.fixture")).accountKey).not.toBe(lower.accountKey);
      expect((await login("ismail.fixture", "https://fixture.example")).accountKey).not.toBe(lower.accountKey);
      expect((await login("İSMAİL.fixture")).accountKey).not.toBe(lower.accountKey);
      expect((await login("ısmaıl.fixture")).accountKey).not.toBe(lower.accountKey);
      expect((await login("ŞAHİN.fixture")).accountKey).not.toBe((await login("şahin.fixture")).accountKey);

      delete process.env.POFIS_PLAN_DIR;
      expect((await login("ismail.fixture")).accountKey).toBe(lower.accountKey);
    } finally {
      if (previous === undefined) delete process.env.POFIS_PLAN_DIR;
      else process.env.POFIS_PLAN_DIR = previous;
    }
  }
});

test("bozuk profil reddedilir; extractProfileName hızlı span yolunu ve HTML varlıklarını korur", async () => {
  for (const profile of [
    "",
    "<span id=ctl_RPPersonel_LblKisiAdiSoyadi> </span>",
    "<span id=a_RPPersonel_LblKisiAdiSoyadi>A</span><span id=b_RPPersonel_LblKisiAdiSoyadi>B</span>",
    '<!-- <span id="ctl_RPPersonel_LblKisiAdiSoyadi">Commented</span> -->',
  ]) {
    const client = new PdksClient({ fetchImpl: async url => new Response(
      url.pathname.endsWith("/Giris.aspx") ? '<form><input name="tbUserName"><input name="tbPassword"></form>' : profile,
    ) });
    await expect(client.login("fixture-user", "fixture-password"))
      .rejects.toMatchObject({ code: "SOURCE_CHANGED", status: 502 });
    expect(client.self).toBeNull();
  }

  const client = new PdksClient({
    fetchImpl: async (url) => url.pathname.endsWith("/PizzyMain.aspx")
      ? new Response('<span id="ctl_RPPersonel_LblKisiAdiSoyadi">A &amp; B</span>')
      : new Response(""),
  });
  client.self = { name: "A & B" };
  expect(await client.checkSession()).toBe(200);

  const duplicateClient = new PdksClient({
    fetchImpl: async () => new Response(
      '<span id="a_RPPersonel_LblKisiAdiSoyadi">A &amp; B</span><span id="b_RPPersonel_LblKisiAdiSoyadi">A &amp; B</span>',
    ),
  });
  duplicateClient.self = { name: "A & B" };
  await expect(duplicateClient.checkSession()).rejects.toMatchObject({ code: "SOURCE_CHANGED" });
});

test("bozuk form/yönlendirme, uygulama hatası, iptal, timeout ve bun/node DNS hatası ayrı sınıflandırılır", async () => {
  try {
    readForm('<form action="http://[invalid"></form>', `${PDKS_ORIGIN}/PizzyKurumWeb/Giris.aspx`);
    throw new Error("Expected invalid source address");
  } catch (error) { expect(error).toMatchObject({ code: "SOURCE_CHANGED", status: 502 }); }
  const redirect = new PdksClient({ fetchImpl: async () => new Response("", { status: 302, headers: { location: "http://[invalid" } }) });
  await expect(redirect.request(PASSAGES_PATH)).rejects.toMatchObject({ code: "SOURCE_CHANGED", status: 502 });

  const original = new Error("fixture invariant");
  let calls = 0;
  const appFail = new PdksClient({ fetchImpl: async () => { calls++; return new Response("fixture"); } });
  appFail.onRequest = () => { throw original; };
  await expect(appFail.request("/PizzyKurumWeb/fixture")).rejects.toBe(original);
  expect(calls).toBe(0);

  const controller = new AbortController();
  const cancelled = new DOMException("fixture", "AbortError");
  controller.abort(cancelled);
  const aborted = new PdksClient({ fetchImpl: async () => { throw new Error("must not fetch"); } });
  await expect(aborted.request("/PizzyKurumWeb/fixture", undefined, { signal: controller.signal })).rejects.toBe(cancelled);
  const timedOut = new PdksClient({ fetchImpl: async () => { throw new DOMException("fixture", "TimeoutError"); } });
  await expect(timedOut.request("/PizzyKurumWeb/fixture")).rejects.toMatchObject({
    code: "CONNECTION_FAILED", status: 502, details: { diagnostic: "PDKS yanıtı 30 saniye içinde gelmedi." },
  });

  for (const runtime of ["bun", "node"]) {
    const dnsClient = new PdksClient({ fetchImpl: async () => {
      throw Object.assign(new TypeError("private transport message"), runtime === "bun"
        ? { code: "ENOTFOUND" } : { cause: { code: "ENOTFOUND" } });
    } });
    await expect(dnsClient.request("/PizzyKurumWeb/Giris.aspx")).rejects.toMatchObject({
      code: "CONNECTION_FAILED", status: 502,
      details: { method: "GET", path: "/PizzyKurumWeb/Giris.aspx", causeCode: "ENOTFOUND", diagnostic: "PDKS sunucu adresi çözümlenemedi." },
    });
  }
});

test("son istek zamanı, Retry-After hesabı ve 60 sn rapor kurtarma beklemesi istemci saatine uyar", async () => {
  {
    let now = Date.parse("2026-10-16T12:00:00Z");
    const client = new PdksClient({ clock: () => now, fetchImpl: async () => new Response("fixture") });
    expect(client.lastRequestAt).toBe(now);
    now += 1234;
    let observed;
    client.onRequest = () => { observed = client.lastRequestAt; };
    await client.request("/PizzyKurumWeb/fixture");
    expect(observed).toBe(Date.parse("2026-10-16T12:00:01.234Z"));
    expect(client.lastRequestAt).toBe(observed);
  }

  for (const [retryAfter, delay] of [
    ["Fri, 16 Oct 2026 12:01:15 GMT", 75_000],
    ["Fri, 16 Oct 2026 11:59:59 GMT", 0],
    ["invalid", 0],
    ["2", 2_000],
  ]) {
    const logger = spyOn(console, "error").mockImplementation(() => {});
    try {
      const client = new PdksClient({
        clock: () => Date.parse("2026-10-16T12:00:00Z"),
        fetchImpl: async () => new Response("fixture", { status: 503, headers: { "Retry-After": retryAfter } }),
      });
      await expect(client.request(PASSAGES_PATH)).rejects.toMatchObject({ code: "SOURCE_ERROR", details: { retryAfterMs: delay } });
    } finally { logger.mockRestore(); }
  }

  {
    let now = Date.parse("2026-10-16T12:00:00Z");
    const paths = [];
    let reportRequests = 0;
    const client = new PdksClient({ clock: () => now, fetchImpl: async url => {
      paths.push(url.pathname);
      if (url.pathname.endsWith("/PizzyMain.aspx"))
        return new Response('<span id="ctl_RPPersonel_LblKisiAdiSoyadi">Fixture Person</span>');
      reportRequests++;
      return reportRequests === 2 || reportRequests === 5
        ? new Response("report") : new Response("fixture error", { status: 500 });
    } });
    client.self = { name: "Fixture Person" };
    const logger = spyOn(console, "error").mockImplementation(() => {});
    try {
      expect((await client.openReport(PASSAGES_PATH)).html).toBe("report");
      expect(reportRequests).toBe(2);
      now += 59_999;
      await expect(client.openReport(PASSAGES_PATH)).rejects.toMatchObject({ code: "SOURCE_ERROR", details: { sessionCheck: "active" } });
      expect(reportRequests).toBe(3);
      now++;
      expect((await client.openReport(PASSAGES_PATH)).html).toBe("report");
      expect(reportRequests).toBe(5);
      expect(paths.filter(path => path.endsWith("/PizzyMain.aspx"))).toHaveLength(3);
    } finally { logger.mockRestore(); }
  }
});
const passageUrl = `${PDKS_ORIGIN}${PASSAGES_PATH}`;
const form = (content) =>
  `<form action=""><input name="__VIEWSTATE" value="fixture-viewstate">${content}</form>`;
const gridId = "ctl_ASPxRoundPanel1_CBPItems_gridListe";
const events = [
  { date: "2026-10-16", time: "08:00:00", direction: "in" },
  { date: "2026-10-16", time: "12:00:00", direction: "out" },
  { date: "2026-10-16", time: "13:00:00", direction: "in" },
];
function gridContent(rows, page = 1, pages = 1, total = rows.length, language = "en") {
  const body = rows
    .map((event, i) => {
      const [year, month, day] = event.date.split("-");
      return `<tr id="DXDataRow${i}"><td>${day}.${month}.${year} ${event.time}</td><td>${event.direction === "in" ? "Giriş" : "Çıkış"}</td></tr>`;
    })
    .join("");
  const pager = language === "tr"
    ? `\n Sayfa ${page} / ${pages} (${total} &#246;ğe)<a>1</a><a>2</a>\n`
    : `Page ${page} of ${pages} (${total} items)`;
  return `<table id="${gridId}_DXMainTable"><tr id="DXHeadersRow"><th>Tarih</th><th>İşlem Türü</th></tr>${body}</table><div id="${gridId}_DXPagerBottom">${pager}</div>`;
}
const wrapGrid = (content) =>
  `<table id="${gridId}"><tr><td>${content}</td></tr></table>`;
const dx = (html) => new Response(`/*DX*/({"result":${JSON.stringify(html)}})`);
const passageGrid = wrapGrid(gridContent(events));
const prefix = "ctl00$ContentPlaceHolder1$RpFiltrelemeKurallari$FLSonGecisler";
const passageForm = form(
  `<input name="ctl$deTarihBaslangic"><input name="ctl$deTarihBitis"><input name="${prefix}$cbTumIslemNoktalari"><input name="${prefix}$teBaslangic"><input name="${prefix}$teBitis"><input type="submit" name="${prefix}$btnGoruntule"><div id="ctl00_ContentPlaceHolder1_ASPxRoundPanel1_CBPItems"></div>`,
);

test("tam giriş ve kendi raporu WebForms/DevExpress sözleşmesini uygular; parola yalnız giriş isteğinde", async () => {
  const calls = [];
  const client = new PdksClient({
    fetchImpl: async (url, options) => {
      calls.push({ url: url.href, ...options });
      if (url.pathname.endsWith("/Giris.aspx"))
        return new Response(
          form('<input name="tbUserName"><input name="tbPassword">'),
          { headers: { "Set-Cookie": "source=fixture; Path=/" } },
        );
      if (url.pathname.endsWith("/PizzyMain.aspx"))
        return new Response(
          '<span id="ctl_RPPersonel_LblKisiAdiSoyadi">Fixture Person</span>',
        );
      if (url.pathname.endsWith("/TarihKisiBazliTumGecisler.aspx"))
        return new Response(
          options.method === "POST"
            ? `/*DX*/({"result":${JSON.stringify(passageGrid)}})`
            : passageForm,
        );
      throw new Error("Unexpected fixture request");
    },
  });
  await client.login("fixture-user", "fixture-password");
  expect(client.self.accountKey).toMatch(/^[a-f0-9]{64}$/);
  const report = await client.report("self", "2026-10-12", "2026-10-18");
  expect(report.person).toEqual({ id: "self", name, unit: "", title: "" });
  expect(report.passages).toEqual(events);
  expect(report.passages.map((event) => event.direction)).toEqual([
    "in",
    "out",
    "in",
  ]);
  const login = calls.find(
    (call) => call.method === "POST" && call.url.includes("/Giris.aspx"),
  );
  expect(new URLSearchParams(login.body).get("__CALLBACKPARAM")).toBe(
    "c0:login",
  );
  expect(
    calls.filter((call) => call.body?.includes("fixture-password")),
  ).toHaveLength(1);
  expect(calls.map((call) => [new URL(call.url).pathname, call.method])).toEqual([
    ["/PizzyKurumWeb/Giris.aspx", "GET"],
    ["/PizzyKurumWeb/Giris.aspx", "POST"],
    ["/PizzyKurumWeb/PizzyMain.aspx", "GET"],
    [PASSAGES_PATH, "GET"],
    [PASSAGES_PATH, "POST"],
  ]);
  const reportPost = calls.find(
    (call) =>
      call.method === "POST" && call.url.includes("/TarihKisiBazliTumGecisler.aspx"),
  );
  expect(new URLSearchParams(reportPost.body).get("ctl$deTarihBaslangic")).toBe(
    "12.10.2026",
  );
  expect(reportPost.headers.Cookie).toBe("source=fixture");
  expect(JSON.stringify(report)).not.toContain("fixture-password");
  expect(JSON.stringify(client)).not.toContain("fixture-password");
  expect(JSON.stringify(client)).not.toContain("fixture-user");
  await expect(
    client.report("other-person", "2026-10-12", "2026-10-18"),
  ).rejects.toMatchObject({ code: "INVALID_INPUT" });
});

test("turnike kolonları, yön, takvim tarihi, callback ve sayfalayıcı metaverisi doğrulanır", () => {
  expect(() => parsePassages(form("<table></table>"), passageUrl)).toThrow();
  expect(() => parsePassages(form(passageGrid.replaceAll("İşlem Türü", "Bilinmeyen")), passageUrl)).toThrow();
  expect(() => parsePassages(form(passageGrid.replaceAll("Giriş", "Bilinmeyen")), passageUrl)).toThrow();
  expect(() =>
    parsePassages(
      form(passageGrid.replaceAll("16.10.2026", "30.02.2026")),
      `${PDKS_ORIGIN}${PASSAGES_PATH}`,
    ),
  ).toThrow();
  expect(() => readCallback("globalThis.untrusted = true")).toThrow();

  const grid = gridContent(events).replace(/<div[^]*?<\/div>/, "");
  const script = `<script>var dxo = new ASPxClientGridView('${gridId}'); dxo.pageRowCount = 3; dxo.pageIndex = 0; dxo.pageCount = 1;</script>`;
  const result = parsePassages(form(wrapGrid(grid) + script), passageUrl);
  expect(result.rows).toEqual(events);
  expect(result.page).toEqual({ id: gridId, current: 1, pages: 1, total: null });
});

test("İstanbul ileri saat geçişinde var olmayan kaynak saati reddedilir, geçerli kaynak saati korunur", () => {
  for (const date of ["2015-03-29", "2016-03-27"]) {
    const html = form(wrapGrid(gridContent([{ date, time: "03:30:00", direction: "in" }])));
    let error;
    try {
      parsePassages(html, passageUrl);
    } catch (caught) {
      error = caught;
    }
    expect(error).toMatchObject({ code: "SOURCE_CHANGED", status: 502 });
  }
  for (const time of ["02:30:00", "04:00:00"]) {
    const passage = { date: "2015-03-29", time, direction: "in" };
    const html = form(wrapGrid(gridContent([passage])));
    expect(parsePassages(html, passageUrl).rows).toEqual([passage]);
  }
});

test("yönlendirme kurum dışına çıkamaz ve HTTP 200 giriş sayfası oturum bitişidir", async () => {
  let calls = 0;
  const redirect = new PdksClient({
    fetchImpl: async () => {
      calls++;
      return new Response("", {
        status: 302,
        headers: { location: "https://example.com/leak" },
      });
    },
  });
  await expect(redirect.request(PASSAGES_PATH)).rejects.toMatchObject({
    code: "SOURCE_CHANGED",
  });
  expect(calls).toBe(1);
  const expired = new PdksClient({
    fetchImpl: async () => new Response('<input name="tbPassword">'),
  });
  await expect(expired.request(PASSAGES_PATH)).rejects.toMatchObject({
    code: "SESSION_EXPIRED",
    status: 401,
  });
  const prefixedExpired = new PdksClient({
    fetchImpl: async () => new Response('<input name="ctl$tbPassword">'),
  });
  await expect(prefixedExpired.request(PASSAGES_PATH)).rejects.toMatchObject({
    code: "SESSION_EXPIRED",
    status: 401,
  });
  const frameRedirect = new PdksClient({
    fetchImpl: async () => new Response("<script>location.href='/PizzyKurumWeb/Giris.aspx';</script>"),
  });
  await expect(frameRedirect.request(PASSAGES_PATH)).rejects.toMatchObject({
    code: "SESSION_EXPIRED",
    status: 401,
  });
  const dxCallback = new PdksClient({
    fetchImpl: async () => dx("<div>Sayfa 1 / 1 (0 öğe)</div>"),
  });
  expect((await dxCallback.request(PASSAGES_PATH)).html).toContain("/*DX*/");

  // Büyük script içinde geçen location veya HTML yorumundaki tbPassword oturum bitişi sanılmaz.
  const normalWithLocation = new PdksClient({
    fetchImpl: async () =>
      new Response(
        '<!-- <input name="tbPassword"> --><script>const url = window.location.href; console.log(url);</script><div>OK</div>',
      ),
  });
  expect((await normalWithLocation.request(PASSAGES_PATH)).html).toContain("<div>OK</div>");

  const srcRedirect = new PdksClient({
    fetchImpl: async () =>
      new Response(`<script src="/app.js">location.href='/PizzyKurumWeb/Giris.aspx';</script><div>OK</div>`),
  });
  expect((await srcRedirect.request(PASSAGES_PATH)).html).toContain("<div>OK</div>");

  const topFrameRedirect = new PdksClient({
    fetchImpl: async () =>
      new Response(`<script>  top.location = '/PizzyKurumWeb/Giris.aspx'; </script>`),
  });
  await expect(topFrameRedirect.request(PASSAGES_PATH)).rejects.toMatchObject({
    code: "SESSION_EXPIRED",
    status: 401,
  });

  const turkishCapitalRedirect = new PdksClient({
    fetchImpl: async () =>
      new Response(`<title>TRT Kurum İdare Sistemi</title><script>location.href='/PizzyKurumWeb/Giris.aspx';</script>`),
  });
  await expect(turkishCapitalRedirect.request(PASSAGES_PATH)).rejects.toMatchObject({
    code: "SESSION_EXPIRED",
    status: 401,
  });
});

test("parçalı callback çok sayfalı dönüşte __EVENTVALIDATION, grid durumunu ve sayfalayıcısız metaveriyi günceller", async () => {
  const formWithValidation = form(
    `<input type="hidden" name="__EVENTVALIDATION" value="ev-0"><input name="ctl$deTarihBaslangic"><input name="ctl$deTarihBitis"><input name="${prefix}$cbTumIslemNoktalari"><input name="${prefix}$teBaslangic"><input name="${prefix}$teBitis"><input type="submit" name="${prefix}$btnGoruntule"><div id="ctl00_ContentPlaceHolder1_ASPxRoundPanel1_CBPItems"></div>`,
  );
  const gridName = gridId.replaceAll("_", "$");
  const allRows = [
    ...events,
    { date: "2026-10-16", time: "16:00:00", direction: "out" },
    { date: "2026-10-17", time: "09:00:00", direction: "in" },
    { date: "2026-10-17", time: "13:00:00", direction: "out" },
  ];
  const calls = [];
  const client = new PdksClient({
    fetchImpl: async (_url, options) => {
      if (options.method === "GET") return new Response(formWithValidation);
      const sent = new URLSearchParams(options.body);
      calls.push(sent);
      const param = sent.get("__CALLBACKPARAM");
      if (param === "c0:List") {
        const html = wrapGrid(
          gridContent(allRows.slice(0, 2), 1, 3, 6, "tr") +
            `<input type="hidden" name="${gridName}$DXKVInput" value="kv-1">` +
            `<input type="hidden" name="${gridName}$DXSelInput" value="sel-1">` +
            `<input type="hidden" name="${gridName}$DXFocusedRowInput" value="0">` +
            `<input type="hidden" name="${gridName}$staleField" value="drop-me">`,
        );
        return new Response(`4|ev-1/*DX*/({"result":${JSON.stringify(html)}})`);
      }
      if (param.includes("GOTOPAGE1|1")) {
        const html =
          gridContent(allRows.slice(2, 4), 2, 3, 6, "tr") +
          `<input type="hidden" name="${gridName}$DXKVInput" value="kv-2">` +
          `<input type="hidden" name="${gridName}$DXSelInput" value="sel-2">` +
          `<input type="hidden" name="${gridName}$DXFocusedRowInput" value="2">`;
        return new Response(`4|ev-2/*DX*/({"result":${JSON.stringify(html)}})`);
      }
      const html =
        gridContent(allRows.slice(4, 6), 3, 3, 6, "tr") +
        `<input type="hidden" name="${gridName}$DXKVInput" value="kv-3">`;
      return dx(html);
    },
  });
  client.self = { name, unit: "", title: "", accountKey: "fixture" };
  const report = await client.report("self", "2026-10-12", "2026-10-18");
  expect(report.passages).toEqual(allRows);
  expect(calls).toHaveLength(3);
  expect(calls[0].get("__EVENTVALIDATION")).toBe("ev-0");
  expect(calls[1].get("__EVENTVALIDATION")).toBe("ev-1");
  expect(calls[1].get("__CALLBACKPARAM")).toContain("SR|5;sel-1;KV|4;kv-1;FR|1;0;");
  expect(calls[2].get("__EVENTVALIDATION")).toBe("ev-2");
  expect(calls[2].get("__CALLBACKPARAM")).toContain("SR|5;sel-2;KV|4;kv-2;FR|1;2;");
  expect(calls[2].has(`${gridName}$staleField`)).toBe(false);
  expect(calls[2].get("ctl$deTarihBaslangic")).toBe("12.10.2026");

  // Callback parçası içinde sayfalayıcı yoksa script metaverisi parçadan okunur.
  const noPagerClient = new PdksClient({
    fetchImpl: async (_url, options) => {
      if (options.method === "GET") return new Response(formWithValidation);
      const gridNoPager = gridContent(events).replace(/<div[^]*?<\/div>/, "");
      const meta = `<script>var dxo = new ASPxClientGridView('${gridId}'); dxo.pageRowCount = 3; dxo.pageIndex = 0; dxo.pageCount = 1;</script>`;
      return dx(wrapGrid(gridNoPager) + meta);
    },
  });
  noPagerClient.self = { name, unit: "", title: "", accountKey: "fixture" };
  const singlePage = await noPagerClient.report("self", "2026-10-12", "2026-10-18");
  expect(singlePage.passages).toEqual(events);
});

function paginatedClient(fault, language = "en") {
  const calls = [];
  const all = [
    ...events,
    { date: "2026-10-16", time: "16:00:00", direction: "out" },
  ];
  const client = new PdksClient({
    fetchImpl: async (url, options) => {
      expect(url.pathname).toBe(PASSAGES_PATH);
      const fields = new URLSearchParams(options.body);
      calls.push(fields);
      if (options.method === "GET") return new Response(passageForm);
      if (fields.get("__CALLBACKPARAM") === "c0:List")
        return dx(wrapGrid(gridContent(all.slice(0, 2), 1, 2, 4, language)));
      expect(fields.get("__CALLBACKPARAM")).toContain("8|GOTOPAGE1|1");
      let rows = all.slice(2);
      if (fault === "short") rows = rows.slice(0, 1);
      if (fault === "range")
        rows = rows.map((row) => ({ ...row, date: "2026-10-19" }));
      let html = gridContent(
        rows,
        fault === "page" ? 1 : 2,
        fault === "pages" ? 3 : 2,
        fault === "total" ? 5 : 4,
        language,
      );
      if (fault === "pager") html = html.replace(/<div[^]*?<\/div>/, "");
      if (fault === "label") html = html.replace(/items|&#246;ğe/, "kayıt");
      return dx(html);
    },
  });
  client.self = { name, unit: "", title: "", accountKey: "fixture" };
  return { client, calls, all };
}

test("en ve tr sayfalayıcıyla haftanın tüm kayıtları birleşir ve filtreler korunur; tüm sayfalama kusurları kısmi haftayı reddeder", async () => {
  for (const language of ["en", "tr"]) {
    const { client, calls, all } = paginatedClient(undefined, language);
    const report = await client.report("self", "2026-10-12", "2026-10-18");
    expect(report.passages).toEqual(all);
    expect(calls).toHaveLength(3);
    const fields = calls[1];
    expect(fields.get("ctl$deTarihBaslangic")).toBe("12.10.2026");
    expect(fields.get("ctl$deTarihBitis")).toBe("18.10.2026");
    expect(fields.get(`${prefix}$teBaslangic`)).toBe("00:00");
    expect(fields.get(`${prefix}$teBitis`)).toBe("23:59");
    expect(fields.get(`${prefix}$cbTumIslemNoktalari`)).toBe("C");

    for (const fault of ["page", "pages", "total", "short", "range", "pager", "label"]) {
      const broken = paginatedClient(fault, language);
      await expect(broken.client.report("self", "2026-10-12", "2026-10-18"))
        .rejects.toMatchObject({ code: "SOURCE_CHANGED" });
      expect(broken.client.reportCache).toBeUndefined();
    }
  }
});

function cachedReportClient(clock, name = "Fixture Person", sourceEvents = events) {
  const client = new PdksClient({
    clock,
    fetchImpl: async () => {
      throw new Error("No network in cache test");
    },
  });
  let loads = 0;
  const ranges = [];
  client.personalProfile = async () => ({
    name, unit: "", title: "", accountKey: name,
  });
  client.personalPassages = async (from, to) => {
    loads++;
    ranges.push({ from, to });
    return structuredClone(sourceEvents.filter((row) => row.date >= from && row.date <= to));
  };
  return { client, loads: () => loads, ranges };
}

test("20 sn rapor önbelleği, kapalı gün önbelleği, İstanbul günü/aralık ayrımı ve 16 girişlik LRU ile iptal sayacı uyumludur", async () => {
  {
    let now = Date.parse("2026-10-16T12:00:00Z");
    const { client, loads } = cachedReportClient(() => now);
    const reports = await Promise.all(
      Array.from({ length: 20 }, () =>
        client.report("self", "2026-10-12", "2026-10-18"),
      ),
    );
    expect(loads()).toBe(1);
    expect(reports[0].fetchedAt).toBe("2026-10-16T12:00:00.000Z");
    reports[0].person.name = "modified";
    reports[0].passages.length = 0;
    now += 19_999;
    const cached = await client.report("self", "2026-10-12", "2026-10-18");
    expect(loads()).toBe(1);
    expect(cached.person.name).toBe("Fixture Person");
    expect(cached.passages).toHaveLength(3);
    expect(cached.fetchedAt).toBe("2026-10-16T12:00:00.000Z");
    const uncloned = await client.report("self", "2026-10-12", "2026-10-18", { clone: false });
    expect(uncloned).toBe(await client.report("self", "2026-10-12", "2026-10-18", { clone: false }));
    now++;
    expect((await client.report("self", "2026-10-12", "2026-10-18")).fetchedAt).toBe("2026-10-16T12:00:20.000Z");
    expect(loads()).toBe(2);
  }

  {
    let now = Date.parse("2026-10-18T20:59:55Z"); // 23:59:55 Istanbul
    const sampleEvents = [
      ...events,
      { date: "2026-10-17", time: "09:00:00", direction: "in" },
      { date: "2026-10-18", time: "10:00:00", direction: "in" },
    ];
    const a = cachedReportClient(() => now, "Alice", sampleEvents);
    const b = cachedReportClient(() => now, "Bob", sampleEvents);
    const first = await a.client.report("self", "2026-10-12", "2026-10-18");
    const other = await b.client.report("self", "2026-10-12", "2026-10-18");
    expect(first.person.name).toBe("Alice");
    expect(other.person.name).toBe("Bob");
    expect(a.loads()).toBe(1);
    expect(b.loads()).toBe(1);
    now += 6_000; // 2026-10-19 00:00:01 Istanbul -> closedCutoff = 2026-10-17
    const nextDay = await a.client.report("self", "2026-10-12", "2026-10-18");
    expect(a.loads()).toBe(2);
    expect(a.ranges.at(-1)).toEqual({ from: "2026-10-17", to: "2026-10-18" });
    expect(nextDay.passages).toEqual(sampleEvents);

    // Kapalı gün alt aralığı ek ağ isteği yapmaz; bypassCache yeni istek atar ve 20 sn önbelleğini tazeler.
    const sub = await a.client.report("self", "2026-10-15", "2026-10-17");
    expect(a.loads()).toBe(2);
    expect(sub.passages).toEqual([
      ...events,
      { date: "2026-10-17", time: "09:00:00", direction: "in" },
    ]);
    await a.client.report("self", "2026-10-15", "2026-10-17", { bypassCache: true });
    expect(a.loads()).toBe(3);
    expect(a.ranges.at(-1)).toEqual({ from: "2026-10-15", to: "2026-10-17" });
    // Açıkça yenileme sonrası 10-15..10-17 taze önbellekten dönerken diğer eski kapalı gün (10-12) yeniden çekilir.
    await a.client.report("self", "2026-10-15", "2026-10-17");
    expect(a.loads()).toBe(3);
    await a.client.report("self", "2026-10-12", "2026-10-12");
    expect(a.loads()).toBe(4);
    await expect(a.client.report("other-person", "2026-10-15", "2026-10-17"))
      .rejects.toMatchObject({ code: "INVALID_INPUT" });
  }

  {
    const { client } = cachedReportClient(Date.now);
    let attempts = 0;
    const load = client.personalPassages;
    client.personalPassages = async (...args) => {
      attempts++;
      if (attempts === 1) throw new Error("fixture failure");
      return load(...args);
    };
    await expect(client.report("self", "2026-10-12", "2026-10-18")).rejects.toThrow("fixture failure");
    expect((await client.report("self", "2026-10-12", "2026-10-18")).passages).toHaveLength(3);
    expect(attempts).toBe(2);
  }

  {
    let now = Date.parse("2026-10-16T12:00:00Z");
    let loads = 0;
    const client = new PdksClient({
      clock: () => now,
      fetchImpl: async () => { throw new Error("No network in cache test"); },
    });
    client.personalProfile = async () => ({ name, unit: "", title: "", accountKey: name });
    client.personalPassages = async (from) => {
      loads++;
      return [{ date: from, time: "09:00:00", direction: "in" }];
    };

    for (let i = 0; i < 16; i++) {
      const day = String(i + 1).padStart(2, "0");
      await client.report("self", `2026-09-${day}`, "2026-10-16");
    }
    expect(loads).toBe(16);
    await client.report("self", "2026-09-01", "2026-10-16");
    expect(loads).toBe(16);
    await client.report("self", "2026-09-17", "2026-10-16");
    expect(loads).toBe(17);
    await client.report("self", "2026-09-01", "2026-10-16");
    expect(loads).toBe(17);
    await client.report("self", "2026-09-02", "2026-10-16");
    expect(loads).toBe(18);

    let releasePending;
    const pendingSignalStates = [];
    client.personalProfile = async (signal) => {
      pendingSignalStates.push(signal);
      await new Promise((resolve) => { releasePending = resolve; });
      return { name, unit: "", title: "", accountKey: name };
    };
    const firstController = new AbortController();
    const secondController = new AbortController();
    const first = client.report("self", "2026-10-12", "2026-10-18", { signal: firstController.signal });
    const second = client.report("self", "2026-10-12", "2026-10-18", { signal: secondController.signal });
    await new Promise((resolve) => setTimeout(resolve, 10));
    firstController.abort(new Error("first-cancelled"));
    await expect(first).rejects.toThrow("first-cancelled");
    expect(pendingSignalStates[0].aborted).toBe(false);
    releasePending();
    const resolved = await second;
    expect(resolved.from).toBe("2026-10-12");

    client.personalProfile = async (signal) => {
      pendingSignalStates.push(signal);
      await new Promise((resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      });
      return { name, unit: "", title: "", accountKey: name };
    };
    const loneController = new AbortController();
    const lone = client.report("self", "2026-10-19", "2026-10-25", { signal: loneController.signal });
    await new Promise((resolve) => setTimeout(resolve, 10));
    loneController.abort(new Error("all-cancelled"));
    await expect(lone).rejects.toThrow("all-cancelled");
    expect(pendingSignalStates.at(-1).aborted).toBe(true);
  }
});

test("kapalı gün önbelleği 400 gün sınırında en eski günü tahliye eder; htmlparser2 form/tablo sınırlarını korur", async () => {
  const now = Date.parse("2026-10-16T12:00:00Z"); // closedCutoff = 2026-10-14
  let loads = 0;
  const client = new PdksClient({
    clock: () => now,
    fetchImpl: async () => { throw new Error("No network in closed-day cap test"); },
  });
  client.personalProfile = async () => ({ name, unit: "", title: "", accountKey: name });
  client.personalPassages = async (from) => {
    loads++;
    return [{ date: from, time: "09:00:00", direction: "in" }];
  };

  const baseDay = Date.parse("2025-07-01T12:00:00Z");
  const dayKey = (offset) => new Date(baseDay + offset * 86_400_000).toISOString().slice(0, 10);
  await client.report("self", dayKey(0), dayKey(399)); // 400 gün
  expect(loads).toBe(1);
  // dayKey(0) MRU'ya taşınır; sonraki 5 yeni günde 1..5 tahliye edilir, 0 ve 6..404 korunur.
  await client.report("self", dayKey(0), dayKey(0));
  expect(loads).toBe(1);
  await client.report("self", dayKey(400), dayKey(404));
  expect(loads).toBe(2);
  await client.report("self", dayKey(6), dayKey(404));
  expect(loads).toBe(2);
  await client.report("self", dayKey(0), dayKey(0));
  expect(loads).toBe(2);
  await client.report("self", dayKey(1), dayKey(1));
  expect(loads).toBe(3);

  const parsedForm = readForm(
    `<form action="./submit.aspx">
      <!-- <input name="commentedOut" value="bad"> -->
      <input name="hiddenField" value="A &amp; B">
      <textarea name="note">1 &lt; 2 &amp; 3</textarea>
      <select name="single"><option value="1">Bir<option value="2" selected>İki</select>
      <select name="fallback"><option>İlk Metin</option><option>İkinci</option></select>
      <select name="multi" multiple><option selected>İlk<option value="v2" selected>İkinci</select>
    </form>`,
    `${PDKS_ORIGIN}/PizzyKurumWeb/Giris.aspx`,
  );
  expect(parsedForm.fields.get("hiddenField")).toBe("A & B");
  expect(parsedForm.fields.get("note")).toBe("1 < 2 & 3");
  expect(parsedForm.fields.get("single")).toBe("2");
  expect(parsedForm.fields.get("fallback")).toBe("İlk Metin");
  expect(parsedForm.fields.getAll("multi")).toEqual(["İlk", "v2"]);
  expect(parsedForm.fields.has("commentedOut")).toBe(false);

  // tbody olmadan doğrudan table > tr > td içindeki DevExpress grid'i çözer
  const directGrid = `<table id="${gridId}"><tr><td><table id="${gridId}_DXMainTable"><tr id="DXHeadersRow"><th>Tarih</th><th>İşlem Türü</th></tr><tr id="DXDataRow0"><td>16.10.2026 08:30:00</td><td>Giriş</td></tr></table><div id="${gridId}_DXPagerBottom">Sayfa 1 / 1 (1 &#246;ğe)</div></td></tr></table>`;
  expect(parsePassages(form(directGrid), passageUrl).rows).toEqual([
    { date: "2026-10-16", time: "08:30:00", direction: "in" },
  ]);
});
