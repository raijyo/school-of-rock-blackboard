/* 聴いた曲（指示書 113）と好きな曲（指示書 119）。生徒手帳の「好きな曲」「聴いた曲」の段と、手帳の中でかけるプレーヤー。
 * 好きな曲は、どのプレーヤーの「☆」でも印がつく（記録は docs/ytplayer.js の "fav.v1"）。「全部聴く」は教室のプレーヤー（docs/roomplayer.js）で続けてかける
 * 記録を残す所は docs/ytplayer.js（校長室・図書室・解説・教室のどこでも、30秒鳴ったら localStorage の "heard.v1" に残す）。
 * このファイルは、手帳を開いて1曲以上あるときだけ読む（廊下では読まない）。どこにも送らない。
 * Heard.mount(box, ctx) で box の中に段を作る。ctx: { person(人の id) → 人 or null, name(人) → 名前, open(人) → その人の解説へ }
 */
(function () {
  "use strict";
  const doc = document;
  const PAGE = 10;
  const S = { shown: PAGE, fshown: PAGE, D: null, P: null, dock: null, id: null, ui: null, box: null, ctx: null, t: 0 };
  const css = `
.hb-heard h3 { margin: 14px 0 6px; }
.hb-heard ul { list-style: none; margin: 0; padding: 0; }
.hb-heard li { display: grid; grid-template-columns: 44px minmax(0, 1fr) 44px; align-items: center; gap: 8px; padding: 6px 0; border-bottom: 1px solid rgba(244,241,230,.2); }
.hb-heard li.on { background: rgba(255,217,90,.12); }
.hb-heard li.hd-4 { grid-template-columns: 44px minmax(0, 1fr) 44px 44px; }
.hb-heard .fv-mark { width: 44px; height: 44px; border-radius: 22px; border: 2px solid #ffd95a; background: transparent; color: #ffd95a; font: inherit; font-size: 20px; line-height: 1; cursor: pointer; padding: 0; }
.hb-heard .fv-mark[aria-pressed="true"] { background: #ffd95a; color: #1d3527; }
.hb-heard .hd-play, .hb-heard .hd-del { width: 44px; height: 44px; border-radius: 22px; border: 2px solid #f4f1e6; background: #f4f1e6; color: #1d3527; font: inherit; font-size: 16px; cursor: pointer; padding: 0; }
.hb-heard .hd-del { background: transparent; color: #f4f1e6; font-size: 18px; }
.hb-heard .hd-main { min-width: 0; }
.hb-heard .hd-title { display: block; font-weight: 700; overflow-wrap: anywhere; line-height: 1.35; }
.hb-heard .hd-sub { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; font-size: 13px; opacity: .9; overflow-wrap: anywhere; }
.hb-heard .hd-who { min-height: 44px; min-width: 44px; padding: 0 2px; border: 0; background: none; color: #ffd95a; font: inherit; font-size: 13px; text-decoration: underline; cursor: pointer; text-align: left; overflow-wrap: anywhere; }
.hb-heard .hd-more { margin-top: 8px; min-height: 44px; }
.hb-heard .fv-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 10px; margin: 14px 0 6px; }
.hb-heard .fv-head h3 { margin: 0; }
.hb-heard .fv-all { min-height: 44px; }
.hb-heard .fv-star { width: 44px; height: 44px; border-radius: 22px; border: 2px solid #ffd95a; background: #ffd95a; color: #1d3527; font: inherit; font-size: 20px; line-height: 1; cursor: pointer; padding: 0; }
.hb-heard .fv-no { font-size: 13px; color: #ffd95a; }
body.hd-on.hd-tall .handbook { top: calc(50% - 106px); max-height: calc(100dvh - 236px); }
body.hd-on.hd-wide .handbook { left: calc(50% - 215px); }
`;
  function el(tag, cls, text) { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function addStyle() { if (doc.getElementById("hd-style")) return; const st = el("style"); st.id = "hd-style"; st.textContent = css; doc.head.append(st); }
  const list = () => (window.YTPlayer ? window.YTPlayer.heard() : []);
  const favs = () => (window.YTPlayer && window.YTPlayer.fav ? window.YTPlayer.fav() : []);
  const blocked = (v) => !!(window.ytMemo && window.ytMemo.blocked(v));
  const day = (at) => { const d = new Date(at); return `${d.getMonth() + 1}月${d.getDate()}日`; };

  function mount(box, ctx) {
    addStyle();
    if (S.box === box && window.YTPlayer) { S.ctx = ctx; render(); return; } // 手帳を描き直しただけのとき
    S.box = box; S.ctx = ctx;
    box.hidden = true;
    window.loadJS("ytplayer.js", "YTPlayer").then(() => { if (S.box === box) render(); }); // 記録を読む所（docs/ytplayer.js）も、ここで初めて読む
  }
  function render() {
    const box = S.box, ctx = S.ctx;
    if (!box) return;
    const songs = list(), fv = favs();
    box.replaceChildren();
    box.hidden = !songs.length && !fv.length; // 1曲もないときは、段を出さない
    if (fv.length) section(box, ctx, fv, true);
    if (songs.length) section(box, ctx, songs, false);
  }
  // 好きな曲（fav）と聴いた曲の段。行は同じ形: ▶・曲名と人・右のボタン（好きな曲は ★ で外す、聴いた曲は × で消す）
  function section(box, ctx, songs, fav) {
    const shown = fav ? S.fshown : S.shown;
    const title = el("h3", "", `${fav ? "好きな曲" : "聴いた曲"}（新しい順・${songs.length}曲）`);
    if (fav) {
      const head = el("div", "fv-head"), all = el("button", "btn fv-all", "▶ 全部聴く");
      all.type = "button";
      all.setAttribute("aria-label", `好きな曲${songs.length}曲を、新しい順に続けて聴く`);
      all.addEventListener("click", () => playAll());
      head.append(title, all);
      box.append(head);
    } else box.append(title);
    const ul = el("ul", fav ? "hb-fav" : "hb-heard-list");
    for (const x of songs.slice(0, shown)) {
      const li = el("li");
      li.dataset.v = x.v;
      li.classList.toggle("on", S.id === x.v);
      const blk = blocked(x.v);
      const play = el("button", "hd-play", "▶");
      play.type = "button";
      play.setAttribute("aria-label", `「${x.t}」をかける`);
      play.addEventListener("click", () => playIt(x));
      if (blk && fav) play.disabled = true; // かけられないと覚えている曲（112）は、好きな曲でも押せない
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
      if (!fav) sub.append(el("span", "", `${day(x.at)}${x.p ? `・${x.p}` : ""}`));
      if (blk && fav) sub.append(el("span", "fv-no", "ここではかけられません"));
      main.append(sub);
      let end;
      if (fav) {
        end = el("button", "fv-star", "★");
        end.setAttribute("aria-label", `「${x.t}」を好きな曲から外す`);
        end.addEventListener("click", () => window.YTPlayer.favSet({ video_id: x.v }, false));
      } else {
        // 聴いた曲の行の「☆」（指示書 119。手帳の中のプレーヤーの代わりに、ここで印をつける）
        const on = window.YTPlayer.favHas(x.v), mk = el("button", "fv-mark", on ? "★" : "☆");
        mk.type = "button";
        mk.setAttribute("aria-pressed", String(on));
        mk.setAttribute("aria-label", on ? `「${x.t}」を好きな曲から外す` : `「${x.t}」を好きな曲に入れる`);
        mk.addEventListener("click", () => window.YTPlayer.favSet({ video_id: x.v, title: x.t, artist: x.a, artist_id: x.i }, !window.YTPlayer.favHas(x.v)));
        li.classList.add("hd-4");
        li.append(play, main, mk);
        end = el("button", "hd-del", "×");
        end.setAttribute("aria-label", `「${x.t}」を消す`);
        end.addEventListener("click", () => { if (S.id === x.v) stop(); window.YTPlayer.heardDrop(x.v); render(); });
      }
      end.type = "button";
      if (fav) li.append(play, main);
      li.append(end);
      ul.append(li);
    }
    box.append(ul);
    if (songs.length > shown) {
      const more = el("button", "btn hd-more", `もっと見る（あと${songs.length - shown}曲）`);
      more.type = "button";
      more.addEventListener("click", () => { if (fav) S.fshown += PAGE; else S.shown += PAGE; render(); });
      box.append(more);
    }
  }
  // 「全部聴く」（指示書 119）: 教室のプレーヤーで、新しい順に続けてかける（かけられない曲は飛ばす: 112）。手帳の中のプレーヤーは閉じる
  async function playAll() {
    const fv = favs();
    if (!fv.length) return;
    const R = await window.loadJS("roomplayer.js", "RoomPlayer");
    if (!R || !R.favAll) return;
    stop();
    R.favAll(fv, 0);
  }

  // ---- 手帳の中でかける（ページを移らない。ほかの所の曲は止まる: docs/ytplayer.js）。プレーヤーの部品は docs/dock.js
  const toggle = () => { if (!S.P) return; const st = S.P.state(); if (st === "playing" || st === "buffering") S.P.pause(); else S.P.play(); tick(); };
  async function playIt(x) {
    if (!S.dock) {
      const Dk = await window.loadJS("dock.js", "Dock");
      // 手帳からかけた曲も、30秒鳴ったら日を新しくする（場所は、はじめに聴いた所のまま）
      const D = Dk && !S.dock && (await Dk.make({ id: "hd-dock", p: "hd", label: "聴いた曲のプレーヤー", body: ["hd-on", "hd-tall", "hd-wide"], stop: ["pointerdown", "click"], fav: false,
        toggle, close: { k: "close", text: "閉じる", click: () => stop() }, onYield: () => stop() }));
      if (!D) return;
      S.D = D; S.dock = D.el; S.ui = D.ui; S.P = D.P;
      clearInterval(S.t); S.t = setInterval(tick, 300);
    }
    S.D.place();
    S.id = x.v;
    S.ui.song.textContent = `♪ ${x.a ? `${x.a} — ` : ""}${x.t}`;
    S.ui.msg.textContent = "";
    S.D.load({ video_id: x.v, title: x.t, artist: x.a, artist_id: x.i, place: x.p });
    S.P.play();
    render();
  }
  function tick() {
    if (!S.P) return;
    const hb = doc.getElementById("handbook");
    if (window.Dock && window.Dock.officeNow()) { stop(); return; } // 校長室に入ったら止める（指示書 122）
    S.D.mini(!hb || hb.hidden); // 手帳を閉じても止めず、プレーヤーを小さくして続ける（指示書 122）
    const st = S.P.state();
    S.ui.toggle.textContent = st === "playing" || st === "buffering" ? "止める" : "続ける";
    const m = st === "error" ? "この曲は今かけられません" : st === "ended" ? "曲が終わりました" : "";
    if (S.ui.msg.textContent !== m) S.ui.msg.textContent = m;
  }
  function stop() {
    clearInterval(S.t); S.t = 0;
    if (S.D) S.D.destroy();
    S.D = S.P = S.dock = S.ui = null; S.id = null;
    render();
  }
  doc.addEventListener("heard:changed", () => { if (S.box && S.box.isConnected) render(); });
  doc.addEventListener("fav:changed", () => { if (S.box && S.box.isConnected) render(); });
  window.Heard = { mount, stop, _state: () => ({ id: S.id, shown: S.shown, yt: S.P ? S.P.state() : null }) };
})();
