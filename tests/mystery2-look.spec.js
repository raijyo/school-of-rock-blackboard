// 指示書 065 の確認（終盤の見た目を数で）: 最後の謎と、解いたあとの部屋の画面。
// 中身は raijyo さんがまだ見ていないので、写真もトレースも撮らず、失敗の記録にも画面の字を残さない
// （しらべた結果は「何番目のどの種類の部品か」だけで返し、ページを閉じてから比べる）。
// 見ること（スマホ 360×740 と PC 1280×800 の両方）:
//   1. ボタン・字・顔や絵が重ならない（押せるもの同士、字の上に物が乗る場合）
//   2. 字が枠から切れない。横にはみ出さない。隠れて読めない所がない（長い名前・人数が多いとき）
//   3. 字と地の色の差（WCAG のコントラスト比 4.5 以上、大きい字は 3 以上）
//   4. 押せるものは枠か地の色があり、押せない字と見分けが付く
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
const B = D2.puzzles.broadcast;
// 名前の長い人（英語の名前と日本語の名前の長いほう）
const nameLen = (n) => Math.max((n.name || "").length, (n.ja || "").length * 2);
const LONG = GRAPH.nodes.filter((n) => n.id !== B.left && n.id !== B.right).sort((a, b) => nameLen(b) - nameLen(a)).slice(0, 14).map((n) => n.id);
// 線がいちばん多い人（一覧が長くなる）
const BUSY_OUT = [...OUT.entries()].sort((a, b) => b[1].length - a[1].length)[0][0];
const BUSY_IN = [...INN.entries()].filter(([id]) => id !== BUSY_OUT && !(OUT.get(BUSY_OUT) || []).includes(id) && id !== B.right).sort((a, b) => b[1].length - a[1].length)[0][0];

test.use({ trace: "off", screenshot: "off", video: "off" });
test.afterEach(async ({ page }) => { await page.close().catch(() => {}); });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", () => testInfo.jsErrors.push("JavaScript のエラー")); // 中身は残さない
  await page.addInitScript(() => {
    try {
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* よい */ }
  });
});

