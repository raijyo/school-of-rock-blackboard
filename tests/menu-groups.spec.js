// 指示書 131 の確認: 廊下のメニュー。「聴く」「調べる」「自分の記録」「この学校について」に分けて並べる。
// スマホ（360×740）でスクロールせずに全部見える。どの行も押すと行き先に着く。PC のキーボードだけで全部の行を選べる。
// 同じ画面へ行く入口の名前は1つ。まだ見つけていない部屋や謎解きの物は、メニューに出ない。メニューの絵を書き出す（報告用）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const path = require("path");
const fs = require("fs");

test.use({ trace: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (r) => r.abort());
  await page.addInitScript(() => {
    try {
      if (sessionStorage.getItem("mn131")) return;
      sessionStorage.setItem("mn131", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music", "tour", "year"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({ page }, testInfo) => {
  await page.close().catch(() => {});
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const scene = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene);
async function corridor(page, jp) {
  await page.goto(`index.html?m=${Date.now()}#${jp ? "/jp" : ""}/`); // 同じ住所でも開き直す
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(500);
}
const GROUPS = ["聴く", "調べる", "自分の記録", "この学校について"];

for (const jp of [false, true]) {
  test(`メニュー（131）: ${jp ? "日本" : "世界"}の学校。することで4つに分かれ、全部の行が見えて、押すと行き先に着く`, async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    await corridor(page, jp);
    await page.locator("#school-menu-open").click();
    const menu = page.locator("#school-menu");
    await expect(menu).toBeVisible();
    // 絵（報告用）
    const out = path.join(testInfo.outputDir, "..", "menu-131");
    fs.mkdirSync(out, { recursive: true });
    await page.screenshot({ path: path.join(out, `${process.env.MN131_TAG || "後"}-${testInfo.project.name}-${jp ? "日本" : "世界"}.png`) });
    if (process.env.MN131_TAG === "前") return;
    // 見出しは4つ、この順
    expect(await menu.locator(".menu-head").allInnerTexts()).toEqual(GROUPS.map((g) => expect.stringContaining(g)));
    // 全部の行が画面の中に見える（スクロールしない）
    const rows = await menu.locator("button.school-list").all();
    expect(rows.length).toBeGreaterThanOrEqual(8);
    const vp = page.viewportSize();
    for (const b of rows) {
      const r = await b.boundingBox();
      expect(r && r.y >= 0 && r.y + r.height <= vp.height + 0.5 && r.x >= 0 && r.x + r.width <= vp.width + 0.5, `「${await b.innerText()}」が画面の中`).toBe(true);
      expect(r.height, `「${await b.innerText()}」の押せる高さ`).toBeGreaterThanOrEqual(44);
    }
    expect(await menu.evaluate((m) => m.scrollHeight <= m.clientHeight + 1), "メニューの中でスクロールしない").toBe(true);
    // まだ見つけていない部屋や謎解きの物は出さない
    const text = await menu.innerText();
    for (const w of ["校長", "放送", "配電", "日誌", "額の壁"]) expect(text, `「${w}」はメニューに出ない`).not.toContain(w);
    // 行き先
    const GO = [
      ["#school-year", /^#(\/jp)?\/year\/\d{4}$/],
      ["#school-today", /^#(\/jp)?\/today\/$/],
      ["#school-news", /^#\/news/],
      ["#school-rock", /^#(\/jp)?\/rock\/$/],
      ["#school-about", /^#(\/jp)?\/about$/],
    ];
    for (const [sel, re] of GO) {
      await corridor(page, jp);
      await page.locator("#school-menu-open").click();
      await page.locator(sel).click();
      await expect.poll(() => page.evaluate(() => location.hash), { message: sel }).toMatch(re);
    }
    // 生徒手帳と不具合の記録は、その場で開く
    await corridor(page, jp);
    await page.locator("#school-menu-open").click();
    await page.locator("#school-handbook").click();
    await expect(page.locator("#handbook")).toBeVisible({ timeout: 15_000 });
    await corridor(page, jp);
    await page.locator("#school-menu-open").click();
    await page.locator("#school-log").click();
    await expect(page.locator("#logwin")).toBeVisible({ timeout: 15_000 });
  });
}

test("メニュー（131）: PC のキーボードだけで、メニューの全部の行を選べる（見た目の順）", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "PC の確認");
  await corridor(page);
  await page.locator("#school-menu-open").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#school-menu")).toBeVisible();
  const want = await page.locator("#school-menu button.school-list").evaluateAll((bs) => bs.filter((b) => !b.hidden && b.getClientRects().length).map((b) => b.id));
  const got = [];
  for (let i = 0; i < want.length + 2 && got.length < want.length; i++) {
    await page.keyboard.press("Tab");
    const id = await page.evaluate(() => document.activeElement && document.activeElement.closest("#school-menu") ? document.activeElement.id : "");
    if (id) got.push(id);
  }
  expect(got, "Tab で上から順に全部の行へ").toEqual(want);
  // Enter で開ける（その年の音楽）
  await page.locator("#school-year").focus();
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => location.hash)).toMatch(/^#\/year\/\d{4}$/);
});

test("メニュー（131）: 同じ画面へ行く入口の名前は1つ", async ({ page }) => {
  await corridor(page);
  await page.locator("#school-menu-open").click();
  const label = (sel) => page.locator(sel).innerText();
  expect(await label("#school-year")).toBe("その年の音楽");
  expect(await label("#school-today")).toBe("今日の時間割");
  expect(await label("#school-news")).toBe("校内News");
  expect(await label("#school-rock")).toBe("ロックの街めぐり");
  expect(await label("#school-handbook")).toBe("生徒手帳");
  expect(await label("#school-log")).toBe("不具合の記録");
  expect(await label("#school-about")).toBe("この学校について");
});
