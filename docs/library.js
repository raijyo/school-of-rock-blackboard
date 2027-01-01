/* 図書室（指示書 092・099）: 深い解説を本にして、表紙を上にして並べる（平置き）部屋。することは「読む本を選ぶ」だけ。
 *
 * - 本は教室ごと（見出しは教室の名前）か、名前の順（世界は ABC、日本はあいうえお）に並べる。スマホは1段に3冊、PC は幅に合わせて6〜8冊。縦に送って全部見られる
 * - 上の索引は送っても残る: 名前で探す欄（黒板の「探す」と同じ比べ方）、並べ方の切り替え、押すとその所へ飛ぶ見出し
 * - 表紙は顔写真・名前・題。写真のない人は、名前の頭の1文字を大きく。深く読んだ本（生徒手帳の記録 school.read）は角に金の印。曲のある本は小さな ♪
 * - 本を押すと表紙が大きく出る。「読む」で深い解説（#/deep/<id>）へ。閉じると、同じ所へ戻る
 * - 「おまかせで1冊」: まだ読んでいない本から1冊
 * 並べる本は data/stories/index.json から作る（解説が増えると、本も増える）。索引・曲・読みは図書室に入ってから読む。
 * 世界の学校には世界の人、日本の学校には日本の人を並べる。どちらの学校にもいない人は、世界の学校の「ほかの人」へ。
 * このファイルは、図書室に入るときに app.js が読む（廊下を開くときには読まない）。見た目もここで足す（style.css を重くしない）。
 */
