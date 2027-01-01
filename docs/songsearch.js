/* 曲の名前で探す（指示書 116）。「探す」の結果に、曲の段を足す。
 * 廊下・職員室・校内News の「探す」と、黒板（教室・音楽室）の上の欄の両方から、同じ SongSearch を使う（docs/app.js）。
 * このファイルは「探す」を開いたときに初めて読み、曲の一覧もそのときに初めて読む。今あるデータだけから探し、外へは問い合わせない:
 *   docs/data/playlists.json（教室のプレイリスト）・story_songs.json（図書室の1曲）・principal_stories.json と principal_songs.json（校長室の曲）・lessons（特別授業の曲）
 * - 大文字と小文字、全角と半角、ひらがなとカタカナ、記号（' と ’、& と and）、かっこの中、先頭の The・A の違いは気にしない
 * - 曲の段は、人の結果のあとに5曲まで。曲名・人の名前・年（あるものだけ）。押すとその人の黒板へ、「▶」はその場でかける
 * - プレーヤーは手帳の「聴いた曲」（docs/heard.js）と同じ作り。探す窓を閉じると止まる。ほかの所で鳴っている曲は docs/ytplayer.js が止める
 * SongSearch.init(ctx): ctx = { full() → 全部の人のデータ, name(人) → 画面の名前, importance(id), go(人) → その人の黒板へ, lesson(id) → 特別授業の JSON の Promise }
 */
