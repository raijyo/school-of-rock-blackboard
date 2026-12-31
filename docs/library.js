/* 図書室（指示書 092）: 深い解説を本にして、教室（ジャンル）ごとの棚に並べる部屋。することは「読む本を選ぶ」だけ。
 *
 * - 本棚は教室ごとに1段。背表紙に名前を縦に書く。深く読んだ本（生徒手帳の記録 school.read）には金の帯
 * - 本を押すと表紙（顔写真・名前・題・書き出し）。「読む」で深い解説（#/deep/<id>）へ。閉じると、同じ棚の同じ所へ戻る
 * - スマホは1段ずつ見せ、横になぞって本を送る。PC は全部の段を縦に並べる
 * - 「おまかせで1冊」: まだ読んでいない本から1冊
 * 並べる本は data/stories/index.json から作る（解説が増えると、本も増える）。索引は図書室に入ってから読む。
 * 世界の学校には世界の人、日本の学校には日本の人を並べる。どちらの学校にもいない人は、世界の学校の「ほかの人」の段へ。
 * このファイルは、図書室に入るときに app.js が読む（廊下を開くときには読まない）。見た目もここで足す（style.css を重くしない）。
 */
(function () {
  "use strict";
  const doc = document;
  let ctx = null, ui = null, books = [], shelves = [], cur = 0, ed = "", opened = null;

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
.lib-nav { display: flex; align-items: center; gap: 8px; justify-content: center; }
.lib-nav[hidden] { display: none; }
.lib-nav button { flex: none; }
.lib-nav b { min-width: 9em; text-align: center; font-weight: normal; font-size: 16px; }
.lib-shelves { display: flex; flex-direction: column; gap: 14px; width: min(100%, 1100px); margin: 0 auto; }
.lib-shelf { position: relative; }
.lib-shelf[hidden] { display: none; }
.lib-shelf h2 { margin: 0 0 4px 4px; font-size: 17px; font-weight: normal; }
.lib-shelf h2 small { color: var(--chalk-dim); font-size: 14px; margin-left: 6px; }
.lib-row { display: flex; align-items: flex-end; gap: 3px; overflow-x: auto; overflow-y: hidden; padding: 10px 8px 14px; touch-action: pan-x pan-y;
  overscroll-behavior-x: contain; scroll-snap-type: x proximity; -webkit-overflow-scrolling: touch;
  background: linear-gradient(180deg, #3a2616 0, #2e1e10 100%); border: 3px solid #5a3a22; border-bottom-width: 12px; border-radius: 4px; box-shadow: inset 0 6px 10px rgba(0,0,0,.45); }
.lib-book { flex: none; position: relative; width: 46px; min-width: 44px; box-sizing: border-box; padding: 10px 0 26px; border: 0; border-radius: 3px 3px 1px 1px; cursor: pointer;
  color: #f4f1e6; font: inherit; font-size: 15px; line-height: 1.1; writing-mode: vertical-rl; text-orientation: mixed; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  scroll-snap-align: start; box-shadow: inset 3px 0 0 rgba(255,255,255,.14), inset -3px 0 0 rgba(0,0,0,.28), 0 2px 0 rgba(0,0,0,.4); }
.lib-book::before { content: ""; position: absolute; left: 4px; right: 4px; top: 4px; height: 2px; background: rgba(243,216,107,.55); }
.lib-book.read::after { content: ""; position: absolute; left: 0; right: 0; bottom: 10px; height: 10px; background: #e2b84a; box-shadow: 0 1px 0 #a8842a; }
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
    const back = h("button", { class: "chip lib-back", type: "button", onclick: () => ctx.back() }, "← 戻る");
    const pick = h("button", { class: "chip lib-pick", type: "button", onclick: () => pickOne() }, "おまかせで1冊");
    const head = h("header", { class: "lib-head" }, back, h("h1", { class: "lib-title" }, "図書室"), pick);
    const cv = h("canvas", { class: "lib-room", "aria-hidden": "true" });
    const count = h("p", { class: "lib-count" });
    const prev = h("button", { class: "chip lib-prev", type: "button", "aria-label": "前の段", onclick: () => setShelf(cur - 1) }, "‹ 前の段");
    const name = h("b", { class: "lib-now", "aria-live": "polite" });
    const next = h("button", { class: "chip lib-next", type: "button", "aria-label": "次の段", onclick: () => setShelf(cur + 1) }, "次の段 ›");
    const nav = h("div", { class: "lib-nav" }, prev, name, next);
    const list = h("div", { class: "lib-shelves" });
    const cover = h("div", { class: "lib-cover", hidden: "", role: "dialog", "aria-modal": "true", "aria-label": "本の表紙", onclick: (e) => { if (e.target === cover) closeCover(); } });
    cover.addEventListener("keydown", (e) => { if (e.key === "Escape") closeCover(); });
    root.append(head, cv, count, nav, list, cover);
    ui = { root, cv, count, nav, name, prev, next, list, cover, pick };
  }
  // index.json の1人 → 棚（教室）と、世界／日本のどちらの本か
  function arrange(S) {
    const out = [];
    for (const [k, x] of Object.entries(S || {})) {
      if (!x || !x.title) continue;
      const n = ctx.person(k, x);
      const jp = !!(n && ctx.isJp(n));
      const room = n && n.rooms && n.rooms[0] ? n.rooms[0] : "";
      out.push({ k, x, n, jp, room, name: n ? ctx.name(n, jp) : x.name || k });
    }
    return out;
  }
  function render(all) {
    const jp = ed === "jp";
    const rooms = ctx.rooms();
    const known = new Set(rooms.map((r) => r.id));
    const mine = all.filter((b) => (jp ? b.jp : !b.jp));
    books = mine;
    const by = new Map();
    for (const b of mine) { const r = known.has(b.room) ? b.room : "_other"; if (!by.has(r)) by.set(r, []); by.get(r).push(b); }
    shelves = rooms.filter((r) => by.has(r.id)).map((r) => ({ id: r.id, name: r.name, list: by.get(r.id) }));
    if (by.has("_other")) shelves.push({ id: "_other", name: "ほかの人", list: by.get("_other") });
    for (const s of shelves) s.list.sort((a, b) => ((a.n && (a.n.since || a.n.year)) || 9999) - ((b.n && (b.n.since || b.n.year)) || 9999) || a.name.localeCompare(b.name, "ja"));
    ui.list.replaceChildren();
    ui.count.textContent = mine.length ? `${shelves.length}段に${mine.length}冊` : "";
    if (!mine.length) { ui.list.append(h("p", { class: "lib-empty" }, "まだ本がありません。")); ui.nav.hidden = true; ui.pick.hidden = true; return; }
    ui.pick.hidden = false;
    shelves.forEach((s, i) => {
      const row = h("div", { class: "lib-row", role: "list" });
      for (const b of s.list) {
        const c = SPINE[Math.floor(hash(b.k) * SPINE.length)];
        // 高さは名前の長さに合わせる（名前が切れないように）。少しだけばらつかせる
        const hgt = Math.min(230, Math.max(140, 44 + [...b.name].length * 12)) + Math.floor(hash(`${b.k}h`) * 14);
        const bk = h("button", { class: "lib-book", type: "button", role: "listitem", "data-k": b.k, title: b.name, onclick: () => openCover(b, bk) }, b.name);
        bk.style.background = `linear-gradient(90deg, ${c}, ${c} 70%, rgba(0,0,0,.25))`;
        bk.style.height = `${hgt}px`;
        row.append(bk);
      }
      const sec = h("section", { class: "lib-shelf", "data-room": s.id, "data-i": String(i) }, h("h2", {}, s.name, h("small", {}, `${s.list.length}冊`)), row);
      ui.list.append(sec);
    });
    marks();
    setShelf(Math.min(cur, shelves.length - 1));
  }
  // 深く読んだ本に帯（生徒手帳の記録を使う）
  function marks() {
    if (!ui) return;
    for (const bk of ui.list.querySelectorAll(".lib-book")) {
      const b = books.find((x) => x.k === bk.dataset.k);
      const on = !!(b && ctx.isRead(b.k, b.n));
      bk.classList.toggle("read", on);
      bk.setAttribute("aria-label", `${bk.title}${on ? "（読んだ）" : ""}`);
    }
  }
  // スマホは1段ずつ。PC は全部の段
  function setShelf(i) {
    if (!shelves.length) return;
    cur = Math.max(0, Math.min(shelves.length - 1, i));
    const one = !wideNow();
    ui.nav.hidden = !one;
    for (const sec of ui.list.querySelectorAll(".lib-shelf")) sec.hidden = one && +sec.dataset.i !== cur;
    ui.name.textContent = `${shelves[cur].name}（${cur + 1}/${shelves.length}）`;
    ui.prev.disabled = cur === 0;
    ui.next.disabled = cur === shelves.length - 1;
  }

  // ---------------------------------------------------------------- 表紙
  function openCover(b, from) {
    opened = { k: b.k, from, room: shelves.findIndex((s) => s.list.includes(b)) };
    const read = ctx.isRead(b.k, b.n);
    const who = h("div", { class: "lib-who" });
    if (b.n) { const f = ctx.face(b.n, 56); if (f) who.append(f); }
    who.append(h("b", {}, b.name));
    const go = h("button", { class: "lib-read", type: "button", onclick: () => { closeCover(true); ctx.open(b.k); } }, `読む（およそ${Math.max(1, Math.round((b.x.chars || 0) / 500))}分）`);
    const card = h("div", { class: "lib-card" },
      h("button", { class: "lib-x", type: "button", "aria-label": "閉じる", onclick: () => closeCover() }, "×"),
      who, h("p", { class: "lib-ctitle" }, b.x.title || ""), b.x.lead ? h("p", { class: "lib-lead" }, b.x.lead) : null,
      read ? h("small", { class: "lib-done" }, "読んだ本です") : null, go);
    ui.cover.replaceChildren(card);
    ui.cover.hidden = false;
    go.focus({ preventScroll: true });
  }
  // 閉じる: 同じ棚の同じ所（押した背表紙）へ戻る。reading なら、深い解説から戻ったときに戻す
  function closeCover(reading) {
    ui.cover.hidden = true;
    if (!opened) return;
    if (!reading) backToBook();
  }
  function backToBook() {
    if (!opened || !ui) return;
    if (opened.room >= 0) setShelf(opened.room);
    const bk = ui.list.querySelector(`.lib-book[data-k="${CSS_ESC(opened.k)}"]`);
    if (bk) {
      bk.focus({ preventScroll: true });
      const row = bk.parentElement, r = row.getBoundingClientRect(), q = bk.getBoundingClientRect();
      if (q.left < r.left || q.right > r.right) row.scrollLeft += q.left - r.left - (r.width - q.width) / 2;
      const top = bk.closest(".lib-shelf").getBoundingClientRect();
      if (top.top < 0 || top.bottom > innerHeight) bk.closest(".lib-shelf").scrollIntoView({ block: "nearest" });
    }
  }
  const CSS_ESC = (s) => (window.CSS && window.CSS.escape ? window.CSS.escape(s) : String(s).replace(/["\\]/g, "\\$&"));
  // おまかせで1冊: まだ読んでいない本から（全部読んだら、全部の本から）
  function pickOne() {
    if (!books.length) return;
    const left = books.filter((b) => !ctx.isRead(b.k, b.n));
    const list = left.length ? left : books;
    const b = list[Math.floor(Math.random() * list.length)];
    const i = shelves.findIndex((s) => s.list.includes(b));
    setShelf(i);
    const bk = ui.list.querySelector(`.lib-book[data-k="${CSS_ESC(b.k)}"]`);
    if (bk) { const row = bk.parentElement, r = row.getBoundingClientRect(), q = bk.getBoundingClientRect(); row.scrollLeft += q.left - r.left - (r.width - q.width) / 2; }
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
    doc.title = `${e === "jp" ? "日本の学校の" : ""}図書室 — 音楽の学校`;
    if (again) { marks(); backToBook(); return; } // 深い解説から戻った: 同じ棚の同じ所
    const sameEd = ed === e;
    ed = e;
    if (!ui || !root || ui.root !== root) build();
    ui.root.hidden = false;
    paintRoom(ui.cv);
    if (!data) { ui.count.textContent = "本を並べています…"; data = await ctx.stories(); }
    if (!sameEd) cur = 0;
    render(arrange(data));
    if (opened) backToBook();
    window.scrollTo(0, 0);
  }
  function hide() { const r = doc.getElementById("library"); if (r) r.hidden = true; if (ui) ui.cover.hidden = true; }
  let lastWide = null;
  window.addEventListener("resize", () => {
    const r = doc.getElementById("library");
    if (!ui || !r || r.hidden) return;
    const w = wideNow();
    if (w === lastWide) return;
    lastWide = w;
    paintRoom(ui.cv);
    setShelf(cur);
  });

  window.Library = {
    init(c) { ctx = c; },
    show, hide,
    shown: () => { const r = doc.getElementById("library"); return !!(r && !r.hidden); },
    // 確認用（tests/ だけが使う）
    _state: () => ({ ed, shelves: shelves.map((s) => ({ id: s.id, name: s.name, keys: s.list.map((b) => b.k) })), cur, opened: opened && opened.k, cover: !!(ui && !ui.cover.hidden) }),
    _reset: () => { data = null; },
  };
})();
