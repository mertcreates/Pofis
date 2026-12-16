import { expect, test } from "bun:test";
import { AnnualLeaveError, type FetchLike } from "./contract";
import {
  AaPortalProvider,
  parseAaLeavesApiPage,
  parseAaLeavesPageHtml,
  parsePrimaryBalanceCardHtml,
} from "./aa-portal";

function wrapFlightHtml(chunks: string[], bodyHtml = ""): string {
  const scripts = chunks
    .map((chunk) => `<script>self.__next_f.push(${JSON.stringify([1, chunk])})</script>`)
    .join("");
  return `<!doctype html><html><body>${bodyHtml}${scripts}</body></html>`;
}

function renderBalanceCardDom({
  remaining = "10,5",
  totalText = "/ 18 gün",
  used = "5",
  pending = "2,5",
  missing = false,
}: {
  remaining?: string;
  totalText?: string;
  used?: string;
  pending?: string;
  missing?: boolean;
} = {}): string {
  if (missing) {
    return `<div data-tour="leave-balance"><span>—</span><span>İzin bakiyesi tanımlanmamış</span></div>`;
  }
  return `<div data-tour="leave-balance">
    <span><strong>${remaining}</strong><span>${totalText}</span></span>
    <span>Kalan izin</span>
    <p>${used} gün kullanıldı · ${pending} gün bekliyor</p>
  </div>`;
}

function redirect(location: string, status = 307): Response {
  return new Response("", { status, headers: { location } });
}

test("parsePrimaryBalanceCardHtml Türkçe ondalık, negatif bakiye ve tanımlanmamış kart durumlarını ayrıştırır", () => {
  expect(parsePrimaryBalanceCardHtml(renderBalanceCardDom())).toEqual({
    missing: false,
    remaining: 10.5,
    totalEntitlement: 18,
    used: 5,
    pendingDays: 2.5,
  });

  expect(
    parsePrimaryBalanceCardHtml(
      renderBalanceCardDom({ remaining: "-2", totalText: "/ 14 gün", used: "15", pending: "1" }),
    ),
  ).toEqual({
    missing: false,
    remaining: -2,
    totalEntitlement: 14,
    used: 15,
    pendingDays: 1,
  });

  expect(
    parsePrimaryBalanceCardHtml(renderBalanceCardDom({ remaining: "6", totalText: "gün", used: "4", pending: "0" })),
  ).toEqual({
    missing: false,
    remaining: 6,
    totalEntitlement: null,
    used: 4,
    pendingDays: 0,
  });

  expect(parsePrimaryBalanceCardHtml(renderBalanceCardDom({ missing: true }))).toEqual({ missing: true });
});

