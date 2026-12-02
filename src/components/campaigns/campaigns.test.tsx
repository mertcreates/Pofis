import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import AppHeader from "@/components/shell/app-header.js";
import AppShell from "@/components/shell/app-shell.js";
import { demoCampaigns } from "@/demo/campaigns";
import { CampaignDetailModal } from "./campaign-detail-modal";
import { CampaignsPage, CampaignsView } from "./campaigns-page";

test("AppShell başlangıçta Bize Özel menü düğmesini gösterir ancak görünümü tıklanana kadar yüklemez", () => {
  let demoCalls = 0;
  const html = load(renderToStaticMarkup(
    <AppShell
      connected
      appearance={{ theme: "light", ready: true, error: "", save: () => true }}
      showMeals
      campaigns={{
        onSessionExpired: async () => {},
        loader: async () => {
          demoCalls++;
          return { fetchedAt: "2026-12-01T10:00:00.000Z", campaigns: demoCampaigns };
        },
      }}
    >
      <div>Mesai içeriği</div>
    </AppShell>,
  ));

  const navTexts = html(".sidebar-nav button").map((_, el) => html(el).text().trim()).get();
  expect(navTexts).toContain("Yemek menüsü");
  expect(navTexts).toContain("Bize Özel");
  expect(html(".campaigns-page")).toHaveLength(0);
  expect(demoCalls).toBe(0);
});

test("CampaignsPage ilk renderda yükleme iskeletini gösterir", () => {
  const html = load(renderToStaticMarkup(
    <CampaignsPage visible onSessionExpired={async () => {}} />,
  ));

  expect(html(".campaigns-page").attr("hidden")).toBeUndefined();
  expect(html("#campaigns-title").text()).toBe("Bize Özel");
  expect(html(".campaign-skeleton-card")).toHaveLength(6);
});

test("CampaignDetailModal çoklu kod, PDF eki, telefon ve yalnızca ek dosya senaryolarını doğru sunar", () => {
  const isbir = demoCampaigns.find((item) => item.brand === "İşbir Yatak")!;
  const isbirHtml = load(renderToStaticMarkup(
    <CampaignDetailModal campaign={isbir} onClose={() => {}} />,
  ));

  expect(isbirHtml(".app-modal-header h2").text()).toBe("İşbir Yatak");
  expect(isbirHtml(".campaign-code-value").map((_, el) => isbirHtml(el).text()).get())
    .toEqual(["TRT015", "TRT10"]);
  expect(isbirHtml(".campaign-file-name").text()).toBe("İşbir Yatak Mağaza Listesi.pdf");
  expect(isbirHtml(".campaign-file-size").text()).toBe("78 KB");
  expect(isbirHtml(".campaign-modal-actions a.primary").attr("href")).toBe("https://www.isbiryatak.com/");
  expect(isbirHtml(".campaign-facts dd").map((_, el) => isbirHtml(el).text()).get()).toEqual([
    "TRT çalışanları ve 1. derece yakınları",
    "Kurum kimliği · İndirim kodu",
    "Online ve mağazalar",
  ]);

  const uskudar = demoCampaigns.find((item) => item.brand === "Üsküdar Üniversitesi Diş Hastanesi")!;
  const uskudarHtml = load(renderToStaticMarkup(
    <CampaignDetailModal campaign={uskudar} onClose={() => {}} />,
  ));

  expect(uskudarHtml(".campaign-offer-box--muted")).toHaveLength(1);
  expect(uskudarHtml(".campaign-offer-box--muted .campaign-portal-link")).toHaveLength(0);
  expect(uskudarHtml("a.campaign-file-row").attr("href")).toBe(uskudar.portalUrl);
  expect(uskudarHtml(".campaign-phone-btn")).toHaveLength(1);
  expect(uskudarHtml(".campaign-address").text()).toBe("Yamanevler, Site Yolu Caddesi No: 10 Ümraniye/İstanbul");
  expect(uskudarHtml(".campaign-modal-actions a.primary").attr("href")).toBe(uskudar.portalUrl);

  const favModalHtml = load(renderToStaticMarkup(
    <CampaignDetailModal campaign={isbir} isFavorite onToggleFavorite={() => {}} onClose={() => {}} />,
  ));
  const favBtn = favModalHtml(".campaign-modal-fav-btn");
  expect(favBtn).toHaveLength(1);
  expect(favBtn.attr("aria-pressed")).toBe("true");
  expect(favBtn.text().trim()).toBe("Favorilerden çıkar");

  const unfavModalHtml = load(renderToStaticMarkup(
    <CampaignDetailModal campaign={isbir} isFavorite={false} onToggleFavorite={() => {}} onClose={() => {}} />,
  ));
  expect(unfavModalHtml(".campaign-modal-fav-btn").attr("aria-pressed")).toBe("false");
  expect(unfavModalHtml(".campaign-modal-fav-btn").text().trim()).toBe("Favorilere ekle");
});

