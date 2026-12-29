// 廊下の前と後の画像（指示書 013 の報告用）。前は公開中のページ（main）、後はこのブランチ。
// 世界と日本の学校、日本時間の昼（12時）と夜（21時）。tests/screens/廊下の前後/ に残し、
// CI ではログにも出す（「SHOT 名前 番号/数 base64」の行。作業する人がログから画像に戻す）。
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const PUBLIC = "https://raijyo.github.io/school-of-rock-blackboard/index.html";
// 画像を小さくするため、1倍の画素で撮る
test.use({ deviceScaleFactor: 1 });

const cases = [];
for (const [school, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
  for (const [time, iso] of [["昼", "2026-12-24T03:00:00Z"], ["夜", "2026-12-24T12:00:00Z"]]) {
    for (const [when, base] of [["前", PUBLIC], ["後", "index.html"]]) cases.push({ school, hash, time, iso, when, base });
  }
}

for (const c of cases) {
  test(`廊下の画像: ${c.school}・${c.time}・${c.when}`, async ({ page }, testInfo) => {
    await page.clock.setFixedTime(new Date(c.iso));
    try {
      await page.goto(`${c.base}${c.hash}`, { timeout: 30_000 });
    } catch (e) {
      test.skip(true, `開けなかった: ${e}`);
    }
    await expect(page.locator("#school")).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => page.locator("#school-overlay .plate-label").count(), { timeout: 30_000 }).toBeGreaterThan(5);
    await page.waitForTimeout(1200);
    // スマホは最初の画面に窓が入らないので、前も後も同じだけ横になぞって、ブルースの教室と窓のあたりを撮る
    if (testInfo.project.name === "スマホ") {
      const cdp = await page.context().newCDPSession(page);
      const pt = (x) => [{ x, y: 500, id: 0, radiusX: 2, radiusY: 2, force: 1 }];
      for (let n = 0; n < 2; n++) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt(340) });
        for (let x = 320; x >= 60; x -= 20) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pt(x) }); await page.waitForTimeout(16); }
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await page.waitForTimeout(150);
      }
    }
    await page.waitForTimeout(600);
    const name = `${testInfo.project.name}_${c.school}_${c.time}_${c.when}`;
    const dir = path.join(__dirname, "screens", "廊下の前後");
    fs.mkdirSync(dir, { recursive: true });
    const buf = await page.screenshot({ path: path.join(dir, `${name}.png`) });
    if (process.env.CI) {
      const b64 = buf.toString("base64");
      const size = 6000;
      const n = Math.ceil(b64.length / size);
      for (let i = 0; i < n; i++) console.log(`SHOT ${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
    }
  });
}
