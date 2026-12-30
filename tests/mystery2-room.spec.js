// 指示書 065 の確認（2回目）: 最後の謎（放送を届ける）と、解いたあとの放送室。
// 放送室の中身は raijyo さんがまだ見ていないので、ここでは画面の写真を撮らない（大きさと並びは数で確かめる）。
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const D2 = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "mystery2.json"), "utf8"));
const GRAPH = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "graph.json"), "utf8"));
const KI = Math.max(0, (GRAPH.edge_types || ["influence"]).indexOf("influence"));
const OUT = new Map(), INN = new Map();
for (const e of GRAPH.edges) {
  if ((e[2] || 0) !== KI) continue;
  const a = GRAPH.nodes[e[0]].id, b = GRAPH.nodes[e[1]].id;
  if (!OUT.has(a)) OUT.set(a, []);
  if (!INN.has(b)) INN.set(b, []);
  OUT.get(a).push(b);
  INN.get(b).push(a);
}
function dist(a, b) {
  const D = new Map([[a, 0]]);
  let f = [a];
  while (f.length) { const n = []; for (const x of f) for (const y of OUT.get(x) || []) if (!D.has(y)) { D.set(y, D.get(x) + 1); n.push(y); } f = n; }
  return D.has(b) ? D.get(b) : -1;
}
function shortest(a, b) {
  const P = new Map([[a, null]]);
  let f = [a];
  while (f.length && !P.has(b)) { const n = []; for (const x of f) for (const y of OUT.get(x) || []) if (!P.has(y)) { P.set(y, x); n.push(y); } f = n; }
  if (!P.has(b)) return null;
  const p = [b];
  while (P.get(p[0]) != null) p.unshift(P.get(p[0]));
  return p;
}
const B = D2.puzzles.broadcast;
// 黒板でよく知られた人（線のある人のうち pop の高い順に300人。docs/mystery2.js のおまかせと同じ決め方）
const FAMOUS = new Set(GRAPH.nodes.filter((n) => n.pop && (OUT.has(n.id) || INN.has(n.id))).sort((a, b) => b.pop - a.pop || (a.id < b.id ? -1 : 1)).slice(0, 300).map((n) => n.id));
const nameOf = (id) => GRAPH.nodes.find((n) => n.id === id).name;

// 部屋の中身を残さない: 失敗しても写真・トレースを撮らず、終わる前にページを閉じる（失敗の記録に画面の字が載らない）
test.use({ trace: "off", screenshot: "off", video: "off" });
test.afterEach(async ({ page }) => { await page.close().catch(() => {}); });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("m065b")) { localStorage.clear(); sessionStorage.setItem("m065b", "1"); }
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());
const panel = (page) => page.locator(".mys-panel");
// 3本の線を差して、放送室に入ったところ
async function studio(page) {
  await page.goto("about:blank");
  await page.goto("index.html#/");
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect.poll(() => page.evaluate(() => !!(window.Mystery && window.Mystery.ready() && window.Mystery2 && window.Mystery2.ready())), { timeout: 10_000 }).toBe(true);
  await page.evaluate(() => { localStorage.setItem("debug.backup", "test"); window.Mystery._itemsOnly(); window.Mystery.open("bdoor"); });
  await panel(page).locator("button", { hasText: "放送室に入る" }).click();
  await expect(panel(page).locator(".mys-chain")).toBeVisible();
}
const prog = (page) => panel(page).locator(".mys-prog");
// 字を含むか（失敗しても、画面の字は記録に出さない。見えるのは「含むかどうか」だけ）
const says = (loc, text, label) => expect.poll(async () => ((await loc.textContent().catch(() => "")) || "").includes(text), { message: label }).toBe(true);
const differs = (a, b, label) => expect(a === b, label).toBe(false);
// 一覧から1人足す（side は L か R）
async function addFromList(page, side, id) {
  const box = panel(page).locator(`.mys-adder-${side}`);
  const open = box.locator(".mys-list-btn");
  if (!(await open.textContent()).includes("閉じる")) await open.click();
  await panel(page).locator(`.mys-adder-${side} .mys-pick[data-id="${id}"]`).click();
}
async function addByName(page, side, id) {
  const box = panel(page).locator(`.mys-adder-${side}`);
  await box.locator(".mys-name-in").fill(nameOf(id));
  await box.locator(".mys-answer").click();
}
async function solvedReveal(page) {
  await says(panel(page).locator(".mys-reveal2"), D2.explain.broadcast.text.slice(0, 10), "決まった返事が出る");
  expect(await page.evaluate(() => window.Mystery2.solved("broadcast"))).toBe(true);
}
async function noOverflow(page) {
  const r = await page.evaluate(() => { const b = document.querySelector(".mys-panel .mys-body"); return { sw: b.scrollWidth, cw: b.clientWidth }; });
  expect(r.sw, "横にはみ出さない").toBeLessThanOrEqual(r.cw + 1);
}
async function bigEnough(page) {
  // 失敗しても画面の字は出さない（何番目の部品かだけ）
  const r = await page.evaluate(() => [...document.querySelectorAll(".mys-panel button, .mys-panel a.mys-listen, .mys-panel summary")].filter((b) => b.offsetParent).map((b, i) => { const q = b.getBoundingClientRect(), s = getComputedStyle(b); return { t: `${b.tagName.toLowerCase()}.${b.classList[0] || ""} ${i}`, h: q.height, w: q.width, f: parseFloat(s.fontSize) }; }));
  for (const b of r) {
    expect(b.h, `「${b.t}」の高さ`).toBeGreaterThanOrEqual(44);
    expect(b.w, `「${b.t}」の幅`).toBeGreaterThanOrEqual(44);
    expect(b.f, `「${b.t}」の字`).toBeGreaterThanOrEqual(15);
  }
}

