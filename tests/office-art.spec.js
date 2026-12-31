// 指示書 079 の確認: 校長室の絵を細かくする（点を細かく・明かりと影・校長の小さな動き・描く速さ）。
// 謎の答えや、第2章に関わる物の場所は、このファイルにも画面の写真にも出さない（解き終えた記録だけを作ってから入る）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const M1 = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "mystery.json"), "utf8"));
const solvedM1 = { started: true, have: [], used: [], docs: [], solved: Object.fromEntries(Object.keys(M1.puzzles).map((k) => [k, true])), placed: [], frames: null, hints: {}, doneAt: "2026-12-30", lastSay: "", notes: [], noteSeen: 0 };

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript((m1) => {
    try {
      if (sessionStorage.getItem("o079")) return;
      sessionStorage.setItem("o079", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
      localStorage.setItem("mystery.v1", JSON.stringify(m1));
    } catch (_) { /* よい */ }
  }, solvedM1);
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
async function shot(page, testInfo, name) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.locator("#office .ofc-room").screenshot({ path: path.join(dir, `${name}.png`), scale: "css" });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}
async function enter(page) {
  await page.goto("index.html#/office/");
  await expect(page.locator("#office")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => !!(window.Office && window.Office._state().beat)), { timeout: 15_000 }).toBe(true);
}
const over = (a, b) => a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
// 校長は窓の前から動かない（指示書 098）。重なってよいのは窓だけ
test("校長室の絵（079・098）: 点が細かく、5つの居場所のどれでも校長は窓の前のまま、ほかの物と重ならず、部屋の中に収まる。楽器どうしも重ならない", async ({ page }, testInfo) => {
  await enter(page);
  const size = await page.evaluate(() => { const c = document.querySelector("#office .ofc-room"); return { w: c.width, h: c.height }; });
  expect(size, "点の数").toEqual(testInfo.project.name === "PC" ? { w: 480, h: 270 } : { w: 270, h: 300 });
  await page.evaluate(() => window.Office._place("window"));
  await page.waitForTimeout(400);
  await shot(page, testInfo, "079_校長室");
  let x0 = null;
  for (const p of ["window", "guitar", "epiano", "organ", "shelf"]) {
    await page.evaluate((q) => window.Office._place(q), p);
    await page.waitForTimeout(300);
    const b = await page.evaluate(() => window.Office._boxes());
    expect(b.me.place).toBe(p);
    expect(b.me.sit, `${p} で座らない`).toBe(false);
    if (x0 === null) x0 = b.me.x;
    expect(b.me.x, `${p}: 校長の横の位置が変わらない`).toBe(x0);
    expect(b.me.x >= 0 && b.me.x + b.me.w <= b.w && b.me.y >= 0 && b.me.y + b.me.h <= b.h, `${p}: 部屋の中`).toBe(true);
    for (const [k, r] of Object.entries(b.items)) if (k !== "window") expect(over(b.me, r), `校長が ${k} と重ならない ${JSON.stringify({ me: b.me, r })}`).toBe(false);
    const hgt = b.me.h / b.h;
    expect(hgt > 0.15 && hgt < 0.32, `${p}: 校長の大きさ ${hgt.toFixed(2)}`).toBe(true);
  }
  // 楽器と家具は、互いに重ならず、部屋の中
  const b = await page.evaluate(() => window.Office._boxes());
  const ks = Object.keys(b.items).filter((k) => k !== "window");
  for (const k of ks) { const r = b.items[k]; expect(r.x >= 0 && r.y >= 0 && r.x + r.w <= b.w && r.y + r.h <= b.h, `${k} が部屋の中`).toBe(true); }
  for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) expect(over(b.items[ks[i]], b.items[ks[j]]), `${ks[i]} と ${ks[j]} が重ならない`).toBe(false);
});

test("校長室の絵（079）: 1コマを描く時間が平均8ミリ秒以内。部屋を出ると描くのをやめる", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "スマホの確認の設定で測る");
  await enter(page);
  await page.waitForTimeout(800);
  await page.evaluate(() => window.Office._perfReset());
  // 居場所が変わって物が明るくなるところを含めて測る（盤が飛ぶあいだは tests/office-magic.spec.js で測る）
  for (const p of ["guitar", "organ", "shelf", "epiano", "window"]) { await page.evaluate((q) => { const s = window.Office; s._place(q); }, p); await page.waitForTimeout(600); }
  const pf = await page.evaluate(() => window.Office._perf());
  console.log(`ART079 描いたコマ=${pf.n} 平均=${pf.avg.toFixed(2)}ms 最後=${pf.last.toFixed(2)}ms`);
  expect(pf.n, "描いている").toBeGreaterThan(30);
  expect(pf.avg, "1コマの平均").toBeLessThanOrEqual(8);
  await page.goto("index.html#/");
  await expect(page.locator("#office")).toBeHidden();
  const n0 = (await page.evaluate(() => window.Office._perf())).n;
  await page.waitForTimeout(1200);
  expect((await page.evaluate(() => window.Office._perf())).n, "部屋を出たら描かない").toBe(n0);
});

test("校長室の絵（079）: 動きを減らす設定では、星・窓の灯り・カーテンが止まる", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "スマホだけ");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await enter(page);
  await page.locator("#office button", { hasText: "止める" }).first().click(); // 話を止めて、絵だけを見る
  await page.waitForTimeout(500);
  const grab = () => page.evaluate(() => document.querySelector("#office .ofc-room").toDataURL());
  const a = await grab();
  await page.waitForTimeout(2500);
  expect(await grab(), "絵が変わらない").toBe(a);
});