(function () {
  "use strict";
  const doc = document;
  let ctx = null, ui = null, books = [], shelves = [], ed = "", opened = null, query = "", sortBy = "room";
  let fresh = []; // 新しく入った本（指示書 096）
  let SONGS = {}, YOMI = {}; // 本の曲（data/story_songs.json）と、日本の人の読み（data/yomi.json）。図書室に入ってから読む

  const h = (tag, props = {}, ...kids) => {
    const e = doc.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "class") e.className = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v);
    }
    for (const c of kids.flat(Infinity)) if (c != null && c !== false) e.append(c);
    return e;
  };
  const wideNow = () => !!(window.matchMedia && window.matchMedia("(min-width: 900px)").matches);
  const hash = (s) => { let x = 2166136261; for (let i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return (x >>> 0) / 4294967296; };
  // 背表紙の色（落ち着いた布の色。名前で決まるので、毎回同じ）
  const SPINE = ["#7a2e2a", "#2e4a6a", "#3a5a3a", "#6a4a2a", "#4a3a6a", "#2a5a5a", "#6a3a4a", "#5a5a2e", "#3a3a4a", "#7a5a2a"];

  // ---------------------------------------------------------------- 見た目（図書室に入ったときだけ足す）
  const CSS = `
#library { position: relative; min-height: 100vh; min-height: 100dvh; box-sizing: border-box; display: flex; flex-direction: column; gap: 8px;
  padding: max(8px, env(safe-area-inset-top)) max(8px, env(safe-area-inset-right)) max(8px, env(safe-area-inset-bottom)) max(8px, env(safe-area-inset-left));
  background: linear-gradient(180deg, #241a12, #160f0a); color: var(--chalk); overflow-x: hidden; overflow-x: clip; }
#library[hidden] { display: none; }
.lib-head { display: flex; align-items: center; gap: 10px; min-height: 44px; flex-wrap: wrap; }
.lib-head .chip { flex: none; min-height: 44px; }
.lib-title { margin: 0; font-size: 22px; font-weight: normal; letter-spacing: .12em; }
.lib-pick { margin-left: auto; }
.lib-room { display: block; width: min(100%, 760px); margin: 0 auto; image-rendering: pixelated; border-radius: 8px; border: 2px solid #4a3220; box-sizing: border-box; }
.lib-count { margin: 0; font-size: 15px; color: var(--chalk-dim); text-align: center; }
/* 索引（送っても上に残る） */
.lib-index { position: sticky; top: 0; z-index: 5; display: flex; flex-direction: column; gap: 6px; padding: 6px 2px 8px; margin: 0 -2px;
  background: linear-gradient(180deg, #241a12 85%, rgba(36,26,18,0)); width: min(100%, 1100px); align-self: center; box-sizing: border-box; }
.lib-find { display: flex; gap: 8px; align-items: center; }
.lib-q { flex: 1 1 auto; min-width: 0; min-height: 44px; box-sizing: border-box; padding: 6px 12px; font: inherit; font-size: 16px; border-radius: 22px;
  border: 2px solid rgba(244,241,230,.55); background: rgba(0,0,0,.35); color: var(--chalk); }
.lib-q::placeholder { color: var(--chalk-dim); }
.lib-sort { display: flex; flex: none; border: 2px solid rgba(244,241,230,.55); border-radius: 22px; overflow: hidden; }
.lib-sort button { min-height: 40px; min-width: 52px; padding: 0 10px; border: 0; background: transparent; color: var(--chalk); font: inherit; font-size: 15px; cursor: pointer; }
.lib-sort button[aria-pressed="true"] { background: var(--chalk); color: #241a12;  cursor: default; }
.lib-jumps { display: flex; gap: 6px; overflow-x: auto; overscroll-behavior-x: contain; padding-bottom: 2px; scrollbar-width: thin; }
.lib-jumps button { flex: none; min-height: 44px; min-width: 44px; padding: 0 12px; border-radius: 22px; border: 1px solid rgba(244,241,230,.5); background: rgba(58,38,22,.9);
  color: var(--chalk); font: inherit; font-size: 15px; cursor: pointer; white-space: nowrap; }
.lib-shelves { display: flex; flex-direction: column; gap: 18px; width: min(100%, 1100px); margin: 0 auto; }
.lib-shelf { position: relative; scroll-margin-top: var(--lib-idx, 110px); }
.lib-shelf[hidden] { display: none; }
.lib-shelf h2 { margin: 0 0 6px 4px; font-size: 17px; font-weight: normal; }
.lib-shelf h2 small { color: var(--chalk-dim); font-size: 14px; margin-left: 6px; }
/* 平置きの本（表紙を上に） */
.lib-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px 8px; padding: 10px 8px 12px; border-radius: 4px;
  background: linear-gradient(180deg, #4a3020, #3a2616); border: 3px solid #5a3a22; box-shadow: inset 0 4px 8px rgba(0,0,0,.35); }
@media (min-width: 600px) { .lib-grid { grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); gap: 14px 10px; } }
.lib-book { position: relative; display: flex; flex-direction: column; align-items: center; gap: 4px; min-height: 44px; box-sizing: border-box; padding: 10px 6px 8px; border: 0;
  border-radius: 3px; cursor: pointer; color: #f4f1e6; font: inherit; text-align: center; overflow: hidden;
  box-shadow: inset 4px 0 0 rgba(0,0,0,.22), inset 0 -3px 0 rgba(0,0,0,.25), 0 3px 4px rgba(0,0,0,.45); }
.lib-book::before { content: ""; position: absolute; left: 7px; right: 5px; top: 5px; height: 1px; background: rgba(243,216,107,.55); }
.lib-face { flex: none; width: 60px; height: 60px; border-radius: 50%; overflow: hidden; display: flex; align-items: center; justify-content: center;
  background: rgba(244,241,230,.16); border: 2px solid rgba(243,216,107,.6); box-sizing: border-box; }
.lib-face .mini-face { width: 100% !important; height: 100% !important; border-radius: 50%; }
.lib-face.letter { font-size: 32px; line-height: 1; color: #f3d86b; font-weight: bold; }
.lib-bname { font-size: 14px; line-height: 1.25; font-weight: bold; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; word-break: break-word; }
.lib-btitle { font-size: 12px; line-height: 1.3; color: rgba(244,241,230,.82); overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.lib-book.read::after { content: ""; position: absolute; left: 0; top: 0; width: 0; height: 0; border-style: solid; border-width: 22px 22px 0 0; border-color: #e2b84a transparent transparent transparent; }
.lib-note { position: absolute; right: 5px; top: 4px; font-size: 14px; line-height: 1; color: #f3d86b; }
@media (min-width: 600px) { .lib-face { width: 72px; height: 72px; } .lib-face.letter { font-size: 38px; } .lib-bname { font-size: 15px; } }
.lib-book:focus-visible { outline: 3px solid #f3d86b; outline-offset: 2px; }
.lib-book:hover { filter: brightness(1.15); }
.lib-cover { position: fixed; inset: 0; z-index: 60; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,.55); padding: 12px; box-sizing: border-box; }
.lib-cover[hidden] { display: none; }
.lib-card { position: relative; width: min(420px, 100%); max-height: calc(100% - 8px); overflow: auto; box-sizing: border-box; padding: 18px 16px 16px; border-radius: 10px;
  background: #f4efe0; color: #2b2219; border: 4px solid #7a5232; box-shadow: 0 8px 30px rgba(0,0,0,.5); display: flex; flex-direction: column; gap: 8px; }
.lib-card .lib-x { position: absolute; right: 6px; top: 6px; width: 44px; height: 44px; border: 0; background: none; font-size: 24px; color: #5a4a3a; cursor: pointer; }
.lib-card .lib-who { display: flex; align-items: center; gap: 10px; padding-right: 40px; }
.lib-card .lib-who b { font-size: 18px; font-weight: normal; }
.lib-card .lib-ctitle { margin: 0; font-size: 19px; line-height: 1.45; }
.lib-card .lib-lead { margin: 0; font-size: 15px; line-height: 1.7; color: #4a3a2a; }
.lib-card .lib-read { align-self: flex-start; min-height: 44px; padding: 6px 18px; font: inherit; font-size: 16px; border-radius: 22px; border: 2px solid #2b2219; background: #2b2219; color: #f4efe0; cursor: pointer; }
.lib-card .lib-done { font-size: 14px; color: #8a6a20; }
.lib-newshelf { margin: 0 0 14px; }
.lib-newshelf h2 { margin: 0 0 6px 4px; font-size: 17px; font-weight: normal; color: #ffd95a; }
.lib-newshelf h2 small { color: var(--chalk-dim); font-size: 14px; margin-left: 6px; }
.lib-book .lib-new { display: none; position: absolute; left: 3px; top: 3px; min-width: 20px; height: 20px; padding: 0 3px; box-sizing: border-box; border-radius: 4px; background: #d8402e; color: #fff;
  font-size: 14px; font-weight: 700; line-height: 20px; text-align: center; pointer-events: none; }
.lib-book.isnew .lib-new { display: block; }
.lib-resume { margin: 0 0 14px; scroll-margin-top: var(--lib-idx, 110px); }
.lib-resume h2 { margin: 0 0 6px 4px; font-size: 17px; font-weight: normal; color: #f4f1e6; }
.lib-resume h2 small { color: var(--chalk-dim); font-size: 14px; margin-left: 6px; }
.lib-prog { display: flex; align-items: center; gap: 5px; width: 100%; margin-top: auto; padding-top: 2px; font-size: 12px; line-height: 1; color: #f3d86b; }
.lib-pbar { flex: 1 1 auto; min-width: 0; height: 3px; border-radius: 2px; background: rgba(244,241,230,.28); overflow: hidden; }
.lib-pbar i { display: block; height: 100%; background: #f3d86b; }
.lib-acts { display: flex; flex-wrap: wrap; gap: 8px 12px; align-items: flex-start; }
.lib-listen { display: flex; flex-direction: column; gap: 2px; }
.lib-card .lib-listen-go { min-height: 44px; padding: 6px 18px; font: inherit; font-size: 16px; border-radius: 22px; border: 2px solid #2b2219; background: #f4efe0; color: #2b2219; cursor: pointer; }
.lib-song { font-size: 14px; color: #5a4a3a; }
.lib-empty { text-align: center; color: var(--chalk-dim); }
`;
  function addStyle() {
    if (doc.getElementById("library-css")) return;
    const s = doc.createElement("style");
    s.id = "library-css";
    s.textContent = CSS;
    doc.head.append(s);
  }

  // ---------------------------------------------------------------- 部屋の絵（点の絵。正面に本棚、手前に机。人は置かない）
  // 置き方は2つ: 横長 480×150、縦長 270×120。1点 = canvas の1目。明かりは右上の窓から
  function paintRoom(cv) {
    const wide = wideNow(), W = wide ? 480 : 270, H = wide ? 150 : 120;
    cv.width = W; cv.height = H;
    const g = cv.getContext("2d");
    g.imageSmoothingEnabled = false;
    const P = window.Pixel;
    const { R, O, Ln } = P.pen(g);
    const F = H - 34; // 床の線
    // 壁と腰板
    R(0, 0, W, F, "#c9b48a"); for (let x = 0; x < W; x += 6) R(x, 0, 1, F, "rgba(120,90,50,.08)");
    R(0, F - 22, W, 22, "#7a5232"); R(0, F - 22, W, 2, "#9a6a42"); for (let x = 4; x < W; x += 24) R(x, F - 18, 18, 14, "#6a4428");
    // 窓（右上）と、差しこむ光
    const wx = W - (wide ? 78 : 52), ww = wide ? 58 : 40;
    R(wx - 3, 8, ww + 6, 44, "#5a3a22"); R(wx, 11, ww, 38, "#9fd3f0"); R(wx, 11, ww, 14, "#c8e8f8");
    R(wx + ww / 2 - 1, 11, 2, 38, "#5a3a22"); R(wx, 29, ww, 2, "#5a3a22");
    g.globalAlpha = 0.12; g.fillStyle = "#fff4c8"; g.beginPath(); g.moveTo(wx, 49); g.lineTo(wx + ww, 49); g.lineTo(wx - 40, H); g.lineTo(wx - 110, H); g.closePath(); g.fill(); g.globalAlpha = 1;
    // 正面の大きな本棚（5段）。本の背の色と高さは決まった並び
    const sx = 8, sw = wx - 22, top = 6, rows = wide ? 4 : 3, rh = Math.floor((F - 26 - top) / rows);
    R(sx - 3, top - 3, sw + 6, rows * rh + 6, "#4a2e18"); R(sx, top, sw, rows * rh, "#2e1c0e");
    const cols = ["#8a2e2a", "#2e4a7a", "#3a6a3a", "#9a6a2a", "#5a3a7a", "#2a6a6a", "#7a3a4a", "#6a6a2e", "#d8cfb8", "#3a3a4a"];
    let k = 0;
    for (let r = 0; r < rows; r++) {
      const by = top + r * rh;
      R(sx, by + rh - 3, sw, 3, "#6a4428"); R(sx, by + rh - 3, sw, 1, "#8a5a32");
      for (let x = sx + 2; x < sx + sw - 4;) {
        const v = P.hash(k++), bw = 3 + Math.floor(v * 4), bh = rh - 6 - Math.floor(P.hash(k++) * 7);
        if (P.hash(k++) < 0.06) { x += 5; continue; } // ところどころに隙間
        const c = cols[Math.floor(P.hash(k++) * cols.length)];
        if (P.hash(k++) < 0.08 && x + bh < sx + sw - 4) { R(x, by + rh - 3 - bw, bh, bw, c); R(x, by + rh - 3 - bw, bh, 1, "rgba(255,255,255,.18)"); x += bh + 1; continue; } // 寝かせた本
        R(x, by + rh - 3 - bh, bw, bh, c); R(x, by + rh - 3 - bh, 1, bh, "rgba(255,255,255,.18)");
        if (bw > 4) R(x + 1, by + rh - 3 - bh + 3, bw - 2, 1, "#e2b84a");
        x += bw + (P.hash(k++) < 0.3 ? 1 : 0);
      }
    }
    // はしご
    const lx = sx + Math.floor(sw * 0.72);
    Ln(lx, top + 2, lx - 8, F - 1, "#8a5a32", 2); Ln(lx + 10, top + 2, lx + 2, F - 1, "#8a5a32", 2);
    for (let y = top + 10; y < F - 4; y += 10) { const t = (y - top) / (F - top); Ln(lx - t * 8, y, lx + 10 - t * 8, y, "#6a4428"); }
    // 床
    R(0, F, W, H - F, "#6a4428"); for (let y = F + 4; y < H; y += 6) R(0, y, W, 1, "#5a3820"); for (let x = 0; x < W; x += 36) R(x + ((x / 36) % 2) * 18, F, 1, H - F, "#5a3820");
    // 手前の机: 天板、脚、開いた本、スタンドの明かり、積んだ本
    const dx = Math.floor(W * 0.28), dw = Math.floor(W * 0.44), dy = H - 24;
    g.globalAlpha = 0.3; R(dx + 6, H - 4, dw, 4, "#000"); g.globalAlpha = 1;
    R(dx, dy, dw, 6, "#8a5a32"); R(dx, dy, dw, 1, "#b07a48"); R(dx + 4, dy + 6, 4, H - dy - 6, "#5a3820"); R(dx + dw - 8, dy + 6, 4, H - dy - 6, "#5a3820");
    const bx = dx + Math.floor(dw * 0.36);
    R(bx, dy - 5, 28, 5, "#f4efe0"); R(bx + 13, dy - 6, 2, 6, "#cfc6ae"); for (let i = 0; i < 3; i++) { R(bx + 2, dy - 4 + i, 10, 1, "#9a968c"); R(bx + 16, dy - 4 + i, 10, 1, "#9a968c"); }
    R(bx - 1, dy - 1, 30, 1, "#7a2e2a");
    const lpx = dx + dw - 22;
    R(lpx, dy - 2, 10, 2, "#3a3a3a"); R(lpx + 4, dy - 16, 2, 14, "#3a3a3a"); R(lpx - 2, dy - 22, 14, 7, "#2e5a3a"); R(lpx - 2, dy - 16, 14, 1, "#1e3a26");
    g.globalAlpha = 0.25; O(lpx + 5, dy - 4, 16, 5, "#fff0b0"); g.globalAlpha = 1;
    const sk = dx + 8;
    for (let i = 0; i < 3; i++) { R(sk + i, dy - 4 - i * 4, 22 - i * 2, 4, cols[(i * 3) % cols.length]); R(sk + i, dy - 4 - i * 4, 22 - i * 2, 1, "rgba(255,255,255,.2)"); }
    // いす（机の手前、背もたれだけ見える）
    const cx = dx + Math.floor(dw * 0.42);
    R(cx, dy + 4, 22, 3, "#5a3820"); R(cx + 2, dy - 10, 2, 14, "#5a3820"); R(cx + 18, dy - 10, 2, 14, "#5a3820"); R(cx + 2, dy - 10, 18, 2, "#6a4428");
    cv.dataset.lay = wide ? "wide" : "tall";
  }

  // ---------------------------------------------------------------- 本を並べる
  function build() {
    let root = doc.getElementById("library");
    if (!root) { root = h("section", { id: "library", class: "view", "aria-label": "図書室" }); (doc.getElementById("app") || doc.body).append(root); }
    root.replaceChildren();
    const back = h("button", { class: "chip lib-back", type: "button", onclick: () => (cameFrom && cameFrom.ed !== ed ? history.back() : ctx.back()) }, "← 戻る"); // もう片方の棟から来たときは、元の図書室へ
    const pick = h("button", { class: "chip lib-pick", type: "button", onclick: () => pickOne() }, "おまかせで1冊");
    const head = h("header", { class: "lib-head" }, back, h("h1", { class: "lib-title" }, "図書室"), pick);
    const cv = h("canvas", { class: "lib-room", "aria-hidden": "true" });
    const count = h("p", { class: "lib-count", "aria-live": "polite" });
    // 索引: 探す欄・並べ方・押すとその所へ飛ぶ見出し
    const q = h("input", { class: "lib-q", type: "search", placeholder: "名前で探す", "aria-label": "名前で探す", enterkeyhint: "search", autocomplete: "off" });
    q.addEventListener("input", () => { query = q.value; draw(); });
    q.addEventListener("keydown", (e) => { if (e.key === "Enter") q.blur(); });
    const byRoom = h("button", { type: "button", "aria-pressed": String(sortBy === "room"), "aria-disabled": String(sortBy === "room"), onclick: () => setSort("room") }, "教室");
    const byName = h("button", { type: "button", "aria-pressed": String(sortBy === "name"), "aria-disabled": String(sortBy === "name"), onclick: () => setSort("name") }, "名前");
    const sort = h("div", { class: "lib-sort", role: "group", "aria-label": "並べ方" }, byRoom, byName);
    const jumps = h("nav", { class: "lib-jumps", "aria-label": "見出しへ飛ぶ" });
    const index = h("div", { class: "lib-index" }, h("div", { class: "lib-find" }, q, sort), jumps);
    const list = h("div", { class: "lib-shelves" });
    const cover = h("div", { class: "lib-cover", hidden: "", role: "dialog", "aria-modal": "true", "aria-label": "本の表紙", onclick: (e) => { if (e.target === cover) closeCover(); } });
    cover.addEventListener("keydown", (e) => { if (e.key === "Escape") closeCover(); });
    root.append(head, cv, index, count, list, cover);
    ui = { root, cv, count, list, cover, pick, q, byRoom, byName, jumps, index };
  }
  // index.json の1人 → 棚（教室）と、世界／日本のどちらの本か
  function arrange(S) {
    const out = [];
    for (const [k, x] of Object.entries(S || {})) {
      if (!x || !x.title) continue;
      const n = ctx.person(k, x);
      const jp = !!(n && ctx.isJp(n));
      const room = n && n.rooms && n.rooms[0] ? n.rooms[0] : "";
      const name = n ? ctx.name(n, jp) : x.name || k;
      const yomi = jp && n ? YOMI[n.id] || YOMI[k] || "" : "";
      // 探すときに比べる名前（英語・日本語・読み）
      const keys = [name, n && n.name, n && n.ja, x.name, yomi].filter(Boolean).map(norm);
      out.push({ k, x, n, jp, room, name, yomi, keys });
    }
    return out;
  }
  const norm = (s) => (window.Requests && window.Requests.norm ? window.Requests.norm(s) : String(s || "").normalize("NFKC").toLowerCase().replace(/\s+/g, ""));
  // 名前の並び: 世界は ABC（先頭の The は除く）、日本はあいうえお（読みの表。ないときは最後の「ほか」）
  const ROWS = [["あ", "あいうえおぁぃぅぇぉゔ"], ["か", "かきくけこがぎぐげご"], ["さ", "さしすせそざじずぜぞ"], ["た", "たちつてとだぢづでどっ"], ["な", "なにぬねの"], ["は", "はひふへほばびぶべぼぱぴぷぺぽ"],
    ["ま", "まみむめも"], ["や", "やゆよゃゅょ"], ["ら", "らりるれろ"], ["わ", "わをん"]];
  const sortName = (b) => (b.jp ? b.yomi || `ん${b.name}` : String(b.n ? b.n.name : b.name).replace(/^the\s+/i, ""));
  function initial(b) {
    if (b.jp) { const c = (b.yomi || "")[0]; const r = c && ROWS.find(([, s]) => s.includes(c)); return r ? r[0] : "ほか"; }
    const c = sortName(b).normalize("NFKD").replace(/[^A-Za-z0-9]/g, "")[0] || "";
    return /[A-Za-z]/.test(c) ? c.toUpperCase() : "#";
  }
  let others = []; // もう片方の棟の本（探したときに「○○の棟の図書室にあります」と出す。指示書 102）
  function render(all) {
    const jp = ed === "jp";
    books = all.filter((b) => (jp ? b.jp : !b.jp));
    others = all.filter((b) => (jp ? !b.jp : b.jp));
    draw();
  }
  // 並べ方と探す言葉に合わせて、段（見出しと本）を作り直す
  function draw() {
    if (!ui) return;
    const t = norm(query.trim());
    const hit = (b) => !t || b.keys.some((k) => k.includes(t));
    const mine = books.filter(hit);
    const by = new Map();
    if (sortBy === "name") {
      for (const b of mine) { const i = initial(b); if (!by.has(i)) by.set(i, []); by.get(i).push(b); }
      const order = ed === "jp" ? [...ROWS.map((r) => r[0]), "ほか"] : [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ", "#"];
      shelves = order.filter((i) => by.has(i)).map((i) => ({ id: `n:${i}`, name: i, jump: i, list: by.get(i) }));
      for (const s of shelves) s.list.sort((a, b) => sortName(a).localeCompare(sortName(b), ed === "jp" ? "ja" : "en"));
    } else {
      const rooms = ctx.rooms(), known = new Set(rooms.map((r) => r.id));
      for (const b of mine) { const r = known.has(b.room) ? b.room : "_other"; if (!by.has(r)) by.set(r, []); by.get(r).push(b); }
      shelves = rooms.filter((r) => by.has(r.id)).map((r) => ({ id: r.id, name: r.name, jump: r.name, list: by.get(r.id) }));
      if (by.has("_other")) shelves.push({ id: "_other", name: "ほかの人", jump: "ほかの人", list: by.get("_other") });
      for (const s of shelves) s.list.sort((a, b) => ((a.n && (a.n.since || a.n.year)) || 9999) - ((b.n && (b.n.since || b.n.year)) || 9999) || a.name.localeCompare(b.name, "ja"));
    }
    ui.list.replaceChildren();
    ui.jumps.replaceChildren();
    if (!t) drawResume();
    // 新しく入った本（指示書 096）: いちばん新しく入った日の本から順に、多くて10冊。棚にも同じ本がある（ここは写し）。探しているときは出さない
    fresh = newest(books);
    if (!t && fresh.length) {
      const grid = h("div", { class: "lib-grid", role: "list" });
      for (const b of fresh) grid.append(bookEl(b, true));
      ui.list.append(h("section", { class: "lib-newshelf", "aria-label": "新しく入った本" }, h("h2", {}, "新しく入った本", h("small", {}, `${fresh.length}冊`)), grid));
    }
    ui.pick.hidden = !books.length;
    if (!books.length) { ui.count.textContent = ""; ui.list.append(h("p", { class: "lib-empty" }, "まだ本がありません。")); return; }
    ui.count.textContent = t ? (mine.length ? `「${query.trim()}」で ${mine.length}冊` : `「${query.trim()}」の本は見つかりませんでした`) : `${books.length}冊`;
    shelves.forEach((s, i) => {
      const grid = h("div", { class: "lib-grid", role: "list" });
      for (const b of s.list) grid.append(bookEl(b));
      const sec = h("section", { class: "lib-shelf", "data-room": s.id, "data-i": String(i) }, h("h2", {}, s.name, h("small", {}, `${s.list.length}冊`)), grid);
      ui.list.append(sec);
      ui.jumps.append(h("button", { type: "button", "data-jump": s.id, onclick: () => jumpTo(sec) }, s.jump));
    });
    if (t) elsewhere(t, hit, mine.length);
    marks();
    measure();
  }
  // 読みかけ（指示書 107）: 途中まで読んで閉じた本を、新しい順に3冊まで。押すと、読んでいた段落から開く。
  // 1冊もないときは、段も見出しも出さない。探しているときは出さない。棚にも同じ本がある（ここは写し。data-resume に id）
  function drawResume() {
    const old = ui.list.querySelector(".lib-resume");
    const list = ctx.resume ? ctx.resume() : {};
    const picks = Object.entries(list).sort((a, b) => b[1].at.localeCompare(a[1].at))
      .map(([k, e]) => ({ b: books.find((x) => x.k === k), e })).filter((x) => x.b).slice(0, 3);
    if (!picks.length) { if (old) old.remove(); return; }
    const grid = h("div", { class: "lib-grid", role: "list" });
    for (const { b, e } of picks) {
      const bk = bookEl(b, true, () => { opened = { k: b.k, from: "resume" }; ctx.open(b.k); });
      bk.removeAttribute("data-copy");
      bk.dataset.resume = b.k;
      bk.classList.add("lib-resume-book");
      const pct = Math.min(99, Math.max(1, Math.round(e.r * 100)));
      bk.dataset.pct = String(pct);
      bk.append(h("span", { class: "lib-prog", "aria-hidden": "true" }, h("span", { class: "lib-pbar" }, h("i", { style: `width: ${pct}%` })), h("span", { class: "lib-pct" }, `${pct}%`)));
      grid.append(bk);
    }
    const sec = h("section", { class: "lib-resume", "aria-label": "読みかけの本" }, h("h2", {}, "読みかけ", h("small", {}, `${picks.length}冊`)), grid);
    if (old) old.replaceWith(sec); else ui.list.prepend(sec);
  }
  // 探した名前の本が、もう片方の棟にあるとき・まだ本のない人のとき（指示書 102）
  function elsewhere(t, hit, found) {
    const far = others.filter(hit).slice(0, 12);
    const other = ed === "jp" ? "世界の棟" : "日本の棟";
    if (far.length) {
      const grid = h("div", { class: "lib-grid", role: "list" });
      for (const b of far) {
        const bk = bookEl(b);
        bk.removeAttribute("data-k");
        bk.dataset.far = b.k;
        bk.onclick = () => goOther(b);
        grid.append(bk);
      }
      ui.list.append(h("section", { class: "lib-shelf lib-far", "data-room": "_far" }, h("h2", {}, `${other}の図書室にあります`, h("small", {}, `${far.length}冊`)), grid));
      return;
    }
    if (found) return;
    // 本はまだないが、黒板にいる人
    const n = ctx.findPerson ? ctx.findPerson(query.trim()) : null;
    if (!n) return;
    ui.list.append(h("section", { class: "lib-nobook" }, h("p", {}, `${ctx.name(n, ctx.isJp(n))}の本は、まだありません。`),
      h("button", { class: "chip lib-board", type: "button", onclick: () => ctx.board(n) }, "黒板でこの人を開く")));
  }
  // もう片方の棟の図書室へ移って、その本の表紙を開く。端末の「戻る」と「← 戻る」で元の図書室の、探した所へ戻る
  let pendingCover = null, cameFrom = null;
  function goOther(b) {
    pendingCover = b.k;
    cameFrom = { ed, query };
    location.hash = b.jp ? "#/jp/library/" : "#/library/";
  }
  // 入った日が新しい順に、多くて10冊（同じ日の中は名前の順）
  const NEW_MAX = 10;
  function newest(list) {
    return list.filter((b) => b.x.added).sort((a, b) => b.x.added.localeCompare(a.x.added) || a.name.localeCompare(b.name, "ja")).slice(0, NEW_MAX);
  }
  function bookEl(b, copy, open) {
    const c = SPINE[Math.floor(hash(b.k) * SPINE.length)];
    let face = null;
    if (b.n) { const f = ctx.face(b.n, 72); if (f && !f.textContent) face = h("span", { class: "lib-face" }, f); }
    if (!face) face = h("span", { class: "lib-face letter", "aria-hidden": "true" }, [...b.name][0] || "?");
    // 新しく入った本の段の写しは data-copy に id を持つ（棚の本と同じ data-k を2つ作らない）
    const bk = h("button", { class: copy ? "lib-book lib-copy" : "lib-book", type: "button", role: "listitem", [copy ? "data-copy" : "data-k"]: b.k, title: b.name, onclick: () => (open ? open() : openCover(b, bk)) },
      face, h("span", { class: "lib-bname" }, b.name), h("span", { class: "lib-btitle" }, b.x.title || ""), SONGS[b.k] ? h("span", { class: "lib-note", "aria-hidden": "true" }, "♪") : null,
      h("span", { class: "lib-new", "aria-hidden": "true" }, "新"));
    bk.style.background = `linear-gradient(135deg, ${c}, ${c} 70%, rgba(0,0,0,.35))`;
    return bk;
  }
  function setSort(m) {
    if (sortBy === m) return;
    sortBy = m;
    ui.byRoom.setAttribute("aria-pressed", m === "room" ? "true" : "false");
    ui.byName.setAttribute("aria-pressed", m === "name" ? "true" : "false");
    // 今の並べ方は、押しても変わらないことを示す（指示書 095）
    ui.byRoom.setAttribute("aria-disabled", m === "room" ? "true" : "false");
    ui.byName.setAttribute("aria-disabled", m === "name" ? "true" : "false");
    draw();
    window.scrollTo(0, Math.max(0, ui.index.offsetTop - 4));
  }
  // 見出しへ飛ぶ（上の索引に隠れないところで止める）
  function jumpTo(sec) {
    measure();
    sec.scrollIntoView({ block: "start", behavior: reduce() ? "auto" : "smooth" });
  }
  const reduce = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  function measure() { if (ui) ui.root.style.setProperty("--lib-idx", `${Math.ceil(ui.index.getBoundingClientRect().height) + 6}px`); }
  // 深く読んだ本に金の印（生徒手帳の記録を使う）
  function marks() {
    if (!ui) return;
    const isNew = new Set(fresh.map((b) => b.k));
    for (const bk of ui.list.querySelectorAll(".lib-book")) {
      const k = bk.dataset.k || bk.dataset.copy || bk.dataset.resume;
      const b = books.find((x) => x.k === k);
      const on = !!(b && ctx.isRead(b.k, b.n));
      const nu = isNew.has(k) && !on; // まだ読んでいない新しい本に「新」の札。深く読んだら消える
      bk.classList.toggle("read", on);
      bk.classList.toggle("isnew", nu);
      const pct = bk.dataset.pct ? `（読みかけ ${bk.dataset.pct}%）` : "";
      bk.setAttribute("aria-label", `${bk.title}${pct}${on ? "（読んだ）" : ""}${nu ? "（新しく入った本）" : ""}${SONGS[k] ? "（曲あり）" : ""}`);
    }
  }

  // ---------------------------------------------------------------- 表紙
  function openCover(b, from) {
    opened = { k: b.k, from };
    const read = ctx.isRead(b.k, b.n);
    const who = h("div", { class: "lib-who" });
    if (b.n) { const f = ctx.face(b.n, 56); if (f) who.append(f); }
    who.append(h("b", {}, b.name));
    const go = h("button", { class: "lib-read", type: "button", onclick: () => { closeCover(true); ctx.open(b.k); } }, `読む（およそ${Math.max(1, Math.round((b.x.chars || 0) / 500))}分）`);
    // 曲のある本だけ「聴きながら読む」（指示書 099）。押すと深い解説の題の下にプレーヤーが出て、曲が始まる
    const sd = SONGS[b.k];
    const listen = sd ? h("div", { class: "lib-listen" }, h("button", { class: "lib-listen-go", type: "button", onclick: () => { closeCover(true); ctx.open(b.k, { listen: true }); } }, "♪ 聴きながら読む"),
      h("small", { class: "lib-song" }, `曲: 「${sd.song}」`)) : null;
    const card = h("div", { class: "lib-card" },
      h("button", { class: "lib-x", type: "button", "aria-label": "閉じる", onclick: () => closeCover() }, "×"),
      who, h("p", { class: "lib-ctitle" }, b.x.title || ""), b.x.lead ? h("p", { class: "lib-lead" }, b.x.lead) : null,
      read ? h("small", { class: "lib-done" }, "読んだ本です") : null, h("div", { class: "lib-acts" }, go, listen));
    ui.cover.replaceChildren(card);
    ui.cover.hidden = false;
    go.focus({ preventScroll: true });
  }
  // 閉じる: 押した本のところへ戻る。reading なら、深い解説から戻ったときに戻す
  function closeCover(reading) {
    ui.cover.hidden = true;
    if (!opened) return;
    if (!reading) backToBook();
  }
  function backToBook() {
    if (!opened || !ui) return;
    if (opened.from === "resume" && !query) { // 読みかけから開いた本: 読みかけの段へ（最後まで読んで外れたら、その段のあった所）
      const bk = ui.list.querySelector(`.lib-book[data-resume="${CSS_ESC(opened.k)}"]`) || ui.list.querySelector(".lib-resume .lib-book");
      if (bk) { bk.focus({ preventScroll: true }); }
      window.scrollTo(0, Math.max(0, ui.list.getBoundingClientRect().top + window.scrollY - ui.index.getBoundingClientRect().height - 8));
      return;
    }
    let bk = ui.list.querySelector(`.lib-book[data-k="${CSS_ESC(opened.k)}"]`);
    if (!bk && query) { query = ""; ui.q.value = ""; draw(); bk = ui.list.querySelector(`.lib-book[data-k="${CSS_ESC(opened.k)}"]`); } // 探して絞っていたら、全部に戻して探す
    if (bk) {
      bk.focus({ preventScroll: true });
      const r = bk.getBoundingClientRect(), top = ui.index.getBoundingClientRect().bottom;
      if (r.top < top || r.bottom > innerHeight) window.scrollBy(0, r.top - top - (innerHeight - top - r.height) / 2);
    }
  }
  const CSS_ESC = (s) => (window.CSS && window.CSS.escape ? window.CSS.escape(s) : String(s).replace(/["\\]/g, "\\$&"));
  // おまかせで1冊: まだ読んでいない本から（全部読んだら、全部の本から）
  function pickOne() {
    if (!books.length) return;
    const left = books.filter((b) => !ctx.isRead(b.k, b.n));
    const list = left.length ? left : books;
    const b = list[Math.floor(Math.random() * list.length)];
    if (query) { query = ""; ui.q.value = ""; draw(); }
    const bk = ui.list.querySelector(`.lib-book[data-k="${CSS_ESC(b.k)}"]`);
    openCover(b, bk);
  }

  // ---------------------------------------------------------------- 開く・閉じる
  let data = null;
  async function show() {
    addStyle();
    for (const id of ["classroom", "hallway", "news", "lesson", "career", "music", "about", "office"]) { const x = doc.getElementById(id); if (x) x.hidden = true; }
    if (window.School && window.School.hide) window.School.hide();
    const e = ctx.edition() === "jp" ? "jp" : "world";
    const root = doc.getElementById("library");
    const again = !!(ui && root && ui.root === root && !root.hidden && ed === e && data);
    doc.title = `${e === "jp" ? "日本の棟の" : ""}図書室 — 音楽の学校`;
    if (again) { if (!query) drawResume(); marks(); backToBook(); return; } // 深い解説から戻った: 同じ棚の同じ所
    const sameEd = ed === e;
    ed = e;
    if (!ui || !root || ui.root !== root) build();
    ui.root.hidden = false;
    paintRoom(ui.cv);
    if (!data) {
      ui.count.textContent = "本を並べています…";
      const json = (u, k) => fetch(u).then((r) => (r.ok ? r.json() : {})).then((j) => (j && j[k]) || {}, () => ({}));
      [data, SONGS, YOMI] = await Promise.all([ctx.stories(), json("data/story_songs.json", "songs"), json("data/yomi.json", "yomi")]);
    }
    const back = cameFrom && cameFrom.ed === e && !pendingCover ? cameFrom : null; // もう片方の棟から戻ってきた
    if (!sameEd) { query = back ? back.query : ""; ui.q.value = query; }
    if (back) { cameFrom = null; opened = null; } // 隣の棟で開いた本は、この図書室にはない（探した字を消さない）
    render(arrange(data));
    seen();
    window.scrollTo(0, 0);
    if (pendingCover) {
      const k = pendingCover, b = books.find((x) => x.k === k);
      pendingCover = null;
      if (b) { draw(); openCover(b, ui.list.querySelector(`.lib-book[data-k="${CSS_ESC(k)}"]`)); return; }
    }
    if (opened) backToBook();
  }
  // 来た日の印（指示書 096）: この学校の本のいちばん新しい入った日を残す。廊下は、これより新しい本が入ると返却台に本を積む
  function seen() {
    const d = books.reduce((m, b) => (b.x.added && b.x.added > m ? b.x.added : m), "");
    if (!d) return;
    try { localStorage.setItem(`library.seen.${ed}`, d); } catch (_) { /* 残せなくても読める */ }
  }
  function hide() { const r = doc.getElementById("library"); if (r) r.hidden = true; if (ui) ui.cover.hidden = true; cameFrom = null; pendingCover = null; }
  let lastWide = null;
  window.addEventListener("resize", () => {
    const r = doc.getElementById("library");
    if (!ui || !r || r.hidden) return;
    const w = wideNow();
    if (w === lastWide) return;
    lastWide = w;
    paintRoom(ui.cv);
    measure();
  });

  window.Library = {
    init(c) { ctx = c; },
    show, hide,
    shown: () => { const r = doc.getElementById("library"); return !!(r && !r.hidden); },
    // 確認用（tests/ だけが使う）
    _state: () => ({ ed, shelves: shelves.map((s) => ({ id: s.id, name: s.name, keys: s.list.map((b) => b.k) })), by: sortBy, query, songs: Object.keys(SONGS).length, opened: opened && opened.k, cover: !!(ui && !ui.cover.hidden), resume: ui ? [...ui.list.querySelectorAll(".lib-resume .lib-book")].map((b) => b.dataset.resume) : [] }),
    _reset: () => { data = null; },
  };
})();