test("065 最後の謎: 左からだけ足してつなぐ。足すたびに「あと少なくとも n 人」が減り、つながると種明かしと作った道が出る", async ({ page }) => {
  test.setTimeout(120_000);
  await studio(page);
  await expect(panel(page).locator(".mys-what")).toHaveCount(1);
  await bigEnough(page);
  await noOverflow(page);
  const p = shortest(B.left, B.right);
  expect(p.length - 2).toBeLessThanOrEqual(B.max_between);
  await says(prog(page), `あと少なくとも ${p.length - 2} 人`, "決まった返事が出る");
  for (let i = 1; i < p.length - 1; i++) {
    await addFromList(page, "L", p[i]);
    if (i < p.length - 2) await says(prog(page), `あと少なくとも ${p.length - 2 - i} 人`, "決まった返事が出る");
  }
  await solvedReveal(page);
  await expect(panel(page).locator(".mys-reveal2 .mys-path-step")).toHaveCount(p.length);
  await says(panel(page).locator(".mys-reveal2 .mys-year").first(), "年", "決まった返事が出る");
  await bigEnough(page);
  await noOverflow(page);
  // 4つの謎の種明かしを読み返せる
  await panel(page).locator(".mys-explains summary").click();
  await expect(panel(page).locator(".mys-explains h3")).toHaveCount(4);
  // デバッグで全部そろえた記録も、つないだ人の記録と同じ形（指示書 070）。数と形だけを比べる
  const natural = await page.evaluate(() => window.Mystery2._mem());
  const filled = await page.evaluate(() => { window.Mystery.debugFill(); return window.Mystery2._mem(); });
  expect(Object.keys(filled).sort()).toEqual(Object.keys(natural).sort());
  expect(filled.paths.length).toBe(1);
  expect(Object.keys(filled.paths[0]).sort()).toEqual(Object.keys(natural.paths[0]).sort());
  expect(filled.paths[0].first).toBe(true);
  expect(filled.paths[0].ids[0] === B.left && filled.paths[0].ids[filled.paths[0].ids.length - 1] === B.right, "道は左の端から右の端まで").toBe(true);
  expect(filled.paths[0].ids.length).toBe(natural.paths[0].ids.length);
  expect(filled.chain).toEqual(natural.chain);
  expect(typeof filled.doneAt).toBe(typeof natural.doneAt);
  expect(filled.solved.broadcast && natural.solved.broadcast).toBe(true);
  for (const f of ["plugged", "used"]) expect([...filled[f]].sort(), f).toEqual([...natural[f]].sort());
});

test("065 最後の謎: 右からだけ足してもつながる（一覧は「この人に教えた人」）", async ({ page }) => {
  test.setTimeout(120_000);
  await studio(page);
  const p = shortest(B.left, B.right);
  for (let i = p.length - 2; i >= 1; i--) await addFromList(page, "R", p[i]);
  await solvedReveal(page);
});

test("065 最後の謎: 両側から名前を入れてつなぐ。線のない人は足せず、そう返す", async ({ page }) => {
  test.setTimeout(120_000);
  await studio(page);
  const p = shortest(B.left, B.right);
  // 線がない人（左の端から線がない、黒板の人）
  const stranger = GRAPH.nodes.find((n) => n.id !== B.left && !(OUT.get(B.left) || []).includes(n.id) && GRAPH.nodes.filter((m) => m.name === n.name).length === 1);
  await addByName(page, "L", stranger.id);
  await says(panel(page).locator(".mys-adder-L .mys-say"), "黒板に線がない", "決まった返事が出る");
  await expect(panel(page).locator(".mys-chain .mys-link")).toHaveCount(2);
  await addByName(page, "L", p[1]);
  await addByName(page, "R", p[p.length - 2]);
  for (let i = 2; i < p.length - 2; i++) await addByName(page, "L", p[i]);
  await solvedReveal(page);
});

