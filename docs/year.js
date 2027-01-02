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
/* 年の教室の絵（指示書 127） */
#year .yr-roomwrap { margin: 8px 0 4px; max-width: 760px; }
#year .yr-room { position: relative; margin: 0 auto 0 0; }
#year .yr-room-cv { display: block; image-rendering: pixelated; border-radius: 6px; }
#year .yr-face { position: absolute; border-radius: 2px; background-repeat: no-repeat; pointer-events: none; }
#year .yr-face.on { outline: 2px solid #ffd95a; outline-offset: 1px; }
#year .yr-seat-name { position: absolute; font-size: 10px; line-height: 1.2; color: #2b1d14; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; font-weight: 700; }
#year .yr-seat, #year .yr-dev { position: absolute; padding: 0; border: 0; background: transparent; cursor: pointer; border-radius: 4px; }
#year .yr-seat:focus-visible, #year .yr-dev:focus-visible { outline: 3px solid #ffd95a; }
/* 「？」（押せるものを光らせる）は、絵の右下の外に（席と名前に重ねない） */
#year .yr-room.tall .yr-seat-name { white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; line-height: 1.15; overflow-wrap: anywhere; }
#year .yr-room > .tap-help { position: absolute; left: calc(100% + 6px); bottom: 0; right: auto; top: auto; width: 44px; height: 44px; padding: 0; border-radius: 50%; border: 2px solid #f4f1e6; background: rgba(43,34,25,.88); color: #ffd95a; font: 700 20px/1 var(--font, sans-serif); cursor: pointer; }
/* スマホ（指示書 130）: 「？」は絵の中の右下の床（席のない所）に */
#year .yr-room.tall > .tap-help { left: auto; right: 4px; bottom: 4px; }
#year .yr-tag { position: absolute; z-index: 3; width: min(260px, 92%); box-sizing: border-box; padding: 10px; border: 2px solid #2b1d14; border-radius: 10px; background: #fbf7ea; color: #2b1d14; box-shadow: 0 4px 14px rgba(0,0,0,.45); display: flex; flex-direction: column; gap: 6px; }
#year .yr-tag-head { display: flex; gap: 8px; align-items: center; padding-right: 36px; }
#year .yr-tag-txt { display: flex; flex-direction: column; min-width: 0; }
#year .yr-tag-txt b { font-size: 16px; line-height: 1.25; overflow-wrap: anywhere; }
#year .yr-tag-txt small { font-size: 13px; color: #5a4a3a; overflow-wrap: anywhere; }
#year .yr-tag .btn { min-height: 44px; }
#year .yr-go.has-face { display: grid; grid-template-columns: 28px minmax(0, 1fr); column-gap: 8px; align-items: center; }
#year .yr-go.has-face > .mini-face { grid-row: 1 / span 2; width: 28px; height: 28px; font-size: 13px; }
#year .yr-go.has-face > .yr-t, #year .yr-go.has-face > .yr-a { grid-column: 2; }
body.rp-tall #year { bottom: calc(212px + env(safe-area-inset-bottom)); }
body.rp-wide #year { right: 228px; }
/* PC の広い画面（指示書 128）: 中身を真ん中に寄せ、曲 | アルバム・始めた人 の2列に。絵は大きく真ん中に。
   幅は画面の幅でなく、この画面の幅で決める（小さいプレーヤーが出て幅が縮んだときも崩れない） */
