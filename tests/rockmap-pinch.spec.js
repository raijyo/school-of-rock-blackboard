// 指示書 133: 「ロックの街めぐり」の板書を、スマホは2本の指で、PC は Ctrl を押しながらホイールで広げる・縮める
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

async function open(page, h = "#/rock/") {
  await page.goto(`/index.html${h}`);
  await expect(page.locator("#rock .rk-svg")).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
}
const st = (page) => page.evaluate(() => window.RockMap._state());
// 画面の中の場所（.rk-scroll の中）の、板書の中の場所
const boardAt = (page, x, y) => page.evaluate(([x, y]) => {
  const svg = document.querySelector("#rock .rk-svg"), p = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM().inverse());
  return [p.x, p.y];
}, [x, y]);
const scrollBox = (page) => page.locator("#rock .rk-scroll").boundingBox();
async function shot(page, testInfo, name) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `${name}.png`) });
  const out = path.join(testInfo.outputDir, "..", "rock-133");
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, `${testInfo.project.name}-${name}.png`), buf);
}

// 2本の指（本当のタッチの入力。ブラウザのスクロールや拡大と同じ道を通る）
async function pinch(page, cx, cy, d0, d1, steps = 12, dy = 0) {
  const cdp = await page.context().newCDPSession(page);
  const pts = (d, y) => [{ x: cx - d / 2, y: cy + y, id: 1 }, { x: cx + d / 2, y: cy + y, id: 2 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pts(d0, 0) });
  for (let i = 1; i <= steps; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pts(d0 + ((d1 - d0) * i) / steps, (dy * i) / steps) });
    await page.waitForTimeout(16);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(150);
  await cdp.detach();
}

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

test("指で広げる（133）: スマホで、広げる・縮める・動かす・街の丸を押す、が混ざらない。指の間の場所は動かない", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "スマホの2本の指");
  await open(page);
  const b = await scrollBox(page);
  const cx = b.x + b.width / 2, cy = b.y + b.height / 2;
  // 全体から
  await page.locator("#rock .rk-zoom").click();
  let s = await st(page);
  expect(s.whole).toBe(true);
  expect(s.k).toBeCloseTo(s.min, 3);
  // 丸の上から広げても、丸を押したことにならない（板書のまん中あたりの丸。端の近くは、板書の外に余白を作らないので、指の間からずれる）
  const lon = await page.locator('.rk-box[data-id="detroit"] .rk-hit').boundingBox();
  const mx = lon.x + lon.width / 2, my = lon.y + lon.height / 2;
  const before = await boardAt(page, mx, my);
  await pinch(page, mx, my, 40, 160);
  s = await st(page);
  expect(s.k, "広がった").toBeGreaterThan(s.min * 2);
  expect(s.sel, "丸を押したことにならない").toBe(null);
  await expect(page.locator("#rock .rk-card")).toBeHidden();
  const after = await boardAt(page, mx, my);
  expect(Math.hypot(after[0] - before[0], after[1] - before[1]), "指の間の板書の場所（板書の上で）").toBeLessThan(12);
  // 字はにじまない: 絵は、いちばん大きくしたときの大きさで描いてあり、画面の大きさには縮めて見せるだけ（小さい絵を引きのばさない）。ページごとの拡大もしない
  const sharp = await page.evaluate(() => {
    const svg = document.querySelector("#rock .rk-svg"), S = window.RockMap._state(), m = new DOMMatrix(getComputedStyle(svg).transform);
    return { w: +svg.getAttribute("width"), want: Math.ceil(2240 * S.max), scale: m.a, k: S.k, max: S.max, shown: svg.getBoundingClientRect().width, vv: window.visualViewport.scale };
  });
  expect(sharp.w).toBe(sharp.want);
  expect(sharp.scale).toBeCloseTo(sharp.k / sharp.max, 4);
  expect(sharp.scale, "縮めるだけ").toBeLessThanOrEqual(1);
  expect(sharp.shown).toBeCloseTo(2240 * sharp.k, 0);
  expect(sharp.vv, "ページごとの拡大はしない").toBe(1);
  await shot(page, testInfo, "133_広げた");
  // いちばん大きくしても、名前の字が 20px くらいで止まる
  await pinch(page, cx, cy, 60, 360);
  await pinch(page, cx, cy, 60, 360);
  s = await st(page);
  expect(s.k).toBeCloseTo(s.max, 3);
  const h = await page.evaluate(() => { const t = document.querySelector("#rock .rk-svg .rk-who"); return parseFloat(getComputedStyle(t).fontSize) * window.RockMap._state().k; });
  expect(h, "名前の字の大きさ（px）").toBeGreaterThanOrEqual(19);
  expect(h).toBeLessThanOrEqual(22);
  // 縮めると、全体で止まる
  await pinch(page, cx, cy, 300, 30);
  await pinch(page, cx, cy, 300, 30);
  s = await st(page);
  expect(s.k).toBeCloseTo(s.min, 3);
  expect(s.sel).toBe(null);
  // 1本の指で動かすのは今までどおり（大きさは変わらない）
  await page.locator("#rock .rk-zoom").click();
  s = await st(page);
  const k1 = s.k;
  const sc0 = await page.evaluate(() => { const e = document.querySelector("#rock .rk-scroll"); return [e.scrollLeft, e.scrollTop]; });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: cx, y: cy, id: 1 }] });
  for (let i = 1; i <= 10; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: cx - i * 12, y: cy - i * 8, id: 1 }] }); await page.waitForTimeout(16); }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(600);
  await cdp.detach();
  const sc1 = await page.evaluate(() => { const e = document.querySelector("#rock .rk-scroll"); return [e.scrollLeft, e.scrollTop]; });
  expect(sc1[0] - sc0[0] + (sc1[1] - sc0[1]), "1本の指で動いた").toBeGreaterThan(60);
  expect((await st(page)).k).toBe(k1);
  expect((await st(page)).sel, "動かしても、丸を押したことにならない").toBe(null);
  // 街の丸を押すと、今までどおり開く
  await page.evaluate(() => document.querySelector('.rk-box[data-id="memphis"]').scrollIntoView({ block: "center", inline: "center" }));
  await page.waitForTimeout(700); // 広げた直後の押しは受けないので、少し待つ
  const mem = await page.locator('.rk-box[data-id="memphis"] .rk-hit').boundingBox();
  await page.touchscreen.tap(mem.x + mem.width / 2, mem.y + mem.height / 2);
  await expect(page.locator("#rock .rk-card h3")).toContainText("メンフィス");
});