test("065 最後の謎: 遠回りの道でもつながる。行き止まりに入ると「つながっていない」と出て、目立つ戻すボタンで戻れる", async ({ page }) => {
  test.setTimeout(150_000);
  await studio(page);
  const best = dist(B.left, B.right);
  const outs = OUT.get(B.left) || [];
  const dead = outs.find((y) => dist(y, B.right) < 0);
  expect(dead, "左の端の先に、行き止まりの人がいる").toBeTruthy();
  await addFromList(page, "L", dead);
  await says(panel(page).locator(".mys-say"), "つながっていない", "決まった返事が出る");
  await says(prog(page), "つながっていない", "決まった返事が出る");
  await expect(panel(page).locator(".mys-undo.hot")).toBeVisible();
  await panel(page).locator(".mys-undo.hot").click();
  await expect(panel(page).locator(".mys-chain .mys-link")).toHaveCount(2);
  // 遠回り: いちばん短い道より長い道（左の端の次を、いちばん短い道にいない人にする）
  let detour = null;
  for (const y of outs) { const d = dist(y, B.right); if (d >= 0 && d + 1 > best) { detour = [B.left, ...shortest(y, B.right)]; break; } }
  if (!detour) { // 左の端の次では作れないときは、2人目で回り道する
    for (const y of outs) for (const z of OUT.get(y) || []) { const d = dist(z, B.right); if (!detour && d >= 0 && d + 2 > best && dist(y, B.right) >= 0) detour = [B.left, y, ...shortest(z, B.right)]; }
  }
  expect(detour, "遠回りの道がある").toBeTruthy();
  expect(detour.length - 2).toBeGreaterThan(best);
  for (let i = 1; i < detour.length - 1; i++) await addFromList(page, "L", detour[i]);
  await solvedReveal(page);
  await expect(panel(page).locator(".mys-reveal2 .mys-path-step")).toHaveCount(detour.length);
});

test("065 最後の謎: 途中で閉じても続きから。足した人は端末に残る", async ({ page }) => {
  test.setTimeout(120_000);
  await studio(page);
  const p = shortest(B.left, B.right);
  await addFromList(page, "L", p[1]);
  await page.evaluate(() => window.Mystery.close());
  await page.evaluate(() => window.Mystery2._reload());
  await page.evaluate(() => window.Mystery.open("studio"));
  await expect(panel(page).locator(".mys-chain .mys-link")).toHaveCount(3);
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem("mystery2.v1"))).chain.L).toEqual([p[1]]);
});

