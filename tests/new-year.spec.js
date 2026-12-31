// 自己点検（2026-12-31）: 1月1日の日付で、廊下（世界・日本）、図書室、立体の地図が崩れず開くかを見る
// 098〜100・096 は、1月の飾り（089）のあとに入ったため。写真は CI の記録に出す
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);

test.use({ trace: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => { try { localStorage.clear(); for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1"); } catch (_) { /* よい */ } });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const out = (name, buf) => {
  if (!process.env.CI) return;
  const b64 = buf.toString("base64"), n = Math.ceil(b64.length / 60000);
  for (let i = 0; i < n; i++) console.log(`SHOT ${name} ${i + 1}/${n} ${b64.slice(i * 60000, (i + 1) * 60000)}`);
};
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());

// 日本時間 1月1日 0時5分（夜）と 12時（昼）
for (const [label, at] of [["0時5分", "2026-12-31T15:05:00Z"], ["12時", "2027-01-01T03:00:00Z"]]) {
  for (const [school, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
    test(`1月1日 ${label}: ${school}の廊下・立体の地図・図書室が開く`, async ({ page }, testInfo) => {
      test.setTimeout(150_000);
      const P = testInfo.project.name;
      await page.clock.setFixedTime(new Date(at));
      await page.goto(`index.html${hash}`, { timeout: 30_000 });
      await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
      await page.addStyleTag({ content: ".tap-banner { display: none !important; }" });
      expect((await dbg(page)).month, "1月の飾り").toBe(1);
      for (const x of [45, 140, 400]) {
        await page.evaluate((x) => window.School._look(x), x);
        await page.waitForTimeout(400);
        out(`${P}_1月1日_${label}_${school}_廊下_${x}`, await page.screenshot({ scale: "css" }));
      }
      // 立体の地図
      if (await page.locator("#mini-map").isVisible().catch(() => false)) await page.locator("#mini-map").click();
      else await page.evaluate(() => window.School.openMap());
      await expect(page.locator("#school-bigmap .c3-wrap.model")).toBeVisible({ timeout: 15_000 });
      await expect.poll(() => page.evaluate(() => window.Campus3D && window.Campus3D._state()), { timeout: 10_000 }).toBeTruthy();
      await page.waitForTimeout(800);
      const tags = await page.evaluate(() => [...document.querySelectorAll("#school-bigmap .c3-bld")].filter((b) => b.getBoundingClientRect().width > 0).length);
      expect(tags, "建物の名札").toBeGreaterThan(2);
      out(`${P}_1月1日_${label}_${school}_立体の地図`, await page.screenshot({ scale: "css" }));
      // 図書室
      await page.goto("about:blank");
      await page.goto(`index.html${hash}library/`, { timeout: 30_000 });
      await expect(page.locator("#library .lib-book").first()).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(600);
      out(`${P}_1月1日_${label}_${school}_図書室`, await page.screenshot({ scale: "css" }));
    });
  }
}
