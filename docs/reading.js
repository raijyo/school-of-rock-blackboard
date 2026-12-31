/* 長い文を読みやすくする（指示書 105）。深い解説（#deep）と特別授業（#lesson）の「文字」のボタンと、大きさ・書体を選ぶ所。
 * 選んだものは端末に覚える（localStorage の read.text。ほかの端末へは移さない）。効かせる見た目は style.css の [data-rs]・[data-rf]。
 * ボタンは、深い解説は右上（閉じるボタンの左）、特別授業は右下（長い1枚の途中でも押せる）。
 * 変えたときは、読んでいた段落が画面の同じ所に残るように、送り位置を直す。
 * 特別授業は、読んだ所までの細い線を画面の上に出す（深い解説には前からある）。
 * このファイルは、長い文の画面を開くときに app.js が読む（廊下を開くときには読まない）
 */
(() => {
  "use strict";
  if (window.Reading) return;
  const KEY = "read.text";
  const SIZES = [["s", "小"], ["m", "中"], ["l", "大"]];
  const FONTS = [["hand", "手書き"], ["goth", "ゴシック"]];
  const root = document.documentElement;
  const get = () => { try { const p = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; return { s: ["s", "l"].includes(p.s) ? p.s : "m", f: p.f === "goth" ? "goth" : "hand" }; } catch (_) { return { s: "m", f: "hand" }; } };
  const el = (tag, attrs, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs || {})) { if (k === "onclick") e.onclick = v; else e.setAttribute(k, v); } e.append(...kids.flat().filter((x) => x != null)); return e; };

  const css = `
.read-btn { min-height: 44px; padding: 0 14px; border-radius: 22px; font: 15px var(--font, sans-serif); cursor: pointer; white-space: nowrap; }
.read-btn b { font-weight: 700; margin-right: 4px; }
#deep > .read-btn { position: absolute; z-index: 3; right: calc(max(6px, env(safe-area-inset-right)) + 52px); top: max(6px, env(safe-area-inset-top));
  border: 1px solid #6fa8c9; background: rgba(19,40,59,.92); color: #e3eef7; }
#lesson > .read-btn { position: fixed; z-index: 30; right: max(12px, env(safe-area-inset-right)); bottom: max(12px, env(safe-area-inset-bottom));
  border: 2px solid #f4f1e6; background: #1d3527; color: #f4f1e6; box-shadow: 0 2px 8px rgba(0,0,0,.5); }
#lesson { padding-bottom: 76px !important; }
.read-btn[aria-expanded="true"] { background: #f4f1e6 !important; color: #1d3527 !important; border-color: #f4f1e6 !important; }
.read-panel { position: fixed; z-index: 95; right: max(8px, env(safe-area-inset-right)); width: min(300px, calc(100vw - 16px)); box-sizing: border-box;
  padding: 10px 12px 12px; border-radius: 12px; background: #13283b; color: #e3eef7; border: 1px solid #6fa8c9; box-shadow: 0 6px 20px rgba(0,0,0,.5);
  font: 15px/1.4 system-ui, -apple-system, sans-serif; }
.read-panel[hidden] { display: none; }
.read-panel p { margin: 6px 0 4px; font-size: 13px; color: #8fb3cc; letter-spacing: .08em; }
.read-row { display: flex; gap: 6px; }
.read-row button { flex: 1; min-height: 44px; border-radius: 10px; border: 1px solid #6fa8c9; background: rgba(255,255,255,.06); color: #e3eef7; font-size: 16px; cursor: pointer; }
.read-row button[aria-pressed="true"] { background: #b9e1f2; color: #0a1422; border-color: #b9e1f2; font-weight: 700; }
.read-row .goth { font-family: system-ui, -apple-system, "Hiragino Sans", "Yu Gothic UI", Meiryo, sans-serif; }
.read-row .hand { font-family: var(--font); }
.read-close { display: block; width: 100%; min-height: 44px; margin-top: 10px; border-radius: 10px; border: 1px solid #6fa8c9; background: transparent; color: #e3eef7; font-size: 15px; cursor: pointer; }
.read-prog { position: fixed; left: 0; top: 0; height: 3px; width: 0; z-index: 30; background: linear-gradient(90deg, #f3d86b, #fff3b8); pointer-events: none; }
.read-prog[hidden] { display: none; }
`;
  document.head.append(el("style", { id: "reading-css" }, css));

  let panel = null, opener = null;
  // 今見えている長い文（送る所と、段落の入れ物）
  const where = () => {
    const d = document.getElementById("deep");
    if (d && !d.hidden) return { sc: d.querySelector(".deep-scroll"), box: d.querySelector(".deep-article") };
    const l = document.getElementById("lesson");
    if (l && !l.hidden) return { sc: null, box: document.getElementById("lesson-card") };
    return null;
  };
  // 字を変えても、読んでいた段落が画面の同じ所に残るようにする
  function keep(fn) {
    const w = where();
    const top = w && w.sc ? w.sc.getBoundingClientRect().top : 0;
    const vh = w && w.sc ? w.sc.clientHeight : window.innerHeight;
    // 目印にする段落: 画面の上半分で始まる最初の段落（見出しは除く。その頭を同じ所に）。なければ、上の端にかかっている段落（かかっている割合を同じに）
    let a = null, off = 0, part = 0;
    if (w && w.box) {
      for (const e of w.box.querySelectorAll("p, h2, h3, li, summary")) {
        const r = e.getBoundingClientRect();
        if (!(r.height > 0) || r.bottom <= top + 8) continue;
        if (r.top >= top - 2 && r.top < top + vh / 2 && /^(P|LI)$/.test(e.tagName)) { a = e; off = r.top - top; part = 0; break; }
        if (!a) { a = e; off = 0; part = (top - r.top) / r.height; }
      }
    }
    // ブラウザが自分で送り位置を直す働き（スクロールの錨）と二重にならないよう、変えるあいだは止める
    const S = w && w.sc ? w.sc : document.documentElement;
    S.style.overflowAnchor = "none";
    requestAnimationFrame(() => requestAnimationFrame(() => { S.style.overflowAnchor = ""; }));
    fn();
    if (!a) return;
    const r2 = a.getBoundingClientRect();
    const d = r2.top + part * r2.height - top - off;
    if (Math.abs(d) < 1) return;
    if (w.sc) { w.sc.scrollTop += d; w.sc.dispatchEvent(new Event("scroll")); } else window.scrollBy(0, d);
  }
  function apply(p) {
    keep(() => {
      if (p.s === "m") delete root.dataset.rs; else root.dataset.rs = p.s;
      if (p.f === "goth") root.dataset.rf = "goth"; else delete root.dataset.rf;
    });
    try { localStorage.setItem(KEY, JSON.stringify(p)); } catch (_) { /* 覚えられなくても、今は効く */ }
    draw();
  }
  function draw() {
    if (!panel) return;
    const p = get();
    for (const b of panel.querySelectorAll("button[data-k]")) b.setAttribute("aria-pressed", String(p[b.dataset.k] === b.dataset.v));
  }
  function place() {
    if (!panel || !opener) return;
    const r = opener.getBoundingClientRect(), h = panel.offsetHeight;
    // ボタンの下に入らないとき（特別授業は右下のボタン）は、上に出す
    panel.style.top = `${Math.round(r.bottom + 6 + h > window.innerHeight ? Math.max(6, r.top - 6 - h) : r.bottom + 6)}px`;
  }
  function close() {
    if (!panel || panel.hidden) return;
    panel.hidden = true;
    if (opener) opener.setAttribute("aria-expanded", "false");
  }
  function open(btn) {
    if (!panel) {
      const row = (label, k, list) => [el("p", {}, label), el("div", { class: "read-row", role: "group", "aria-label": label },
        list.map(([v, t]) => el("button", { type: "button", class: v, "data-k": k, "data-v": v, onclick: () => apply({ ...get(), [k]: v }) }, t)))];
      panel = el("div", { class: "read-panel", role: "dialog", "aria-label": "文字の大きさと書体", hidden: "" },
        row("大きさ", "s", SIZES), row("書体", "f", FONTS),
        el("button", { type: "button", class: "read-close", onclick: () => { close(); if (opener) opener.focus(); } }, "閉じる"));
      document.body.append(panel);
      document.addEventListener("pointerdown", (e) => { if (!panel.hidden && !panel.contains(e.target) && !(opener && opener.contains(e.target))) close(); }, true);
      document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden) { e.stopPropagation(); close(); if (opener) opener.focus(); } }, true);
      window.addEventListener("hashchange", close);
      window.addEventListener("resize", place);
    }
    opener = btn;
    draw();
    panel.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    place();
  }
  const button = () => {
    const b = el("button", { type: "button", class: "read-btn", "aria-expanded": "false", "aria-haspopup": "dialog", "aria-label": "文字の大きさと書体を変える" }, el("b", {}, "Aa"), "文字");
    b.onclick = () => { if (panel && !panel.hidden && opener === b) close(); else open(b); };
    return b;
  };

  // 特別授業の、読んだ所までの細い線
  let prog = null;
  function lessonProgress() {
    if (prog) return;
    prog = el("div", { class: "read-prog", "aria-hidden": "true", hidden: "" });
    document.body.append(prog);
    const tick = () => {
      const l = document.getElementById("lesson");
      const on = l && !l.hidden && !document.body.classList.contains("deep-on");
      const max = document.documentElement.scrollHeight - window.innerHeight;
      prog.hidden = !on || max < window.innerHeight; // 短い1枚では出さない
      if (!prog.hidden) prog.style.width = `${Math.min(100, (window.scrollY / max) * 100).toFixed(1)}%`;
    };
    window.addEventListener("scroll", tick, { passive: true });
    window.addEventListener("resize", tick);
    window.addEventListener("hashchange", () => setTimeout(tick, 0));
    new MutationObserver(tick).observe(document.getElementById("lesson-card"), { childList: true });
    tick();
  }

  // 右下に「持ち物」のボタンが出ているときは、その上に置く（重ねると「持ち物」が押せない）
  function dodgeItems(b) {
    const fit = () => {
      b.style.bottom = "";
      const ib = document.getElementById("items-open");
      if (!ib || ib.hidden || !ib.getClientRects().length || b.closest("[hidden]")) return;
      const r = b.getBoundingClientRect(), q = ib.getBoundingClientRect();
      if (r.right <= q.left || q.right <= r.left || r.bottom <= q.top || q.bottom <= r.top) return;
      b.style.bottom = `${Math.round(window.innerHeight - q.top + 8)}px`;
    };
    let on = false;
    const later = () => { if (on) return; on = true; requestAnimationFrame(() => { on = false; fit(); }); };
    window.addEventListener("resize", later);
    window.addEventListener("hashchange", later);
    // 「持ち物」のボタンは、あとから出たり、場所が変わったりする
    const watch = () => { const ib = document.getElementById("items-open"); if (ib && !ib._readWatch) { ib._readWatch = true; new MutationObserver(later).observe(ib, { attributes: true, attributeFilter: ["hidden", "style", "class"] }); } };
    new MutationObserver(() => { watch(); later(); }).observe(document.body, { childList: true });
    new MutationObserver(later).observe(document.getElementById("lesson"), { attributes: true, attributeFilter: ["hidden"] });
    watch();
    later();
  }

  window.Reading = {
    attach(kind) {
      if (kind === "deep") {
        const d = document.getElementById("deep");
        if (d && !d.querySelector(":scope > .read-btn")) d.append(button());
      }
      if (kind === "lesson") {
        // 長い1枚を読んでいる途中でも押せるよう、画面の右下に置く
        const l = document.getElementById("lesson");
        if (l && !l.querySelector(":scope > .read-btn")) { l.append(button()); dodgeItems(l.querySelector(":scope > .read-btn")); }
        lessonProgress();
      }
    },
    get, close,
  };
})();
