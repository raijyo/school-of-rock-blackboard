/* 2人をつなぐ道（指示書 120）。黒板の人の欄の「だれかとつなぐ」で開く。住所は #/path/<Aの id>/<Bの id>/<何番目の道>（日本の学校は #/jp/path/...）。
 * 道は docs/data/graph.json の線だけで出す（データは足さない）。影響の線だけでつながればそれを使い、つながらなければメンバーと共演の線も使う。
 * 「似ている」の線は最後の手段で、使ったときは「音が近い」と書く。同じ長さの道がいくつもあるときは、教室の先生・解説のある人・曲のある人が
 * 多く通る道を先に出し、「別の道」で次の候補（3つまで）。曲のある人は、教室のプレーヤー（docs/roomplayer.js、部品は docs/dock.js）でその場でかける。
 * PathView.show(ctx, a, b, k) / hide()。ctx は docs/app.js から: { nodes(), byId, adj, name(n), face(n, size), go(n), pathHash(a, b, k), back(), teachers(), stories(), search(q), importance(id), rp() }
 */
(function () {
  "use strict";
  const doc = document;
  const TIERS = [["influence"], ["influence", "member", "other"], ["influence", "member", "other", "similar"]];
  const MAX_ALT = 3, MAX_ENUM = 4000;

  // ---------------------------------------------------------------- 道を探す（画面を使わない。確認からも呼ぶ）
  // adj: id → [{ to, e }]。e = { s, t, type }。向きは見ずに（どちらからでも）いちばん短い道。types の線だけを使う
  function shortest(adj, a, b, types) {
    const ok = new Set(types);
    const dist = new Map([[a, 0]]), q = [a];
    for (let h = 0; h < q.length; h++) {
      const x = q[h], d = dist.get(x);
      if (x === b) break;
      for (const { to, e } of adj.get(x) || []) if (ok.has(e.type) && !dist.has(to)) { dist.set(to, d + 1); q.push(to); }
    }
    if (!dist.has(b)) return null;
    // b から a へ、1つずつ近づく人をたどる（いちばん短い道だけ）
    const back = (x) => (adj.get(x) || []).filter(({ to, e }) => ok.has(e.type) && dist.get(to) === dist.get(x) - 1).map(({ to }) => to);
    return { dist, back, len: dist.get(b) };
  }
  // 同じ長さの道から、点の高い順に3つまで。score(id) は間の人の点（先生・解説・曲）
  function find(adj, a, b, opt = {}) {
    if (!a || !b || a === b) return null;
    const score = opt.score || (() => 0), imp = opt.importance || (() => 0);
    for (let t = 0; t < TIERS.length; t++) {
      const r = shortest(adj, a, b, TIERS[t]);
      if (!r) continue;
      // 間の人を、点の高い順にたどる（道の数が多すぎるときは途中で打ち切る）
      const all = [];
      const rank = (ids) => ids.sort((x, y) => score(y) - score(x) || imp(y) - imp(x));
      const walk = (x, acc) => {
        if (all.length >= MAX_ENUM) return;
        if (x === a) { all.push([a, ...acc]); return; }
        for (const p of rank(r.back(x))) walk(p, [x, ...acc]);
      };
      walk(b, []);
      const val = (p) => p.slice(1, -1).reduce((s, id) => s + score(id), 0);
      const w = (p) => p.slice(1, -1).reduce((s, id) => s + imp(id), 0);
      all.sort((p, q) => val(q) - val(p) || w(q) - w(p));
      const paths = all.slice(0, MAX_ALT).map((ids) => ({ ids, links: links(adj, ids, TIERS[t]) }));
      return { tier: t, len: r.len, paths, count: all.length };
    }
    return { tier: -1, len: 0, paths: [], count: 0 };
  }
  // 道の1歩ずつの線。同じ2人の間に何本もあるときは、影響 → メンバー → 共演 → 似ている の順に選ぶ
  function links(adj, ids, types) {
    const out = [];
    for (let i = 0; i + 1 < ids.length; i++) {
      const x = ids[i], y = ids[i + 1];
      const es = (adj.get(x) || []).filter(({ to, e }) => to === y && types.includes(e.type)).map(({ e }) => e);
      es.sort((p, q) => types.indexOf(p.type) - types.indexOf(q.type));
      out.push(es[0] || null);
    }
    return out;
  }
  // 線の言葉。道は上から下へ並べるので、x が上、y が下
  function label(e, x) {
    if (!e) return "";
    if (e.type === "influence") return e.s === x ? "↓ 影響を与えた" : "↑ 影響を受けた";
    if (e.type === "member") return e.s === x ? "↓ このバンドのメンバー" : "↑ このバンドのメンバー";
    if (e.type === "other") return "共演・つながり";
    if (e.type === "similar") return "音が近い";
    return "";
  }

  // ---------------------------------------------------------------- 画面
  const css = `
#path { position: fixed; inset: 0; z-index: 40; overflow-y: auto; background: var(--bg, #233b2e); color: #f4f1e6; padding: calc(8px + env(safe-area-inset-top)) 12px 24px; box-sizing: border-box; }
#path[hidden] { display: none; }
#path .path-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
#path .path-head h2 { margin: 0; font-size: 20px; }
#path .path-back { min-height: 44px; }
#path .path-pair { margin: 8px 0 4px; font-size: 14px; opacity: .9; overflow-wrap: anywhere; }
#path .path-pick { display: flex; flex-direction: column; gap: 8px; margin: 10px 0; max-width: 520px; }
#path .path-pick input { min-height: 44px; font: inherit; font-size: 16px; padding: 0 12px; border-radius: 10px; border: 2px solid #f4f1e6; background: #f4f1e6; color: #1d3527; box-sizing: border-box; width: 100%; }
#path .path-cands { display: flex; flex-wrap: wrap; gap: 6px; }
#path .path-cand { min-height: 44px; max-width: 100%; overflow-wrap: anywhere; text-align: left; }
#path .path-tools { display: flex; flex-wrap: wrap; gap: 8px; margin: 10px 0; }
#path .path-tools button { min-height: 44px; }
#path .path-msg { margin: 10px 0; font-size: 15px; line-height: 1.5; }
#path .path-note { margin: 4px 0 8px; font-size: 13px; color: #ffd95a; }
#path ol.path-list { list-style: none; margin: 0; padding: 0; max-width: 560px; }
#path .path-step { display: grid; grid-template-columns: 44px minmax(0, 1fr) 44px; gap: 10px; align-items: center; padding: 6px 8px; border: 2px solid rgba(244,241,230,.35); border-radius: 12px; background: rgba(0,0,0,.18); }
#path .path-step.on { border-color: #ffd95a; background: rgba(255,217,90,.16); box-shadow: 0 0 0 3px rgba(255,217,90,.35); }
#path .path-who { display: grid; grid-template-columns: 44px minmax(0, 1fr); gap: 10px; align-items: center; grid-column: 1 / 3; min-height: 44px; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
#path .path-who .mini-face, #path .path-who svg, #path .path-who img { width: 44px; height: 44px; }
#path .path-name { font-weight: 700; overflow-wrap: anywhere; line-height: 1.3; }
#path .path-year { display: block; font-size: 12px; font-weight: 400; opacity: .85; }
#path .path-play { width: 44px; height: 44px; border-radius: 22px; border: 2px solid #f4f1e6; background: #f4f1e6; color: #1d3527; font: inherit; font-size: 16px; padding: 0; cursor: pointer; }
#path .path-link { margin: 0; padding: 4px 0 4px 26px; font-size: 13px; color: #ffd95a; }
#path .path-link.sim { color: #9fd3ff; }
body.rp-tall #path { bottom: calc(212px + env(safe-area-inset-bottom)); }
body.rp-wide #path { right: 228px; }
/* PC の広い画面（指示書 128）: 人を左から右へ並べ、間を横の線でつなぐ（入りきらなければ次の段へ）。線の言葉の矢印も横向きに。
   幅はこの画面の幅で決める（小さいプレーヤーが出て幅が縮んだときも崩れない） */
#path { container: pathv / inline-size; }
#path .path-page { max-width: 1320px; margin: 0 auto; }
#path .path-unit { display: contents; }
#path .path-arr-h { display: none; }
@container pathv (min-width: 880px) {
  #path .path-pair, #path .path-msg, #path .path-note { max-width: 40em; }
  #path ol.path-list { max-width: none; display: flex; flex-wrap: wrap; justify-content: center; row-gap: 18px; margin-top: 18px; }
  #path .path-unit { display: flex; align-items: stretch; }
  #path .path-link { position: relative; width: 124px; box-sizing: border-box; padding: 26px 6px 0; text-align: center; font-size: 12px; line-height: 1.35; align-self: stretch; display: flex; align-items: flex-start; justify-content: center; }
  #path .path-link::before { content: ""; position: absolute; left: 0; right: 0; top: 50%; border-top: 2px solid currentColor; opacity: .8; }
  #path .path-link > .path-lw { position: relative; top: 50%; margin-top: 6px; }
  #path .path-link > .path-arr-h { position: absolute; left: 0; right: 0; top: calc(50% - 14px); font-size: 16px; line-height: 1; }
  #path .path-arr-v { display: none; }
  #path .path-arr-h { display: block; }
  #path .path-step { width: 188px; box-sizing: border-box; grid-template-columns: minmax(0, 1fr); justify-items: center; align-content: start; gap: 6px; padding: 10px 8px; text-align: center; }
  #path .path-who { grid-column: auto; grid-template-columns: minmax(0, 1fr); justify-items: center; gap: 6px; text-align: center; }
}
`;
  function el(tag, cls, text) { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(cls, text, click, label) { const b = el("button", cls, text); b.type = "button"; if (label) b.setAttribute("aria-label", label); b.addEventListener("click", click); return b; }
  function addStyle() { if (doc.getElementById("path-style")) return; const st = el("style"); st.id = "path-style"; st.textContent = css; doc.head.append(st); }
  let ctx = null, V = null, T = 0, songs = null;
  const S = { a: null, b: null, k: 0, res: null, path: null };

  function view() {
    if (V && V.isConnected) return V;
    addStyle();
    V = el("section", "view");
    V.id = "path";
    V.setAttribute("aria-label", "2人をつなぐ道");
    (doc.getElementById("app") || doc.body).append(V);
    return V;
  }
  // 曲の決め方は、黒板の人の欄の「▶ 1曲聴く」と同じ（docs/roomplayer.js の pick）
  async function songOf(n) { const R = await ctx.rp(); return R ? R.pick(n.id, n.rooms[0], n.name) : null; }
  const yearText = (n) => { const y = n.since || n.year; return y ? `${y}年〜` : ""; };

  async function show(c, a, b, k) {
    ctx = c;
    let v = view();
    v.hidden = false;
    S.a = a; S.b = b; S.k = k || 0;
    const A = ctx.byId.get(a);
    v.replaceChildren();
    const head = el("div", "path-head");
    head.append(btn("chip path-back", "← 戻る", () => ctx.back()), el("h2", "", "2人をつなぐ道"));
    // 中身は真ん中に寄せる箱に入れる（PC の広い画面。指示書 128）。スマホでは見た目は変わらない
    const page = el("div", "path-page");
    v.append(page);
    v = page;
    v.append(head);
    if (!A) { v.append(el("p", "path-msg", "この学校の黒板にいない人です。")); return; }
    songs = null;
    const B = b ? ctx.byId.get(b) : null;
    if (!B) { picker(v, A); return; }
    v.append(el("p", "path-pair", `${ctx.name(A)} と ${ctx.name(B)}`));
    const t0 = performance.now();
    // 間の人の点: 教室の先生・解説のある人・曲のある人
    const [tch, st] = await Promise.all([ctx.teachers(), ctx.stories()]);
    const R = await ctx.rp();
    if (R) await R.prep();
    if (S.a !== a || S.b !== b) return;
    const has = (id) => { const n = ctx.byId.get(id); return !!(R && n && R.pickNow && R.pickNow(id, n.rooms[0], n.name)); };
    const score = (id) => (tch.has(id) ? 1 : 0) + (st.has(id) ? 1 : 0) + (has(id) ? 1 : 0);
    const res = find(ctx.adj, a, b, { score, importance: ctx.importance });
    S.res = res;
    S.ms = performance.now() - t0;
    if (!res || !res.paths.length) {
      v.append(el("p", "path-msg", "この2人をつなぐ道は、黒板の線からは見つかりませんでした。"));
      v.append(tools(A, null));
      return;
    }
    const kk = Math.min(S.k, res.paths.length - 1);
    const p = res.paths[kk];
    S.path = p;
    if (res.tier === 2) v.append(el("p", "path-note", "影響やメンバーの線ではつながらないので、「音が近い」の線も使っています。"));
    v.append(tools(A, res, kk));
    const ol = el("ol", "path-list");
    const rows = [];
    p.ids.forEach((id, i) => {
      const n = ctx.byId.get(id);
      // 1人ずつ「前の人との線」と組にする（広い画面で段が変わっても、線と次の人が離れない。指示書 128）
      const unit = el("li", "path-unit");
      ol.append(unit);
      if (i > 0) {
        const e = p.links[i - 1];
        const lk = el("div", `path-link${e && e.type === "similar" ? " sim" : ""}`);
        const t = label(e, p.ids[i - 1]), m = t.match(/^([↓↑])\s*(.*)$/);
        if (m) lk.append(el("span", "path-arr-v", `${m[1]} `), el("span", "path-arr-h", m[1] === "↓" ? "→" : "←"), el("span", "path-lw", m[2]));
        else lk.append(el("span", "path-lw", t));
        unit.append(lk);
      }
      const li = el("div", "path-step");
      li.dataset.id = id;
      const who = btn("path-who", "", () => ctx.go(n), `${ctx.name(n)}の黒板へ`);
      const nm = el("span", "path-name", ctx.name(n));
      nm.append(el("span", "path-year", yearText(n)));
      who.append(ctx.face(n, 44), nm);
      li.append(who);
      unit.append(li);
      rows.push({ li, n });
    });
    v.append(ol);
    // 画面の終わりに足すもの（今日の時間割から来たときの「次の時間へ」。指示書 125）
    { const f = ctx.foot && ctx.foot(); if (f) v.append(f); }
    // 曲のある人に ▶（曲を読んでから足す）
    const list = [];
    for (const { li, n } of rows) {
      const s = await songOf(n);
      if (!li.isConnected) return;
      if (!s) continue;
      list.push(s);
      li.append(btn("path-play", "▶", () => playOne(n, s), `${ctx.name(n)}の「${s.title || "曲"}」を聴く`));
    }
    songs = list;
    const all = v.querySelector(".path-all");
    if (all) { all.disabled = list.length === 0; all.textContent = list.length ? `▶ 順に聴く（${list.length}人）` : "曲のある人がいません"; }
    clearInterval(T); T = setInterval(glow, 300);
  }
  function tools(A, res, kk) {
    const box = el("div", "path-tools");
    if (res) {
      box.append(btn("btn primary path-all", "▶ 順に聴く", () => playAll()));
      if (res.paths.length > 1) box.append(btn("btn path-next", `別の道（${kk + 1} / ${res.paths.length}）`, () => { location.hash = ctx.pathHash(S.a, S.b, (kk + 1) % res.paths.length); }));
    }
    box.append(btn("btn path-change", "相手を変える", () => { location.hash = ctx.pathHash(S.a, null, 0); }));
    return box;
  }
  // 相手を選ぶ欄（探す窓と同じ探し方: docs/request.js の localSearch）。「おまかせ」は道のある人から1人
  function picker(v, A) {
    v.append(el("p", "path-pair", `${ctx.name(A)} と、だれをつなぎますか`));
    const box = el("div", "path-pick"), inp = el("input"), cands = el("div", "path-cands");
    inp.type = "search"; inp.placeholder = "名前で探す（例: ビートルズ）"; inp.setAttribute("aria-label", "つなぐ相手を名前で探す"); inp.enterKeyHint = "search";
    const pick = (n) => { location.hash = ctx.pathHash(A.id, n.id, 0); };
    const draw = () => {
      cands.replaceChildren();
      const q = inp.value.trim();
      if (!q) return;
      const r = ctx.search(q);
      const list = [r.exact, ...(r.maybe || [])].filter((n) => n && n.id !== A.id && ctx.byId.has(n.id));
      if (!list.length) { cands.append(el("p", "path-msg", "この学校の黒板に、その名前の人は見つかりませんでした。")); return; }
      for (const n of list.slice(0, 6)) cands.append(btn("chip path-cand", `${ctx.name(n)}${yearText(n) ? `（${yearText(n)}）` : ""}`, () => pick(n)));
    };
    let tm = 0;
    inp.addEventListener("input", () => { clearTimeout(tm); tm = setTimeout(draw, 150); });
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); draw(); const f = cands.querySelector("button"); if (f && cands.children.length === 1) f.click(); } });
    const random = btn("btn path-random", "おまかせ", () => {
      // よく知られた人（つながりの多い上位）から、道がある人を選ぶ
      const pool = ctx.nodes().filter((n) => n.id !== A.id).sort((x, y) => ctx.importance(y.id) - ctx.importance(x.id)).slice(0, 300);
      for (let i = 0; i < 30 && pool.length; i++) {
        const n = pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
        if (shortest(ctx.adj, A.id, n.id, TIERS[2])) { pick(n); return; }
      }
    });
    box.append(inp, cands, random);
    v.append(box);
    setTimeout(() => inp.focus({ preventScroll: true }), 50);
  }
  // ---- かける（教室のプレーヤー。道の画面にいる間だけ鳴る）
  async function playAll() {
    const R = await ctx.rp();
    if (!R || !songs || !songs.length) return;
    R.start(`♪path:${S.a}:${S.b}`, "2人をつなぐ道", songs.slice(), 0, null, null, "path");
    glow();
  }
  async function playOne(n, s) {
    const R = await ctx.rp();
    if (R) R.start(`♪path:${S.a}:${S.b}`, ctx.name(n), [s], 0, n.id, null, "path");
    glow();
  }
  // かかっている人を光らせる
  function glow() {
    if (!V || V.hidden) { clearInterval(T); T = 0; return; }
    const R = window.RoomPlayer, id = R && R.playingId ? R.playingId() : null;
    for (const li of V.querySelectorAll(".path-step")) li.classList.toggle("on", !!id && li.dataset.id === id);
  }
  function hide() {
    if (V) V.hidden = true;
    clearInterval(T); T = 0;
  }
  window.PathView = { show, hide, find, label, TIERS, _state: () => ({ a: S.a, b: S.b, k: S.k, tier: S.res ? S.res.tier : null, len: S.res ? S.res.len : null, n: S.res ? S.res.paths.length : 0, ids: S.path ? S.path.ids : [], ms: S.ms, vids: songs ? songs.map((x) => x.video_id) : [] }) };
})();
