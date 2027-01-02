// ホールの「ロックの街めぐり」の板書（docs/rockmap.js）
const { test, expect } = require("@playwright/test");

async function open(page, h = "#/rock/") {
  await page.goto(`/index.html${h}`);
  await expect(page.locator("#rock .rk-svg")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(300);
}

test("ロックの街めぐり: 丸・名前・書きこみが重ならず、板書の中におさまる。矢印はデータに影響の線がある街だけをつなぎ、ほかの街の丸を横切らない", async ({ page }) => {
  await open(page);
  await page.evaluate(() => document.fonts.ready);
  const bad = await page.evaluate(() => {
    const M = window.RockMap, { BOX, ARROW } = M, out = [], by = new Map(BOX.map((b) => [b.id, b]));
    const svg = document.querySelector("#rock .rk-svg"), vb = svg.viewBox.baseVal;
    const inv = svg.getScreenCTM().inverse();
    const box = (e) => { const r = e.getBoundingClientRect(), p = new DOMPoint(r.left, r.top).matrixTransform(inv), q = new DOMPoint(r.right, r.bottom).matrixTransform(inv); return { x: p.x, y: p.y, r: q.x, b: q.y }; };
    const inside = (x, y, b, m = 0) => ((x - b.x) / (b.rx + m)) ** 2 + ((y - b.y) / (b.ry + m)) ** 2 < 1;
    // 街の名前・人の名前は、自分の丸の中
    for (const g of svg.querySelectorAll(".rk-box")) { const b = by.get(g.dataset.id); for (const t of g.querySelectorAll("text")) { const q = box(t), m = (q.y + q.b) / 2; if (!inside(q.x, m, b, 6) || !inside(q.r, m, b, 6)) out.push(`丸からはみ出す ${b.id} ${t.textContent}`); } }
    // 丸どうし
    for (const a of BOX) for (const b of BOX) if (a.id < b.id) for (let t = 0; t < 6.3; t += 0.1) if (inside(a.x + Math.cos(t) * (a.rx + 8), a.y + Math.sin(t) * (a.ry + 8), b, 8)) { out.push(`丸が重なる ${a.id} ${b.id}`); break; }
    // 題と書きこみは、丸にかからず、板書の中。書きこみどうしも重ならない
    const N = [...svg.querySelectorAll(".rk-title, .rk-side, .rk-land, .rk-sea, .rk-memo")].map((e) => ({ t: e.textContent, ...box(e) }));
    N.forEach((n, i) => {
      if (n.x < 0 || n.y < 0 || n.r > vb.width || n.b > vb.height) out.push(`板書からはみ出す ${n.t}`);
      // 傾いた字の四角の角は空いているので、まん中の帯で見る
      for (const b of BOX) for (let x = n.x; x <= n.r; x += 8) if (inside(x, (n.y + n.b) / 2, b)) { out.push(`丸にかかる ${n.t} ${b.id}`); break; }
      for (const m of N.slice(i + 1)) if (Math.min(n.r, m.r) - Math.max(n.x, m.x) > 1 && Math.min(n.b, m.b) - Math.max(n.y, m.y) > 12) out.push(`字が重なる ${n.t} × ${m.t}`);
    });
    const have = new Set(M._links().map((l) => `${l.f}>${l.t}`));
    document.querySelectorAll("#rock .rk-line").forEach((g, i) => {
      const [f, t] = ARROW[i], p = g.querySelector(".a"), L = p.getTotalLength();
      if (!have.has(`${f}>${t}`)) out.push(`データにない矢印 ${f}→${t}`);
      for (let d = 0; d < L; d += 6) { const q = p.getPointAtLength(d), hit = BOX.find((b) => inside(q.x, q.y, b, -2)); if (hit) { out.push(`矢印 ${f}→${t} が ${hit.id} を横切る`); break; } }
    });
    return out;
  });
  expect(bad).toEqual([]);
});

test("ロックの街めぐり: 街を押すと人の一覧が出て、つながる矢印が光る。街から街へ移れる。人を押すと黒板へ行き、戻ると同じ街", async ({ page }) => {
  await open(page);
  await page.evaluate(() => { const g = document.querySelector('.rk-box[data-id="memphis"]'); g.scrollIntoView({ block: "center", inline: "center" }); });
  await page.locator('.rk-box[data-id="memphis"] .rk-frame').click();
  await expect(page.locator("#rock .rk-card h3")).toContainText("メンフィス");
  expect(await page.locator("#rock .rk-line.sel").count()).toBe(2);
  await page.locator("#rock .rk-card .rk-b", { hasText: "リバプール" }).click();
  await expect(page.locator("#rock .rk-card h3")).toContainText("リバプール");
  await expect(page.locator("#rock .rk-play")).toBeVisible({ timeout: 20_000 });
  // 押せる所は44以上、画面から横にはみ出さない
  const small = await page.evaluate(() => [...document.querySelectorAll("#rock button")].filter((b) => b.offsetParent).map((b) => [b.textContent, b.getBoundingClientRect()]).filter(([, r]) => r.width < 44 || r.height < 44 || r.right > innerWidth + 1).map(([t]) => t));
  expect(small).toEqual([]);
  await page.locator("#rock .rk-go").first().click();
  await expect.poll(() => page.evaluate(() => location.hash)).toContain("#/room/");
  await page.goBack();
  await expect(page.locator("#rock .rk-card h3")).toContainText("リバプール");
  await page.locator("#rock .rk-back").click();
  await expect.poll(() => page.evaluate(() => location.hash)).toMatch(/^#\/$/);
  await expect(page.locator("#rock")).toBeHidden();
});

test("ロックの街めぐり: 全体を見る・大きく、キーボードだけでも街を開いて閉じられる。日本の棟からも開く", async ({ page }) => {
  await open(page, "#/jp/rock/");
  const z = page.locator("#rock .rk-zoom");
  await z.click();
  const fits = await page.evaluate(() => { const s = document.querySelector("#rock .rk-scroll"); return s.scrollWidth <= s.clientWidth + 1 && s.scrollHeight <= s.clientHeight + 1; });
  expect(fits, "全体が画面におさまる").toBe(true);
  await z.click();
  expect(await page.evaluate(() => window.RockMap._state().k)).toBeGreaterThanOrEqual(0.6);
  await page.locator('.rk-box[data-id="london70"]').focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#rock .rk-card h3")).toContainText("ロンドン");
  await page.keyboard.press("Escape");
  await expect(page.locator("#rock .rk-card")).toBeHidden();
  expect(await page.evaluate(() => document.activeElement.dataset.id)).toBe("london70");
});
