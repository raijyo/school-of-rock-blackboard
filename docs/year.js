/* その年の音楽（指示書 124）。住所は #/year/<年>（日本の学校は #/jp/year/<年>）。入口は廊下のメニューと、黒板の左の年の目もり。
 * 出すのは今あるデータだけ: その年の曲（曲の一覧 docs/songsearch.js の、年の分かる曲）、その年のアルバム（人の albums と特別授業のアルバム）、
 * その年に最初のディスクを出した人（since）。年のデータは足さない・直さない。年の分からない曲は出さない。出来事の文は書かない。
 * 曲は教室のプレーヤー（docs/roomplayer.js、部品は docs/dock.js）でその場でかける。「順に聴く」は最後の曲で止まる（次の年へは進まない）。
 * YearView.show(ctx, year) / hide()。ctx は docs/app.js から: { nodes(), byId, name(n), face(n, size), importance(id), go(n), back(), hash(year), songs(), lessons(), rp() }
 */
(function () {
  "use strict";
  const doc = document;
  const PEOPLE = 20, SONGS = 40, ALBUMS = 30;

  // ---------------------------------------------------------------- 年ごとの一覧（画面を使わない。確認からも呼ぶ）
  const yearOf = (v) => { const m = /(\d{4})/.exec(String(v == null ? "" : v)); return m ? +m[1] : 0; };
  const squash = (t) => String(t || "").toLowerCase().replace(/\s*[(（[][^)）\]]*[)）\]]\s*/g, " ").replace(/^the\s+/, "").replace(/[^\p{L}\p{N}]+/gu, "");
  function build(c) {
    const byId = c.byId, Y = new Map();
    const at = (y) => { let b = Y.get(y); if (!b) Y.set(y, (b = { songs: [], albums: [], people: [] })); return b; };
    // 曲（年の分かるものだけ。同じ人の同じ曲は1つ）
    for (const s of c.songs() || []) {
      const y = yearOf(s.y), n = byId.get(s.id);
      if (!y || !n) continue;
      at(y).songs.push({ t: s.t, v: s.v || "", n });
    }
    // アルバム: 人のデータ → 特別授業（同じ人の同じ名前は1つ）
    const seen = new Set();
    const addAlbum = (n, t, y, ja) => {
      if (!n || !t || !y) return;
      const k = `${n.id}|${squash(t)}`;
      if (seen.has(k)) return;
      seen.add(k);
      at(y).albums.push({ t, ja: ja || "", n });
    };
    for (const n of c.nodes()) for (const a of n.albums || []) addAlbum(n, a.t, yearOf(a.y));
    for (const L of c.lessons() || []) { const n = L && byId.get(L.id); if (n) for (const a of L.albums || []) addAlbum(n, a.title, yearOf(a.release), a.title_ja && a.title_ja !== a.title ? a.title_ja : ""); }
    // 最初のディスクを出した人（since）
    for (const n of c.nodes()) { const y = yearOf(n.since); if (y) at(y).people.push(n); }
    const imp = (n) => c.importance(n.id) || 0;
    for (const b of Y.values()) {
      b.people.sort((p, q) => imp(q) - imp(p));
      b.songs.sort((p, q) => (q.v ? 1 : 0) - (p.v ? 1 : 0) || imp(q.n) - imp(p.n) || p.t.localeCompare(q.t));
      b.albums.sort((p, q) => imp(q.n) - imp(p.n) || p.t.localeCompare(q.t));
    }
    const ys = [...Y.keys()];
    const now = new Date().getFullYear();
    return { Y, min: ys.length ? Math.min(...ys) : now, max: now };
  }

  // ---------------------------------------------------------------- 画面
  const css = `
#year { position: fixed; inset: 0; z-index: 40; overflow-y: auto; background: var(--bg, #233b2e); color: #f4f1e6; padding: calc(8px + env(safe-area-inset-top)) 12px 24px; box-sizing: border-box; }
#year[hidden] { display: none; }
#year .yr-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
#year .yr-back { min-height: 44px; }
#year .yr-title { margin: 0; font-size: 40px; line-height: 1.1; letter-spacing: .04em; }
#year .yr-sub { margin: 0; font-size: 14px; opacity: .85; }
#year .yr-steps { display: flex; gap: 8px; margin: 8px 0 4px; }
#year .yr-steps button { min-height: 44px; }
#year .yr-strip { display: flex; gap: 4px; overflow-x: auto; padding: 4px 2px 8px; margin: 0 -2px; scrollbar-width: thin; overscroll-behavior-x: contain; }
#year .yr-strip button { flex: none; min-width: 56px; min-height: 44px; padding: 0 6px; border-radius: 10px; border: 2px solid rgba(244,241,230,.35); background: transparent; color: rgba(244,241,230,.55); font: inherit; font-size: 15px; cursor: pointer; }
#year .yr-strip button.has { color: #f4f1e6; border-color: rgba(244,241,230,.7); }
#year .yr-strip button[aria-current="true"] { background: #ffd95a; border-color: #ffd95a; color: #1d3527; font-weight: 700; }
#year .yr-body { max-width: 640px; }
#year .yr-empty { margin: 16px 0; font-size: 16px; }
#year h3 { margin: 16px 0 6px; font-size: 17px; }
#year .yr-tools { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 6px; }
#year .yr-tools button { min-height: 44px; }
#year ul { list-style: none; margin: 0; padding: 0; }
#year .yr-song { display: grid; grid-template-columns: minmax(0, 1fr) 44px; gap: 8px; align-items: center; padding: 2px 0; border-top: 1px solid rgba(244,241,230,.18); }
#year .yr-song.on { background: rgba(255,217,90,.16); box-shadow: inset 3px 0 0 #ffd95a; }
#year .yr-go { display: block; width: 100%; min-height: 44px; padding: 4px 2px; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
#year .yr-t { display: block; font-weight: 700; line-height: 1.3; overflow-wrap: anywhere; }
#year .yr-a { display: block; font-size: 13px; color: #f3d86b; line-height: 1.3; overflow-wrap: anywhere; }
#year .yr-play { width: 44px; height: 44px; border-radius: 22px; border: 2px solid #f4f1e6; background: #f4f1e6; color: #1d3527; font: inherit; font-size: 16px; padding: 0; cursor: pointer; }
#year .yr-album { border-top: 1px solid rgba(244,241,230,.18); }
#year .yr-people { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 6px; }
#year .yr-who { display: grid; grid-template-columns: 44px minmax(0, 1fr); gap: 8px; align-items: center; width: 100%; min-height: 52px; padding: 4px 6px; border: 2px solid rgba(244,241,230,.3); border-radius: 10px; background: rgba(0,0,0,.16); color: inherit; font: inherit; text-align: left; cursor: pointer; }
#year .yr-who .mini-face { width: 44px; height: 44px; }
#year .yr-who span:last-child { font-weight: 700; line-height: 1.3; overflow-wrap: anywhere; }
#year .yr-more { margin-top: 8px; min-height: 44px; }
body.rp-tall #year { bottom: calc(212px + env(safe-area-inset-bottom)); }
body.rp-wide #year { right: 228px; }
`;
  function el(tag, cls, text) { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(cls, text, click, label) { const b = el("button", cls, text); b.type = "button"; if (label) b.setAttribute("aria-label", label); b.addEventListener("click", click); return b; }
  function addStyle() { if (doc.getElementById("year-style")) return; const st = el("style"); st.id = "year-style"; st.textContent = css; doc.head.append(st); }
  let ctx = null, V = null, IX = null, IXsrc = null, T = 0;
  const S = { y: 0, more: { p: PEOPLE, s: SONGS, a: ALBUMS }, ui: null, ms: 0 };

  function index(c) {
    const src = c.nodes();
    if (!IX || IXsrc !== src || IX.songsN !== (c.songs() || []).length || IX.lessonsN !== (c.lessons() || []).length) {
      IX = build(c); IXsrc = src; IX.songsN = (c.songs() || []).length; IX.lessonsN = (c.lessons() || []).length;
    }
    return IX;
  }
  function view() {
    if (V && V.isConnected) return V;
    addStyle();
    V = el("section", "view");
    V.id = "year";
    V.setAttribute("aria-label", "その年の音楽");
    (doc.getElementById("app") || doc.body).append(V);
    S.ui = null;
    return V;
  }
  // 外枠（年の帯まで）は1回だけ作り、年を変えたら中身だけ描き直す
  function frame(ix) {
    const v = view();
    if (S.ui && S.ui.min === ix.min && S.ui.max === ix.max && S.ui.ix === ix) return S.ui;
    v.replaceChildren();
    const head = el("div", "yr-head");
    const title = el("h2", "yr-title");
    head.append(btn("chip yr-back", "← 戻る", () => ctx.back()), title);
    const sub = el("p", "yr-sub");
    const prev = btn("chip yr-prev", "← 前の年", () => go(S.y - 1));
    const next = btn("chip yr-next", "次の年 →", () => go(S.y + 1));
    const steps = el("div", "yr-steps");
    steps.append(prev, next);
    const strip = el("div", "yr-strip");
    strip.setAttribute("role", "group");
    strip.setAttribute("aria-label", "年を選ぶ");
    const yb = new Map();
    for (let y = ix.min; y <= ix.max; y++) {
      const b = el("button", ix.Y.has(y) ? "has" : "", String(y));
      b.type = "button";
      b.dataset.y = String(y);
      yb.set(y, b);
      strip.append(b);
    }
    strip.addEventListener("click", (e) => { const b = e.target.closest("button[data-y]"); if (b) go(+b.dataset.y); });
    const body = el("div", "yr-body");
    v.append(head, sub, steps, strip, body);
    S.ui = { min: ix.min, max: ix.max, ix, title, sub, prev, next, strip, yb, body, cur: null };
    return S.ui;
  }
  // 年を変える（住所も変える。履歴は増やさない: 「戻る」で年を1つずつ戻らず、開く前の画面へ戻る）
  function go(y) {
    if (!S.ui || y < S.ui.min || y > S.ui.max || y === S.y) return;
    history.replaceState(null, "", `${location.pathname}${location.search}${ctx.hash(y)}`);
    S.more = { p: PEOPLE, s: SONGS, a: ALBUMS };
    draw(y);
    try { localStorage.setItem("year.last", String(y)); } catch (_) { /* よい */ }
  }
  const blocked = (v) => !!(window.ytMemo && window.ytMemo.blocked(v));
  function draw(y) {
    const t0 = performance.now();
    const ix = index(ctx), u = frame(ix);
    y = Math.max(u.min, Math.min(u.max, y));
    S.y = y;
    const b = ix.Y.get(y) || { songs: [], albums: [], people: [] };
    u.title.textContent = `${y}年`;
    u.sub.textContent = b.songs.length || b.albums.length || b.people.length ? [b.songs.length && `曲 ${b.songs.length}`, b.albums.length && `アルバム ${b.albums.length}`, b.people.length && `始めた人 ${b.people.length}`].filter(Boolean).join("・") : "";
    u.prev.disabled = y <= u.min; u.next.disabled = y >= u.max;
    if (u.cur) u.cur.removeAttribute("aria-current");
    u.cur = u.yb.get(y);
    if (u.cur) {
      u.cur.setAttribute("aria-current", "true");
      const s = u.strip, c = u.cur;
      s.scrollLeft = Math.max(0, c.offsetLeft - s.clientWidth / 2 + c.offsetWidth / 2);
    }
    doc.title = `${y}年の音楽 — 音楽の学校`;
    const parts = [];
    if (!b.songs.length && !b.albums.length && !b.people.length) parts.push(el("p", "yr-empty", "この年の記録は、まだありません"));
    // 曲
    if (b.songs.length) {
      parts.push(el("h3", "", `この年の曲（${b.songs.length}曲）`));
      const can = b.songs.filter((s) => s.v && !blocked(s.v));
      if (can.length) { const tl = el("div", "yr-tools"); tl.append(btn("btn yr-all", `▶ 順に聴く（${can.length}曲）`, () => play(can, 0, false))); parts.push(tl); }
      const ul = el("ul", "yr-songs");
      for (const s of b.songs.slice(0, S.more.s)) {
        const li = el("li", "yr-song");
        li.dataset.v = s.v;
        const gb = btn("yr-go", "", () => ctx.go(s.n), `${s.t}（${ctx.name(s.n)}）の黒板へ`);
        gb.append(el("span", "yr-t", s.t), el("span", "yr-a", ctx.name(s.n)));
        li.append(gb);
        if (s.v && !blocked(s.v)) li.append(btn("yr-play", "▶", () => play([s], 0, true), `「${s.t}」をかける`));
        ul.append(li);
      }
      parts.push(ul);
      if (b.songs.length > S.more.s) parts.push(btn("btn yr-more yr-more-s", `もっと見る（あと${b.songs.length - S.more.s}曲）`, () => { S.more.s += SONGS; draw(S.y); }));
    }
    // アルバム
    if (b.albums.length) {
      parts.push(el("h3", "", `この年のアルバム（${b.albums.length}枚）`));
      const ul = el("ul", "yr-albums");
      for (const a of b.albums.slice(0, S.more.a)) {
        const li = el("li", "yr-album");
        const gb = btn("yr-go", "", () => ctx.go(a.n), `『${a.t}』（${ctx.name(a.n)}）の黒板へ`);
        gb.append(el("span", "yr-t", `『${a.ja || a.t}』`), el("span", "yr-a", ctx.name(a.n)));
        li.append(gb);
        ul.append(li);
      }
      parts.push(ul);
      if (b.albums.length > S.more.a) parts.push(btn("btn yr-more yr-more-a", `もっと見る（あと${b.albums.length - S.more.a}枚）`, () => { S.more.a += ALBUMS; draw(S.y); }));
    }
    // 始めた人
    if (b.people.length) {
      parts.push(el("h3", "", `この年に最初のディスクを出した人（${b.people.length}組）`));
      const box = el("div", "yr-people");
      for (const n of b.people.slice(0, S.more.p)) {
        const w = btn("yr-who", "", () => ctx.go(n), `${ctx.name(n)}の黒板へ`);
        w.dataset.id = n.id;
        w.append(ctx.face(n, 44), el("span", "", ctx.name(n)));
        box.append(w);
      }
      parts.push(box);
      if (b.people.length > S.more.p) parts.push(btn("btn yr-more yr-more-p", `もっと見る（あと${b.people.length - S.more.p}組）`, () => { S.more.p += PEOPLE; draw(S.y); }));
    }
    // 画面の終わりに足すもの（今日の時間割から来たときの「次の時間へ」。指示書 125）
    { const f = ctx.foot && ctx.foot(y); if (f) parts.push(f); }
    u.body.replaceChildren(...parts);
    glow();
    S.ms = performance.now() - t0;
  }
  // 曲をかける。single は1曲だけ（終わったら止まる）、そうでなければ最後の曲まで続けて
  async function play(list, i, single) {
    const R = await ctx.rp();
    if (!R) return;
    const songs = list.map((s) => ({ video_id: s.v, title: s.t, artist: ctx.name(s.n), artist_id: s.n.id }));
    R.start(`♡year${S.y}`, `${S.y}年`, songs, i, single ? songs[i].artist_id : null, null, "year");
    clearInterval(T);
    T = setInterval(glow, 300);
  }
  // かかっている曲の行を光らせる
  function glow() {
    const st = window.RoomPlayer && window.RoomPlayer._state ? window.RoomPlayer._state() : null;
    const v = st && st.state !== "idle" && st.song ? st.song.video_id : "";
    if (!V) return;
    for (const li of V.querySelectorAll(".yr-song")) li.classList.toggle("on", !!v && li.dataset.v === v);
    if (!v && T) { clearInterval(T); T = 0; }
  }

  function show(c, y) {
    ctx = c;
    const v = view();
    v.hidden = false;
    S.more = { p: PEOPLE, s: SONGS, a: ALBUMS };
    S.y = 0;
    draw(y);
    v.scrollTop = 0;
  }
  function hide() { if (V) V.hidden = true; }
  window.YearView = { show, hide, build, _state: () => ({ y: S.y, ms: S.ms, min: S.ui ? S.ui.min : 0, max: S.ui ? S.ui.max : 0 }), _index: () => IX };
})();
