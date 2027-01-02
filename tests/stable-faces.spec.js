// 指示書 132: 顔の絵を毎日読み直さない。
// - 廊下・教室・黒板・年の画面・「ロックの街めぐり」で、出ている顔が、その人の元の写真（data/thumbs）と合う（50人以上）
// - 廊下から3つの教室・黒板・年の画面を回ったときに読む絵の名前を書き出す（報告の「読み直す量」は、これと scripts/thumbs_check.py の結果から出す）
// - 絵の名前は faces.json の names のとおりで、前の回の名前（版番号）を付けない
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const GRAPH = require("./graph-data").loadGraph();
const ROOT = path.join(__dirname, "..");
const FACESJ = JSON.parse(fs.readFileSync(path.join(ROOT, "docs", "data", "faces.json"), "utf8"));
const CREDITS = JSON.parse(fs.readFileSync(path.join(ROOT, "docs", "data", "faces_credits.json"), "utf8")).files;
const BYID = new Map(GRAPH.nodes.map((n) => [n.id, n]));

// その人の元の写真（scripts/thumbs.py のキャッシュ）
function refOf(id) {
  const n = BYID.get(id);
  const keys = [];
  if (n && n.qid) keys.push(n.qid);
  if (CREDITS[id]) keys.push("x-" + crypto.createHash("sha1").update(CREDITS[id]).digest("hex").slice(0, 16));
  for (const k of keys) {
    const p = path.join(ROOT, "data", "thumbs", `${k}.jpg`);
    if (fs.existsSync(p)) return "data:image/jpeg;base64," + fs.readFileSync(p).toString("base64");
  }
  return null;
}
const nameToId = (name, pick = () => true) => {
  const c = GRAPH.nodes.filter((n) => (n.ja === name || n.name === name) && pick(n));
  return c.length === 1 ? c[0].id : null;
};

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => { try { localStorage.clear(); } catch (_) { /* よい */ } });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

// 画面に出ている顔の要素 → { id, url, sx, sy, sw }（絵の中の切り出す所）
async function htmlFaces(page, sel, idOf) {
  return page.evaluate(async ([sel, idOf]) => {
    const out = [];
    const idFn = new Function("e", idOf);
    for (const e of document.querySelectorAll(sel)) {
      const cs = getComputedStyle(e);
      const m = cs.backgroundImage.match(/url\("?([^")]+)"?\)/);
      if (!m || e.hidden) continue;
      const id = idFn(e);
      if (!id) continue;
      const bw = parseFloat(cs.backgroundSize), [px, py] = cs.backgroundPosition.split(" ").map(parseFloat), w = e.getBoundingClientRect().width / (e.getBoundingClientRect().width / e.offsetWidth || 1);
      out.push({ id, url: m[1], bw, px, py, w: e.offsetWidth || w });
    }
    return out;
  }, [sel, idOf]);
}
// 切り出した顔と元の写真の違い（0〜255 の平均。同じ写真なら JPEG の分だけで数くらい、別の人なら 30 をこえる）
async function compare(page, items) {
  const refs = {};
  for (const it of items) if (!(it.id in refs)) refs[it.id] = refOf(it.id);
  return page.evaluate(async ([items, refs, tile]) => {
    const load = (src) => new Promise((ok, ng) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ng(new Error(src)); im.src = src; });
    const cache = new Map();
    const px = (im, sx, sy, sw, sh) => { const c = document.createElement("canvas"); c.width = c.height = tile; const g = c.getContext("2d"); g.drawImage(im, sx, sy, sw, sh, 0, 0, tile, tile); return g.getImageData(0, 0, tile, tile).data; };
    const out = [];
    for (const it of items) {
      if (!refs[it.id]) continue;
      if (!cache.has(it.url)) cache.set(it.url, await load(it.url));
      const im = cache.get(it.url);
      let sx, sy, sw;
      if (it.vb) [sx, sy, sw] = it.vb;
      else { const k = it.bw / im.naturalWidth; sx = -it.px / k; sy = -it.py / k; sw = it.w / k; }
      const a = px(im, sx, sy, sw, sw), b = px(await load(refs[it.id]), 0, 0, tile, tile);
      let d = 0;
      for (let i = 0; i < a.length; i += 4) d += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]);
      out.push({ id: it.id, url: it.url.split("/").pop(), d: +(d / (a.length / 4) / 3).toFixed(1) });
    }
    return out;
  }, [items, refs, FACESJ.tile]);
}
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());

