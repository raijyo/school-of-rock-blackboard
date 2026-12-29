// 校内Newsを新聞にする（指示書 016）の確認。スマホ（360×740・タッチ）と PC（1280×800・マウス）で動かす
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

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
const visit = (o) => ({ artist: "Test", artist_id: "", start_date: jst(10), end_date: jst(10), city: "東京", venue: "テスト会館", title: "",
  official_url: "https://example.com/", source_url: "https://example.com/", checked_at: jst(0), status: "", room: "rock", ...o });
const fake = (page, visits, articles = []) => page.route("**/data/news.json*", (r) => r.fulfill({ contentType: "application/json",
  body: JSON.stringify({ checked_at: jst(0), count: visits.length, visits, articles, big_acts: [] }) }));

async function noSideOverflow(page) {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  expect(o.sw, "横にはみ出していない").toBeLessThanOrEqual(o.w + 1);
}
// 紙面の字が15px以上
async function smallText(page) {
  return page.evaluate(() => [...document.querySelectorAll("#news *")].filter((el) => {
    if (!el.offsetParent || !el.childNodes.length) return false;
    const own = [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
    return own && parseFloat(getComputedStyle(el).fontSize) < 15;
  }).map((el) => `${el.className || el.tagName}「${el.textContent.trim().slice(0, 12)}」`).slice(0, 8));
}
async function shot(page, testInfo, name, full = false) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `${name}.png`), scale: "css", fullPage: full });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}
const scene = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene);

