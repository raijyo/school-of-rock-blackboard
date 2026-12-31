// 日本時間の時と月（廊下の空の時間帯と、季節の飾りの月）: 世界の標準時に9時間を足して出す（2回目から速く開くため。Intl の地域の時刻は使わない）。
// 0時をまたぐ所、月と年の変わり目、時間帯の変わり目で、端末の時刻の設定が日本でないときも、日本時間（Intl の Asia/Tokyo）と同じになることを確かめる
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);

const ZONES = ["Asia/Tokyo", "America/New_York", "Europe/London", "Pacific/Kiritimati"];
// 日本時間で 23:59:59 と 0:00:00（年・月の変わり目と、ふつうの日）、時間帯の変わり目（5時・10時・16時・19時）の前後
const TIMES = [
  "2026-12-31T14:59:59Z", "2026-12-31T15:00:00Z", // 12月31日 23:59:59 → 1月1日 0:00
  "2027-01-31T14:59:59Z", "2027-01-31T15:00:00Z", // 1月31日 → 2月1日
  "2028-02-28T15:00:00Z", "2028-02-29T14:59:59Z", "2028-02-29T15:00:00Z", // うるう年の2月29日 → 3月1日
  "2027-03-14T14:59:59Z", "2027-03-14T15:00:00Z", // ふつうの日の 0時
  "2027-03-14T19:59:59Z", "2027-03-14T20:00:00Z", // 4:59 → 5:00（朝）
  "2027-03-15T00:59:59Z", "2027-03-15T01:00:00Z", // 9:59 → 10:00（昼）
  "2027-03-15T06:59:59Z", "2027-03-15T07:00:00Z", // 15:59 → 16:00（夕方）
  "2027-03-15T09:59:59Z", "2027-03-15T10:00:00Z", // 18:59 → 19:00（夜）
  "2027-11-07T06:30:00Z", // アメリカで夏時間が終わる日
];
const part = (h) => (h >= 5 && h < 10 ? "morning" : h >= 10 && h < 16 ? "day" : h >= 16 && h < 19 ? "evening" : "night");
const fmt = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tokyo", hour: "numeric", month: "numeric", hourCycle: "h23" });
const expected = (iso) => {
  const p = fmt.formatToParts(new Date(iso)), v = (k) => +p.find((x) => x.type === k).value;
  return { part: part(v("hour") % 24), month: v("month") };
};

for (const tz of ZONES) {
  test.describe(`端末の時刻の設定: ${tz}`, () => {
    test.use({ timezoneId: tz });
    test(`日本時間の時と月（${tz}）: 0時・月と年の変わり目・時間帯の変わり目で、日本時間と同じ`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== "スマホ", "時刻の計算だけなので、スマホの設定で1回流せばよい");
      test.setTimeout(90_000);
      await page.clock.setFixedTime(new Date(TIMES[0]));
      await page.goto("index.html#/");
      await expect.poll(() => page.evaluate(() => !!(window.School && window.School.sky)), { timeout: 30_000 }).toBe(true);
      expect(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone), "端末の時刻の設定").toBe(tz);
      const got = [];
      for (const iso of TIMES) {
        await page.clock.setFixedTime(new Date(iso));
        const s = await page.evaluate(() => { const k = window.School.sky(); return { part: k.part, month: k.month }; });
        got.push({ iso, ...s, want: expected(iso) });
      }
      console.log(`JST ${tz}: ${got.map((g) => `${g.iso} ${g.part}/${g.month}`).join(" | ")}`);
      for (const g of got) expect({ part: g.part, month: g.month }, `${g.iso}（${tz}）`).toEqual(g.want);
    });
  });
}