test("parseAaLeavesPageHtml Flight $ref, T<hex> önek atlama, DOM çapraz doğrulama, eksik yıllık bakiye ve DOM yedeğini çalıştırır", () => {
  const inlinePayload = {
    balances: [
      {
        entitlement: 15,
        carryOver: 3,
        adjustment: 0,
        used: 5,
        reserved: 2.5,
        leaveTypeId: { code: "ANNUAL", name: "Yıllık İzin" },
      },
      {
        entitlement: 5,
        carryOver: 0,
        adjustment: 0,
        used: 1,
        reserved: 0,
        leaveTypeId: { code: "EXCUSE", name: "Mazeret İzni" },
      },
      {
        entitlement: 0,
        carryOver: 0,
        adjustment: 0,
        used: 0,
        reserved: 0,
        leaveTypeId: { code: "MARRIAGE", name: "Evlilik İzni" },
      },
    ],
    types: [{ code: "ANNUAL", name: "Yıllık İzin" }],
  };

  const inlineSummary = parseAaLeavesPageHtml(
    wrapFlightHtml([`5:${JSON.stringify(inlinePayload)}\n`], renderBalanceCardDom()),
  );
  expect(inlineSummary).toEqual({
    entitlementBasisDate: null,
    seniorityYears: null,
    earnedDays: 15,
    usedDays: 5,
    pendingApprovalDays: 2.5,
    remainingDays: 10.5,
    plannedDays: null,
    remainingAfterPlannedDays: 10.5,
    nextEarnDate: null,
    unionLeaveRemainingDays: 0,
    compTime: { earnedDays: 0, usedDays: 0, status: "", lastUseDate: null },
    balanceMissing: false,
    balanceBreakdown: { entitlement: 15, carryOver: 3, adjustment: 0 },
    otherBalances: [
      { code: "EXCUSE", name: "Mazeret İzni", totalDays: 5, usedDays: 1, pendingDays: 0, remainingDays: 4 },
    ],
  });

  // `T<hex>,` ikili/metin bloğu satır sonu ve iki nokta içerse de Flight ayrıştırıcısı gerçek JSON satırlarına ilerler.
  const binaryBody = "ğüşı:\n2:fake\n";
  const binaryLen = Buffer.byteLength(binaryBody, "utf8").toString(16);
  const indirectChunks = [
    `a:T${binaryLen},${binaryBody}`,
    `b:{"code":"ANNUAL","name":"Yıllık İzin"}\n`,
    `c:[{"entitlement":14,"carryOver":0,"adjustment":-1,"used":15,"reserved":0,"leaveTypeId":"$b"}]\n`,
    `d:{"balances":"$c","types":["$b"]}\n`,
  ];
  const negativeSummary = parseAaLeavesPageHtml(
    wrapFlightHtml(
      indirectChunks,
      renderBalanceCardDom({ remaining: "-2", totalText: "/ 14 gün", used: "15", pending: "0" }),
    ),
  );
  expect(negativeSummary.remainingDays).toBe(-2);
  expect(negativeSummary.balanceBreakdown).toEqual({ entitlement: 14, carryOver: 0, adjustment: -1 });

  let mismatchError: unknown = null;
  try {
    parseAaLeavesPageHtml(
      wrapFlightHtml([`5:${JSON.stringify(inlinePayload)}\n`], renderBalanceCardDom({ remaining: "8" })),
    );
  } catch (error) {
    mismatchError = error;
  }
  expect(mismatchError).toBeInstanceOf(AnnualLeaveError);
  expect(mismatchError).toMatchObject({
    code: "LEAVE_SOURCE_CHANGED",
    details: { diagnostic: "aa-balance-mismatch" },
  });

  const missingAnnualSummary = parseAaLeavesPageHtml(
    wrapFlightHtml(
      [
        `5:${JSON.stringify({
          balances: [
            { entitlement: 5, carryOver: 0, adjustment: 0, used: 2, reserved: 0, leaveTypeId: { code: "EXCUSE", name: "Mazeret İzni" } },
          ],
          types: [],
        })}\n`,
      ],
      renderBalanceCardDom({ missing: true }),
    ),
  );
  expect(missingAnnualSummary.balanceMissing).toBe(true);
  expect(missingAnnualSummary.balanceBreakdown).toBeNull();
  expect(missingAnnualSummary.otherBalances).toEqual([
    { code: "EXCUSE", name: "Mazeret İzni", totalDays: 5, usedDays: 2, pendingDays: 0, remainingDays: 3 },
  ]);

  const domFallback = parseAaLeavesPageHtml(
    renderBalanceCardDom({ remaining: "11,5", totalText: "/ 14 gün", used: "2", pending: "0,5" }),
  );
  expect(domFallback.balanceMissing).toBe(false);
  expect(domFallback.balanceBreakdown).toBeNull();
  expect(domFallback.remainingDays).toBe(11.5);
  expect(domFallback.earnedDays).toBe(14);
});

