// 廊下の長い移動（raijyo さん 2026-12-31「長い距離の移動がだるいので、床をスクロールして、床をタップしたらそこまでは自由で歩いてほしい」）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const SLOW = +process.env.WALK_SLOW || 0; // 混んだ機械のまね（1こまごとに待つミリ秒）
const dbg = (page) => page.evaluate(() => window.School._debug());
async function start(page) {
  await page.addInitScript(() => { for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1"); });
  await page.goto("index.html#/");
  await expect.poll(async () => ((await page.evaluate(() => window.School && window.School._debug && window.School._debug())) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(400);
}
async function swipe(page, dx) {
  const vp = page.viewportSize(), y = Math.round(vp.height * 0.62), x0 = Math.round(vp.width * (dx < 0 ? 0.9 : 0.1));
  const cdp = await page.context().newCDPSession(page);
  const pt = (x) => [{ x: Math.round(x), y, id: 0, radiusX: 2, radiusY: 2, force: 1 }];
  // 指の時刻は 16ミリ秒おきに決めて渡す（確認の機械が混んで送るのが遅れても、同じ速さではらったことになる）
  const t0 = Date.now() / 1000;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt(x0), timestamp: t0 });
  for (let k = 1; k <= 8; k++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pt(x0 + (dx * k) / 8), timestamp: t0 + k * 0.016 }); await page.waitForTimeout(SLOW || 12); }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [], timestamp: t0 + 9 * 0.016 });
  await cdp.detach();
}

test("廊下の長い移動: 床をはらうと、離したあとも景色がすべる。先の床を押すと、画面はそのままで、3秒以内にそこへ着く", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.use.hasTouch, "指の操作");
  await start(page);
  const a = await dbg(page);
  await swipe(page, -240);
  const b = await dbg(page);
  await page.waitForTimeout(1800);
  const c = await dbg(page);
  console.log(`WALK なぞった分=${(b.camX - a.camX).toFixed(0)} すべった分=${(c.camX - b.camX).toFixed(0)} 画面の幅=${c.VW}`);
  expect(c.camX - b.camX, "離したあとも進む").toBeGreaterThan(c.VW * 0.5);
  expect(Math.abs(c.me.x - a.me.x), "自分は動かない").toBeLessThan(1);
  await swipe(page, -240);
  await page.waitForTimeout(3500);
  const d = await dbg(page);
  // 何もない床（下のほう）を押す
  const vp = page.viewportSize();
  await page.touchscreen.tap(vp.width * 0.4, vp.height * 0.72);
  await page.waitForTimeout(200);
  const e = await dbg(page);
  expect(Math.abs(e.camX - d.camX), "画面は戻らない").toBeLessThan(2);
  const want = d.camX + d.VW * 0.4;
  await expect.poll(async () => Math.abs((await dbg(page)).me.x - want), { timeout: 3000 }).toBeLessThan(12);
  expect(Math.abs((await dbg(page)).camX - d.camX), "着いても画面はそのまま").toBeLessThan(2);
});

test("廊下の長い移動: すべっている景色は、触れると止まり、そのときは歩かない", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.use.hasTouch, "指の操作");
  await start(page);
  await swipe(page, -240);
  await page.waitForTimeout(150);
  const vp = page.viewportSize();
  await page.touchscreen.tap(vp.width * 0.4, vp.height * 0.72);
  const a = await dbg(page);
  await page.waitForTimeout(700);
  const b = await dbg(page);
  expect(Math.abs(b.camX - a.camX)).toBeLessThan(2);
  expect(Math.abs(b.me.x - a.me.x)).toBeLessThan(1);
});
