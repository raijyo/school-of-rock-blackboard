// 指示書 095: 押しても何も起きない所をなくす。
// 部屋と窓を開き、見えているボタンと、押せる印の付いた物（docs/touch.js の Touch.sync に渡した物）を画面から集めて、1つずつ押す。
// 押して1秒待っても、画面の中身・住所・吹き出し・音のどれも変わらないものを「何も起きない」とする。読みこみ中の表示が出れば合格。
// 外のサイトへ移るリンクは開かず、住所の形だけを確かめる。開いた窓に戻る方法（×・戻る・閉じる）がないものは「行き止まり」とする。
//
// 毎回のプルリクエストの確認（screen-check.yml）では、変えたファイルに関わる部屋だけを見る（tests/changed.txt。指示書の「3分より多く延ばさない」）。
// 全部の部屋は DEADTAP_ALL=1 のとき（dead-taps.yml。この確認を変えたときと、Actions の画面から手動で）。
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const M1 = JSON.parse(fs.readFileSync(path.join(ROOT, "docs", "data", "mystery.json"), "utf8"));
const JIMI = "06fb1c8b-566e-4cb2-985b-b467c90781d4";
const BEATLES = "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d";

// 謎解きを始めた人・第1章を解いた人の持ち物（校長室とノートを開けるように。答えや場所は使わない）
const solvedM1 = { started: true, have: [], used: [], docs: [], solved: Object.fromEntries(Object.keys(M1.puzzles).map((k) => [k, true])), placed: [], frames: null, hints: {}, doneAt: "2026-12-30", lastSay: "", notes: [], noteSeen: 0 };

