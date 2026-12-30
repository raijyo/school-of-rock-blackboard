// 指示書 081 の確認: 音楽室の絵を細かくする（点の細かさ・押せる物の順と行き先と大きさ・楽器を光らせる・描く速さ・部屋を出ると止まる）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const ORDER = ["guitar", "bass", "drums", "keys", "vocal", "wind"]; // 今までと同じ順（ギター・ベース・ドラム・鍵盤・ボーカル・管楽器）

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (sessionStorage.getItem("m081")) return;
      sessionStorage.setItem("m081", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
async function shot(page, testInfo, name) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.locator("#music-room").screenshot({ path: path.join(dir, `${name}.png`), scale: "css" });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}
const art = (page) => page.evaluate(() => (window.Music && window.Music._art ? window.Music._art() : null));
async function enter(page) {
  await page.goto("index.html#/music/");
  await expect(page.locator("#music .music-spot")).toHaveCount(6, { timeout: 30_000 });
  await expect(page.locator("#music .music-spot.wait")).toHaveCount(0);
  await page.waitForTimeout(400);
}
const pc = (testInfo) => testInfo.project.name === "PC";
const overlap = (a, b) => a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;

test("音楽室の絵（081）: 点の細かさ、押せる物は今までの順で 44px 以上、重ならない", async ({ page }, testInfo) => {
  await enter(page);
  const a = await art(page);
  expect([a.w, a.h], "絵の点").toEqual(pc(testInfo) ? [480, 270] : [270, 240]);
  const g = await page.evaluate(() => {
    const rb = document.querySelector("#music-room").getBoundingClientRect(), cv = document.querySelector("#music-canvas").getBoundingClientRect();
    const box = (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
    return { room: { x: rb.left, y: rb.top, w: rb.width, h: rb.height }, cv: { x: cv.left, y: cv.top, w: cv.width, h: cv.height },
      spots: [...document.querySelectorAll("#music .music-spot")].map((e) => ({ id: e.dataset.inst, ...box(e) })),
      frames: [...document.querySelectorAll("#music .music-frame")].map((e) => ({ label: e.getAttribute("aria-label"), ...box(e) })),
      plates: [...document.querySelectorAll("#music .music-plate")].map(box),
      list: document.querySelector("#music-list").getBoundingClientRect().bottom, vw: innerWidth, vh: innerHeight, sw: document.documentElement.scrollWidth };
  });
  expect(g.spots.map((s) => s.id), "楽器の順").toEqual(ORDER);
  expect(g.frames.length, "壁の額").toBe(6);
  const k = g.cv.w / a.w; // 1点の大きさ（px）
  const extra = ["box", "locker"].map((n) => ({ id: n, x: g.cv.x + a[n][0] * k, y: g.cv.y + a[n][1] * k, w: a[n][2] * k, h: a[n][3] * k }));
  for (const s of [...g.spots, ...g.frames, ...extra]) {
    expect(Math.min(s.w, s.h), `${s.id || s.label}: 押せる大きさ`).toBeGreaterThanOrEqual(44);
    expect(s.x >= g.cv.x - 1 && s.y >= g.cv.y - 1 && s.x + s.w <= g.cv.x + g.cv.w + 1 && s.y + s.h <= g.cv.y + g.cv.h + 1, `${s.id || s.label}: 部屋の中`).toBe(true);
  }
  const press = [...g.spots, ...g.frames, ...extra];
  for (let i = 0; i < press.length; i++) for (let j = i + 1; j < press.length; j++) expect(overlap(press[i], press[j]), `${press[i].id || press[i].label} と ${press[j].id || press[j].label} が重なる`).toBe(false);
  for (let i = 0; i < g.plates.length; i++) for (let j = i + 1; j < g.plates.length; j++) expect(overlap(g.plates[i], g.plates[j]), `名札 ${i} と ${j}`).toBe(false);
  expect(g.sw, "横にはみ出さない").toBeLessThanOrEqual(g.vw + 1);
  if (pc(testInfo)) {
    expect(g.room.w, "PC では今（640px）より大きい").toBeGreaterThan(700);
    expect(g.cv.w, "横幅の8割まで").toBeLessThanOrEqual(g.vw * 0.8 + 1);
    expect(g.list, "下の楽器のボタンが、画面を送らずに見える").toBeLessThanOrEqual(g.vh);
  }
  console.log(`ART081 ${testInfo.project.name} 部屋 ${Math.round(g.cv.w)}×${Math.round(g.cv.h)}px 1点=${k.toFixed(2)}px いちばん小さい押せる物=${Math.round(Math.min(...press.map((s) => Math.min(s.w, s.h))))}px`);
  await shot(page, testInfo, "081_音楽室");
  await page.addStyleTag({ content: "#music .music-plate, #music .touch-layer, #music .tap-help { visibility: hidden !important; }" });
  await page.waitForTimeout(200);
  await shot(page, testInfo, "081_音楽室_札なし");
});

test("音楽室の絵（081）: 楽器はどれも、今までと同じ行き先（その楽器の名手の年表）。額は楽器の順", async ({ page }) => {
  await enter(page);
  const labels = await page.locator("#music .music-frame").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
  const names = ["ギター", "ベース", "ドラム", "鍵盤", "ボーカル", "管楽器"];
  labels.forEach((l, i) => expect(l, `額 ${i + 1}`).toContain(`（${names[i]}）`));
  for (const id of ORDER) {
    await page.locator(`#music .music-spot[data-inst="${id}"]`).click();
    await expect.poll(() => page.evaluate(() => location.hash), { timeout: 15_000 }).toMatch(new RegExp(`^#/music/${id}/`));
    await page.goto("index.html#/music/");
    await expect(page.locator("#music .music-spot")).toHaveCount(6, { timeout: 15_000 });
  }
});

test("音楽室の絵（081）: 楽器にのせる・押すと、その楽器だけ少し光る", async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" }); // 光る所だけを比べるため、ほかの動きは止める
  await enter(page);
  const pic = () => page.evaluate(() => document.querySelector("#music-canvas").toDataURL());
  const before = await pic();
  if (pc(testInfo)) await page.locator('#music .music-spot[data-inst="bass"]').hover();
  else await page.locator('#music .music-spot[data-inst="bass"]').dispatchEvent("pointerdown");
  await expect.poll(async () => (await art(page)).lit).toBe("bass");
  expect(await pic(), "光った").not.toBe(before);
  await page.locator('#music .music-spot[data-inst="bass"]').dispatchEvent("pointerleave");
  await expect.poll(async () => (await art(page)).lit).toBe(null);
  expect(await pic(), "元に戻る").toBe(before);
});

