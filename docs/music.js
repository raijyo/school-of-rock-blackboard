/* 音楽室（指示書 010）
 *
 * 楽器ごとの名手の年表への入り口。グランドピアノ、ドラムセット、ギターとベースのスタンド、マイク、管楽器の棚が並ぶ部屋。
 * - 楽器（絵の上の枠、または下のボタン）を押すと、その楽器の名手の年表（#/music/<楽器>/）が開く
 * - 壁には、作曲家の肖像画の代わりに、名手の写真（今ある顔写真）を並べる。押すとその人の年表へ
 * - 名手のデータがまだない楽器は「準備中」（データを作り直すと出る）
 * 名手の一覧は data/canon_players.csv、楽器の印は scripts/build.py が graph.json の inst に付ける。
 * 部屋の絵は点の絵（指示書 081）。校長室と同じ部品（docs/pixel.js）で描き、動かない物は一度だけ描いて使い回す。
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

  // ---------------------------------------------------------------- 部屋の絵（点の絵。指示書 081 で細かくした）
  // 置き方は2つ: 横長（画面の幅 900px 以上）480×270、縦長（スマホなど）270×240。1点 = canvas の1目。
  // 押せる枠・名札（真ん中の点）・壁の額・謎解きの物の場所は、置き方ごとに絵の点で決める（[x, y, 幅, 高さ]）。
  // 明かりは左上（部屋の外の窓）から差しこむ1本の光。影はどれも右下へ落ちる。
  const { pen, hash, keyboard, layer } = window.Pixel;
  const LAYOUT = {
    wide: {
      id: "wide", w: 480, h: 270, F: 196, FR: 32,
      frames: [[24, 12], [70, 12], [116, 12], [332, 12], [378, 12], [424, 12]],
      board: { x: 180, y: 12, w: 120, h: 58 },
      piano: { x: 10, w: 140 }, drums: { cx: 212, s: 1 }, mic: { x: 287, h: 96 }, guitar: { x: 321 }, bass: { x: 360 },
      wind: { x: 386, y: 58, w: 86, rows: 3, floor: true },
      spots: { keys: [6, 92, 146, 104], drums: [154, 96, 116, 104], vocal: [272, 98, 30, 102], guitar: [304, 78, 34, 122], bass: [340, 46, 40, 154], wind: [384, 54, 90, 146] },
      plates: { keys: [56, 212], drums: [212, 212], vocal: [287, 236], guitar: [321, 212], bass: [360, 236], wind: [428, 206] },
      box: [94, 202, 32, 30], locker: [404, 228, 64, 30],
      beam: [[0, 36], [0, 110], [196, 270], [330, 270]],
    },
    tall: {
      id: "tall", w: 270, h: 240, F: 192, FR: 38,
      frames: [[6, 4], [50, 4], [94, 4], [138, 4], [182, 4], [226, 4]],
      board: { x: 8, y: 46, w: 104, h: 40 },
      piano: { x: 4, w: 78 }, drums: { cx: 117, s: 0.72 }, mic: { x: 171, h: 76 }, guitar: { x: 209 }, bass: { x: 249 },
      wind: { x: 122, y: 44, w: 70, rows: 2, floor: false, h: 44 }, // 棚の下に名札の場所を空ける（指示書 083）
      spots: { keys: [2, 108, 80, 80], drums: [82, 112, 70, 86], vocal: [152, 112, 38, 86], guitar: [190, 74, 39, 124], bass: [229, 42, 39, 156], wind: [122, 44, 66, 60] },
      plates: { keys: [22, 208], drums: [117, 212], vocal: [171, 120], guitar: [209, 92], bass: [249, 72], wind: [155, 96] },
      box: [44, 198, 38, 40], locker: [190, 201, 78, 38],
      beam: [[0, 44], [0, 104], [120, 240], [200, 240]],
    },
  };
  const wideNow = () => !!(window.matchMedia && window.matchMedia("(min-width: 900px)").matches);
  let LAY = LAYOUT.tall;
  const reduce = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);

  const INK = { black: "#151515", blackHi: "#2e2e2e", blackRim: "#4a4a4a", gold: "#e2b84a", goldHi: "#f6dc8a", goldLo: "#a8842a", silver: "#d4d8dc", silverLo: "#8a9096", red: "#c0392b", redLo: "#8a1f1a", head: "#f1ece0" };

  // グランドピアノ: 開いたふた（とつっかえ棒）、中の金の板と弦、手前の鍵盤（黒鍵は2つと3つ）、譜面台、3本の脚、ペダル、いす
  function piano(pn, x0, w, F) {
    const { R, P, O, Ln } = pn;
    const hs = Math.max(0.72, w / 140), d = Math.round(10 * hs), rh = Math.round(11 * hs), cy = F - Math.round(46 * hs), kw = Math.round(w * 0.34);
    // 脚とペダル
    for (const lx of [x0 + 5, x0 + Math.round(w * 0.55), x0 + w - 12]) { P([[lx, cy + rh], [lx + 6, cy + rh], [lx + 5, F - 2], [lx + 1, F - 2]], INK.black); R(lx + 1, cy + rh, 1, F - cy - rh - 3, INK.blackHi); O(lx + 3, F - 1, 2.5, 1.5, INK.goldLo); }
    const ly = x0 + Math.round(kw * 0.62);
    R(ly - 4, cy + rh, 2, F - cy - rh - 4, INK.black); R(ly + 3, cy + rh, 2, F - cy - rh - 4, INK.black); R(ly - 4, F - 6, 9, 2, INK.black);
    for (let k = 0; k < 3; k++) R(ly - 5 + k * 4, F - 4, 3, 2, INK.gold);
    // ふた（奥の辺を軸に、斜めに開く）とつっかえ棒
    const bx0 = x0 + kw - 2, bx1 = x0 + w - 4, by = cy - d;
    P([[bx0, by], [bx1, by + 2], [bx1 - Math.round(26 * hs), by - Math.round(34 * hs)], [bx0 + Math.round(8 * hs), by - Math.round(24 * hs)]], INK.black);
    P([[bx0 + 3, by - 2], [bx1 - 6, by], [bx1 - Math.round(28 * hs), by - Math.round(30 * hs)], [bx0 + Math.round(10 * hs), by - Math.round(21 * hs)]], "#1f1f1f");
    Ln(bx0 + 4, by - 3, bx1 - Math.round(28 * hs), by - Math.round(31 * hs), "rgba(255,255,255,.18)"); // ふたの照り
    Ln(x0 + Math.round(w * 0.66), cy - 2, x0 + Math.round(w * 0.7), by - Math.round(22 * hs), "#5a5a5a"); // つっかえ棒
    // 中: 金の板と弦（右へ行くほど短くなる）
    P([[bx0, cy], [bx1 + 2, cy], [bx1 - 4, by + 2], [bx0, by]], "#b8902a");
    for (let k = 0; k < Math.floor((bx1 - bx0) / 3); k++) { const xx = bx0 + 2 + k * 3; Ln(xx, by + 1, xx + 2, cy - 1, k % 4 ? "#e8d8a8" : "#8a6a20"); }
    for (const fx of [bx0 + Math.round((bx1 - bx0) * 0.35), bx0 + Math.round((bx1 - bx0) * 0.7)]) O(fx, by + d / 2, 2, 2, "#8a6a20"); // 板の穴
    // 側板（手前の黒い縁）。右の端は丸い
    R(x0, cy, w - 6, rh, INK.black); O(x0 + w - 6, cy + rh / 2, 6, rh / 2, INK.black);
    R(x0, cy, w - 4, 1, INK.blackRim); R(x0 + 2, cy + rh - 2, w - 10, 1, INK.blackHi);
    R(x0 + 8, cy + 3, w - 30, 1, "rgba(255,255,255,.10)");
    // 鍵盤（手前の左）と譜面台
    R(x0, by - 1, kw, d + 1, "#0e0e0e");
    R(x0 + 2, by - 7 - Math.round(4 * hs), kw - 6, 6 + Math.round(2 * hs), "#1a1a1a"); R(x0 + 3, by - 6 - Math.round(4 * hs), kw - 8, 1, INK.blackRim); // 譜面台
    R(x0 + 6, by - 6 - Math.round(4 * hs), 8, 5, "#f4f1e6"); R(x0 + 15, by - 6 - Math.round(4 * hs), 8, 5, "#ece6d4"); for (let k = 0; k < 3; k++) R(x0 + 7, by - 5 - Math.round(4 * hs) + k + k, 6, 1, "#9a968c"); // 開いた譜面
    const nk = Math.floor((kw - 4) / 3);
    keyboard(R, x0 + 2, cy - Math.round(6 * hs), nk, 3, Math.round(6 * hs), "#f4f1e6", "#141414", Math.round(4 * hs));
    R(x0 + 1, cy - 1, kw - 2, 2, "#0e0e0e");
    // いす（手前。足は床より少し手前）
    const sx = x0 + Math.round(kw * 0.08), sw = Math.round(kw * 0.8);
    R(sx, F - Math.round(16 * hs), sw, 4, "#1c1c1c"); R(sx, F - Math.round(16 * hs), sw, 1, "#3a3a3a"); R(sx + 1, F - Math.round(12 * hs), sw - 2, 2, "#2a1a10");
    for (const lx of [sx + 1, sx + sw - 3]) R(lx, F - Math.round(12 * hs), 2, Math.round(12 * hs) + 6, "#1c1c1c");
  }

  // ドラムセット（静かな部分）: 大太鼓、タム2つ、床のタム、小太鼓、ハイハット、シンバル2枚のスタンド（シンバルの皿は毎コマ）
  function drumsSpots(cx, s, F) {
    return { crash: [cx - 30 * s, F - 86 * s, 14 * s], ride: [cx + 44 * s, F - 76 * s, 15 * s] };
  }
  function drums(pn, cx, s, F) {
    const { R, P, O, Ln } = pn;
    const r = Math.round(24 * s), cy = F - r - 1;
    const stand = (x, top) => { Ln(x, top, x, F - 6 * s, "#9a9a9a"); Ln(x, F - 6 * s, x - 7 * s, F, "#7a7a7a"); Ln(x, F - 6 * s, x + 7 * s, F, "#7a7a7a"); };
    const cs = drumsSpots(cx, s, F);
    stand(cs.crash[0], cs.crash[1]); stand(cs.ride[0], cs.ride[1]);
    // ハイハット（左のはし。2枚重ね）
    const hx = Math.round(cx - 54 * s), hy = Math.round(F - 60 * s);
    stand(hx, hy); O(hx, hy, 11 * s, 2, INK.goldLo); O(hx, hy - 2, 11 * s, 2, INK.gold); R(hx - 1, hy - 4, 2, 2, "#5a5a5a");
    // 小太鼓（銀の胴）
    const sx = Math.round(cx - 34 * s), sy = Math.round(F - 40 * s), srx = Math.round(10 * s), sh = Math.max(4, Math.round(7 * s));
    Ln(sx, sy + sh, sx - 6 * s, F, "#7a7a7a"); Ln(sx, sy + sh, sx + 6 * s, F, "#7a7a7a");
    R(sx - srx, sy, srx * 2, sh, "#a8aeb4"); for (let k = -srx + 2; k < srx; k += 3) R(sx + k, sy, 1, sh, "#d8dce0"); O(sx, sy + sh, srx, 2, "#8a9096"); O(sx, sy, srx, 2.5, INK.head);
    // 大太鼓（赤い胴、白い皮、縁の金具）
    O(cx, cy, r + 1, r + 1, INK.redLo); O(cx, cy, r, r, INK.red); O(cx, cy, r - 2, r - 2, "#d8d0c0"); O(cx, cy, r - 4, r - 4, INK.head);
    O(cx, cy, r - 9, r - 9, INK.red); O(cx, cy, r - 11, r - 11, INK.head); O(cx - r * 0.3, cy - r * 0.35, r * 0.25, r * 0.18, "rgba(255,255,255,.5)");
    for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; R(cx + Math.cos(a) * (r - 1) - 1, cy + Math.sin(a) * (r - 1) - 1, 2, 2, "#c9c4b0"); }
    Ln(cx - r * 0.7, cy + r * 0.55, cx - r - 4 * s, F, "#9a9a9a"); Ln(cx + r * 0.7, cy + r * 0.55, cx + r + 4 * s, F, "#9a9a9a"); // 足
    R(cx - 3, F - 4, 6, 4, "#3a3a3a"); // ペダル
    // タム2つ（大太鼓の上）
    for (const [tx, ty] of [[cx - 12 * s, F - r * 2 - 10 * s], [cx + 12 * s, F - r * 2 - 12 * s]]) {
      const rx = Math.round(9 * s), th = Math.max(5, Math.round(9 * s));
      Ln(tx, ty + th, cx, F - r * 2 + 2, "#9a9a9a");
      R(tx - rx, ty, rx * 2, th, INK.red); R(tx - rx, ty, 2, th, "#d65040"); O(tx, ty + th, rx, 2, INK.redLo); O(tx, ty, rx, 2.5, INK.head); R(tx - rx, ty + th - 2, rx * 2, 1, "#c9c4b0");
    }
    // 床のタム（右。3本の脚）
    const fx = Math.round(cx + 38 * s), fy = Math.round(F - 36 * s), frx = Math.round(11 * s), fh = Math.round(22 * s);
    for (const dx of [-frx, frx]) Ln(fx + dx, fy + fh - 4, fx + dx * 1.3, F, "#9a9a9a");
    R(fx - frx, fy, frx * 2, fh, INK.red); R(fx - frx, fy, 2, fh, "#d65040"); R(fx - frx, fy + 2, frx * 2, 1, "#c9c4b0"); R(fx - frx, fy + fh - 3, frx * 2, 1, "#c9c4b0"); O(fx, fy + fh, frx, 2, INK.redLo); O(fx, fy, frx, 3, INK.head);
  }
  // シンバルの皿（かすかにゆれる）
  function cymbals(g, pn, cx, s, F, t) {
    const cs = drumsSpots(cx, s, F);
    [["crash", 0], ["ride", 1.7]].forEach(([k, ph]) => {
      const [x, y, rx] = cs[k];
      const a = t == null ? 0 : Math.sin(t / 650 + ph) * 0.045;
      g.save(); g.translate(Math.round(x), Math.round(y)); g.rotate(a);
      pn.O(0, 1, rx, 2.2, INK.goldLo); pn.O(0, 0, rx, 2.2, INK.gold); pn.O(-rx * 0.35, -0.5, rx * 0.35, 0.8, INK.goldHi); pn.R(-1, -2, 2, 2, "#8a6a20");
      g.restore();
    });
  }

  // マイク（網目のある頭、スタンド、床にのびるコード）
  function mic(pn, x, F, h) {
    const { R, P, O, Ln } = pn;
    O(x, F - 1, 9, 2.5, "#2a2a2a"); O(x, F - 2, 7, 1.5, "#4a4a4a");
    R(x - 1, F - h + 18, 2, h - 19, "#5a5a5a"); R(x - 1, F - h + 18, 1, h - 19, "#8a8a8a"); R(x - 2, F - Math.round(h * 0.45), 4, 3, "#3a3a3a"); // 竿とつまみ
    R(x - 2, F - h + 16, 4, 3, "#2a2a2a"); // 留め具
    P([[x - 2, F - h + 16], [x + 2, F - h + 16], [x + 3, F - h + 6], [x - 3, F - h + 6]], "#2b2b2b"); R(x - 2, F - h + 13, 4, 1, "#6a6a6a"); // 柄
    const hy = F - h + 1;
    O(x, hy, 5, 6, "#4a4a4a"); O(x, hy, 4, 5, "#6a6a6a");
    for (let yy = -4; yy <= 4; yy++) for (let xx = -3; xx <= 3; xx++) if ((xx + yy) % 2 === 0 && xx * xx / 12 + yy * yy / 22 < 1) R(x + xx, hy + yy, 1, 1, "#3a3a3a"); // 網目
    R(x - 4, hy + 1, 8, 1, "#9a9a9a"); O(x - 2, hy - 3, 1, 1.4, "#c9c9c9");
    // コード: 柄の下から竿にそって床へ、床で右に曲がる
    Ln(x + 2, F - h + 14, x + 3, F - h + 30, "#1a1a1a"); Ln(x + 3, F - h + 30, x + 2, F - 8, "#1a1a1a"); Ln(x + 2, F - 8, x + 6, F - 1, "#1a1a1a");
    Ln(x + 6, F - 1, x + 16, F + 3, "#1a1a1a"); Ln(x + 16, F + 3, x + 10, F + 7, "#1a1a1a"); Ln(x + 10, F + 7, x + 22, F + 8, "#1a1a1a");
  }

  // 管楽器（形で分かるように）: トランペット、サックス、トロンボーン、フルート、クラリネット
  function trumpet(pn, x, y) { // y は下の線
    const { R, P, O } = pn;
    R(x, y - 6, 22, 2, INK.gold); R(x, y - 6, 22, 1, INK.goldHi); R(x + 4, y - 2, 14, 2, INK.gold); R(x + 3, y - 6, 2, 6, INK.gold); // 管とまがり
    for (let k = 0; k < 3; k++) { R(x + 9 + k * 3, y - 10, 2, 9, INK.goldLo); R(x + 9 + k * 3, y - 11, 2, 1, INK.silver); } // ピストン3つ
    P([[x + 22, y - 7], [x + 28, y - 11], [x + 28, y], [x + 22, y - 4]], INK.gold); R(x + 27, y - 11, 1, 11, INK.goldHi); // 朝顔
    R(x - 3, y - 6, 3, 1, INK.silver); // マウスピース
  }
  function sax(pn, x, y, k = 1) { // y は下の線、k は大きさ
    const { R, P, O, Ln } = pn;
    const H = Math.round(30 * k);
    Ln(x - 4, y - H, x + 1, y - H - 3, INK.black); Ln(x + 1, y - H - 3, x + 3, y - H, INK.gold, 2); // マウスピースと首
    P([[x + 2, y - H], [x + 5, y - H], [x + 6, y - 6], [x + 2, y - 6]], INK.gold); R(x + 2, y - H, 1, H - 6, INK.goldHi);
    O(x + 6, y - 4, 5, 4, INK.gold); O(x + 6, y - 5, 3, 2, INK.goldLo); // 下のまがり
    P([[x + 8, y - 6], [x + 11, y - 6], [x + 14, y - H * 0.55], [x + 9, y - H * 0.55]], INK.gold); O(x + 12, y - H * 0.55, 3.5, 1.5, INK.goldLo); // 朝顔（上を向く）
    for (let i = 0; i < 5; i++) O(x + 4, y - H + 4 + i * Math.round(H / 7), 1, 1, INK.goldHi); // キー
  }
  function trombone(pn, x, y, L) { // 横に寝かせる。L は長さ
    const { R, P } = pn;
    R(x, y - 8, L - 10, 1, INK.gold); R(x, y - 5, L - 10, 1, INK.gold); R(x, y - 8, 2, 4, INK.gold); // スライド
    R(x + 6, y - 3, L - 14, 1, INK.goldLo); R(x + 6, y - 1, L - 14, 1, INK.goldLo); R(x + 6, y - 3, 1, 3, INK.goldLo); // 戻る管
    R(x + L - 12, y - 8, 1, 8, INK.gold); R(x + Math.round(L * 0.35), y - 8, 2, 8, INK.silverLo); // 支え
    P([[x + L - 10, y - 4], [x + L - 2, y - 10], [x + L - 2, y + 1], [x + L - 10, y - 2]], INK.gold); R(x + L - 3, y - 10, 1, 11, INK.goldHi); // 朝顔
  }
  function flute(pn, x, y, L) {
    const { R } = pn;
    R(x, y - 3, L, 2, INK.silver); R(x, y - 3, L, 1, "#f0f2f4"); R(x + 3, y - 4, 3, 1, INK.silverLo);
    for (let k = 0; k < 7; k++) R(x + 10 + k * Math.round((L - 14) / 7), y - 4, 2, 1, INK.silverLo);
  }
  function clarinet(pn, x, y, H) { // 立てる
    const { R, P } = pn;
    R(x - 1, y - H, 3, H - 4, "#1c1c1c"); R(x - 1, y - H, 1, H - 4, "#3a3a3a"); R(x - 1, y - H - 3, 3, 3, "#2a2a2a"); R(x, y - H - 4, 1, 1, "#c9b89a");
    for (let k = 1; k < 5; k++) R(x - 1, y - H + Math.round(k * (H - 4) / 5), 3, 1, INK.silver);
    P([[x - 1, y - 4], [x + 2, y - 4], [x + 4, y], [x - 3, y]], "#1c1c1c");
  }
  function windShelf(pn, W, F, glint) {
    const { R } = pn;
    const x = W.x, y = W.y, w = W.w, bottom = W.floor ? F : y + (W.h || (W.rows === 2 ? 60 : 90)), rh = Math.floor((bottom - y) / W.rows);
    R(x, y, w, bottom - y, "#6b4a2b"); R(x + 2, y + 2, w - 4, bottom - y - 2, "#3e2816"); R(x, y, w, 2, "#8a6038");
    if (!W.floor) { R(x + 6, bottom, 3, 4, "#4a3018"); R(x + w - 9, bottom, 3, 4, "#4a3018"); } // 壁の棚受け
    for (let r = 0; r < W.rows; r++) { const by = y + (r + 1) * rh; R(x, by - 2, w, 3, "#8a6038"); R(x, by - 2, w, 1, "#a87a4a"); }
    const row = (r) => y + (r + 1) * rh - 2;
    if (W.rows === 3) {
      flute(pn, x + 6, row(0), w - 14); trumpet(pn, x + 10, row(0) - 6);
      trombone(pn, x + 6, row(1), w - 10);
      sax(pn, x + 10, row(2), 1); clarinet(pn, x + 44, row(2), 34); trumpet(pn, x + 52, row(2));
    } else {
      trombone(pn, x + 4, row(0), w - 8); flute(pn, x + 6, row(0) - 12, w - 14);
      sax(pn, x + 8, row(1), 0.6); trumpet(pn, x + 26, row(1)); clarinet(pn, x + 60, row(1), 15);
    }
    return { sax: [x + (W.rows === 3 ? 10 : 8), row(W.rows - 1)] };
  }

  // 五線の黒板（ト音記号・音符・チョーク受け）
  function board(pn, B) {
    const { R, O, Ln } = pn;
    R(B.x - 3, B.y - 3, B.w + 6, B.h + 6, "#6b4a2b"); R(B.x - 3, B.y - 3, B.w + 6, 1, "#8a6038"); R(B.x, B.y, B.w, B.h, "#2d5a40");
    for (let k = 0; k < 18; k++) R(B.x + 2 + Math.floor(hash(k * 13 + 5) * (B.w - 12)), B.y + 2 + Math.floor(hash(k * 7 + 1) * (B.h - 4)), 6 + Math.floor(hash(k) * 10), 1, "rgba(255,255,255,.05)"); // 消したあと
    const top = B.y + Math.round(B.h * 0.3), gap = Math.max(3, Math.round(B.h / 12));
    for (let k = 0; k < 5; k++) R(B.x + 6, top + k * gap, B.w - 12, 1, "#cfe0d0");
    // ト音記号（線で描いた形）
    const cx = B.x + 13, c = "#f4f1e6";
    Ln(cx, top - gap, cx, top + gap * 5, c);
    Ln(cx, top - gap, cx + 3, top, c); Ln(cx + 3, top, cx - 3, top + gap * 2.5, c); Ln(cx - 3, top + gap * 2.5, cx - 2, top + gap * 3.6, c); Ln(cx - 2, top + gap * 3.6, cx + 3, top + gap * 3.4, c); Ln(cx + 3, top + gap * 3.4, cx + 2, top + gap * 2.2, c); Ln(cx + 2, top + gap * 2.2, cx - 1, top + gap * 2.6, c);
    O(cx - 2, top + gap * 5, 1.5, 1.5, c);
    // 音符
    const n = Math.floor((B.w - 34) / 14);
    for (let k = 0; k < n; k++) { const nx = B.x + 28 + k * 14, ny = top + gap * (1 + ((k * 3) % 5)) - (k % 2 ? gap / 2 : 0); O(nx, ny, 2.2, 1.6, c); R(nx + 2, ny - gap * 3, 1, gap * 3, c); if (k % 3 === 1) R(nx + 2, ny - gap * 3, 4, 1, c); }
    R(B.x - 2, B.y + B.h + 1, B.w + 4, 3, "#8a6038"); R(B.x + 10, B.y + B.h, 6, 1, "#f4f1e6"); R(B.x + 20, B.y + B.h, 4, 1, "#f3d86b"); R(B.x + B.w - 22, B.y + B.h - 1, 10, 2, "#3a3a3a"); // チョークと黒板消し
  }

  // 動かない絵を置き方ごとに一度だけ描く。bg は部屋（壁・床・黒板・額・光）、inst は楽器ごとの紙（光らせるときにもう一度重ねる）
  let art = null;
  function paintStatic(L) {
    const bg = layer(L.w, L.h), g = bg.getContext("2d"), pn = pen(g), { R, P, O } = pn, W = L.w, H = L.h, F = L.F;
    pn.floorAt(F);
    // 壁: クリーム色の板壁、腰の高さの見切り、下の羽目板、はば木
    R(0, 0, W, F, "#e9e1c8");
    for (let x = 0; x < W; x += 24) { R(x, 0, 1, F, "#ddd3b6"); R(x + 1, 0, 1, F, "#f1ebd6"); }
    for (let k = 0; k < W / 3; k++) R(Math.floor(hash(k * 3 + 1) * W), Math.floor(hash(k * 5 + 2) * F), 1, 2 + Math.floor(hash(k) * 4), "rgba(160,140,100,.10)"); // 板の木目
    const dado = F - Math.round((F - (L.board.y + L.board.h)) * 0.32);
    R(0, dado, W, F - dado, "#d9caa4"); R(0, dado, W, 3, "#a87a4a"); R(0, dado + 3, W, 1, "#7a5430");
    for (let x = 8; x < W - 20; x += 36) { R(x, dado + 7, 28, F - dado - 14, "#d2c29a"); R(x, dado + 7, 28, 1, "#bca878"); R(x, dado + 7, 1, F - dado - 14, "#bca878"); }
    R(0, F - 6, W, 6, "#8a6038"); R(0, F - 6, W, 1, "#a87a4a");
    // 床: 板の継ぎ目と木目
    R(0, F, W, H - F, "#b07a44");
    let row = 0;
    for (let y = F + 1; y < H; y += 8, row++) {
      R(0, y + 7, W, 1, "#946234");
      for (let x = (row % 2) * 29 - 29; x < W; x += 58) R(x, y, 1, 7, "#946234");
      for (let k = 0; k < W / 9; k++) { const gx = Math.floor(hash(row * 97 + k) * W), gw = 3 + Math.floor(hash(row * 31 + k) * 6); R(gx, y + 2 + (k % 4), gw, 1, (k % 3) ? "#bb8650" : "#a06c3c"); }
    }
    // 黒板と額（写真は上に重ねる）
    board(pn, L.board);
    for (const [x, y] of L.frames) {
      const s = L.FR;
      g.globalAlpha = 0.18; R(x + 2, y + 3, s + 4, s + 4, "#000"); g.globalAlpha = 1; // 額の影（右下）
      R(x - 3, y - 3, s + 6, s + 6, "#6a4220"); R(x - 3, y - 3, s + 6, 1, "#a87a4a"); R(x - 2, y - 2, s + 4, s + 4, "#c99a4a"); R(x - 1, y - 1, s + 2, s + 2, "#8a5a2a"); R(x, y, s, s, "#d8cfb4");
    }
    // 左上から差しこむ光（床に明るいところ）
    g.globalAlpha = 0.16; P(L.beam, "#fff4d0"); g.globalAlpha = 1;
    g.globalAlpha = 0.12; P([[L.beam[2][0] - 20, F + 6], [L.beam[3][0] - 10, F + 6], [L.beam[3][0], H], [L.beam[2][0], H]], "#fff0c0"); g.globalAlpha = 1;
    // 床の影（光は左上から。影は右へ）
    const ds = L.drums.s;
    pn.Sh(L.piano.x + 4, L.piano.x + L.piano.w, -18, 0.24);
    pn.Sh(L.drums.cx - 60 * ds, L.drums.cx + 54 * ds, -16, 0.24);
    pn.Sh(L.mic.x - 9, L.mic.x + 9, -10, 0.22); pn.Sh(L.guitar.x - 12, L.guitar.x + 12, -12, 0.22); pn.Sh(L.bass.x - 13, L.bass.x + 13, -12, 0.22);
    if (L.wind.floor) pn.Sh(L.wind.x, L.wind.x + L.wind.w, -14, 0.24);
    else { g.globalAlpha = 0.16; R(L.wind.x + 4, L.wind.y + 4, L.wind.w, (L.wind.h || 60) + 2, "#000"); g.globalAlpha = 1; }
    // 楽器（1つずつ別の紙）
    const inst = {};
    const paint = (id, fn) => { const c = layer(W, H), p2 = pen(c.getContext("2d")); p2.floorAt(F); fn(p2, c.getContext("2d")); inst[id] = c; };
    paint("keys", (p2) => piano(p2, L.piano.x, L.piano.w, F));
    paint("drums", (p2) => drums(p2, L.drums.cx, ds, F));
    paint("vocal", (p2) => mic(p2, L.mic.x, F, L.mic.h));
    paint("guitar", (p2) => Pixel.guitar(p2, L.guitar.x, F - 104, F, undefined, null));
    paint("bass", (p2) => Pixel.bass(p2, L.bass.x, F - 122, F, undefined, null));
    let sax0 = null;
    paint("wind", (p2) => { sax0 = windShelf(p2, L.wind, F).sax; });
    const all = layer(W, H), ag = all.getContext("2d");
    ag.drawImage(bg, 0, 0);
    for (const id of ["wind", "keys", "drums", "vocal", "guitar", "bass"]) ag.drawImage(inst[id], 0, 0);
    art = { key: L.id, all, inst, sax: sax0 };
  }

  // ---- 毎コマ描く所（シンバルの皿・光の中のほこり・管楽器の照り）と、楽器を光らせる所
  const PERF = { n: 0, sum: 0, last: 0 };
  let lit = null, raf = 0;
  function draw(t) {
    const cv = doc.getElementById("music-canvas");
    if (!cv) return;
    const g = cv.getContext("2d");
    if (!g) return;
    const t0 = performance.now(), L = LAY, F = L.F, still = reduce();
    const tt = still ? null : t;
    if (!art || art.key !== L.id) paintStatic(L);
    g.drawImage(art.all, 0, 0);
    const pn = pen(g);
    cymbals(g, pn, L.drums.cx, L.drums.s, F, tt);
    // 光の中のほこり（ゆっくり上へ流れ、ときどき光る）
    const [A, B, C, D] = L.beam;
    for (let k = 0; k < 18; k++) {
      const ph = tt == null ? hash(k * 5 + 3) : (hash(k * 5 + 3) + tt / (14000 + hash(k) * 9000)) % 1;
      const u = 1 - ph, v = hash(k * 11 + 7);
      const x0 = A[0] + (D[0] - A[0]) * u, y0 = A[1] + (D[1] - A[1]) * u, x1 = B[0] + (C[0] - B[0]) * u, y1 = B[1] + (C[1] - B[1]) * u;
      const x = x0 + (x1 - x0) * v + (tt == null ? 0 : Math.sin(tt / 1300 + k) * 2), y = y0 + (y1 - y0) * v;
      if (y > F + 30) continue;
      g.globalAlpha = 0.35 + 0.45 * (tt == null ? 0.5 : (Math.sin(tt / 500 + k * 1.7) + 1) / 2);
      pn.R(x, y, 1, 1, "#fffbe8");
    }
    g.globalAlpha = 1;
    // 管楽器の照り（サックスの胴を、光が上から下へ通る）
    if (art.sax && tt != null) {
      const cyc = (tt % 5200) / 5200;
      if (cyc < 0.4) { const [sx, sy] = art.sax, H = L.wind.rows === 3 ? 30 : 18; pn.R(sx + 3, sy - H + Math.round(cyc / 0.4 * (H - 8)), 1, 3, "#fff6c8"); }
    }
    // 光らせる楽器（マウスをのせたとき・押したとき）
    if (lit && art.inst[lit]) {
      g.globalCompositeOperation = "lighter"; g.globalAlpha = 0.32;
      g.drawImage(art.inst[lit], 0, 0);
      if (lit === "drums") cymbals(g, pn, L.drums.cx, L.drums.s, F, tt);
      g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
    }
    const ms = performance.now() - t0;
    PERF.n++; PERF.sum += ms; PERF.last = ms;
  }
  const shownNow = () => { const r = doc.getElementById("music"); return !!(r && !r.hidden); };
  function loop(t) {
    raf = 0;
    if (!shownNow()) return; // 部屋を出たら描くのをやめる
    draw(t);
    if (!reduce()) raf = requestAnimationFrame(loop);
  }
  function startLoop() { if (!raf && shownNow()) raf = requestAnimationFrame(loop); }
  function setLit(id) {
    if (lit === id) return;
    lit = id;
    if (reduce() || !raf) draw(performance.now()); // 動きを減らす設定でも、光らせる所だけは描き直す
  }
  // 置き方（横長・縦長）を決め、canvas の大きさを合わせる。変わったら true
  function pickLayout() {
    const L = wideNow() ? LAYOUT.wide : LAYOUT.tall, cv = doc.getElementById("music-canvas");
    const changed = L !== LAY || (cv && (cv.width !== L.w || cv.height !== L.h));
    LAY = L;
    if (cv && changed) { cv.width = L.w; cv.height = L.h; }
    return changed;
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
      h("div", { class: "music-room", id: "music-room" }, h("canvas", { id: "music-canvas", width: LAY.w, height: LAY.h, "aria-hidden": "true" })),
      h("p", { class: "music-notice", id: "music-notice", role: "status" }),
      h("div", { class: "music-list", id: "music-list", role: "group", "aria-label": "楽器" }),
      h("section", { class: "music-wall", id: "music-wall" }));
    pickLayout();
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
    pickLayout();
    const L = LAY, W = L.w, HH = L.h, FR = L.FR;
    room.dataset.layout = L.id;
    for (const e of room.querySelectorAll(".music-spot, .music-frame")) e.remove();
    // 絵の上の楽器。マウスをのせたとき・押したときは、その楽器だけ少し光る（指示書 081）
    for (const [id, name] of ctx.insts) {
      const [x, y, w, hh] = L.spots[id], [px, py] = L.plates[id];
      const n = counts[id] || 0;
      const plate = h("span", { class: "music-plate" }, name); // 準備中は名札を点線にする（字は下のボタンに）
      plate.style.left = pct(px - x, w); plate.style.top = pct(py - y, hh);
      const b = h("button", { class: `music-spot${n ? "" : " wait"}`, "data-inst": id, "aria-label": n ? `${name}の名手の年表を開く（${n}人）` : `${name}（準備中）`,
        "data-tip": n ? `${name}: 名手の年表を開く` : `${name}: 準備中`, onclick: () => open(id),
        onpointerenter: () => setLit(id), onpointerdown: () => setLit(id), onpointerleave: () => { if (lit === id) setLit(null); },
        onfocus: () => setLit(id), onblur: () => { if (lit === id) setLit(null); } }, plate);
      b.style.left = pct(x, W); b.style.top = pct(y, HH); b.style.width = pct(w, W); b.style.height = pct(hh, HH);
      room.append(b);
    }
    // 壁の額: 楽器ごとに、いちばん大事な名手
    ctx.insts.forEach(([id, name], i) => {
      const p = ctx.players(id, 1)[0];
      if (!p) return;
      const [x, y] = L.frames[i];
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
      const [x, y, w, hh] = L.box;
      b.style.left = pct(x, W); b.style.top = pct(y, HH); b.style.width = pct(w, W); b.style.height = pct(hh, HH);
      room.append(b);
    }
    // 謎解き 第2章（指示書 065）: 床の譜面ロッカー（第2章を始めてから出る）
    for (const e of room.querySelectorAll(".music-locker")) e.remove();
    if (M && M.spotLive("music:locker")) {
      const done = !!(window.Mystery2 && window.Mystery2.solved("locker"));
      const b = h("button", { class: `music-locker${done ? " open" : ""}`, "aria-label": "譜面ロッカーを調べる", "data-tip": "譜面ロッカー: 調べる", onclick: (e) => { e.stopPropagation(); M.open("locker"); } });
      const [x, y, w, hh] = L.locker;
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
    draw(performance.now());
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
      window.addEventListener("resize", () => { const r = doc.getElementById("music"); if (r && !r.hidden) { if (pickLayout()) fill(); else syncMarks(); } });
    },
    show({ waiting } = {}) {
      const root = build();
      if (!root) return;
      root.hidden = false;
      window.scrollTo(0, 0);
      lit = null;
      fill(waiting);
      startLoop();
      requestAnimationFrame(() => syncMarks());
      if (window.Touch) {
        window.Touch.helpButton(doc.getElementById("music-room"), () => {
          syncMarks(true); setTimeout(() => syncMarks(), 3000);
          // PC では、使えるキーも短く（指示書 109。スマホには出さない）
          if (!(window.matchMedia && window.matchMedia("(hover: none), (pointer: coarse)").matches)) window.Touch.banner(doc.getElementById("music-room"), "キー: Tab で選ぶ・Enter かスペースで押す・Esc で窓を閉じる", 5);
        });
        if (!window.Touch.tourDone("music")) { window.Touch.markTour("music"); syncMarks(true); setTimeout(() => syncMarks(), 3000); }
      }
    },
    hide() { const r = doc.getElementById("music"); if (r) r.hidden = true; if (raf) { cancelAnimationFrame(raf); raf = 0; } },
    _spots: LAYOUT.wide.spots,
    // 確認用（指示書 081）: 置き方・絵の点の大きさ・描いた時間・光っている楽器
    _art() { return { layout: LAY.id, w: LAY.w, h: LAY.h, lit, perf: { ...PERF }, running: !!raf, box: LAY.box, locker: LAY.locker }; },
    _perfReset() { PERF.n = 0; PERF.sum = 0; PERF.last = 0; },
  };
})();