// ---------------------------------------------------------------- 部屋と窓
const dbg = (page) => page.evaluate(() => (window.School && window.School._debug ? window.School._debug() : null));
async function go(page, hash) {
  await page.goto("about:blank");
  await page.goto(`index.html${hash}`);
}
async function corridor(page, ed) {
  await go(page, ed === "jp" ? "#/jp/" : "#/");
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(600);
}
const shownSel = (sel) => async (page) => { await expect(page.locator(sel).first()).toBeVisible({ timeout: 30_000 }); await page.waitForTimeout(500); };
const P = (ed, h) => (ed === "jp" ? `#/jp${h}` : `#${h}`);
const SCREENS = [
  { key: "corridor", name: "廊下・ホール・職員棟", files: ["school.js", "touch.js", "find.js", "items.js", "mystery.js", "mystery2.js", "travel.js", "request.js", "tour.js"], eds: ["world", "jp"],
    open: corridor, scope: null, looks: true },
  { key: "classroom", name: "教室", files: ["school.js", "pixel.js"], eds: ["world", "jp"],
    open: async (page, ed) => {
      await corridor(page, ed);
      const room = ((await dbg(page)).doors.find((d) => d.open) || {}).id;
      await page.evaluate((r) => window.School.enterClassroom(r), room);
      await expect.poll(async () => (await page.evaluate(() => window.School._room())).scene, { timeout: 15_000 }).toBe("classroom");
      await page.evaluate(() => window.School._speed(4));
      await expect.poll(async () => (await page.evaluate(() => window.School._room())).phase, { timeout: 20_000 }).toBe("seated");
    } },
  { key: "staff", name: "職員室", files: ["school.js", "pixel.js"], eds: ["world", "jp"],
    open: async (page, ed) => { await go(page, P(ed, "/staff/")); await expect.poll(() => page.evaluate(() => window.School && window.School._staff && window.School._staff().scene), { timeout: 30_000 }).toBe("staff"); await page.waitForTimeout(600); } },
  { key: "board", name: "黒板", files: ["app.js"], eds: ["world", "jp"], scope: null,
    open: async (page, ed) => { await go(page, P(ed, "/room/rock/")); await shownSel("#nodes .node, #nodes g")(page); } },
  { key: "panel", name: "解説", files: ["app.js"], eds: ["world"], scope: "#panel",
    open: async (page, ed, project) => {
      await go(page, `#/room/rock/${JIMI}`);
      await expect(page.locator(`#nodes .node[data-id="${JIMI}"]`)).toBeVisible({ timeout: 30_000 });
      await page.evaluate((x) => window.__board.select(x), JIMI);
      if (project && project.startsWith("スマホ")) await page.locator("#panel-more").click();
      await shownSel("#panel .deep-open, #panel #panel-body h2, #panel #panel-body h3")(page);
    } },
  { key: "deep", name: "深い解説", files: ["app.js", "ytplayer.js"], eds: ["world"], scope: "#deep",
    open: async (page) => { await go(page, `#/deep/${JIMI}`); await shownSel("#deep .deep-article h2")(page); } },
  { key: "music", name: "音楽室", files: ["music.js", "playlist.js"], eds: ["world"],
    open: async (page) => { await go(page, "#/music/"); await shownSel("#music .music-spot")(page); } },
  { key: "lesson", name: "特別授業", files: ["app.js"], eds: ["world"],
    open: async (page) => { await go(page, `#/lesson/${BEATLES}/0`); await shownSel("#lesson-card")(page); } },
  { key: "library", name: "図書室", files: ["library.js", "ytplayer.js"], eds: ["world", "jp"],
    open: async (page, ed) => { await go(page, P(ed, "/library/")); await shownSel("#library .lib-book")(page); } },
  { key: "office", name: "校長室", files: ["office.js", "principal.js", "ytplayer.js", "pixel.js"], eds: ["world"], solved: true,
    open: async (page) => { await go(page, "#/office/"); await shownSel("#office")(page); await page.waitForTimeout(1500); } },
  { key: "career", name: "進路相談室", files: ["career.js"], eds: ["world"],
    open: async (page) => { await go(page, "#/career/"); await shownSel("#career")(page); } },
  // 人を決めたあとの、質問の答え（教室を選ぶ所など。raijyo さんが前に「何も起きない」に当たった所）
  { key: "career2", name: "進路相談室（人を決めたあと）", files: ["career.js"], eds: ["world"],
    open: async (page) => { await go(page, `#/career/${JIMI}`); await shownSel("#career .career-say")(page); await page.waitForTimeout(1500); } },
  { key: "news", name: "校内News", files: ["app.js"], eds: ["world"],
    open: async (page) => { await go(page, "#/news/"); await shownSel("#news-list > *")(page); } },
  // 名前が見つからなかったときの「教室を選ぶ」（raijyo さんが前に「教室を選んでも何も起きない」に当たった所）。
  // 調べる先（Wikidata・Wikipedia）は外のサイトなので、「見つからない」の返事を返す偽物にする
  { key: "career3", name: "進路相談室（教室を選ぶ）", files: ["career.js", "request.js"], eds: ["world"],
    open: async (page) => {
      if (!page.__noWiki) {
        page.__noWiki = true;
        await page.route(/https:\/\/[^/]*(wikidata|wikipedia)\.org\//, (r) => r.fulfill({ status: 200, contentType: "application/json", body: /opensearch/.test(r.request().url()) ? JSON.stringify(["", [], [], []]) : JSON.stringify({ search: [], query: { pages: {} }, results: { bindings: [] } }) }));
      }
      await go(page, "#/career/");
      await shownSel("#career-input")(page);
      await page.locator("#career-input").fill("ぬぬぬぬぬ");
      await page.locator("#career .career-form button[type=submit]").click();
      await shownSel("#career .career-pickroom")(page);
    } },
  // ここからは窓（開いた窓の中だけを押す）
  { key: "search", name: "検索", files: ["school.js", "app.js"], eds: ["world", "jp"], scope: "#hall-search",
    open: async (page, ed) => { await corridor(page, ed); await page.locator("#school-search-open").click(); await shownSel("#hall-search")(page); } },
  { key: "menu", name: "メニュー", files: ["school.js", "app.js"], eds: ["world", "jp"], scope: "#school-menu",
    open: async (page, ed) => { await corridor(page, ed); await page.locator("#school-menu-open").click(); await shownSel("#school-menu")(page); } },
  { key: "map", name: "地図", files: ["school.js", "campus3d.js"], eds: ["world", "jp"], scope: "#school-bigmap",
    open: async (page, ed) => { await corridor(page, ed); await page.evaluate(() => window.School.openMap()); await shownSel("#school-bigmap")(page); await page.waitForTimeout(800); } },
  { key: "items", name: "持ち物", files: ["items.js"], eds: ["world"], scope: ".items-panel", solved: true,
    open: async (page, ed) => { await corridor(page, ed); await page.evaluate(() => window.Items.open()); await shownSel(".items-panel")(page); } },
  { key: "note", name: "ノート", files: ["mystery.js", "mystery2.js"], eds: ["world"], scope: ".mys-panel", solved: true,
    open: async (page, ed) => { await corridor(page, ed); await page.evaluate(() => window.Mystery.openNote()); await shownSel(".mys-panel")(page); } },
  { key: "handbook", name: "生徒手帳", files: ["app.js"], eds: ["world"], scope: "#handbook",
    open: async (page, ed) => { await corridor(page, ed); await page.evaluate(() => window.dispatchEvent(new CustomEvent("school:me"))); await shownSel("#handbook")(page); await page.waitForTimeout(400); } },
];

// どの部屋を見るか: 全部（DEADTAP_ALL=1・手元）か、変えたファイルに関わる部屋だけ（tests/changed.txt）
function wanted() {
  if (process.env.DEADTAP_ALL === "1") return new Set(SCREENS.map((s) => s.key));
  if (process.env.DEADTAP_OFF === "1") return new Set(); // 画面の確認の半分ずつの機械では流さない（screen-check.yml の速さの機械で流す）
  const f = path.join(__dirname, "changed.txt");
  if (!fs.existsSync(f)) return process.env.CI ? new Set() : new Set(SCREENS.map((s) => s.key));
  const changed = fs.readFileSync(f, "utf8").split(/\s+/).filter(Boolean);
  const js = new Set(changed.filter((c) => /^docs\/[a-z0-9]+\.js$/.test(c)).map((c) => c.slice(5)));
  return new Set(SCREENS.filter((s) => s.files.some((x) => js.has(x))).map((s) => s.key));
}
const WANT = wanted();

// ---------------------------------------------------------------- ページの中の見張り
function watcher() {
  const D = (window.__dt = { on: false, learning: false, n: 0, list: [], noisy: new Set(), audio: 0, opened: 0 });
  const tagOf = (e) => (e ? `${e.tagName}${e.id ? `#${e.id}` : ""}${typeof e.className === "string" && e.className ? `.${e.className.split(" ")[0]}` : ""}` : "");
  const keyOf = (e) => { const p = []; for (let k = 0; e && k < 4; k++, e = e.parentElement) p.push(tagOf(e)); return p.join("<"); };
  const QUIET = ".tap-tip, .tap-ripple, .tap-pulse";
  const count = (e, what) => {
    if (D.learning) { D.noisy.add(keyOf(e)); return; }
    if (!D.on || D.noisy.has(keyOf(e))) return;
    D.n++;
    if (D.list.length < 4) D.list.push(`${what} ${keyOf(e)}`);
  };
  const start = () => new MutationObserver((ms) => {
    for (const m of ms) {
      const t = m.target.nodeType === 1 ? m.target : m.target.parentElement;
      if (!t || (t.closest && t.closest(QUIET))) continue;
      if (m.type === "attributes") {
        if (m.attributeName === "style") continue;
        if (t.closest(".touch-layer")) {
          // 目印・札の動きは数えない。ただし「押せるものを光らせる」（glow）は、押した結果として数える
          const a = (m.oldValue || "").split(/\s+/), b = (t.getAttribute("class") || "").split(/\s+/);
          if (m.attributeName === "class" && b.includes("glow") && !a.includes("glow")) count(t, "光らせた");
          continue;
        }
        if (m.attributeName === "class") {
          // 押した瞬間の手ごたえ（docs/touch.js の tap-pressed）だけが付いたり外れたりしたのは、何か起きたことにしない
          const a = new Set((m.oldValue || "").split(/\s+/).filter(Boolean)), b = new Set((t.getAttribute("class") || "").split(/\s+/).filter(Boolean));
          const diff = [...a, ...b].filter((c) => !(a.has(c) && b.has(c)) && c !== "tap-pressed");
          if (!diff.length) continue;
        }
        count(t, `属性 ${m.attributeName}`);
      } else if (m.type === "characterData") {
        if (t.closest(".touch-layer") && !t.closest(".tap-say, .tap-going")) continue;
        count(t, "文字");
      } else {
        for (const n of [...m.addedNodes, ...m.removedNodes]) {
          if (n.nodeType === 3 && !n.textContent.trim()) continue;
          const el = n.nodeType === 1 ? n : null;
          if (el && el.matches && el.matches(QUIET)) continue;
          if (t.closest(".touch-layer") && !(el && el.matches && el.matches(".tap-say, .tap-going"))) continue;
          // 足された物そのものの形で数える（ページの直下に窓を足す所は、親の BODY で数えると、開いた直後の別の動きと見分けられない）
          count(el || t, "中身");
        }
      }
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeOldValue: true, characterData: true });
  if (document.documentElement) start(); else document.addEventListener("DOMContentLoaded", start);
  // 送り（スクロール）も、画面の中身が変わったこととして数える（目次のボタンなど）
  document.addEventListener("scroll", (ev) => { if (D.on && !D.learning) { D.n++; if (D.list.length < 4) D.list.push(`送った ${ev.target === document ? "ページ" : keyOf(ev.target)}`); } }, true);
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (...a) { if (D.on) D.audio++; return play.apply(this, a); };
  for (const C of [window.AudioBufferSourceNode, window.OscillatorNode]) {
    if (!C) continue;
    const s = C.prototype.start;
    C.prototype.start = function (...a) { if (D.on) D.audio++; return s.apply(this, a); };
  }
  // 外のサイトを開く window.open は、開かずに数える
  window.open = () => { if (D.on) D.opened++; return null; };
}

// 押せる物を画面から集める（ボタン・リンクと、押せる印の付いた物）
function collect(scope) {
  const root = scope ? document.querySelector(scope) : document;
  if (!root) return [];
  const W = innerWidth, H = innerHeight;
  // 見えている物（画面の外にあっても、送れば見える物は入れる。押すときに送って出す）
  const vis = (e) => {
    if (e.closest("[hidden], .touch-layer, .tap-tip, [aria-hidden='true']") || e.disabled || e.getAttribute("aria-disabled") === "true") return null;
    const r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return null;
    const cs = getComputedStyle(e);
    if (cs.visibility === "hidden" || +cs.opacity === 0 || cs.pointerEvents === "none") return null;
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (x > 0 && x < W && y > 0 && y < H) {
      const top = document.elementFromPoint(x, y);
      if (!top || !(top === e || e.contains(top))) return null; // ほかの物の下に隠れている
    }
    return { x, y };
  };
  const label = (e) => (e.getAttribute("aria-label") || e.textContent || e.getAttribute("title") || "").replace(/\s+/g, " ").trim().slice(0, 24);
  const out = [], seen = new Set(), per = new Map();
  const els = [...root.querySelectorAll("button, a[href], [role='button'], summary, select, input[type='checkbox'], input[type='radio'], input[type='range']")];
  els.forEach((e) => {
    const p = vis(e);
    if (!p) return;
    const cls = typeof e.className === "string" ? e.className.split(" ").filter(Boolean).slice(0, 2).join(".") : "";
    const key = `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ""}${cls ? `.${cls}` : ""}「${label(e)}」`;
    if (seen.has(key)) return; // 同じ形・同じ名前のボタンは1つだけ
    const kind = `${e.tagName}.${cls}`;
    if ((per.get(kind) || 0) >= 3) return; // 同じ形のボタン（本の表紙・人の名前など、何十もあるもの）は3つまで
    per.set(kind, (per.get(kind) || 0) + 1);
    seen.add(key);
    const href = e.tagName === "A" ? e.getAttribute("href") : null;
    const ext = !!href && (/^(https?:)?\/\//.test(href) || e.target === "_blank");
    out.push({ key, how: "dom", x: p.x, y: p.y, ext, href: ext ? e.href : null, tag: e.tagName.toLowerCase(), opts: e.tagName === "SELECT" ? e.options.length : 0 });
  });
  if (!scope && window.Touch && window.Touch._items) {
    for (const it of window.Touch._items()) {
      const x = Math.min(Math.max(it.x, 1), W - 1), y = Math.min(Math.max(it.y, 1), H - 1);
      if (it.x < 0 || it.x > W || it.y < 0 || it.y > H) continue;
      const top = document.elementFromPoint(x, y);
      if (!top || (top.closest("button, a[href]") && !top.closest(".touch-layer"))) continue; // ボタンの下（ボタンのほうで押す）
      const key = `印「${it.name || it.id}」`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ key, how: "mark", id: it.id, x, y });
    }
  }
  return out;
}
// 今の様子（住所・場面・歩く先）
function sig() {
  const d = window.School && window.School._debug ? window.School._debug() : null;
  const me = d && d.me;
  return JSON.stringify({ h: location.href, s: d && d.scene, p: d && d.pending, tx: me ? Math.round(me.tx) : null, ty: me ? Math.round(me.ty) : null, e: d ? d.entering : null });
}
// 戻る方法（×・戻る・閉じる・廊下へ）が見えているか
function hasBack(scope) {
  // 開いている切り替えボタン（メニューの「▴」など。もう一度押すと閉じる）
  if ([...document.querySelectorAll("[aria-expanded='true']")].some((e) => !e.closest("[hidden]") && e.getClientRects().length)) return true;
  const root = (scope && document.querySelector(scope)) || document;
  return [...root.querySelectorAll("button, a[href], [role='button']")].some((e) => {
    if (e.closest("[hidden]") || !e.getClientRects().length) return false;
    const t = `${e.getAttribute("aria-label") || ""} ${e.textContent || ""} ${e.className || ""}`;
    return /戻る|もどる|閉じる|×|✕|廊下|出る|pop-x|back|close/.test(t);
  });
}

async function find(page, c, scope) {
  if (c.how === "mark") {
    const it = await page.evaluate((id) => (window.Touch && window.Touch._items ? window.Touch._items().find((q) => q.id === id) : null), c.id);
    return it ? { x: Math.min(Math.max(it.x, 1), page.viewportSize().width - 1), y: Math.min(Math.max(it.y, 1), page.viewportSize().height - 1) } : null;
  }
  // ボタンは、画面の外なら送って出してから、もう一度場所を読む
  for (let k = 0; k < 2; k++) {
    const all = await page.evaluate(collect, scope);
    const q = all.find((z) => z.key === c.key);
    if (!q) return null;
    const vp = page.viewportSize();
    if (q.x > 0 && q.x < vp.width && q.y > 0 && q.y < vp.height) return q;
    await page.evaluate(({ key, scope }) => {
      const root = scope ? document.querySelector(scope) : document;
      const e = [...root.querySelectorAll("button, a[href], [role='button'], summary, select, input")].find((x) => {
        const cls = typeof x.className === "string" ? x.className.split(" ").filter(Boolean).slice(0, 2).join(".") : "";
        const label = (x.getAttribute("aria-label") || x.textContent || x.getAttribute("title") || "").replace(/\s+/g, " ").trim().slice(0, 24);
        return `${x.tagName.toLowerCase()}${x.id ? `#${x.id}` : ""}${cls ? `.${cls}` : ""}「${label}」` === key;
      });
      if (e) e.scrollIntoView({ block: "center", inline: "center" });
    }, { key: c.key, scope });
    await page.waitForTimeout(300);
  }
  return null;
}

async function tapAt(page, project, x, y) {
  if (project.startsWith("スマホ")) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

// 1回押して、1秒のあいだに何か変わったかを見る
async function pressOnce(page, project, c, pt) {
  const s0 = await page.evaluate(sig);
  await page.evaluate(() => { Object.assign(window.__dt, { on: true, n: 0, list: [], audio: 0, opened: 0 }); });
  if (c.tag === "select") {
    // 選ぶ欄は、押すと端末の選ぶ画面が出る。ここでは別の項目を選んで、画面が変わるかを見る
    const h = await page.evaluateHandle(({ x, y }) => document.elementFromPoint(x, y), pt);
    await h.evaluate((e) => { const s = e.closest("select") || e; const i = (s.selectedIndex + 1) % Math.max(1, s.options.length); s.selectedIndex = i; s.dispatchEvent(new Event("input", { bubbles: true })); s.dispatchEvent(new Event("change", { bubbles: true })); });
  } else await tapAt(page, project, pt.x, pt.y);
  await page.waitForTimeout(1000);
  const r = await page.evaluate(() => { window.__dt.on = false; return { n: window.__dt.n, list: window.__dt.list, audio: window.__dt.audio, opened: window.__dt.opened }; });
  const s1 = await page.evaluate(sig).catch(() => "（ページが変わった）");
  const moved = s0 !== s1;
  const ok = moved || r.n > 0 || r.audio > 0 || r.opened > 0;
  // 何も起きなかったときは、押した所のいちばん手前の物を記録に残す（ほかの物の下に隠れていないか）
  const top = ok ? "" : await page.evaluate(({ x, y }) => { const e = document.elementFromPoint(x, y); return e ? `${e.tagName}${e.id ? `#${e.id}` : ""}.${String(e.className || "").split(" ")[0]}` : ""; }, pt).catch(() => "");
  return { ok, moved, r, top };
}

async function scan(page, S, ed, testInfo) {
  const project = testInfo.project.name;
  const open = async () => { await S.open(page, ed, project); await page.evaluate(() => { window.__dt.learning = true; }); await page.waitForTimeout(800); await page.evaluate(() => { window.__dt.learning = false; }); };
  await open();
  const rows = [], dead = [];
  if (S.scope && !(await page.evaluate(hasBack, S.scope))) dead.push(`（行き止まり）${S.name}に戻る方法がない`);
  // 見る場所（廊下は端から端まで見渡す）
  let looks = [null];
  if (S.looks) {
    const d = await dbg(page);
    looks = [];
    for (let x = 0; x <= d.worldW; x += d.VW * 0.8) looks.push(x);
  }
  const cands = [], seen = new Set();
  for (const lk of looks) {
    if (lk != null) { await page.evaluate((x) => window.School._look(x), lk); await page.waitForTimeout(350); }
    for (const c of await page.evaluate(collect, S.scope || null)) if (!seen.has(c.key)) { seen.add(c.key); cands.push({ ...c, look: lk }); }
  }
  let fresh = true;
  for (const c of cands) {
    if (c.ext) { // 外のサイトへのリンクは開かず、住所の形だけ
      const ok = /^https:\/\/[^\s/]+\.[^\s/]+/.test(c.href || "");
      rows.push({ key: c.key, ok, why: ok ? "外のリンク（形だけ確かめた）" : `外のリンクの住所の形が違う: ${c.href}` });
      if (!ok) dead.push(`${c.key}: 外のリンクの住所の形が違う`);
      continue;
    }
    if (!fresh) await open();
    if (c.look != null) { await page.evaluate((x) => window.School._look(x), c.look); await page.waitForTimeout(350); }
    // 押して1秒見る。何も起きなかったときは、開き直してもう1回だけ押す（開いた直後の案内などで、たまたま押せなかったのを外す）
    let res = null;
    for (let tr = 0; tr < 2; tr++) {
      if (tr === 1) { await open(); if (c.look != null) { await page.evaluate((x) => window.School._look(x), c.look); await page.waitForTimeout(350); } await page.waitForTimeout(1200); }
      const pt = await find(page, c, S.scope || null);
      if (!pt) { res = { skipped: true }; break; }
      res = await pressOnce(page, project, c, pt);
      if (res.ok) break;
    }
    if (res.skipped) { rows.push({ key: c.key, ok: true, why: "（開き直したら見えなかったので押していない）", skipped: true }); fresh = true; continue; }
    const { ok, moved, r } = res;
    rows.push({ key: c.key, ok, why: ok ? (moved ? "住所・場面・歩く先が変わった" : r.audio ? "音が出た" : r.opened ? "外のページを開いた" : `画面が変わった（${r.list[0] || ""}）`) : `何も起きない（2回押した。押した所の手前: ${res.top || "なし"}、${Math.round(c.x)},${Math.round(c.y)}）` });
    if (!ok) dead.push(`${c.key}: 押して1秒待っても何も起きない`);
    fresh = !ok;
    // 押して開いた窓に、戻る方法があるか
    if (ok && !moved) {
      const trap = await page.evaluate(() => [...document.querySelectorAll("[role='dialog']")].filter((e) => !e.closest("[hidden]") && e.getClientRects().length).map((e) => {
        const back = [...e.querySelectorAll("button, a[href], [role='button']")].some((b) => /戻る|もどる|閉じる|×|✕|pop-x|close|back/.test(`${b.getAttribute("aria-label") || ""} ${b.textContent || ""} ${b.className || ""}`));
        return back ? null : e.getAttribute("aria-label") || e.className;
      }).filter(Boolean));
      for (const w of trap) dead.push(`（行き止まり）${c.key} で開いた「${w}」に戻る方法がない`);
    }
  }
  const pushed = rows.filter((r) => !r.skipped).length;
  console.log(`DEADTAP ${project} ${S.name} ${ed === "jp" ? "日本" : "世界"}: 押した ${pushed}・何も起きない ${dead.length}${dead.length ? `\n  ${dead.join("\n  ")}` : ""}`);
  console.log(`DEADTAP押した物 ${project} ${S.name} ${ed}: ${rows.map((r) => `\n  ${r.ok ? "○" : "×"}${r.key}${r.skipped ? "（押さず）" : ""} — ${r.why}`).join("")}`);
  const dir = path.join(__dirname, "screens", project);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `deadtap_${S.key}_${ed}.json`), JSON.stringify({ screen: S.name, ed, pushed, dead, rows }, null, 1));
  return dead;
}

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  page.on("popup", (p) => p.close().catch(() => {}));
  await page.addInitScript(watcher);
});

for (const S of SCREENS) {
  for (const ed of S.eds) {
    test(`押して何も起きない所（095）: ${S.name}（${ed === "jp" ? "日本" : "世界"}）`, async ({ page }, testInfo) => {
      test.skip(!WANT.has(S.key), "この部屋に関わるファイルは変わっていない");
      test.setTimeout(15 * 60_000);
      await page.addInitScript(([solved, m1]) => {
        try {
          if (sessionStorage.getItem("dt095")) return;
          sessionStorage.setItem("dt095", "1");
          localStorage.clear();
          for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
          if (solved) { localStorage.setItem("mystery.v1", JSON.stringify(m1)); localStorage.setItem("principal.v1", JSON.stringify({ thanked: true })); }
        } catch (_) { /* よい */ }
      }, [!!S.solved, solvedM1]);
      const dead = await scan(page, S, ed, testInfo);
      expect(dead, `${S.name}で押しても何も起きない所`).toEqual([]);
    });
  }
}
