// 廊下を移動しているあいだ、押せるものの光と札が、景色から遅れてずれない（2026-12-26 raijyo さんの指摘）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);

test("廊下が流れているあいだも、光と札は物の横にぴったり付いてくる", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("touch.tour.corridor", "1"));
  await page.goto("index.html#/");
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(800);
  await page.locator(".tap-help").click(); // 全部を光らせる
  await page.waitForTimeout(400);
  // 毎コマ少しずつ景色を流し、目印が「景色と同じだけ」動いているかを見る。
  // 置き場所が計算し直されたコマは、角の選び直しで動くことがあるので、left が変わっていないコマどうしで比べる
  const res = await page.evaluate(() => new Promise((done) => {
    const S = window.School, start = S._debug().camX + S._debug().VW / 2;
    const read = () => new Map([...document.querySelectorAll(".touch-layer > .tap-mark, .touch-layer > .tap-tag")].map((e) => {
      const r = e.getBoundingClientRect();
      return [e.className.split(" ")[0] + e.dataset.id, { left: e.style.left, pan0: e._pan0, edge: r.left < 12 || r.right > innerWidth - 12, x: r.left + r.width / 2 }];
    }));
    let i = 0, prev = null, cam = 0, worst = 0, n = 0;
    const step = () => {
      const d = S._debug(), now = read();
      if (prev) for (const [k, a] of now) {
        const b = prev.get(k);
        if (!b || a.left !== b.left || a.pan0 !== b.pan0 || a.edge || b.edge) continue; // 画面の端の札は、端で止まる
        worst = Math.max(worst, Math.abs((a.x - b.x) + (d.camX - cam) * d.scale));
        n++;
      }
      prev = now; cam = d.camX;
      if (++i > 40) return done({ worst, n });
      S._look(start + i * 4);
      requestAnimationFrame(() => requestAnimationFrame(step)); // 1コマ描き終わってから測る
    };
    step();
  }));
  expect(res.n, "比べた回数").toBeGreaterThan(20);
  expect(res.worst, "景色との差（px）").toBeLessThan(3);
});