(function () {
  "use strict";
  const doc = document;
  const MAX = 5;
  let ctx = null, idx = null, loading = null, byId = null;

  // ---- 表記のゆれをそろえる（人の名前の比べ方 docs/request.js の norm に、& と and、かっこの中、先頭の A を足したもの）
  function base(s) {
    let t = String(s || "").normalize("NFKC").toLowerCase().trim();
    t = t.replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
    t = t.replace(/[’‘`´]/g, "'").replace(/\s*[&＋+]\s*/g, " and ");
    return t;
  }
  const squash = (t) => t.replace(/[ー－―‐\-・･\s'"“”.,!?:;&+/()（）[\]「」『』~〜*#…]/g, "");
  const heads = (t) => t.replace(/^(the|a|an)\s+/, "").replace(/^ザ・/, "");
  // 1つの曲名から、比べる形をいくつか作る（かっこの中を除いた形、先頭の The・A を除いた形）
  function keys(title) {
    const t = base(title), out = new Set();
    for (const x of [t, t.replace(/\s*[(（[][^)）\]]*[)）\]]\s*/g, " ").trim()]) { out.add(squash(x)); out.add(squash(heads(x))); }
    out.delete("");
    return [...out];
  }
  const qkey = (q) => { const t = base(q).replace(/\s*[(（][^)）]*[)）]\s*$/, "").trim(); return squash(heads(t)); };
  const wide = (t) => /[^\u0000-\u024f]/.test(t); // 日本語などは1文字から、英字は2文字から

  // ---- 曲の一覧を作る
  const getJ = (u) => fetch(u, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  const yearOf = (v) => { const m = /(\d{4})/.exec(String(v || "")); return m ? m[1] : ""; };
  function prep() {
    if (idx) return Promise.resolve(idx);
    if (loading) return loading;
    const lessons = getJ("data/lessons/index.json").then((x) => Promise.all(((x && x.ids) || []).map((id) => (ctx && ctx.lesson ? ctx.lesson(id) : getJ(`data/lessons/${encodeURIComponent(id)}.json`)).then((L) => [id, L]))));
    loading = Promise.all([getJ("data/playlists.json"), getJ("data/story_songs.json"), getJ("data/principal_stories.json"), getJ("data/principal_songs.json"), lessons])
      .then(([pl, ss, ps, pv, ls]) => { idx = build(pl || {}, (ss && ss.songs) || {}, ps || {}, (pv && pv.songs) || {}, ls || []); loading = null; return idx; })
      .catch(() => { loading = null; return (idx = []); });
    return loading;
  }
  function build(pl, ss, ps, pv, ls) {
    const m = new Map();
    // 同じ曲（同じ人で、かっこの中と先頭の The を除いた曲名が同じ）は1つにまとめる。動画と年は、あるほうを使う
    const add = (id, title, year, video) => {
      if (!id || !title) return null;
      const ks = keys(title);
      const k = `${id}|${squash(heads(base(title).replace(/\s*[(（[][^)）\]]*[)）\]]\s*/g, " ").trim()))}`;
      const cur = m.get(k);
      if (cur) { if (!cur.v && video) cur.v = video; if (!cur.y && year) cur.y = year; for (const x of ks) if (!cur.k.includes(x)) cur.k.push(x); return cur; }
      const e = { t: title, id, y: year || "", v: video || "", k: ks };
      m.set(k, e);
      return e;
    };
    for (const l of Object.values(pl)) if (Array.isArray(l)) for (const x of l) add(x.artist_id, x.title, yearOf(x.year), x.video_id);
    for (const [id, x] of Object.entries(ss)) add(id, x.song, "", x.video_id);
    for (const t of (ps.talks || [])) for (const a of (t.albums || [])) if (a.song) { const v = pv[`${a.artist_id}::${a.title}`]; add(a.artist_id, a.song, yearOf(a.year), v && v.video_id); }
    for (const [id, L] of ls) if (L) for (const al of (L.albums || [])) for (const tr of (al.tracks || [])) {
      const e = add(L.id || id, tr.title, yearOf(al.release), "");
      if (e && tr.title_ja && tr.title_ja !== tr.title) for (const x of keys(tr.title_ja)) if (!e.k.includes(x)) e.k.push(x); // 日本語の曲名でも見つかる
    }
    return [...m.values()];
  }

  // ---- 探す: 曲名がそのまま → 曲名の始まり → 曲名の中、の順。同じなら、かけられる曲・黒板で大事な人を先に
  const blocked = (v) => {
    if (window.Office && window.Office.ytBlocked) return window.Office.ytBlocked(v);
    try { const x = JSON.parse(localStorage.getItem("yt.blocked.v1") || "{}"); return !!v && Date.now() - (+x[v] || 0) < 3 * 86400000; } catch (_) { return false; }
  };
  function person(id) {
    if (!byId || byId.src !== ctx.full()) {
      const full = ctx.full();
      byId = new Map(); byId.src = full;
      for (const n of (full && full.nodes) || []) { byId.set(n.id, n); for (const a of n.alt || []) if (!byId.has(a)) byId.set(a, n); }
    }
    return byId.get(id) || null;
  }
  function findNow(q) {
    if (!idx) return [];
    const t = qkey(q);
    if (!t || (t.length < 2 && !wide(t))) return [];
    const got = [];
    for (const s of idx) {
      let d = 9;
      for (const k of s.k) { const x = k === t ? 0 : k.startsWith(t) ? 1 : k.includes(t) ? 2 : 9; if (x < d) d = x; }
      if (d === 9) continue;
      const n = person(s.id);
      if (n) got.push({ s, n, d });
    }
    const imp = (n) => (ctx.importance ? ctx.importance(n.id) : 0);
    got.sort((a, b) => a.d - b.d || (b.s.v ? 1 : 0) - (a.s.v ? 1 : 0) || imp(b.n) - imp(a.n) || a.s.t.localeCompare(b.s.t));
    return got.slice(0, MAX).map(({ s, n }) => ({ title: s.t, year: s.y, video: s.v && !blocked(s.v) ? s.v : "", node: n }));
  }
  const find = (q) => prep().then(() => findNow(q));

  // ---- 曲の段
  const css = `
.sheet-songs { margin-top: 6px; }
.sheet-songs h4 { margin: 4px 0 2px; font-size: 13px; font-weight: normal; opacity: .85; }
.sheet-songs ul { list-style: none; margin: 0; padding: 0; }
.sheet-songs li { display: grid; grid-template-columns: minmax(0, 1fr) 44px; align-items: center; gap: 6px; border-top: 1px solid rgba(244,241,230,.2); }
.sheet-songs li.on { background: rgba(255,217,90,.12); }
.sheet-songs .ss-go { display: block; min-height: 44px; width: 100%; padding: 4px 2px; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.sheet-songs .ss-t { display: block; font-weight: 700; line-height: 1.3; overflow-wrap: anywhere; }
.sheet-songs .ss-sub { display: block; font-size: 13px; color: #f3d86b; line-height: 1.3; overflow-wrap: anywhere; }
.sheet-songs .ss-play { width: 44px; height: 44px; border-radius: 22px; border: 2px solid #f4f1e6; background: #f4f1e6; color: #1d3527; font: inherit; font-size: 16px; cursor: pointer; padding: 0; }
#ss-dock { position: fixed; z-index: 95; display: flex; gap: 8px; box-sizing: border-box; background: #1d3527; color: #f4f1e6; border: 2px solid #f4f1e6; font-family: var(--font, sans-serif); box-shadow: 0 6px 24px rgba(0,0,0,.6); }
#ss-dock.tall { left: 0; right: 0; bottom: 0; height: calc(212px + env(safe-area-inset-bottom)); padding: 6px 8px calc(6px + env(safe-area-inset-bottom)); border-radius: 12px 12px 0 0; border-bottom: 0; }
#ss-dock.wide { right: 10px; bottom: 10px; width: 420px; padding: 6px; border-radius: 12px; }
#ss-dock .ss-yt { flex: none; position: relative; width: 200px; height: 200px; min-width: 200px; min-height: 200px; background: #000; border-radius: 6px; overflow: hidden; }
#ss-dock .ss-yt > *, #ss-dock .ss-yt iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }
#ss-dock .ss-side { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
#ss-dock .ss-song { margin: 0; font-size: 14px; line-height: 1.35; overflow-wrap: anywhere; }
#ss-dock .ss-msg { margin: 0; font-size: 13px; color: #ffd95a; }
#ss-dock .ss-msg:empty { display: none; }
#ss-dock.tall .ss-side { gap: 4px; }
#ss-dock.tall .ss-song { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; flex: none; }
#ss-dock.tall .ss-msg { line-height: 1.3; }
#ss-dock.tall .ss-toggle { margin-top: auto; }
#ss-dock button { min-height: 44px; min-width: 44px; padding: 4px 10px; border: 2px solid #f4f1e6; border-radius: 8px; background: #f4f1e6; color: #1d3527; font: inherit; font-size: 14px; cursor: pointer; }
#ss-dock button.ss-close { background: transparent; color: #f4f1e6; }
body.ss-tall .search-sheet { max-height: calc(100dvh - 212px - 64px - env(safe-area-inset-bottom)); overflow-y: auto; }
body.hall-searching.ss-tall .search-sheet { max-height: calc(100dvh - 212px - 76px - env(safe-area-inset-bottom)); }
body.ss-wide .search-sheet { max-height: calc(100dvh - 80px); overflow-y: auto; }
`;
  function el(tag, cls, text) { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function addStyle() { if (doc.getElementById("ss-style")) return; const st = el("style"); st.id = "ss-style"; st.textContent = css; doc.head.append(st); }
  // 曲の段を作る（なければ null）。人の結果のあとに置く
  function section(hits) {
    if (!hits.length) return null;
    addStyle();
    const box = el("div", "sheet-songs");
    box.append(el("h4", "", "曲"));
    const ul = el("ul");
    for (const x of hits) {
      const li = el("li");
      li.dataset.v = x.video;
      li.classList.toggle("on", !!x.video && P.v === x.video);
      const who = ctx.name(x.node) || x.node.name;
      const go = el("button", "ss-go");
      go.type = "button";
      go.setAttribute("aria-label", `${x.title}（${who}）の黒板へ`);
      go.append(el("span", "ss-t", x.title), el("span", "ss-sub", [who, x.year && `${x.year}年`].filter(Boolean).join("・")));
      go.addEventListener("click", (e) => { e.stopPropagation(); stop(); ctx.go(x.node); });
      li.append(go);
      if (x.video) {
        const p = el("button", "ss-play", "▶");
        p.type = "button";
        p.setAttribute("aria-label", `「${x.title}」をかける`);
        p.addEventListener("click", (e) => { e.stopPropagation(); play(x, who); });
        li.append(p);
      }
      ul.append(li);
    }
    box.append(ul);
    return box;
  }

  // ---- その場でかける（手帳の「聴いた曲」と同じ作り。ページを移らない）
  const P = { P: null, dock: null, ui: null, v: null, t: 0, meta: null };
  const tall = () => innerWidth < innerHeight;
  function ensureYT() {
    if (window.YTPlayer) return Promise.resolve(window.YTPlayer);
    return window.loadFresh("ytplayer.js").then((code) => { if (!window.YTPlayer) { const sc = el("script"); sc.textContent = `${code}\n//# sourceURL=ytplayer.js`; doc.body.append(sc); } return window.YTPlayer; }).catch(() => null);
  }
  function buildDock() {
    addStyle();
    const d = el("section");
    d.id = "ss-dock";
    d.setAttribute("aria-label", "探した曲のプレーヤー");
    const yt = el("div", "ss-yt"), side = el("div", "ss-side"), song = el("p", "ss-song"), msg = el("p", "ss-msg");
    msg.setAttribute("aria-live", "polite");
    const toggle = el("button", "ss-toggle", "止める");
    toggle.type = "button";
    toggle.addEventListener("click", () => { if (!P.P) return; const st = P.P.state(); if (st === "playing" || st === "buffering") P.P.pause(); else P.P.play(); tick(); });
    const close = el("button", "ss-close", "閉じる");
    close.type = "button";
    close.addEventListener("click", () => stop());
    side.append(song, msg, toggle, close);
    d.append(yt, side);
    for (const ev of ["pointerdown", "mousedown", "touchstart", "click"]) d.addEventListener(ev, (e) => e.stopPropagation());
    doc.body.append(d);
    P.dock = d; P.ui = { yt, song, msg, toggle };
  }
  function place() {
    if (!P.dock) return;
    const t = tall();
    P.dock.classList.toggle("tall", t); P.dock.classList.toggle("wide", !t);
    doc.body.classList.add("ss-on"); doc.body.classList.toggle("ss-tall", t); doc.body.classList.toggle("ss-wide", !t);
  }
  async function play(x, who) {
    const Y = await ensureYT();
    if (!Y) return;
    if (!P.dock) {
      buildDock();
      // 30秒鳴ったら、生徒手帳の「聴いた曲」に残す（指示書 113。場所は「探す」）
      P.P = Y.create(P.ui.yt, { volume: () => (window.Office && window.Office.volume ? window.Office.volume() : 70), meta: (id) => (P.meta && P.meta.v === id ? P.meta.m : null), onYield: () => stop() });
      clearInterval(P.t); P.t = setInterval(tick, 300);
      window.addEventListener("resize", place);
    }
    place();
    P.v = x.video;
    P.meta = { v: x.video, m: { title: x.title, artist: who, aid: x.node.id, place: "探す" } };
    P.ui.song.textContent = `♪ ${who} — ${x.title}`;
    P.ui.msg.textContent = "";
    P.P.load(x.video);
    P.P.play();
    marks();
  }
  function marks() { for (const li of doc.querySelectorAll(".sheet-songs li")) li.classList.toggle("on", !!P.v && li.dataset.v === P.v); }
  function tick() {
    if (!P.P) return;
    const s = doc.getElementById("search-sheet");
    if (!s || s.hidden) { stop(); return; } // 探す窓を閉じたら止める
    const st = P.P.state();
    P.ui.toggle.textContent = st === "playing" || st === "buffering" ? "止める" : "続ける";
    let m = "";
    if (st === "error") {
      const inf = P.P.info ? P.P.info() : null;
      if (window.Office && window.Office.videoSide && window.Office.videoSide(inf && inf.err) && window.Office.ytBlock) window.Office.ytBlock(P.v); // 112 と同じく3日覚える
      m = "この曲はここではかけられませんでした";
    } else if (st === "ended") m = "曲が終わりました";
    if (P.ui.msg.textContent !== m) P.ui.msg.textContent = m;
  }
  function stop() {
    clearInterval(P.t); P.t = 0;
    window.removeEventListener("resize", place);
    if (P.P) { try { P.P.pause(); if (P.P.dispose) P.P.dispose(); } catch (_) { /* よい */ } }
    if (P.dock) P.dock.remove();
    doc.body.classList.remove("ss-on", "ss-tall", "ss-wide");
    P.P = P.dock = P.ui = null; P.v = null; P.meta = null;
    marks();
  }

  function init(c) { ctx = c; }
  window.SongSearch = { init, prep, ready: () => !!idx, find, findNow, section, stop, keys, qkey, _all: () => idx || [], _nodes: () => ((ctx && ctx.full() && ctx.full().nodes) || []).slice(), _state: () => ({ n: idx ? idx.length : 0, v: P.v, yt: P.P ? P.P.state() : null }) };
})();
