import { expect, test } from "bun:test";
import { AnnualLeaveError, type FetchLike } from "./contract";
import { KkysProvider, parseDevExpressCallback, parseLeaveGridHtml, parseLeaveStatusHtml } from "./kkys";

const LOGIN_HTML = `
<html><body>
  <form id="frmLogin" action="./login.aspx" method="post">
    <input id="chkLdap" name="chkLdap" class="switch-input" type="checkbox" onchange="ldap_OnChange();" />
    <input id="tbxUsername" name="tbxUsername" type="text" />
    <input id="tbxPassword" name="tbxPassword" type="password" />
  </form>
  <script type="text/javascript"> setTimeout(function () { document.getElementById('chkLdap').checked = true;  }, 100); </script>
</body></html>`;

const HOME_HTML = `
<html><body>
  <span id="ctl20_lblHUserName">mert.ercan</span>
  <span id="ctl20_lblHUser">MERT ERCAN</span>
</body></html>`;

function buildLeaveStatusHtml({
  register = "22807",
  name = "MERT",
  surname = "ERCAN",
  earned = "68,00",
  used = "54,00",
  pending = "2,00",
  remaining = "14,00",
  planned = "2,00",
  remainingAfterPlanned = "12,00",
  union = "0,00",
  compEarned = "0,00",
  compUsed = "0,00",
  compStatus = "0 Gün Fazla Çalışma  var ",
}: Record<string, string> = {}) {
  return `<html><body><form>
    <input id="TPnControl_bte_RegisterCode_I" name="TPnControl$bte_RegisterCode" value="${register}" />
    <input id="TPnControl_txt_RegisterName_I" name="TPnControl$txt_RegisterName" value="${name}" />
    <input id="TPnControl_txt_RegisterSurname_I" name="TPnControl$txt_RegisterSurname" value="${surname}" />
    <input id="TPnControl_dte_AstartDate_I" name="TPnControl$dte_AstartDate" value="8.11.2023" />
    <input id="TPnControl_spn_SvrYearCount_I" name="TPnControl$spn_SvrYearCount" value="3,00" />
    <input id="TPnControl_spn_Earned_I" name="TPnControl$spn_Earned" value="${earned}" />
    <input id="TPnControl_spn_Used_I" name="TPnControl$spn_Used" value="${used}" />
    <input id="TPnControl_spn_WayToApproval_I" name="TPnControl$spn_WayToApproval" value="${pending}" />
    <input id="TPnControl_spn_UsedRemaining_I" name="TPnControl$spn_UsedRemaining" value="${remaining}" />
    <input id="TPnControl_spn_UnExpiredDayCount_I" name="TPnControl$spn_UnExpiredDayCount" value="${planned}" />
    <input id="TPnControl_spn_Remaining_I" name="TPnControl$spn_Remaining" value="${remainingAfterPlanned}" />
    <input id="TPnControl_dte_NextEarnDate_I" name="TPnControl$dte_NextEarnDate" value="8.11.2027" />
    <input id="TPnControl_spn_TrtUnionLeaveRemand_I" name="TPnControl$spn_TrtUnionLeaveRemand" value="${union}" />
    <input id="TPnControl_spn_WorkCompeEarnDay_I" name="TPnControl$spn_WorkCompeEarnDay" value="${compEarned}" />
    <input id="TPnControl_spn_WorkCompeUseDay_I" name="TPnControl$spn_WorkCompeUseDay" value="${compUsed}" />
    <input id="TPnControl_txt_WorkCompeStatus_I" name="TPnControl$txt_WorkCompeStatus" value="${compStatus}" />
    <input id="TPnControl_txt_WorkCompeLastUseDate_I" name="TPnControl$txt_WorkCompeLastUseDate" value="" />
  </form></body></html>`;
}

const LIST_SHELL_HTML = `<html><body>
  <form id="frmList" action="./MainList.aspx?CommandName=MyLeaveDemandsCollection.Show&M=1&MenuId=302597" method="post">
    <input type="hidden" name="__VIEWSTATE" value="vs-token" />
    <input type="hidden" name="myListPage$CallbackState" value="init-state" />
  </form>
</body></html>`;

