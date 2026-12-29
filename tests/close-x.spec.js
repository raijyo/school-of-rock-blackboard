// 指示書 054 の確認: 上に重なって出るものに、右上の同じ形の「×」があり、押すと消えて後ろは反応しない。
// 今までの消し方も動く。黒板を開いただけで、スマホには長押し、PC には右クリックの案内が見える
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("x054")) { localStorage.clear(); sessionStorage.setItem("x054", "1"); }
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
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
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());
async function corridor(page, hash = "#/") {
  await page.goto("about:blank");
  await page.goto(`index.html${hash}`);
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect.poll(() => page.evaluate(() => !!(window.Items && window.Items.ready())), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(300);
}
// 「×」の形と場所: 右上、44×44 以上、画面の中、文字やボタンに重ならない
async function checkX(page, sel, label) {
  const g = await page.evaluate((sel) => {
    const box = document.querySelector(sel);
    if (!box) return null;
    const x = box.querySelector(".pop-x");
    if (!x) return { none: true };
    const b = box.getBoundingClientRect(), r = x.getBoundingClientRect();
    const others = [...box.querySelectorAll("*")].filter((e) => e !== x && !x.contains(e) && e.children.length === 0 && (e.textContent || "").trim() && getComputedStyle(e).visibility !== "hidden" && e.getBoundingClientRect().width > 0);
    const over = others.filter((e) => { const q = e.getBoundingClientRect(); return q.left < r.right - 1 && q.right > r.left + 1 && q.top < r.bottom - 1 && q.bottom > r.top + 1; }).map((e) => e.textContent.trim().slice(0, 20));
    return { w: x.offsetWidth, h: x.offsetHeight, right: Math.abs(b.right - r.right), top: Math.abs(b.top - r.top), inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5, over, label: x.getAttribute("aria-label"), at: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom), innerWidth, innerHeight] };
  }, sel);
  expect(g, `${label}: 出ている`).not.toBeNull();
  expect(g.none, `${label}: 「×」がある`).toBeFalsy();
  expect(g.w, `${label}: 押せる幅`).toBeGreaterThanOrEqual(44);
  expect(g.h, `${label}: 押せる高さ`).toBeGreaterThanOrEqual(44);
  expect(g.right, `${label}: 右の端`).toBeLessThan(12);
  expect(g.top, `${label}: 上の端`).toBeLessThan(12);
  expect(g.inView, `${label}: 画面の中 ${JSON.stringify(g.at)}`).toBe(true);
  expect(g.over, `${label}: 文字に重ならない`).toEqual([]);
  expect(g.label).toMatch(/閉じる/);
}
const clickX = (page, sel) => page.locator(`${sel} .pop-x`).first().click();

test("「×」（054）: 廊下の短い言葉・長い言葉・ボタン付きの言葉に「×」があり、押すと消え、床は押されない", async ({ page }, testInfo) => {
  await corridor(page);
  const all = await page.evaluate(() => window.School._touchables());
  const say = "#school-overlay .touch-layer > .tap-say";
  let k = 0;
  for (const t of all.filter((q) => q.id.startsWith("spot-") || q.id.startsWith("npc-")).slice(0, 8)) {
    // 押した物が画面の中にあるとき（歩いて近づいてから出る）と同じにする
    if (t.world != null) { await page.evaluate((x) => window.School._look(x), t.world); await page.waitForTimeout(150); }
    await page.evaluate((id) => window.School._fire(id), t.id);
    if (!(await page.locator(say).count())) continue;
    const cls = await page.locator(say).getAttribute("class");
    await checkX(page, say, `${t.id}（${cls}）`);
    if (k < 3) await shot(page, testInfo, `054_廊下の言葉_${k}`);
    const me0 = (await dbg(page)).me, n0 = (await page.evaluate(() => window.School._touchLog())).length;
    await clickX(page, say);
    await expect(page.locator(say)).toHaveCount(0);
    await page.waitForTimeout(400);
    const me1 = (await dbg(page)).me, n1 = (await page.evaluate(() => window.School._touchLog())).length;
    expect(Math.hypot(me1.tx - me0.tx, me1.ty - me0.ty), `${t.id}: 「×」で歩き出さない`).toBeLessThan(1);
    expect(n1, `${t.id}: 「×」で後ろの物は反応しない`).toBe(n0);
    k++;
  }
  expect(k, "確かめた言葉の数").toBeGreaterThan(2);
  // 時間がたてば今までどおり消える
  await page.evaluate((id) => window.School._fire(id), all.find((q) => q.id.startsWith("spot-")).id);
  await expect(page.locator(say)).toHaveCount(1);
  await expect(page.locator(say)).toHaveCount(0, { timeout: 25_000 });
});

