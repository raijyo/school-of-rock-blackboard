// 指示書 098 の確認: 校長は窓の前から動かず、指を鳴らすとレコードが飛んできて、針が下りてから曲が始まる。部屋の楽器を押すと名前が出る。
// 本物の YouTube にはつながず、偽物のプレーヤー（tests/fake-yt.js）を使う。謎の答えや、第2章に関わる物の場所は、このファイルにも画面の写真にも出さない
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const DATA = path.join(__dirname, "..", "docs", "data");
const S = JSON.parse(fs.readFileSync(path.join(DATA, "principal_stories.json"), "utf8"));
const M1 = JSON.parse(fs.readFileSync(path.join(DATA, "mystery.json"), "utf8"));
const albumKey = (a) => `${a.artist_id || a.artist}::${a.title}`;
const { allSongs, routeSongs } = require("./fake-songs");
const withSong = S.talks.flatMap((t) => t.albums || []);
const solvedM1 = { started: true, have: [], used: [], docs: [], solved: Object.fromEntries(Object.keys(M1.puzzles).map((k) => [k, true])), placed: [], frames: null, hints: {}, doneAt: "2026-12-30", lastSay: "", notes: [], noteSeen: 0 };

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
async function seed(page, { speed = 0, fake = {} } = {}) {
  await routeSongs(page, allSongs());
  return page.addInitScript(([sp, fk, m1]) => {
    try {
      if (sp) window.__officeSpeed = sp;
      window.__fakeYT = fk;
      if (sessionStorage.getItem("o098")) return;
      sessionStorage.setItem("o098", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
      localStorage.setItem("mystery.v1", JSON.stringify(m1));
      localStorage.setItem("principal.v1", JSON.stringify({ thanked: true }));
    } catch (_) { /* よい */ }
  }, [speed, fake, solvedM1]);
}
const song = (page) => page.evaluate(() => window.Office._song());
const disc = (page) => page.evaluate(() => window.Office._disc());
const done = (page) => page.evaluate(() => window.Office._done());
async function enter(page) {
  await page.goto("index.html#/office/");
  await expect(page.locator("#office")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => !!(window.Office && window.Office._state().beat)), { timeout: 15_000 }).toBe(true);
}
async function shotClip(page, testInfo, name, clip) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `${name}.png`), clip, scale: "device" });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}

test("盤が飛ぶ（098）: 1番目の話から3曲のあいだ、校長の横の位置が変わらない", async ({ page }) => {
  test.setTimeout(120_000);
  await seed(page, { speed: 20, fake: { dur: 40 } });
  await enter(page);
  const xs = new Set();
  const t0 = Date.now();
  while ((await done(page)).length < 3 && Date.now() - t0 < 100_000) {
    const d = await disc(page);
    xs.add(d.me);
    await page.waitForTimeout(120);
  }
  const D = await done(page);
  const fly = D.map((d) => { const s = d.log.find((e) => e.ev === "start"), p = d.log.find((e) => e.ev === "drop"); return p.w - s.w; });
  console.log(`MAGIC098 3曲: 校長の位置=${[...xs].join(",")} 盤が飛んだ時間（20倍の早送り）=${fly.map((x) => x.toFixed(0)).join(",")}ms`);
  expect(D.length, "3曲を聴いた").toBeGreaterThanOrEqual(3);
  expect(xs.size, "校長の横の位置は1つだけ").toBe(1);
  for (const f of fly) expect(f, "どの曲も、盤が飛んでから針が下りた").toBeGreaterThanOrEqual(2600 / 20 - 40);
});

test("盤が飛ぶ（098）: 言い終えてから2〜4秒で針が下り、そのあとで曲をかける。それまでは曲を読ませない", async ({ page }) => {
  test.setTimeout(60_000);
  await seed(page, { speed: 1, fake: { dur: 180 } });
  await enter(page);
  await page.evaluate((x) => window.Office._play(x), albumKey(withSong[0]));
  await expect.poll(async () => (await disc(page)).mode, { timeout: 15_000 }).toBe("fly");
  expect(await page.evaluate(() => (window.__fakeYTLoads || []).length), "飛んでいるあいだは、曲を読ませない").toBe(0);
  await expect(page.locator("#office .ofc-record")).toBeHidden();
  await expect.poll(async () => ((await song(page)) || {}).phase, { timeout: 10_000 }).toBe("play");
  const s = await song(page);
  const start = s.log.find((e) => e.ev === "start"), drop = s.log.find((e) => e.ev === "drop");
  const loadAt = await page.evaluate(() => (window.__fakeYTLoadAt || [])[0]);
  const gap = (drop.w - start.said) / 1000;
  console.log(`MAGIC098 言い終えてから針が下りるまで=${gap.toFixed(2)}秒 針から再生の指示まで=${(loadAt - drop.w).toFixed(1)}ms`);
  expect(gap).toBeGreaterThanOrEqual(2);
  expect(gap).toBeLessThanOrEqual(4);
  expect(loadAt, "再生の指示は針が下りたあと").toBeGreaterThanOrEqual(drop.w - 1);
  expect((await disc(page)).mode).toBe("on");
});

