/* 音楽の学校 — 黒板の樹形図
 * データ: data/graph.json と、あとから足す data/graph_more.json（scripts/build.py が作る。指示書 077）
 * 画面: #/ → 廊下, #/room/<教室>/<中心のアーティストID> → 教室
 */
(() => {
  "use strict";

  const SVGNS = "http://www.w3.org/2000/svg";
  const TYPES = {
    influence: { label: "影響（A → B は A が B に影響）", color: "#f4f1e6", dash: "" },
    similar: { label: "似ている（聴き手が重なる）", color: "#f3d86b", dash: "10 7" },
    member: { label: "メンバー・在籍", color: "#f4a7b9", dash: "2 6" },
    other: { label: "その他（共演など）", color: "#9fd3f0", dash: "14 5 3 5" },
    // 音楽室だけ（指示書 010）: 名手でない人をはさんだ影響。「○○を通じて」
    via: { label: "名手でない人を通じた影響（薄い線）", color: "#b9b4a4", dash: "3 5", music: true },
  };
  // 音楽室の楽器（指示書 010。data/canon_players.csv の instrument 欄と同じ id）
  const INSTS = [["guitar", "ギター"], ["bass", "ベース"], ["drums", "ドラム"], ["keys", "鍵盤"], ["vocal", "ボーカル"], ["wind", "管楽器"]];
  const instName = (id) => (INSTS.find((x) => x[0] === id) || [id, id])[1];
  const MIN_ROOM = 12; // これより少ない教室は「準備中」
  // 長い文の字の大きさと書体（指示書 105）。端末に覚えたものを、開いたらすぐ効かせる。選ぶボタンは reading.js（長い文の画面を開くときに読む）
  try { const p = JSON.parse(localStorage.getItem("read.text") || "{}") || {}; const d = document.documentElement.dataset; if (p.s === "s" || p.s === "l") d.rs = p.s; if (p.f === "goth") d.rf = p.f; } catch (_) { /* 今の字のまま */ }
  let readingP = null;
  const readingUi = (kind) => {
    readingP = readingP || window.loadFresh("reading.js").then((code) => { const sc = document.createElement("script"); sc.textContent = `${code}\n//# sourceURL=reading.js`; document.body.append(sc); }).catch(() => { readingP = null; });
    readingP.then(() => window.Reading && window.Reading.attach(kind));
  };

  const state = {
    data: null,
    byId: new Map(),
    adj: new Map(),
    room: "rock",
    center: null,
    selected: null,
    expanded: new Set(),
    types: new Set(Object.keys(TYPES)),
    pos: new Map(), // 今の表示位置
    view: { x: 0, y: 0, k: 1 },
    ppy: { v: 70, h: 80 }, // 1年あたりの長さ（縦・横）
    faces: null,
  };

  // 端末への保存（localStorage）。使えない端末やプライベートモードでも黒板が止まらないよう、失敗は黙って無視する
  const store = {
    get(k) { try { return window.localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) { try { window.localStorage.setItem(k, v); return true; } catch (_) { return false; } },
    del(k) { try { window.localStorage.removeItem(k); } catch (_) { /* ignore */ } },
  };
  const $ = (s) => document.querySelector(s);
  // 前の ID（別名）なら今の ID に、そうでなければそのまま（指示書 037）
  const canonId = (id) => (state.alias && state.alias.get(id)) || id;
  // 押した結果を言葉でも出す（指示書 023。docs/touch.js）
  const note = (t, sec) => { if (window.Touch) window.Touch.note(t, sec); };
  const el = (tag, attrs = {}, parent) => {
    const e = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (parent) parent.appendChild(e);
    return e;
  };
  const h = (tag, props = {}, ...children) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "class") e.className = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null) e.setAttribute(k, v);
    }
    for (const c of children.flat(Infinity)) if (c != null && c !== false) e.append(c);
    return e;
  };
  const isMobile = () => window.innerWidth < 640;
  // 日本版では日本語の名前で表示する
  const dispName = (n) => (state.edition === "jp" && n.ja ? n.ja : n.name);
  // 読み込みの途中（state.data がまだない）に呼ばれても落ちないようにする
  const roomName = (id) => (((state.data && state.data.rooms) || []).find((r) => r.id === id) || {}).name || id;
  const inRoom = (n, room = state.room) => n.rooms.includes(room);

  // ---------------------------------------------------------------- データ
  // 文字列から短い版番号を作る（FNV-1a）
  function hashText(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(36);
  }
  // 写真の絵の名前は、中身から決めてある（faces.json の names。指示書 132）。変わっていない絵は、更新のあとも同じ名前なので読み直さない。
  // names のない前の形の faces.json のときは、今までどおり faces.json の中身から作った版番号を付ける
  const faceSheet = (sheet) => { const F = state.faces, n = F && F.names && F.names[String(sheet)]; return n ? `img/${n}` : `img/faces-${sheet}.jpg${F && F.v ? `?v=${F.v}` : ""}`; };
  // graph.json の形 2（指示書 004。scripts/build.py の compact_edges）を、元の形のつながりに戻す。元の形はそのまま
  function expandGraph(g) {
    if (!g || g.format !== 2) return g;
    // id と同じ mbid は、読む量を減らすため graph.json に書いていない（scripts/build.py）。ここで戻す
    for (const n of g.nodes) if (!n.mbid && /^[0-9a-f]{8}-/.test(n.id)) n.mbid = n.id;
    const ids = g.nodes.map((n) => n.id);
    const srcs = g.srcs.map(([label, url]) => ({ label, url }));
    const edges = new Array(g.edges.length);
    for (let k = 0; k < g.edges.length; k++) {
      const r = g.edges[k];
      const e = { s: ids[r[0]], t: ids[r[1]], type: g.edge_types[r[2]], w: r[3], src: r[4].map((i) => srcs[i]) };
      if (r[5]) e.dir = 1;
      if (r[6]) Object.assign(e, r[6]);
      edges[k] = e;
    }
    const out = { ...g, edges };
    delete out.srcs; delete out.edge_types; delete out.format;
    return out;
  }
  // 指示書 077: 黒板の最初の表示に使わない項目（アルバムの2枚目から・wiki の住所・ジャンル）は data/graph_more.json に分けてある
  // （scripts/build.py と scripts/ids.py の split_more）。graph.json の more にファイルの名前と版があり、ensureMore で読んで足す。
  // 解説・進路相談室・学校の中は、足し終わるのを待つか、届いたら出し直す。more のない graph.json（分ける前の形）は、そのまま全部ある
  let morePromise = null;
  function ensureMore() {
    const m = state.moreInfo;
    if (!m) return Promise.resolve(true);
    if (morePromise) return morePromise;
    morePromise = (async () => {
      try {
        const r = await fetch(`data/${m.file || "graph_more.json"}?v=${encodeURIComponent(m.v)}`, { cache: "no-cache" });
        if (!r.ok) throw new Error(String(r.status));
        const b = await r.json();
        // 別の回のファイル（版がちがう・人の数がちがう）は混ぜない
        if (b.v !== m.v || !Array.isArray(b.rows) || b.rows.length !== state.all.nodes.length) throw new Error("版がちがう");
        mergeMore(b.rows);
        state.moreInfo = null;
        window.dispatchEvent(new Event("graph-more"));
        return true;
      } catch (_) {
        morePromise = null; // あとでもう一度
        state.moreFailed = true; // 待たずに、ある分で動く
        return false;
      }
    })();
    return morePromise;
  }
  function mergeMore(rows) {
    const byId = new Map();
    state.all.nodes.forEach((n, i) => {
      const row = rows[i];
      if (row) {
        const [rest, wiki, genres] = row;
        if (rest) n.albums = (n.albums || []).concat(rest);
        if (wiki) n.wiki = wiki;
        if (genres !== 0) n.genres = genres;
      }
      byId.set(n.id, n);
    });
    // 今の黒板のデータは、人を写したもの（applyEdition）。同じ人に足す。音楽室の年など（music）で上書きした欄はそのまま
    for (const d of (state.data && state.data.nodes) || []) {
      const n = byId.get(d.id);
      if (!n || n === d) continue;
      if (!(d.music && d.music.albums)) d.albums = n.albums;
      if (!(d.music && d.music.wiki)) d.wiki = n.wiki;
      d.genres = n.genres || [];
    }
  }
  async function load() {
    const res = await fetch("data/graph.json", { cache: "no-cache" });
    if (state.yieldFirst) { await state.yieldFirst; state.yieldFirst = null; }
    const all = expandGraph(await res.json());
    state.moreInfo = all.more && all.more.v ? all.more : null;
    delete all.more;
    if (state.moreInfo) for (const n of all.nodes) if (!n.genres) n.genres = [];
    // 人の別名（alt。指示書 037）: データの作り直しで ID が変わった人の、前の ID → 今の ID。
    // ♥・足あと・共有した URL・リクエスト済みの確かめで、前の ID も同じ人として扱う
    state.alias = new Map();
    { const ids = new Set(all.nodes.map((n) => n.id));
      for (const n of all.nodes) for (const a of n.alt || []) if (!ids.has(a) && !state.alias.has(a)) state.alias.set(a, n.id); }
    // 音楽室のためだけに集めた名手（music_only）は、世界と日本の学校には出さない（指示書 010）
    state.all = all;
    state.full = all.nodes.some((n) => n.music_only) || all.edges.some((e) => e.music_only)
      ? { ...all, nodes: all.nodes.filter((n) => !n.music_only), edges: all.edges.filter((e) => !e.music_only) } : all;
    // 先生（teachers.json）と、特別授業がある先生（lessons/index.json）。なくても動くように
    const [tch, les] = await Promise.all([
      fetch("data/teachers.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch("data/lessons/index.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
    ]);
    // 先生の ID が前の ID（別名 alt）でも、今の ID の人にする（指示書 037）
    if (tch) for (const ed of ["world", "jp"]) if (tch[ed]) for (const k of Object.keys(tch[ed])) tch[ed][k] = canonId(tch[ed][k]);
    state.full.teachers = tch;
    // 前の ID（別名）で書いた授業も、今の ID の先生の授業にする（指示書 080。同じ人が両方の学校の先生でも、授業は1つ）
    state.full.lessons = [...new Set(((les && les.ids) || []).map(canonId))];
    state.full.lessonCounts = Object.fromEntries(Object.entries((les && les.counts) || {}).map(([k, v]) => [canonId(k), v]));
    applyEdition(editionOf(location.hash));
    // 写真はなくても動くように
    try {
      const f = await fetch("data/faces.json", { cache: "no-cache" });
      if (f.ok) {
        const text = await f.text();
        state.faces = JSON.parse(text);
        // 写真のシートは faces.json と一緒に作り直される。faces.json の中身から版番号を作って
        // 画像のアドレスに付け、ブラウザに残った古いシートで別人の顔が出ないようにする
        state.faces.v = hashText(text);
        if (!state.faces.files) state.faces.files = {}; // 出典は faces_credits.json から、あとで（指示書 073）
      }
    } catch (_) { /* 写真なし */ }
    // ウンチク（Wikipedia の要約）は、解説を初めて開くときに読み込む（指示書 004。loadAbout）
  }

  // ---------------------------------------------------------------- 世界版と日本版
  // 日本版（#/jp/...）は日本のアーティストだけで学校を作る
  // 音楽室（#/music/...。指示書 010）も、楽器を教室にした学校として作る
  const editionOf = (hash) => (/^#\/jp(\/|$)/.test(hash || "") ? "jp" : /^#\/music(\/|$)/.test(hash || "") ? "music" : "world");
  // その人の教室の URL。今の学校（音楽室も）にいればその中で、いなければその人の学校で開く
  const homeOf = (n) => `#${schools().worldIds.has(n.id) ? "" : "/jp"}/room/${n.rooms[0]}/${encodeURIComponent(n.id)}`;
  const roomHash = (n) => (state.byId.has(n.id) ? H(`/room/${state.byId.get(n.id).rooms[0]}/${encodeURIComponent(n.id)}`) : homeOf(n));
  const schoolName = (n) => (schools().worldIds.has(n.id) ? "世界" : "日本"); // その人の学校
  const H = (path) => {
    if (state.edition === "music") {
      const m = path.match(/^\/room\/(.*)$/);
      return m ? `#/music/${m[1]}` : path === "/" ? "#/music/" : `#${path}`;
    }
    return (state.edition === "jp" ? "#/jp" : "#") + path;
  };
  // 名手の学校: 楽器を教室に、名手だけを並べる。教室ごとの色は、その人の本来の教室（ジャンル）で分ける
  const genreName = (id) => ((state.full.rooms || []).find((r) => r.id === id) || {}).name || id;
  function musicData() {
    const all = state.all;
    const groom = (n) => (n.rooms && n.rooms[0]) || "other";
    const players = all.nodes.filter((n) => n.inst && n.inst.length);
    const g = state.musicGenre || "";
    const sel = players.filter((n) => !g || groom(n) === g);
    const ids = new Set(sel.map((n) => n.id));
    const byId = new Map(all.nodes.map((n) => [n.id, n]));
    const edges = all.edges.filter((e) => e.type !== "member" && ids.has(e.s) && ids.has(e.t));
    // 名手どうしが、名手でない人をはさんで影響でつながる（A → X → B）とき、薄い線で「X を通じて」
    const direct = new Set(edges.map((e) => `${e.s}|${e.t}`));
    const out = new Map();
    for (const e of all.edges) if (e.type === "influence") { if (!out.has(e.s)) out.set(e.s, []); out.get(e.s).push(e.t); }
    // 間の人は、名手でない人か、ほかの楽器の名手（その楽器の年表には出ないので、線だけ残す。指示書 040）
    const shareInst = (x, a, b) => { const xi = byId.get(x).inst || []; return xi.some((i) => byId.get(a).inst.includes(i) && byId.get(b).inst.includes(i)); };
    const via = new Map();
    for (const a of ids) {
      for (const x of out.get(a) || []) {
        if (!byId.has(x) || x === a) continue;
        for (const b of out.get(x) || []) {
          if (b === a || !ids.has(b) || direct.has(`${a}|${b}`) || direct.has(`${b}|${a}`)) continue;
          if (ids.has(x) && shareInst(x, a, b)) continue; // 同じ楽器の名手なら、その人の顔が黒板に出るので要らない
          const k = `${a}|${b}`, old = via.get(k);
          const score = (y) => (ids.has(y) ? 0 : 1e6) + (byId.get(y).pop || 0); // 名手でない人を先に
          if (!old || score(x) > score(old)) via.set(k, x);
        }
      }
    }
    const perNode = new Map();
    for (const [k, x] of via) {
      const [a, b] = k.split("|");
      if ((perNode.get(a) || 0) >= 8) continue;
      perNode.set(a, (perNode.get(a) || 0) + 1);
      const xn = byId.get(x);
      edges.push({ s: a, t: b, type: "via", w: 0.25, dir: 1, via: x, note: `${xn.name}を通じて`,
        src: (xn.qid ? [{ label: "Wikidata", url: `https://www.wikidata.org/wiki/${xn.qid}#P737` }] : []) });
    }
    const deg = new Map();
    for (const e of edges) { deg.set(e.s, (deg.get(e.s) || 0) + 1); deg.set(e.t, (deg.get(e.t) || 0) + 1); }
    // 名手でない人との直接のつながり。人を選んだときの左右の列にだけ出し、押すと教室の黒板へ移る（指示書 040）
    const fullIds = new Set(state.full.nodes.map((n) => n.id));
    const outside = outsideOf(all.edges, ids, fullIds);
    // music: 学校ではバンドのメンバーとしてだけ出ている名手の、音楽室で使う年など（scripts/build.py。指示書 037）
    const nodes = sel.map((n) => ({ ...n, ...(n.music || {}), rooms: n.inst.slice(), groom: groom(n), deg: deg.get(n.id) || 0 }));
    const rooms = INSTS.map(([id, name]) => ({ id, name, count: nodes.filter((n) => n.rooms.includes(id)).length }));
    const genres = {};
    for (const n of players) genres[groom(n)] = (genres[groom(n)] || 0) + 1;
    return { ...all, nodes, edges, rooms, genres, outside };
  }
  // 日本の学校と世界の学校に、だれがいるか（raijyo さん 2026-12-26「世界のポップの教室に akb48 とかはおかしい」）。
  // 日本の人は日本の学校だけ。世界の学校にいるのは、海外の人と、海外で活動する日本の人（abroad。scripts/build.py）。
  // abroad の人は、日本の人とのつながりもあれば両方の学校にいる
  function schools() {
    if (state.schools && state.schools.full === state.full) return state.schools;
    const full = state.full;
    const jp = new Set(full.nodes.filter((n) => n.jp).map((n) => n.id));
    const linked = new Set(full.edges.filter((e) => jp.has(e.s) && jp.has(e.t)).flatMap((e) => [e.s, e.t]));
    const jpIds = new Set(full.nodes.filter((n) => n.jp && (!n.abroad || linked.has(n.id) || n.asked)).map((n) => n.id));
    const worldIds = new Set(full.nodes.filter((n) => !n.jp || n.abroad).map((n) => n.id));
    return (state.schools = { full, jpIds, worldIds });
  }
  // 片方の学校だけのデータ。もう片方の学校の人との影響の線は outside に残し、人を選んだときの左右の列にドアとして出す
  function schoolData(ids) {
    const full = state.full;
    const edges = full.edges.filter((e) => ids.has(e.s) && ids.has(e.t));
    const deg = new Map();
    for (const e of edges) { deg.set(e.s, (deg.get(e.s) || 0) + 1); deg.set(e.t, (deg.get(e.t) || 0) + 1); }
    const nodes = full.nodes.filter((n) => ids.has(n.id)).map((n) => ({ ...n, deg: deg.get(n.id) || 0 }));
    const rooms = full.rooms.map((r) => ({ ...r, count: nodes.filter((n) => n.rooms.includes(r.id)).length }));
    return { ...full, nodes, edges, rooms, outside: outsideOf(full.edges, ids, new Set(full.nodes.map((n) => n.id))) };
  }
  function outsideOf(edges, ids, known) {
    const outside = new Map();
    for (const e of edges) {
      if (e.type !== "influence") continue;
      for (const [me, other, dir] of [[e.t, e.s, "in"], [e.s, e.t, "out"]]) {
        if (!ids.has(me) || ids.has(other) || !known.has(other)) continue;
        if (!outside.has(me)) outside.set(me, []);
        outside.get(me).push({ to: other, dir });
      }
    }
    return outside;
  }
  // 人の引き当てと、つながりの一覧
  function indexData(data) {
    const byId = new Map(), adj = new Map();
    for (const n of data.nodes) { byId.set(n.id, n); adj.set(n.id, []); }
    for (const e of data.edges) {
      if (!byId.has(e.s) || !byId.has(e.t)) continue;
      adj.get(e.s).push({ to: e.t, e });
      adj.get(e.t).push({ to: e.s, e });
    }
    for (const list of adj.values()) list.sort((a, b) => b.e.w - a.e.w);
    return { data, byId, adj };
  }
  // 世界と日本の両方の人がいるデータ（進路相談室と校内Newsの順番に使う。学校の教室は分けても、おすすめは分けない）
  function wide() {
    if (!state.wide || state.wide.data.full !== state.full) {
      state.wide = indexData({ ...state.full, edition: "world", full: state.full });
      state.wide.importance = importanceOf(state.wide, "world");
    }
    return state.wide;
  }
  function applyEdition(ed) {
    state.edition = ed;
    const full = state.full;
    const data = ed === "music" ? musicData() : schoolData(ed === "jp" ? schools().jpIds : schools().worldIds);
    // 学校の絵（school.js）にも、日本版かどうかを伝える。full は日直（指示書 021）がバンドのメンバーを探すのに使う
    const ix = indexData({ ...data, edition: ed, full });
    state.data = ix.data;
    state.byId = ix.byId;
    state.adj = ix.adj;
    state.importance = ed === "world" ? wide().importance : importanceOf(ix, ed);
    state.hasAreas = state.data.nodes.filter((n) => n.area).length > state.data.nodes.length * 0.2;
    const rb = $("#region-toggle");
    if (rb) rb.hidden = !state.hasAreas || ed === "jp";
    const cr = $("#classroom");
    if (cr) cr.classList.toggle("music", ed === "music");
    state.center = null;
    state.expanded.clear();
    state.lastRoom = null;
    const b = $("#school-edition");
    if (b) b.textContent = ed === "jp" ? "世界の棟へ行く" : "日本の棟へ行く"; // メニューの行（見出しにだけ絵文字。指示書 131）
  }

  // 本当に重要な人の順（ズームアウトしたとき残す順）。
  // 知名度（Wikipedia の言語版の数）× 影響を与えた数 × つながりの多さ。
  // バンドのメンバー個人は、バンドの方が有名ならバンドに譲る（例: フレディ・マーキュリーより Queen）
  function importanceOf({ data, byId, adj }, ed) {
    const infl = new Map();
    for (const e of data.edges) {
      if (e.type === "influence") infl.set(e.s, (infl.get(e.s) || 0) + 1);
    }
    const base = new Map();
    for (const n of data.nodes) {
      const f = 1 + Math.log2(1 + (infl.get(n.id) || 0));
      // 日本版は海外での知名度（言語版の数）に引っぱられないよう、国内のつながりを重く見る
      base.set(n.id, ed === "jp"
        ? Math.sqrt(n.pop || 5) * f * Math.pow(n.deg || 1, 0.7)
        : (n.pop || 5) * f * Math.log2(2 + (n.deg || 0)));
    }
    const out = new Map();
    for (const n of data.nodes) {
      let v = base.get(n.id);
      // 定番リスト（data/canon*.txt）に載っている人は底上げ。日本版はとくに強く
      // （日本版は国内のデータが薄い名盤バンドも残るよう、下駄もはかせる）
      if (n.canon) v = ed === "jp" ? (v + 50) * 6 : v * 1.5;
      // アーティスト's アーティストは知名度の割に大事なので、引いて見ても残るように底上げ
      if (n.aa) v *= 2.5;
      if (n.human) {
        for (const { to, e } of adj.get(n.id)) {
          const g = byId.get(to);
          if (e.type === "member" && g && !g.human && base.get(to) >= v * 0.6) { v *= 0.3; break; }
        }
      }
      out.set(n.id, v);
    }
    return out;
  }
  // ハートを付けた人は、引いて見たときも残りやすいように重要度を上げる
  const importance = (id) => ((state.importance && state.importance.get(id)) || 0) * (isHearted(id) ? 4 : 1);

  // ---------------------------------------------------------------- ハート
  // 気に入った人に付ける印。端末の中だけ（localStorage）に、人の ID と名前を一緒に残す。
  // データの更新で ID が変わったら、別名（alt。指示書 037）、名前の順で探し直す。世界の学校と日本の学校で同じものを使う
  const HEART_KEY = "hearts";
  state.hearts = []; // [{ id, name, ja }]（付けた順）
  state.heartIds = new Set(); // 今のデータで見つかった人の ID
  function isHearted(id) { return state.heartIds.has(id); }
  // 保存してある1件を、今のデータの人に結び付ける（ID → 別名 → 英語名 → 日本語名の順に探す）
  function resolveHeart(hrt) {
    const all = (state.full && state.full.nodes) || [];
    if (!state.fullById) state.fullById = new Map(all.map((n) => [n.id, n]));
    if (state.fullById.has(hrt.id)) return state.fullById.get(hrt.id);
    if (state.fullById.has(canonId(hrt.id))) return state.fullById.get(canonId(hrt.id)); // 前の ID（別名）で付けた ♥
    const norm = (x) => (x || "").trim().toLowerCase();
    return all.find((n) => hrt.name && norm(n.name) === norm(hrt.name))
      || all.find((n) => hrt.ja && norm(n.ja) === norm(hrt.ja)) || null;
  }
  // 書き出し・読み込み・保存に使う形。壊れたものは null
  function parseHearts(text) {
    try {
      const v = JSON.parse(text);
      const list = Array.isArray(v) ? v : v && Array.isArray(v.hearts) ? v.hearts : null;
      // 1件でも形の違うものが混ざっていたら、壊れた文字として扱う（今のハートは変えない）
      if (!list || !list.every((x) => x && typeof x === "object" && typeof x.id === "string" && x.id)) return null;
      return list
        .map((x) => ({ id: x.id, name: typeof x.name === "string" ? x.name : "", ja: typeof x.ja === "string" ? x.ja : "" }));
    } catch (_) { return null; }
  }
  const heartsText = () => JSON.stringify({ v: 1, hearts: state.hearts });
  function loadHearts() {
    const list = parseHearts(store.get(HEART_KEY) || "[]") || [];
    state.hearts = [];
    for (const x of list) addHeartEntry(x);
    refreshHeartIds();
  }
  function addHeartEntry(x) {
    const n = resolveHeart(x);
    // ID が変わっていたら、今の ID と名前に直して残す
    const entry = n ? { id: n.id, name: n.name || x.name, ja: n.ja || x.ja || "" } : x;
    if (!state.hearts.some((y) => y.id === entry.id)) state.hearts.push(entry);
  }
  function refreshHeartIds() {
    state.heartIds = new Set(state.hearts.map((x) => (resolveHeart(x) || {}).id).filter(Boolean));
  }
  function saveHearts() { store.set(HEART_KEY, heartsText()); }
  function toggleHeart(id) {
    if (isHearted(id)) state.hearts = state.hearts.filter((x) => (resolveHeart(x) || {}).id !== id);
    else {
      const n = (state.fullById && state.fullById.get(id)) || state.byId.get(id);
      if (!n) return;
      state.hearts.push({ id: n.id, name: n.name || "", ja: n.ja || "" });
    }
    saveHearts();
    refreshHeartIds();
    heartsChanged();
    const n = (state.fullById && state.fullById.get(id)) || state.byId.get(id);
    note(`${isHearted(id) ? "♥ を付けました" : "♡ ハートを外しました"}${n ? `: ${n.ja || n.name}` : ""}`);
  }
  // ハートが変わったら、写真の印・メニューと解説のボタン・一覧・人数をすぐそろえる
  function heartsChanged() {
    const nodes = $("#nodes");
    if (nodes) for (const g of nodes.children) if (g._t) updateNode(g, g._t);
    for (const b of document.querySelectorAll(".heart-toggle")) setHeartButton(b, b.dataset.id);
    const c = $("#hearts-count");
    if (c) c.textContent = state.heartIds.size ? String(state.heartIds.size) : "";
    if (!$("#hearts").hidden) fillHearts();
    state.packKey = null; // 引いて見たときに残る人を選び直す
    if (!$("#classroom").hidden) updateDetail();
  }
  function setHeartButton(b, id) {
    const on = isHearted(id);
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", on ? "true" : "false");
    const compact = b.classList.contains("compact");
    b.textContent = compact ? (on ? "♥" : "♡") : on ? "♥ ハートを外す" : "♡ ハートを付ける";
    if (compact) b.setAttribute("aria-label", on ? "ハートを外す" : "ハートを付ける");
  }
  function heartButton(id, cls) {
    const b = h("button", { class: `${cls} heart-toggle`, onclick: (ev) => { ev.stopPropagation(); toggleHeart(id); } });
    b.dataset.id = id;
    setHeartButton(b, id);
    return b;
  }
  // 一覧から人へ移る（今の学校にいない人は、その人の学校で開く）
  function goHeart(n) {
    $("#hearts").hidden = true;
    if (state.byId.has(n.id)) return go(inRoom(n) ? state.room : n.rooms[0], n.id);
    state.pendingSelect = true;
    location.hash = homeOf(n);
  }
  function fillHearts(message) {
    const box = $("#hearts-list");
    box.replaceChildren();
    if (!state.hearts.length) box.append(h("p", { class: "hearts-none" }, "まだありません。人を長押し（PC は右クリック）するか、解説の画面で「♡ ハートを付ける」を押すと、ここに並びます。"));
    for (const x of state.hearts) {
      const n = resolveHeart(x);
      const row = h("div", { class: "heart-row" });
      if (n) {
        const where = state.byId.has(n.id) ? roomName(n.rooms[0]) : `${schoolName(n)}の棟・${roomName(n.rooms[0])}`;
        row.append(h("button", { class: "heart-go", onclick: () => goHeart(n) }, h("b", {}, dispName(n)), h("small", {}, where)));
      } else {
        row.append(h("span", { class: "heart-go missing" }, h("b", {}, x.ja || x.name || x.id), h("small", {}, "今のデータに見つかりません")));
      }
      row.append(h("button", { class: "heart-del", title: "ハートを外す", "aria-label": `${x.ja || x.name}のハートを外す`,
        onclick: () => { state.hearts = state.hearts.filter((y) => y !== x); saveHearts(); refreshHeartIds(); heartsChanged(); } }, "×"));
      box.append(row);
    }
    $("#hearts-title").textContent = `♥ ハートを付けた人（${state.hearts.length}）`;
    const msg = $("#hearts-msg");
    msg.textContent = message || "";
  }
  function setupHearts() {
    loadHearts();
    const open = $("#hearts-open");
    const panel = $("#hearts");
    open.onclick = () => {
      panel.hidden = !panel.hidden;
      if (!panel.hidden) { $("#hearts-io").value = ""; fillHearts(); }
    };
    $("#hearts-close").onclick = () => (panel.hidden = true);
    $("#hearts-export").onclick = async () => {
      const io = $("#hearts-io");
      io.value = heartsText();
      io.select();
      let ok = false;
      try { if (navigator.clipboard) { await navigator.clipboard.writeText(io.value); ok = true; } } catch (_) { /* 貼り付け用に表示だけ */ }
      fillHearts(ok ? "コピーしました。もう一方の端末で「読み込む」に貼り付けてください" : "下の文字をコピーして、もう一方の端末で「読み込む」に貼り付けてください");
    };
    $("#hearts-import").onclick = () => {
      const io = $("#hearts-io");
      const list = parseHearts(io.value);
      if (!list) return fillHearts("読み込めませんでした。書き出した文字をそのまま貼り付けてください（今のハートはそのままです）");
      const before = state.hearts.length;
      for (const x of list) addHeartEntry(x);
      saveHearts();
      refreshHeartIds();
      heartsChanged();
      io.value = "";
      fillHearts(`${state.hearts.length - before}人を足しました`);
    };
    heartsChanged();
  }

  // ---------------------------------------------------------------- 廊下
  // 廊下はドット絵の学校。一覧で選ぶこともできる
  function showHallway() {
    $("#classroom").hidden = true;
    $("#hallway").hidden = true;
    $("#news").hidden = true;
    $("#lesson").hidden = true;
    document.title = "音楽の学校 — 音楽の系譜を黒板で";
    if (window.School && !state.listMode) {
      window.School.showCorridor(state.data, state.faces, state.lastRoom, (room, center) => go(room, center, false));
      // 職員室の「教室へ行く」から来たときは、その教室にすぐ入る
      if (state.enterRoom) { window.School.enterClassroom(state.enterRoom); state.enterRoom = null; }
      tourAtCorridor();
      setTimeout(() => { loadTravel(); }, 1500); // 学校の行き来の場面（069）は、廊下が出てから読んでおく
      return;
    }
    showList();
  }

  function showList() {
    if (window.School) window.School.hide();
    $("#news").hidden = true;
    $("#lesson").hidden = true;
    $("#hallway").hidden = false;
    document.title = "音楽の学校 — 音楽の系譜を黒板で";
    const doors = $("#doors");
    doors.replaceChildren();
    for (const r of state.data.rooms) {
      const open = r.count >= MIN_ROOM;
      doors.append(
        h("button", { class: "door", disabled: open ? null : "", onclick: () => go(r.id) },
          h("span", { class: "plate" }, r.name),
          h("span", { class: "window" }),
          h("span", { class: "knob" }),
          h("span", { class: "count" }, open ? `${r.count} 組` : "準備中"))
      );
    }
    const src = Object.entries(state.data.sources || {}).map(([k, v]) => `${k} ${v}`).join(" / ");
    $("#hallway-foot").innerHTML =
      `データ: <a href="https://www.wikidata.org/" target="_blank" rel="noopener">Wikidata</a>・` +
      `<a href="https://listenbrainz.org/" target="_blank" rel="noopener">ListenBrainz</a>・` +
      `<a href="https://musicbrainz.org/" target="_blank" rel="noopener">MusicBrainz</a>（CC0）と外部調査<br>` +
      `更新 ${state.data.generated}${src ? `（${src}）` : ""}`;
  }

  // ---------------------------------------------------------------- このサイトについて（指示書 051）
  // 初めて来た人に、何のサイトか・遊び方・線と年の見方・操作・データの出どころ・端末に残るものを書く。
  // 数はデータから数える。謎の答えとアイテムの場所は書かない。いちばん下に「リクエスト係の端末にする／やめる」
  function showAbout() {
    for (const id of ["#classroom", "#hallway", "#news", "#lesson"]) $(id).hidden = true;
    for (const id of ["#career", "#music"]) { const c = $(id); if (c) c.hidden = true; }
    if (window.School) window.School.hide();
    const box = $("#about");
    box.hidden = false;
    document.title = "この学校について — 音楽の学校";
    window.scrollTo({ top: 0 });
    $("#about-back").onclick = () => { location.hash = state.aboutBack || H("/"); };
    renderAbout();
  }
  function recordBox() {
    const box = h("div", { class: "rec-box" }, h("p", { class: "about-note" }, "準備しています…"));
    const mount = () => window.Record.mount(box, () => location.reload());
    if (window.Record) mount();
    else window.loadFresh("record.js").then((code) => { const sc = document.createElement("script"); sc.textContent = `${code}\n//# sourceURL=record.js`; document.body.append(sc); mount(); })
      .catch(() => box.replaceChildren(h("p", { class: "about-note" }, "いまは使えません。開き直してください。")));
    return box;
  }
  function renderAbout() {
    const body = $("#about-body");
    const full = state.full || state.data;
    const people = full.nodes.filter((n) => n.rooms && n.rooms.length);
    const jp = people.filter((n) => n.jp).length;
    const rooms = (state.data.rooms || []).filter((r) => r.count >= MIN_ROOM).length;
    const lines = full.edges ? full.edges.length : 0;
    const touch = pressKind === "touch" || (navigator.maxTouchPoints || 0) > 0; // 指で触れる端末なら、長押しを先に
    const a = (href, text) => h("a", { href, class: "about-link" }, text);
    const sec = (title, ...kids) => h("section", { class: "about-sec" }, h("h2", {}, title), ...kids);
    const li = (...kids) => h("li", {}, ...kids);
    const fmt = (x) => x.toLocaleString("ja-JP");
    const ops = touch
      ? [["押す", "人を選ぶ。線が出て、左右につながる人が並ぶ"], ["長押し", `${MENU_WORDS}のメニュー`], ["線や名前を押す", "その先の人へ進む"], ["2本の指で広げる・縮める", "黒板を大きく・小さく"]]
      : [["クリック", "人を選ぶ。線が出て、左右につながる人が並ぶ"], ["右クリック", `${MENU_WORDS}のメニュー`], ["線や名前をクリック", "その先の人へ進む"], ["ホイール", "黒板を大きく・小さく"]];
    const src = full.sources || state.data.sources || {};
    const on = !!(window.Requests && window.Requests.isOn());
    body.replaceChildren(
      // ツアーをいつでも見直せる（指示書 068）。項目（about-sec）の並びは変えない
      h("div", { class: "about-tour" }, h("button", { type: "button", class: "chip about-tour-btn", onclick: () => { location.hash = H("/tour"); } }, "🧭 ツアーを見る")),
      sec("何のサイト？",
        h("p", {}, `音楽の学校です。教室の黒板に、アーティストどうしのつながりが年表で描いてあります。気になる人から、影響を受けた人・与えた人をたどって、時代をさかのぼれます。`),
        h("p", { class: "about-count" }, `黒板にいるのは ${fmt(people.length)} 組（そのうち日本の棟に ${fmt(jp)} 組）、教室は ${rooms}、つながりの線は ${fmt(lines)} 本です。`)),
      // 謎解きがあることと始め方（指示書 061）。手掛かりのある場所、解き方、人の名前、校長室の中のことは書かない
      sec("開かずの校長室（謎解き）",
        h("p", {}, "この学校には謎解きがあります。職員棟の奥の校長室は鍵がかかっていて、校内に隠された手掛かりを集めて解くと入れます。"),
        h("p", {}, "第1章を解くと、続きがあります。"), // 指示書 065: 1文だけ。中身は書かない
        h("p", {}, "職員棟の奥の、校長室の扉から始まります。見つけた手掛かりは「📓 ノート」に書かれていきます。途中でやめても、続きから始められます。"),
        h("p", { class: "about-note" }, "解かなくても、教室、黒板、授業などは全部使えます。")),
      sec("遊び方",
        h("ul", { class: "about-list" },
          li(a("#/", "廊下"), "（", a("#/jp/", "日本の棟"), "もある）: 床を押すと歩きます。ドアを押すと教室へ。物や生徒を押すと、近づいて話したり調べたりします"),
          li(a("#/room/rock/", "教室と黒板"), ": 古いほど上（パソコンでは左）。人を押して、つながりをたどります"),
          li(a("#/staff/", "職員室"), ": 先生たちがいます。先生を押すと、教室や特別授業（名盤を1枚ずつ聴く授業）へ"),
          li(a("#/music/", "音楽室"), ": 楽器ごとの名手の年表"),
          li(a("#/career", "進路相談室"), ": 質問に答えると、次に聴く1枚をすすめます"),
          li(a("#/news", "校内News"), ": 来日公演とニュースの掲示板"),
          li("アイテムと謎解き: 学校の物を押すと、アイテムが見つかることがあります。持ち物から使うと、音楽のトリビアが分かります。謎解きの始まりも、学校のどこかにあります"))),
      sec("線と年の見方",
        h("ul", { class: "about-list" },
          li(h("b", {}, "影響"), ": 白い線。A → B は、A が B に影響を与えたこと"),
          li(h("b", {}, "似ている"), ": 黄色の点線。聴いている人が重なる"),
          li(h("b", {}, "同じバンド"), ": 桃色の点線。メンバー・在籍"),
          li("線が太いほど関係が深く、橙色の名前は別の教室の人です"),
          li("年は、最初のディスクが出た年です。レコードより前の作曲家は、活動を始めた年"))),
      sec(touch ? "操作（スマホ・タブレット）" : "操作（パソコン）",
        h("ul", { class: "about-list" }, ops.map(([k, v]) => li(h("b", {}, k), `: ${v}`))),
        h("p", { class: "about-note" }, touch ? `パソコンでは、長押しの代わりに右クリックで ${MENU_WORDS}が出ます。` : `スマホでは、右クリックの代わりに長押しで ${MENU_WORDS}が出ます。`)),
      sec("データと写真の出どころ",
        h("ul", { class: "about-list" },
          li("アーティストとつながり: ", h("a", { href: "https://www.wikidata.org/", target: "_blank", rel: "noopener" }, "Wikidata ↗"), "、",
            h("a", { href: "https://musicbrainz.org/", target: "_blank", rel: "noopener" }, "MusicBrainz ↗"), "（最初のディスクの年）、",
            h("a", { href: "https://listenbrainz.org/", target: "_blank", rel: "noopener" }, "ListenBrainz ↗"), "（よく聴かれているか）"),
          li("人の説明の文: ", h("a", { href: "https://ja.wikipedia.org/", target: "_blank", rel: "noopener" }, "Wikipedia ↗")),
          li("写真: ", h("a", { href: "https://commons.wikimedia.org/", target: "_blank", rel: "noopener" }, "Wikimedia Commons ↗"), "（写真から、撮影者とライセンスのページへ行けます）"),
          li("名言・トリビア・深い解説・校内News: それぞれに、もとの記事や本へのリンクがあります")),
        h("p", { class: "about-note" }, `データは自動で集めたものと、手で調べたものです。間違いがあるかもしれません。${Object.keys(src).length ? `更新: ${Object.entries(src).map(([k, v]) => `${k} ${v}`).join("、")}` : ""}`)),
      sec("この端末に残るもの",
        h("p", {}, "ハート、持ち物、謎解きの記録、読んだ解説の記録、リクエストの一覧は、この端末のブラウザの中だけに残ります。ほかの人には見えません。ブラウザのデータを消すと消えます。"),
        h("p", { class: "about-principal" }, "校長室の記録（気分の日記と、前に校長に教えた曲）も、この端末の中だけに残ります。謎解きを最初からにしても消えません（生徒手帳の「校長室の記録」で1枚ずつ消せます）。")),
      // 101: 中身は record.js
      sec("記録を移す",
        h("p", {}, "この端末の記録を1つのファイルにして、ほかの端末で読みこめます。ファイルはどこにも送りません。"),
        recordBox()),
      sec("リクエスト係",
        h("p", {}, "係の端末では、黒板にいない人をリクエストの候補に入れ、まとめて送れます。"),
        h("button", { class: "chip about-requester", type: "button", onclick: () => {
          if (!window.Requests) return;
          const next = !window.Requests.isOn();
          window.Requests.setOn(next);
          toast(next ? "この端末でリクエストできるようにしました" : "この端末のリクエストをやめました");
          renderAbout();
        } }, on ? "係をやめる" : "リクエスト係の端末にする")),
      debugSection(),
      // 不具合の記録（指示書 126）: いちばん下。窓は docs/logwin.js（押したときに読む）
      sec("不具合の記録",
        h("p", {}, "この端末で起きたエラーや、曲がかからなかったときの記録を見て、コピーできます。記録はこの端末の中だけにあり、どこにも送りません。"),
        h("button", { class: "chip about-log", type: "button", onclick: (e) => openLogWin(e.currentTarget) }, "不具合の記録")), // 入口の名前をそろえる（指示書 131）
    );
  }
  function openLogWin(from) { window.loadJS("logwin.js", "LogWin").then((W) => { if (W) W.open(from); }).catch(() => toast("記録の窓を読み込めませんでした")); }

  // ---------------------------------------------------------------- デバッグ（指示書 061・070）
  // 合言葉が合ったら、トリビアと謎解きのアイテムを全部持ち、トリビアも全部聞き、謎も全部解けた状態にする（070）。
  // 「謎だけ最初から」で始める前に戻し（デバッグは続く）、「全部そろえる」でまた全部にする。
  // 合言葉はリポジトリに書かない。docs/data/debug.json の照らし合わせの値（PBKDF2-HMAC-SHA256）とだけ比べる。
  // 入れる前の持ち物と記録は debug.backup に残し、「デバッグをやめる」で戻す
  const DEBUG_KEY = "debug.backup", DEBUG_KEYS = ["items.v1", "mystery.v1", "mystery2.v1", "school.grade", "posters.v1"];
  const debugOn = () => !!store.get(DEBUG_KEY);
  async function debugMatch(word) {
    const cfg = await fetch("data/debug.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (!cfg || !cfg.salt || !cfg.hash || !(window.crypto && crypto.subtle)) return false;
    const salt = new Uint8Array((cfg.salt.match(/../g) || []).map((x) => parseInt(x, 16)));
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(word).trim().normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: cfg.iterations || 300000, hash: "SHA-256" }, key, 256);
    return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("") === String(cfg.hash).toLowerCase();
  }
  const debugReady = () => !!(window.Items && window.Items.ready() && window.Mystery && window.Mystery.ready());
  function debugStart() {
    if (!debugReady()) return false;
    if (!debugOn()) store.set(DEBUG_KEY, JSON.stringify(Object.fromEntries(DEBUG_KEYS.map((k) => [k, store.get(k)]))));
    return debugFillAll();
  }
  // 全部そろえる（デバッグ中なら何度でも。入れる前の記録 debug.backup は変えない）
  function debugFillAll() {
    if (!debugReady() || !debugOn()) return false;
    state.quietGrade = true; // 学年のお祝いも出さない（お祝いはまとめて1回）
    window.Items.fillAll();
    window.Mystery.debugFill();
    // ポスター帳（指示書 072）も、今の学校の分を全部見たことにする
    if (window.School && window.School.posterAll && window.Find && window.Find.posterBook) {
      const book = window.Find.posterBook();
      for (const x of window.School.posterAll()) if (!book.seen[x.key]) book.seen[x.key] = Date.now();
      store.set(window.Find.posterKey, JSON.stringify(book));
    }
    gradeCheck();
    state.quietGrade = false;
    if (window.Touch && window.Touch.celebrate) window.Touch.celebrate({ text: "デバッグ: 全部そろえた", big: true });
    debugBadge(true);
    return true;
  }
  // 謎だけ最初から（070）: 持ち物と謎解きを始める前に戻す。デバッグは続き、学年や読んだ記録、ハート、校長室で書いたものはそのまま
  function debugClearAll() {
    if (!debugReady() || !debugOn()) return false;
    state.quietGrade = true;
    window.Items.clearAll();
    window.Mystery.debugClear();
    state.quietGrade = false;
    if (window.Mystery.close) window.Mystery.close();
    debugBadge(true);
    return true;
  }
  function debugStop() {
    let b = null;
    try { b = JSON.parse(store.get(DEBUG_KEY) || "null"); } catch (_) { b = null; }
    if (b) for (const k of DEBUG_KEYS) { if (b[k] == null) store.del(k); else store.set(k, b[k]); }
    store.del(DEBUG_KEY);
    location.reload(); // 持ち物と謎解きを、入れる前の記録から読み直す
  }
  // 「デバッグ中」の小さな印（どの画面にも出す）
  function debugBadge(redo) {
    let b = $("#debug-badge");
    if (!debugOn()) { if (b) b.remove(); return; }
    if (b && !redo) return;
    if (b) b.remove();
    const act = (cls, label, fn) => h("button", { type: "button", class: cls, onclick: (e) => { e.stopPropagation(); fn(); } }, label);
    b = h("div", { id: "debug-badge", class: "debug-badge", role: "status" }, h("span", {}, "🛠 デバッグ中"),
      act("debug-stop", "デバッグをやめる", debugStop),
      act("debug-clear", "謎だけ最初から", debugClearAll),
      act("debug-fill", "全部そろえる", debugFillAll));
    document.body.append(b);
  }
  function debugSection() {
    const box = h("section", { class: "about-sec about-debug" });
    const open = h("button", { type: "button", class: "about-debug-open" }, "デバッグ");
    open.onclick = () => {
      open.hidden = true;
      if (debugOn()) {
        box.append(h("button", { type: "button", class: "chip debug-stop", onclick: debugStop }, "デバッグをやめる"),
          h("button", { type: "button", class: "chip debug-clear", onclick: debugClearAll }, "謎だけ最初から"),
          h("button", { type: "button", class: "chip debug-fill", onclick: debugFillAll }, "全部そろえる"),
          h("button", { type: "button", class: "chip debug-log", onclick: (e) => openLogWin(e.currentTarget) }, "不具合の記録"));
        return;
      }
      // 合言葉は日本語。type="password" だと、スマホのキーボードが英数字だけになり日本語を打てない
      const inp = h("input", { type: "text", class: "debug-word", autocomplete: "off", autocapitalize: "off", spellcheck: "false", lang: "ja", placeholder: "合言葉", "aria-label": "合言葉" });
      const msg = h("p", { class: "about-note debug-msg", role: "status" });
      const go = h("button", { type: "submit", class: "chip debug-go" }, "入れる");
      const form = h("form", { class: "debug-form" }, inp, go);
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        go.disabled = true;
        msg.textContent = "確かめています…";
        const ok = await debugMatch(inp.value).catch(() => false);
        go.disabled = false;
        inp.value = "";
        if (!ok) { msg.textContent = "合言葉がちがいます"; return; }
        msg.textContent = debugStart() ? "全部のアイテムを入れ、謎も全部解けた状態にしました" : "まだ読み込み中です。少し待ってからもう一度";
      });
      box.append(form, msg);
      inp.focus();
    };
    box.append(open);
    return box;
  }

  // ---------------------------------------------------------------- 校内News（新聞。指示書 009・016）
  // docs/data/news.json（scripts/news.py が data/news/*.csv から作る）を読む。
  // 紙面: 一面（有名どころ）→ ジャンル面（教室ごとに「来日公演」と「ニュース」）。#/news/rock のように面ごとに開ける。
  // #/news/live は来日公演だけを日付順に（月と都市で絞れる）、#/news/archive はこれまでのニュースを月ごとに。
  // 終わった公演は、開いた日の日本時間で隠す。中止の公演も、元の日が過ぎるまでは印を付けて出す。ニュースは30日で紙面から外す
  const todayJST = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const WEEK = ["日", "月", "火", "水", "木", "金", "土"];
  function jpDate(s, withMonth = true) {
    const [y, m, d] = s.split("-").map(Number);
    const w = WEEK[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    return `${withMonth ? `${m}月` : ""}${d}日（${w}）`;
  }
  function dateRange(v) {
    if (!v.end_date || v.end_date === v.start_date) return jpDate(v.start_date);
    const sameMonth = v.end_date.slice(0, 7) === v.start_date.slice(0, 7);
    return `${jpDate(v.start_date)}〜${jpDate(v.end_date, !sameMonth)}`;
  }
  const NEWS_ROOMS = ["rock", "blues", "jazz", "soul", "hiphop", "pop", "electronic", "folk", "reggae", "classical"];
  const NEWS_KIND = { "新譜": "rel", "再結成・解散": "band", "受賞": "award", "ツアー": "tour", "インタビュー": "talk", "ゴシップ": "gossip", "訃報": "obit", "そのほか": "etc", "来日の知らせ": "live" };
  const NEWS_FIRST = "2026-12-24"; // 新聞になった最初の号の日（第1号）
  const NEWS_DAYS = 30; // ニュースは出来事の日から30日で紙面から外す
  const FAMOUS_TOP = 300; // 一面に出せる「有名どころ」: 黒板の重要度で上から300人（指示書 016）
  const dayDiff = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
  const nkey = (s) => (s || "").trim().toLowerCase().replace(/\s+/g, " ");
  const newsRoomName = (id) => { const r = (state.data.rooms || []).find((x) => x.id === id); return r ? r.name : "そのほか"; };
  async function showNews(page) {
    if (window.School) window.School.hide();
    $("#classroom").hidden = true;
    $("#hallway").hidden = true;
    $("#lesson").hidden = true;
    $("#news").hidden = false;
    document.title = "校内News — 音楽の学校の新聞";
    if (!state.news) {
      try {
        const p = fetch("data/news.json", { cache: "no-cache" });
        if (window.Touch) window.Touch.loading(p);
        const r = await p;
        state.news = r.ok ? await r.json() : { visits: [] };
      } catch (_) { state.news = { visits: [] }; }
      for (const k of ["visits", "articles", "big_acts"]) if (!Array.isArray(state.news[k])) state.news[k] = [];
      // 前の ID（別名 alt）で書いた行も、その人の行にする（指示書 037）
      for (const k of ["visits", "articles", "big_acts"]) for (const x of state.news[k]) if (x && x.artist_id) x.artist_id = canonId(x.artist_id);
      fillNewsFilters();
    }
    // 見た日（いちばん新しい記事の日）を端末に残す。廊下の掲示板の「NEW」はこれより新しい記事があるとき（指示書 050）
    const latest = state.news.articles.reduce((m, a) => (a.date > m ? a.date : m), "");
    try { if (latest) localStorage.setItem("news.seen", latest); } catch (_) { /* 残せなくてもよい */ }
    for (const e of document.querySelectorAll(".news-obj-new")) e.hidden = true;
    for (const e of document.querySelectorAll(".news-obj.fresh")) e.classList.remove("fresh");
    const pg = page || "front";
    if (state.newsPage !== pg) window.scrollTo({ top: 0 });
    state.newsPage = pg;
    renderNewsBand();
    renderNews();
  }
  const upcoming = () => {
    const today = todayJST();
    return state.news.visits.filter((v) => (v.end_date || v.start_date) >= today);
  };
  const newsNode = (id) => {
    if (!state.fullById) state.fullById = new Map(state.full.nodes.map((n) => [n.id, n]));
    return id ? state.fullById.get(id) : null;
  };
  // 教室: 黒板にいる人は本業の教室（rooms[0]）、いない人は CSV の room。空は「そのほか」
  const newsRoom = (x) => { const n = newsNode(x.artist_id); return (n && n.rooms && n.rooms[0]) || x.room || "other"; };
  const newsHearted = (x) => !!(x.artist_id && isHearted(x.artist_id));
  // 同じツアー（アーティストとツアー名。ツアー名が空なら公式ページ）を1本にまとめる。順番は、いちばん近い日
  function newsTours() {
    const map = new Map();
    for (const v of upcoming()) {
      const k = `${nkey(v.artist)}|${nkey(v.title) || v.official_url}`;
      if (!map.has(k)) map.set(k, { artist: v.artist, artist_id: v.artist_id, room: v.room, title: v.title, shows: [] });
      map.get(k).shows.push(v);
    }
    const out = [...map.values()];
    for (const g of out) {
      g.shows.sort((a, b) => a.start_date.localeCompare(b.start_date));
      g.date = g.shows[0].start_date;
      g.allCancel = g.shows.every((v) => v.status === "中止");
      g.artist_id = g.shows.find((v) => v.artist_id)?.artist_id || "";
      g.pic = g.shows.find((v) => v.pic)?.pic || null; // 写真（指示書 050）
    }
    return out.sort((a, b) => a.date.localeCompare(b.date) || a.artist.localeCompare(b.artist));
  }
  function newsArticles(all = false) {
    const today = todayJST();
    return state.news.articles.filter((a) => a.date <= today && (all || dayDiff(a.date, today) < NEWS_DAYS))
      .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  }
  // 有名どころ: 黒板にいる人は重要度で上位300人、いない人は1万人以上の会場で公演する人（big_acts）
  function newsFame() {
    if (state.newsFame && state.newsFame.ed === state.edition) return state.newsFame;
    const imp = (n) => (state.importance && state.importance.get(n.id)) || 0;
    const newsWho = state.edition === "world" ? wide() : state; // 日本の人の来日・話題も、有名な順に入れる
    const ranked = [...newsWho.data.nodes].sort((a, b) => imp(b) - imp(a));
    const rank = new Map(ranked.map((n, i) => [n.id, i + 1]));
    const floor = ranked[FAMOUS_TOP - 1] ? imp(ranked[FAMOUS_TOP - 1]) : 1;
    const big = new Map(state.news.big_acts.map((b) => [nkey(b.artist), b]));
    state.newsFame = { ed: state.edition, rank, floor, big, imp: (id) => { const n = newsWho.byId.get(id); return n ? imp(n) : 0; } };
    return state.newsFame;
  }
  function famous(x) {
    const F = newsFame();
    const r = x.artist_id && F.rank.get(x.artist_id);
    if (r && r <= FAMOUS_TOP) return { why: `黒板の重要度で${r}位`, imp: F.imp(x.artist_id) };
    const b = F.big.get(nkey(x.artist));
    if (b) return { why: `${b.venue}（${Number(b.capacity).toLocaleString()}人）で公演`, imp: F.floor };
    return null;
  }
  // 一面: 来日は日付が近く重要度の高い順、ニュースは新しく重要度の高い順。同じ人は1本まで。うわさ話は1本まで、いちばん大きい記事にはしない
  function newsFront() {
    const today = todayJST();
    const cand = [];
    for (const g of newsTours()) {
      if (g.allCancel) continue;
      const f = famous(g);
      if (f) cand.push({ type: "live", item: g, why: f.why, score: f.imp / (1 + Math.max(0, dayDiff(today, g.date)) / 30) });
    }
    for (const a of newsArticles()) {
      const f = famous(a);
      if (f) cand.push({ type: "news", item: a, why: f.why, score: f.imp / (1 + dayDiff(a.date, today) / 10) });
    }
    cand.sort((a, b) => b.score - a.score);
    const used = new Set(), picks = [];
    let gossip = 0;
    for (const c of cand) {
      const who = c.item.artist_id || nkey(c.item.artist);
      if (used.has(who)) continue;
      const g = c.type === "news" && c.item.kind === "ゴシップ";
      if (g && gossip >= 1) continue;
      if (!picks.length && (g || (c.type === "news" && c.item.kind === "訃報"))) continue; // いちばん大きい記事は、うわさ話と訃報にしない
      used.add(who); picks.push(c);
      if (g) gossip++;
      if (picks.length >= 10) break;
    }
    // 来日とニュースの両方が、大と中の記事に入るように
    // （ニュースが多い日は、上の10本に来日が1本も入らないことがある。そのときは、いちばん上の来日を最後の1本と入れ替える）
    for (const t of ["live", "news"]) {
      if (picks.length < 5 || picks.some((c) => c.type === t)) continue;
      const c = cand.find((x) => x.type === t && !used.has(x.item.artist_id || nkey(x.item.artist)) && x.item.kind !== "ゴシップ");
      if (c) picks.splice(picks.length >= 10 ? 9 : picks.length, 1, c);
    }
    const top = picks.slice(0, 4);
    for (const t of ["live", "news"]) {
      if (top.some((c) => c.type === t)) continue;
      const k = picks.findIndex((c, i) => i >= 4 && c.type === t);
      if (k > 0) { const [c] = picks.splice(k, 1); picks.splice(3, 0, c); }
    }
    return { lead: picks[0], mids: picks.slice(1, 4), smalls: picks.slice(4) };
  }
  function fillNewsFilters() {
    const list = upcoming();
    const months = [...new Set(list.map((v) => v.start_date.slice(0, 7)))].sort();
    const cities = [...new Set(list.map((v) => v.city).filter(Boolean))];
    const count = (c) => list.filter((v) => v.city === c).length;
    cities.sort((a, b) => count(b) - count(a) || a.localeCompare(b, "ja"));
    const ms = $("#news-month"), cs = $("#news-city");
    for (const m of months) { const [y, mm] = m.split("-"); ms.append(h("option", { value: m }, `${y}年${Number(mm)}月`)); }
    for (const c of cities) cs.append(h("option", { value: c }, c));
    for (const el of [ms, cs, $("#news-hearted")]) el.onchange = renderNews;
    $("#news-back").onclick = () => { location.hash = state.newsBack || H("/"); };
    $("#news-checked").textContent = state.news.checked_at ? `最終確認日: ${state.news.checked_at}。` : "";
  }
  // 面を選ぶ帯
  function newsPages() {
    const tours = newsTours(), arts = newsArticles();
    const rooms = [...NEWS_ROOMS, "other"].filter((r) => tours.some((g) => newsRoom(g) === r) || arts.some((a) => newsRoom(a) === r));
    return [["front", "一面"], ...rooms.map((r) => [r, newsRoomName(r)]), ["live", "来日公演だけ"], ["archive", "これまでの記事"]];
  }
  function renderNewsBand() {
    const band = $("#news-band");
    band.replaceChildren(...newsPages().map(([id, name]) => h("a", { class: `news-tab${id === state.newsPage ? " on" : ""}`, href: H(id === "front" ? "/news" : `/news/${id}`),
      "aria-current": id === state.newsPage ? "page" : null }, name)));
    const on = band.querySelector(".on");
    if (on && on.scrollIntoView) on.scrollIntoView({ block: "nearest", inline: "center" });
    const today = todayJST(), [y, m, d] = today.split("-").map(Number);
    $("#news-issue").textContent = `${y}年${jpDate(today)}・第${Math.max(1, dayDiff(NEWS_FIRST, today) + 1)}号${state.news.checked_at ? `・最終確認日 ${state.news.checked_at}` : ""}`;
    $("#news-live-tools").hidden = state.newsPage !== "live";
  }
  // ♥を付けた人を上に（どの面でも）
  const heartSort = (list) => ($("#news-hearted").checked ? list.map((x, i) => ({ x, i })).sort((a, b) => newsHearted(b.x) - newsHearted(a.x) || a.i - b.i).map((o) => o.x) : list);
  function boardButton(n) {
    if (!n || !n.rooms || !n.rooms.length) return null;
    return h("button", { class: "news-board", type: "button", onclick: () => {
      state.newsAway = true; // 校内News から黒板へ行った（戻ってきたとき、「← 戻る」の行き先を変えない）
      state.pendingSelect = true;
      location.hash = roomHash(n);
    } }, "黒板で見る");
  }
  // ---- 掲示板の紙と画像（指示書 050）
  // 紙の形で中身が分かるように: 一面の大きな話 = ポスター、来日 = チケット・チラシ、インタビュー = 切り抜き、写真のある記事 = ポラロイド、
  // うわさ話 = 付箋、訃報 = 黒い縁の紙、ほかはノートの切れはしと罫線の紙。少し傾けて、画びょうかマスキングテープでとめる
  const PIN_COLORS = ["red", "blue", "yellow", "green", "white"];
  const hashOf = (s) => { let k = 7; for (const c of String(s || "")) k = (k * 31 + c.charCodeAt(0)) >>> 0; return k; };
  function paperize(card, key, type) {
    const k = hashOf(key);
    card.classList.add("paper", `p-${type}`);
    card.style.setProperty("--tilt", `${[-1.4, -0.7, 0.5, 1.1, -0.3, 0.9][k % 6]}deg`);
    card.dataset.pin = ["polaroid", "clip"].includes(type) ? "tape" : PIN_COLORS[k % PIN_COLORS.length];
    return card;
  }
  // 画像のない記事に描く、教室の色と楽器のドット絵のチラシ（写真に見せない。「イラスト」と書く）
  const NEWS_ROOM_COLOR = { rock: "#b8352a", blues: "#2c5aa0", jazz: "#6f4596", soul: "#c8741a", hiphop: "#3a3a3a", pop: "#d0507e",
    electronic: "#18807f", folk: "#5f7f32", reggae: "#2b7f3c", classical: "#80632a", other: "#5a4a3a" };
  const NEWS_ICONS = {
    guitar: ["..........kk", ".........kk.", "........kk..", ".......kk...", "..wwww.k....", ".wwwwwwk....", "wwwkkwww....", "wwwkkwww....", ".wwwwwww....", "wwwwwww.....", ".wwwww......", "..www......."],
    note: ["....kkkkkk..", "....kkkkkk..", "....k....k..", "....k....k..", "....k....k..", "....k....k..", "....k....k..", "..kkk..kkk..", ".kkkk.kkkk..", ".kkkk.kkkk..", "..kk...kk...", "............"],
    mic: ["....wwww....", "...wkwkww...", "...wwwwww...", "...wkwkww...", "....wwww....", ".....kk.....", "...k.kk.k...", "....kkkk....", ".....kk.....", ".....kk.....", "...kkkkkk...", "............"],
    keys: ["............", "............", "kkkkkkkkkkkk", "kwkkwkwkkwkk", "kwkkwkwkkwkk", "kwkkwkwkkwkk", "kwwwwwwwwwwk", "kwwwwwwwwwwk", "kwkwkwkwkwkk", "kkkkkkkkkkkk", "............", "............"],
  };
  const NEWS_ROOM_ICON = { rock: "guitar", blues: "guitar", folk: "guitar", jazz: "note", reggae: "note", other: "note", soul: "mic", pop: "mic", hiphop: "mic", electronic: "keys", classical: "keys" };
  const flyerCache = new Map();
  function flyerArt(room) {
    const icon = NEWS_ROOM_ICON[room] || "note";
    if (flyerCache.has(icon)) return flyerCache.get(icon);
    const px = 6, c = document.createElement("canvas");
    c.width = c.height = 12 * px;
    const g = c.getContext("2d");
    let u = "";
    if (g) {
      NEWS_ICONS[icon].forEach((row, y) => [...row].forEach((ch, x) => {
        if (ch === ".") return;
        g.fillStyle = ch === "w" ? "#fbf7ea" : "#1d1712";
        g.fillRect(x * px, y * px, px, px);
      }));
      u = c.toDataURL();
    }
    flyerCache.set(icon, u);
    return u;
  }
  function flyerPic(x, room) {
    const f = h("div", { class: "news-pic news-flyer", "data-pic": "flyer", role: "img", "aria-label": `${x.artist}（イラスト）` });
    f.style.setProperty("--room", NEWS_ROOM_COLOR[room] || NEWS_ROOM_COLOR.other);
    const art = flyerArt(room);
    if (art) f.append(h("img", { src: art, alt: "", width: 72, height: 72 }));
    f.append(h("b", {}, x.artist), h("small", {}, "イラスト"));
    return f;
  }
  // その記事・公演の画像。黒板の写真（Wikimedia Commons）か、確かめて書いた Commons の写真。なければチラシ風の絵。
  // 1つの面で同じ写真を2回使わない（used）。読めなかったら、チラシ風の絵にかえる
  function newsPic(x, room, used, big) {
    const p = x.pic;
    if (!p || !p.src || (used && used.has(p.src))) return flyerPic(x, room);
    if (used) used.add(p.src);
    const page = `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(p.file.replace(/ /g, "_"))}`;
    const size = big ? 132 : 104;
    // 写っているのが本人そのものでないとき（グループの中心の人、会場、楽器）は、その説明を先に書く（指示書 055）
    const img = h("img", { src: p.src, alt: p.note ? `${x.artist}（写真は${p.note}）` : `${x.artist}の写真`, width: size, height: size, loading: "lazy", decoding: "async" });
    const credit = `写真: ${p.note ? `${p.note}・` : ""}${p.author && p.license ? `${p.author}・${p.license}（Wikimedia Commons）` : "Wikimedia Commons"} ↗`;
    const fig = h("figure", { class: "news-pic news-photo", "data-pic": p.board ? "board" : "commons" }, img,
      h("figcaption", {}, h("a", { href: page, target: "_blank", rel: "noopener", title: "撮影者とライセンスのページ" }, credit)));
    img.addEventListener("error", () => fig.replaceWith(flyerPic(x, room)), { once: true });
    return fig;
  }
  function whoBlock(x, size) {
    const n = newsNode(x.artist_id);
    const head = h("div", { class: "news-who" });
    const names = h("div", { class: "news-names" }, h("b", { class: "news-artist" }, x.artist));
    if (n && n.ja && n.ja !== x.artist) names.append(h("small", {}, n.ja));
    head.append(names);
    if (newsHearted(x)) head.append(h("span", { class: "news-hearted", "aria-label": "ハートを付けた人" }, "♥"));
    return head;
  }
  // ニュースの記事
  function artCard(a, size = "m", why = "", used = null) {
    const n = newsNode(a.artist_id);
    const cls = NEWS_KIND[a.kind] || "etc";
    const card = h("article", { class: `news-art k-${cls} size-${size}${newsHearted(a) ? " hearted" : ""}`, "data-id": a.id, "data-artist": a.artist_id || "", "data-type": "news" });
    const kick = h("div", { class: "news-kick" }, h("span", { class: `news-mark k-${cls}` }, a.kind), a.lang === "ja" ? h("span", { class: "news-mark ja" }, "日本語") : null,
      a.auto ? h("span", { class: "news-mark auto", title: "公開のデータから自動で作った記事（人は書いていない）" }, "自動") : null, h("span", { class: "news-when" }, jpDate(a.date)));
    card.append(kick, h(size === "l" ? "h2" : "h3", { class: "news-headline" }, a.headline));
    let type = size === "l" ? "poster" : a.kind === "ゴシップ" ? "sticky" : a.kind === "訃報" ? "card" : a.kind === "インタビュー" ? "clip" : a.kind === "新譜" ? "note" : "lined";
    if (size !== "s") {
      const pic = newsPic(a, newsRoom(a), used, size === "l");
      if (pic.dataset.pic !== "flyer" && type !== "poster" && type !== "clip" && type !== "card") type = "polaroid";
      card.append(h("div", { class: "news-body" }, pic, h("div", { class: "news-text" }, whoBlock(a, size), h("p", { class: "news-summary" }, a.summary))));
    }
    paperize(card, a.id, size === "s" && type !== "sticky" ? "slip" : type);
    const links = h("div", { class: "news-links" },
      h("a", { href: a.source_url, target: "_blank", rel: "noopener" }, a.auto ? `出どころ（${a.source_name}）↗` : `元の記事（${a.source_name}）↗`),
      a.source_url2 ? h("a", { href: a.source_url2, target: "_blank", rel: "noopener" }, `もう1つの出典 ↗`) : null,
      size !== "s" ? boardButton(n) : null);
    card.append(links);
    if (why) card.append(h("small", { class: "news-why" }, `一面の理由: ${why}`));
    return card;
  }
  // 来日公演の記事（同じツアーを1本に。4つ以上あれば3つまで見せ、「ほか○公演」で全部開く）
  function tourCard(g, size = "m", why = "", used = null) {
    const n = newsNode(g.artist_id);
    const card = h("article", { class: `news-item news-tour size-${size}${g.allCancel ? " cancel" : ""}${newsHearted(g) ? " hearted" : ""}`, "data-artist": g.artist_id || "", "data-type": "live", "data-shows": g.shows.length });
    card.append(h("div", { class: "news-kick" }, h("span", { class: "news-mark k-live" }, "来日"),
      g.shows.some((v) => v.auto) ? h("span", { class: "news-mark auto", title: "公式ページの機械向けの日程から自動で作った" }, "自動") : null, h("span", { class: "news-when" }, dateRange({ start_date: g.date, end_date: g.shows[g.shows.length - 1].end_date }))));
    card.append(h("div", { class: "news-body" }, newsPic(g, newsRoom(g), used, size === "l"), h("div", { class: "news-text" }, whoBlock(g, size))));
    paperize(card, `${g.artist}|${g.date}`, size === "l" ? "poster" : "ticket");
    if (g.title) card.append(h("div", { class: "news-title" }, g.title));
    const list = h("ul", { class: "news-shows" });
    g.shows.forEach((v, i) => {
      const st = v.status === "中止" ? "cancel" : v.status === "変更" ? "change" : "";
      list.append(h("li", { class: `news-show${st ? ` ${st}` : ""}`, hidden: i >= 3 && g.shows.length > 3 ? "" : null },
        h("span", { class: "news-date" }, dateRange(v)), v.status ? h("span", { class: `news-badge ${st}` }, v.status) : null,
        h("span", { class: "news-place" }, `${v.city}・${v.venue}`),
        h("a", { href: v.official_url, target: "_blank", rel: "noopener" }, "公式ページ ↗")));
    });
    card.append(list);
    if (g.shows.length > 3) {
      const more = h("button", { type: "button", class: "news-more" }, `ほか${g.shows.length - 3}公演`);
      more.onclick = () => { for (const li of list.children) li.hidden = false; more.remove(); };
      card.append(more);
    }
    const links = h("div", { class: "news-links" }, boardButton(n));
    if (links.children.length) card.append(links);
    if (why) card.append(h("small", { class: "news-why" }, `一面の理由: ${why}`));
    return card;
  }
  const anyCard = (c, size, used) => (c.type === "live" ? tourCard(c.item, size, c.why, used) : artCard(c.item, size, c.why, used));
  // 2つの列へ紙を貼る（指示書 055）。それぞれの列は自分の紙から貼るが、自分の紙がなくなって、もう一方の列より300px近く短いときは、
  // もう一方の紙の続きを「（つづき）」の見出しの下に貼る。1列の幅（スマホ）では、それぞれの列に全部を貼る
  function newsBalance(colA, colB, listA, listB, contNames) {
    const two = getComputedStyle(colA.parentElement).gridTemplateColumns.split(" ").filter(Boolean).length >= 2 && colA.offsetParent !== null;
    if (!two) { listA.forEach((e) => colA.append(e)); listB.forEach((e) => colB.append(e)); return; }
    let a = 0, b = 0, contA = null, contB = null;
    const end = (col) => col.getBoundingClientRect().bottom;
    while (a < listA.length || b < listB.length) {
      const aShort = end(colA) <= end(colB);
      if (aShort) {
        if (a < listA.length) colA.append(listA[a++]);
        else if (contNames && end(colB) - end(colA) > 240) { if (!contB && contNames) { contB = h("h3", { class: "news-col-name news-cont" }, contNames[1]); colA.append(contB); } colA.append(listB[b++]); }
        else colB.append(listB[b++]);
      } else {
        if (b < listB.length) colB.append(listB[b++]);
        else if (contNames && end(colA) - end(colB) > 240) { if (!contA) { contA = h("h3", { class: "news-col-name news-cont" }, contNames[0]); colB.append(contA); } colB.append(listA[a++]); }
        else colA.append(listA[a++]);
      }
    }
  }
  // 一面: pool の紙を短いほうの列へ貼り、そのあと filler の紙を、2つの列の差が小さくなるまで短いほうに貼る。残りの filler を返す
  function newsFill(colA, colB, pool, filler, fillName) {
    const two = getComputedStyle(colA.parentElement).gridTemplateColumns.split(" ").filter(Boolean).length >= 2 && colA.offsetParent !== null;
    if (!two) { pool.forEach((e) => colB.append(e)); return filler; }
    const end = (col) => col.getBoundingClientRect().bottom;
    const shorter = () => (end(colA) <= end(colB) ? colA : colB);
    for (const e of pool) shorter().append(e);
    let i = 0, head = null;
    while (i < filler.length && Math.abs(end(colA) - end(colB)) > 120) {
      const col = shorter();
      if (!head || head.parentElement !== col) { head = h("h3", { class: "news-col-name news-cont" }, fillName); col.append(head); }
      col.append(filler[i++]);
    }
    return filler.slice(i);
  }
  // 1列と2列が入れ替わる幅をまたいだら、貼り直す
  let newsWide = null;
  window.addEventListener("resize", () => {
    const w = innerWidth > 700;
    if (newsWide !== null && w !== newsWide && !$("#news").hidden && state.news) renderNews();
    newsWide = w;
  });
  function renderNews() {
    newsWide = innerWidth > 700;
    const box = $("#news-list");
    box.replaceChildren();
    box.className = `news-list page-${state.newsPage}`;
    const page = state.newsPage;
    if (page === "live") return renderLive(box);
    if (page === "archive") return renderArchive(box);
    if (page === "front") {
      const F = newsFront();
      state.newsFrontPicks = [];
      if (F.lead) {
      const front = h("section", { class: "news-front", "aria-label": "一面" }, h("h2", { class: "news-page-name" }, "一面"));
      const used = new Set();
      const lead = h("div", { class: "news-lead" }, anyCard(F.lead, "l", used));
      const mids = h("div", { class: "news-mids" });
      front.append(lead, mids);
      box.append(front);
      // 大きな記事の下があかないように、中くらいの記事は、そのときに短いほうの列へ貼る。
      // まだ差が残るときは、小さな見出しの紙を短いほうの列に足してから、残りを下の段に並べる（指示書 055）
      const midCards = F.mids.map((c) => anyCard(c, "m", used)), smallCards = F.smalls.map((c) => anyCard(c, "s", used));
      const rest = newsFill(lead, mids, midCards, smallCards, "ほかの見出し");
      if (rest.length) front.append(h("div", { class: "news-smalls" }, h("h3", { class: "news-col-name" }, "ほかの見出し"), rest));
      state.newsFrontPicks = [F.lead, ...F.mids, ...F.smalls].map((c) => ({ type: c.type, artist: c.item.artist, artist_id: c.item.artist_id || "", id: c.item.id || "", kind: c.item.kind || "来日", why: c.why }));
      }
    }
    const rooms = page === "front" ? [...NEWS_ROOMS, "other"] : [page];
    const tours = newsTours(), arts = newsArticles();
    let shown = 0;
    for (const r of rooms) {
      const T = heartSort(tours.filter((g) => newsRoom(g) === r));
      const A = arts.filter((a) => newsRoom(a) === r && a.kind !== "来日の知らせ");
      // 来日の知らせ（メディアの記事。指示書 057）は、来日公演の列に出す
      const N = heartSort(arts.filter((a) => newsRoom(a) === r && a.kind === "来日の知らせ"));
      const normal = heartSort(A.filter((a) => a.kind !== "ゴシップ")), gossip = heartSort(A.filter((a) => a.kind === "ゴシップ"));
      if (!T.length && !A.length && !N.length) continue;
      shown++;
      const sec = h("section", { class: "news-page", "data-room": r, "aria-label": `${newsRoomName(r)}の面` }, h("h2", { class: "news-page-name" }, `${newsRoomName(r)}の面`));
      const used = new Set();
      const live = h("div", { class: "news-col col-live" }, h("h3", { class: "news-col-name" }, "来日公演"));
      const news = h("div", { class: "news-col col-news" }, h("h3", { class: "news-col-name" }, "ニュース"));
      if (!T.length && !N.length) live.append(h("p", { class: "news-none" }, "今はありません"));
      if (!normal.length) news.append(h("p", { class: "news-none" }, "今はありません"));
      sec.append(h("div", { class: "news-cols" }, live, news));
      box.append(sec);
      // 片方の列だけが長くならないように、短いほうの列の下へ、長いほうの続きを貼る（指示書 055）
      const extra = gossip.length ? [h("aside", { class: "news-gossip" }, h("h4", {}, "放課後のうわさ話"), gossip.map((a) => artCard(a, "s", "", used)))] : [];
      newsBalance(live, news, [...T.map((g) => tourCard(g, "m", "", used)), ...N.map((a) => artCard(a, "s", "", used))], [...normal.map((a) => artCard(a, "m", "", used)), ...extra], ["来日公演（つづき）", "ニュース（つづき）"]);
    }
    if (!shown && !box.children.length) box.append(h("p", { class: "news-empty" }, page === "front" ? "今はお知らせがありません" : "この面には、今はお知らせがありません"));
  }
  window.__news = { front: () => state.newsFrontPicks || [], upcoming: () => (state.news ? upcoming().length : 0) };
  // 来日公演だけを日付順に（009 の一覧。月と都市で絞れる）
  function renderLive(box) {
    const all = upcoming();
    // 来日の知らせ（メディアの記事。指示書 057）: 日程と会場は、公式ページで確かめたものではないので、公演とは分けて上に出す
    const notices = heartSort(newsArticles().filter((a) => a.kind === "来日の知らせ"));
    if (notices.length) box.append(h("section", { class: "news-notices", "aria-label": "来日の知らせ" },
      h("h2", { class: "news-page-name" }, "来日の知らせ"), h("p", { class: "news-note" }, "メディアの記事です。日程と会場は、元の記事と公式ページで確かめてください"),
      notices.map((a) => artCard(a, "s"))));
    if (!all.length) { if (!notices.length) box.append(h("p", { class: "news-empty" }, "今はお知らせがありません")); return; }
    const month = $("#news-month").value, city = $("#news-city").value;
    let list = heartSort(all.filter((v) => (!month || v.start_date.startsWith(month)) && (!city || v.city === city)));
    if (!list.length) { box.append(h("p", { class: "news-empty" }, "この条件のお知らせはありません")); return; }
    const used = new Set();
    for (const v of list) {
      const n = newsNode(v.artist_id);
      const st = v.status === "中止" ? "cancel" : v.status === "変更" ? "change" : "";
      const card = h("article", { class: `news-item${st ? ` ${st}` : ""}${newsHearted(v) ? " hearted" : ""}`, "data-artist": v.artist_id || "" });
      paperize(card, `${v.artist}|${v.start_date}|${v.venue}`, "flyer");
      card.style.setProperty("--flyer", NEWS_ROOM_COLOR[newsRoom(v)] || NEWS_ROOM_COLOR.other);
      card.append(h("div", { class: "news-date" }, dateRange(v), v.status ? h("span", { class: `news-badge ${st}` }, v.status) : null,
        v.auto ? h("span", { class: "news-mark auto", title: "公式ページの機械向けの日程から自動で作った" }, "自動") : null),
        h("div", { class: "news-body" }, newsPic(v, newsRoom(v), used), h("div", { class: "news-text" }, whoBlock(v, "m"))));
      card.append(h("div", { class: "news-place" }, `${v.city}・${v.venue}`));
      if (v.title) card.append(h("div", { class: "news-title" }, v.title));
      card.append(h("div", { class: "news-links" }, h("a", { href: v.official_url, target: "_blank", rel: "noopener" }, "公式ページ ↗"), boardButton(n)),
        h("small", { class: "news-checked" }, `確認 ${v.checked_at}`));
      box.append(card);
    }
  }
  // これまでの記事（月ごと）
  function renderArchive(box) {
    const all = heartSort(newsArticles(true));
    if (!all.length) { box.append(h("p", { class: "news-empty" }, "まだ記事がありません")); return; }
    const months = [...new Set(all.map((a) => a.date.slice(0, 7)))];
    for (const m of months) {
      const [y, mm] = m.split("-");
      box.append(h("section", { class: "news-month", "aria-label": `${y}年${Number(mm)}月` }, h("h2", { class: "news-page-name" }, `${y}年${Number(mm)}月`),
        all.filter((a) => a.date.startsWith(m)).map((a) => artCard(a, "s"))));
    }
  }

  // 進路相談室の先生: その人の本業の教室の先生（school.js の teacherFor と同じ決め方。指示書 024・036）
  function careerTeacher(roomId) {
    const t = state.full && state.full.teachers;
    const fixed = t && t[state.edition === "jp" ? "jp" : "world"] && t[state.edition === "jp" ? "jp" : "world"][roomId];
    if (fixed && state.byId.has(fixed)) return state.byId.get(fixed);
    const score = (n) => (n.pop || 0) * Math.log2(2 + (n.deg || 0));
    const face = (n) => (state.faces && state.faces.faces[n.id] ? 1 : 0);
    return state.data.nodes.filter((n) => n.rooms[0] === roomId && n.since).sort((a, b) => face(b) - face(a) || score(b) - score(a))[0] || null;
  }
  // ---------------------------------------------------------------- 職員室と特別授業（指示書 014）
  // 音楽室（指示書 010）。部屋の絵と楽器は music.js
  function showMusic(waiting) {
    $("#classroom").hidden = true;
    $("#hallway").hidden = true;
    $("#news").hidden = true;
    $("#lesson").hidden = true;
    if (window.School) window.School.hide();
    document.title = "音楽室 — 音楽の学校";
    if (window.Music) window.Music.show({ waiting });
  }
  // 年表の上の、楽器の切り替えとジャンルの絞り込み（音楽室のときだけ）
  function fillMusicBar(room) {
    let bar = $("#music-bar");
    if (state.edition !== "music") { if (bar) bar.hidden = true; return; }
    if (!bar) { bar = h("div", { id: "music-bar", class: "music-bar" }); $("#classroom .bar").after(bar); }
    bar.hidden = false;
    const counts = Object.fromEntries(state.data.rooms.map((r) => [r.id, r.count]));
    const insts = h("div", { class: "music-insts", role: "group", "aria-label": "楽器を切り替える" }, INSTS.map(([id, name]) => {
      const on = id === room, n = counts[id] || 0;
      return h("button", { class: `chip music-inst-chip${on ? " on" : ""}${n ? "" : " wait"}`, "aria-pressed": on ? "true" : "false",
        "data-inst": id, "data-tip": n ? `${name}の名手の年表に切り替える` : `${name}の名手は準備中`,
        onclick: () => {
          if (on) return note(`今は${name}の名手を見ています`);
          if (!n) return note(state.musicGenre ? `${genreName(state.musicGenre)}の${name}の名手はいません` : `${name}の名手は準備中です`);
          note(`${name}の名手に切り替えました`);
          location.hash = `#/music/${id}/`;
        } }, on ? `✓ ${name}` : name);
    }));
    const g = state.musicGenre || "";
    const genres = Object.entries(state.data.genres || {}).sort((a, b) => b[1] - a[1]);
    const sel = h("select", { id: "music-genre", "aria-label": "ジャンルで絞る" },
      h("option", { value: "" }, "すべて"),
      genres.map(([id, c]) => { const o = h("option", { value: id }, `${genreName(id)}（${c}）`); if (id === g) o.selected = true; return o; }));
    sel.addEventListener("change", () => {
      state.musicGenre = sel.value;
      applyEdition("music");
      const has = state.data.nodes.some((n) => n.rooms.includes(room));
      note(sel.value ? `${genreName(sel.value)}の名手だけにしました` : "すべてのジャンルを出しました");
      state.center = null;
      if (!has) { state.musicGenre = ""; applyEdition("music"); note(`${genreName(sel.value)}の${instName(room)}の名手はいません`, 2.4); }
      state.room = null; // 黒板を描き直し、検索の候補も入れ直す
      route();
    });
    const legend = h("div", { class: "music-genre-legend", "aria-hidden": "true" },
      genres.slice(0, 8).map(([id]) => h("span", { class: "gdot", "data-genre": id }, genreName(id))));
    bar.replaceChildren(insts, h("label", { class: "music-genre" }, "ジャンル", sel), legend);
  }

  function showStaff() {
    $("#classroom").hidden = true;
    $("#hallway").hidden = true;
    $("#news").hidden = true;
    $("#lesson").hidden = true;
    document.title = `${state.edition === "jp" ? "日本の棟の" : ""}職員室 — 音楽の学校`;
    if (window.School) window.School.showStaffRoom(state.data, state.faces);
  }
  // 特別授業: 1枚を1ページにして、左右になぞるかボタンで進む。年表から好きな1枚へ飛べる。最後にまとめ
  async function showLesson(id, page) {
    if (window.School) window.School.hide();
    $("#classroom").hidden = true;
    $("#hallway").hidden = true;
    $("#news").hidden = true;
    $("#lesson").hidden = false;
    state.lessonCache = state.lessonCache || {};
    if (!(id in state.lessonCache)) {
      try {
        const p = fetch(`data/lessons/${encodeURIComponent(id)}.json`, { cache: "no-cache" });
        if (window.Touch) window.Touch.loading(p); // 0.3秒以上かかったら「読み込み中」
        const r = await p;
        state.lessonCache[id] = r.ok ? await r.json() : null;
      } catch (_) { state.lessonCache[id] = null; }
    }
    const L = state.lessonCache[id];
    readingUi("lesson");
    // 深い解説の題と書き出し（指示書 043。data/lessons/deep/<id>/index.json）。なくても今の授業はそのまま
    state.lessonDeep = state.lessonDeep || {};
    if (L && !(id in state.lessonDeep)) {
      try { const r = await fetch(`data/lessons/deep/${encodeURIComponent(id)}/index.json`, { cache: "no-cache" }); state.lessonDeep[id] = r.ok ? ((await r.json()).files || {}) : {}; }
      catch (_) { state.lessonDeep[id] = {}; }
    }
    $("#lesson-back").onclick = () => { location.hash = state.lessonBack || H("/staff/"); };
    if (!L) {
      $("#lesson-title").textContent = "特別授業";
      $("#lesson-scope").textContent = "";
      $("#lesson-note").textContent = "";
      $("#lesson-time").replaceChildren();
      $("#lesson-count").textContent = "";
      $("#lesson-card").replaceChildren(h("p", { class: "lesson-empty" }, "この先生の特別授業は、まだありません。"));
      return;
    }
    document.title = `特別授業 ${L.ja}先生 — 音楽の学校`;
    state.lesson = { L, i: Math.max(0, Math.min(L.albums.length, page)) };
    { const cur = state.lesson; watchRead("lesson", id, null, () => !$("#lesson").hidden && state.lesson && state.lesson.L === cur.L); } // 特別授業を10秒（指示書 052）
    { // 名前の途中で折り返さないよう、「特別授業」と「〇〇先生」を別のかたまりにする
      const h = $("#lesson-title"); h.textContent = "";
      for (const t of ["特別授業", `${L.ja}先生`]) { const sp = document.createElement("span"); sp.className = "nb"; sp.textContent = t; h.append(sp, " "); }
    }
    $("#lesson-scope").textContent = L.words ? `${L.scope}を、古い順に。` : `${L.scope}を、発売順に1枚ずつ。`;
    // まだ全部そろっていない授業は、今ある枚数を出す（指示書 080）
    { let pg = $("#lesson-progress");
      if (!pg) { pg = h("p", { id: "lesson-progress", class: "lesson-progress" }); $("#lesson-scope").after(pg); }
      pg.textContent = L.partial ? `いま${L.albums.length}枚。続きは届きしだい` : ""; pg.hidden = !L.partial; }
    lessonSeen(id, L.albums.length);
    $("#lesson-note").textContent = L.note;
    const tl = $("#lesson-time");
    tl.replaceChildren();
    // 枚数の多い先生（13枚より多い）は、年代のボタンで飛べるようにする（指示書 058）
    if (L.albums.length > 13) {
      const decades = [];
      L.albums.forEach((a, i) => { const d = a.release.slice(0, 3); if (!decades.some((x) => x.d === d)) decades.push({ d, i }); });
      tl.append(h("div", { class: "lesson-decades", role: "group", "aria-label": "年代で飛ぶ" },
        decades.map((x) => h("button", { type: "button", class: "chip lesson-decade", onclick: () => lessonGo(x.i) }, `${x.d}0年代`))));
    }
    L.albums.forEach((a, i) => { const t = (a.title_ja || a.title || "").replace(/（.*）$/, ""); tl.append(h("button", { class: "lesson-chip", "data-i": i, title: t, onclick: () => lessonGo(i) }, h("small", {}, a.release.slice(0, 4)), h("span", { class: "lesson-chip-t" }, t))); });
    tl.append(h("button", { class: "lesson-chip summary", "data-i": L.albums.length, onclick: () => lessonGo(L.albums.length) }, h("small", {}, "まとめ"), "全体のまとめ"));
    $("#lesson-prev").onclick = () => lessonGo(state.lesson.i - 1);
    $("#lesson-next").onclick = () => lessonGo(state.lesson.i + 1);
    setupLessonSwipe();
    renderLesson();
  }
  // 見た授業の枚数（職員室の「新しい授業」の印。指示書 080）。{ base: 初めて職員室に来たときの枚数, seen: 開いたときの枚数 }
  const LESSON_SEEN = "lessons.seen.v1";
  function lessonSeen(id, n) {
    try {
      const m = JSON.parse(localStorage.getItem(LESSON_SEEN) || "null") || { base: { ...(state.full.lessonCounts || {}) }, seen: {} };
      m.seen = m.seen || {};
      m.seen[id] = Math.max(n, m.seen[id] || 0);
      localStorage.setItem(LESSON_SEEN, JSON.stringify(m));
    } catch (_) { /* 覚えられなくても、授業は見られる */ }
  }
  function lessonGo(i) {
    const s = state.lesson;
    if (!s) return;
    const ni = Math.max(0, Math.min(s.L.albums.length, i));
    if (ni === s.i) return;
    s.i = ni;
    // ページの番号はアドレスに書くが、履歴は増やさない（端末の戻るボタンで、授業の前の画面へ戻れるように）
    history.replaceState(null, "", H(`/lesson/${encodeURIComponent(s.L.id)}/${ni}`));
    state.curHash = location.hash;
    renderLesson();
    window.scrollTo({ top: 0 });
  }
  function setupLessonSwipe() {
    const card = $("#lesson-card");
    if (card._swipe) return;
    card._swipe = true;
    let x0 = null, y0 = 0;
    card.addEventListener("pointerdown", (e) => { x0 = e.clientX; y0 = e.clientY; });
    card.addEventListener("pointerup", (e) => {
      if (x0 == null) return;
      const dx = e.clientX - x0, dy = e.clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) lessonGo(state.lesson.i + (dx < 0 ? 1 : -1));
    });
    window.addEventListener("keydown", (e) => {
      if ($("#lesson").hidden || e.target.closest("input, textarea, select")) return;
      if (e.key === "ArrowRight") lessonGo(state.lesson.i + 1);
      if (e.key === "ArrowLeft") lessonGo(state.lesson.i - 1);
    });
  }
  // 影響の人: 黒板にいる人なら、押すとその人の黒板へ
  function lessonPeople(list) {
    if (!state.fullById) state.fullById = new Map(state.full.nodes.map((n) => [n.id, n]));
    return list.map((p) => {
      const n = p.id && state.fullById.get(p.id);
      if (!n) return h("span", { class: "lesson-person" }, p.name);
      return h("button", { class: "lesson-person link", type: "button", onclick: () => { state.pendingSelect = true; location.hash = homeOf(n); } }, p.name);
    });
  }
  function lessonDate(s) { const [y, m, d] = s.split("-").map(Number); return `${y}年${m}月${d}日`; }
  // 画面の言葉（指示書 058）: アームストロングは「録音のまとまり」、モーツァルトは「作品」「作曲・初演」「全楽章」など。lesson の words で切りかえる
  const LESSON_WORDS = { album: "アルバム", count: "枚目", this: "この1枚", release: "発売", tracks: "全曲" };
  const lessonWord = (L, k) => (L && L.words && L.words[k]) || LESSON_WORDS[k];
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (_) { return u; } };
  function lessonSources(list) {
    return h("div", { class: "lesson-sources" }, h("b", {}, "出典"), h("ul", {}, list.map((u) => h("li", {}, h("a", { href: u, target: "_blank", rel: "noopener" }, `${host(u)}: ${decodeURIComponent(u.split("/").pop() || u)}`)))));
  }
  function renderLesson() {
    const { L, i } = state.lesson;
    const N = L.albums.length;
    $("#lesson-count").textContent = i < N ? `${i + 1} / ${N}${lessonWord(L, "count")}` : "まとめ";
    $("#lesson-prev").disabled = i === 0;
    $("#lesson-next").disabled = i === N;
    const chips = [...$("#lesson-time").querySelectorAll(".lesson-chip")];
    // いま開いている1枚は、押しても何も変わらないので「いまここ」として押せない形にする（指示書 095）
    for (const b of chips) { const on = +b.dataset.i === i; b.classList.toggle("on", on); if (on) { b.setAttribute("aria-current", "true"); b.setAttribute("aria-disabled", "true"); } else { b.removeAttribute("aria-current"); b.removeAttribute("aria-disabled"); } }
    const cur = chips[i];
    if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: "nearest", inline: "center" });
    const card = $("#lesson-card");
    card.replaceChildren();
    if (i === N) {
      const s = L.summary || {};
      // まだ全部そろっていない授業（ほかの生成AIから届いた分だけを組み上げたもの。指示書 058）は「準備中」
      if (!s.title || !s.text) {
        card.append(h("h2", { class: "lesson-album" }, "全体のまとめ"), chalkArt("summary"), h("p", { class: "lesson-text lesson-soon" }, "全体のまとめは準備中です。"), h("p", { class: "lesson-foot" }, L.note));
        return;
      }
      card.append(h("h2", { class: "lesson-album" }, s.title), chalkArt("summary"), h("p", { class: "lesson-text" }, s.text));
      if (L.others && L.others.length) {
        card.append(h("h3", {}, L.words ? `このほかの${lessonWord(L, "album")}` : "このほかのアルバム（編集盤・ライブ盤・アメリカ盤など）"),
          h("ul", { class: "lesson-others" }, L.others.map((o) => h("li", {}, h("span", { class: "y" }, `${o.year}年`), ` ${o.title}`, h("small", {}, `（${o.kind}）`)))));
      }
      card.append(lessonSources([...s.sources, ...(L.others_sources || [])].filter((u, k, a) => a.indexOf(u) === k)), h("p", { class: "lesson-foot" }, L.note));
      return;
    }
    const a = L.albums[i];
    card.append(
      h("p", { class: "lesson-no" }, `${i + 1}${lessonWord(L, "count")}`),
      h("h2", { class: "lesson-album" }, a.title_ja, h("small", {}, a.title)),
      h("p", { class: "lesson-date" }, `${lessonDate(a.release)}${lessonWord(L, "release")}・${a.label}`),
    );
    if (a.release_note) card.append(h("p", { class: "lesson-date-note" }, a.release_note));
    card.append(lessonJacket(a, L));
    // 小さな目次（長くなったので、1枚の中の場所へ飛べるように）
    const toc = [["解説", "lesson-s-text"], [lessonWord(L, "tracks"), "lesson-s-tracks"], ["影響", "lesson-s-inf"], ["出典", "lesson-s-src"]];
    card.append(h("nav", { class: "lesson-toc", "aria-label": "この1枚の目次" }, toc.map(([t, id]) =>
      h("button", { type: "button", class: "lesson-toc-b", "data-tip": `${t}へ移る`, onclick: () => lessonJump(id) }, t))));
    const sec = (title, text, cls = "") => h("section", { class: `lesson-sec ${cls}` }, h("h3", {}, title), h("p", { class: "lesson-text" }, text));
    const s1 = sec("そのころ", a.period); s1.id = "lesson-s-text";
    card.append(s1, sec("前の作品から変わったこと", a.change), sec(lessonWord(L, "this"), a.about));
    if (a.comment) card.append(sec("解説者のひとこと（感想）", a.comment, "comment"));
    const de = lessonDeepEntry(L, i, a.deep, `${lessonWord(L, "this")}を深く読む`);
    if (de) card.append(de);
    const pickDeep = (title) => { const t = (a.tracks || []).find((x) => x.pick && x.deep && x.title.toLowerCase() === String(title).toLowerCase()); return t ? lessonDeepButton(L, i, t.deep) : null; };
    card.append(h("section", { class: "lesson-sec" }, h("h3", {}, "聴きどころの曲"),
      h("ul", { class: "lesson-picks" }, a.picks.map((p) => h("li", {}, h("b", {}, p.title), h("span", {}, p.note), pickDeep(p.title))))));
    card.append(lessonTracks(a, (t) => (t.deep ? lessonDeepButton(L, i, t.deep) : null), L));
    const inf = h("section", { class: "lesson-sec", id: "lesson-s-inf" }, h("h3", {}, "影響"));
    if (a.influenced_by && a.influenced_by.length) inf.append(h("div", { class: "lesson-inf" }, h("span", { class: "k" }, "受けた"), lessonPeople(a.influenced_by)));
    if (a.influenced && a.influenced.length) inf.append(h("div", { class: "lesson-inf" }, h("span", { class: "k" }, "与えた"), lessonPeople(a.influenced)));
    if (inf.children.length > 1) card.append(inf);
    const src = lessonSources(a.sources); src.id = "lesson-s-src";
    card.append(src, h("p", { class: "lesson-foot" }, L.note));
  }
  // 深い解説の入口（指示書 043）: 今の解説の下に、題と書き出しと「深く読む」。深い解説がある1枚と曲にだけ出す
  function lessonDeepEntry(L, i, file, label) {
    const D = (state.lessonDeep || {})[L.id] || {};
    if (!file || !D[file]) return null;
    const x = D[file];
    return h("section", { class: "lesson-sec deep-entry lesson-deep" }, h("h3", {}, DEEP_NAME),
      h("p", { class: "deep-entry-title" }, x.title || ""),
      x.lead ? h("p", { class: "deep-entry-lead" }, x.lead) : null,
      h("button", { class: "btn deep-open", type: "button", onclick: () => { state.deepFromApp = true; location.hash = lessonDeepHash(L.id, i, file); } }, `${label}（およそ${Math.max(1, Math.round((x.chars || 0) / 500))}分）`));
  }
  function lessonDeepButton(L, i, file) {
    const D = (state.lessonDeep || {})[L.id] || {};
    if (!file || !D[file]) return null;
    return h("button", { class: "btn deep-open small", type: "button", "data-deep": file, onclick: (ev) => { ev.stopPropagation(); state.deepFromApp = true; location.hash = lessonDeepHash(L.id, i, file); } }, "この曲を深く読む");
  }
  // 目次から1枚の中の場所へ（上に残る目次の高さの分だけ下げる）
  function lessonJump(id) {
    const el = document.getElementById(id);
    if (!el) return;
    const toc = document.querySelector(".lesson-toc");
    const off = (toc ? toc.getBoundingClientRect().height : 0) + 8;
    window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.scrollY - off), behavior: "auto" });
  }
  // ジャケット（指示書 018）: 画像は持たず、Spotify の公式の埋め込みプレーヤーの中に出す。
  // 読み込むのは開いている1枚の分だけ。つながらないときは、チョークの絵とアルバムのページへのリンクが残る
  function lessonJacket(a, L) {
    const box = h("div", { class: "lesson-jacket" });
    const chalk = chalkArt(a.chalk);
    const msg = h("p", { class: "lesson-jacket-msg", role: "status" });
    if (!a.spotify) {
      // Spotify の番号が分からない1枚は、チョークの絵と YouTube Music の検索（指示書 058）
      box.append(chalk);
      if (L) box.append(h("a", { class: "lesson-jacket-link", href: `https://music.youtube.com/search?q=${encodeURIComponent(`${L.name} ${a.title}`)}`, target: "_blank", rel: "noopener" }, "YouTube Music でこの1枚を探す ↗"));
      return box;
    }
    const page = `https://open.spotify.com/album/${a.spotify}`;
    const stage = h("div", { class: "lesson-jacket-stage loading" }, chalk, msg);
    box.append(stage, h("a", { class: "lesson-jacket-link", href: page, target: "_blank", rel: "noopener" }, "Spotify でアルバムのページを開く ↗"));
    msg.textContent = "プレーヤーを読み込み中…";
    const embed = `https://open.spotify.com/embed/album/${a.spotify}`;
    const fail = () => { if (!stage.isConnected || stage.classList.contains("ready")) return; stage.classList.remove("loading"); stage.classList.add("off"); msg.textContent = "プレーヤーを開けませんでした（電波がないか、サービスが止まっています）。チョークの絵と、上のリンクを使ってください。"; };
    // つながるかを先に確かめる。つながらないと、枠の中に読み込み失敗の画面が出てしまうため
    const timer = setTimeout(fail, 8000);
    const probe = navigator.onLine === false ? Promise.reject(new Error("offline")) : fetch(embed, { mode: "no-cors", cache: "no-store" });
    probe.then(() => {
      if (!stage.isConnected) return;
      const f = h("iframe", { class: "lesson-player", src: embed, title: `Spotify のプレーヤー: ${a.title_ja}（${a.title}）`, loading: "lazy",
        allow: "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture", allowfullscreen: "", width: "100%", height: "352" });
      f.addEventListener("load", () => { clearTimeout(timer); stage.classList.remove("loading"); stage.classList.add("ready"); msg.textContent = ""; });
      stage.append(f);
    }, () => { clearTimeout(timer); fail(); });
    return box;
  }
  // 全曲紹介（指示書 018）: A面・B面に分けた折りたたみの一覧。曲名を押すと紹介が開く
  function lessonTracks(a, deepBtn, L) {
    const word = lessonWord(L, "tracks");
    const box = h("section", { class: "lesson-sec lesson-tracks", id: "lesson-s-tracks" }, h("h3", {}, word));
    const T = a.tracks || [];
    // 全曲紹介をしない1枚（データの no_tracks。指示書 058）と、まだ届いていない1枚
    if (!T.length) { box.append(h("p", { class: "lesson-text lesson-soon" }, a.no_tracks ? "この1枚は、解説と聴きどころだけです。" : `${word}の紹介は準備中です。`)); return box; }
    const all = h("button", { type: "button", class: "chip lesson-allopen", "aria-pressed": "false" }, "全部開く");
    const list = h("div", { class: "lesson-tracklist" });
    const sync = () => {
      const ds = [...list.querySelectorAll("details")];
      const open = ds.length && ds.every((d) => d.open);
      all.textContent = open ? "全部閉じる" : "全部開く";
      all.setAttribute("aria-pressed", String(open));
    };
    all.onclick = () => { const open = all.getAttribute("aria-pressed") !== "true"; for (const d of list.querySelectorAll("details")) d.open = open; sync(); };
    box.append(h("div", { class: "lesson-tracks-head" }, h("span", {}, `${T.length}曲。曲名を押すと紹介が開きます。★は聴きどころ`), all), list);
    const artist = (L && L.name) || "The Beatles";
    let side = "";
    T.forEach((t) => {
      // 面のない CD は面の見出しを出さない（指示書 058）
      if (t.side && t.side !== side) { side = t.side; list.append(h("h4", { class: "lesson-side" }, `${side}面`)); }
      const meta = [["作者", t.writers], ["歌", t.instrumental ? "演奏のみ" : t.vocal], ["録音", t.recorded], ["演奏", t.players]].filter(([, v]) => v)
        .map(([k, v]) => h("div", { class: "lesson-meta" }, h("span", { class: "k" }, k), h("span", {}, v)));
      if (t.original) {
        meta.push(h("div", { class: "lesson-meta" }, h("span", { class: "k" }, "元の歌"), lessonPeople([t.original])[0]));
      }
      const q = encodeURIComponent(`${artist} ${t.title}`);
      const d = h("details", { class: "lesson-track" + (t.pick ? " pick" : "") },
        h("summary", { class: "tap" },
          h("span", { class: "no" }, `${t.side || ""}${t.no}`),
          h("span", { class: "tt" }, h("b", {}, t.title_ja), h("small", {}, t.title)),
          t.pick ? h("span", { class: "star", "aria-label": "聴きどころ" }, "★") : "",
          h("span", { class: "len" }, t.length)),
        h("div", { class: "lesson-track-body" },
          h("p", { class: "lesson-text" }, t.note),
          deepBtn ? deepBtn(t) : null,
          ...meta,
          h("p", { class: "lesson-track-links" },
            h("a", { class: "lesson-listen", href: `https://music.youtube.com/search?q=${q}`, target: "_blank", rel: "noopener", "data-tip": "YouTube Music で、この曲を探す" }, "▶ 聴く"),
            ...(t.sources || []).map((u) => h("a", { class: "lesson-tsrc", href: u, target: "_blank", rel: "noopener" }, `出典: ${host(u)}`)))));
      d.addEventListener("toggle", sync);
      // 学校の中に動画がある曲（探すの曲の一覧で、同じ人の同じ曲）は、開いたときに「▶ 1曲聴く」を足し、その場でかける（指示書 118。曲の一覧は開いたときに読む）
      d.addEventListener("toggle", () => { if (d.open && L && !d.dataset.ss) { d.dataset.ss = "1"; lessonPlay(d, L, t, artist); } });
      list.append(d);
    });
    return box;
  }
  function lessonPlay(d, L, t, artist) {
    songSearch().then((S) => S && S.prep().then(() => {
      const x = S.lookup(L.id, t.title), links = d.querySelector(".lesson-track-links");
      if (!x || !x.video || !links) return;
      const yt = links.querySelector(".lesson-listen");
      if (yt) { yt.textContent = "YT Music ↗"; yt.setAttribute("aria-label", "YouTube Music で聴く（別の画面で開く）"); } // その場でかける「▶」と見分ける（115 と同じ）
      links.prepend(h("button", { type: "button", class: "lesson-play", "aria-label": `「${t.title}」をここで聴く`, onclick: () => S.play(x, artist, { place: "特別授業", here: () => !$("#lesson").hidden }) }, "▶ 1曲聴く"));
    }));
  }
  // チョークの絵（自作の線の絵。ジャケットの画像は使わない）
  const CHALK = {
    mic: "M60 8a8 8 0 1 1-.1 0zM60 24v20M48 44h24M52 18a8 10 0 0 0 16 0",
    face: "M22 30a10 10 0 1 0 20 0a10 10 0 1 0-20 0M46 30a10 10 0 1 0 20 0a10 10 0 1 0-20 0M70 30a10 10 0 1 0 20 0a10 10 0 1 0-20 0M94 30a10 10 0 1 0 20 0a10 10 0 1 0-20 0M17 30h100",
    film: "M10 12h100v36H10zM10 18h100M10 42h100M22 12v6M34 12v6M46 12v6M58 12v6M70 12v6M82 12v6M94 12v6M22 42v6M34 42v6M46 42v6M58 42v6M70 42v6M82 42v6M94 42v6M38 24l10 6-10 6z",
    road: "M10 52L50 10M110 52L70 10M60 50v-6M60 38v-6M60 26v-6M60 14v-4",
    sitar: "M30 44a14 10 0 1 0 28 0a14 10 0 1 0-28 0M56 40L104 12M100 10l8 6M66 34l2 4M76 28l2 4M86 22l2 4",
    tape: "M24 30a14 14 0 1 0 28 0a14 14 0 1 0-28 0M68 30a14 14 0 1 0 28 0a14 14 0 1 0-28 0M38 44h44M38 30h.1M82 30h.1",
    band: "M36 30a24 16 0 1 0 48 0a24 16 0 1 0-48 0M36 30v14a24 10 0 0 0 48 0V30M48 30h24M60 22v16",
    bus: "M14 16h86l8 14v14H14zM20 22h14v8H20zM40 22h14v8H40zM60 22h14v8H60zM80 22h14v8H80zM30 44a5 5 0 1 0 10 0M86 44a5 5 0 1 0 10 0",
    white: "M30 8h60v44H30zM78 44h8",
    sub: "M14 34c0-10 20-14 46-14s46 4 46 14-20 12-46 12S14 44 14 34zM50 20v-8h16v8M40 30a4 4 0 1 0 8 0M56 30a4 4 0 1 0 8 0M72 30a4 4 0 1 0 8 0",
    crossing: "M10 48h100M18 48l4-10M34 48l4-10M50 48l4-10M66 48l4-10M82 48l4-10M98 48l4-10M28 30v-10M28 16a3 3 0 1 0 .1 0M48 30v-10M48 16a3 3 0 1 0 .1 0M68 30v-10M68 16a3 3 0 1 0 .1 0M88 30v-10M88 16a3 3 0 1 0 .1 0",
    roof: "M8 40L36 22h48l28 18M8 40h104M40 22v-8M40 10a3 3 0 1 0 .1 0M54 22v-8M54 10a3 3 0 1 0 .1 0M68 22v-8M68 10a3 3 0 1 0 .1 0M82 22v-8M82 10a3 3 0 1 0 .1 0",
    summary: "M10 46h100M16 46V34M28 46V28M40 46V30M52 46V22M64 46V18M76 46V14M88 46V24M100 46V30",
  };
  function chalkArt(key) {
    const d = CHALK[key] || CHALK.summary;
    const svg = document.createElementNS(SVGNS, "svg");
    svg.setAttribute("viewBox", "0 0 120 56");
    svg.setAttribute("class", "lesson-chalk");
    svg.setAttribute("aria-hidden", "true");
    el("path", { d, fill: "none", stroke: "#f4f1e6", "stroke-width": 2.2, "stroke-linecap": "round", "stroke-linejoin": "round" }, svg);
    return svg;
  }

  // ---------------------------------------------------------------- 教室
  function defaultCenter(room) {
    // その教室が「本籍」の人を優先（ロックの教室の真ん中がポップの人にならないように）
    let cand = state.data.nodes.filter((n) => n.rooms[0] === room);
    if (!cand.length) cand = state.data.nodes.filter((n) => inRoom(n, room));
    // 有名でもつながりが1本しかない人だと黒板がさみしいので、つながりの多さも見る
    // 年が分からない人は年表に置けないので、真ん中にしない
    cand.sort((a, b) => !!b.since - !!a.since || importance(b.id) - importance(a.id));
    return cand[0] && cand[0].id;
  }

  // select: 着いた先でその人を選んだ状態にする（人をタップして移ったとき）。
  // 教室に入ったとき・URL を開いたときは、だれも選ばない
  function go(room, center, select = true) {
    state.pendingSelect = !!(select && center);
    location.hash = H(`/room/${room}/${encodeURIComponent(center || defaultCenter(room) || "")}`);
  }

  // 黒板を直接開いたとき（指示書 073）は、学校の中だけで使うファイル（index.html の SCHOOL_ONLY）をあとで読む
  const BOARD_ONLY = /^#(\/jp)?\/(room|deep|path|year|today|rock)\//;
  let schoolLoading = null;
  function ensureSchool() {
    if (!window.__schoolLater) return Promise.resolve();
    if (!schoolLoading) {
      schoolLoading = (async () => {
        const files = window.__schoolLater;
        const texts = files.map((f) => window.loadFresh(f).catch(() => null));
        for (const [i, f] of files.entries()) {
          const code = await texts[i];
          const sc = document.createElement("script");
          if (code != null) { sc.textContent = `${code}\n//# sourceURL=${f}`; document.body.append(sc); }
          else { sc.src = f; await new Promise((ok) => { sc.onload = sc.onerror = ok; document.body.append(sc); }); }
        }
        window.__schoolLater = null;
        loadCredits(); // ポスターの写真の出典
        initSchoolParts();
      })();
    }
    return schoolLoading;
  }
  function showOffice() {
    const M = window.Mystery;
    if (!M || !window.Office) return showHallway();
    if (!M.ready()) { M.whenReady(() => { if (/^#(\/jp)?\/office\/?$/.test(location.hash)) route(); }); return; }
    if (!M.opened()) { state.lastRoom = "office"; location.replace(`${location.pathname}${location.search}${H("/")}`); return; }
    $("#hallway").hidden = true;
    $("#classroom").hidden = true;
    $("#news").hidden = true;
    $("#lesson").hidden = true;
    window.Office.show();
  }
  window.__ensureSchool = () => ensureSchool(); // 確認用・ほかのファイル用: 学校のファイルを読んでおく（指示書 073）
  // 図書室（指示書 092）: library.js と本の索引は、図書室に入るときに読む（廊下を開くときに読む量を増やさない）
  let libLoading = null;
  function showLibrary() {
    $("#hallway").hidden = true;
    $("#classroom").hidden = true;
    $("#news").hidden = true;
    $("#lesson").hidden = true;
    { const c = $("#career"); if (c) c.hidden = true; }
    state.reopen = null; // 深い解説から戻ったときに、黒板の人を開き直さない
    if (!window.Library) {
      if (!libLoading) {
        const add = (code) => { const sc = document.createElement("script"); sc.textContent = `${code}\n//# sourceURL=library.js`; document.body.append(sc); };
        libLoading = window.loadFresh("library.js").then(add, () => new Promise((ok) => { const sc = document.createElement("script"); sc.src = "library.js"; sc.onload = sc.onerror = ok; document.body.append(sc); }))
          .then(() => initLibrary());
      }
      if (window.Touch && window.Touch.loading) window.Touch.loading(libLoading);
      libLoading.then(() => { if (window.Library && /^#(\/jp)?\/library\/?$/.test(location.hash)) route(); });
      return;
    }
    window.Library.show();
  }
  function initLibrary() {
    if (!window.Library) return;
    const jpIds = () => schools().jpIds;
    window.Library.init({
      edition: () => state.edition,
      stories: () => loadStories().then(() => state.stories || {}),
      // 索引の1人 → 黒板の人（id か、前の ID、Wikidata の番号、名前で探す）
      person: (k, x) => {
        const all = state.allById || (state.allById = new Map(state.all.nodes.map((n) => [n.id, n])));
        return all.get(k) || all.get(canonId(k)) || state.all.nodes.find((n) => (n.alt || []).includes(k) || (x && x.qid && n.qid === x.qid) || (x && x.name && n.name === x.name)) || null;
      },
      isJp: (n) => jpIds().has(n.id),
      name: (n, jp) => (jp && n.ja ? n.ja : n.name),
      rooms: () => (state.data.rooms || []).map((r) => ({ id: r.id, name: roomName(r.id) })),
      isRead: (k, n) => { const L = readLog().people, x = L[canonId(n ? n.id : k)]; return !!(x && x.deep); },
      face: (n, size) => miniFace(n, size),
      resume: () => resumeList(), // 読みかけの本（指示書 107）
      open: (k, o) => { state.deepFromApp = true; state.deepListen = o && o.listen ? k : null; location.hash = `#${state.edition === "jp" ? "/jp" : ""}/deep/${encodeURIComponent(k)}`; },
      back: () => { state.lastRoom = "library"; location.hash = H("/"); }, // 廊下の図書室のドアの前へ
      // 本のない人を探したとき（指示書 102）: 両方の棟の黒板の人から名前で探し、黒板でその人を開く
      findPerson: (q) => {
        const norm = (s) => (window.Requests && window.Requests.norm ? window.Requests.norm(s) : String(s || "").normalize("NFKC").toLowerCase().replace(/\s+/g, ""));
        const t = norm(q);
        if (t.length < 2) return null;
        const keys = (n) => [n.name, n.ja].filter(Boolean).map(norm);
        const all = state.all.nodes;
        return all.find((n) => keys(n).some((k) => k === t)) || all.find((n) => keys(n).some((k) => k.includes(t))) || null;
      },
      board: (n) => goNode(n),
    });
  }
  function route() {
    // 学校の中は、分けた項目（指示書 077）も使うので読んでおく（黒板を直接開いたときは、8秒あとか、解説を開いたときに読む）
    if (state.moreInfo && !BOARD_ONLY.test(location.hash)) ensureMore();
    // 学校の画面へ行くときは、先に学校のファイルを読む（黒板を直接開いたときだけ。指示書 073）
    if (window.__schoolLater && !BOARD_ONLY.test(location.hash)) {
      const p = ensureSchool();
      if (window.Touch && window.Touch.loading) window.Touch.loading(p);
      p.then(() => route());
      return;
    }
    // 校内News の「戻る」で、開く前の画面へ戻れるように
    // リクエスト係の端末にする・やめる（画面には書かない。指示書 015）
    if (/^#\/request-(on|off)\/?$/.test(location.hash)) {
      const on = location.hash.includes("-on");
      if (window.Requests) window.Requests.setOn(on);
      toast(on ? "この端末でリクエストできるようにしました" : "この端末のリクエストをやめました");
      location.replace(`${location.pathname}${location.search}#/`);
      return;
    }
    if (window.Requests) window.Requests.closeSheet();
    closeHallSearch("route");
    closeSchoolMenu();
    const rq = $("#requests");
    if (rq && !rq.hidden && state.curHash !== location.hash) rq.hidden = true; // 画面が変わったら、リクエストの一覧は閉じる
    const prev = state.curHash;
    state.curHash = location.hash;
    if (state.pathReturn && !/^#(\/jp)?\/(room|deep|path)\//.test(location.hash)) state.pathReturn = null; // 道（指示書 120）から離れた
    if (state.tt && !/^#(\/jp)?\/(today|deep|path|year)\//.test(location.hash)) state.tt = null; // 今日の時間割（指示書 125）から離れた
    // 深い解説（指示書 044）: #/deep/<id>。下の画面はそのまま、上に広げて開く
    const dm = location.hash.match(/^#(?:\/jp)?\/deep\/([^/?]+)\/?$/);
    if (dm) { showDeep(decodeURIComponent(dm[1]), prev); return; }
    if ($("#deep") && !$("#deep").hidden) {
      // 端末の「戻る」で閉じたときも、× と同じく、その人の解説を開き直す
      if (state.deepFromApp && state.deepFor && !state.deepLesson) state.reopen = state.deepFor;
      state.deepFromApp = false;
      hideDeep();
    }
    // 2人をつなぐ道（120）とその年の音楽（124）の画面は、ほかの画面へ移ったら閉じる（このサイトについて・校内News などへ移ったときも、上に残らないように）
    if (window.PathView && !/^#(\/jp)?\/path\//.test(location.hash)) window.PathView.hide();
    if (window.YearView && !/^#(\/jp)?\/year\//.test(location.hash)) window.YearView.hide();
    // 今日の時間割（125）の画面は、ほかの画面へ移ったら閉じる（このサイトについて などへ移ったときも、上に残らないように）
    if (window.Timetable && !/^#(\/jp)?\/today\/?$/.test(location.hash)) window.Timetable.hide();
    if (window.RockMap && !/^#(\/jp)?\/rock\/?$/.test(location.hash)) window.RockMap.hide(); // ロックの街めぐりの板書
    if (window.Office && !/^#(\/jp)?\/office\/?$/.test(location.hash)) window.Office.hide(); // 校長室（指示書 074）から出た
    if (window.Library && !/^#(\/jp)?\/library\/?$/.test(location.hash)) window.Library.hide(); // 図書室（指示書 092）から出た
    const ed = editionOf(location.hash);
    if (ed !== state.edition) { applyEdition(ed); $("#classroom").hidden = true; }
    let hash = ed === "jp" ? "#" + (location.hash.slice(4) || "/") : location.hash;
    // ツアー（指示書 068）: #/tour は廊下を開いてツアーを始める（使っている人も、ここから見られる）
    if (/^#\/tour\/?$/.test(hash)) {
      history.replaceState(null, "", `${location.pathname}${location.search}${H("/")}`);
      state.curHash = location.hash;
      state.tourNow = true;
      return route();
    }
    // このサイトについて（指示書 051）
    if (/^#\/about\/?$/.test(hash)) {
      if (prev && !/^#(\/jp)?\/about\/?$/.test(prev)) state.aboutBack = prev;
      if (!prev) state.aboutBack = null;
      return showAbout();
    }
    { const a = $("#about"); if (a) a.hidden = true; }
    // 音楽室（指示書 010）: #/music/ は部屋、#/music/<楽器>/<人> はその楽器の名手の年表
    { const c = $("#music"); if (c && ed !== "music") c.hidden = true; }
    if (ed === "music") {
      $("#news").hidden = true; $("#lesson").hidden = true;
      { const c = $("#career"); if (c) c.hidden = true; }
      if (prev && !/^#\/music(\/|$)/.test(prev)) state.musicBack = prev;
      if (!prev) state.musicBack = null;
      const im = location.hash.replace(/^#\/music\/?/, "").match(/^([a-z]+)(?:\/(.*))?$/);
      const inst = im && INSTS.some((x) => x[0] === im[1]) ? im[1] : null;
      const count = inst ? (state.data.rooms.find((r) => r.id === inst) || {}).count : 0;
      if (!inst || !count) {
        // データを作り直す前は、名手のいない楽器は「準備中」
        if (inst) note(`${instName(inst)}の名手は準備中です`, 2.6);
        return showMusic(inst && !count ? inst : null);
      }
      hash = `#/room/${inst}/${im[2] || ""}`;
      { const c = $("#music"); if (c) c.hidden = true; }
      if (state.musicGenre && !state.data.nodes.some((n) => n.rooms.includes(inst))) { state.musicGenre = ""; applyEdition("music"); }
    }
    const nm = hash.match(/^#\/news(?:\/([a-z]+))?\/?$/);
    if (nm) {
      // 戻る先は、最初に校内News を開いた画面。校内News から行った黒板から戻ってきたときは変えない（指示書 016）
      const fromBoard = state.newsAway && /^#(\/jp)?\/room\//.test(prev || "");
      if (prev && !/^#(\/jp)?\/news(\/|$)/.test(prev) && !fromBoard) state.newsBack = prev;
      if (!prev) state.newsBack = null;
      state.newsAway = false;
      return showNews(nm[1]);
    }
    $("#news").hidden = true;
    // 進路相談室（指示書 024）。#/career/<id> は、その人で相談を始める
    const cm = hash.match(/^#\/career(?:\/([^/]+))?\/?$/);
    if (cm) {
      if (prev && !/^#(\/jp)?\/career(\/|$)/.test(prev)) state.careerBack = prev;
      if (!prev) state.careerBack = null;
      if (window.School) window.School.hide();
      // 進路相談室はアルバムの一覧とジャンルを使うので、分けた項目が届くのを待つ（読めなかったときは、ある分で始める。指示書 077）
      if (state.moreInfo && !state.moreFailed && window.Career) {
        const h0 = location.hash, p = ensureMore();
        if (window.Touch && window.Touch.loading) window.Touch.loading(p);
        p.then(() => { if (location.hash === h0) route(); });
        return;
      }
      return window.Career ? window.Career.show(cm[1] ? canonId(decodeURIComponent(cm[1])) : null) : showHallway();
    }
    { const c = $("#career"); if (c) c.hidden = true; }
    // 校長室（指示書 074）: #/office/。扉がまだ開いていないときは、廊下の校長室の扉の前へ
    if (/^#\/office\/?$/.test(hash)) return showOffice();
    // 図書室（指示書 092）: #/library/（日本の学校は #/jp/library/）
    if (/^#\/library\/?$/.test(hash)) return showLibrary();
    // 職員室と特別授業（指示書 014）
    if (/^#\/staff\/?$/.test(hash)) return showStaff();
    const lm = hash.match(/^#\/lesson\/([^/]+)\/?(\d*)$/);
    if (lm) {
      if (prev && !/^#(\/jp)?\/lesson\//.test(prev)) state.lessonBack = prev;
      return showLesson(canonId(decodeURIComponent(lm[1])), lm[2] ? +lm[2] : 0);
    }
    $("#lesson").hidden = true;
    // 2人をつなぐ道（指示書 120）: #/path/<A>/<B>/<何番目>。B がないときは相手を選ぶ欄
    const pm = hash.match(/^#\/path\/([^/]+)\/?([^/]*)\/?(\d?)\/?$/);
    if (pm) {
      if (prev && !/^#(\/jp)?\/path\//.test(prev) && !(state.pathReturn && prev.startsWith(H("/room/")))) state.pathFrom = prev;
      return showPath(canonId(decodeURIComponent(pm[1])), pm[2] ? canonId(decodeURIComponent(pm[2])) : null, pm[3] ? +pm[3] : 0);
    }
    if (window.PathView) window.PathView.hide();
    // 今日の時間割（指示書 125）: #/today/。「← 戻る」の先は、時間割を開く前の画面
    if (/^#\/today\/?$/.test(hash) && ed !== "music") {
      if (!/^#(\/jp)?\/(today|deep|path|year)\//.test(prev || "")) state.todayFrom = prev || null;
      return showToday();
    }
    if (window.Timetable) window.Timetable.hide();
    // ロックの街めぐりの板書: #/rock/。「← 戻る」の先は、開く前の画面（板書から行った黒板から戻ったときは変えない）
    if (/^#\/rock\/?$/.test(hash) && ed !== "music") {
      if (!state.rockAway && !/^#(\/jp)?\/rock\//.test(prev || "")) state.rockFrom = prev || null;
      state.rockAway = false;
      return showRock();
    }
    if (!/^#\/room\//.test(hash)) state.rockAway = false;
    // その年の音楽（指示書 124）: #/year/<年>。年がないときは前に見た年（なければ50年前）
    const ym = hash.match(/^#\/year\/?(\d{0,4})\/?$/);
    if (ym && ed !== "music") {
      // 「← 戻る」の先は、年を開く前の画面。年から行った黒板から戻ってきたときは変えない
      if (!state.yearAway && !/^#(\/jp)?\/year\//.test(prev || "")) state.yearFrom = prev || null;
      state.yearAway = false;
      return showYear(ym[1] ? +ym[1] : lastYear());
    }
    if (window.YearView) window.YearView.hide();
    if (!/^#\/room\//.test(hash)) state.yearAway = false;
    const m = hash.match(/^#\/room\/([^/]+)\/?(.*)$/);
    if (!m || !state.data.rooms.some((r) => r.id === m[1])) return showHallway();
    const room = m[1];
    let center = decodeURIComponent(m[2] || "");
    // 前の ID（別名）の URL は、今の ID に直して開く（指示書 037）。履歴は増やさない
    if (center && !state.byId.has(center) && state.byId.has(canonId(center))) {
      center = canonId(center);
      const fixed = H(`/room/${room}/${encodeURIComponent(center)}`);
      history.replaceState(null, "", fixed);
      state.curHash = location.hash;
    }
    // 学校が分かれる前の URL（世界の教室にいた日本の人）は、その人の学校で開き直す。履歴は増やさない
    if (center && !state.byId.has(center) && state.edition === "world" && schools().jpIds.has(center)) {
      location.replace(`${location.pathname}${location.search}#/jp/room/${room}/${encodeURIComponent(center)}`);
      return;
    }
    if (!state.byId.has(center)) center = defaultCenter(room);
    if (!center) return showHallway();
    if (state.pathReturn) showPathReturn(); else hidePathReturn();
    const roomChanged = room !== state.room || $("#classroom").hidden;
    state.room = room;
    if (roomChanged && state.edition !== "music") bumpRoom("school.visits", roomKey(room)); // 教室に入った回数（校長室の「今日の気分は?」。指示書 071）
    if (center !== state.center) state.expanded.clear();
    state.center = center;
    $("#hallway").hidden = true;
    if (window.School) window.School.hide();
    state.lastRoom = room;
    $("#classroom").hidden = false;
    const jpPrefix = state.edition === "jp" ? "日本の" : "";
    const title = state.edition === "music" ? `音楽室: ${roomName(room)}の名手` : `${jpPrefix}${roomName(room)}の教室`;
    // スマホでは上のバーが狭いので、音楽室は「ギターの名手」だけにする（「← 音楽室」で音楽室だと分かる）
    $("#room-title").textContent = state.edition === "music" && isMobile() ? `${roomName(room)}の名手` : title;
    document.title = `${title} — ${state.byId.get(center).name}`;
    $("#to-hallway").textContent = state.edition === "music" ? "← 音楽室" : "← 廊下";
    $("#to-hallway").title = state.edition === "music" ? "音楽室へ戻る" : "廊下へ戻る";
    fillMusicBar(room);
    if (roomChanged) fillSearch();
    render(roomChanged);
    // 人をタップして移ってきたときだけ、その人を選んだ状態にして左右の列を出す。
    // 教室に入ったばかりのときは、だれも選ばない（影響の白い線だけ）
    $("#panel").hidden = true;
    const sel = state.pendingSelect;
    state.pendingSelect = false;
    if (sel) { markSelected(center); showSides(center); glideTo(center); } else { markSelected(null); hideSides(); }
    // キーボードで人を選んで黒板が描き直されたときは、その人に選択を戻す（指示書 109）
    if (state.kbHop) { const id = state.kbHop; state.kbHop = null; const g = [...$("#nodes").children].find((q) => q.dataset.id === id); if (g && document.activeElement === document.body) g.focus({ preventScroll: true }); }
    trailPush(center);
    // 深い解説を閉じて戻ってきたときは、その人の解説を開き直す（指示書 044）
    if (state.reopen) { const x = state.reopen; state.reopen = null; if (state.byId.has(x)) select(x); }
    boardGuideMaybe();
  }

  // ---------------------------------------------------------------- ツアーと黒板の最初の案内（指示書 068）
  // docs/tour.js は、自動で出すときと「ツアーを見る」「？」を押したときにだけ読み込む（廊下を開く速さを落とさない）
  let tourLoading = null;
  // 世界の学校と日本の学校の行き来（指示書 069 の3回目）。廊下から別の学校の廊下へ行くときだけ、移動の場面を出す。
  // travel.js は廊下を開いたあとで読む（黒板だけのときは読まない）
  let travelLoading = null;
  function loadTravel() {
    if (window.Travel) return Promise.resolve(window.Travel);
    if (!travelLoading) {
      travelLoading = fetch("travel.js", { cache: "no-cache" }).then((r) => (r.ok ? r.text() : Promise.reject(new Error("travel.js")))).then((code) => {
        const sc = document.createElement("script");
        sc.textContent = `${code}\n//# sourceURL=travel.js`;
        document.body.append(sc);
        return window.Travel;
      }).catch(() => { travelLoading = null; return null; });
    }
    return travelLoading;
  }
  const inCorridor = () => { const r = $("#school"); const d = window.School && window.School._debug && window.School._debug(); return !!(r && !r.hidden && d && d.scene === "corridor"); };
  function travelTo(hash) {
    const to = /^#\/jp\//.test(hash) ? "jp" : "world";
    if (window.Travel && window.Travel.running()) return; // 続けて押しても、1つだけ
    if (!inCorridor() || (state.edition === "jp" ? "jp" : "world") === to) { location.hash = hash; return; }
    loadTravel().then((T) => {
      const ready = () => inCorridor() && (window.School._debug().edition === "jp") === (to === "jp");
      if (!T || !T.start({ to, go: () => { location.hash = hash; }, ready, sky: window.School.sky ? window.School.sky() : null })) location.hash = hash;
    });
  }
  function loadTour() {
    if (window.Tour) return Promise.resolve(window.Tour);
    if (!tourLoading) {
      tourLoading = fetch("tour.js", { cache: "no-cache" }).then((r) => (r.ok ? r.text() : Promise.reject(new Error("tour.js")))).then((code) => {
        const sc = document.createElement("script");
        sc.textContent = `${code}\n//# sourceURL=tour.js`;
        document.body.append(sc);
        return window.Tour;
      }).catch(() => { tourLoading = null; return null; });
    }
    return tourLoading;
  }
  const tourSeen = () => { try { return JSON.parse(store.get("tour.v1") || "{}") || {}; } catch (_) { return {}; } };
  // すでに使っている人（5秒の案内を見た、持ち物・謎解き・読んだ解説・ハートの記録がある）には、自動で出さない
  const usedBefore = () => !!(store.get("touch.tour.corridor") || store.get("items.v1") || store.get("mystery.v1") || store.get("school.read") || store.get("hearts") || store.get("principal.v1"));
  function tourAtCorridor() {
    if (state.tourNow) { state.tourNow = false; loadTour().then((T) => T && setTimeout(() => T.start(), 300)); return; }
    if (window.Tour && window.Tour.active()) return;
    const seen = tourSeen();
    if (seen.intro || usedBefore()) return;
    // 廊下が描かれてから話しかける。それまで、廊下の5秒の案内は待たせる（「自分で歩く」を選んだら、そのあと出る）
    const T0 = window.Touch;
    if (T0 && T0.hold) T0.hold(true);
    const release = () => { if (T0 && T0.hold && !(window.Tour && window.Tour.active())) T0.hold(false); };
    setTimeout(() => {
      if ($("#school").hidden || tourSeen().intro) { release(); return; }
      loadTour().then((T) => { if (T && !T.active() && !$("#school").hidden) T.intro(); else release(); }, release);
    }, 900);
  }
  function boardGuideMaybe() {
    if (state.edition === "music") return;
    if (window.Tour && window.Tour.active()) return; // ツアーの途中なら、ツアーが黒板の案内をする
    if (tourSeen().board || store.get("touch.tour.board") || store.get("school.read") || store.get("hearts")) return;
    loadTour().then((T) => { if (T && !T.active() && !$("#classroom").hidden && !tourSeen().board) T.board(); });
  }
  // tour.js が今の画面を読むためのもの
  window.__tourApp = {
    view() {
      if (!$("#classroom").hidden) return "board";
      const sc = $("#school");
      if (sc && !sc.hidden && window.School && window.School._debug) {
        const s = (window.School._debug() || {}).scene;
        if (s === "corridor" || s === "classroom") return s;
      }
      return "other";
    },
    edition: () => state.edition,
    center: () => state.center,
    selected: () => state.selected,
    exists: (id) => !!(id && state.byId.has(id)),
    name: (id) => { const n = state.byId.get(id); return n ? dispName(n) : ""; },
    vertical: () => isVertical(),
    touch: () => pressKind === "touch",
    nodeBox(id) {
      if (!id) return null;
      const g = [...document.querySelectorAll("#nodes .node:not(.hidden)")].find((x) => x.dataset.id === id);
      const c = g && (g.querySelector(".ring") || g);
      const r = c ? c.getBoundingClientRect() : null;
      return r && r.width ? r : null;
    },
    linked: (id) => (id ? [...sideList(id, "out"), ...sideList(id, "in")].map((x) => x.to) : []),
    overlayOpen: () => !$("#panel").hidden || !$("#node-menu").hidden || !!($("#deep") && !$("#deep").hidden),
    principalOpen: () => !!(window.Mystery && window.Mystery.opened && window.Mystery.opened()),
    toCorridor: () => { location.hash = H("/"); },
    enterRoom: (room) => { if (window.School) window.School.enterClassroom(room); },
    toBoard: () => { if (window.School && window.School.toBoard) window.School.toBoard(); },
    toNews: () => { location.hash = "#/news"; },
    openSearch() {
      if (!$("#classroom").hidden) { const i = $("#search-input"); if (i) i.focus(); return; }
      const b = $("#school-search-open"); if (b) b.click();
    },
    // 校長室・進路相談室: 廊下の案内図のボタンと同じ動き（場所は決め打ちにしない）
    toPrincipal() { atCorridor(() => window.School.goShortcut("spot-principal")); },
    toCareer() { atCorridor(() => window.School.goDoor("career")); },
  };
  function atCorridor(fn) {
    const ok = () => window.School && window.School._debug && (window.School._debug() || {}).scene === "corridor" && !$("#school").hidden;
    if (!ok()) location.hash = H("/");
    let n = 0;
    const t = setInterval(() => { if (ok() || ++n > 40) { clearInterval(t); if (ok()) fn(); } }, 150);
  }

  function fillSearch() {
    const list = $("#artist-list");
    list.replaceChildren();
    const names = state.data.nodes.filter((n) => inRoom(n)).slice(0, 3000);
    for (const n of names) list.append(h("option", { value: n.ja && n.ja !== n.name ? `${n.name}（${n.ja}）` : n.name }));
  }

  function findByText(text) {
    const t = text.trim().toLowerCase().replace(/（.*）$/, "");
    if (!t) return null;
    const exact = state.data.nodes.find((n) => n.name.toLowerCase() === t || (n.ja || "").toLowerCase() === t);
    if (exact) return exact;
    return state.data.nodes.find((n) => n.name.toLowerCase().includes(t) || (n.ja || "").toLowerCase().includes(t));
  }

  // ---------------------------------------------------------------- 誰を描くか
  function buildTree() {
    // 多めに描いて、ズームの具合で有名な人から順に見せる（updateDetail）
    const k1 = isMobile() ? 18 : 26;
    const k2 = isMobile() ? 4 : 6;
    const kExp = isMobile() ? 10 : 14;
    const tree = new Map();
    // 音楽室の年表には、その楽器の名手だけを並べる。ほかの楽器の人は、人を選んだときの左右の列にだけ出す（指示書 040）
    const onBoard = (to) => state.edition !== "music" || inRoom(state.byId.get(to));
    tree.set(state.center, { id: state.center, depth: 0, parent: null, edge: null, children: [] });
    const queue = [state.center];
    const grow = () => { while (queue.length) {
      const id = queue.shift();
      const node = tree.get(id);
      const n = state.byId.get(id);
      // node.forward: 「後の時代へ続く」枝。今の時代まで線がつながるように、新しい人の方へだけ伸ばしていく
      const canGrow = node.depth < 2 || state.expanded.has(id) || node.forward;
      if (!canGrow || node.depth >= 8) continue;
      // よその教室の人（ドア）は、広げると言われないかぎり広げない
      if (node.depth > 0 && !inRoom(n) && !state.expanded.has(id)) continue;
      const limit = node.depth === 0 ? k1 : state.expanded.has(id) ? kExp : node.forward && node.depth >= 2 ? 0 : k2;
      let added = 0;
      for (const { to, e } of state.adj.get(id)) {
        if (added >= limit) break;
        if (!state.types.has(e.type) || tree.has(to) || !onBoard(to)) continue;
        // 年が分からない人は年表のどこにも置けないので載せない（詳しい画面のつながり一覧には出る）
        if (!yearOf(to)) continue;
        tree.set(to, { id: to, depth: node.depth + 1, parent: id, edge: e, children: [] });
        node.children.push(to);
        queue.push(to);
        added++;
      }
      // 5年以上あとの人とのつながりを、強い順に少しだけ足す（時代を下っていく枝）
      const y0 = yearOf(id);
      let fwd = node.depth === 0 ? 4 : 2;
      for (const { to, e } of state.adj.get(id)) {
        if (fwd <= 0 || !y0) break;
        if (!state.types.has(e.type) || tree.has(to) || !onBoard(to)) continue;
        const y = yearOf(to);
        if (!y || y < y0 + 5) continue;
        tree.set(to, { id: to, depth: node.depth + 1, parent: id, edge: e, children: [], forward: true });
        node.children.push(to);
        queue.push(to);
        fwd--;
      }
    } };
    grow();
    // 渡り歩いてきた人（枝の外にいた人も）からも枝を伸ばす
    for (const id of state.expanded) {
      if (tree.has(id) || !state.byId.has(id) || !yearOf(id) || !onBoard(id)) continue;
      tree.set(id, { id, depth: 1, parent: null, edge: null, children: [] });
      queue.push(id);
      grow();
    }
    // つながりの枝に入らなかった同じ教室の人も、うしろに控えさせる。
    // ズームインしたときに、その時代の人がたくさん並ぶように（線はなくても年の位置に出る）
    // スマホは控えを減らして軽くする。音楽室はその楽器の名手だけなので、全員が入る数にする
    const bgMax = !isMobile() ? 700 : state.edition === "music" ? 500 : 200;
    // 控えの人は、つながりの枝にいる人の時代の範囲だけ。ずっと昔の人がひとりいるだけで
    // 誰もいない何百年ぶんの年表が出てしまわないように
    const ys = [...tree.keys()].map(yearOf).filter(Boolean);
    // 音楽室は、その楽器の名手の全員を控えに入れる（ほかの楽器の人を並べない分、名手を多く見せる。指示書 040）
    const music = state.edition === "music";
    const lo = music ? -Infinity : Math.min(...ys) - 10, hi = music ? Infinity : Math.max(...ys) + 10;
    const bg = state.data.nodes.filter((n) => !tree.has(n.id) && n.rooms.includes(state.room) && n.since && n.since >= lo && n.since <= hi)
      .sort((a, b) => importance(b.id) - importance(a.id)).slice(0, bgMax);
    for (const n of bg) tree.set(n.id, { id: n.id, depth: 9, parent: null, edge: null, children: [], bg: true });
    layoutTimeline(tree);
    return tree;
  }

  // ---------------------------------------------------------------- 年表に並べる
  // スマホ（縦長）は上が古く下が新しい。PC（横長）は左が古く右が新しい
  // 縦横は画面の形で決める。「横向き」を選んでいれば、スマホでも左が古く右が新しい横の年表にする
  const isVertical = () => {
    if (store.get("orient") === "h") return false;
    const r = svg().getBoundingClientRect();
    return r.height > r.width * 1.05;
  };

  // 年表の年の種類（指示書 012）。release=最初のレコード、formed=結成、active=活動を始めた年、guess=見当。since_by のない古いデータは今までどおり
  function sinceLabel(n) {
    if (!n || !n.since) return "";
    const y = n.since;
    return { formed: `結成 ${y}`, active: `活動 ${y}〜`, guess: `${y}ごろ` }[n.since_by] || `${y}〜`;
  }
  function sinceNote(n) {
    if (!n || !n.since || !n.since_by) return "";
    const y = n.since;
    return {
      release: `年表の位置（${y}年）は、最初のレコードが出た年です。`,
      formed: `年表の位置（${y}年）は、結成した年です。最初のレコードの年が分からないためです。`,
      active: `年表の位置（${y}年）は、活動を始めた年です。最初のレコードの年が分からないためです。`,
      guess: `年表の位置（${y}年ごろ）は、生まれた年などから見当を付けた年です。`,
    }[n.since_by] || "";
  }
  function yearOf(id) {
    const n = state.byId.get(id);
    return n && n.since ? n.since : null;
  }

  function layoutTimeline(tree) {
    const vertical = isVertical();
    state.vertical = vertical;
    const ppy = state.ppy[vertical ? "v" : "h"];
    // 年が分からない人は、つながっている人の年の平均にする
    const years = new Map();
    for (const t of tree.values()) years.set(t.id, yearOf(t.id));
    for (let pass = 0; pass < 3; pass++) {
      for (const t of tree.values()) {
        if (years.get(t.id) != null) continue;
        const near = [t.parent, ...t.children].map((x) => years.get(x)).filter((y) => y != null);
        if (near.length) years.set(t.id, Math.round(near.reduce((a, b) => a + b, 0) / near.length));
      }
    }
    for (const t of tree.values()) if (years.get(t.id) == null) years.set(t.id, years.get(state.center) || 1970);
    const ys = [...years.values()];
    const minY = Math.floor(Math.min(...ys) / 10) * 10;
    const maxY = Math.ceil((Math.max(...ys) + 1) / 10) * 10;
    state.span = { minY, maxY, ppy };
    const pos = (y) => (y - minY) * ppy;

    for (const t of tree.values()) { t.year = years.get(t.id); t.tbase = pos(t.year); }
    // 有名な人から順に番号をつける（ズームアウトしたとき残す順番）
    // この教室が本業の人を優先（ロックの教室で歌謡ポップの大物ばかり残らないように）
    const fame = (t) => {
      const n = state.byId.get(t.id);
      // 枝に入っていない控えの人は、つながっている人より後回し（寄ったときに出てくる）
      return importance(t.id) * (n.rooms[0] === state.room ? 2 : inRoom(n) ? 1 : 0.5) * (t.bg ? 0.3 : 1);
    };
    const center = tree.get(state.center);
    const rest = [...tree.values()].filter((t) => t !== center).sort((a, b) => fame(b) - fame(a) || a.depth - b.depth);
    rest.forEach((t, i) => { t.rank = i + 1; });
    center.rank = 0;
    pack(tree, state.cardScale || 1, 400);
  }

  // 列に詰める。sc はカードの拡大率（ズームアウト中は大きくして読める大きさを保つ）。
  // 年の位置は動かさず、有名な人から順に、真ん中に近い空いた列へ。maxLane を超える人は隠す
  function pack(tree, sc, maxLane, maxShown = Infinity) {
    const v = state.vertical;
    const L = (v ? 118 : 215) * sc; // 時間の向きのカードの長さ
    const W = (v ? 150 : 92) * sc; // 列の間隔
    const lanes = new Map();
    // 横の年表では、真ん中の人の名前は大きな字で長いので、時間の向きに長めに場所を取る（隣の名札に重ならないように。指示書 003）
    const lenOf = (t) => (!v && t.id === state.center ? L * 1.8 : L);
    const free = (lane, p, len = L) => !(lanes.get(lane) || []).some(([a, b]) => p < b && p + len > a);
    // 選んだ人とつながっている人を先に置く（光らせる人が重ならないように）
    const lit = state.forceLit || new Set();
    // 地域で絞っているときは、その地域の人を先に置いて見せる
    const pick = regionPick();
    const pri = (t) => (t.id === state.center ? -2 : t.id === state.selected || lit.has(t.id) ? -1 : pick && areaOf(t.id) === pick ? -0.5 : 0);
    const order = [...tree.values()].sort((a, b) => pri(a) - pri(b) || a.rank - b.rank);
    // 見せる人を決める: 有名な順に maxShown 人 ＋ 各年代の上位2人（引いても今の時代まで見えるように）
    const allowed = new Set(order.slice(0, maxShown).map((t) => t.id));
    const perDecade = new Map();
    for (const t of order) {
      const y = yearOf(t.id);
      if (!y) continue;
      const d = Math.floor(y / 10);
      const c = perDecade.get(d) || 0;
      if (c < 2) { allowed.add(t.id); perDecade.set(d, c + 1); }
    }
    allowed.add(state.center);
    if (state.selected) allowed.add(state.selected);
    for (const id of lit) allowed.add(id);
    // 地域で分けるときは、時間でない方の軸を地域の帯に分け、その中に詰める
    const bands = regionOn() ? makeBands(order.filter((t) => allowed.has(t.id)), maxLane) : null;
    state.bands = bands;
    let off = 0;
    for (const t of order) {
      if (!allowed.has(t.id)) {
        t.hidden = true;
        if (t.lane == null) t.lane = 0;
        const c = (t.lane - off) * W;
        if (v) { t.x = c; t.y = t.tbase; } else { t.x = t.tbase; t.y = c; }
        continue;
      }
      const p = t.tbase - L * 0.15;
      if (bands) {
        const b = bands.find((x) => x.id === areaOf(t.id));
        t.hidden = true;
        for (const k of b.lanes) {
          if (free(k, p, lenOf(t))) {
            if (!lanes.has(k)) lanes.set(k, []);
            lanes.get(k).push([p, p + lenOf(t)]);
            t.lane = k;
            t.hidden = false;
            break;
          }
        }
        if (t.hidden) t.lane = b.lanes[0];
        // 真ん中の人の列を 0 にそろえる（ズームで帯の列数が変わっても、真ん中の人は動かない）
        if (t.id === state.center) off = t.lane;
        const c = (t.lane - off) * W;
        if (v) { t.x = c; t.y = t.tbase; } else { t.x = t.tbase; t.y = c; }
        continue;
      }
      const side = t.parent ? Math.sign(tree.get(t.parent).lane || 0) || 1 : 1;
      t.hidden = true;
      for (let d = 0; d <= maxLane * 2; d++) {
        const k = Math.ceil(d / 2) * (d % 2 ? side : -side);
        if (free(k, p, lenOf(t))) {
          if (!lanes.has(k)) lanes.set(k, []);
          lanes.get(k).push([p, p + lenOf(t)]);
          t.lane = k;
          t.hidden = false;
          break;
        }
      }
      if (t.hidden && t.lane == null) t.lane = 0;
      const c = t.lane * W;
      if (v) { t.x = c; t.y = t.tbase; } else { t.x = t.tbase; t.y = c; }
    }
    const ls = order.filter((t) => !t.hidden).map((t) => t.lane);
    state.laneOff = bands ? off : 0;
    state.laneRange = bands ? [bands[0].from - off, bands[bands.length - 1].to - 1 - off, W] : [Math.min(...ls), Math.max(...ls), W];
  }

  // ---------------------------------------------------------------- 地域の帯
  const REGIONS = [["na", "北米"], ["uk", "イギリス"], ["eu", "ヨーロッパ"], ["as", "アジア・オセアニア"], ["la", "中南米・アフリカ"], ["xx", "国が不明"]];
  const areaOf = (id) => (state.byId.get(id) || {}).area || "xx";
  // 日本版は全員日本なので分けない。国のデータがまだない時も分けない
  // 地域でレーンを分けるのはやめた（人数の多い国に列が偏るため）。地域は下のバーの「地域」で絞って明るく出す
  const regionOn = () => false;
  const regionPick = () => (state.edition !== "jp" && state.hasAreas ? state.regionFilter || "" : "");
  function makeBands(shown, maxLane) {
    const count = new Map();
    for (const t of shown) count.set(areaOf(t.id), (count.get(areaOf(t.id)) || 0) + 1);
    const regs = REGIONS.filter(([id]) => count.get(id));
    const total = Math.max(regs.length, Math.min(90, maxLane * 2 + 1));
    // 人数の多い地域ほど列を多く（どの地域も最低1列）
    const wsum = regs.reduce((a, [id]) => a + Math.pow(count.get(id), 0.7), 0);
    const quota = regs.map(([id]) => Math.max(1, Math.floor((total - regs.length) * Math.pow(count.get(id), 0.7) / wsum) + 1));
    let from = 0;
    return regs.map(([id, name], i) => {
      const n = quota[i];
      const mid = from + Math.floor((n - 1) / 2);
      // 帯の真ん中の列から外へ順に使う
      const lanes = [];
      for (let d = 0; lanes.length < n; d++) {
        for (const k of d === 0 ? [mid] : [mid + d, mid - d]) if (k >= from && k < from + n && lanes.length < n) lanes.push(k);
      }
      const b = { id, name, from, to: from + n, lanes };
      from += n;
      return b;
    });
  }
  // 帯の名前（画面の端に固定して出す）
  function drawRegionLabels() {
    const box = $("#regions");
    if (!box) return;
    const bands = regionOn() ? state.bands : null;
    if (!bands || !state.laneRange) { box.replaceChildren(); return; }
    const W = state.laneRange[2];
    const { x, y, k } = state.view;
    const v = state.vertical;
    box.className = v ? "regions v" : "regions h";
    box.replaceChildren(...bands.map((b) => {
      const mid = ((b.from + b.to - 1) / 2 - state.laneOff) * W * k + (v ? x : y);
      const size = (b.to - b.from) * W * k;
      const d = h("div", { class: "region-label" }, b.name);
      d.style[v ? "left" : "top"] = `${mid.toFixed(0)}px`;
      d.style.maxWidth = v ? `${Math.max(40, size - 4).toFixed(0)}px` : "";
      if (!v) d.style.right = `${panelWidth() + 8}px`;
      return d;
    }));
  }

  // ---------------------------------------------------------------- 背景の年代
  function drawDecades() {
    const g = $("#decades");
    g.replaceChildren();
    const { minY, maxY, ppy } = state.span;
    const [lo, hi, W] = state.laneRange;
    const c0 = (lo - 2) * W - 200;
    const c1 = (hi + 2) * W + 200;
    const v = state.vertical;
    for (let y = minY, i = 0; y < maxY; y += 10, i++) {
      const p = (y - minY) * ppy;
      const len = 10 * ppy;
      el("rect", v ? { x: c0, y: p, width: c1 - c0, height: len } : { x: p, y: c0, width: len, height: c1 - c0 },
        g).setAttribute("class", i % 2 ? "band odd" : "band");
      el("line", v ? { x1: c0, y1: p, x2: c1, y2: p } : { x1: p, y1: c0, x2: p, y2: c1 }, g).setAttribute("class", "decade-line");
    }
    // 地域の帯の境目
    if (regionOn() && state.bands) {
      const t0 = -200, t1 = (maxY - minY) * ppy + 200;
      for (const b of state.bands.slice(1)) {
        const c = (b.from - state.laneOff - 0.5) * W;
        el("line", v ? { x1: c, y1: t0, x2: c, y2: t1 } : { x1: t0, y1: c, x2: t1, y2: c }, g).setAttribute("class", "region-line");
      }
    }
  }

  // ---------------------------------------------------------------- 描く
  let currentTree = null;
  let anim = null;

  function render(fit) {
    state.packKey = null;
    const tree = buildTree();
    const centerChanged = !currentTree || currentTree.get(state.center)?.depth !== 0;
    // 同じ黒板の中で人から人へ移るとき: 前の並びで、だれが画面のどこにいたかを覚えておく（前の人から次の人へ動いて見えるように）
    const before = centerChanged && !fit && currentTree && state.view && state.pos.size ? screenNow() : null;
    currentTree = tree;
    drawDecades();
    const nodesG = $("#nodes");
    const edgesG = $("#edges");
    edgesG.replaceChildren();

    const visible = new Set(tree.keys());
    const treeEdges = new Set([...tree.values()].map((t) => t.edge).filter(Boolean));
    const cross = [];
    for (const id of visible) {
      for (const { to, e } of state.adj.get(id)) {
        if (to > id || !visible.has(to) || treeEdges.has(e) || !state.types.has(e.type)) continue;
        cross.push(e);
      }
    }
    cross.sort((a, b) => b.w - a.w);
    cross.length = Math.min(cross.length, isMobile() ? 20 : 40);
    const edgeEls = [];
    for (const e of cross) edgeEls.push(drawEdge(edgesG, e, true));
    for (const e of treeEdges) {
      const p = drawEdge(edgesG, e, false);
      if (e.s !== state.center && e.t !== state.center) p.classList.add("far");
      edgeEls.push(p);
    }

    // 中心が変わったら作り直す。描き足しのときは前の位置から動かす
    if (centerChanged) { nodesG.replaceChildren(); state.pos.clear(); }
    const existing = new Map([...nodesG.children].map((g) => [g.dataset.id, g]));
    for (const [id, g] of existing) if (!visible.has(id)) g.remove();
    const targets = new Map();
    for (const t of tree.values()) {
      const g = existing.get(t.id) || drawNode(nodesG, t);
      updateNode(g, t);
      targets.set(t.id, { x: t.x, y: t.y });
      if (!state.pos.has(t.id)) {
        const p = !centerChanged && t.parent && state.pos.get(t.parent);
        state.pos.set(t.id, p ? { ...p } : { x: t.x, y: t.y });
      }
    }
    for (const id of [...state.pos.keys()]) if (!visible.has(id)) state.pos.delete(id);

    state.edgeEls = edgeEls;
    // 線を描き直しても、選んでいる人の線は見えたままにする（描き直すと線が全部消えていた）
    if (state.selected && visible.has(state.selected)) markEdges(state.selected);
    state.hopping = false;
    const hopped = !!before && startFrom(tree, before);
    if (hopped) layoutFrame(edgeEls); // 最初の1コマから、さっきと同じ所に描く
    const from = new Map([...state.pos].map(([k, v]) => [k, { ...v }]));
    let t0 = null; // 描き直しに時間がかかっても動きの前半を飛ばさないよう、最初のコマから数える
    const dur = 550;
    cancelAnimationFrame(anim);
    const step = (now) => {
      if (t0 === null) t0 = now;
      const p = Math.max(0, Math.min(1, (now - t0) / dur));
      const ease = 1 - Math.pow(1 - p, 3);
      for (const [id, to0] of targets) {
        const to = hopped ? tree.get(id) : to0; // 倍率に合わせて詰め直したあとの位置へ
        const f = from.get(id) || to;
        state.pos.set(id, { x: f.x + (to.x - f.x) * ease, y: f.y + (to.y - f.y) * ease });
      }
      layoutFrame(edgeEls);
      // 動き終わったら、今の倍率に合わせて並べ直す（教室を開いたときの倍率が 1 でないと、
      // 動きの行き先が倍率 1 の並びのままになり、全員が一列に重なっていた）
      if (p < 1) anim = requestAnimationFrame(step);
      else { state.hopping = false; state.packKey = null; updateDetail(); }
    };
    anim = requestAnimationFrame(step);
    if (fit === "all") fitView(tree);
    else if ((fit || centerChanged) && !hopped) focusCenter(tree);
  }
  // 今、画面のどこにだれがいるか（前の真ん中の人・倍率・向きも）
  function screenNow() {
    const { x, y, k } = state.view;
    const c = [...currentTree.values()].find((t) => t.depth === 0);
    const at = new Map();
    for (const [id, p] of state.pos) { const t = currentTree.get(id); if (t && !t.hidden) at.set(id, { x: p.x * k + x, y: p.y * k + y }); }
    return { at, id: c && c.id, year: c && c.year, p: c && at.get(c.id), v: state.vertical, w: svg().getBoundingClientRect().width };
  }
  // 人から人へ移るときの出だし。並びは次の人に合わせて作り直すが、次の人（いなければ前の人）が
  // さっきと同じ所に見えるように黒板を置き、そこから次の人へ動かす。倍率は変えない。置けなければ false
  function startFrom(tree, b) {
    const c = tree.get(state.center);
    if (!b.p || b.v !== state.vertical || Math.abs(b.w - svg().getBoundingClientRect().width) > 1) return false;
    focusCenter(tree, true); // 詰め直して、行き先の位置を決める
    const end = { ...state.view }, k = end.k;
    let s = b.at.get(c.id); // 次の人が前の並びにいた所
    if (!s) {
      const a = tree.get(b.id);
      if (a && !a.hidden) s = { x: b.p.x + (c.x - a.x) * k, y: b.p.y + (c.y - a.y) * k };
      else {
        const d = (c.year - b.year) * state.ppy[state.vertical ? "v" : "h"] * k; // 前の人から、年の差だけ離れた所
        s = state.vertical ? { x: b.p.x, y: b.p.y + d } : { x: b.p.x + d, y: b.p.y };
      }
    }
    state.view = { k, x: s.x - c.x * k, y: s.y - c.y * k };
    // 前からいた人は、さっき見えていた所から新しい列へ動く
    state.hopping = true;
    for (const [id, q] of b.at) if (tree.has(id)) state.pos.set(id, { x: (q.x - state.view.x) / k, y: (q.y - state.view.y) / k });
    applyView();
    glideView(end.x, end.y);
    return true;
  }

  function drawEdge(parent, e, isCross) {
    const w = 1 + e.w * (isCross ? 1.5 : 3);
    const path = el("path", { class: `edge ${e.type}${isCross ? " cross" : ""}`, "stroke-width": w.toFixed(1) }, parent);
    if (e.dir) path.setAttribute("marker-end", "url(#arrow)");
    path._e = e;
    return path;
  }

  const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

  // 押した場所にいちばん合う人を選ぶ。カードの当たり判定（名前の部分まで広い）は隣の人の顔に
  // かぶることがあり、上に描かれた人が選ばれてしまっていた。顔の円を最優先し、次に名前の文字を見る
  function pickNode(ev, fallback) {
    if (!ev.detail) return fallback; // キーボードからの決定
    const x = ev.clientX, y = ev.clientY;
    let best = null, bd = Infinity;
    for (const g of $("#nodes").children) {
      if (g.classList.contains("hidden")) continue;
      const ring = g.querySelector(".ring");
      if (!ring) continue;
      const r = ring.getBoundingClientRect();
      const d = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2));
      if (d <= (r.width / 2) * 1.3 && d < bd) { bd = d; best = g.dataset.id; }
    }
    if (best) return best;
    for (const g of $("#nodes").children) {
      if (g.classList.contains("hidden")) continue;
      for (const tx of g.querySelectorAll("text.name, text.sub")) {
        const r = tx.getBoundingClientRect();
        if (x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 4 && y <= r.bottom + 4) return g.dataset.id;
      }
    }
    return null;
  }
  function clearPick() {
    hideMenu();
    hideSides();
    if (state.selected) markSelected(null);
  }

  function drawNode(parent, t) {
    const g = el("g", { class: "node", tabindex: 0, role: "button" }, parent);
    g.dataset.id = t.id;
    // タップ（クリック）: その人を黒板の真ん中にして、左に影響を受けた人、右に影響を与えた人を出す
    // 右クリック（PC）でも、長押しと同じメニュー（解説・聴く）を出す
    g.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      const id = pickNode({ clientX: ev.clientX, clientY: ev.clientY, detail: 1 }) || t.id;
      showMenu(id);
    });
    g.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (drag.moved) return;
      if (performance.now() - (drag.longAt || 0) < 800) return; // 長押しのあとの指離しは選択にしない
      const id = pickNode(ev, t.id);
      hideMenu();
      if (id) hop(id);
      else clearPick(); // 顔にも名前にも当たっていなければ、何もないところのタップと同じ
    });
    // キーボード（指示書 109）: Enter かスペースでその人を真ん中に。真ん中の人でもう一度押すと、その人の解説を開く
    g.addEventListener("keydown", (ev) => {
      if (ev.key !== "Enter" && ev.key !== " ") return;
      ev.preventDefault();
      if (t.id === state.center && state.selected === t.id) {
        hideSides(); select(t.id);
        // 解説の中へ選択を移す。Esc で閉じると、この人に戻る
        const pn = $("#panel");
        if (pn && !pn.hidden) { state.panelFrom = g; pn.setAttribute("tabindex", "-1"); pn.focus({ preventScroll: true }); }
        return;
      }
      state.kbHop = t.id;
      hop(t.id);
    });
    return g;
  }

  // 写真（なければ頭文字をチョークで）
  function face(parent, n, r) {
    const f = state.faces && state.faces.faces[n.id];
    el("circle", { class: "ring", r: r + 3 }, parent);
    if (f) {
      const { tile, cols } = state.faces;
      const [sheet, i] = f;
      // 写真のシートを読み込んでいる間は、写真のない人と同じ頭文字の丸を見せる（写真が届くと上に重なる。指示書 004）
      el("circle", { class: "noface", r }, parent);
      const t0 = el("text", { class: "initial", "text-anchor": "middle", y: r * 0.36, "font-size": r }, parent);
      t0.textContent = [...dispName(n).replace(/^the\s+/i, "")][0] || "?";
      const holder = el("g", { "clip-path": `url(#clip-${r})` }, parent);
      const s = el("svg", { x: -r, y: -r, width: r * 2, height: r * 2,
        viewBox: `${(i % cols) * tile} ${Math.floor(i / cols) * tile} ${tile} ${tile}` }, holder);
      // 写真のシートは、その人が黒板に見えたときに初めて読み込む（隠れている控えの人の分まで読まないように。指示書 004）
      // シートは 16×8 人（指示書 073）。最後のシートは短いので、左上にそろえる
      el("image", { "data-href": faceSheet(sheet), width: cols * tile, height: (state.faces.rows || cols) * tile, preserveAspectRatio: "xMinYMin meet" }, s);
    } else {
      el("circle", { class: "noface", r }, parent);
      const t = el("text", { class: "initial", "text-anchor": "middle", y: r * 0.36, "font-size": r }, parent);
      t.textContent = [...dispName(n).replace(/^the\s+/i, "")][0] || "?";
    }
  }

  // その人の写真を読み込む（黒板に見えたことのある人だけ。指示書 004）
  function loadFace(g) {
    const im = g.querySelector("image[data-href]");
    if (im) { im.setAttribute("href", im.dataset.href); im.removeAttribute("data-href"); }
  }
  function updateNode(g, t) {
    const n = state.byId.get(t.id);
    const door = !inRoom(n);
    const key = `${t.depth === 0}|${state.vertical}|${door}|${isHearted(t.id)}`;
    g.classList.toggle("center", t.depth === 0);
    g.classList.toggle("door", door);
    if (n.groom) g.dataset.genre = n.groom; else delete g.dataset.genre; // 音楽室ではジャンルで色を分ける（指示書 010）
    g.classList.toggle("selected", state.selected === t.id);
    g._t = t;
    if (g._key === key) return;
    g._key = key;
    g.replaceChildren();
    const big = t.depth === 0;
    const r = big ? 34 : 24;
    el("rect", state.vertical
      ? { class: "hit", x: -64, y: -r - 4, width: 128, height: r * 2 + 54 }
      : { class: "hit", x: -r - 4, y: -r - 4, width: 210, height: r * 2 + 8 }, g);
    face(g, n, r);
    // ★ アーティスト's アーティスト（通好み）の印
    if (n.aa) {
      const star = el("text", { class: "aa-mark", x: r * 0.62, y: -r * 0.55, "font-size": big ? 22 : 18, "text-anchor": "middle" }, g);
      star.textContent = "★";
    }
    // ハートを付けた人の印
    if (isHearted(t.id)) {
      const heart = el("text", { class: "heart-mark", x: -r * 0.66, y: -r * 0.52, "font-size": big ? 20 : 16, "text-anchor": "middle" }, g);
      heart.textContent = "♥";
    }
    const album = (n.albums || []).find((a) => a.t);
    const sub = door ? (state.edition === "music" ? `🚪${roomName(n.rooms[0])}の年表へ` : `🚪${roomName(n.rooms[0])}の教室へ`)
      : [sinceLabel(n), album ? `『${clip(album.t, state.vertical ? 8 : 18)}』` : ""].filter(Boolean).join(" ");
    const name = el("text", { class: "name" }, g);
    const subT = el("text", { class: "sub" }, g);
    name.textContent = clip(dispName(n), state.vertical ? (big ? 18 : 15) : big ? 22 : 17);
    subT.textContent = sub;
    if (state.vertical) {
      for (const x of [name, subT]) x.setAttribute("text-anchor", "middle");
      name.setAttribute("y", r + 22);
      name.setAttribute("font-size", big ? 21 : 17);
      subT.setAttribute("y", r + 40);
    } else {
      name.setAttribute("x", r + 10);
      name.setAttribute("y", big ? -2 : -1);
      name.setAttribute("font-size", big ? 26 : 19);
      subT.setAttribute("x", r + 10);
      subT.setAttribute("y", big ? 22 : 18);
    }
    // 描き直した人が、すでに黒板に見えていた人なら、写真もすぐ読み込む（ハートを付けたときなど）
    if (g._seen && !g.classList.contains("hidden")) loadFace(g);
  }

  function layoutFrame(edgeEls) {
    positionNodes();
    const v = state.vertical;
    const sc = state.cardScale || 1;
    for (const path of edgeEls) {
      const e = path._e;
      let a = state.pos.get(e.s);
      let b = state.pos.get(e.t);
      if (!a || !b) continue;
      // 時間の流れに沿った S 字の線。写真の円の外から出す
      const ra = (e.s === state.center ? 38 : 28) * sc;
      const rb = (e.t === state.center ? 40 : 30) * sc;
      const d = v ? Math.sign(b.y - a.y) || 1 : Math.sign(b.x - a.x) || 1;
      const ax = v ? a.x : a.x + d * ra, ay = v ? a.y + d * ra : a.y;
      const bx = v ? b.x : b.x - d * rb, by = v ? b.y - d * rb : b.y;
      const m = v ? (ay + by) / 2 : (ax + bx) / 2;
      // 遠い相手への線は、間のカードを突っ切らないよう横にふくらませる
      const len = Math.abs(v ? by - ay : bx - ax);
      const bow = len > 260 ? Math.min(110, len * 0.12) * (path._side || (path._side = (e.s < e.t ? 1 : -1))) : 0;
      const c = v
        ? `C${(ax + bow).toFixed(1)},${m.toFixed(1)} ${(bx + bow).toFixed(1)},${m.toFixed(1)}`
        : `C${m.toFixed(1)},${(ay + bow).toFixed(1)} ${m.toFixed(1)},${(by + bow).toFixed(1)}`;
      path.setAttribute("d", `M${ax.toFixed(1)},${ay.toFixed(1)} ${c} ${bx.toFixed(1)},${by.toFixed(1)}`);
    }
  }

  // ---------------------------------------------------------------- ズームと移動
  const svg = () => $("#board");
  // 引いたときのカードのいちばん小さい倍率（指示書 003）。縦の年表（スマホ）は、名前（17px）が 11px 以上、年・アルバム（12.5px）が 9px 以上に。
  // 横の年表（PC）は名前（19px）が 11px 以上に（PC は横に名札が長く、大きくしすぎると隣の名札に重なるため）。年・アルバムが 9px を下回るときは出さない
  const cardMin = () => (state.vertical ? 0.73 : 0.58);
  const K_MIN = 0.03, K_MAX = 10; // クラシックの何百年ぶんから、最近の音楽の1〜2年ぶんまで
  const kToSlider = (k) => Math.round((100 * Math.log(k / K_MIN)) / Math.log(K_MAX / K_MIN));
  const sliderToK = (v) => K_MIN * Math.pow(K_MAX / K_MIN, v / 100);
  function applyView() {
    const { x, y, k } = state.view;
    $("#viewport").setAttribute("transform", `translate(${x},${y}) scale(${k})`);
    const zs = $("#zoom-slider");
    if (zs && document.activeElement !== zs) zs.value = kToSlider(k);
    // チョークのかすれも画面上で同じ細かさに（寄ってもざらざらが大きくならない）
    if (Math.abs(k - (state.chalkK || 0)) > k * 0.04) {
      state.chalkK = k;
      $("#chalk feTurbulence").setAttribute("baseFrequency", (1.3 * k).toFixed(3));
      $("#chalk feDisplacementMap").setAttribute("scale", (2.2 / k).toFixed(3));
    }
    drawRuler();
    updateDetail();
    drawRegionLabels();
    placeOverlays();
  }
  // ズームアウトすると有名な人だけ、ズームインすると細かい人まで（地図の地名と同じ考え方）。
  // カードは画面上でほぼ同じ大きさに保ち、入りきらない人は有名でない順に隠す
  function updateDetail() {
    if (!currentTree) return;
    const k = state.view.k;
    // カードと文字は、ズームしても画面上で同じ大きさ（寄ると詳しくなるだけ。raijyo さんの希望）
    // ただし引いたとき（k < 1）は、カードも少し小さくする（ピンチで縮めても見た目が変わらないとズームアウトに見えないため）
    // うんと引いたとき（クラシックの何百年ぶん）も、名前が 11px を下回らないよう、画面上で cardMin() 倍より小さくしない（指示書 003）
    const sc = Math.min(30, Math.max(1 / K_MAX, k < 1 ? Math.max(Math.pow(k, -0.75), cardMin() / k) : 1 / k));
    // 年・アルバムの字が 9px を下回るほど小さいときは、年・アルバムを出さない（名前だけにする。指示書 003）
    { const b = $("#board"); if (b) b.classList.toggle("no-sub", sc * k * (isMobile() ? 12.5 : 13.5) < 9); }
    const r = svg().getBoundingClientRect();
    const cross = state.vertical ? r.width : r.height;
    const W = (state.vertical ? 150 : 92) * sc * k;
    const maxLane = Math.max(2, Math.ceil(cross / W / 2) + 1);
    // 地図の地名と同じ: 引くと主要な人だけ、寄るほど細かい人まで（スライダーの位置で人数が決まる）
    const t = Math.max(0, Math.min(1, Math.log(k / K_MIN) / Math.log(K_MAX / K_MIN)));
    // 一番寄ったときは上限なし（画面の幅に入るだけ並ぶ）
    // 画面に人が少ないときは boost で控えの人を多めに出す（倍率が変わったら元に戻す）
    if (!state.boostK || Math.abs(k / state.boostK - 1) > 0.15) { state.boost = 1; state.boostK = k; }
    // 音楽室はその楽器の名手だけを並べるので、空いた分だけ多めに出す（指示書 040）
    const maxShown = Math.round((14 + 1600 * Math.pow(t, 2.4)) * state.boost * (state.edition === "music" ? 1.6 : 1));
    const key = `${sc.toFixed(3)}|${maxLane}|${maxShown}|${regionPick()}`;
    // ピンチの最中は並べ直さない（重く、指に追いつかなくなるため）。カードはそのまま拡大・縮小して見せ、離したら並べ直す
    const pinching = drag.pinched && drag.pointers.size > 0;
    if (key !== state.packKey && !pinching) {
      state.packKey = key;
      state.cardScale = sc;
      pack(currentTree, sc, maxLane, maxShown);
      // 人から人へ移っている途中は、動きが新しい並びへ連れて行くので、ここで飛ばさない
      if (!state.hopping) for (const t of currentTree.values()) state.pos.set(t.id, { x: t.x, y: t.y });
      drawDecades();
      if (state.edgeEls) layoutFrame(state.edgeEls);
    }
    const lit = state.forceLit || new Set();
    const visible = new Set([...currentTree.values()].filter((t) => !t.hidden || t.id === state.selected || lit.has(t.id)).map((t) => t.id));
    const pick = regionPick();
    const inPick = (id) => !pick || areaOf(id) === pick;
    // 画面の中にいる人の数と、両端とも画面の外にいる線
    const { x: vx, y: vy } = state.view;
    const m = 30;
    const onScreen = (id, mm = m) => {
      const p = state.pos.get(id);
      if (!p) return false;
      const sx = p.x * k + vx, sy = p.y * k + vy;
      return sx > -mm && sx < r.width + mm && sy > -mm && sy < r.height + mm;
    };
    // 写真は、画面の中か、そのすぐ外（80px まで）にいる人の分だけ読む。黒板を動かすと、近づいた人の分を読む（指示書 004）
    const near = 80;
    for (const g of $("#nodes").children) {
      const show = visible.has(g.dataset.id);
      g.classList.toggle("hidden", !show);
      g.classList.toggle("dim", !inPick(g.dataset.id));
      if (show && onScreen(g.dataset.id, near)) { g._seen = true; loadFace(g); }
    }
    for (const path of $("#edges").children) {
      const e = path._e;
      path.classList.toggle("hidden", !e || !visible.has(e.s) || !visible.has(e.t));
      if (!e) continue;
      path.classList.toggle("dim", !inPick(e.s) && !inPick(e.t));
      path.classList.toggle("offscreen", !onScreen(e.s) && !onScreen(e.t));
    }
    let seen = 0;
    for (const id of visible) if (onScreen(id) && ++seen >= 6) break;
    // 動かしている間は並べ直さず、止まってから控えを足す（並べ直しは重いので）
    clearTimeout(state.boostTimer);
    if (seen < 6 && state.boost < 16 && maxShown < currentTree.size) {
      state.boostTimer = setTimeout(() => {
        state.boost *= 2;
        applyView();
      }, 300);
    }
  }

  function positionNodes() {
    const sc = state.cardScale || 1;
    for (const g of $("#nodes").children) {
      const p = state.pos.get(g.dataset.id);
      if (p) g.setAttribute("transform", `translate(${p.x.toFixed(1)},${p.y.toFixed(1)})${sc !== 1 ? ` scale(${sc.toFixed(3)})` : ""}`);
    }
  }

  // 年の目もりを押した所の年（字の近くだけ）。見つかれば、その年の音楽を開く（指示書 124）
  function rulerYear(ev) {
    if (state.edition === "music") return false;
    const ruler = $("#ruler");
    if (!ruler || ruler.hidden) return false;
    const R = ruler.getBoundingClientRect(), x = ev.clientX, y = ev.clientY;
    if (x < R.left || x > R.right || y < R.top || y > R.bottom) return false;
    const v = ruler.classList.contains("v");
    let best = null, bd = 24;
    for (const sp of ruler.querySelectorAll("span[data-y]")) {
      const r = sp.getBoundingClientRect();
      const d = v ? Math.abs(y - (r.top + r.bottom) / 2) : Math.max(0, r.left - x, x - r.right);
      if (d < bd) { bd = d; best = sp; }
    }
    if (!best) return false;
    location.hash = yearHash(+best.dataset.y);
    return true;
  }
  // 画面の端に年代の目盛り（スクロールしても見える）
  function drawRuler() {
    const ruler = $("#ruler");
    if (!state.span) return;
    const { minY, maxY, ppy } = state.span;
    const { x, y, k } = state.view;
    const v = state.vertical;
    ruler.className = v ? "ruler v" : "ruler h";
    const marks = [];
    const px = ppy * k; // 1年あたりの画面の長さ
    const step = px < 3 ? 50 : px < 9 ? 20 : px > 250 ? 1 : px > 40 ? 5 : 10;
    for (let yr = minY; yr <= maxY; yr += step) {
      const p = (yr - minY) * ppy * k + (v ? y : x);
      const decade = yr % 10 === 0;
      marks.push(`<span class="${decade ? "d" : "m"}" data-y="${yr}" style="${v ? "top" : "left"}:${p.toFixed(0)}px">${decade && !v ? yr + "年代" : yr}</span>`);
    }
    ruler.innerHTML = marks.join("");
  }
  const panelWidth = () => (window.innerWidth >= 900 && !$("#panel").hidden ? Math.min(panelW.cur, window.innerWidth * 0.92) : 0);
  // ---- 解説の幅（指示書 060）。パソコンで右の横に出るとき、左の端のつまみで変えられる。決めた幅は端末に残す
  const PW_KEY = "panel.w", PW_DEF = 380, PW_MIN = 300, PW_STEP = 20;
  const panelW = { want: (() => { const v = Number(store.get(PW_KEY)); return v >= PW_MIN && v < 5000 ? v : PW_DEF; })(), cur: PW_DEF };
  // 右の横に出る形か（スマホと、下から出る低い横画面では false）
  const panelSide = () => window.innerWidth > 640 && !window.matchMedia("(orientation: landscape) and (max-height: 500px)").matches;
  // 広いほうは画面の 70% まで。黒板の側に 320px は残す
  const panelMax = () => Math.max(PW_MIN, Math.min(window.innerWidth * 0.7, window.innerWidth - 320));
  function applyPanelW(w, save = false) {
    const v = Math.round(Math.max(PW_MIN, Math.min(panelMax(), w)));
    panelW.cur = v;
    if (save) { panelW.want = v; if (v === PW_DEF) store.del(PW_KEY); else store.set(PW_KEY, String(v)); }
    document.documentElement.style.setProperty("--panel-w", `${v}px`);
    const g = $("#panel-grip");
    if (g) { g.setAttribute("aria-valuenow", String(v)); g.setAttribute("aria-valuemin", String(PW_MIN)); g.setAttribute("aria-valuemax", String(Math.round(panelMax()))); }
    return v;
  }
  // 幅を変えたあと、選んでいる人の顔と名前が解説の下に隠れたときだけ、黒板を動かす（017・030・052 の「隠さない」）
  function panelUncover() {
    const id = state.panelFor, pn = $("#panel");
    if (!id || pn.hidden || !currentTree || !currentTree.has(id)) return;
    const box = nodeBox(id), r = pn.getBoundingClientRect();
    if (box && box.right > r.left && box.left < r.right && box.bottom > r.top && box.top < r.bottom) glideTo(id, 260);
  }
  function initPanelGrip() {
    const g = $("#panel-grip");
    if (!g) return;
    applyPanelW(panelW.want);
    let drag = null;
    g.addEventListener("pointerdown", (ev) => {
      if (!panelSide() || ev.button > 0) return;
      ev.preventDefault(); ev.stopPropagation(); // 黒板が動いたり、文字が選ばれたりしないように
      drag = { x: ev.clientX, w: panelW.cur, id: ev.pointerId };
      try { g.setPointerCapture(ev.pointerId); } catch (_) { /* ignore */ }
      g.classList.add("drag");
      document.body.classList.add("panel-dragging");
    });
    g.addEventListener("pointermove", (ev) => {
      if (!drag || ev.pointerId !== drag.id) return;
      ev.preventDefault();
      applyPanelW(drag.w + (drag.x - ev.clientX)); // 左へ動かすと広がる
    });
    const end = (ev) => {
      if (!drag || (ev && ev.pointerId !== drag.id)) return;
      drag = null;
      g.classList.remove("drag");
      document.body.classList.remove("panel-dragging");
      applyPanelW(panelW.cur, true);
      panelUncover();
    };
    g.addEventListener("pointerup", end);
    g.addEventListener("pointercancel", end);
    g.addEventListener("lostpointercapture", end);
    for (const t of ["click", "mousedown"]) g.addEventListener(t, (ev) => ev.stopPropagation());
    g.addEventListener("dblclick", (ev) => { ev.preventDefault(); ev.stopPropagation(); applyPanelW(PW_DEF, true); panelUncover(); });
    g.addEventListener("keydown", (ev) => {
      const k = { ArrowLeft: PW_STEP, ArrowRight: -PW_STEP, Home: -1e5, End: 1e5 }[ev.key];
      if (k == null) return;
      ev.preventDefault(); ev.stopPropagation();
      applyPanelW(panelW.cur + k, true);
      panelUncover();
    });
    // 窓を小さくしたら、決めた幅を今の範囲に収める（広げ直したら、決めた幅に戻る）
    window.addEventListener("resize", () => applyPanelW(panelW.want));
  }
  // 中心の人が見やすい位置に来るように（文字は等倍）
  function focusCenter(tree, keepZoom = false) {
    const r = svg().getBoundingClientRect();
    const c = tree.get(state.center);
    // 教室を開いたときの年表の幅: クラシックは何百年の流れ、ジャズ・ブルースは半世紀、ほかは10年ほど
    const roomYears = { classical: 150, jazz: 50, blues: 50 }[state.room];
    const ppy = state.ppy[state.vertical ? "v" : "h"];
    const span = state.vertical ? r.height : r.width - panelWidth();
    const k = keepZoom && state.view ? state.view.k
      : roomYears ? Math.max(K_MIN, Math.min(K_MAX, span / (roomYears * ppy)))
      : isMobile() ? 0.85 : 1;
    const width = r.width - panelWidth();
    state.view = state.vertical
      ? { k, x: 29 + (width - 58) / 2 - c.x * k, y: r.height * 0.3 - c.y * k }
      : { k, x: width * 0.4 - c.x * k, y: r.height / 2 - c.y * k };
    applyView();
  }
  function fitView(tree) {
    const r = svg().getBoundingClientRect();
    const width = r.width - panelWidth();
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const t of tree.values()) {
      minX = Math.min(minX, t.x - 70); maxX = Math.max(maxX, t.x + (state.vertical ? 70 : 220));
      minY = Math.min(minY, t.y - 40); maxY = Math.max(maxY, t.y + 70);
    }
    const k = Math.min(1.2, width / (maxX - minX + 40), r.height / (maxY - minY + 40));
    state.view = { k, x: width / 2 - ((minX + maxX) / 2) * k, y: r.height / 2 - ((minY + maxY) / 2) * k };
    applyView();
  }
  // 時間の向き（スマホは縦、PCは横）に years 年ぶんが入る倍率にし、選んでいる人（いなければ真ん中の人）へ寄る
  function zoomToYears(years) {
    if (!currentTree) return;
    // 倍率が変わると並びが詰め直され、出ていた矢印とメニューが別の人の上に残るので閉じる
    hideArrows();
    hideMenu();
    const r = svg().getBoundingClientRect();
    const ppy = state.ppy[state.vertical ? "v" : "h"];
    const len = state.vertical ? r.height : r.width - panelWidth();
    const k = Math.max(K_MIN, Math.min(K_MAX, len / (years * ppy)));
    const id = state.selected && currentTree.has(state.selected) ? state.selected : state.center;
    const t = currentTree.get(id);
    const width = r.width - panelWidth();
    state.view = state.vertical
      ? { k, x: width / 2 - t.x * k, y: r.height * 0.42 - t.y * k }
      : { k, x: width * 0.42 - t.x * k, y: r.height / 2 - t.y * k };
    applyView();
    glideTo(id, 200); // 倍率が変わると並びが詰め直されるので、その人の位置に合わせ直す
  }
  function zoomAt(factor, cx, cy) {
    const v = state.view;
    const k = Math.max(K_MIN, Math.min(K_MAX, v.k * factor));
    const f = k / v.k;
    state.view = { k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f };
    applyView();
  }

  const drag = { pointers: new Map(), moved: false, last: null, dist: 0 };
  // 指で操作する端末（スマホ・タブレット）では、重いチョークのかすれ効果を切って動きを軽くする
  const LIGHT = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
  // 慣性: 指を離した速さから、だんだん遅くなりながら流れる
  let glideRaf = 0;
  function stopGlide() { cancelAnimationFrame(glideRaf); glideRaf = 0; }
  function glide(vx, vy) {
    stopGlide();
    if (Math.hypot(vx, vy) < 0.15) return; // ゆっくり離したときは流さない
    let last = performance.now();
    const step = (now) => {
      const dt = Math.min(40, now - last);
      last = now;
      state.view.x += vx * dt;
      state.view.y += vy * dt;
      const f = Math.pow(0.995, dt); // 1ミリ秒ごとに 0.5% ずつ遅くなる
      vx *= f; vy *= f;
      applyView();
      glideRaf = Math.hypot(vx, vy) > 0.02 ? requestAnimationFrame(step) : 0;
    };
    glideRaf = requestAnimationFrame(step);
  }
  function setupPanZoom() {
    const s = svg();
    const layer = $("#chalk-layer");
    if (LIGHT) layer.removeAttribute("filter");
    const pt = (ev) => {
      const r = s.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    };
    s.addEventListener("pointerdown", (ev) => {
      const sel = window.getSelection && window.getSelection();
      if (sel && !sel.isCollapsed) sel.removeAllRanges(); // 前に選ばれた文字を外す
      // 最初の指なら、前に離し損ねた指の記録を捨てる（残っていると1本指のスワイプがピンチ＝ズームになってしまう）
      if (ev.isPrimary) drag.pointers.clear();
      stopGlide(); // 慣性で流れている最中に触ったら止める
      drag.pointers.set(ev.pointerId, pt(ev));
      drag.moved = false;
      drag.start = pt(ev);
      drag.last = drag.start;
      drag.t0 = performance.now();
      drag.vx = 0; drag.vy = 0; drag.lt = drag.t0;
      drag.view0 = { ...state.view };
      // 人の上で長押し（0.5秒、動かさない）したら、解説・聴くのメニューを出す
      clearTimeout(drag.pressTimer);
      drag.longAt = 0;
      if (drag.pointers.size === 1 && ev.button === 0 && ev.target.closest && ev.target.closest(".node")) {
        const cx = ev.clientX, cy = ev.clientY;
        drag.pressTimer = setTimeout(() => {
          if (drag.moved || drag.pointers.size !== 1) return;
          const id = pickNode({ clientX: cx, clientY: cy, detail: 1 });
          if (!id) return;
          drag.longAt = performance.now();
          if (navigator.vibrate) navigator.vibrate(12);
          showMenu(id);
        }, 500);
      }
      if (drag.pointers.size === 2) {
        const [a, b] = [...drag.pointers.values()];
        drag.dist = Math.hypot(a.x - b.x, a.y - b.y);
      }
    });
    s.addEventListener("pointermove", (ev) => {
      if (!drag.pointers.has(ev.pointerId)) return;
      const p = pt(ev);
      const prev = drag.pointers.get(ev.pointerId);
      drag.pointers.set(ev.pointerId, p);
      drag.last = p;
      if (!drag.moved && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) < 6) return;
      if (!drag.moved) {
        drag.moved = true;
        clearTimeout(drag.pressTimer); // 動かしはじめたら長押しではない
        s.classList.add("dragging");
        hideSides(); // 少しでも動かしたら、左右の列はしまう（人をタップするとまた出る）
        layer.removeAttribute("filter"); // 動かしている間はチョーク効果を止めて軽くする
        for (const id of drag.pointers.keys()) { try { s.setPointerCapture(id); } catch (_) { /* ignore */ } }
      }
      if (drag.pointers.size === 2) {
        drag.pinched = true;
        const [a, b] = [...drag.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (drag.dist) zoomAt(d / drag.dist, (a.x + b.x) / 2, (a.y + b.y) / 2);
        drag.dist = d;
      } else {
        const dx = p.x - prev.x, dy = p.y - prev.y;
        state.view.x += dx;
        state.view.y += dy;
        // 指を離したときの勢い（慣性）のために、最近の速さをならして覚えておく
        const now = performance.now(), dt = Math.max(1, now - drag.lt);
        drag.vx = 0.7 * (dx / dt) + 0.3 * (drag.vx || 0);
        drag.vy = 0.7 * (dy / dt) + 0.3 * (drag.vy || 0);
        drag.lt = now;
        applyView();
      }
    });
    const end = (ev) => {
      clearTimeout(drag.pressTimer);
      if (drag.longAt) drag.longAt = performance.now(); // 長く押し続けても、離した直後のクリックを見分けられるように
      drag.pointers.delete(ev.pointerId);
      if (drag.pointers.size < 2) drag.dist = 0;
      // 1本指で動かして離したら、その勢いで少し流れて止まる（慣性）
      if (drag.pointers.size === 0 && drag.moved && !drag.pinched && performance.now() - drag.lt < 80) glide(drag.vx, drag.vy);
      const wasPinched = drag.pinched && drag.pointers.size === 0;
      if (drag.pointers.size === 0) drag.pinched = false;
      if (wasPinched) applyView(); // ピンチ中は並べ直しを止めていたので、離したら並べ直す
      if (drag.pointers.size === 0) {
        s.classList.remove("dragging");
        if (!LIGHT) layer.setAttribute("filter", "url(#chalk)");
        setTimeout(() => (drag.moved = false), 0);
      }
    };
    s.addEventListener("click", (ev) => {
      // 長押しでメニューを出すと黒板が動き、指の下が「何もないところ」になることがある。その指離しでメニューを閉じない
      if (performance.now() - (drag.longAt || 0) < 800) return;
      if (drag.moved || ev.target.closest(".node") || performance.now() - (drag.flickAt || 0) < 500) return;
      // 長押しのあとの指離し。メニューを見せるために黒板が少し動くと、指の下が人でなくなり、ここに来てメニューを閉じていた
      if (performance.now() - (drag.longAt || 0) < 800) return;
      // 左（上）の年の目もりの年を押すと、その年の音楽へ（指示書 124）。目もりの字の近く（24px）だけ。人の上とほかの所は今までどおり
      if (rulerYear(ev)) return;
      if (!$("#arrows").hidden) { hideArrows(); hideMenu(); return; }
      // 何もないところ（線の上も含む）をタップ: だれも選んでいない状態にして、左右の列もしまう
      // 線のタップで別の人へ飛ぶのはやめた（線のそばを押すと選び直しになり、選択を外せなかったため）
      clearPick();
    });
    s.addEventListener("pointerup", end);
    s.addEventListener("pointercancel", end);
    // スマホでは指を置いたカードが先に指をつかんでいて、黒板がつかみ直すとそのカードから
    // lostpointercapture が届く。それで指を消すとスクロールが止まるので、黒板自身のものだけ見る
    s.addEventListener("lostpointercapture", (ev) => { if (ev.target === s) end(ev); });
    s.addEventListener("wheel", (ev) => {
      ev.preventDefault();
      stopGlide();
      const r = s.getBoundingClientRect();
      // ホイール（上下）はマウスの位置を中心にズーム。Shift＋ホイールや横スクロール（トラックパッド）は移動
      const pan = ev.shiftKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY);
      if (!pan) {
        const d = ev.deltaMode === 1 ? ev.deltaY * 33 : ev.deltaY; // 行単位のマウスも同じ速さに
        return zoomAt(Math.exp(-Math.max(-120, Math.min(120, d)) * (ev.ctrlKey ? 0.01 : 0.0015)), ev.clientX - r.left, ev.clientY - r.top);
      }
      const dx = ev.shiftKey && !ev.deltaX ? ev.deltaY : ev.deltaX;
      if (state.vertical) { state.view.y -= ev.shiftKey ? ev.deltaY : 0; state.view.x -= ev.shiftKey ? 0 : dx; }
      else state.view.x -= dx;
      applyView();
    }, { passive: false });
    // 時間の幅のスライダーはなくした（ピンチ・ホイールと 全体/50年/10年 のボタンで足りるため）
    const om = $("#orient-h");
    if (om) {
      om.checked = store.get("orient") === "h";
      om.addEventListener("change", () => {
        if (om.checked) store.set("orient", "h"); else store.del("orient");
        state.packKey = null;
        render(true);
      });
    }
    const rf = $("#region-filter");
    if (rf) {
      state.regionFilter = store.get("regionFilter") || "";
      rf.value = state.regionFilter;
      rf.addEventListener("change", () => {
        state.regionFilter = rf.value;
        if (rf.value) store.set("regionFilter", rf.value); else store.del("regionFilter");
        applyView();
      });
    }
    const mid = () => { const r = s.getBoundingClientRect(); return [r.width / 2, r.height / 2]; };
    $("#zoom-in").onclick = () => zoomAt(1.3, ...mid());
    $("#zoom-out").onclick = () => zoomAt(1 / 1.3, ...mid());
    // 縦のスライダーでもズーム（マウスだけで操作できるように）
    $("#zoom-slider").addEventListener("input", (ev) => zoomAt(sliderToK(+ev.target.value) / state.view.k, ...mid()));
    $("#zoom-fit").onclick = () => { if (currentTree) { fitView(currentTree); note("黒板の全体を表示しました"); } };
    // 決まった倍率へ一度で: 画面の時間の向きに 50年ぶん・10年ぶんが入るように
    // （index.html だけ古い控えが出たときもほかの操作が止まらないよう、ボタンがあるときだけ）
    for (const y of [100, 50, 10, 2]) {
      const b = $(`#zoom-${y}`);
      if (b) b.onclick = () => { zoomToYears(y); note(`${y}年ぶんが画面に入る大きさにしました`); };
    }
    $("#zoom-home").onclick = () => { if (currentTree) { focusCenter(currentTree); note("真ん中の人へ戻りました"); } };
    // ズームの部品は、要るときだけ出す（いつも出ていると、年の目盛りや人の写真に重なるため。指示書 003）。
    // 「ズーム」のボタンで開き、使い終わって6秒たつか、黒板の何もないところを押すと閉じる。ピンチ・ホイールのズームはいつでも使える
    const zoomBox = $(".zoom");
    let zt = $("#zoom-toggle");
    if (zoomBox && !zt) {
      zt = h("button", { id: "zoom-toggle", class: "chip zoom-toggle", "aria-expanded": "false", "aria-controls": "zoom-box" });
      zoomBox.id = zoomBox.id || "zoom-box";
      zoomBox.after(zt);
    }
    if (zoomBox && zt) {
      let timer = 0;
      const setOpen = (open, quiet) => {
        zoomBox.classList.toggle("closed", !open);
        zt.setAttribute("aria-expanded", open ? "true" : "false");
        zt.textContent = open ? "× ズーム" : "🔍 ズーム";
        zt.dataset.tip = open ? "ズームのボタンをしまう" : "ズームのボタン（全体・100年・10年・2年・中心）を出す";
        clearTimeout(timer);
        if (open) timer = setTimeout(() => setOpen(false, true), 6000);
        if (!quiet) note(open ? "ズームのボタンを出しました" : "ズームのボタンをしまいました");
      };
      setOpen(false, true);
      zt.addEventListener("click", (ev) => { ev.stopPropagation(); setOpen(zoomBox.classList.contains("closed")); });
      // 指やマウスを乗せている間（長押しで説明を読んでいる間など）は閉じない。離してから6秒で閉じる
      let held = false;
      const later = () => { clearTimeout(timer); timer = setTimeout(() => { if (held) later(); else setOpen(false, true); }, 6000); };
      zoomBox.addEventListener("pointerdown", () => { held = true; later(); });
      for (const t of ["pointerup", "pointercancel"]) window.addEventListener(t, () => { if (held) { held = false; if (!zoomBox.classList.contains("closed")) later(); } });
      zoomBox.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(() => setOpen(false, true), 6000); });
      s.addEventListener("pointerdown", (ev) => { if (!zoomBox.classList.contains("closed") && !ev.target.closest(".node") && !zoomBox.contains(ev.target)) setOpen(false, true); });
      state.zoomOpen = (open) => setOpen(open, true);
    }
  }

  // ---------------------------------------------------------------- 詳細パネル
  const ytMusic = (n) => `https://music.youtube.com/search?q=${encodeURIComponent(n.name)}`;
  const youtube = (n) => `https://www.youtube.com/results?search_query=${encodeURIComponent(n.name)}`;

  // ---------------------------------------------------------------- 渡り歩く
  // 人や線をタップすると、その人へカメラがすっと動き、その人のつながりが黒板に描き足される
  // ---- 選んだ人の顔と名前を、出ているパネル・メニュー・ボタンで隠さない（指示書 017）
  // 黒板の上に重なって出る部品。選んだ人の顔と名前は、このどれにも重ならない所へ運ぶ
  const COVERS = ["#legend", ".zoom:not(.closed)", "#trail", ".scale", "#sides .side", "#panel", "#node-menu", "#search-sheet", ".request-notice"];
  function coverRects(except = []) {
    const out = [];
    for (const sel of COVERS) for (const e of document.querySelectorAll(sel)) {
      if (except.includes(e) || e.hidden || e.closest("[hidden]")) continue;
      if (e.id === "panel" && e.classList.contains("full")) continue; // 「詳しく」で広げたときは隠れてよい
      const r = e.getBoundingClientRect();
      if (r.width >= 1 && r.height >= 1) out.push(r);
    }
    return out;
  }
  // 今出ているものを除いた、黒板の空き（画面の座標の四角）。
  // 部品ごとに上・下・左・右のどこで切るかを全部試し、いちばん広く残る切り方を選ぶ
  function freeRect(except = []) {
    const B = svg().getBoundingClientRect();
    const hit = (o, F) => o.right > F.left && o.left < F.right && o.bottom > F.top && o.top < F.bottom;
    const obs = coverRects(except).filter((o) => hit(o, B)).slice(0, 9);
    const gap = 6;
    let best = null;
    const rec = (F, i) => {
      if (F.right - F.left < 60 || F.bottom - F.top < 60) return;
      if (i === obs.length) {
        const a = (F.right - F.left) * (F.bottom - F.top);
        if (!best || a > best.a) best = { ...F, a };
        return;
      }
      const o = obs[i];
      if (!hit(o, F)) return rec(F, i + 1);
      rec({ ...F, top: o.bottom + gap }, i + 1);
      rec({ ...F, bottom: o.top - gap }, i + 1);
      rec({ ...F, left: o.right + gap }, i + 1);
      rec({ ...F, right: o.left - gap }, i + 1);
    };
    rec({ left: B.left, top: B.top, right: B.right, bottom: B.bottom }, 0);
    return best;
  }
  // その人の顔（写真の丸）と名前の四角（画面の座標）。final なら、並べ直しの動きが終わった位置で
  function nodeBox(id, final = false) {
    const g = [...$("#nodes").children].find((x) => x.dataset.id === id);
    if (!g) return null;
    const parts = [g.querySelector("circle.ring"), g.querySelector("text.name")].filter(Boolean).map((e) => e.getBoundingClientRect());
    if (!parts.length) return null;
    const box = { left: Math.min(...parts.map((r) => r.left)), right: Math.max(...parts.map((r) => r.right)),
      top: Math.min(...parts.map((r) => r.top)), bottom: Math.max(...parts.map((r) => r.bottom)) };
    const p = state.pos.get(id), t = currentTree && currentTree.get(id);
    if (final && p && t) {
      const k = state.view.k, dx = (t.x - p.x) * k, dy = (t.y - p.y) * k;
      box.left += dx; box.right += dx; box.top += dy; box.bottom += dy;
    }
    return box;
  }
  let glideAnim = null;
  function glideView(tx, ty, dur) {
    const { k } = state.view;
    // 遠い人ほど少し長く（0.42〜0.9秒）。近くの人へは今までどおり
    if (dur == null) dur = Math.max(420, Math.min(900, 300 + Math.hypot(tx - state.view.x, ty - state.view.y) * 0.25));
    const from = { ...state.view };
    let t0 = null; // 最初のコマから数える（render と同じ）
    cancelAnimationFrame(glideAnim);
    const step = (now) => {
      if (t0 === null) t0 = now;
      const p = Math.max(0, Math.min(1, (now - t0) / dur)); // 描くのに時間がかかると now が t0 より前になり、逆へ飛んでいた
      const e = 1 - Math.pow(1 - p, 3);
      state.view = { k, x: from.x + (tx - from.x) * e, y: from.y + (ty - from.y) * e };
      applyView();
      if (p < 1) glideAnim = requestAnimationFrame(step);
    };
    glideAnim = requestAnimationFrame(step);
  }
  // その人を、出ているもの（左右の列・解説・メニューなど）を除いた空きの真ん中へ運ぶ
  function glideTo(id, dur) {
    const t = currentTree && currentTree.get(id);
    if (!t) return;
    const r = svg().getBoundingClientRect();
    const { k } = state.view;
    const box = nodeBox(id, true);
    const F = box && freeRect();
    if (F) {
      const dx = (F.left + F.right) / 2 - (box.left + box.right) / 2;
      const dy = (F.top + F.bottom) / 2 - (box.top + box.bottom) / 2;
      return glideView(state.view.x + dx, state.view.y + dy, dur);
    }
    const width = r.width - panelWidth();
    const tx = state.vertical ? width / 2 - t.x * k : width * 0.42 - t.x * k;
    const ty = state.vertical ? r.height * 0.42 - t.y * k : r.height / 2 - t.y * k;
    glideView(tx, ty, dur);
  }

  // 人をタップ: その人を黒板の真ん中にする（よその教室の人は、その教室へ）
  function hop(id) {
    const n = state.byId.get(id);
    if (!n) return;
    hideArrows();
    hideMenu();
    if (navigator.vibrate) { try { navigator.vibrate(12); } catch (_) { /* ignore */ } }
    // 長押しで出るものの案内は、黒板の最初の案内（指示書 068）の4つ目でする
    if (!inRoom(n)) return go(n.rooms[0], id);
    if (id !== state.center) return go(state.room, id);
    // すでに真ん中の人なら、その人へカメラを戻すだけ
    markSelected(id);
    showSides(id);
    glideTo(id);
  }

  // ---- 左に「影響を受けた人」、右に「影響を与えた人」
  function sideList(id, dir) {
    const seen = new Set();
    return (state.adj.get(id) || [])
      .filter(({ to, e }) => (e.type === "influence" || e.type === "via") && (dir === "in" ? e.t === id : e.s === id) && state.byId.has(to) && !seen.has(to) && seen.add(to))
      .sort((a, b) => importance(b.to) - importance(a.to));
  }
  function outsideList(id, dir) {
    const seen = new Set();
    const byId = state.fullById || (state.fullById = new Map(state.full.nodes.map((x) => [x.id, x])));
    return ((state.data.outside && state.data.outside.get(id)) || [])
      .filter((o) => o.dir === dir && byId.has(o.to) && !seen.has(o.to) && seen.add(o.to))
      .map((o) => byId.get(o.to)).sort((a, b) => (b.pop || 0) - (a.pop || 0));
  }
  function hideSides() { const b = $("#sides"); if (b) b.hidden = true; }
  function showSides(id) {
    const box = $("#sides");
    if (!box) return;
    const music = state.edition === "music";
    const col = (dir, title) => {
      const list = sideList(id, dir);
      const items = list.slice(0, 30).map(({ to }) => {
        const m = state.byId.get(to);
        const door = inRoom(m) ? null : music ? `🚪${roomName(m.rooms[0])}の年表へ` : `🚪${roomName(m.rooms[0])}`;
        return h("button", { class: "side-chip" + (inRoom(m) ? "" : " other-room"), title: dispName(m), "data-id": to,
          onclick: (ev) => { ev.stopPropagation(); hop(to); } },
          miniFace(m, 34), h("span", { class: "sn" }, dispName(m)), door ? h("span", { class: "sr" }, door) : null);
      });
      // この学校（音楽室ならどの楽器の年表）にもいない人とのつながり。押すとその人の学校の教室の黒板へ（指示書 040）
      const outs = outsideList(id, dir);
      for (const m of outs.slice(0, Math.max(0, 30 - items.length))) {
        const room = m.rooms[0];
        items.push(h("button", { class: "side-chip other-room outside", title: m.name, "data-id": m.id,
          onclick: (ev) => { ev.stopPropagation(); state.pendingSelect = true; location.hash = homeOf(m); } },
          miniFace(m, 34), h("span", { class: "sn" }, dispName(m)), h("span", { class: "sr" }, `🚪${music ? "" : `${schoolName(m)}の`}${genreName(room)}の教室へ`)));
      }
      const count = list.length + outs.length;
      return h("div", { class: `side ${dir}` }, h("div", { class: "side-h" }, `${title}（${count}）`),
        h("div", { class: "side-list" }, items.length ? items : [h("div", { class: "side-none" }, "まだ分かっていません")]));
    };
    box.replaceChildren(col("in", "影響を受けた"), col("out", "影響を与えた"));
    // 選んだ人の「解説」のボタンと、長押し（右クリック）の案内（指示書 054）。長押しを知らなくても解説に行けるように
    const tools = h("div", { class: "side-tools" },
      h("button", { class: "side-deep", type: "button", onclick: (ev) => { ev.stopPropagation(); hideSides(); select(id); } }, `📖 ${dispName(state.byId.get(id))}の解説`),
      h("small", { class: "press-hint-sel" }, pressHint()));
    box.querySelector(".side.out").prepend(tools);
    refreshPressHints();
    box.hidden = false;
  }

  // ---- 長押し（PC は右クリック）でメニューが出ることの案内（指示書 054）。画面の幅でなく、指かマウスかで決める
  const MENU_WORDS = "解説・聴く・ハート"; // 長押しで出るメニュー（▶ 聴く・📖 解説・♡ ハートを付ける）と同じ言葉（メニューを変えたらここも直す）
  let pressKind = window.matchMedia && window.matchMedia("(pointer: coarse)").matches ? "touch" : "mouse";
  const pressHint = () => `${pressKind === "touch" ? "長押し" : "右クリック"}で ${MENU_WORDS}`;
  const LONG_KEY = "board.menuUsed";
  const menuUsed = () => { try { return +localStorage.getItem(LONG_KEY) || 0; } catch (_) { return 0; } };
  function countMenuUse() { try { localStorage.setItem(LONG_KEY, String(menuUsed() + 1)); } catch (_) { /* 数えられなくても動く */ } refreshPressHints(); }
  function refreshPressHints() {
    const a = $("#press-hint");
    if (a) a.textContent = pressHint();
    for (const e of document.querySelectorAll(".press-hint-sel")) { e.textContent = pressHint(); e.hidden = menuUsed() >= 3; } // 3回使ったら、選んだときの案内は出さない
  }
  document.addEventListener("pointerdown", (ev) => {
    const k = ev.pointerType === "mouse" ? "mouse" : ev.pointerType === "touch" || ev.pointerType === "pen" ? "touch" : pressKind;
    if (k !== pressKind) { pressKind = k; refreshPressHints(); }
  }, { capture: true, passive: true });
  refreshPressHints();

  // ---- タップしたら出るメニュー（その人の下に小さく）
  function nodeScreen(id) {
    const p = state.pos.get(id) || (currentTree && currentTree.get(id));
    if (!p) return null;
    const { x, y, k } = state.view;
    return { x: p.x * k + x, y: p.y * k + y };
  }
  function showMenu(id) {
    const box = $("#node-menu");
    if (!box) return;
    countMenuUse();
    const n = state.byId.get(id);
    box.dataset.id = id;
    const items = [
      h("a", { class: "nm-btn play", href: ytMusic(n), target: "_blank", rel: "noopener" }, "▶ 聴く"),
      h("button", { class: "nm-btn", onclick: () => { hideSides(); select(id); hideMenu(); } }, "📖 解説"),
      heartButton(id, "nm-btn heart"),
    ];
    if (!inRoom(n)) items.push(h("button", { class: "nm-btn door", onclick: () => go(n.rooms[0], id) }, `🚪 ${roomName(n.rooms[0])}へ`));
    box.replaceChildren(h("div", { class: "nm-name" }, dispName(n)), h("div", { class: "nm-row" }, items));
    if (window.Touch && window.Touch.closeX) window.Touch.closeX(box, hideMenu); // 右上の「×」（指示書 054）
    box.hidden = false;
    fitMenu(box);
  }
  function hideMenu() { const b = $("#node-menu"); if (b) b.hidden = true; }

  // ---- 長押しで出る矢印: つながっている人の方向に矢印と顔。タップでその線をたどる
  function showArrows(id, withMenu = false) {
    const box = $("#arrows");
    if (!box) return;
    if (!withMenu) hideMenu();
    if (state.selected !== id) markSelected(id);
    const list = arrowList(id).slice(0, withMenu ? 5 : 8); // 上と左右だけに並べるときは5人まで（6人目はメニューの裏に隠れていた）
    const c = nodeScreen(id);
    if (!c || !list.length) return;
    // 黒板に出ている人はその方向、出ていない人は空いている向きに
    // メニューも出しているときは、その人より下（メニューの場所）には矢印を置かず、上と左右に並べる
    const blocked = withMenu ? [0.8, 1.3, 1.8, 2.35] : [];
    const used = [...blocked];
    const angles = list.map(({ to }) => {
      const q = currentTree && currentTree.has(to) && !currentTree.get(to).hidden ? nodeScreen(to) : null;
      return q ? Math.atan2(q.y - c.y, q.x - c.x) : null;
    });
    const free = (a) => used.every((u) => Math.abs(Math.atan2(Math.sin(a - u), Math.cos(a - u))) > 0.55);
    const final = angles.map((a) => {
      let x = a;
      if (x == null || !free(x)) {
        for (let i = 0; i < 24; i++) {
          const cand = (x ?? -Math.PI / 2) + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 12);
          if (free(cand)) { x = cand; break; }
        }
      }
      used.push(x);
      return x;
    });
    if (!withMenu && navigator.vibrate) { try { navigator.vibrate(20); } catch (_) { /* ignore */ } }
    box.dataset.id = id;
    box.replaceChildren(...list.flatMap(({ to, e }, i) => {
      const m = state.byId.get(to);
      const a = final[i];
      const b = h("button", { class: `arrow-btn ${e.type}${e.type === "influence" ? (e.s === id ? " out" : " in") : ""}` + (inRoom(m) ? "" : " door"),
        onclick: (ev) => { ev.stopPropagation(); hideArrows(); inRoom(m) ? hop(to) : go(m.rooms[0], to); } },
        miniFace(m, 40), h("span", { class: "an" }, clip(dispName(m), 8)), h("span", { class: "ak" }, relLabel(id, e)));
      b._a = a;
      b._to = to;
      const g = h("span", { class: `arrow-glyph ${e.type}`, style: `rotate: ${a}rad` }, "➜");
      g._a = a;
      g._r = 54;
      g._to = to;
      return [g, b];
    }));
    box.hidden = false;
    placeOverlays();
  }
  // 矢印や「次はだれへ」に添える、その人との関係（影響は向きで「影響元」「影響先」を分ける）
  function relLabel(id, e) {
    if (e.type === "influence") return e.s === id ? "影響先" : "影響元";
    if (e.type === "via") return e.note || "通じて";
    return { similar: "似てる", member: "メンバー", other: "共演" }[e.type] || "";
  }
  function arrowList(id) {
    const seen = new Set();
    // 影響のつながりを先に（似てる人ばかりで、影響元・影響先が出てこないことがあったため）
    const rank = (e) => (e.type === "influence" ? 0 : e.type === "via" ? 0.5 : 1);
    return (state.adj.get(id) || []).filter(({ to, e }) => state.types.has(e.type) && state.byId.has(to) && !seen.has(to) && seen.add(to))
      .sort((a, b) => rank(a.e) - rank(b.e) || importance(b.to) - importance(a.to)).slice(0, 8);
  }

  function hideArrows() { const b = $("#arrows"); if (b) b.hidden = true; }

  // メニューと矢印を、その人の画面上の位置に合わせる（動かしている間も）
  function placeOverlays() {
    const menu = $("#node-menu");
    if (menu && !menu.hidden) placeMenu(menu);
    const ar = $("#arrows");
    if (ar && !ar.hidden) {
      const c = nodeScreen(ar.dataset.id);
      if (c) for (const b of ar.children) {
        const R = b._r || 112;
        b.style.left = `${c.x + Math.cos(b._a) * R}px`;
        b.style.top = `${c.y + Math.sin(b._a) * R}px`;
      }
    }
  }

  // メニューはその人の下に。下に入らなければ顔の上に。どちらにも入らなければ false（呼んだ側が黒板を動かす）
  function placeMenu(menu) {
    const box = nodeBox(menu.dataset.id);
    if (!box) return true;
    const B = svg().getBoundingClientRect();
    const A = state.menuArea || B;
    const w = menu.offsetWidth || 260, hgt = menu.offsetHeight || 70, gap = 6;
    menu.style.left = `${Math.max(6, Math.min(B.width - w - 6, (box.left + box.right) / 2 - B.left - w / 2))}px`;
    const below = box.bottom + gap, above = box.top - gap - hgt;
    let top, fits = true;
    if (below + hgt <= A.bottom) top = below;
    else if (above >= A.top) top = above;
    else { top = Math.min(below, B.bottom - hgt - 4); fits = false; }
    menu.style.top = `${top - B.top}px`;
    menu.dataset.place = top === above ? "above" : "below";
    return fits;
  }
  // メニューを出したとき、メニューかその人が何かに隠れるなら、入るところまで黒板を動かす（出したときの1回だけ）
  function fitMenu(menu) {
    state.menuArea = freeRect([menu]);
    const fits = placeMenu(menu);
    const box = nodeBox(menu.dataset.id);
    const A = state.menuArea;
    if (!box || !A) return;
    const covered = coverRects([menu]).some((o) => o.right > box.left && o.left < box.right && o.bottom > box.top && o.top < box.bottom);
    const inside = box.left >= A.left && box.right <= A.right && box.top >= A.top && box.bottom <= A.bottom;
    if (fits && !covered && inside) return;
    const hgt = (menu.offsetHeight || 70) + 6;
    // その人とメニューをひとまとめにして、空きの中に入れる
    const want = { left: box.left, right: box.right, top: box.top, bottom: box.bottom + hgt };
    const shift = (lo, hi, a, b) => (b - a > hi - lo ? (lo + hi) / 2 - (a + b) / 2 : a < lo ? lo - a : b > hi ? hi - b : 0);
    const dx = shift(A.left, A.right, want.left, want.right);
    const dy = shift(A.top, A.bottom, want.top, want.bottom);
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) glideView(state.view.x + dx, state.view.y + dy, 300);
  }

  // 線のタップ: 指の近くの線を探し、選んでいる人の反対側（なければ近い方の端）の人へ
  function edgeAt(sx, sy) {
    const { x, y, k } = state.view;
    let best = null;
    for (const path of $("#edges").children) {
      const e = path._e;
      if (!e || path.classList.contains("hidden") || !path.getAttribute("d")) continue;
      const touches = e.s === state.selected || e.t === state.selected;
      const len = path.getTotalLength();
      for (let i = 0; i <= 16; i++) {
        const p = path.getPointAtLength((len * i) / 16);
        const d = Math.hypot(p.x * k + x - sx, p.y * k + y - sy) * (touches ? 0.6 : 1);
        if (d < 26 && (!best || d < best.d)) best = { d, e, i };
      }
    }
    return best;
  }
  function tapEdge(sx, sy) {
    const hit = edgeAt(sx, sy);
    if (!hit) return false;
    const { e, i } = hit;
    let to = e.s === state.selected ? e.t : e.t === state.selected ? e.s : (i < 8 ? e.s : e.t);
    const path = [...$("#edges").children].find((p) => p._e === e);
    if (path) { path.classList.remove("zap"); void path.getBBox(); path.classList.add("zap"); }
    hop(to);
    return true;
  }

  // 足あと（渡り歩いた人）。タップで戻れる
  function trailPush(id) {
    state.trail = (state.trail || []).filter((x) => x !== id);
    state.trail.push(id);
    if (state.trail.length > 12) state.trail.shift();
    drawTrail();
  }
  function drawTrail() {
    const box = $("#trail");
    if (!box) return;
    const ids = (state.trail || []).filter((x) => state.byId.has(x));
    box.hidden = ids.length < 2;
    box.replaceChildren(h("span", { class: "trail-n" }, `足あと ${ids.length}人`),
      ...ids.slice(-7).map((x) => {
        const m = state.byId.get(x);
        const b = h("button", { class: "trail-chip" + (x === state.selected ? " now" : ""), title: dispName(m),
          onclick: () => (inRoom(m) ? hop(x) : go(m.rooms[0], x)) });
        b.append(miniFace(m, 30));
        return b;
      }));
    box.scrollLeft = box.scrollWidth;
  }
  // 写真の小さな丸（なければ頭文字）
  function miniFace(n, size) {
    const f = state.faces && state.faces.faces[n.id];
    const d = h("span", { class: "mini-face" });
    d.style.width = d.style.height = `${size}px`;
    if (f) {
      const { tile, cols } = state.faces;
      const [sheet, i] = f;
      const sc = size / tile;
      d.style.backgroundImage = `url(${faceSheet(sheet)})`;
      d.style.backgroundSize = `${cols * size}px auto`;
      d.style.backgroundPosition = `${-(i % cols) * tile * sc}px ${-Math.floor(i / cols) * tile * sc}px`;
    } else {
      d.textContent = dispName(n).slice(0, 1);
    }
    return d;
  }
  // 「次はだれへ？」: つながっている人を写真で並べる。タップでその人へ渡る
  function nextBlock(id) {
    const items = (state.adj.get(id) || []).filter(({ to, e }) => state.types.has(e.type) && state.byId.has(to));
    const seen = new Set();
    const list = items.filter(({ to }) => !seen.has(to) && seen.add(to))
      .sort((a, b) => importance(b.to) - importance(a.to)).slice(0, 24);
    if (!list.length) return null;
    const kind = { influence: "影響", similar: "似てる", member: "メンバー", other: "共演" };
    return h("div", { class: "next" }, h("h4", {}, "次はだれへ？（タップで渡る）"),
      h("div", { class: "next-row" }, list.map(({ to, e }) => {
        const m = state.byId.get(to);
        const dir = relLabel(id, e) || kind[e.type];
        const b = h("button", { class: "next-chip" + (inRoom(m) ? "" : " door"),
          onclick: () => (inRoom(m) ? hop(to) : go(m.rooms[0], to)) },
          miniFace(m, 48), h("span", { class: "nm" }, clip(dispName(m), 9)),
          h("span", { class: "k" }, inRoom(m) ? dir : `🚪${roomName(m.rooms[0])}`));
        return b;
      })));
  }

  // 選んだ人の線に印を付ける（影響の線は向きで色を変える: 受けた＝左の列と同じ青、与えた＝右の列と同じ黄）
  function markEdges(id) {
    for (const path of $("#edges").children) {
      const e = path._e;
      const on = !!(id && e && (e.s === id || e.t === id));
      path.classList.toggle("flow", on);
      path.classList.toggle("in-sel", on && e.type === "influence" && e.t === id);
      path.classList.toggle("out-sel", on && e.type === "influence" && e.s === id);
    }
  }
  function markSelected(id) {
    state.selected = id;
    // 選んだ人と線でつながっている人を光らせ、その線にチョークの粉が流れるようにする
    const lit = new Set();
    if (id) {
      for (const path of $("#edges").children) {
        const e = path._e;
        if (e && (e.s === id || e.t === id)) lit.add(e.s === id ? e.t : e.s);
      }
    }
    state.lit = lit;
    // 真ん中の人を選んでいるときは、ズームの人数をそのまま守る（引いたら主要な人だけ）
    state.forceLit = id && id !== state.center ? lit : new Set();
    const board = $("#board");
    if (board) board.classList.toggle("focus", !!id);
    for (const g of $("#nodes").children) {
      g.classList.toggle("selected", g.dataset.id === id);
      g.classList.toggle("lit", lit.has(g.dataset.id));
    }
    markEdges(id);
    state.packKey = null; // 隠れていたつながりの相手も見せる
    updateDetail();
  }

  // 確認用（tests/）: 解説を開く
  window.__board = { select: (id) => select(id), sinceLabel: (id) => sinceLabel(state.byId.get(id)),
    graph: () => state.full, // 読み込んで元の形に戻した graph.json（学校の分。指示書 004）
    deepName: () => DEEP_NAME, deepOpen: () => state.deepId, // 深い解説（指示書 044）
    all: () => state.all, // 音楽室の人も入れた全部
    // 音楽室の確認用（指示書 010）: 今の学校の人数・つながりの数・教室、名前からその人の教室
    info: () => ({ edition: state.edition, nodes: state.data.nodes.length, edges: state.data.edges.length,
      rooms: state.data.rooms.map((r) => [r.id, r.count]), via: state.data.edges.filter((e) => e.type === "via").length }),
    roomsOf: (name) => { const n = state.data.nodes.find((x) => x.name === name); return n ? n.rooms : null; } };
  // 機材は Equipboard（だれがどの機材を使っているかのサイト）へのリンクだけ（raijyo さん 2026-12-30）。
  // その人のページがあるかは自動では確かめられない（自動の読み込みを断っている）ので、Equipboard の中を探す検索へ。歌だけの人には出さない
  function gearLink(n) {
    if (!n.rooms.some((r) => r !== "vocal")) return null;
    return h("a", { class: "btn wide gear-link", href: `https://www.google.com/search?q=${encodeURIComponent(`site:equipboard.com ${n.name}`)}`, target: "_blank", rel: "noopener" }, "機材を探す（Equipboard・英語）");
  }
  // 音楽室の解説: 楽器・ジャンル（教室）・在籍したバンド（指示書 010）
  function musicInfo(n) {
    const bands = [];
    const byId = state.allById || (state.allById = new Map(state.all.nodes.map((x) => [x.id, x])));
    for (const e of state.all.edges) {
      if (e.type !== "member" || e.s !== n.id) continue;
      const b = byId.get(e.t);
      if (b && !b.human && !bands.includes(b.name)) bands.push(b.name);
    }
    // 影響の線が1本もない名手も、年の位置に置いている（指示書 037）。そのことを解説に書く
    const infl = (state.adj.get(n.id) || []).some(({ e }) => e.type === "influence" || e.type === "via")
      || ((state.data.outside && state.data.outside.get(n.id)) || []).length > 0;
    return h("div", { class: "music-info" },
      h("p", {}, `楽器: ${n.rooms.map(instName).join("・")}　ジャンル: ${genreName(n.groom)}`),
      h("p", {}, bands.length ? `在籍したバンド: ${bands.slice(0, 6).join("、")}${bands.length > 6 ? ` ほか${bands.length - 6}` : ""}` : "在籍したバンド: 記録なし（ソロ・個人の名義）"),
      infl ? null : h("p", { class: "music-no-link" }, "影響のつながりは、まだ見つかっていません"),
      gearLink(n));
  }
  function backFromPanel() {
    const g = state.panelFrom;
    state.panelFrom = null;
    const a = document.activeElement;
    if (!g || !(a === document.body || $("#panel").contains(a))) return;
    const now = g.isConnected ? g : [...$("#nodes").children].find((q) => q.dataset.id === g.dataset.id);
    if (now) now.focus({ preventScroll: true });
  }
  function select(id) {
    markSelected(id);
    const n = state.byId.get(id);
    const t = currentTree && currentTree.get(id);
    const body = $("#panel-body");
    const year = n.year ? (n.human ? `${n.year}年生まれ` : `結成 ${n.year}`) : ""; // グループの year は結成の年（指示書 012）
    const genres = (n.genres || []).slice(0, 5).join(" / ");
    // 分けた項目（代表アルバム・ジャンル・Wikipedia）がまだなら、届いたら同じ場所のまま出し直す（指示書 077）
    if (state.moreInfo) ensureMore().then((ok) => {
      const panel = $("#panel");
      if (!ok || !panel || panel.hidden || state.panelFor !== id) return;
      state.panelBack = { id, top: panel.scrollTop };
      select(id);
    });
    const actions = [];
    if (id !== state.center) {
      actions.push(h("button", { class: "btn wide", onclick: () => go(inRoom(n) ? state.room : n.rooms[0], id) },
        inRoom(n) ? "この人を黒板の真ん中にする" : state.edition === "music" ? `🚪 ${roomName(n.rooms[0])}の名手の年表へ` : `🚪 ${roomName(n.rooms[0])}の教室へ入る`));
    }
    // まだ黒板にない、この人とつながっている人の数（0人ならボタンを出さない）
    const more = t && t.depth > 0 && !t.bg && !state.expanded.has(id) && inRoom(n)
      ? Math.min(14, state.adj.get(id).filter(({ to, e }) => state.types.has(e.type) && !currentTree.has(to) && yearOf(to)).length) : 0;
    if (more > 0) {
      actions.push(h("button", { class: "btn wide", onclick: () => { state.expanded.add(id); render(false); select(id); } },
        `この人のつながりを${more}人描き足す`));
    }
    if (!n.music_only && ((n.albums || []).length || (state.adj.get(id) || []).length)) actions.push(h("button", { class: "btn wide career-btn", onclick: () => { location.hash = H(`/career/${encodeURIComponent(id)}`); } }, "この人で進路相談"));
    const otherRooms = n.rooms.filter((r) => r !== state.room);
    for (const r of otherRooms.slice(0, 3)) {
      actions.push(h("button", { class: "btn wide door-btn", onclick: () => go(r, id) }, state.edition === "music" ? `🚪 ${roomName(r)}の名手の年表にもいます` : `🚪 ${roomName(r)}の教室にもいます`));
    }
    // 2人をつなぐ道（指示書 120）。今のボタンの並びの最後に足す
    if (state.edition !== "music") actions.push(h("button", { class: "btn wide path-btn", onclick: () => { state.pathFrom = location.hash; location.hash = H(`/path/${encodeURIComponent(id)}/`); } }, "2人をつなぐ道")); // 入口の名前は、行き先の画面の名前にそろえる（指示書 131）
    const albums = (n.albums || []).filter((a) => a.t);
    // スマホの小さい表示用: 写真・名前・聴くボタンを1行に
    const peekHead = h("div", { class: "peek-head" }, miniFace(n, 52),
      h("div", { class: "pk-name" }, dispName(n), h("small", {}, year)),
      // ボタンは2段目に（1段目に並べると、名前が「T」のように1文字で切れていたため）
      h("div", { class: "pk-btns" },
        heartButton(id, "btn heart pk-heart compact"),
        h("a", { class: "btn primary pk-play", href: ytMusic(n), target: "_blank", rel: "noopener", "aria-label": "YouTube Music で聴く（別の画面で開く）" }, "YT Music ↗")));
    body.replaceChildren(...[
      peekHead,
      panelFace(n),
      h("h3", {}, dispName(n)),
      n.ja && n.ja !== n.name ? h("p", { class: "ja" }, dispName(n) === n.ja ? n.name : n.ja) : null,
      h("div", { class: "meta" }, [year, genres].filter(Boolean).join("　")),
      sinceNote(n) ? h("p", { class: "since-note" }, sinceNote(n)) : null,
      state.edition === "music" ? musicInfo(n) : null,
      h("div", { class: "listen" },
        h("a", { class: "btn primary", href: ytMusic(n), target: "_blank", rel: "noopener" }, "▶ YouTube Music"),
        h("a", { class: "btn", href: youtube(n), target: "_blank", rel: "noopener" }, "YouTube で探す"),
        heartButton(id, "btn heart"),
        ...actions),
      bioBlock(n),
      deepBlock(n),
      triviaBlock(n),
      nextBlock(id),
      albums.length ? h("div", { class: "rel" }, h("h4", {}, "代表アルバム"),
        h("ul", {}, albums.map((a) => h("li", {},
          h("a", { class: "who", href: `https://music.youtube.com/search?q=${encodeURIComponent(n.name + " " + a.t)}`, target: "_blank", rel: "noopener" }, `『${a.t}』`),
          a.y ? ` ${a.y}年` : "")))) : null,
      relationsBlock(id),
      h("div", { class: "meta" },
        n.wiki ? h("a", { href: n.wiki, target: "_blank", rel: "noopener", style: "color:inherit" }, "Wikipedia") : null,
        n.wiki && n.mbid ? "　" : null,
        n.mbid ? h("a", { href: `https://musicbrainz.org/artist/${n.mbid}`, target: "_blank", rel: "noopener", style: "color:inherit" }, "MusicBrainz") : null),
    ].filter(Boolean));
    // その人の1曲と、つながりの人の ▶（指示書 115。曲の選び方とプレーヤーは docs/roomplayer.js。開いてから読む）
    rpLoad().then((P) => P && state.panelFor === id && P.boardButtons(body, n, state.room, { name: dispName, person: (x) => state.byId.get(x), to: (x) => { const m = state.byId.get(x); if (m) go(inRoom(m) ? state.room : m.rooms[0], x); } }));
    const panel = $("#panel");
    // スマホは下に小さく出す（黒板が見えたまま次々渡れるように）。「詳しく」で広げる
    // 深い解説から戻ったときは、開く前の大きさと、読んでいた所に戻す
    const back = state.panelBack && state.panelBack.id === id ? state.panelBack : null;
    state.panelBack = null;
    if (panel.hidden) setPanelFull(!!(back && back.full));
    panel.hidden = false;
    panel.scrollTop = back ? back.top : 0;
    // 10秒開いていたら「読んだ」（指示書 052）
    state.panelFor = id;
    watchRead("artist", id, panel, () => !panel.hidden && state.panelFor === id);
    glideTo(id); // 開いたら、選んだ人をパネルの上の空きの真ん中へ
  }

  // ---- 2人をつなぐ道（指示書 120。画面と道の探し方は docs/path.js。開いたときに読む）
  const pathHash = (a, b, k) => H(`/path/${encodeURIComponent(a)}/${b ? `${encodeURIComponent(b)}/${k ? k : ""}` : ""}`);
  async function showPath(a, b, k) {
    if (window.Timetable) window.Timetable.hide();
    if (window.School) window.School.hide();
    for (const s of ["#classroom", "#hallway", "#news", "#lesson"]) { const e = $(s); if (e) e.hidden = true; }
    { const c = $("#career"); if (c) c.hidden = true; }
    hidePathReturn();
    document.title = "2人をつなぐ道 — 音楽の学校";
    const P = await window.loadJS("path.js", "PathView");
    if (!P || !/^#(\/jp)?\/path\//.test(location.hash)) return;
    const ed = state.edition;
    P.show({
      nodes: () => state.data.nodes, byId: state.byId, adj: state.adj, name: dispName, face: (n, size) => miniFace(n, size), importance: (id) => importance(id),
      go: (n) => { state.pathReturn = location.hash; state.reopen = n.id; location.hash = roomHash(n); },
      foot: () => ttFoot(2, { a, b }),
      pathHash, back: () => { if (state.tt) { location.hash = H("/today/"); return; } location.hash = state.pathFrom && !/^#(\/jp)?\/path\//.test(state.pathFrom) ? state.pathFrom : roomHash(state.byId.get(a) || { id: a, rooms: [state.room || "rock"] }); },
      teachers: () => { const t = state.full.teachers && state.full.teachers[ed === "jp" ? "jp" : "world"]; return new Set(t ? Object.values(t) : []); },
      stories: () => loadStories().then(() => new Set(Object.keys(state.stories || {}))),
      search: (q) => window.Requests ? window.Requests.localSearch(q, state.data, null, importance) : { exact: null, maybe: [] },
      rp: rpLoad,
    }, a, b, k);
  }
  // ---- その年の音楽（指示書 124。画面と年ごとの一覧は docs/year.js。開いたときに読む）
  const yearHash = (y) => H(`/year/${y}`);
  const lastYear = () => { const v = +store.get("year.last"); return v > 1000 && v < 3000 ? v : new Date().getFullYear() - 50; };
  async function showYear(y) {
    if (window.Timetable) window.Timetable.hide();
    if (window.School) window.School.hide();
    for (const s of ["#classroom", "#hallway", "#news", "#lesson"]) { const e = $(s); if (e) e.hidden = true; }
    { const c = $("#career"); if (c) c.hidden = true; }
    hidePathReturn();
    document.title = `${y}年の音楽 — 音楽の学校`;
    const here = () => /^#(\/jp)?\/year\//.test(location.hash);
    const [Y] = await Promise.all([window.loadJS("year.js", "YearView"), ensureMore(), songSearch().then((S) => S && S.prep())]);
    if (!Y || !here()) return;
    const ed = state.edition;
    Y.show({
      nodes: () => state.data.nodes, byId: state.byId, name: dispName, face: (n, size) => miniFace(n, size), importance: (id) => importance(id),
      // 年の教室の絵（指示書 127）: 顔の絵の場所（なければ null。今の教室と同じドットの顔になる）と、名札の年
      faceOf: (n) => { const f = state.faces && state.faces.faces[n.id]; return f ? { url: faceSheet(f[0]), cols: state.faces.cols, i: f[1] } : null; },
      since: (n) => sinceLabel(n),
      go: (n) => { state.yearAway = true; state.reopen = n.id; location.hash = roomHash(state.byId.get(n.id) || n); },
      foot: (yy) => ttFoot(3, yy),
      back: () => { if (state.tt) { location.hash = H("/today/"); return; } const b = state.yearFrom; location.hash = b && !/^#(\/jp)?\/year\//.test(b) ? b : H("/"); },
      hash: (yy) => (ed === "jp" ? `#/jp/year/${yy}` : `#/year/${yy}`),
      songs: () => (window.SongSearch ? window.SongSearch._all() : []),
      lessons: () => Object.values(state.lessonCache || {}).filter(Boolean),
      rp: rpLoad,
    }, y);
    store.set("year.last", String(y));
  }
  // ---- ロックの街めぐりの板書（画面と中身は docs/rockmap.js。開いたときに読む）。日本の棟から開いても、名前は世界の人まで探す
  async function showRock() {
    if (window.Timetable) window.Timetable.hide();
    if (window.School) window.School.hide();
    if (window.YearView) window.YearView.hide();
    for (const s of ["#classroom", "#hallway", "#news", "#lesson", "#career"]) { const e = $(s); if (e) e.hidden = true; }
    hidePathReturn();
    document.title = "ロックの街めぐり — 音楽の学校";
    const [R] = await Promise.all([window.loadJS("rockmap.js", "RockMap"), ensureMore()]);
    if (!R || !/^#(\/jp)?\/rock\/?$/.test(location.hash)) return;
    R.show({
      nodes: () => state.full.nodes, edges: () => state.full.edges, name: dispName, face: (n, size) => miniFace(n, size),
      go: (n) => { state.rockAway = true; state.reopen = n.id; location.hash = roomHash(n); },
      back: () => { const b = state.rockFrom; location.hash = b && !/^#(\/jp)?\/rock\//.test(b) ? b : H("/"); },
      ask: (q) => { if (window.Requests) window.Requests.search(q); },
      songs: () => songSearch().then((S) => S && S.prep()).then(() => (window.SongSearch ? window.SongSearch._all() : [])),
      rp: rpLoad,
    });
  }
  // ---- 今日の時間割（指示書 125。時間割の組み方と画面は docs/timetable.js。開いたときに読む）
  const ttDay = () => window.__ttDay || new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  // 解説のある人（今の学校の黒板にいる人だけ）
  function ttPool() {
    const key = state.edition;
    if (state.ttPool && state.ttPool.ed === key && state.ttPool.n === Object.keys(state.stories || {}).length) return state.ttPool.list;
    const list = [];
    for (const n of state.data.nodes) {
      if (!state.byId.has(n.id) || !n.rooms || !n.rooms.length) continue;
      const k = storyKey(n);
      if (k && (state.stories || {})[k]) list.push({ n, k, title: state.stories[k].title || "" });
    }
    state.ttPool = { ed: key, n: Object.keys(state.stories || {}).length, list };
    return list;
  }
  async function ttCtx() {
    const [T, P, R] = await Promise.all([window.loadJS("timetable.js", "Timetable"), window.loadJS("path.js", "PathView"), rpLoad().then(async (r) => { if (r && r.prep) await r.prep(); return r; }), loadStories()]);
    if (!T || !P) return null;
    const ed = state.edition;
    state.ttPool = null;
    const tch = (() => { const t = state.full.teachers && state.full.teachers[ed === "jp" ? "jp" : "world"]; return new Set(t ? Object.values(t) : []); })();
    const st = new Set(Object.keys(state.stories || {}));
    const has = (id) => { const n = state.byId.get(id); return !!(R && n && R.pickNow(id, (n.rooms || [])[0], n.name)); };
    const score = (id) => (tch.has(id) ? 1 : 0) + (st.has(id) ? 1 : 0) + (has(id) ? 1 : 0);
    const nav = (hash, replace) => { if (replace) location.replace(`${location.pathname}${location.search}${hash}`); else location.hash = hash; };
    const c = {
      ed: ed === "jp" ? "jp" : "world", day: ttDay, nodes: () => state.data.nodes, byId: state.byId, adj: state.adj, name: dispName, face: (n, size) => miniFace(n, size), importance: (id) => importance(id),
      pool: ttPool, read: (id) => { const x = readLog().people[canonId(id)]; return !!(x && x.deep); }, canon: canonId, rp: R,
      find: (a, b) => P.find(state.adj, a, b, { score, importance: (id) => importance(id) }),
      go: {
        deep: (k, replace) => { state.deepFromApp = true; nav(deepHash(k), replace); },
        path: (a, b, replace) => nav(pathHash(a, b, 0), replace),
        year: (y, replace) => nav(yearHash(y), replace),
        today: (replace) => nav(H("/today/"), replace),
      },
      setTT: (t) => { state.tt = t; }, tt: () => state.tt,
      back: () => { const b = state.todayFrom; location.hash = b && !/^#(\/jp)?\/(today|deep|path|year)\//.test(b) ? b : H("/"); },
    };
    T.init(c);
    return { T, c };
  }
  async function showToday() {
    if (window.School) window.School.hide();
    for (const s of ["#classroom", "#hallway", "#news", "#lesson"]) { const e = $(s); if (e) e.hidden = true; }
    { const c = $("#career"); if (c) c.hidden = true; }
    if (window.PathView) window.PathView.hide();
    if (window.YearView) window.YearView.hide();
    hidePathReturn();
    document.title = "今日の時間割 — 音楽の学校";
    await ensureMore();
    const r = await ttCtx();
    if (!r || !/^#(\/jp)?\/today\/?$/.test(location.hash)) return;
    r.T.show(r.c);
  }
  // 解説・道・年の画面の終わりの「次の時間へ」（今日の時間割から来たときだけ。i は 1: 読む、2: つながり、3: その年）
  function ttFoot(i, target) {
    const T = window.Timetable, t = state.tt;
    if (!T || !t || t.i !== i) return null;
    const p = T.current();
    if (!p || p.d !== t.d || !T.matches(p, i, target)) return null;
    return T.foot(i);
  }
  // 道から黒板へ行ったときの「← 道に戻る」（指示書 120）。押すと同じ道に帰る。黒板の上の「← 廊下」の所に出す（道に戻ってからは「← 廊下」）
  function showPathReturn() {
    let b = $("#path-return");
    if (!b) {
      b = h("button", { id: "path-return", class: "chip path-return", type: "button", title: "2人をつなぐ道へ戻る" }, "← 道に戻る");
      b.addEventListener("click", () => { const x = state.pathReturn; state.pathReturn = null; hidePathReturn(); if (x) location.hash = x; });
      $("#to-hallway").after(b);
    }
    b.hidden = false;
    $("#to-hallway").hidden = true;
  }
  function hidePathReturn() { const b = $("#path-return"); if (b) b.hidden = true; const t = $("#to-hallway"); if (t) t.hidden = false; }
  // 教室のプレーヤー（docs/roomplayer.js）を読む。黒板を直接開いたときは、学校の中のファイルより先に読むことがある
  const rpLoad = () => (window.RoomPlayer ? Promise.resolve(window.RoomPlayer) : window.PlaylistButton ? window.PlaylistButton.player()
    : window.loadFresh("roomplayer.js").then((c) => { if (!window.RoomPlayer) { const sc = document.createElement("script"); sc.textContent = `${c}\n//# sourceURL=roomplayer.js`; document.body.append(sc); } return window.RoomPlayer; }).catch(() => null));
  // スマホの解説パネルの大きさ。小さい表示（peek）はスクロールしないので、full と必ずどちらか一方だけにする
  // （両方付くと、大きいのにスクロールできなくなる。raijyo さん 2026-12-26）
  function setPanelFull(full) {
    const p = $("#panel"), more = $("#panel-more");
    p.classList.toggle("full", full);
    p.classList.toggle("peek", !full);
    if (more) more.textContent = full ? "▼ 小さく" : "▲ 詳しく";
  }

  // 写真の出典（Commons のファイル名）。解説の写真を出すとき・学校に入るときに読む（指示書 073）
  let creditsP = null;
  function loadCredits() {
    if (!creditsP) creditsP = fetch("data/faces_credits.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null).then((j) => {
      if (j && j.files && state.faces) Object.assign(state.faces.files || (state.faces.files = {}), j.files);
      return state.faces ? state.faces.files : {};
    });
    return creditsP;
  }
  const creditUrl = (credit) => `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(credit.replace(/ /g, "_"))}`;
  function panelFace(n) {
    const f = state.faces && state.faces.faces[n.id];
    if (!f) return null;
    const { tile, cols } = state.faces;
    const [sheet, i] = f;
    const size = 96;
    const credit = state.faces.files && state.faces.files[n.id];
    const a = h("a", { class: "photo", href: credit ? creditUrl(credit) : "https://commons.wikimedia.org/",
      target: "_blank", rel: "noopener", title: "写真: Wikimedia Commons（クリックで撮影者とライセンス）",
      style: `background-image:url(${faceSheet(sheet)});background-size:${cols * size}px auto;` +
        `background-position:-${(i % cols) * size}px -${Math.floor(i / cols) * size}px` });
    if (!credit) loadCredits().then((files) => { const c = files && files[n.id]; if (c) a.href = creditUrl(c); });
    return a;
  }

  // ---------------------------------------------------------------- 生徒手帳（指示書 052）
  // 廊下で自分の生徒を押すと開く。読んだ解説（10秒以上開いたか、最後まで送ったもの）と、ステータス（学年・肩書き、数）。
  // 記録は localStorage の school.read だけ（どこにも送らない）。使えない端末では、その場だけ覚える
  const READ_KEY = "school.read", GRADE_KEY = "school.grade", READ_SEC = 10;
  let readMem = null;
  function readLog() {
    if (readMem) return readMem;
    let v = null;
    try { v = JSON.parse(store.get(READ_KEY) || "null"); } catch (_) { v = null; }
    readMem = { people: {}, lessons: {} };
    if (v && typeof v === "object") {
      // n: 読んだ回数（1日に同じ人は1回。前からの記録は1回とみなす。指示書 071）
      for (const [id, x] of Object.entries(v.people || {})) if (x && typeof x.at === "number") readMem.people[id] = { at: x.at, deep: !!x.deep, n: Math.max(1, +x.n || 1) };
      for (const [id, at] of Object.entries(v.lessons || {})) if (typeof at === "number") readMem.lessons[id] = at;
    }
    return readMem;
  }
  // 教室ごとの回数（school.visits: 教室に入った、school.listens: 「▶ 聴く」を押した）。端末の中だけ
  // 日本の学校の教室は "jp:rock" のように分けて数える（日本の教室をよく使う人には、日本の人のカードを出す。071 の質問1への回答）
  const roomKey = (room) => (state.edition === "jp" ? `jp:${room}` : room);
  function bumpRoom(key, room) {
    if (!room) return;
    let m = {};
    try { m = JSON.parse(store.get(key) || "{}") || {}; } catch (_) { m = {}; }
    m[room] = (+m[room] || 0) + 1;
    store.set(key, JSON.stringify(m));
  }
  // 「▶ 聴く」（YouTube Music へ行くリンク）を押したら、その教室の回数を足す
  document.addEventListener("click", (ev) => {
    const a = ev.target && ev.target.closest && ev.target.closest('a[href^="https://music.youtube.com/"]');
    if (!a) return;
    const n = state.selected && state.byId && state.byId.get(state.selected);
    const room = !$("#classroom").hidden && state.room ? state.room : n && n.rooms ? n.rooms[0] : null;
    if (room && state.edition !== "music") bumpRoom("school.listens", roomKey(room));
  }, true);
  function saveRead() { store.set(READ_KEY, JSON.stringify({ v: 1, ...readLog() })); }
  function markRead(kind, id) {
    if (!id) return;
    const L = readLog(), now = Date.now();
    if (kind === "lesson") L.lessons[id] = now;
    else {
      const cid = canonId(id);
      const prev = L.people[cid];
      const sameDay = prev && new Date(prev.at).toDateString() === new Date(now).toDateString();
      L.people[cid] = { at: now, deep: !!(prev && prev.deep) || kind === "deep", n: prev ? (prev.n || 1) + (sameDay ? 0 : 1) : 1 };
    }
    saveRead();
    gradeCheck();
    if (kind === "deep" && window.Timetable) window.Timetable.read(canonId(id)); // 今日の時間割の2時間目（指示書 125）
  }
  // 開いて10秒たつか、最後まで送ったら「読んだ」。別のものを開いたり閉じたりしたら数えない
  let reading = null;
  function watchRead(kind, id, scroller, stillOpen) {
    stopRead();
    const r = { kind, id, stillOpen, done: false };
    const finish = () => { if (r.done || reading !== r || !stillOpen()) return; r.done = true; markRead(kind, id); stopRead(); };
    r.timer = setTimeout(finish, READ_SEC * 1000);
    if (scroller) {
      r.scroller = scroller;
      r.onScroll = (ev) => {
        if (!ev.isTrusted || scroller.scrollHeight <= scroller.clientHeight + 40) return;
        if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4) finish();
      };
      scroller.addEventListener("scroll", r.onScroll, { passive: true });
    }
    reading = r;
  }
  function stopRead() {
    const r = reading;
    if (!r) return;
    clearTimeout(r.timer);
    if (r.scroller) r.scroller.removeEventListener("scroll", r.onScroll);
    reading = null;
  }
  // 学年: 読んだ人・アイテム・トリビア・解いた謎・特別授業から点数を出す。肩書きは、いちばん多く読んだ教室の部
  const GRADES = [0, 5, 15, 30, 60, 100, 160];
  function myStats() {
    const L = readLog();
    const byId = state.allById || (state.allById = new Map(state.all.nodes.map((x) => [x.id, x])));
    const read = Object.entries(L.people).map(([id, x]) => ({ id, ...x, n: byId.get(id) || byId.get(canonId(id)) || null })).filter((x) => x.n).sort((a, b) => b.at - a.at);
    const I = window.Items && window.Items.ready() ? window.Items : null, D = I && I.data();
    const M = window.Mystery && window.Mystery.ready() ? window.Mystery : null, MD = M && M.data(), mm = M && M.peek();
    const items = I ? I.have().length : 0, itemsAll = D ? D.items.length : 0;
    const trivia = I ? I.heardCount() : 0, triviaAll = I ? I.total() : 0;
    const solved = mm && mm.solved ? Object.values(mm.solved).filter(Boolean).length : 0, solvedAll = MD && MD.puzzles ? (Array.isArray(MD.puzzles) ? MD.puzzles.length : Object.keys(MD.puzzles).length) : 0;
    const lessons = Object.keys(L.lessons).length, hearts = state.hearts.length;
    const points = read.length + items + trivia + solved * 3 + lessons * 2;
    let g = 0;
    while (g + 1 < GRADES.length && points >= GRADES[g + 1]) g++;
    const next = g + 1 < GRADES.length ? GRADES[g + 1] - points : 0;
    const per = new Map();
    for (const x of read) { const r = (x.n.rooms || [])[0]; if (r) per.set(r, (per.get(r) || 0) + 1); }
    const top = [...per.entries()].sort((a, b) => b[1] - a[1])[0];
    const club = top ? `${roomName(top[0])}部` : "見学中";
    const grade = g + 1 >= GRADES.length ? "卒業生" : `${g + 1}年`;
    return { read, per, items, itemsAll, trivia, triviaAll, solved, solvedAll, lessons, hearts, points, g, grade, club, next };
  }
  // 学年が上がったら、049 のお祝いと同じ仕組みで祝う（初めて数えたときは祝わない）
  function gradeCheck() {
    // 持ち物（items.js）の読み込みが、教室のデータ（state.data）より先に終わることがある。そのときはまだ数えない
    if (!state.all || !state.data) return;
    if (window.__schoolLater) return; // 持ち物と謎解きを読むまでは、学年を数え直さない（指示書 073）
    const s = myStats();
    const before = store.get(GRADE_KEY);
    store.set(GRADE_KEY, String(s.g));
    if (before !== null && s.g > +before && !state.quietGrade && window.Touch && window.Touch.celebrate) window.Touch.celebrate({ text: `${s.grade}に上がった！（${s.club}）`, big: true });
  }
  document.addEventListener("items:changed", () => gradeCheck());
  const HB_PAGE = 30;
  function openHandbook(byTap) {
    if (window.__schoolLater) { ensureSchool().then(() => openHandbook(byTap)); return; } // 持ち物と謎解きを読んでから（指示書 073）
    let p = $("#handbook");
    if (!p) {
      p = h("div", { id: "handbook", class: "handbook has-x", role: "dialog", "aria-label": "生徒手帳" });
      p.addEventListener("pointerdown", (e) => e.stopPropagation());
      p.addEventListener("click", (e) => e.stopPropagation());
      // 自分を押した指の「クリック」が、開いたばかりの手帳の中のボタン（教室で絞る など）に当たらないようにする
      p.addEventListener("click", (e) => { if (performance.now() - (state.hbOpenAt || 0) < 450) { e.stopPropagation(); e.preventDefault(); } }, true);
      p.addEventListener("keydown", (e) => { if (e.key === "Escape") closeHandbook(); });
      document.body.append(p);
    }
    state.hbRoom = "";
    state.hbShown = HB_PAGE;
    state.hbConfirm = false;
    state.hbOpenAt = byTap ? performance.now() : 0;
    p.hidden = false;
    renderHandbook();
    const x = p.querySelector(".pop-x");
    if (x) x.focus({ preventScroll: true });
  }
  function closeHandbook() { const p = $("#handbook"); if (p) p.hidden = true; }
  function ttDoneBox() {
    let D = {};
    try { D = JSON.parse(store.get("tt.done") || "{}") || {}; } catch (_) { D = {}; }
    if (!Object.keys(D).some((k) => /^\d{4}-\d{2}-\d{2}$/.test(k))) return null;
    const [Y, M] = ttDay().split("-").map(Number);
    const back = !!state.hbTTPrev;
    const y = back ? (M === 1 ? Y - 1 : Y) : Y, m = back ? (M === 1 ? 12 : M - 1) : M;
    const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), len = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const rows = [], W = "日月火水木金土";
    let tr = [];
    for (let i = 0; i < first; i++) tr.push(h("td", {}));
    for (let d = 1; d <= len; d++) {
      const key = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`, on = !!D[key];
      tr.push(h("td", { class: on ? "on" : "", "aria-label": `${m}月${d}日${on ? "（終えた日）" : ""}` }, h("span", { class: "hb-tt-d" }, String(d)), on ? h("span", { class: "hb-tt-mk", "aria-hidden": "true" }, "●") : null));
      if (tr.length === 7) { rows.push(h("tr", {}, tr)); tr = []; }
    }
    if (tr.length) rows.push(h("tr", {}, tr));
    const flip = h("button", { class: "btn hb-tt-flip", type: "button", onclick: () => { state.hbTTPrev = !back; renderHandbook(); } }, back ? "今月 →" : "← 先月");
    return h("section", { class: "hb-tt" },
      h("h3", {}, `時間割を終えた日（${y}年${m}月）`),
      h("table", { class: "hb-tt-cal" }, h("thead", {}, h("tr", {}, [...W].map((w) => h("th", {}, w)))), h("tbody", {}, rows)),
      flip);
  }
  function renderHandbook() {
    const p = $("#handbook");
    if (!p || p.hidden) return;
    const s = myStats();
    const people = (state.full || state.all).nodes.filter((n) => n.rooms && n.rooms.length);
    const rooms = (state.full || state.all).rooms;
    const total = new Map(rooms.map((r) => [r.id, 0]));
    for (const n of people) total.set(n.rooms[0], (total.get(n.rooms[0]) || 0) + 1);
    const art = window.School && window.School.meArt ? window.School.meArt(5) : "";
    // ポスター帳（指示書 072）: 今の学校の教室のポスター（教室ごとに3種類）。見たものは押すともう一度開く
    const posterAll = window.School && window.School.posterAll ? window.School.posterAll() : [];
    const posterSeen = window.Find && window.Find.posterBook ? window.Find.posterBook().seen : {};
    const posterGot = posterAll.filter((x) => posterSeen[x.key]);
    const KIND_JA = { old: "いちばん古い", new: "いちばん新しい", top: "影響の多い" };
    const posterBook = h("div", { class: "hb-posters" }, posterAll.map((x) => posterSeen[x.key]
      ? h("button", { class: "hb-poster", type: "button", "data-key": x.key, onclick: () => { closeHandbook(); window.School.posterOpen(x.key.split(":")[0], x.room, x.kind); } },
        h("b", {}, x.roomName), h("small", {}, KIND_JA[x.kind] || ""))
      : h("span", { class: "hb-poster none", "data-key": x.key, "aria-label": `${x.roomName}の教室のまだ見ていないポスター` }, h("b", {}, x.roomName), h("small", {}, "？"))));
    const pct = (a, b) => `${b ? Math.min(100, Math.round((a / b) * 100)) : 0}%`;
    const stat = (label, a, b, cls) => h("div", { class: `hb-stat ${cls || ""}` }, h("small", {}, label), h("b", {}, b != null ? `${a} / ${b}` : String(a)));
    const head = h("div", { class: "hb-head" },
      art ? h("img", { class: "hb-me", src: art, alt: "自分の生徒" }) : null,
      h("div", { class: "hb-title" }, h("small", {}, "生徒手帳"), h("b", { class: "hb-grade" }, `${s.club} ${s.grade}`),
        h("span", { class: "hb-next" }, s.next ? `次の学年まで あと ${s.next}` : "いちばん上の学年です"),
        h("div", { class: "hb-bar", role: "img", "aria-label": `読んだ人 ${s.read.length}人（黒板に${people.length}人）` }, h("span", { style: `width:${pct(s.read.length, people.length)}` }))));
    const stats = h("div", { class: "hb-stats" },
      stat("読んだ人", s.read.length, people.length, "wide"),
      stat("アイテム", s.items, s.itemsAll), stat("トリビア", s.trivia, s.triviaAll),
      stat("解いた謎", s.solved, s.solvedAll || null), stat("特別授業", s.lessons), stat("ハート", s.hearts),
      stat("ポスター", posterGot.length, posterAll.length));
    const bars = h("div", { class: "hb-rooms" }, rooms.filter((r) => total.get(r.id)).map((r) => {
      const a = s.per.get(r.id) || 0, b = total.get(r.id);
      return h("button", { class: `hb-room${state.hbRoom === r.id ? " on" : ""}`, type: "button", "aria-pressed": state.hbRoom === r.id ? "true" : "false",
        onclick: () => { state.hbRoom = state.hbRoom === r.id ? "" : r.id; state.hbShown = HB_PAGE; renderHandbook(); } },
        h("span", { class: "hb-room-name" }, r.name), h("span", { class: "hb-room-bar" }, h("i", { style: `width:${pct(a, b)}` })), h("small", {}, `${a}/${b}`));
    }));
    const go = h("div", { class: "hb-go" },
      h("button", { class: "btn", type: "button", onclick: () => { closeHandbook(); if (window.Items) window.Items.open("items"); } }, "🎒 持ち物"),
      h("button", { class: "btn", type: "button", onclick: () => { closeHandbook(); if (window.Items) window.Items.open("book"); } }, "📓 トリビア帳"));
    const list = s.read.filter((x) => !state.hbRoom || (x.n.rooms || [])[0] === state.hbRoom);
    const ul = h("ul", { class: "hb-list" });
    for (const x of list.slice(0, state.hbShown)) {
      const d = new Date(x.at);
      ul.append(h("li", {}, h("button", { class: "hb-read", type: "button", onclick: () => {
        closeHandbook();
        state.reopen = x.n.id;
        location.hash = roomHash(x.n);
      } }, miniFace(x.n, 40), h("span", { class: "hb-read-name" }, h("b", {}, dispName(x.n)), h("small", {}, `${roomName(x.n.rooms[0])}・${d.getMonth() + 1}月${d.getDate()}日`)),
        x.deep ? h("span", { class: "hb-deep", title: `${DEEP_NAME}まで読んだ` }, "📖") : null)));
    }
    const more = list.length > state.hbShown ? h("button", { class: "btn hb-more", type: "button", onclick: () => { state.hbShown += HB_PAGE; renderHandbook(); } }, `続きを見る（あと${list.length - state.hbShown}人）`) : null;
    const none = !list.length ? h("p", { class: "hb-none" }, state.hbRoom ? "この教室で読んだ人は、まだいません" : "黒板で人を選んで、解説を読むと、ここに入ります") : null;
    const reset = state.hbConfirm
      ? h("div", { class: "hb-reset" }, h("span", {}, "読んだ記録を消しますか？（持ち物・謎解き・ハートは消えません）"),
        h("button", { class: "btn danger", type: "button", onclick: () => { readMem = { people: {}, lessons: {} }; saveRead(); store.del(GRADE_KEY); state.hbConfirm = false; renderHandbook(); } }, "消す"),
        h("button", { class: "btn", type: "button", onclick: () => { state.hbConfirm = false; renderHandbook(); } }, "やめる"))
      : h("div", { class: "hb-reset" }, h("button", { class: "btn hb-clear", type: "button", onclick: () => { state.hbConfirm = true; renderHandbook(); } }, "読んだ記録を消す"));
    // 校長室の記録（指示書 074）: 気分の日記と、前の版で校長に教えた曲。お礼も読み返せる
    let office = null;
    if (window.Principal && window.Principal.hasRecords && window.Principal.hasRecords()) {
      office = h("details", { class: "hb-office" }, h("summary", {}, "校長室の記録（気分の日記・教えた曲）"));
      const box = h("div", { class: "hb-office-box" });
      office.append(box);
      office.open = !!state.hbOffice;
      office.addEventListener("toggle", () => { state.hbOffice = office.open; });
      window.Principal.records(box, { nodes: () => state.full.nodes || [], face: (n, size) => miniFace(n, size), name: (n) => dispName(n) });
    }
    // 聴いた曲（指示書 113）と好きな曲（119）: 1曲以上あるときだけ、docs/heard.js を読んで段を作る（プレーヤーもそこ）
    let heard = null;
    if (/"v":"/.test(store.get("heard.v1") || "") || /"v":"/.test(store.get("fav.v1") || "")) { // 好きな曲（指示書 119）があるときも
      heard = state.hbHeard || (state.hbHeard = h("section", { class: "hb-heard", hidden: "" }));
      const ctx = { person: (id) => (state.allById || (state.allById = new Map(state.all.nodes.map((x) => [x.id, x])))).get(id) || null, name: dispName,
        open: (n) => { closeHandbook(); state.reopen = n.id; location.hash = roomHash(n); } };
      const mount = () => window.Heard.mount(heard, ctx);
      if (window.Heard) mount();
      else window.loadFresh("heard.js").then((c) => { if (!window.Heard) { const sc = document.createElement("script"); sc.textContent = `${c}\n//# sourceURL=heard.js`; document.body.append(sc); } mount(); }).catch(() => {});
    }
    // 今日の時間割（指示書 125）を4つとも終えた日。1日でもあるときだけ、月の表に印。先月までさかのぼれる
    const tt = ttDoneBox();
    // 出さないもの（null）は並べない（そのまま渡すと「null」という字が出る）
    p.replaceChildren(...[head, stats, go, heard, tt, h("h3", {}, "教室ごとに読んだ人（押すと絞る）"), bars, office,
      posterAll.length ? h("h3", {}, `ポスター帳 ${posterGot.length} / ${posterAll.length}（教室のポスターを押すと集まる）`) : null, posterAll.length ? posterBook : null,
      h("h3", {}, state.hbRoom ? `${roomName(state.hbRoom)}で読んだ人` : "読んだ解説（新しい順）"), ul, none, more, reset].filter(Boolean));
    if (window.Touch && window.Touch.closeX) window.Touch.closeX(p, closeHandbook);
  }
  window.addEventListener("school:me", () => openHandbook(true)); // 指で自分を押して開いたときだけ、すぐのクリックを受け付けない
  window.__handbook = { stats: () => { const s = myStats(); return { read: s.read.map((x) => x.id), items: s.items, trivia: s.trivia, solved: s.solved, lessons: s.lessons, hearts: s.hearts, grade: s.grade, club: s.club, points: s.points }; }, open: openHandbook, mark: markRead };

  // ---------------------------------------------------------------- 深い解説（指示書 044）
  // 名前はここだけで決める（画面の全部がこの名前になる）
  const DEEP_NAME = "深い解説";
  // どの人に深い解説があるか（data/stories/index.json）。解説を初めて開くときに1回だけ読む。なくても動く
  function loadStories() {
    if (state.storiesP) return state.storiesP;
    state.storiesP = fetch("data/stories/index.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null))
      .then((j) => { state.stories = (j && j.people) || {}; }).catch(() => { state.stories = {}; });
    return state.storiesP;
  }
  // その人の深い解説のファイル名（id）。id が変わっていたら、Wikidata の番号か名前で探す
  function storyKey(n) {
    const S = state.stories || {};
    if (!n) return null;
    if (S[n.id]) return n.id;
    for (const a of n.alt || []) if (S[a]) return a; // 前の ID（別名）で書いた解説（指示書 037）
    for (const [k, v] of Object.entries(S)) if ((n.qid && v.qid === n.qid) || (v.name && v.name === n.name)) return k;
    return null;
  }
  function deepBlock(n) {
    if (!state.stories) {
      const slot = h("div", { class: "deep-wait" });
      loadStories().then(() => { if (slot.isConnected) { const b = deepBlock(n); if (b) slot.replaceWith(b); else slot.remove(); } });
      return slot;
    }
    const k = storyKey(n);
    if (!k) return null; // まだ書いていない人は、今の表示のまま
    const s = state.stories[k];
    return h("div", { class: "rel deep-entry" }, h("h4", {}, DEEP_NAME),
      h("p", { class: "deep-entry-title" }, s.title || ""),
      s.lead ? h("p", { class: "deep-entry-lead" }, s.lead) : null,
      h("button", { class: "btn deep-open", onclick: () => openDeep(k) }, "深く読む"));
  }
  const deepHash = (k) => `#${state.edition === "jp" ? "/jp" : ""}/deep/${encodeURIComponent(k)}`;
  function openDeep(k) { state.deepFromApp = true; location.hash = deepHash(k); }
  // ファイルの頭（--- の間）と本文に分ける（scripts/stories.py の parse_story と同じ決まり）
  function parseStory(text) {
    const m = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    const out = { sources: [], body: m ? m[2] : text };
    if (!m) return out;
    let key = null;
    for (const line of m[1].split("\n")) {
      const km = line.match(/^([a-z_]+):\s*(.*)$/);
      if (km) { key = km[1]; if (key !== "sources") out[key] = km[2].trim().replace(/^["']|["']$/g, ""); continue; }
      const sm = line.match(/^\s+-\s*(.+)$/);
      if (sm && key === "sources") {
        const parts = sm[1].split("|").map((x) => x.trim());
        if (parts.length >= 3) out.sources.push({ lang: parts[0], title: parts.slice(1, -1).join(" | "), url: parts[parts.length - 1] });
      }
    }
    return out;
  }
  // 文の中の [名前](id:…) だけを押せる名前にする。ほかは全部ただの字（HTML もリンクも、中身を信用しない）
  // 特別授業の深い解説（指示書 043）では、[▶ 聴く: 曲名](listen:曲名) も、その曲を探す「▶ 聴く」にする（曲名は字のまま使う）
  function deepInline(text, artist) {
    const out = [];
    const re = /\[([^\]\n]+)\]\((id|listen):([^()\n]*(?:\([^()\n]*\)[^()\n]*)*)\)/g;
    let last = 0, m;
    const all = state.allById || (state.allById = new Map(state.all.nodes.map((x) => [x.id, x])));
    while ((m = re.exec(text))) {
      out.push(text.slice(last, m.index));
      if (m[2] === "listen") {
        const q = encodeURIComponent(`${artist || ""} ${m[3]}`.trim());
        out.push(h("a", { class: "deep-listen", href: `https://music.youtube.com/search?q=${q}`, target: "_blank", rel: "noopener", "data-tip": "YouTube Music で、この曲を探す" }, m[1]));
      } else {
        const n = all.get(m[3]);
        out.push(n ? h("button", { class: "deep-person", type: "button", "data-id": n.id, onclick: () => deepGo(n) }, m[1]) : m[1]);
      }
      last = re.lastIndex;
    }
    out.push(text.slice(last));
    return out;
  }
  function deepGo(n) {
    hideDeep();
    const room = n.rooms[0];
    state.pendingSelect = true;
    location.hash = n.music_only && n.inst ? `#/music/${n.inst[0]}/${encodeURIComponent(n.id)}` : state.edition === "jp" && state.byId.has(n.id) ? roomHash(n) : homeOf(n);
  }
  function deepView() {
    let v = $("#deep");
    if (v) return v;
    v = h("section", { id: "deep", class: "deep", hidden: "", role: "dialog", "aria-modal": "true", "aria-label": DEEP_NAME },
      h("div", { class: "deep-progress", "aria-hidden": "true" }, h("span", {})),
      h("button", { class: "deep-close pop-x", type: "button", "aria-label": "閉じる", onclick: closeDeep }, "×"), // 右上の同じ形の「×」（指示書 054）
      h("div", { class: "deep-scroll" }, h("article", { class: "deep-article" })));
    document.body.append(v);
    readingUi("deep");
    const sc = v.querySelector(".deep-scroll");
    sc.addEventListener("scroll", () => {
      const max = sc.scrollHeight - sc.clientHeight;
      const p = max > 0 ? sc.scrollTop / max : 0;
      v.querySelector(".deep-progress span").style.width = `${(p * 100).toFixed(1)}%`;
      if (state.deepId && !state.deepLoading) deepSaveSoon(sc);
    }, { passive: true });
    v.addEventListener("keydown", (ev) => { if (ev.key === "Escape") closeDeep(); });
    return v;
  }
  // 特別授業の深い解説（指示書 043）: #/deep/lesson~<先生のid>~<何枚目>~<ファイル>。data/lessons/deep/<先生のid>/<ファイル>.md
  const lessonDeepKey = (k) => { const m = /^lesson~([^~]+)~(\d+)~([a-z0-9-]+)$/.exec(k || ""); return m ? { lid: m[1], i: +m[2], file: m[3] } : null; };
  const lessonDeepHash = (lid, i, file) => `#/deep/${encodeURIComponent(`lesson~${lid}~${i}~${file}`)}`;
  // 章の見出しの目次（押すとその章へ）
  function deepToc(kids, sc) {
    const hs = kids.filter((x) => x.tagName === "H3");
    if (hs.length < 2) return null;
    hs.forEach((x, j) => { x.id = `deep-c${j}`; });
    return h("nav", { class: "deep-toc", "aria-label": "目次" }, h("b", {}, "目次"),
      h("ol", {}, hs.map((x) => h("li", {}, h("button", { type: "button", class: "deep-toc-b", onclick: () => { sc.scrollTop = Math.max(0, sc.scrollTop + x.getBoundingClientRect().top - sc.getBoundingClientRect().top - 56); } }, x.textContent)))));
  }
  async function showLessonDeep(k, LK, prev) {
    // URL で直接開いたとき: 下にその特別授業のその1枚を開いておく（閉じると、そこに戻れるように）
    if (!prev && $("#lesson").hidden) {
      const target = location.hash;
      history.replaceState(null, "", H(`/lesson/${encodeURIComponent(LK.lid)}/${LK.i}`));
      route();
      history.pushState(null, "", target);
      state.curHash = target;
      state.deepFromApp = true;
    }
    const v = deepView();
    const art = v.querySelector(".deep-article");
    const at = deepSaved(k);
    state.deepLoading = true;
    state.deepId = k;
    state.deepFor = null;
    state.deepLesson = LK;
    art.replaceChildren(h("p", { class: "deep-loading" }, "読み込み中…"));
    v.hidden = false;
    document.body.classList.add("deep-on");
    let text = null;
    try { const r = await fetch(`data/lessons/deep/${encodeURIComponent(LK.lid)}/${LK.file}.md`, { cache: "no-cache" }); if (r.ok) text = await r.text(); } catch (_) { /* 下で知らせる */ }
    if (state.deepId !== k) return;
    if (!text) { state.deepLoading = false; art.replaceChildren(h("p", { class: "deep-loading" }, `${DEEP_NAME}を読み込めませんでした。`)); return; }
    const s = parseStory(text);
    const L = state.lessonCache && state.lessonCache[LK.lid];
    const a = L && L.albums[LK.i];
    const artist = (L && L.name) || s.name || "";
    const chars = s.body.replace(/^#.*$/gm, "").replace(/\[([^\]]*)\]\((?:id|listen):[^)]*\)/g, "").replace(/\s/g, "").length;
    const blocks = s.body.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
    const kids = [];
    for (const b of blocks) {
      const hm = b.match(/^#{1,4}\s+(.+)$/);
      if (hm && !b.includes("\n")) kids.push(h("h3", {}, hm[1]));
      else kids.push(h("p", {}, deepInline(b.replace(/\n/g, ""), artist)));
    }
    const sc = v.querySelector(".deep-scroll");
    const track = a && (a.tracks || []).find((t) => t.deep === LK.file);
    const where = a ? `${a.title_ja}${track ? `・${track.title_ja}` : ""}` : "";
    // 読みながら、その1枚のプレーヤーへすぐ戻れる（閉じて、授業のジャケットの所へ）
    const toPlayer = () => { closeDeep(); setTimeout(() => { const j = document.querySelector(".lesson-jacket"); if (j) window.scrollTo({ top: Math.max(0, j.getBoundingClientRect().top + window.scrollY - 60) }); }, 60); };
    art.replaceChildren(
      h("p", { class: "deep-kicker" }, `${DEEP_NAME}・特別授業${L ? `・${L.ja}先生` : ""}`),
      h("h2", { class: "deep-title" }, s.title || where),
      h("p", { class: "deep-meta" }, `${where ? `${where}　` : ""}およそ${Math.max(1, Math.round(chars / 500))}分で読めます`),
      deepToc(kids, sc),
      ...kids,
      s.sources.length ? h("div", { class: "deep-sources" }, h("h3", {}, "出典"),
        h("ol", {}, s.sources.map((x) => h("li", {}, /^https:\/\//.test(x.url) ? h("a", { href: x.url, target: "_blank", rel: "noopener" }, x.title || x.url) : x.title, x.lang ? h("small", {}, `（${x.lang}）`) : null)))) : null,
      s.checked_at ? h("p", { class: "deep-meta" }, `出典を確かめた日: ${s.checked_at}`) : null,
      h("p", { class: "deep-meta" }, "深い解説は、この学校の語り手が書いた読みものです。事実は出典で確かめ、語り手の気持ちはそれと分かるように書いています。本人の言葉ではありません。"),
      h("button", { class: "btn deep-close-end", type: "button", onclick: closeDeep }, "特別授業に戻る"));
    // 「プレーヤーへ戻る」は、読みながらいつでも押せるよう、閉じるボタンと同じく上に浮かせておく
    let pb = v.querySelector(":scope > .deep-player");
    if (!pb) { pb = h("button", { class: "deep-player", type: "button" }, "♪ プレーヤーへ戻る"); v.append(pb); }
    pb.onclick = toPlayer;
    pb.hidden = false;
    deepRestore(sc, at, k);
    state.deepLoading = false;
    sc.dispatchEvent(new Event("scroll"));
    v.querySelector(".deep-close").focus({ preventScroll: true });
  }
  async function showDeep(k, prev) {
    const LK = lessonDeepKey(k);
    stopListen(); // ほかの人の解説へ移ったら、曲を止める（指示書 099）
    if (LK) return showLessonDeep(k, LK, prev);
    state.deepLesson = null;
    const pb = document.querySelector("#deep > .deep-player");
    if (pb) pb.hidden = true;
    const all = state.allById || (state.allById = new Map(state.all.nodes.map((x) => [x.id, x])));
    await loadStories();
    const n = all.get(k) || all.get(canonId(k)) || state.all.nodes.find((x) => storyKey(x) === k);
    // 前の ID（別名）の URL で、解説のファイルは今の ID の名前のとき（指示書 037）
    if (n && !(state.stories || {})[k] && storyKey(n)) k = storyKey(n);
    // URL で直接開いたとき: 下にその人の黒板を開いておく（閉じると、その人の解説に戻れるように）
    if (!prev && n && $("#classroom").hidden) {
      const target = location.hash;
      history.replaceState(null, "", state.edition === "jp" && state.byId.has(n.id) ? roomHash(n) : homeOf(n));
      route();
      history.pushState(null, "", target);
      state.curHash = target;
      state.deepFromApp = true;
    }
    const pn = $("#panel");
    if (n && !pn.hidden && state.panelFor === n.id) state.panelBack = { id: n.id, full: pn.classList.contains("full"), top: pn.scrollTop };
    // 「次に読む」から開いたら並びに足す。「戻る」で前の人へ帰ったら、その人までに縮める（指示書 123）
    {
      const st = state.deepStack || [];
      const at = st.findIndex((x) => x.k === k);
      if (state.deepNextGo) st.push({ k, for: n ? n.id : null });
      else if (at >= 0) st.length = at + 1;
      else st.splice(0, st.length, { k, for: n ? n.id : null });
      state.deepStack = st;
      state.deepNextGo = false;
    }
    const v = deepView();
    const art = v.querySelector(".deep-article");
    // 読んでいた所は、中身を入れ替える前に読む（入れ替えで位置が0に戻り、それが保存されないように）
    const at = deepSaved(k);
    state.deepLoading = true;
    state.deepId = k;
    state.deepFor = n ? n.id : null;
    art.replaceChildren(h("p", { class: "deep-loading" }, "読み込み中…"));
    v.hidden = false;
    document.body.classList.add("deep-on");
    let text = null;
    try { const r = await fetch(`data/stories/${encodeURIComponent(k)}.md`, { cache: "no-cache" }); if (r.ok) text = await r.text(); } catch (_) { /* 下で知らせる */ }
    if (state.deepId !== k) return;
    if (!text) { state.deepLoading = false; art.replaceChildren(h("p", { class: "deep-loading" }, `${DEEP_NAME}を読み込めませんでした。`)); return; }
    const s = parseStory(text);
    const chars = s.body.replace(/^#.*$/gm, "").replace(/\[([^\]]*)\]\(id:[^)]*\)/g, "$1").replace(/\s/g, "").length;
    const blocks = s.body.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
    const kids = [];
    for (const b of blocks) {
      const hm = b.match(/^#{1,4}\s+(.+)$/);
      if (hm && !b.includes("\n")) kids.push(h("h3", {}, hm[1]));
      else kids.push(h("p", {}, deepInline(b.replace(/\n/g, ""))));
    }
    const name = n ? dispName(n) : s.name || "";
    const songs = await loadStorySongs();
    if (state.deepId !== k) return;
    const sd = songs[k] || (n && songs[n.id]) || null;
    const listen = sd && /^[A-Za-z0-9_-]{11}$/.test(sd.video_id || "") ? listenBlock(k, sd, state.deepListen === k, { name, id: n ? n.id : k }) : null;
    state.deepListen = null;
    art.replaceChildren(
      h("p", { class: "deep-kicker" }, `${DEEP_NAME}・${name}`),
      h("h2", { class: "deep-title" }, s.title || name),
      h("p", { class: "deep-meta" }, `およそ${Math.max(1, Math.round(chars / 500))}分で読めます`),
      listen,
      ...kids,
      s.sources.length ? h("div", { class: "deep-sources" }, h("h3", {}, "出典"),
        h("ol", {}, s.sources.map((x) => h("li", {}, /^https:\/\//.test(x.url) ? h("a", { href: x.url, target: "_blank", rel: "noopener" }, x.title || x.url) : x.title, x.lang ? h("small", {}, `（${x.lang}）`) : null)))) : null,
      s.checked_at ? h("p", { class: "deep-meta" }, `出典を確かめた日: ${s.checked_at}`) : null,
      h("div", { class: "deep-next", hidden: "" }),
      ttFoot(1, n ? n.id : k),
      h("button", { class: "btn deep-close-end", type: "button", onclick: closeDeep }, n ? `${name}の解説に戻る` : "閉じる"));
    // 読んでいた所から続きを
    const sc = v.querySelector(".deep-scroll");
    deepRestore(sc, at, k);
    state.deepLoading = false;
    // 10秒読むか、最後まで送ったら「読んだ」（指示書 052）
    if (n) watchRead("deep", n.id, sc, () => state.deepId === k && !v.hidden);
    // 次に読む（指示書 123）。読むファイルは増やさない
    nextWatch(sc, k, n, s.body);
    sc.dispatchEvent(new Event("scroll"));
    v.querySelector(".deep-close").focus({ preventScroll: true });
  }
  // ---- 次に読む（指示書 123）。深い解説（図書室の本も同じ）のいちばん下に、3人まで。
  // 選び方: 1. この文に名前が出てきて、解説のある人（出てきた順） 2. 黒板の線でじかにつながっていて、解説のある人（影響の線が先）
  // 3. 同じ教室で、まだ読んでいない人（大事な人から）。読んだ人は後ろに回して「読んだ」。つながりの文は、線のデータにあることだけ
  const NEXT_MAX = 3, EDGE_ORDER = { influence: 0, member: 1, other: 2, similar: 3 };
  function nextRel(e, me, c) {
    const cn = dispName(c);
    if (e.type === "influence") return e.s === c.id ? `${cn}から影響を受けた` : `${cn}に影響を与えた`;
    if (e.type === "member") return e.s === me ? `${cn}はこのバンドのメンバー` : `${cn}のメンバーだった`;
    if (e.type === "other") return `${cn}と共演やつながりがある`;
    if (e.type === "similar") return `${cn}と音が近い`;
    return "";
  }
  function nextReads(k, n, body) {
    const S = state.stories || {}, W = wide(), all = state.allById || (state.allById = new Map(state.all.nodes.map((x) => [x.id, x])));
    const me = n ? n.id : null;
    const L = readLog().people;
    const out = [], seen = new Set([k]);
    const add = (c, why, by) => {
      if (!c) return;
      const sk = storyKey(c);
      if (!sk || seen.has(sk)) return;
      seen.add(sk);
      const r = L[canonId(c.id)];
      out.push({ k: sk, n: c, why, by, read: !!(r && r.deep), title: S[sk].title || "", min: Math.max(1, Math.round((S[sk].chars || 0) / 500)) });
    };
    // 線（黒板のつながり）。影響 → メンバー → 共演 → 音が近い、同じ種類は線の重さの順
    const links = me ? [...(W.adj.get(me) || [])].sort((a, b) => (EDGE_ORDER[a.e.type] ?? 9) - (EDGE_ORDER[b.e.type] ?? 9) || (b.e.w || 0) - (a.e.w || 0)) : [];
    const linkOf = new Map();
    for (const x of links) if (!linkOf.has(x.to)) linkOf.set(x.to, x.e);
    // 1. 文に出てきた人（[名前](id:…)）
    const re = /\]\(id:([^)\s]+)\)/g;
    let m;
    while ((m = re.exec(body || ""))) {
      const id = decodeURIComponent(m[1]);
      const c = all.get(id) || all.get(canonId(id));
      if (!c || c.id === me) continue;
      const e = linkOf.get(c.id);
      add(c, e ? nextRel(e, me, c) : "この文に出てくる人", 1);
    }
    // 2. 線でじかにつながっている人
    for (const x of links) { const c = all.get(x.to); if (c) add(c, nextRel(x.e, me, c), 2); }
    // 3. 同じ教室で、まだ読んでいない人
    const room = n && n.rooms && n.rooms[0];
    if (room) {
      const cands = Object.keys(S).map((sk) => all.get(sk) || all.get(canonId(sk))).filter((c) => c && c.id !== me && (c.rooms || []).includes(room) && !(L[canonId(c.id)] && L[canonId(c.id)].deep));
      cands.sort((a, b) => ((W.importance && W.importance.get(b.id)) || 0) - ((W.importance && W.importance.get(a.id)) || 0));
      for (const c of cands) add(c, `同じ${roomName(room)}の教室の人`, 3);
    }
    // 読んだ人は後ろへ（同じ読み具合の中は、選んだ順のまま）
    return [...out.filter((x) => !x.read), ...out.filter((x) => x.read)].slice(0, NEXT_MAX);
  }
  function nextDraw(box, k, list) {
    box.replaceChildren(h("h3", {}, "次に読む"),
      h("ul", { class: "deep-next-list" }, list.map((x) => h("li", {},
        h("button", { class: "deep-next-go", type: "button", "data-k": x.k, "aria-label": `${dispName(x.n)}の解説「${x.title}」を読む${x.read ? "（読んだ）" : ""}`,
          onclick: () => nextGo(x.k) },
          miniFace(x.n, 44),
          h("span", { class: "deep-next-text" },
            h("span", { class: "deep-next-name" }, dispName(x.n), x.read ? h("small", { class: "deep-next-read" }, "読んだ") : null),
            h("span", { class: "deep-next-title" }, x.title),
            h("span", { class: "deep-next-why" }, `${x.why}・およそ${x.min}分`)))))));
    box.hidden = !list.length;
  }
  function nextGo(k2) {
    const sc = document.querySelector("#deep .deep-scroll");
    if (sc && state.deepId && !state.deepLoading) deepSave(sc); // 「戻る」で、読んでいた所へ帰れるように
    state.deepNextGo = true;
    state.deepFromApp = true;
    location.hash = deepHash(k2);
  }
  // 解説の文と一緒に作る。新しく読むファイルはなく、もう読んである人の一覧・解説の一覧・黒板の線から選ぶだけ。
  // 終わりに近づいてから作ると、いちばん下まで送った直後に下へ中身が増え、「最後まで読んだ」と読みかけ（107）がずれるため
  function nextWatch(sc, k, n, body) {
    const box = sc.querySelector(".deep-next");
    if (!box || state.deepLesson || state.deepId !== k) return;
    box.dataset.k = k;
    nextDraw(box, k, nextReads(k, n, body));
  }
  // 確認用: その人の「次に読む」（指示書 123）
  window.__deepNext = (k) => { const all = state.allById || new Map(state.all.nodes.map((x) => [x.id, x])); const n = all.get(k) || state.all.nodes.find((x) => storyKey(x) === k); return loadStories().then(() => fetch(`data/stories/${encodeURIComponent(k)}.md`).then((r) => r.text())).then((t) => nextReads(k, n, parseStory(t).body).map((x) => ({ k: x.k, by: x.by, why: x.why, read: x.read }))); };

  // ---- 読んでいた所（指示書 107）: 画面の上からの長さではなく、段落の番号とその段落の中の割合で覚える。
  // 字の大きさ（105）や画面の向きが変わっても、同じ段落から開く。deep.pos.<id> は {"b":段落,"f":割合,"at":時刻}。
  // 前からの記録（px の数だけ）も読み、これまでどおりその長さの所から開く。
  // 図書室の本（深い解説。特別授業のものは入れない）は、途中で閉じると「読みかけ」（library.reading）に残す。最後まで読むと外す。
  // 「読みかけ」は新しい順に3冊まで。記録を移す（101）でほかの端末へ移る（端末ごとの deep.pos は移さない）
  const RESUME_KEY = "library.reading", RESUME_MAX = 3, RESUME_START = 40;
  function resumeList() {
    let v = null;
    try { v = JSON.parse(localStorage.getItem(RESUME_KEY) || "null"); } catch (_) { v = null; }
    const out = {};
    if (v && typeof v === "object" && !Array.isArray(v)) {
      for (const [k, x] of Object.entries(v)) if (x && typeof x === "object" && Number.isInteger(x.b) && x.b >= 0 && typeof x.at === "string") out[k] = { b: x.b, f: Math.min(1, Math.max(0, +x.f || 0)), r: Math.min(1, Math.max(0, +x.r || 0)), at: x.at };
    }
    return out;
  }
  function resumeSet(list) {
    const keep = Object.entries(list).sort((a, b) => b[1].at.localeCompare(a[1].at)).slice(0, RESUME_MAX);
    try { if (keep.length) localStorage.setItem(RESUME_KEY, JSON.stringify(Object.fromEntries(keep))); else localStorage.removeItem(RESUME_KEY); } catch (_) { /* 残せなくても読める */ }
  }
  // 今、画面のいちばん上にある段落と、その段落の中のどこか
  function deepSpot(sc) {
    const art = sc.querySelector(".deep-article");
    const kids = art ? [...art.children] : [];
    const top = sc.getBoundingClientRect().top;
    const max = sc.scrollHeight - sc.clientHeight;
    const r = max > 0 ? Math.min(1, Math.max(0, sc.scrollTop / max)) : 1;
    const end = max <= 0 || sc.scrollTop >= max - 4;
    for (let i = 0; i < kids.length; i++) {
      const b = kids[i].getBoundingClientRect();
      if (b.height > 0 && b.bottom > top + 1) return { b: i, f: Math.min(1, Math.max(0, (top - b.top) / b.height)), r, end };
    }
    return { b: 0, f: 0, r, end };
  }
  function deepSaved(k) {
    let raw = null, pos = null;
    try { raw = localStorage.getItem(`deep.pos.${k}`); } catch (_) { raw = null; }
    if (raw && raw.trim()[0] === "{") {
      try { const v = JSON.parse(raw); if (v && Number.isInteger(v.b) && v.b >= 0) pos = { b: v.b, f: Math.min(1, Math.max(0, +v.f || 0)), at: typeof v.at === "string" ? v.at : "" }; } catch (_) { pos = null; }
    } else if (raw) { const px = +raw; if (Number.isFinite(px) && px > 0) pos = px; } // 前からの記録（px だけ）
    // ほかの端末から移ってきた「読みかけ」が、この端末の記録より新しいとき
    const e = resumeList()[k];
    if (e && (!pos || typeof pos === "number" || e.at > pos.at)) pos = { b: e.b, f: e.f, at: e.at };
    return pos;
  }
  function deepRestore(sc, at, k) {
    const put = () => {
      if (!at) { sc.scrollTop = 0; return; }
      if (typeof at === "number") { sc.scrollTop = at; return; }
      const kid = (sc.querySelector(".deep-article") || { children: [] }).children[at.b];
      if (!kid) return;
      const kb = kid.getBoundingClientRect();
      sc.scrollTop = Math.max(0, Math.round(kb.top - sc.getBoundingClientRect().top + sc.scrollTop + at.f * kb.height));
    };
    put();
    // 字の形が決まる前で届かなかったときは、次の描画でもう一度
    if (at) requestAnimationFrame(() => { if (state.deepId !== k) return; const y = sc.scrollTop; put(); if (Math.abs(sc.scrollTop - y) > 4) sc.dispatchEvent(new Event("scroll")); });
  }
  let deepSaveT = 0;
  function deepSaveSoon(sc) { clearTimeout(deepSaveT); deepSaveT = setTimeout(() => { if (state.deepId && !state.deepLoading) deepSave(sc); }, 250); }
  function deepSave(sc) {
    const k = state.deepId;
    if (!k) return;
    const s = deepSpot(sc), at = new Date().toISOString();
    try { localStorage.setItem(`deep.pos.${k}`, JSON.stringify({ b: s.b, f: +s.f.toFixed(3), at })); } catch (_) { /* 保存できなくても読める */ }
    if (state.deepLesson) return; // 図書室の本（深い解説）だけ
    const list = resumeList();
    if (s.end) { if (list[k]) { delete list[k]; resumeSet(list); } return; } // 最後まで読んだ
    if (!list[k] && sc.scrollTop < RESUME_START) return; // 開いてすぐ閉じたものは入れない
    list[k] = { b: s.b, f: +s.f.toFixed(3), r: +s.r.toFixed(3), at };
    resumeSet(list);
  }
  function hideDeep() {
    const v = $("#deep");
    // 閉じる前に、読んでいた所を残す（続きから読めるように）
    if (v && !v.hidden && state.deepId && !state.deepLoading) {
      const sc = v.querySelector(".deep-scroll");
      if (sc) deepSave(sc);
    }
    clearTimeout(deepSaveT);
    if (v) v.hidden = true;
    stopListen(); // 解説を閉じたら、曲を止める（指示書 099）
    document.body.classList.remove("deep-on");
    state.deepId = null;
    state.deepLoading = false;
  }
  // ---- 聴きながら読む（指示書 099）: その人の1曲（data/story_songs.json）。押したときだけ鳴らす。曲が終わっても次の曲は始めない
  // プレーヤーは1つだけ（ほかの人の解説へ移る・閉じると、止めて外す）。作る所は校長室と共通（docs/ytplayer.js）
  let storySongs = null;
  const DL = { P: null, holder: null, box: null, timer: 0, obs: null, k: null, bar: null };
  function loadStorySongs() {
    if (!storySongs) storySongs = fetch("data/story_songs.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : {})).then((j) => (j && j.songs) || {}).catch(() => ({}));
    return storySongs;
  }
  function ensureYT() {
    if (window.YTPlayer) return Promise.resolve(window.YTPlayer);
    return window.loadFresh("ytplayer.js").then((code) => { const sc = document.createElement("script"); sc.textContent = `${code}\n//# sourceURL=ytplayer.js`; document.body.append(sc); return window.YTPlayer; }).catch(() => null);
  }
  // who: 聴いた曲に残す人（指示書 113）。図書室の「聴きながら読む」から開いたときは、場所を図書室にする
  function listenBlock(k, sd, auto, who) {
    const box = h("div", { class: "deep-listen" });
    const song = `「${sd.song}」`;
    const m = { title: sd.song, artist: who.name, aid: who.id, place: auto ? "図書室" : "解説" };
    const start = h("button", { class: "btn deep-listen-go", type: "button", onclick: () => startListen(k, sd, box, m) }, `♪ この人の曲を聴く`);
    box.append(start, h("small", { class: "deep-listen-song" }, song));
    if (auto) setTimeout(() => { if (state.deepId === k && box.isConnected) startListen(k, sd, box, m); }, 0);
    return box;
  }
  async function startListen(k, sd, box, m) {
    stopListen();
    const Y = await ensureYT();
    if (!Y || state.deepId !== k || !box.isConnected) return;
    DL.k = k; DL.box = box;
    const yt = h("div", { class: "deep-yt" });
    const msg = h("p", { class: "deep-listen-msg", "aria-live": "polite" });
    const again = h("button", { class: "btn deep-listen-again", type: "button", hidden: "", onclick: () => { again.hidden = true; msg.textContent = ""; DL.P.load(sd.video_id); } }, "もう一度");
    box.replaceChildren(yt, h("p", { class: "deep-listen-song" }, `♪ ${sd.song}`), msg, again);
    DL.holder = yt;
    DL.P = Y.create(yt, { volume: () => (window.Office && window.Office.volume ? window.Office.volume() : 70), meta: (id) => (id === sd.video_id ? m : null) });
    DL.P.load(sd.video_id);
    // 下の細い帯: プレーヤーが画面の外に出たときだけ
    const v = deepView(), sc = v.querySelector(".deep-scroll");
    const toggle = h("button", { class: "deep-bar-play", type: "button", onclick: () => { const st = DL.P && DL.P.state(); if (st === "playing" || st === "buffering") DL.P.pause(); else if (DL.P) DL.P.play(); } }, "止める");
    const bar = h("div", { class: "deep-bar", hidden: "" }, h("span", { class: "deep-bar-song" }, `♪ ${sd.song}`), toggle,
      h("button", { class: "deep-bar-top", type: "button", onclick: () => { sc.scrollTop = Math.max(0, box.offsetTop - 60); } }, "プレーヤーへ"));
    v.append(bar);
    DL.bar = bar;
    let out = false;
    if ("IntersectionObserver" in window) {
      DL.obs = new IntersectionObserver((es) => { for (const e of es) out = !e.isIntersecting; }, { root: sc, threshold: 0 });
      DL.obs.observe(yt);
    }
    DL.timer = setInterval(() => {
      if (!DL.P) return;
      const st = DL.P.state();
      if (st === "error") { msg.textContent = "この曲は今かけられません"; yt.hidden = true; }
      if (st === "ended" && again.hidden) { again.hidden = false; msg.textContent = "曲が終わりました"; }
      toggle.textContent = st === "playing" || st === "buffering" ? "止める" : "続ける";
      const show = out && st !== "ended" && st !== "error";
      if (bar.hidden === show) { bar.hidden = !show; v.classList.toggle("bar-on", show); }
    }, 300);
  }
  function stopListen() {
    clearInterval(DL.timer); DL.timer = 0;
    if (DL.obs) { DL.obs.disconnect(); DL.obs = null; }
    if (DL.P) { try { DL.P.pause(); if (DL.P.dispose) DL.P.dispose(); } catch (_) { /* よい */ } }
    if (DL.holder) DL.holder.remove();
    if (DL.bar) DL.bar.remove();
    const v = $("#deep");
    if (v) v.classList.remove("bar-on");
    DL.P = DL.holder = DL.box = DL.bar = null; DL.k = null;
  }
  function closeDeep() {
    const st = state.deepStack || [];
    // 「次に読む」で続けて読んだときは、最初の解説を開く前の画面へ（指示書 123）
    const back = st.length > 1 && st[0].for ? st[0].for : state.deepFor, LK = state.deepLesson, steps = Math.max(1, st.length);
    state.deepStack = [];
    if (state.deepFromApp) { state.reopen = back; state.deepFromApp = false; hideDeep(); history.go(-steps); return; }
    hideDeep();
    if (LK) { location.hash = H(`/lesson/${encodeURIComponent(LK.lid)}/${LK.i}`); return; }
    const n = back && (state.allById || new Map()).get(back);
    if (n) { state.reopen = n.id; location.hash = homeOf(n); } else location.hash = "#/";
  }

  // ウンチク: Wikipedia の要約と、黒板のデータから分かること
  // ウンチクを読み込む（1回だけ。なくても動く）。読み終わったら、開いている解説を描き直す
  function loadAbout() {
    if (state.aboutP) return state.aboutP;
    state.aboutP = fetch("data/about.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null))
      .then((a) => { state.about = a || {}; }).catch(() => { state.about = {}; });
    return state.aboutP;
  }
  // 解説の土台（どんな人・あゆみ・音楽の特徴。scripts/bio.py が Wikipedia から作る。raijyo さん 2026-12-26）。
  // 全員分は大きいので256個に分けてあり、開いた人の分だけ読む
  const bioShard = (id) => (/^[0-9a-f]{8}-/.test(id) ? id.slice(0, 2) : ([...id].reduce((s, c) => s + c.codePointAt(0), 0) & 255).toString(16).padStart(2, "0"));
  const bios = new Map(); // ファイル名 → 読んだ中身（まだなら Promise）
  function loadBio(id) {
    const k = bioShard(id);
    if (!bios.has(k)) {
      bios.set(k, fetch(`data/bio/${k}.json`, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : {})).catch(() => ({}))
        .then((d) => { bios.set(k, d); return d; }));
    }
    return bios.get(k);
  }
  const bioOf = (id) => { const d = bios.get(bioShard(id)); return d && !(d instanceof Promise) ? d[id] || null : undefined; }; // undefined = まだ読んでいない
  function bioBlock(n) {
    const b = bioOf(n.id);
    if (b === undefined) {
      const slot = h("div", { class: "bio-wait" });
      loadBio(n.id).then(() => { if (slot.isConnected) { const x = bioBlock(n); if (x) slot.replaceWith(x); else slot.remove(); } });
      return slot;
    }
    if (!b || !b.s) return null;
    const english = !/[ぁ-ゟ゠-ヿ一-鿿]/.test(b.s);
    return h("div", { class: "rel bio", lang: english ? "en" : "ja" },
      h("h4", {}, "解説"),
      h("p", {}, b.s),
      b.h && b.h.length ? h("h5", {}, "あゆみ") : null,
      b.h && b.h.length ? h("ul", {}, b.h.map((x) => h("li", {}, x))) : null,
      b.m ? h("h5", {}, "音楽の特徴") : null,
      b.m ? h("p", {}, b.m) : null,
      b.g ? h("h5", {}, `${b.g[0]} について`) : null, // 本人の記事がなく、グループの記事にまとめられている人
      b.g ? h("p", {}, b.g[1]) : null,
      b.k === "board" ? h("p", { class: "bio-src" }, "日本語版・英語版の Wikipedia に記事が見つからないため、この黒板のデータからまとめました") : null,
      b.k === "later" ? h("p", { class: "bio-src" }, "Wikipedia の記事を読み込めていないため、いまはこの黒板のデータからのまとめです") : null,
      b.u ? h("p", { class: "bio-src", lang: "ja" }, "出典: ", h("a", { href: b.u, target: "_blank", rel: "noopener" }, "Wikipedia"), "（CC BY-SA）から短くまとめたもの",
        english ? "。日本語の記事がないため、英語です" : "") : null);
  }

  function triviaBlock(n) {
    if (!state.about || bioOf(n.id) === undefined) {
      // まだ読み込んでいないときは、場所だけ取っておき、読み終わったらウンチクに入れ替える
      const slot = h("div", { class: "trivia-wait" });
      Promise.all([loadAbout(), loadBio(n.id)]).then(() => { if (slot.isConnected) { const b = triviaBlock(n); if (b) slot.replaceWith(b); else slot.remove(); } });
      return slot;
    }
    const id = n.id;
    const names = (ids, k = 3) => ids.map((x) => state.byId.get(x)).filter(Boolean)
      .sort((a, b) => importance(b.id) - importance(a.id)).slice(0, k).map(dispName).join("、");
    const adj = state.adj.get(id) || [];
    const out = adj.filter((x) => x.e.type === "influence" && x.e.s === id).map((x) => x.to);
    const inn = adj.filter((x) => x.e.type === "influence" && x.e.t === id).map((x) => x.to);
    const mem = adj.filter((x) => x.e.type === "member").map((x) => x.to);
    const facts = [];
    if (n.aa) facts.push(`★ アーティスト's アーティスト: 世界での知名度（Wikipedia の言語版の数）のわりに、ほかの ${out.length} 組が影響を受けたと挙げている人。`);
    else if (n.gem) facts.push("掘り出し: Wikipedia の言語版が少ない、まだあまり知られていない人。");
    // この教室での順位（重要度の順）
    const room = inRoom(n) ? state.room : n.rooms[0];
    const ranked = state.data.nodes.filter((m) => m.rooms.includes(room)).sort((a, b) => importance(b.id) - importance(a.id));
    const rank = ranked.findIndex((m) => m.id === id) + 1;
    if (rank && rank <= 50) facts.push(`${state.edition === "jp" ? "日本の" : ""}${roomName(room)}の教室で、重要度 ${rank} 位（${ranked.length}組中）。`);
    if (out.length) facts.push(`影響を与えた相手は、分かっているだけで ${out.length} 組。たとえば ${names(out)}。`);
    if (inn.length) facts.push(`ルーツ（影響を受けた相手）は ${names(inn)}${inn.length > 3 ? " など" : ""}。`);
    if (mem.length) facts.push(n.human ? `${names(mem, 2)} のメンバーとしても活動。` : `メンバー・関係者に ${names(mem, 4)}。`);
    const albums = (n.albums || []).filter((a) => a.t && a.y).sort((a, b) => a.y - b.y);
    if (albums.length) facts.push(`代表作のうち一番古いのは『${albums[0].t}』（${albums[0].y}年）。`);
    // 外部調査のメモ（どの記事に何が書いてあったか）
    for (const { to, e } of adj) {
      if (facts.length >= 7) break;
      if (e.type === "member") continue;
      for (const note of (e.notes || []).filter((x) => !/サンプル|手入力/.test(x))) facts.push(`${dispName(state.byId.get(to) || { name: to })}との関係: ${note}`);
    }
    const about = bioOf(id) ? null : state.about && state.about[id]; // 「解説」がある人は、同じ文を2回出さない
    if (!about && !facts.length) return null;
    return h("div", { class: "rel trivia" }, h("h4", {}, "ウンチク"),
      about ? h("p", { class: "about" }, about, n.wiki ? h("a", { class: "src", href: n.wiki, target: "_blank", rel: "noopener" }, " （Wikipedia）") : null) : null,
      facts.length ? h("ul", {}, facts.slice(0, 7).map((f) => h("li", {}, f))) : null);
  }

  function relationsBlock(id) {
    const groups = [
      ["影響を受けた相手", (x) => x.e.type === "influence" && x.e.t === id],
      ["影響を与えた相手", (x) => x.e.type === "influence" && x.e.s === id],
      ["似ているアーティスト", (x) => x.e.type === "similar"],
      [state.byId.get(id).human ? "在籍したバンド" : "メンバー・関係者", (x) => x.e.type === "member"],
      ["その他のつながり", (x) => x.e.type === "other"],
    ];
    const wrap = h("div", { class: "rel" });
    for (const [title, pred] of groups) {
      const items = state.adj.get(id).filter(pred).slice(0, 15);
      if (!items.length) continue;
      wrap.append(h("h4", {}, `${title}（${items.length}）`));
      const ul = h("ul");
      for (const { to, e } of items) {
        const m = state.byId.get(to);
        const src = e.src.map((s, i) => [i ? "・" : "", s.url ? h("a", { href: s.url, target: "_blank", rel: "noopener" }, s.label) : s.label]);
        ul.append(h("li", {},
          h("button", { class: "who", "data-id": to, onclick: () => go(inRoom(m) ? state.room : m.rooms[0], to) }, dispName(m)),
          !inRoom(m) ? ` 🚪${roomName(m.rooms[0])}` : null,
          h("span", { class: "bar-w", style: `width:${Math.round(e.w * 40)}px`, title: `強さ ${Math.round(e.w * 100)}` }),
          h("span", { class: "src" }, "出典: ", src),
          e.notes ? h("span", { class: "note" }, e.notes.slice(0, 2).join(" / ")) : null));
      }
      wrap.append(ul);
    }
    return wrap;
  }

  // ---------------------------------------------------------------- 凡例
  function setupLegend() {
    const lg = $("#legend");
    // 開いているか閉じているかを、矢印の向きと言葉でも出す（指示書 023）
    const toggle = h("button", { class: "legend-toggle", onclick: () => { lg.classList.toggle("collapsed"); syncToggle(); } }, "線の種類 ▾");
    const syncToggle = () => {
      const open = !lg.classList.contains("collapsed");
      toggle.textContent = open ? "線の種類 ▴ 閉じる" : "線の種類 ▾";
      toggle.dataset.tip = open ? "線の種類の説明を閉じる" : "線の種類の説明を開く";
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
    };
    lg.append(toggle);
    // 最初は畳んでおく（開いたままだと左の「影響を受けた」の列や黒板の左上を覆うため）
    lg.classList.add("collapsed");
    for (const [type, cfg] of Object.entries(TYPES)) {
      const cb = h("input", { type: "checkbox", checked: "" });
      if (cfg.music) cb.dataset.music = "1";
      cb.addEventListener("change", () => {
        if (cb.checked) state.types.add(type); else state.types.delete(type);
        render(false);
        note(`${cfg.label}の線を${cb.checked ? "出しました" : "消しました"}`);
      });
      const sw = document.createElementNS(SVGNS, "svg");
      el("line", { x1: 2, y1: 5, x2: 36, y2: 5, stroke: cfg.color, "stroke-width": 3, "stroke-dasharray": cfg.dash, "stroke-linecap": "round" }, sw);
      lg.append(h("label", cfg.music ? { class: "legend-music" } : {}, cb, sw, cfg.label));
    }
    lg.append(h("div", { class: "hint" }, "だれも選んでいないときは影響（白）の線だけ。人を選ぶとほかの線も出ます。人を長押し（PCは右クリック）すると解説・聴く。★は通好み（アーティスト's アーティスト）。線が太いほど関係が深い・橙色は別の教室の人"));
    if (isMobile()) lg.classList.add("collapsed");
    syncToggle();
  }

  // 学校の中だけで使うファイル（school.js・career.js・items.js・mystery.js）に、app.js の道具を渡す。読んだあとに1回（指示書 073）
  function initSchoolParts() {
    if (window.School && window.School.setHandlers) window.School.setHandlers({
      // 職員室の戸（id）と「← 廊下」（null）
      // 音楽室（指示書 010）は世界と日本の学校の両方から、同じ #/music/ へ
      special: (id) => { if (id === "music") location.hash = "#/music/"; else if (id) location.hash = H(`/${id}/`); else { state.lastRoom = "staff"; location.hash = H("/"); } },
      classroom: (room) => { state.lastRoom = room; state.enterRoom = room; location.hash = H("/"); },
      board: (room, id) => go(room, id),
      lesson: (id) => { location.hash = H(`/lesson/${encodeURIComponent(id)}`); }, // 日本の学校の職員室からは、日本の学校のまま（指示書 080）
      career: (id) => { location.hash = H(`/career/${encodeURIComponent(id)}`); },
      // もう一方の棟の教室と人数（指示書 100 の校内マップ）。データが届く前は null
      otherRooms: () => {
        if (!state.full) return null;
        const S2 = schools(), d = schoolData(state.edition === "jp" ? S2.worldIds : S2.jpIds);
        return d.rooms.map((r) => ({ id: r.id, name: r.name, count: r.count }));
      },
    });
    const careerIx = () => (state.edition === "world" ? wide() : state);
    if (window.Career) window.Career.init({
      // 世界の学校の進路相談では、日本の人も入れて相談できる（教室が分かれても、おすすめは分けない）
      data: () => careerIx().data, full: () => state.full, byId: () => careerIx().byId, adj: () => careerIx().adj, imp: (id) => (state.importance && state.importance.get(id)) || 0,
      dispName, roomName, miniFace, heartButton, teacherOf: careerTeacher,
      hearts: () => state.hearts.map((x) => resolveHeart(x)).filter((n) => n && careerIx().byId.has(n.id)).map((n) => careerIx().byId.get(n.id)),
      toBoard: (n) => { if (state.byId.has(n.id)) return go(n.rooms[0], n.id); state.pendingSelect = true; location.hash = homeOf(n); },
      back: () => { const b = state.careerBack; if (!b || /^#(\/jp)?\/?$/.test(b)) state.lastRoom = "career"; location.hash = b || H("/"); }, // 廊下へ戻るときは、進路相談室のドアの前
    });
    // トリビア帳の「この人の黒板へ」（指示書 041）。世界と日本の両方の人がいるので、全部のデータから探す
    const boardOf = (id) => {
      const n = (state.full.nodes || []).find((x) => x.id === id);
      if (n && n.rooms && n.rooms.length) location.hash = state.edition === "jp" && state.byId.has(n.id) ? roomHash(n) : homeOf(n);
    };
    if (window.Items) window.Items.setBoard(boardOf);
    // 校長室（指示書 074）: 「黒板で見る」と「← 戻る」（廊下の校長室の扉の前）
    if (window.Office) window.Office.init({ nodes: () => state.full.nodes || [], name: (n) => dispName(n), face: (n, size) => miniFace(n, size), board: boardOf,
      back: () => { state.lastRoom = "office"; location.hash = H("/"); } });
    // 謎解き（指示書 042）: 黒板の人と影響の線、顔写真、名前の出し方を渡す
    if (window.Mystery) window.Mystery.init({ board: boardOf, nodes: () => state.full.nodes || [], edges: () => state.full.edges || [], face: (n, size) => miniFace(n, size), name: (n) => dispName(n), room: (id) => genreName(id) });
  }
  // ---------------------------------------------------------------- 起動
  // 最初に廊下を開いたとき（#/ と #/jp/。指示書 087）は、黒板のデータ（graph.json）が届くのを待たずに、
  // 教室の名前だけで廊下を出して歩けるようにする。人数の文字や、データを使う物は、届いたあとに showHallway で入れ替わる。
  // 名前は graph.json の rooms と同じ（届いたら graph.json の名前になる）
  const LITE_ROOMS = [["rock", "ロック"], ["blues", "ブルース"], ["jazz", "ジャズ"], ["soul", "ソウル・ファンク"], ["hiphop", "ヒップホップ"],
    ["pop", "ポップ"], ["electronic", "エレクトロニック"], ["folk", "フォーク・カントリー"], ["reggae", "レゲエ・スカ"], ["classical", "クラシック"]];
  function earlyCorridor() {
    if (!window.School || window.__schoolLater || !/^(#?|#\/|#\/jp\/?)$/.test(location.hash)) return false;
    const ed = /^#\/jp/.test(location.hash) ? "jp" : "world";
    // 「読み込み中」は廊下を出す前に隠す（廊下を出したあとで隠すと、画面の組み立てがもう一度要る）
    const ld = $("#loading");
    if (ld) ld.hidden = true;
    try {
      window.School.showCorridor({ edition: ed, lite: true, rooms: LITE_ROOMS.map(([id, name]) => ({ id, name, count: 12 })), nodes: [], edges: [], lessons: [] }, null, null, null);
      return true;
    } catch (e) { console.error(e); if (ld) ld.hidden = false; return false; }
  }
  // 黒板のデータの読み込みが失敗したとき（電波が切れた瞬間、置き場が入れかわる瞬間など）は、間をあけて読み直す。
  // 読み直すのは3回まで（1秒・3秒・6秒あけて。配る所へ続けて取りに行かない）。ネットがないときは、つながるまで待ってから読み直す
  const RETRY_WAIT = [1000, 3000, 6000];
  const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const untilOnline = () => (navigator.onLine === false ? new Promise((ok) => window.addEventListener("online", ok, { once: true })) : Promise.resolve());
  async function loadRetry() {
    for (let k = 0; ; k++) {
      try { await load(); return; } catch (e) {
        if (k >= RETRY_WAIT.length) throw e;
        console.warn(`黒板のデータを読み直します（${k + 1}回目）`, e);
        await sleep(RETRY_WAIT[k]);
        await untilOnline();
      }
    }
  }
  // 読み直してもだめだったとき: 廊下の上に知らせと「開き直す」を出す（ネットがないときの知らせは画面の下なので重ならない）
  function loadFail() {
    if (document.querySelector(".load-fail")) return;
    const box = h("div", { class: "load-fail", role: "alert" }, h("span", {}, "データを読み込めませんでした"));
    const btn = h("button", { type: "button", class: "bb-new-go" }, "開き直す");
    btn.addEventListener("click", () => location.reload());
    box.append(btn);
    document.body.append(box);
  }
  async function main() {
    if (window.__pm) window.__pm.push(["main", Math.round(performance.now())]); // 開くまでの時間の内わけ（確認用）
    // 端末の置き場（指示書 103）から開いたときは、黒板のデータがすぐ届く。そのデータを組み立てる間は押しても動かないので、
    // 廊下を描いたあと、最初に押されるか、0.4秒たつまでは組み立てを始めない（2回目から、開いてすぐ歩けるように）
    if (earlyCorridor() && window.bbServed) {
      state.yieldFirst = new Promise((ok) => {
        const done = () => { clearTimeout(tm); window.removeEventListener("pointerup", onUp, true); ok(); };
        const onUp = () => setTimeout(done, 0);
        const tm = setTimeout(done, 400);
        window.addEventListener("pointerup", onUp, true);
      });
    }
    if (window.__pm) window.__pm.push(["earlyCorridor/done", Math.round(performance.now())]);
    try {
      await loadRetry();
    } catch (e) {
      $("#loading").textContent = "データを読み込めませんでした。";
      loadFail(); // 開いてすぐの廊下（087）を出したあとは「読み込み中」が隠れているので、廊下の上に知らせる
      throw e;
    }
    setupLegend();
    setupPanZoom();
    setupHearts();
    $("#to-hallway").onclick = () => (location.hash = H("/"));
    const edBtn = $("#school-edition");
    if (edBtn) {
      edBtn.onclick = () => { closeSchoolMenu(); travelTo(state.edition === "jp" ? "#/" : "#/jp/"); };
      edBtn.textContent = state.edition === "jp" ? "世界の棟へ行く" : "日本の棟へ行く"; // メニューの行は、見出しにだけ絵文字（指示書 131）
    }
    $("#school-about").onclick = () => { closeSchoolMenu(); location.hash = H("/about"); }; // 「一覧で選ぶ」はやめた（指示書 051）
    $("#school-news").onclick = () => { closeSchoolMenu(); location.hash = "#/news"; };
    { const yb = $("#school-year"); if (yb) yb.onclick = () => { closeSchoolMenu(); location.hash = yearHash(lastYear()); }; } // その年の音楽（指示書 124）
    { const tb = $("#school-today"); if (tb) tb.onclick = () => { closeSchoolMenu(); location.hash = H("/today/"); }; } // 今日の時間割（指示書 125）
    { const rb = $("#school-rock"); if (rb) rb.onclick = () => { closeSchoolMenu(); location.hash = H("/rock/"); }; } // ロックの街めぐりの板書
    { const tb = $("#school-tour"); if (tb) tb.onclick = () => { closeSchoolMenu(); location.hash = H("/tour"); }; } // 指示書 068
    // 自分の記録（指示書 131）: 生徒手帳（好きな曲・聴いた曲も）と、不具合の記録の窓。その場で開く
    { const hb = $("#school-handbook"); if (hb) hb.onclick = (ev) => { ev.stopPropagation(); closeSchoolMenu(); openHandbook(false); }; }
    { const lb = $("#school-log"); if (lb) lb.onclick = (ev) => { ev.stopPropagation(); closeSchoolMenu(); openLogWin($("#school-menu-open")); }; }
    { const bg = $("#board-guide"); if (bg) bg.onclick = (ev) => { ev.stopPropagation(); loadTour().then((T) => T && T.board()); }; }
    // 廊下の右上: 「メニュー」に一覧・学校の切り替え・校内News をまとめる（指示書 022）
    $("#school-menu-open").onclick = (ev) => { ev.stopPropagation(); if ($("#school-menu").hidden) openSchoolMenu(); else closeSchoolMenu(); };
    document.addEventListener("pointerdown", (ev) => {
      if (!$("#school-menu").hidden && !ev.target.closest("#school-menu, #school-menu-open")) closeSchoolMenu();
    }, true);
    for (const b of document.querySelectorAll(".search-open")) b.onclick = (ev) => { ev.stopPropagation(); closeSchoolMenu(); openHallSearch(); };
    setupHallSearch();
    initSchoolParts();
    initPanelGrip();
    debugBadge(); // デバッグ中なら、どの画面にも小さな印（指示書 061）
    $("#panel-close").onclick = () => { $("#panel").hidden = true; setPanelFull(false); backFromPanel(); };
    // 解説を Esc で閉じる（指示書 109）。キーボードで開いたときは、開く前に選んでいた人へ戻る
    $("#panel").addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || e.target.closest("input, textarea, select")) return;
      e.preventDefault(); e.stopPropagation();
      $("#panel").hidden = true; setPanelFull(false); backFromPanel();
    });
    const more = $("#panel-more");
    if (more) more.onclick = () => setPanelFull(!$("#panel").classList.contains("full"));
    $("#search").addEventListener("submit", (ev) => {
      ev.preventDefault();
      const q = $("#search-input").value;
      // Enter では change と submit が続けて届く。1回目で見つけて空にした後の2回目は黙って無視する
      if (!q.trim()) return;
      state.lastSubmitAt = Date.now();
      // 黒板の中を探し（表記のゆれ・打ち間違いは「もしかして」）、いなければ公開データベースで調べる（request.js。指示書 015）
      if (!window.Requests) { const n = findByText(q); if (!n) return toast("見つかりませんでした"); return goNode(n); }
      window.Requests.search(q, SONGS_OPT).then((r) => {
        if (r && (r.went || r.added)) { $("#search-input").value = ""; $("#search-input").blur(); }
      });
    });
    // スマホで入力するときは、検索の欄を上のバーいっぱいに広げる（係の端末ではボタンが増えて狭くなるため。指示書 022）
    $("#search-input").addEventListener("focus", () => { $("#classroom .bar").classList.add("searching"); songSearch(); });
    $("#search-input").addEventListener("input", () => liveSongs($("#search-input")));
    $("#search-input").addEventListener("blur", () => setTimeout(() => $("#classroom .bar").classList.remove("searching"), 150));
    // 候補の一覧から選んだとき（入力の途中では探さない）
    $("#search-input").addEventListener("change", () => {
      const v = $("#search-input").value;
      if (![...$("#artist-list").options].some((o) => o.value === v)) return;
      // Enter のときは change のすぐあとに submit も届くので、少し待って、まだ探していなければ探す
      setTimeout(() => { if (Date.now() - (state.lastSubmitAt || 0) > 300 && $("#search-input").value === v) $("#search").requestSubmit(); }, 60);
    });
    if (window.Requests) window.Requests.init({ data: () => state.data, full: () => state.full, importance, dispName, goNode });
    if (window.Music) window.Music.init({
      insts: INSTS, miniFace, dispName, genreName,
      counts: () => Object.fromEntries(INSTS.map(([id]) => [id, (state.all.nodes || []).filter((n) => (n.inst || []).includes(id)).length])),
      players: (inst, k) => (state.edition === "music" ? state.data.nodes : []).filter((n) => n.rooms.includes(inst))
        .sort((a, b) => importance(b.id) - importance(a.id)).slice(0, k),
      open: (inst, id) => { if (id) state.pendingSelect = true; location.hash = `#/music/${inst}/${id ? encodeURIComponent(id) : ""}`; },
      back: () => { const b = state.musicBack; state.lastRoom = "music"; location.hash = b && !/^#(\/jp)?\/(room|career|news|lesson)/.test(b) ? b : "#/"; },
    });
    window.addEventListener("hashchange", route);
    let rt;
    window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => !$("#classroom").hidden && render(true), 250); });
    $("#loading").remove();
    if (!location.hash || location.hash === "#") location.hash = "#/";
    route();
    if (!window.__schoolLater) loadCredits(); // 学校から始めたときは、写真の出典もすぐ読む
    // 黒板が出て落ち着いたあとに、学校のファイルを先に読んでおく（指示書 073。最初の5秒には読まない）
    if (window.__schoolLater) setTimeout(() => { if ("requestIdleCallback" in window) requestIdleCallback(() => ensureSchool(), { timeout: 4000 }); else ensureSchool(); }, 8000);
    // 分けた項目（指示書 077）も、黒板を直接開いたときは同じく8秒あとに（最初の5秒には読まない）
    if (state.moreInfo) setTimeout(() => ensureMore(), window.__schoolLater ? 8000 : 0);
  }

  // ---------------------------------------------------------------- 廊下・職員室・校内News の検索（指示書 022）
  // 教室の検索と同じ決め方（request.js の Requests.search）をそのまま使う。開いている間は廊下を歩かない
  let hallOpen = false, hallPushed = false, hallListKey = "";
  function openSchoolMenu() {
    $("#school-menu").hidden = false;
    $("#school-menu-open").setAttribute("aria-expanded", "true");
    $("#school-menu-open").textContent = "メニュー ▴";
  }
  function closeSchoolMenu() {
    const m = $("#school-menu");
    if (!m || m.hidden) return;
    m.hidden = true;
    $("#school-menu-open").setAttribute("aria-expanded", "false");
    $("#school-menu-open").textContent = "メニュー ▾";
  }
  // 候補は、今いる学校（世界か日本）の全部の教室の人
  function fillHallList() {
    const key = `${state.edition}|${state.data.nodes.length}`;
    if (key === hallListKey) return;
    hallListKey = key;
    const list = $("#hall-list");
    list.replaceChildren();
    for (const n of (state.edition === "world" ? wide().data : state.data).nodes) if (n.rooms && n.rooms.length) list.append(h("option", { value: n.ja && n.ja !== n.name ? `${n.name}（${n.ja}）` : n.name }));
  }
  function openHallSearch() {
    const f = $("#hall-search");
    if (!hallOpen) {
      hallOpen = true;
      f.hidden = false;
      document.body.classList.add("hall-searching");
      if (window.School && window.School.block) window.School.block(true);
      fillHallList();
      songSearch();
      // 端末の「戻る」で閉じられるように、履歴を1つ足す
      try { history.pushState({ hallSearch: true }, ""); hallPushed = true; } catch (_) { hallPushed = false; }
    }
    $("#hall-search-input").focus();
  }
  // how: "user"（× や Esc）| "back"（端末の戻る）| "route"（画面が変わった）
  function closeHallSearch(how) {
    if (!hallOpen) return;
    hallOpen = false;
    $("#hall-search").hidden = true;
    document.body.classList.remove("hall-searching");
    $("#hall-search-input").blur();
    if (window.Requests) window.Requests.closeSheet();
    if (window.School && window.School.block) window.School.block(false);
    const pushed = hallPushed;
    hallPushed = false;
    if (how === "user" && pushed && history.state && history.state.hallSearch) history.back();
  }
  function setupHallSearch() {
    const f = $("#hall-search"), inp = $("#hall-search-input");
    f.addEventListener("submit", (ev) => {
      ev.preventDefault();
      const q = inp.value;
      if (!q.trim()) { inp.focus(); return toast("名前を入れてから「探す」を押してください"); } // 空のまま押したときも、何をすればよいかを出す（指示書 095）
      state.hallSubmitAt = Date.now();
      if (!window.Requests) { const n = findByText(q); if (!n) return toast("見つかりませんでした"); return goNode(n); }
      window.Requests.search(q, SONGS_OPT).then((r) => { if (r && (r.went || r.added)) inp.value = ""; });
    });
    inp.addEventListener("input", () => liveSongs(inp));
    inp.addEventListener("change", () => {
      const v = inp.value;
      if (![...$("#hall-list").options].some((o) => o.value === v)) return;
      setTimeout(() => { if (Date.now() - (state.hallSubmitAt || 0) > 300 && inp.value === v) f.requestSubmit(); }, 60);
    });
    f.querySelector(".hall-search-close").onclick = () => closeHallSearch("user");
    document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && hallOpen) { ev.preventDefault(); closeHallSearch("user"); } });
    window.addEventListener("popstate", () => { if (hallOpen) closeHallSearch("back"); });
  }

  // ---------------------------------------------------------------- 曲の名前で探す（指示書 116。docs/songsearch.js）
  // 「探す」を開いたときに初めて読む。廊下・職員室・校内News の窓と、黒板の上の欄で同じものを使う
  let ssP = null;
  function songSearch() {
    if (!ssP) ssP = (window.SongSearch ? Promise.resolve() : window.loadFresh("songsearch.js").then((code) => {
      if (!window.SongSearch) { const sc = document.createElement("script"); sc.textContent = `${code}\n//# sourceURL=songsearch.js`; document.body.append(sc); }
    })).then(() => {
      const S = window.SongSearch;
      if (!S) return null;
      S.init({ full: () => state.full, name: (n) => (n.ja && (state.edition === "jp" || !schools().worldIds.has(n.id)) ? n.ja : n.name), importance, go: (n) => { if (window.Requests) window.Requests.closeSheet(); goNode(state.byId.get(n.id) || n); }, // 音楽室では、音楽室のデータの人（楽器の部屋）へ
        lesson: (id) => {
          state.lessonCache = state.lessonCache || {};
          if (id in state.lessonCache) return Promise.resolve(state.lessonCache[id]);
          return fetch(`data/lessons/${encodeURIComponent(id)}.json`, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
            .then((L) => { if (L && !(id in state.lessonCache)) state.lessonCache[id] = L; return L; });
        } });
      S.prep();
      return S;
    }).catch(() => { ssP = null; return null; });
    return ssP;
  }
  // 打っている途中: 人は今までどおり欄の候補に、曲は探す窓に出す
  function liveSongs(inp) {
    if (!window.Requests) return;
    const q = inp.value, S = window.SongSearch, at = Date.now();
    // 決めた（Enter）あとに、前の打っている途中の結果で上書きしない
    const draw = () => { if (inp.value === q && Math.max(state.hallSubmitAt || 0, state.lastSubmitAt || 0) < at) window.Requests.liveSheet(window.SongSearch.section(window.SongSearch.findNow(q))); };
    if (S && S.ready()) draw(); else songSearch().then((x) => x && x.prep().then(draw));
  }
  // 決めたとき（Enter・「探す」）: 人の結果のあとに曲の段（docs/request.js）
  const SONGS_OPT = { extra: (q) => songSearch().then((S) => (S ? S.find(q).then((hits) => S.section(hits)) : null)) };

  // 検索・リクエストの案内から人へ移る（今の学校にいなければ、その人の学校へ）
  function goNode(n) {
    // 教室の黒板から探したときは今の教室のまま。廊下・職員室・校内News から探したときは、その人の教室へ（指示書 022）
    if (state.byId.has(n.id)) return go(!$("#classroom").hidden && inRoom(n) ? state.room : n.rooms[0], n.id);
    state.pendingSelect = true;
    location.hash = homeOf(n);
  }
  function toast(msg) {
    const t = h("div", { class: "toast" }, msg);
    document.body.append(t);
    setTimeout(() => t.remove(), 2200);
  }

  // ネットがないとき（指示書 103。置いてある画面で歩ける）: 顔写真と曲は出ないので、短く知らせる
  const offlineNote = () => toast("今はつながっていません。顔写真と曲は、つながると出ます");
  if (navigator.onLine === false) setTimeout(offlineNote, 1500);
  window.addEventListener("offline", offlineNote);

  main();
})();
