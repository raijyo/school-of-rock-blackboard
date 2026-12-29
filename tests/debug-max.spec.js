// 指示書 070 の確認: デバッグの合言葉で、持ち物も謎解きも全部終わった状態になる。「謎だけ最初から」「全部そろえる」「やめる」。
// 第2章と校長室の中身を残さない: 写真・トレース・動画を撮らず、終わる前にページを閉じる。確かめは数と記録の値で行う。
// 合言葉はテスト用の別の言葉を使う（本物の合言葉は、リポジトリのどこにも書かない）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const M = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "mystery.json"), "utf8"));
const M2 = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "mystery2.json"), "utf8"));
const TRIVIA = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "trivia.json"), "utf8"));
const GRAPH = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "graph.json"), "utf8"));
const HEART = GRAPH.nodes[0];

test.use({ trace: "off", screenshot: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.route("**/data/debug.json*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: testDebugJson(WORD) }));
  await page.addInitScript((h) => {
    try {
      if (!sessionStorage.getItem("m070")) {
        localStorage.clear();
        sessionStorage.setItem("m070", "1");
        localStorage.setItem("hearts", JSON.stringify({ v: 1, hearts: [h] })); // ハートはデバッグで変わらない
      }
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* よい */ }
  }, { id: HEART.id, name: HEART.name, ja: HEART.ja || "" });
});
test.afterEach(async ({ page }, testInfo) => {
  await page.close().catch(() => {});
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

const WORD = "テスト用の、べつの言葉";
function testDebugJson(word) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.pbkdf2Sync(Buffer.from(word.trim().normalize("NFKC"), "utf8"), salt, 1000, 32, "sha256").toString("hex");
  return JSON.stringify({ salt: salt.toString("hex"), iterations: 1000, hash });
}
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());
const ready = (page) => page.evaluate(() => !!(window.Mystery && window.Mystery.ready() && window.Items && window.Items.ready() && window.Mystery2 && window.Mystery2.ready()));
async function corridor(page) {
  await page.goto("about:blank");
  await page.goto("index.html#/");
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect.poll(() => ready(page), { timeout: 15_000 }).toBe(true);
  await page.waitForTimeout(300);
}
async function press(page, id) {
  const t = (await page.evaluate(() => window.School._touchables())).find((q) => q.id === id);
  expect(t, `${id} が押せる`).toBeTruthy();
  if (t.world != null) { await page.evaluate((x) => window.School._look(x), t.world); await page.waitForTimeout(250); }
  await page.evaluate(() => { for (const x of document.querySelectorAll("#school-overlay .tap-say")) x.remove(); });
  return page.evaluate((x) => window.School._fire(x), id);
}
async function enterWord(page) {
  await page.evaluate(() => { location.hash = "#/about"; });
  await expect(page.locator("#about")).toBeVisible();
  await page.locator(".about-debug-open").click();
  await page.locator(".debug-word").fill(WORD);
  await page.locator(".debug-go").click();
  await expect(page.locator(".debug-msg")).toHaveText("全部のアイテムを入れ、謎も全部解けた状態にしました");
}
// 全部終わった状態か（数と記録の値だけを見る）
async function full(page) {
  return page.evaluate(() => {
    const m1 = window.Mystery._mem(), m2 = window.Mystery2._mem(), I = window.Items, hb = window.__handbook.stats();
    return {
      started1: m1.started, solved1: Object.keys(m1.solved).filter((k) => m1.solved[k]).sort(), opened1: window.Mystery.opened(),
      have1: m1.have.slice().sort(), docs1: m1.docs.slice().sort(), next1: window.Mystery._next().length,
      started2: m2.started, solved2: Object.keys(m2.solved).filter((k) => m2.solved[k]).sort(), opened2: window.Mystery2.opened(),
      have2: m2.have.slice().sort(), docs2: m2.docs.slice().sort(), next2: window.Mystery2._next().length, paths2: (m2.paths || []).length,
      items: I.have().slice().sort(), heard: I.heardCount(), total: I.total(),
      hbItems: hb.items, hbTrivia: hb.trivia, hbSolved: hb.solved, hearts: hb.hearts,
      badge: !!document.getElementById("debug-badge"),
    };
  });
}
const WANT = {
  started1: true, solved1: Object.keys(M.puzzles).sort(), opened1: true,
  have1: M.items.map((x) => x.id).sort(), docs1: Object.keys(M.docs).sort(), next1: 0,
  started2: true, solved2: Object.keys(M2.puzzles).sort(), opened2: true,
  have2: M2.items.map((x) => x.id).sort(), docs2: Object.keys(M2.docs).sort(), next2: 0, paths2: 1,
  items: TRIVIA.items.map((x) => x.id).sort(), heard: TRIVIA.trivia.length, total: TRIVIA.trivia.length,
  hbItems: TRIVIA.items.length, hbTrivia: TRIVIA.trivia.length, hbSolved: Object.keys(M.puzzles).length, hearts: 1,
  badge: true,
};

test("デバッグ（070）: 合言葉で、再読み込みしなくても、持ち物・トリビア・第1章・第2章が全部終わった状態になる。お祝いは1回。再読み込みしても同じ", async ({ page }) => {
  test.skip(!M2.open, "第2章のデータが出ていない");
  test.setTimeout(120_000);
  await corridor(page);
  const celebs = [];
  await page.exposeFunction("__celeb", (t) => celebs.push(t));
  await page.evaluate(() => { const c = window.Touch.celebrate; window.Touch.celebrate = (o) => { window.__celeb(o.text || o.name || ""); return c(o); }; });
  await enterWord(page);
  expect(await full(page)).toEqual(WANT);
  expect(celebs.length, "お祝いはまとめて1回").toBe(1);
  // 廊下: 校長室の扉は開いていて、そのまま入れる（中身は見ない）。終わりの場面は勝手に始まらない
  await page.evaluate(() => { location.hash = "#/"; });
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 15_000 }).toBe("corridor");
  await expect(page.locator(".mys-panel:not([hidden])"), "終わりの場面や校長のお礼は勝手に出ない").toHaveCount(0);
  const door = await press(page, "spot-principal");
  expect(door.buttons).toContain("校長室に入る");
  // ノートに新しい印は残らない
  await expect(page.locator(".mys-note-open")).toBeVisible();
  await expect(page.locator(".mys-note-open.has-new")).toHaveCount(0);
  // 再読み込みしても同じ
  await page.reload();
  await expect.poll(() => ready(page), { timeout: 30_000 }).toBe(true);
  await expect(page.locator("#debug-badge")).toBeVisible({ timeout: 30_000 });
  expect(await full(page)).toEqual(WANT);
});