test("顔の絵（132）: 廊下・教室・黒板・年の画面・ロックの街めぐりで、顔が本人の写真と合う。読む絵は names の名前", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "PC で見る（顔の場所は端末で変わらない）");
  test.setTimeout(180_000);
  const loaded = new Set();
  page.on("request", (r) => { const m = r.url().match(/\/img\/((faces|room)-[^/?#]+)(\?[^#]*)?/); if (m) loaded.add(m[1] + (m[3] || "")); });
  const got = {};
  const put = (where, rows) => { got[where] = (got[where] || []).concat(rows); };
  // 廊下: 窓からのぞく顔（出る人は決まっていないので、15秒のあいだに出た人）
  await page.goto("index.html#/");
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  const seen = new Map();
  for (let t = 0; t < 30 && seen.size < 4; t++) {
    for (const f of await htmlFaces(page, "#school-overlay .peek-face[data-id]", "return e.dataset.id")) if (!seen.has(f.id)) seen.set(f.id, f);
    await page.waitForTimeout(500);
  }
  put("廊下", [...seen.values()]);
  // 教室: 3つ（生徒の名札の名前から、その教室の人を決める）
  for (const room of ["rock", "jazz", "pop"]) {
    await page.evaluate((id) => window.School.enterClassroom(id), room);
    await expect.poll(async () => (await page.evaluate(() => window.School._room())).scene, { timeout: 15_000 }).toBe("classroom");
    await page.waitForTimeout(2500);
    const names = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll("#school-overlay .seat-name[data-k]")].map((e) => [e.dataset.k, e.textContent])));
    const rows = await htmlFaces(page, "#school-overlay .seat-face[data-k]", "return e.dataset.k");
    put(`教室 ${room}`, rows.map((r) => ({ ...r, id: nameToId(names[r.id], (n) => (n.rooms || [])[0] === room) })).filter((r) => r.id));
    await page.evaluate(() => document.querySelector("#school-overlay .school-back").click());
    await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 15_000 }).toBe("corridor");
  }
  // 黒板: 見えている人の写真（SVG の image と、切り出す所の viewBox）
  await page.goto("index.html#/room/rock/");
  await expect.poll(async () => page.locator("#nodes g.node:not(.hidden) image[href]").count(), { timeout: 30_000 }).toBeGreaterThan(10);
  await page.waitForTimeout(1500);
  put("黒板", await page.evaluate(() => [...document.querySelectorAll("#nodes g.node:not(.hidden)")].map((g) => {
    const img = g.querySelector("image[href]");
    return img ? { id: g.dataset.id, url: new URL(img.getAttribute("href"), location.href).href, vb: img.parentNode.getAttribute("viewBox").split(" ").map(Number) } : null;
  }).filter(Boolean)));
  // 黒板の人の欄の写真
  const pick = got["黒板"][0].id;
  await page.evaluate((id) => window.__board.select(id), pick);
  await expect(page.locator("#panel .photo").first()).toBeVisible({ timeout: 15_000 });
  put("人の欄", (await htmlFaces(page, "#panel .photo", "return 'x'")).map((r) => ({ ...r, id: pick })));
  // 年の画面: 教室の顔（いちばん近い席の名前から人を決める）
  await page.goto("index.html#/year/1975");
  await expect(page.locator("#year .yr-face").first()).toBeVisible({ timeout: 30_000 });
  const yr = await page.evaluate(() => {
    const seats = [...document.querySelectorAll("#year .yr-seat")].map((b) => { const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y, name: (b.getAttribute("aria-label") || "").replace(/（名前と黒板へ）$/, "") }; });
    return [...document.querySelectorAll("#year .yr-face")].map((f) => {
      const r = f.getBoundingClientRect(), c = { x: r.x + r.width / 2, y: r.y };
      let best = null, bd = 1e9;
      for (const s of seats) { const d = Math.hypot(s.x - c.x, s.y - c.y); if (d < bd) { bd = d; best = s; } }
      return best ? best.name : null;
    });
  });
  const yrFaces = await htmlFaces(page, "#year .yr-face", "return 'x'");
  put("年の画面", yrFaces.map((r, i) => ({ ...r, id: yr[i] ? nameToId(yr[i]) : null })).filter((r) => r.id));
  const tour = [...loaded]; // 廊下・3つの教室・黒板・年の画面を回って読んだ絵
  // ロックの街めぐり: 街を開いたときの人の一覧の顔
  await page.goto("index.html#/rock/");
  await expect(page.locator("#rock .rk-box").first()).toBeVisible({ timeout: 30_000 });
  for (let k = 0; k < 3; k++) {
    await page.locator("#rock .rk-box").nth(k).click();
    await expect(page.locator("#rock .rk-list li").first()).toBeVisible({ timeout: 10_000 });
    put("ロックの街めぐり", await htmlFaces(page, "#rock .rk-list li[data-id] .mini-face", "return e.closest('li').dataset.id"));
  }
  // 比べる
  const all = [];
  for (const [where, rows] of Object.entries(got)) {
    const res = await compare(page, rows);
    for (const r of res) all.push({ where, ...r });
    console.log(`FACES132 ${where}: ${res.length}人 いちばん大きい違い ${Math.max(0, ...res.map((r) => r.d))}`);
  }
  const people = new Set(all.map((r) => r.id));
  console.log(`FACES132 見た人 ${people.size}、顔 ${all.length}`);
  for (const where of ["廊下", "教室 rock", "黒板", "人の欄", "年の画面", "ロックの街めぐり"]) expect(all.filter((r) => r.where === where).length, `${where}で顔を見た`).toBeGreaterThan(0);
  expect(people.size, "見た人の数").toBeGreaterThanOrEqual(50);
  const wrong = all.filter((r) => r.d > 12);
  expect(wrong, "本人の写真と合わない顔").toEqual([]);
  // 読んだ絵は faces.json の names にある名前で、版番号（?v=）を付けていない
  const names = new Set(Object.values(FACESJ.names || {}));
  const files = [...loaded];
  console.log(`FACES132 回って読んだ絵: ${files.join(" ")}`);
  expect(files.length).toBeGreaterThan(0);
  if (FACESJ.names) for (const f of files) expect(names.has(f), `${f} は names の名前`).toBe(true);
  const out = path.join(testInfo.outputDir, "..", "faces-132");
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "tour.json"), JSON.stringify({ tour, files, people: people.size, checked: all }, null, 1));
});
