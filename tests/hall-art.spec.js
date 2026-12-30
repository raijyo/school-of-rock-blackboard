// 渡り廊下・ホール・職員棟の絵（指示書 085）。1コマの時間と、4つの時刻×世界・日本の絵
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);

const PUBLIC = "https://raijyo.github.io/school-of-rock-blackboard/index.html";
const isPhone = (ti) => ti.project.name === "スマホ";

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => { try { localStorage.clear(); } catch (_) { /* 使えなくてもよい */ } });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

async function open(page, hash, iso, base = "index.html") {
  if (iso) await page.clock.setFixedTime(new Date(iso));
  await page.goto(`${base}${hash}`, { timeout: 30_000 });
  await expect(page.locator("#school")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await page.addStyleTag({ content: ".tap-banner { display: none !important; }" }); // 初めの案内の文は、絵が見えるように隠す
  await page.waitForTimeout(600);
}
// 見る場所（ドット）。z は zones の番号: 1 = 教室棟からホールへの渡り廊下、2 = ホール、4 = 職員棟
const spots = async (page) => {
  const z = (await page.evaluate(() => window.School._debug())).zones;
  const mid = (k, f = 0.5) => z[k].a + (z[k].b - z[k].a) * f;
  return [["渡り廊下", mid(1)], ["ホールの左", mid(2, 0.25)], ["ホールの右", mid(2, 0.75)], ["職員棟", mid(4, 0.3)]];
};
const look = async (page, x) => { await page.evaluate((x) => window.School._look(x), x); await page.waitForTimeout(400); };

test("ホール・渡り廊下・職員棟の絵（085）: 1コマを描く時間（スマホ）", async ({ page }, testInfo) => {
  test.skip(!isPhone(testInfo), "速さはスマホの確認の設定で測る");
  for (const [school, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
    await open(page, hash);
    for (const [where, x] of await spots(page)) {
      await look(page, x);
      await page.evaluate(() => window.School._corrPerfReset());
      await page.waitForTimeout(1500);
      const p = await page.evaluate(() => window.School._corrPerf());
      console.log(`ART085 ${school} ${where} コマ=${p.n} 平均=${(p.sum / Math.max(1, p.n)).toFixed(2)}ms 最大=${p.max.toFixed(1)}ms 動かない絵=${p.build.toFixed(1)}ms（${p.builds}回）`);
      expect(p.n, "描いている").toBeGreaterThan(20);
      expect(p.sum / p.n, "1コマの平均（ミリ秒）").toBeLessThanOrEqual(8);
    }
  }
});

const TIMES = [["朝", "2026-12-13T22:30:00Z"], ["昼", "2026-12-14T03:00:00Z"], ["夕方", "2026-12-14T08:30:00Z"], ["夜", "2026-12-14T12:00:00Z"]];
for (const [school, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
  for (const [time, iso] of TIMES) {
    for (const [when, base] of [["前", PUBLIC], ["後", "index.html"]]) {
      if (when === "前" && time !== "昼") continue;
      test(`ホール・渡り廊下・職員棟の絵（085）の画像: ${school}・${time}・${when}`, async ({ page }, testInfo) => {
        try { await open(page, hash, iso, base); } catch (e) { test.skip(true, `開けなかった: ${e}`); }
        for (const [where, x] of await spots(page)) {
          await look(page, x);
          await page.waitForTimeout(500);
          if (!process.env.CI) continue;
          const b64 = (await page.screenshot({ scale: "css" })).toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
          const name = `${testInfo.project.name}_085_${school}_${time}_${where}_${when}`;
          for (let i = 0; i < n; i++) console.log(`SHOT ${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
        }
      });
    }
  }
}

// 季節の木（12-31 の点検）: 春・夏・秋・冬の昼の渡り廊下（世界と日本）
for (const [school, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
  test(`渡り廊下の季節の木（085）の画像: ${school}`, async ({ page }, testInfo) => {
    for (const [season, iso] of [["春", "2026-04-10T03:00:00Z"], ["夏", "2026-07-20T03:00:00Z"], ["秋", "2026-10-25T03:00:00Z"], ["冬", "2026-12-14T03:00:00Z"]]) {
      await page.clock.setFixedTime(new Date(iso));
      await open(page, hash);
      await look(page, (await spots(page))[0][1]);
      await page.waitForTimeout(500);
      if (!process.env.CI) continue;
      const b64 = (await page.screenshot({ scale: "css" })).toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
      const name = `${testInfo.project.name}_085_季節_${school}_${season}`;
      for (let i = 0; i < n; i++) console.log(`SHOT ${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
    }
  });
}
