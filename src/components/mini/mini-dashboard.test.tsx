import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { DEFAULT_WORK_PLAN } from "@/domain/rules/work-plan";
import type { Report } from "@/domain/report";
import { MiniDashboardCard } from "./mini-dashboard";

function renderMini({
  passages,
  nowClock = "13:00:00",
  stale = false,
  connected = true,
  refreshing = false,
  onRefresh,
}: {
  passages: Report["passages"];
  nowClock?: string;
  stale?: boolean;
  connected?: boolean | null;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const now = Date.parse(`2026-10-14T${nowClock}+03:00`);
  const report: Report = {
    person: { id: "self", name: "Örnek", title: "", unit: "" },
    from: "2026-10-12",
    to: "2026-10-18",
    fetchedAt: new Date(now).toISOString(),
    passages,
  };
  return load(renderToStaticMarkup(
    <MiniDashboardCard
      now={now}
      today="2026-10-14"
      week="2026-10-12"
      report={report}
      connected={connected}
      stale={stale}
      failure={null}
      refreshing={refreshing}
      plansReady
      plan={DEFAULT_WORK_PLAN}
      targetSeconds={40 * 3600}
      zeroOpenDays={[]}
      userLockedDays={[]}
      planError=""
      pinned={false}
      onTogglePin={() => {}}
      onRefresh={onRefresh}
      onOpenMain={() => {}}
    />,
  ));
}

test("Mini kartta açık kapatma saati ve üst Yenile düğmesi koşullara göre gösterilir", () => {
  const openWithDeficit: Report["passages"] = [
    { date: "2026-10-12", time: "09:00:00", direction: "in" },
    { date: "2026-10-12", time: "16:15:00", direction: "out" },
    { date: "2026-10-13", time: "09:00:00", direction: "in" },
    { date: "2026-10-13", time: "17:00:00", direction: "out" },
    { date: "2026-10-14", time: "09:00:00", direction: "in" },
  ];
  const live = renderMini({ passages: openWithDeficit, onRefresh: () => {} });
  expect(live(".pofi-mini-catchup-label").text()).toContain("45 dk");
  expect(live(".pofi-mini-catchup-goal time").text()).toBe("17:45");
  expect(live('button[aria-label="Raporu yenile"]')).toHaveLength(1);
  expect(live('button[aria-label="Raporu yenile"]').attr("disabled")).toBeUndefined();

  // Eski (stale) durumda veya açık kapanınca bar gizlenir.
  const staleView = renderMini({ passages: openWithDeficit, stale: true, onRefresh: () => {} });
  expect(staleView(".pofi-mini-catchup")).toHaveLength(0);

  const closedCatchUp: Report["passages"] = [
    ...openWithDeficit,
    { date: "2026-10-14", time: "17:45:00", direction: "out" },
  ];
  expect(renderMini({ passages: closedCatchUp, nowClock: "18:00:00" })(".pofi-mini-catchup")).toHaveLength(0);

  // Yenileme veya bağlantı kesintisinde Yenile düğmesi devre dışı kalır.
  expect(renderMini({ passages: openWithDeficit, refreshing: true, onRefresh: () => {} })('button[aria-label="Raporu yenile"]').attr("disabled")).toBeDefined();
  expect(renderMini({ passages: openWithDeficit, connected: false, onRefresh: () => {} })('button[aria-label="Raporu yenile"]').attr("disabled")).toBeDefined();

  // Mini içinde "belirsizlik" ve haftalık eksik uyarısı gösterilmez; eksik giriş/çıkışta somut kısa durum görünür.
  const missingEntry = renderMini({
    passages: [{ date: "2026-10-14", time: "12:00:00", direction: "out" }],
  });
  expect(missingEntry.root().text().toLowerCase()).not.toContain("belirsiz");
  expect(missingEntry(".pofi-mini-week small")).toHaveLength(0);
  expect(missingEntry(".pofi-mini-status").text()).toBe("Giriş kaydı yok");
});
