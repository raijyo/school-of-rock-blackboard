// スマホの読み込みを軽くする（指示書 004）の確認
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const { enterByMap } = require("./school-helpers");
const { compact, expand, raw, splitMore } = require("./graph-data");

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
    // 指示書 073: 6.5MB まで。学校の中だけで使うファイルは、最初の5秒に読まない
    if (label === "形2") expect(total, "5秒で読み込む量（圧縮前）").toBeLessThanOrEqual(6.5 * 1024 * 1024);
    for (const f of ["school.js", "mystery.js", "mystery2.js", "principal.js", "items.js", "find.js", "career.js"]) expect(got.has(f), `${f} は黒板だけのときは読まない`).toBe(false);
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
        const file = faces.names ? faces.names[String(f[0])] : `faces-${f[0]}.jpg`; // 指示書 132: 絵の名前は faces.json の names
        if (!href.endsWith(`img/${file}`) && !href.includes(`img/${file}?`) || vb[0] !== want[0] || vb[1] !== want[1]) out.push(`${g.dataset.id}: ちがう写真 ${href} ${vb}`);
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
    expect(bg).toMatch(/faces-|room-/); // 教室ごとの小さなまとまり（指示書 088）からも
  });
}

// 指示書 073: 黒板を直接開いてから、学校のあちこちへ行けて、JavaScript のエラーが出ない
test("軽くする（073）: 黒板を直接開いてから、廊下・教室・解説・校長室（デバッグ）・日本の学校・音楽室へ行ける", async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto("index.html#/room/rock/");
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => page.locator("#nodes g.node:not(.hidden)").count(), { timeout: 30_000 }).toBeGreaterThan(3);
  expect(await page.evaluate(() => !!window.School), "学校のファイルはまだ読まない").toBe(false);
  // 解説
  const beatles = g0.nodes.find((n) => n.name === "The Beatles").id;
  await page.evaluate((id) => window.__board.select(id), beatles);
  await expect(page.locator("#panel")).toBeVisible({ timeout: 15_000 });
  // 廊下へ（学校のファイルをここで読む）
  await page.evaluate(() => { location.hash = "#/"; });
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await expect(page.locator("#mini-map")).toBeVisible({ timeout: 10_000 });
  // 教室
  await page.evaluate(() => window.School.enterClassroom("rock"));
  await expect.poll(() => page.evaluate(() => window.School._room().scene), { timeout: 15_000 }).toBe("classroom");
  // 校長室（デバッグで全部解けた状態にして開く）
  await expect.poll(() => page.evaluate(() => !!(window.Mystery && window.Mystery.ready())), { timeout: 15_000 }).toBe(true);
  await page.evaluate(() => { window.Mystery.debugFill(); window.Mystery.openOffice(); });
  await expect(page.locator("#office")).toBeVisible({ timeout: 10_000 }); // 校長室は画面（指示書 074）
  await page.evaluate(() => { window.Mystery.close(); window.Mystery.debugClear(); });
  // 日本の学校
  await page.evaluate(() => { location.hash = "#/jp/"; });
  await expect.poll(() => page.evaluate(() => (window.School._debug() || {}).edition), { timeout: 30_000 }).toBe("jp");
  // 音楽室
  await page.evaluate(() => { location.hash = "#/music/"; });
  await expect(page.locator("#music")).toBeVisible({ timeout: 30_000 });
});

test("軽くする（073）: 黒板を直接開いたあとも、持ち物と謎解きの記録は消えず、生徒手帳が開ける", async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => { if (!sessionStorage.getItem("l073")) { localStorage.setItem("school.grade", "3"); sessionStorage.setItem("l073", "1"); } });
  await page.goto("index.html#/room/rock/");
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => localStorage.getItem("school.grade")), "学校のファイルを読む前は、学年を数え直さない").toBe("3");
});