test("音楽室の絵（081）: 1コマを描く時間と、部屋を出ると止まること、動きを減らす設定で止まること", async ({ page }, testInfo) => {
  test.skip(pc(testInfo), "速さはスマホの確認の設定で測る");
  await enter(page);
  await page.evaluate(() => window.Music._perfReset());
  await page.waitForTimeout(3000);
  const p = (await art(page)).perf;
  console.log(`ART081 描いたコマ=${p.n} 平均=${(p.sum / Math.max(1, p.n)).toFixed(2)}ms 最後=${p.last.toFixed(2)}ms`);
  expect(p.n, "動いている").toBeGreaterThan(30);
  expect(p.sum / p.n, "1コマの平均（ミリ秒）").toBeLessThanOrEqual(8);
  await page.evaluate(() => { location.hash = "#/"; });
  await page.waitForTimeout(500);
  const n1 = (await art(page)).perf.n;
  await page.waitForTimeout(1500);
  const a2 = await art(page);
  expect(a2.perf.n, "部屋を出たら描かない").toBe(n1);
  expect(a2.running).toBe(false);
  // 動きを減らす設定: 絵が止まる
  await page.emulateMedia({ reducedMotion: "reduce" });
  await enter(page);
  const s1 = await page.evaluate(() => document.querySelector("#music-canvas").toDataURL());
  await page.waitForTimeout(2500);
  expect(await page.evaluate(() => document.querySelector("#music-canvas").toDataURL()), "止まっている").toBe(s1);
});