test("parseAaLeavesApiPage tüm AA izin durumlarını, yarım günü, leaveTypeCode ve e-posta uyuşmazlığını denetler", () => {
  const parsed = parseAaLeavesApiPage(
    {
      items: [
        {
          _id: "lv-1",
          userId: { email: "Mert.Ercan@trt.net.tr" },
          leaveTypeId: { code: "ANNUAL", name: "Yıllık İzin" },
          startDate: "2026-10-19",
          endDate: "2026-10-19",
          days: 0.5,
          status: "CANCEL_PENDING",
          createdAt: "2026-10-15T21:30:00.000Z", // 2026-10-16 00:30 Istanbul
        },
        {
          _id: "lv-2",
          userId: { email: "mert.ercan@trt.net.tr" },
          leaveTypeId: { code: "EXCUSE", name: "Mazeret İzni" },
          startDate: "2026-08-03",
          endDate: "2026-08-03",
          days: 1,
          status: "APPROVED",
          createdAt: "2026-08-01T08:00:00.000Z",
        },
        {
          _id: "lv-3",
          userId: { email: "mert.ercan@trt.net.tr" },
          leaveTypeId: { code: "ANNUAL", name: "Yıllık İzin" },
          startDate: "2026-06-01",
          endDate: "2026-06-01",
          days: 1,
          status: "REJECTED",
        },
        {
          _id: "lv-4",
          userId: { email: "mert.ercan@trt.net.tr" },
          leaveTypeId: { code: "ANNUAL", name: "Yıllık İzin" },
          startDate: "2026-05-01",
          endDate: "2026-05-01",
          days: 1,
          status: "CANCELLED",
        },
      ],
      pageInfo: { hasMore: true, nextCursor: "cur-2" },
    },
    "mert.ercan@trt.net.tr",
  );

  expect(parsed.hasMore).toBe(true);
  expect(parsed.nextCursor).toBe("cur-2");
  expect(parsed.records.map((r) => [r.id, r.leaveTypeCode, r.days, r.status, r.requestedDate])).toEqual([
    ["lv-1", "ANNUAL", 0.5, "cancel-pending", "2026-10-16"],
    ["lv-2", "EXCUSE", 1, "approved", "2026-08-01"],
    ["lv-3", "ANNUAL", 1, "rejected", null],
    ["lv-4", "ANNUAL", 1, "cancelled", null],
  ]);

  let crossError: unknown = null;
  try {
    parseAaLeavesApiPage(
      {
        items: [
          {
            _id: "lv-x",
            userId: { email: "baska.personel@trt.net.tr" },
            leaveTypeId: { code: "ANNUAL", name: "Yıllık İzin" },
            startDate: "2026-05-01",
            endDate: "2026-05-01",
            days: 1,
            status: "PENDING",
          },
        ],
        pageInfo: { hasMore: false, nextCursor: null },
      },
      "mert.ercan@trt.net.tr",
    );
  } catch (error) {
    crossError = error;
  }
  expect(crossError).toBeInstanceOf(AnnualLeaveError);
  expect(crossError).toMatchObject({
    code: "LEAVE_SOURCE_CHANGED",
    details: { diagnostic: "cross-account-mismatch" },
  });
});

test("AaPortalProvider NextAuth giriş, imleç sayfalama ve boş liste için /profile doğrulamasını uygular", async () => {
  const fetchedUrls: string[] = [];
  let cookieHeader = "__Secure-next-auth.session-token.0=part-1; Path=/; HttpOnly; Secure";
  let emptyMode = false;
  let profileEmail = "mert.ercan@trt.net.tr";
  let duplicateCursor = false;

  const fetchImpl: FetchLike = async (input, init) => {
    const url = new URL(String(input));
    fetchedUrls.push(`${init?.method ?? "GET"} ${url.pathname}${url.search}`);

    if (url.pathname === "/api/auth/csrf") {
      return Response.json({ csrfToken: "csrf-abc" });
    }
    if (url.pathname === "/api/auth/callback/credentials" && init?.method === "POST") {
      const form = new URLSearchParams(String(init.body));
      expect(form.get("email")).toBe("mert.ercan@trt.net.tr");
      expect(form.get("csrfToken")).toBe("csrf-abc");
      if (form.get("password") === "bad") {
        return Response.json({ url: "https://yenimedya.trt.net.tr/login?error=CredentialsSignin" });
      }
      if (form.get("password") === "maint") {
        return Response.json({ code: "MAINTENANCE" }, { status: 503 });
      }
      return new Response(JSON.stringify({ url: "https://yenimedya.trt.net.tr/leaves" }), {
        status: 200,
        headers: { "set-cookie": cookieHeader },
      });
    }
    if (url.pathname === "/leaves") {
      return new Response(
        wrapFlightHtml(
          [
            `5:${JSON.stringify({
              balances: [
                { entitlement: 18, carryOver: 0, adjustment: 0, used: 7.5, reserved: 0, leaveTypeId: { code: "ANNUAL", name: "Yıllık İzin" } },
              ],
              types: [],
            })}\n`,
          ],
          renderBalanceCardDom({ remaining: "10,5", totalText: "/ 18 gün", used: "7,5", pending: "0" }),
        ),
        { status: 200 },
      );
    }
    if (url.pathname === "/api/leaves") {
      if (emptyMode) {
        return Response.json({ items: [], pageInfo: { hasMore: false, nextCursor: null } });
      }
      const cursor = url.searchParams.get("cursor");
      if (!cursor) {
        return Response.json({
          items: [
            {
              _id: "p1",
              userId: { email: "mert.ercan@trt.net.tr" },
              leaveTypeId: { code: "ANNUAL", name: "Yıllık İzin" },
              startDate: "2026-04-01",
              endDate: "2026-04-02",
              days: 2,
              status: "APPROVED",
            },
          ],
          pageInfo: { hasMore: true, nextCursor: "cursor-2" },
        });
      }
      if (cursor === "cursor-2") {
        return Response.json({
          items: [
            {
              _id: "p2",
              userId: { email: "mert.ercan@trt.net.tr" },
              leaveTypeId: { code: "ANNUAL", name: "Yıllık İzin" },
              startDate: "2026-11-10",
              endDate: "2026-11-10",
              days: 1,
              status: "PENDING",
            },
          ],
          pageInfo: { hasMore: duplicateCursor, nextCursor: duplicateCursor ? "cursor-2" : null },
        });
      }
    }
    if (url.pathname === "/profile") {
      return new Response(`<input name="email" value="${profileEmail}" />`, { status: 200 });
    }
    return new Response("not found", { status: 404 });
  };

  const provider = new AaPortalProvider({
    fetchImpl,
    clock: () => Date.parse("2026-12-16T08:00:00Z"),
  });

  await expect(provider.login("mert.ercan", "bad")).rejects.toMatchObject({
    code: "LEAVE_AUTH_FAILED",
    status: 401,
  });
  await expect(provider.login("mert.ercan", "maint")).rejects.toMatchObject({
    code: "LEAVE_MAINTENANCE",
    status: 503,
  });

  await provider.login("mert.ercan@trt.net.tr", "secret");
  const data = await provider.fetchAnnualLeave();
  expect(data.source).toBe("aa-portal");
  expect(data.records.map((r) => r.id)).toEqual(["p2", "p1"]);
  expect(fetchedUrls).toContain("GET /api/leaves?pageSize=100&cursor=cursor-2");

  duplicateCursor = true;
  await expect(provider.fetchAnnualLeave({ bypassCache: true })).rejects.toMatchObject({
    code: "LEAVE_SOURCE_CHANGED",
    details: { diagnostic: "duplicate-cursor" },
  });
  duplicateCursor = false;

  // Boş kayıt listesinde /profile üzerinden kullanıcı e-posta sahipliği doğrulanır
  emptyMode = true;
  const emptyData = await provider.fetchAnnualLeave({ bypassCache: true });
  expect(emptyData.records).toEqual([]);
  expect(fetchedUrls).toContain("GET /profile");

  profileEmail = "baska.kisi@trt.net.tr";
  await expect(provider.fetchAnnualLeave({ bypassCache: true })).rejects.toMatchObject({
    code: "LEAVE_SOURCE_CHANGED",
    details: { diagnostic: "profile-identity-mismatch" },
  });
});

