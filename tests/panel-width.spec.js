// 指示書 060 の確認: パソコンでは、解説（右の横に出る形）の左の端をつかんで幅を変えられる。幅は端末に残る
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try { if (!sessionStorage.getItem("pw060")) { localStorage.clear(); sessionStorage.setItem("pw060", "1"); } } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
async function shot(page, testInfo, name) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${name}.png`), scale: "css" });
}
async function openRoom(page, hash = "#/room/rock") {
  await page.goto("about:blank");
  await page.goto(`index.html${hash}`);
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => page.locator("#nodes g.node:not(.hidden)").count(), { timeout: 30_000 }).toBeGreaterThan(3);
  await page.waitForTimeout(800);
}
// 黒板に出ている人を n 人目から選んで、解説を開く
async function selectNth(page, n = 0) {
  const id = await page.evaluate((n) => [...document.querySelectorAll("#nodes g.node:not(.hidden)")].map((g) => g.dataset.id)[n], n);
  await page.evaluate((id) => window.__board.select(id), id);
  await expect(page.locator("#panel")).toBeVisible();
  await page.waitForTimeout(700);
  return id;
}
const panelW = (page) => page.locator("#panel").evaluate((e) => Math.round(e.getBoundingClientRect().width));
const gripBox = (page) => page.locator("#panel-grip").boundingBox();
// 選んでいる人の顔と名前が、解説に重なっていないか
const covered = (page, id) => page.evaluate((id) => {
  const g = [...document.querySelectorAll("#nodes g.node")].find((x) => x.dataset.id === id);
  if (!g) return true;
  const rs = [g.querySelector("circle.ring"), g.querySelector("text.name")].filter(Boolean).map((e) => e.getBoundingClientRect());
  const box = { left: Math.min(...rs.map((r) => r.left)), right: Math.max(...rs.map((r) => r.right)), top: Math.min(...rs.map((r) => r.top)), bottom: Math.max(...rs.map((r) => r.bottom)) };
  const p = document.getElementById("panel").getBoundingClientRect();
  return p.right > box.left && p.left < box.right && p.bottom > box.top && p.top < box.bottom;
}, id);
async function dragGrip(page, dx) {
  const b = await gripBox(page);
  const x = b.x + b.width / 2, y = b.y + b.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let k = 1; k <= 8; k++) await page.mouse.move(x + (dx * k) / 8, y);
  await page.mouse.up();
  await page.waitForTimeout(500);
}

for (const [w, h] of [[1280, 800], [1920, 1080]]) {
  test(`解説の幅（060）: ${w}×${h} で、つまみを動かすと幅が変わり、範囲の端で止まり、ダブルクリックで戻る。選び直しても読み込み直しても残る`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "PC", "パソコンだけ");
    test.setTimeout(120_000);
    await page.setViewportSize({ width: w, height: h });
    await openRoom(page);
    const id = await selectNth(page, 0);
    expect(await panelW(page), "はじめは 380px").toBe(380);
    const g = await gripBox(page);
    expect(g && g.width, "つかめる幅は 10px 以上").toBeGreaterThanOrEqual(10);
    expect(await page.locator("#panel-grip").evaluate((e) => getComputedStyle(e).cursor), "左右の矢印のカーソル").toBe("ew-resize");
    // 選ばれる文字がない（つかんで動かしても文字が選ばれない）
    const view0 = await page.evaluate(() => document.querySelector("#viewport") && document.querySelector("#viewport").getAttribute("transform"));
    await dragGrip(page, -200);
    expect(await panelW(page), "左へ 200px 動かすと 580px").toBeGreaterThanOrEqual(570);
    expect(await page.evaluate(() => String(window.getSelection())), "文字が選ばれない").toBe("");
    expect(await covered(page, id), "広げても、選んでいる人の顔と名前が隠れない").toBe(false);
    await shot(page, testInfo, `060_広げた_${w}`);
    // 広いほうの端: 画面の 70% と、黒板側に 320px
    await dragGrip(page, -3000);
    const max = Math.round(Math.min(w * 0.7, w - 320));
    expect(Math.abs((await panelW(page)) - max), `広いほうは ${max}px で止まる`).toBeLessThanOrEqual(1);
    expect(await covered(page, id), "いちばん広くしても、顔と名前が隠れない").toBe(false);
    // 狭いほうの端
    await dragGrip(page, 3000);
    expect(await panelW(page), "狭いほうは 300px で止まる").toBe(300);
    // 別の人を選んでも残る
    await dragGrip(page, -120);
    const kept = await panelW(page);
    expect(kept).toBeGreaterThan(400);
    await selectNth(page, 2);
    expect(await panelW(page), "別の人を選んでも同じ幅").toBe(kept);
    // 読み込み直しても残る
    await page.reload();
    await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => page.locator("#nodes g.node:not(.hidden)").count(), { timeout: 30_000 }).toBeGreaterThan(3);
    await page.waitForTimeout(800);
    await selectNth(page, 1);
    expect(await panelW(page), "読み込み直しても同じ幅").toBe(kept);
    // ダブルクリックで元の幅
    const b = await gripBox(page);
    await page.mouse.dblclick(b.x + b.width / 2, b.y + b.height / 2);
    await page.waitForTimeout(300);
    expect(await panelW(page), "ダブルクリックで 380px").toBe(380);
    // キーボード: つまみを選んで左右の矢印
    await page.locator("#panel-grip").focus();
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    expect(await panelW(page), "← で広がる").toBe(420);
    expect(await page.locator("#panel-grip").getAttribute("aria-valuenow")).toBe("420");
    await page.keyboard.press("ArrowRight");
    expect(await panelW(page), "→ で狭まる").toBe(400);
    console.log(`PANELW ${w}x${h} max=${max} kept=${kept} view0=${view0 ? "あり" : "なし"}`);
  });
}

test("解説の幅（060）: 窓を小さくしたら、決めた幅を範囲に収める", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "パソコンだけ");
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await openRoom(page);
  await selectNth(page, 0);
  await dragGrip(page, -3000);
  expect(await panelW(page)).toBe(Math.round(1920 * 0.7));
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.waitForTimeout(500);
  expect(await panelW(page), "1000px の画面では 680px まで").toBe(680);
});

test("解説の幅（060）: スマホではつまみが出ず、解説は今までどおり下から出る", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "スマホだけ");
  await openRoom(page);
  await selectNth(page, 0);
  await expect(page.locator("#panel-grip")).toBeHidden();
  // 黒板の枠の内側いっぱいの幅で、下に付いている（今までどおり）
  const g = await page.locator("#panel").evaluate((e) => { const r = e.getBoundingClientRect(), o = e.offsetParent.getBoundingClientRect(), c = e.offsetParent;
    return { w: r.width, inner: c.clientWidth, bottom: r.bottom, pb: o.top + c.clientTop + c.clientHeight }; });
  expect(Math.abs(g.w - g.inner), "黒板の幅いっぱい").toBeLessThanOrEqual(1);
  expect(Math.abs(g.bottom - g.pb), "下に付いている").toBeLessThanOrEqual(1);
});
