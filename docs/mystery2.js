// 謎解き 第2章「だれもいない放送室」（指示書 065）。第1章（docs/mystery.js）の部品を共通に使い、extend() で足す。
// データは docs/data/mystery2.json（答えと条件。scripts/mystery.py --check で graph.json と照らす）。
// 記録は localStorage の "mystery2.v1"（第1章の "mystery.v1" とは別。消すのも章ごと）。読めない・書けない端末でも、その場では遊べる。
// 第1章を解いた人だけが、ホールの棚のラジオから始められる（指示書 074 で校長室から移した）（データの open が true のときだけ。分けて入れている途中は始められない）。
(function () {
  "use strict";
  // 端末の地域の今日の日付（"2027-03-05"）。toISOString は世界の標準時の日付なので、日本の朝9時までは前の日になる（指示書 108）
  const localDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const KEY = "mystery2.v1";
  let K = null; // 第1章の部品（mystery.js の kit）
  let D = null;
  const blank = () => ({ started: false, have: [], used: [], docs: [], solved: {}, plugged: [], hints: {}, marks: [], notes: [], noteSeen: 0, doneAt: null, wireTaken: false, chain: { L: [], R: [] }, paths: [] });
  let mem = blank();

  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || "null");
      if (v && typeof v === "object") {
        const b = blank();
        for (const k of Object.keys(b)) if (v[k] !== undefined && typeof v[k] === typeof b[k] && (Array.isArray(b[k]) === Array.isArray(v[k]))) b[k] = v[k];
        if (typeof v.doneAt === "string") b.doneAt = v.doneAt;
        if (!b.chain || !Array.isArray(b.chain.L) || !Array.isArray(b.chain.R)) b.chain = { L: [], R: [] };
        b.paths = b.paths.filter((x) => x && Array.isArray(x.ids) && x.ids.length >= 2).slice(0, 5);
        mem = b;
      }
    } catch (_) { /* 読めなくても、その場では遊べる */ }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch (_) { /* 書けなくても、その場では遊べる */ }
    if (K) K.changed();
  }
  load();

  // ---------------------------------------------------------------- 状態
  const debugOn = () => { try { return !!localStorage.getItem("debug.backup"); } catch (_) { return false; } };
  // 始められるか: データが出ていて（open）、第1章を解いたか、デバッグ中（指示書 061・065）
  const canStart = () => !!(D && D.open && K && (K.opened() || debugOn()));
  const started = () => !!(D && D.open && mem.started);
  const item = (id) => D && D.items.find((x) => x.id === id);
  const has = (id) => mem.have.includes(id) && !mem.used.includes(id);
  const solved = (k) => !!mem.solved[k];
  const WIRES = ["w-red", "w-blue", "w-yellow"];
  const WIRE_JA = { "w-red": "赤", "w-blue": "青", "w-yellow": "黄" };
  const opened = () => WIRES.every((w) => mem.plugged.includes(w));
  function give(id) {
    if (!item(id) || mem.have.includes(id)) return false;
    mem.have.push(id);
    const all = D && D.items ? D.items.length : 0;
    K.cheer({ kind: "item", id, name: item(id).name, img: K.artURL(item(id).art, 8), desc: K.firstLine ? K.firstLine(item(id).hint) : "", first: true, left: all ? Math.max(0, all - mem.have.length) : null, count: mem.have.length });
    return true;
  }
  function addNote(k, t) {
    if (mem.notes.some((x) => x.k === k)) return false;
    mem.notes.push(t ? { k, t } : { k });
    return true;
  }
  function addDoc(id) {
    if (!D || !D.docs[id] || mem.docs.includes(id)) return false;
    mem.docs.push(id);
    addNote(`doc:${id}`);
    K.cheer({ kind: "doc", id, text: `「${D.docs[id].title}」をノートに書いた！`, to: "note", img: K.artURL("diary", 8), count: mem.docs.length });
    return true;
  }
  function markSolved(k) {
    mem.solved[k] = true;
    addNote(`solved:${k}`);
    const last = D && D.puzzles && Object.keys(D.puzzles).every((q) => mem.solved[q]);
    K.cheer({ kind: last ? "chapter" : "solve", id: k, text: last ? "謎が全部解けた！ 第2章クリア" : "謎が1つ解けた！", big: true, img: K.artURL("diary", 8) });
  }
  function noteSay(pid, kind, text) { if (addNote(`say:${pid}:${kind}`, text)) save(); }
  function start() {
    if (!canStart() || mem.started) return false;
    mem.started = true;
    addDoc("memo1");
    save();
    return true;
  }
  function reset() { mem = blank(); save(); }

  // ---------------------------------------------------------------- 画面
  const el = (...a) => K.el(...a);
  const btn = (...a) => K.btnEl(...a);
  const view = () => K.view();
  const docCard = (id) => K.docCard(id, D);
  const nameOf = (id) => K.nm(id);
  // どの仕掛けの画面にも「この画面で何をするか」と「どこまで進んだか」を1行ずつ（指示書 065）
  function guide(body, what, prog) {
    body.append(el("p", "mys-what", what), el("p", "mys-prog", prog));
  }
  function hints(pid) {
    return K.hintsOf(D.puzzles[pid].hints, mem.hints[pid] || 0, (lv) => { mem.hints[pid] = lv; save(); K.render(); });
  }
  function explain(k) {
    const box = el("div", "mys-explain");
    box.append(el("b", "", "種明かし"), el("p", "", D.explain[k].text));
    return box;
  }
  const wireCount = () => WIRES.filter((w) => mem.have.includes(w)).length;
  const progLine = () => `集めた線 ${wireCount()} / 3本${mem.plugged.length ? `（扉に差した線 ${mem.plugged.length} / 3本）` : ""}`;

  function render(v, p) {
    if (!D) return null;
    const f = { radio: renderRadio, phone: renderPhone, locker: renderLocker, panel2: renderPanel, bdoor: renderDoor, examine2: renderExamine, studio: renderStudio }[v.kind];
    if (!f) return null;
    f(p, v);
    return true;
  }

  // ホールの棚のラジオ（始まり）
  function renderRadio(p) {
    p.setAttribute("aria-label", "棚のラジオ");
    p.append(K.head("棚のラジオ", true));
    const body = el("div", "mys-body");
    p.append(body);
    const first = start();
    guide(body, "ラジオから聞こえた話を読む。続きは、廊下の端の放送室の扉から", progLine());
    body.append(el("p", "mys-note", first ? "ザーという音のあいだに、声がまじっている。棚のかげに紙があった" : "ラジオはザーと鳴っている"));
    body.append(docCard("memo1"));
    if (first) body.append(el("p", "mys-say ok", "ここから第2章が始まる。廊下の、校長室と反対の端に、放送室の扉が出た"));
  }

  // 謎1: 職員室の黒電話（数字を押すと回る。4けた）
  function renderPhone(p, v) {
    const P = D.puzzles.phone;
    p.setAttribute("aria-label", P.name);
    p.append(K.head(P.name, true));
    const body = el("div", "mys-body");
    p.append(body);
    if (addDoc("phone-note")) save();
    if (solved("phone")) {
      guide(body, mem.wireTaken ? "番号は合った。この電話で、することはもうない" : "電話の台の下を見る", progLine());
      body.append(docCard("machine"));
      if (!mem.wireTaken) body.append(btn("電話の台の下を見る", "mys-go", () => { takeRedWire(); K.render(); K.say(K.panel().querySelector(".mys-body"), "台の下に、赤い線があった", "ok"); }));
      body.append(explain("phone"));
      return;
    }
    guide(body, "番号を回して、放送室に電話をかける（数字を押すと回る。4けたで電話がかかる）", `回した番号 ${(v.dial || []).length} / 4けた。${progLine()}`);
    body.append(docCard("phone-note"));
    const dial = v.dial || (v.dial = []);
    body.append(el("p", "mys-seq mys-dialed", `回した番号: ${dial.length ? dial.join(" ") : "（まだ）"}`));
    const pad = el("div", "mys-pad");
    for (const d of [1, 2, 3, 4, 5, 6, 7, 8, 9, 0]) {
      const b = btn(String(d), "mys-pad-key", () => {
        dial.push(d);
        if (dial.length < 4) { K.render(); return; }
        const s = dial.join("");
        v.dial = [];
        if (s === P.answer) {
          markSolved("phone");
          addDoc("machine");
          save();
          K.render();
          K.say(K.panel().querySelector(".mys-body"), `留守番電話の声: 「${D.docs.machine.text}」`, "ok");
          return;
        }
        const backs = P.tapes.map((id) => item(id).back).sort().join("");
        const kind = [...s].sort().join("") !== backs ? "unused" : "order";
        let t;
        if (kind === "unused") t = "この番号は使われていない。テープの裏の数字だけを使うらしい";
        else {
          const k = [...s].findIndex((c, i) => c !== P.answer[i]);
          t = k ? `呼び出し音だけ。使う数字は合っている。先に生まれた人から並べると、${k}本目まで合っている` : "呼び出し音だけ。使う数字は合っている。先に生まれた人から並べると、1本目から違う";
        }
        K.render();
        K.say(K.panel().querySelector(".mys-body"), t);
        noteSay("phone", kind === "unused" ? "unused" : `order${[...s].findIndex((c, i) => c !== P.answer[i])}`, t);
      });
      b.setAttribute("aria-label", `${d}を回す`);
      pad.append(b);
    }
    body.append(pad, btn("1つ消す", "mys-pad-del", () => { dial.pop(); K.render(); }));
    body.append(hints("phone"));
  }
  function takeRedWire() {
    if (mem.wireTaken) return;
    mem.wireTaken = true;
    give("w-red");
    save();
  }

  // 謎2: 音楽室の譜面ロッカー（名前を入れる。3組は先生、入れるのは生徒）
  function renderLocker(p) {
    const P = D.puzzles.locker;
    p.setAttribute("aria-label", P.name);
    p.append(K.head(P.name, true));
    const body = el("div", "mys-body");
    p.append(body);
    if (addDoc("locker-note")) save();
    if (solved("locker")) { guide(body, "ロッカーは開いている。中は空っぽ", progLine()); body.append(explain("locker")); return; }
    guide(body, "名札の入れ口に、名前を1人入れる。3組は先生、入れるのは生徒", `入れる名前 1人。${progLine()}`);
    body.append(docCard("locker-note"));
    const form = el("form", "mys-name");
    const inp = el("input", "mys-name-in");
    inp.type = "text"; inp.placeholder = "生徒の名前"; inp.setAttribute("aria-label", "生徒の名前"); inp.autocomplete = "off";
    inp.setAttribute("list", "mys2-names");
    const go = el("button", "mys-answer", "入れる");
    go.type = "submit";
    form.append(inp, go, K.names("mys2-names"));
    form.addEventListener("submit", (e) => { e.preventDefault(); answerLocker(inp.value, body); });
    body.append(form, hints("locker"));
  }
  function answerLocker(text, body) {
    const P = D.puzzles.locker;
    const hits = K.findNodes(text);
    if (!hits.length) { K.say(body, "黒板にいる人の名前で入れよう（候補から選べる）"); return; }
    // データが変わって答えが2つになったら、当てはまる人を全部正解にする（指示書 065）
    const ok = hits.find((n) => P.three.every((t) => K.taught(t, n.id)));
    if (ok) {
      markSolved("locker");
      give(P.reward);
      save();
      K.render();
      K.say(K.panel().querySelector(".mys-body"), `名札を入れると、カチッと開いた。中に青い線があった`, "ok");
      return;
    }
    const n = hits[0];
    const from = P.three.filter((t) => K.taught(t, n.id)).map(nameOf);
    const rest = P.three.length - from.length;
    const t = from.length ? `${K.ctx().name(n)}は、${from.join("と")}からは教わっている。あと${rest}組` : `${K.ctx().name(n)}は、3組のだれからも教わっていない（黒板に線がない）`;
    K.say(body, t);
    noteSay("locker", from.length ? `part${from.length}` : "none", t);
  }

  // 謎3: 廊下の配電盤（逆さまに流れている1本を抜く）
  function renderPanel(p, v) {
    const P = D.puzzles.panel;
    p.setAttribute("aria-label", P.name);
    p.append(K.head(P.name, true));
    const body = el("div", "mys-body");
    p.append(body);
    if (addDoc("panel-note")) save();
    if (solved("panel")) { guide(body, "逆さまの線は抜いてある。この配電盤で、することはもうない", progLine()); body.append(explain("panel")); return; }
    guide(body, "線を1本押して選び、「この線を抜く」で抜く。名前を押すと、その人の黒板へ", `正しい向きだと分かった線 ${mem.marks.length} / 5本。${progLine()}`);
    body.append(docCard("panel-note"));
    const list = el("ol", "mys-wires");
    P.wires.forEach(([a, b], i) => {
      const li = el("li", `mys-wire${v.sel === i ? " sel" : ""}${mem.marks.includes(i) ? " ok" : ""}`);
      li.dataset.i = String(i);
      const pick = btn(`${i + 1}`, "mys-wire-pick", () => { v.sel = v.sel === i ? null : i; K.render(); });
      pick.setAttribute("aria-label", `${i + 1}番の線を選ぶ`);
      pick.setAttribute("aria-pressed", v.sel === i ? "true" : "false");
      const to = el("span", "mys-to"); // 矢印と行き先は、折り返しても離れない
      to.append(el("span", "mys-arrow", "→"), person(b));
      li.append(pick, person(a), to);
      if (mem.marks.includes(i)) li.append(el("small", "mys-wire-ok", "この線は正しい向きだった"));
      list.append(li);
    });
    body.append(list);
    if (v.sel != null) body.append(btn(`${v.sel + 1}番の線を抜く`, "mys-pull", () => pullWire(v.sel)));
    else body.append(el("p", "mys-note", "抜く線を、番号のボタンで選ぶ"));
    body.append(hints("panel"));
  }
  function person(id) {
    const n = K.nodeById(id);
    const c = K.ctx();
    const b = btn(n ? c.name(n) : "？", "mys-person", () => { if (n && c.board) { const back = { ...view() }; K.close(); resume = back; c.board(n.id); } });
    if (n && c.face) { const im = c.face(n, 32); if (im) b.prepend(im); }
    b.setAttribute("aria-label", `${n ? c.name(n) : "？"}の黒板へ`);
    if (n) b.dataset.id = n.id;
    return b;
  }
  // 名前から黒板へ行って廊下へ戻ったら、配電盤の続きを開く（選んだ印はそのまま。指示書 065）
  let resume = null;
  window.addEventListener("hashchange", () => {
    if (!resume) return;
    if (!/^#(\/jp)?\/?$/.test(location.hash)) return;
    const v = resume;
    resume = null;
    setTimeout(() => { if (started() && !K.isOpen()) K.show(v); }, 600);
  });
  function pullWire(i) {
    const P = D.puzzles.panel;
    const [a, b] = P.wires[i];
    const v = view();
    v.sel = null;
    // 黒板の線と向きが逆の1本なら正解（データが変わって2本になったら、どちらも正解にする）
    if (!K.taught(a, b) && K.taught(b, a)) {
      markSolved("panel");
      give(P.reward);
      save();
      K.render();
      K.say(K.panel().querySelector(".mys-body"), "抜くと、パチッと火花。配電盤の奥から黄色い線が出てきた", "ok");
      return;
    }
    if (!mem.marks.includes(i)) mem.marks.push(i);
    save();
    K.render();
    const t = "この線は正しい向きだった。差し直した";
    K.say(K.panel().querySelector(".mys-body"), t);
    noteSay("panel", "ok", "抜いた線が正しい向きだったときは、差し直される。印が残る");
  }

  // 放送室の扉（3本の線を差す）
  function renderDoor(p) {
    p.setAttribute("aria-label", "放送室の扉");
    p.append(K.head("放送室の扉", true));
    const body = el("div", "mys-body");
    p.append(body);
    if (addDoc("door-note")) save();
    let added = 0;
    for (const w of WIRES) if (has(w) && !mem.plugged.includes(w)) { mem.plugged.push(w); mem.used.push(w); added++; }
    if (added) save();
    guide(body, opened() ? "3本とも差した" : "集めた線を、同じ色の差し込み口に差す（持っている線は自動で差さる）", `差した線 ${mem.plugged.length} / 3本`);
    const row = el("div", "mys-slots mys-plugs");
    for (const w of WIRES) {
      const s = el("div", `mys-slot mys-plug ${w}${mem.plugged.includes(w) ? " on" : ""}`);
      s.append(el("small", "", `${WIRE_JA[w]}${mem.plugged.includes(w) ? "（差した）" : "（空き）"}`));
      row.append(s);
    }
    body.append(row);
    if (added) K.say(body, `持っていた線を${added}本差した`, "ok");
    if (!opened()) { body.append(docCard("door-note")); return; }
    body.append(el("p", "mys-note", "3本とも差した。扉の奥で、機械の明かりがついた"), btn("放送室に入る", "mys-go", () => K.show({ kind: "studio" })));
  }

  // 持ち物の第2章のアイテムを調べる（裏返す）
  function renderExamine(p, v) {
    const it = item(v.id);
    if (!it) return;
    p.setAttribute("aria-label", `${it.name}を調べる`);
    p.append(K.head(it.name));
    const body = el("div", "mys-body");
    p.append(body);
    const big = el("div", `mys-big${v.flip ? " flipped" : ""}`);
    if (v.flip) big.append(el("p", "mys-back", it.back ? `裏に数字が1つ: ${it.back}` : "裏には何も書いていない"));
    else big.append(K.art(it.art, 12));
    if (v.flip && it.back && addNote(`back:${it.id}`, `裏に数字が1つ: ${it.back}`)) save();
    body.append(big, el("p", "mys-note", it.hint), btn(v.flip ? "表に戻す" : "裏返す", "mys-flip", () => { v.flip = !v.flip; K.render(); }));
    // 表の名前の人の黒板へ（生まれた年は黒板で見る）。戻ると、このテープの画面に戻る
    const n = it.person && K.nodeById(it.person), c = K.ctx();
    if (n && c.board) body.append(btn(`${c.name(n)}の黒板へ`, "mys-board", () => { K.close(); resume = { kind: "examine2", id: it.id }; c.board(n.id); }));
  }

  // ---------------------------------------------------------------- 最後の謎と放送室（指示書 065 の2回目）
  // 影響の線（教えた人 → 教わった人）の隣り合わせ。app.js が元の形 { s, t, type, src } に戻したもの
  let G = null;
  function graph() {
    const E = (K.ctx().edges && K.ctx().edges()) || [];
    if (G && G.n === E.length) return G;
    const out = new Map(), inn = new Map(), src = new Map();
    for (const e of E) {
      if (e.type && e.type !== "influence") continue;
      if (!out.has(e.s)) out.set(e.s, []);
      if (!inn.has(e.t)) inn.set(e.t, []);
      out.get(e.s).push(e.t);
      inn.get(e.t).push(e.s);
      if (e.src && e.src.length) src.set(`${e.s}>${e.t}`, e.src);
    }
    G = { n: E.length, out, inn, src };
    return G;
  }
  const linked = (a, b) => (graph().out.get(a) || []).includes(b);
  // a から b まで、線の向きにたどったときの、間にいる人の数（つながらなければ -1）。広さ優先で、早く見つけたら止める
  function between(a, b) {
    if (a === b) return -1;
    const out = graph().out;
    let front = [a], k = 0;
    const seen = new Set([a]);
    while (front.length) {
      const nx = [];
      for (const x of front) for (const y of out.get(x) || []) {
        if (y === b) return k;
        if (!seen.has(y)) { seen.add(y); nx.push(y); }
      }
      front = nx; k++;
    }
    return -1;
  }
  // いちばん短い道を全部（多すぎるときは max 本まで）。道は a から b までの id の並び
  function shortestPaths(a, b, max = 24) {
    const out = graph().out;
    const dist = new Map([[a, 0]]), par = new Map();
    let front = [a], found = false;
    while (front.length && !found) {
      const nx = [];
      for (const x of front) for (const y of out.get(x) || []) {
        if (!dist.has(y)) { dist.set(y, dist.get(x) + 1); par.set(y, [x]); nx.push(y); if (y === b) found = true; }
        else if (dist.get(y) === dist.get(x) + 1) par.get(y).push(x);
      }
      front = nx;
    }
    if (!found) return [];
    const paths = [];
    const walk = (y, tail) => {
      if (paths.length >= max) return;
      if (y === a) { paths.push([a, ...tail]); return; }
      for (const p of par.get(y) || []) walk(p, [y, ...tail]);
    };
    walk(b, []);
    return paths;
  }
  const yearOf = (n) => (n && n.year ? (n.human ? `${n.year}年生まれ` : `結成 ${n.year}`) : "");
  const nameOf2 = (id) => { const n = K.nodeById(id); return n ? K.ctx().name(n) : "？"; };
  // 放送室の扉の向こう。最後の謎（解く前）と、放送室（解いたあと）
  function renderStudio(p, v) {
    const B = D.puzzles.broadcast;
    p.setAttribute("aria-label", "放送室");
    p.append(K.head("放送室", true));
    const body = el("div", "mys-body");
    p.append(body);
    if (!opened()) { guide(body, "放送室の扉に、3本の線を差す", progLine()); return; }
    if (solved("broadcast")) { renderRoom(body, v); return; }
    if (addDoc("memo2")) save();
    const ch = mem.chain;
    const left = [B.left, ...ch.L], right = [...ch.R].reverse().concat(B.right); // 右の端から足した人は、右の端の前に並ぶ
    const a = left[left.length - 1], b = right[0];
    const gap = between(a, b);
    const done = linked(a, b);
    guide(body, "左の端と右の端のあいだに、人を1人ずつ足して、教えた者から教わった者へ線をつなぐ（左からも右からも足せる）",
      done ? "つながった" : gap < 0 ? "この先は、つながっていない。1人戻そう" : `あと少なくとも ${gap} 人でつながる（足した人 ${ch.L.length + ch.R.length} 人）`);
    body.append(docCard("memo2"));
    // 道の見た目: 左の並び ― あいだ ― 右の並び
    const row = el("ol", `mys-chain${done ? " done" : ""}`);
    const cell = (id, side, k) => {
      const li = el("li", "mys-link");
      const n = K.nodeById(id);
      li.append(person(id));
      li.append(el("small", "mys-year", yearOf(n)));
      if (side) li.dataset.side = side;
      if (k != null) li.style.setProperty("--k", String(k));
      return li;
    };
    left.forEach((id, i) => { row.append(cell(id, i ? "L" : "end", i)); if (i < left.length - 1) row.append(el("li", "mys-cl on", "↓")); });
    row.append(el("li", `mys-cl ${done ? "on" : "gap"}`, done ? "↓" : gap < 0 ? "×" : `… あと ${gap} 人 …`));
    right.forEach((id, i) => { row.append(cell(id, i < right.length - 1 ? "R" : "end", left.length + i)); if (i < right.length - 1) row.append(el("li", "mys-cl on", "↓")); });
    body.append(row);
    if (done) { finishChain(left.concat(right)); return; }
    // 戻す（行き止まりのときは目立たせる）
    const back = el("div", "mys-chain-back");
    if (ch.L.length) back.append(btn(`左から足した ${nameOf2(ch.L[ch.L.length - 1])} を戻す`, `mys-undo${gap < 0 ? " hot" : ""}`, () => { ch.L.pop(); save(); K.render(); }));
    if (ch.R.length) back.append(btn(`右から足した ${nameOf2(ch.R[ch.R.length - 1])} を戻す`, `mys-undo${gap < 0 ? " hot" : ""}`, () => { ch.R.pop(); save(); K.render(); }));
    if (back.childNodes.length) body.append(back);
    // 足す: 左の続き（この人から教わった人）と、右の前（この人に教えた人）
    body.append(adder("L", a, v), adder("R", b, v));
    body.append(hints("broadcast"));
  }
  // 1人足す欄（名前を入れるか、一覧から選ぶ）
  function adder(side, from, v) {
    const box = el("section", `mys-adder mys-adder-${side}`);
    const fromName = nameOf2(from);
    box.append(el("h3", "", side === "L" ? `左から足す（${fromName}の次）` : `右から足す（${fromName}の前）`));
    const form = el("form", "mys-name");
    const inp = el("input", "mys-name-in");
    inp.type = "text"; inp.autocomplete = "off";
    inp.placeholder = side === "L" ? `${fromName}から教わった人` : `${fromName}に教えた人`;
    inp.setAttribute("aria-label", inp.placeholder);
    inp.setAttribute("list", "mys2-names");
    const go = el("button", "mys-answer", "足す");
    go.type = "submit";
    form.append(inp, go);
    if (side === "L") form.append(K.names("mys2-names"));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const hits = K.findNodes(inp.value);
      if (!hits.length) { K.say(box, "黒板にいる人の名前で入れよう（候補から選べる）"); return; }
      addLink(side, hits[0].id, box);
    });
    box.append(form);
    // 一覧（多い人は、名前の順に開いて見る）
    const ids = side === "L" ? graph().out.get(from) || [] : graph().inn.get(from) || [];
    const open = v[`list${side}`];
    if (ids.length) {
      box.append(btn(open ? "一覧を閉じる" : `${side === "L" ? `${fromName}から教わった人` : `${fromName}に教えた人`}の一覧から選ぶ（${ids.length}人）`, "mys-list-btn", () => { v[`list${side}`] = !open; K.render(); }));
      if (open) {
        const ul = el("ul", "mys-pick-list");
        const c = K.ctx();
        const ns = ids.map((id) => K.nodeById(id)).filter(Boolean).sort((x, y) => c.name(x).localeCompare(c.name(y), "ja"));
        for (const n of ns) {
          const li = el("li");
          const b = btn(c.name(n), "mys-pick", () => addLink(side, n.id, box));
          b.dataset.id = n.id;
          if (c.face) { const im = c.face(n, 28); if (im) b.prepend(im); }
          li.append(b);
          ul.append(li);
        }
        box.append(ul);
      }
    } else box.append(el("p", "mys-note", side === "L" ? `${fromName}から先の線は、黒板にない` : `${fromName}より前の線は、黒板にない`));
    return box;
  }
  function addLink(side, id, box) {
    const B = D.puzzles.broadcast, ch = mem.chain;
    const left = [B.left, ...ch.L], right = [...ch.R].reverse().concat(B.right);
    const a = left[left.length - 1], b = right[0];
    if (left.includes(id) || right.includes(id)) { K.say(box, "その人は、もう道にいる"); return; }
    const ok = side === "L" ? linked(a, id) : linked(id, b);
    if (!ok) {
      const t = "この2人の間には、黒板に線がない";
      K.say(box, side === "L" ? `${nameOf2(a)} → ${nameOf2(id)}: ${t}` : `${nameOf2(id)} → ${nameOf2(b)}: ${t}`);
      noteSay("broadcast", "noline", `${t}（足せるのは、線がある人だけ）`);
      return;
    }
    (side === "L" ? ch.L : ch.R).push(id);
    const v = view();
    v.listL = v.listR = false;
    save();
    K.render();
    const na = side === "L" ? id : a, nb = side === "L" ? b : id;
    if (!linked(na, nb) && between(na, nb) < 0) {
      const t = "この人の先は、つながっていない";
      K.say(K.panel().querySelector(".mys-body"), `明かりがついた。でも、${t}。戻すボタンで1人戻そう`);
      noteSay("broadcast", "dead", `明かりがついても、${t}ことがある。そのときは1人戻す`);
    } else K.say(K.panel().querySelector(".mys-body"), "明かりがついた", "ok");
  }
  // つながった: 道を残して、種明かしへ
  function finishChain(path) {
    mem.chain = { L: [], R: [] };
    keepPath(path, true);
    markSolved("broadcast");
    mem.doneAt = new Date().toISOString();
    save();
    K.show({ kind: "studio", reveal: true });
  }
  function keepPath(path, first = false) {
    const key = path.join(">");
    // 5本まで。最後の謎で作った道は、ほかの道を貼っても残す（はがすのは自分で）
    const old = (mem.paths || []).filter((x) => x.ids.join(">") !== key);
    const keepFirst = first ? [] : old.filter((x) => x.first);
    const rest = old.filter((x) => first || !x.first);
    mem.paths = [{ ids: path, at: localDay(), first }, ...keepFirst, ...rest].slice(0, 5);
  }
  // 道を名前と年で並べる（押すと黒板へ）。flow のときは左から順に明かりが流れる
  function pathView(ids, flow) {
    const ol = el("ol", `mys-path${flow ? " flow" : ""}`);
    ids.forEach((id, i) => {
      const li = el("li", "mys-path-step");
      li.style.setProperty("--k", String(i));
      li.append(person(id), el("small", "mys-year", yearOf(K.nodeById(id))));
      ol.append(li);
    });
    return ol;
  }
  // 線ごとの出典（データにある分だけ）
  function pathSources(ids) {
    const box = el("details", "mys-path-src");
    box.append(el("summary", "", "線の出典"));
    const ul = el("ul");
    for (let i = 0; i < ids.length - 1; i++) {
      const s = graph().src.get(`${ids[i]}>${ids[i + 1]}`) || [];
      const li = el("li", "", `${nameOf2(ids[i])} → ${nameOf2(ids[i + 1])}: `);
      if (!s.length) li.append(el("span", "", "この黒板の影響の線"));
      s.slice(0, 2).forEach((x, k) => {
        if (k) li.append(document.createTextNode("、"));
        if (x.url) { const a = el("a", "mys-src", `${x.label} ↗`); a.href = x.url; a.target = "_blank"; a.rel = "noopener"; li.append(a); }
        else li.append(el("span", "", x.label));
      });
      ul.append(li);
    }
    box.append(ul);
    return box;
  }
  const listenURL = (id) => `https://music.youtube.com/search?q=${encodeURIComponent(nameOf2(id))}`;
  function listenLink(id) {
    const a = el("a", "mys-listen", `▶ ${nameOf2(id)} を聴く`); // だれの曲か分かるように名前を入れる
    a.href = listenURL(id); a.target = "_blank"; a.rel = "noopener";
    a.setAttribute("aria-label", `${nameOf2(id)}を聴く（外のサービスが開く）`);
    return a;
  }
  function renderRoom(body, v) {
    const B = D.puzzles.broadcast;
    if (v.reveal) {
      guide(body, "種明かしを読む。そのあと、好きな2人を選んで放送できる", "第2章を解いた");
      const box = el("div", "mys-explain mys-reveal2");
      box.append(el("b", "", "種明かし"), el("p", "", D.explain.broadcast.text));
      const first = (mem.paths || []).find((x) => x.first);
      if (first) box.append(el("p", "mys-note", "君が作った道"), pathView(first.ids, true), pathSources(first.ids));
      box.append(el("small", "mys-src", "根拠: この黒板の影響の線と、線ごとの出典"));
      body.append(box);
      const ex = el("details", "mys-explains");
      ex.append(el("summary", "", "4つの謎の種明かしを読み返す"));
      for (const k of ["phone", "locker", "panel", "broadcast"]) ex.append(el("h3", "", D.puzzles[k].name), el("p", "", D.explain[k].text));
      body.append(ex);
      body.append(btn("放送室で遊ぶ", "mys-go", () => { v.reveal = false; K.render(); }));
      return;
    }
    guide(body, "好きな2人を選ぶと、影響の線でつながる道を探して放送する", `壁に貼った道 ${(mem.paths || []).length} / 5本`);
    // 2人を選ぶ
    const form = el("form", "mys-pair2");
    const mk = (ph, val) => { const i = el("input", "mys-name-in"); i.type = "text"; i.autocomplete = "off"; i.placeholder = ph; i.setAttribute("aria-label", ph); i.setAttribute("list", "mys2-names"); if (val) i.value = val; return i; };
    const c = K.ctx();
    const ia = mk("送る人（昔の人）", v.a ? c.name(K.nodeById(v.a)) : ""), ib = mk("届ける人（今の人）", v.b ? c.name(K.nodeById(v.b)) : "");
    const go = el("button", "mys-answer", "放送する");
    go.type = "submit";
    form.append(ia, ib, go, K.names("mys2-names"));
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const ha = K.findNodes(ia.value), hb = K.findNodes(ib.value);
      if (!ha.length || !hb.length) { K.say(body, "黒板にいる人の名前で入れよう（候補から選べる）"); return; }
      broadcast(ha[0].id, hb[0].id);
    });
    body.append(form, btn("おまかせ", "mys-omakase", () => omakase()));
    if (v.paths) {
      const res = el("section", "mys-result");
      if (v.paths.length) {
        const ids = v.paths[v.pick % v.paths.length];
        res.append(el("p", "mys-say ok", `放送が届いた。間に ${ids.length - 2} 人`), pathView(ids, true));
        const acts = el("div", "mys-result-acts");
        if (v.paths.length > 1) acts.append(btn(`別の道（${(v.pick % v.paths.length) + 1} / ${v.paths.length}）`, "mys-other", () => { v.pick += 1; K.render(); }));
        acts.append(listenLink(ids[0]), listenLink(ids[ids.length - 1]));
        acts.append(btn("この道を壁に貼る", "mys-keep", () => { keepPath(ids); save(); K.render(); K.say(K.panel().querySelector(".mys-body"), "壁に貼った", "ok"); }));
        res.append(acts, pathSources(ids));
      } else {
        res.append(el("p", "mys-say", v.reverse ? "黒板の線では、まだつながっていない。向きを逆にする（届ける人から送る人へ）と、つながる" : "黒板の線では、まだつながっていない"));
        if (v.reverse) res.append(btn("向きを逆にして放送する", "mys-flip-pair", () => broadcast(v.b, v.a)));
      }
      body.append(res);
    }
    // 壁に貼った道（5本まで。1本ずつはがせる）
    const wall = el("section", "mys-wall2");
    wall.append(el("h3", "", "壁に貼った道"));
    if (!(mem.paths || []).length) wall.append(el("p", "mys-note", "まだない"));
    for (const x of mem.paths || []) {
      const card = el("div", "mys-wall-path");
      card.append(el("p", "mys-note", `${nameOf2(x.ids[0])} から ${nameOf2(x.ids[x.ids.length - 1])} へ（間に ${x.ids.length - 2} 人）${x.first ? "・最後の謎で作った道" : ""}`));
      card.append(pathView(x.ids, false));
      card.append(btn("はがす", "mys-del", () => { mem.paths = mem.paths.filter((q) => q !== x); save(); K.render(); }));
      wall.append(card);
    }
    body.append(wall);
  }
  function broadcast(a, b) {
    const v = view();
    v.a = a; v.b = b; v.pick = 0;
    v.paths = a === b ? [] : shortestPaths(a, b);
    v.reverse = !v.paths.length && a !== b && between(b, a) >= 0;
    K.render();
  }
  // おまかせ: つながる2人を選ぶ。両端は黒板でよく知られた人（pop が高い人）から。間の人はそのまま。毎回ちがう2人
  let famous = null;
  function famousSet() {
    if (famous && famous.n === graph().n) return famous;
    const ids = new Set([...graph().out.keys(), ...graph().inn.keys()]);
    const ranked = [...ids].map((id) => K.nodeById(id)).filter((n) => n && n.pop).sort((x, y) => y.pop - x.pop || (x.id < y.id ? -1 : 1)).slice(0, 300).map((n) => n.id);
    famous = { n: graph().n, list: ranked, set: new Set(ranked) };
    return famous;
  }
  function omakase() {
    const out = graph().out, F = famousSet();
    const starts = F.list.filter((id) => (out.get(id) || []).length);
    const v = view();
    for (let tries = 0; tries < 60; tries++) {
      const a = starts[Math.floor(Math.random() * starts.length)];
      if (!a) break;
      const dist = new Map([[a, 0]]);
      let front = [a];
      const far = [];
      while (front.length) {
        const nx = [];
        for (const x of front) for (const y of out.get(x) || []) if (!dist.has(y)) { dist.set(y, dist.get(x) + 1); nx.push(y); if (dist.get(y) >= 3 && dist.get(y) <= 7 && F.set.has(y)) far.push(y); }
        front = nx;
      }
      if (!far.length) continue;
      const b = far[Math.floor(Math.random() * far.length)];
      if (v.a === a && v.b === b) continue;
      broadcast(a, b);
      return;
    }
  }
  // ---------------------------------------------------------------- 学校の中の場所
  const sbtn = (label, fn) => ({ label, act: fn });
  function pickup(id) {
    const it = item(id);
    if (!started() || mem.have.includes(id)) return null;
    give(id);
    addNote(`item:${id}`);
    save();
    return { text: `${it.found}${it.name}があった。${it.hint}`, img: K.artURL(it.art, 5) };
  }
  function spot(where) {
    if (!D) return null;
    const tape = D.items.find((x) => x.spot === where);
    if (tape) return pickup(tape.id);
    switch (where) {
      case "corridor:radio": // ホールの棚のラジオ（第1章を解いた人だけ。指示書 074）
        if (!canStart()) return null;
        return { text: started() ? "第2章の途中。棚のラジオはザーと鳴っている" : "棚のラジオが、ザーと鳴っている", buttons: [sbtn(started() ? "ラジオを聴く" : "ラジオを聴く（第2章が始まる）", () => K.show({ kind: "radio" }))] };
      case "corridor:broadcast":
        if (!started()) return null;
        if (opened()) return { text: solved("broadcast") ? "放送室。好きな2人を選ぶと、放送してくれる" : "放送室の扉。3本の線が差してある", buttons: [sbtn("放送室に入る", () => K.show({ kind: "studio" }))] };
        return { text: `放送室の扉。線の差し込み口が3つ。差した線 ${mem.plugged.length} / 3本`, buttons: [sbtn(WIRES.some((w) => has(w)) ? "線を差す" : "扉を調べる", () => K.show({ kind: "bdoor" }))] };
      case "corridor:panel":
        if (!started()) return null;
        return { text: solved("panel") ? "配電盤。逆さまの線は抜いてある" : "壁の配電盤。線が6本、名前から名前へつながっている", buttons: [sbtn("配電盤を開ける", () => K.show({ kind: "panel2" }))] };
      case "staff:phone": // 今のトリビアの電話に、第2章の間だけ「番号を回す」を添える
        if (!started()) return null;
        if (solved("phone") && !mem.wireTaken) return { text: "黒電話。留守番電話は「線は、電話の台の下」と言っていた", buttons: [sbtn("電話の台の下を見る", () => { takeRedWire(); K.show({ kind: "phone" }); })] };
        if (solved("phone")) return null;
        return { text: "黒電話に貼り紙がある。「放送室の番号は4けた」", buttons: [sbtn("番号を回す", () => K.show({ kind: "phone" }))] };
      case "music:locker":
        if (!started()) return null;
        return { text: "譜面を入れるロッカー", buttons: [sbtn("ロッカーを調べる", () => K.show({ kind: "locker" }))] };
      default: return null;
    }
  }
  function spotLive(where) {
    if (where === "corridor:radio") return canStart();
    if (!started()) return false;
    return ["corridor:broadcast", "corridor:panel", "music:locker", "staff:phone"].includes(where);
  }
  // 見つかる場所（目印と札を付けない。指示書 049）。第2章が出ていないときは、今までどおり
  const finds = () => (D && D.open ? D.items.filter((x) => x.spot).map((x) => x.spot) : []);
  function pending(where) {
    if (!started()) return false;
    const t = D.items.find((x) => x.spot === where);
    return !!t && !mem.have.includes(t.id);
  }

  // ---------------------------------------------------------------- 次に調べる場所（061 と同じ。押した人にだけ1か所ずつ）
  function nextPlaces() {
    const out = [];
    if (opened()) return solved("broadcast") ? [] : ["放送室の中"];
    if (WIRES.some((w) => has(w))) out.push("廊下の端の放送室の扉");
    if (!solved("phone")) {
      for (const id of D.puzzles.phone.tapes) if (!mem.have.includes(id)) out.push(item(id).where);
      out.push("職員室の黒電話");
    } else if (!mem.wireTaken) out.push("職員室の黒電話の台の下");
    if (!solved("locker")) out.push("音楽室の譜面ロッカー");
    if (!solved("panel")) out.push("廊下の配電盤");
    if (!mem.docs.includes("door-note")) out.push("廊下の端の放送室の扉");
    return [...new Set(out)];
  }
  const FOUND_BY = { phone: "phone-note", locker: "locker-note", panel: "panel-note", broadcast: "memo2" };
  const foundPuzzles = () => Object.keys(FOUND_BY).filter((k) => mem.docs.includes(FOUND_BY[k]) || solved(k));
  function notePuzzle(k) {
    const [kind, a] = k.split(":");
    if (kind === "say") return a;
    if (kind === "solved") return null;
    for (const [pid, P] of Object.entries(D.puzzles)) if ((P.clues || []).includes(a)) return pid;
    return null;
  }
  function noteText(n) {
    const [kind, a] = n.k.split(":");
    if (kind === "doc") { const d = D.docs[a]; return d ? { where: d.where, text: d.text } : null; }
    if (kind === "item") { const it = item(a); return it ? { where: it.where, text: `${it.name}があった` } : null; }
    if (kind === "back") { const it = item(a); return it ? { where: `${it.name}の裏`, text: n.t || (it.back ? `裏に数字が1つ: ${it.back}` : "") } : null; } // 101
    if (kind === "say") { const P = D.puzzles[a]; return P ? { where: `${P.name}（試したときの返事）`, text: n.t || "", say: true } : null; }
    if (kind === "solved") { const P = D.puzzles[a], x = D.explain[a]; return P ? { where: P.name, text: x ? x.text : "", solved: a } : null; }
    return null;
  }
  function noteSection(body, v) {
    if (!started()) return null;
    if (mem.noteSeen !== mem.notes.length) { mem.noteSeen = mem.notes.length; save(); }
    body.append(el("h3", "mys-chapter", `第2章「${D.title}」`));
    const prog = el("section", "mys-note-prog");
    const ul = el("ul", "mys-progress");
    ul.append(el("li", opened() ? "done" : "", `放送室の扉: 差した線 ${mem.plugged.length} / 3本（集めた線 ${wireCount()} / 3本）`));
    for (const k of foundPuzzles()) ul.append(el("li", solved(k) ? "done" : "", `${solved(k) ? "✓" : "○"} ${D.puzzles[k].name}${solved(k) ? "（解けた）" : ""}`));
    prog.append(ul);
    body.append(prog);
    const ol = el("ol", "mys-notes");
    for (const n of mem.notes) {
      const x = noteText(n);
      if (!x) continue;
      const pid = notePuzzle(n.k);
      const li = el("li", `mys-entry${x.solved ? " solved" : ""}${pid && solved(pid) && !x.solved ? " done" : ""}${x.say ? " say" : ""}`);
      li.dataset.note = `2:${n.k}`;
      li.append(el("b", "mys-where", x.where));
      if (x.solved || (pid && solved(pid))) li.append(el("span", x.solved ? "mys-solved-tag" : "mys-done-tag", "解けた"));
      li.append(el("p", "", x.solved ? `分かったこと: ${x.text}` : x.say ? x.text : `「${x.text}」`));
      ol.append(li);
    }
    body.append(ol);
    const nx = nextPlaces();
    const nb = el("div", "mys-next-box mys-next2");
    v.next2 = v.next2 || 0;
    if (v.next2 > 0 && nx.length) nb.append(el("p", "mys-next", `次に調べる場所: ${nx[(v.next2 - 1) % nx.length]}`));
    if (nx.length) nb.append(btn(v.next2 > 0 ? (nx.length > 1 ? "ほかの場所を見る" : "次に調べる場所を見る") : "次に調べる場所を見る", "mys-next-btn", () => { v.next2 += 1; K.render(); }));
    body.append(nb);
    const foot = el("div", "mys-reset mys-reset2");
    if (!v.confirm2) foot.append(btn("第2章を最初から", "mys-reset-btn", () => { v.confirm2 = true; K.render(); }));
    else {
      foot.append(el("span", "items-note", "第2章の記録を消します（第1章とトリビアの持ち物は残ります）。いいですか？"));
      foot.append(btn("消す", "mys-reset-yes", () => { reset(); K.close(); }), btn("やめる", "mys-reset-no", () => { v.confirm2 = false; K.render(); }));
    }
    body.append(foot);
    return true;
  }

  // ---------------------------------------------------------------- デバッグ（061 の合言葉・070）: 第2章も最後まで解いた人と同じ記録にする
  // 線は3本とも差し、謎は4つとも解け、最後の謎で作った道を1本貼ってある。答えは data/mystery2.json と黒板から作る（ここには書かない）
  function debugFill() {
    if (!D || !D.open) return null;
    const b = blank(), B = D.puzzles.broadcast;
    b.started = true;
    b.have = D.items.map((x) => x.id);
    b.used = WIRES.slice();
    b.plugged = WIRES.slice();
    b.wireTaken = true;
    const note = (k, t) => { if (!b.notes.some((x) => x.k === k)) b.notes.push(t ? { k, t } : { k }); };
    for (const id of Object.keys(D.docs)) { b.docs.push(id); note(`doc:${id}`); }
    for (const it of D.items) if (it.found) note(`item:${it.id}`); // 教室で拾うもの
    for (const it of D.items) if (it.back) note(`back:${it.id}`, `裏に数字が1つ: ${it.back}`);
    for (const k of Object.keys(D.puzzles)) { b.solved[k] = true; note(`solved:${k}`); }
    const now = new Date().toISOString();
    const path = K ? (shortestPaths(B.left, B.right)[0] || null) : null;
    b.paths = path ? [{ ids: path, at: localDay(), first: true }] : [];
    b.doneAt = now;
    b.noteSeen = b.notes.length;
    mem = b;
    save();
    return null; // ほかの章のデバッグも続ける
  }
  function debugClear() { mem = blank(); save(); return null; }
  // 確認用（tests/ だけが使う）: アイテムと文書だけを全部持ち、謎は解けていない状態（070 より前のデバッグと同じ）
  function itemsOnly() {
    if (!D || !D.open) return null;
    const b = blank();
    b.started = true;
    b.have = D.items.map((x) => x.id);
    b.wireTaken = true;
    for (const id of Object.keys(D.docs)) { b.docs.push(id); b.notes.push({ k: `doc:${id}` }); }
    mem = b;
    save();
    return null;
  }

  const ext = {
    init(kit) { K = kit; },
    started: () => started(),
    fresh: () => started() && mem.notes.length > (mem.noteSeen || 0),
    render, spot, spotLive, finds, pending, noteSection, debugFill, debugClear, itemsOnly,
    items: () => (started() ? D.items.filter((x) => has(x.id)) : []),
  };
  fetch("data/mystery2.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((j) => {
    D = j && j.puzzles ? j : null;
    const go = () => { if (window.Mystery && window.Mystery.extend) window.Mystery.extend(ext); };
    if (window.Mystery) go(); else setTimeout(go, 0);
  }).catch(() => { D = null; });

  window.Mystery2 = {
    ready: () => !!D, started, solved, opened, has, canStart, data: () => D, reset,
    // 確認用: 道の計算（指示書 065。スマホで1回 100ミリ秒が目安）
    _between: (a, b) => (K ? between(a, b) : null), _paths: (a, b) => (K ? shortestPaths(a, b) : []), _linked: (a, b) => (K ? linked(a, b) : false),
    peek: () => mem, _mem: () => JSON.parse(JSON.stringify(mem)), _next: () => (D ? nextPlaces() : []), _reload: () => { load(); if (K) K.changed(); },
  };
})();
