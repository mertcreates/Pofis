import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { isOutsideDialogRect, shouldForwardDialogClose } from "@/components/modal.js";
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

test("CampaignDetailModal çoklu kod, dürüst portal eki, tel/kopyalama, güvenli link ve gezinmeyi doğru sunar", () => {
  const divarese = demoCampaigns.find((item) => item.brand === "Divarese")!;
  const divareseHtml = load(renderToStaticMarkup(
    <CampaignDetailModal
      campaign={divarese}
      onPrev={() => {}}
      onNext={() => {}}
      positionLabel="1 / 12"
      onClose={() => {}}
    />,
  ));
  expect(divareseHtml(".campaign-inline-link").map((_, el) => divareseHtml(el).attr("href")).get()).toEqual([
    "https://divarese.com.tr/",
    "https://my.network.com.tr/",
  ]);
  expect(divareseHtml("dialog.app-modal").attr("closedby")).toBe("any");
  expect(divareseHtml(".campaign-portal-link").text()).toContain("Kurumsal portal");
  expect(divareseHtml(".campaign-modal-nav")).toHaveLength(1);
  expect(divareseHtml(".campaign-modal-pos").text()).toBe("1 / 12");

  const isbir = demoCampaigns.find((item) => item.brand === "İşbir Yatak")!;
  const isbirHtml = load(renderToStaticMarkup(
    <CampaignDetailModal campaign={isbir} onClose={() => {}} />,
  ));

  expect(isbirHtml(".app-modal-header h2").text()).toBe("İşbir Yatak");
  expect(isbirHtml(".campaign-code-value").map((_, el) => isbirHtml(el).text()).get())
    .toEqual(["TRT015", "TRT10"]);
  expect(isbirHtml(".campaign-copy-btn").map((_, el) => isbirHtml(el).attr("aria-label")).get())
    .toEqual(["TRT015 kodunu kopyala", "TRT10 kodunu kopyala"]);
  expect(isbirHtml(".campaign-file-name").text()).toBe("İşbir Yatak Mağaza Listesi.pdf");
  expect(isbirHtml(".campaign-file-size").text()).toBe("78 KB");
  expect(isbirHtml(".campaign-file-meta").text()).toContain("TRT Kurumsal portalında açılır");
  expect(isbirHtml("a.campaign-file-portal-link").attr("href")).toBe(isbir.portalUrl);
  expect(isbirHtml(".campaign-modal-actions a.primary").attr("href")).toBe("https://www.isbiryatak.com/");
  expect(isbirHtml(".campaign-facts dd").map((_, el) => isbirHtml(el).text()).get()).toEqual([
    "TRT çalışanları ve 1. derece yakınları",
    "Kurum kimliği\u00A0· İndirim kodu",
    "Online ve mağazalar",
  ]);

  const uskudar = demoCampaigns.find((item) => item.brand === "Üsküdar Üniversitesi Diş Hastanesi")!;
  const uskudarHtml = load(renderToStaticMarkup(
    <CampaignDetailModal campaign={uskudar} onClose={() => {}} />,
  ));

  expect(uskudarHtml(".campaign-offer-box--muted")).toHaveLength(1);
  expect(uskudarHtml(".campaign-offer-box--muted .campaign-portal-link")).toHaveLength(0);
  expect(uskudarHtml("a.campaign-file-portal-link").attr("href")).toBe(uskudar.portalUrl);
  expect(uskudarHtml("a.campaign-phone-link").attr("href")).toBe("tel:02166332525");
  expect(uskudarHtml("a.campaign-phone-link").text().trim()).toBe("0216 633 25 25");
  expect(uskudarHtml(".campaign-phone-copy-btn")).toHaveLength(1);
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

test("CampaignsView yenileme, sıralama etiketi, başlık hiyerarşisi, kalan gün ve yeni rozeti denetimini sunar", () => {
  const favId = demoCampaigns[0]!.id;
  const loadedHtml = load(renderToStaticMarkup(
    <CampaignsView
      visible
      state={{ kind: "loaded", data: { fetchedAt: "2026-10-16T09:00:00.000Z", campaigns: demoCampaigns } }}
      refreshing={false}
      refreshError={false}
      favoriteIds={[favId]}
      today="2026-12-20"
      onToggleFavorite={() => {}}
      onRetry={() => {}}
      onRefresh={() => {}}
    />,
  ));

  expect(loadedHtml(".campaigns-count").attr("aria-live")).toBe("polite");
  expect(loadedHtml(".campaigns-count").text()).toBe("12 avantaj");
  expect(loadedHtml(".campaigns-updated").text()).toBe("Güncelleme: 12:00");
  expect(loadedHtml(".campaigns-refresh-btn").text().trim()).toBe("Yenile");
  expect(loadedHtml(".campaigns-search-kbd").text().trim()).toBe("/");
  expect(loadedHtml(".campaigns-mobile-filter-btn").text().trim()).toBe("Filtrele");
  expect(loadedHtml(".campaigns-sort-label").text().trim()).toBe("Sıralama");
  expect(loadedHtml(".campaigns-sort-select option").map((_, el) => loadedHtml(el).val()).get())
    .toEqual(["default", "newest", "ending-soon"]);
  expect(loadedHtml(".campaigns-toggle-btn").map((_, el) => loadedHtml(el).text().trim()).get())
    .toEqual(["Kodlu", "Favoriler (1)"]);
  expect(loadedHtml(".campaigns-section")).toHaveLength(8);
  expect(loadedHtml("h2.campaigns-section-title").map((_, el) => loadedHtml(el).text()).get())
    .toEqual(["Öne çıkanlar", "Sağlık", "Araç Hizmetleri", "Giyim", "Kozmetik", "Mobilya", "Spor", "Yeme & İçme"]);
  expect(loadedHtml(".campaigns-grid-wrap .campaigns-grid article.campaign-card")).toHaveLength(demoCampaigns.length);
  expect(loadedHtml(".campaigns-list, .campaign-row")).toHaveLength(0);
  expect(loadedHtml("article h3.campaign-brand-heading .campaign-card-open")).toHaveLength(demoCampaigns.length);
  expect(loadedHtml("article button button")).toHaveLength(0);
  expect(loadedHtml(".campaign-featured-dot")).toHaveLength(0);
  expect(loadedHtml(".campaigns-section").first().find(".campaign-card--featured")).toHaveLength(3);
  expect(loadedHtml(".campaigns-section").first().find(".campaign-featured-tag")).toHaveLength(0);
  expect(loadedHtml(".campaigns-section").eq(1).find(".campaign-meta-left").first().text()).not.toContain("Sağlık");
  expect(loadedHtml(`article .campaign-fav-btn[data-favorited="true"]`).attr("aria-label"))
    .toBe("Divarese avantajını favorilerden çıkar");
  expect(loadedHtml(`article .campaign-fav-btn`).eq(1).attr("aria-label"))
    .toBe("Züber avantajını favorilere ekle");
  expect(loadedHtml(".campaign-end-date--soon").first().text()).toBe("Son 11 gün");
  expect(loadedHtml(".campaign-end-date").first().text()).toBe("Bitiş: 12 Oca 2027");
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
      onMarkAllSeen={() => {}}
      onRetry={() => {}}
      onRefresh={() => {}}
    />,
  ));
  expect(withNewHtml(".campaign-new-badge")).toHaveLength(2);
  expect(withNewHtml(".campaign-new-badge").first().text()).toBe("Yeni");
  expect(withNewHtml(".campaigns-mark-seen-btn").text().trim()).toBe("Yenileri okundu say");

  // 4+ şehirde açılır listeye geçer.
  const manyCitiesCampaigns = [
    { ...demoCampaigns[0]!, id: "c-ank", featured: true, city: "Ankara" },
    { ...demoCampaigns[1]!, id: "c-ist", featured: true, city: "İstanbul" },
    { ...demoCampaigns[2]!, id: "c-izm", featured: true, city: "İzmir" },
  ];
  const manyCitiesHtml = load(renderToStaticMarkup(
    <CampaignsView
      visible
      state={{ kind: "loaded", data: { fetchedAt: "2026-12-01T10:00:00.000Z", campaigns: manyCitiesCampaigns } }}
      refreshing={false}
      refreshError={false}
      favoriteIds={[]}
      onToggleFavorite={() => {}}
      onRetry={() => {}}
      onRefresh={() => {}}
    />,
  ));
  expect(manyCitiesHtml(".campaigns-section")).toHaveLength(1);
  expect(manyCitiesHtml(".campaigns-grid article.campaign-card")).toHaveLength(3);
  expect(manyCitiesHtml(".campaigns-city-segment")).toHaveLength(0);
  expect(manyCitiesHtml(".campaigns-city-select option")).toHaveLength(5);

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
  expect(refreshingWithErrorHtml(".campaigns-notice-retry").text().trim()).toBe("Yeniden dene");
  expect(refreshingWithErrorHtml("article.campaign-card")).toHaveLength(demoCampaigns.length);
});

