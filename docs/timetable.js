/* 今日の時間割（指示書 125）。住所は #/today/（日本の学校は #/jp/today/）。廊下の掲示板の左の紙と、廊下のメニューから開く。
 * 日付（日本時間）ごとに4つの時間を決める。同じ日なら何度開いても同じ（その日に作った分を端末に残す）。日本時間の0時を過ぎて開くと、次の日の分になる。
 *   1時間目「聴く」: 曲3つを続けて（1つは2時間目の人か、その人とじかにつながる人の曲）
 *   2時間目「読む」: 深い解説1つ（まだ読んでいない人を先に。前の日と同じ人・同じ教室は続けない。同じ人は、解説のある人を一巡するまで出さない）
 *   3時間目「つながり」: 2時間目の人から始まる 120 の道1つ（4〜6人で、曲のある人が2人以上）。日本の学校で道が作れない日は「つながる人の曲」
 *   4時間目「その年」: 2時間目の人が始めた年（124 の年の画面）
 * 1行を押すとその画面が開き、終わると行に「済」。4つとも終えた日は tt.done に残り、生徒手帳の月の表に印がつく（docs/app.js）。
 * 景品・謎解き・学年の点とは結びつけない。通知は出さない。
 * Timetable.show(ctx) / hide() / current() / plan(ctx, day, hist) / simulate(ctx, start, days) / read(canonId) / foot(i) / matches(p, i, target) / open(i, replace)
 * ctx は docs/app.js から: { ed, day(), nodes(), byId, adj, name(n), face(n, size), pool()（解説のある人 [{ n, k, title }]）, read(id)（深い解説を読んだか）,
 *   canon(id), rp（RoomPlayer。prep 済み）, find(a, b)（120 の道。PathView.find と同じ点数）, go: { deep(k, replace), path(a, b, replace), year(y, replace), today(replace) },
 *   setTT({ d, i, play }), tt(), back() }
 */