test("盤が飛ぶ（098）: 飛んでいる途中に「次の曲へ」・棚の「ここでかける」・「← 戻る」を押しても、盤が残らない。入り直しても正しく始まる", async ({ page }) => {
  test.setTimeout(120_000);
  await seed(page, { speed: 1, fake: { dur: 180 } });
  await enter(page);
  const midFlight = async () => expect.poll(async () => { const d = await disc(page); return d.mode === "fly" && d.t > 900; }, { timeout: 20_000 }).toBe(true);
  // 次の曲へ
  await page.evaluate((x) => window.Office._play(x), albumKey(withSong[0]));
  await midFlight();
  await page.locator("#office .ofc-nextsong").click();
  expect((await disc(page)).mode, "飛ぶのをやめて、棚へ帰る").toBe("back");
  await expect.poll(async () => (await disc(page)).mode, { timeout: 5_000 }).not.toBe("back");
  expect(["none", "fly"]).toContain((await disc(page)).mode);
  // 棚の「ここでかける」
  await page.evaluate((x) => window.Office._play(x), albumKey(withSong[1]));
  await midFlight();
  await page.locator("#office .ofc-shelf-hit").click();
  await page.locator("#office .ofc-listen").first().click();
  expect((await disc(page)).mode, "前の盤は棚へ帰る").toBe("back");
  // 前の盤が帰ってから、選んだ盤が飛んで、針が下りる
  const seen = [];
  const t0 = Date.now();
  while (Date.now() - t0 < 20_000) {
    const d = await disc(page), s = await song(page);
    seen.push(d.mode);
    if (s && s.phase === "play") break;
    await page.waitForTimeout(80);
  }
  const order = seen.filter((m, i) => m !== seen[i - 1]);
  console.log(`MAGIC098 棚から選んだときの盤の動き: ${order.join(" → ")}`);
  expect(order[0]).toBe("back");
  expect(order.indexOf("fly"), "帰ってから飛ぶ").toBeGreaterThan(order.indexOf("back"));
  expect(((await song(page)) || {}).phase).toBe("play");
  // ← 戻る
  await page.locator("#office .ofc-nextsong").click();
  await expect.poll(async () => await song(page), { timeout: 10_000 }).toBeNull();
  await page.evaluate((x) => window.Office._play(x), albumKey(withSong[2]));
  await midFlight();
  await page.locator("#office .ofc-back").click();
  await expect(page.locator("#office")).toBeHidden();
  expect((await disc(page)).mode, "部屋を出たら盤を残さない").toBe("none");
  // 入り直す
  await enter(page);
  expect((await disc(page)).mode).toBe("none");
  await page.evaluate((x) => window.Office._play(x), albumKey(withSong[3]));
  await expect.poll(async () => ((await song(page)) || {}).phase, { timeout: 20_000 }).toBe("play");
  expect((await disc(page)).mode).toBe("on");
  await expect.poll(() => page.evaluate(() => window.__fakeYTPlayer.state()), { timeout: 5_000 }).toBe("playing");
});