test("Modal Strict Mode gecikmeli close olayını yok sayar ve dış koordinatı doğru ölçer", () => {
  expect(shouldForwardDialogClose({ open: true, unmounting: false })).toBe(false);
  expect(shouldForwardDialogClose({ open: true, unmounting: true })).toBe(false);
  expect(shouldForwardDialogClose({ open: false, unmounting: true })).toBe(false);
  expect(shouldForwardDialogClose({ open: false, unmounting: false })).toBe(true);

  const rect = { left: 100, right: 640, top: 32, bottom: 480 };
  expect(isOutsideDialogRect(rect, 320, 200)).toBe(false);
  expect(isOutsideDialogRect(rect, 100, 32)).toBe(false);
  expect(isOutsideDialogRect(rect, 640, 480)).toBe(false);
  expect(isOutsideDialogRect(rect, 99, 200)).toBe(true);
  expect(isOutsideDialogRect(rect, 641, 200)).toBe(true);
  expect(isOutsideDialogRect(rect, 320, 31)).toBe(true);
  expect(isOutsideDialogRect(rect, 320, 481)).toBe(true);
});

test("CampaignDetailModal e-posta yongalarını, kod odaklı kutuyu ve kanıta dayalı özet satırlarını doğru çizer", () => {
  const richCampaign = {
    ...demoCampaigns[0]!,
    offers: [],
    rateSummary: null,
    rateInFile: false,
    files: [],
    requirement: null,
    channel: null,
    emails: [
      { label: "Ekin Erol", value: "ekin.erol@ornek.com.tr" },
      { label: "E-posta", value: "bilgi@ornek.com.tr" },
    ],
  };

  const modalHtml = load(renderToStaticMarkup(
    <CampaignDetailModal campaign={richCampaign} onClose={() => {}} />,
  ));

  // rateInFile=false iken offers=[] ve codes=[...] olsa bile sahte dosya uyarısı göstermez, kodu gösterir.
  expect(modalHtml(".campaign-offer-box--muted")).toHaveLength(0);
  expect(modalHtml(".campaign-offer-box .campaign-code-value").text()).toBe("MYDVKSM");

  // Boş olan Nasıl / Kanal alanlarını gizler, yalnız kanıtlı Kimler satırını gösterir.
  expect(modalHtml(".campaign-facts dt").map((_, el) => modalHtml(el).text()).get()).toEqual(["Kimler"]);

  // E-posta bağlantıları mailto: ve ayrı kopyalama düğmeleriyle sunulur.
  expect(modalHtml("a.campaign-email-link").map((_, el) => modalHtml(el).attr("href")).get()).toEqual([
    "mailto:ekin.erol@ornek.com.tr",
    "mailto:bilgi@ornek.com.tr",
  ]);
  expect(modalHtml("a.campaign-email-link").map((_, el) => modalHtml(el).text().trim()).get()).toEqual([
    "Ekin Erol: ekin.erol@ornek.com.tr",
    "bilgi@ornek.com.tr",
  ]);
  expect(modalHtml(".campaign-email-copy-btn")).toHaveLength(2);
});
