// 深い解説（指示書 044）の確認。スマホ（360×740・タッチ）と PC（1280×800・マウス）で動かす
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const JIMI = "06fb1c8b-566e-4cb2-985b-b467c90781d4";
const BEATLES = "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d";
const IDS = fs.readdirSync(path.join(__dirname, "..", "docs", "data", "stories")).filter((f) => f.endsWith(".md")).map((f) => f.slice(0, -3));

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("deep.test")) { localStorage.clear(); sessionStorage.setItem("deep.test", "1"); }
      for (const k of ["corridor", "classroom", "staff", "board"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* 使えなくてもよい */ }
  });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
async function shot(page, testInfo, name) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `${name}.png`), scale: "css" });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}
async function openPanel(page, testInfo, id, room = "rock") {
  await page.goto(`index.html#/room/${room}/${encodeURIComponent(id)}`);
  await expect(page.locator(`#nodes .node[data-id="${id}"]`)).toBeVisible({ timeout: 30_000 });
  await page.evaluate((x) => window.__board.select(x), id);
  await expect(page.locator("#panel")).toBeVisible();
  if (testInfo.project.name === "スマホ" && await page.locator("#panel-more").isVisible()) await page.locator("#panel-more").click();
}
const noSide = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);

test("深い解説（044）: index.json の人は全員ファイルがある", async () => {
  expect(IDS.length).toBeGreaterThanOrEqual(5);
  const idx = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "stories", "index.json"), "utf8"));
  // 届いたばかりの解説は、取り込みのときに index.json へ入れるので、ここでは落とさない（入れ忘れは stories.py --check が見つける）
  const ids = Object.keys(idx.people);
  expect(ids.length).toBeGreaterThanOrEqual(5);
  for (const id of ids) expect(IDS, id).toContain(id);
});

test("深い解説（044）: 入口から開き、文の中の人・出典・閉じる・続きから読む が動く。ない人には入口が出ない", async ({ page }, testInfo) => {
  // ない人には入口が出ない（解説は増えていくので、index.json からビートルズを抜いて「ない人」にする）
  await page.route("**/data/stories/index.json*", (route) => {
    const idx = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "stories", "index.json"), "utf8"));
    delete idx.people[BEATLES];
    return route.fulfill({ contentType: "application/json", body: JSON.stringify(idx) });
  });
  await openPanel(page, testInfo, BEATLES);
  await expect(page.locator("#panel .trivia")).toBeVisible({ timeout: 10_000 });
  await expect(page.locator("#panel .deep-entry")).toHaveCount(0);
  // ある人: ウンチクのすぐ上に、題と始めの2行と「深く読む」
  await openPanel(page, testInfo, JIMI);
  const entry = page.locator("#panel .deep-entry");
  await expect(entry).toBeVisible({ timeout: 10_000 });
  await expect(entry.locator(".deep-entry-title")).not.toBeEmpty();
  expect(await page.evaluate(() => { const e = document.querySelector("#panel .deep-entry"); return e.nextElementSibling && e.nextElementSibling.classList.contains("trivia"); }), "ウンチクのすぐ上").toBe(true);
  expect(await noSide(page), "横にはみ出さない").toBe(true);
  await shot(page, testInfo, "044_入口");
  await entry.locator(".deep-open").click();
  await expect(page.locator("#deep")).toBeVisible();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe(`#/deep/${JIMI}`);
  await expect(page.locator("#deep .deep-title")).not.toBeEmpty();
  await expect(page.locator("#deep .deep-meta").first()).toContainText("分で読めます");
  await expect(page.locator("#deep .deep-sources li").first()).toBeVisible();
  const fs16 = await page.locator("#deep .deep-article p").nth(3).evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  expect(fs16, "本文は16px以上").toBeGreaterThanOrEqual(16);
  expect(await noSide(page)).toBe(true);
  await shot(page, testInfo, "044_読む画面");
  // 読み進めてから閉じると、元の人の解説に戻る
  await page.locator("#deep .deep-scroll").evaluate((e) => { e.scrollTop = 900; e.dispatchEvent(new Event("scroll")); });
  await expect.poll(() => page.locator("#deep .deep-progress span").evaluate((e) => parseFloat(e.style.width))).toBeGreaterThan(5);
  await page.locator("#deep .deep-close").click();
  await expect(page.locator("#deep")).toBeHidden();
  await expect.poll(() => page.evaluate(() => decodeURIComponent(location.hash))).toContain(`/room/rock/${JIMI}`);
  await expect(page.locator("#panel")).toBeVisible();
  await expect(page.locator("#panel .deep-entry")).toBeVisible({ timeout: 10_000 });
  // 開き直すと、続きから
  await page.locator("#panel .deep-open").click();
  await expect(page.locator("#deep .deep-title")).not.toBeEmpty();
  await expect.poll(() => page.locator("#deep .deep-scroll").evaluate((e) => e.scrollTop)).toBeGreaterThan(500);
});

test("深い解説（044）: URL で直接開け、文の中の黒板の人を押すとその人へ移る", async ({ page }, testInfo) => {
  const KW = "5700dcd4-c139-4f31-aa3e-6382b9af9032";
  await page.goto(`index.html#/deep/${KW}`);
  await expect(page.locator("#deep .deep-title")).not.toBeEmpty({ timeout: 30_000 });
  const p = page.locator("#deep .deep-person").first();
  await expect(p).toBeVisible();
  const to = await p.getAttribute("data-id");
  await p.scrollIntoViewIfNeeded();
  await p.click();
  await expect(page.locator("#deep")).toBeHidden();
  await expect.poll(() => page.evaluate(() => decodeURIComponent(location.hash))).toContain(to);
  await expect(page.locator(`#nodes .node[data-id="${to}"]`)).toBeVisible({ timeout: 20_000 });
  // 直接開いたあとに閉じても、その人の解説に戻る
  await page.goto(`index.html#/deep/${KW}`);
  await expect(page.locator("#deep .deep-title")).not.toBeEmpty({ timeout: 30_000 });
  await page.locator("#deep .deep-close").click();
  await expect(page.locator("#panel")).toBeVisible({ timeout: 10_000 });
  void testInfo;
});

test("深い解説（044）: 開け、HTML やほかのリンクはただの字として出る", async ({ page }) => {
  // 人数が増えても時間が延びないよう、並びの中から5人（中身の決まりは stories.py --check が全員分を見る）
  for (const id of [0, 1, 2, 3, 4].map((i) => IDS[Math.floor((i * (IDS.length - 1)) / 4)])) {
    await page.goto("about:blank");
    await page.goto(`index.html#/deep/${id}`);
    await expect(page.locator("#deep .deep-title")).not.toBeEmpty({ timeout: 30_000 });
    expect(await page.locator("#deep .deep-article script, #deep .deep-article iframe, #deep .deep-article img").count()).toBe(0);
    // 本文の中のリンクは、押せる人（button）だけ。a は出典の欄だけ
    expect(await page.locator("#deep .deep-article > p a").count()).toBe(0);
  }
  // わざと HTML を入れたファイルでも、字として出る
  await page.route("**/data/stories/" + IDS[0] + ".md*", (route) => route.fulfill({ contentType: "text/markdown", body: "---\nid: x\ntitle: テスト\n---\n\n## 章\n\n<img src=x onerror=alert(1)>と[外](https://example.com)と[人](id:nobody)。\n" }));
  await page.goto("about:blank");
  await page.goto(`index.html#/deep/${IDS[0]}`);
  await expect(page.locator("#deep .deep-article")).toContainText("<img src=x onerror=alert(1)>");
  expect(await page.locator("#deep img").count()).toBe(0);
});