test("デバッグ（070）: 「謎だけ最初から」で始める前に戻り（デバッグは続く）、「全部そろえる」でまた全部。ハートは変わらない", async ({ page }) => {
  test.skip(!M2.open, "第2章のデータが出ていない");
  test.setTimeout(120_000);
  await corridor(page);
  await enterWord(page);
  await page.locator("#debug-badge .debug-clear").click();
  const c = await page.evaluate(() => ({
    s1: window.Mystery.started(), m1: window.Mystery._mem(), s2: window.Mystery2.started(), m2: window.Mystery2._mem(),
    items: window.Items.have(), heard: window.Items.heardCount(), hearts: window.__handbook.stats().hearts, badge: !!document.getElementById("debug-badge"),
  }));
  expect(c.s1).toBe(false);
  expect(c.m1.have).toEqual([]);
  expect(c.m1.solved).toEqual({});
  expect(c.m1.notes).toEqual([]);
  expect(c.s2).toBe(false);
  expect(c.m2.have).toEqual([]);
  expect(c.m2.solved).toEqual({});
  expect(c.items).toEqual([]);
  expect(c.heard).toBe(0);
  expect(c.hearts).toBe(1);
  expect(c.badge, "デバッグは続く").toBe(true);
  // 初めから解き直せる: 廊下の日誌で第1章が始まる
  await page.evaluate(() => { location.hash = "#/"; });
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 15_000 }).toBe("corridor");
  const d = await press(page, "spot-diary");
  expect(d.text).toContain("校長の日誌 1");
  expect(await page.evaluate(() => window.Mystery.started())).toBe(true);
  // 全部そろえる
  await page.locator("#debug-badge .debug-fill").click();
  expect(await full(page)).toEqual(WANT);
});

test("デバッグ（070）: 「デバッグをやめる」で、途中まで解いていた人の記録が、入れる前とぴったり同じに戻る", async ({ page }) => {
  test.setTimeout(120_000);
  await corridor(page);
  await press(page, "spot-locker"); // 041 のアイテムを1つ持っている
  await press(page, "spot-diary"); // 第1章を始めた
  const KEYS = ["items.v1", "mystery.v1", "mystery2.v1", "hearts"];
  const snap = () => page.evaluate((ks) => Object.fromEntries(ks.map((k) => [k, localStorage.getItem(k)])), KEYS);
  const before = await snap();
  expect(before["mystery.v1"]).toBeTruthy();
  await enterWord(page);
  expect((await page.evaluate(() => window.Mystery.opened()))).toBe(true);
  await page.locator("#debug-badge .debug-clear").click();
  await page.locator("#debug-badge .debug-fill").click();
  await page.locator("#debug-badge .debug-stop").click();
  await page.waitForLoadState("load");
  await expect.poll(() => ready(page), { timeout: 30_000 }).toBe(true);
  await expect(page.locator("#debug-badge")).toHaveCount(0);
  expect(await snap()).toEqual(before);
});
