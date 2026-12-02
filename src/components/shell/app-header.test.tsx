import { expect, test } from "bun:test";
import { load } from "cheerio";
import { renderToStaticMarkup } from "react-dom/server";
import AppHeader from "./app-header.js";

const baseProps = {
  busy: false,
  appearance: { theme: "light", ready: true, error: "", save: () => true },
  onSection: () => {},
  onDisconnect: () => {},
  onCheckUpdate: () => {},
  onOpenUpdate: () => {},
  onOpenCampaigns: () => {},
  onOpenNotifications: () => {},
};

test("AppHeader tema düğmesini giriş ve bağlı menüde üst marka satırında tutar", () => {
  const publicHtml = load(renderToStaticMarkup(
    <AppHeader connected={false} {...baseProps} />,
  ));
  expect(publicHtml(".header-brand-row .theme-switch")).toHaveLength(1);
  expect(publicHtml(".header-menu")).toHaveLength(0);
  expect(publicHtml(".header-actions")).toHaveLength(0);

  const webConnectedHtml = load(renderToStaticMarkup(
    <AppHeader
      connected
      showMeals
      showCampaigns
      showNotifications
      campaignsNewCount={2}
      {...baseProps}
    />,
  ));
  expect(webConnectedHtml(".header-brand-row .theme-switch")).toHaveLength(1);
  expect(webConnectedHtml(".header-actions .theme-switch")).toHaveLength(0);

  // Sayfa geçişleri ve modal araçları ayrı gruplarda yer alır.
  expect(
    webConnectedHtml("nav.sidebar-nav button").map((_, el) => webConnectedHtml(el).text().trim()).get(),
  ).toEqual(["Mesaim", "Bize Özel2", "Bildirimler"]);
  expect(webConnectedHtml(".sidebar-tools .sidebar-section-label").text()).toBe("Hızlı erişim");
  expect(
    webConnectedHtml(".sidebar-tools button").map((_, el) => webConnectedHtml(el).text().trim()).get(),
  ).toEqual(["Yemek menüsü", "Mesai planı"]);

  // Web/demo oturumunda güncelleme kontrolü yokken Bağlantıyı kes etiketli kalır.
  expect(webConnectedHtml(".header-actions .header-disconnect").text()).toBe("Bağlantıyı kes");
  expect(webConnectedHtml(".header-actions .header-disconnect-icon")).toHaveLength(0);
});

test("AppHeader masaüstü alt dock satırında güncelleme eylemi ile çıkış ikonunu yan yana sunar", () => {
  const desktopCheckHtml = load(renderToStaticMarkup(
    <AppHeader
      connected
      canCheckUpdate
      showMeals
      showCampaigns
      showNotifications
      {...baseProps}
    />,
  ));
  const checkBtn = desktopCheckHtml(".header-actions .desktop-update-check");
  expect(checkBtn).toHaveLength(1);
  expect(checkBtn.text()).toBe("Güncelleme");
  expect(checkBtn.attr("aria-label")).toBe("Güncellemeleri denetle");
  const iconDisconnect = desktopCheckHtml(".header-actions .header-disconnect-icon");
  expect(iconDisconnect).toHaveLength(1);
  expect(iconDisconnect.attr("aria-label")).toBe("Bağlantıyı kes");

  const desktopUpdateHtml = load(renderToStaticMarkup(
    <AppHeader
      connected
      updateAvailable
      showMeals
      {...baseProps}
    />,
  ));
  expect(desktopUpdateHtml(".header-actions .desktop-update-trigger").text()).toBe("Yeni sürüm var");
  expect(desktopUpdateHtml(".header-actions .header-disconnect-icon")).toHaveLength(1);
});
