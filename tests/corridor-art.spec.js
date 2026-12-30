// 廊下（教室棟）の絵（指示書 084）。1コマの時間、教室ごとの貼り紙と人影、4つの時刻と世界・日本の絵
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
  await page.waitForTimeout(800);
}
// 指で横になぞる（右から左へ。廊下を奥へ見渡す）
async function swipe(page, times = 2) {
  const cdp = await page.context().newCDPSession(page);
  const pt = (x) => [{ x, y: 500, id: 0, radiusX: 2, radiusY: 2, force: 1 }];
  for (let n = 0; n < times; n++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt(340) });
    for (let x = 320; x >= 60; x -= 20) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pt(x) }); await page.waitForTimeout(16); }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(150);
  }
}
// 床を押し続けて歩く
async function walk(page, ms) {
  const d = await page.evaluate(() => window.School._debug());
  const p = await page.evaluate(([x, y]) => window.School._toScreen(x, y), [d.camX + d.VW - 6, d.floorFar + 30]);
  const cdp = await page.context().newCDPSession(page);
  const pt = () => [{ x: Math.round(p.x), y: Math.round(p.y), id: 0, radiusX: 2, radiusY: 2, force: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt() });
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { await page.waitForTimeout(100); await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pt() }); }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  return (await page.evaluate(() => window.School._debug())).me.x - d.me.x;
}
// 1コマのあいだの間隔（なめらかさ）。測っている間の requestAnimationFrame の間隔の平均と、いちばん長い間
const gaps = (page, ms) => page.evaluate((ms) => new Promise((done) => {
  const ts = [];
  const f = (t) => { ts.push(t); if (t - ts[0] < ms) requestAnimationFrame(f); else { const d = ts.slice(1).map((v, i) => v - ts[i]); done({ fps: (d.length * 1000) / (ts[ts.length - 1] - ts[0]), worst: Math.max(...d) }); } };
  requestAnimationFrame(f);
}), ms);

// 前（公開中）と後で同じように測るため、requestAnimationFrame の中で使った時間も数える（公開中の版には _corrPerf がない）
const RAF = () => {
  const raf = window.requestAnimationFrame.bind(window);
  window.__raf = { n: 0, sum: 0 };
  window.requestAnimationFrame = (cb) => raf((t) => { const t0 = performance.now(); cb(t); window.__raf.n++; window.__raf.sum += performance.now() - t0; });
};
for (const [when, base] of [["前", PUBLIC], ["後", "index.html"]]) test(`廊下の絵（084）: 1コマを描く時間（スマホ）と、歩く・なぞる動きのなめらかさ（${when}）`, async ({ page }, testInfo) => {
  test.skip(!isPhone(testInfo), "速さはスマホの確認の設定で測る");
  await page.addInitScript(RAF);
  for (const [school, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
    try { await open(page, hash, null, base); } catch (e) { test.skip(true, `開けなかった: ${e}`); }
    const hasPerf = await page.evaluate(() => !!window.School._corrPerfReset);
    if (hasPerf) await page.evaluate(() => window.School._corrPerfReset());
    await page.evaluate(() => { window.__raf.n = 0; window.__raf.sum = 0; });
    const walkG = gaps(page, 2500);
    const moved = await walk(page, 2500);
    const w = await walkG;
    const swipeG = gaps(page, 1400);
    await swipe(page, 2);
    const sw = await swipeG;
    const p = hasPerf ? await page.evaluate(() => window.School._corrPerf()) : null;
    const avg = p ? p.sum / Math.max(1, p.n) : NaN;
    const rf = await page.evaluate(() => window.__raf);
    console.log(`ART084 ${when} ${school} 1コマの仕事=${(rf.sum / Math.max(1, rf.n)).toFixed(2)}ms（${rf.n}回） 廊下=${p ? p.n : "-"} 平均=${avg.toFixed(2)}ms 最大=${p ? p.max.toFixed(1) : "-"}ms 動かない絵=${p ? p.build.toFixed(1) : "-"}ms（${p ? p.builds : "-"}回） 歩く=${w.fps.toFixed(1)}fps（最長${w.worst.toFixed(0)}ms、${moved.toFixed(0)}ドット） なぞる=${sw.fps.toFixed(1)}fps（最長${sw.worst.toFixed(0)}ms）`);
    expect(moved, "歩いた").toBeGreaterThan(20);
    if (when === "前") continue;
    expect(p.n, "描いている").toBeGreaterThan(60);
    expect(avg, "1コマの平均（ミリ秒）").toBeLessThanOrEqual(8);
  }
});

test("廊下の絵（084）: 貼り紙とドアの窓の人影が、教室ごとに違う（世界と日本）", async ({ page }) => {
  for (const hash of ["#/", "#/jp/"]) {
    await open(page, hash);
    const a = await page.evaluate(() => window.School._corrArt());
    console.log(`ART084 ${hash} 貼り紙=${a.notices.join(",")} 人影=${a.silhouettes.join(",")} 月=${a.moon.toFixed(2)}`);
    expect(a.notices.length).toBeGreaterThan(5);
    expect(new Set(a.notices).size, "貼り紙は教室ごとに違う").toBe(a.notices.length);
    expect(new Set(a.silhouettes).size, "人影は教室ごとに違う").toBe(a.silhouettes.length);
  }
});

// 朝・昼・夕方・夜（12月14日は三日月）と、満月の夜（12月24日）。世界と日本。前（公開中）と後
const TIMES = [["朝", "2026-12-13T22:30:00Z"], ["昼", "2026-12-14T03:00:00Z"], ["夕方", "2026-12-14T08:30:00Z"], ["夜", "2026-12-14T12:00:00Z"], ["満月の夜", "2026-12-24T12:00:00Z"]];
for (const [school, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
  for (const [time, iso] of TIMES) {
    for (const [when, base] of [["前", PUBLIC], ["後", "index.html"]]) {
      if (when === "前" && !["昼", "夜"].includes(time)) continue;
      test(`廊下の絵（084）の画像: ${school}・${time}・${when}`, async ({ page }, testInfo) => {
        try { await open(page, hash, iso, base); } catch (e) { test.skip(true, `開けなかった: ${e}`); }
        await page.addStyleTag({ content: ".tap-banner { display: none !important; }" }); // 初めの案内の文は、絵が見えるように隠して撮る
        if (isPhone(testInfo)) await swipe(page, 2);
        await page.waitForTimeout(700);
        if (!process.env.CI) return;
        const out = (name, buf) => { const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size); for (let i = 0; i < n; i++) console.log(`SHOT ${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`); };
        const name = `${testInfo.project.name}_084_${school}_${time}_${when}`;
        out(name, await page.screenshot({ scale: "css" }));
        // スマホは、窓と貼り紙とドアのあたりを画面の細かさのまま
        if (isPhone(testInfo)) out(`${name}_近く`, await page.screenshot({ clip: { x: 0, y: 60, width: 360, height: 340 } }));
      });
    }
  }
}
