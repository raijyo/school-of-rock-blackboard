// 深い解説から戻ったあとも、解説をスクロールできる（raijyo さん 2026-12-26「戻ると解説ページのスクロールが効かなくなる」）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);

const JIMI = "06fb1c8b-566e-4cb2-985b-b467c90781d4";
const panel = (page) => page.evaluate(() => {
  const p = document.querySelector("#panel");
  return { hidden: p.hidden, full: p.classList.contains("full"), peek: p.classList.contains("peek"), top: p.scrollTop, more: document.querySelector("#panel-more").textContent };
});
// 指で上へなぞる（スマホ）・ホイール（PC）。どちらも本物のスクロールになる
async function scroll(page, phone) {
  const b = await page.locator("#panel").boundingBox();
  const x = b.x + b.width / 2, y = b.y + b.height * 0.8;
  if (!phone) { await page.mouse.move(x, y); await page.mouse.wheel(0, 200); return page.waitForTimeout(300); }
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  for (let i = 1; i <= 10; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: y - i * 20 }] }); await page.waitForTimeout(16); }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(400);
}

for (const how of ["×", "端末の戻る"]) {
  test(`深い解説から${how}で戻ると、同じ大きさ・同じ所で開き、スクロールできる`, async ({ page }, testInfo) => {
    const phone = testInfo.project.name === "スマホ";
    await page.addInitScript(() => { for (const k of ["corridor", "classroom", "staff", "board"]) localStorage.setItem(`touch.tour.${k}`, "1"); });
    await page.goto(`index.html#/room/rock/${JIMI}`);
    await expect(page.locator(`#nodes .node[data-id="${JIMI}"]`)).toBeVisible({ timeout: 30_000 });
    await page.evaluate((x) => window.__board.select(x), JIMI);
    if (phone) await page.locator("#panel-more").click();
    await expect(page.locator("#panel .deep-open")).toBeVisible({ timeout: 10_000 });
    await page.locator("#panel .deep-open").scrollIntoViewIfNeeded();
    const before = await panel(page);
    await page.locator("#panel .deep-open").click();
    await expect(page.locator("#deep .deep-sources li").first()).toBeVisible();
    if (how === "×") await page.locator("#deep .deep-close").click(); else await page.goBack();
    await expect(page.locator("#deep")).toBeHidden();
    await expect(page.locator("#panel")).toBeVisible();
    const back = await panel(page);
    if (phone) {
      expect(back.full && back.peek, "大きい・小さいが両方付かない").toBe(false);
      expect(back.full, "開く前の大きさ").toBe(true);
      expect(back.more).toBe("▼ 小さく");
    }
    expect(Math.abs(back.top - before.top), "読んでいた所").toBeLessThan(3);
    await scroll(page, phone);
    expect((await panel(page)).top, "スクロールできる").toBeGreaterThan(back.top + 50);
  });
}

test("大きく開いたまま別の教室へ移っても、次の人の解説がスクロールできなくならない", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "大きさの切り替えはスマホだけ");
  await page.addInitScript(() => { for (const k of ["corridor", "classroom", "staff", "board"]) localStorage.setItem(`touch.tour.${k}`, "1"); });
  await page.goto(`index.html#/room/rock/${JIMI}`);
  await expect(page.locator(`#nodes .node[data-id="${JIMI}"]`)).toBeVisible({ timeout: 30_000 });
  await page.evaluate((x) => window.__board.select(x), JIMI);
  await page.locator("#panel-more").click();
  await page.evaluate((x) => { location.hash = `#/room/blues/${x}`; }, JIMI);
  await expect(page.locator("#panel")).toBeHidden();
  await page.evaluate((x) => window.__board.select(x), JIMI);
  expect(await panel(page)).toMatchObject({ full: false, peek: true, more: "▲ 詳しく" });
  await page.locator("#panel-more").click();
  await scroll(page, true);
  expect((await panel(page)).top).toBeGreaterThan(50);
});
