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
  const RADII = [0, 240, 450, 630, 790, 940];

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
  const roomName = (id) => (state.data.rooms.find((r) => r.id === id) || {}).name || id;
  const inRoom = (n, room = state.room) => n.rooms.includes(room);

  // ---------------------------------------------------------------- データ
  async function load() {
    const res = await fetch("data/graph.json", { cache: "no-cache" });
    const data = await res.json();
    state.data = data;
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
  }

  // ---------------------------------------------------------------- 廊下
  function showHallway() {
    $("#classroom").hidden = true;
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
    cand.sort((a, b) => (b.pop || 0) - (a.pop || 0) || b.deg - a.deg);
    return cand[0] && cand[0].id;
  }

  function go(room, center) {
    location.hash = `#/room/${room}/${encodeURIComponent(center || defaultCenter(room) || "")}`;
  }

  function route() {
    const m = location.hash.match(/^#\/room\/([^/]+)\/?(.*)$/);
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
    $("#classroom").hidden = false;
    $("#room-title").textContent = `${roomName(room)}の教室`;
    document.title = `${roomName(room)}の教室 — ${state.byId.get(center).name}`;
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

  // ---------------------------------------------------------------- 樹形図の形を決める
  function buildTree() {
    const k1 = isMobile() ? 8 : 12;
    const k2 = isMobile() ? 3 : 4;
    const kExp = isMobile() ? 6 : 8;
    const tree = new Map();
    tree.set(state.center, { id: state.center, depth: 0, parent: null, edge: null, children: [] });
    const queue = [state.center];
    while (queue.length) {
      const id = queue.shift();
      const node = tree.get(id);
      const n = state.byId.get(id);
      const canGrow = node.depth < 2 || state.expanded.has(id);
      // よその教室の人（ドア）は、中心でないかぎり広げない
      if (!canGrow || node.depth >= RADII.length - 1) continue;
      if (node.depth > 0 && !inRoom(n) && !state.expanded.has(id)) continue;
      const limit = node.depth === 0 ? k1 : state.expanded.has(id) ? kExp : k2;
      let added = 0;
      for (const { to, e } of state.adj.get(id)) {
        if (added >= limit) break;
        if (!state.types.has(e.type) || tree.has(to)) continue;
        tree.set(to, { id: to, depth: node.depth + 1, parent: id, edge: e, children: [] });
        node.children.push(to);
        queue.push(to);
        added++;
      }
    }
    // 角度を割り当てる（子が多い枝ほど広く）
    const weight = (id) => {
      const t = tree.get(id);
      t.weight = Math.max(1, t.children.reduce((s, c) => s + weight(c), 0));
      return t.weight;
    };
    weight(state.center);
    const place = (id, a0, a1) => {
      const t = tree.get(id);
      const a = (a0 + a1) / 2;
      t.angle = a;
      t.x = Math.cos(a) * RADII[t.depth];
      t.y = Math.sin(a) * RADII[t.depth] * state.yScale;
      let cur = a0;
      // 子の扇の幅は親の扇の幅を超えないように
      for (const c of t.children) {
        const span = ((a1 - a0) * tree.get(c).weight) / t.weight;
        place(c, cur, cur + span);
        cur += span;
      }
    };
    // 黒板の縦横比に合わせて楕円にする（スマホの縦長画面では縦に伸ばす）
    const r = svg().getBoundingClientRect();
    state.yScale = Math.max(0.8, Math.min(1.7, (r.height || 1) / (r.width || 1)));
    place(state.center, -Math.PI / 2, (Math.PI * 3) / 2);
    return tree;
  }

  // ---------------------------------------------------------------- 描く
  let currentTree = null;
  let anim = null;

  function render(fit) {
    const tree = buildTree();
    currentTree = tree;
    const nodesG = $("#nodes");
    const edgesG = $("#edges");
    edgesG.replaceChildren();

    // 木の枝以外の線（見えている人どうしのつながり）も薄く描く
    const visible = new Set(tree.keys());
    const treeEdges = new Set([...tree.values()].map((t) => t.edge).filter(Boolean));
    const cross = [];
    for (const id of visible) {
      for (const { to, e } of state.adj.get(id)) {
        if (to > id || !visible.has(to) || treeEdges.has(e) || !state.types.has(e.type)) continue;
        cross.push(e);
      }
    }
    // 薄い線が多すぎると読めないので、強いものだけ
    cross.sort((a, b) => b.w - a.w);
    cross.length = Math.min(cross.length, isMobile() ? 25 : 45);
    const edgeEls = [];
    for (const e of cross) edgeEls.push(drawEdge(edgesG, e, true));
    for (const e of treeEdges) edgeEls.push(drawEdge(edgesG, e, false));

    // 名前（前の位置から動かす）
    const existing = new Map([...nodesG.children].map((g) => [g.dataset.id, g]));
    for (const [id, g] of existing) if (!visible.has(id)) g.remove();
    const targets = new Map();
    for (const t of tree.values()) {
      let g = existing.get(t.id);
      if (!g) g = drawNode(nodesG, t);
      else updateNode(g, t);
      targets.set(t.id, { x: t.x, y: t.y });
      if (!state.pos.has(t.id)) {
        const p = t.parent && state.pos.get(t.parent);
        state.pos.set(t.id, p ? { ...p } : { x: t.x * 0.6, y: t.y * 0.6 });
      }
    }
    for (const id of [...state.pos.keys()]) if (!visible.has(id)) state.pos.delete(id);

    const from = new Map([...state.pos].map(([k, v]) => [k, { ...v }]));
    const t0 = performance.now();
    const dur = 650;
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
    };
    anim = requestAnimationFrame(step);
    if (fit) fitView(tree);
  }

  function drawEdge(parent, e, isCross) {
    const w = 1 + e.w * (isCross ? 2 : 5);
    const path = el("path", { class: `edge ${e.type}${isCross ? " cross" : ""}`, "stroke-width": w.toFixed(1) }, parent);
    if (e.dir) {
      path.setAttribute("marker-end", "url(#arrow)");
    }
    path._e = e;
    return path;
  }

  function nodeLabel(n) {
    return n.name.length > 22 ? n.name.slice(0, 21) + "…" : n.name;
  }

  function drawNode(parent, t) {
    const n = state.byId.get(t.id);
    const g = el("g", { class: "node", tabindex: 0, role: "button" }, parent);
    g.dataset.id = t.id;
    el("circle", { class: "hit", r: 30 }, g);
    el("circle", { class: "dot", r: 6 }, g);
    const name = el("text", { class: "name" }, g);
    const sub = el("text", { class: "sub" }, g);
    name.textContent = nodeLabel(n);
    g._name = name;
    g._sub = sub;
    g.addEventListener("click", (ev) => {
      if (drag.moved) return;
      ev.stopPropagation();
      select(t.id);
    });
    g.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") select(t.id);
    });
    updateNode(g, t);
    return g;
  }

  function updateNode(g, t) {
    const n = state.byId.get(t.id);
    const door = !inRoom(n);
    g.classList.toggle("center", t.depth === 0);
    g.classList.toggle("door", door);
    g.classList.toggle("selected", state.selected === t.id);
    g._t = t;
    const size = t.depth === 0 ? 34 : t.depth === 1 ? 21 : 16;
    g.querySelector(".dot").setAttribute("r", t.depth === 0 ? 11 : t.depth === 1 ? 7 : 5);
    const name = g._name;
    name.setAttribute("font-size", size);
    // 文字の向き：中心は真下、それ以外は外側へ
    const right = Math.cos(t.angle) >= -0.05;
    if (t.depth === 0) {
      name.setAttribute("text-anchor", "middle");
      name.setAttribute("x", 0);
      name.setAttribute("y", 46);
    } else {
      name.setAttribute("text-anchor", right ? "start" : "end");
      name.setAttribute("x", right ? 12 : -12);
      name.setAttribute("y", size * 0.35);
    }
    const subText = door ? `🚪 ${roomName(n.rooms[0])}の教室へ` : n.ja && n.ja !== n.name && t.depth <= 1 ? n.ja : "";
    g._sub.textContent = subText;
    g._sub.setAttribute("text-anchor", name.getAttribute("text-anchor"));
    g._sub.setAttribute("x", name.getAttribute("x"));
    g._sub.setAttribute("y", +name.getAttribute("y") + (t.depth === 0 ? 22 : 16));
  }

  function layoutFrame(edgeEls) {
    for (const g of $("#nodes").children) {
      const p = state.pos.get(g.dataset.id);
      if (p) g.setAttribute("transform", `translate(${p.x.toFixed(1)},${p.y.toFixed(1)})`);
    }
    for (const path of edgeEls) {
      const e = path._e;
      const a = state.pos.get(e.s);
      const b = state.pos.get(e.t);
      if (!a || !b) continue;
      // 手描きっぽく少し曲げる。矢印が名前の点に重ならないよう端を縮める
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const shrink = Math.min(14, len / 3);
      const ax = a.x + (dx / len) * shrink;
      const ay = a.y + (dy / len) * shrink;
      const bx = b.x - (dx / len) * shrink;
      const by = b.y - (dy / len) * shrink;
      const bend = path.classList.contains("cross") ? 0.18 : 0.06;
      const mx = (ax + bx) / 2 - dy * bend;
      const my = (ay + by) / 2 + dx * bend;
      path.setAttribute("d", `M${ax.toFixed(1)},${ay.toFixed(1)} Q${mx.toFixed(1)},${my.toFixed(1)} ${bx.toFixed(1)},${by.toFixed(1)}`);
    }
  }

  // ---------------------------------------------------------------- ズームと移動
  const svg = () => $("#board");
  function applyView() {
    const { x, y, k } = state.view;
    $("#viewport").setAttribute("transform", `translate(${x},${y}) scale(${k})`);
  }
  function fitView(tree) {
    const r = svg().getBoundingClientRect();
    const panelW = !isMobile() && window.innerWidth >= 900 ? Math.min(380, window.innerWidth * 0.92) : 0;
    const width = r.width - panelW;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const t of tree.values()) {
      minX = Math.min(minX, t.x - 60); maxX = Math.max(maxX, t.x + 60);
      minY = Math.min(minY, t.y - 40); maxY = Math.max(maxY, t.y + 60);
    }
    const pad = isMobile() ? 40 : 160; // 名前の文字ぶん
    const k = Math.min(1.4, Math.min(width / (maxX - minX + pad * 2), r.height / (maxY - minY + pad)));
    state.view = { k, x: width / 2 - ((minX + maxX) / 2) * k, y: r.height / 2 - ((minY + maxY) / 2) * k };
    applyView();
  }
  function zoomAt(factor, cx, cy) {
    const v = state.view;
    const k = Math.max(0.15, Math.min(4, v.k * factor));
    const f = k / v.k;
    state.view = { k, x: cx - (cx - v.x) * f, y: cy - (cy - v.y) * f };
    applyView();
  }

  const drag = { pointers: new Map(), moved: false, last: null, dist: 0 };
  function setupPanZoom() {
    const s = svg();
    const layer = $("#chalk-layer");
    const pt = (ev) => {
      const r = s.getBoundingClientRect();
      return { x: ev.clientX - r.left, y: ev.clientY - r.top };
    };
    s.addEventListener("pointerdown", (ev) => {
      drag.pointers.set(ev.pointerId, pt(ev));
      drag.moved = false;
      drag.start = pt(ev);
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
      if (!drag.moved && Math.hypot(p.x - drag.start.x, p.y - drag.start.y) < 6) return;
      if (!drag.moved) {
        drag.moved = true;
        s.classList.add("dragging");
        layer.removeAttribute("filter"); // 動かしている間はチョーク効果を止めて軽くする
        try { s.setPointerCapture(ev.pointerId); } catch (_) { /* ignore */ }
      }
      if (drag.pointers.size === 2) {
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
      drag.pointers.delete(ev.pointerId);
      if (drag.pointers.size < 2) drag.dist = 0;
      if (drag.pointers.size === 0) {
        s.classList.remove("dragging");
        layer.setAttribute("filter", "url(#chalk)");
        setTimeout(() => (drag.moved = false), 0);
      }
    };
    s.addEventListener("pointerup", end);
    s.addEventListener("pointercancel", end);
    s.addEventListener("wheel", (ev) => {
      ev.preventDefault();
      const r = s.getBoundingClientRect();
      zoomAt(Math.exp(-ev.deltaY * 0.0015), ev.clientX - r.left, ev.clientY - r.top);
    }, { passive: false });
    const mid = () => { const r = s.getBoundingClientRect(); return [r.width / 2, r.height / 2]; };
    $("#zoom-in").onclick = () => zoomAt(1.3, ...mid());
    $("#zoom-out").onclick = () => zoomAt(1 / 1.3, ...mid());
    $("#zoom-fit").onclick = () => currentTree && fitView(currentTree);
  }

  // ---------------------------------------------------------------- 詳細パネル
  const ytMusic = (n) => `https://music.youtube.com/search?q=${encodeURIComponent(n.name)}`;
  const youtube = (n) => `https://www.youtube.com/results?search_query=${encodeURIComponent(n.name)}`;

  function markSelected(id) {
    state.selected = id;
    for (const g of $("#nodes").children) g.classList.toggle("selected", g.dataset.id === id);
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
    if (t && t.depth > 0 && !state.expanded.has(id) && inRoom(n)) {
      actions.push(h("button", { class: "btn wide", onclick: () => { state.expanded.add(id); render(false); select(id); } },
        "ここから先を描き足す"));
    }
    const otherRooms = n.rooms.filter((r) => r !== state.room);
    for (const r of otherRooms.slice(0, 3)) {
      actions.push(h("button", { class: "btn wide door-btn", onclick: () => go(r, id) }, `🚪 ${roomName(r)}の教室にもいます`));
    }
    body.replaceChildren(...[
      h("h3", {}, n.name),
      n.ja && n.ja !== n.name ? h("p", { class: "ja" }, n.ja) : null,
      h("div", { class: "meta" }, [year, genres].filter(Boolean).join("　")),
      h("div", { class: "listen" },
        h("a", { class: "btn primary", href: ytMusic(n), target: "_blank", rel: "noopener" }, "▶ YouTube Music"),
        h("a", { class: "btn", href: youtube(n), target: "_blank", rel: "noopener" }, "YouTube で探す"),
        ...actions),
      relationsBlock(id),
      h("div", { class: "meta" },
        n.wiki ? h("a", { href: n.wiki, target: "_blank", rel: "noopener", style: "color:inherit" }, "Wikipedia") : null,
        n.wiki && n.mbid ? "　" : null,
        n.mbid ? h("a", { href: `https://musicbrainz.org/artist/${n.mbid}`, target: "_blank", rel: "noopener", style: "color:inherit" }, "MusicBrainz") : null),
    ].filter(Boolean));
    $("#panel").hidden = false;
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
          h("button", { class: "who", onclick: () => go(inRoom(m) ? state.room : m.rooms[0], to) }, m.name),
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
    $("#to-hallway").onclick = () => (location.hash = "#/");
    $("#panel-close").onclick = () => ($("#panel").hidden = true);
    $("#search").addEventListener("submit", (ev) => {
      ev.preventDefault();
      const n = findByText($("#search-input").value);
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