async function ready(page) {
  await page.goto("about:blank");
  await page.goto("index.html#/");
  await expect.poll(() => page.evaluate(() => !!(window.School && window.School._debug && window.School._debug().scene === "corridor")), { timeout: 30_000 }).toBe(true);
  await expect.poll(() => page.evaluate(() => !!(window.Mystery && window.Mystery.ready() && window.Mystery2 && window.Mystery2.ready())), { timeout: 10_000 }).toBe(true);
  await page.evaluate(() => { localStorage.setItem("debug.backup", "test"); window.Mystery._itemsOnly(); window.Mystery.open("bdoor"); window.Mystery.close(); });
}
// 画面の中を数で調べる。返すのは問題の種類と部品の番号だけ
function inspect() {
  const root = document.querySelector(".mys-panel");
  const out = [];
  if (!root || root.hidden) return ["窓が開いていない"];
  // 閉じた <details> の中は、描かれていなくても四角を持つことがあるので、checkVisibility で見えているものだけにする
  const vis = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && (!e.checkVisibility || e.checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true })); };
  const parse = (c) => { const m = String(c).match(/rgba?\(([^)]+)\)/); if (!m) return [0, 0, 0, 0]; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; };
  const over = (top, under) => { const a = top[3]; return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1); };
  // その部品の下に見えている地の色（親をたどって重ねる）
  const bgOf = (e) => {
    const chain = [];
    for (let x = e; x; x = x.parentElement) { chain.push(parse(getComputedStyle(x).backgroundColor)); if (chain[chain.length - 1][3] >= 1) break; }
    let c = [255, 255, 255, 1];
    for (let i = chain.length - 1; i >= 0; i--) c = over(chain[i], c);
    return c;
  };
  const opac = (e) => { let o = 1; for (let x = e; x && x !== document.body; x = x.parentElement) o *= parseFloat(getComputedStyle(x).opacity || "1"); return o; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const dist = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  const kind = (e) => e.tagName.toLowerCase() + (e.classList[0] ? `.${e.classList[0]}` : "");
  const PRESS = "button, a, input, summary, select";
  // 見えている四角（一覧など、中だけ動く枠の外に出た分は見えないので数えない。窓の本体の動く枠は除く）
  const shown = (e) => {
    let r = e.getBoundingClientRect(), L = r.left, T = r.top, R = r.right, Bm = r.bottom;
    for (let a = e.parentElement; a && a !== root; a = a.parentElement) {
      if (a.classList.contains("mys-body")) continue;
      const s = getComputedStyle(a);
      if (s.overflowX === "visible" && s.overflowY === "visible") continue;
      const c = a.getBoundingClientRect();
      L = Math.max(L, c.left); T = Math.max(T, c.top); R = Math.min(R, c.right); Bm = Math.min(Bm, c.bottom);
    }
    return R - L > 1 && Bm - T > 1 ? { left: L, top: T, right: R, bottom: Bm } : null;
  };
  const presses = [...root.querySelectorAll(PRESS)].filter((e) => vis(e) && shown(e));
  const pics = [...root.querySelectorAll("img, canvas, svg")].filter((e) => vis(e) && shown(e));
  const tag = (e) => `${kind(e)}#${[...root.querySelectorAll("*")].indexOf(e)}`;
  // 字（空でない文字の並び）と、その字が並ぶ四角
  const texts = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    if (!t.textContent.trim()) continue;
    const el = t.parentElement;
    if (!el || el.closest("datalist, option, script, style") || !vis(el)) continue;
    const rg = document.createRange();
    rg.selectNodeContents(t);
    const rects = [...rg.getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
    if (rects.length) texts.push({ t, el, rects });
  }
  // 1. 押せるもの同士が重ならない。字の上に、押せるものや絵が乗らない
  for (let i = 0; i < presses.length; i++) for (let j = i + 1; j < presses.length; j++) {
    const a = presses[i], b = presses[j];
    if (a.contains(b) || b.contains(a)) continue;
    if (hit(shown(a), shown(b))) out.push(`重なり ${tag(a)} と ${tag(b)}`);
  }
  for (const x of texts) {
    const box = shown(x.el);
    if (!box) continue;
    // 中だけ動く枠（一覧など）の外に出た分の字は見えないので、見えている所だけで比べる
    const seenRects = x.rects.map((q) => ({ left: Math.max(q.left, box.left), top: Math.max(q.top, box.top), right: Math.min(q.right, box.right), bottom: Math.min(q.bottom, box.bottom) })).filter((q) => q.right - q.left > 1 && q.bottom - q.top > 1);
    for (const o of presses.concat(pics)) {
      if (o.contains(x.el)) continue;
      const r = shown(o);
      if (seenRects.some((q) => hit(q, r))) { out.push(`字の上に物 ${tag(x.el)} と ${tag(o)}`); break; }
    }
  }
  for (let i = 0; i < pics.length; i++) for (const o of presses) {
    const p = pics[i];
    if (o.contains(p) || p.contains(o)) continue;
    if (hit(shown(p), shown(o))) out.push(`絵と押せるもの ${tag(p)} と ${tag(o)}`);
  }
  // 2. 切れない・はみ出さない
  const body = root.querySelector(".mys-body");
  if (body && body.scrollWidth > body.clientWidth + 1) out.push("窓の中が横にはみ出す");
  const pr = root.getBoundingClientRect();
  if (pr.left < -1 || pr.right > innerWidth + 1 || pr.top < -1 || pr.bottom > innerHeight + 1) out.push("窓が画面からはみ出す");
  for (const x of texts) {
    for (let a = x.el; a && a !== root.parentElement; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (s.overflowX === "visible" && s.overflowY === "visible") continue;
      const c = a.getBoundingClientRect();
      const scrollY = s.overflowY === "auto" || s.overflowY === "scroll";
      if (x.rects.some((q) => q.left < c.left - 1 || q.right > c.right + 1 || (!scrollY && (q.top < c.top - 1 || q.bottom > c.bottom + 1)))) { out.push(`字が枠で切れる ${tag(x.el)}`); break; }
    }
    // 字が、その字の入っている四角の外へ出ていない（はみ出しの折り返し忘れ）
    const er = x.el.getBoundingClientRect();
    if (x.rects.some((q) => q.right > er.right + 2 || q.left < er.left - 2)) out.push(`字が枠の外へ出る ${tag(x.el)}`);
  }
  for (const e of root.querySelectorAll("*")) {
    if (!vis(e) || e.tagName === "INPUT") continue; // 入力欄の中は、長い名前でも横に送って読める
    const s = getComputedStyle(e);
    if ((s.overflowX === "hidden" || s.overflowX === "clip") && e.scrollWidth > e.clientWidth + 1) out.push(`横が隠れる ${tag(e)}`);
    if ((s.overflowY === "hidden" || s.overflowY === "clip") && e.scrollHeight > e.clientHeight + 1) out.push(`縦が隠れる ${tag(e)}`);
    if (s.textOverflow === "ellipsis" && e.scrollWidth > e.clientWidth + 1) out.push(`…で切れる ${tag(e)}`);
  }
  // 3. 字と地の色の差
  const seen = new Set();
  for (const x of texts) {
    if (seen.has(x.el)) continue;
    seen.add(x.el);
    const s = getComputedStyle(x.el);
    const fg = parse(s.color);
    const bg = bgOf(x.el);
    const col = over([fg[0], fg[1], fg[2], fg[3] * opac(x.el)], bg);
    const size = parseFloat(s.fontSize), bold = parseInt(s.fontWeight, 10) >= 700;
    const need = size >= 24 || (size >= 18.66 && bold) ? 3 : 4.5;
    const r = ratio(col, bg);
    if (r < need) out.push(`色の差が足りない ${tag(x.el)} ${r.toFixed(2)}`);
    if (size < 15) out.push(`字が小さい ${tag(x.el)} ${size}`);
  }
  // 4. 押せるものには枠か地の色。押せない字は指の形にならない
  const pressBgs = [];
  for (const e of presses) {
    const s = getComputedStyle(e);
    const own = parse(s.backgroundColor), under = bgOf(e.parentElement);
    const fill = own[3] > 0.05 && dist(over(own, under), under) > 40;
    const edge = parseFloat(s.borderTopWidth) >= 1 && s.borderTopStyle !== "none" && parse(s.borderTopColor)[3] > 0.3 && dist(over(parse(s.borderTopColor), under), under) > 40;
    if (!fill && !edge && !e.classList.contains("pop-x")) out.push(`押せるのに枠も地の色もない ${tag(e)}`);
    if (fill) pressBgs.push(over(own, under));
    const r = e.getBoundingClientRect();
    if (r.height < 44 || r.width < 44) out.push(`押す所が小さい ${tag(e)}`);
    if (s.cursor !== "pointer" && e.tagName !== "INPUT") out.push(`押せるのに指の形にならない ${tag(e)}`);
  }
  for (const x of texts) {
    if (x.el.closest(PRESS)) continue;
    if (getComputedStyle(x.el).cursor === "pointer") out.push(`押せない字が指の形 ${tag(x.el)}`);
  }
  // 押せない箱（地の色がついた札や紙）が、ボタンと同じ色に見えない
  for (const e of root.querySelectorAll(".mys-body *")) {
    if (!vis(e) || e.matches(PRESS) || e.closest(PRESS)) continue;
    const s = getComputedStyle(e);
    const own = parse(s.backgroundColor);
    if (own[3] < 0.5) continue;
    const c = over(own, bgOf(e.parentElement));
    if (pressBgs.some((b) => dist(b, c) < 30) && !(parseFloat(s.borderLeftWidth) >= 3)) out.push(`押せない箱がボタンと同じ色 ${tag(e)}`);
  }
  return [...new Set(out)];
}