test("盤が飛ぶ（098）: 動きを減らす設定では飛ばず、盤がすぐ台の上に出る", async ({ browser }, testInfo) => {
  test.setTimeout(60_000);
  const u = testInfo.project.use;
  const ctx = await browser.newContext({ viewport: u.viewport, hasTouch: u.hasTouch, isMobile: u.isMobile, baseURL: "http://127.0.0.1:8000/", reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await seed(page, { speed: 1, fake: { dur: 180 } });
  await enter(page);
  await page.evaluate((x) => window.Office._play(x), albumKey(withSong[0]));
  const modes = new Set();
  const t0 = Date.now();
  while (Date.now() - t0 < 15_000) {
    modes.add((await disc(page)).mode);
    const s = await song(page);
    if (s && s.phase === "play") break;
    await page.waitForTimeout(60);
  }
  modes.add((await disc(page)).mode);
  const s = await song(page);
  const start = s.log.find((e) => e.ev === "start"), drop = s.log.find((e) => e.ev === "drop");
  console.log(`MAGIC098 動きを減らす設定: 盤の動き=${[...modes].join(",")} 針まで=${(drop.w - start.w).toFixed(1)}ms`);
  expect(modes.has("fly"), "飛ばない").toBe(false);
  expect(drop.w - start.w, "すぐ台の上").toBeLessThan(50);
  expect((await disc(page)).mode).toBe("on");
  await ctx.close();
});

test("盤が飛ぶ（098）: 飛んでいるあいだも、1コマを描く時間の平均が今より2ミリ秒をこえて増えない", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "スマホの確認の設定で測る（079 と同じ）");
  test.setTimeout(60_000);
  await seed(page, { speed: 1, fake: { dur: 180 } });
  await enter(page);
  await page.waitForTimeout(800);
  await page.evaluate(() => window.Office._perfReset());
  await page.waitForTimeout(1500);
  const idle = await page.evaluate(() => window.Office._perf());
  await page.evaluate((x) => window.Office._play(x), albumKey(withSong[0]));
  await expect.poll(async () => (await disc(page)).mode, { timeout: 15_000 }).toBe("fly");
  await page.evaluate(() => window.Office._perfReset());
  await expect.poll(async () => (await disc(page)).mode, { timeout: 10_000 }).toBe("on");
  const fly = await page.evaluate(() => window.Office._perf());
  // 098 の前の校長室（main）は、同じ確認で平均 0.24ms（ART079 の記録）
  console.log(`MAGIC098 描く時間: 止まっているとき=${idle.avg.toFixed(2)}ms（${idle.n}コマ） 飛んでいるとき=${fly.avg.toFixed(2)}ms（${fly.n}コマ） 最後=${fly.last.toFixed(2)}ms`);
  expect(fly.n, "飛んでいるあいだも描いている").toBeGreaterThan(20);
  expect(fly.avg, "飛んでいるあいだの平均（前の 0.24ms + 2ms）").toBeLessThanOrEqual(2.24);
  expect(idle.avg, "止まっているときの平均（前の 0.24ms + 2ms）").toBeLessThanOrEqual(2.24);
});

test("楽器（098）: 9つの楽器が押せて、押すと名前が出る。押せる範囲は44px以上で重ならない。押しても話と曲は止まらない", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await seed(page, { speed: 1, fake: { dur: 180 } });
  await enter(page);
  const names = await page.evaluate(() => window.Office._inst());
  const btns = page.locator("#office .ofc-inst");
  await expect(btns).toHaveCount(9);
  const rects = [];
  for (let i = 0; i < 9; i++) {
    const b = btns.nth(i), k = await b.getAttribute("data-inst"), r = await b.boundingBox();
    expect(r.width, `${k} の押せる幅`).toBeGreaterThanOrEqual(44);
    expect(r.height, `${k} の押せる高さ`).toBeGreaterThanOrEqual(44);
    rects.push({ k, ...r });
  }
  const shelf = await page.locator("#office .ofc-shelf-hit").boundingBox();
  rects.push({ k: "shelf", ...shelf });
  const over = (a, b) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 1 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 1;
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) expect(over(rects[i], rects[j]), `${rects[i].k} と ${rects[j].k} が重ならない`).toBe(false);
  // 曲を鳴らしたまま押す
  await page.evaluate((x) => window.Office._play(x), albumKey(withSong[0]));
  await expect.poll(() => page.evaluate(() => window.__fakeYTPlayer && window.__fakeYTPlayer.state()), { timeout: 15_000 }).toBe("playing");
  const tip = page.locator("#office .ofc-inst-name");
  for (let i = 0; i < 9; i++) {
    const b = btns.nth(i), k = await b.getAttribute("data-inst");
    await b.click();
    await expect(tip).toBeVisible();
    await expect(tip).toHaveText(names[k]);
  }
  const a = await song(page);
  await page.waitForTimeout(1200);
  const b = await song(page);
  expect(await page.evaluate(() => window.__fakeYTPlayer.state()), "曲は止まらない").toBe("playing");
  expect(b.at, "曲が進む").toBeGreaterThan(a.at + 0.5);
  expect((await page.evaluate(() => window.Office._state())).paused, "話も止まらない").toBe(false);
  // 部屋の絵と、楽器を1つずつ（報告に付ける拡大の絵）
  await page.locator("#office .ofc-nextsong").click();
  await expect.poll(async () => await song(page), { timeout: 10_000 }).toBeNull();
  await page.locator("#office .ofc-pause").click();
  await page.mouse.move(1, 1);
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await page.waitForTimeout(600);
  const room = await page.locator("#office .ofc-room").boundingBox();
  await shotClip(page, testInfo, "098_校長室", room);
  for (const r of rects.filter((x) => x.k !== "shelf")) await shotClip(page, testInfo, `098_${r.k}`, { x: r.x, y: r.y, width: r.width, height: r.height });
});
