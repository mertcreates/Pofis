import { expect, test } from "bun:test";
import type { AnnualLeaveSourceId } from "@/domain/rules/annual-leave";
import { AaPortalProvider } from "./aa-portal";
import type { AnnualLeaveProvider, FetchLike } from "./contract";
import { KkysProvider } from "./kkys";

type ContractHarness = {
  source: AnnualLeaveSourceId;
  createProvider: () => AnnualLeaveProvider;
  getNow: () => number;
  setNow: (ms: number) => void;
  getFetchCount: () => number;
  setHoldFirstFetch: (held: boolean) => void;
  releaseFirstFetch: () => void;
  wasUpstreamAborted: () => boolean;
  setSessionExpired: (expired: boolean) => void;
};

function makeKkysContractHarness(): ContractHarness {
  let now = Date.parse("2026-12-15T07:00:00Z"); // 10:00 Istanbul
  let fetchCount = 0;
  let holdFirstFetch = false;
  let releaseGate: (() => void) | null = null;
  let upstreamAborted = false;
  let sessionExpired = false;

  const loginHtml = `<form id="frmLogin" action="./login.aspx" method="post"><input id="chkLdap" type="checkbox" /><input id="tbxUsername" name="tbxUsername" /><input id="tbxPassword" name="tbxPassword" /></form><script>document.getElementById('chkLdap').checked = true;</script>`;
  const homeHtml = `<span id="ctl20_lblHUserName">mert.ercan</span><span id="ctl20_lblHUser">MERT ERCAN</span>`;
  const statusHtml = `<form>
    <input id="TPnControl_bte_RegisterCode_I" value="22807" />
    <input id="TPnControl_txt_RegisterName_I" value="MERT" />
    <input id="TPnControl_txt_RegisterSurname_I" value="ERCAN" />
    <input id="TPnControl_dte_AstartDate_I" value="8.11.2023" />
    <input id="TPnControl_spn_SvrYearCount_I" value="3,00" />
    <input id="TPnControl_spn_Earned_I" value="20,00" />
    <input id="TPnControl_spn_Used_I" value="5,00" />
    <input id="TPnControl_spn_WayToApproval_I" value="0,00" />
    <input id="TPnControl_spn_UsedRemaining_I" value="15,00" />
    <input id="TPnControl_spn_UnExpiredDayCount_I" value="0,00" />
    <input id="TPnControl_spn_Remaining_I" value="15,00" />
    <input id="TPnControl_dte_NextEarnDate_I" value="8.11.2027" />
  </form>`;
  const listShell = `<form id="frmList" action="./MainList.aspx" method="post"><input type="hidden" name="__VIEWSTATE" value="vs" /></form>`;
  const gridHtml = `<div><table id="myListPage_DXMainTable">
    <tr id="myListPage_DXHeadersRow"><td>Id</td><td>Sicil Numarası</td><td>İzin Türü Adı</td><td>Çıkış Tarihi</td><td>İzin Bitiş Tarihi</td><td>Gün Sayısı</td><td>Onay Durumu</td></tr>
    <tr id="myListPage_DXDataRow0"><td>1</td><td>22807</td><td>ÖHT YILLIK İZİN</td><td>15.06.2026</td><td>16.06.2026</td><td>2,00</td><td>Onaylandı</td></tr>
  </table><div class="dxp-summary">Sayfa 1 of 1 ( 1 ) Adet</div></div>`;

  const fetchImpl: FetchLike = async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path === "/login.aspx") return new Response(loginHtml, { status: 200 });
    if (path === "/login.aspx/LogIn") {
      sessionExpired = false;
      return Response.json({ d: JSON.stringify({ LoggedIn: true, SMSLoggedIn: false, RedirectURL: "home.aspx" }) });
    }
    if (path === "/home.aspx") return new Response(homeHtml, { status: 200 });
    if (sessionExpired) {
      return new Response("", { status: 302, headers: { location: "/login.aspx?SessionState=End" } });
    }
    if (path === "/XMLCard.aspx") {
      fetchCount++;
      if (holdFirstFetch) {
        holdFirstFetch = false;
        await new Promise<void>((resolve, reject) => {
          releaseGate = () => {
            releaseGate = null;
            resolve();
          };
          init?.signal?.addEventListener(
            "abort",
            () => {
              upstreamAborted = true;
              reject(init.signal?.reason);
            },
            { once: true },
          );
        });
      }
      return new Response(statusHtml, { status: 200 });
    }
    if (path === "/MainList.aspx" && init?.method !== "POST") return new Response(listShell, { status: 200 });
    if (path === "/MainList.aspx" && init?.method === "POST") {
      const escaped = gridHtml.replaceAll("'", "\\'").replaceAll("\n", "\\n");
      return new Response(`0|/*DX*/({'html':'${escaped}'})`, { status: 200 });
    }
    return new Response("not found", { status: 404 });
  };

  return {
    source: "kkys",
    createProvider: () => new KkysProvider({ fetchImpl, clock: () => now }),
    getNow: () => now,
    setNow: (ms) => {
      now = ms;
    },
    getFetchCount: () => fetchCount,
    setHoldFirstFetch: (held) => {
      holdFirstFetch = held;
      upstreamAborted = false;
    },
    releaseFirstFetch: () => releaseGate?.(),
    wasUpstreamAborted: () => upstreamAborted,
    setSessionExpired: (expired) => {
      sessionExpired = expired;
    },
  };
}