async function check(page, label) {
  await page.waitForTimeout(400); // 動き（明かりが流れる）が落ち着くまで
  const r = await page.evaluate(inspect);
  return r.map((x) => `${label}: ${x}`);
}
async function finish(page, testInfo, issues) {
  const errs = testInfo.jsErrors.slice();
  await page.close();
  expect(errs, "JavaScript のエラー").toEqual([]);
  expect(issues, "見た目の問題（部品の種類と番号だけ）").toEqual([]);
}

test("065 見た目: 最後の謎の画面（はじめ、人数が多いとき、名前が長いとき、一覧を開いたとき、行き止まり）", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await ready(page);
  const issues = [];
  await page.evaluate(() => window.Mystery.open("studio"));
  issues.push(...(await check(page, "はじめ")));
  // 名前の長い人を9人足し、両側の一覧を開く（一覧は線のいちばん多い人のもの）
  // 左の最後と右の最初がつながっていると種明かしに進むので、つながらない2人で並べる
  const rest = LONG.slice(6).filter((id) => id !== BUSY_OUT && id !== BUSY_IN && !(OUT.get(BUSY_OUT) || []).includes(id));
  await page.evaluate(([L, R]) => { const m = window.Mystery2.peek(); m.chain = { L, R }; window.Mystery.close(); window.Mystery.open("studio", { listL: true, listR: true }); }, [[...LONG.slice(0, 6), BUSY_OUT], [rest[0], rest[1], BUSY_IN]]);
  expect(await page.evaluate(() => window.Mystery2.solved("broadcast")), "最後の謎の画面のまま").toBe(false);
  issues.push(...(await check(page, "人数が多い")));
  // ヒントを全部開く
  await page.evaluate(() => { const m = window.Mystery2.peek(); m.hints.broadcast = 2; window.Mystery.close(); window.Mystery.open("studio"); });
  issues.push(...(await check(page, "ヒント")));
  // 行き止まり（線のない人で終わる）: 戻すボタンが目立つ
  const dead = GRAPH.nodes.find((n) => !OUT.has(n.id) && n.id !== B.right).id;
  await page.evaluate((d) => { const m = window.Mystery2.peek(); m.chain = { L: [d], R: [] }; window.Mystery.close(); window.Mystery.open("studio"); }, dead);
  issues.push(...(await check(page, "行き止まり")));
  await finish(page, testInfo, issues);
});

