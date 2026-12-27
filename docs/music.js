/* 音楽室（指示書 010）
 *
 * 楽器ごとの名手の年表への入り口。グランドピアノ、ドラムセット、ギターとベースのスタンド、マイク、管楽器の棚が並ぶ部屋。
 * - 楽器（絵の上の枠、または下のボタン）を押すと、その楽器の名手の年表（#/music/<楽器>/）が開く
 * - 壁には、作曲家の肖像画の代わりに、名手の写真（今ある顔写真）を並べる。押すとその人の年表へ
 * - 名手のデータがまだない楽器は「準備中」（データを作り直すと出る）
 * 名手の一覧は data/canon_players.csv、楽器の印は scripts/build.py が graph.json の inst に付ける。
 */
(function () {
  "use strict";
  const doc = document;
  let ctx = null, built = false;

  const h = (tag, props = {}, ...kids) => {
    const e = doc.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "class") e.className = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v);
    }
    for (const c of kids.flat(Infinity)) if (c != null && c !== false) e.append(c);
    return e;
  };
  const note = (t, sec) => { if (window.Touch) window.Touch.note(t, sec); };

  // ---------------------------------------------------------------- 部屋の絵（半ドット。1目 = 2px）
  const W = 240, HH = 150, S = 2;
  // 楽器の置き場所（絵の目で x, y, 幅, 高さ, 名札を上下のどちらに付けるか）。押せる枠もここに置く。
  // 右の4つは間が狭いので、名札を上と下に互い違いに付けて重ならないようにする
  const SPOTS = {
    keys: [6, 62, 76, 66, "down"],
    drums: [88, 56, 64, 64, "down"],
    vocal: [152, 52, 20, 80, "up"],
    guitar: [173, 58, 18, 70, "down"],
    bass: [192, 50, 18, 78, "up"],
    wind: [212, 40, 26, 64, "down"],
  };
  // 壁の写真の額（6つ。楽器ごとにいちばん大事な人を1人）
  const BOX = [62, 128, 22, 18]; // 謎解きの小さな箱（指示書 042）
  const LOCKER = [196, 131, 40, 17]; // 謎解き 第2章の譜面ロッカー（指示書 065。第1章で使っていない場所）
  const FRAMES = [[8, 10], [34, 10], [60, 10], [160, 10], [186, 10], [212, 10]];
  const FR = 20;

  function draw(cv) {
    const g = cv.getContext("2d");
    g.imageSmoothingEnabled = false;
    g.setTransform(S, 0, 0, S, 0, 0);
    const R = (x, y, w, hh, c) => { g.fillStyle = c; g.fillRect(x, y, w, hh); };
    const ell = (cx, cy, rx, ry, c) => { g.fillStyle = c; for (let y = -ry; y <= ry; y++) { const w = Math.round(rx * Math.sqrt(1 - (y / ry) ** 2)); g.fillRect(Math.round(cx - w), Math.round(cy + y), w * 2, 1); } };
    // 壁と床
    R(0, 0, W, 92, "#e9e1c8"); R(0, 0, W, 3, "#cfc6ae");
    for (let x = 0; x < W; x += 24) R(x, 3, 1, 89, "#e1d8bc"); // 壁の板の継ぎ目
    R(0, 86, W, 6, "#8a6038"); R(0, 86, W, 1, "#a87a4a");
    R(0, 92, W, HH - 92, "#b07a44");
    for (let y = 96; y < HH; y += 8) R(0, y, W, 1, "#9a6a3a");
    for (let y = 92, k = 0; y < HH; y += 8, k++) for (let x = (k % 2) * 20; x < W; x += 40) R(x, y, 1, 8, "#9a6a3a");
    // 黒板（五線譜）
    R(86, 8, 68, 36, "#6b4a2b"); R(88, 10, 64, 32, "#2d5a40");
    for (let k = 0; k < 5; k++) R(92, 16 + k * 4, 56, 1, "#cfe0d0");
    R(96, 13, 3, 3, "#f4f1e6"); R(97, 13, 1, 14, "#f4f1e6"); // ト音記号のかわりの音符
    for (const [x, y] of [[108, 24], [118, 20], [128, 26], [138, 18]]) { ell(x, y, 2, 1, "#f4f1e6"); R(x + 1, y - 7, 1, 7, "#f4f1e6"); }
    R(88, 42, 64, 3, "#8a6038");
    // 額（写真は DOM で重ねる）
    for (const [x, y] of FRAMES) { R(x - 2, y - 2, FR + 4, FR + 4, "#8a5a2a"); R(x - 1, y - 1, FR + 2, FR + 2, "#c99a4a"); R(x, y, FR, FR, "#d8cfb4"); }
    // グランドピアノ（鍵盤）
    R(10, 70, 66, 22, "#141414"); ell(62, 81, 18, 11, "#141414"); R(12, 66, 50, 4, "#1e1e1e");
    R(14, 63, 44, 2, "#2a2a2a"); // ふた
    for (let k = 0; k < 6; k++) R(16 + k * 7, 52 + k, 1, 12 - k, "#2a2a2a"); // ふたの支え
    R(10, 92, 50, 7, "#f4f1e6"); for (let x = 12; x < 60; x += 4) R(x, 92, 1, 7, "#9a9a9a");
    for (let x = 13; x < 58; x += 8) { R(x, 92, 2, 4, "#141414"); R(x + 4, 92, 2, 4, "#141414"); }
    R(10, 99, 52, 3, "#141414");
    for (const lx of [14, 54, 70]) R(lx, 92, 4, 30, "#141414");
    R(64, 84, 6, 2, "#3a3a3a");
    // 椅子
    R(22, 108, 22, 4, "#3a2716"); R(24, 112, 2, 12, "#3a2716"); R(40, 112, 2, 12, "#3a2716");
    // ドラムセット
    R(96, 64, 1, 50, "#9a9a9a"); ell(96, 64, 9, 2, "#e2b84a"); // 左のシンバル
    R(146, 60, 1, 54, "#9a9a9a"); ell(146, 60, 10, 2, "#e2b84a"); // 右のシンバル
    ell(120, 102, 15, 14, "#c0392b"); ell(120, 102, 12, 11, "#f4f1e6"); ell(120, 102, 4, 3, "#c0392b"); // バスドラム
    ell(110, 84, 7, 5, "#c0392b"); ell(110, 82, 6, 2, "#f4f1e6"); // タム
    ell(131, 84, 7, 5, "#c0392b"); ell(131, 82, 6, 2, "#f4f1e6");
    ell(101, 100, 7, 4, "#9aa0a6"); ell(101, 98, 6, 2, "#f4f1e6"); R(100, 104, 1, 14, "#777"); // スネア
    ell(142, 102, 7, 8, "#c0392b"); ell(142, 96, 6, 2, "#f4f1e6"); // フロアタム
    R(118, 116, 4, 3, "#555");
    // マイク（ボーカル）
    R(161, 64, 2, 62, "#5a5a5a"); R(155, 125, 14, 3, "#3a3a3a");
    ell(162, 60, 3, 5, "#2b2b2b"); ell(162, 58, 2, 3, "#9a9a9a");
    // ギター（赤）
    R(180, 62, 3, 40, "#5a3a1a"); R(179, 60, 5, 4, "#2b2219");
    ell(181, 108, 7, 6, "#d8402e"); ell(181, 116, 8, 7, "#d8402e"); ell(181, 110, 2, 2, "#2b2219");
    R(178, 112, 7, 1, "#f4f1e6");
    R(176, 122, 11, 4, "#3a3a3a"); // スタンド
    // ベース（青。ネックが長い）
    R(200, 52, 3, 50, "#5a3a1a"); R(199, 50, 5, 4, "#2b2219");
    ell(201, 108, 7, 6, "#2f6fd0"); ell(201, 117, 8, 8, "#2f6fd0");
    R(198, 112, 7, 1, "#f4f1e6");
    R(196, 124, 11, 4, "#3a3a3a");
    // 管楽器の棚（サックスとトランペット）
    R(212, 44, 26, 2, "#6b4a2b"); R(212, 72, 26, 2, "#6b4a2b"); R(212, 100, 26, 2, "#6b4a2b"); R(212, 44, 2, 58, "#6b4a2b"); R(236, 44, 2, 58, "#6b4a2b");
    R(219, 50, 3, 18, "#e2b84a"); ell(223, 68, 4, 3, "#e2b84a"); R(222, 48, 5, 2, "#e2b84a"); // サックス
    for (let k = 0; k < 4; k++) R(220, 53 + k * 4, 1, 1, "#8a6a20");
    R(216, 86, 16, 3, "#e2b84a"); ell(232, 87, 3, 5, "#e2b84a"); R(220, 84, 2, 2, "#c99a3a"); R(224, 84, 2, 2, "#c99a3a"); // トランペット
    // 床の影
    g.fillStyle = "rgba(0,0,0,.12)"; g.fillRect(6, 124, 76, 4); g.fillRect(92, 116, 60, 4);
  }

  // ---------------------------------------------------------------- 画面
  function build() {
    const root = doc.getElementById("music");
    if (!root) return null;
    if (built) return root;
    built = true;
    const back = h("button", { class: "chip music-back", "data-tip": "廊下へ戻る", onclick: () => ctx.back() }, "← 廊下");
    root.append(
      h("header", { class: "music-head" }, back,
        h("div", { class: "music-mast" }, h("h1", {}, "音楽室"), h("p", {}, "楽器を押すと、その楽器の名手の年表が開きます"))),
      h("div", { class: "music-room", id: "music-room" }, h("canvas", { id: "music-canvas", width: W * S, height: HH * S, "aria-hidden": "true" })),
      h("p", { class: "music-notice", id: "music-notice", role: "status" }),
      h("div", { class: "music-list", id: "music-list", role: "group", "aria-label": "楽器" }),
      h("section", { class: "music-wall", id: "music-wall" }));
    draw(doc.getElementById("music-canvas"));
    return root;
  }

  const pct = (v, all) => `${((v / all) * 100).toFixed(2)}%`;
  function open(inst, id) {
    const c = ctx.counts()[inst] || 0;
    const name = ctx.insts.find((x) => x[0] === inst)[1];
    if (!c) {
      note(`${name}の名手は準備中です`, 2.4);
      const n = doc.getElementById("music-notice");
      if (n) n.textContent = `${name}の名手は、まだデータがありません（準備中）。データを作り直すと出ます。`;
      return;
    }
    note(`${name}の名手の年表を開きます`);
    ctx.open(inst, id);
  }

  function fill(waiting) {
    const counts = ctx.counts();
    const room = doc.getElementById("music-room");
    for (const e of room.querySelectorAll(".music-spot, .music-frame")) e.remove();
    // 絵の上の楽器
    for (const [id, name] of ctx.insts) {
      const [x, y, w, hh, side] = SPOTS[id];
      const n = counts[id] || 0;
      const b = h("button", { class: `music-spot${n ? "" : " wait"}`, "data-inst": id, "aria-label": n ? `${name}の名手の年表を開く（${n}人）` : `${name}（準備中）`,
        "data-tip": n ? `${name}: 名手の年表を開く` : `${name}: 準備中`, onclick: () => open(id) },
        h("span", { class: `music-plate ${side}` }, name)); // 準備中は名札を点線にする（字は下のボタンに）
      b.style.left = pct(x, W); b.style.top = pct(y, HH); b.style.width = pct(w, W); b.style.height = pct(hh, HH);
      room.append(b);
    }
    // 壁の額: 楽器ごとに、いちばん大事な名手
    ctx.insts.forEach(([id, name], i) => {
      const p = ctx.players(id, 1)[0];
      if (!p) return;
      const [x, y] = FRAMES[i];
      const f = h("button", { class: "music-frame", "aria-label": `${ctx.dispName(p)}（${name}）の年表を開く`, "data-tip": `${ctx.dispName(p)}（${name}）`,
        onclick: () => open(id, p.id) }, ctx.miniFace(p, 40));
      f.style.left = pct(x, W); f.style.top = pct(y, HH); f.style.width = pct(FR, W); f.style.height = pct(FR, HH);
      const face = f.firstChild;
      face.style.width = "100%"; face.style.height = "100%";
      // 写真の大きさを額に合わせ直す（miniFace は px で作るので、置いたあとの大きさで作り直す）
      room.append(f);
      requestAnimationFrame(() => {
        const s = Math.round(f.clientWidth);
        if (s > 0) { const nf = ctx.miniFace(p, s); f.replaceChildren(nf); }
      });
    });
    // 謎解き（指示書 042）: ピアノの足もとの、鍵のかかった小さな箱（謎解きを始めてから出る）
    for (const e of room.querySelectorAll(".music-mbox")) e.remove();
    const M = window.Mystery;
    if (M && M.spotLive("music:box")) {
      const b = h("button", { class: `music-mbox${M.solved("box") ? " open" : ""}`, "aria-label": "鍵のかかった小さな箱を調べる", "data-tip": "小さな箱: 調べる", onclick: (e) => { e.stopPropagation(); M.open("box"); } });
      const [x, y, w, hh] = BOX;
      b.style.left = pct(x, W); b.style.top = pct(y, HH); b.style.width = pct(w, W); b.style.height = pct(hh, HH);
      room.append(b);
    }
    // 謎解き 第2章（指示書 065）: 床の譜面ロッカー（第2章を始めてから出る）
    for (const e of room.querySelectorAll(".music-locker")) e.remove();
    if (M && M.spotLive("music:locker")) {
      const done = !!(window.Mystery2 && window.Mystery2.solved("locker"));
      const b = h("button", { class: `music-locker${done ? " open" : ""}`, "aria-label": "譜面ロッカーを調べる", "data-tip": "譜面ロッカー: 調べる", onclick: (e) => { e.stopPropagation(); M.open("locker"); } });
      const [x, y, w, hh] = LOCKER;
      b.style.left = pct(x, W); b.style.top = pct(y, HH); b.style.width = pct(w, W); b.style.height = pct(hh, HH);
      room.append(b);
    }
    // 下のボタン
    const list = doc.getElementById("music-list");
    list.replaceChildren(...ctx.insts.map(([id, name]) => {
      const n = counts[id] || 0;
      return h("button", { class: `music-btn${n ? "" : " wait"}`, "data-inst": id, "data-tip": n ? `${name}の名手の年表を開く` : `${name}は準備中`, onclick: () => open(id) },
        n ? `${name} →` : name, h("small", {}, n ? `${n}人` : "準備中"));
    }));
    // 壁の写真（楽器ごとに8人まで）
    const wall = doc.getElementById("music-wall");
    const rows = [];
    for (const [id, name] of ctx.insts) {
      const ps = ctx.players(id, 8);
      if (!ps.length) continue;
      rows.push(h("h3", {}, `${name}の名手`), h("div", { class: "music-row" }, ps.map((p) => h("button", { class: "music-person", "data-id": p.id,
        "data-tip": `${ctx.dispName(p)}を${name}の年表の真ん中にする`, onclick: () => open(id, p.id) }, ctx.miniFace(p, 58), h("span", {}, ctx.dispName(p))))));
    }
    wall.replaceChildren(h("h2", {}, "壁の写真"),
      h("p", { class: "music-wall-note" }, rows.length ? "作曲家の肖像画のかわりに、楽器の名手の写真を貼りました。押すと、その人の年表へ。" : "名手のデータを作り直すと、ここに写真が並びます（準備中）。"),
      ...rows);
    const notice = doc.getElementById("music-notice");
    const wn = waiting && ctx.insts.find((x) => x[0] === waiting);
    notice.textContent = wn ? `${wn[1]}の名手は、まだデータがありません（準備中）。データを作り直すと出ます。` : "";
    syncMarks();
  }

  // 押せるものの目印（docs/touch.js。指示書 023）
  function syncMarks(glow = false) {
    if (!window.Touch) return;
    const room = doc.getElementById("music-room");
    const rb = room.getBoundingClientRect();
    const items = [...room.querySelectorAll(".music-spot:not(.wait)")].map((b) => {
      const r = b.getBoundingClientRect();
      return { id: b.dataset.inst, kind: "go", name: b.querySelector(".music-plate").textContent, verb: "名手の年表を開く",
        box: { x: r.left - rb.left, y: r.top - rb.top, w: r.width, h: r.height } };
    });
    const mb = room.querySelector(".music-mbox");
    if (mb) { const r = mb.getBoundingClientRect(); items.push({ id: "mbox", kind: "go", name: "小さな箱", verb: "調べる", box: { x: r.left - rb.left, y: r.top - rb.top, w: r.width, h: r.height } }); }
    const avoid = [...room.querySelectorAll(".music-plate, .music-frame")].map((b) => {
      const r = b.getBoundingClientRect();
      return { x: r.left - rb.left, y: r.top - rb.top, w: r.width, h: r.height };
    });
    window.Touch.sync(room, items, { avoid, glow, seq: glow });
  }

  window.Music = {
    init(c) {
      ctx = c;
      if (window.Mystery) window.Mystery.onChange(() => { const r = doc.getElementById("music"); if (r && !r.hidden && built) fill(); });
      window.addEventListener("resize", () => { const r = doc.getElementById("music"); if (r && !r.hidden) syncMarks(); });
    },
    show({ waiting } = {}) {
      const root = build();
      if (!root) return;
      root.hidden = false;
      window.scrollTo(0, 0);
      fill(waiting);
      requestAnimationFrame(() => syncMarks());
      if (window.Touch) {
        window.Touch.helpButton(doc.getElementById("music-room"), () => { syncMarks(true); setTimeout(() => syncMarks(), 3000); });
        if (!window.Touch.tourDone("music")) { window.Touch.markTour("music"); syncMarks(true); setTimeout(() => syncMarks(), 3000); }
      }
    },
    hide() { const r = doc.getElementById("music"); if (r) r.hidden = true; },
    _spots: SPOTS,
  };
})();
