/* ロックの歴史の板書（raijyo さんの希望 2027-01-02）。ホールの壁に飾り、押すと大きく開く。住所は #/rock/
 * 箱（ジャンル）と矢印は、よくある「ロックの系図」の考え方をもとにした大まかな見取り図。代表的な人の名前を箱の下に並べる。
 * 名前は黒板のデータ（graph.json）の英語の名前と合わせる。黒板にいない人は、うすい字で出し、箱を開くとリクエストへ進める。
 * 箱を押すと、つながる矢印が光り、下（スマホ）か右（PC）の札に、その人たちと「順に聴く」を出す。
 */
(function () {
  const doc = document, NS = "http://www.w3.org/2000/svg";
  const W = 1920, H = 1300, BW = 190, BH = 58, LH = 21, TOP = 96;
  const COL = [40, 270, 560, 850, 1130, 1410, 1690];
  // [id, 英語, 日本語, 列, 高さ, [代表的な人], 2列で書くか]
  const BOX = [
    ["country", "COUNTRY", "カントリー", 0, 240, ["Jimmie Rodgers", "Hank Williams", "Johnny Cash"]],
    ["blues", "BLUES", "ブルース", 0, 640, ["Robert Johnson", "Muddy Waters", "B. B. King"]],
    ["jazz", "JAZZ", "ジャズ", 0, 960, ["Louis Armstrong", "Miles Davis"]],
    ["folk", "FOLK", "フォーク", 1, 120, ["The Kingston Trio", "Joan Baez", "Peter, Paul and Mary", "Bob Dylan"]],
    ["rockabilly", "ROCKABILLY", "ロカビリー", 1, 380, ["Elvis Presley", "Carl Perkins", "Gene Vincent", "The Everly Brothers", "Buddy Holly", "Roy Orbison", "Eddie Cochran"]],
    ["rnb", "R&B", "リズム・アンド・ブルース", 1, 640, ["Fats Domino", "Little Richard", "Chuck Berry", "Ray Charles", "Bo Diddley", "Ike & Tina Turner"]],
    ["doowop", "DOO WOP", "ドゥーワップ", 1, 900, ["The Platters", "The Coasters", "The Drifters", "The Temptations"]],
    ["folkrock", "FOLK ROCK", "フォークロック", 2, 110, ["The Band", "Van Morrison", "Dave Mason", "Creedence Clearwater Revival", "Jackson Browne", "Simon & Garfunkel"]],
    ["british", "BRITISH INVASION", "イギリス勢の上陸", 2, 390, ["The Beatles", "The Rolling Stones", "The Kinks", "The Animals", "The Yardbirds", "Cream"]],
    ["soul", "SOUL", "ソウル", 2, 612, ["Sam Cooke", "Otis Redding", "Aretha Franklin", "James Brown", "Marvin Gaye", "Stevie Wonder", "Diana Ross", "Gladys Knight & the Pips", "Isaac Hayes", "Al Green", "Sly & the Family Stone"]],
    ["funk", "FUNK", "ファンク", 2, 985, ["Parliament", "Funkadelic", "Con Funk Shun", "Prince", "The Isley Brothers", "Rick James"]],
    ["pop", "POP ROCK", "ポップロック", 3, 200, ["The Beach Boys", "The Byrds", "Neil Young", "Crosby, Stills & Nash", "Neil Diamond", "Elton John", "Kiss", "Fleetwood Mac", "Bonnie Raitt", "The Go-Go's"]],
    ["psychedelic", "PSYCHEDELIC", "サイケデリックロック", 3, 540, ["Jimi Hendrix", "Janis Joplin", "The Doors", "Jefferson Airplane", "Grateful Dead", "The Velvet Underground"]],
    ["southern", "SOUTHERN ROCK", "サザンロック", 3, 770, ["The Allman Brothers Band", "Lynyrd Skynyrd", "ZZ Top", "Black Oak Arkansas", "Molly Hatchet", "Little Feat", "Dr. John"]],
    ["disco", "DISCO", "ディスコ", 3, 1020, ["Bee Gees", "Donna Summer", "Village People", "KC and the Sunshine Band"]],
    ["hard", "HARD ROCK", "ハードロック", 4, 300, ["The Who", "Led Zeppelin", "Deep Purple", "Aerosmith", "AC/DC", "Van Halen", "Grand Funk Railroad", "Ted Nugent"]],
    ["prog", "PROG ROCK", "プログレッシブロック", 4, 590, ["Pink Floyd", "King Crimson", "Yes", "Genesis", "Jethro Tull", "Rush", "Electric Light Orchestra"]],
    ["glam", "GLAM ROCK", "グラムロック", 4, 830, ["David Bowie", "T. Rex", "Roxy Music", "Alice Cooper"]],
    ["rap", "RAP", "ラップ", 4, 1050, ["Run-DMC", "LL Cool J", "Beastie Boys", "Public Enemy", "N.W.A", "Ice Cube", "Ice-T", "Dr. Dre", "Snoop Dogg", "Geto Boys"], true],
    ["newwave", "NEW WAVE", "ニューウェイヴ", 5, 110, ["Talking Heads", "Blondie", "Devo", "The Police", "Elvis Costello", "Pretenders", "Eurythmics", "The B-52's"]],
    ["punk", "PUNK", "パンク", 5, 420, ["Iggy Pop", "Ramones", "Patti Smith", "Richard Hell", "Sex Pistols", "The Clash", "Buzzcocks", "Siouxsie and the Banshees"]],
    ["odd", "?", "分類できない人たち", 5, 690, ["Frank Zappa", "Captain Beefheart", "Can", "The Residents"]],
    ["hiphop", "HIP HOP", "ヒップホップ", 5, 960, ["The Sugarhill Gang", "Doug E. Fresh", "Eric B. & Rakim", "Boogie Down Productions", "Salt-N-Pepa"]],
    ["grunge", "GRUNGE", "グランジ", 6, 110, ["Nirvana", "Pearl Jam", "Soundgarden", "Alice in Chains", "Mudhoney"]],
    ["metal", "HEAVY METAL", "ヘヴィメタル", 6, 340, ["Black Sabbath", "Judas Priest", "Motörhead", "Iron Maiden", "Dio", "Metallica"]],
    ["eighties", "80's UNDERGROUND", "80年代のインディー勢", 6, 620, ["Dead Kennedys", "Hüsker Dü", "The Replacements", "Minutemen", "Meat Puppets", "Butthole Surfers", "Sonic Youth", "Fugazi"]],
  ].map(([id, en, ja, c, y, who, two]) => ({ id, en, ja, x: COL[c], y, who, two: !!two, c }));
  const BY = new Map(BOX.map((b) => [b.id, b]));
  // 黒板のデータと書き方が違う名前
  const ALIAS = { "Crosby, Stills & Nash": ["Crosby, Stills, Nash & Young"], "Sly & the Family Stone": ["Sly and the Family Stone"], "Richard Hell": ["Richard Hell and the Voidoids"], "Ike & Tina Turner": ["Tina Turner"] };
  // 矢印 [から, まで, 形]。形: 省くと右→左のまっすぐ。v: 縦（箱の右寄り）、l: 左側を回る、配列: 通る点
  const ARROW = [
    ["country", "folk"], ["country", "rockabilly"], ["blues", "rnb"], ["blues", "jazz", "dash"],
    ["folk", "folkrock"], ["rnb", "rockabilly", "v"], ["rnb", "doowop", "v"], ["rockabilly", "british"],
    ["doowop", "soul"], ["doowop", "funk"], ["british", "folkrock", "l"], ["british", "soul", "v"],
    ["folkrock", "newwave", null, -16, 14], ["british", "pop"], ["british", "hard", [[880, 496], [1020, 500]], 14, 6],
    ["rnb", "hard", [[590, 597], [750, 590], [860, 524], [1040, 516]], -14, 20], ["soul", "psychedelic"], ["funk", "disco"],
    ["pop", "newwave", null, -12, 18], ["pop", "hard"], ["psychedelic", "hard", null, -18, 28], ["psychedelic", "prog", null, 0, 0], ["psychedelic", "glam", null, 18, 0], ["psychedelic", "southern", "v"],
    ["hard", "newwave", null, -18, 26], ["hard", "grunge", [[1420, 366], [1590, 352], [1650, 250]], 0, 12], ["hard", "punk", null, 18, 0], ["prog", "odd"],
    ["disco", "hiphop", [[1120, 1026], [1330, 1010]], -14, 10], ["disco", "rap", null, 14, 0],
    ["newwave", "grunge"], ["metal", "grunge", "v"], ["metal", "punk", "r"], ["punk", "eighties"],
  ];
  const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/^the\s+/, "").replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
  const boxH = (b) => BH + 6 + Math.ceil(b.who.length / (b.two ? 2 : 1)) * LH;

  // ---------------------------------------------------------------- 矢印の形
  function curve(p) { // 点を通るなめらかな線
    let d = `M${p[0][0]} ${p[0][1]}`;
    if (p.length === 2) return `${d}L${p[1][0]} ${p[1][1]}`;
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i - 1] || p[i], b = p[i], c = p[i + 1], e = p[i + 2] || c;
      d += `C${(b[0] + (c[0] - a[0]) / 6).toFixed(1)} ${(b[1] + (c[1] - a[1]) / 6).toFixed(1)} ${(c[0] - (e[0] - b[0]) / 6).toFixed(1)} ${(c[1] - (e[1] - b[1]) / 6).toFixed(1)} ${c[0]} ${c[1]}`;
    }
    return d;
  }
  function pts([f, t, how, da = 0, db = 0]) {
    const a = BY.get(f), b = BY.get(t), down = b.y > a.y;
    if (how === "v" || how === "dash") { const x = a.x + (how === "dash" ? 150 : 184); return [[x, down ? a.y + BH : a.y], [x, down ? b.y : b.y + BH]]; }
    if (how === "l") { const s = down ? a.y + BH : a.y, e = down ? b.y : b.y + BH; return [[a.x, s + 8], [a.x - 22, (s + e) / 2], [b.x, e - 8]]; }
    if (how === "r") return [[a.x, a.y + BH / 2], [b.x + BW, b.y + BH / 2]];
    return [[a.x + BW, a.y + BH / 2 + da], ...(Array.isArray(how) ? how : []), [b.x, b.y + BH / 2 + db]];
  }
  const s = (tag, at, text) => { const e = doc.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); if (text != null) e.textContent = text; return e; };

  // ---------------------------------------------------------------- 板書の絵
  function board(find, name) {
    const v = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "rk-svg", role: "group", "aria-label": "ロックの歴史の板書" });
    const defs = s("defs", {});
    for (const [id, c] of [["rk-a", "#f4f1e6"], ["rk-b", "#ffd95a"]]) { const m = s("marker", { id, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 15, markerHeight: 15, markerUnits: "userSpaceOnUse", orient: "auto" }); m.append(s("path", { d: "M0 0L10 5L0 10z", fill: c })); defs.append(m); }
    v.append(defs, s("text", { x: W / 2, y: 62, class: "rk-title", "text-anchor": "middle" }, "HISTORY OF ROCK"));
    const lines = s("g", { class: "rk-lines" });
    for (const q of ARROW) lines.append(s("path", { d: curve(pts(q)), class: `rk-line${q[2] === "dash" ? " dash" : ""}`, "data-f": q[0], "data-t": q[1] }));
    v.append(lines);
    for (const b of BOX) {
      const g = s("g", { class: "rk-box", "data-id": b.id, role: "button", tabindex: 0, "aria-label": `${b.en === "?" ? "" : `${b.en} `}${b.ja}: 人と曲を見る` });
      g.append(s("rect", { x: b.x - 8, y: b.y - 6, width: BW + 16, height: boxH(b) + 8, class: "rk-hit" }), s("rect", { x: b.x, y: b.y, width: BW, height: BH, class: "rk-frame" }));
      const en = s("text", { x: b.x + BW / 2, y: b.y + 30, class: "rk-en", "text-anchor": "middle" }, b.en);
      if (b.en.length > 12) { en.setAttribute("textLength", BW - 16); en.setAttribute("lengthAdjust", "spacingAndGlyphs"); }
      g.append(en, s("text", { x: b.x + BW / 2, y: b.y + 49, class: "rk-ja", "text-anchor": "middle" }, b.ja));
      b.who.forEach((w, i) => {
        const n = find(w), half = Math.ceil(b.who.length / 2), x = b.x + 4 + (b.two && i >= half ? 108 : 0), y = b.y + BH + 20 + (b.two && i >= half ? i - half : i) * LH;
        g.append(s("text", { x, y, class: `rk-who${n ? "" : " off"}`, ...(n ? { "data-who": n.id } : {}) }, w));
      });
      v.append(g);
    }
    return v;
  }
  // ホールの壁の小さな絵（ドット。箱と線と、名前の代わりの短い線）
  function mini(cv) {
    const w = (cv.width = 184), h = (cv.height = 100), g = cv.getContext("2d"), k = (w - 8) / (W - 70), X = (x) => Math.round(4 + (x - 35) * k), Y = (y) => Math.round(17 + (y - TOP) * ((h - 20) / (H - TOP)));
    const dot = (x, y, c) => { g.fillStyle = c; g.fillRect(x, y, 1, 1); };
    const line = (x0, y0, x1, y1, c) => { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1); for (let i = 0; i <= n; i++) dot(Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n), c); };
    g.clearRect(0, 0, w, h);
    for (const q of ARROW) { const p = pts(q); for (let i = 0; i + 1 < p.length; i++) line(X(p[i][0]), Y(p[i][1]), X(p[i + 1][0]), Y(p[i + 1][1]), "#8fb09a"); }
    for (const b of BOX) {
      const x = X(b.x), y = Y(b.y), bw = Math.round(BW * k), bh = 5;
      g.fillStyle = "#235540"; g.fillRect(x, y, bw, bh);
      line(x, y, x + bw, y, "#f4f1e6"); line(x, y + bh, x + bw, y + bh, "#f4f1e6"); line(x, y, x, y + bh, "#f4f1e6"); line(x + bw, y, x + bw, y + bh, "#f4f1e6");
      line(x + 3, y + 2, x + bw - 3, y + 2, "#ffe9a0");
      for (let i = 0; i < Math.min(5, Math.floor(b.who.length / 1.6)); i++) line(x + 1, y + bh + 2 + i * 2, x + 6 + ((i * 5 + b.who.length) % 8), y + bh + 2 + i * 2, "#a9c2b0");
    }
  }

  // ---------------------------------------------------------------- 画面
  const css = `
#rock { position: fixed; inset: 0; z-index: 40; background: #3a2716; color: #f4f1e6; display: flex; flex-direction: column; box-sizing: border-box; padding-top: env(safe-area-inset-top); }
#rock[hidden] { display: none; }
#rock .rk-head { flex: none; display: flex; align-items: center; gap: 8px; padding: 8px 10px; flex-wrap: wrap; }
#rock .rk-head h2 { margin: 0; font-size: 20px; flex: 1; min-width: 0; }
#rock .rk-head button { min-height: 44px; min-width: 44px; }
#rock .rk-main { flex: 1; min-height: 0; display: flex; flex-direction: column; }
#rock .rk-scroll { flex: 1; min-height: 0; min-width: 0; overflow: auto; overscroll-behavior: contain; background: #235540; border: 6px solid #6a4424; border-radius: 4px; cursor: grab; }
#rock .rk-scroll.drag { cursor: grabbing; user-select: none; }
#rock .rk-svg { display: block; margin: auto; font-family: var(--font); }
#rock .rk-title { font-size: 52px; letter-spacing: 6px; fill: #f4f1e6; font-weight: 700; }
#rock .rk-line { fill: none; stroke: #f4f1e6; stroke-width: 2; opacity: .75; marker-end: url(#rk-a); }
#rock .rk-line.dash { stroke-dasharray: 9 8; marker-end: none; }
#rock .rk-box { cursor: pointer; outline: none; }
#rock .rk-hit { fill: transparent; }
#rock .rk-frame { fill: #235540; stroke: #f4f1e6; stroke-width: 3; }
#rock .rk-en { font-size: 23px; font-weight: 700; fill: #f4f1e6; }
#rock .rk-ja { font-size: 14px; fill: #ffe9a0; }
#rock .rk-who { font-size: 16px; fill: #f4f1e6; paint-order: stroke; stroke: #235540; stroke-width: 4px; }
#rock .rk-who.off { fill: #a9c2b0; }
#rock .rk-who.on { fill: #ffd95a; font-weight: 700; }
#rock .rk-box:focus-visible .rk-frame, #rock .rk-box:hover .rk-frame { stroke: #ffd95a; }
#rock .rk-box.sel .rk-frame { stroke: #ffd95a; fill: #1b4332; }
#rock .rk-svg.picked .rk-line { opacity: .25; }
#rock .rk-svg.picked .rk-line.sel { opacity: 1; stroke: #ffd95a; stroke-width: 4; }
#rock .rk-svg.picked .rk-line.sel:not(.dash) { marker-end: url(#rk-b); }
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
    for (const n of nodes) { const k = norm(n.name), o = M.get(k); if (!o || (n.deg || 0) > (o.deg || 0)) M.set(k, n); }
    return (w) => M.get(norm(w)) || (ALIAS[w] || []).map((a) => M.get(norm(a))).find(Boolean) || null;
  }
  const fit = () => Math.min((U.sc.clientWidth - 2) / W, (U.sc.clientHeight - 2) / H);
  const near = () => Math.max(fit(), Math.min(1.1, Math.max(0.85, (U.sc.clientWidth - 2) / W)));
  // 大きさを変える。(cx, cy) は板書の中の場所で、画面の真ん中に来るようにする
  function zoom(whole, cx, cy) {
    const k = whole ? fit() : near();
    S.k = k; S.whole = whole;
    U.svg.setAttribute("width", Math.floor(W * k)); U.svg.setAttribute("height", Math.floor(H * k));
    U.z.textContent = whole ? "🔍 大きく" : "全体を見る";
    U.z.hidden = near() - fit() < 0.05;
    if (cx != null) { U.sc.scrollLeft = cx * k - U.sc.clientWidth / 2; U.sc.scrollTop = cy * k - U.sc.clientHeight / 2; }
  }
  function see(b) { // 札で隠れないように、箱を見える所へ
    const k = S.k, sc = U.sc, bw = BW * k, bh = boxH(b) * k;
    sc.scrollTo({ left: b.x * k - Math.max(8, (sc.clientWidth - bw) / 2), top: b.y * k - Math.max(8, (sc.clientHeight - bh) / 2), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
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
    const head = el("div", "rk-card-head"), h3 = el("h3", "", b.en === "?" ? b.ja : b.en);
    if (b.en !== "?") h3.append(el("small", "", b.ja));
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
    const rel = (label, ids) => { if (!ids.length) return null; const d = el("div", "rk-rel"); d.append(el("span", "", label)); for (const x of ids) { const q = BY.get(x); d.append(btn("rk-b", q.en === "?" ? q.ja : q.en, () => open(x, focus))); } return d; };
    const from = rel("ここから来た:", ARROW.filter((a) => a[1] === id && a[2] !== "dash").map((a) => a[0])), to = rel("ここへつながる:", ARROW.filter((a) => a[0] === id && a[2] !== "dash").map((a) => a[1])), by = rel("近い仲間:", ARROW.filter((a) => a[2] === "dash" && (a[0] === id || a[1] === id)).map((a) => (a[0] === id ? a[1] : a[0])));
    U.card.replaceChildren(...[head, tools, ul, from, to, by].filter(Boolean));
    U.card.hidden = false; U.card.scrollTop = 0;
    if (S.whole) zoom(true);
    requestAnimationFrame(() => { if (S.sel === id) see(b); });
    if (focus) U.card.querySelector(".rk-x").focus({ preventScroll: true });
    glow();
    const { R, list } = await songsOf(b);
    if (S.sel !== id || !R || !list.length) return;
    const play = (i, one) => { R.start(`♡rock-${id}`, b.en === "?" ? b.ja : b.en, list, i, one ? list[i].artist_id : null, null, "rock"); clearInterval(T); T = setInterval(glow, 300); };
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
    V = el("section", "view"); V.id = "rock"; V.setAttribute("aria-label", "ロックの歴史");
    (doc.getElementById("app") || doc.body).append(V);
    const head = el("div", "rk-head"), z = btn("chip rk-zoom", "全体を見る", () => zoom(!S.whole, (U.sc.scrollLeft + U.sc.clientWidth / 2) / S.k, (U.sc.scrollTop + U.sc.clientHeight / 2) / S.k));
    head.append(btn("chip rk-back", "← 戻る", () => ctx.back()), el("h2", "", "ロックの歴史"), z);
    const main = el("div", "rk-main"), sc = el("div", "rk-scroll"), card = el("div", "rk-card");
    card.hidden = true; card.setAttribute("aria-live", "off");
    const find = finder(ctx.nodes()), svg = board(find);
    sc.append(svg); main.append(sc, card); V.append(head, main);
    U = { z, sc, svg, card, find, src: ctx.nodes() };
    // 箱を押す。PC ではつかんで動かせる（動かしたときは、押したことにしない）
    let dn = null, moved = false;
    sc.addEventListener("pointerdown", (e) => { moved = false; if (e.pointerType === "mouse" && e.button === 0) dn = { x: e.clientX, y: e.clientY, l: sc.scrollLeft, t: sc.scrollTop }; });
    addEventListener("pointermove", (e) => { if (!dn) return; const dx = e.clientX - dn.x, dy = e.clientY - dn.y; if (!moved && Math.hypot(dx, dy) < 6) return; moved = true; sc.classList.add("drag"); sc.scrollLeft = dn.l - dx; sc.scrollTop = dn.t - dy; });
    addEventListener("pointerup", () => { dn = null; sc.classList.remove("drag"); });
    svg.addEventListener("click", (e) => {
      if (moved) { moved = false; return; }
      const g = e.target.closest(".rk-box");
      if (g) { if (S.whole && !U.z.hidden) { const b = BY.get(g.dataset.id); zoom(false, b.x + BW / 2, b.y + boxH(b) / 2); } open(g.dataset.id); } else if (S.sel) close();
    });
    svg.addEventListener("keydown", (e) => { const g = e.target.closest(".rk-box"); if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); open(g.dataset.id, true); } });
    V.addEventListener("keydown", (e) => { if (e.key === "Escape" && S.sel) { e.stopPropagation(); const id = S.sel; close(); svg.querySelector(`.rk-box[data-id="${id}"]`).focus({ preventScroll: true }); } });
    new ResizeObserver(() => { if (V.hidden || !sc.clientWidth) return; const cx = (sc.scrollLeft + sc.clientWidth / 2) / S.k, cy = (sc.scrollTop + sc.clientHeight / 2) / S.k; zoom(S.whole, cx, cy); if (S.sel) see(BY.get(S.sel)); }).observe(sc);
  }
  function show(c) {
    ctx = c;
    if (V && U.src !== ctx.nodes()) { V.remove(); V = null; S.sel = null; }
    const first = !V;
    if (first) build();
    V.hidden = false;
    if (first) { zoom(false); U.sc.scrollLeft = 0; U.sc.scrollTop = Math.max(0, 420 * S.k - U.sc.clientHeight / 2); }
    glow();
    if (!T) T = setInterval(glow, 300);
  }
  function hide() { if (V) V.hidden = true; }
  window.RockMap = { show, hide, mini, open, BOX, ARROW, boxH, _find: finder, _state: () => ({ sel: S.sel, k: S.k, whole: S.whole }) };
})();