test("AaPortalProvider /izin-bilgilendirme, /profile, /login ve /bakim yönlendirmelerini doğru kodlara çevirir", async () => {
  const cases: Array<{
    leavesResponse: () => Response;
    apiResponse?: () => Response;
    expected: Record<string, unknown>;
  }> = [
    {
      leavesResponse: () => redirect("/izin-bilgilendirme"),
      apiResponse: () => new Response("Forbidden", { status: 403 }),
      expected: { code: "LEAVE_WRONG_SOURCE", status: 409, details: { suggestedSource: "kkys", diagnostic: "redirect-izin-bilgilendirme" } },
    },
    {
      leavesResponse: () => redirect("/profile"),
      expected: { code: "LEAVE_UNASSIGNED_ORGANIZATION", status: 403 },
    },
    {
      leavesResponse: () => redirect("/login"),
      expected: { code: "LEAVE_SESSION_EXPIRED", status: 401 },
    },
    {
      leavesResponse: () => redirect("/bakim"),
      expected: { code: "LEAVE_MAINTENANCE", status: 503 },
    },
  ];

  for (const testCase of cases) {
    const fetchImpl: FetchLike = async (input) => {
      const path = new URL(String(input)).pathname;
      if (path === "/api/auth/csrf") return Response.json({ csrfToken: "t" });
      if (path === "/api/auth/callback/credentials") {
        return new Response("{}", {
          status: 200,
          headers: { "set-cookie": "__Secure-next-auth.session-token=tok; Path=/; HttpOnly; Secure" },
        });
      }
      if (path === "/leaves") return testCase.leavesResponse();
      if (path === "/api/leaves") {
        return testCase.apiResponse?.() ?? Response.json({ items: [], pageInfo: { hasMore: false, nextCursor: null } });
      }
      return new Response("", { status: 404 });
    };

    const provider = new AaPortalProvider({ fetchImpl });
    await provider.login("mert.ercan", "secret");
    await expect(provider.fetchAnnualLeave()).rejects.toMatchObject(testCase.expected);
  }
});