function buildGridHtml(
  rows: Array<[string, string, string, string, string, string, string, string]>,
  summary?: string,
) {
  const body = rows.length
    ? rows
        .map(
          ([id, reg, type, req, start, end, days, status], idx) =>
            `<tr id="myListPage_DXDataRow${idx}">
              <td>${id}</td><td>${reg}</td><td>MERT</td><td>ERCAN</td>
              <td>${type}</td><td>${req}</td><td>${start}</td><td>${end}</td>
              <td>${days}</td><td>${status}</td>
            </tr>`,
        )
        .join("")
    : `<tr id="myListPage_DXEmptyRow"><td>Kayıt Yok</td></tr>`;
  return `<div>
    <table id="myListPage_DXMainTable">
      <tr id="myListPage_DXHeadersRow">
        <td>Id</td><td>Sicil Numarası</td><td>Personel Adı</td><td>Personel Soyadı</td>
        <td>İzin Türü Adı</td><td>Talep Tarihi</td><td>Çıkış Tarihi</td><td>İzin Bitiş Tarihi</td>
        <td>Gün Sayısı</td><td>Onay Durumu</td>
      </tr>
      ${body}
    </table>
    ${summary ? `<div class="dxp-summary">${summary}</div>` : ""}
  </div>`;
}

function escapeDx(str: string): string {
  return str
    .replaceAll("\\", "\\\\")
    .replaceAll("'", "\\'")
    .replaceAll("\n", "\\n")
    .replaceAll("\r", "\\r");
}

function wrapDx(html: string, callbackState = "next-state"): string {
  return `s/*DX*/({'html':'${escapeDx(html)}','stateObject':{'callbackState':'${callbackState}'}})`;
}

test("parseLeaveStatusHtml Sicil bilgisini yalnız sunucu içi döndürür ve özet alanlarını ayrıştırır", () => {
  const parsed = parseLeaveStatusHtml(buildLeaveStatusHtml({ union: "2,00", compEarned: "1,50" }));
  expect(parsed.registerCode).toBe("22807");
  expect(parsed.summary).toEqual({
    entitlementBasisDate: "2023-11-08",
    seniorityYears: 3,
    earnedDays: 68,
    usedDays: 54,
    pendingApprovalDays: 2,
    remainingDays: 14,
    plannedDays: 2,
    remainingAfterPlannedDays: 12,
    nextEarnDate: "2027-11-08",
    unionLeaveRemainingDays: 2,
    compTime: {
      earnedDays: 1.5,
      usedDays: 0,
      status: "0 Gün Fazla Çalışma var",
      lastUseDate: null,
    },
    balanceMissing: false,
    balanceBreakdown: null,
    otherBalances: [],
  });
  expect(JSON.stringify(parsed.summary)).not.toContain("22807");
});

test("parseLeaveStatusHtml boş kimlik alanlarında aa-portal öneren LEAVE_WRONG_SOURCE üretir", () => {
  let emptyError: unknown = null;
  try {
    parseLeaveStatusHtml(buildLeaveStatusHtml({ register: "", name: "", surname: "" }));
  } catch (error) {
    emptyError = error;
  }
  expect(emptyError).toBeInstanceOf(AnnualLeaveError);
  expect(emptyError).toMatchObject({
    code: "LEAVE_WRONG_SOURCE",
    status: 409,
    details: { suggestedSource: "aa-portal", diagnostic: "empty-leave-status-identity" },
  });

  let missingError: unknown = null;
  try {
    parseLeaveStatusHtml(`<form><input id="TPnControl_bte_RegisterCode_I" value="22807" /></form>`);
  } catch (error) {
    missingError = error;
  }
  expect(missingError).toBeInstanceOf(AnnualLeaveError);
  expect(missingError).toMatchObject({
    code: "LEAVE_SOURCE_CHANGED",
    status: 502,
    details: { diagnostic: "missing-leave-status-identity" },
  });
});

test("parseDevExpressCallback ve parseLeaveGridHtml boş, çoklu satırlı ve çapraz sicilli yanıtları denetler", () => {
  const dx = parseDevExpressCallback(
    wrapDx(
      buildGridHtml([["101", "22807", "ÖHT YILLIK İZİN", "1.06.2026", "15.06.2026", "17.06.2026", "3,00", "Onaylandı"]], "Sayfa 1 of 1 ( 1 ) Adet"),
      "state-1",
    ),
  );
  expect(dx.callbackState).toBe("state-1");
  const grid = parseLeaveGridHtml(dx.html, "22807");
  expect(grid.records).toEqual([
    {
      id: "101",
      leaveType: "ÖHT YILLIK İZİN",
      requestedDate: "2026-06-01",
      startDate: "2026-06-15",
      endDate: "2026-06-17",
      days: 3,
      status: "approved",
      statusLabel: "Onaylandı",
      isBulkAdjustment: false,
    },
  ]);

  const empty = parseLeaveGridHtml(buildGridHtml([]), "22807");
  expect(empty.records).toEqual([]);
  expect(empty.page).toEqual({ current: 1, totalPages: 1, totalCount: 0 });

  expect(() =>
    parseLeaveGridHtml(
      buildGridHtml([["102", "99999", "ÖHT YILLIK İZİN", "1.06.2026", "15.06.2026", "15.06.2026", "1,00", "Onaylandı"]]),
      "22807",
    ),
  ).toThrow(/beklenen yapıda değil/i);
});

