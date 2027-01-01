// 校内News の紙は、どれも地の色がある（来日公演の紙が透けて、字がコルクの上に出て読みにくかった）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
require("./news-day").pin(test); // 時計はニュースのデータの日の昼（指示書 108）

test("校内News: 全部の紙に、すけない地の色がある", async ({ page }) => {
  await page.goto("index.html#/news");
  await expect.poll(() => page.locator("#news .paper").count(), { timeout: 30_000 }).toBeGreaterThan(10);
  const clear = await page.evaluate(() => [...document.querySelectorAll("#news .paper")].filter((e) => {
    const s = getComputedStyle(e);
    return s.backgroundImage === "none" && /rgba\(.*, 0\)|transparent/.test(s.backgroundColor);
  }).map((e) => e.className));
  expect(clear, "地の色がない紙").toEqual([]);
});
