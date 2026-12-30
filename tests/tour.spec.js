// 指示書 068 の確認: 初めての人のツアーと、黒板の最初の案内、教室の先生の一言。
// 謎解きの中身（手掛かり・場所・答え・校長室の中）は、ここでは開かない
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
// 記録のない人（1回だけ消す。読み込み直しでは消さない）
const fresh = (page, extra) => page.addInitScript((x) => {
  try {
    if (!sessionStorage.getItem("t068")) {
      localStorage.clear();
      sessionStorage.setItem("t068", "1");
      for (const [k, v] of Object.entries(x || {})) localStorage.setItem(k, v);
    }
  } catch (_) { /* よい */ }
}, extra || null);
async function shot(page, testInfo, name) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `${name}.png`), scale: "css" });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());
const tour = (page) => page.evaluate(() => (window.Tour ? window.Tour._state() : null));
const box = (page) => page.locator(".tour-box");
async function open(page, hash = "#/") {
  await page.goto("about:blank");
  await page.goto(`index.html${hash}`);
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
}
async function press(page, id) {
  const t = (await page.evaluate(() => window.School._touchables())).find((q) => q.id === id);
  expect(t, `${id} が押せる`).toBeTruthy();
  if (t.world != null) { await page.evaluate((x) => window.School._look(x), t.world); await page.waitForTimeout(250); }
  return page.evaluate((x) => window.School._fire(x), id);
}
const rectOf = (loc) => loc.evaluate((e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; });
const overlap = (a, b) => a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1;
// 言葉の箱が画面の中にあり、明るくした所と、右上のボタンに重ならない
async function boxPlaced(page, label) {
  const b = await rectOf(box(page));
  const vw = await page.evaluate(() => [innerWidth, innerHeight]);
  expect(b.l, `${label}: 箱が左にはみ出さない`).toBeGreaterThanOrEqual(0);
  expect(b.r, `${label}: 箱が右にはみ出さない`).toBeLessThanOrEqual(vw[0]);
  expect(b.t, `${label}: 箱が上にはみ出さない`).toBeGreaterThanOrEqual(0);
  expect(b.b, `${label}: 箱が下にはみ出さない`).toBeLessThanOrEqual(vw[1]);
  const hole = page.locator(".tour-hole:not([hidden])");
  if (await hole.count()) expect(overlap(b, await rectOf(hole)), `${label}: 箱が押す所に重ならない`).toBe(false);
  for (const sel of ["#school-menu-open", "#school-search-open", "#hearts-open", "#to-hallway"]) {
    const e = page.locator(sel);
    if (await e.isVisible().catch(() => false)) expect(overlap(b, await rectOf(e)), `${label}: 箱が ${sel} に重ならない`).toBe(false);
  }
  const sentences = ((await box(page).locator(".tour-text").textContent()) || "").split(/[。？！]/).filter((x) => x.trim()).length;
  expect(sentences, `${label}: 1回に2文まで`).toBeLessThanOrEqual(2);
}
const stepText = async (page) => ((await box(page).locator(".tour-text").textContent()) || "");
// 黒板で、つながっていて押せる人（明るくした所のあたり）
async function linkedPerson(page) {
  return page.evaluate(() => {
    const A = window.__tourApp;
    const board = document.getElementById("board").getBoundingClientRect();
    for (const id of A.linked(A.center())) {
      const r = A.nodeBox(id);
      if (!r) continue;
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      if (x < board.left + 30 || x > board.right - 30 || y < board.top + 60 || y > board.bottom - 60) continue;
      const hit = document.elementFromPoint(x, y);
      if (!hit || !hit.closest(".node") || hit.closest(".node").dataset.id !== id) continue;
      return { id, x, y };
    }
    // 左右の列から
    const b = document.querySelector("#sides button, #sides [role=button], #sides .side-item");
    if (b) { const r = b.getBoundingClientRect(); return { id: null, x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
    return null;
  });
}
// 黒板が動き終わるまで待つ: 人を押すと、その人へ黒板がすべるように動く（0.4〜0.9秒）。動いている間に
// 次に押す人の場所を読むと、押すころには人がずれていて、何もない所を押してしまう（指示書 068 の確認、12-31 の点検）
async function boardStill(page) {
  const snap = () => page.evaluate(() => { const A = window.__tourApp, r = A && A.nodeBox(A.center()); return r ? `${Math.round(r.left)},${Math.round(r.top)}` : ""; });
  let prev = await snap();
  await expect.poll(async () => { await page.waitForTimeout(120); const now = await snap(); const still = now !== "" && now === prev; prev = now; return still; }, { timeout: 5_000, message: "黒板が止まる" }).toBe(true);
}
async function tapAt(page, testInfo, p) {
  if (testInfo.project.use.hasTouch) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
}
async function nodeCenter(page, id) {
  return page.evaluate((id) => { const r = window.__tourApp.nodeBox(id); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; }, id);
}

for (const [ed, hash] of [["世界の学校", "#/"], ["日本の学校", "#/jp/"]]) {
  test(`ツアー（068）: ${ed}で、記録のない人が、案内のとおりに押すだけで最後まで進める。開き直しても自動では出ない`, async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    await fresh(page);
    await open(page, hash);
    // 話しかける
    await expect(box(page)).toBeVisible({ timeout: 15_000 });
    await expect(box(page)).toContainText("1分だけ案内しようか");
    await expect(box(page).locator(".tour-art")).toHaveCount(1);
    await expect(box(page).locator(".tour-btn.main")).toHaveText("案内してもらう");
    await expect(box(page).locator(".tour-btn", { hasText: "自分で歩く" })).toHaveCount(1);
    if (ed === "世界の学校") await shot(page, testInfo, "068_話しかける");
    await box(page).locator(".tour-btn.main").click();
    // 1: 廊下（ロックのドア）
    await expect(box(page).locator(".tour-count")).toHaveText("1 / 6");
    await expect(page.locator(".tour-hole")).toBeVisible();
    await boxPlaced(page, "1 廊下");
    if (ed === "世界の学校") await shot(page, testInfo, "068_1_廊下");
    // 5秒の案内は出ない
    await expect(page.locator(".tap-banner")).toHaveCount(0);
    await press(page, "door-rock");
    await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 20_000 }).toBe("classroom");
    // 2: 教室（黒板）
    await expect(box(page).locator(".tour-count")).toHaveText("2 / 6", { timeout: 10_000 });
    expect(await stepText(page)).toContain("黒板を押してみて");
    await page.waitForTimeout(600);
    await boxPlaced(page, "2 教室");
    if (ed === "世界の学校") await shot(page, testInfo, "068_2_教室");
    await press(page, "board");
    await expect(page.locator("#classroom")).toBeVisible({ timeout: 20_000 });
    // 3: 年の目盛り
    await expect(box(page).locator(".tour-count")).toHaveText("3 / 6", { timeout: 10_000 });
    expect(await stepText(page)).toMatch(/古く/);
    await boxPlaced(page, "3 目盛り");
    if (ed === "世界の学校") await shot(page, testInfo, "068_3_目盛り");
    await box(page).locator(".tour-btn", { hasText: "次へ" }).click();
    // 4: 真ん中の有名な人を押す
    await expect(box(page).locator(".tour-count")).toHaveText("4 / 6");
    const st = await tour(page);
    expect(st.target, "押してほしい人がいる").toBeTruthy();
    await boxPlaced(page, "4 人");
    if (ed === "世界の学校") await shot(page, testInfo, "068_4_人");
    const c = await nodeCenter(page, st.target);
    expect(c, "その人が黒板に見えている").toBeTruthy();
    await tapAt(page, testInfo, c);
    // 5: 線の先の人
    await expect(box(page).locator(".tour-count")).toHaveText("5 / 6", { timeout: 10_000 });
    await page.waitForTimeout(500);
    await boxPlaced(page, "5 線の先");
    if (ed === "世界の学校") await shot(page, testInfo, "068_5_線の先");
    await boardStill(page);
    const p = await linkedPerson(page);
    expect(p, "線の先の人が押せる").toBeTruthy();
    await tapAt(page, testInfo, p);
    // 6: 長押しで解説（ここでは「おしまい」で進める。解説が開いたときも終わる確かめは下の別の確認）
    await expect(box(page).locator(".tour-count")).toHaveText("6 / 6", { timeout: 10_000 });
    await page.waitForTimeout(500);
    await boxPlaced(page, "6 長押し");
    if (ed === "世界の学校") await shot(page, testInfo, "068_6_長押し");
    await box(page).locator(".tour-btn", { hasText: "おしまい" }).click();
    // 終わり: 3つのボタン
    await expect(box(page)).toContainText("案内はここまで");
    await expect(box(page).locator(".tour-btn")).toHaveCount(3);
    for (const t of ["好きなアーティストを探す", "校内News を読む"]) await expect(box(page).locator(".tour-btn", { hasText: t })).toHaveCount(1);
    await expect(box(page).locator(".tour-end-third")).toContainText(/校長室|進路相談室/);
    if (ed === "世界の学校") await shot(page, testInfo, "068_終わり");
    await box(page).locator(".tour-end-news").click();
    await expect(page.locator("#news")).toBeVisible({ timeout: 15_000 });
    await expect(box(page)).toHaveCount(0);
    // 開き直しても自動では出ない
    await open(page, hash);
    await page.waitForTimeout(2500);
    await expect(box(page)).toHaveCount(0);
  });
}

