// スマホの読み込みを軽くする（指示書 004）の確認
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const { enterByMap } = require("./school-helpers");
const { compact, expand, raw } = require("./graph-data");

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

const g0 = raw();
const v2 = JSON.stringify(compact(g0));
const v1 = JSON.stringify(expand(g0));
const serve = (page, body) => page.route("**/data/graph.json*", (route) => route.fulfill({ contentType: "application/json", body }));

// 開いてから5秒の間に読み込んだ量（圧縮前のバイト数）を、ファイルの種類ごとに数える
async function measure(page, hash) {
  const got = new Map();
  page.on("response", async (r) => {
    try {
      const b = await r.body();
      const u = new URL(r.url());
      const name = u.pathname.split("/").pop() || u.pathname;
      got.set(name, (got.get(name) || 0) + b.length);
    } catch (_) { /* 中身のない応答 */ }
  });
  await page.goto(`index.html${hash}`);
  await page.waitForTimeout(5000);
  return got;
}
const mb = (n) => (n / 1024 / 1024).toFixed(2);

for (const [label, body] of [["形2", () => v2], ["元の形", () => v1]]) {
  test(`軽くする（004）: スマホの幅で #/room/rock/ を開いて5秒に読む量（graph.json ${label}）`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "スマホ", "スマホの幅で測る");
    await serve(page, body());
    const got = await measure(page, "#/room/rock/");
    await expect(page.locator("#nodes g.node:not(.hidden)").first()).toBeVisible();
    const total = [...got.values()].reduce((a, b) => a + b, 0);
    const rows = [...got.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${mb(v)}MB`);
    console.log(`LITE ${label} total=${mb(total)}MB ${rows.join(" / ")}`);
    // 004 の上限は 7MB。日本のアーティストを500組以上増やしたので 8MB にした（2026-12-29、069 の質問1）。減らすのは指示書 073
    if (label === "形2") expect(total, "5秒で読み込む量（圧縮前）").toBeLessThanOrEqual(8 * 1024 * 1024);
  });
}

for (const [label, body] of [["形2", () => v2], ["元の形", () => v1]]) {
  test(`軽くする（004）: graph.json が${label}でも、教室・解説（ウンチク）・廊下が動き、写真は正しい人のもの`, async ({ page }, testInfo) => {
    await serve(page, body());
    await page.goto("index.html#/room/rock/");
    await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => page.locator("#nodes g.node:not(.hidden)").count(), { timeout: 30_000 }).toBeGreaterThan(3);
    // 人、つながり、それぞれの出典が graph.json（元の形に戻したもの）と同じ
    const got = await page.evaluate(() => JSON.stringify({ n: window.__board.all().nodes.length, e: window.__board.all().edges }));
    const want = expand(g0);
    const gj = JSON.parse(got);
    expect(gj.n).toBe(want.nodes.length);
    expect(gj.e.length).toBe(want.edges.length);
    expect(gj.e).toEqual(want.edges);
    // 黒板を動かしたあとも、写真は faces.json のその人のもの
    const faces = await page.evaluate(() => fetch("data/faces.json").then((r) => r.json()));
    const box = await page.locator("#board").boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 400);
    await page.waitForTimeout(800);
    const bad = await page.evaluate((faces) => {
      const out = [];
      for (const g of document.querySelectorAll("#nodes g.node:not(.hidden)")) {
        const f = faces.faces[g.dataset.id];
        const img = g.querySelector("image");
        if (!f) { if (img) out.push(`${g.dataset.id}: 写真がないはずの人に写真`); continue; }
        if (!img) { out.push(`${g.dataset.id}: 写真がない`); continue; }
        const href = img.getAttribute("href") || img.dataset.href || ""; // 画面から遠い人は、近づくまで読み込まない（data-href）
        const vb = img.parentNode.getAttribute("viewBox").split(" ").map(Number);
        const want = [(f[1] % faces.cols) * faces.tile, Math.floor(f[1] / faces.cols) * faces.tile];
        if (!href.includes(`faces-${f[0]}.jpg`) || vb[0] !== want[0] || vb[1] !== want[1]) out.push(`${g.dataset.id}: ちがう写真 ${href} ${vb}`);
      }
      return out;
    }, faces);
    expect(bad).toEqual([]);
    // 解説を開くと、ウンチク（about.json）がそのときに読み込まれて出る
    const beatles = g0.nodes.find((n) => n.name === "The Beatles").id;
    await page.evaluate((id) => window.__board.select(id), beatles);
    await expect(page.locator("#panel .bio, #panel .trivia .about").first()).toBeVisible({ timeout: 15_000 });
    // 廊下と、ドット絵の教室の生徒にも写真の顔
    await page.goto("index.html#/");
    await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
    await enterByMap(page, page.locator(".school-map .map-room").first());
    await expect.poll(() => page.evaluate(() => window.School._room().scene), { timeout: 15_000 }).toBe("classroom");
    await expect.poll(() => page.locator(".seat-face").count(), { timeout: 15_000 }).toBeGreaterThan(0);
    const bg = await page.locator(".seat-face").first().evaluate((e) => e.style.backgroundImage);
    expect(bg).toContain("faces-");
  });
}
