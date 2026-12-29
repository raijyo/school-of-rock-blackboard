// 黒板の人を押した瞬間に、その人が指やカーソルの下から動かない（2026-12-26 raijyo さんの録画で見つかった不具合）
// 「押すと沈む」の縮小が黒板の左上を中心にかかり、左上から遠い人ほど大きくずれて、選べないことがあった
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);

test("黒板の人は、押しているあいだ動かず、名前の上を押しても選べる", async ({ page }, testInfo) => {
  await page.addInitScript(() => { localStorage.setItem("touch.tour.board", "1"); });
  await page.goto("index.html#/jp/room/rock/");
  await expect(page.locator("#nodes g.node").first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  // 名前の右寄りを押せる人のうち、黒板の左上からいちばん遠い人
  const p = await page.evaluate(() => {
    const B = document.getElementById("board").getBoundingClientRect();
    const list = [];
    for (const g of document.querySelectorAll("#nodes g.node:not(.hidden):not(.center):not(.door)")) {
      const r = g.querySelector("text.name").getBoundingClientRect();
      const x = r.left + r.width * 0.7, y = r.top + r.height / 2;
      if (r.left < B.left || r.right > B.right || r.top < B.top || r.bottom > B.bottom) continue;
      const hit = document.elementFromPoint(x, y);
      if (hit && hit.closest("g.node") === g) list.push({ id: g.dataset.id, x, y, d: Math.hypot(x - B.left, y - B.top) });
    }
    return list.sort((a, b) => b.d - a.d)[0];
  });
  expect(p, "押せる人がいる").toBeTruthy();
  const ring = () => page.evaluate((id) => {
    const r = document.querySelector(`#nodes g.node[data-id="${id}"] circle.ring`).getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  }, p.id);
  const before = await ring();
  const cdp = testInfo.project.name === "PC" ? null : await page.context().newCDPSession(page);
  if (cdp) await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: p.x, y: p.y }] });
  else { await page.mouse.move(p.x, p.y); await page.mouse.down(); }
  await page.waitForTimeout(120);
  const now = await ring();
  expect(Math.hypot(now[0] - before[0], now[1] - before[1]), "押しているあいだに動いた距離（px）").toBeLessThan(2);
  if (cdp) await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  else await page.mouse.up();
  await expect(page.locator(`#nodes g.node[data-id="${p.id}"]`)).toHaveClass(/selected/, { timeout: 5_000 });
});