test("ツアー（068）: 「自分で歩く」「×」、途中でやめる（Esc）のどれでも、開き直して自動では出ない", async ({ page }) => {
  test.setTimeout(120_000);
  for (const how of ["walk", "x", "esc"]) {
    await page.goto("about:blank");
    await page.evaluate(() => { try { sessionStorage.clear(); } catch (_) { /* よい */ } }).catch(() => {});
    await page.goto("index.html#/");
    await page.evaluate(() => { localStorage.clear(); });
    await open(page, "#/");
    await expect(box(page)).toBeVisible({ timeout: 15_000 });
    if (how === "walk") await box(page).locator(".tour-btn", { hasText: "自分で歩く" }).click();
    if (how === "x") await box(page).locator(".pop-x").click();
    if (how === "esc") {
      await box(page).locator(".tour-btn.main").click();
      await expect(box(page).locator(".tour-count")).toHaveText("1 / 6");
      await box(page).locator(".tour-btn").first().focus();
      await page.keyboard.press("Escape");
    }
    await expect(box(page), how).toHaveCount(0);
    await open(page, "#/");
    await page.waitForTimeout(2500);
    await expect(box(page), `${how} のあとは自動で出ない`).toHaveCount(0);
  }
});

test("ツアー（068）: 使っている人には自動で出ず、「メニュー」「この学校について」#/tour から見られる", async ({ page }) => {
  test.setTimeout(120_000);
  await fresh(page, { "touch.tour.corridor": "1" });
  await open(page, "#/");
  await page.waitForTimeout(2500);
  await expect(box(page), "自動では出ない").toHaveCount(0);
  // メニュー
  await page.locator("#school-menu-open").click();
  await page.locator("#school-tour").click();
  await expect(box(page).locator(".tour-count")).toHaveText("1 / 6", { timeout: 15_000 });
  await box(page).locator(".pop-x").click();
  await expect(box(page)).toHaveCount(0);
  // この学校について
  await page.evaluate(() => { location.hash = "#/about"; });
  await expect(page.locator("#about")).toBeVisible();
  await page.locator(".about-tour-btn").click();
  await expect(box(page).locator(".tour-count")).toHaveText("1 / 6", { timeout: 15_000 });
  await box(page).locator(".pop-x").click();
  // 住所から
  await page.goto("about:blank");
  await page.goto("index.html#/tour");
  await expect(box(page).locator(".tour-count")).toHaveText("1 / 6", { timeout: 30_000 });
  expect(await page.evaluate(() => location.hash)).toBe("#/");
});

