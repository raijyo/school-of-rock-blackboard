// graph.json を読む確認用の道具（指示書 004）。形 2（つながりを番号の並びにした形）と元の形の両方を読み、元の形にそろえる
const fs = require("fs");
const path = require("path");

const FILE = path.join(__dirname, "..", "docs", "data", "graph.json");

// 形 2 → 元の形（docs/app.js の expandGraph と同じ）
function expand(g) {
  if (!g || g.format !== 2) return g;
  const ids = g.nodes.map((n) => n.id);
  const srcs = g.srcs.map(([label, url]) => ({ label, url }));
  const edges = g.edges.map((r) => {
    const e = { s: ids[r[0]], t: ids[r[1]], type: g.edge_types[r[2]], w: r[3], src: r[4].map((i) => srcs[i]) };
    if (r[5]) e.dir = 1;
    if (r[6]) Object.assign(e, r[6]);
    return e;
  });
  const out = { ...g, edges };
  delete out.srcs; delete out.edge_types; delete out.format;
  return out;
}

// 元の形 → 形 2（scripts/build.py の compact_edges と同じ）
function compact(g) {
  if (g.format === 2) return g;
  const idx = new Map(g.nodes.map((n, i) => [n.id, i]));
  const types = ["influence", "similar", "member", "other"];
  const srcs = [], sidx = new Map();
  const edges = g.edges.map((e) => {
    if (!types.includes(e.type)) types.push(e.type);
    const ss = (e.src || []).map((x) => {
      const k = JSON.stringify([x.label, x.url]);
      if (!sidx.has(k)) { sidx.set(k, srcs.length); srcs.push([x.label, x.url]); }
      return sidx.get(k);
    });
    const row = [idx.get(e.s), idx.get(e.t), types.indexOf(e.type), e.w, ss, e.dir ? 1 : 0];
    const extra = {};
    for (const [k, v] of Object.entries(e)) if (!["s", "t", "type", "w", "src", "dir"].includes(k)) extra[k] = v;
    if (Object.keys(extra).length) row.push(extra);
    return row;
  });
  const out = { ...g, format: 2, edge_types: types, srcs, edges };
  return out;
}

const raw = () => JSON.parse(fs.readFileSync(FILE, "utf8"));
const loadGraph = () => expand(raw());

module.exports = { expand, compact, raw, loadGraph };
