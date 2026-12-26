// 謎解き 第1章「開かずの校長室」（指示書 042）。041 の「拾う・使う」の上に、鍵・文書・調べる・組み合わせる・最後の部屋を載せる。
// データは docs/data/mystery.json（答えと条件。scripts/mystery.py --check で graph.json と照らす）。
// 謎解きの記録は localStorage の "mystery.v1" に残す（041 の持ち物とは別に消せる）。読めない・書けない端末でも、その場では遊べる。
// 自動では始まらない。廊下の端の校長室の扉か、落ちている日誌を押したときに始まる。
(function () {
  "use strict";
  const KEY = "mystery.v1";
  const doc = document;
  let D = null;
  const waiters = [];
  const blank = () => ({ started: false, have: [], used: [], docs: [], solved: {}, placed: [], frames: null, hints: {}, doneAt: null, lastSay: "" });
  let mem = blank();
  let ctx = { board: null, nodes: () => [], edges: () => [], face: null, name: (n) => n.name };

  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || "null");
      if (v && typeof v === "object") {
        const b = blank();
        for (const k of Object.keys(b)) if (v[k] !== undefined && typeof v[k] === typeof b[k]) b[k] = v[k];
        if (Array.isArray(v.frames)) b.frames = v.frames;
        if (typeof v.doneAt === "string") b.doneAt = v.doneAt;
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
      while (waiters.length) waiters.shift()();
      changed();
    }).catch(() => { D = null; });
  } catch (_) { D = null; }
  const ready = () => !!D;
  const whenReady = (fn) => { if (D) fn(); else waiters.push(fn); };

  // ---------------------------------------------------------------- 状態
  const started = () => !!(D && mem.started);
  const item = (id) => D && D.items.find((x) => x.id === id);
  const has = (id) => mem.have.includes(id) && !mem.used.includes(id);
  const solved = (k) => !!mem.solved[k];
  const opened = () => solved("name");
  // 手に入れたときのお祝い（指示書 049）。謎が1つ解けたときは少し豪華に
  const cheer = (o) => { if (window.Touch && window.Touch.celebrate) window.Touch.celebrate(o); };
  function give(id) { if (!item(id) || mem.have.includes(id)) return false; mem.have.push(id); const it = item(id); cheer({ name: it.name, img: artURL(it.art, 8) }); return true; }
  function addDoc(id) { if (!D || !D.docs[id] || mem.docs.includes(id)) return false; mem.docs.push(id); cheer({ name: `「${D.docs[id].title}」`, img: artURL("diary", 8) }); return true; }
  function solvedCheer() { cheer({ text: "謎が1つ解けた！", big: true, img: artURL("diary", 8) }); }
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
  function close() { if (panel) panel.hidden = true; view = null; changed(); }
  const isOpen = () => !!(panel && !panel.hidden);
  function srcLink(key) {
    const s = D.sources[key];
    if (!s) return null;
    if (!s.url) return el("small", "mys-src", `出典: ${s.name}`);
    const a = el("a", "mys-src", `出典: ${s.name} ↗`);
    a.href = s.url; a.target = "_blank"; a.rel = "noopener";
    return a;
  }
  function docCard(id) {
    const d = D.docs[id];
    const box = el("div", `mys-doc ${d.kind === "事実" ? "fact" : "story"}`);
    box.dataset.doc = id;
    box.append(el("b", "", d.title), el("p", "", d.text));
    box.append(el("small", "mys-kind", d.kind === "事実" ? "事実（出典で確かめたこと）" : "この学校のお話"));
    if (d.src) { const s = srcLink(d.src); if (s) box.append(s); }
    return box;
  }
  function say(box, text, cls = "") {
    mem.lastSay = text;
    const p = box.querySelector(".mys-say") || el("p", "mys-say");
    p.className = `mys-say ${cls}`;
    p.textContent = text;
    p.setAttribute("role", "status");
    if (!p.parentNode) box.append(p);
  }
  // ヒント（3段。押した人にだけ出す）
  function hintBlock(pid) {
    const P = D.puzzles[pid];
    const wrap = el("div", "mys-hints");
    const lv = mem.hints[pid] || 0;
    for (let i = 0; i < lv; i++) wrap.append(el("p", "mys-hint", `ヒント${i + 1}: ${P.hints[i]}`));
    if (lv < 3) wrap.append(btnEl(lv ? `ヒント${lv + 1}を見る${lv === 2 ? "（ほぼ答え）" : ""}` : "ヒントを見る", "mys-hint-btn", () => { mem.hints[pid] = lv + 1; save(); render(); }));
    return wrap;
  }
  function head(title) {
    const h = el("div", "mys-head");
    const x = btnEl("×", "mys-close pop-x", close); // 右上の同じ形の「×」（指示書 054）
    x.setAttribute("aria-label", "閉じる");
    if (panel) panel.classList.add("has-x");
    h.append(el("h2", "", title), x);
    return h;
  }

  // ---------------------------------------------------------------- 仕掛けの画面
  function render() {
    if (!panel || !view || !D) return;
    panel.replaceChildren();
    const f = { door: renderDoor, box: renderBox, lock: renderLock, frames: renderFrames, examine: renderExamine, doc: renderDoc, office: renderOffice }[view.kind];
    if (f) f(panel);
  }

  // 校長室の扉: レコードをはめる → 小窓 → 名前
  function renderDoor(p) {
    p.setAttribute("aria-label", "校長室の扉");
    p.append(head("校長室の扉"));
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
      body.append(el("p", "mys-note", added ? `持っていたレコードを${added}枚はめた。あと${3 - mem.placed.length}枚` : `はめたレコード ${mem.placed.length} / 3。日誌 1 に、探す場所が書いてある`));
      body.append(nextBlock());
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
      mem.solved.name = true; solvedCheer();
      mem.answerName = ok.id;
      if (!mem.doneAt) mem.doneAt = new Date().toISOString().slice(0, 10);
      save();
      openOffice(true);
      return;
    }
    const n = hits[0];
    const linked = P.three.filter((t) => taught(n.id, t)).map(nm);
    say(body, linked.length ? `${ctx.name(n)}は、${linked.join("と")}に影響を与えた。でも3組全部ではない` : `${ctx.name(n)}から3組への影響の線は、黒板にない`);
  }

  // 謎1: 音楽室の小さな箱（裏返す・鍵盤）
  const KEYS_W = [["C", "ド"], ["D", "レ"], ["E", "ミ"], ["F", "ファ"], ["G", "ソ"], ["A", "ラ"], ["H", "シ"]];
  const KEYS_B = [["Cs", "ド♯"], ["Ds", "ミ♭"], ["Fs", "ファ♯"], ["Gs", "ソ♯"], ["Bb", "シ♭"]];
  const JA = Object.fromEntries([...KEYS_W, ...KEYS_B]);
  const LETTER = { C: "C", D: "D", E: "E", F: "F", G: "G", A: "A", H: "H", Bb: "B" };
  function renderBox(p) {
    const P = D.puzzles.box;
    p.setAttribute("aria-label", P.name);
    p.append(head(P.name));
    const body = el("div", "mys-body");
    p.append(body);
    if (solved("box")) { body.append(el("p", "mys-note", "箱は開いている。中は空っぽ"), explain("box")); return; }
    addDoc("box-note");
    const card = el("div", `mys-box${view.flip ? " flipped" : ""}`);
    card.append(el("p", "", view.flip ? P.back : "ふたに「作った人の名前を弾け」。鍵盤がついている"));
    if (view.flip) addDoc("box-note");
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
        mem.solved.box = true; solvedCheer();
        give(P.reward);
        save();
        view.seq = [];
        render();
        say(panel.querySelector(".mys-body"), P.solved, "ok");
        return;
      }
      const letters = seq.map((x) => LETTER[x] || "?").join("");
      const right = seq.findIndex((x, i) => x !== ans[i]);
      const hint = !has("m-paper") && !mem.used.includes("m-paper")
        ? "開かない。音を文字で書く国があるらしい。クラシックの教室に、破れた紙があった"
        : letters.includes("?") ? `開かない。弾いた音の中に、ドイツの音の名前で1文字にならない音がある（${letters}）` : `開かない。弾いた音をドイツの文字にすると「${letters}」。1685年の、4文字の人の名前にしよう`;
      view.seq = [];
      render();
      say(panel.querySelector(".mys-body"), right > 0 ? `${hint}（最初の${right}音は合っていそう）` : hint);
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
    p.append(head(P.name));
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
      if (s === P.answer) { mem.solved.lock = true; solvedCheer(); give(P.reward); save(); render(); say(panel.querySelector(".mys-body"), P.solved, "ok"); return; }
      const n = nodeById(P.person);
      let t = "開かない。ジャズの先生が生まれた年を、ジャズの教室で確かめよう";
      if (s === P.trap) t = P.trapSay;
      else if (n && String(n.since) === s) t = "開かない。それはその人が活動を始めた年。生まれた年は？";
      else if (Math.abs(+s - +P.answer) <= 5) t = "開かない。近いけれど、ちがう。黒板で先生を押すと、生まれた年が出る";
      say(body, t);
    }));
    body.append(hintBlock("lock"));
  }

  // 謎3: 廊下の額の壁（動かす額と、入れたい場所を押す）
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
    p.append(head(P.name));
    const body = el("div", "mys-body");
    p.append(body);
    if (!solved("frames")) addDoc("frames-note");
    const { list, hung } = solved("frames") ? { list: mem.frames, hung: 0 } : frameIds();
    // 動かしたときだけでなく、持っていた額を掛けて順がそろったときや、そろったまま開き直したときも、ここで解ける
    const lit = framesLit(list);
    const now = !solved("frames") && lit === 4;
    if (now) { mem.solved.frames = true; solvedCheer(); give(P.reward); save(); }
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
    else if (list.includes(null)) say(body, `額が${list.filter((x) => !x).length}つ足りない。${Object.values(P.missing).filter((x) => !mem.have.includes(x)).map((x) => item(x).where).join("と、")}にありそう`);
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
    drawOffice(cv);
    const stage = el("div", "mys-stage");
    stage.append(cv);
    const pid = D.principal && D.principal.id;
    const pn = pid && nodeById(pid);
    const seat = el("div", "mys-principal");
    if (pn) {
      if (ctx.face) { const im = ctx.face(pn, 56); if (im) seat.append(im); }
      seat.append(el("b", "mys-pname", `${ctx.name(pn)}校長`));
      if (ctx.board) seat.append(btnEl("この人の黒板へ", "mys-board", () => { close(); ctx.board(pn.id); }));
    } else seat.append(el("p", "mys-away", D.principal.away));
    stage.append(seat);
    body.append(stage);
    if (view.first) body.append(el("p", "mys-say ok", "扉が開いた。校長室に入った"));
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
  const PAL = { y: "#c9a24a", s: "#8a5a2a", w: "#f4f1e6", b: "#3a6a9a", k: "#1d1d1d", g: "#3f9a5a", r: "#8a2a2a" };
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

  // ---------------------------------------------------------------- 持ち物の中の「謎解き」
  let combineFrom = null, tabSay = "";
  function nextPlaces() {
    const out = [];
    if (!solved("box")) out.push(has("m-paper") || mem.used.includes("m-paper") ? "音楽室の小さな箱（鍵盤で弾く）" : (has("m-paper-a") && has("m-paper-b")) ? "持ち物の破れた紙を2枚、組み合わせる" : "クラシックの教室（破れた紙）と、音楽室の小さな箱");
    if (!solved("lock")) out.push(mem.docs.includes("clipping") ? "職員室の引き出し（4けたの番号）" : "職員室の引き出しと、ジャズの教室");
    if (!solved("frames")) out.push(Object.values(D.puzzles.frames.missing).every((x) => mem.have.includes(x)) ? "廊下の額の壁（並べ替える）" : "廊下の額の壁と、ブルース・ロックの教室（足りない額）");
    if (solved("box") && solved("lock") && solved("frames") && !opened()) out.push("廊下の端の校長室の扉");
    return out;
  }
  function nextBlock() {
    const nx = nextPlaces();
    return el("p", "mys-next items-note", nx.length ? `次に調べる場所: ${nx.join("、")}` : "");
  }
  function renderTab(body, rerender) {
    if (!D) { body.append(el("p", "items-note", "読み込み中…")); return; }
    const rec = el("section", "mys-record");
    rec.append(el("h3", "", "謎解きの記録"));
    const st = [["box", "音の名前"], ["lock", "本当の誕生日"], ["frames", "受けつがれた順番"], ["name", "4枚目のラベル"]];
    const ul = el("ul", "mys-progress");
    for (const [k, label] of st) ul.append(el("li", solved(k) ? "done" : "", `${solved(k) ? "✓" : "○"} ${label}`));
    rec.append(ul);
    const nx = nextPlaces();
    if (opened()) rec.append(el("p", "items-note", "校長室の扉は開いている"), btnEl("校長室に入る", "mys-go", () => openOffice()));
    else rec.append(el("p", "items-note", `次に調べる場所: ${nx.join("、")}`));
    body.append(rec);
    // アイテム（調べる・組み合わせる）
    const own = D.items.filter((x) => has(x.id));
    const sec = el("section", "mys-items");
    sec.append(el("h3", "", "謎解きのアイテム"));
    if (!own.length) sec.append(el("p", "items-note", "まだない"));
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
    sec.append(grid);
    body.append(sec);
    // 文書
    const ds = el("section", "mys-docs");
    ds.append(el("h3", "", `文書（${mem.docs.length}）`));
    for (const id of mem.docs) ds.append(docCard(id));
    body.append(ds);
    // ヒント
    const hs = el("section", "mys-hintsec");
    hs.append(el("h3", "", "ヒント"));
    for (const [k] of st) {
      if (solved(k)) continue;
      const w = el("div", "mys-hintrow");
      w.append(el("b", "", D.puzzles[k].name));
      const blk = hintBlock(k);
      for (const b of blk.querySelectorAll("button")) b.addEventListener("click", () => setTimeout(rerender, 0));
      w.append(blk);
      hs.append(w);
    }
    body.append(hs);
    // 最初から（041 の持ち物とは別に消す）
    const foot = el("div", "mys-reset");
    if (!renderTab.confirm) foot.append(btnEl("謎解きを最初から", "mys-reset-btn", () => { renderTab.confirm = true; rerender(); }));
    else {
      foot.append(el("span", "items-note", "謎解きの記録を全部消します（トリビアの持ち物は残ります）。いいですか？"));
      foot.append(btnEl("消す", "mys-reset-yes", () => { renderTab.confirm = false; reset(); rerender(); }), btnEl("やめる", "mys-reset-no", () => { renderTab.confirm = false; rerender(); }));
    }
    body.append(foot);
  }
  function combine(a, b) {
    const c = (D.combine || []).find((x) => (x.a === a && x.b === b) || (x.a === b && x.b === a));
    if (!c) {
      const A = item(a), B = item(b);
      return `${A.name}と${B.name}は、組み合わせられない。${A.hint}`;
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
        return { text: `「校長の日誌 1」を拾った。${D.docs.diary1.text}\n（この日誌はこの学校のお話。持ち物の「謎解き」で読み返せる）`, buttons: [mbtn("扉を調べる", () => show({ kind: "door" }))], img: artURL("diary", 5) };
      }
      case "corridor:door": {
        const first = start();
        if (opened()) return { text: "校長室の扉は開いている", buttons: [mbtn("校長室に入る", () => openOffice())] };
        const k = mem.placed.length + ["box", "lock", "frames"].filter((x) => has(D.puzzles[x].reward)).length;
        const t = first ? `校長室の扉は開かない。レコードの形のくぼみが3つある。足もとの「校長の日誌 1」を拾った（謎解きが始まった）` : mem.placed.length >= 3 ? "校長室の扉。小窓が開いている。あとは、小窓の中のレコードがだれのものかを当てれば開く"
          : k >= 3 ? "校長室の扉。レコードが3枚そろった。くぼみにはめてみよう" : `校長室の扉。くぼみに合うレコード ${k} / 3`;
        return { text: t, buttons: [mbtn(mem.placed.length >= 3 ? "名前を答える" : k >= 3 ? "レコードをはめる" : "扉を調べる", () => show({ kind: "door" }))] };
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
      default: return null;
    }
  }
  function pickup(id, where) {
    if (!started() || mem.have.includes(id)) return null;
    give(id);
    const it = item(id);
    if (it.doc) addDoc(it.doc);
    save();
    return { text: `${where}${it.name}があった。${it.hint}`, img: artURL(it.art, 5) };
  }
  // 押せるものにするか（始まる前は、扉と日誌のほかは出さない）
  function spotLive(where) {
    if (!D) return false;
    if (where === "corridor:diary") return !mem.started;
    if (where === "corridor:door") return true;
    if (where === "corridor:frames" || where === "staff:drawer" || where === "music:box") return started();
    return false;
  }
  // まだ見つかっていないものが、その場所にあるか（札を「調べる」にする）
  const PICK = { "classroom:classical:0": "m-paper-a", "classroom:classical:1": "m-paper-b", "classroom:blues:1": "m-frame-rj", "classroom:rock:0": "m-frame-ae" };
  function pending(where) {
    if (!started()) return false;
    if (where === "classroom:jazz:0") return !mem.docs.includes("clipping");
    return !!PICK[where] && !mem.have.includes(PICK[where]);
  }
  // 謎解きの文書や部品が見つかる場所（指示書 049。目印と札を付けない場所。見つけたあとも）
  const finds = () => ["corridor:diary", "classroom:jazz:0", ...Object.keys(PICK)];
  function openOffice(first) { if (!opened()) { show({ kind: "door" }); return; } show({ kind: "office", first: !!first }); }

  let listeners = [];
  function changed() { for (const f of listeners) try { f(); } catch (_) { /* ignore */ } }

  window.Mystery = {
    ready, whenReady, started, solved, opened, has, spot, spotLive, pending, finds, open: (kind, o) => show({ kind, ...(o || {}) }), close, isOpen, openOffice,
    renderTab, reset, data: () => D, onChange(f) { listeners.push(f); },
    init(c) { ctx = { ...ctx, ...c }; infl = null; },
    peek: () => mem, _mem: () => JSON.parse(JSON.stringify(mem)), _view: () => view && { ...view }, _taught: taught,
  };
})();