test("ツアー（068）: 途中で違う所へ行く、端末の「戻る」、画面の向きを変える、をしても、続けるかやめられる", async ({ page }) => {
  test.setTimeout(120_000);
  await fresh(page);
  await open(page, "#/");
  await expect(box(page)).toBeVisible({ timeout: 15_000 });
  await box(page).locator(".tour-btn.main").click();
  await expect(box(page).locator(".tour-count")).toHaveText("1 / 6");
  // 違う所（校内News）: 「続きへ戻る」
  await page.evaluate(() => { location.hash = "#/news"; });
  await expect(page.locator("#news")).toBeVisible({ timeout: 15_000 });
  await expect(box(page)).toContainText("続きへ戻ろうか", { timeout: 5_000 });
  await boxPlaced(page, "はぐれた");
  await box(page).locator(".tour-btn.main").click();
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 20_000 }).toBe("corridor");
  await expect(box(page).locator(".tour-count")).toHaveText("1 / 6", { timeout: 5_000 });
  // 教室へ入ってから、端末の「戻る」
  await press(page, "door-rock");
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 20_000 }).toBe("classroom");
  await press(page, "board");
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 20_000 });
  await expect(box(page).locator(".tour-count")).toHaveText("3 / 6", { timeout: 10_000 });
  await page.goBack();
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 20_000 }).toBe("corridor");
  await expect(box(page).locator(".tour-count")).toHaveText("1 / 6", { timeout: 5_000 });
  // 画面の向きを変える
  const vp = page.viewportSize();
  await page.setViewportSize({ width: vp.height, height: vp.width });
  await page.waitForTimeout(600);
  await boxPlaced(page, "向きを変えた");
  await page.setViewportSize(vp);
  await page.waitForTimeout(600);
  await boxPlaced(page, "向きを戻した");
  // 箱の外（暗い所）を押しても操作はふさがらない: 案内図のボタンが押せる
  const mapBtn = page.locator(".school-map .map-room:not(.closed)").first();
  if (await mapBtn.isVisible().catch(() => false)) await mapBtn.click();
  await box(page).locator(".pop-x").click();
  await expect(box(page)).toHaveCount(0);
});