test("CampaignsView yenileme, hızlı filtreler, sıralama, `/` ipucu ve geçerli kart yapısını sunar", () => {
  const favId = demoCampaigns[0]!.id;
  const loadedHtml = load(renderToStaticMarkup(
    <CampaignsView
      visible
      state={{ kind: "loaded", data: { fetchedAt: "2026-12-01T10:00:00.000Z", campaigns: demoCampaigns } }}
      refreshing={false}
      refreshError={false}
      favoriteIds={[favId]}
      onToggleFavorite={() => {}}
      onRetry={() => {}}
      onRefresh={() => {}}
    />,
  ));

  expect(loadedHtml(".campaigns-refresh-btn").text().trim()).toBe("Yenile");
  expect(loadedHtml(".campaigns-search-kbd").text().trim()).toBe("/");
  expect(loadedHtml(".campaigns-sort-select option").map((_, el) => loadedHtml(el).val()).get())
    .toEqual(["default", "ending-soon"]);
  expect(loadedHtml(".campaigns-toggle-btn").map((_, el) => loadedHtml(el).text().trim()).get())
    .toEqual(["Kodlu", "Favoriler (1)"]);
  expect(loadedHtml("article.campaign-card")).toHaveLength(demoCampaigns.length);
  expect(loadedHtml("article.campaign-card button button")).toHaveLength(0);
  expect(loadedHtml(`article.campaign-card .campaign-fav-btn[data-favorited="true"]`)).toHaveLength(1);
  expect(loadedHtml(".campaign-new-badge")).toHaveLength(0);

  const withNewHtml = load(renderToStaticMarkup(
    <CampaignsView
      visible
      state={{ kind: "loaded", data: { fetchedAt: "2026-12-01T10:00:00.000Z", campaigns: demoCampaigns } }}
      refreshing={false}
      refreshError={false}
      favoriteIds={[]}
      newIds={[demoCampaigns[0]!.id, demoCampaigns[1]!.id]}
      onToggleFavorite={() => {}}
      onRetry={() => {}}
      onRefresh={() => {}}
    />,
  ));
  expect(withNewHtml(".campaign-new-badge")).toHaveLength(2);
  expect(withNewHtml(".campaign-new-badge").first().text()).toBe("Yeni");

  const headerWithBadge = load(renderToStaticMarkup(
    <AppHeader
      connected
      busy={false}
      appearance={{ theme: "light", ready: true, error: "", save: () => true }}
      onSection={() => {}}
      onDisconnect={() => {}}
      onCheckUpdate={() => {}}
      onOpenUpdate={() => {}}
      onOpenNotifications={() => {}}
      showCampaigns
      campaignsOpen={false}
      campaignsNewCount={2}
      onOpenCampaigns={() => {}}
    />,
  ));
  expect(headerWithBadge(".sidebar-nav-badge").text()).toBe("2");
  expect(headerWithBadge(".sidebar-nav-badge").attr("aria-label")).toBe("2 yeni avantaj");

  const headerWhileOpen = load(renderToStaticMarkup(
    <AppHeader
      connected
      busy={false}
      appearance={{ theme: "light", ready: true, error: "", save: () => true }}
      onSection={() => {}}
      onDisconnect={() => {}}
      onCheckUpdate={() => {}}
      onOpenUpdate={() => {}}
      onOpenNotifications={() => {}}
      showCampaigns
      campaignsOpen
      campaignsNewCount={2}
      onOpenCampaigns={() => {}}
    />,
  ));
  expect(headerWhileOpen(".sidebar-nav-badge")).toHaveLength(0);

  const refreshingWithErrorHtml = load(renderToStaticMarkup(
    <CampaignsView
      visible
      state={{ kind: "loaded", data: { fetchedAt: "2026-12-01T10:00:00.000Z", campaigns: demoCampaigns } }}
      refreshing
      refreshError
      favoriteIds={[]}
      onToggleFavorite={() => {}}
      onRetry={() => {}}
      onRefresh={() => {}}
    />,
  ));

  expect(refreshingWithErrorHtml(".campaigns-refresh-btn").attr("disabled")).toBeDefined();
  expect(refreshingWithErrorHtml(".campaigns-refresh-btn").text().trim()).toBe("Yenileniyor…");
  expect(refreshingWithErrorHtml(".campaigns-refresh-notice").text()).toContain("Avantajlar güncellenemedi.");
  expect(refreshingWithErrorHtml("article.campaign-card")).toHaveLength(demoCampaigns.length);
});
