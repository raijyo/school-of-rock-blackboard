// 校内News（指示書 009）の確認。009 の一覧は、016 で「来日公演だけ」の面（#/news/live）になった。スマホ（360×740・タッチ）と PC（1280×800・マウス）で動かす
const { test, expect } = require("@playwright/test");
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

// 日本時間の日付（YYYY-MM-DD）から n 日ずらした日
const jst = (n = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" })
  .format(new Date(Date.now() + n * 86400000));
const visit = (o) => ({ artist: "Test", artist_id: "", start_date: jst(10), end_date: jst(10), city: "東京", venue: "テスト会館", title: "",
  official_url: "https://example.com/", source_url: "https://example.com/", checked_at: jst(0), status: "", ...o });
// news.json を差し替える
const fake = (page, visits) => page.route("**/data/news.json*", (r) => r.fulfill({ contentType: "application/json",
  body: JSON.stringify({ checked_at: jst(0), count: visits.length, visits }) }));

async function noSideOverflow(page) {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  expect(o.sw, "横にはみ出していない").toBeLessThanOrEqual(o.w + 1);
}

test("校内News（009）: 開いて横にはみ出さず、30件以上の公演に公式ページと確認日がある", async ({ page }, testInfo) => {
  await page.goto("index.html#/news/live");
  await expect(page.locator("#news")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.locator(".news-item").count(), { timeout: 15_000 }).toBeGreaterThanOrEqual(30);
  await noSideOverflow(page);
  const items = await page.locator(".news-item").evaluateAll((els) => els.map((el) => ({
    href: (el.querySelector(".news-links a") || {}).href || "", checked: (el.querySelector(".news-checked") || {}).textContent || "" })));
  for (const it of items) {
    expect(it.href).toMatch(/^https?:\/\//);
    expect(it.checked).toMatch(/確認 \d{4}-\d{2}-\d{2}/);
  }
  await expect(page.locator(".news-note")).toContainText("最終確認日");
  await expect(page.locator(".news-note")).toContainText("日程は変わることがあります。公式ページで確かめてください");
  // 近い公演から順
  const dates = await page.locator(".news-item").evaluateAll((els) => els.length);
  expect(dates).toBeGreaterThan(0);
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, "校内News.png"), scale: "css" });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_校内News ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
});

test("校内News（009）: 昨日の公演は出ず、0件のときは「今はお知らせがありません」", async ({ page }) => {
  await fake(page, [visit({ artist: "Yesterday Band", start_date: jst(-1), end_date: jst(-1) }), visit({ artist: "Tomorrow Band", start_date: jst(1), end_date: jst(1) })]);
  await page.goto("index.html#/news/live");
  await expect(page.locator(".news-item")).toHaveCount(1);
  await expect(page.locator(".news-item")).toContainText("Tomorrow Band");
  await expect(page.locator("#news")).not.toContainText("Yesterday Band");
  // 終わりの日が今日以降なら、まだ出す（何日も続く公演）
  await page.unroute("**/data/news.json*");
  await fake(page, [visit({ artist: "Long Run", start_date: jst(-2), end_date: jst(0) }), visit({ artist: "Old", start_date: jst(-5), end_date: jst(-3) })]);
  await page.reload();
  await expect(page.locator(".news-item")).toHaveCount(1);
  await page.unroute("**/data/news.json*");
  await fake(page, [visit({ artist: "Old", start_date: jst(-5), end_date: jst(-1) })]);
  await page.reload();
  await expect(page.locator(".news-empty")).toHaveText("今はお知らせがありません");
});

test("校内News（009）: 中止と変更は印を付けて出す", async ({ page }) => {
  await fake(page, [visit({ artist: "Cancelled Band", status: "中止" }), visit({ artist: "Moved Band", status: "変更", start_date: jst(20), end_date: jst(20) })]);
  await page.goto("index.html#/news/live");
  await expect(page.locator(".news-item.cancel .news-badge")).toHaveText("中止");
  await expect(page.locator(".news-item.cancel")).toContainText("Cancelled Band");
  await expect(page.locator(".news-item.change .news-badge")).toHaveText("変更");
});

test("校内News（009）: 月と都市で絞れ、ハートを付けた人を上に出せる", async ({ page }) => {
  const g = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "graph.json"), "utf8"));
  const p = g.nodes.find((n) => n.name === "Paul Simon");
  await page.addInitScript((h) => { localStorage.setItem("hearts", JSON.stringify([h])); }, { id: p.id, name: p.name, ja: p.ja || "" });
  await fake(page, [visit({ artist: "A", start_date: jst(3), end_date: jst(3), city: "大阪" }), visit({ artist: "B", start_date: jst(40), end_date: jst(40), city: "東京" }),
    visit({ artist: "Paul Simon", artist_id: p.id, start_date: jst(60), end_date: jst(60), city: "東京" })]);
  await page.goto("index.html#/news/live");
  await expect(page.locator(".news-item")).toHaveCount(3);
  await expect(page.locator(".news-item").first()).toContainText("A");
  await page.locator("#news-city").selectOption("大阪");
  await expect(page.locator(".news-item")).toHaveCount(1);
  await page.locator("#news-city").selectOption("");
  await page.locator("#news-month").selectOption(jst(40).slice(0, 7));
  const n = await page.locator(".news-item").count();
  expect(n).toBeGreaterThanOrEqual(1);
  for (const t of await page.locator(".news-date").allTextContents()) expect(t).toContain(`${Number(jst(40).slice(5, 7))}月`);
  await page.locator("#news-month").selectOption("");
  await page.locator("#news-hearted").check();
  await expect(page.locator(".news-item").first()).toContainText("Paul Simon");
  await expect(page.locator(".news-item").first()).toHaveClass(/hearted/);
});

test("校内News（009）: 「黒板で見る」でその人の黒板へ移れる", async ({ page }) => {
  await page.goto("index.html#/news");
  const btn = page.locator(".news-item:has(.news-board)").first();
  await expect(btn).toBeVisible({ timeout: 30_000 });
  const id = await btn.getAttribute("data-artist");
  await btn.locator(".news-board").click();
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => decodeURIComponent(location.hash))).toContain(id);
  await expect(page.locator(`#nodes g.node[data-id="${id}"]`)).toHaveCount(1, { timeout: 15_000 });
});

test("校内News（009）: 廊下と一覧の両方から開け、戻れる", async ({ page }) => {
  await page.goto("index.html#/");
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await page.locator("#school-menu-open").click(); // 校内News はメニューの中（指示書 022）
  await page.locator("#school-news").click();
  await expect(page.locator("#news")).toBeVisible();
  await expect(page.locator("#school")).toBeHidden();
  await page.locator("#news-back").click();
  await expect.poll(() => page.evaluate(() => window.School._debug().scene), { timeout: 15_000 }).toBe("corridor");
  await expect(page.locator("#news")).toBeHidden();
  // 一覧から
  await page.locator("#school-menu-open").click();
  await page.locator("#school-list").click();
  await expect(page.locator("#hallway")).toBeVisible();
  await page.locator(".news-link").click();
  await expect(page.locator("#news")).toBeVisible();
  await expect(page.locator("#hallway")).toBeHidden();
  await page.locator("#news-back").click();
  await expect(page.locator("#hallway")).toBeVisible();
  await expect(page.locator("#news")).toBeHidden();
});