test("校内News（016）: 一面・ジャンル面・来日だけの面・これまでの記事が URL から開け、字が15px以上で横にはみ出さない", async ({ page }, testInfo) => {
  await page.goto("index.html#/news");
  await expect(page.locator(".news-front")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#news-issue")).toContainText(/第\d+号/);
  await expect(page.locator("#news-issue")).toContainText("最終確認日");
  expect(await smallText(page), "15px より小さい字").toEqual([]);
  await noSideOverflow(page);
  await shot(page, testInfo, "016_一面");
  const tabs = await page.locator(".news-tab").evaluateAll((els) => els.map((e) => [e.textContent, e.getAttribute("href")]));
  console.log(`TABS ${testInfo.project.name}: ${tabs.map((t) => t[0]).join(" / ")}`);
  expect(tabs.length).toBeGreaterThanOrEqual(8);
  for (const [name, href] of tabs) {
    await page.goto(`index.html${href}`);
    await expect(page.locator(".news-tab.on")).toHaveText(name);
    await expect(page.locator("#news-list > *").first()).toBeVisible();
    expect(await smallText(page), `${name}の面の15px より小さい字`).toEqual([]);
    await noSideOverflow(page);
  }
  await page.goto("index.html#/news/rock");
  await expect(page.locator(".news-page[data-room=rock]")).toBeVisible();
  await shot(page, testInfo, "016_ロックの面");
  await page.goto("index.html#/news/archive");
  await expect(page.locator(".news-month").first()).toBeVisible();
  await shot(page, testInfo, "016_これまでの記事");
  // 帯を押すと、その面へ移る
  await page.goto("index.html#/news");
  await page.locator(".news-tab", { hasText: "ジャズ" }).click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe("#/news/jazz");
  await expect(page.locator(".news-page")).toHaveCount(1);
});

test("校内News（016）: 一面は決まりどおりに選ばれ、どのジャンル面も「来日公演」と「ニュース」に分かれ、来日公演が1件も欠けない", async ({ page }, testInfo) => {
  await page.goto("index.html#/news");
  await expect(page.locator(".news-front")).toBeVisible({ timeout: 30_000 });
  const picks = await page.evaluate(() => window.__news.front());
  console.log(`FRONT ${testInfo.project.name}:\n${picks.map((p, i) => `${i === 0 ? "大" : i <= 3 ? "中" : "小"} ${p.type === "live" ? "来日" : p.kind} ${p.artist}（${p.why}）`).join("\n")}`);
  expect(picks.length).toBeGreaterThanOrEqual(5);
  for (const p of picks) expect(p.why, `${p.artist} が選ばれた理由`).toMatch(/重要度で\d+位|人）で公演/);
  for (const p of picks) { const r = p.why.match(/(\d+)位/); if (r) expect(+r[1]).toBeLessThanOrEqual(300); }
  const who = picks.map((p) => p.artist_id || p.artist);
  expect(new Set(who).size, "同じ人は一面に1本まで").toBe(who.length);
  expect(picks.filter((p) => p.kind === "ゴシップ").length).toBeLessThanOrEqual(1);
  expect(["ゴシップ", "訃報"]).not.toContain(picks[0].kind);
  const top = picks.slice(0, 4).map((p) => p.type);
  expect(top).toContain("live");
  expect(top).toContain("news");
  // ジャンル面
  const pages = await page.locator(".news-page").evaluateAll((els) => els.map((e) => ({ room: e.dataset.room, live: !!e.querySelector(".col-live"), news: !!e.querySelector(".col-news") })));
  expect(pages.length).toBeGreaterThanOrEqual(5);
  for (const p of pages) { expect(p.live, `${p.room} の来日公演の欄`).toBe(true); expect(p.news, `${p.room} のニュースの欄`).toBe(true); }
  // まとめたあとも、来日公演（終わった公演を除く）が1件も欠けていない
  const n = await page.evaluate(() => window.__news.upcoming());
  const shows = await page.locator(".news-page .news-tour").evaluateAll((els) => els.reduce((s, e) => s + Number(e.dataset.shows), 0));
  console.log(`SHOWS ${testInfo.project.name}: 公演 ${n}件、紙面の記事 ${await page.locator(".news-page .news-tour").count()}本の中に ${shows}件`);
  expect(shows).toBe(n);
  // ニュースは25本以上、5つ以上の教室
  const arts = await page.locator(".news-page .news-art").evaluateAll((els) => els.map((e) => e.closest(".news-page").dataset.room));
  expect(arts.length).toBeGreaterThanOrEqual(25);
  expect(new Set(arts).size).toBeGreaterThanOrEqual(5);
});

test("校内News（016）: 同じツアーは1本にまとまり、4つ以上は3つまで見せて「ほか○公演」で開く。中止は公演ごとに印", async ({ page }) => {
  const t = { artist: "Tour Band", title: "World Tour", room: "rock" };
  await fake(page, [
    ...[1, 2, 3, 4, 5].map((k) => visit({ ...t, start_date: jst(k * 3), end_date: jst(k * 3), venue: `会場${k}`, status: k === 2 ? "中止" : "" })),
    visit({ artist: "Gone Band", title: "Gone", status: "中止", start_date: jst(5), end_date: jst(5) }),
    visit({ artist: "Gone Band", title: "Gone", status: "中止", start_date: jst(6), end_date: jst(6), venue: "別の会場" }),
  ]);
  await page.goto("index.html#/news/rock");
  const card = page.locator(".news-tour", { hasText: "Tour Band" });
  await expect(card).toHaveCount(1);
  await expect(card.locator(".news-show:visible")).toHaveCount(3);
  await expect(card.locator(".news-show").first()).toContainText("会場1");
  await expect(card.locator(".news-show.cancel .news-badge")).toHaveText("中止");
  await card.locator(".news-more").click();
  await expect(card.locator(".news-show:visible")).toHaveCount(5);
  await expect(card).not.toHaveClass(/cancel/);
  await expect(page.locator(".news-tour.cancel", { hasText: "Gone Band" })).toHaveCount(1);
});

test("校内News（016）: 記事のない欄は「今はありません」。ゴシップは「放課後のうわさ話」に、訃報は落ち着いた見た目に", async ({ page }) => {
  const a = (o) => ({ id: o.id, date: jst(-1), kind: "新譜", artist: "News Band", artist_id: "", room: "jazz", headline: "見出し", summary: "本文".repeat(40),
    source_name: "Test Media", source_url: "https://example.com/n", source_url2: "", checked_at: jst(0), lang: "", ...o });
  await fake(page, [visit({ room: "rock" })], [a({ id: "1" }), a({ id: "2", kind: "ゴシップ", artist: "G" }), a({ id: "3", kind: "訃報", artist: "O" }), a({ id: "4", date: jst(-40), artist: "Old" })]);
  await page.goto("index.html#/news");
  await expect(page.locator(".news-page[data-room=jazz] .col-live .news-none")).toHaveText("今はありません");
  await expect(page.locator(".news-page[data-room=rock] .col-news .news-none")).toHaveText("今はありません");
  await expect(page.locator(".news-page[data-room=jazz] .news-gossip h4")).toHaveText("放課後のうわさ話");
  await expect(page.locator(".news-page[data-room=jazz] .news-gossip .news-art")).toHaveCount(1);
  await expect(page.locator(".news-art.k-obit")).toHaveCount(1);
  // 30日を過ぎた記事は紙面から外れ、これまでの記事には残る
  await expect(page.locator(".news-page .news-art", { hasText: "Old" })).toHaveCount(0);
  await page.goto("index.html#/news/archive");
  await expect(page.locator(".news-month .news-art")).toHaveCount(4);
});

// 5 の2: 廊下（世界・日本）と一覧から 校内News →「黒板で見る」→ 戻る →「← 戻る」で、元の画面へ
for (const [label, start, isList] of [["廊下", "#/", false], ["日本の廊下", "#/jp/", false]]) { // 「一覧で選ぶ」は 051 で外した
  test(`校内News（016）: ${label}から開き、黒板を見て戻っても、「← 戻る」で${label}へ戻る`, async ({ page }) => {
    await page.goto(`index.html${start}`);
    await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
    if (isList) {
      await page.locator("#school-menu-open").click();
      await page.locator("#school-list").click();
      await expect(page.locator("#hallway")).toBeVisible();
      await page.locator(".news-link").click();
    } else {
      await page.locator("#school-menu-open").click();
      await page.locator("#school-news").click();
    }
    await expect(page.locator("#news")).toBeVisible();
    const btn = page.locator(".news-page .news-board").first();
    await btn.scrollIntoViewIfNeeded();
    await btn.click();
    await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
    await page.goBack();
    await expect(page.locator("#news")).toBeVisible();
    // ほかの面へ移っても同じ
    await page.locator(".news-tab").nth(1).click();
    await page.locator("#news-back").click();
    if (isList) await expect(page.locator("#hallway")).toBeVisible({ timeout: 15_000 });
    else await expect.poll(() => scene(page), { timeout: 15_000 }).toBe("corridor");
    await expect(page.locator("#news")).toBeHidden();
    if (start === "#/jp/") expect(await page.evaluate(() => location.hash)).toMatch(/^#\/jp/);
  });
}

test("校内News（016）: URL を直接開いたときの「← 戻る」は廊下へ", async ({ page }) => {
  await page.goto("index.html#/news/rock");
  await expect(page.locator("#news")).toBeVisible({ timeout: 30_000 });
  await page.locator("#news-back").click();
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
});

test("校内News（016）: ハートを付けた人は、どの面でも♥が付き、その面の先頭に出せる", async ({ page }) => {
  const g = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "graph.json"), "utf8"));
  const p = g.nodes.find((n) => n.name === "Paul Simon");
  await page.addInitScript((h) => { localStorage.setItem("hearts", JSON.stringify([h])); }, { id: p.id, name: p.name, ja: p.ja || "" });
  await fake(page, [visit({ artist: "A", start_date: jst(3), end_date: jst(3), room: p.rooms[0] }), visit({ artist: "Paul Simon", artist_id: p.id, start_date: jst(60), end_date: jst(60), title: "PS" })]);
  const room = p.rooms[0];
  await page.goto(`index.html#/news/${room}`);
  const tours = page.locator(`.news-page[data-room=${room}] .news-tour`);
  await expect(tours.filter({ hasText: "Paul Simon" }).locator(".news-hearted")).toHaveCount(1);
  await page.locator("#news-hearted").check();
  await expect(tours.first()).toContainText("Paul Simon");
});
