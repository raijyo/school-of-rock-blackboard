/* 不具合の記録の窓（指示書 126）。記録そのものは index.html の window.bbLog（端末の中だけ。どこにも送らない）。
 * 入口は「このサイトについて」のいちばん下と、デバッグの欄（docs/app.js）。開くときに読む。
 * 新しい順に、時刻・種類・1行の中身。「失敗だけ」で絞れる。「コピー」「消す」「閉じる」。
 * コピーする文の頭に、サイトの回（今読んでいるページを公開した時刻）・画面の大きさ・ブラウザの種類・今の住所を付ける。
 * コピーの許しがない端末では、文を選べる欄を出す（長押しで選んでコピーできる）。
 * LogWin.open(from) / close() / text()
 */
(function () {
  "use strict";
  const doc = document;
  const KIND = { error: "エラー", promise: "約束の失敗", load: "読み込み", player: "曲", screen: "画面" };
  let V = null, onlyFail = false, back = null;
  function el(tag, cls, text) { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(cls, text, onClick) {
    const b = el("button", cls, text);
    b.type = "button";
    b.addEventListener("click", (e) => { e.stopPropagation(); onClick(e); });
    return b;
  }
  const pad = (n) => String(n).padStart(2, "0");
  const stamp = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`; };
  const rows = () => {
    const L = window.bbLog ? window.bbLog.list() : [];
    return onlyFail ? L.filter((x) => x.f) : L;
  };
  // ブラウザの種類（名前と番号だけ。細かい文字列は入れない）
  function browser() {
    const ua = navigator.userAgent || "";
    const hit = (re) => { const m = re.exec(ua); return m ? m[1] : ""; };
    const os = /iPhone|iPad|iPod/.test(ua) ? `iOS ${hit(/OS (\d+[_.]\d+)/).replace("_", ".")}` : /Android/.test(ua) ? `Android ${hit(/Android ([\d.]+)/)}` : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "そのほか";
    const name = /Edg\//.test(ua) ? `Edge ${hit(/Edg\/([\d]+)/)}` : /CriOS\//.test(ua) ? `Chrome ${hit(/CriOS\/([\d]+)/)}` : /Chrome\//.test(ua) ? `Chrome ${hit(/Chrome\/([\d]+)/)}` : /Firefox\//.test(ua) ? `Firefox ${hit(/Firefox\/([\d]+)/)}` : /Safari\//.test(ua) ? `Safari ${hit(/Version\/([\d.]+)/)}` : "そのほか";
    return `${name}（${os}）`;
  }
  // このページ（main）を公開した時刻を、日本時間で
  function published() {
    const d = new Date(doc.lastModified);
    if (isNaN(d)) return doc.lastModified;
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second} 日本時間`;
  }
  function text() {
    const L = rows();
    const head = [
      "音楽の学校 不具合の記録",
      `サイトの回: ${published()}（このページを公開した時刻）`,
      `画面の大きさ: ${innerWidth}×${innerHeight}（点の細かさ ${window.devicePixelRatio || 1}倍）`,
      `ブラウザ: ${browser()}`,
      `住所: ${location.origin}${location.pathname}${String(location.hash || "").replace(/\?.*$/, "")}`,
      `記録: ${L.length}件${onlyFail ? "（失敗だけ）" : ""}`,
      "----",
    ];
    const body = L.map((x) => `${stamp(x.t)} ${KIND[x.k] || x.k}${x.n > 1 ? ` ×${x.n}` : ""} ${x.m}`);
    return [...head, ...body].join("\n");
  }
  const css = `
#logwin { position: fixed; inset: 0; z-index: 120; display: flex; align-items: stretch; justify-content: center; background: rgba(0,0,0,.55); font-family: var(--font, sans-serif); }
#logwin[hidden] { display: none; }
#logwin .lw-box { display: flex; flex-direction: column; width: 100%; max-width: 760px; margin: max(8px, env(safe-area-inset-top)) 8px max(8px, env(safe-area-inset-bottom)); background: #1d3527; color: #f4f1e6; border: 2px solid #f4f1e6; border-radius: 12px; box-sizing: border-box; overflow: hidden; }
#logwin .lw-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 12px; border-bottom: 1px solid rgba(244,241,230,.3); }
#logwin .lw-head h2 { margin: 0; flex: 1 1 auto; font-size: 20px; }
#logwin .lw-tools { display: flex; flex-wrap: wrap; gap: 8px; padding: 8px 12px; }
#logwin button { min-height: 44px; min-width: 44px; padding: 4px 12px; border: 2px solid #f4f1e6; border-radius: 8px; background: #f4f1e6; color: #1d3527; font: inherit; font-size: 15px; cursor: pointer; }
#logwin button.lw-fail[aria-pressed="true"] { background: #ffd95a; border-color: #ffd95a; }
#logwin button.lw-close { background: transparent; color: #f4f1e6; }
#logwin .lw-msg { margin: 0 12px; font-size: 14px; color: #ffd95a; }
#logwin .lw-msg:empty { display: none; }
#logwin .lw-copybox { margin: 6px 12px; }
#logwin .lw-copybox[hidden] { display: none; }
#logwin .lw-copybox textarea { width: 100%; height: 9em; box-sizing: border-box; font: 12px/1.4 ui-monospace, monospace; }
#logwin .lw-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; -webkit-overflow-scrolling: touch; margin: 0; padding: 0 12px 12px; list-style: none; }
#logwin .lw-row { display: grid; grid-template-columns: auto auto 1fr; gap: 2px 8px; padding: 6px 0; border-bottom: 1px solid rgba(244,241,230,.15); font-size: 13px; line-height: 1.35; }
#logwin .lw-t { color: #d8d2bd; white-space: nowrap; font-variant-numeric: tabular-nums; }
#logwin .lw-k { white-space: nowrap; font-weight: 700; }
#logwin .lw-row.fail .lw-k { color: #ffb4a8; }
#logwin .lw-m { overflow-wrap: anywhere; min-width: 0; }
#logwin .lw-n { color: #ffd95a; font-weight: 700; margin-left: 4px; }
#logwin .lw-none { padding: 12px 0; font-size: 15px; }
@media (max-width: 480px) { #logwin .lw-row { grid-template-columns: auto 1fr; } #logwin .lw-m { grid-column: 1 / -1; } }
`;
  function view() {
    if (V) return V;
    const st = el("style"); st.textContent = css; doc.head.append(st);
    V = el("div");
    V.id = "logwin";
    V.hidden = true;
    V.setAttribute("role", "dialog");
    V.setAttribute("aria-modal", "true");
    V.setAttribute("aria-label", "不具合の記録");
    V.addEventListener("click", (e) => { if (e.target === V) close(); });
    doc.addEventListener("keydown", (e) => { if (e.key === "Escape" && V && !V.hidden) { e.preventDefault(); close(); } });
    const box = el("div", "lw-box");
    const head = el("div", "lw-head");
    head.append(el("h2", "", "不具合の記録"), btn("lw-close", "閉じる", close));
    const tools = el("div", "lw-tools");
    const fail = btn("lw-fail", "失敗だけ", () => { onlyFail = !onlyFail; draw(); });
    tools.append(fail, btn("lw-copy", "コピー", copy), btn("lw-clear", "消す", () => { if (window.bbLog) window.bbLog.clear(); say("記録を消しました"); draw(); }));
    const msg = el("p", "lw-msg");
    msg.setAttribute("role", "status");
    const cb = el("div", "lw-copybox");
    cb.hidden = true;
    const ta = el("textarea");
    ta.readOnly = true;
    ta.setAttribute("aria-label", "コピーする文（長押しして選ぶ）");
    cb.append(ta);
    const ul = el("ul", "lw-list");
    box.append(head, tools, msg, cb, ul);
    V.append(box);
    doc.body.append(V);
    return V;
  }
  const say = (t) => { if (V) V.querySelector(".lw-msg").textContent = t; };
  function draw() {
    const v = view(), ul = v.querySelector(".lw-list");
    v.querySelector(".lw-fail").setAttribute("aria-pressed", String(onlyFail));
    const L = rows();
    if (!L.length) { ul.replaceChildren(el("li", "lw-none", onlyFail ? "失敗の記録はありません" : "記録はありません")); return; }
    ul.replaceChildren(...L.map((x) => {
      const li = el("li", `lw-row${x.f ? " fail" : ""}`);
      const m = el("span", "lw-m", x.m);
      if (x.n > 1) m.append(el("span", "lw-n", `×${x.n}`));
      li.append(el("span", "lw-t", stamp(x.t)), el("span", "lw-k", KIND[x.k] || x.k), m);
      return li;
    }));
  }
  // コピー。許しがない・使えないときは、選べる欄を出して文を選んでおく
  async function copy() {
    const t = text(), v = view(), cb = v.querySelector(".lw-copybox"), ta = cb.querySelector("textarea");
    let ok = false;
    try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(t); ok = true; } } catch (_) { ok = false; }
    if (ok) { cb.hidden = true; say("コピーしました"); return; }
    ta.value = t;
    cb.hidden = false;
    say("コピーできなかったので、下の欄を長押しして選び、コピーしてください");
    ta.focus();
    ta.select();
    try { ta.setSelectionRange(0, t.length); } catch (_) { /* よい */ }
  }
  function open(from) {
    back = from || doc.activeElement;
    const v = view();
    if (window.bbLog) window.bbLog.flush();
    onlyFail = false;
    v.querySelector(".lw-copybox").hidden = true;
    say("");
    draw();
    v.hidden = false;
    v.querySelector(".lw-close").focus({ preventScroll: true });
    window.__bbLogChanged = () => { if (V && !V.hidden) { clearTimeout(open.t); open.t = setTimeout(draw, 300); } };
  }
  function close() {
    if (!V) return;
    V.hidden = true;
    window.__bbLogChanged = null;
    if (back && back.isConnected) back.focus({ preventScroll: true });
  }
  window.LogWin = { open, close, text };
})();