test("指で広げる（133）: 途中の大きさから「全体を見る」「大きく」。画面が縮んだとき・向きを変えたときも、見ていた所が真ん中に残る", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "スマホで見る");
  await open(page);
  const b = await scrollBox(page);
  await pinch(page, b.x + b.width / 2, b.y + b.height / 2, 200, 150); // 「大きく」と「全体」の間へ
  let s = await st(page);
  expect(s.k).toBeLessThan(s.near - 0.01);
  expect(s.k).toBeGreaterThan(s.min + 0.01);
  await expect(page.locator("#rock .rk-zoom")).toHaveText("全体を見る");
  await page.locator("#rock .rk-zoom").click();
  s = await st(page);
  expect(s.k).toBeCloseTo(s.min, 3);
  const fits = await page.evaluate(() => { const e = document.querySelector("#rock .rk-scroll"); return e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1; });
  expect(fits, "全体が画面におさまる").toBe(true);
  await expect(page.locator("#rock .rk-zoom")).toHaveText("🔍 大きく");
  await page.locator("#rock .rk-zoom").click();
  s = await st(page);
  expect(s.k).toBeCloseTo(s.near, 3);
  // 途中の大きさで、小さいプレーヤーが出て画面が縮む
  await pinch(page, b.x + b.width / 2, b.y + b.height / 2, 200, 240);
  s = await st(page);
  const k0 = s.k, c0 = s.c;
  await page.evaluate(() => document.body.classList.add("rp-tall"));
  await page.waitForTimeout(400);
  s = await st(page);
  expect(s.k, "大きさは今のまま").toBeCloseTo(k0, 3);
  expect(Math.hypot(s.c[0] - c0[0], s.c[1] - c0[1]), "真ん中に見ていた所（板書の上で）").toBeLessThan(8);
  await page.evaluate(() => document.body.classList.remove("rp-tall"));
  await page.waitForTimeout(400);
  // 向きを変える
  const c1 = (await st(page)).c;
  await page.setViewportSize({ width: 740, height: 360 });
  await page.waitForTimeout(500);
  s = await st(page);
  expect(Math.hypot(s.c[0] - c1[0], s.c[1] - c1[1]), "横向きでも真ん中に見ていた所").toBeLessThan(8);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.waitForTimeout(500);
  s = await st(page);
  expect(Math.hypot(s.c[0] - c1[0], s.c[1] - c1[1]), "縦に戻しても").toBeLessThan(8);
});

