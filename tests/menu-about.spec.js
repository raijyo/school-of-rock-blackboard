// 指示書 051 の確認: メニューの「一覧で選ぶ」をやめ、「このサイトについて」を足す。リクエスト箱を廊下と職員室に置く
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");
const { mockDB } = require("./mock-db");

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("m051")) { localStorage.clear(); sessionStorage.setItem("m051", "1"); }
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* 使えなくてもよい */ }
  });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
async function shot(page, testInfo, name, full = false) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `${name}.png`), scale: "css", fullPage: full });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());
const touchables = (page) => page.evaluate(() => window.School._touchables());
const listOf = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("school.requests") || "[]"));
async function tap(page, testInfo, x, y) {
  if (testInfo.project.use.hasTouch) await page.touchscreen.tap(Math.round(x), Math.round(y));
  else await page.mouse.click(Math.round(x), Math.round(y));
}
async function corridor(page, hash = "#/") {
  await page.goto("about:blank");
  await page.goto(`index.html${hash}`);
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(300);
}
// 右上の段のボタンが重ならない
async function topRowOK(page, label) {
  const over = await page.evaluate(() => {
    const bs = [...document.querySelectorAll("#school-top > button")].filter((b) => b.offsetParent).map((b) => ({ t: b.textContent.trim(), r: b.getBoundingClientRect() }));
    const out = [];
    for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
      const a = bs[i].r, b = bs[j].r;
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) out.push(`${bs[i].t}×${bs[j].t}`);
    }
    if (bs.some((b) => b.r.right > innerWidth + 1 || b.r.left < -1)) out.push("画面の外");
    return out;
  });
  expect(over, `${label}: 右上の段が重ならない`).toEqual([]);
}
// 廊下の押せるものを画面の中に入れて、指で押す
async function pressTouchable(page, testInfo, id) {
  let t = (await touchables(page)).find((q) => q.id === id);
  expect(t, `${id} が押せるもの`).toBeTruthy();
  if (t.world != null) { await page.evaluate((x) => window.School._look(x), t.world); await page.waitForTimeout(300); t = (await touchables(page)).find((q) => q.id === id); }
  const free = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return !!e && e.id === "school-canvas"; }, [t.x, t.y]);
  expect(free, `${id}: 上に何も重なっていない`).toBe(true);
  await tap(page, testInfo, t.x, t.y);
}

test("メニュー（051）: 「一覧で選ぶ」がなく「このサイトについて」がある。右上の段は、係の端末でも重ならない", async ({ page }, testInfo) => {
  await corridor(page);
  await topRowOK(page, "ふつうの端末");
  await page.locator("#school-menu-open").click();
  await expect(page.locator("#school-list")).toHaveCount(0);
  await expect(page.locator("#school-about")).toBeVisible();
  await shot(page, testInfo, "051_メニュー");
  await page.goto("index.html#/request-on");
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect(page.locator("#school-top .requests-open")).toBeVisible();
  await topRowOK(page, "係の端末");
});

test("このサイトについて（051）: メニューから開き、場所のリンクが全部、行き先に着き、戻るで戻る。数はデータから", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await corridor(page);
  await page.locator("#school-menu-open").click();
  await page.locator("#school-about").click();
  await expect(page.locator("#about")).toBeVisible();
  expect(await page.evaluate(() => location.hash)).toBe("#/about");
  await expect(page.locator(".about-count")).toContainText(/\d+ 組/);
  const text = await page.locator("#about-body").innerText();
  for (const w of ["影響", "似ている", "同じバンド", "最初のディスク", "Wikidata", "MusicBrainz", "ListenBrainz", "Wikipedia", "Wikimedia Commons", "この端末", "解説・聴く・ハート"]) expect(text, w).toContain(w);
  expect(text, "端末に合う操作を先に書く").toContain(testInfo.project.use.hasTouch ? "操作（スマホ・タブレット）" : "操作（パソコン）");
  await shot(page, testInfo, "051_このサイトについて");
  await shot(page, testInfo, "051_このサイトについて_全体", true);
  // 「← 戻る」で廊下へ
  await page.locator("#about-back").click();
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 15_000 }).toBe("corridor");
  // 場所のリンク
  const visible = {
    "#/": async () => expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor"),
    "#/jp/": async () => expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor"),
    "#/room/rock/": async () => expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 }),
    "#/staff/": async () => expect.poll(() => page.evaluate(() => window.School && window.School._staff && window.School._staff().scene), { timeout: 30_000 }).toBe("staff"),
    "#/music/": async () => expect(page.locator("#music")).toBeVisible({ timeout: 30_000 }),
    "#/career": async () => expect(page.locator("#career")).toBeVisible({ timeout: 30_000 }),
    "#/news": async () => expect(page.locator("#news")).toBeVisible({ timeout: 30_000 }),
  };
  const links = await page.evaluate(() => { location.hash = "#/about"; return null; }).then(() => page.locator("#about-body a[href^='#']").evaluateAll((as) => as.map((a) => a.getAttribute("href"))));
  expect(links.sort()).toEqual(Object.keys(visible).sort());
  for (const href of Object.keys(visible)) {
    await page.goto("index.html#/about");
    await expect(page.locator("#about")).toBeVisible({ timeout: 30_000 });
    await page.locator(`#about-body a[href="${href}"]`).click();
    await visible[href]();
    await expect(page.locator("#about")).toBeHidden();
    await page.goBack();
    await expect(page.locator("#about")).toBeVisible({ timeout: 15_000 });
  }
});