test("「×」（054）: 教室の名札と日直、職員室の先生のメニューに「×」があり、押すと消える", async ({ page }, testInfo) => {
  await corridor(page);
  await page.evaluate(() => window.School.enterClassroom("rock"));
  await expect.poll(() => page.evaluate(() => window.School._room().phase), { timeout: 20_000 }).not.toBe("zoom");
  await page.evaluate(() => window.School._speed(6));
  await expect.poll(() => page.evaluate(() => window.School._room().phase), { timeout: 20_000 }).toBe("seated");
  await page.evaluate(() => window.School._fire("teacher"));
  await expect(page.locator(".name-tag")).toBeVisible();
  await checkX(page, ".name-tag", "名札");
  await shot(page, testInfo, "054_名札");
  await clickX(page, ".name-tag");
  await expect(page.locator(".name-tag")).toBeHidden();
  expect(await page.evaluate(() => window.School._room().scene), "教室のまま（黒板へ行かない）").toBe("classroom");
  await page.locator(".duty").click();
  await expect(page.locator(".duty-info")).toBeVisible();
  await checkX(page, ".duty-info", "日直");
  await clickX(page, ".duty-info");
  await expect(page.locator(".duty-info")).toHaveCount(0);
  // 職員室
  await page.goto("index.html#/staff/");
  await expect.poll(() => page.evaluate(() => window.School._staff().scene), { timeout: 30_000 }).toBe("staff");
  const s = await page.evaluate(() => window.School._staff());
  await page.evaluate((id) => window.School._fire(id), `t-${s.teachers[0].room}`);
  await expect(page.locator(".staff-menu")).toBeVisible();
  await checkX(page, ".staff-menu", "先生のメニュー");
  await shot(page, testInfo, "054_先生のメニュー");
  await clickX(page, ".staff-menu");
  await expect(page.locator(".staff-menu")).toBeHidden();
  expect((await page.evaluate(() => window.School._staff())).scene, "職員室のまま").toBe("staff");
});

test("「×」（054）: 持ち物・謎解き・ハート・リクエスト・検索の窓の「×」が同じ形で、Esc でも閉じる", async ({ page }, testInfo) => {
  await corridor(page);
  await page.locator("#items-open").click();
  await expect(page.locator(".items-panel")).toBeVisible();
  await checkX(page, ".items-panel", "持ち物");
  await shot(page, testInfo, "054_持ち物");
  await clickX(page, ".items-panel");
  await expect(page.locator(".items-panel")).toBeHidden();
  // PC は今までどおり Esc でも閉じる（スマホにはキーがない）
  if (!testInfo.project.use.hasTouch) {
    await page.locator("#items-open").click();
    await expect(page.locator(".items-panel")).toBeVisible();
    await page.locator(".items-panel .items-tab").first().focus();
    await page.keyboard.press("Escape");
    await expect(page.locator(".items-panel")).toBeHidden();
  }
});

test("黒板（054）: 開いただけで長押し（PC は右クリック）の案内が見え、そのとおりのメニューが開き、メニューと解説に「×」がある", async ({ page }, testInfo) => {
  await page.goto("index.html#/room/rock/");
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => page.locator("#nodes g.node:not(.hidden)").count(), { timeout: 30_000 }).toBeGreaterThan(3);
  await page.waitForTimeout(1200);
  const touch = !!testInfo.project.use.hasTouch;
  const hint = page.locator("#press-hint");
  await expect(hint).toBeVisible();
  await expect(hint).toHaveText(touch ? "長押しで 解説・聴く・ハート" : "右クリックで 解説・聴く・ハート");
  // 真ん中の人を選ぶと、選んだ人の「解説」のボタンと案内
  const center = await page.evaluate(() => {
    const g = document.querySelector("#nodes g.node.center") || document.querySelector("#nodes g.node:not(.hidden)");
    const r = g.querySelector("circle.ring").getBoundingClientRect();
    return { id: g.dataset.id, x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  if (touch) await page.touchscreen.tap(center.x, center.y); else await page.mouse.click(center.x, center.y);
  await expect(page.locator("#sides")).toBeVisible();
  await expect(page.locator("#sides .side-deep")).toBeVisible();
  await expect(page.locator("#sides .press-hint-sel")).toHaveText(touch ? "長押しで 解説・聴く・ハート" : "右クリックで 解説・聴く・ハート");
  await shot(page, testInfo, "054_黒板の案内");
  // 書いてあるとおりのメニューが開く
  await page.waitForTimeout(900);
  const p = await page.evaluate((id) => {
    const g = [...document.querySelectorAll("#nodes g.node")].find((x) => x.dataset.id === id);
    const r = g.querySelector("circle.ring").getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  }, center.id);
  if (touch) {
    const cdp = await page.context().newCDPSession(page);
    const pt = [{ x: p.x, y: p.y, id: 0, radiusX: 2, radiusY: 2, force: 1 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt });
    await page.waitForTimeout(800);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else await page.mouse.click(p.x, p.y, { button: "right" });
  const menu = page.locator("#node-menu");
  await expect(menu).toBeVisible();
  const words = await menu.locator(".nm-btn").allTextContents();
  expect(words.join(" "), "解説").toContain("解説");
  expect(words.join(" "), "聴く").toContain("聴く");
  expect(words.join(" "), "ハート").toContain("ハート");
  await checkX(page, "#node-menu", "黒板のメニュー");
  await shot(page, testInfo, "054_黒板のメニュー");
  await clickX(page, "#node-menu");
  await expect(menu).toBeHidden();
  // 選んだ人の「解説」のボタンで解説が開き、その「×」で閉じる
  await page.locator("#sides .side-deep").click();
  await expect(page.locator("#panel")).toBeVisible();
  await expect(page.locator("#panel-close")).toHaveClass(/pop-x/);
  await page.locator("#panel-close").click();
  await expect(page.locator("#panel")).toBeHidden();
});
