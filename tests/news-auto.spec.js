// 校内News の自動の記事（指示書 057）の確認。スマホ（360×740・タッチ）と PC（1280×800・マウス）で動かす
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => { try { localStorage.clear(); } catch (_) { /* 使えなくてもよい */ } });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

const jst = (n = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" })
  .format(new Date(Date.now() + n * 86400000));
const art = (o) => ({ id: "h-1", date: jst(-2), kind: "新譜", artist: "Human Band", artist_id: "", room: "rock",
  headline: "ヒューマン・バンドが新しいアルバムを出す", summary: "人が書いた記事の本文。".repeat(6), source_name: "Test Media",
  source_url: "https://example.com/news/1", source_url2: "", checked_at: jst(0), lang: "", ...o });

test("校内News（057）: 自動の記事に「自動」の印と出どころのリンクがあり、人が書いた記事と見分けられる", async ({ page }) => {
  const articles = [art(),
    art({ id: "auto-mb-1", artist: "Auto Band", headline: "オート・バンド、アルバム『Test Album』を発売",
      summary: "オート・バンドが2026年12月20日、アルバム『Test Album』を出した。MusicBrainz の記録から自動で作った記事。",
      source_name: "MusicBrainz", source_url: "https://musicbrainz.org/release-group/1", auto: 1 })];
  await page.route("**/data/news.json*", (r) => r.fulfill({ contentType: "application/json",
    body: JSON.stringify({ checked_at: jst(0), count: 0, visits: [], articles, big_acts: [] }) }));
  await page.goto("index.html#/news/archive");
  const auto = page.locator('.news-art[data-id="auto-mb-1"]');
  await expect(auto).toBeVisible({ timeout: 30_000 });
  await expect(auto.locator(".news-mark.auto")).toHaveText("自動");
  const link = auto.locator(".news-links a").first();
  await expect(link).toHaveText("出どころ（MusicBrainz）↗");
  await expect(link).toHaveAttribute("href", "https://musicbrainz.org/release-group/1");
  await expect(link).toHaveAttribute("target", "_blank");
  const human = page.locator('.news-art[data-id="h-1"]');
  await expect(human.locator(".news-mark.auto")).toHaveCount(0);
  await expect(human.locator(".news-links a").first()).toHaveText("元の記事（Test Media）↗");
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  expect(o.sw, "横にはみ出していない").toBeLessThanOrEqual(o.w + 1);
});

test("校内News（057）: 来日の知らせ（メディアの記事）は来日の面と、ジャンル面の来日公演の列に出る", async ({ page }) => {
  const notice = art({ id: "auto-rss-1", kind: "来日の知らせ", artist: "Auto Band", headline: "オート・バンド、来日公演を発表",
    summary: "Test News の記事。題にオート・バンドの名前があるので、自動で並べた。中身は元の記事で読める。",
    source_name: "Test News", source_url: "https://news.example.com/a", auto: 1 });
  await page.route("**/data/news.json*", (r) => r.fulfill({ contentType: "application/json",
    body: JSON.stringify({ checked_at: jst(0), count: 0, visits: [], articles: [art(), notice], big_acts: [] }) }));
  await page.goto("index.html#/news/live");
  const box = page.locator(".news-notices");
  await expect(box).toBeVisible({ timeout: 30_000 });
  await expect(box.locator('.news-art[data-id="auto-rss-1"] .news-mark.auto')).toHaveText("自動");
  await expect(box.locator(".news-note")).toContainText("元の記事と公式ページで確かめてください");
  await page.goto("index.html#/news/rock");
  await expect(page.locator('.col-live .news-art[data-id="auto-rss-1"]')).toBeVisible();
  await expect(page.locator(".col-live .news-none")).toHaveCount(0);
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  expect(o.sw, "横にはみ出していない").toBeLessThanOrEqual(o.w + 1);
});
