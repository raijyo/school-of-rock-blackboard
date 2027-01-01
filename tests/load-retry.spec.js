// 黒板のデータ（graph.json）の読み込みが失敗したとき（105 の報告で見つけた不具合）:
// 開いてすぐの廊下（087）を出したあとに読み込みが失敗すると、名前だけの廊下のまま止まり、知らせも出なかった。
// 間をあけて3回まで読み直し、それでもだめなら廊下の上に知らせと「開き直す」を出す。ネットがないときは、つながってから読み直す
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => { if (!/graph|Failed to fetch|NetworkError|JSON/.test(String(e))) testInfo.jsErrors.push(String(e)); });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const scene = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene);
const rect = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); return e && e.getClientRects().length ? e.getBoundingClientRect().toJSON() : null; }, sel);
const hit = (a, b) => !!(a && b) && !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);

test("1回だけ失敗: 読み直して、教室の人数まで出る。知らせは出ない", async ({ page }) => {
  test.setTimeout(60_000);
  let n = 0;
  await page.route(/data\/graph\.json/, (r) => (++n === 1 ? r.abort() : r.continue()));
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await expect(page.locator(".plate-label small").first()).not.toHaveText("…");
  expect(n, "読みに行った回数").toBe(2);
  await expect(page.locator(".load-fail")).toHaveCount(0);
});

test("続けて失敗: 3回まで間をあけて読み直し、廊下の上に知らせと「開き直す」が出る。押すと開き直して読める。ネットがないときの文と重ならない", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  let fail = true;
  const at = [];
  await page.route(/data\/graph\.json/, (r) => { if (!fail) return r.continue(); at.push(Date.now()); return r.abort(); });
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor-lite");
  await expect(page.locator(".load-fail")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".load-fail")).toContainText("データを読み込めませんでした");
  const gaps = at.slice(1).map((t, i) => t - at[i]);
  console.log(`RETRY ${testInfo.project.name}: 読みに行った回数 ${at.length}、間 ${gaps.map((g) => `${(g / 1000).toFixed(1)}秒`).join("・")}`);
  expect(at.length, "最初の1回と、読み直し3回").toBe(4);
  expect(gaps.every((g) => g >= 900), "読み直しは間をあける").toBe(true);
  // 上限のあとは、もう取りに行かない
  await page.waitForTimeout(5000);
  expect(at.length, "上限のあとは取りに行かない").toBe(4);
  // 上のボタン（探す・メニュー・？）に重ならない。ネットがないときの文が出ても重ならない
  const box = await rect(page, ".load-fail");
  for (const s of ["#school-top", ".search-open", "#school-menu-open", ".tap-help"]) expect(hit(box, await rect(page, s)), `${s} に重ならない`).toBe(false);
  await page.evaluate(() => window.dispatchEvent(new Event("offline")));
  await expect(page.locator(".toast", { hasText: "今はつながっていません" })).toBeVisible();
  expect(hit(box, await rect(page, ".toast")), "ネットがないときの文に重ならない").toBe(false);
  await page.screenshot({ path: testInfo.outputPath("load-fail.png") });
  // 「開き直す」を押すと、開き直して読める
  fail = false;
  await page.locator(".load-fail .bb-new-go").click();
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await expect(page.locator(".load-fail")).toHaveCount(0);
});

test("つながりが戻ったとき: ネットがない間は取りに行かず、つながったら読み直して、教室の人数まで出る", async ({ page, context }) => {
  test.setTimeout(90_000);
  let off = true;
  const at = [];
  await page.route(/data\/graph\.json/, async (r) => { at.push(Date.now()); if (off) { await context.setOffline(true); return r.abort(); } return r.continue(); });
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor-lite");
  await page.waitForTimeout(12_000); // ネットがない間は、間をあけた読み直しの時間がたっても取りに行かない
  expect(at.length, "ネットがない間は、最初の1回だけ").toBe(1);
  await expect(page.locator(".load-fail")).toHaveCount(0);
  off = false;
  await context.setOffline(false);
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await expect(page.locator(".plate-label small").first()).not.toHaveText("…");
  expect(at.length, "つながってから1回読み直した").toBe(2);
  await expect(page.locator(".load-fail")).toHaveCount(0);
});
