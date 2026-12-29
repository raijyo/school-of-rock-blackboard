// 謎解き 第1章「開かずの校長室」（指示書 042）。041 の「拾う・使う」の上に、鍵・文書・調べる・組み合わせる・最後の部屋を載せる。
// データは docs/data/mystery.json（答えと条件。scripts/mystery.py --check で graph.json と照らす）。
// 謎解きの記録は localStorage の "mystery.v1" に残す（041 の持ち物とは別に消せる）。読めない・書けない端末でも、その場では遊べる。
// 自動では始まらない。職員棟の奥の校長室の扉か、落ちている日誌を押したときに始まる。
(function () {
  "use strict";
  const KEY = "mystery.v1";
  const doc = document;
  let D = null;
  const waiters = [];
  // notes: ノート（指示書 061）。見つけた手掛かりを、見つけた順に { k: 種類と id, t: 言葉 } で残す。noteSeen: ノートを開いたときの数
  const blank = () => ({ started: false, have: [], used: [], docs: [], solved: {}, placed: [], frames: null, hints: {}, doneAt: null, lastSay: "", notes: [], noteSeen: 0 });
  let mem = blank();
  let ctx = { board: null, nodes: () => [], edges: () => [], face: null, name: (n) => n.name };
  // 続きの章（指示書 065）。第2章は docs/mystery2.js が extend() で足す。画面の部品・ノート・返事は、この1つを共通に使う
  const exts = [];
  const extCall = (fn, ...a) => { for (const x of exts) { if (typeof x[fn] === "function") { const r = x[fn](...a); if (r != null && r !== false) return r; } } return null; };

  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || "null");
      if (v && typeof v === "object") {
        const b = blank();
        for (const k of Object.keys(b)) if (v[k] !== undefined && typeof v[k] === typeof b[k]) b[k] = v[k];
        if (Array.isArray(v.frames)) b.frames = v.frames;
        if (typeof v.doneAt === "string") b.doneAt = v.doneAt;
        if (!Array.isArray(b.notes)) b.notes = [];
        mem = b;
      }
    } catch (_) { /* 読めなくても、その場では遊べる */ }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch (_) { /* 書けなくても、その場では遊べる */ }
    changed();
  }
  load();
  try {
    fetch("data/mystery.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((j) => {
      D = j && j.puzzles ? j : null;
      if (D) migrateNotes();
      while (waiters.length) waiters.shift()();
      changed();
    }).catch(() => { D = null; });
  } catch (_) { D = null; }
  const ready = () => !!D;
  const whenReady = (fn) => { if (D) fn(); else waiters.push(fn); };

  // ---------------------------------------------------------------- 状態
  const started = () => !!(D && mem.started);
  // どれかの章を始めているか（ノートのボタンを出す。指示書 065）
  const anyStarted = () => started() || !!extCall("started");
  const item = (id) => D && D.items.find((x) => x.id === id);
  const has = (id) => mem.have.includes(id) && !mem.used.includes(id);
  const solved = (k) => !!mem.solved[k];
  const opened = () => solved("name");
  // 手に入れたときのお祝い（指示書 049）。謎が1つ解けたときは少し豪華に
  const cheer = (o) => { if (window.Touch && window.Touch.celebrate) window.Touch.celebrate(o); };
  // 見つけたときの見せ場（指示書 072）。説明は最初の1文だけ。章の最後の謎は、いちばん豪華に
  const firstLine = (t) => { const m = String(t || "").match(/^[^。！？!?]*[。！？!?]?/); return m ? m[0] : ""; };
  function give(id) {
    if (!item(id) || mem.have.includes(id)) return false;
    mem.have.push(id);
    const it = item(id), all = D && D.items ? D.items.length : 0;
    cheer({ kind: "item", id, name: it.name, img: artURL(it.art, 8), desc: firstLine(it.hint), first: true, left: all ? Math.max(0, all - mem.have.length) : null, count: mem.have.length });
    return true;
  }
  function addDoc(id) { if (!D || !D.docs[id] || mem.docs.includes(id)) return false; mem.docs.push(id); addNote(`doc:${id}`); cheer({ kind: "doc", id, text: `「${D.docs[id].title}」をノートに書いた！`, to: "note", img: artURL("diary", 8), count: mem.docs.length }); return true; }
  function solvedCheer(k, last) { cheer({ kind: last ? "chapter" : "solve", id: k, text: last ? "謎が全部解けた！ 第1章クリア" : "謎が1つ解けた！", big: true, img: artURL("diary", 8) }); }
  // 謎が解けた（記録して、ノートに「解けた」と分かったことを足す）
  function markSolved(k) { mem.solved[k] = true; addNote(`solved:${k}`); solvedCheer(k, D && D.puzzles && Object.keys(D.puzzles).every((q) => mem.solved[q])); }

  // ---------------------------------------------------------------- ノート（指示書 061）
  // 本人が見つけた手掛かりを、見つけた順に書く。書くのは、見つけた場所と、そこにあった言葉や物だけ
  function addNote(k, t) {
    if (!Array.isArray(mem.notes)) mem.notes = [];
    if (mem.notes.some((x) => x.k === k)) return false;
    mem.notes.push(t ? { k, t } : { k });
    return true;
  }
  // 前の版の途中の記録（文書だけがある）から、ノートを作る。文書は見つけた順に残っている
  function migrateNotes() {
    if (!mem.started || (mem.notes && mem.notes.length)) return;
    mem.notes = [];
    for (const id of mem.docs) addNote(`doc:${id}`);
    for (const it of D.items) if (mem.have.includes(it.id) && FIND_ITEMS.includes(it.id) && !it.doc) addNote(`item:${it.id}`);
    for (const k of ["box", "lock", "frames", "name"]) if (mem.solved[k]) addNote(`solved:${k}`);
    mem.noteSeen = mem.notes.length; // 前からあった分は、新しい印を付けない
    save();
  }
  const FIND_ITEMS = ["m-paper-a", "m-paper-b", "m-frame-rj", "m-frame-ae"];
  // その手掛かりが、どの謎のものか（解けたら「解けた」の印を付ける）
  function notePuzzle(k) {
    if (k.startsWith("say:")) return k.split(":")[1];
    if (k.startsWith("solved:")) return null;
    for (const [pid, P] of Object.entries(D.puzzles)) {
      const ids = (P.clues || []).concat(pid === "box" ? ["paper-a", "paper-b"] : [], pid === "frames" ? ["m-frame-rj", "m-frame-ae"] : []);
      if (ids.some((x) => k === `doc:${x}` || k === x || k === `item:${x}` || k === `back:${x}`)) return pid;
    }
    return null;
  }
  // 間違えたときの返事も、種類ごとに1回だけノートに書く
  function noteSay(pid, kind, text) { if (addNote(`say:${pid}:${kind}`, text)) save(); }
  function start() {
    if (!D) return false;
    if (mem.started) return false;
    mem.started = true;
    addDoc("diary1");
    addDoc("door-note");
    save();
    return true;
  }
  function reset() { mem = blank(); save(); }
  // 前の ID（別名 alt。指示書 037）でも同じ人とみなす
  const nodeById = (id) => (ctx.nodes() || []).find((n) => n.id === id) || (ctx.nodes() || []).find((n) => (n.alt || []).includes(id)) || null;
  const nm = (id) => { const n = nodeById(id); return n ? ctx.name(n) : "？"; };
  // 影響の線（教えた人 → 教わった人）
  let infl = null;
  function influence() {
    if (infl) return infl;
    // 黒板のつながり（app.js が元の形 { s, t, type } に戻したもの）
    const E = ctx.edges() || [];
    if (!E.length) return new Set();
    infl = new Set();
    for (const e of E) if (e && e.type === "influence") infl.add(`${e.s}>${e.t}`);
    return infl;
  }
  const taught = (a, b) => influence().has(`${a}>${b}`);

  // ---------------------------------------------------------------- 画面の部品
  const el = (tag, cls, text) => { const x = doc.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; };
  const btnEl = (label, cls, fn) => { const b = el("button", cls, label); b.type = "button"; b.addEventListener("click", (e) => { e.stopPropagation(); fn(e); }); return b; };
  let panel = null, view = null;
  function ensurePanel() {
    if (panel) return panel;
    panel = el("div", "mys-panel");
    panel.setAttribute("role", "dialog");
    panel.addEventListener("pointerdown", (e) => e.stopPropagation());
    panel.addEventListener("click", (e) => e.stopPropagation());
    panel.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
    panel.hidden = true;
    doc.body.append(panel);
    return panel;
  }
  function show(v) {
    view = v;
    ensurePanel();
    panel.hidden = false;
    panel.classList.toggle("office", v.kind === "office");
    render();
  }
  function close() {
    // ノートを仕掛けの画面から開いたときは、閉じると元の仕掛けに戻る
    if (view && view.kind === "note" && view.back) { const b = view.back; view = b; render(); changed(); return; }
    if (panel) panel.hidden = true; view = null; changed();
  }
  const isOpen = () => !!(panel && !panel.hidden);
  function srcLink(key, data = D) {
    const s = data.sources && data.sources[key];
    if (!s) return null;
    if (!s.url) return el("small", "mys-src", `出典: ${s.name}`);
    const a = el("a", "mys-src", `出典: ${s.name} ↗`);
    a.href = s.url; a.target = "_blank"; a.rel = "noopener";
    return a;
  }
  function docCard(id, data = D) {
    const d = data.docs[id];
    const box = el("div", `mys-doc ${d.kind === "事実" ? "fact" : "story"}`);
    box.dataset.doc = id;
    box.append(el("b", "", d.title), el("p", "", d.text));
    box.append(el("small", "mys-kind", d.kind === "事実" ? "事実（出典で確かめたこと）" : "この学校のお話"));
    if (d.src) { const s = srcLink(d.src, data); if (s) box.append(s); }
    return box;
  }
  function say(box, text, cls = "") {
    mem.lastSay = text;
    sayBox(box, text, cls);
  }
  // 返事を画面に出すだけ（第2章と共通。第1章の記録には残さない。指示書 065）
  function sayBox(box, text, cls = "") {
    const p = box.querySelector(".mys-say") || el("p", "mys-say");
    p.className = `mys-say ${cls}`;
    p.textContent = text;
    p.setAttribute("role", "status");
    if (!p.parentNode) box.append(p);
  }
  // ヒント（2段。仕掛けの画面で押した人にだけ出す。1段目は考え方、2段目は黒板のどこを見るか。答えは書かない。指示書 061）
  function hintBlock(pid) {
    return hintsOf(D.puzzles[pid].hints, mem.hints[pid] || 0, (lv) => { mem.hints[pid] = lv; save(); render(); });
  }
  // ヒントの部品（第2章と共通。指示書 065）: hints は文の並び、lv は見たところまで、more(次の lv) で1段進める
  function hintsOf(hints, seen, more) {
    const wrap = el("div", "mys-hints");
    const n = hints.length;
    const lv = Math.min(n, seen || 0);
    for (let i = 0; i < lv; i++) wrap.append(el("p", "mys-hint", `ヒント${i + 1}: ${hints[i]}`));
    if (lv < n) wrap.append(btnEl(lv ? `ヒント${lv + 1}を見る` : "ヒントを見る", "mys-hint-btn", () => more(lv + 1)));
    return wrap;
  }
  function head(title, withNote = false) {
    const h = el("div", "mys-head");
    const x = btnEl("×", "mys-close pop-x", close); // 右上の同じ形の「×」（指示書 054）
    x.setAttribute("aria-label", "閉じる");
    if (panel) panel.classList.add("has-x");
    h.append(el("h2", "", title));
    // 仕掛けの画面からもノートを開ける。閉じると元の仕掛けに戻る（入れかけの番号や並びは残る）
    if (withNote && anyStarted()) h.append(btnEl("📓 ノート", "mys-note-btn", () => openNote()));
    h.append(x);
    return h;
  }

  // ---------------------------------------------------------------- 仕掛けの画面
  function render() {
    if (!panel || !view || !D) return;
    panel.replaceChildren();
    const f = { door: renderDoor, box: renderBox, lock: renderLock, frames: renderFrames, examine: renderExamine, doc: renderDoc, office: renderOffice, note: renderNote }[view.kind];
    if (f) f(panel);
    else extCall("render", view, panel);
  }

  // 校長室の扉: レコードをはめる → 小窓 → 名前
  function renderDoor(p) {
    p.setAttribute("aria-label", "校長室の扉");
    p.append(head("校長室の扉", true));
    const body = el("div", "mys-body");
    p.append(body);
    if (opened()) {
      body.append(el("p", "mys-note", "扉は開いている"), btnEl("校長室に入る", "mys-go", () => openOffice()));
      return;
    }
    const recs = ["box", "lock", "frames"].map((k) => D.puzzles[k].reward);
    // 持っているレコードは、はめる
    let added = 0;
    for (const r of recs) if (has(r) && !mem.placed.includes(r)) { mem.placed.push(r); mem.used.push(r); added++; }
    if (added) save();
    const row = el("div", "mys-slots");
    for (const r of recs) {
      const s = el("div", `mys-slot${mem.placed.includes(r) ? " on" : ""}`);
      if (mem.placed.includes(r)) { s.append(art(item(r).art, 4), el("small", "", item(r).name.replace(/^レコード/, ""))); }
      else s.append(el("small", "", "くぼみ"));
      row.append(s);
    }
    body.append(row);
    if (mem.placed.length < 3) {
      body.append(docCard("door-note"));
      body.append(el("p", "mys-note", added ? `持っていたレコードを${added}枚はめた。あと${3 - mem.placed.length}枚` : `はめたレコード ${mem.placed.length} / 3。レコードを見つけたら、ここにはめる`));
      return;
    }
    // 小窓が開く
    addDoc("window-note");
    body.append(el("p", "mys-note mys-last", "3枚ともはまり、扉の小窓が開いた。扉はまだ開かない。小窓の中にあるレコードがだれのものか、名前を当てると開く"));
    body.append(docCard("window-note"));
    const form = el("form", "mys-name");
    const inp = el("input", "mys-name-in");
    inp.type = "text"; inp.placeholder = "この人の名前"; inp.setAttribute("aria-label", "この人の名前"); inp.autocomplete = "off";
    const listId = "mys-names";
    inp.setAttribute("list", listId);
    const dl = el("datalist");
    dl.id = listId;
    for (const n of (ctx.nodes() || []).slice(0, 6000)) { const o = el("option"); o.value = ctx.name(n); dl.append(o); }
    const go = el("button", "mys-answer", "答える");
    go.type = "submit";
    form.append(inp, go, dl);
    form.addEventListener("submit", (e) => { e.preventDefault(); answerName(inp.value, body); });
    body.append(form, hintBlock("name"));
    if (mem.lastSay && view.keepSay) say(body, mem.lastSay);
  }
  // 名前の比べ方（指示書 047）: 全角と半角、大文字と小文字、「・」「･」「.」、空白、ハイフンのあるなしで不正解にしない。先頭の the も見ない
  const nameKey = (x) => String(x || "").normalize("NFKC").toLowerCase().replace(/^the\s+/, "")
    .replace(/[\s・･.\-‐－−ー＝=&＆'’"]/g, "").replace(/ー/g, "");
  function findNodes(text) {
    const q = String(text || "").trim().toLowerCase().replace(/\s+/g, " ");
    if (!q) return [];
    const nodes = ctx.nodes() || [];
    const exact = nodes.filter((n) => [n.name, n.ja, ctx.name(n)].some((x) => x && String(x).toLowerCase() === q));
    if (exact.length) return exact;
    const k = nameKey(q);
    if (!k) return [];
    return nodes.filter((n) => [n.name, n.ja, ctx.name(n)].some((x) => x && nameKey(x) === k));
  }
  function answerName(text, body) {
    const P = D.puzzles.name;
    const hits = findNodes(text);
    if (!hits.length) { say(body, "黒板にいる人の名前で答えよう（候補から選べる）"); return; }
    // データが変わって答えが2つになったら、当てはまる人を全部正解にする（指示書 042）
    const ok = hits.find((n) => P.three.every((t) => taught(n.id, t)));
    if (ok) {
      markSolved("name");
      mem.answerName = ok.id;
      if (!mem.doneAt) mem.doneAt = new Date().toISOString().slice(0, 10);
      save();
      openOffice(true);
      return;
    }
    const n = hits[0];
    const linked = P.three.filter((t) => taught(n.id, t)).map(nm);
    const t = linked.length ? `${ctx.name(n)}は、${linked.join("と")}に影響を与えた。でも3組全部ではない` : `${ctx.name(n)}から3組への影響の線は、黒板にない`;
    say(body, t);
    noteSay("name", linked.length ? "part" : "none", t);
  }

  // 謎1: 音楽室の小さな箱（裏返す・鍵盤）
  const KEYS_W = [["C", "ド"], ["D", "レ"], ["E", "ミ"], ["F", "ファ"], ["G", "ソ"], ["A", "ラ"], ["H", "シ"]];
  const KEYS_B = [["Cs", "ド♯"], ["Ds", "ミ♭"], ["Fs", "ファ♯"], ["Gs", "ソ♯"], ["Bb", "シ♭"]];
  const JA = Object.fromEntries([...KEYS_W, ...KEYS_B]);
  const LETTER = { C: "C", D: "D", E: "E", F: "F", G: "G", A: "A", H: "H", Bb: "B" };
  function renderBox(p) {
    const P = D.puzzles.box;
    p.setAttribute("aria-label", P.name);
    p.append(head(P.name, true));
    const body = el("div", "mys-body");
    p.append(body);
    if (solved("box")) { body.append(el("p", "mys-note", "箱は開いている。中は空っぽ"), explain("box")); return; }
    addDoc("box-note");
    const card = el("div", `mys-box${view.flip ? " flipped" : ""}`);
    card.append(el("p", "", view.flip ? P.back : "ふたに「作った人の名前を弾け」。鍵盤がついている"));
    if (view.flip && addNote("back:box", P.back)) save(); // 裏返して見つけた字
    body.append(card, btnEl(view.flip ? "表に戻す" : "裏返す", "mys-flip", () => { view.flip = !view.flip; render(); }));
    const seq = view.seq || (view.seq = []);
    body.append(el("p", "mys-seq", `弾いた音: ${seq.length ? seq.map((x) => JA[x]).join("・") : "（まだ）"}`));
    const kb = el("div", "mys-keys");
    const bl = el("div", "mys-black"), wh = el("div", "mys-white");
    const press = (v) => {
      seq.push(v);
      if (seq.length < 4) { render(); return; }
      const ans = P.answer;
      if (seq.every((x, i) => x === ans[i])) {
        markSolved("box");
        give(P.reward);
        save();
        view.seq = [];
        render();
        say(panel.querySelector(".mys-body"), P.solved, "ok");
        return;
      }
      const letters = seq.map((x) => LETTER[x] || "?").join("");
      const right = seq.findIndex((x, i) => x !== ans[i]);
      // 間違えたときの返事は残す（試した人への手応え）。使う場所は書かない（指示書 061）
      const kind = !has("m-paper") && !mem.used.includes("m-paper") ? "nopaper" : letters.includes("?") ? "notletter" : "letters";
      const hint = kind === "nopaper" ? "開かない。音を文字で書く国があるらしい"
        : kind === "notletter" ? `開かない。弾いた音の中に、ドイツの音の名前で1文字にならない音がある（${letters}）` : `開かない。弾いた音をドイツの文字にすると「${letters}」。1685年の、4文字の人の名前にしよう`;
      view.seq = [];
      render();
      say(panel.querySelector(".mys-body"), right > 0 ? `${hint}（最初の${right}音は合っていそう）` : hint);
      noteSay("box", kind, hint);
    };
    for (const [v, j] of KEYS_B) bl.append(btnEl(j, "mys-key black", () => press(v)));
    for (const [v, j] of KEYS_W) wh.append(btnEl(j, "mys-key", () => press(v)));
    kb.append(bl, wh);
    body.append(kb, btnEl("弾き直す", "mys-clear", () => { view.seq = []; render(); }));
    body.append(hintBlock("box"));
  }

  // 謎2: 職員室の引き出し（4けたの番号）
  function renderLock(p) {
    const P = D.puzzles.lock;
    p.setAttribute("aria-label", P.name);
    p.append(head(P.name, true));
    const body = el("div", "mys-body");
    p.append(body);
    if (solved("lock")) { body.append(el("p", "mys-note", "引き出しは開いている。中は空っぽ"), explain("lock")); return; }
    addDoc("drawer-note"); addDoc("diary2");
    body.append(docCard("drawer-note"));
    const v = view.v || (view.v = [1, 9, 0, 0]);
    const dials = el("div", "mys-dials");
    v.forEach((d, i) => {
      const c = el("div", "mys-dial");
      c.append(btnEl("▲", "mys-up", () => { v[i] = (v[i] + 1) % 10; render(); }), el("b", "mys-digit", String(d)), btnEl("▼", "mys-down", () => { v[i] = (v[i] + 9) % 10; render(); }));
      c.querySelector(".mys-up").setAttribute("aria-label", `${i + 1}けた目を上げる`);
      c.querySelector(".mys-down").setAttribute("aria-label", `${i + 1}けた目を下げる`);
      dials.append(c);
    });
    body.append(dials, btnEl("開ける", "mys-open", () => {
      const s = v.join("");
      if (s === P.answer) { markSolved("lock"); give(P.reward); save(); render(); say(panel.querySelector(".mys-body"), P.solved, "ok"); return; }
      const n = nodeById(P.person);
      let t = "開かない。ジャズの先生が生まれた年を確かめよう", kind = "other";
      if (s === P.trap) { t = P.trapSay; kind = "trap"; }
      else if (n && String(n.since) === s) { t = "開かない。それはその人が活動を始めた年。生まれた年は？"; kind = "since"; }
      else if (Math.abs(+s - +P.answer) <= 5) { t = "開かない。近いけれど、ちがう。黒板で先生を押すと、生まれた年が出る"; kind = "near"; }
      say(body, t);
      noteSay("lock", kind, t);
    }));
    body.append(hintBlock("lock"));
  }

  // 謎3: ホールの額の壁（動かす額と、入れたい場所を押す）
  function frameIds() {
    const P = D.puzzles.frames;
    if (!Array.isArray(mem.frames) || mem.frames.length !== 5) mem.frames = P.start.map((id) => (P.missing[id] ? null : id));
    // 持っている額は、空いているところに掛ける
    let hung = 0;
    for (const [pid, iid] of Object.entries(P.missing)) {
      if (has(iid) && !mem.frames.includes(pid)) {
        const k = mem.frames.indexOf(null);
        if (k >= 0) { mem.frames[k] = pid; mem.used.push(iid); hung++; }
      }
    }
    if (hung) save();
    return { list: mem.frames, hung };
  }
  function renderFrames(p) {
    const P = D.puzzles.frames;
    p.setAttribute("aria-label", P.name);
    p.append(head(P.name, true));
    const body = el("div", "mys-body");
    p.append(body);
    if (!solved("frames")) addDoc("frames-note");
    const { list, hung } = solved("frames") ? { list: mem.frames, hung: 0 } : frameIds();
    // 動かしたときだけでなく、持っていた額を掛けて順がそろったときや、そろったまま開き直したときも、ここで解ける
    const lit = framesLit(list);
    const now = !solved("frames") && lit === 4;
    if (now) { markSolved("frames"); give(P.reward); save(); }
    if (solved("frames")) {
      body.append(el("p", "mys-note", "額は正しい順に並んでいる"), explain("frames"));
      if (now) say(body, P.solved, "ok");
      return;
    }
    body.append(docCard("frames-note"));
    const row = el("div", "mys-frames");
    list.forEach((id, i) => {
      const f = el("button", `mys-frame${view.sel === i ? " sel" : ""}${id ? "" : " empty"}`);
      f.type = "button";
      f.dataset.i = String(i);
      if (id) {
        const n = nodeById(id);
        if (n && ctx.face) { const im = ctx.face(n, 44); if (im) f.append(im); }
        f.append(el("small", "", n ? n.ja || ctx.name(n) : "？")); // ほかの画面と同じ日本語の名前（指示書 047）
      } else f.append(el("small", "", "額がない"));
      f.addEventListener("click", (e) => {
        e.stopPropagation();
        if (view.sel == null) { view.sel = i; render(); return; }
        const j = view.sel;
        view.sel = null;
        if (j !== i) { list.splice(i, 0, list.splice(j, 1)[0]); save(); } // 選んだ額を抜いて、押した所へ入れる（間の額はずれる）
        render();
      });
      row.append(f);
      if (i < 4) {
        const on = list[i] && list[i + 1] && taught(list[i], list[i + 1]);
        row.append(el("span", `mys-light${on ? " on" : ""}`, on ? "●" : "・"));
      }
    });
    body.append(row);
    body.append(el("p", "mys-note", view.sel != null ? `${view.sel + 1}番の額を動かす。入れたい場所の額を押す` : "動かす額を押してから、入れたい場所の額を押す。1番から順に「教えた者、教わった者」と並べる。となりどうしに黒板の影響の線があると、間に明かりがつく"));
    body.append(el("p", "mys-lit", `明かり ${lit} / 4${lit < 4 ? "（4つともつくと開く）" : ""}`));
    if (hung) say(body, `持っていた額を${hung}つ掛けた`);
    else if (list.includes(null)) say(body, `額が${list.filter((x) => !x).length}つ足りない。掛かっていない所が空いている`); // どこにあるかは書かない（指示書 061）
    body.append(hintBlock("frames"));
  }
  // となりどうしに影響の線がある所（明かり）の数
  const framesLit = (list) => (Array.isArray(list) ? [0, 1, 2, 3].filter((i) => list[i] && list[i + 1] && taught(list[i], list[i + 1])).length : 0);
  function explain(k) {
    const x = D.explain[k];
    const box = el("div", "mys-explain");
    box.append(el("b", "", "種明かし"), el("p", "", x.text));
    const s = srcLink(x.src);
    if (s) box.append(s);
    return box;
  }

  // 調べる（大きく出し、裏返す）
  function renderExamine(p) {
    const it = item(view.id);
    p.setAttribute("aria-label", `${it.name}を調べる`);
    p.append(head(it.name));
    const body = el("div", "mys-body");
    p.append(body);
    const big = el("div", `mys-big${view.flip ? " flipped" : ""}`);
    if (view.flip) big.append(el("p", "", it.back || (it.doc ? D.docs[it.doc].text : "裏には何も書いていない")));
    else big.append(art(it.art, 12));
    if (view.flip && it.back && addNote(`back:${it.id}`, it.back)) save(); // 裏返して見つけた字
    body.append(big, el("p", "mys-note", it.hint), btnEl(view.flip ? "表に戻す" : "裏返す", "mys-flip", () => { view.flip = !view.flip; render(); }));
    if (it.doc) body.append(docCard(it.doc));
  }
  function renderDoc(p) {
    p.append(head("文書"));
    const body = el("div", "mys-body");
    body.append(docCard(view.id));
    p.append(body);
  }

  // ---------------------------------------------------------------- 校長室
  function renderOffice(p) {
    p.setAttribute("aria-label", "校長室");
    p.append(head("校長室"));
    const body = el("div", "mys-body office");
    p.append(body);
    const cv = el("canvas", "mys-room");
    cv.width = 480; cv.height = 200;
    cv.setAttribute("aria-hidden", "true");
    const stage = el("div", "mys-stage");
    const pr = D.principal || {};
    const pn = pr.id && nodeById(pr.id);
    body.append(stage);
    if (view.first) body.append(el("p", "mys-say ok", "扉が開いた。校長室に入った"));
    if (pn) { // 黒板の人が校長（id の形）
      drawOffice(cv);
      stage.append(cv);
      const seat = el("div", "mys-principal");
      if (ctx.face) { const im = ctx.face(pn, 56); if (im) seat.append(im); }
      seat.append(el("b", "mys-pname", `${ctx.name(pn)}校長`));
      if (ctx.board) seat.append(btnEl("この人の黒板へ", "mys-board", () => { close(); ctx.board(pn.id); }));
      stage.append(seat);
    } else if (pr.name && window.Principal) { // このサイトを作った人が校長（指示書 063）。お礼と問いかけは種明かしより先に出す
      const talk = el("div", "prn-box");
      body.append(talk);
      window.Principal.mount(stage, talk, ctx, pr.look);
    } else {
      drawOffice(cv);
      stage.append(cv);
      if (pr.away) stage.append(el("p", "mys-away", pr.away));
    }
    // 続きの章の入口（第2章は棚のラジオ。指示書 065）。続きが出ていないときは何も足さない
    const more = extCall("office");
    if (more) body.append(more);
    const rv = el("section", "mys-reveal");
    rv.append(el("h3", "", D.reveal.title), el("p", "", D.reveal.text));
    for (const k of [].concat(D.reveal.src)) { const s = srcLink(k); if (s) rv.append(s); }
    body.append(rv);
    const ex = el("section", "mys-explains");
    ex.append(el("h3", "", "4つの謎の種明かし"));
    for (const k of ["box", "lock", "frames", "name"]) { const b = explain(k); b.querySelector("b").textContent = D.puzzles[k].name; ex.append(b); }
    body.append(ex);
    const gl = el("section", "mys-golden");
    gl.append(el("h3", "", "壁の額: ゴールデンレコードの音楽（27曲）"));
    const s = srcLink("nasa");
    if (s) gl.append(s);
    const ol = el("ol", "mys-tracks");
    for (const t of D.golden) {
      const li = el("li", "mys-track");
      li.append(el("b", "", t.work), el("small", "", `${t.by}（${t.origin}）`));
      const acts = el("div", "mys-track-acts");
      for (const id of t.ids || []) {
        const n = nodeById(id);
        if (n && ctx.board) acts.append(btnEl(`${ctx.name(n)}の黒板へ`, "mys-board", () => { close(); ctx.board(id); }));
      }
      const a = el("a", "mys-listen", "▶ 聴く");
      a.href = `https://music.youtube.com/search?q=${encodeURIComponent(`${t.work} ${t.by.replace(/^(performed|recorded|written and performed|sung|collected) by /, "")}`)}`;
      a.target = "_blank"; a.rel = "noopener";
      acts.append(a);
      li.append(acts);
      ol.append(li);
    }
    gl.append(ol);
    body.append(gl);
    if (mem.doneAt) {
      const [y, m, d] = mem.doneAt.split("-").map(Number);
      body.append(el("p", "mys-date", `謎を解いた日: ${y}年${m}月${d}日`));
    }
  }
  function drawOffice(cv) {
    const g = cv.getContext("2d");
    if (!g) return;
    const R = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
    R(0, 0, 480, 130, "#4a3a5a"); R(0, 126, 480, 4, "#2a1f34");
    for (let x = 0; x < 480; x += 40) R(x, 0, 2, 126, "#54446a");
    R(0, 130, 480, 70, "#7a4a2a"); for (let y = 140; y < 200; y += 12) R(0, y, 480, 2, "#6a3e22");
    // 額（ゴールデンレコード）
    R(196, 14, 88, 70, "#c9a24a"); R(202, 20, 76, 58, "#1a1a1a");
    g.fillStyle = "#e2b84a"; g.beginPath(); g.arc(240, 49, 24, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#1a1a1a"; g.beginPath(); g.arc(240, 49, 4, 0, Math.PI * 2); g.fill();
    // 左右の額
    for (const x of [40, 384]) { R(x, 22, 56, 44, "#8a5a2a"); R(x + 4, 26, 48, 36, "#d8cfb4"); }
    // 棚
    R(20, 74, 110, 52, "#5a3418"); for (const y of [88, 104, 120]) R(20, y, 110, 3, "#3a2010");
    for (let k = 0; k < 9; k++) R(26 + k * 11, 78, 8, 10, ["#c0392b", "#2d6a9a", "#e2b84a", "#3a9a4a"][k % 4]);
    for (let k = 0; k < 7; k++) R(28 + k * 14, 93, 10, 11, ["#1a1a1a", "#7a1a1a", "#1a1a3a"][k % 3]);
    // 大きな机といす
    R(300, 96, 150, 18, "#6a3a1a"); R(300, 92, 150, 6, "#8a5028"); R(306, 114, 12, 46, "#4a2410"); R(432, 114, 12, 46, "#4a2410");
    R(352, 60, 46, 36, "#3a1a10"); R(356, 64, 38, 30, "#7a1f2a"); R(356, 96, 38, 8, "#3a1a10");
    R(318, 84, 30, 8, "#f4f1e6"); // 机の上の紙
  }

  // ---------------------------------------------------------------- 絵（ドット絵。12×12）
  const ART = {
    paperA: ["............", ".wwwwww.....", ".wkkkww.....", ".wwwwwww....", ".wkkkkww....", ".wwwwww.....", ".wkkkwww....", ".wwwwwww....", ".wkkwww.....", ".wwwwwww....", "............", "............"],
    paperB: ["............", ".....wwwwww.", ".....wwkkkw.", "....wwwwwww.", "....wwkkkkw.", ".....wwwwww.", "....wwwkkkw.", "....wwwwwww.", ".....wwwkkw.", "....wwwwwww.", "............", "............"],
    paperAB: ["............", ".wwwwwwwwww.", ".wkkkwwkkkw.", ".wwwwwwwwww.", ".wkkkkwkkkw.", ".wwwwwwwwww.", ".wkkkwwwkkw.", ".wwwwwwwwww.", ".wkkwwwwkkw.", ".wwwwwwwwww.", "............", "............"],
    frame: ["............", ".yyyyyyyyyy.", ".yssssssssy.", ".yswwwwwwsy.", ".yswbbbbwsy.", ".yswbwwbwsy.", ".yswbbbbwsy.", ".yswwbbwwsy.", ".yswwwwwwsy.", ".yssssssssy.", ".yyyyyyyyyy.", "............"],
    recBach: ["....kkkk....", "..kkkkkkkk..", ".kkkkkkkkkk.", ".kkkbbbbkkk.", "kkkbbbbbbkkk", "kkkbbwwbbkkk", "kkkbbwwbbkkk", "kkkbbbbbbkkk", ".kkkbbbbkkk.", ".kkkkkkkkkk.", "..kkkkkkkk..", "....kkkk...."],
    recArm: ["....kkkk....", "..kkkkkkkk..", ".kkkkkkkkkk.", ".kkkyyyykkk.", "kkkyyyyyykkk", "kkkyywwyykkk", "kkkyywwyykkk", "kkkyyyyyykkk", ".kkkyyyykkk.", ".kkkkkkkkkk.", "..kkkkkkkk..", "....kkkk...."],
    recBwj: ["....kkkk....", "..kkkkkkkk..", ".kkkkkkkkkk.", ".kkkggggkkk.", "kkkggggggkkk", "kkkggwwggkkk", "kkkggwwggkkk", "kkkggggggkkk", ".kkkggggkkk.", ".kkkkkkkkkk.", "..kkkkkkkk..", "....kkkk...."],
    diary: ["............", ".rrrrrrrrr..", ".rwwwwwwwr..", ".rwkkkkkwr..", ".rwwwwwwwr..", ".rwkkkkwwr..", ".rwwwwwwwr..", ".rwkkkkkwr..", ".rwwwwwwwr..", ".rrrrrrrrr..", "............", "............"],
  };
  // 第2章（指示書 065）: カセットテープと、赤・青・黄の線
  Object.assign(ART, {
    tape: ["............", "............", ".tttttttttt.", ".twwwwwwwwt.", ".twkkwwkkwt.", ".twkkwwkkwt.", ".twwwwwwwwt.", ".tttttttttt.", ".teetttteet.", ".tttttttttt.", "............", "............"],
    wireR: ["............", "..........kk", ".........RRk", "........RR..", "......RRR...", "....RRR.....", "...RR.......", "..RR........", ".RR.........", "kkR.........", "kk..........", "............"],
    wireB: ["............", "..........kk", ".........BBk", "........BB..", "......BBB...", "....BBB.....", "...BB.......", "..BB........", ".BB.........", "kkB.........", "kk..........", "............"],
    wireY: ["............", "..........kk", ".........YYk", "........YY..", "......YYY...", "....YYY.....", "...YY.......", "..YY........", ".YY.........", "kkY.........", "kk..........", "............"],
  });
  const PAL = { y: "#c9a24a", s: "#8a5a2a", w: "#f4f1e6", b: "#3a6a9a", k: "#1d1d1d", g: "#3f9a5a", r: "#8a2a2a", t: "#3a3a3a", e: "#b8b8b8", R: "#d8402e", B: "#3a7ad8", Y: "#e8c43a" };
  const artCache = new Map();
  function artURL(key, px) {
    const k = `${key}:${px}`;
    if (artCache.has(k)) return artCache.get(k);
    const rows = ART[key] || ART.paperAB;
    const c = doc.createElement("canvas");
    c.width = 12 * px; c.height = 12 * px;
    const g = c.getContext("2d");
    if (!g) return "";
    rows.forEach((row, y) => [...row].forEach((ch, x) => { if (PAL[ch]) { g.fillStyle = PAL[ch]; g.fillRect(x * px, y * px, px, px); } }));
    const u = c.toDataURL();
    artCache.set(k, u);
    return u;
  }
  function art(key, px, cls = "item-art") {
    const im = el("img", cls);
    im.alt = "";
    im.src = artURL(key, px);
    im.width = 12 * px; im.height = 12 * px;
    return im;
  }

  // ---------------------------------------------------------------- 次に調べる場所（指示書 061）
  // ノートで「次に調べる場所を見る」を押した人にだけ、1か所ずつ出す。書くのは場所と、そこにある物まで。
  // 今の進み具合で意味のある場所だけ（もう用の済んだ場所は出さない）
  function nextPlaces() {
    const out = [];
    const recs = ["box", "lock", "frames"].map((k) => D.puzzles[k].reward);
    if (recs.some((r) => has(r) && !mem.placed.includes(r))) out.push("職員棟の奥の校長室の扉");
    if (!solved("box")) {
      if (has("m-paper") || mem.used.includes("m-paper")) out.push("音楽室の小さな箱");
      else if (has("m-paper-a") && has("m-paper-b")) out.push("持ち物の中の、破れた紙");
      else { out.push("クラシックの教室"); if (!mem.docs.includes("box-note")) out.push("音楽室の小さな箱"); }
    }
    if (!solved("lock")) {
      if (!mem.docs.includes("clipping")) out.push("ジャズの教室");
      out.push(mem.docs.includes("drawer-note") ? "ジャズの教室の黒板" : "職員室の引き出し");
      if (mem.docs.includes("drawer-note") && mem.docs.includes("clipping")) out.push("職員室の引き出し");
    }
    if (!solved("frames")) {
      const miss = Object.values(D.puzzles.frames.missing).filter((x) => !mem.have.includes(x));
      for (const x of miss) out.push(x === "m-frame-rj" ? "ブルースの教室" : "ロックの教室");
      if (!miss.length || !mem.docs.includes("frames-note")) out.push("ホールの額の壁");
    }
    if (mem.placed.length >= 3 && !opened()) out.push("校長室の扉の小窓の中");
    return [...new Set(out)];
  }
  // 進み具合: 見つけた仕掛けの分だけ（まだ見つけていない謎を、名前で並べない）
  const FOUND_BY = { box: "box-note", lock: "drawer-note", frames: "frames-note", name: "window-note" };
  function foundPuzzles() { return Object.keys(FOUND_BY).filter((k) => mem.docs.includes(FOUND_BY[k]) || solved(k)); }

  // ---------------------------------------------------------------- ノートの画面
  function openNote() {
    if (!anyStarted()) return;
    const back = view && view.kind !== "note" && panel && !panel.hidden ? view : null;
    show({ kind: "note", back, next: 0 });
  }
  function noteText(n) {
    const [kind, a, b] = n.k.split(":");
    if (kind === "doc") { const d = D.docs[a]; return d ? { where: d.where || d.title, text: d.text, title: d.title } : null; }
    if (kind === "item") { const it = item(a); return it ? { where: it.where, text: `${it.name}があった` } : null; }
    if (kind === "back") {
      if (a === "box") return { where: `${D.puzzles.box.name}の底`, text: n.t || D.puzzles.box.back };
      const it = item(a); return it ? { where: `${it.name}の裏`, text: n.t || it.back } : null;
    }
    if (kind === "say") { const P = D.puzzles[a]; return P ? { where: `${P.name}（試したときの返事）`, text: n.t || "", say: true } : null; }
    if (kind === "solved") { const P = D.puzzles[a], x = D.explain[a]; return P ? { where: P.name, text: x ? x.text : "", solved: a, src: x && x.src } : null; }
    return null;
  }
  function renderNote(p) {
    p.setAttribute("aria-label", "ノート");
    p.append(head("📓 ノート"));
    const body = el("div", "mys-body mys-notebook");
    p.append(body);
    // 続きの章を始めていれば、1冊のまま「第1章」「第2章」の見出しで分ける（指示書 065）
    const two = !!extCall("started");
    if (started()) {
      if (two) body.append(el("h3", "mys-chapter", `第1章「${D.title}」`));
      noteChapter1(body, two);
    }
    extCall("noteSection", body, view);
  }
  function noteChapter1(body, two) {
    if (mem.noteSeen !== mem.notes.length) { mem.noteSeen = mem.notes.length; save(); }
    // 今どこまで進んだか（見つけた仕掛けだけ）
    const prog = el("section", "mys-note-prog");
    const found = foundPuzzles();
    const ul = el("ul", "mys-progress");
    ul.append(el("li", mem.placed.length >= 3 ? "done" : "", `校長室の扉: はめたレコード ${mem.placed.length} / 3`));
    for (const k of found) ul.append(el("li", solved(k) ? "done" : "", `${solved(k) ? "✓" : "○"} ${D.puzzles[k].name}${solved(k) ? "（解けた）" : ""}`));
    prog.append(ul);
    if (opened()) prog.append(btnEl("校長室に入る", "mys-go", () => openOffice()));
    body.append(prog);
    // 見つけた順の手掛かり
    const ol = el("ol", "mys-notes");
    for (const n of mem.notes) {
      const x = noteText(n);
      if (!x) continue;
      const pid = notePuzzle(n.k);
      const li = el("li", `mys-entry${x.solved ? " solved" : ""}${pid && solved(pid) && !x.solved ? " done" : ""}${x.say ? " say" : ""}`);
      li.dataset.note = n.k;
      li.append(el("b", "mys-where", x.where));
      if (x.solved) li.append(el("span", "mys-solved-tag", "解けた"));
      else if (pid && solved(pid)) li.append(el("span", "mys-done-tag", "解けた"));
      li.append(el("p", "", x.solved ? `分かったこと: ${x.text}` : x.say ? x.text : `「${x.text}」`));
      if (x.solved && x.src) { const s = srcLink(x.src); if (s) li.append(s); }
      ol.append(li);
    }
    body.append(ol);
    // 次に調べる場所（押した人にだけ、1か所ずつ）
    const nx = nextPlaces();
    const nb = el("div", "mys-next-box");
    if (view.next > 0 && nx.length) nb.append(el("p", "mys-next", `次に調べる場所: ${nx[(view.next - 1) % nx.length]}`));
    if (nx.length) nb.append(btnEl(view.next > 0 ? (nx.length > 1 ? "ほかの場所を見る" : "次に調べる場所を見る") : "次に調べる場所を見る", "mys-next-btn", () => { view.next += 1; render(); }));
    body.append(nb);
    // 最初から（041 の持ち物とは別に消す）。続きの章を始めていれば、章ごとに選べる（指示書 065）
    const foot = el("div", "mys-reset");
    if (!view.confirm) foot.append(btnEl(two ? "第1章を最初から" : "謎解きを最初から", "mys-reset-btn", () => { view.confirm = true; render(); }));
    else {
      foot.append(el("span", "items-note", two ? "第1章の記録を消します（第2章とトリビアの持ち物は残ります）。いいですか？" : "謎解きの記録を全部消します（トリビアの持ち物は残ります）。いいですか？"));
      foot.append(btnEl("消す", "mys-reset-yes", () => { reset(); view = null; panel.hidden = true; changed(); }), btnEl("やめる", "mys-reset-no", () => { view.confirm = false; render(); }));
    }
    body.append(foot);
  }

  // ---------------------------------------------------------------- 持ち物の中の「謎解き」（アイテムだけ。文書と記録はノートへ。指示書 061）
  let combineFrom = null, tabSay = "";
  function renderTab(body, rerender) {
    if (!D) { body.append(el("p", "items-note", "読み込み中…")); return; }
    if (anyStarted()) body.append(btnEl("📓 ノートを開く（見つけた手掛かり）", "mys-open-note", () => openNote()));
    // アイテム（調べる・組み合わせる）
    const own = D.items.filter((x) => has(x.id));
    const own2 = extCall("items") || []; // 第2章のアイテム（指示書 065）
    const sec = el("section", "mys-items");
    sec.append(el("h3", "", "謎解きのアイテム"));
    if (!own.length && !own2.length) sec.append(el("p", "items-note", "まだない"));
    if (tabSay) sec.append(el("p", "mys-say", tabSay));
    const grid = el("div", "items-grid");
    for (const it of own) {
      const card = el("div", `items-card mys-card${combineFrom === it.id ? " sel" : ""}`);
      card.dataset.mitem = it.id;
      card.append(art(it.art, 4), el("b", "", it.name), el("small", "", it.hint));
      const acts = el("div", "mys-card-acts");
      acts.append(btnEl("調べる", "mys-examine", () => show({ kind: "examine", id: it.id })));
      acts.append(btnEl(combineFrom === it.id ? "やめる" : combineFrom ? "これと組み合わせる" : "組み合わせる", "mys-combine", () => {
        if (!combineFrom || combineFrom === it.id) { combineFrom = combineFrom === it.id ? null : it.id; tabSay = combineFrom ? "組み合わせるもう1つを選ぶ" : ""; rerender(); return; }
        tabSay = combine(combineFrom, it.id);
        combineFrom = null;
        rerender();
      }));
      card.append(acts);
      grid.append(card);
    }
    for (const it of own2) { // 第2章のアイテムは「調べる」だけ
      const card = el("div", "items-card mys-card");
      card.dataset.mitem = it.id;
      card.append(art(it.art, 4), el("b", "", it.name), el("small", "", it.hint));
      const acts = el("div", "mys-card-acts");
      acts.append(btnEl("調べる", "mys-examine", () => show({ kind: "examine2", id: it.id })));
      card.append(acts);
      grid.append(card);
    }
    sec.append(grid);
    body.append(sec);
  }
  function combine(a, b) {
    const c = (D.combine || []).find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
    if (!c) {
      const A = item(a), B = item(b);
      return `${A.name}と${B.name}は、組み合わせられない`; // 使う場所は教えない（指示書 061）
    }
    mem.used.push(a, b);
    give(c.make);
    const mk = item(c.make);
    if (mk && mk.doc) addDoc(mk.doc);
    save();
    return c.say;
  }

  // ---------------------------------------------------------------- 学校の中の場所（docs/school.js から呼ぶ）
  // 返すもの: 吹き出しの言葉 { text, buttons, img } か、null（ここには何もない）
  const mbtn = (label, fn) => ({ label, act: fn });
  function spot(where) {
    if (!D) return null;
    switch (where) {
      case "corridor:diary": {
        if (mem.started) return null;
        start();
        return { text: `「校長の日誌 1」を拾った。${D.docs.diary1.text}\nここから謎解きが始まる。見つけた手掛かりは、ノートに書かれていく`, buttons: [mbtn("扉を調べる", () => show({ kind: "door" })), mbtn("この学校について", () => { location.hash = "#/about"; })], img: artURL("diary", 5) };
      }
      case "corridor:door": {
        const first = start();
        if (opened()) return { text: "校長室の扉は開いている", buttons: [mbtn("校長室に入る", () => openOffice())] };
        const k = mem.placed.length + ["box", "lock", "frames"].filter((x) => has(D.puzzles[x].reward)).length;
        const t = first ? `校長室の扉は開かない。レコードの形のくぼみが3つある。足もとの「校長の日誌 1」を拾った。ここから謎解きが始まる（手掛かりはノートに書かれる）` : mem.placed.length >= 3 ? "校長室の扉。小窓が開いている。あとは、小窓の中のレコードがだれのものかを当てれば開く"
          : k >= 3 ? "校長室の扉。レコードが3枚そろった。くぼみにはめてみよう" : `校長室の扉。くぼみに合うレコード ${k} / 3`;
        const bs = [mbtn(mem.placed.length >= 3 ? "名前を答える" : k >= 3 ? "レコードをはめる" : "扉を調べる", () => show({ kind: "door" }))];
        if (first) bs.push(mbtn("この学校について", () => { location.hash = "#/about"; })); // 謎解きがあることと始め方（指示書 061）
        return { text: t, buttons: bs };
      }
      case "corridor:frames":
        if (!started()) return null;
        return { text: solved("frames") ? "額の壁。5つの額が正しい順に並んでいる" : "額の壁。「教えた者から、教わった者へ」と書いてある", buttons: [mbtn("額を並べ替える", () => show({ kind: "frames" }))] };
      case "staff:drawer":
        if (!started()) return null;
        return { text: solved("lock") ? "引き出しは開いている" : "鍵のかかった引き出し。4けたの番号。「ジャズの先生が生まれた年」と書いた札がある", buttons: [mbtn("番号を回す", () => show({ kind: "lock" }))] };
      case "music:box":
        if (!started()) return null;
        return { text: solved("box") ? "小さな箱は開いている" : "鍵のかかった小さな箱。ふたに鍵盤がついている", buttons: [mbtn("箱を調べる", () => show({ kind: "box" }))] };
      case "classroom:classical:0": return pickup("m-paper-a", "譜面台のあいだに");
      case "classroom:classical:1": return pickup("m-paper-b", "チェロのケースの中に");
      case "classroom:jazz:0": {
        if (!started() || mem.docs.includes("clipping")) return null;
        addDoc("clipping"); save();
        return { text: `ピアノの上に新聞の切り抜き。「${D.docs.clipping.text}」` };
      }
      case "classroom:blues:1": return pickup("m-frame-rj", "ギターのうしろに");
      case "classroom:rock:0": return pickup("m-frame-ae", "アンプのうしろに");
      default: return extCall("spot", where);
    }
  }
  function pickup(id, where) {
    if (!started() || mem.have.includes(id)) return null;
    give(id);
    const it = item(id);
    if (it.doc) addDoc(it.doc);
    else addNote(`item:${id}`);
    save();
    return { text: `${where}${it.name}があった。${it.hint}`, img: artURL(it.art, 5) };
  }
  // 押せるものにするか（始まる前は、扉と日誌のほかは出さない）
  function spotLive(where) {
    if (!D) return false;
    if (where === "corridor:diary") return !mem.started;
    if (where === "corridor:door") return true;
    if (where === "corridor:frames" || where === "staff:drawer" || where === "music:box") return started();
    return !!extCall("spotLive", where);
  }
  // まだ見つかっていないものが、その場所にあるか（札を「調べる」にする）
  const PICK = { "classroom:classical:0": "m-paper-a", "classroom:classical:1": "m-paper-b", "classroom:blues:1": "m-frame-rj", "classroom:rock:0": "m-frame-ae" };
  function pending(where) {
    if (extCall("pending", where)) return true;
    if (!started()) return false;
    if (where === "classroom:jazz:0") return !mem.docs.includes("clipping");
    return !!PICK[where] && !mem.have.includes(PICK[where]);
  }
  // 謎解きの文書や部品が見つかる場所（指示書 049。目印と札を付けない場所。見つけたあとも）
  const finds = () => ["corridor:diary", "classroom:jazz:0", ...Object.keys(PICK), ...(extCall("finds") || [])];
  function openOffice(first) { if (!opened()) { show({ kind: "door" }); return; } show({ kind: "office", first: !!first }); }

  let listeners = [];
  function changed() { for (const f of listeners) try { f(); } catch (_) { /* ignore */ } placeNoteBtn(); }

  // ---------------------------------------------------------------- 「📓 ノート」のボタン（指示書 061）
  // 謎解きを始めたら、学校の中の画面に出す（「🎒 持ち物」が出ている画面）。新しく書き足されたら小さな印。
  // スマホでも「持ち物」や案内図に重ならない所に置く: 持ち物の左 → 持ち物の上 → 案内図の上の右
  let noteBtn = null;
  function placeNoteBtn() {
    const ib = doc.getElementById("items-open") || doc.querySelector(".items-open");
    const r = ib && !ib.hidden ? ib.getBoundingClientRect() : null;
    const show = !!(D && anyStarted() && r && r.width);
    if (!noteBtn) {
      if (!show) return;
      noteBtn = el("button", "mys-note-open");
      noteBtn.type = "button";
      noteBtn.append(el("span", "", "📓 ノート"), el("i", "mys-note-new"));
      noteBtn.addEventListener("pointerdown", (e) => e.stopPropagation());
      noteBtn.addEventListener("click", (e) => { e.stopPropagation(); openNote(); });
      doc.body.append(noteBtn);
    }
    noteBtn.hidden = !show || isOpen();
    if (noteBtn.hidden) return;
    const fresh = (started() && mem.notes.length > (mem.noteSeen || 0)) || !!extCall("fresh");
    noteBtn.classList.toggle("has-new", fresh);
    noteBtn.setAttribute("aria-label", fresh ? "ノート（新しい手掛かりあり）" : "ノート");
    const w = noteBtn.offsetWidth || 96, hgt = noteBtn.offsetHeight || 40;
    const map = doc.getElementById("mini-map"); // 右下の小さな地図（指示書 069）に重ねない
    const blocks = [map && !map.hidden ? map : null].filter(Boolean).map((e) => e.getBoundingClientRect()).filter((q) => q.width);
    const hits = (x, y) => blocks.some((q) => x < q.right + 4 && x + w > q.left - 4 && y < q.bottom + 4 && y + hgt > q.top - 4);
    let x = r.left - w - 8, y = r.top + (r.height - hgt) / 2;
    if (x < 8 || hits(x, y)) { x = r.right - w; y = r.top - hgt - 8; }
    if (map && !map.hidden) { const m = map.getBoundingClientRect(); if (m.width && y + hgt > m.top - 8) x = Math.min(x, m.left - w - 20); } // 弾む動き（072）でも地図に重ならない間
    if (hits(x, y) && map) { const m = map.getBoundingClientRect(); x = m.right - w; y = m.top - hgt - 8; }
    noteBtn.style.left = `${Math.round(Math.max(8, x))}px`;
    noteBtn.style.top = `${Math.round(Math.max(8, y))}px`;
  }
  setInterval(placeNoteBtn, 400);

  // ---------------------------------------------------------------- デバッグ（指示書 061・070）。app.js の「この学校について」から呼ぶ
  // 第1章を最後まで解いた人と同じ記録にする（070）。アイテムは全部持ち、使ったものは使ったことにし、文書と手掛かりは全部ノートに入れ、
  // 謎は4つとも解け、校長室の扉は開いている。答えは data/mystery.json から作る（ここには書かない）。お祝いは出さない（呼んだ側が1回だけ出す）
  function solvedMem() {
    const b = blank(), P = D.puzzles;
    b.started = true;
    b.have = D.items.map((x) => x.id);
    const recs = ["box", "lock", "frames"].map((k) => P[k].reward);
    const used = [];
    for (const c of D.combine || []) used.push(c.a, c.b); // 組み合わせた紙
    used.push(...Object.values(P.frames.missing)); // 掛けた額
    used.push(...recs); // 扉にはめたレコード
    b.used = [...new Set(used)];
    b.placed = recs.slice();
    b.frames = P.frames.order.slice();
    const note = (k, t) => { if (!b.notes.some((x) => x.k === k)) b.notes.push(t ? { k, t } : { k }); };
    for (const id of Object.keys(D.docs)) { b.docs.push(id); note(`doc:${id}`); }
    for (const id of FIND_ITEMS) if (!item(id).doc) note(`item:${id}`);
    if (P.box.back) note("back:box", P.box.back);
    for (const it of D.items) if (it.back) note(`back:${it.id}`, it.back);
    for (const k of ["box", "lock", "frames", "name"]) { b.solved[k] = true; note(`solved:${k}`); }
    b.answerName = P.name.answer;
    b.doneAt = new Date().toISOString().slice(0, 10);
    b.noteSeen = b.notes.length; // 解き終えた人は、ノートを開いている
    return b;
  }
  function debugFill() {
    if (!D) return false;
    mem = solvedMem();
    save();
    extCall("debugFill"); // 第2章も（指示書 065・070）
    return true;
  }
  // 確認用（tests/ だけが使う）: 070 より前のデバッグ（061）と同じ、アイテムと文書だけを全部持ち、謎は解けていない状態。第2章も
  function itemsOnly() {
    if (!D) return false;
    const b = blank();
    b.started = true;
    b.have = D.items.map((x) => x.id);
    for (const id of Object.keys(D.docs)) { b.docs.push(id); b.notes.push({ k: `doc:${id}` }); }
    for (const id of FIND_ITEMS) if (!item(id).doc) b.notes.push({ k: `item:${id}` });
    mem = b;
    save();
    extCall("itemsOnly");
    return true;
  }
  // 「謎だけ最初から」（070）: 第1章も第2章も、始める前に戻す（第2章は extCall で）
  function debugClear() {
    mem = blank();
    save();
    extCall("debugClear");
    return true;
  }

  // 第2章（docs/mystery2.js）と共通に使う部品（指示書 065: 調べる、名前を入れる、ノート、返事は写しを作らない）
  const kit = {
    el, btnEl, head, say: sayBox, docCard, srcLink, hintsOf, art, artURL, cheer, firstLine, findNodes, nameKey, taught, nodeById, nm,
    ctx: () => ctx, show, close, render, isOpen, view: () => view, panel: () => panel, changed, openNote, openOffice, opened, started,
    names(listId) { // 名前を入れる欄の候補（第1章の最後の仕掛けと同じ。検索と同じ候補）
      const dl = el("datalist");
      dl.id = listId;
      for (const n of (ctx.nodes() || []).slice(0, 6000)) { const o = el("option"); o.value = ctx.name(n); dl.append(o); }
      return dl;
    },
    ART, // 絵を足すとき用（第2章のカセット・線）
  };

  window.Mystery = {
    ready, whenReady, started, solved, opened, has, spot, spotLive, pending, finds, open: (kind, o) => show({ kind, ...(o || {}) }), close, isOpen, openOffice, openNote, debugFill, debugClear, _itemsOnly: itemsOnly,
    _next: () => (D ? nextPlaces() : []), _reload: () => { load(); if (D) migrateNotes(); changed(); },
    renderTab, reset, data: () => D, onChange(f) { listeners.push(f); },
    init(c) { ctx = { ...ctx, ...c }; infl = null; },
    peek: () => mem, _mem: () => JSON.parse(JSON.stringify(mem)), _view: () => view && { ...view }, _taught: taught,
    extend(x) { exts.push(x); if (x.init) x.init(kit); changed(); },
  };
})();
