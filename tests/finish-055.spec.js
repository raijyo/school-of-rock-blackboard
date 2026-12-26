// 指示書 055 の確認: お祝いと吹き出しが重ならない（スマホ）、黒板の下の長押しの案内が切れない（スマホ）
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const D = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "trivia.json"), "utf8"));

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try { localStorage.clear(); for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1"); } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
async function shot(page, testInfo, name) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `${name}.png`), scale: "css" });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());

// いま見えているお祝いの名前と吹き出しの字の枠（見えていなければ null）
const seen = (page) => page.evaluate(() => {
  const vis = (el) => { if (!el || !el.isConnected) return null; const cs = getComputedStyle(el); if (cs.visibility === "hidden" || cs.display === "none" || +cs.opacity < 0.05) return null; const r = el.getBoundingClientRect(); return r.width > 0 ? { l: r.left, r: r.right, t: r.top, b: r.bottom } : null; };
  const name = vis(document.querySelector(".celebrate .cel-name"));
  const sayEl = document.querySelector("#school-overlay .tap-say");
  const say = sayEl && !sayEl.classList.contains("cel-wait") ? vis(sayEl.querySelector(".tap-say-t") || sayEl) : null;
  return { name, say, at: performance.now() };
});
const hit = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;

test("お祝いと吹き出し（055）: アイテムを手に入れたとき、お祝いの名前と吹き出しの字が同じ時に重ならず、お祝いのあとに吹き出しが出る。お祝いを押すと、すぐ吹き出し", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "スマホ 360×740 で確かめる");
  test.setTimeout(90_000);
  const items = D.items.filter((x) => x.scene === "corridor").slice(0, 2);
  expect(items.length, "廊下で拾えるアイテム").toBe(2);
  await page.goto("index.html#/");
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect.poll(() => page.evaluate(() => !!(window.Items && window.Items.ready())), { timeout: 10_000 }).toBe(true);
  // 1つめ: そのまま見ている
  const t0 = await page.evaluate(() => performance.now());
  await page.evaluate((id) => window.School._fire(id), `spot-${items[0].spot}`);
  let both = 0, nameSeen = false, sayAt = null, shotDone = false;
  for (let k = 0; k < 60; k++) {
    const s = await seen(page);
    if (s.name) nameSeen = true;
    if (s.name && s.say && hit(s.name, s.say)) both++;
    if (s.say && sayAt == null) sayAt = s.at - t0;
    if (s.name && !shotDone) { shotDone = true; await shot(page, testInfo, "055_お祝い"); }
    await page.waitForTimeout(50);
  }
  console.log(`CEL 1つめ: 名前を見た=${nameSeen} 重なった回数=${both} 吹き出しが出るまで=${Math.round(sayAt)}ms`);
  expect(nameSeen, "お祝いの名前が出た").toBe(true);
  expect(both, "お祝いの名前と吹き出しの字が同じ時に重ならない").toBe(0);
  expect(sayAt, "お祝いのあとに吹き出しが出る").not.toBeNull();
  await shot(page, testInfo, "055_お祝いのあとの吹き出し");
  // 2つめ: お祝いが出たら押して終わらせる → すぐ吹き出し
  await page.evaluate(() => document.querySelectorAll("#school-overlay .tap-say").forEach((e) => e.remove()));
  await page.evaluate((id) => window.School._fire(id), `spot-${items[1].spot}`);
  await expect(page.locator(".celebrate .cel-name")).toBeVisible({ timeout: 2000 });
  expect((await seen(page)).say, "お祝いの間は吹き出しを待たせる").toBeNull();
  const vp = page.viewportSize();
  const tEnd = Date.now();
  await page.touchscreen.tap(Math.round(vp.width / 2), 60);
  await expect.poll(async () => !!(await seen(page)).say, { timeout: 1000, message: "押すとすぐ吹き出しが出る" }).toBe(true);
  console.log(`CEL 2つめ: 押してから吹き出しまで ${Date.now() - tEnd}ms`);
  await expect(page.locator(".celebrate")).toHaveCount(0);
});