function makeAaContractHarness(): ContractHarness {
  let now = Date.parse("2026-12-15T07:00:00Z"); // 10:00 Istanbul
  let fetchCount = 0;
  let holdFirstFetch = false;
  let releaseGate: (() => void) | null = null;
  let upstreamAborted = false;
  let sessionExpired = false;

  const leavesHtml = `<div data-tour="leave-balance"><span><strong>15</strong><span>/ 20 gün</span></span><p>5 gün kullanıldı · 0 gün bekliyor</p></div>`;
  const leavesJson = {
    items: [
      {
        _id: "aa-1",
        userId: { email: "mert.ercan@trt.net.tr" },
        leaveTypeId: { code: "ANNUAL", name: "Yıllık İzin" },
        startDate: "2026-06-15",
        endDate: "2026-06-16",
        days: 2,
        status: "APPROVED",
      },
    ],
    pageInfo: { hasMore: false, nextCursor: null },
  };

  const fetchImpl: FetchLike = async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path === "/api/auth/csrf") return Response.json({ csrfToken: "csrf" });
    if (path === "/api/auth/callback/credentials") {
      sessionExpired = false;
      return new Response("{}", {
        status: 200,
        headers: { "set-cookie": "__Secure-next-auth.session-token=tok; Path=/; HttpOnly; Secure" },
      });
    }
    if (sessionExpired) {
      return new Response("", { status: 307, headers: { location: "/login" } });
    }
    if (path === "/leaves") {
      fetchCount++;
      if (holdFirstFetch) {
        holdFirstFetch = false;
        await new Promise<void>((resolve, reject) => {
          releaseGate = () => {
            releaseGate = null;
            resolve();
          };
          init?.signal?.addEventListener(
            "abort",
            () => {
              upstreamAborted = true;
              reject(init.signal?.reason);
            },
            { once: true },
          );
        });
      }
      return new Response(leavesHtml, { status: 200 });
    }
    if (path === "/api/leaves") return Response.json(leavesJson);
    return new Response("not found", { status: 404 });
  };

  return {
    source: "aa-portal",
    createProvider: () => new AaPortalProvider({ fetchImpl, clock: () => now }),
    getNow: () => now,
    setNow: (ms) => {
      now = ms;
    },
    getFetchCount: () => fetchCount,
    setHoldFirstFetch: (held) => {
      holdFirstFetch = held;
      upstreamAborted = false;
    },
    releaseFirstFetch: () => releaseGate?.(),
    wasUpstreamAborted: () => upstreamAborted,
    setSessionExpired: (expired) => {
      sessionExpired = expired;
    },
  };
}

for (const source of ["kkys", "aa-portal"] as const) {
  test(`AnnualLeaveProvider ortak önbellek, gün devri, tek uçuş iptal izolasyonu ve oturum düşüş sözleşmesi (${source})`, async () => {
    const h = source === "kkys" ? makeKkysContractHarness() : makeAaContractHarness();
    const provider = h.createProvider();
    // Sağlayıcı sınıfının doğrudan sözleşme testinde kullanıldığına dair net güvence
    expect(source === "kkys" ? provider instanceof KkysProvider : provider instanceof AaPortalProvider).toBe(true);
    await provider.login("mert.ercan", "secret");

    // 1. Eşzamanlı 2 abone tek upstream isteğini paylaşır; birini iptal etmek ikincisini bozmaz.
    h.setHoldFirstFetch(true);
    const abortA = new AbortController();
    const abortB = new AbortController();
    const reqA = provider.fetchAnnualLeave({ signal: abortA.signal });
    const reqB = provider.fetchAnnualLeave({ signal: abortB.signal });
    while (h.getFetchCount() < 1) await Bun.sleep(0);

    abortA.abort(new DOMException("aborted-A", "AbortError"));
    await expect(reqA).rejects.toMatchObject({ name: "AbortError" });
    expect(h.wasUpstreamAborted()).toBe(false);

    h.releaseFirstFetch();
    const dataB = await reqB;
    expect(dataB.source).toBe(h.source);
    expect(dataB.records).toHaveLength(1);
    expect(h.getFetchCount()).toBe(1);

    // 2. clone:true mutasyondan korur, clone:false aynı nesneyi paylaşır; 15 dk içinde önbellek kullanılır.
    dataB.records.length = 0;
    const direct1 = await provider.fetchAnnualLeave({ clone: false });
    const direct2 = await provider.fetchAnnualLeave({ clone: false });
    expect(direct1.records).toHaveLength(1);
    expect(direct1).toBe(direct2);
    expect(h.getFetchCount()).toBe(1);

    // 3. 15 dk dolunca ve İstanbul gün devrinde önbellek yenilenir.
    h.setNow(h.getNow() + 15 * 60_000);
    await provider.fetchAnnualLeave();
    expect(h.getFetchCount()).toBe(2);

    h.setNow(Date.parse("2026-12-15T21:05:00Z")); // 2026-12-16 00:05 Istanbul (<15m geçse bile gün değişti)
    await provider.fetchAnnualLeave();
    expect(h.getFetchCount()).toBe(3);

    // 4. Tek abonenin iptali upstream isteğini iptal eder ve önbelleği değiştirmez.
    h.setHoldFirstFetch(true);
    const soleAbort = new AbortController();
    const soloReq = provider.fetchAnnualLeave({ bypassCache: true, signal: soleAbort.signal });
    while (h.getFetchCount() < 4) await Bun.sleep(0);
    soleAbort.abort(new DOMException("solo-cancel", "AbortError"));
    await expect(soloReq).rejects.toMatchObject({ name: "AbortError" });
    expect(h.wasUpstreamAborted()).toBe(true);

    // 5. bypassCache hata/session-expired aldığında önbellek temizlenir.
    h.setSessionExpired(true);
    await expect(provider.fetchAnnualLeave({ bypassCache: true })).rejects.toMatchObject({
      code: "LEAVE_SESSION_EXPIRED",
      status: 401,
    });
    h.setSessionExpired(false);
    await provider.fetchAnnualLeave();
    expect(h.getFetchCount()).toBe(5);
  });
}
