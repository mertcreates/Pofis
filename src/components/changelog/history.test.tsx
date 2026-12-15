import { expect, test } from "bun:test";
import { load } from "cheerio";
import { renderToStaticMarkup } from "react-dom/server";
import { changelog as bundledChangelog } from "@/data/changelog";
import { ChangelogHistory, INITIAL_VISIBLE_RELEASES } from "./history";

test("ChangelogHistory başlangıçta son beş sürümü ve eski sürümleri açma düğmesini gösterir", () => {
  const html = load(renderToStaticMarkup(
    <ChangelogHistory opening={0} />,
  ));

  const stops = html(".changelog-stop");
  expect(stops).toHaveLength(INITIAL_VISIBLE_RELEASES);
  expect(stops.first().attr("data-latest")).toBeDefined();
  const olderButton = html(".changelog-older");
  expect(olderButton).toHaveLength(1);
  expect(olderButton.text()).toBe(
    `Daha eski sürümleri göster (${bundledChangelog.length - INITIAL_VISIBLE_RELEASES})`,
  );

  // Güncel 1.5.0 özeti ile 1.5.0/1.4.0 konu başlıkları, kbd kısayolları ve Telegram komutları ayrıştırılır.
  const summaryText = html(".changelog-summary").first().text();
  expect(summaryText.length).toBeGreaterThan(0);
  expect(summaryText).toBe(bundledChangelog[0].summary ?? "");
  expect(html(".changelog-note-lead").first().text()).toBe("Yıllık izin:");
  expect(html(".changelog-kbd").map((_, el) => html(el).text()).get()).toEqual([
    "Command+Alt+P",
    "Ctrl+Alt+P",
  ]);
  expect(html(".changelog-code").map((_, el) => html(el).text()).get()).toEqual([
    "/durum",
    "/hafta",
    "/yemek",
  ]);
});

test("ChangelogHistory eski bir targetVersion açıldığında tüm geçmişi açar ve hedefi vurgular", () => {
  const html = load(renderToStaticMarkup(
    <ChangelogHistory targetVersion="0.5.0" opening={1} onBack={() => {}} />,
  ));

  expect(html(".changelog-stop")).toHaveLength(bundledChangelog.length);
  expect(html(".changelog-older")).toHaveLength(0);
  expect(html(".changelog-back").text()).toBe("Girişe dön");

  const targetedArticle = html("#surum-0-5-0");
  expect(targetedArticle).toHaveLength(1);
  expect(targetedArticle.closest(".changelog-stop").attr("data-target")).toBeDefined();
});

test("ChangelogHistory kurulu sürümden yeni sürümlerde Yeni sürüm rozetini gösterir", () => {
  const html = load(renderToStaticMarkup(
    <ChangelogHistory opening={0} installedVersion="1.3.0" />,
  ));

  expect(html("#surum-1-5-0 .changelog-badge.is-new").text()).toBe("Yeni sürüm");
  expect(html("#surum-1-4-1 .changelog-badge.is-new").text()).toBe("Yeni sürüm");
  expect(html("#surum-1-4-0 .changelog-badge.is-new").text()).toBe("Yeni sürüm");
  expect(html("#surum-1-3-0 .changelog-badge.is-current").text()).toBe("Bu sürüm");
  expect(html("#surum-1-3-0").attr("aria-current")).toBe("true");
});