(function () {
  "use strict";
  const doc = document;
  const KP = "tt.plan", KH = "tt.hist", KD = "tt.done";
  const NAMES = ["聴く", "読む", "つながり", "その年"];
  const T0 = ["influence"], T1 = ["influence", "member", "other"], T2 = ["influence", "member", "other", "similar"];
  const get = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || "null"); return v == null ? d : v; } catch (_) { return d; } };
  const put = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* 残せなくても、その場では使える */ } };
  function hash32(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function shuffle(a, r) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  const yearOf = (v) => { const m = /(\d{4})/.exec(String(v == null ? "" : v)); return m ? +m[1] : 0; };
  const roomOf = (n) => (n && n.rooms && n.rooms[0]) || "";
  function el(tag, cls, text) { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(cls, text, onClick, label) {
    const b = el("button", cls, text);
    b.type = "button";
    if (label) b.setAttribute("aria-label", label);
    b.addEventListener("click", (e) => { e.stopPropagation(); onClick(e); });
    return b;
  }
  function nextDay(d) { const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + 1); return t.toISOString().slice(0, 10); }
  function dayText(d) { const [y, m, dd] = d.split("-").map(Number); const w = "日月火水木金土"[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]; return `${m}月${dd}日（${w}）`; }

  // ---------------------------------------------------------------- 時間割を作る（画面を使わない。確認からも呼ぶ）
  // 始めた年（最初のディスク・結成・活動を始めた年）。見当の年と1900年より前の年は使わず、持っているアルバムの年にする。
  // データの albums は代表作なので、「最初のアルバム」とは言わない
  function firstYear(n) {
    const s = yearOf(n && n.since);
    if (s >= 1900 && n.since_by !== "guess") return s;
    let y = 0;
    for (const a of (n && n.albums) || []) { const v = yearOf(a.y); if (v && (!y || v < y)) y = v; }
    return y || s;
  }
  function yearText(n, y, name) {
    if (n && yearOf(n.since) === y && n.since_by !== "guess") return `${y}年（${name}${n.since_by === "release" ? "の最初のディスクの年" : n.since_by === "formed" ? "が結成した年" : "が活動を始めた年"}）`;
    const a = ((n && n.albums) || []).find((x) => x.t && yearOf(x.y) === y);
    return a ? `${y}年（${name}『${a.t}』の年）` : `${y}年`;
  }
  function songFor(C, n) {
    if (!C.rp || !n) return null;
    const s = C.rp.pickNow(n.id, roomOf(n), n.name);
    return s && s.video_id ? { video_id: s.video_id, title: s.title || "", artist: C.name(n), artist_id: n.id } : null;
  }
  const near = (C, id) => (C.adj.get(id) || []).map((x) => x.to).filter((to, i, a) => to !== id && C.byId.has(to) && a.indexOf(to) === i);
  // a から types の線だけで、ちょうど 3〜5 歩の人（道が4〜6人になる相手）
  function around(C, a, types) {
    const ok = new Set(types), dist = new Map([[a, 0]]), q = [a], out = [];
    for (let h = 0; h < q.length; h++) {
      const x = q[h], d = dist.get(x);
      if (d >= 5) continue;
      for (const { to, e } of C.adj.get(x) || []) if (ok.has(e.type) && !dist.has(to) && C.byId.has(to)) { dist.set(to, d + 1); q.push(to); if (d + 1 >= 3) out.push(to); }
    }
    return out;
  }
  function makePath(C, n, r) {
    for (const types of [T0, T1, T2]) {
      const cand = shuffle(around(C, n.id, types), r);
      for (const b of cand.slice(0, 24)) {
        const res = C.find(n.id, b);
        const p = res && res.paths && res.paths[0];
        if (!p || p.ids.length < 4 || p.ids.length > 6) continue;
        const withSong = p.ids.filter((id) => songFor(C, C.byId.get(id))).length;
        if (withSong >= 2) return { a: n.id, b, ids: p.ids.slice() };
      }
    }
    return null;
  }
  // 1時間目の3曲: 2時間目の人の曲（なければ、じかにつながる人の曲）を先に。残りはつながる人 → 道の人 → 同じ教室の人
  function makeSongs(C, n, path, r, max) {
    const out = [], who = new Set();
    const add = (m) => { if (out.length >= max || !m || who.has(m.id)) return; const s = songFor(C, m); if (s) { out.push(s); who.add(m.id); } };
    const nb = shuffle(near(C, n.id), r).map((id) => C.byId.get(id));
    add(n);
    if (!out.length) for (const m of nb) { add(m); if (out.length) break; }
    if (!out.length) return out; // 2時間目の人とつながる曲がない
    for (const m of nb) add(m);
    for (const id of path ? path.ids : []) add(C.byId.get(id));
    // まだ足りないときは、同じ教室の大事な人から（1曲目が2時間目の人とつながっていれば、残りは何でもよい）
    if (out.length < max) {
      const room = roomOf(n), imp = C.importance || (() => 0);
      const mates = C.nodes().filter((m) => m.id !== n.id && roomOf(m) === room && C.byId.has(m.id)).sort((a, b) => imp(b.id) - imp(a.id)).slice(0, 60);
      for (const m of shuffle(mates, r)) { add(m); if (out.length >= max) break; }
    }
    // それでも足りないとき（曲の少ない教室）は、この学校の大事な人から
    if (out.length < max) {
      const imp = C.importance || (() => 0);
      const top = C.nodes().filter((m) => m.id !== n.id && C.byId.has(m.id)).sort((a, b) => imp(b.id) - imp(a.id)).slice(0, 200);
      for (const m of shuffle(top, r)) { add(m); if (out.length >= max) break; }
    }
    return out;
  }
  function attempt(C, x, d, r) {
    const n = x.n;
    const path = makePath(C, n, r);
    const nb = !path && C.ed === "jp" ? makeSongsNear(C, n, r) : null;
    const songs = makeSongs(C, n, path, r, 3);
    const y = firstYear(n);
    const full = songs.length === 3 && !!(path || (nb && nb.length)) && !!y;
    return { v: 1, d, ed: C.ed, p: n.id, k: x.k, r: roomOf(n), songs, path, nb, y, marks: [0, 0, 0, 0], full };
  }
  // 日本の学校で道が作れない日の3時間目: 2時間目の人とじかにつながる人の曲（5曲まで）
  function makeSongsNear(C, n, r) {
    const out = [];
    for (const id of shuffle(near(C, n.id), r)) { const s = songFor(C, C.byId.get(id)); if (s) out.push(s); if (out.length >= 5) break; }
    return out;
  }
  // hist: [{ d, p, r }]（古い順）。同じ日・同じ学校なら、同じ時間割になる
  function plan(C, d, hist) {
    const r = rng(hash32(`${d}|${C.ed}`));
    const last = hist.length ? hist[hist.length - 1] : null;
    const pool = C.pool();
    if (!pool.length) return null;
    // 解説のある人を一巡するまで、同じ人は出さない（一巡したら古い順にまた出せる）
    const keep = Math.max(0, Math.min(hist.length, pool.length - 6));
    const recent = new Set(hist.slice(hist.length - keep).map((h) => h.p));
    const okRoom = (x) => !last || roomOf(x.n) !== last.r;
    // 候補: 1) 一巡するまで出していない人 2) 前の日と同じ人・同じ教室でない人 3) だれでも。4つの時間が全部埋まる人を、1) から順に探す
    const tiers = [pool.filter((x) => !recent.has(x.n.id) && okRoom(x)), pool.filter((x) => okRoom(x) && (!last || x.n.id !== last.p)), pool.slice()];
    const unread = (x) => (C.read(x.n.id) ? 1 : 0);
    let best = null;
    const tried = new Set();
    for (const tier of tiers) {
      // まだ読んでいない人を先に（同じなら、混ぜた順のまま）
      const cand = shuffle(tier.filter((x) => !tried.has(x.n.id)), r).map((x, i) => [x, i]).sort((a, b) => unread(a[0]) - unread(b[0]) || a[1] - b[1]).map((a) => a[0]);
      for (const x of cand.slice(0, 40)) {
        tried.add(x.n.id);
        const p = attempt(C, x, d, r);
        if (p.full) return p;
        if (!best) best = p;
      }
    }
    return best;
  }
  // これから days 日分（端末の記録は使わず、まっさらな記録から順に作る。確認用）
  function simulate(C, start, days) {
    const hist = [], out = [];
    let d = start;
    for (let i = 0; i < days; i++) {
      const p = plan(C, d, hist);
      out.push(p);
      if (p) hist.push({ d, p: p.p, r: p.r });
      d = nextDay(d);
    }
    return out;
  }

  // ---------------------------------------------------------------- その日の分（端末に残す）
  let C = null, V = null, T = 0;
  function current() {
    if (!C) return null;
    const d = C.day(), all = get(KP, {}) || {};
    const cur = all[C.ed];
    if (cur && cur.v === 1 && cur.d === d && C.byId.has(cur.p)) return cur;
    const H = get(KH, {}) || {};
    const hist = (Array.isArray(H[C.ed]) ? H[C.ed] : []).filter((h) => h && h.d < d);
    const p = plan(C, d, hist);
    if (!p) return null;
    delete p.full;
    all[C.ed] = p;
    put(KP, all);
    hist.push({ d, p: p.p, r: p.r });
    H[C.ed] = hist.slice(-200);
    put(KH, H);
    return p;
  }
  function save(p) { const all = get(KP, {}) || {}; all[p.ed] = p; put(KP, all); }
  function mark(p, i) {
    if (!p || p.marks[i]) return;
    p.marks[i] = 1;
    save(p);
    if (p.marks.every(Boolean)) { const D = get(KD, {}) || {}; D[p.d] = 1; put(KD, D); }
    if (V && !V.hidden) draw();
  }
  // 深い解説を読んだ（docs/app.js の「読んだ」の印から）。今日のどちらの学校の時間割でも、2時間目の人なら「済」
  function read(cid) {
    if (!C) return;
    const d = C.day(), all = get(KP, {}) || {};
    for (const p of Object.values(all)) if (p && p.d === d && C.canon(p.p) === cid) mark(p, 1);
  }
  const todayOf = (ed) => { const p = (get(KP, {}) || {})[ed]; return p && C && p.d === C.day() ? p : null; };

  // ---------------------------------------------------------------- 画面
  const css = `
#today { position: fixed; inset: 0; z-index: 40; overflow-y: auto; -webkit-overflow-scrolling: touch; background: #1d3527; color: #f4f1e6; font-family: var(--font, sans-serif); }
#today[hidden] { display: none; }
#today .tt-in { max-width: 640px; margin: 0 auto; padding: max(12px, env(safe-area-inset-top)) 14px calc(40px + env(safe-area-inset-bottom)); box-sizing: border-box; }
#today .tt-head { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
#today .tt-head h2 { margin: 0; font-size: 24px; }
#today .tt-back { min-height: 44px; }
#today .tt-date { margin: 0; width: 100%; font-size: 15px; color: #d8d2bd; }
#today .tt-list { list-style: none; margin: 14px 0 0; padding: 0; display: flex; flex-direction: column; gap: 10px; }
#today .tt-row { position: relative; }
#today .tt-go { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 2px 12px; width: 100%; min-height: 64px; padding: 10px 12px; box-sizing: border-box;
  border: 2px solid #f4f1e6; border-radius: 10px; background: rgba(244,241,230,.08); color: inherit; font: inherit; text-align: left; cursor: pointer; }
#today .tt-go:hover { background: rgba(244,241,230,.16); }
#today .tt-go:focus-visible { outline: 3px solid #ffd95a; outline-offset: 2px; }
#today .tt-no { grid-row: 1 / span 2; font-size: 14px; font-weight: 700; color: #ffd95a; white-space: nowrap; }
#today .tt-k { font-size: 17px; font-weight: 700; }
#today .tt-what { grid-column: 2; font-size: 14px; color: #e8e2cc; overflow-wrap: anywhere; }
#today .tt-mark { grid-column: 3; grid-row: 1 / span 2; min-width: 2.4em; text-align: center; font-size: 15px; font-weight: 700; color: #1d3527; background: #ffd95a; border-radius: 6px; padding: 2px 6px; }
#today .tt-mark[hidden] { display: none; }
#today .tt-row.done .tt-go { border-color: #ffd95a; }
#today .tt-nexts { margin: 6px 0 0; text-align: right; }
#today .tt-all { margin: 16px 0 0; font-size: 15px; color: #ffd95a; }
#today .tt-all[hidden] { display: none; }
#today .tt-none { margin: 16px 0 0; font-size: 15px; }
.tt-foot { margin: 18px 0 8px; text-align: right; }
.tt-foot .tt-next { min-height: 44px; padding: 6px 14px; font-size: 14px; }
body.rp-tall #today { bottom: calc(212px + env(safe-area-inset-bottom)); }
body.rp-wide #today { right: 228px; }
`;
  function view() {
    if (V) return V;
    const st = el("style"); st.textContent = css; doc.head.append(st);
    V = el("section");
    V.id = "today";
    V.hidden = true;
    V.setAttribute("aria-label", "今日の時間割");
    V.append(el("div", "tt-in"));
    doc.body.append(V);
    return V;
  }
  function what(p, i) {
    const nm = (id) => C.name(C.byId.get(id) || { name: id });
    if (i === 0) { const s = p.songs[0]; return s ? `${s.artist}『${s.title}』${p.songs.length > 1 ? `ほか${p.songs.length - 1}曲` : ""}` : "曲がありません"; }
    if (i === 1) { const x = C.pool().find((q) => q.n.id === p.p); return `${nm(p.p)}${x && x.title ? `『${x.title}』` : ""}`; }
    if (i === 2) return p.path ? `${nm(p.path.a)} から ${nm(p.path.b)} まで（${p.path.ids.length}人）` : p.nb && p.nb.length ? `${nm(p.p)}とつながる人の曲（${p.nb.length}曲）` : "つながる人が見つかりませんでした";
    return p.y ? yearText(C.byId.get(p.p), p.y, nm(p.p)) : "年が分かりませんでした";
  }
  const kindName = (p, i) => (i === 2 && !p.path ? "つながる人の曲" : NAMES[i]);
  const usable = (p, i) => (i === 0 ? p.songs.length > 0 : i === 1 ? !!p.k : i === 2 ? !!(p.path || (p.nb && p.nb.length)) : !!p.y);
  function draw() {
    const p = current(), v = view(), box = v.querySelector(".tt-in");
    const head = el("div", "tt-head");
    head.append(btn("chip tt-back", "← 戻る", () => C.back()), el("h2", "", "今日の時間割"), el("p", "tt-date", dayText(C.day())));
    if (!p) { box.replaceChildren(head, el("p", "tt-none", "今日の時間割を作れませんでした。")); return; }
    const ol = el("ol", "tt-list"), t = C.tt();
    for (let i = 0; i < 4; i++) {
      const li = el("li", `tt-row${p.marks[i] ? " done" : ""}`);
      li.dataset.i = String(i);
      const go = btn("tt-go", "", () => open(i, false), `${i + 1}時間目 ${kindName(p, i)}: ${what(p, i)}${p.marks[i] ? "（済）" : ""}`);
      go.disabled = !usable(p, i);
      const mk = el("span", "tt-mark", "済");
      mk.hidden = !p.marks[i];
      go.append(el("span", "tt-no", `${i + 1}時間目`), el("span", "tt-k", kindName(p, i)), mk, el("span", "tt-what", what(p, i)));
      li.append(go);
      // その場で曲をかける時間（1時間目と、日本の学校の「つながる人の曲」）は、かけ始めたら行の下に「次の時間へ」
      if (t && t.d === p.d && t.i === i && playing(p, i) && i < 3) { const f = el("p", "tt-nexts"); f.append(nextBtn(i)); li.append(f); }
      ol.append(li);
    }
    const all = el("p", "tt-all", "4つとも終わりました。生徒手帳の「時間割を終えた日」に印がつきました。");
    all.hidden = !p.marks.every(Boolean);
    box.replaceChildren(head, ol, all);
  }
  const keyOf = (p, i) => `♪tt:${p.ed}:${p.d}:${i}`;
  function playing(p, i) { const s = C.rp && C.rp._state && C.rp._state(); return !!(s && s.room === keyOf(p, i)); }
  function play(p, i) {
    const songs = i === 0 ? p.songs : p.nb || [];
    if (!songs.length || !C.rp) return;
    C.rp.start(keyOf(p, i), `今日の時間割 ${i + 1}時間目`, songs, 0, null, null, "tt");
    watch(p, i);
  }
  // かけ終わったら「済」（途中で止めたり、ほかの曲を始めたりしたら付けない）
  function watch(p, i) {
    clearInterval(T);
    T = setInterval(() => {
      const s = C.rp && C.rp._state && C.rp._state();
      if (!s || s.room !== keyOf(p, i)) { clearInterval(T); T = 0; return; }
      if (s.state === "done") { clearInterval(T); T = 0; const q = todayOf(p.ed); if (q && q.d === p.d) mark(q, i); }
    }, 400);
  }
  // i の時間を開く。replace: 今の画面を置きかえる（「次の時間へ」から。戻るで時間割へ帰れるように）
  function open(i, replace) {
    const p = current();
    if (!p || !usable(p, i)) return;
    if (i === 0 || (i === 2 && !p.path)) {
      C.setTT({ d: p.d, i });
      if (V && !V.hidden && /\/today\/?$/.test(location.hash)) { play(p, i); draw(); }
      else { C.setTT({ d: p.d, i, play: true }); C.go.today(replace); }
      return;
    }
    C.setTT({ d: p.d, i });
    if (i === 1) C.go.deep(p.k, replace);
    else if (i === 2) C.go.path(p.path.a, p.path.b, replace);
    else C.go.year(p.y, replace);
  }
  function nextBtn(i) {
    const p = current();
    if (i >= 3 || !p) return btn("btn tt-next", "時間割に戻る", () => C.go.today(true));
    return btn("btn tt-next", `次の時間へ（${i + 2}時間目 ${kindName(p, i + 1)}）`, () => open(i + 1, i !== 0 && !(i === 2 && !p.path)));
  }
  // その時間の画面の target が、今日の時間割の i の時間と同じか
  function matches(p, i, target) {
    if (!p) return false;
    if (i === 1) return C.canon(target) === C.canon(p.p) || target === p.k;
    if (i === 2) return !!(p.path && target && target.a === p.path.a && target.b === p.path.b);
    if (i === 3) return +target === p.y;
    return false;
  }
  // 画面の終わりの「次の時間へ」（時間割から来たときだけ。docs/app.js が、その画面を描くときに足す）。
  // 道と年は、この欄が1.5秒見えたら「済」（いちばん下まで見た）。解説は「読んだ」の印で「済」
  function foot(i) {
    const p = current();
    if (!p) return null;
    const f = el("div", "tt-foot");
    f.append(nextBtn(i));
    if ((i === 2 || i === 3) && !p.marks[i] && "IntersectionObserver" in window) {
      let tm = 0;
      const io = new IntersectionObserver((es) => {
        for (const e of es) {
          clearTimeout(tm);
          if (e.isIntersecting) tm = setTimeout(() => { if (!f.isConnected) return; io.disconnect(); const q = todayOf(p.ed); if (q && q.d === p.d) mark(q, i); }, 1500);
        }
      });
      io.observe(f);
    }
    return f;
  }
  function show(c) {
    C = c;
    const v = view();
    v.hidden = false;
    draw();
    v.scrollTop = 0;
    // 「次の時間へ」で来たときは、この画面で曲を始める
    const t = C.tt(), p = current();
    if (t && p && t.play && t.d === p.d) { C.setTT({ d: t.d, i: t.i }); play(p, t.i); draw(); }
    else if (p) for (const i of [0, 2]) if (playing(p, i) && !p.marks[i]) watch(p, i);
  }
  function hide() { if (V) V.hidden = true; }
  function init(c) { C = c; }
  window.Timetable = { show, hide, init, current, plan, simulate, read, foot, matches, open, mark: (i) => mark(current(), i), _C: () => C, _dayText: dayText, _firstYear: firstYear, _yearText: yearText };
})();