test("parseDevExpressCallback ve parseLeaveGridHtml canlı KKYS iç içe HTML, kaçış dizileri ve yönlendirmeyi doğrular", () => {
  const headers = [
    "Id",
    "Sicil Numarası",
    "Personel Adı",
    "Personel Soyadı",
    "İzin Türü Adı",
    "Talep Tarihi",
    "Çıkış Tarihi",
    "İzin Bitiş Tarihi",
    "Gün Sayısı",
    "Onay Durumu",
    "Bordro Tipi",
    "Bordro Ayi",
    "Bordro Yili",
    "Puantaj Id",
    "Icon",
    "Yazdır",
    "",
  ]
    .map((label) => `<td><table><tr><td>${label}</td></tr></table></td>`)
    .join("");

  const inlineRowScript =
    "<!-- ASPx.createControl(ASPxClientImage,'myListPage_cell0_15_ctl01','',{'uniqueID':'myListPage$cell0_15$ctl01'},{'Click':function(s,e){CallCSharpCodeForMainList('3',0,'ToList|2278473');}}); //-->";

  const liveInnerHtml = `<div>
    <table id="myListPage_DXMainTable">
      <tr id="myListPage_DXHeadersRow">${headers}</tr>
      <tr id="myListPage_DXDataRow0">
        <td>2278473</td><td>22807</td><td>MERT</td><td>ERCAN</td>
        <td>ÖHT YILLIK İZİN</td><td>23.06.2026</td><td>26.10.2026</td><td>30.10.2026</td>
        <td>4,00</td><td>Onaylandı</td><td></td><td>0</td><td>0</td><td>0</td><td></td>
        <td>${inlineRowScript}</td><td></td>
      </tr>
    </table>
    <div class="dxp-summary">Sayfa 1 of 2 ( 20 ) Adet</div>
    <script type="text/javascript">
<!--
ASPx.createControl(ASPxClientGridView,'myListPage','',{'stateObject':{'focusedRow':'','keys':[],'resizingState':'','callbackState':'BwQHAw-real-state'}});
//-->
</script>
  </div>`;

  const escapeLiveDx = (str: string) =>
    escapeDx(str)
      .replaceAll("<!--", "<\\!--")
      .replaceAll("-->", "-\\->")
      .replaceAll("</script>", "<\\/script>");

  const rawLiveCallback = `0|/*DX*/({'result':{'html':'${escapeLiveDx(liveInnerHtml)}'},'id':0,'cp':{'cpCancel':false,'cpErrorMessage':''}})`;
  const dx = parseDevExpressCallback(rawLiveCallback);
  expect(dx.callbackState).toBe("BwQHAw-real-state");

  const parsed = parseLeaveGridHtml(dx.html, "22807");
  expect(parsed.page).toEqual({ current: 1, totalPages: 2, totalCount: 20 });
  expect(parsed.records).toEqual([
    {
      id: "2278473",
      leaveType: "ÖHT YILLIK İZİN",
      requestedDate: "2026-06-23",
      startDate: "2026-10-26",
      endDate: "2026-10-30",
      days: 4,
      status: "approved",
      statusLabel: "Onaylandı",
      isBulkAdjustment: false,
    },
  ]);

  let thrown: unknown = null;
  try {
    parseDevExpressCallback("0|/*DX*/({'redirect':'/login.aspx?SessionState=End'})");
  } catch (error) {
    thrown = error;
  }
  expect(thrown).toBeInstanceOf(AnnualLeaveError);
  expect(thrown).toMatchObject({ code: "LEAVE_SESSION_EXPIRED", status: 401 });
});