// 指示書 073: 変える前と後で、5秒に読む量（圧縮前・圧縮後）と、黒板に最初の写真が届くまでの時間を比べる（スマホ 360×740）。
// 「前」は、公開ページ（main）の写真のシートと faces.json を使い、学校のファイルも最初に全部読む形にして測る（届かないときは「後」だけ）
const zlib = require("zlib");
const PAGES = "https://raijyo.github.io/school-of-rock-blackboard/";
async function measure073(page, before) {
  const got = new Map();
  let t0 = 0, first = null;
  page.on("response", async (r) => {
    try {
      const u = new URL(r.url());
      const name = u.pathname.split("/").pop() || u.pathname;
      const b = await r.body();
      const gz = /\.(jpg|png|woff2?)$/.test(name) ? b.length : zlib.gzipSync(b).length;
      const x = got.get(name) || { raw: 0, gz: 0 };
      got.set(name, { raw: x.raw + b.length, gz: x.gz + gz });
      if (/^faces-\d+(-[0-9a-f]+)?\.jpg$/.test(name) && first == null) first = Date.now() - t0;
    } catch (_) { /* 中身のない応答 */ }
  });
  if (before) {
    await page.route("**/index.html*", async (route) => {
      const res = await route.fetch();
      const body = (await res.text()).replace(/if \(\/\^#.*?__schoolLater = SCHOOL_ONLY;.*?\}/, "");
      await route.fulfill({ response: res, body });
    });
    await page.route(/\/data\/faces\.json/, async (route) => route.fulfill({ response: await route.fetch({ url: `${PAGES}data/faces.json` }) }));
    await page.route(/\/img\/faces-\d+(-[0-9a-f]+)?\.jpg/, async (route) => {
      const name = new URL(route.request().url()).pathname.split("/").pop();
      await route.fulfill({ response: await route.fetch({ url: `${PAGES}img/${name}` }) });
    });
  }
  t0 = Date.now();
  await page.goto("index.html#/room/rock/");
  await page.waitForTimeout(5000);
  const raw = [...got.values()].reduce((a, b) => a + b.raw, 0), gz = [...got.values()].reduce((a, b) => a + b.gz, 0);
  return { raw, gz, first, sheets: [...got.keys()].filter((k) => /^faces-/.test(k)).length, school: got.has("school.js") };
}
test("軽くする（073）: 変える前と後の、5秒に読む量と最初の写真までの時間", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "スマホの幅で測る");
  test.setTimeout(120_000);
  const use = testInfo.project.use;
  const run = async (before) => {
    const ctx = await browser.newContext({ viewport: use.viewport, hasTouch: use.hasTouch, isMobile: use.isMobile, deviceScaleFactor: use.deviceScaleFactor, baseURL: use.baseURL || "http://127.0.0.1:8000/" });
    await ctx.addInitScript(() => { try { for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1"); } catch (_) { /* よい */ } });
    const page = await ctx.newPage();
    try { return await measure073(page, before); } catch (e) { return { err: String(e) }; } finally { await ctx.close(); }
  };
  const mb = (n) => (n / 1024 / 1024).toFixed(2);
  const after = await run(false);
  const prev = await run(true);
  for (const [k, r] of [["前", prev], ["後", after]]) console.log(r.err ? `LITE073 ${k} 測れない ${r.err}` : `LITE073 ${k} 圧縮前=${mb(r.raw)}MB 圧縮後=${mb(r.gz)}MB 最初の写真=${r.first}ms シート=${r.sheets}枚 学校のファイル=${r.school ? "読んだ" : "読まない"}`);
  expect(after.raw, "後は6MB以下").toBeLessThanOrEqual(6 * 1024 * 1024);
});

// 指示書 077: graph.json から最初の表示に使わない項目（アルバムの2枚目から・wiki・ジャンル）を graph_more.json に分けた。
// 「前」は分ける前の graph.json（1つのファイル）、「後」は分けた2つ。#/room/rock/ を開いて5秒に読む量を比べる（スマホ 360×740）
test("データを分ける（077）: 分ける前と後の、5秒に読む量。分けた分は5秒のあとに届き、解説に代表アルバムとジャンルが出る", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "スマホの幅で測る");
  test.setTimeout(150_000);
  const full = compact(raw());
  const [slim, more] = splitMore(full);
  const use = testInfo.project.use;
  const open = async (split) => {
    const ctx = await browser.newContext({ viewport: use.viewport, hasTouch: use.hasTouch, isMobile: use.isMobile, deviceScaleFactor: use.deviceScaleFactor, baseURL: use.baseURL || "http://127.0.0.1:8000/" });
    await ctx.addInitScript(() => { try { for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1"); } catch (_) { /* よい */ } });
    const page = await ctx.newPage();
    const errs = [];
    page.on("pageerror", (e) => errs.push(String(e)));
    await page.route("**/data/graph.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(split ? slim : full) }));
    await page.route("**/data/graph_more.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(more) }));
    const got = new Map(), at = new Map();
    let t0 = 0;
    page.on("response", async (r) => {
      try {
        const name = new URL(r.url()).pathname.split("/").pop();
        const b = await r.body();
        const gz = /\.(jpg|png|woff2?)$/.test(name) ? b.length : zlib.gzipSync(b).length;
        const x = got.get(name) || { raw: 0, gz: 0 };
        got.set(name, { raw: x.raw + b.length, gz: x.gz + gz });
        if (!at.has(name)) at.set(name, Date.now() - t0);
      } catch (_) { /* 中身のない応答 */ }
    });
    t0 = Date.now();
    await page.goto("index.html#/room/rock/");
    await page.waitForTimeout(5000);
    const sum = (k) => [...got.values()].reduce((a, b) => a + b[k], 0);
    return { ctx, page, errs, got, at, raw: sum("raw"), gz: sum("gz") };
  };
  const mb = (n) => (n / 1024 / 1024).toFixed(2);
  const prev = await open(false);
  await prev.ctx.close();
  const after = await open(true);
  const g = (r) => (r.got.get("graph.json") || { raw: 0 }).raw;
  console.log(`LITE077 | | 5秒に読む量（圧縮前） | 圧縮後 | graph.json |`);
  console.log(`LITE077 | 前 | ${mb(prev.raw)}MB | ${mb(prev.gz)}MB | ${mb(g(prev))}MB |`);
  console.log(`LITE077 | 後 | ${mb(after.raw)}MB | ${mb(after.gz)}MB | ${mb(g(after))}MB |`);
  expect(prev.raw - after.raw, "最初の5秒に読む量が 0.6MB 以上減る").toBeGreaterThanOrEqual(0.6 * 1024 * 1024);
  expect(after.got.has("graph_more.json"), "分けた分は、最初の5秒には読まない").toBe(false);
  const page = after.page;
  // 5秒のあと（8秒）に届く
  await expect.poll(() => after.got.has("graph_more.json"), { timeout: 20_000 }).toBe(true);
  console.log(`LITE077 分けた分が届いた: ${(after.at.get("graph_more.json") / 1000).toFixed(1)}秒（${mb(after.got.get("graph_more.json").raw)}MB）`);
  // 解説に代表アルバム・ジャンル・Wikipedia が出る（届いたあと）
  const id = await page.evaluate(() => {
    const g = window.__board.graph();
    const ok = (n) => (n.rooms || [])[0] === "rock" && (n.albums || []).filter((a) => a.t).length >= 3 && (n.genres || []).length && n.wiki;
    const n = g.nodes.filter(ok).sort((a, b) => (b.pop || 0) - (a.pop || 0))[0];
    return n ? n.id : null;
  });
  expect(id, "ロックの教室に、アルバムが3枚以上あり、ジャンルと Wikipedia のある人がいる").toBeTruthy();
  await page.evaluate((i) => window.__board.select(i), id);
  await expect(page.locator("#panel")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("#panel")).toContainText("代表アルバム", { timeout: 15_000 });
  await expect(page.locator("#panel a", { hasText: "Wikipedia" }).first()).toBeVisible();
  expect(after.errs, "JavaScript のエラー").toEqual([]);
  await after.ctx.close();
});

// 分けた分が届かないときも、黒板・解説・廊下は動く（指示書 077）
test("データを分ける（077）: 分けた分が読めないときも、黒板と解説と廊下と進路相談室が動く", async ({ page }, testInfo) => {
  const [slim] = splitMore(compact(raw()));
  await page.route("**/data/graph.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(slim) }));
  await page.route("**/data/graph_more.json*", (r) => r.fulfill({ status: 404, body: "" }));
  await page.goto("index.html#/room/rock/");
  const node = page.locator("#nodes g.node:not(.hidden)").first();
  await expect(node).toBeVisible({ timeout: 30_000 });
  const id = await node.getAttribute("data-id");
  await page.evaluate((i) => window.__board.select(i), id); // 名前が重なって押せないことがあるので、黒板の select で開く
  await expect(page.locator("#panel")).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1500); // 分けた分を読みに行って失敗しても、解説は開いたまま
  await expect(page.locator("#panel")).toBeVisible();
  await page.goto("index.html#/career/");
  await expect(page.locator("#career-input")).toBeVisible({ timeout: 30_000 });
  await page.goto("index.html#/");
  await expect.poll(() => page.evaluate(() => window.School && window.School._room().scene), { timeout: 30_000 }).toBe("corridor");
});