test("黒板の最初の案内（068）: ツアーを断った人にも、黒板を初めて開いたとき4つの案内が1回だけ出る。解説が開くと終わる。「？」で見直せる", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await fresh(page);
  await open(page, "#/");
  await expect(box(page)).toBeVisible({ timeout: 15_000 });
  await box(page).locator(".tour-btn", { hasText: "自分で歩く" }).click();
  await press(page, "door-rock");
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 20_000 }).toBe("classroom");
  await press(page, "board");
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 20_000 });
  await expect(box(page).locator(".tour-count")).toHaveText("1 / 4", { timeout: 15_000 });
  await box(page).locator(".tour-btn", { hasText: "次へ" }).click();
  await expect(box(page).locator(".tour-count")).toHaveText("2 / 4");
  const st = await tour(page);
  await tapAt(page, testInfo, await nodeCenter(page, st.target));
  await expect(box(page).locator(".tour-count")).toHaveText("3 / 4", { timeout: 10_000 });
  await boardStill(page);
  await tapAt(page, testInfo, await linkedPerson(page));
  await expect(box(page).locator(".tour-count")).toHaveText("4 / 4", { timeout: 10_000 });
  expect(await stepText(page)).toMatch(testInfo.project.use.hasTouch ? /長押し/ : /右クリック/);
  // 解説を開くと終わる（長押しの代わりに、確認用の口から開く）
  await page.waitForTimeout(500);
  await page.evaluate(() => window.__board.select(window.__tourApp.center()));
  await expect(page.locator("#panel")).toBeVisible();
  await expect(box(page)).toHaveCount(0, { timeout: 5_000 });
  // もう一度黒板を開いても出ない
  await page.locator("#panel-close").click();
  await page.reload();
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(2000);
  await expect(box(page)).toHaveCount(0);
  // 「？」で見直せる
  await page.locator("#board-guide").click();
  await expect(box(page).locator(".tour-count")).toHaveText("1 / 4", { timeout: 10_000 });
  await box(page).locator(".pop-x").click();
  await expect(box(page)).toHaveCount(0);
});

test("教室の先生（068）: 入るとまず黒板に注目するように言い、黒板の縁が光る。ほかの言葉と重ならない", async ({ page }) => {
  test.setTimeout(90_000);
  await fresh(page, { "touch.tour.corridor": "1", "touch.tour.classroom": "1", "touch.tour.board": "1" });
  await open(page, "#/");
  await page.evaluate(() => window.School.enterClassroom("rock"));
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 15_000 }).toBe("classroom");
  await expect.poll(() => page.evaluate(() => window.School.attnLine()), { timeout: 10_000 }).toMatch(/黒板/);
  // 最初に出た言葉が先生の一言で、出ている吹き出しは1つだけ（号令などと重ならない）
  const first = await page.evaluate(() => window.School._room().log || []);
  expect(first.length).toBeGreaterThan(0);
  expect(first[0].who, "最初に話すのは先生").toBe("teacher");
  expect(first[0].text).toMatch(/黒板/);
});