test("065 放送室: 2人を選ぶと道を探し、別の道・つながらない・逆向きならつながる・おまかせ・壁に5本まで", async ({ page }) => {
  test.setTimeout(150_000);
  await studio(page);
  const p = shortest(B.left, B.right);
  for (let i = 1; i < p.length - 1; i++) await addFromList(page, "L", p[i]);
  await solvedReveal(page);
  await panel(page).locator("button", { hasText: "放送室で遊ぶ" }).click();
  await expect(panel(page).locator(".mys-wall-path")).toHaveCount(1);
  const send = async (a, b) => {
    const ins = panel(page).locator(".mys-pair2 .mys-name-in");
    await ins.nth(0).fill(nameOf(a));
    await ins.nth(1).fill(nameOf(b));
    await panel(page).locator(".mys-pair2 .mys-answer").click();
  };
  // つながる2人（同じ長さの道がいくつもある2人）
  let multi = null;
  for (const [a] of OUT) { if (multi) break; for (const b of OUT.get(a)) for (const c of OUT.get(b) || []) { if (multi || c === a) continue; const ins = (INN.get(c) || []).filter((x) => (OUT.get(a) || []).includes(x)); if (ins.length > 1 && !(OUT.get(a) || []).includes(c)) multi = [a, c]; } }
  await send(multi[0], multi[1]);
  await says(panel(page).locator(".mys-result .mys-say"), "届いた", "決まった返事が出る");
  await expect(panel(page).locator(".mys-result .mys-path-step")).toHaveCount(3);
  const first = await panel(page).locator(".mys-result .mys-path").textContent();
  await panel(page).locator(".mys-other").click();
  differs(await panel(page).locator(".mys-result .mys-path").textContent(), first, "別の道に替わる");
  await expect(panel(page).locator(".mys-result .mys-listen")).toHaveCount(2);
  // 「▶ ○○ を聴く」: だれの曲か分かる（両端の2人の名前が入り、2つの字が違う）
  const ls = await panel(page).locator(".mys-result .mys-listen").allTextContents();
  const ends = await panel(page).locator(".mys-result .mys-path-step .mys-person").evaluateAll((bs) => [bs[0], bs[bs.length - 1]].map((b) => b.getAttribute("aria-label").replace(/の黒板へ$/, ""))); // 顔の代わりの頭文字が字に混ざるので、読み上げの名前で比べる
  expect(ls[0].includes(ends[0]) && ls[1].includes(ends[1]) && ls[0] !== ls[1] && ls.every((t) => t.includes("を聴く")), "聴くボタンに両端の名前が入る").toBe(true);
  expect(await panel(page).locator(".mys-result .mys-listen").first().getAttribute("target")).toBe("_blank");
  // 逆向きならつながる2人
  await send(p[p.length - 1], p[0]);
  await says(panel(page).locator(".mys-result .mys-say"), "向きを逆にする", "決まった返事が出る");
  await panel(page).locator(".mys-flip-pair").click();
  await says(panel(page).locator(".mys-result .mys-say"), "届いた", "決まった返事が出る");
  // どちら向きにもつながらない2人（線のない人）
  const lonely = GRAPH.nodes.find((n) => !OUT.has(n.id) && n.id !== B.left && dist(B.left, n.id) < 0 && GRAPH.nodes.filter((m) => m.name === n.name).length === 1);
  await send(B.left, lonely.id);
  await says(panel(page).locator(".mys-result .mys-say"), "まだつながっていない", "決まった返事が出る");
  await expect(panel(page).locator(".mys-flip-pair")).toHaveCount(0);
  // おまかせ: 毎回同じにならない
  const seen = new Set();
  for (let i = 0; i < 4; i++) {
    await panel(page).locator(".mys-omakase").click();
    await says(panel(page).locator(".mys-result .mys-say"), "届いた", "決まった返事が出る");
    seen.add(await panel(page).locator(".mys-result .mys-path").textContent());
    const ids = await panel(page).locator(".mys-result .mys-path-step .mys-person").evaluateAll((bs) => bs.map((b) => b.dataset.id));
    expect(FAMOUS.has(ids[0]) && FAMOUS.has(ids[ids.length - 1]), "おまかせの両端は、黒板でよく知られた人").toBe(true);
    await panel(page).locator(".mys-keep").click();
  }
  expect(seen.size, "おまかせの2人が毎回同じではない").toBeGreaterThan(1);
  await expect.poll(() => panel(page).locator(".mys-wall-path").count()).toBeLessThanOrEqual(5);
  // 最後の謎で作った道は残る。1本ずつはがせる
  for (let i = 0; i < 3; i++) { await panel(page).locator(".mys-keep").click(); }
  const mem = await page.evaluate(() => JSON.parse(localStorage.getItem("mystery2.v1")));
  expect(mem.paths.length).toBeLessThanOrEqual(5);
  expect(mem.paths.some((x) => x.first)).toBe(true);
  const n = await panel(page).locator(".mys-wall-path").count();
  await panel(page).locator(".mys-wall-path .mys-del").last().click();
  await expect(panel(page).locator(".mys-wall-path")).toHaveCount(n - 1);
  await bigEnough(page);
  await noOverflow(page);
});

test("065 放送室: 道を探す計算は1回 100ミリ秒以内", async ({ page }) => {
  test.setTimeout(90_000);
  await studio(page);
  const ms = await page.evaluate(([a, b]) => {
    const M = window.Mystery2, t0 = performance.now();
    M._paths(a, b); M._between(b, a); M._paths(b, a);
    return (performance.now() - t0) / 3;
  }, [B.left, B.right]);
  expect(ms).toBeLessThan(100);
});

test("065: データの open が false に戻っても、第2章は始められない（分けて入れるときの守り）", async ({ page }) => {
  test.setTimeout(90_000);
  await page.route(/data\/mystery2\.json/, (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ ...D2, open: false }) }));
  await page.goto("about:blank");
  await page.goto("index.html#/");
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect.poll(() => page.evaluate(() => !!(window.Mystery && window.Mystery.ready() && window.Mystery2 && window.Mystery2.ready())), { timeout: 10_000 }).toBe(true);
  await page.evaluate(() => { const m = window.Mystery.peek(); m.started = true; m.solved = { box: true, lock: true, frames: true, name: true }; });
  expect(await page.evaluate(() => window.Mystery2.canStart())).toBe(false);
  const sp = ((await page.evaluate(() => window.School._debug())).spots || []).find((x) => x.kind === "radio");
  expect(!!(sp && sp.shown), "ホールの棚のラジオは出ない").toBe(false);
});
