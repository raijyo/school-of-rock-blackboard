// アイテムを拾って使うと、音楽のトリビアが聞ける（指示書 041）。持ち物とトリビア帳。
// データは docs/data/trivia.json（items: 拾えるもの、targets: 使い先、trivia: 出典で確かめた話）。
// 持ち物と聞いた話は localStorage に残す。読めない・書けない端末でも、その場では遊べる。
// 042 の謎解き（調べる・組み合わせる・文書・鍵）は、この上に足す: アイテムに kind や combine を足し、mem に flags を足す。
(function () {
  "use strict";
  const KEY = "items.v1";
  const doc = document;
  let D = null; // trivia.json
  const waiters = [];
  const mem = { have: [], heard: [], sel: null, taught: false, done: false };

  // ---------------------------------------------------------------- 残す・読む
  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || "null");
      if (v && typeof v === "object") {
        if (Array.isArray(v.have)) mem.have = v.have.filter((x) => typeof x === "string");
        if (Array.isArray(v.heard)) mem.heard = v.heard.filter((x) => typeof x === "string");
        mem.sel = typeof v.sel === "string" ? v.sel : null;
        mem.taught = !!v.taught;
        mem.done = !!v.done;
      }
    } catch (_) { /* 読めなくても、その場では遊べる */ }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch (_) { /* 書けなくても、その場では遊べる */ }
    changed();
  }
  load();

  try {
    fetch("data/trivia.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((j) => {
      D = j && Array.isArray(j.items) ? j : { items: [], targets: [], trivia: [] };
      mem.have = mem.have.filter((id) => D.items.some((x) => x.id === id));
      if (mem.sel && !mem.have.includes(mem.sel)) mem.sel = null;
      while (waiters.length) waiters.shift()();
      changed();
    }).catch(() => { D = { items: [], targets: [], trivia: [] }; });
  } catch (_) { D = { items: [], targets: [], trivia: [] }; }

  const ready = () => !!D;
  const whenReady = (fn) => { if (D) fn(); else waiters.push(fn); };
  const item = (id) => D && D.items.find((x) => x.id === id);
  const target = (id) => D && D.targets.find((x) => x.id === id);
  const has = (id) => mem.have.includes(id);
  // その使い先に合うアイテム（トリビアがある組み合わせ）
  const itemsFor = (tid) => (D ? [...new Set(D.trivia.filter((t) => t.target === tid).map((t) => t.item))] : []);
  const targetsOf = (iid) => (D ? [...new Set(D.trivia.filter((t) => t.item === iid).map((t) => t.target))] : []);
  const triviaOf = (iid) => (D ? D.trivia.filter((t) => t.item === iid) : []);

  function give(id) {
    if (!item(id) || has(id)) return false;
    mem.have.push(id);
    const first = !mem.taught;
    mem.taught = true;
    save();
    return first ? "first" : true;
  }
  function select(id) { mem.sel = id && has(id) ? id : null; save(); }

  // 組み合わせのトリビアを1つ。まだ聞いていないものから。日本の学校では日本の人の話（なければ世界の話）
  function triviaFor(iid, tid, edition) {
    if (!D) return null;
    const all = D.trivia.filter((t) => t.item === iid && t.target === tid);
    let pool = all.filter((t) => t.edition === (edition === "jp" ? "jp" : "world"));
    if (!pool.length) pool = all;
    if (!pool.length) return null;
    const fresh = pool.filter((t) => !mem.heard.includes(t.tid));
    let t;
    if (fresh.length) t = fresh[Math.floor(Math.random() * fresh.length)];
    else {
      // 一巡したら、聞いた順のいちばん古いものから（同じ話が続かないように）
      const order = mem.heard.filter((x) => pool.some((p) => p.tid === x));
      t = pool.find((p) => p.tid === order[0]) || pool[0];
      mem.heard = mem.heard.filter((x) => x !== t.tid);
    }
    mem.heard.push(t.tid);
    const allNow = D.trivia.every((x) => mem.heard.includes(x.tid));
    const complete = allNow && !mem.done;
    if (allNow) mem.done = true;
    save();
    return { t, again: !fresh.length, itemDone: triviaOf(iid).every((x) => mem.heard.includes(x.tid)), complete };
  }

  // 使い先を押したときに、何を言うか: { use: アイテム（使えるとき）, need: 合うアイテム, wrong: 合わない選んだアイテム }
  function plan(tid) {
    const need = itemsFor(tid);
    if (mem.sel && need.includes(mem.sel)) return { use: mem.sel, need };
    const held = need.filter(has);
    if (mem.sel && !need.includes(mem.sel)) return { wrong: mem.sel, held, need };
    return { held, need };
  }
  const heardCount = () => (D ? D.trivia.filter((t) => mem.heard.includes(t.tid)).length : 0);
  const total = () => (D ? D.trivia.length : 0);

  // ---------------------------------------------------------------- アイテムの絵（ドット絵。12×12）
  const ART = {
    pick: ["....oooo....", "...oyyyyo...", "..oyyyyyyo..", "..oyyyyyyo..", "..oyyyyyyo..", "...oyyyyo...", "...oyyyyo...", "....oyyo....", "....oyyo....", ".....oo.....", "............", "............"],
    sixpence: ["............", "....oooo....", "...osssso...", "..osswwsso..", "..oswsswso..", "..osswwsso..", "..osssssso..", "...osssso...", "....oooo....", "............", "............", "............"],
    sticks: ["o.........o.", ".b.......b..", "..b.....b...", "...b...b....", "....b.b.....", ".....b......", "....b.b.....", "...b...b....", "..b.....b...", ".b.......b..", "b.........b.", "............"],
    memo: ["............", ".owwwwwwwo..", ".owkkkkkwo..", ".owwwwwwwo..", ".owkkkkwwo..", ".owwwwwwwo..", ".owkkkkkwo..", ".owwwwwwwo..", ".owwwwkkwo..", ".ooooooooo..", "............", "............"],
    key: ["............", "...ooo......", "..oyyyo.....", "..oy.yo.....", "..oyyyo.....", "...oyo......", "...oyo......", "...oyyo.....", "...oyo......", "...oyyo.....", "....o.......", "............"],
    cable: ["............", ".kk.........", "kkkk........", ".kk.........", "..k...kkk...", "..k..k...k..", "..k..k...k..", "...kk.....k.", "..........k.", "........sssk", "........sss.", "............"],
    staffpaper: [".wwwwwwwwww.", ".kkkkkkkkkk.", ".wwwwwwwwww.", ".kkkkkkkkkk.", ".wwwwwwwkww.", ".kkkkkkkkkk.", ".wwwwkwwkww.", ".kkkkkkkkkk.", ".wwwkkwwwww.", ".kkkkkkkkkk.", ".wwwwwwwwww.", "............"],
    bottleneck: ["....gg......", "....gg......", "...gggg.....", "...gwgg.....", "...gwgg.....", "...gggg.....", "...gwgg.....", "...gggg.....", "...gggg.....", "...gggg.....", "............", "............"],
    mute: ["............", ".....ss.....", "....ssss....", "....swss....", "...ssssss...", "...swssss...", "..ssssssss..", "..swssssss..", ".ssssssssss.", ".oooooooooo.", "............", "............"],
    needle: ["............", "..oooooo....", "..osssso....", "..osssso....", "..osssso....", "...osso.....", "....ss......", "....s.......", "....k.......", "............", "............", "............"],
    record: ["....kkkk....", "..kkkkkkkk..", ".kkkkkkkkkk.", ".kkkrrrrkkk.", "kkkrrrrrrkkk", "kkkrrwwrrkkk", "kkkrrwwrrkkk", "kkkrrrrrrkkk", ".kkkrrrrkkk.", ".kkkkkkkkkk.", "..kkkkkkkk..", "....kkkk...."],
    adapter45: ["............", "....yyyy....", "..yyyyyyyy..", "..yy.yy.yy..", ".yyyyyyyyyy.", ".yyyy..yyyy.", ".yyyy..yyyy.", ".yyyyyyyyyy.", "..yy.yy.yy..", "..yyyyyyyy..", "....yyyy....", "............"],
    dubplate: ["....ssss....", "..ssssssss..", ".sskkkkkkss.", ".skkkkkkkks.", "sskkkwwkkkss", "sskkwkkwkkss", "sskkwkkwkkss", "sskkkwwkkkss", ".skkkkkkkks.", ".sskkkkkkss.", "..ssssssss..", "....ssss...."],
    mic: ["...ssss.....", "..swswss....", "..ssssss....", "..swswss....", "...ssss.....", "....kk......", "....kk......", "....kk......", "....kk......", "...kkkk.....", "..kkkkkk....", "............"],
  };
  const PAL = { o: "#2b2219", y: "#f3a93b", s: "#c9ccd1", w: "#f8f6ee", b: "#a8743f", k: "#1d1d1d", g: "#3f9a5a", r: "#d8463c" };
  const artCache = new Map();
  function artURL(id, px = 4) {
    const k = `${id}:${px}`;
    if (artCache.has(k)) return artCache.get(k);
    const rows = ART[id] || ART.memo;
    const c = doc.createElement("canvas");
    c.width = 12 * px; c.height = 12 * px;
    const g = c.getContext("2d");
    if (!g) return "";
    rows.forEach((row, y) => [...row].forEach((ch, x) => { if (PAL[ch]) { g.fillStyle = PAL[ch]; g.fillRect(x * px, y * px, px, px); } }));
    const u = c.toDataURL();
    artCache.set(k, u);
    return u;
  }
  function artImg(id, px = 4, cls = "item-art") {
    const im = doc.createElement("img");
    im.className = cls;
    im.alt = "";
    im.src = artURL(id, px);
    im.width = 12 * px; im.height = 12 * px;
    return im;
  }

  // ---------------------------------------------------------------- 持ち物のボタンと、持ち物・トリビア帳
  const el = (tag, cls, text) => { const x = doc.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; };
  let btn = null, panel = null, tab = "items", confirmReset = false, onBoard = null;
  function ensureButton() {
    if (btn) return btn;
    btn = el("button", "items-open", "🎒 持ち物");
    btn.id = "items-open";
    btn.type = "button";
    btn.hidden = true;
    btn.setAttribute("aria-haspopup", "dialog");
    btn.addEventListener("click", (e) => { e.stopPropagation(); open(); });
    btn.addEventListener("pointerdown", (e) => e.stopPropagation());
    doc.body.append(btn);
    return btn;
  }
  // 持ち物のボタンを置く場所: 廊下・職員室は「？」の下、教室は「？」の上、音楽室・進路相談室は右下（ほかのボタンや顔に重ねない）
  function place() {
    ensureButton();
    const vis = (q) => { const x = doc.querySelector(q); return x && !x.hidden ? x : null; };
    const school = vis("#school"), career = vis("#career"), music = vis("#music");
    const ctx = school ? school.dataset.scene || "corridor" : career ? "career" : music ? "music" : "";
    btn.hidden = !ctx || (school && school.classList.contains("zooming"));
    btn.dataset.ctx = ctx;
    if (btn.hidden) return;
    const help = school && school.querySelector("#school-overlay > .tap-help");
    btn.style.left = btn.style.top = btn.style.right = btn.style.bottom = "";
    // 音楽室の部屋の絵の下では、ページの流れの中に置く（下の写真の上に重ねない）。ほかでは画面に固定
    const room = ctx === "music" && vis("#music-room");
    if (room) {
      let slot = doc.getElementById("items-slot-music");
      if (!slot) { slot = el("div", "items-slot"); slot.id = "items-slot-music"; }
      if (slot.previousElementSibling !== room) room.after(slot);
      if (btn.parentNode !== slot) slot.append(btn);
      btn.classList.add("inline");
      return;
    }
    if (btn.parentNode !== doc.body) doc.body.append(btn);
    btn.classList.remove("inline");
    // 廊下: ドアの名札は、画面を横に動かすとどこにでも来るので、名札の高さの帯に入らない所に置く（指示書 047）。
    // 「？」の右、学校の札の右、「？」の下の順に試し、名札の帯・ほかのボタン・札に重ならない最初の所
    if (help && ctx === "corridor") {
      const hr = help.getBoundingClientRect();
      if (hr.width) {
        const plates = [...school.querySelectorAll(".plate-label")].map((e) => e.getBoundingClientRect()).filter((r) => r.height);
        // 掲示は背が高いので帯にはせず、今見えている所だけよける
        const boards = [...school.querySelectorAll(".notice-board")].map((e) => e.getBoundingClientRect()).filter((r) => r.width && r.right > 0 && r.left < innerWidth);
        const band = plates.length ? { top: Math.min(...plates.map((r) => r.top)), bottom: Math.max(...plates.map((r) => r.bottom)) } : null;
        const sign = school.querySelector(".school-sign"), top = doc.getElementById("school-top");
        const sr = sign && sign.getBoundingClientRect();
        const w = btn.offsetWidth || 110, hgt = btn.offsetHeight || 40;
        const busy = [hr, sr, ...boards, ...(top ? [...top.querySelectorAll("button, .chip")].filter((e) => !e.hidden).map((e) => e.getBoundingClientRect()) : [])].filter((r) => r && r.width);
        const cands = [{ x: hr.right + 8, y: hr.top + hr.height / 2 - hgt / 2 }];
        if (sr && sr.width) cands.push({ x: sr.right + 8, y: sr.top + sr.height / 2 - hgt / 2 });
        cands.push({ x: hr.left, y: hr.bottom + 8 });
        // どこも名札や掲示にかかるときは、案内図のすぐ上の右
        const map = school.querySelector(".school-map");
        const mr = map && map.getBoundingClientRect();
        if (mr && mr.height) cands.push({ x: innerWidth - w - 10, y: mr.top - hgt - 8 });
        const ok = (c) => {
          const r = { left: c.x, top: c.y, right: c.x + w, bottom: c.y + hgt };
          if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) return false;
          if (band && r.top < band.bottom + 2 && r.bottom > band.top - 2) return false;
          return !busy.some((b) => r.left < b.right + 4 && r.right > b.left - 4 && r.top < b.bottom + 4 && r.bottom > b.top - 4);
        };
        const c = cands.find(ok) || cands[0];
        btn.style.left = `${Math.round(c.x)}px`; btn.style.top = `${Math.round(c.y)}px`;
        return;
      }
    }
    if (help && ctx === "staff") {
      const r = help.getBoundingClientRect();
      if (r.width) { btn.style.left = `${Math.round(r.left)}px`; btn.style.top = `${Math.round(r.bottom + 8)}px`; return; }
    }
    if (help && ctx === "classroom") {
      const r = help.getBoundingClientRect();
      if (r.width) { btn.style.left = `${Math.round(r.right + 8)}px`; btn.style.top = `${Math.round(r.top + r.height / 2 - 20)}px`; return; }
    }
    btn.style.right = "10px"; btn.style.bottom = "max(10px, env(safe-area-inset-bottom))";
  }
  setInterval(place, 400);

  function changed() {
    if (btn) btn.classList.toggle("has-sel", !!mem.sel);
    if (btn) btn.textContent = mem.sel && item(mem.sel) ? `🎒 ${item(mem.sel).name}` : "🎒 持ち物";
    if (panel && !panel.hidden) render();
    doc.dispatchEvent(new CustomEvent("items:changed"));
  }

  function open(which) {
    if (which) tab = which;
    if (!panel) {
      panel = el("div", "items-panel");
      panel.setAttribute("role", "dialog");
      panel.setAttribute("aria-label", "持ち物とトリビア帳");
      panel.addEventListener("pointerdown", (e) => e.stopPropagation());
      panel.addEventListener("click", (e) => e.stopPropagation());
      panel.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
      doc.body.append(panel);
    }
    confirmReset = false;
    panel.hidden = false;
    whenReady(render);
    render();
  }
  function close() { if (panel) panel.hidden = true; if (btn) btn.focus({ preventScroll: true }); }

  function render() {
    if (!panel) return;
    panel.replaceChildren();
    const head = el("div", "items-head");
    const tabs = el("div", "items-tabs");
    const M = window.Mystery, mys = !!(M && M.started());
    if (tab === "mystery" && !mys) tab = "items";
    const tabList = [["items", "持ち物"], ["book", `トリビア帳 ${heardCount()} / ${total()}`]];
    if (mys) tabList.push(["mystery", "謎解き"]); // 謎解き（指示書 042）を始めたら出る
    for (const [k, label] of tabList) {
      const b = el("button", `items-tab${tab === k ? " on" : ""}`, label);
      b.type = "button";
      b.dataset.tab = k;
      b.addEventListener("click", () => { tab = k; render(); });
      tabs.append(b);
    }
    const x = el("button", "items-close", "× 閉じる");
    x.type = "button";
    x.addEventListener("click", close);
    head.append(tabs, x);
    const body = el("div", "items-body");
    panel.append(head, body);
    if (!D) { body.append(el("p", "items-note", "読み込み中…")); return; }
    if (tab === "mystery") { M.renderTab(body, render); return; } // 謎解きは自分の「最初から」を持つ（041 とは別に消す）
    if (tab === "items") renderItems(body); else renderBook(body);
    const foot = el("div", "items-foot");
    if (!confirmReset) {
      const r = el("button", "items-reset", "最初からやり直す");
      r.type = "button";
      r.addEventListener("click", () => { confirmReset = true; render(); });
      foot.append(r);
    } else {
      foot.append(el("span", "items-note", "持ち物と聞いた話を全部消します。いいですか？"));
      const yes = el("button", "items-reset-yes", "消す"); yes.type = "button";
      yes.addEventListener("click", () => { mem.have = []; mem.heard = []; mem.sel = null; mem.taught = false; mem.done = false; confirmReset = false; save(); });
      const no = el("button", "items-reset-no", "やめる"); no.type = "button";
      no.addEventListener("click", () => { confirmReset = false; render(); });
      foot.append(yes, no);
    }
    panel.append(foot);
  }
  function renderItems(body) {
    body.append(el("p", "items-note", mem.have.length ? "アイテムを選んでから使い先を押しても使えます" : "廊下のものを押すと、アイテムが見つかることがあります"));
    const grid = el("div", "items-grid");
    for (const it of D.items) {
      const got = has(it.id);
      const done = got && triviaOf(it.id).length && triviaOf(it.id).every((t) => mem.heard.includes(t.tid));
      const card = el(got ? "button" : "div", `items-card${got ? "" : " missing"}${mem.sel === it.id ? " sel" : ""}${done ? " done" : ""}`);
      card.dataset.item = it.id;
      if (got) {
        card.type = "button";
        card.addEventListener("click", () => select(mem.sel === it.id ? null : it.id));
      }
      const im = artImg(it.id, 4);
      if (!got) im.classList.add("shadow");
      card.append(im);
      card.append(el("b", "", got ? it.name : "？"));
      card.append(el("small", "", got ? it.hint : `${it.where}で見つかる`));
      if (done) card.append(el("span", "items-done", "全部聞いた"));
      if (mem.sel === it.id) card.append(el("span", "items-selmark", "選んでいる"));
      grid.append(card);
    }
    body.append(grid);
  }
  function renderBook(body) {
    if (mem.done) body.append(el("p", "items-note items-complete", "全部のトリビアを聞きました。学校のすみずみまで、ありがとう"));
    for (const it of D.items) {
      const list = triviaOf(it.id);
      const sec = el("section", "book-sec");
      const h = el("h3", "");
      h.append(artImg(it.id, 2, "item-art small"), ` ${has(it.id) ? it.name : "？"}（${list.filter((t) => mem.heard.includes(t.tid)).length} / ${list.length}）`);
      sec.append(h);
      for (const t of list) {
        const heard = mem.heard.includes(t.tid);
        const row = el("div", `book-row${heard ? "" : " unknown"}`);
        row.dataset.tid = t.tid;
        if (!heard) { row.append(el("span", "", `？ ${has(it.id) ? it.name : "まだ見つけていないアイテム"}の話`)); sec.append(row); continue; }
        row.append(el("b", "", t.title), el("p", "", t.body));
        const meta = el("div", "book-meta");
        const a = el("a", "", "出典 ↗"); a.href = t.url; a.target = "_blank"; a.rel = "noopener";
        meta.append(el("small", "", `${t.name}${t.work ? `『${t.work}』` : ""}${t.year ? `（${t.year}年）` : ""}`), a);
        if (t.work) { const l = el("a", "book-listen", "▶ 聴く"); l.href = `https://music.youtube.com/search?q=${encodeURIComponent(`${t.work} ${t.name}`)}`; l.target = "_blank"; l.rel = "noopener"; meta.append(l); }
        if (onBoard) {
          const b = el("button", "book-board", "この人の黒板へ"); b.type = "button";
          b.addEventListener("click", () => { close(); onBoard(t.id); });
          meta.append(b);
        }
        row.append(meta);
        sec.append(row);
      }
      body.append(sec);
    }
  }

  // 謎解きの記録が変わったら、開いている持ち物も描き直す（mystery.js はこのあとに読み込まれる）
  setTimeout(function hook() { if (window.Mystery) window.Mystery.onChange(() => { if (panel && !panel.hidden && tab === "mystery") render(); }); else setTimeout(hook, 300); }, 0);

  window.Items = {
    ready, whenReady, item, target, has, give, select, sel: () => mem.sel, have: () => mem.have.slice(), itemsFor, targetsOf, triviaFor, plan,
    heardCount, total, artURL, artImg, open, close, setBoard(fn) { onBoard = fn; },
    data: () => D, _mem: () => JSON.parse(JSON.stringify(mem)), _place: place,
  };
})();
