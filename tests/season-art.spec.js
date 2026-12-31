// 季節の飾り（指示書 089）: 12か月×世界・日本の廊下の入り口を撮る。1コマを描く時間（スマホ）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);

const isPhone = (ti) => ti.project.name === "スマホ";
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => { try { localStorage.clear(); } catch (_) { /* 使えなくてもよい */ } });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const out = (name, buf) => {
  const b64 = buf.toString("base64"), n = Math.ceil(b64.length / 60000);
  for (let i = 0; i < n; i++) console.log(`SHOT ${name} ${i + 1}/${n} ${b64.slice(i * 60000, (i + 1) * 60000)}`);
};
// その月の15日の昼（日本時間 12時）
const iso = (m) => `${m <= 2 ? 2027 : 2026}-${String(m).padStart(2, "0")}-15T03:00:00Z`;
async function open(page, hash, m) {
  await page.clock.setFixedTime(new Date(iso(m)));
  await page.goto(`index.html${hash}`, { timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await page.addStyleTag({ content: ".tap-banner { display: none !important; }" });
  await page.evaluate(() => window.School._look(45)); // 廊下の入り口（下駄箱・ロッカーと最初のドアのあいだ）
  await page.waitForTimeout(500);
}

for (const [school, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) test(`季節の飾り（089）の画像: ${school}・12か月`, async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  for (let m = 1; m <= 12; m++) {
    await open(page, hash, m);
    expect(await page.evaluate(() => window.School._debug().month)).toBe(m);
    if (process.env.CI) out(`${testInfo.project.name}_089_${school}_${m}月`, await page.screenshot({ scale: "css" }));
  }
});

test("季節の飾り（089）: 1コマを描く時間（スマホ）", async ({ page }, testInfo) => {
  test.skip(!isPhone(testInfo), "速さはスマホの確認の設定で測る");
  test.setTimeout(240_000);
  for (const [school, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) for (const m of [1, 7, 12]) {
    await open(page, hash, m);
    await page.evaluate(() => window.School._corrPerfReset());
    await page.waitForTimeout(1500);
    const p = await page.evaluate(() => window.School._corrPerf());
    console.log(`SEASON089 ${school} ${m}月 1コマ=${(p.sum / Math.max(1, p.n)).toFixed(2)}ms（${p.n}回） 止まった絵=${(p.build || 0).toFixed(1)}ms`);
    expect(p.sum / Math.max(1, p.n), "1コマの平均（ミリ秒）").toBeLessThanOrEqual(8);
  }
});

// 1月1日の日本の学校（089 の回答）: 廊下の入り口と、廊下・教室の窓の外の木（1月は桜を咲かせない）
test("季節の飾り（089）: 1月1日の日本の学校の廊下と教室の窓", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await page.clock.setFixedTime(new Date("2027-01-01T03:00:00Z"));
  await page.goto("index.html#/jp/", { timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await page.addStyleTag({ content: ".tap-banner { display: none !important; }" });
  expect(await page.evaluate(() => window.School._debug().month)).toBe(1);
  for (const x of [45, 140]) {
    await page.evaluate((x) => window.School._look(x), x);
    await page.waitForTimeout(400);
    if (process.env.CI) out(`${testInfo.project.name}_089_1月1日_日本_廊下_${x}`, await page.screenshot({ scale: "css" }));
  }
  await page.evaluate(() => window.School.enterClassroom("rock"));
  await expect.poll(async () => (await page.evaluate(() => window.School._room())).id, { timeout: 15_000 }).toBe("rock");
  await page.waitForTimeout(1200);
  if (process.env.CI) out(`${testInfo.project.name}_089_1月1日_日本_教室`, await page.screenshot({ scale: "css" }));
});