test("KkysProvider login, çok sayfalı izin okuma, 15 dk önbellek, gün değişimi ve hata durumunda önbelleksizliği doğrular", async () => {
  let now = Date.parse("2026-12-15T07:00:00Z"); // 10:00 Istanbul
  let statusCalls = 0;
  let loggedIn = false;
  let sessionExpired = false;
  let failNextStatus = false;
  let capturedLoginBody: unknown = null;
  const callbackParams: string[] = [];

  const fetchImpl: FetchLike = async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname === "/login.aspx" && init?.method !== "POST") {
        return new Response(LOGIN_HTML, {
          status: 200,
          headers: { "set-cookie": "ASP.NET_SessionId=sid-1; Path=/; HttpOnly" },
        });
      }
      if (url.pathname === "/login.aspx/LogIn" && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        capturedLoginBody = body;
        if (body.password !== "secret") {
          return Response.json({ d: JSON.stringify({ LoggedIn: false, Message: "Hatalı" }) });
        }
        loggedIn = true;
        sessionExpired = false;
        return Response.json({
          d: JSON.stringify({ LoggedIn: true, SMSLoggedIn: false, RedirectURL: "home.aspx" }),
        });
      }
      if (!loggedIn || sessionExpired) {
        return new Response("", {
          status: 302,
          headers: { location: "/login.aspx?SessionState=End" },
        });
      }
      if (url.pathname === "/home.aspx") {
        return new Response(HOME_HTML, { status: 200 });
      }
      if (url.pathname === "/XMLCard.aspx") {
        statusCalls++;
        if (failNextStatus) {
          failNextStatus = false;
          return new Response("upstream error", { status: 500 });
        }
        return new Response(buildLeaveStatusHtml(), { status: 200 });
      }
      if (url.pathname === "/MainList.aspx" && init?.method !== "POST") {
        return new Response(LIST_SHELL_HTML, { status: 200 });
      }
      if (url.pathname === "/MainList.aspx" && init?.method === "POST") {
        const params = new URLSearchParams(String(init.body));
        const cb = params.get("__CALLBACKPARAM") ?? "";
        callbackParams.push(cb);
        if (cb === "c0:GB|20;12|CUSTOMCALLBACK0|;") {
          return new Response(
            wrapDx(
              buildGridHtml(
                [["10", "22807", "ÖHT YILLIK İZİN", "1.03.2026", "10.03.2026", "11.03.2026", "2,00", "Onaylandı"]],
                "Sayfa 1 of 2 ( 2 ) Adet",
              ),
              "page1-state",
            ),
            { status: 200 },
          );
        }
        if (cb === "c0:GB|20;12|PAGERONCLICK3|PN1;") {
          expect(params.get("myListPage$CallbackState")).toBe("page1-state");
          return new Response(
            wrapDx(
              buildGridHtml(
                [["20", "22807", "ÖHT YILLIK İZİN", "1.12.2026", "21.12.2026", "22.12.2026", "2,00", "Onay Yolunda"]],
                "Sayfa 2 of 2 ( 2 ) Adet",
              ),
              "page2-state",
            ),
            { status: 200 },
          );
        }
      }
      return new Response("not found", { status: 404 });
  };

  const client = new KkysProvider({
    clock: () => now,
    fetchImpl,
  });

  await expect(client.login("mert.ercan@trt.net.tr", "wrong")).rejects.toMatchObject({
    code: "LEAVE_AUTH_FAILED",
    status: 401,
  });

  await client.login("mert.ercan@trt.net.tr", "secret");
  expect(capturedLoginBody).toEqual({
    username: "mert.ercan",
    password: "secret",
    ldap: true,
    captchacode: null,
  });

  const first = await client.fetchAnnualLeave();
  expect(first.source).toBe("kkys");
  expect(statusCalls).toBe(1);
  expect(callbackParams).toEqual([
    "c0:GB|20;12|CUSTOMCALLBACK0|;",
    "c0:GB|20;12|PAGERONCLICK3|PN1;",
  ]);
  expect(first.records.map((r) => r.id)).toEqual(["20", "10"]);
  expect(JSON.stringify(first)).not.toContain("22807");

  // 5 dakika içinde önbellekten döner
  now += 5 * 60_000;
  await client.fetchAnnualLeave();
  expect(statusCalls).toBe(1);

  // bypassCache yeni istek atar; hata önbelleğe girmez
  failNextStatus = true;
  await expect(client.fetchAnnualLeave({ bypassCache: true })).rejects.toMatchObject({
    code: "LEAVE_UNAVAILABLE",
  });

  // Hata sonrası eski geçerli önbellek korunabilir, ancak 15 dk dolunca tekrar çeker
  now += 15 * 60_000;
  await client.fetchAnnualLeave();
  expect(statusCalls).toBe(3);

  // İstanbul gün değişimi önbelleği geçersiz kılar (23:55 -> 00:05 TR)
  now = Date.parse("2026-12-15T21:05:00Z"); // 2026-12-16 00:05 Istanbul
  await client.fetchAnnualLeave();
  expect(statusCalls).toBe(4);

  // Oturum 302 /login.aspx?SessionState=End ile düştüğünde LEAVE_SESSION_EXPIRED döner
  sessionExpired = true;
  await expect(client.fetchAnnualLeave({ bypassCache: true })).rejects.toMatchObject({
    code: "LEAVE_SESSION_EXPIRED",
    status: 401,
  });
});