// 自己点検（2026-12-26）: 055 と #203（押した指のクリックが、出たばかりの吹き出しに当たらないようにする）が一緒に入った状態
test("お祝いと吹き出し（055 と #203）: お祝いを、あとで吹き出しの「×」が出る所で押して終わらせても、吹き出しはすぐには消えず、読める", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "スマホ 360×740 で確かめる");
  test.setTimeout(60_000);
  const item = D.items.filter((x) => x.scene === "corridor")[2];
  await page.goto("index.html#/");
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect.poll(() => page.evaluate(() => !!(window.Items && window.Items.ready())), { timeout: 10_000 }).toBe(true);
  await page.evaluate((id) => window.School._fire(id), `spot-${item.spot}`);
  await expect(page.locator(".celebrate .cel-name")).toBeVisible({ timeout: 2000 });
  // 待っている（まだ見えない）吹き出しの「×」の場所
  const x = await page.evaluate(() => { const b = document.querySelector("#school-overlay .tap-say.cel-wait .pop-x"); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  expect(x, "吹き出しはお祝いの間は待っている").not.toBeNull();
  await page.touchscreen.tap(Math.round(x.x), Math.round(x.y));
  await expect(page.locator(".celebrate")).toHaveCount(0, { timeout: 1000 });
  await page.waitForTimeout(600);
  const say = await seen(page);
  console.log(`CEL ×の所で押した: 吹き出しが見えている=${!!say.say}`);
  expect(say.say, "お祝いを終わらせた指で、吹き出しが消えていない").not.toBeNull();
  await shot(page, testInfo, "055_お祝いを押したあとの吹き出し");
  // 吹き出しの「×」を改めて押すと消える
  await page.touchscreen.tap(Math.round(x.x), Math.round(x.y));
  await expect(page.locator("#school-overlay .tap-say")).toHaveCount(0, { timeout: 1500 });
});

for (const [label, hash] of [["世界のロック", "#/room/rock/"], ["日本のロック", "#/jp/room/rock/"]]) {
  test(`長押しの案内（055）: ${label}の黒板で、下の案内・横向き・地域の字が全部、黒板の中にある`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "スマホ", "スマホ 360×740 で確かめる");
    await page.goto(`index.html${hash}`);
    await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => page.locator("#nodes g.node:not(.hidden)").count(), { timeout: 30_000 }).toBeGreaterThan(3);
    await page.waitForTimeout(800);
    const r = await page.evaluate(() => {
      const box = (document.querySelector(".board-wrap") || document.querySelector("#classroom")).getBoundingClientRect();
      const W = Math.min(innerWidth, box.right), L = Math.max(0, box.left);
      return ["#press-hint", "#orient-toggle", "#region-toggle"].map((sel) => {
        const el = document.querySelector(sel);
        if (!el || el.hidden || getComputedStyle(el).display === "none") return { sel, shown: false };
        const q = el.getBoundingClientRect();
        // 字そのものの幅（はみ出しているか）
        const range = document.createRange(); range.selectNodeContents(el); const t = range.getBoundingClientRect();
        return { sel, shown: true, l: Math.round(Math.min(q.left, t.left)), r: Math.round(Math.max(q.right, t.right)), L: Math.round(L), W: Math.round(W), clipped: el.scrollWidth > el.clientWidth + 1 };
      });
    });
    console.log(`HINT ${label}: ${JSON.stringify(r)}`);
    await shot(page, testInfo, `055_長押しの案内_${label}`);
    const hint = r.find((x) => x.sel === "#press-hint");
    // 2段まで。右下の「ズーム」と重ならない
    const bar = await page.evaluate(() => { const b = document.querySelector(".scale").getBoundingClientRect(); const z = document.querySelector(".zoom-toggle:not([hidden])"); const zr = z && z.offsetParent ? z.getBoundingClientRect() : null; return { h: b.height, l: b.left, r: b.right, t: b.top, b: b.bottom, z: zr && { l: zr.left, r: zr.right, t: zr.top, b: zr.bottom } }; });
    console.log(`HINTBAR ${label}: ${JSON.stringify(bar)}`);
    expect(bar.h, "下のバーは2段まで").toBeLessThan(62);
    if (bar.z) expect(bar.r <= bar.z.l || bar.b <= bar.z.t, "下のバーが「ズーム」と重ならない").toBe(true);
    expect(hint.shown, "長押しの案内が出ている").toBe(true);
    for (const x of r.filter((y) => y.shown)) {
      expect(x.l, `${x.sel} の左が切れていない`).toBeGreaterThanOrEqual(x.L);
      expect(x.r, `${x.sel} の右が切れていない`).toBeLessThanOrEqual(x.W);
      expect(x.clipped, `${x.sel} の字が欄からはみ出していない`).toBe(false);
    }
  });
}
