// 指示書 055 の確認: 校内News の一面と全部のジャンルの面で、紙のない所が縦に300px以上続かない（最後の行の下は除く）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
require("./news-day").pin(test); // 時計はニュースのデータの日の昼（指示書 108）
const fs = require("fs");
const path = require("path");

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  // 外の写真は読まない（読めないときはチラシ風の絵になり、紙の大きさは変わらない）
  await page.route(/commons\.wikimedia\.org|upload\.wikimedia\.org/, (r) => r.abort());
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
// 面の中を縦に区切った線ごとに、紙（article）と紙の間のすきまを測る。いちばん下の紙の下は数えない
async function gaps(page) {
  return page.evaluate(() => {
    const out = [];
    for (const sec of document.querySelectorAll("#news-list > section")) {
      const sr = sec.getBoundingClientRect();
      const cards = [...sec.querySelectorAll("article")].map((e) => e.getBoundingClientRect()).filter((r) => r.height > 0);
      if (!cards.length) continue;
      let worst = 0, at = null;
      for (let x = sr.left + 20; x < sr.right - 20; x += 30) {
        const col = cards.filter((r) => r.left <= x && r.right >= x).sort((a, b) => a.top - b.top);
        for (let i = 1; i < col.length; i++) {
          const g = col[i].top - Math.max(...col.slice(0, i).map((r) => r.bottom));
          if (g > worst) { worst = g; at = Math.round(x - sr.left); }
        }
      }
      out.push({ name: (sec.querySelector(".news-page-name") || {}).textContent || "?", worst: Math.round(worst), at, cards: cards.length, height: Math.round(sr.height) });
    }
    return out;
  });
}

for (const [w, hgt] of [[1280, 800], [1920, 1080]]) {
  test(`校内Newsのすきま（055）: ${w}×${hgt} で、一面と全部のジャンルの面に、紙のない所が縦300px以上続かない`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "PC", "PC の幅で確かめる");
    test.setTimeout(120_000);
    await page.setViewportSize({ width: w, height: hgt });
    await page.goto("index.html#/news");
    await expect(page.locator("#news-list article").first()).toBeVisible({ timeout: 30_000 });
    const tabs = await page.evaluate(() => [...document.querySelectorAll("#news-band .news-tab")].map((a) => (a.getAttribute("href").match(/#\/news\/?([^/]*)/) || [])[1] || "front"));
    const pages = ["front", ...tabs.filter((p) => !["front", "live", "archive"].includes(p))];
    expect(pages.length, "ジャンルの面がある").toBeGreaterThan(3);
    for (const p of pages) {
      await page.goto(`index.html#/news${p === "front" ? "" : `/${p}`}`);
      await expect(page.locator("#news-list article").first()).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(300);
      const g = await gaps(page);
      console.log(`GAPS ${w} ${p}: ${g.map((s) => `${s.name}=${s.worst}px(紙${s.cards})`).join(" ")}`);
      if (p === "front") await shot(page, testInfo, `055_一面_${w}`);
      for (const s of g) expect(s.worst, `${p} の「${s.name}」で、紙のない所が縦に続く（横 ${s.at}px）`).toBeLessThan(300);
    }
  });
}