test("KkysProvider captcha, MFA veya farklı kullanıcı adı döndüren kaynak değişikliklerini reddeder", async () => {
  for (const mode of ["captcha", "mfa", "mismatch"] as const) {
    const fetchImpl: FetchLike = async (input) => {
      const path = new URL(String(input)).pathname;
      if (path === "/login.aspx") {
        return new Response(
          mode === "captcha"
            ? `${LOGIN_HTML}<input id="txtCaptchaCode" name="txtCaptchaCode" />`
            : LOGIN_HTML,
          { status: 200 },
        );
      }
      if (path === "/login.aspx/LogIn") {
        return Response.json({
          d: JSON.stringify(
            mode === "mfa"
              ? { LoggedIn: false, SMSLoggedIn: true, RedirectURL: "sms.aspx" }
              : { LoggedIn: true, SMSLoggedIn: false, RedirectURL: "home.aspx" },
          ),
        });
      }
      if (path === "/home.aspx") {
        return new Response(
          mode === "mismatch"
            ? `<span id="ctl20_lblHUserName">baska.kullanici</span><span id="ctl20_lblHUser">BAŞKA KİŞİ</span>`
            : HOME_HTML,
          { status: 200 },
        );
      }
      return new Response("", { status: 404 });
    };
    const client = new KkysProvider({ fetchImpl });

    await expect(client.login("mert.ercan", "secret")).rejects.toMatchObject({
      code: "LEAVE_SOURCE_CHANGED",
      status: 502,
    });
  }
});

test("KkysProvider XMLCard ve MainList GET isteklerini paralel başlatır, hatada eşini iptal eder ve clone seçeneğini uygular", async () => {
  let loggedIn = false;
  let releaseStatus!: () => void;
  let releaseList!: () => void;
  let listAborted = false;
  let failStatus = false;
  const started: string[] = [];

  const fetchImpl: FetchLike = async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path === "/login.aspx") return new Response(LOGIN_HTML, { status: 200 });
    if (path === "/login.aspx/LogIn") {
      loggedIn = true;
      return Response.json({ d: JSON.stringify({ LoggedIn: true, SMSLoggedIn: false, RedirectURL: "home.aspx" }) });
    }
    if (!loggedIn) return new Response("", { status: 302, headers: { location: "/login.aspx" } });
    if (path === "/home.aspx") return new Response(HOME_HTML, { status: 200 });
    if (path === "/XMLCard.aspx") {
      started.push("status");
      if (failStatus) return new Response("fail", { status: 500 });
      await new Promise<void>((resolve) => { releaseStatus = resolve; });
      return new Response(buildLeaveStatusHtml(), { status: 200 });
    }
    if (path === "/MainList.aspx" && init?.method !== "POST") {
      started.push("list");
      return await new Promise<Response>((resolve, reject) => {
        releaseList = () => resolve(new Response(LIST_SHELL_HTML, { status: 200 }));
        init?.signal?.addEventListener("abort", () => {
          listAborted = true;
          reject(init.signal?.reason);
        }, { once: true });
      });
    }
    if (path === "/MainList.aspx" && init?.method === "POST") {
      return new Response(
        wrapDx(buildGridHtml([["10", "22807", "ÖHT YILLIK İZİN", "1.03.2026", "10.03.2026", "11.03.2026", "2,00", "Onaylandı"]], "Sayfa 1 of 1 ( 1 ) Adet")),
        { status: 200 },
      );
    }
    return new Response("", { status: 404 });
  };

  const client = new KkysProvider({ fetchImpl });

  await client.login("mert.ercan", "secret");
  const pending = client.fetchAnnualLeave();
  while (started.length < 2) await Bun.sleep(0);
  expect(started).toEqual(["status", "list"]);
  releaseStatus();
  releaseList();
  const cloned = await pending;
  cloned.records.length = 0;

  const intact = await client.fetchAnnualLeave();
  expect(intact.records).toHaveLength(1);
  const directA = await client.fetchAnnualLeave({ clone: false });
  const directB = await client.fetchAnnualLeave({ clone: false });
  expect(directA).toBe(directB);

  failStatus = true;
  await expect(client.fetchAnnualLeave({ bypassCache: true })).rejects.toMatchObject({ code: "LEAVE_UNAVAILABLE" });
  expect(listAborted).toBe(true);
});
