// 指示書 052 の確認: 廊下で自分を押すと生徒手帳。読んだ解説（10秒以上）とステータス。記録は端末の中だけ
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");
const GRAPH = require("./graph-data").loadGraph();

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("h052")) { localStorage.clear(); sessionStorage.setItem("h052", "1"); }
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
const touchables = (page) => page.evaluate(() => window.School._touchables());
const stats = (page) => page.evaluate(() => window.__handbook.stats());
async function tap(page, testInfo, x, y) {
  if (testInfo.project.use.hasTouch) await page.touchscreen.tap(Math.round(x), Math.round(y));
  else await page.mouse.click(Math.round(x), Math.round(y));
}
async function corridor(page, hash = "#/") {
  await page.goto("about:blank");
  await page.goto(`index.html${hash}`);
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect.poll(() => page.evaluate(() => !!(window.Items && window.Items.ready())), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(400);
}
// 自分の生徒を、上に何もない所で押す（生徒が通りかかったら待つ）
async function tapMe(page, testInfo) {
  let pt = null;
  for (let k = 0; k < 20 && !pt; k++) {
    const t = (await touchables(page)).find((q) => q.id === "me");
    expect(t, "自分が押せるもの").toBeTruthy();
    for (const [dx, dy] of [[0, 0], [0, -0.25], [0, 0.25]]) {
      const x = t.x + dx * t.w, y = t.y + dy * t.h;
      const ok = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return !!e && e.id === "school-canvas"; }, [x, y]);
      const npc = (await touchables(page)).some((q) => q.id.startsWith("npc-") && Math.abs(q.x - x) < q.w && Math.abs(q.y - y) < q.h);
      if (ok && !npc) { pt = [x, y]; break; }
    }
    if (!pt) await page.waitForTimeout(400);
  }
  expect(pt, "自分の上に何もない").toBeTruthy();
  await tap(page, testInfo, pt[0], pt[1]);
}
const people = GRAPH.nodes.filter((n) => n.rooms && n.rooms.length);

for (const [label, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
  test(`生徒手帳（052）: ${label}の廊下で自分を押すと手帳が開き、閉じると廊下のまま。自分には目印も札もない`, async ({ page }, testInfo) => {
    await corridor(page, hash);
    const me = (await touchables(page)).find((q) => q.id === "me");
    expect(me.mark, "目印なし").toBe(false);
    expect(await page.locator('#school-overlay .tap-mark[data-id="me"], #school-overlay .tap-tag[data-id="me"]').count()).toBe(0);
    await tapMe(page, testInfo);
    await expect(page.locator("#handbook")).toBeVisible({ timeout: 5000 });
    await expect(page.locator("#handbook .hb-grade")).toContainText(/年|卒業生/);
    await expect(page.locator("#handbook .hb-me")).toBeVisible();
    await page.waitForTimeout(600);
    // 自分を押した指が、開いた手帳の中の「教室で絞る」に当たっていない（2026-12-26 の自己点検で見つけた）
    await expect(page.locator("#handbook .hb-room.on"), "開いただけで教室が絞られていない").toHaveCount(0);
    const fit = await page.evaluate(() => { const r = document.querySelector("#handbook").getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5; });
    expect(fit, "手帳が画面の中").toBe(true);
    await shot(page, testInfo, `052_生徒手帳_${label}`);
    await page.locator("#handbook .pop-x").click();
    await expect(page.locator("#handbook")).toBeHidden();
    expect((await dbg(page)).scene).toBe("corridor");
    expect(await page.evaluate(() => location.hash)).toBe(hash);
  });
}

test("生徒手帳（052）: 解説を10秒読むと一覧に入り、すぐ閉じると入らない。開き直しても残る", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("index.html#/room/rock/");
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => page.locator("#nodes g.node:not(.hidden)").count(), { timeout: 30_000 }).toBeGreaterThan(3);
  const ids = await page.locator("#nodes g.node:not(.hidden)").evaluateAll((gs) => gs.slice(0, 2).map((g) => g.dataset.id));
  // すぐ閉じる
  await page.evaluate((id) => window.__board.select(id), ids[1]);
  await expect(page.locator("#panel")).toBeVisible();
  await page.waitForTimeout(2000);
  await page.locator("#panel-close").click();
  await page.waitForTimeout(9500);
  expect((await stats(page)).read, "すぐ閉じた人は入らない").not.toContain(ids[1]);
  // 10秒読む
  await page.evaluate((id) => window.__board.select(id), ids[0]);
  await expect(page.locator("#panel")).toBeVisible();
  await page.waitForTimeout(10_600);
  expect((await stats(page)).read).toContain(ids[0]);
  await page.reload();
  // 教室の枠はデータより先に出ることがある。黒板の人が並ぶ（データを読み終わる）まで待ってから記録を見る
  await expect.poll(async () => page.locator("#nodes g.node:not(.hidden)").count(), { timeout: 30_000 }).toBeGreaterThan(3);
  expect((await stats(page)).read, "開き直しても残る").toContain(ids[0]);
});

