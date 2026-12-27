// 謎解き 第2章「だれもいない放送室」（指示書 065）。第1章（docs/mystery.js）の部品を共通に使い、extend() で足す。
// データは docs/data/mystery2.json（答えと条件。scripts/mystery.py --check で graph.json と照らす）。
// 記録は localStorage の "mystery2.v1"（第1章の "mystery.v1" とは別。消すのも章ごと）。読めない・書けない端末でも、その場では遊べる。
// 第1章を解いた人だけが、校長室の棚のラジオから始められる（データの open が true のときだけ。分けて入れている途中は始められない）。
(function () {
  "use strict";
  const KEY = "mystery2.v1";
  let K = null; // 第1章の部品（mystery.js の kit）
  let D = null;
  const blank = () => ({ started: false, have: [], used: [], docs: [], solved: {}, plugged: [], hints: {}, marks: [], notes: [], noteSeen: 0, doneAt: null, wireTaken: false });
  let mem = blank();

  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || "null");
      if (v && typeof v === "object") {
        const b = blank();
        for (const k of Object.keys(b)) if (v[k] !== undefined && typeof v[k] === typeof b[k] && (Array.isArray(b[k]) === Array.isArray(v[k]))) b[k] = v[k];
        if (typeof v.doneAt === "string") b.doneAt = v.doneAt;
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
    K.cheer({ name: item(id).name, img: K.artURL(item(id).art, 8) });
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
    K.cheer({ name: `「${D.docs[id].title}」`, img: K.artURL("diary", 8) });
    return true;
  }
  function markSolved(k) {
    mem.solved[k] = true;
    addNote(`solved:${k}`);
    K.cheer({ text: "謎が1つ解けた！", big: true, img: K.artURL("diary", 8) });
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
    const f = { radio: renderRadio, phone: renderPhone, locker: renderLocker, panel2: renderPanel, bdoor: renderDoor, examine2: renderExamine }[v.kind];
    if (!f) return null;
    f(p, v);
    return true;
  }

  // 校長室の棚のラジオ（始まり）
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
    const b = btn(n ? c.name(n) : "？", "mys-person", () => { if (n && c.board) { K.close(); resume = { kind: "panel2" }; c.board(n.id); } });
    if (n && c.face) { const im = c.face(n, 32); if (im) b.prepend(im); }
    b.setAttribute("aria-label", `${n ? c.name(n) : "？"}の黒板へ`);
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
    body.append(el("p", "mys-note", "3本とも差した。扉の奥で、機械の明かりがついた。（放送室の中は、まだ準備中）"));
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
      case "corridor:broadcast":
        if (!started()) return null;
        if (opened()) return { text: "放送室の扉。3本の線が差してある", buttons: [sbtn("扉を調べる", () => K.show({ kind: "bdoor" }))] };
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
  const FOUND_BY = { phone: "phone-note", locker: "locker-note", panel: "panel-note" };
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
    if (kind === "back") { const it = item(a); return it ? { where: `${it.name}の裏`, text: n.t || "" } : null; }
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

  // ---------------------------------------------------------------- 校長室の棚のラジオ（第1章を解いた人だけ）
  function office() {
    if (!D || !D.open || !(K.opened() || debugOn())) return null;
    const box = el("section", "mys-radio");
    box.append(el("h3", "", "棚のラジオ"), el("p", "mys-note", started() ? "第2章の途中。ラジオはザーと鳴っている" : "棚のラジオが、ザーと鳴っている"));
    box.append(btn(started() ? "ラジオを聴く" : "ラジオを聴く（第2章が始まる）", "mys-radio-btn", () => K.show({ kind: "radio" })));
    return box;
  }

  // ---------------------------------------------------------------- デバッグ（061 の合言葉）: 第2章のアイテムと文書も全部
  function debugFill() {
    if (!D || !D.open) return null;
    const b = blank();
    b.started = true;
    b.have = D.items.map((x) => x.id);
    b.wireTaken = true;
    for (const id of Object.keys(D.docs)) { b.docs.push(id); b.notes.push({ k: `doc:${id}` }); }
    mem = b;
    save();
    return null; // ほかの章のデバッグも続ける
  }

  const ext = {
    init(kit) { K = kit; },
    started: () => started(),
    fresh: () => started() && mem.notes.length > (mem.noteSeen || 0),
    render, spot, spotLive, finds, pending, noteSection, office, debugFill,
    items: () => (started() ? D.items.filter((x) => has(x.id)) : []),
  };
  fetch("data/mystery2.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((j) => {
    D = j && j.puzzles ? j : null;
    const go = () => { if (window.Mystery && window.Mystery.extend) window.Mystery.extend(ext); };
    if (window.Mystery) go(); else setTimeout(go, 0);
  }).catch(() => { D = null; });

  window.Mystery2 = {
    ready: () => !!D, started, solved, opened, has, canStart, data: () => D, reset,
    peek: () => mem, _mem: () => JSON.parse(JSON.stringify(mem)), _next: () => (D ? nextPlaces() : []), _reload: () => { load(); if (K) K.changed(); },
  };
})();
