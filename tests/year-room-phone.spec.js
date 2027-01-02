// 指示書 130 の確認: スマホの年の教室の絵。横幅いっぱいに広がり、名前は2段まで使って切れる数が減り、
// 名前・顔・押せる所の目印（→ と !）・「？」が重ならない（360×740 と 320×640）。6つの年の絵を書き出す（報告用）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const path = require("path");
const fs = require("fs");

const YEARS = [1965, 1975, 1985, 1995, 2005, 2015];
test.use({ trace: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (r) => r.abort());
  await page.addInitScript(() => {
    try {
      if (sessionStorage.getItem("yr130")) return;
      sessionStorage.setItem("yr130", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music", "tour", "year"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({ page }, testInfo) => {
  await page.close().catch(() => {});
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const room = (page) => page.evaluate(() => window.YearView._state().room);

// 絵の中の物の重なりと、「…」で切れた名前を数える
async function inspect(page) {
  return page.evaluate(() => {
    const R = document.querySelector("#year .yr-room"), rb = R.getBoundingClientRect();
    const box = (e) => { const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom }; };
    const hit = (a, b) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > 1 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 1;
    const names = [...R.querySelectorAll(".yr-seat-name")], faces = [...R.querySelectorAll(".yr-face")];
    const marks = [...R.querySelectorAll(".tap-mark")].filter((e) => !e.hidden && e.getClientRects().length && getComputedStyle(e).display !== "none");
    const help = R.querySelector(".tap-help");
    const cut = names.filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map((e) => e.textContent);
    const bad = [];
    const label = (e) => `${e.className.split(" ")[0]}「${(e.textContent || e.dataset.id || "").slice(0, 14)}」`;
    const all = [...names, ...faces, ...marks, ...(help ? [help] : [])];
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j];
      if (a.classList.contains("yr-face") && b.classList.contains("yr-face")) continue;
      if (hit(box(a), box(b))) bad.push(`${label(a)} と ${label(b)}`);
    }
    // 絵と「？」は画面の横からはみ出さない
    const out = [...(help ? [help] : []), R].filter((e) => { const b = e.getBoundingClientRect(); return b.left < -0.5 || b.right > innerWidth + 0.5; }).map(label);
    return { w: Math.round(rb.width), vw: innerWidth, names: names.length, cut, bad, out, helpIn: help ? help.getBoundingClientRect().right <= rb.right + 0.5 : null };
  });
}

for (const [w, h] of [[360, 740], [320, 640]]) {
  test(`年の教室をスマホで大きく（130）: ${w}×${h}。絵が横幅いっぱい、名前・顔・目印・「？」が重ならない、切れる名前が少ない`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "スマホ", "スマホの確認");
    test.setTimeout(150_000);
    await page.setViewportSize({ width: w, height: h });
    const out = path.join(testInfo.outputDir, "..", "year-room-130");
    fs.mkdirSync(out, { recursive: true });
    const rep = {};
    for (const y of YEARS) {
      await page.goto(`index.html#/year/${y}`);
      await expect(page.locator("#year .yr-title")).toHaveText(`${y}年`, { timeout: 40_000 });
      await expect.poll(async () => (await room(page)).y, { timeout: 10_000 }).toBe(y);
      await page.waitForTimeout(1200); // 顔の絵と目印が出そろうまで
      const r = await inspect(page);
      rep[y] = r;
      console.log(`YR130 ${w}x${h} ${y}: 幅 ${r.w}/${r.vw} 名前 ${r.names} 切れた ${r.cut.length} ${JSON.stringify(r.cut)} 重なり ${JSON.stringify(r.bad)}`);
      if (w === 360) await page.locator("#year .yr-roomwrap").screenshot({ path: path.join(out, `${process.env.YR130_TAG || "後"}-${y}.png`) });
      expect.soft(r.bad, `${y}年（${w}×${h}）: 名前・顔・目印・「？」が重ならない`).toEqual([]);
      expect.soft(r.out, `${y}年（${w}×${h}）: 横にはみ出さない`).toEqual([]);
      expect.soft(r.helpIn, `${y}年（${w}×${h}）: 「？」は絵の中`).toBe(true);
      expect.soft(r.w, `${y}年（${w}×${h}）: 絵が横幅いっぱい`).toBeGreaterThanOrEqual(w - 24 - 2);
      // 席と「？」の押せる大きさ
      for (const b of await page.locator("#year .yr-seat, #year .yr-room > .tap-help").all()) { const q = await b.boundingBox(); expect.soft(q.width >= 44 && q.height >= 44, `${y}年（${w}×${h}）: 押せる大きさ ${q.width}×${q.height}`).toBe(true); }
    }
    fs.writeFileSync(path.join(out, `${process.env.YR130_TAG || "後"}-${w}x${h}.json`), JSON.stringify(rep, null, 1));
    const cut = Object.values(rep).reduce((s, r) => s + r.cut.length, 0);
    console.log(`YR130 ${w}x${h} 切れた名前の合計: ${cut}`);
  });
}
