// 物を押して出たふきだしが、その指を離したときのクリックで「×」やボタンに当たって、すぐ消えない
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);

test("教室の置き物を何度押しても、ふきだしが出たまま残る。×を押せば消える", async ({ page }, testInfo) => {
  await page.addInitScript(() => localStorage.setItem("touch.tour.classroom", "1"));
  await page.goto("index.html#/");
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await page.evaluate(() => window.School.enterClassroom("rock"));
  await page.waitForTimeout(1200);
  const press = async (x, y) => (testInfo.project.use.hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
  const lost = [];
  // 言葉の長さで「×」の場所が変わるので、何度も押す
  for (let i = 0; i < 24; i++) {
    const t = await page.evaluate((id) => window.School._touchables().find((q) => q.id === id), i % 2 ? "prop-left" : "prop-right");
    expect(t, "教室にいるまま").toBeTruthy();
    await press(Math.round(t.x), Math.round(t.y));
    await page.waitForTimeout(80);
    if (!(await page.locator(".tap-say").count())) lost.push(i);
    if (i < 23) await page.evaluate(() => window.School._resetTouch());
  }
  expect(lost, "すぐ消えた回").toEqual([]);
  const b = await page.locator(".tap-say .pop-x").boundingBox();
  await press(b.x + b.width / 2, b.y + b.height / 2);
  await expect(page.locator(".tap-say")).toHaveCount(0);
});
