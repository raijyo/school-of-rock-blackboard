// 教室の絵（指示書 086）。1コマの時間、10の教室×4つの時刻（世界と日本）の絵
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);

const PUBLIC = "https://raijyo.github.io/school-of-rock-blackboard/index.html";
const isPhone = (ti) => ti.project.name === "スマホ";
const ROOMS = ["rock", "blues", "jazz", "soul", "hiphop", "pop", "electronic", "folk", "reggae", "classical"];

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => { try { localStorage.clear(); } catch (_) { /* 使えなくてもよい */ } });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

async function openRoom(page, hash, id, iso, base = "index.html") {
  if (iso) await page.clock.setFixedTime(new Date(iso));
  if (!(await page.evaluate(() => !!(window.School && window.School._debug)).catch(() => false)) || page.url().indexOf(base) < 0) {
    await page.goto(`${base}${hash}`, { timeout: 30_000 });
    await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  }
  await page.evaluate((id) => window.School.enterClassroom(id), id);
  await expect.poll(async () => (await page.evaluate(() => window.School._room())).id, { timeout: 15_000 }).toBe(id);
  await page.addStyleTag({ content: ".tap-banner { display: none !important; }" });
  await page.waitForTimeout(1200);
}
const out = (name, buf) => { const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size); for (let i = 0; i < n; i++) console.log(`SHOT ${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`); };

// 前（公開中）と後で同じように測るため、requestAnimationFrame の中で使った時間を数える
const RAF = () => {
  const raf = window.requestAnimationFrame.bind(window);
  window.__raf = { n: 0, sum: 0 };
  window.requestAnimationFrame = (cb) => raf((t) => { const t0 = performance.now(); cb(t); window.__raf.n++; window.__raf.sum += performance.now() - t0; });
};
for (const [when, base] of [["前", PUBLIC], ["後", "index.html"]]) test(`教室の絵（086）: 1コマを描く時間（スマホ、${when}）`, async ({ page }, testInfo) => {
  test.skip(!isPhone(testInfo), "速さはスマホの確認の設定で測る");
  test.setTimeout(120_000);
  await page.addInitScript(RAF);
  for (const [school, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
    await page.goto(`${base}${hash}`).catch(() => test.skip(true, "開けなかった"));
    await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
    for (const id of ["rock", "jazz", "classical"]) {
      await page.evaluate((id) => window.School.enterClassroom(id), id);
      await expect.poll(async () => (await page.evaluate(() => window.School._room())).id, { timeout: 15_000 }).toBe(id);
      await page.waitForTimeout(1500);
      const has = await page.evaluate(() => !!window.School._roomPerfReset);
      if (has) await page.evaluate(() => window.School._roomPerfReset());
      await page.evaluate(() => { window.__raf.n = 0; window.__raf.sum = 0; });
      await page.waitForTimeout(3000);
      const rf = await page.evaluate(() => window.__raf), p = has ? await page.evaluate(() => window.School._roomPerf()) : null;
      console.log(`ART086 ${when} ${school} ${id} 1コマの仕事=${(rf.sum / Math.max(1, rf.n)).toFixed(2)}ms（${rf.n}回）${p ? ` 教室=${(p.sum / Math.max(1, p.n)).toFixed(2)}ms 最大=${p.max.toFixed(1)}ms` : ""}`);
      if (p) expect(p.sum / Math.max(1, p.n), "1コマの平均（ミリ秒）").toBeLessThanOrEqual(8);
      await page.evaluate(() => { location.hash = location.hash.startsWith("#/jp") ? "#/jp/" : "#/"; });
      await expect.poll(() => page.evaluate(() => window.School._debug().scene), { timeout: 15_000 }).toBe("corridor");
    }
  }
});

// 10の教室（世界と日本）の昼、ロックとジャズの教室の朝・夕方・夜
for (const [school, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
  test(`教室の絵（086）の画像: ${school}・10の教室`, async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    await page.clock.setFixedTime(new Date("2026-12-14T03:00:00Z"));
    for (const id of ROOMS) {
      await openRoom(page, hash, id);
      if (process.env.CI) out(`${testInfo.project.name}_086_${school}_${id}_昼`, await page.screenshot({ scale: "css" }));
      await page.evaluate((h) => { location.hash = h; }, hash);
      await expect.poll(() => page.evaluate(() => window.School._debug().scene), { timeout: 15_000 }).toBe("corridor");
    }
  });
  for (const [time, iso] of [["朝", "2026-12-13T22:30:00Z"], ["夕方", "2026-12-14T08:30:00Z"], ["夜", "2026-12-14T12:00:00Z"]]) {
    test(`教室の絵（086）の画像: ${school}・${time}`, async ({ page }, testInfo) => {
      for (const id of ["rock", "jazz"]) {
        await openRoom(page, hash, id, iso);
        if (process.env.CI) out(`${testInfo.project.name}_086_${school}_${id}_${time}`, await page.screenshot({ scale: "css" }));
        await page.evaluate((h) => { location.hash = h; }, hash);
        await expect.poll(() => page.evaluate(() => window.School._debug().scene), { timeout: 15_000 }).toBe("corridor");
      }
    });
  }
}