#year { container: yrv / inline-size; }
#year .yr-page { max-width: 1320px; margin: 0 auto; }
@container yrv (min-width: 1024px) {
  #year .yr-roomwrap { max-width: none; }
  #year .yr-room { margin: 0 auto; }
  #year .yr-body { max-width: none; display: grid; grid-template-columns: repeat(2, minmax(0, 640px)); column-gap: 32px; justify-content: center; align-items: start; }
  #year .yr-body.one { grid-template-columns: minmax(0, 640px); }
  #year .yr-body > :not(.yr-col) { grid-column: 1 / -1; }
}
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
    const roomWrap = el("div", "yr-roomwrap");
    const page = el("div", "yr-page");
    page.append(head, sub, roomWrap, steps, strip, body);
    v.append(page);
    roomWrap.append(roomBox());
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
    const parts = [], colA = [], colB = [];
    if (!b.songs.length && !b.albums.length && !b.people.length) parts.push(el("p", "yr-empty", "この年の記録は、まだありません"));
    // 曲（PC の広い画面では左の列。指示書 128）
    if (b.songs.length) {
      const parts = colA;
      parts.push(el("h3", "", `この年の曲（${b.songs.length}曲）`));
      const can = b.songs.filter((s) => s.v && !blocked(s.v));
      if (can.length) { const tl = el("div", "yr-tools"); tl.append(btn("btn yr-all", `▶ 順に聴く（${can.length}曲）`, () => play(can, 0, false))); parts.push(tl); }
      const ul = el("ul", "yr-songs");
      for (const s of b.songs.slice(0, S.more.s)) {
        const li = el("li", "yr-song");
        li.dataset.v = s.v;
        const gb = btn("yr-go has-face", "", () => ctx.go(s.n), `${s.t}（${ctx.name(s.n)}）の黒板へ`);
        gb.append(ctx.face(s.n, 28), el("span", "yr-t", s.t), el("span", "yr-a", ctx.name(s.n)));
        li.append(gb);
        if (s.v && !blocked(s.v)) li.append(btn("yr-play", "▶", () => play([s], 0, true), `「${s.t}」をかける`));
        ul.append(li);
      }
      parts.push(ul);
      if (b.songs.length > S.more.s) parts.push(btn("btn yr-more yr-more-s", `もっと見る（あと${b.songs.length - S.more.s}曲）`, () => { S.more.s += SONGS; draw(S.y); }));
    }
    // アルバム（広い画面では右の列）
    if (b.albums.length) {
      const parts = colB;
      parts.push(el("h3", "", `この年のアルバム（${b.albums.length}枚）`));
      const ul = el("ul", "yr-albums");
      for (const a of b.albums.slice(0, S.more.a)) {
        const li = el("li", "yr-album");
        const gb = btn("yr-go has-face", "", () => ctx.go(a.n), `『${a.t}』（${ctx.name(a.n)}）の黒板へ`);
        gb.append(ctx.face(a.n, 28), el("span", "yr-t", `『${a.ja || a.t}』`), el("span", "yr-a", ctx.name(a.n)));
        li.append(gb);
        ul.append(li);
      }
      parts.push(ul);
      if (b.albums.length > S.more.a) parts.push(btn("btn yr-more yr-more-a", `もっと見る（あと${b.albums.length - S.more.a}枚）`, () => { S.more.a += ALBUMS; draw(S.y); }));
    }
    // 始めた人（広い画面では右の列の、アルバムの下）
    if (b.people.length) {
      const parts = colB;
      parts.push(el("h3", "", `この年に始めた人（${b.people.length}組）`));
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
    for (const c of [colA, colB]) if (c.length) { const d = el("div", `yr-col ${c === colA ? "yr-col-songs" : "yr-col-more"}`); d.append(...c); parts.push(d); }
    u.body.classList.toggle("one", !colA.length || !colB.length);
    // 画面の終わりに足すもの（今日の時間割から来たときの「次の時間へ」。指示書 125）
    { const f = ctx.foot && ctx.foot(y); if (f) parts.push(f); }
    u.body.replaceChildren(...parts);
    if (RM.y !== y || RM.people !== b.people) roomLater(y, b.people);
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
    loop();
    if (!v && T) { clearInterval(T); T = 0; }
  }

  // ---------------------------------------------------------------- 年の教室の絵（指示書 127）
  // 年の画面のいちばん上に、ドット絵の教室を1枚。席には、その年に最初のディスクを出した人（大事な人から、スマホ8人・PC 14人）。
  // 顔は今ある顔の絵（なければ、今の教室と同じドットの顔）。黒板に年。前の机に、年代の音楽の機械（実在の製品の名前やロゴは描かない）。
  // 席の人を押すと名札（黒板へ・1曲聴く）。曲がかかっている間は機械が控えめに動き、かかっている曲の人が席にいれば光る。
  // 年を速く送っている間は、絵を描き直さず、止まってから描く
  const ERA_OF = (y) => (y < 1950 ? "gramo" : y < 1970 ? "portable" : y < 1980 ? "stereo" : y < 1990 ? "boombox" : y < 2000 ? "cd" : y < 2010 ? "pc" : "phone");
  const ERA_NAME = { gramo: "ラッパのついた蓄音機とラジオ", portable: "ポータブルのレコードプレーヤー", stereo: "コンポと大きなスピーカー", boombox: "ラジカセ", cd: "CDラジカセ", pc: "パソコンと音楽プレーヤー", phone: "スマホと小さなスピーカー" };
  // 点の数で決めた2つの並び（tall: スマホ、wide: PC）。机は (x0 + 列 × dx, y0 + 段 × dy)
  const LAY = {
    // スマホ（指示書 130）: 横幅いっぱいに広げる（1ドットの大きさは整数でなくてよい）。右下の床に「？」の場所を空け、
    // 名前を2段にしても後ろの列の頭に隠れないよう、列の間を広く
    tall: { W: 142, H: 106, cols: 4, rows: 2, dx: 29, x0: 8, y0: 58, dy: 31, board: [6, 5, 88, 27], dev: [102, 2, 34, 26], fill: true },
    wide: { W: 252, H: 92, cols: 7, rows: 2, dx: 30, x0: 12, y0: 58, dy: 22, board: [10, 5, 150, 27], dev: [170, 2, 72, 26] },
  };
  const SKIN = ["#f1c9a5", "#e0ac7e", "#c68c5b", "#9a6640", "#6d4527"], HAIR = ["#2b1d14", "#4a3020", "#7a4a22", "#c9a05a", "#1d1d2b", "#8a2a24", "#d8d2bd"];
  const SHIRT = ["#c0392b", "#2f6fa8", "#3e8a4e", "#d8a33a", "#7a4a9a", "#2b2b2b", "#e07a2e", "#f4f1e6"];
  function hashOf(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  const RM = { el: null, cv: null, lay: null, s: 2, y: null, era: "", seats: [], tag: null, raf: 0, last: 0, t: 0, ms: 0, msMax: 0, timer: 0, lastGo: 0, playing: "", on: false };
  const reduce = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  function roomBox() {
    if (RM.el) return RM.el;
    const r = el("div", "yr-room");
    r.setAttribute("role", "group");
    r.setAttribute("aria-label", "この年の教室");
    const cv = el("canvas", "yr-room-cv");
    cv.setAttribute("aria-hidden", "true");
    r.append(cv);
    r.addEventListener("click", (e) => { if (RM.tag && !RM.tag.contains(e.target) && !e.target.closest(".yr-seat")) closeTag(); });
    RM.el = r; RM.cv = cv;
    if (window.Touch && window.Touch.helpButton) window.Touch.helpButton(r, () => { syncMarks(true); setTimeout(() => syncMarks(), 3000); });
    // 幅が変わったら（窓の大きさ、曲のプレーヤーが出た・小さくなった: 指示書 128）、並びか大きさが変わるときだけ描き直す
    const fit = () => { if (V && !V.hidden && RM.y != null && r.parentNode) { const w = r.parentNode.clientWidth; if (!w || w === RM.aw) return; const l = pickLay(), s1 = scaleOf(w, l).s; if (l !== RM.lay || s1 !== RM.s) drawRoom(RM.y, RM.people); else { RM.aw = w; syncMarks(); } } };
    RM.fit = fit;
    window.addEventListener("resize", () => { if (V && !V.hidden && RM.y != null) { RM.aw = 0; fit(); } });
    return r;
  }
  // 1ドットの大きさ: s は画面の上の大きさ（CSS の px）、k は絵を描く大きさ（整数。絵はそれを s に縮めて見せる）
  // 広い画面（指示書 128）では、右の「？」のぶんを両側に空けて、4倍まで大きく。スマホ（130）は横幅いっぱい
  function scaleOf(avail, L) {
    if (L.fill) { const s = Math.max(1, Math.min(avail, 760) / L.W); return { s, k: Math.ceil(s - 1e-6) }; }
    const s = Math.max(1, Math.min(4, Math.floor((avail >= 1024 ? Math.min(avail - 112, 1008) : Math.min(avail, 760)) / L.W)));
    return { s, k: s };
  }
  function pickLay() { const w = (RM.el && RM.el.parentNode ? RM.el.parentNode.clientWidth : 0) || innerWidth; return w >= 560 ? LAY.wide : LAY.tall; }
  // 年を変えたとき: 速く送っている間（前に送ってから0.35秒以内）は、止まってから描く
  function roomLater(y, people) {
    const now = performance.now(), fast = now - RM.lastGo < 350;
    RM.lastGo = now;
    clearTimeout(RM.timer);
    if (fast) RM.timer = setTimeout(() => drawRoom(y, people), 260);
    else drawRoom(y, people);
  }
  function drawRoom(y, people) {
    const t0 = performance.now();
    const r = roomBox(), L = pickLay();
    RM.lay = L; RM.y = y; RM.people = people; RM.era = ERA_OF(y);
    const avail = (r.parentNode ? r.parentNode.clientWidth : 0) || innerWidth - 24;
    ({ s: RM.s, k: RM.k } = scaleOf(avail, L));
    RM.aw = avail;
    if (window.ResizeObserver && r.parentNode && !RM.ro) { RM.ro = new ResizeObserver(() => RM.fit && RM.fit()); RM.ro.observe(r.parentNode); }
    const s = RM.s, cv = RM.cv, dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = L.W * RM.k * dpr; cv.height = L.H * RM.k * dpr;
    cv.style.width = `${L.W * s}px`; cv.style.height = `${L.H * s}px`;
    r.style.width = `${L.W * s}px`; r.style.height = `${L.H * s}px`;
    r.classList.toggle("tall", !!L.fill);
    closeTag();
    // 席（前の段の左から、大事な人の順）
    const n = L.cols * L.rows, list = people.slice(0, n);
    RM.seats = list.map((p, i) => ({ n: p, r: Math.floor(i / L.cols), c: i % L.cols, x: L.x0 + (i % L.cols) * L.dx, y: L.y0 + Math.floor(i / L.cols) * L.dy }));
    // 重ねる物（顔・名前・押せる所）を作り直す
    for (const e of r.querySelectorAll(".yr-face, .yr-seat, .yr-seat-name, .yr-dev")) e.remove();
    const px = (v) => `${v * s}px`;
    for (const st of RM.seats) {
      const f = ctx.faceOf ? ctx.faceOf(st.n) : null;
      if (f) {
        const d = el("div", "yr-face"), size = 10 * s;
        d.style.left = px(st.x + 4); d.style.top = px(st.y - 17); d.style.width = d.style.height = `${size}px`;
        d.style.backgroundImage = `url(${f.url})`;
        d.style.backgroundSize = `${f.cols * size}px auto`;
        d.style.backgroundPosition = `-${(f.i % f.cols) * size}px -${Math.floor(f.i / f.cols) * size}px`;
        d.setAttribute("aria-hidden", "true");
        st.face = d;
        r.append(d);
      }
      const nm = el("div", "yr-seat-name", ctx.name(st.n));
      // スマホ（130）は、席の間いっぱいの幅で2段まで
      const nw = L.fill ? L.dx - 3 : 22;
      nm.style.left = px(st.x + 9 - nw / 2); nm.style.top = px(st.y + 1); nm.style.width = px(nw);
      nm.setAttribute("aria-hidden", "true");
      r.append(nm);
      const b = btn("yr-seat", "", (e) => { e.stopPropagation(); openTag(st); }, `${ctx.name(st.n)}（名前と黒板へ）`);
      b.dataset.id = st.n.id;
      b.style.left = px(st.x - 2); b.style.top = px(st.y - 19); b.style.width = px(22); b.style.height = px(26);
      st.btn = b;
      r.append(b);
    }
    const [dx, dy, dw, dh] = L.dev;
    const db = btn("yr-dev", "", (e) => { e.stopPropagation(); devTap(); }, `${ERA_NAME[RM.era]}（この年の曲を順に聴く）`);
    db.style.left = px(dx); db.style.top = px(dy); db.style.width = px(dw); db.style.height = px(dh + 6);
    r.append(db);
    paint(performance.now());
    syncMarks();
    loop();
    RM.ms = performance.now() - t0;
    RM.msMax = Math.max(RM.msMax, RM.ms);
  }
  // 絵を描く（t: 動きの時刻。曲がかかっていなければ止まった絵）
  function paint(t) {
    const L = RM.lay, s = RM.k, g = RM.cv.getContext("2d"), dpr = RM.cv.width / (L.W * s);
    g.setTransform(s * dpr, 0, 0, s * dpr, 0, 0);
    g.imageSmoothingEnabled = false;
    const R = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
    const O = (cx, cy, rx, ry, c) => { g.fillStyle = c; g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.fill(); };
    const moving = !!RM.playing && !reduce(), a = moving ? t / 260 : 0;
    // 壁・腰板・床
    R(0, 0, L.W, L.H, "#d9cca6"); R(0, 44, L.W, 4, "#b89d6a"); R(0, 48, L.W, L.H - 48, "#8e6c46");
    for (let x = 0; x < L.W; x += 16) R(x, 48, 1, L.H - 48, "#7e5e3b");
    // 黒板と年
    const [bx, by, bw, bh] = L.board;
    R(bx - 2, by - 2, bw + 4, bh + 4, "#6b4a2b"); R(bx, by, bw, bh, "#2f5b3f"); R(bx + 3, by + bh - 6, 10, 1, "#5f8a6f"); R(bx, by + bh + 2, bw, 2, "#8a6a45");
    R(bx + bw - 14, by + bh, 6, 2, "#f4f1e6");
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = "#f4f1e6";
    g.font = `700 ${Math.round(Math.min(bh * 0.7, bw / 4) * s * dpr)}px Yomogi, "Hiragino Maru Gothic ProN", sans-serif`;
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(`${RM.y}年`, (bx + bw / 2) * s * dpr, (by + bh / 2 + 1) * s * dpr);
    g.restore();
    // 前の机と、年代の機械
    const [dx, dy, dw, dh] = L.dev;
    R(dx - 2, dy + dh, dw + 4, 3, "#6b4a2b"); R(dx, dy + dh + 3, 2, 8, "#5a3a20"); R(dx + dw - 2, dy + dh + 3, 2, 8, "#5a3a20");
    device(RM.era, dx, dy, dw, dh, a, moving, R, O);
    // 席（机と、座っている人）
    const lit = RM.playing;
    for (const st of RM.seats) {
      const h = hashOf(st.n.id), kx = st.x + 4, ky = st.y - 17;
      const on = lit && st.n.id === lit;
      if (on) R(st.x - 2, st.y - 20, 22, 28, "rgba(255,217,90,.55)");
      R(kx - 1, st.y - 8, 12, 8, SHIRT[h % SHIRT.length]);
      R(kx, ky, 10, 10, SKIN[(h >> 3) % SKIN.length]);
      const hc = HAIR[(h >> 6) % HAIR.length];
      R(kx - 1, ky - 1, 12, 3, hc); R(kx - 1, ky + 2, 1, 4, hc); R(kx + 10, ky + 2, 1, 4, hc);
      if ((h >> 9) % 3 === 0) R(kx - 1, ky + 6, 1, 4, hc), R(kx + 10, ky + 6, 1, 4, hc);
      R(kx + 2, ky + 5, 2, 2, "#2b1d14"); R(kx + 6, ky + 5, 2, 2, "#2b1d14");
      if (st.face) st.face.classList.toggle("on", !!on);
    }
    for (let i = 0; i < L.cols * L.rows; i++) {
      const x = L.x0 + (i % L.cols) * L.dx, y = L.y0 + Math.floor(i / L.cols) * L.dy;
      R(x - 1, y, 20, 6, "#c9935a"); R(x - 1, y, 20, 1, "#dcab70"); R(x, y + 6, 2, 6, "#6b4a2b"); R(x + 16, y + 6, 2, 6, "#6b4a2b");
    }
  }
  // 年代の機械。a は回る角度（曲がかかっていないときは 0）
  function device(era, x, y, w, h, a, moving, R, O) {
    const b = y + h; // 机の上
    const spinDot = (cx, cy, rx, ry, c) => { O(cx + Math.cos(a) * rx * 0.6, cy + Math.sin(a) * ry * 0.6, 1, 0.8, c); };
    const reel = (cx, cy, r) => { O(cx, cy, r, r, "#d8d2bd"); O(cx, cy, r * 0.45, r * 0.45, "#2b2b2b"); for (let k = 0; k < 3; k++) { const q = a * 1.6 + (k * Math.PI * 2) / 3; R(Math.round(cx + Math.cos(q) * r * 0.75), Math.round(cy + Math.sin(q) * r * 0.75), 1, 1, "#2b2b2b"); } };
    const bars = (x0, y0, n, hh, c) => { for (let k = 0; k < n; k++) { const v = moving ? Math.round((Math.sin(a * 2.3 + k * 1.7) * 0.5 + 0.5) * (hh - 1)) + 1 : Math.max(1, Math.round(hh / 3)); R(x0 + k * 2, y0 + hh - v, 1, v, c); } };
    const sp = (x0, y0, ww, hh, wood) => { R(x0, y0, ww, hh, wood); const cx = x0 + ww / 2, r = Math.min(ww, hh / 2) * 0.36; const p = moving ? Math.sin(a * 3) * 0.3 : 0; O(cx, y0 + hh * 0.3, r, r, "#1d1d1d"); O(cx, y0 + hh * 0.72, r + p, r + p, "#1d1d1d"); O(cx, y0 + hh * 0.72, r * 0.35, r * 0.35, "#555"); };
    const wide = w > 50;
    if (era === "gramo") {
      // ラッパのついた蓄音機（左）とラジオ（右）
      const gx = x + 2;
      R(gx, b - 9, 16, 9, "#7a4a22"); R(gx, b - 9, 16, 1, "#9a6a3a");
      O(gx + 8, b - 10, 7, 1.6, "#1d1d1d"); spinDot(gx + 8, b - 10, 7, 1.6, "#d8d2bd");
      R(gx + 12, b - 16, 2, 6, "#c9a24a");
      g2poly([[gx + 12, b - 16], [gx + 14, b - 17], [gx + 23, b - 24], [gx + 29, b - 20], [gx + 15, b - 14]], "#d8a33a", R);
      O(gx + 26, b - 22, 3.5, 3.5, "#b8862a");
      const rx = wide ? x + w - 26 : x + w - 12, rw = wide ? 24 : 12;
      R(rx, b - 14, rw, 14, "#8a5a2a"); R(rx + 1, b - 13, rw - 2, 7, "#d8c79a");
      for (let k = 0; k < rw - 4; k += 2) R(rx + 2 + k, b - 12, 1, 5, "#8a5a2a");
      O(rx + rw / 2, b - 3, 1.5, 1.5, "#2b2b2b");
      if (moving) R(rx + rw - 3, b - 4, 1, 1, "#ffd95a");
    } else if (era === "portable") {
      // ふたを開けたポータブルのレコードプレーヤー
      const px = x + (wide ? w / 2 - 14 : 2), pw = 28;
      R(px, b - 22, pw, 10, "#8a2a24"); R(px + 2, b - 20, pw - 4, 6, "#a8443a");
      R(px, b - 12, pw, 12, "#c0392b"); R(px, b - 12, pw, 1, "#e06050"); R(px + 2, b - 4, pw - 4, 2, "#8a2a24");
      O(px + 11, b - 8, 8, 2.4, "#1d1d1d"); O(px + 11, b - 8, 2.2, 0.8, "#f3d86b"); spinDot(px + 11, b - 8, 8, 2.4, "#d8d2bd");
      R(px + 22, b - 11, 1, 4, "#d8d2bd"); R(px + 19, b - 8, 4, 1, "#d8d2bd");
    } else if (era === "stereo") {
      // コンポ（3段）と大きなスピーカー
      const sw = wide ? 14 : 8, cx = x + sw + 2, cw = w - 2 * sw - 4;
      sp(x, b - 24, sw, 24, "#4a3020"); sp(x + w - sw, b - 24, sw, 24, "#4a3020");
      for (let k = 0; k < 3; k++) { R(cx, b - 8 - k * 8, cw, 7, "#b8b8b0"); R(cx, b - 8 - k * 8, cw, 1, "#d8d8d0"); }
      R(cx + 2, b - 22, cw - 4, 3, "#1d2b3a"); bars(cx + 3, b - 22, Math.floor((cw - 6) / 2), 3, "#6fd0ff");
      R(cx + 2, b - 14, cw - 8, 3, "#2b2b2b"); if (moving) { reelMini(cx + 4, b - 13, a, R); reelMini(cx + cw - 10, b - 13, a, R); }
      O(cx + cw - 3, b - 4, 1.5, 1.5, "#2b2b2b"); O(cx + 4, b - 4, 1.5, 1.5, "#2b2b2b");
    } else if (era === "boombox") {
      // ラジカセ（取っ手・2つのスピーカー・まん中にカセット）
      const bw = wide ? 44 : 30, bx = x + (w - bw) / 2;
      R(bx + 6, b - 20, bw - 12, 2, "#3a3a3a"); R(bx + 6, b - 20, 2, 4, "#3a3a3a"); R(bx + bw - 8, b - 20, 2, 4, "#3a3a3a");
      R(bx, b - 16, bw, 16, "#4a4a4a"); R(bx, b - 16, bw, 1, "#6a6a6a");
      const r = wide ? 6 : 4.5, p = moving ? Math.sin(a * 3) * 0.4 : 0;
      O(bx + r + 2, b - 8, r + p, r + p, "#1d1d1d"); O(bx + bw - r - 2, b - 8, r + p, r + p, "#1d1d1d");
      O(bx + r + 2, b - 8, r * 0.35, r * 0.35, "#777"); O(bx + bw - r - 2, b - 8, r * 0.35, r * 0.35, "#777");
      const cx = bx + bw / 2 - 6;
      R(cx, b - 13, 12, 7, "#d8d2bd"); R(cx + 1, b - 12, 10, 5, "#2b2b2b");
      reel(cx + 3.5, b - 9.5, 1.8); reel(cx + 8.5, b - 9.5, 1.8);
      R(cx, b - 4, 12, 2, "#2b2b2b");
    } else if (era === "cd") {
      // CDラジカセ（丸いふたが上。2つのスピーカー）
      const bw = wide ? 44 : 30, bx = x + (w - bw) / 2;
      R(bx, b - 15, bw, 15, "#c8c8d0"); R(bx, b - 15, bw, 1, "#e8e8f0");
      const r = wide ? 5.5 : 4;
      O(bx + r + 2, b - 7, r, r, "#3a3a4a"); O(bx + bw - r - 2, b - 7, r, r, "#3a3a4a");
      O(bx + bw / 2, b - 15, 6, 1.6, "#9a9aa8"); O(bx + bw / 2, b - 15, 5, 1.2, "#dcdce8");
      spinDot(bx + bw / 2, b - 15, 5, 1.2, "#6fb0ff");
      R(bx + bw / 2 - 5, b - 9, 10, 3, "#1d2b3a"); bars(bx + bw / 2 - 4, b - 9, 4, 3, "#6fd0ff");
    } else if (era === "pc") {
      // パソコン（ふたを開けた形）と、白い小さな音楽プレーヤーと白いイヤホン
      const lw = wide ? 28 : 20, lx = x + 2;
      R(lx, b - 18, lw, 14, "#3a3a44"); R(lx + 1, b - 17, lw - 2, 11, "#1d2b3a"); bars(lx + 3, b - 12, Math.floor((lw - 6) / 2), 5, "#8fe0a0");
      R(lx - 2, b - 4, lw + 4, 3, "#9a9aa8"); R(lx - 2, b - 1, lw + 4, 1, "#6a6a78");
      const mx = lx + lw + (wide ? 10 : 4);
      R(mx, b - 11, 6, 10, "#f4f4f0"); R(mx + 1, b - 10, 4, 3, "#9ab0c8"); O(mx + 3, b - 4, 1.6, 1.6, "#d8d8d0");
      R(mx + 3, b - 14, 1, 3, "#f4f4f0"); R(mx + 1, b - 16, 1, 2, "#f4f4f0"); R(mx + 5, b - 16, 1, 2, "#f4f4f0"); R(mx + 1, b - 14, 5, 1, "#f4f4f0");
      if (moving && Math.sin(a * 2) > 0) R(mx + 6, b - 17, 1, 1, "#ffd95a");
    } else {
      // スマホと小さなスピーカー
      const fx = x + (wide ? w / 2 - 14 : 3);
      R(fx, b - 15, 8, 15, "#1d1d22"); R(fx + 1, b - 14, 6, 12, "#2f4f7a"); bars(fx + 2, b - 7, 3, 4, "#8fe0ff");
      const sx = fx + (wide ? 18 : 14), sw2 = 12, p = moving ? Math.sin(a * 3) * 0.5 : 0;
      R(sx, b - 11, sw2, 11, "#3a3a44"); R(sx, b - 11, sw2, 1, "#5a5a66");
      O(sx + sw2 / 2, b - 5.5, 3.5 + p, 3.5 + p, "#1d1d22");
      for (let k = 0; k < 3; k++) R(sx + 3 + k * 3, b - 9, 1, 1, "#777");
    }
  }
  function reelMini(x, y, a, R) { R(x + Math.round(Math.cos(a * 1.6)), y + Math.round(Math.sin(a * 1.6)), 1, 1, "#d8d2bd"); }
  function g2poly(pts, c, R) { const g = RM.cv.getContext("2d"); g.fillStyle = c; g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); }
  // 曲がかかっている間だけ動かす（1秒に12回ほど。動きを減らす設定の端末では動かさない）
  function loop() {
    const st = window.RoomPlayer && window.RoomPlayer._state ? window.RoomPlayer._state() : null;
    const id = st && st.state === "playing" && st.song ? st.song.artist_id || "-" : "";
    const changed = id !== RM.playing;
    RM.playing = id;
    if (changed && RM.cv) paint(performance.now());
    if (!id || reduce() || !V || V.hidden) { if (RM.raf) cancelAnimationFrame(RM.raf); RM.raf = 0; return; }
    if (RM.raf) return;
    const step = (t) => {
      RM.raf = 0;
      if (!RM.playing || !V || V.hidden) return;
      if (t - RM.last > 80) { RM.last = t; paint(t); }
      RM.raf = requestAnimationFrame(step);
    };
    RM.raf = requestAnimationFrame(step);
  }
  async function devTap() {
    const b = IX && IX.Y.get(RM.y), can = b ? b.songs.filter((s) => s.v && !blocked(s.v)) : [];
    if (can.length) { play(can, 0, false); return; }
    if (window.Touch && window.Touch.say) { const d = RM.el.querySelector(".yr-dev"); window.Touch.say(RM.el, d.offsetLeft + d.offsetWidth / 2, d.offsetTop, "この年の曲は、まだありません"); }
  }
  // 名札（今の教室と同じ: 顔・名前・年・最初のアルバム、「この人を中心に黒板を見る」「▶ 1曲聴く」）
  function openTag(st) {
    closeTag();
    const n = st.n, t = el("div", "yr-tag");
    t.setAttribute("role", "dialog");
    t.setAttribute("aria-label", `${ctx.name(n)}の名札`);
    const head = el("div", "yr-tag-head");
    const album = (n.albums || []).filter((a) => a.t && a.y).sort((p, q) => String(p.y).localeCompare(String(q.y)))[0];
    const txt = el("div", "yr-tag-txt");
    txt.append(el("b", "", ctx.name(n)), el("small", "", [ctx.since ? ctx.since(n) : "", album ? `『${album.t}』` : ""].filter(Boolean).join(" ")));
    head.append(ctx.face(n, 56), txt);
    const go = btn("btn yr-tag-go", "この人を中心に黒板を見る", () => ctx.go(n));
    t.append(head, go);
    t.addEventListener("click", (e) => e.stopPropagation()); // 名札の中を押しても、絵を押したことにしない（名札を閉じない）
    RM.el.append(t);
    RM.tag = t;
    placeTag(st);
    if (window.Touch && window.Touch.closeX) window.Touch.closeX(t, closeTag);
    // 1曲（この年の画面の中でかける。かけられる曲があるときだけ）
    ctx.rp().then((R) => (R ? R.pick(n.id, (n.rooms || [])[0], n.name).then((song) => [R, song]) : [null, null])).then(([R, song]) => {
      if (!R || RM.tag !== t || !song) return;
      const one = btn("btn yr-tag-listen", "▶ 1曲聴く", () => { R.start(`♡year${S.y}`, `${S.y}年`, [{ ...song, artist: ctx.name(n), artist_id: n.id }], 0, n.id, null, "year"); clearInterval(T); T = setInterval(glow, 300); closeTag(); }, `${ctx.name(n)}の「${song.title || "曲"}」を聴く`);
      t.insertBefore(one, go);
      placeTag(st);
    });
    t.querySelector("button").focus({ preventScroll: true });
  }
  function placeTag(st) {
    const t = RM.tag, s = RM.s, W = RM.el.clientWidth;
    if (!t) return;
    const w = t.offsetWidth, h = t.offsetHeight, cx = (st.x + 9) * s;
    t.style.left = `${Math.max(0, Math.min(W - w, cx - w / 2))}px`;
    const top = (st.y - 20) * s - h - 4;
    t.style.top = `${top >= -RM.el.offsetTop ? top : (st.y + 8) * s}px`;
  }
  function closeTag() { if (RM.tag) { RM.tag.remove(); RM.tag = null; } }
  // 押せる所の目印（docs/touch.js。今の教室と同じ: 人は「→ 名前と黒板へ」、物は「!」）
  function syncMarks(glowAll = false) {
    if (!window.Touch || !RM.el || !RM.el.isConnected) return;
    const rb = RM.el.getBoundingClientRect();
    const box = (e) => { const r = e.getBoundingClientRect(); return { x: r.left - rb.left, y: r.top - rb.top, w: r.width, h: r.height }; };
    const items = RM.seats.map((st) => ({ id: `p-${st.n.id}`, kind: "go", name: ctx.name(st.n), verb: "名前と黒板へ", box: box(st.btn), person: true }));
    const d = RM.el.querySelector(".yr-dev");
    if (d) items.push({ id: "dev", kind: "act", name: ERA_NAME[RM.era], verb: "この年の曲を聴く", box: box(d) });
    const avoid = [...RM.el.querySelectorAll(".yr-face, .yr-seat-name")].map(box);
    window.Touch.sync(RM.el, items, { avoid, glow: glowAll, seq: glowAll });
  }

  function show(c, y) {
    ctx = c;
    const v = view();
    v.hidden = false;
    S.more = { p: PEOPLE, s: SONGS, a: ALBUMS };
    S.y = 0;
    RM.y = null; RM.lastGo = 0;
    draw(y);
    v.scrollTop = 0;
    // 別の画面から戻ったとき、この年の曲がかかっていれば光らせ続ける
    if (window.RoomPlayer && window.RoomPlayer._state && window.RoomPlayer._state().state !== "idle") { clearInterval(T); T = setInterval(glow, 300); }
  }
  function hide() { if (V) V.hidden = true; closeTag(); if (RM.raf) { cancelAnimationFrame(RM.raf); RM.raf = 0; } }
  window.YearView = { show, hide, build, _state: () => ({ y: S.y, ms: S.ms, min: S.ui ? S.ui.min : 0, max: S.ui ? S.ui.max : 0, room: { y: RM.y, ms: RM.ms, max: RM.msMax, era: RM.era, seats: RM.seats.map((x) => x.n.id), lay: RM.lay === LAY.wide ? "wide" : "tall", playing: RM.playing } }), _index: () => IX };
})();
