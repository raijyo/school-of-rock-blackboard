/* 聴いた曲（指示書 113）。生徒手帳の「聴いた曲」の段と、手帳の中でかけるプレーヤー。
 * 記録を残す所は docs/ytplayer.js（校長室・図書室・解説・教室のどこでも、30秒鳴ったら localStorage の "heard.v1" に残す）。
 * このファイルは、手帳を開いて1曲以上あるときだけ読む（廊下では読まない）。どこにも送らない。
 * Heard.mount(box, ctx) で box の中に段を作る。ctx: { person(人の id) → 人 or null, name(人) → 名前, open(人) → その人の解説へ }
 */
(function () {
  "use strict";
  const doc = document;
  const PAGE = 10;
  const S = { shown: PAGE, P: null, dock: null, id: null, ui: null, box: null, ctx: null, t: 0 };
  const css = `
.hb-heard h3 { margin: 14px 0 6px; }
.hb-heard ul { list-style: none; margin: 0; padding: 0; }
.hb-heard li { display: grid; grid-template-columns: 44px minmax(0, 1fr) 44px; align-items: center; gap: 8px; padding: 6px 0; border-bottom: 1px solid rgba(244,241,230,.2); }
.hb-heard li.on { background: rgba(255,217,90,.12); }
.hb-heard .hd-play, .hb-heard .hd-del { width: 44px; height: 44px; border-radius: 22px; border: 2px solid #f4f1e6; background: #f4f1e6; color: #1d3527; font: inherit; font-size: 16px; cursor: pointer; padding: 0; }
.hb-heard .hd-del { background: transparent; color: #f4f1e6; font-size: 18px; }
.hb-heard .hd-main { min-width: 0; }
.hb-heard .hd-title { display: block; font-weight: 700; overflow-wrap: anywhere; line-height: 1.35; }
.hb-heard .hd-sub { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; font-size: 13px; opacity: .9; overflow-wrap: anywhere; }
.hb-heard .hd-who { min-height: 44px; min-width: 44px; padding: 0 2px; border: 0; background: none; color: #ffd95a; font: inherit; font-size: 13px; text-decoration: underline; cursor: pointer; text-align: left; overflow-wrap: anywhere; }
.hb-heard .hd-more { margin-top: 8px; min-height: 44px; }
#hd-dock { position: fixed; z-index: 95; display: flex; gap: 8px; box-sizing: border-box; background: #1d3527; color: #f4f1e6; border: 2px solid #f4f1e6; font-family: var(--font, sans-serif); box-shadow: 0 6px 24px rgba(0,0,0,.6); }
#hd-dock.tall { left: 0; right: 0; bottom: 0; height: calc(212px + env(safe-area-inset-bottom)); padding: 6px 8px calc(6px + env(safe-area-inset-bottom)); border-radius: 12px 12px 0 0; border-bottom: 0; }
#hd-dock.wide { right: 10px; bottom: 10px; width: 420px; padding: 6px; border-radius: 12px; }
#hd-dock .hd-yt { flex: none; position: relative; width: 200px; height: 200px; min-width: 200px; min-height: 200px; background: #000; border-radius: 6px; overflow: hidden; }
#hd-dock .hd-yt > *, #hd-dock .hd-yt iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }
#hd-dock .hd-side { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
#hd-dock .hd-song { margin: 0; font-size: 14px; line-height: 1.35; overflow-wrap: anywhere; }
#hd-dock .hd-msg { margin: 0; font-size: 13px; color: #ffd95a; }
#hd-dock .hd-msg:empty { display: none; }
/* スマホの縦: 右の欄は高さ200。長い曲名は3行までにして、「閉じる」が画面の下に切れないようにする */
#hd-dock.tall .hd-side { gap: 4px; }
#hd-dock.tall .hd-song { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; flex: none; }
#hd-dock.tall .hd-msg { line-height: 1.3; }
#hd-dock.tall .hd-toggle { margin-top: auto; }
#hd-dock button { min-height: 44px; min-width: 44px; padding: 4px 10px; border: 2px solid #f4f1e6; border-radius: 8px; background: #f4f1e6; color: #1d3527; font: inherit; font-size: 14px; cursor: pointer; }
#hd-dock button.hd-close { background: transparent; color: #f4f1e6; }
body.hd-on.hd-tall .handbook { top: calc(50% - 106px); max-height: calc(100dvh - 236px); }
body.hd-on.hd-wide .handbook { left: calc(50% - 215px); }
`;
  function el(tag, cls, text) { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function addStyle() { if (doc.getElementById("hd-style")) return; const st = el("style"); st.id = "hd-style"; st.textContent = css; doc.head.append(st); }
  const list = () => (window.YTPlayer ? window.YTPlayer.heard() : []);
  const day = (at) => { const d = new Date(at); return `${d.getMonth() + 1}月${d.getDate()}日`; };
  const tall = () => innerWidth < innerHeight;

  function mount(box, ctx) {
    addStyle();
    if (S.box === box && window.YTPlayer) { S.ctx = ctx; render(); return; } // 手帳を描き直しただけのとき
    S.box = box; S.ctx = ctx;
    box.hidden = true;
    ensureYT().then(() => { if (S.box === box) render(); }); // 記録を読む所（docs/ytplayer.js）も、ここで初めて読む
  }
  function render() {
    const box = S.box, ctx = S.ctx;
    if (!box) return;
    const songs = list();
    box.replaceChildren();
    box.hidden = !songs.length; // 1曲もないときは、段を出さない
    if (!songs.length) return;
    box.append(el("h3", "", `聴いた曲（新しい順・${songs.length}曲）`));
    const ul = el("ul");
    for (const x of songs.slice(0, S.shown)) {
      const li = el("li");
      li.dataset.v = x.v;
      li.classList.toggle("on", S.id === x.v);
      const play = el("button", "hd-play", "▶");
      play.type = "button";
      play.setAttribute("aria-label", `「${x.t}」をかける`);
      play.addEventListener("click", () => playIt(x));
      const main = el("div", "hd-main");
      main.append(el("span", "hd-title", x.t));
      const sub = el("span", "hd-sub");
      const n = x.i && ctx.person ? ctx.person(x.i) : null;
      if (n) {
        const who = el("button", "hd-who", ctx.name(n) || x.a);
        who.type = "button";
        who.setAttribute("aria-label", `${ctx.name(n) || x.a}の解説へ`);
        who.addEventListener("click", () => { stop(); ctx.open(n); });
        sub.append(who);
      } else if (x.a) sub.append(el("span", "", x.a));
      sub.append(el("span", "", `${day(x.at)}${x.p ? `・${x.p}` : ""}`));
      main.append(sub);
      const del = el("button", "hd-del", "×");
      del.type = "button";
      del.setAttribute("aria-label", `「${x.t}」を消す`);
      del.addEventListener("click", () => { if (S.id === x.v) stop(); window.YTPlayer.heardDrop(x.v); render(); });
      li.append(play, main, del);
      ul.append(li);
    }
    box.append(ul);
    if (songs.length > S.shown) {
      const more = el("button", "btn hd-more", `もっと見る（あと${songs.length - S.shown}曲）`);
      more.type = "button";
      more.addEventListener("click", () => { S.shown += PAGE; render(); });
      box.append(more);
    }
  }

  // ---- 手帳の中でかける（ページを移らない。ほかの所の曲は止まる: docs/ytplayer.js）
  function build() {
    const d = el("section");
    d.id = "hd-dock";
    d.setAttribute("aria-label", "聴いた曲のプレーヤー");
    const yt = el("div", "hd-yt"), side = el("div", "hd-side"), song = el("p", "hd-song"), msg = el("p", "hd-msg");
    msg.setAttribute("aria-live", "polite");
    const toggle = el("button", "hd-toggle", "止める");
    toggle.type = "button";
    toggle.addEventListener("click", () => { if (!S.P) return; const st = S.P.state(); if (st === "playing" || st === "buffering") S.P.pause(); else S.P.play(); tick(); });
    const close = el("button", "hd-close", "閉じる");
    close.type = "button";
    close.addEventListener("click", () => stop());
    side.append(song, msg, toggle, close);
    d.append(yt, side);
    d.addEventListener("pointerdown", (e) => e.stopPropagation());
    d.addEventListener("click", (e) => e.stopPropagation());
    doc.body.append(d);
    S.dock = d; S.ui = { yt, song, msg, toggle };
  }
  function place() {
    if (!S.dock) return;
    const t = tall();
    S.dock.classList.toggle("tall", t); S.dock.classList.toggle("wide", !t);
    doc.body.classList.add("hd-on"); doc.body.classList.toggle("hd-tall", t); doc.body.classList.toggle("hd-wide", !t);
  }
  function ensureYT() {
    if (window.YTPlayer) return Promise.resolve(window.YTPlayer);
    return window.loadFresh("ytplayer.js").then((code) => { if (!window.YTPlayer) { const sc = el("script"); sc.textContent = `${code}\n//# sourceURL=ytplayer.js`; doc.body.append(sc); } return window.YTPlayer; }).catch(() => null);
  }
  async function playIt(x) {
    const Y = await ensureYT();
    if (!Y) return;
    if (!S.dock) {
      build();
      // 手帳からかけた曲も、30秒鳴ったら日を新しくする（場所は、はじめに聴いた所のまま）
      S.P = Y.create(S.ui.yt, { volume: () => (window.Office && window.Office.volume ? window.Office.volume() : 70), meta: (id) => { const y = list().find((z) => z.v === id); return y ? { title: y.t, artist: y.a, aid: y.i, place: y.p } : null; },
        onYield: () => stop() });
      clearInterval(S.t); S.t = setInterval(tick, 300);
      window.addEventListener("resize", place);
    }
    place();
    S.id = x.v;
    S.ui.song.textContent = `♪ ${x.a ? `${x.a} — ` : ""}${x.t}`;
    S.ui.msg.textContent = "";
    S.P.load(x.v);
    S.P.play();
    render();
  }
  function tick() {
    if (!S.P) return;
    const hb = doc.getElementById("handbook");
    if (!hb || hb.hidden) { stop(); return; } // 手帳を閉じたら止める
    const st = S.P.state();
    S.ui.toggle.textContent = st === "playing" || st === "buffering" ? "止める" : "続ける";
    const m = st === "error" ? "この曲は今かけられません" : st === "ended" ? "曲が終わりました" : "";
    if (S.ui.msg.textContent !== m) S.ui.msg.textContent = m;
  }
  function stop() {
    clearInterval(S.t); S.t = 0;
    window.removeEventListener("resize", place);
    if (S.P) { try { S.P.pause(); if (S.P.dispose) S.P.dispose(); } catch (_) { /* よい */ } }
    if (S.dock) S.dock.remove();
    doc.body.classList.remove("hd-on", "hd-tall", "hd-wide");
    S.P = S.dock = S.ui = null; S.id = null;
    render();
  }
  doc.addEventListener("heard:changed", () => { if (S.box && S.box.isConnected) render(); });
  window.Heard = { mount, stop, _state: () => ({ id: S.id, shown: S.shown, yt: S.P ? S.P.state() : null }) };
})();
