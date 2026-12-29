// 指示書 048 の確認: 廊下で物・生徒・掲示板を押すと、自分の生徒が近くへ歩いてから反応する。
// 着く前には反応が出ない、生徒とは向き合う、途中で別の物を押すとあとの物だけ、1.5秒ほどで始まる、動きを減らす設定でも同じ
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("w048")) { localStorage.clear(); sessionStorage.setItem("w048", "1"); }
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
const log = (page) => page.evaluate(() => window.School._touchLog());
const ready = (page) => page.evaluate(() => !!(window.Items && window.Items.ready()));
async function corridor(page, hash = "#/") {
  await page.goto("about:blank");
  await page.goto(`index.html${hash}`);
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect.poll(() => ready(page), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(300);
}
const freePoint = (page, x, y) => page.evaluate(([x, y]) => {
  const e = document.elementFromPoint(x, y);
  return !!e && (e.id === "school-canvas" || !!e.closest(".notice-board"));
}, [x, y]);
async function tap(page, testInfo, x, y) {
  if (testInfo.project.use.hasTouch) await page.touchscreen.tap(Math.round(x), Math.round(y));
  else await page.mouse.click(Math.round(x), Math.round(y));
}
const vpOK = (page, t) => { const vp = page.viewportSize(); return t.x != null && t.x > 24 && t.x < vp.width - 24 && t.y > 70 && t.y < vp.height - 190; };
// その物が画面の中で押せる所へ景色を動かして、押せる点を返す
async function bring(page, id) {
  const all = await touchables(page);
  const t0 = all.find((q) => q.id === id);
  if (!t0 || t0.world == null) return null;
  await page.evaluate((x) => window.School._look(x), t0.world);
  await page.waitForTimeout(150);
  const t = (await touchables(page)).find((q) => q.id === id);
  if (!t || !vpOK(page, t) || !(await freePoint(page, t.x, t.y))) return null;
  return t;
}
// 押してから、その物の反応が記録されるまで。着く前に出ていないか、何秒で出たか、そのときの自分の位置
async function tapAndWatch(page, testInfo, t) {
  const n0 = (await log(page)).length;
  const me0 = (await dbg(page)).me;
  // 時間はページの中の時計で測る（掲示板は反応のあと黒板の画面を描くので、外から見つけるまでの時間には、その描く時間が入ってしまう）
  const t0 = await page.evaluate(() => performance.now());
  await tap(page, testInfo, t.x, t.y);
  const early = (await log(page)).slice(n0).filter((e) => e.id === t.id).length;
  const me1 = (await dbg(page)).me;
  let ms = null, me = null;
  for (let k = 0; k < 40; k++) {
    const l = (await log(page)).slice(n0);
    const hit = l.find((e) => e.id === t.id);
    if (hit) { ms = Math.round(hit.at - t0); me = (await dbg(page)).me; break; }
    await page.waitForTimeout(80);
  }
  return { early, ms, me, me0, me1, far: Math.hypot(me1.tx - me1.x, me1.ty - me1.y) };
}

for (const [label, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
  test(`近くへ歩いてから（048）: ${label}の廊下で、押せる物を1つずつ押すと、着く前には反応せず、着いたら1.5秒ほどで反応する`, async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await corridor(page, hash);
    const ids = (await touchables(page)).filter((t) => t.id.startsWith("spot-") || t.id === "notice").map((t) => t.id);
    expect(ids.length, "押せる物がある").toBeGreaterThan(3);
    const done = [];
    for (const id of ids) {
      // 毎回、廊下の左の端に戻ってから押す（遠くから歩いて行く）
      await corridor(page, hash);
      const t = await bring(page, id);
      if (!t) continue;
      const w = await tapAndWatch(page, testInfo, t);
      expect(w.ms, `${id}: 反応が出た`).not.toBeNull();
      // 自分の生徒が歩いて向かう場合は、押した直後にはまだ反応していない
      if (w.far > 20) expect(w.early, `${id}: 着く前には反応しない`).toBe(0);
      expect(w.ms, `${id}: 1.5秒ほどで反応が始まる`).toBeLessThan(2600);
      // 反応したときには、物の近くにいる（掲示板は押すと黒板へ移るので、廊下にいるときだけ見る）
      if (w.me) expect(Math.abs(w.me.x - t.world), `${id}: 物の近くで反応した`).toBeLessThan(30);
      done.push(id);
      console.log(`WALKUP ${label} ${id} ${w.ms}ms far=${Math.round(w.far)}`);
    }
    expect(done.length, "確かめた物の数").toBeGreaterThan(3);
  });

  test(`近くへ歩いてから（048）: ${label}の廊下で、左からでも右からでも、話しかけた生徒と向き合う`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await corridor(page, hash);
    let checked = 0;
    for (const side of ["左", "右"]) {
      await corridor(page, hash);
      let d = await dbg(page);
      // 歩いている生徒を1人選び、その生徒の左（右）の床へ先に歩いておく
      const i = d.npcs.findIndex((n) => n.walk);
      expect(i, "歩いている生徒がいる").toBeGreaterThanOrEqual(0);
      await page.evaluate((x) => window.School._look(x), d.npcs[i].x);
      await page.waitForTimeout(150);
      d = await dbg(page);
      let n = d.npcs[i];
      const sgn = side === "左" ? -1 : 1;
      await tap(page, testInfo, n.screen.x + sgn * 40 * d.scale, n.screen.y + 14 * d.scale);
      await expect.poll(async () => { const m = (await dbg(page)).me; return Math.hypot(m.tx - m.x, m.ty - m.y) < 1; }, { timeout: 8000 }).toBe(true);
      // 生徒を画面の中に入れてから話しかける
      n = (await dbg(page)).npcs[i];
      await page.evaluate((x) => window.School._look(x), n.x);
      await page.waitForTimeout(120);
      const t = (await touchables(page)).find((q) => q.id === `npc-${i}`);
      expect(t && vpOK(page, t), `${side}: 生徒が画面の中にいる`).toBeTruthy();
      const w = await tapAndWatch(page, testInfo, t);
      expect(w.ms, `${side}: 話しかけた`).not.toBeNull();
      expect(w.ms, `${side}: 1.5秒ほどで話し始める`).toBeLessThan(2600);
      await page.waitForTimeout(250);
      const d2 = await dbg(page), me = d2.me, np = d2.npcs[i];
      const meLeft = me.x < np.x;
      expect(me.dir, `${side}: 自分は相手のほうを向く`).toBe(meLeft ? "right" : "left");
      expect(np.dir, `${side}: 相手もこちらを向く`).toBe(meLeft ? "left" : "right");
      expect(Math.abs(me.x - np.x), `${side}: 重ならない隣にいる`).toBeGreaterThan(8);
      expect(Math.abs(me.x - np.x), `${side}: 隣にいる`).toBeLessThan(26);
      console.log(`FACE ${label} ${side}: me ${Math.round(me.x)} ${me.dir} / npc ${Math.round(np.x)} ${np.dir}`);
      await shot(page, testInfo, `048_向き合う_${label}_${side}から`);
      checked++;
    }
    expect(checked, "左右の両方を確かめた").toBe(2);
  });

  test(`近くへ歩いてから（048）: ${label}の廊下で、歩いている途中で別の物を押すと、あとに押した物だけが反応する`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await corridor(page, hash);
    const d = await dbg(page);
    // 自分から遠い物を2つ、同じ画面に入るところで選ぶ
    const spots = (await touchables(page)).filter((t) => t.id.startsWith("spot-") && t.world != null && t.world > d.me.x + 200).sort((a, b) => a.world - b.world);
    let a = null, b = null;
    for (let k = 0; k < spots.length - 1 && !b; k++) {
      if (spots[k + 1].world - spots[k].world > 30 && spots[k + 1].world - spots[k].world < d.VW * 0.6) {
        await page.evaluate((x) => window.School._look(x), (spots[k].world + spots[k + 1].world) / 2);
        await page.waitForTimeout(150);
        const all = await touchables(page);
        const ta = all.find((q) => q.id === spots[k].id), tb = all.find((q) => q.id === spots[k + 1].id);
        if (ta && tb && vpOK(page, ta) && vpOK(page, tb) && (await freePoint(page, ta.x, ta.y)) && (await freePoint(page, tb.x, tb.y))) { a = ta; b = tb; }
      }
    }
    expect(b, "2つの物が見つかった").not.toBeNull();
    const n0 = (await log(page)).length;
    await tap(page, testInfo, a.x, a.y);
    await page.waitForTimeout(150);
    await tap(page, testInfo, b.x, b.y);
    await expect.poll(async () => (await log(page)).slice(n0).some((e) => e.id === b.id), { timeout: 4000 }).toBe(true);
    await page.waitForTimeout(1500);
    expect((await log(page)).slice(n0).filter((e) => e.id === a.id).length, "先に押した物は反応しない").toBe(0);
    // 床を押しても、前の物はやめる
    const c = (await touchables(page)).find((q) => q.id === a.id);
    const n1 = (await log(page)).length;
    await tap(page, testInfo, c.x, c.y);
    await page.waitForTimeout(120);
    const vp = page.viewportSize();
    await tap(page, testInfo, vp.width / 2, vp.height * 0.5);
    await page.waitForTimeout(2500);
    expect((await log(page)).slice(n1).filter((e) => e.id === a.id).length, "床を押したら、前の物は反応しない").toBe(0);
  });
}

test("近くへ歩いてから（048）: 動きを減らす設定の端末でも、歩いて行って反応する", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await corridor(page, "#/");
  const spot = (await touchables(page)).filter((t) => t.id.startsWith("spot-")).sort((a, b) => b.world - a.world)[0];
  const t = await bring(page, spot.id);
  expect(t, "押せる物").not.toBeNull();
  const w = await tapAndWatch(page, testInfo, t);
  expect(w.ms, "反応が出た").not.toBeNull();
  if (w.far > 20) expect(w.early, "着く前には反応しない").toBe(0);
  expect(w.ms).toBeLessThan(2600);
});
