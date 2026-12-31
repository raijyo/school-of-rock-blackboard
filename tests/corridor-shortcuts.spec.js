// 指示書 062 の確認: 案内図の近道（校内News・校長室・額の壁）、額の壁の場所と大きさ、窓からのぞく写真の顔
const { test, expect } = require("@playwright/test");
const { openMap, closeMap, mapClick } = require("./school-helpers");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");
const FACESJ = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "faces.json"), "utf8"));
const FACES = FACESJ.faces;
// 窓の顔は、その教室の小さなまとまり（指示書 088）にいれば、そこの場所。いなければ大きなまとまりの場所
const faceAt = (id, ed, room) => { const ids = (FACESJ.rooms || {})[`${ed}|${room}`] || [], i = ids.indexOf(id); return i >= 0 ? { sheet: `r:${ed}-${room}`, i } : { sheet: FACES[id][0], i: FACES[id][1] }; };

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
  await page.screenshot({ path: path.join(dir, `${name}.png`), scale: "css" });
}
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());
const peeks = (page) => page.evaluate(() => window.School._peeks());
const ready = (page) => page.evaluate(() => !!(window.Mystery && window.Mystery.ready() && window.Items && window.Items.ready()));
async function corridor(page, hash) {
  await page.goto("about:blank");
  await page.goto(`index.html${hash}`);
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect.poll(() => ready(page), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(300);
}
const go = (page, id) => page.locator(`.school-map .map-go[data-go="${id}"]`);
const rectOf = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } : null; }, sel);
const overlap = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;

for (const [label, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
  test(`近道（062）: ${label}の廊下で、校長室のボタンは扉の前まで走って吹き出しが出る。走っている間にもう一度押すとすぐ着く`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await corridor(page, hash);
    // 謎解きを始める前は「額の壁」のボタンはない（全体マップの中。指示書 069）
    await openMap(page);
    await expect(go(page, "spot-frames")).toBeHidden();
    for (const id of ["news", "spot-principal"]) {
      const r = await rectOf(page, `.school-map .map-go[data-go="${id}"]`);
      expect(r, `${id} のボタン`).toBeTruthy();
      expect(r.h, `${id} のボタンは 44px 以上`).toBeGreaterThanOrEqual(44);
    }
    await shot(page, testInfo, `062_案内図_${label}`);
    await closeMap(page);
    // 右下の小さな地図が、自分と「持ち物」を隠さない（指示書 069）
    const map = await rectOf(page, "#mini-map");
    const me = (await page.evaluate(() => window.School._touchables())).find((q) => q.id === "me");
    expect(me.y + me.h / 2, "自分の足もとは小さな地図より上").toBeLessThan(map.t + 1);
    const bag = await rectOf(page, ".items-open");
    if (bag) expect(overlap(bag, map), "小さな地図と持ち物が重ならない").toBeFalsy();

    // 校長室は廊下のいちばん奥。押すと走り出し、もう一度押すとすぐ着いて、吹き出しが出る
    const t0 = Date.now();
    await mapClick(page, go(page, "spot-principal"));
    await expect.poll(async () => (await dbg(page)).pending, { timeout: 3000 }).toBe("spot-principal");
    await page.waitForTimeout(150);
    await mapClick(page, go(page, "spot-principal"));
    const say = page.locator("#school-overlay .tap-say");
    await expect(say).toContainText("校長室", { timeout: 1500 });
    console.log(`SHORTCUT ${label} 校長室: 2回目で ${Date.now() - t0}ms`);
    // 校長室の扉を調べたので、謎解きが始まり、その場で「額の壁」のボタンが出る
    await openMap(page);
    await expect(go(page, "spot-frames")).toBeVisible({ timeout: 5000 });
    await closeMap(page);
    await page.evaluate(() => window.School._resetTouch());

    // 額の壁: 1回押すと前まで走り、着いたら吹き出し（もう一度押さなくてよい）
    await mapClick(page, go(page, "spot-frames"));
    await expect(say).toContainText("額", { timeout: 8000 });
    await page.waitForTimeout(400);
    await shot(page, testInfo, `062_額の壁_${label}`);
    // 額の壁は、窓・名札・News の掲示板と重ならず、目の高さ（壁の窓より下）にある
    const d = await dbg(page);
    const fr = (await page.evaluate(() => window.School._touchables())).find((q) => q.id === "spot-frames");
    expect(fr, "額の壁が押せるもの").toBeTruthy();
    expect(fr.mark, "額の壁に目印").toBe(true);
    expect(fr.h, "額の壁は大きい").toBeGreaterThanOrEqual(24 * d.scale * 0.9);
    for (const sel of [".plate-label", ".news-obj", ".notice-board"]) {
      const rs = await page.evaluate((s) => [...document.querySelectorAll(`#school-overlay ${s}`)].map((e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; }).filter((r) => r.r > r.l), sel);
      const box = { l: fr.x - fr.w / 2, r: fr.x + fr.w / 2, t: fr.y - fr.h / 2, b: fr.y + fr.h / 2 };
      for (const r of rs) expect(overlap(box, r), `額の壁と ${sel} が重ならない`).toBeFalsy();
    }

    // 校内News: 前まで走って、着いたら校内Newsが開く
    await page.evaluate(() => window.School._resetTouch());
    await mapClick(page, go(page, "news"));
    await expect.poll(() => page.evaluate(() => location.hash), { timeout: 8000 }).toContain("/news");
  });
}

test("近道（062）: 教室のボタンも、走っている間にもう一度押すとすぐ着く", async ({ page }) => {
  test.setTimeout(60_000);
  await corridor(page, "#/");
  const btns = page.locator(".school-map .map-room:not([disabled])");
  const last = btns.nth((await btns.count()) - 1);
  await mapClick(page, last);
  await page.waitForTimeout(120);
  const mid = await dbg(page);
  expect(mid.atDoor, "まだ着いていない").toBeNull();
  await mapClick(page, last);
  await expect.poll(async () => (await dbg(page)).atDoor, { timeout: 800, message: "2回目ですぐ着く" }).not.toBeNull();
});

for (const [label, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
  test(`窓の顔（062）: ${label}の廊下の窓に、その人の写真の顔が出る（別の人の顔にならない）`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await corridor(page, hash);
    await page.evaluate(() => window.School._speed(4));
    const seen = new Map();
    const until = Date.now() + 25_000;
    let shotTaken = false;
    while (Date.now() < until && seen.size < 4) {
      for (const p of (await peeks(page)).now) {
        if (!p.shown || !p.shown.face) continue;
        const want = FACES[p.id];
        expect(want, `${p.name} は写真のある人`).toBeTruthy();
        expect(p.face, `${p.name} の顔は、その人のシートの場所`).toEqual(faceAt(p.id, hash === "#/jp/" ? "jp" : "world", p.rooms[0]));
        const min = testInfo.project.use.isMobile ? 40 : 56; // 指示書 064 で大きくした
        expect(p.shown.px, `${p.name} の顔の大きさ（px）`).toBeGreaterThanOrEqual(min);
        seen.set(p.id, p.name);
        if (!shotTaken && p.shown.off === 0) { shotTaken = true; await shot(page, testInfo, `062_窓の写真の顔_${label}`); }
      }
      await page.waitForTimeout(150);
    }
    console.log(`PEEKFACE ${label}: ${[...seen.values()].join("、")}`);
    expect(seen.size, "写真の顔が出た").toBeGreaterThan(0);
  });
}