test("065 見た目: 種明かしの画面（長い名前の道、出典と読み返しを開いたとき）", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await ready(page);
  const ids = [B.left, ...LONG.slice(0, 9), B.right];
  await page.evaluate((p) => { const m = window.Mystery2.peek(); m.solved.broadcast = true; m.paths = [{ ids: p, at: "2026-12-27", first: true }]; window.Mystery.open("studio", { reveal: true }); }, ids);
  const issues = [];
  issues.push(...(await check(page, "種明かし")));
  await page.evaluate(() => document.querySelectorAll(".mys-panel details").forEach((d) => { d.open = true; }));
  issues.push(...(await check(page, "種明かし（開いた）")));
  await finish(page, testInfo, issues);
});

test("065 見た目: 部屋の画面（道が出たとき、別の道があるとき、つながらないとき、壁に5本）", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await ready(page);
  const wall = [0, 1, 2, 3, 4].map((k) => ({ ids: LONG.slice(k, k + 9 - k), at: "2026-12-27", first: k === 0 }));
  const p1 = [LONG[0], ...LONG.slice(1, 8), LONG[8]], p2 = [LONG[0], ...LONG.slice(9, 13), LONG[8]];
  await page.evaluate(([w, a, b]) => {
    const m = window.Mystery2.peek(); m.solved.broadcast = true; m.paths = w;
    window.Mystery.open("studio", { a: a[0], b: a[a.length - 1], paths: [a, b], pick: 0 });
  }, [wall, p1, p2]);
  const issues = [];
  issues.push(...(await check(page, "道が出た")));
  await page.evaluate(() => document.querySelectorAll(".mys-panel details").forEach((d) => { d.open = true; }));
  issues.push(...(await check(page, "出典を開いた")));
  await page.evaluate(([a, b]) => { window.Mystery.close(); window.Mystery.open("studio", { a, b, paths: [], reverse: true }); }, [LONG[0], LONG[1]]);
  issues.push(...(await check(page, "逆向きならつながる")));
  await page.evaluate(([a, b]) => { window.Mystery.close(); window.Mystery.open("studio", { a, b, paths: [], reverse: false }); }, [LONG[0], LONG[1]]);
  issues.push(...(await check(page, "つながらない")));
  await finish(page, testInfo, issues);
});
