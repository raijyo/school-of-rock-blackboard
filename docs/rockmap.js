/* ロックの街めぐり（ホールの板書。raijyo さんの希望 2027-01-02「映画のまんまになってない？あともっと手書きに寄せたほうがいい」）。住所は #/rock/
 * ジャンルの図ではなく、「どの街で、だれが、だれに影響したか」。左から右へ年代が進み、上がイギリス、真ん中がアメリカ、下がジャマイカと日本。
 * 矢印は、黒板のデータ（graph.json）に「影響」の線がある2つの街だけをつなぐ（確認 tests/rockmap.spec.js が見る）。
 * 字は docs/fonts/ の手書きの字（使う字だけ。字を足したら scripts/board_font.py で作り直す）。線は決まった乱数でゆらす。
 * 街を押すと、つながる矢印が光り、下（スマホ）か右（PC）の札に、その街の人たち・どの人からどの人へ・「順に聴く」を出す。
 */
(function () {
  const doc = document, NS = "http://www.w3.org/2000/svg";
  const W = 2240, H = 1540;
  // 街: [id, 名前, 年代, ひとこと, 中心の x, y, 丸の半径 rx, ry, 色, [人]]。丸の中に名前を手書きで並べる
  const BOX = [
    ["liverpool", "リバプール", "1960年代", "港町のバンドが世界へ", 530, 300, 118, 84, "p", ["The Beatles"]],
    ["london60", "ロンドン", "1960年代", "アメリカのブルースをカバー", 900, 345, 158, 184, "p", ["The Rolling Stones", "The Who", "The Kinks", "The Yardbirds", "Cream", "Jimi Hendrix", "Led Zeppelin", "Pink Floyd", "David Bowie"]],
    ["birmingham", "バーミンガム", "1970年代", "重いギターの音", 1250, 280, 138, 106, "p", ["Black Sabbath", "Judas Priest", "Electric Light Orchestra"]],
    ["london70", "ロンドン", "1976年〜", "パンク", 1620, 330, 140, 130, "p", ["Sex Pistols", "The Clash", "The Damned", "Siouxsie and the Banshees", "The Police"]],
    ["manchester", "マンチェスター", "1980年代", "クラブ「ハシエンダ」", 2020, 300, 142, 130, "p", ["Joy Division", "New Order", "The Smiths", "The Stone Roses", "Oasis"]],
    ["chicago", "シカゴ", "1950年代", "ブルースを電気ギターで", 190, 700, 142, 132, "y", ["Muddy Waters", "Howlin' Wolf", "Willie Dixon", "Chuck Berry", "Bo Diddley"]],
    ["nyfolk", "ニューヨーク", "1960年代", "フォークの歌と、地下の音", 565, 705, 138, 118, "y", ["Woody Guthrie", "Bob Dylan", "Joan Baez", "The Velvet Underground"]],
    ["detroit", "デトロイト", "1960年代", "モータウンと、荒い音のバンド", 935, 750, 148, 132, "y", ["Stevie Wonder", "Marvin Gaye", "The Stooges", "MC5", "Alice Cooper"]],
    ["cbgb", "ニューヨーク", "1975年ごろ", "小さな店 CBGB", 1300, 700, 138, 130, "y", ["Patti Smith", "Ramones", "Television", "Talking Heads", "Blondie"]],
    ["nyrap", "ニューヨーク", "1980年代", "ラップとロック", 1680, 750, 132, 100, "y", ["Run-DMC", "Beastie Boys", "Public Enemy"]],
    ["seattle", "シアトル", "1990年代", "グランジ", 2045, 690, 140, 130, "y", ["Nirvana", "Pearl Jam", "Soundgarden", "Alice in Chains", "Mudhoney"]],
    ["memphis", "メンフィス", "1950年代", "サンとスタックス、2つの会社", 190, 1040, 142, 132, "y", ["B. B. King", "Elvis Presley", "Johnny Cash", "Carl Perkins", "Otis Redding"]],
    ["neworleans", "ニューオーリンズ", "1950年代", "ピアノと、はねるリズム", 540, 1040, 142, 132, "y", ["Fats Domino", "Little Richard", "Allen Toussaint", "Dr. John", "The Meters"]],
    ["sf", "サンフランシスコ", "1967年ごろ", "長い演奏と野外の公演", 905, 1060, 144, 132, "y", ["Grateful Dead", "Jefferson Airplane", "Janis Joplin", "Santana", "Sly & the Family Stone"]],
    ["jax", "ジャクソンビル", "1970年代", "サザンロック", 1245, 1020, 130, 82, "y", ["The Allman Brothers Band", "Lynyrd Skynyrd"]],
    ["minneapolis", "ミネアポリス", "1980年代", "Prince の地元", 1640, 1020, 122, 100, "y", ["Prince", "Hüsker Dü", "The Replacements"]],
    ["la", "ロサンゼルス", "1960年代〜", "コーラスとフォークロック", 1330, 1385, 142, 118, "y", ["The Beach Boys", "The Byrds", "The Doors", "Joni Mitchell"]],
    ["la80", "ロサンゼルス", "1980年代", "派手なギターと、速いパンク", 1700, 1360, 152, 120, "y", ["Van Halen", "Mötley Crüe", "Guns N' Roses", "Red Hot Chili Peppers", "Black Flag"]],
    ["bay", "サンフランシスコ湾", "1980年代〜", "スラッシュメタルとパンク", 2045, 1060, 146, 118, "y", ["Dead Kennedys", "Metallica", "Faith No More", "Green Day"]],
    ["kingston", "キングストン", "1970年代", "レゲエ", 190, 1380, 146, 128, "g", ["Jimmy Cliff", "Toots and the Maytals", "Bob Marley & The Wailers", "Peter Tosh", "Lee \"Scratch\" Perry"]],
    ["tokyo", "東京", "1970年代〜", "日本語でロックを歌う", 640, 1400, 150, 116, "b", ["はっぴいえんど", "RCサクセション", "忌野清志郎", "イエロー・マジック・オーケストラ", "THE BLUE HEARTS"]],
    ["fukuoka", "福岡", "1970年代〜", "めんたいロック", 1010, 1400, 132, 96, "b", ["鮎川誠", "サンハウス", "シーナ&ザ・ロケッツ", "ナンバーガール"]],
  ].map(([id, ja, when, note, x, y, rx, ry, c, who]) => ({ id, ja, when, note, x, y, rx, ry, c, who }));
  const BY = new Map(BOX.map((b) => [b.id, b]));
  const ALIAS = { "Sly & the Family Stone": ["Sly and the Family Stone"] };
  // 矢印 [から, まで, 曲がり（進む向きの左が +）か、通る点の並び, 色]。どれも、黒板のデータに「影響」の線がある2つの街だけをつなぐ。
  // ほかの街の丸は横切らない（どちらも tests/rockmap.spec.js が見る）。ここにない組は、街を押した札に出る
  const ARROW = [
    ["chicago", "liverpool", 30], ["chicago", "london60", 10], ["memphis", "liverpool", 0], ["nyfolk", "liverpool", 0], ["liverpool", "london60", 10],
    ["nyfolk", "detroit", -8], ["london60", "birmingham", 10], ["london60", "detroit", -14], ["london60", "london70", -95], ["detroit", "cbgb", 10],
    ["detroit", "london70", 14], ["cbgb", "london70", -14], ["london70", "manchester", 14], ["london70", "seattle", 24],
    ["detroit", "minneapolis", 0], ["sf", "minneapolis", -130], ["minneapolis", "seattle", -24], ["minneapolis", "bay", 12], ["la", "la80", 10], ["la80", "bay", -16],
    ["london70", "la80", [[1848, 560], [1856, 780], [1842, 1060], [1800, 1210]], "p"],
    ["kingston", "london70", [[440, 1218], [820, 1214], [1290, 1196], [1452, 1060], [1478, 800], [1510, 580]], "g"],
    ["london60", "fukuoka", [[748, 600], [744, 780], [716, 1060], [790, 1226]], "b"], ["memphis", "tokyo", 0],
  ];
  // 書きそえた言葉 [言葉, x, y, 傾き]
  const MEMO = [
    ["ストーンズの名前は、Muddy の曲名から", 222, 470, -10], ["1976年 ラモーンズ、ロンドンで演奏", 1420, 520, -5],
    ["ピストルズを見た客が、バンドを組む", 1835, 142, -3], ["クラッシュがレゲエをカバー", 570, 1204, 1],
  ];
  const norm = (s) => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/^the\s+/, "").replace(/&/g, "and").replace(/[^\p{L}\p{N}]/gu, "");

  // ---------------------------------------------------------------- 手書きの線（毎回同じ形になるよう、決まった乱数でゆらす）
  function rnd(seed) { let a = 0; for (const c of String(seed)) a = (a * 31 + c.charCodeAt(0)) >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function smooth(p) { // 点を通るなめらかな線
    let d = `M${p[0][0].toFixed(1)} ${p[0][1].toFixed(1)}`;
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i - 1] || p[i], b = p[i], c = p[i + 1], e = p[i + 2] || c;
      d += `C${(b[0] + (c[0] - a[0]) / 6).toFixed(1)} ${(b[1] + (c[1] - a[1]) / 6).toFixed(1)} ${(c[0] - (e[0] - b[0]) / 6).toFixed(1)} ${(c[1] - (e[1] - b[1]) / 6).toFixed(1)} ${c[0].toFixed(1)} ${c[1].toFixed(1)}`;
    }
    return d;
  }
  // 手で書いた丸: 1周と少し。終わりが始まりと合わず、少し行きすぎる
  function ring(b, r, k) {
    const n = 15, from = -2.2 + r() * 0.7, p = [];
    for (let i = 0; i <= n; i++) { const t = from + (i / n) * (Math.PI * 2 + 0.28), g = 1 + (r() - 0.5) * 0.045 + (i / n) * 0.035 * k; p.push([b.x + Math.cos(t) * b.rx * g, b.y + Math.sin(t) * b.ry * g]); }
    return smooth(p);
  }
  const edge = (b, tx, ty, gap) => { const dx = (tx - b.x) / (b.rx + gap), dy = (ty - b.y) / (b.ry + gap), l = Math.hypot(dx, dy) || 1; return [b.x + (dx / l) * (b.rx + gap), b.y + (dy / l) * (b.ry + gap)]; };
  // 矢印が通る点（はじめと終わりは、丸のすぐ外）
  function pts([f, t, how]) {
    const a = BY.get(f), b = BY.get(t);
    if (Array.isArray(how)) return [edge(a, ...how[0], 8), ...how, edge(b, ...how[how.length - 1], 18)];
    const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy), m = [(a.x + b.x) / 2 + (dy / l) * how, (a.y + b.y) / 2 - (dx / l) * how];
    const p = edge(a, m[0], m[1], 8), q = edge(b, m[0], m[1], 18), c = [2 * m[0] - (p[0] + q[0]) / 2, 2 * m[1] - (p[1] + q[1]) / 2], out = [p];
    for (let i = 1; i < 5; i++) { const k = i / 5, u = 1 - k; out.push([u * u * p[0] + 2 * u * k * c[0] + k * k * q[0], u * u * p[1] + 2 * u * k * c[1] + k * k * q[1]]); }
    return [...out, q];
  }
  function arrow(q) {
    const r = rnd(q[0] + q[1]), p0 = pts(q), len = Math.hypot(p0[0][0] - p0[p0.length - 1][0], p0[0][1] - p0[p0.length - 1][1]), j = Math.min(5, len / 30);
    const p = p0.map((c, i) => (i && i < p0.length - 1 ? [c[0] + (r() - 0.5) * j, c[1] + (r() - 0.5) * j] : c)), b = p[p.length - 1], k = p[Math.max(0, p.length - 3)];
    const w = Math.atan2(b[1] - k[1], b[0] - k[0]), L = Math.min(24, 10 + len / 6), h = (v) => `${(b[0] - Math.cos(w + v) * L).toFixed(1)} ${(b[1] - Math.sin(w + v) * L).toFixed(1)}`;
    return `${smooth(p)}M${h(0.5 + r() * 0.12)}L${b[0].toFixed(1)} ${b[1].toFixed(1)}L${h(-0.46 - r() * 0.12)}`;
  }
  const wave = (x0, x1, y, seed) => { const r = rnd(seed), p = []; for (let x = x0, i = 0; x <= x1; x += 21, i++) p.push([x + (r() - 0.5) * 4, y + (i % 2 ? 7 : -5) + (r() - 0.5) * 4]); return smooth(p); };
  // 落書き（ひと筆のチョークの線）
  const DOODLE = [
    ["M0 42C-16 40-20 18-6 12C-2 4 10 4 13 12C27 18 24 40 8 42zM4 24a5 5 0 1 0 .1 0M2 11L1-46M7 11L6-46M-3-46L-2-62L10-62L11-46zM-8-50L-3-50M11-50L16-50M-8-58L-2-58M10-58L16-58M-3 34L11 34", 370, 880, 12, "y"],
    ["M0 0L70 0L58 22L10 22zM34 0L34-44M34-44L62-10L34-8M30-38L8-8L30-8M-14 30q8-8 16 0t16 0t16 0t16 0t16 0", 250, 300, -4, "w"],
    ["M0 0a34 34 0 1 0 .1 0M0 12a22 22 0 1 0 .1 0M0 26a8 8 0 1 0 .1 0M0 33l.1 0", 2050, 1330, 0, "w"],
    ["M0 0L52-3L53 46L1 48zM7 8L46 6M14 30a8 8 0 1 0 .1 0M38 29a8 8 0 1 0 .1 0M10 0L8-9M44-3L46-12", 1990, 1450, -5, "w"],
    ["M0 0C-2-16 22-18 22-2C22 12 4 14 0 0M6 10L-10 56M12 11L-6 58M-10 56L-6 58M2-8L20 4M0-2L14 9", 1985, 500, 16, "p"],
    ["M0-20L5-6L20-6L8 3L13 18L0 9L-13 18L-8 3L-20-6L-5-6z", 400, 150, 10, "y"], ["M0-16L4-5L16-5L6 2L10 14L0 7L-10 14L-6 2L-16-5L-4-5z", 2160, 90, -8, "y"],
    ["M0 0L0-34L26-40L26-6M0 0a9 7 0 1 1-.1-.1M26-6a9 7 0 1 1-.1-.1", 420, 1330, 4, "b"],
    ["M0 0L0-30M0 0a8 6 0 1 1-.1-.1M0-30q12 4 10 16", 1120, 590, -6, "w"],
  ];
  const s = (tag, at, text) => { const e = doc.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); if (text != null) e.textContent = text; return e; };

  // ---------------------------------------------------------------- 板書の絵
  const LH = 25;
  function board(find) {
    const v = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "rk-svg", role: "group", "aria-label": "ロックの街めぐりの板書" });
    // 黒板消しのあと
    const sm = s("g", { class: "rk-smudge" }), r0 = rnd("smudge");
    for (let i = 0; i < 16; i++) { const x = r0() * W, y = 90 + r0() * (H - 120), w = 180 + r0() * 320; sm.append(s("path", { d: `M${x} ${y}q${w / 2} ${-40 + r0() * 80} ${w} ${-30 + r0() * 60}`, "stroke-width": 40 + r0() * 50 })); }
    v.append(sm);
    const deco = s("g", { class: "rk-deco" });
    const chalk = (d, cls) => { const g = s("g", { class: cls }); g.append(s("path", { d, class: "a" }), s("path", { d, class: "b", transform: "translate(1.6 1.2)" })); return g; };
    deco.append(chalk(wave(20, 2220, 548, "sea1"), "ck sea"), chalk("M720 112C860 102 1260 116 1530 104M760 124C960 116 1240 128 1460 118", "ck c-y"));
    for (const [d, x, y, rot, c] of DOODLE) { const g = chalk(d, `ck dd c-${c}`); g.setAttribute("transform", `translate(${x} ${y}) rotate(${rot})`); deco.append(g); }
    const txt = (x, y, rot, cls, t, anchor = "middle") => s("text", { x, y, class: cls, "text-anchor": anchor, transform: `rotate(${rot} ${x} ${y})` }, t);
    deco.append(txt(W / 2, 84, -0.8, "rk-title", "ロックの街めぐり"), txt(1610, 76, -3, "rk-side c-y", "だれが、だれに影響した？", "start"),
      txt(60, 180, -3, "rk-land c-p", "イギリス", "start"), txt(24, 528, 2, "rk-sea", "大西洋", "start"), txt(2140, 880, 4, "rk-land c-y", "アメリカ"), txt(824, 1508, -4, "rk-land c-b", "日本"), txt(350, 1500, -3, "rk-land c-g", "ジャマイカ", "start"));
    v.append(deco);
    const lines = s("g", { class: "rk-lines" });
    for (const q of ARROW) { const g = chalk(arrow(q), `rk-line ck c-${q[3] || "w"}`); g.dataset.f = q[0]; g.dataset.t = q[1]; lines.append(g); }
    v.append(lines);
    for (const b of BOX) {
      const r = rnd(b.id), g = s("g", { class: `rk-box c-${b.c}`, "data-id": b.id, role: "button", tabindex: 0, "aria-label": `${b.ja} ${b.when} ${b.note}: 人と曲を見る` });
      g.append(s("ellipse", { cx: b.x, cy: b.y, rx: b.rx + 4, ry: b.ry + 4, class: "rk-hit" }));
      const f = s("g", { class: "ck rk-frame" }); f.append(s("path", { d: ring(b, r, 1), class: "a" }), s("path", { d: ring(b, r, 1.6), class: "b" })); g.append(f);
      const top = b.y - (52 + b.who.length * LH) / 2 + 20;
      g.append(txt(b.x, top, (r() - 0.5) * 4, "rk-en", b.ja), txt(b.x, top + 21, (r() - 0.5) * 3, "rk-ja", b.when));
      b.who.forEach((w, i) => {
        const n = find(w), t = txt(b.x + (r() - 0.5) * 12, top + 47 + i * LH, (r() - 0.5) * 4.4, `rk-who${n ? "" : " off"}`, w);
        if (n) t.dataset.who = n.id;
        const wide = (b.rx * 2 - 22) * Math.sqrt(Math.max(0.3, 1 - ((top + 42 + i * LH - b.y) / b.ry) ** 2)), est = [...w].reduce((q, c) => q + (c.charCodeAt(0) > 255 ? 20 : 10), 0);
        if (est > wide) t.style.fontSize = `${Math.max(14, (21 * wide) / est).toFixed(1)}px`;
        g.append(t);
      });
      v.append(g);
    }
    for (const [t, x, y, rot] of MEMO) v.append(txt(x, y, rot, "rk-memo", t));
    return v;
  }
  // ホールの壁の小さな絵（ドット。丸と線と、名前の代わりの短い線）
  function mini(cv) {
    const w = (cv.width = 184), h = (cv.height = 106), g = cv.getContext("2d"), kx = (w - 6) / W, ky = (h - 19) / (H - 120), X = (x) => 3 + x * kx, Y = (y) => 17 + (y - 120) * ky;
    const C = { w: "#f4f1e6", y: "#ffe58a", p: "#ffb3c1", b: "#a8d8ff", g: "#b6efb0" };
    const dot = (x, y, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), 1, 1); };
    const line = (x0, y0, x1, y1, c) => { const n = Math.ceil(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1)); for (let i = 0; i <= n; i++) dot(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, c); };
    g.clearRect(0, 0, w, h);
    for (const q of ARROW) { const p = pts(q); for (let i = 1; i < p.length; i++) line(X(p[i - 1][0]), Y(p[i - 1][1]), X(p[i][0]), Y(p[i][1]), "#7fa28c"); }
    for (const b of BOX) {
      const r = rnd(b.id), rx = b.rx * kx, ry = b.ry * ky;
      g.fillStyle = "#235540"; g.beginPath(); g.ellipse(X(b.x), Y(b.y), rx, ry, 0, 0, 7); g.fill();
      for (let t = 0; t < 6.3; t += 0.06) dot(X(b.x) + Math.cos(t) * rx, Y(b.y) + Math.sin(t) * ry, C[b.c]);
      for (let i = 0; i < Math.min(4, b.who.length + 1); i++) { const l = rx * (0.35 + r() * 0.3); line(X(b.x) - l, Y(b.y) - 3 + i * 2, X(b.x) + l, Y(b.y) - 3 + i * 2, i ? "#c9d8cc" : C[b.c]); }
    }
  }

  // ---------------------------------------------------------------- 画面
  const css = `
@font-face { font-family: "bb-hand-en"; src: url(fonts/board-en.woff2) format("woff2"); font-display: swap; }
@font-face { font-family: "bb-hand-ja"; src: url(fonts/board-ja.woff2) format("woff2"); font-display: swap; }
#rock { position: fixed; inset: 0; z-index: 40; background: #3a2716; color: #f4f1e6; display: flex; flex-direction: column; box-sizing: border-box; padding-top: env(safe-area-inset-top); }
#rock[hidden] { display: none; }
#rock .rk-head { flex: none; display: flex; align-items: center; gap: 8px; padding: 8px 10px; flex-wrap: wrap; }
#rock .rk-head h2 { margin: 0; font-size: 20px; flex: 1; min-width: 0; }
#rock .rk-head button { min-height: 44px; min-width: 44px; }
#rock .rk-main { flex: 1; min-height: 0; display: flex; flex-direction: column; }
#rock .rk-scroll { flex: 1; min-height: 0; min-width: 0; overflow: auto; overscroll-behavior: contain; background: #235540; border: 6px solid #6a4424; border-radius: 4px; cursor: grab; touch-action: pan-x pan-y; }
#rock .rk-scroll.drag { cursor: grabbing; user-select: none; }
/* 板書の絵は、いちばん大きくしたときの大きさで1回だけ描き、画面の大きさには縮めて見せる（指示書 133）。
   大きさを変えるたびに描き直すと、遅いスマホでは1コマに 0.3 秒ほどかかった。縮めるだけなので、途中でも字はにじまない */
#rock .rk-svg { display: block; position: absolute; left: 0; top: 0; transform-origin: 0 0; will-change: transform; font-family: "bb-hand-en", "bb-hand-ja", var(--font); }
#rock .rk-scroll { display: flex; }
#rock .rk-in { position: relative; flex: none; margin: auto; overflow: hidden; }
/* チョークの粉のざらつき: 黒板の色の細かい点を、絵の上に重ねる */
#rock .rk-dust { position: absolute; inset: 0; pointer-events: none; }
#rock .rk-smudge path { fill: none; stroke: #f4f1e6; stroke-linecap: round; opacity: .028; }
#rock .ck path { fill: none; stroke: currentColor; stroke-linecap: round; stroke-linejoin: round; }
#rock .ck .a { stroke-width: 3.2; opacity: .9; }
#rock .ck .b { stroke-width: 1.6; opacity: .45; }
#rock .c-w, #rock .rk-lines { color: #f4f1e6; } #rock .c-y { color: #ffe58a; } #rock .c-p { color: #ffb3c1; } #rock .c-b { color: #a8d8ff; } #rock .c-g { color: #b6efb0; }
#rock .sea { color: #a8d8ff; opacity: .5; } #rock .dd { opacity: .8; }
#rock .rk-svg text { fill: currentColor; }
#rock .rk-title { font-size: 66px; letter-spacing: 5px; }
#rock .rk-side { font-size: 27px; } #rock .rk-land { font-size: 34px; } #rock .rk-sea { font-size: 23px; color: #a8d8ff; opacity: .75; }
#rock .rk-line .a { opacity: .75; stroke-width: 2.8; }
#rock .rk-memo { font-size: 20px; color: #ffe58a; paint-order: stroke; stroke: #235540; stroke-width: 6px; }
#rock .rk-box { cursor: pointer; outline: none; }
#rock .rk-hit { fill: #235540; }
#rock .rk-en { font-size: 27px; }
#rock .rk-ja { font-size: 19px; opacity: .9; }
#rock .rk-svg .rk-who { font-size: 21px; fill: #f4f1e6; }
#rock .rk-svg .rk-who.off { fill: #a9c2b0; }
#rock .rk-svg .rk-who.on { fill: #ffd95a; text-decoration: underline; }
#rock .rk-box:focus-visible .rk-frame .a, #rock .rk-box:hover .rk-frame .a { stroke-width: 5; opacity: 1; }
#rock .rk-box.sel .rk-hit { fill: #1b4332; }
#rock .rk-box.sel .rk-frame .a { stroke-width: 6; opacity: 1; }
#rock .rk-svg.picked .rk-line { opacity: .25; }
#rock .rk-svg.picked .rk-line.sel { opacity: 1; color: #ffd95a; }
#rock .rk-svg.picked .rk-line.sel .a { stroke-width: 5; opacity: 1; }
@media (max-width: 420px) { #rock .rk-head h2, #rock h2 { font-size: 17px; white-space: nowrap; } }
#rock .rk-pairs { list-style: none; margin: 0 0 8px; padding: 0; font-size: 15px; line-height: 1.6; }
#rock .rk-note { margin: 0 0 6px; font-size: 15px; }
#rock .rk-card h4 { margin: 10px 0 2px; font-size: 15px; }
#rock .rk-card { flex: none; max-height: 46%; overflow-y: auto; background: #fbf7ea; color: #2b2219; padding: 10px 12px calc(12px + env(safe-area-inset-bottom)); box-sizing: border-box; }
#rock .rk-card[hidden] { display: none; }
#rock .rk-card-head { display: flex; align-items: center; gap: 8px; }
#rock .rk-card h3 { margin: 0; flex: 1; font-size: 18px; line-height: 1.3; }
#rock .rk-card h3 small { font-size: 13px; font-weight: 400; margin-left: 6px; }
#rock .rk-x { width: 44px; height: 44px; border: 0; background: none; color: inherit; font: inherit; font-size: 20px; cursor: pointer; }
#rock .rk-tools, #rock .rk-rel { display: flex; flex-wrap: wrap; gap: 6px; margin: 4px 0 8px; align-items: center; font-size: 14px; }
#rock .rk-card button.rk-b { min-height: 44px; padding: 4px 12px; border: 2px solid #2b2219; border-radius: 10px; background: #fff; color: #2b2219; font: inherit; cursor: pointer; }
#rock .rk-card button.rk-play { background: #1d3527; color: #fff; border-color: #1d3527; }
#rock .rk-list { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 2px 12px; }
#rock .rk-list li { display: flex; align-items: center; gap: 6px; border-top: 1px solid #0000001f; min-height: 48px; }
#rock .rk-list li.on { background: #ffe9a0; }
#rock .rk-go { flex: 1; min-width: 0; min-height: 44px; display: flex; align-items: center; gap: 8px; border: 0; background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; padding: 2px; }
#rock .rk-go span:last-child { overflow-wrap: anywhere; font-weight: 700; line-height: 1.25; }
#rock .rk-go .mini-face { flex: none; }
#rock .rk-one { flex: none; width: 44px; height: 44px; border-radius: 50%; border: 0; background: #1d3527; color: #fff; font: inherit; cursor: pointer; }
#rock .rk-none { flex: 1; min-width: 0; padding-left: 4px; line-height: 1.25; }
#rock .rk-none small { display: block; color: #6a5a4a; }
#rock button:focus-visible { outline: 3px solid #ffd95a; outline-offset: 1px; }
body.rp-tall #rock { bottom: calc(212px + env(safe-area-inset-bottom)); }
body.rp-wide #rock { right: 228px; }
#rock { container: rkv / inline-size; }
@container rkv (min-width: 820px) {
  #rock .rk-main { flex-direction: row; }
  #rock .rk-card { width: 330px; max-height: none; }
  #rock .rk-list { grid-template-columns: minmax(0, 1fr); }
}
`;
  function el(tag, cls, text) { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(cls, text, click, label) { const b = el("button", cls, text); b.type = "button"; if (label) b.setAttribute("aria-label", label); b.addEventListener("click", click); return b; }
  let ctx = null, V = null, U = null, T = 0;
  const S = { sel: null, k: 1, whole: false, pick: null };

  function finder(nodes) {
    const M = new Map();
    for (const n of nodes) { for (const k of [norm(n.name), norm(n.ja)]) { const o = k && M.get(k); if (k && (!o || (n.deg || 0) > (o.deg || 0))) M.set(k, n); } }
    return (w) => M.get(norm(w)) || (ALIAS[w] || []).map((a) => M.get(norm(a))).find(Boolean) || null;
  }
  // この板書の人どうしの「影響」の線（街をまたぐ分だけ）
  function links() {
    if (U.links) return U.links;
    const of = new Map(), out = [];
    for (const b of BOX) for (const w of b.who) { const n = U.find(w); if (n && !of.has(n.id)) of.set(n.id, { id: b.id, n }); }
    for (const e of ctx.edges()) { if (e.type !== "influence") continue; const a = of.get(e.s), b = of.get(e.t); if (a && b && a.id !== b.id) out.push({ f: a.id, t: b.id, a: a.n, b: b.n }); }
    return (U.links = out);
  }
  function dust() { // 黒板の色の細かい点（字と線がかすれて見える）
    const c = doc.createElement("canvas"); c.width = c.height = 220;
    const g = c.getContext("2d"), r = rnd("dust");
    g.fillStyle = "#235540";
    for (let i = 0; i < 5200; i++) { g.globalAlpha = 0.25 + r() * 0.5; const q = r() < 0.85 ? 1 : 2; g.fillRect(r() * 220, r() * 220, q, 1); }
    return `url(${c.toDataURL()})`;
  }
  const fit = () => Math.min((U.sc.clientWidth - 2) / W, (U.sc.clientHeight - 2) / H);
  const near = () => Math.max(fit(), Math.min(1.1, Math.max(0.8, (U.sc.clientWidth - 2) / W)));
  // 指で広げられる大きさ（指示書 133）: 「全体」から、名前の字（板書の上で 21）が画面で 20px くらいになるまで。「大きく」の大きさも入る
  const kMax = () => Math.max(near(), 20 / 21);
  const clampK = (k) => Math.min(kMax(), Math.max(fit(), k));
  // 板書が画面より小さいときは真ん中に置かれる。その分のずれ
  const off = (k) => [Math.max(0, (U.sc.clientWidth - Math.floor(W * k)) / 2), Math.max(0, (U.sc.clientHeight - Math.floor(H * k)) / 2)];
  // 画面の中の場所（.rk-scroll の中の左上から）→ 板書の中の場所
  const toBoard = (px, py) => { const [ox, oy] = off(S.k); return [(px + U.sc.scrollLeft - ox) / S.k, (py + U.sc.scrollTop - oy) / S.k]; };
  const center = () => toBoard(U.sc.clientWidth / 2, U.sc.clientHeight / 2);
  // 大きさを k にして、板書の中の (bx, by) を、画面の中の (px, py) に置く。字は絵（SVG）の大きさで描き直すので、途中でもにじまない
  function setK(k, bx, by, px, py) {
    k = clampK(k);
    S.k = k; S.whole = k <= fit() + 0.002;
    const R = kMax(); // 絵を描いておく大きさ
    if (U.R !== R) { U.R = R; U.svg.setAttribute("width", Math.ceil(W * R)); U.svg.setAttribute("height", Math.ceil(H * R)); }
    U.inn.style.width = `${Math.floor(W * k)}px`; U.inn.style.height = `${Math.floor(H * k)}px`;
    U.svg.style.transform = `scale(${k / R})`;
    // 変わったときだけ書きかえる（広げている間、毎コマ書きかえると、ページの部品の見張りが毎コマ動いて重くなる）
    const label = S.whole ? "🔍 大きく" : "全体を見る", hide = near() - fit() < 0.05;
    if (U.z.textContent !== label) U.z.textContent = label;
    if (U.z.hidden !== hide) U.z.hidden = hide;
    if (bx != null) { const [ox, oy] = off(k); U.sc.scrollLeft = bx * k + ox - px; U.sc.scrollTop = by * k + oy - py; }
    S.c = center();
  }
  // 「全体を見る」「大きく」（途中の大きさからでも）。(cx, cy) は板書の中の場所で、画面の真ん中に来るようにする
  function zoom(whole, cx, cy) {
    const w = U.sc.clientWidth / 2, h = U.sc.clientHeight / 2;
    if (cx == null) setK(whole ? fit() : near()); else setK(whole ? fit() : near(), cx, cy, w, h);
  }
  function see(b) { // 札で隠れないように、箱を見える所へ
    const k = S.k, sc = U.sc, bw = b.rx * 2 * k, bh = b.ry * 2 * k;
    sc.scrollTo({ left: (b.x - b.rx) * k - Math.max(8, (sc.clientWidth - bw) / 2), top: (b.y - b.ry) * k - Math.max(8, (sc.clientHeight - bh) / 2), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  async function songsOf(b) {
    const R = await ctx.rp(), all = ctx.songs ? await ctx.songs() : [], out = [];
    if (!R) return { R: null, list: out };
    await R.prep();
    for (const w of b.who) {
      const n = U.find(w);
      if (!n) continue;
      let x = R.pickNow(n.id, (n.rooms || [])[0], n.name);
      if (!x) { const q = all.find((z) => z.id === n.id && z.v && !(ctx.blocked && ctx.blocked(z.v))); if (q) x = { video_id: q.v, title: q.t }; }
      if (x && x.video_id) out.push({ video_id: x.video_id, title: x.title || "", artist: ctx.name(n), artist_id: n.id });
    }
    return { R, list: out };
  }
  function close() {
    S.sel = null; U.card.hidden = true; U.card.replaceChildren();
    U.svg.classList.remove("picked");
    for (const e of U.svg.querySelectorAll(".sel")) e.classList.remove("sel");
  }
  async function open(id, focus) {
    const b = BY.get(id);
    if (!b) return;
    close();
    S.sel = id;
    U.svg.classList.add("picked");
    U.svg.querySelector(`.rk-box[data-id="${id}"]`).classList.add("sel");
    for (const l of U.svg.querySelectorAll(".rk-line")) if (l.dataset.f === id || l.dataset.t === id) l.classList.add("sel");
    const head = el("div", "rk-card-head"), h3 = el("h3", "", b.ja);
    h3.append(el("small", "", b.when));
    head.append(h3, btn("rk-x", "×", () => { close(); const g = U.svg.querySelector(`.rk-box[data-id="${id}"]`); if (g && focus) g.focus({ preventScroll: true }); }, "閉じる"));
    const tools = el("div", "rk-tools"), ul = el("ul", "rk-list"), rows = new Map();
    for (const w of b.who) {
      const n = U.find(w), li = el("li");
      if (n) {
        const go = btn("rk-go", "", () => ctx.go(n), `${ctx.name(n)}の黒板へ`);
        go.append(ctx.face(n, 36), el("span", "", ctx.name(n)));
        li.dataset.id = n.id; li.append(go); rows.set(n.id, li);
      } else {
        const d = el("div", "rk-none", w);
        d.append(el("small", "", "まだ黒板にいません"));
        li.append(d);
        if (ctx.ask) li.append(btn("rk-b", "調べる", () => ctx.ask(w), `${w}を調べる`));
      }
      ul.append(li);
    }
    // どの人からどの人へ（黒板のデータの「影響」の線。この板書の街どうしの分）
    const pairs = (label, list, other) => {
      if (!list.length) return null;
      const d = el("div"), g = new Map(), u2 = el("ul", "rk-pairs");
      for (const p of list) { const k = other(p); if (!g.has(k)) g.set(k, []); g.get(k).push(p); }
      d.append(el("h4", "", label));
      const row = el("div", "rk-rel");
      for (const k of g.keys()) { const q = BY.get(k); row.append(btn("rk-b", `${q.ja}（${q.when}）`, () => open(k, focus))); }
      const named = [...g.values()].map((l) => l.slice(0, 2)).flat().slice(0, 8);
      for (const p of named) u2.append(el("li", "", `${ctx.name(p.a)} → ${ctx.name(p.b)}`));
      d.append(u2, row);
      return d;
    };
    const L = links();
    const from = pairs("影響を受けた街", L.filter((p) => p.t === id), (p) => p.f), to = pairs("影響を与えた街", L.filter((p) => p.f === id), (p) => p.t);
    U.card.replaceChildren(...[head, el("p", "rk-note", b.note), tools, ul, from, to].filter(Boolean));
    U.card.hidden = false; U.card.scrollTop = 0;
    if (S.whole) zoom(true);
    requestAnimationFrame(() => { if (S.sel === id) see(b); });
    if (focus) U.card.querySelector(".rk-x").focus({ preventScroll: true });
    glow();
    const { R, list } = await songsOf(b);
    if (S.sel !== id || !R || !list.length) return;
    const play = (i, one) => { R.start(`♡rock-${id}`, `${b.ja}（${b.when}）`, list, i, one ? list[i].artist_id : null, null, "rock"); clearInterval(T); T = setInterval(glow, 300); };
    tools.append(btn("rk-b rk-play", list.length > 1 ? `▶ 順に聴く（${list.length}曲）` : "▶ 聴く", () => play(0, false)));
    list.forEach((q, i) => rows.get(q.artist_id).append(btn("rk-one", "▶", () => play(i, false), `${q.artist}「${q.title}」を聴く`)));
  }
  function glow() {
    const st = window.RoomPlayer && window.RoomPlayer._state ? window.RoomPlayer._state() : null, id = st && st.state !== "idle" && st.song ? st.song.artist_id : null;
    if (!U) return;
    for (const e of U.svg.querySelectorAll(".rk-who")) e.classList.toggle("on", !!id && e.dataset.who === id);
    for (const e of U.card.querySelectorAll("li")) e.classList.toggle("on", !!id && e.dataset.id === id);
    if (!id || !V || V.hidden) { clearInterval(T); T = 0; }
  }
  function build() {
    if (!doc.getElementById("rock-style")) { const st = el("style"); st.id = "rock-style"; st.textContent = css; doc.head.append(st); }
    V = el("section", "view"); V.id = "rock"; V.setAttribute("aria-label", "ロックの街めぐり");
    (doc.getElementById("app") || doc.body).append(V);
    const head = el("div", "rk-head"), z = btn("chip rk-zoom", "全体を見る", () => zoom(!S.whole, ...center()));
    head.append(btn("chip rk-back", "← 戻る", () => ctx.back()), el("h2", "", "ロックの街めぐり"), z);
    const main = el("div", "rk-main"), sc = el("div", "rk-scroll"), card = el("div", "rk-card");
    card.hidden = true; card.setAttribute("aria-live", "off");
    const find = finder(ctx.nodes()), svg = board(find);
    const inn = el("div", "rk-in"), du = el("div", "rk-dust"); du.style.backgroundImage = dust(); inn.append(svg, du); sc.append(inn); main.append(sc, card); V.append(head, main);
    U = { z, sc, svg, card, find, inn, src: ctx.nodes() };
    // 箱を押す。PC ではつかんで動かせる（動かしたときは、押したことにしない）
    // 2本の指で広げる・縮める（指示書 133）。指の間の板書の場所が、指の間に残る。1本の指はブラウザのスクロールのまま
    // PC は Ctrl を押しながらホイール（トラックパッドの2本の指も、ブラウザが Ctrl つきのホイールとして送る）
    let P = null, want = null, raf = 0;
    const local = (x, y) => { const r = sc.getBoundingClientRect(); return [x - r.left - sc.clientLeft, y - r.top - sc.clientTop]; };
    const two = (t) => { const [a, b] = [t[0], t[1]], [px, py] = local((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2); return { px, py, d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1 }; };
    const apply = () => { raf = 0; if (want) { const q = want; want = null; setK(q.k, q.bx, q.by, q.px, q.py); } };
    const later = (q) => { want = q; if (!raf) raf = requestAnimationFrame(apply); };
    sc.addEventListener("touchstart", (e) => {
      if (e.touches.length !== 2) return;
      if (e.cancelable) e.preventDefault();
      const m = two(e.touches), [bx, by] = toBoard(m.px, m.py);
      P = { d0: m.d, k0: S.k, bx, by };
    }, { passive: false });
    sc.addEventListener("touchmove", (e) => {
      if (!P || e.touches.length !== 2) return;
      if (e.cancelable) e.preventDefault();
      const m = two(e.touches);
      later({ k: P.k0 * (m.d / P.d0), bx: P.bx, by: P.by, px: m.px, py: m.py });
    }, { passive: false });
    const endTouch = (e) => { if (P && e.touches.length < 2) { P = null; S.pinchAt = performance.now(); } };
    sc.addEventListener("touchend", endTouch); sc.addEventListener("touchcancel", endTouch);
    sc.addEventListener("wheel", (e) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const [px, py] = local(e.clientX, e.clientY), [bx, by] = want ? [want.bx, want.by] : toBoard(px, py), k = want ? want.k : S.k;
      later({ k: k * Math.exp(-Math.max(-120, Math.min(120, e.deltaY)) * 0.0025), bx, by, px, py });
    }, { passive: false });
    sc.addEventListener("scroll", () => { if (!P && !want && sc.clientWidth === S.cw && sc.clientHeight === S.ch) S.c = center(); }, { passive: true });
    let dn = null, moved = false;
    sc.addEventListener("pointerdown", (e) => { moved = false; if (e.pointerType === "mouse" && e.button === 0) dn = { x: e.clientX, y: e.clientY, l: sc.scrollLeft, t: sc.scrollTop }; });
    addEventListener("pointermove", (e) => { if (!dn) return; const dx = e.clientX - dn.x, dy = e.clientY - dn.y; if (!moved && Math.hypot(dx, dy) < 6) return; moved = true; sc.classList.add("drag"); sc.scrollLeft = dn.l - dx; sc.scrollTop = dn.t - dy; });
    addEventListener("pointerup", () => { dn = null; sc.classList.remove("drag"); });
    svg.addEventListener("click", (e) => {
      if (moved) { moved = false; return; }
      if (P || performance.now() - (S.pinchAt || -1e9) < 500) return; // 指で広げている途中・広げた直後は、押したことにしない
      const g = e.target.closest(".rk-box");
      if (g) { if (S.whole && !U.z.hidden) { const b = BY.get(g.dataset.id); zoom(false, b.x, b.y); } open(g.dataset.id); } else if (S.sel) close();
    });
    svg.addEventListener("keydown", (e) => { const g = e.target.closest(".rk-box"); if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); open(g.dataset.id, true); } });
    V.addEventListener("keydown", (e) => { if (e.key === "Escape" && S.sel) { e.stopPropagation(); const id = S.sel; close(); svg.querySelector(`.rk-box[data-id="${id}"]`).focus({ preventScroll: true }); } });
    // 小さいプレーヤーが出て画面が縮んだとき・向きを変えたとき: 見ていた所（真ん中）を真ん中に残す。大きさは今のまま（入らなければ入る大きさに）
    new ResizeObserver(() => {
      if (V.hidden || !sc.clientWidth) return;
      if (sc.clientWidth === S.cw && sc.clientHeight === S.ch) return;
      S.cw = sc.clientWidth; S.ch = sc.clientHeight;
      const [cx, cy] = S.c || center();
      setK(S.whole ? fit() : S.k, cx, cy, sc.clientWidth / 2, sc.clientHeight / 2);
      if (S.sel) see(BY.get(S.sel));
    }).observe(sc);
  }
  function show(c) {
    ctx = c;
    if (V && U.src !== ctx.nodes()) { V.remove(); V = null; S.sel = null; }
    const first = !V;
    if (first) build();
    V.hidden = false;
    if (first) { S.cw = U.sc.clientWidth; S.ch = U.sc.clientHeight; zoom(false); U.sc.scrollLeft = 0; U.sc.scrollTop = Math.max(0, 560 * S.k - U.sc.clientHeight / 2); S.c = center(); }
    glow();
    if (!T) T = setInterval(glow, 300);
  }
  function hide() { if (V) V.hidden = true; }
  window.RockMap = { show, hide, mini, open, BOX, ARROW, MEMO, _pts: pts, _find: finder, _links: () => links(), _state: () => ({ sel: S.sel, k: S.k, whole: S.whole, min: U ? fit() : 0, max: U ? kMax() : 0, near: U ? near() : 0, c: U ? center() : null }) };
})();