test("生徒手帳（052）: 500人読んだ記録でも1秒以内に開き、30人ずつ出る。知らない ID は無視する", async ({ page }) => {
  const ids = people.slice(0, 500).map((n) => n.id);
  await page.addInitScript((ids) => {
    try {
      const p = {}; ids.forEach((id, i) => { p[id] = { at: 1700000000000 + i * 1000, deep: i % 7 === 0 }; });
      p["no-such-person"] = { at: 1800000000000, deep: true };
      localStorage.setItem("school.read", JSON.stringify({ v: 1, people: p, lessons: { "x-lesson": 1700000000000 } }));
    } catch (_) { /* よい */ }
  }, ids);
  await corridor(page);
  const ms = await page.evaluate(() => { const t = performance.now(); window.__handbook.open(); return performance.now() - t; });
  console.log(`HANDBOOK 500人で開くまで ${Math.round(ms)}ms`);
  expect(ms).toBeLessThan(1000);
  await expect(page.locator("#handbook .hb-read")).toHaveCount(30);
  await expect(page.locator("#handbook .hb-more")).toContainText("あと470人");
  await page.locator("#handbook .hb-more").click();
  await expect(page.locator("#handbook .hb-read")).toHaveCount(60);
  expect((await stats(page)).read.length, "知らない ID は数えない").toBe(500);
  // 教室で絞る
  await page.locator("#handbook .hb-room").first().click();
  const room = await page.locator("#handbook .hb-room.on .hb-room-name").textContent();
  const shown = await page.locator("#handbook .hb-read-name small").allTextContents();
  expect(shown.every((t) => t.startsWith(room)), `${room}だけ`).toBe(true);
});

test("生徒手帳（052）: アイテム・トリビア・ハートの数が、持ち物・トリビア帳・ハートと合う。学年が上がるとお祝い", async ({ page }) => {
  await corridor(page);
  const it = await page.evaluate(() => { const I = window.Items; const D = I.data(); I.give(D.items[0].id); I.give(D.items[1].id); return { have: I.have().length, all: D.items.length, heard: I.heardCount(), total: I.total() }; });
  await page.evaluate(() => document.querySelectorAll(".celebrate").forEach((e) => e.remove()));
  const s = await stats(page);
  expect(s.items).toBe(it.have);
  expect(s.trivia).toBe(it.heard);
  const hearts = await page.evaluate(() => { try { const v = JSON.parse(localStorage.getItem("hearts") || "[]"); return (Array.isArray(v) ? v : v.hearts || []).length; } catch (_) { return 0; } });
  expect(s.hearts).toBe(hearts);
  await page.evaluate(() => window.__handbook.open());
  await expect(page.locator("#handbook .hb-stat", { hasText: "アイテム" })).toContainText(`${it.have} / ${it.all}`);
  await expect(page.locator("#handbook .hb-stat", { hasText: "トリビア" })).toContainText(`${it.heard} / ${it.total}`);
  await page.locator("#handbook .pop-x").click();
  // 学年が上がる（5点で2年）: 読んだ人を足していく
  const before = await stats(page);
  const ids = people.slice(0, 8).map((n) => n.id);
  for (const id of ids) await page.evaluate((id) => window.__handbook.mark("artist", id), id);
  const after = await stats(page);
  expect(after.points).toBeGreaterThan(before.points);
  if (after.grade !== before.grade) await expect(page.locator(".celebrate.big")).toHaveCount(1, { timeout: 2000 });
  console.log(`GRADE ${before.club} ${before.grade}（${before.points}点） → ${after.club} ${after.grade}（${after.points}点）`);
});

test("生徒手帳（052）: localStorage が使えなくてもエラーにならず開く。記録を消すは確かめてから、持ち物は残す", async ({ page }) => {
  await corridor(page);
  await page.evaluate(() => { window.__handbook.mark("artist", "no-such-person"); window.Items.give(window.Items.data().items[0].id); });
  await page.evaluate(() => window.__handbook.open());
  await page.locator("#handbook .hb-clear").click();
  await expect(page.locator("#handbook .hb-reset")).toContainText("読んだ記録を消しますか");
  await page.locator("#handbook .hb-reset .btn", { hasText: "消す" }).first().click();
  expect((await stats(page)).read.length).toBe(0);
  expect(await page.evaluate(() => window.Items.have().length), "持ち物は残る").toBeGreaterThan(0);
  // 使えない端末
  const ctx = await page.context().browser().newContext();
  const p2 = await ctx.newPage();
  const errs = [];
  p2.on("pageerror", (e) => errs.push(String(e)));
  await p2.addInitScript(() => { Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } }); });
  await p2.goto(page.url().replace(/#.*$/, "#/"));
  await expect.poll(async () => (await p2.evaluate(() => window.School && window.School._debug && window.School._debug().scene)), { timeout: 30_000 }).toBe("corridor");
  await p2.evaluate(() => { window.__handbook.mark("artist", "x"); window.__handbook.open(); });
  await expect(p2.locator("#handbook")).toBeVisible();
  expect(errs).toEqual([]);
  await ctx.close();
});

test("生徒手帳（052）: 読んだ記録があるとき、持ち物が教室のデータより先に読み込まれてもエラーにならない", async ({ page }) => {
  const id = people[0].id;
  await page.addInitScript((id) => {
    try { localStorage.setItem("school.read", JSON.stringify({ v: 1, people: { [id]: { at: Date.now(), deep: false } }, lessons: {} })); } catch (_) { /* 使えなくてもよい */ }
  }, id);
  // graph.json のあと、先生の一覧を遅らせて、持ち物（trivia.json）が先に読み終わるようにする
  await page.route("**/data/teachers.json", async (route) => { await new Promise((r) => setTimeout(r, 2500)); await route.continue(); });
  await corridor(page);
  expect((await stats(page)).read).toContain(id);
});
