// 指示書 093 の確認: 友達に送ったときの見え方（og:）と、ホーム画面のアイコン（manifest）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const { enterByMap } = require("./school-helpers");
const fs = require("fs");
const path = require("path");

const DOCS = path.join(__dirname, "..", "docs");
const SITE = "https://raijyo.github.io/school-of-rock-blackboard/";
// PNG の幅と高さ（IHDR）
const pngSize = (b) => ({ w: b.readUInt32BE(16), h: b.readUInt32BE(20) });
// JPEG の幅と高さ（最初の SOF の印）
function jpegSize(b) {
  let i = 2;
  while (i < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1], len = b.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
    i += 2 + len;
  }
  return null;
}

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("share.test")) { localStorage.clear(); sessionStorage.setItem("share.test", "1"); }
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

test("送ったときの見え方（093）: 題・説明・絵の住所が index.html にあり、絵とアイコンの大きさが書いたとおり", async () => {
  const html = fs.readFileSync(path.join(DOCS, "index.html"), "utf8");
  const meta = (k) => { const m = html.match(new RegExp(`<meta (?:property|name)="${k}" content="([^"]*)"`)); return m ? m[1] : null; };
  expect(meta("og:title")).toBeTruthy();
  expect(meta("og:description")).toBeTruthy();
  expect(meta("twitter:card")).toBe("summary_large_image");
  const img = meta("og:image");
  expect(img.startsWith(SITE), "og:image は完全な住所").toBe(true);
  const file = path.join(DOCS, img.slice(SITE.length));
  const b = fs.readFileSync(file);
  const sz = jpegSize(b);
  console.log(`SHARE093 送ったときの絵: ${path.basename(file)} ${sz.w}×${sz.h} ${(b.length / 1024).toFixed(1)}KB`);
  expect(sz).toEqual({ w: 1200, h: 630 });
  expect(b.length, "300KB 以下").toBeLessThanOrEqual(300 * 1024);
  // ホーム画面のアイコン
  const man = JSON.parse(fs.readFileSync(path.join(DOCS, "manifest.webmanifest"), "utf8"));
  expect(man.display).toBe("standalone");
  expect(html).toContain('<link rel="manifest" href="manifest.webmanifest">');
  const touch = html.match(/<link rel="apple-touch-icon" href="([^"]+)"/)[1];
  const icons = [...man.icons.map((x) => [x.src, x.sizes]), [touch, "180x180"]];
  for (const [src, sizes] of icons) {
    const p = pngSize(fs.readFileSync(path.join(DOCS, src)));
    console.log(`SHARE093 アイコン ${src}: ${p.w}×${p.h}（書いた大きさ ${sizes}）`);
    expect(`${p.w}x${p.h}`, src).toBe(sizes);
  }
  for (const n of [180, 192, 512]) expect(icons.some(([s, z]) => z === `${n}x${n}` && fs.existsSync(path.join(DOCS, s))), `${n}px`).toBe(true);
  // Service Worker: 093 では入れなかった。103（2回目から速く開く）で、古い画面が残らない作りにして入れた。
  // 入れかわりと、やめる形は fast-return.spec.js で確かめる。ここでは、置き場の住所が sw.js だけであることを見る
  expect([...html.matchAll(/serviceWorker\.register\("([^"]+)"/g)].map((m) => m[1])).toEqual(["sw.js"]);
});

test("送ったときの見え方（093）: 最初に開くときに読む量が、10KB より多く増えない", async ({ page }) => {
  const extra = [];
  page.on("response", async (r) => {
    if (!/manifest\.webmanifest|\/icons\/|share\.jpg/.test(r.url())) return;
    let n = 0;
    try { n = (await r.body()).length; } catch (_) { n = 0; }
    extra.push([r.url().replace(/^.*\/docs?\//, ""), n]);
  });
  await page.goto("index.html#/");
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(2500);
  const html = fs.readFileSync(path.join(DOCS, "index.html"), "utf8");
  const added = (html.match(/<!-- 友達に送ったときの見え方[\s\S]*?apple-mobile-web-app-title[^>]*>/) || [""])[0].length;
  const total = extra.reduce((a, [, n]) => a + n, 0) + added;
  console.log(`SHARE093 最初に開くときに増えた分: index.html に足した ${added}B、ほかに読んだもの ${JSON.stringify(extra)}、合わせて ${(total / 1024).toFixed(1)}KB`);
  expect(extra.some(([u]) => /share\.jpg/.test(u)), "送ったときの絵は、開くときには読まない").toBe(false);
  expect(total).toBeLessThanOrEqual(10 * 1024);
});

test("ホーム画面から開いたとき（093）: 画面の中の「戻る」だけで、どの部屋からも廊下へ戻れる", async ({ page }) => {
  test.setTimeout(150_000);
  const corridor = () => expect.poll(() => page.evaluate(() => !document.getElementById("school").hidden && window.School._debug().scene), { timeout: 20_000 }).toBe("corridor");
  // [行き先, 開いたと分かる物, 戻るボタン]
  const rooms = [
    ["#/staff/", () => expect.poll(async () => ((await page.evaluate(() => window.School._staff && window.School._staff())) || {}).scene, { timeout: 20_000 }).toBe("staff"), "#school-overlay .school-back"],
    ["#/music/", () => expect(page.locator("#music")).toBeVisible({ timeout: 20_000 }), "#music .music-back"],
    ["#/career/", () => expect(page.locator("#career")).toBeVisible({ timeout: 20_000 }), "#career-back"],
    ["#/news", () => expect(page.locator("#news")).toBeVisible({ timeout: 20_000 }), "#news-back"],
    ["#/about", () => expect(page.locator("#about")).toBeVisible({ timeout: 20_000 }), "#about-back"],
    ["#/jp/", corridor, null],
  ];
  for (const [hash, ready, back] of rooms) {
    await page.goto(`index.html#/`);
    await corridor();
    await page.evaluate((h) => { location.hash = h; }, hash);
    await ready();
    if (back) { await page.locator(back).first().click(); await corridor(); }
  }
  // 教室（廊下から入って、「← 廊下」）
  await page.goto("index.html#/");
  await corridor();
  await enterByMap(page, page.locator('.school-map .map-room:not(.special)[data-i="0"]'));
  await expect.poll(() => page.evaluate(() => window.School._debug().scene), { timeout: 20_000 }).toBe("classroom");
  await page.locator("#school-overlay .school-back").first().click();
  await corridor();
  // 黒板（#/room/...）からは「← 廊下」
  await page.goto("index.html#/room/rock/");
  await expect(page.locator("#to-hallway")).toBeVisible({ timeout: 30_000 });
  await page.locator("#to-hallway").click();
  await corridor();
});
