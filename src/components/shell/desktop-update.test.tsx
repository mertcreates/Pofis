import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { DesktopUpdateBanner, DesktopUpdateModal, WhatsNewBanner } from "./desktop-update";

const sampleUpdate = {
  currentVersion: "1.3.0",
  version: "1.4.0",
  platform: "win32" as const,
  command: "irm https://pofis.app/install.ps1 | iex",
};

test("DesktopUpdateBanner güncelleme şeridini tetikleyici sınıfına çakışmadan sunar", () => {
  const html = load(renderToStaticMarkup(
    <DesktopUpdateBanner
      update={sampleUpdate}
      teaser="Pofi’nin odasında Yakalanan anlar rafı"
      onOpenUpdate={() => {}}
      onOpenChangelog={() => {}}
      onDismiss={() => {}}
    />,
  ));

  expect(html(".desktop-update-banner")).toHaveLength(1);
  expect(html(".desktop-update-trigger")).toHaveLength(0);
  expect(html(".desktop-update-banner strong").text()).toBe("Pofis v1.4.0 hazır");
  expect(html(".desktop-update-banner-teaser").text()).toBe("Pofi’nin odasında Yakalanan anlar rafı");
  expect(html(".desktop-update-banner-link").text()).toBe("Yenilikler");
  expect(html(".desktop-update-banner-cta").text()).toBe("Güncelle");
  expect(html(".desktop-update-banner-dismiss").attr("aria-label")).toBe("Kapat");
});

test("WhatsNewBanner yükseltme bilgisini ve Neler yeni eylemini sunar", () => {
  const html = load(renderToStaticMarkup(
    <WhatsNewBanner version="1.4.0" onOpenChangelog={() => {}} onDismiss={() => {}} />,
  ));

  expect(html(".whats-new-banner")).toHaveLength(1);
  expect(html(".whats-new-banner").text()).toContain("Pofis v1.4.0 sürümüne geçtin.");
  expect(html(".whats-new-banner .desktop-update-banner-link").text()).toBe("Neler yeni?");
});

test("DesktopUpdateModal öne çıkan maddeleri ve uygun geçmiş bağlantısı etiketini gösterir", () => {
  const withHighlights = load(renderToStaticMarkup(
    <DesktopUpdateModal
      update={sampleUpdate}
      highlights={["Madde 1", "Madde 2", "Madde 3"]}
      onOpenChangelog={() => {}}
      onClose={() => {}}
    />,
  ));
  expect(withHighlights(".desktop-update-highlights li").map((_, el) => withHighlights(el).text()).get())
    .toEqual(["Madde 1", "Madde 2", "Madde 3"]);
  expect(withHighlights(".desktop-update-history").text()).toBe("Tüm değişiklikler");

  const withoutHighlights = load(renderToStaticMarkup(
    <DesktopUpdateModal
      update={sampleUpdate}
      highlights={[]}
      onOpenChangelog={() => {}}
      onClose={() => {}}
    />,
  ));
  expect(withoutHighlights(".desktop-update-highlights")).toHaveLength(0);
  expect(withoutHighlights(".desktop-update-history").text()).toBe("Bu sürümde neler değişti?");
});
