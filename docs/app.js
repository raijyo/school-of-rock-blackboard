/* 音楽の学校 — 黒板の樹形図
 * データ: data/graph.json（scripts/build.py が作る）
 * 画面: #/ → 廊下, #/room/<教室>/<中心のアーティストID> → 教室
 */
(() => {
  "use strict";

  const SVGNS = "http://www.w3.org/2000/svg";
  const TYPES = {
    influence: { label: "影響（A → B は A が B に影響）", color: "#f4f1e6", dash: "" },
    similar: { label: "似ている（聴き手が重なる）", color: "#f3d86b", dash: "10 7" },
    member: { label: "メンバー・在籍", color: "#f4a7b9", dash: "2 6" },
    other: { label: "その他（共演など）", color: "#9fd3f0", dash: "14 5 3 5" },
  };
  const MIN_ROOM = 12; // これより少ない教室は「準備中」

  const state = {
    data: null,
    byId: new Map(),
    adj: new Map(),
    room: "rock",
    center: null,
    selected: null,
    expanded: new Set(),
    types: new Set(Object.keys(TYPES)),
    pos: new Map(), // 今の表示位置
    view: { x: 0, y: 0, k: 1 },
    ppy: { v: 70, h: 80 }, // 1年あたりの長さ（縦・横）
    faces: null,
  };

  const $ = (s) => document.querySelector(s);
  const el = (tag, attrs = {}, parent) => {
    const e = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    if (parent) parent.appendChild(e);
    return e;
  };
  const h = (tag, props = {}, ...children) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "class") e.className = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null) e.setAttribute(k, v);
    }
    for (const c of children.flat(Infinity)) if (c != null && c !== false) e.append(c);
    return e;
  };
  const isMobile = () => window.innerWidth < 640;
  // 日本版では日本語の名前で表示する
  const dispName = (n) => (state.edition === "jp" && n.ja ? n.ja : n.name);
  const roomName = (id) => (state.data.rooms.find((r) => r.id === id) || {}).name || id;
  const inRoom = (n, room = state.room) => n.rooms.includes(room);

  // ---------------------------------------------------------------- データ
  // 文字列から短い版番号を作る（FNV-1a）
  function hashText(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return (h >>> 0).toString(36);
  }
  const faceSheet = (sheet) => `img/faces-${sheet}.jpg${state.faces && state.faces.v ? `?v=${state.faces.v}` : ""}`;
  async function load() {
    const res = await fetch("data/graph.json", { cache: "no-cache" });
    state.full = await res.json();
    applyEdition(editionOf(location.hash));
    // 写真はなくても動くように
    try {
      const f = await fetch("data/faces.json", { cache: "no-cache" });
      if (f.ok) {
        const text = await f.text();
        state.faces = JSON.parse(text);
        // 写真のシートは faces.json と一緒に作り直される。faces.json の中身から版番号を作って
        // 画像のアドレスに付け、ブラウザに残った古いシートで別人の顔が出ないようにする
        state.faces.v = hashText(text);
      }
    } catch (_) { /* 写真なし */ }
    // ウンチク（Wikipedia の要約）も、なくても動くように
    fetch("data/about.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null))
      .then((a) => { state.about = a; }).catch(() => {});
  }

  // ---------------------------------------------------------------- 世界版と日本版
  // 日本版（#/jp/...）は日本のアーティストだけで学校を作る
  const editionOf = (hash) => (/^#\/jp(\/|$)/.test(hash || "") ? "jp" : "world");
  const H = (path) => (state.edition === "jp" ? "#/jp" : "#") + path;
  function applyEdition(ed) {
    state.edition = ed;
    const full = state.full;
    let data = full;
    if (ed === "jp") {
      const ids = new Set(full.nodes.filter((n) => n.jp).map((n) => n.id));
      const edges = full.edges.filter((e) => ids.has(e.s) && ids.has(e.t));
      const deg = new Map();
      for (const e of edges) { deg.set(e.s, (deg.get(e.s) || 0) + 1); deg.set(e.t, (deg.get(e.t) || 0) + 1); }
      const nodes = full.nodes.filter((n) => deg.get(n.id)).map((n) => ({ ...n, deg: deg.get(n.id) }));
      const rooms = full.rooms.map((r) => ({ ...r, count: nodes.filter((n) => n.rooms.includes(r.id)).length }));
      data = { ...full, nodes, edges, rooms };
    }
    state.data = { ...data, edition: ed }; // 学校の絵（school.js）にも、日本版かどうかを伝える
    state.byId = new Map();
    state.adj = new Map();
    for (const n of data.nodes) {
      state.byId.set(n.id, n);
      state.adj.set(n.id, []);
    }
    for (const e of data.edges) {
      if (!state.byId.has(e.s) || !state.byId.has(e.t)) continue;
      state.adj.get(e.s).push({ to: e.t, e });
      state.adj.get(e.t).push({ to: e.s, e });
    }
    for (const list of state.adj.values()) list.sort((a, b) => b.e.w - a.e.w);
    computeImportance();
    state.hasAreas = state.data.nodes.filter((n) => n.area).length > state.data.nodes.length * 0.2;
    const rb = $("#region-toggle");
    if (rb) rb.hidden = !state.hasAreas || ed === "jp";
    state.center = null;
    state.expanded.clear();
    state.lastRoom = null;
    const b = $("#school-edition");
    if (b) b.textContent = ed === "jp" ? "🌍 世界の学校へ" : "🗾 日本の学校へ";
  }

  // 本当に重要な人の順（ズームアウトしたとき残す順）。
  // 知名度（Wikipedia の言語版の数）× 影響を与えた数 × つながりの多さ。
  // バンドのメンバー個人は、バンドの方が有名ならバンドに譲る（例: フレディ・マーキュリーより Queen）
  function computeImportance() {
    const infl = new Map();
    for (const e of state.data.edges) {
      if (e.type === "influence") infl.set(e.s, (infl.get(e.s) || 0) + 1);
    }
    const base = new Map();
    for (const n of state.data.nodes) {
      const f = 1 + Math.log2(1 + (infl.get(n.id) || 0));
      // 日本版は海外での知名度（言語版の数）に引っぱられないよう、国内のつながりを重く見る
      base.set(n.id, state.edition === "jp"
        ? Math.sqrt(n.pop || 5) * f * Math.pow(n.deg || 1, 0.7)
        : (n.pop || 5) * f * Math.log2(2 + (n.deg || 0)));
    }
    state.importance = new Map();
    for (const n of state.data.nodes) {
      let v = base.get(n.id);
      // 定番リスト（data/canon*.txt）に載っている人は底上げ。日本版はとくに強く
      // （日本版は国内のデータが薄い名盤バンドも残るよう、下駄もはかせる）
      if (n.canon) v = state.edition === "jp" ? (v + 50) * 6 : v * 1.5;
      if (n.human) {
        for (const { to, e } of state.adj.get(n.id)) {
          const g = state.byId.get(to);
          if (e.type === "member" && g && !g.human && base.get(to) >= v * 0.6) { v *= 0.3; break; }
        }
      }
      state.importance.set(n.id, v);
    }
  }
  const importance = (id) => (state.importance && state.importance.get(id)) || 0;

  // ---------------------------------------------------------------- 廊下
  // 廊下はドット絵の学校。一覧で選ぶこともできる
  function showHallway() {
    $("#classroom").hidden = true;
    $("#hallway").hidden = true;
    document.title = "音楽の学校 — 音楽の系譜を黒板で";
    if (window.School && !state.listMode) {
      window.School.showCorridor(state.data, state.faces, state.lastRoom, (room, center) => go(room, center));
      return;
    }
    showList();
  }

  function showList() {
    if (window.School) window.School.hide();
    $("#hallway").hidden = false;
    document.title = "音楽の学校 — 音楽の系譜を黒板で";
    const doors = $("#doors");
    doors.replaceChildren();
    for (const r of state.data.rooms) {
      const open = r.count >= MIN_ROOM;
      doors.append(
        h("button", { class: "door", disabled: open ? null : "", onclick: () => go(r.id) },
          h("span", { class: "plate" }, r.name),
          h("span", { class: "window" }),
          h("span", { class: "knob" }),
          h("span", { class: "count" }, open ? `${r.count} 組` : "準備中"))
      );
    }
    const src = Object.entries(state.data.sources || {}).map(([k, v]) => `${k} ${v}`).join(" / ");
    $("#hallway-foot").innerHTML =
      `データ: <a href="https://www.wikidata.org/" target="_blank" rel="noopener">Wikidata</a>・` +
      `<a href="https://listenbrainz.org/" target="_blank" rel="noopener">ListenBrainz</a>・` +
      `<a href="https://musicbrainz.org/" target="_blank" rel="noopener">MusicBrainz</a>（CC0）と外部調査<br>` +
      `更新 ${state.data.generated}${src ? `（${src}）` : ""}`;
  }

  // ---------------------------------------------------------------- 教室
  function defaultCenter(room) {
    // その教室が「本籍」の人を優先（ロックの教室の真ん中がポップの人にならないように）
    let cand = state.data.nodes.filter((n) => n.rooms[0] === room);
    if (!cand.length) cand = state.data.nodes.filter((n) => inRoom(n, room));
    // 有名でもつながりが1本しかない人だと黒板がさみしいので、つながりの多さも見る
    cand.sort((a, b) => importance(b.id) - importance(a.id));
    return cand[0] && cand[0].id;
  }

  function go(room, center) {
    location.hash = H(`/room/${room}/${encodeURIComponent(center || defaultCenter(room) || "")}`);
  }

  function route() {
    const ed = editionOf(location.hash);
    if (ed !== state.edition) { applyEdition(ed); $("#classroom").hidden = true; }
    const hash = ed === "jp" ? "#" + (location.hash.slice(4) || "/") : location.hash;
    const m = hash.match(/^#\/room\/([^/]+)\/?(.*)$/);
    if (!m || !state.data.rooms.some((r) => r.id === m[1])) return showHallway();
    const room = m[1];
    let center = decodeURIComponent(m[2] || "");
    if (!state.byId.has(center)) center = defaultCenter(room);
    if (!center) return showHallway();
    const roomChanged = room !== state.room || $("#classroom").hidden;
    state.room = room;
    if (center !== state.center) state.expanded.clear();
    state.center = center;
    $("#hallway").hidden = true;
    if (window.School) window.School.hide();
    state.lastRoom = room;
    $("#classroom").hidden = false;
    const jpPrefix = state.edition === "jp" ? "日本の" : "";
    $("#room-title").textContent = `${jpPrefix}${roomName(room)}の教室`;
    document.title = `${jpPrefix}${roomName(room)}の教室 — ${state.byId.get(center).name}`;
    if (roomChanged) fillSearch();
    render(roomChanged);
    // スマホでは黒板を隠さないよう、タップされるまで詳細は出さない
    if (window.innerWidth >= 900 || !$("#panel").hidden) select(center);
    else markSelected(center);
  }

  function fillSearch() {
    const list = $("#artist-list");
    list.replaceChildren();
    const names = state.data.nodes.filter((n) => inRoom(n)).slice(0, 3000);
    for (const n of names) list.append(h("option", { value: n.ja && n.ja !== n.name ? `${n.name}（${n.ja}）` : n.name }));
  }

  function findByText(text) {
    const t = text.trim().toLowerCase().replace(/（.*）$/, "");
    if (!t) return null;
    const exact = state.data.nodes.find((n) => n.name.toLowerCase() === t || (n.ja || "").toLowerCase() === t);
    if (exact) return exact;
    return state.data.nodes.find((n) => n.name.toLowerCase().includes(t) || (n.ja || "").toLowerCase().includes(t));
  }

  // ---------------------------------------------------------------- 誰を描くか
  function buildTree() {
    // 多めに描いて、ズームの具合で有名な人から順に見せる（updateDetail）
    const k1 = isMobile() ? 18 : 26;
    const k2 = isMobile() ? 4 : 6;
    const kExp = isMobile() ? 10 : 14;
    const tree = new Map();
    tree.set(state.center, { id: state.center, depth: 0, parent: null, edge: null, children: [] });
    const queue = [state.center];
    const grow = () => { while (queue.length) {
      const id = queue.shift();
      const node = tree.get(id);
      const n = state.byId.get(id);
      // node.forward: 「後の時代へ続く」枝。今の時代まで線がつながるように、新しい人の方へだけ伸ばしていく
      const canGrow = node.depth < 2 || state.expanded.has(id) || node.forward;
      if (!canGrow || node.depth >= 8) continue;
      // よその教室の人（ドア）は、広げると言われないかぎり広げない
      if (node.depth > 0 && !inRoom(n) && !state.expanded.has(id)) continue;
      const limit = node.depth === 0 ? k1 : state.expanded.has(id) ? kExp : node.forward && node.depth >= 2 ? 0 : k2;
      let added = 0;
      for (const { to, e } of state.adj.get(id)) {
        if (added >= limit) break;
        if (!state.types.has(e.type) || tree.has(to)) continue;
        // 年が分からない人は年表のどこにも置けないので載せない（詳しい画面のつながり一覧には出る）
        if (!yearOf(to)) continue;
        tree.set(to, { id: to, depth: node.depth + 1, parent: id, edge: e, children: [] });
        node.children.push(to);
        queue.push(to);
        added++;
      }
      // 5年以上あとの人とのつながりを、強い順に少しだけ足す（時代を下っていく枝）
      const y0 = yearOf(id);
      let fwd = node.depth === 0 ? 4 : 2;
      for (const { to, e } of state.adj.get(id)) {
        if (fwd <= 0 || !y0) break;
        if (!state.types.has(e.type) || tree.has(to)) continue;
        const y = yearOf(to);
        if (!y || y < y0 + 5) continue;
        tree.set(to, { id: to, depth: node.depth + 1, parent: id, edge: e, children: [], forward: true });
        node.children.push(to);
        queue.push(to);
        fwd--;
      }
    } };
    grow();
    // 渡り歩いてきた人（枝の外にいた人も）からも枝を伸ばす
    for (const id of state.expanded) {
      if (tree.has(id) || !state.byId.has(id) || !yearOf(id)) continue;
      tree.set(id, { id, depth: 1, parent: null, edge: null, children: [] });
      queue.push(id);
      grow();
    }
    // つながりの枝に入らなかった同じ教室の人も、うしろに控えさせる。
    // ズームインしたときに、その時代の人がたくさん並ぶように（線はなくても年の位置に出る）
    const bgMax = isMobile() ? 200 : 700; // スマホは控えを減らして軽くする
    // 控えの人は、つながりの枝にいる人の時代の範囲だけ。ずっと昔の人がひとりいるだけで
    // 誰もいない何百年ぶんの年表が出てしまわないように
    const ys = [...tree.keys()].map(yearOf).filter(Boolean);
    const lo = Math.min(...ys) - 10, hi = Math.max(...ys) + 10;
    const bg = state.data.nodes.filter((n) => !tree.has(n.id) && n.rooms.includes(state.room) && n.since && n.since >= lo && n.since <= hi)
      .sort((a, b) => importance(b.id) - importance(a.id)).slice(0, bgMax);
    for (const n of bg) tree.set(n.id, { id: n.id, depth: 9, parent: null, edge: null, children: [], bg: true });
    layoutTimeline(tree);
    return tree;
  }

  // ---------------------------------------------------------------- 年表に並べる
  // スマホ（縦長）は上が古く下が新しい。PC（横長）は左が古く右が新しい
  // 縦横は画面の形で決める。「横向き」を選んでいれば、スマホでも左が古く右が新しい横の年表にする
  const isVertical = () => {
    if (localStorage.getItem("orient") === "h") return false;
    const r = svg().getBoundingClientRect();
    return r.height > r.width * 1.05;
  };

  function yearOf(id) {
    const n = state.byId.get(id);
    return n && n.since ? n.since : null;
  }

  function layoutTimeline(tree) {
    const vertical = isVertical();
    state.vertical = vertical;
    const ppy = state.ppy[vertical ? "v" : "h"];
    // 年が分からない人は、つながっている人の年の平均にする
    const years = new Map();
    for (const t of tree.values()) years.set(t.id, yearOf(t.id));
    for (let pass = 0; pass < 3; pass++) {
      for (const t of tree.values()) {
        if (years.get(t.id) != null) continue;
        const near = [t.parent, ...t.children].map((x) => years.get(x)).filter((y) => y != null);
        if (near.length) years.set(t.id, Math.round(near.reduce((a, b) => a + b, 0) / near.length));
      }
    }
    for (const t of tree.values()) if (years.get(t.id) == null) years.set(t.id, years.get(state.center) || 1970);
    const ys = [...years.values()];
    const minY = Math.floor(Math.min(...ys) / 10) * 10;
    const maxY = Math.ceil((Math.max(...ys) + 1) / 10) * 10;
    state.span = { minY, maxY, ppy };
    const pos = (y) => (y - minY) * ppy;

    for (const t of tree.values()) { t.year = years.get(t.id); t.tbase = pos(t.year); }
    // 有名な人から順に番号をつける（ズームアウトしたとき残す順番）
    // この教室が本業の人を優先（ロックの教室で歌謡ポップの大物ばかり残らないように）
    const fame = (t) => {
      const n = state.byId.get(t.id);
      // 枝に入っていない控えの人は、つながっている人より後回し（寄ったときに出てくる）
      return importance(t.id) * (n.rooms[0] === state.room ? 2 : inRoom(n) ? 1 : 0.5) * (t.bg ? 0.3 : 1);
    };
    const center = tree.get(state.center);
    const rest = [...tree.values()].filter((t) => t !== center).sort((a, b) => fame(b) - fame(a) || a.depth - b.depth);
    rest.forEach((t, i) => { t.rank = i + 1; });
    center.rank = 0;
    pack(tree, state.cardScale || 1, 400);
  }

  // 列に詰める。sc はカードの拡大率（ズームアウト中は大きくして読める大きさを保つ）。
  // 年の位置は動かさず、有名な人から順に、真ん中に近い空いた列へ。maxLane を超える人は隠す
  function pack(tree, sc, maxLane, maxShown = Infinity) {
    const v = state.vertical;
    const L = (v ? 118 : 215) * sc; // 時間の向きのカードの長さ
    const W = (v ? 150 : 92) * sc; // 列の間隔
    const lanes = new Map();
    const free = (lane, p) => !(lanes.get(lane) || []).some(([a, b]) => p < b && p + L > a);
    // 選んだ人とつながっている人を先に置く（光らせる人が重ならないように）
    const lit = state.forceLit || new Set();
    // 地域で絞っているときは、その地域の人を先に置いて見せる
    const pick = regionPick();
    const pri = (t) => (t.id === state.center ? -2 : t.id === state.selected || lit.has(t.id) ? -1 : pick && areaOf(t.id) === pick ? -0.5 : 0);
    const order = [...tree.values()].sort((a, b) => pri(a) - pri(b) || a.rank - b.rank);
    // 見せる人を決める: 有名な順に maxShown 人 ＋ 各年代の上位2人（引いても今の時代まで見えるように）
    const allowed = new Set(order.slice(0, maxShown).map((t) => t.id));
    const perDecade = new Map();
    for (const t of order) {
      const y = yearOf(t.id);
      if (!y) continue;
      const d = Math.floor(y / 10);
      const c = perDecade.get(d) || 0;
      if (c < 2) { allowed.add(t.id); perDecade.set(d, c + 1); }
    }
    allowed.add(state.center);
    if (state.selected) allowed.add(state.selected);
    for (const id of lit) allowed.add(id);
    // 地域で分けるときは、時間でない方の軸を地域の帯に分け、その中に詰める
    const bands = regionOn() ? makeBands(order.filter((t) => allowed.has(t.id)), maxLane) : null;
    state.bands = bands;
    let off = 0;
    for (const t of order) {
      if (!allowed.has(t.id)) {
        t.hidden = true;
        if (t.lane == null) t.lane = 0;
        const c = (t.lane - off) * W;
        if (v) { t.x = c; t.y = t.tbase; } else { t.x = t.tbase; t.y = c; }
        continue;
      }
      const p = t.tbase - L * 0.15;
      if (bands) {
        const b = bands.find((x) => x.id === areaOf(t.id));
        t.hidden = true;
        for (const k of b.lanes) {
          if (free(k, p)) {
            if (!lanes.has(k)) lanes.set(k, []);
            lanes.get(k).push([p, p + L]);
            t.lane = k;
            t.hidden = false;
            break;
          }
        }
        if (t.hidden) t.lane = b.lanes[0];
        // 真ん中の人の列を 0 にそろえる（ズームで帯の列数が変わっても、真ん中の人は動かない）
        if (t.id === state.center) off = t.lane;
        const c = (t.lane - off) * W;
        if (v) { t.x = c; t.y = t.tbase; } else { t.x = t.tbase; t.y = c; }
        continue;
      }
      const side = t.parent ? Math.sign(tree.get(t.parent).lane || 0) || 1 : 1;
      t.hidden = true;
      for (let d = 0; d <= maxLane * 2; d++) {
        const k = Math.ceil(d / 2) * (d % 2 ? side : -side);
        if (free(k, p)) {
          if (!lanes.has(k)) lanes.set(k, []);
          lanes.get(k).push([p, p + L]);
          t.lane = k;
          t.hidden = false;
          break;
        }
      }
      if (t.hidden && t.lane == null) t.lane = 0;
      const c = t.lane * W;
      if (v) { t.x = c; t.y = t.tbase; } else { t.x = t.tbase; t.y = c; }
    }
    const ls = order.filter((t) => !t.hidden).map((t) => t.lane);
    state.laneOff = bands ? off : 0;
    state.laneRange = bands ? [bands[0].from - off, bands[bands.length - 1].to - 1 - off, W] : [Math.min(...ls), Math.max(...ls), W];
  }

  // ---------------------------------------------------------------- 地域の帯
  const REGIONS = [["na", "北米"], ["uk", "イギリス"], ["eu", "ヨーロッパ"], ["as", "アジア・オセアニア"], ["la", "中南米・アフリカ"], ["xx", "国が不明"]];
  const areaOf = (id) => (state.byId.get(id) || {}).area || "xx";
  // 日本版は全員日本なので分けない。国のデータがまだない時も分けない
  // 地域でレーンを分けるのはやめた（人数の多い国に列が偏るため）。地域は下のバーの「地域」で絞って明るく出す
  const regionOn = () => false;
  const regionPick = () => (state.edition !== "jp" && state.hasAreas ? state.regionFilter || "" : "");
  function makeBands(shown, maxLane) {
    const count = new Map();
    for (const t of shown) count.set(areaOf(t.id), (count.get(areaOf(t.id)) || 0) + 1);
    const regs = REGIONS.filter(([id]) => count.get(id));
    const total = Math.max(regs.length, Math.min(90, maxLane * 2 + 1));
    // 人数の多い地域ほど列を多く（どの地域も最低1列）
    const wsum = regs.reduce((a, [id]) => a + Math.pow(count.get(id), 0.7), 0);
    const quota = regs.map(([id]) => Math.max(1, Math.floor((total - regs.length) * Math.pow(count.get(id), 0.7) / wsum) + 1));
    let from = 0;
    return regs.map(([id, name], i) => {
      const n = quota[i];
      const mid = from + Math.floor((n - 1) / 2);
      // 帯の真ん中の列から外へ順に使う
      const lanes = [];
      for (let d = 0; lanes.length < n; d++) {
        for (const k of d === 0 ? [mid] : [mid + d, mid - d]) if (k >= from && k < from + n && lanes.length < n) lanes.push(k);
      }
      const b = { id, name, from, to: from + n, lanes };
      from += n;
      return b;
    });
  }
  // 帯の名前（画面の端に固定して出す）
  function drawRegionLabels() {
    const box = $("#regions");
    if (!box) return;
    const bands = regionOn() ? state.bands : null;
    if (!bands || !state.laneRange) { box.replaceChildren(); return; }
    const W = state.laneRange[2];
    const { x, y, k } = state.view;
    const v = state.vertical;
    box.className = v ? "regions v" : "regions h";
    box.replaceChildren(...bands.map((b) => {
      const mid = ((b.from + b.to - 1) / 2 - state.laneOff) * W * k + (v ? x : y);
      const size = (b.to - b.from) * W * k;
      const d = h("div", { class: "region-label" }, b.name);
      d.style[v ? "left" : "top"] = `${mid.toFixed(0)}px`;
      d.style.maxWidth = v ? `${Math.max(40, size - 4).toFixed(0)}px` : "";
      if (!v) d.style.right = `${panelWidth() + 8}px`;
      return d;
    }));
  }

  // ---------------------------------------------------------------- 背景の年代
  function drawDecades() {
    const g = $("#decades");
    g.replaceChildren();
    const { minY, maxY, ppy } = state.span;
    const [lo, hi, W] = state.laneRange;
    const c0 = (lo - 2) * W - 200;
    const c1 = (hi + 2) * W + 200;
    const v = state.vertical;
    for (let y = minY, i = 0; y < maxY; y += 10, i++) {
      const p = (y - minY) * ppy;
      const len = 10 * ppy;
      el("rect", v ? { x: c0, y: p, width: c1 - c0, height: len } : { x: p, y: c0, width: len, height: c1 - c0 },
        g).setAttribute("class", i % 2 ? "band odd" : "band");
      el("line", v ? { x1: c0, y1: p, x2: c1, y2: p } : { x1: p, y1: c0, x2: p, y2: c1 }, g).setAttribute("class", "decade-line");
    }
    // 地域の帯の境目
    if (regionOn() && state.bands) {
      const t0 = -200, t1 = (maxY - minY) * ppy + 200;
      for (const b of state.bands.slice(1)) {
        const c = (b.from - state.laneOff - 0.5) * W;
        el("line", v ? { x1: c, y1: t0, x2: c, y2: t1 } : { x1: t0, y1: c, x2: t1, y2: c }, g).setAttribute("class", "region-line");
      }
    }
  }

  // ---------------------------------------------------------------- 描く
  let currentTree = null;
  let anim = null;

  function render(fit) {
    state.packKey = null;
    const tree = buildTree();
    const centerChanged = !currentTree || currentTree.get(state.center)?.depth !== 0;
    currentTree = tree;
    drawDecades();
    const nodesG = $("#nodes");
    const edgesG = $("#edges");
    edgesG.replaceChildren();

    const visible = new Set(tree.keys());
    const treeEdges = new Set([...tree.values()].map((t) => t.edge).filter(Boolean));
    const cross = [];
    for (const id of visible) {
      for (const { to, e } of state.adj.get(id)) {
        if (to > id || !visible.has(to) || treeEdges.has(e) || !state.types.has(e.type)) continue;
        cross.push(e);
      }
    }
    cross.sort((a, b) => b.w - a.w);
    cross.length = Math.min(cross.length, isMobile() ? 20 : 40);
    const edgeEls = [];
    for (const e of cross) edgeEls.push(drawEdge(edgesG, e, true));
    for (const e of treeEdges) {
      const p = drawEdge(edgesG, e, false);
      if (e.s !== state.center && e.t !== state.center) p.classList.add("far");
      edgeEls.push(p);
    }

    // 中心が変わったら作り直す。描き足しのときは前の位置から動かす
    if (centerChanged) { nodesG.replaceChildren(); state.pos.clear(); }
    const existing = new Map([...nodesG.children].map((g) => [g.dataset.id, g]));
    for (const [id, g] of existing) if (!visible.has(id)) g.remove();
    const targets = new Map();
    for (const t of tree.values()) {
      const g = existing.get(t.id) || drawNode(nodesG, t);
      updateNode(g, t);
      targets.set(t.id, { x: t.x, y: t.y });
      if (!state.pos.has(t.id)) {
        const p = !centerChanged && t.parent && state.pos.get(t.parent);
        state.pos.set(t.id, p ? { ...p } : { x: t.x, y: t.y });
      }
    }
    for (const id of [...state.pos.keys()]) if (!visible.has(id)) state.pos.delete(id);

    state.edgeEls = edgeEls;
    const from = new Map([...state.pos].map(([k, v]) => [k, { ...v }]));
    const t0 = performance.now();
    const dur = 550;
    cancelAnimationFrame(anim);
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      const ease = 1 - Math.pow(1 - p, 3);
      for (const [id, to] of targets) {
        const f = from.get(id) || to;
        state.pos.set(id, { x: f.x + (to.x - f.x) * ease, y: f.y + (to.y - f.y) * ease });
      }
      layoutFrame(edgeEls);
      if (p < 1) anim = requestAnimationFrame(step);
      else updateDetail();
    };
    anim = requestAnimationFrame(step);
    if (fit === "all") fitView(tree);
    else if (fit || centerChanged) focusCenter(tree);
  }

  function drawEdge(parent, e, isCross) {
    const w = 1 + e.w * (isCross ? 1.5 : 3);
    const path = el("path", { class: `edge ${e.type}${isCross ? " cross" : ""}`, "stroke-width": w.toFixed(1) }, parent);
    if (e.dir) path.setAttribute("marker-end", "url(#arrow)");
    path._e = e;
    return path;
  }

  const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

  function drawNode(parent, t) {
    const g = el("g", { class: "node", tabindex: 0, role: "button" }, parent);
    g.dataset.id = t.id;
    // タップ: その人へ渡ってメニュー。長押し（右クリック）: どの線をたどるか矢印を出す
    g.addEventListener("pointerdown", (ev) => {
      clearTimeout(drag.pressTimer);
      g._long = false;
      // マウスはドラッグで黒板を動かすので、長押しの矢印は右クリックだけにする
      if (ev.pointerType === "mouse") return;
      drag.pressTimer = setTimeout(() => {
        if (drag.moved || drag.pointers.size > 1) return; // 2本指（ピンチ）のときは出さない
        g._long = true;
        showArrows(g.dataset.id);
        // 指を置いたまま動かすと、狙った先が光り、さらに動かすとそこへ飛ぶ（スクロールはしない）
        drag.aim = g.dataset.id;
        drag.aimFrom = drag.last;
        drag.aimDone = false;
      }, 450);
    });
    const cancelPress = () => clearTimeout(drag.pressTimer);
    g.addEventListener("pointerup", cancelPress);
    g.addEventListener("pointercancel", cancelPress);
    g.addEventListener("pointermove", () => { if (drag.moved) cancelPress(); });
    g.addEventListener("contextmenu", (ev) => { ev.preventDefault(); g._long = true; showArrows(g.dataset.id); });
    g.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (drag.moved || g._long) { g._long = false; return; }
      hop(t.id);
    });
    g.addEventListener("keydown", (ev) => { if (ev.key === "Enter") hop(t.id); });
    return g;
  }

  // 写真（なければ頭文字をチョークで）
  function face(parent, n, r) {
    const f = state.faces && state.faces.faces[n.id];
    el("circle", { class: "ring", r: r + 3 }, parent);
    if (f) {
      const { tile, cols } = state.faces;
      const [sheet, i] = f;
      const holder = el("g", { "clip-path": `url(#clip-${r})` }, parent);
      const s = el("svg", { x: -r, y: -r, width: r * 2, height: r * 2,
        viewBox: `${(i % cols) * tile} ${Math.floor(i / cols) * tile} ${tile} ${tile}` }, holder);
      el("image", { href: faceSheet(sheet), width: cols * tile, height: cols * tile }, s);
    } else {
      el("circle", { class: "noface", r }, parent);
      const t = el("text", { class: "initial", "text-anchor": "middle", y: r * 0.36, "font-size": r }, parent);
      t.textContent = [...dispName(n).replace(/^the\s+/i, "")][0] || "?";
    }
  }

  function updateNode(g, t) {
    const n = state.byId.get(t.id);
    const door = !inRoom(n);
    const key = `${t.depth === 0}|${state.vertical}|${door}`;
    g.classList.toggle("center", t.depth === 0);
    g.classList.toggle("door", door);
    g.classList.toggle("selected", state.selected === t.id);
    g._t = t;
    if (g._key === key) return;
    g._key = key;
    g.replaceChildren();
    const big = t.depth === 0;
    const r = big ? 34 : 24;
    el("rect", state.vertical
      ? { class: "hit", x: -64, y: -r - 4, width: 128, height: r * 2 + 54 }
      : { class: "hit", x: -r - 4, y: -r - 4, width: 210, height: r * 2 + 8 }, g);
    face(g, n, r);
    const album = (n.albums || []).find((a) => a.t);
    const sub = door ? `🚪${roomName(n.rooms[0])}の教室へ`
      : [n.since ? `${n.since}〜` : "", album ? `『${clip(album.t, state.vertical ? 8 : 18)}』` : ""].filter(Boolean).join(" ");
    const name = el("text", { class: "name" }, g);
    const subT = el("text", { class: "sub" }, g);
    name.textContent = clip(dispName(n), state.vertical ? (big ? 18 : 15) : big ? 22 : 17);
    subT.textContent = sub;
    if (state.vertical) {
      for (const x of [name, subT]) x.setAttribute("text-anchor", "middle");
      name.setAttribute("y", r + 22);
      name.setAttribute("font-size", big ? 21 : 17);
      subT.setAttribute("y", r + 40);
    } else {
      name.setAttribute("x", r + 10);
      name.setAttribute("y", big ? -2 : -1);
      name.setAttribute("font-size", big ? 26 : 19);
      subT.setAttribute("x", r + 10);
      subT.setAttribute("y", big ? 22 : 18);
    }
  }

  function layoutFrame(edgeEls) {
    positionNodes();
    const v = state.vertical;
    const sc = state.cardScale || 1;
    for (const path of edgeEls) {
      const e = path._e;
      let a = state.pos.get(e.s);
      let b = state.pos.get(e.t);
      if (!a || !b) continue;
      // 時間の流れに沿った S 字の線。写真の円の外から出す
      const ra = (e.s === state.center ? 38 : 28) * sc;
      const rb = (e.t === state.center ? 40 : 30) * sc;
      const d = v ? Math.sign(b.y - a.y) || 1 : Math.sign(b.x - a.x) || 1;
      const ax = v ? a.x : a.x + d * ra, ay = v ? a.y + d * ra : a.y;
      const bx = v ? b.x : b.x - d * rb, by = v ? b.y - d * rb : b.y;
      const m = v ? (ay + by) / 2 : (ax + bx) / 2;
      // 遠い相手への線は、間のカードを突っ切らないよう横にふくらませる
      const len = Math.abs(v ? by - ay : bx - ax);
      const bow = len > 260 ? Math.min(110, len * 0.12) * (path._side || (path._side = (e.s < e.t ? 1 : -1))) : 0;
      const c = v
        ? `C${(ax + bow).toFixed(1)},${m.toFixed(1)} ${(bx + bow).toFixed(1)},${m.toFixed(1)}`
        : `C${m.toFixed(1)},${(ay + bow).toFixed(1)} ${m.toFixed(1)},${(by + bow).toFixed(1)}`;
      path.setAttribute("d", `M${ax.toFixed(1)},${ay.toFixed(1)} ${c} ${bx.toFixed(1)},${by.toFixed(1)}`);
    }
  }

  // ---------------------------------------------------------------- ズームと移動
  const svg = () => $("#board");
  const K_MIN = 0.15, K_MAX = 4;
  const kToSlider = (k) => Math.round((100 * Math.log(k / K_MIN)) / Math.log(K_MAX / K_MIN));
  const sliderToK = (v) => K_MIN * Math.pow(K_MAX / K_MIN, v / 100);
  function applyView() {
    const { x, y, k } = state.view;
    $("#viewport").setAttribute("transform", `translate(${x},${y}) scale(${k})`);
    const zs = $("#zoom-slider");
    if (zs && document.activeElement !== zs) zs.value = kToSlider(k);
    // チョークのかすれも画面上で同じ細かさに（寄ってもざらざらが大きくならない）
    if (Math.abs(k - (state.chalkK || 0)) > k * 0.04) {
      state.chalkK = k;
      $("#chalk feTurbulence").setAttribute("baseFrequency", (1.3 * k).toFixed(3));
      $("#chalk feDisplacementMap").setAttribute("scale", (2.2 / k).toFixed(3));
    }
    drawRuler();
    updateDetail();
    drawRegionLabels();
    placeOverlays();
  }
  // ズームアウトすると有名な人だけ、ズームインすると細かい人まで（地図の地名と同じ考え方）。
  // カードは画面上でほぼ同じ大きさに保ち、入りきらない人は有名でない順に隠す
  function updateDetail() {
    if (!currentTree) return;
    const k = state.view.k;
    // カードと文字は、ズームしても画面上で同じ大きさ（寄ると詳しくなるだけ。raijyo さんの希望）
    const sc = Math.min(7, Math.max(1 / K_MAX, 1 / k));
    const r = svg().getBoundingClientRect();
    const cross = state.vertical ? r.width : r.height;
    const W = (state.vertical ? 150 : 92) * sc * k;
    const maxLane = Math.max(2, Math.ceil(cross / W / 2) + 1);
    // 地図の地名と同じ: 引くと主要な人だけ、寄るほど細かい人まで（スライダーの位置で人数が決まる）
    const t = Math.max(0, Math.min(1, Math.log(k / K_MIN) / Math.log(K_MAX / K_MIN)));
    // 一番寄ったときは上限なし（画面の幅に入るだけ並ぶ）
    // 画面に人が少ないときは boost で控えの人を多めに出す（倍率が変わったら元に戻す）
    if (!state.boostK || Math.abs(k / state.boostK - 1) > 0.15) { state.boost = 1; state.boostK = k; }
    const maxShown = Math.round((14 + 1600 * Math.pow(t, 2.4)) * state.boost);
    const key = `${sc.toFixed(3)}|${maxLane}|${maxShown}|${regionPick()}`;
    if (key !== state.packKey) {
      state.packKey = key;
      state.cardScale = sc;
      pack(currentTree, sc, maxLane, maxShown);
      for (const t of currentTree.values()) state.pos.set(t.id, { x: t.x, y: t.y });
      drawDecades();
      if (state.edgeEls) layoutFrame(state.edgeEls);
    }
    const lit = state.forceLit || new Set();
    const visible = new Set([...currentTree.values()].filter((t) => !t.hidden || t.id === state.selected || lit.has(t.id)).map((t) => t.id));
    const pick = regionPick();
    const inPick = (id) => !pick || areaOf(id) === pick;
    for (const g of $("#nodes").children) {
      g.classList.toggle("hidden", !visible.has(g.dataset.id));
      g.classList.toggle("dim", !inPick(g.dataset.id));
    }
    // 画面の中にいる人の数と、両端とも画面の外にいる線
    const { x: vx, y: vy } = state.view;
    const m = 30;
    const onScreen = (id) => {
      const p = state.pos.get(id);
      if (!p) return false;
      const sx = p.x * k + vx, sy = p.y * k + vy;
      return sx > -m && sx < r.width + m && sy > -m && sy < r.height + m;
    };
    for (const path of $("#edges").children) {
      const e = path._e;
      path.classList.toggle("hidden", !e || !visible.has(e.s) || !visible.has(e.t));
      if (!e) continue;
      path.classList.toggle("dim", !inPick(e.s) && !inPick(e.t));
      path.classList.toggle("offscreen", !onScreen(e.s) && !onScreen(e.t));
    }
    let seen = 0;
    for (const id of visible) if (onScreen(id) && ++seen >= 6) break;
    // 動かしている間は並べ直さず、止まってから控えを足す（並べ直しは重いので）
    clearTimeout(state.boostTimer);
    if (seen < 6 && state.boost < 16 && maxShown < currentTree.size) {
      state.boostTimer = setTimeout(() => {
        state.boost *= 2;
        applyView();
      }, 300);
    }
  }

  function positionNodes() {
    const sc = state.cardScale || 1;
    for (const g of $("#nodes").children) {
      const p = state.pos.get(g.dataset.id);
      if (p) g.setAttribute("transform", `translate(${p.x.toFixed(1)},${p.y.toFixed(1)})${sc !== 1 ? ` scale(${sc.toFixed(3)})` : ""}`);
    }
  }

  // 画面の端に年代の目盛り（スクロールしても見える）
  function drawRuler() {
    const ruler = $("#ruler");
    if (!state.span) return;
    const { minY, maxY, ppy } = state.span;
    const { x, y, k } = state.view;
    const v = state.vertical;
    ruler.className = v ? "ruler v" : "ruler h";
    const marks = [];
    const step = ppy * k < 9 ? 20 : ppy * k > 40 ? 5 : 10;
    for (let yr = minY; yr <= maxY; yr += step) {
      const p = (yr - minY) * ppy * k + (v ? y : x);
      const decade = yr % 10 === 0;
      marks.push(`<span class="${decade ? "d" : "m"}" style="${v ? "top" : "left"}:${p.toFixed(0)}px">${decade && !v ? yr + "年代" : yr}</span>`);
    }
    ruler.innerHTML = marks.join("");
  }
  const panelWidth = () => (window.innerWidth >= 900 && !$("#panel").hidden ? Math.min(380, window.innerWidth * 0.92) : 0);
  // 中心の人が見やすい位置に来るように（文字は等倍）
  function focusCenter(tree, keepZoom = false) {
    const r = svg().getBoundingClientRect();
    const c = tree.get(state.center);
    const k = keepZoom && state.view ? state.view.k : isMobile() ? 0.85 : 1;
    const width = r.width - panelWidth();
    state.view = state.vertical
      ? { k, x: 29 + (width - 58) / 2 - c.x * k, y: r.height * 0.3 - c.y * k }
      : { k, x: width * 0.4 - c.x * k, y: r.height / 2 - c.y * k };
    applyView();
  }
  function fitView(tree) {
    const r = svg().getBoundingClientRect();
    const width = r.width - panelWidth();
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const t of tree.values()) {
      minX = Math.min(minX, t.x - 70); maxX = Math.max(maxX, t.x + (state.vertical ? 70 : 220));
      minY = Math.min(minY, t.y - 40); maxY = Math.max(maxY, t.y + 70);
    }
    const k = Math.min(1.2, width / (maxX - minX + 40), r.height / (maxY - minY + 40));
    state.view = { k, x: width / 2 - ((minX + maxX) / 2) * k, y: r.height / 2 - ((minY + maxY) / 2) * k };
    applyView();
  }
  // 時間の向き（スマホは縦、PCは横）に years 年ぶんが入る倍率にし、選んでいる人（いなければ真ん中の人）へ寄る
  function zoomToYears(years) {
    if (!currentTree) return;
    // 倍率が変わると並びが詰め直され、出ていた矢印とメニューが別の人の上に残るので閉じる
    hideArrows();
    hideMenu();
    const r = svg().getBoundingClientRect();
    const ppy = state.ppy[state.vertical ? "v" : "h"];
    const len = state.vertical ? r.height : r.width - panelWidth();
    const k = Math.max(K_MIN, Math.min(K_MAX, len / (years * ppy)));
    const id = state.selected && currentTree.has(state.selected) ? state.selected : state.center;
    const t = currentTree.get(id);
    const width = r.width - panelWidth();
    state.view = state.vertical
      ? { k, x: width / 2 - t.x * k, y: r.height * 0.42 - t.y * k }
      : { k, x: width * 0.42 - t.x * k, y: r.height / 2 - t.y * k };
    applyView();
    glideTo(id, 200); // 倍率が変わると並びが詰め直されるので、その人の位置に合わせ直す
  }
  function zoomAt(factor, cx, cy) {
    const v = state.view;
    const k = Math.max(K_MIN, Math.min(K_MAX, v.k * factor));
    const f = k / v.k;
    state.view = { k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f };
    applyView();
  }

  const drag = { pointers: new Map(), moved: false, last: null, dist: 0 };
  // 指で操作する端末（スマホ・タブレット）では、重いチョークのかすれ効果を切って動きを軽くする
  const LIGHT = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
  function setupPanZoom() {
    const s = svg();
    const layer = $("#chalk-layer");
    if (LIGHT) layer.removeAttribute("filter");
    const pt = (ev) => {
      const r = s.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    };
    s.addEventListener("pointerdown", (ev) => {
      const sel = window.getSelection && window.getSelection();
      if (sel && !sel.isCollapsed) sel.removeAllRanges(); // 前に選ばれた文字を外す
      // 最初の指なら、前に離し損ねた指の記録を捨てる（残っていると1本指のスワイプがピンチ＝ズームになってしまう）
      if (ev.isPrimary) { drag.pointers.clear(); clearAim(); }
      drag.touch = ev.pointerType !== "mouse";
      if (!ev.isPrimary && drag.aim) { clearAim(); hideArrows(); } // 2本目の指が来たらピンチを優先
      drag.pointers.set(ev.pointerId, pt(ev));
      drag.moved = false;
      drag.start = pt(ev);
      drag.last = drag.start;
      drag.t0 = performance.now();
      const ng = ev.target.closest && ev.target.closest("#nodes > g");
      drag.nodeId = ng ? ng.dataset.id : null;
      // はじきで渡るのは写真の丸から始めたときだけ（名前の上から始めたスクロールは、ふつうにスクロール）
      if (drag.nodeId) {
        const c = nodeScreen(drag.nodeId);
        if (!c || Math.hypot(c.x - drag.start.x, c.y - drag.start.y) > 42) drag.nodeId = null;
      }
      drag.view0 = { ...state.view };
      if (drag.pointers.size === 2) {
        const [a, b] = [...drag.pointers.values()];
        drag.dist = Math.hypot(a.x - b.x, a.y - b.y);
      }
    });
    s.addEventListener("pointermove", (ev) => {
      if (!drag.pointers.has(ev.pointerId)) return;
      const p = pt(ev);
      const prev = drag.pointers.get(ev.pointerId);
      drag.pointers.set(ev.pointerId, p);
      drag.last = p;
      if (drag.aim && drag.pointers.size === 1) { aimMove(p); return; }
      if (!drag.moved && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) < 6) return;
      if (!drag.moved) {
        drag.moved = true;
        clearTimeout(drag.pressTimer); // 動かしはじめたら長押しではない
        s.classList.add("dragging");
        layer.removeAttribute("filter"); // 動かしている間はチョーク効果を止めて軽くする
        for (const id of drag.pointers.keys()) { try { s.setPointerCapture(id); } catch (_) { /* ignore */ } }
      }
      if (drag.pointers.size === 2) {
        drag.pinched = true;
        const [a, b] = [...drag.pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (drag.dist) zoomAt(d / drag.dist, (a.x + b.x) / 2, (a.y + b.y) / 2);
        drag.dist = d;
      } else {
        state.view.x += p.x - prev.x;
        state.view.y += p.y - prev.y;
        applyView();
      }
    });
    const end = (ev) => {
      clearTimeout(drag.pressTimer);
      drag.pointers.delete(ev.pointerId);
      if (drag.pointers.size < 2) drag.dist = 0;
      const aimed = drag.aim;
      if (drag.pointers.size === 0 && drag.aim) {
        // 指を離した: 狙いが決まっていればそこへ、まだならそのまま矢印を出しておく
        const to = !drag.aimDone && drag.aimTo;
        clearAim();
        if (to) aimJump(aimed, to);
        drag.nodeId = null;
      }
      // はじいて渡るのは指（タッチ・ペン）だけ。マウスのドラッグはいつでも黒板を動かす
      if (drag.pointers.size === 0 && drag.moved && drag.nodeId && !drag.pinched && drag.touch) {
        // 人の上から始めた素早い短いはじき（矢印が出ていれば、ゆっくりでも）→ その方向の人へ
        const dx = drag.last.x - drag.start.x, dy = drag.last.y - drag.start.y;
        const dist = Math.hypot(dx, dy), dt = performance.now() - drag.t0;
        const arrowsOn = !$("#arrows").hidden;
        if (dist > 28 && ((dt < 380 && dist < 320) || arrowsOn)) {
          const to = flickTarget(drag.nodeId, Math.atan2(dy, dx));
          if (to) {
            drag.flickAt = performance.now(); // 指を離したあとに来るクリックでメニューを閉じないように
            state.view = drag.view0; // はじいた分の移動は取り消して、渡る先へすっと動かす
            applyView();
            const e = [...$("#edges").children].find((p) => p._e && ((p._e.s === drag.nodeId && p._e.t === to) || (p._e.t === drag.nodeId && p._e.s === to)));
            if (e) { e.classList.remove("zap"); void e.getBBox(); e.classList.add("zap"); }
            const m = state.byId.get(to);
            hideArrows();
            if (inRoom(m)) hop(to); else go(m.rooms[0], to);
          }
        }
      }
      if (drag.pointers.size === 0) drag.pinched = false;
      if (drag.pointers.size === 0) {
        s.classList.remove("dragging");
        if (!LIGHT) layer.setAttribute("filter", "url(#chalk)");
        setTimeout(() => (drag.moved = false), 0);
      }
    };
    s.addEventListener("click", (ev) => {
      if (drag.moved || ev.target.closest(".node") || performance.now() - (drag.flickAt || 0) < 500) return;
      const r = s.getBoundingClientRect();
      if (!$("#arrows").hidden) { hideArrows(); hideMenu(); return; }
      if (!tapEdge(ev.clientX - r.left, ev.clientY - r.top)) hideMenu();
    });
    s.addEventListener("pointerup", end);
    s.addEventListener("pointercancel", end);
    // スマホでは指を置いたカードが先に指をつかんでいて、黒板がつかみ直すとそのカードから
    // lostpointercapture が届く。それで指を消すとスクロールが止まるので、黒板自身のものだけ見る
    s.addEventListener("lostpointercapture", (ev) => { if (ev.target === s) end(ev); });
    s.addEventListener("wheel", (ev) => {
      ev.preventDefault();
      const r = s.getBoundingClientRect();
      // ホイール（上下）はマウスの位置を中心にズーム。Shift＋ホイールや横スクロール（トラックパッド）は移動
      const pan = ev.shiftKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY);
      if (!pan) {
        const d = ev.deltaMode === 1 ? ev.deltaY * 33 : ev.deltaY; // 行単位のマウスも同じ速さに
        return zoomAt(Math.exp(-Math.max(-120, Math.min(120, d)) * (ev.ctrlKey ? 0.01 : 0.0015)), ev.clientX - r.left, ev.clientY - r.top);
      }
      const dx = ev.shiftKey && !ev.deltaX ? ev.deltaY : ev.deltaX;
      if (state.vertical) { state.view.y -= ev.shiftKey ? ev.deltaY : 0; state.view.x -= ev.shiftKey ? 0 : dx; }
      else state.view.x -= dx;
      applyView();
    }, { passive: false });
    const scale = $("#time-scale");
    const syncScale = () => (scale.value = state.ppy[state.vertical ? "v" : "h"]);
    scale.addEventListener("input", () => {
      state.ppy[state.vertical ? "v" : "h"] = +scale.value;
      render(false);
      focusCenter(currentTree, true); // 時間の幅を変えてもズーム（見える人数）はそのまま
    });
    const om = $("#orient-h");
    if (om) {
      om.checked = localStorage.getItem("orient") === "h";
      om.addEventListener("change", () => {
        if (om.checked) localStorage.setItem("orient", "h"); else localStorage.removeItem("orient");
        state.packKey = null;
        render(true);
        syncScale();
      });
    }
    const rf = $("#region-filter");
    if (rf) {
      state.regionFilter = localStorage.getItem("regionFilter") || "";
      rf.value = state.regionFilter;
      rf.addEventListener("change", () => {
        state.regionFilter = rf.value;
        if (rf.value) localStorage.setItem("regionFilter", rf.value); else localStorage.removeItem("regionFilter");
        applyView();
      });
    }
    window.addEventListener("resize", syncScale);
    setTimeout(syncScale, 0);
    const mid = () => { const r = s.getBoundingClientRect(); return [r.width / 2, r.height / 2]; };
    $("#zoom-in").onclick = () => zoomAt(1.3, ...mid());
    $("#zoom-out").onclick = () => zoomAt(1 / 1.3, ...mid());
    // 縦のスライダーでもズーム（マウスだけで操作できるように）
    $("#zoom-slider").addEventListener("input", (ev) => zoomAt(sliderToK(+ev.target.value) / state.view.k, ...mid()));
    $("#zoom-fit").onclick = () => currentTree && fitView(currentTree);
    // 決まった倍率へ一度で: 画面の時間の向きに 50年ぶん・10年ぶんが入るように
    // （index.html だけ古い控えが出たときもほかの操作が止まらないよう、ボタンがあるときだけ）
    const z50 = $("#zoom-50"), z10 = $("#zoom-10");
    if (z50) z50.onclick = () => zoomToYears(50);
    if (z10) z10.onclick = () => zoomToYears(10);
    $("#zoom-home").onclick = () => currentTree && focusCenter(currentTree);
  }

  // ---------------------------------------------------------------- 詳細パネル
  const ytMusic = (n) => `https://music.youtube.com/search?q=${encodeURIComponent(n.name)}`;
  const youtube = (n) => `https://www.youtube.com/results?search_query=${encodeURIComponent(n.name)}`;

  // ---------------------------------------------------------------- 渡り歩く
  // 人や線をタップすると、その人へカメラがすっと動き、その人のつながりが黒板に描き足される
  let glideAnim = null;
  function glideTo(id, dur = 420) {
    const t = currentTree && currentTree.get(id);
    if (!t) return;
    const r = svg().getBoundingClientRect();
    const { k } = state.view;
    const width = r.width - panelWidth();
    const peek = isMobile() && !$("#panel").hidden ? Math.min(230, r.height * 0.35) : 0;
    const tx = state.vertical ? width / 2 - t.x * k : width * 0.42 - t.x * k;
    const ty = state.vertical ? (r.height - peek) * 0.42 - t.y * k : r.height / 2 - t.y * k;
    const from = { ...state.view };
    const t0 = performance.now();
    cancelAnimationFrame(glideAnim);
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      state.view = { k, x: from.x + (tx - from.x) * e, y: from.y + (ty - from.y) * e };
      applyView();
      if (p < 1) glideAnim = requestAnimationFrame(step);
    };
    glideAnim = requestAnimationFrame(step);
  }

  function hop(id) {
    const n = state.byId.get(id);
    if (!n) return;
    // よその教室の人は、その教室へ（その人が真ん中の黒板になる）
    hideArrows();
    if (!inRoom(n)) { markSelected(id); showMenu(id); showArrows(id, true); return; }
    const t = currentTree && currentTree.get(id);
    if (!t || t.bg || (id !== state.center && !state.expanded.has(id))) {
      state.expanded.delete(id);
      state.expanded.add(id);
      // 描き足すのは最近の8人まで（黒板があふれないように）
      while (state.expanded.size > 8) state.expanded.delete(state.expanded.values().next().value);
      render(false);
    }
    // 紹介のパネルを開いているときだけ中身を切り替える（いきなり紹介は出さない）
    if (!$("#panel").hidden) select(id); else markSelected(id);
    showMenu(id);
    // 「線をたどる」を押さなくても、次に渡れる人を矢印で最初から出しておく
    showArrows(id, true);
    glideTo(id);
    trailPush(id);
    if (navigator.vibrate) { try { navigator.vibrate(12); } catch (_) { /* ignore */ } }
    const g = [...$("#nodes").children].find((x) => x.dataset.id === id);
    if (g) { g.classList.remove("hop"); void g.getBBox(); g.classList.add("hop"); }
  }

  // ---- タップしたら出るメニュー（その人の下に小さく）
  function nodeScreen(id) {
    const p = state.pos.get(id) || (currentTree && currentTree.get(id));
    if (!p) return null;
    const { x, y, k } = state.view;
    return { x: p.x * k + x, y: p.y * k + y };
  }
  function showMenu(id) {
    const box = $("#node-menu");
    if (!box) return;
    const n = state.byId.get(id);
    box.dataset.id = id;
    const items = [
      h("a", { class: "nm-btn play", href: ytMusic(n), target: "_blank", rel: "noopener" }, "▶ 聴く"),
      h("button", { class: "nm-btn", onclick: () => { select(id); hideMenu(); } }, "📖 紹介"),
    ];
    if (!inRoom(n)) items.push(h("button", { class: "nm-btn door", onclick: () => go(n.rooms[0], id) }, `🚪 ${roomName(n.rooms[0])}へ`));
    else if (id !== state.center) items.push(h("button", { class: "nm-btn", onclick: () => go(state.room, id) }, "⭐ 真ん中に"));
    box.replaceChildren(h("div", { class: "nm-name" }, dispName(n)), h("div", { class: "nm-row" }, items));
    box.hidden = false;
    placeOverlays();
  }
  function hideMenu() { const b = $("#node-menu"); if (b) b.hidden = true; }

  // ---- 長押しで出る矢印: つながっている人の方向に矢印と顔。タップでその線をたどる
  function showArrows(id, withMenu = false) {
    const box = $("#arrows");
    if (!box) return;
    if (!withMenu) hideMenu();
    if (state.selected !== id) markSelected(id);
    const list = arrowList(id).slice(0, withMenu ? 5 : 8); // 上と左右だけに並べるときは5人まで（6人目はメニューの裏に隠れていた）
    const c = nodeScreen(id);
    if (!c || !list.length) return;
    // 黒板に出ている人はその方向、出ていない人は空いている向きに
    // メニューも出しているときは、その人より下（メニューの場所）には矢印を置かず、上と左右に並べる
    const blocked = withMenu ? [0.8, 1.3, 1.8, 2.35] : [];
    const used = [...blocked];
    const angles = list.map(({ to }) => {
      const q = currentTree && currentTree.has(to) && !currentTree.get(to).hidden ? nodeScreen(to) : null;
      return q ? Math.atan2(q.y - c.y, q.x - c.x) : null;
    });
    const free = (a) => used.every((u) => Math.abs(Math.atan2(Math.sin(a - u), Math.cos(a - u))) > 0.55);
    const final = angles.map((a) => {
      let x = a;
      if (x == null || !free(x)) {
        for (let i = 0; i < 24; i++) {
          const cand = (x ?? -Math.PI / 2) + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 12);
          if (free(cand)) { x = cand; break; }
        }
      }
      used.push(x);
      return x;
    });
    if (!withMenu && navigator.vibrate) { try { navigator.vibrate(20); } catch (_) { /* ignore */ } }
    box.dataset.id = id;
    box.replaceChildren(...list.flatMap(({ to, e }, i) => {
      const m = state.byId.get(to);
      const a = final[i];
      const b = h("button", { class: `arrow-btn ${e.type}${e.type === "influence" ? (e.s === id ? " out" : " in") : ""}` + (inRoom(m) ? "" : " door"),
        onclick: (ev) => { ev.stopPropagation(); hideArrows(); inRoom(m) ? hop(to) : go(m.rooms[0], to); } },
        miniFace(m, 40), h("span", { class: "an" }, clip(dispName(m), 8)), h("span", { class: "ak" }, relLabel(id, e)));
      b._a = a;
      b._to = to;
      const g = h("span", { class: `arrow-glyph ${e.type}`, style: `rotate: ${a}rad` }, "➜");
      g._a = a;
      g._r = 54;
      g._to = to;
      return [g, b];
    }));
    box.hidden = false;
    placeOverlays();
  }
  // 矢印や「次はだれへ」に添える、その人との関係（影響は向きで「影響元」「影響先」を分ける）
  function relLabel(id, e) {
    if (e.type === "influence") return e.s === id ? "影響先" : "影響元";
    return { similar: "似てる", member: "メンバー", other: "共演" }[e.type] || "";
  }
  function arrowList(id) {
    const seen = new Set();
    // 影響のつながりを先に（似てる人ばかりで、影響元・影響先が出てこないことがあったため）
    const rank = (e) => (e.type === "influence" ? 0 : 1);
    return (state.adj.get(id) || []).filter(({ to, e }) => state.types.has(e.type) && state.byId.has(to) && !seen.has(to) && seen.add(to))
      .sort((a, b) => rank(a.e) - rank(b.e) || importance(b.to) - importance(a.to)).slice(0, 8);
  }
  // フリック: 人を押さえたまま、つながっている人の方向へはじくと、その人へ渡る
  function flickTarget(id, ang) {
    const cands = [];
    const ar = $("#arrows");
    if (ar && !ar.hidden && ar.dataset.id === id) {
      for (const b of ar.querySelectorAll(".arrow-btn")) cands.push({ to: b._to, a: b._a });
    } else {
      const c = nodeScreen(id);
      for (const { to, e } of (state.adj.get(id) || [])) {
        const t = currentTree && currentTree.get(to);
        if (!t || t.hidden || !state.types.has(e.type)) continue;
        const q = nodeScreen(to);
        if (c && q && Math.hypot(q.x - c.x, q.y - c.y) > 20) cands.push({ to, a: Math.atan2(q.y - c.y, q.x - c.x), imp: importance(to) });
      }
    }
    let best = null;
    for (const x of cands) {
      const d = Math.abs(Math.atan2(Math.sin(x.a - ang), Math.cos(x.a - ang)));
      // 向きが近いほど、同じくらいなら有名な人を
      const score = d - Math.min(0.15, Math.log10(1 + (x.imp || 0)) * 0.02);
      if (d < 0.75 && (!best || score < best.score)) best = { to: x.to, score };
    }
    return best && best.to;
  }
  // ---- 長押しのあと、指を動かして狙う
  function aimMove(p) {
    if (drag.aimDone) return;
    const dx = p.x - drag.aimFrom.x, dy = p.y - drag.aimFrom.y;
    const d = Math.hypot(dx, dy);
    drag.moved = true; // 指を離してもクリックにしない
    clearTimeout(drag.pressTimer);
    const to = d > 12 ? flickTarget(drag.aim, Math.atan2(dy, dx)) : null;
    if (to !== drag.aimTo) {
      drag.aimTo = to;
      for (const b of $("#arrows").children) b.classList.toggle("aim", !!to && b._to === to);
      for (const path of $("#edges").children) {
        const e = path._e;
        path.classList.toggle("aim", !!(to && e && ((e.s === drag.aim && e.t === to) || (e.t === drag.aim && e.s === to))));
      }
      if (to && navigator.vibrate) { try { navigator.vibrate(6); } catch (_) { /* ignore */ } }
    }
    // 矢印の顔のあたりまで動かしたら、そのまま飛ぶ
    if (to && d > 72) {
      drag.aimDone = true;
      aimJump(drag.aim, to);
    }
  }
  function aimJump(from, to) {
    drag.flickAt = performance.now();
    const e = [...$("#edges").children].find((p) => p._e && ((p._e.s === from && p._e.t === to) || (p._e.t === from && p._e.s === to)));
    if (e) { e.classList.remove("zap"); void e.getBBox(); e.classList.add("zap"); }
    hideArrows();
    const m = state.byId.get(to);
    if (inRoom(m)) hop(to); else go(m.rooms[0], to);
  }
  function clearAim() {
    drag.aim = null;
    drag.aimTo = null;
    for (const x of document.querySelectorAll("#arrows .aim, #edges .aim")) x.classList.remove("aim");
  }
  function hideArrows() { const b = $("#arrows"); if (b) b.hidden = true; }

  // メニューと矢印を、その人の画面上の位置に合わせる（動かしている間も）
  function placeOverlays() {
    const menu = $("#node-menu");
    if (menu && !menu.hidden) {
      const c = nodeScreen(menu.dataset.id);
      if (c) {
        const r = svg().getBoundingClientRect();
        const w = menu.offsetWidth || 260;
        menu.style.left = `${Math.max(6, Math.min(r.width - w - 6, c.x - w / 2))}px`;
        menu.style.top = `${Math.min(r.height - 90, c.y + 58)}px`;
      }
    }
    const ar = $("#arrows");
    if (ar && !ar.hidden) {
      const c = nodeScreen(ar.dataset.id);
      if (c) for (const b of ar.children) {
        const R = b._r || 112;
        b.style.left = `${c.x + Math.cos(b._a) * R}px`;
        b.style.top = `${c.y + Math.sin(b._a) * R}px`;
      }
    }
  }

  // 線のタップ: 指の近くの線を探し、選んでいる人の反対側（なければ近い方の端）の人へ
  function edgeAt(sx, sy) {
    const { x, y, k } = state.view;
    let best = null;
    for (const path of $("#edges").children) {
      const e = path._e;
      if (!e || path.classList.contains("hidden") || !path.getAttribute("d")) continue;
      const touches = e.s === state.selected || e.t === state.selected;
      const len = path.getTotalLength();
      for (let i = 0; i <= 16; i++) {
        const p = path.getPointAtLength((len * i) / 16);
        const d = Math.hypot(p.x * k + x - sx, p.y * k + y - sy) * (touches ? 0.6 : 1);
        if (d < 26 && (!best || d < best.d)) best = { d, e, i };
      }
    }
    return best;
  }
  function tapEdge(sx, sy) {
    const hit = edgeAt(sx, sy);
    if (!hit) return false;
    const { e, i } = hit;
    let to = e.s === state.selected ? e.t : e.t === state.selected ? e.s : (i < 8 ? e.s : e.t);
    const path = [...$("#edges").children].find((p) => p._e === e);
    if (path) { path.classList.remove("zap"); void path.getBBox(); path.classList.add("zap"); }
    hop(to);
    return true;
  }

  // 足あと（渡り歩いた人）。タップで戻れる
  function trailPush(id) {
    state.trail = (state.trail || []).filter((x) => x !== id);
    state.trail.push(id);
    if (state.trail.length > 12) state.trail.shift();
    drawTrail();
  }
  function drawTrail() {
    const box = $("#trail");
    if (!box) return;
    const ids = (state.trail || []).filter((x) => state.byId.has(x));
    box.hidden = ids.length < 2;
    box.replaceChildren(h("span", { class: "trail-n" }, `足あと ${ids.length}人`),
      ...ids.slice(-7).map((x) => {
        const m = state.byId.get(x);
        const b = h("button", { class: "trail-chip" + (x === state.selected ? " now" : ""), title: dispName(m),
          onclick: () => (inRoom(m) ? hop(x) : go(m.rooms[0], x)) });
        b.append(miniFace(m, 30));
        return b;
      }));
    box.scrollLeft = box.scrollWidth;
  }
  // 写真の小さな丸（なければ頭文字）
  function miniFace(n, size) {
    const f = state.faces && state.faces.faces[n.id];
    const d = h("span", { class: "mini-face" });
    d.style.width = d.style.height = `${size}px`;
    if (f) {
      const { tile, cols } = state.faces;
      const [sheet, i] = f;
      const sc = size / tile;
      d.style.backgroundImage = `url(${faceSheet(sheet)})`;
      d.style.backgroundSize = `${cols * size}px auto`;
      d.style.backgroundPosition = `${-(i % cols) * tile * sc}px ${-Math.floor(i / cols) * tile * sc}px`;
    } else {
      d.textContent = dispName(n).slice(0, 1);
    }
    return d;
  }
  // 「次はだれへ？」: つながっている人を写真で並べる。タップでその人へ渡る
  function nextBlock(id) {
    const items = (state.adj.get(id) || []).filter(({ to, e }) => state.types.has(e.type) && state.byId.has(to));
    const seen = new Set();
    const list = items.filter(({ to }) => !seen.has(to) && seen.add(to))
      .sort((a, b) => importance(b.to) - importance(a.to)).slice(0, 24);
    if (!list.length) return null;
    const kind = { influence: "影響", similar: "似てる", member: "メンバー", other: "共演" };
    return h("div", { class: "next" }, h("h4", {}, "次はだれへ？（タップで渡る）"),
      h("div", { class: "next-row" }, list.map(({ to, e }) => {
        const m = state.byId.get(to);
        const dir = relLabel(id, e) || kind[e.type];
        const b = h("button", { class: "next-chip" + (inRoom(m) ? "" : " door"),
          onclick: () => (inRoom(m) ? hop(to) : go(m.rooms[0], to)) },
          miniFace(m, 48), h("span", { class: "nm" }, clip(dispName(m), 9)),
          h("span", { class: "k" }, inRoom(m) ? dir : `🚪${roomName(m.rooms[0])}`));
        return b;
      })));
  }

  function markSelected(id) {
    state.selected = id;
    // 選んだ人と線でつながっている人を光らせ、その線にチョークの粉が流れるようにする
    const lit = new Set();
    if (id) {
      for (const path of $("#edges").children) {
        const e = path._e;
        if (e && (e.s === id || e.t === id)) lit.add(e.s === id ? e.t : e.s);
      }
    }
    state.lit = lit;
    // 真ん中の人を選んでいるときは、ズームの人数をそのまま守る（引いたら主要な人だけ）
    state.forceLit = id && id !== state.center ? lit : new Set();
    const board = $("#board");
    if (board) board.classList.toggle("focus", !!id);
    for (const g of $("#nodes").children) {
      g.classList.toggle("selected", g.dataset.id === id);
      g.classList.toggle("lit", lit.has(g.dataset.id));
    }
    for (const path of $("#edges").children) {
      const e = path._e;
      path.classList.toggle("flow", !!(id && e && (e.s === id || e.t === id)));
    }
    state.packKey = null; // 隠れていたつながりの相手も見せる
    updateDetail();
  }

  function select(id) {
    markSelected(id);
    const n = state.byId.get(id);
    const t = currentTree && currentTree.get(id);
    const body = $("#panel-body");
    const year = n.year ? (n.human ? `${n.year}年生まれ` : `${n.year}年〜`) : "";
    const genres = n.genres.slice(0, 5).join(" / ");
    const actions = [];
    if (id !== state.center) {
      actions.push(h("button", { class: "btn wide", onclick: () => go(inRoom(n) ? state.room : n.rooms[0], id) },
        inRoom(n) ? "この人を黒板の真ん中にする" : `🚪 ${roomName(n.rooms[0])}の教室へ入る`));
    }
    // まだ黒板にない、この人とつながっている人の数（0人ならボタンを出さない）
    const more = t && t.depth > 0 && !t.bg && !state.expanded.has(id) && inRoom(n)
      ? Math.min(14, state.adj.get(id).filter(({ to, e }) => state.types.has(e.type) && !currentTree.has(to) && yearOf(to)).length) : 0;
    if (more > 0) {
      actions.push(h("button", { class: "btn wide", onclick: () => { state.expanded.add(id); render(false); select(id); } },
        `この人のつながりを${more}人描き足す`));
    }
    const otherRooms = n.rooms.filter((r) => r !== state.room);
    for (const r of otherRooms.slice(0, 3)) {
      actions.push(h("button", { class: "btn wide door-btn", onclick: () => go(r, id) }, `🚪 ${roomName(r)}の教室にもいます`));
    }
    const albums = (n.albums || []).filter((a) => a.t);
    // スマホの小さい表示用: 写真・名前・聴くボタンを1行に
    const peekHead = h("div", { class: "peek-head" }, miniFace(n, 52),
      h("div", { class: "pk-name" }, dispName(n), h("small", {}, year)),
      h("a", { class: "btn primary pk-play", href: ytMusic(n), target: "_blank", rel: "noopener" }, "▶ 聴く"));
    body.replaceChildren(...[
      peekHead,
      panelFace(n),
      h("h3", {}, dispName(n)),
      n.ja && n.ja !== n.name ? h("p", { class: "ja" }, dispName(n) === n.ja ? n.name : n.ja) : null,
      h("div", { class: "meta" }, [year, genres].filter(Boolean).join("　")),
      h("div", { class: "listen" },
        h("a", { class: "btn primary", href: ytMusic(n), target: "_blank", rel: "noopener" }, "▶ YouTube Music"),
        h("a", { class: "btn", href: youtube(n), target: "_blank", rel: "noopener" }, "YouTube で探す"),
        ...actions),
      triviaBlock(n),
      nextBlock(id),
      albums.length ? h("div", { class: "rel" }, h("h4", {}, "代表アルバム"),
        h("ul", {}, albums.map((a) => h("li", {},
          h("a", { class: "who", href: `https://music.youtube.com/search?q=${encodeURIComponent(n.name + " " + a.t)}`, target: "_blank", rel: "noopener" }, `『${a.t}』`),
          a.y ? ` ${a.y}年` : "")))) : null,
      relationsBlock(id),
      h("div", { class: "meta" },
        n.wiki ? h("a", { href: n.wiki, target: "_blank", rel: "noopener", style: "color:inherit" }, "Wikipedia") : null,
        n.wiki && n.mbid ? "　" : null,
        n.mbid ? h("a", { href: `https://musicbrainz.org/artist/${n.mbid}`, target: "_blank", rel: "noopener", style: "color:inherit" }, "MusicBrainz") : null),
    ].filter(Boolean));
    const panel = $("#panel");
    // スマホは下に小さく出す（黒板が見えたまま次々渡れるように）。「詳しく」で広げる
    if (panel.hidden || !panel.classList.contains("full")) panel.classList.add("peek");
    panel.hidden = false;
    panel.scrollTop = 0;
  }

  function panelFace(n) {
    const f = state.faces && state.faces.faces[n.id];
    if (!f) return null;
    const { tile, cols } = state.faces;
    const [sheet, i] = f;
    const size = 96;
    const credit = state.faces.files[n.id];
    return h("a", { class: "photo", href: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(credit.replace(/ /g, "_"))}`,
      target: "_blank", rel: "noopener", title: "写真: Wikimedia Commons（クリックで撮影者とライセンス）",
      style: `background-image:url(${faceSheet(sheet)});background-size:${cols * size}px auto;` +
        `background-position:-${(i % cols) * size}px -${Math.floor(i / cols) * size}px` });
  }

  // ウンチク: Wikipedia の要約と、黒板のデータから分かること
  function triviaBlock(n) {
    const id = n.id;
    const names = (ids, k = 3) => ids.map((x) => state.byId.get(x)).filter(Boolean)
      .sort((a, b) => importance(b.id) - importance(a.id)).slice(0, k).map(dispName).join("、");
    const adj = state.adj.get(id) || [];
    const out = adj.filter((x) => x.e.type === "influence" && x.e.s === id).map((x) => x.to);
    const inn = adj.filter((x) => x.e.type === "influence" && x.e.t === id).map((x) => x.to);
    const mem = adj.filter((x) => x.e.type === "member").map((x) => x.to);
    const facts = [];
    // この教室での順位（重要度の順）
    const room = inRoom(n) ? state.room : n.rooms[0];
    const ranked = state.data.nodes.filter((m) => m.rooms.includes(room)).sort((a, b) => importance(b.id) - importance(a.id));
    const rank = ranked.findIndex((m) => m.id === id) + 1;
    if (rank && rank <= 50) facts.push(`${state.edition === "jp" ? "日本の" : ""}${roomName(room)}の教室で、重要度 ${rank} 位（${ranked.length}組中）。`);
    if (out.length) facts.push(`影響を与えた相手は、分かっているだけで ${out.length} 組。たとえば ${names(out)}。`);
    if (inn.length) facts.push(`ルーツ（影響を受けた相手）は ${names(inn)}${inn.length > 3 ? " など" : ""}。`);
    if (mem.length) facts.push(n.human ? `${names(mem, 2)} のメンバーとしても活動。` : `メンバー・関係者に ${names(mem, 4)}。`);
    const albums = (n.albums || []).filter((a) => a.t && a.y).sort((a, b) => a.y - b.y);
    if (albums.length) facts.push(`代表作のうち一番古いのは『${albums[0].t}』（${albums[0].y}年）。`);
    // 外部調査のメモ（どの記事に何が書いてあったか）
    for (const { to, e } of adj) {
      if (facts.length >= 7) break;
      if (e.type === "member") continue;
      for (const note of (e.notes || []).filter((x) => !/サンプル|手入力/.test(x))) facts.push(`${dispName(state.byId.get(to) || { name: to })}との関係: ${note}`);
    }
    const about = state.about && state.about[id];
    if (!about && !facts.length) return null;
    return h("div", { class: "rel trivia" }, h("h4", {}, "ウンチク"),
      about ? h("p", { class: "about" }, about, n.wiki ? h("a", { class: "src", href: n.wiki, target: "_blank", rel: "noopener" }, " （Wikipedia）") : null) : null,
      facts.length ? h("ul", {}, facts.slice(0, 7).map((f) => h("li", {}, f))) : null);
  }

  function relationsBlock(id) {
    const groups = [
      ["影響を受けた相手", (x) => x.e.type === "influence" && x.e.t === id],
      ["影響を与えた相手", (x) => x.e.type === "influence" && x.e.s === id],
      ["似ているアーティスト", (x) => x.e.type === "similar"],
      [state.byId.get(id).human ? "在籍したバンド" : "メンバー・関係者", (x) => x.e.type === "member"],
      ["その他のつながり", (x) => x.e.type === "other"],
    ];
    const wrap = h("div", { class: "rel" });
    for (const [title, pred] of groups) {
      const items = state.adj.get(id).filter(pred).slice(0, 15);
      if (!items.length) continue;
      wrap.append(h("h4", {}, `${title}（${items.length}）`));
      const ul = h("ul");
      for (const { to, e } of items) {
        const m = state.byId.get(to);
        const src = e.src.map((s, i) => [i ? "・" : "", s.url ? h("a", { href: s.url, target: "_blank", rel: "noopener" }, s.label) : s.label]);
        ul.append(h("li", {},
          h("button", { class: "who", onclick: () => go(inRoom(m) ? state.room : m.rooms[0], to) }, dispName(m)),
          !inRoom(m) ? ` 🚪${roomName(m.rooms[0])}` : null,
          h("span", { class: "bar-w", style: `width:${Math.round(e.w * 40)}px`, title: `強さ ${Math.round(e.w * 100)}` }),
          h("span", { class: "src" }, "出典: ", src),
          e.notes ? h("span", { class: "note" }, e.notes.slice(0, 2).join(" / ")) : null));
      }
      wrap.append(ul);
    }
    return wrap;
  }

  // ---------------------------------------------------------------- 凡例
  function setupLegend() {
    const lg = $("#legend");
    const toggle = h("button", { class: "legend-toggle", onclick: () => lg.classList.toggle("collapsed") }, "線の種類 ▾");
    lg.append(toggle);
    // 狭い画面では最初は畳んでおく（開いたままだと黒板の左上を覆うため）
    if (matchMedia("(max-width: 640px)").matches) lg.classList.add("collapsed");
    for (const [type, cfg] of Object.entries(TYPES)) {
      const cb = h("input", { type: "checkbox", checked: "" });
      cb.addEventListener("change", () => {
        if (cb.checked) state.types.add(type); else state.types.delete(type);
        render(false);
      });
      const sw = document.createElementNS(SVGNS, "svg");
      el("line", { x1: 2, y1: 5, x2: 36, y2: 5, stroke: cfg.color, "stroke-width": 3, "stroke-dasharray": cfg.dash, "stroke-linecap": "round" }, sw);
      lg.append(h("label", {}, cb, sw, cfg.label));
    }
    lg.append(h("div", { class: "hint" }, "線が太いほど関係が深い・橙色は別の教室の人"));
    if (isMobile()) lg.classList.add("collapsed");
  }

  // ---------------------------------------------------------------- 起動
  async function main() {
    try {
      await load();
    } catch (e) {
      $("#loading").textContent = "データを読み込めませんでした。";
      throw e;
    }
    setupLegend();
    setupPanZoom();
    $("#to-hallway").onclick = () => (location.hash = H("/"));
    const edBtn = $("#school-edition");
    if (edBtn) {
      edBtn.onclick = () => (location.hash = state.edition === "jp" ? "#/" : "#/jp/");
      edBtn.textContent = state.edition === "jp" ? "🌍 世界の学校へ" : "🗾 日本の学校へ";
    }
    $("#school-list").onclick = () => { state.listMode = true; showList(); };
    $("#panel-close").onclick = () => { $("#panel").hidden = true; $("#panel").classList.remove("full"); };
    const more = $("#panel-more");
    if (more) more.onclick = () => {
      const p = $("#panel");
      const full = p.classList.toggle("full");
      p.classList.toggle("peek", !full);
      more.textContent = full ? "▼ 小さく" : "▲ 詳しく";
    };
    $("#search").addEventListener("submit", (ev) => {
      ev.preventDefault();
      const q = $("#search-input").value;
      // Enter では change と submit が続けて届く。1回目で見つけて空にした後の2回目は黙って無視する
      if (!q.trim()) return;
      const n = findByText(q);
      if (!n) return toast("見つかりませんでした");
      $("#search-input").value = "";
      $("#search-input").blur();
      go(inRoom(n) ? state.room : n.rooms[0], n.id);
    });
    $("#search-input").addEventListener("change", () => $("#search").requestSubmit());
    window.addEventListener("hashchange", route);
    let rt;
    window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => !$("#classroom").hidden && render(true), 250); });
    $("#loading").remove();
    if (!location.hash || location.hash === "#") location.hash = "#/";
    route();
  }

  function toast(msg) {
    const t = h("div", { class: "toast" }, msg);
    document.body.append(t);
    setTimeout(() => t.remove(), 2200);
  }

  main();
})();
