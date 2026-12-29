// 表示の重なりと小さい文字（指示書 003）の確認。スマホ（360×740）と PC（1280×800）で、教室（黒板）を開いた直後に測る
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* 使えなくてもよい */ }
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
const graph = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "graph.json"), "utf8"));
const idOf = (name) => (graph.nodes.find((n) => n.name === name) || {}).id;

async function openRoom(page, hash) {
  await page.goto(`index.html${hash}`);
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => page.locator("#nodes g.node:not(.hidden)").count(), { timeout: 30_000 }).toBeGreaterThan(3);
  await page.waitForTimeout(1400);
}

// 画面に見えている人の名前と、年・アルバムの字の大きさ（画面の上での px）
const fontSizes = (page) => page.evaluate(() => {
  const board = document.getElementById("board").getBoundingClientRect();
  const out = { name: [], sub: [] };
  for (const g of document.querySelectorAll("#nodes g.node:not(.hidden)")) {
    for (const [cls, list] of [["name", out.name], ["sub", out.sub]]) {
      for (const t of g.querySelectorAll(`text.${cls}`)) {
        if (!t.textContent.trim() || getComputedStyle(t).display === "none" || getComputedStyle(t).visibility === "hidden" || +getComputedStyle(t).opacity === 0) continue;
        const r = t.getBoundingClientRect();
        if (r.width === 0 || r.right < board.left || r.left > board.right || r.bottom < board.top || r.top > board.bottom) continue;
        const m = t.getScreenCTM();
        const px = parseFloat(getComputedStyle(t).fontSize) * Math.hypot(m.a, m.b);
        list.push({ px: Math.round(px * 10) / 10, text: t.textContent.slice(0, 20) });
      }
    }
  }
  return out;
});
const boxes = (page, sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => {
  const s = getComputedStyle(e); return s.display !== "none" && s.visibility !== "hidden" && e.getBoundingClientRect().width > 0;
}).map((e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, text: (e.textContent || "").trim().slice(0, 12) }; }), sel);
const hit = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;

const ROOMS = [["rock", "#/room/rock/"], ["pop", "#/room/pop/"], ["jazz", "#/room/jazz/"], ["blues", "#/room/blues/"], ["soul", "#/room/soul/"], ["hiphop", "#/room/hiphop/"],
  ["electronic", "#/room/electronic/"], ["folk", "#/room/folk/"], ["reggae", "#/room/reggae/"], ["classical", "#/room/classical/"],
  ["jp_rock", "#/jp/room/rock/"], ["jp_pop", "#/jp/room/pop/"]];

for (const [label, hash] of ROOMS) {
  test(`表示（003）: ${label} を開いた直後、字が読める大きさで、ズームの部品が年の目盛りと人に重ならない`, async ({ page }, testInfo) => {
    await openRoom(page, hash);
    const f = await fontSizes(page);
    const minName = Math.min(...f.name.map((x) => x.px)), minSub = f.sub.length ? Math.min(...f.sub.map((x) => x.px)) : null;
    console.log(`LAYOUT ${testInfo.project.name} ${label} names=${f.name.length} minName=${minName} subs=${f.sub.length} minSub=${minSub}`);
    expect(minName, "いちばん小さい名前").toBeGreaterThanOrEqual(11);
    if (minSub != null) expect(minSub, "いちばん小さい年・アルバム").toBeGreaterThanOrEqual(9);
    // ズームの部品は、開いた直後はしまってあり、「🔍 ズーム」のボタンだけ（指示書 003）
    await expect(page.locator(".zoom")).toBeHidden();
    await expect(page.locator("#zoom-toggle")).toBeVisible();
    const ruler = await boxes(page, "#ruler > *, #decades text");
    const tg = (await boxes(page, "#zoom-toggle"))[0];
    expect(ruler.filter((x) => x.text && hit(tg, x)).map((x) => x.text), "ズームのボタンが年の目盛りに重ならない").toEqual([]);
    // 開いたズームの部品も、年の目盛りに重ならない
    await page.locator("#zoom-toggle").click();
    await expect(page.locator(".zoom")).toBeVisible();
    const zoom = await boxes(page, ".zoom");
    const zr = zoom[0];
    const overRuler = zr ? ruler.filter((x) => x.text && hit(zr, x)).map((x) => x.text) : [];
    expect(overRuler, "開いたズームの部品が年の目盛りに重ならない").toEqual([]);
    const faces = await page.evaluate(() => [...document.querySelectorAll("#nodes g.node:not(.hidden) circle.ring")].map((c) => {
      const r = c.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, id: c.closest(".node").dataset.id };
    }));
    const under = zr ? faces.filter((p) => p.x > zr.l && p.x < zr.r && p.y > zr.t && p.y < zr.b).length : 0;
    console.log(`LAYOUT ${testInfo.project.name} ${label} zoom=${JSON.stringify(zr)} overRuler=${JSON.stringify(overRuler)} facesUnderZoom=${under}`);
    if (label === "rock" || label === "classical" || label === "jp_rock") await shot(page, testInfo, `003_${label}_ズームを開いた`);
    // 6秒たつと、ひとりでにしまう
    await expect(page.locator(".zoom")).toBeHidden({ timeout: 9000 });
    if (label === "rock" || label === "classical" || label === "jazz" || label === "jp_rock") await shot(page, testInfo, `003_${label}`);
  });
}

for (const [label, name, hash] of [["beatles", "The Beatles", "#/room/rock/"], ["armstrong", "Louis Armstrong", "#/room/jazz/"],
  ["mozart", "Wolfgang Amadeus Mozart", "#/room/classical/"], ["akfg", "Asian Kung-Fu Generation", "#/jp/room/rock/"]]) {
  test(`表示（003）: ${label} を選んだとき、左右の列が写真と名前に重ならない`, async ({ page }, testInfo) => {
    const id = idOf(name);
    expect(id, name).toBeTruthy();
    await openRoom(page, `${hash}${encodeURIComponent(id)}`);
    const g = page.locator(`#nodes g.node[data-id="${id}"]`);
    const ring = await g.locator("circle.ring").boundingBox();
    if (testInfo.project.name === "スマホ") await page.touchscreen.tap(ring.x + ring.width / 2, ring.y + ring.height / 2);
    else await page.mouse.click(ring.x + ring.width / 2, ring.y + ring.height / 2);
    await expect(page.locator("#sides")).toBeVisible({ timeout: 10_000 });
    await page.waitForTimeout(900);
    const me = await page.evaluate((id) => {
      const g = document.querySelector(`#nodes g.node[data-id="${CSS.escape(id)}"]`);
      const box = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
      return { face: box(g.querySelector("circle.ring")), name: g.querySelector("text.name") ? box(g.querySelector("text.name")) : null };
    }, id);
    const sides = await boxes(page, "#sides .side");
    const cover = sides.filter((s) => hit(s, me.face) || (me.name && hit(s, me.name)));
    console.log(`LAYOUT ${testInfo.project.name} select-${label} face=${JSON.stringify(me.face)} name=${JSON.stringify(me.name)} sides=${JSON.stringify(sides)} cover=${cover.length}`);
    expect(cover.length, "左右の列が、選んだ人の写真と名前に重ならない").toBe(0);
    await shot(page, testInfo, `003_選んだ_${label}`);
  });
}
