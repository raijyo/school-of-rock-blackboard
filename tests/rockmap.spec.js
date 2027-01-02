// ホールの「ロックの歴史」の板書（docs/rockmap.js）
const { test, expect } = require("@playwright/test");

async function open(page, h = "#/rock/") {
  await page.goto(`/index.html${h}`);
  await expect(page.locator("#rock .rk-svg")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(300);
}

test("ロックの歴史: 箱と名前が重ならず、板書の中におさまる。矢印の先の箱は全部ある", async ({ page }) => {
  await open(page);
  const bad = await page.evaluate(() => {
    const { BOX, ARROW, boxH } = window.RockMap, out = [], ids = new Set(BOX.map((b) => b.id));
    for (const a of ARROW) if (!ids.has(a[0]) || !ids.has(a[1])) out.push(`矢印 ${a[0]}→${a[1]}`);
    const svg = document.querySelector("#rock .rk-svg"), vb = svg.viewBox.baseVal;
    const R = [...svg.querySelectorAll(".rk-frame, .rk-who, .rk-title")].map((e) => ({ t: e.textContent || e.parentNode.dataset.id, b: e.getBBox() }));
    for (const r of R) if (r.b.x < 0 || r.b.y < 0 || r.b.x + r.b.width > vb.width || r.b.y + r.b.height > vb.height) out.push(`はみ出し ${r.t}`);
    for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) {
      const a = R[i].b, b = R[j].b, w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x), h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      if (w > 1 && h > 5) out.push(`重なり ${R[i].t} × ${R[j].t}`);
    }
    for (const a of BOX) for (const b of BOX) if (a !== b && a.c === b.c && a.y < b.y && a.y + boxH(a) > b.y) out.push(`近すぎる ${a.id} ${b.id}`);
    return out;
  });
  expect(bad).toEqual([]);
});

test("ロックの歴史: 箱を押すと人の一覧が出て、つながる矢印が光る。箱から箱へ移れる。人を押すと黒板へ行き、戻ると同じ箱", async ({ page }) => {
  await open(page);
  await page.evaluate(() => { const g = document.querySelector('.rk-box[data-id="british"]'); g.scrollIntoView({ block: "center", inline: "center" }); });
  await page.locator('.rk-box[data-id="british"] .rk-frame').click();
  await expect(page.locator("#rock .rk-card h3")).toContainText("BRITISH INVASION");
  expect(await page.locator("#rock .rk-line.sel").count()).toBe(5);
  await page.locator("#rock .rk-card .rk-b", { hasText: "SOUL" }).click();
  await expect(page.locator("#rock .rk-card h3")).toContainText("SOUL");
  await expect(page.locator("#rock .rk-play")).toBeVisible({ timeout: 20_000 });
  // 押せる所は44以上、画面から横にはみ出さない
  const small = await page.evaluate(() => [...document.querySelectorAll("#rock button")].filter((b) => b.offsetParent).map((b) => [b.textContent, b.getBoundingClientRect()]).filter(([, r]) => r.width < 44 || r.height < 44 || r.right > innerWidth + 1).map(([t]) => t));
  expect(small).toEqual([]);
  await page.locator("#rock .rk-go").first().click();
  await expect.poll(() => page.evaluate(() => location.hash)).toContain("#/room/");
  await page.goBack();
  await expect(page.locator("#rock .rk-card h3")).toContainText("SOUL");
  await page.locator("#rock .rk-back").click();
  await expect.poll(() => page.evaluate(() => location.hash)).toMatch(/^#\/$/);
  await expect(page.locator("#rock")).toBeHidden();
});

test("ロックの歴史: 全体を見る・大きく、キーボードだけでも箱を開いて閉じられる。日本の棟からも開く", async ({ page }) => {
  await open(page, "#/jp/rock/");
  const z = page.locator("#rock .rk-zoom");
  await z.click();
  const fits = await page.evaluate(() => { const s = document.querySelector("#rock .rk-scroll"); return s.scrollWidth <= s.clientWidth + 1 && s.scrollHeight <= s.clientHeight + 1; });
  expect(fits, "全体が画面におさまる").toBe(true);
  await z.click();
  expect(await page.evaluate(() => window.RockMap._state().k)).toBeGreaterThanOrEqual(0.6);
  await page.locator('.rk-box[data-id="punk"]').focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#rock .rk-card h3")).toContainText("PUNK");
  await page.keyboard.press("Escape");
  await expect(page.locator("#rock .rk-card")).toBeHidden();
  expect(await page.evaluate(() => document.activeElement.dataset.id)).toBe("punk");
});