test("指で広げる（133）: PC は Ctrl を押しながらホイールで広げる・縮める。カーソルの下の場所は動かない。ホイールだけなら今までどおり動く", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "PC のホイール");
  await open(page);
  const b = await scrollBox(page);
  const x = b.x + b.width * 0.4, y = b.y + b.height * 0.55;
  // 板書のまん中あたりを画面に出しておく（端の近くは、板書の外に余白を作らないので、カーソルの下からずれる）
  await page.evaluate(() => document.querySelector('.rk-box[data-id="detroit"]').scrollIntoView({ block: "center", inline: "center" }));
  await page.waitForTimeout(200);
  await page.mouse.move(x, y);
  let s = await st(page);
  const k0 = s.k, p0 = await boardAt(page, x, y);
  await page.keyboard.down("Control");
  for (let i = 0; i < 2; i++) { await page.mouse.wheel(0, -100); await page.waitForTimeout(60); }
  await page.keyboard.up("Control");
  await page.waitForTimeout(150);
  s = await st(page);
  expect(s.k, "広がった").toBeGreaterThan(k0 * 1.1);
  const p1 = await boardAt(page, x, y);
  expect(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), "カーソルの下の場所（板書の上で）").toBeLessThan(10);
  await page.keyboard.down("Control");
  for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, 100); await page.waitForTimeout(60); }
  await page.keyboard.up("Control");
  await page.waitForTimeout(150);
  s = await st(page);
  expect(s.k, "縮めると全体で止まる").toBeCloseTo(s.min, 3);
  expect(await page.evaluate(() => window.visualViewport.scale)).toBe(1);
  await page.keyboard.down("Control");
  for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, -100); await page.waitForTimeout(40); }
  await page.keyboard.up("Control");
  await page.waitForTimeout(150);
  s = await st(page);
  expect(s.k).toBeCloseTo(s.max, 3);
  // ホイールだけなら動くだけ
  const sc0 = await page.evaluate(() => document.querySelector("#rock .rk-scroll").scrollTop);
  await page.mouse.wheel(0, 200);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => document.querySelector("#rock .rk-scroll").scrollTop)).toBeGreaterThan(sc0);
  expect((await st(page)).k).toBe(s.k);
  // キーボードだけで、今までどおり街の丸を開ける
  await page.locator('.rk-box[data-id="london70"]').focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#rock .rk-card h3")).toContainText("ロンドン");
  await shot(page, testInfo, "133_広げた");
});

// 遅いスマホ: 広げている間の1コマ。指の動きを毎コマ1回ずつ送り、コマとコマの間の時間を測る（広げる → 縮める → 広げる）
// （外から1つずつタッチを送ると、遅くした CPU では送るのが1コマより遅く、描き直しの重さが測れないので、ページの中でタッチの知らせを作って送る）
test("指で広げる（133）: CPU を4倍遅くしても、広げている間の1コマは33ミリ秒以内", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.waitForTimeout(500);
  const r = await page.evaluate(async () => {
    const sc = document.querySelector("#rock .rk-scroll"), rb = sc.getBoundingClientRect();
    const cx = rb.left + rb.width / 2, cy = rb.top + rb.height / 2;
    const send = (type, d) => {
      const t = d == null ? [] : [{ identifier: 1, clientX: cx - d / 2, clientY: cy }, { identifier: 2, clientX: cx + d / 2, clientY: cy }];
      const ev = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(ev, "touches", { value: t });
      sc.dispatchEvent(ev);
    };
    const frame = () => new Promise((ok) => requestAnimationFrame(ok));
    const f = [];
    for (const [d0, d1] of [[80, 320], [320, 80], [80, 260]]) {
      send("touchstart", d0);
      let last = await frame();
      for (let i = 1; i <= 40; i++) {
        send("touchmove", d0 + ((d1 - d0) * i) / 40);
        const t = await frame();
        if (i > 1) f.push(t - last); // 1つ目は、止まっていた所から動き出すまでの時間が入るので数えない
        last = t;
      }
      send("touchend", null);
      await new Promise((ok) => setTimeout(ok, 300));
    }
    f.sort((a, b) => a - b);
    return { n: f.length, med: +f[Math.floor(f.length / 2)].toFixed(1), p95: +f[Math.floor(f.length * 0.95)].toFixed(1), max: +f[f.length - 1].toFixed(1), k: window.RockMap._state().k };
  });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  console.log(`ROCKPINCH133 1コマ: ${JSON.stringify(r)}`);
  expect(r.n).toBe(117);
  // 33ミリ秒は 60Hz の画面の2コマ分（33.3）。時計の細かさの分だけ上に余裕を見る
  expect(r.max, "広げている間のいちばん長い1コマ（ミリ秒）").toBeLessThanOrEqual(33.5);
});