test("このサイトについて（051）: いちばん下で、リクエスト係の端末にでき、やめることもできる", async ({ page }) => {
  await page.goto("index.html#/about");
  const b = page.locator(".about-requester");
  await expect(b).toHaveText("リクエスト係の端末にする");
  await b.click();
  await expect(page.locator(".toast")).toHaveText("この端末でリクエストできるようにしました");
  expect(await page.evaluate(() => localStorage.getItem("school.requester"))).toBe("1");
  await expect(b).toHaveText("係をやめる");
  await b.click();
  expect(await page.evaluate(() => localStorage.getItem("school.requester"))).toBeNull();
  await expect(b).toHaveText("リクエスト係の端末にする");
});

test("リクエスト箱（051）: 係の端末で、廊下の箱を押す → 名前を入れる → 一覧に入る → 送る画面が開く、までを指だけでできる", async ({ page, context }, testInfo) => {
  await mockDB(page);
  await context.route("https://github.com/**", (r) => r.fulfill({ contentType: "text/html", body: "<title>GitHub</title>" }));
  await page.goto("index.html#/request-on");
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await pressTouchable(page, testInfo, "reqbox");
  await expect(page.locator("#requests")).toBeVisible({ timeout: 8000 });
  await expect(page.locator("#requests .requests-lead")).toContainText("聴きたいアーティストの名前を入れてください");
  await shot(page, testInfo, "051_リクエスト箱_係");
  const inp = page.locator("#requests .requests-input");
  await inp.click();
  await inp.fill("Mira Testwood");
  await page.locator("#requests .requests-add").click();
  await expect(page.locator("#search-sheet .sheet-msg")).toContainText("は、まだ黒板にいません。足す候補に入れました", { timeout: 10_000 });
  expect((await listOf(page)).map((x) => x.qid)).toEqual(["Q9000003"]);
  await page.locator("#search-sheet .sheet-close").click();
  await expect(page.locator("#requests .requests-list")).toContainText("Mira Testwood");
  await expect(page.locator("#requests .requests-need")).toContainText("まだ GitHub に送っていない人が 1人");
  await expect(page.locator("#school-top .requests-count")).toHaveText(" 1");
  await shot(page, testInfo, "051_リクエスト箱_入れた");
  const [pop] = await Promise.all([page.waitForEvent("popup"), page.locator("#requests a.requests-go").click()]);
  expect(pop.url()).toContain("https://github.com/raijyo/school-of-rock-blackboard/issues/new");
});

test("リクエスト箱（051）: 係でない端末では、箱を押すと案内が出て、リクエストは入らない。「探す」で探す欄が開く", async ({ page }, testInfo) => {
  await corridor(page);
  await pressTouchable(page, testInfo, "reqbox");
  const say = page.locator("#school-overlay .tap-say");
  await expect(say).toContainText("リクエストは係だけが送れます。黒板にいる人は「探す」で見つかります", { timeout: 8000 });
  await expect(page.locator("#requests")).toBeHidden();
  expect(await listOf(page)).toEqual([]);
  await shot(page, testInfo, "051_リクエスト箱_係でない");
  await say.locator("button", { hasText: "探す" }).click();
  await expect(page.locator("#hall-search")).toBeVisible();
});

test("リクエスト箱（051）: 職員室にもあり、係の端末では一覧が開き、係でない端末では案内が出る", async ({ page }, testInfo) => {
  await page.goto("index.html#/staff/");
  await expect.poll(() => page.evaluate(() => window.School && window.School._staff && window.School._staff().scene), { timeout: 30_000 }).toBe("staff");
  await page.waitForTimeout(400);
  await pressTouchable(page, testInfo, "s-reqbox");
  await expect(page.locator("#school-overlay .tap-say")).toContainText("リクエストは係だけが送れます", { timeout: 8000 });
  await shot(page, testInfo, "051_職員室のリクエスト箱");
  await page.evaluate(() => { localStorage.setItem("school.requester", "1"); });
  await page.reload();
  await expect.poll(() => page.evaluate(() => window.School && window.School._staff && window.School._staff().scene), { timeout: 30_000 }).toBe("staff");
  await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelectorAll("#school-overlay .tap-say").forEach((e) => e.remove()));
  await pressTouchable(page, testInfo, "s-reqbox");
  await expect(page.locator("#requests")).toBeVisible({ timeout: 8000 });
  await expect(page.locator("#requests .requests-input")).toBeVisible();
});
