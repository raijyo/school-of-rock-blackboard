/* 立体の校内マップ（指示書 100）: 斜め上から見た学校の模型。school.js が全体マップを開くときに読む（廊下を開くときには読まない）。
 *
 * - 世界の棟・日本の棟（瓦の屋根）・ホール（高い屋根）・職員棟・渡り廊下・校庭・木・門を、奥行きのある箱として自分で計算して canvas に描く
 * - 横になぞると模型が回り、離すとゆっくり止まる（12px 動くまでは「押した」とみなす）。2本の指かホイールで寄る・引く。「向きを戻す」
 * - 建物を押すと、少し持ち上がって屋根が開き、中の部屋に名札が出る（その建物へ寄る）。部屋を押すと、その部屋の前へ移る
 * - 開いた建物の名札の横に「この棟へ行く」。今いる所には光る印と「いまここ」
 * - 動きを減らす設定では、回る勢いと持ち上がる動きを出さず、すぐ切り替える。開いていないときは描かない
 * 建物の形と場所（geo）・部屋の一覧・行き先は school.js からもらう（見つけていない場所は、今の地図と同じ条件で school.js が外す）。
 */
(function () {
  "use strict";
  const E = 0.95, SE = Math.sin(E), CE = Math.cos(E); // 見下ろす角度
  let S = null; // 開いている間の状態

  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const ease = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
  const shade = (hex, k) => {
    const n = parseInt(hex.slice(1), 16), f = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
    return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
  };

  // ---------------------------------------------------------------- 開く・閉じる
  // 模型の上の名札の形（地図を開いて、このファイルを読んだときだけ足す。廊下を開くときに読む量を増やさない）
  function addStyle() {
    if (document.getElementById("c3-style")) return;
    const s = document.createElement("style");
    s.id = "c3-style";
    s.textContent = `
.c3-tag { position: absolute; left: 0; top: 0; display: flex; gap: 4px; align-items: center; }
.c3-tag[hidden] { display: none; }
.c3-bld { min-height: 44px; padding: 2px 12px; font-size: 15px; border-radius: 22px; border: 2px solid #f4f1e6; background: rgba(43, 34, 25, .92); color: #f4f1e6; cursor: pointer; white-space: nowrap; }
.c3-go { min-height: 44px; padding: 2px 12px; font-size: 15px; border-radius: 22px; border: 2px solid #2b2219; background: #ffd95a; color: #2b2219; cursor: pointer; white-space: nowrap; }
.c3-room { position: absolute; left: 0; top: 0; min-height: 44px; box-sizing: border-box; padding: 2px 4px; font-size: 14px; line-height: 1.2; border-radius: 8px; border: 2px solid #2b2219;
  background: rgba(255, 255, 255, .94); color: #2b2219; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; cursor: pointer; }
.c3-room[hidden] { display: none; }
.c3-room small { font-size: 14px; color: #6a5a4a; }
.c3-room.here { background: #ffd95a; }
.c3-room .c3-room-here { color: #2b2219; white-space: nowrap; }
.c3-room { min-width: min-content; }
.c3-room .c3-w { white-space: nowrap; }
.c3-room.closed { background: rgba(220, 214, 200, .94); cursor: default; }
.c3-here { position: absolute; left: 0; top: 0; font-size: 14px; line-height: 1.2; padding: 2px 6px; border-radius: 8px; background: #ffd95a; color: #2b2219; pointer-events: none; white-space: nowrap; }
.c3-here[hidden] { display: none; }
`;
    document.head.append(s);
  }
  function open(wrap, ctx) {
    addStyle();
    close();
    const cv = wrap.querySelector("canvas"), layer = wrap.querySelector(".c3-layer");
    S = { wrap, cv, layer, ctx, yaw: 0, s: 1, cx: 0, cz: 0, opened: null, prog: {}, vel: 0, ptr: new Map(), drag: null, raf: 0, anim: null, lastT: 0, tags: {}, rooms: [], perf: { n: 0, sum: 0 } };
    S.geo = ctx.geo();
    S.blds = ctx.buildings();
    size();
    const here = S.blds.find((b) => b.here);
    S.initYaw = bestYaw(here ? here.id : "world");
    S.yaw = S.initYaw;
    fitAll(true);
    cv.addEventListener("pointerdown", onDown);
    cv.addEventListener("pointermove", onMove);
    cv.addEventListener("pointerup", onUp);
    cv.addEventListener("pointercancel", onUp);
    cv.addEventListener("wheel", onWheel, { passive: false });
    S.onResize = () => { size(); fitAll(true); need(); };
    layer.addEventListener("keydown", onKey);
    window.addEventListener("resize", S.onResize);
    const reset = wrap.querySelector(".c3-reset"); S.reset = reset;
    if (reset) reset.onclick = (e) => { e.stopPropagation(); resetView(); };
    buildTags();
    need();
  }
  function close() {
    if (!S) return;
    cancelAnimationFrame(S.raf);
    clearTimeout(S.pulse);
    const cv = S.cv;
    cv.removeEventListener("pointerdown", onDown);
    cv.removeEventListener("pointermove", onMove);
    cv.removeEventListener("pointerup", onUp);
    cv.removeEventListener("pointercancel", onUp);
    cv.removeEventListener("wheel", onWheel);
    window.removeEventListener("resize", S.onResize);
    S.layer.removeEventListener("keydown", onKey);
    S.layer.replaceChildren();
    S = null;
  }
  // 中身が変わった（見つけた場所が増えた・今いる所が変わった）
  function refresh() {
    if (!S) return;
    S.blds = S.ctx.buildings();
    buildTags();
    need();
  }
  function size() {
    const r = S.cv.getBoundingClientRect(), dpr = Math.min(2, window.devicePixelRatio || 1);
    S.W = Math.max(200, Math.round(r.width)); S.H = Math.max(160, Math.round(r.height));
    S.dpr = dpr;
    S.cv.width = Math.round(S.W * dpr); S.cv.height = Math.round(S.H * dpr);
  }
  const reduce = () => !!(S && S.ctx.reduce && S.ctx.reduce());

  // ---------------------------------------------------------------- 見る向きと大きさ
  function proj(x, y, z) {
    const c = Math.cos(S.yaw), sn = Math.sin(S.yaw), dx = x - S.cx, dz = z - S.cz;
    const xr = dx * c - dz * sn, zr = dx * sn + dz * c;
    return [S.W / 2 + S.s * xr, S.H * 0.52 + S.s * (zr * SE - y * CE), zr * CE + y * SE];
  }
  const center = (b) => [b.x + b.w / 2, b.z + b.d / 2];
  // 今いる建物が手前に見える向き（4つの向きから選ぶ）
  function bestYaw(id) {
    const g = S.geo, b = g.blds.find((q) => q.id === id) || g.blds[0], [bx, bz] = center(b), [mx, mz] = g.mid;
    // 4つの向きのうち、いまいる建物が手前の半分に来る向き。その中で模型がいちばん大きく見える向き（縦長のスマホでは縦に長く置く。指示書 102）
    const cand = [];
    for (let k = 0; k < 4; k++) {
      const y = 0.35 + (k * Math.PI) / 2, zr = (bx - mx) * Math.sin(y) + (bz - mz) * Math.cos(y);
      cand.push({ y, zr, s: S.W ? fitFor(allPts(), y, 0.94, 0.9).s : 0 });
    }
    const front = cand.filter((q) => q.zr > 0);
    const pool = front.length ? front : [cand.reduce((a, q) => (q.zr > a.zr ? q : a))];
    return pool.reduce((a, q) => (q.s > a.s * 1.02 || (q.s >= a.s / 1.02 && q.zr > a.zr) ? q : a)).y;
  }
  // 全体が入る大きさ
  function fitFor(pts, yaw, padW, padH) {
    const c = Math.cos(yaw), sn = Math.sin(yaw);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, cx = 0, cz = 0;
    for (const [x, y, z] of pts) { cx += x; cz += z; }
    cx /= pts.length; cz /= pts.length;
    for (const [x, y, z] of pts) {
      const dx = x - cx, dz = z - cz, xr = dx * c - dz * sn, zr = dx * sn + dz * c, sy = zr * SE - y * CE;
      x0 = Math.min(x0, xr); x1 = Math.max(x1, xr); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy);
    }
    const s = Math.min((S.W * padW) / (x1 - x0), (S.H * padH) / (y1 - y0));
    // 画面の中心が bbox の中心に来るように、中心をずらす
    const mxr = (x0 + x1) / 2, msy = (y0 + y1) / 2 + (0.5 - 0.52) * (S.H / s);
    const ocx = cx + mxr * c + (msy / SE) * sn, ocz = cz - mxr * sn + (msy / SE) * c;
    return { s, cx: ocx, cz: ocz };
  }
  function allPts() {
    const g = S.geo, pts = [];
    for (const b of [...g.blds, g.yard]) for (const [x, z] of [[b.x, b.z], [b.x + b.w, b.z], [b.x + b.w, b.z + b.d], [b.x, b.z + b.d]]) { pts.push([x, 0, z]); pts.push([x, (b.h || 0) + (b.roof === "gable" ? b.rh : 0), z]); }
    return pts;
  }
  function fitAll(now) {
    const f = fitFor(allPts(), S.yaw, 0.94, 0.9);
    S.fit = f.s;
    goTo({ s: f.s, cx: f.cx, cz: f.cz, yaw: S.yaw }, now);
  }
  function goTo(t, now) {
    if (now || reduce()) { Object.assign(S, { s: t.s, cx: t.cx, cz: t.cz, yaw: t.yaw }); S.anim = null; need(); return; }
    S.anim = { from: { s: S.s, cx: S.cx, cz: S.cz, yaw: S.yaw }, to: t, t0: performance.now(), dur: 420 };
    need();
  }
  function resetView() {
    S.opened = null; S.openRot = false;
    for (const k of Object.keys(S.prog)) S.prog[k] = reduce() ? 0 : S.prog[k];
    S.vel = 0;
    S.yaw = S.anim ? S.yaw : S.yaw;
    const yaw = S.initYaw, f = fitFor(allPts(), yaw, 0.94, 0.9);
    goTo({ s: f.s, cx: f.cx, cz: f.cz, yaw }, false);
    buildTags();
  }
  // 建物を開く: 長い辺が横に見える向き（今の向きに近いほう）にして、その建物へ寄る
  function openBld(id) {
    const g = S.geo, b = g.blds.find((q) => q.id === id);
    if (!b) return;
    S.opened = id;
    S.vel = 0;
    if (reduce()) for (const q of g.blds) S.prog[q.id] = q.id === id ? 1 : 0; // 動きを減らす設定では、持ち上がる途中を出さずにすぐ開く
    // 少しだけ斜めにして、立体に見せる。いつも同じ側から見る（反対側から見ると部屋の並びが逆になり、名札が斜めに近づいて重なるため）
    const k = Math.round((S.yaw - 0.18) / (2 * Math.PI)), yaw = k * 2 * Math.PI + 0.18;
    const top = b.h * 0.3 + 10;
    const pts = [[b.x, 0, b.z], [b.x + b.w, 0, b.z], [b.x + b.w, 0, b.z + b.d], [b.x, 0, b.z + b.d], [b.x, top, b.z], [b.x + b.w, top, b.z + b.d]];
    // 縦長の画面（スマホ）では、建物を縦に置いたほうが大きく見えるなら縦に置く（部屋の名札が広くなる。指示書 102）。向きはいつも同じ回し方
    let f = fitFor(pts, yaw, 0.96, 0.8), turn = yaw;
    if (S.H > S.W * 1.15) { const g = fitFor(pts, yaw + Math.PI / 2, 0.8, 0.72); if (g.s > f.s * 1.15) { f = g; turn = yaw + Math.PI / 2; } } // 縦に置くときは、横に広がる名札のぶん余白を広く
    S.openRot = turn !== yaw;
    goTo({ s: f.s, cx: f.cx, cz: f.cz, yaw: turn }, false);
    buildTags();
    need();
  }

  // ---------------------------------------------------------------- 指とマウス
  function onDown(e) {
    S.cv.setPointerCapture && S.cv.setPointerCapture(e.pointerId);
    S.ptr.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
    S.vel = 0;
    if (S.ptr.size === 1) S.drag = { moved: false, lastX: e.clientX, lastT: performance.now(), v: 0 };
    else { S.drag = { moved: true, pinch: dist(), s0: S.s }; }
  }
  const dist = () => { const p = [...S.ptr.values()]; return p.length < 2 ? 0 : Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y); };
  function onMove(e) {
    const p = S.ptr.get(e.pointerId);
    if (!p || !S.drag) return;
    p.x = e.clientX; p.y = e.clientY;
    if (S.drag.pinch) { const d = dist(); if (d > 0) setScale(S.drag.s0 * (d / S.drag.pinch)); return; }
    if (!S.drag.moved && Math.hypot(p.x - p.x0, p.y - p.y0) >= 12) S.drag.moved = true; // 12px より短い動きは「押した」
    if (!S.drag.moved) return;
    const now = performance.now(), dx = e.clientX - S.drag.lastX, dt = Math.max(8, now - S.drag.lastT);
    S.yaw += dx * 0.009;
    S.drag.v = (dx * 0.009) / dt;
    S.drag.lastX = e.clientX; S.drag.lastT = now;
    S.anim = null;
    need();
  }
  function onUp(e) {
    const p = S.ptr.get(e.pointerId);
    S.ptr.delete(e.pointerId);
    if (!S.drag || !p) return;
    if (S.ptr.size) return; // まだ指が残っている
    const d = S.drag;
    S.drag = null;
    if (d.pinch) return;
    if (d.moved) { if (!reduce() && performance.now() - d.lastT < 80) { S.vel = d.v * 16; need(); } return; }
    const r = S.cv.getBoundingClientRect();
    const id = hit(e.clientX - r.left, e.clientY - r.top);
    if (id) { if (S.opened === id) return; openBld(id); }
    else if (S.opened) { S.opened = null; S.openRot = false; buildTags(); need(); }
  }
  function onWheel(e) {
    e.preventDefault();
    setScale(S.s * Math.exp(-e.deltaY * 0.0015));
  }
  function setScale(s) { S.s = Math.max(S.fit * 0.6, Math.min(S.fit * 5, s)); S.anim = null; need(); }
  // 押した所の建物（手前のものから）
  function hit(x, y) {
    let best = null;
    for (const b of S.geo.blds) {
      const L = lift(b.id), top = b.h + (b.roof === "gable" ? b.rh : 0) + L;
      const pts = [];
      for (const [px, pz] of [[b.x, b.z], [b.x + b.w, b.z], [b.x + b.w, b.z + b.d], [b.x, b.z + b.d]]) { pts.push(proj(px, L, pz)); pts.push(proj(px, top, pz)); }
      if (!inHull(hull(pts), x, y)) continue;
      const dep = proj(b.x + b.w / 2, 0, b.z + b.d / 2)[2];
      if (!best || dep > best.dep) best = { id: b.id, dep };
    }
    return best && best.id;
  }
  function hull(pts) {
    const p = pts.map((q) => [q[0], q[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (const q of p.slice().reverse()) { while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  function inHull(h, x, y) {
    for (let i = 0; i < h.length; i++) { const a = h[i], b = h[(i + 1) % h.length]; if ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) < 0) return false; }
    return h.length > 2;
  }

  // ---------------------------------------------------------------- 描く（動いているあいだだけ）
  function need() { if (S && !S.raf) S.raf = requestAnimationFrame(frame); }
  const lift = (id) => (S.prog[id] || 0) * 10;
  function frame(now) {
    if (!S) return;
    S.raf = 0;
    if (!S.wrap.isConnected || S.wrap.closest("[hidden]")) return; // 地図を閉じたら描かない
    const dt = Math.min(50, now - (S.lastT || now));
    S.lastT = now;
    let more = false;
    if (S.anim) {
      const u = ease((now - S.anim.t0) / S.anim.dur), a = S.anim.from, b = S.anim.to;
      let dy = b.yaw - a.yaw;
      S.s = a.s + (b.s - a.s) * u; S.cx = a.cx + (b.cx - a.cx) * u; S.cz = a.cz + (b.cz - a.cz) * u; S.yaw = a.yaw + dy * u;
      if (u >= 1) S.anim = null; else more = true;
    }
    if (S.vel) { S.yaw += S.vel * (dt / 16); S.vel *= Math.pow(0.93, dt / 16); if (Math.abs(S.vel) < 0.0004) S.vel = 0; else more = true; }
    for (const b of S.geo.blds) {
      const want = S.opened === b.id ? 1 : 0, cur = S.prog[b.id] || 0;
      if (cur !== want) { const nx = reduce() ? want : cur + Math.sign(want - cur) * Math.min(Math.abs(want - cur), dt / 300); S.prog[b.id] = nx; if (nx !== want) more = true; }
    }
    const t0 = performance.now();
    draw(now);
    S.perf.n++; S.perf.sum += performance.now() - t0;
    place();
    if (more) need();
    else if (!reduce()) { clearTimeout(S.pulse); S.pulse = setTimeout(() => { if (S) need(); }, 120); } // いまここの光は、ゆっくり（毎秒8回ほど描く）
  }
  function draw(now) {
    const g = S.cv.getContext("2d");
    if (!g) return;
    g.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    const G = S.geo, W = S.W, H = S.H;
    const sky = g.createLinearGradient(0, 0, 0, H); sky.addColorStop(0, "#1d2a3a"); sky.addColorStop(1, "#2a3a2a");
    g.fillStyle = sky; g.fillRect(0, 0, W, H);
    const poly = (pts, c, a = 1) => { g.globalAlpha = a; g.fillStyle = c; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fill(); g.globalAlpha = 1; };
    const quad = (x0, z0, x1, z1, y, c, a) => poly([proj(x0, y, z0), proj(x1, y, z0), proj(x1, y, z1), proj(x0, y, z1)], c, a);
    // 地面・道・校庭
    const gr = G.ground;
    quad(gr.x, gr.z, gr.x + gr.w, gr.z + gr.d, 0, G.grass);
    for (const p of G.paths) quad(p.x, p.z, p.x + p.w, p.z + p.d, 0.1, "#c8b890");
    const y = G.yard;
    quad(y.x, y.z, y.x + y.w, y.z + y.d, 0.2, "#c8a878");
    g.strokeStyle = "rgba(255,255,255,.75)"; g.lineWidth = Math.max(1, S.s * 0.6); g.beginPath();
    for (let k = 0; k <= 32; k++) { const a = (k / 32) * Math.PI * 2, p = proj(y.x + y.w / 2 + Math.cos(a) * y.w * 0.4, 0.3, y.z + y.d / 2 + Math.sin(a) * y.d * 0.36); if (k) g.lineTo(p[0], p[1]); else g.moveTo(p[0], p[1]); }
    g.stroke();
    // 影（光は左上から）
    for (const b of [...G.blds, ...G.bridges]) { const o = (b.h || 8) * 0.45; quad(b.x + o, b.z + o, b.x + b.w + o, b.z + b.d + o, 0.15, "#000", 0.18); }
    // 手前のものほどあとに描く
    const list = [];
    for (const b of G.bridges) list.push({ dep: proj(b.x + b.w / 2, 0, b.z + b.d / 2)[2], f: () => box(g, poly, b, 0, 0, false) });
    for (const b of G.blds) list.push({ dep: proj(b.x + b.w / 2, 0, b.z + b.d / 2)[2], f: () => building(g, poly, b) });
    for (const [tx, tz] of G.trees) list.push({ dep: proj(tx, 0, tz)[2], f: () => tree(g, tx, tz) });
    const gt = G.gate;
    list.push({ dep: proj(gt.x, 0, gt.z)[2], f: () => gate(g, poly, gt) });
    list.sort((a, b) => a.dep - b.dep);
    for (const it of list) it.f();
    // いまここの光（ゆっくり明るさが変わる。点滅はしない）
    const hr = herePos();
    if (hr) {
      const p = proj(hr[0], hr[1], hr[2]), k = reduce() ? 0.5 : (Math.sin(now / 600) + 1) / 2;
      g.globalAlpha = 0.25 + 0.25 * k; g.fillStyle = "#ffd95a"; g.beginPath(); g.arc(p[0], p[1], 10 + 4 * k, 0, Math.PI * 2); g.fill();
      g.globalAlpha = 1; g.fillStyle = "#ffd95a"; g.beginPath(); g.arc(p[0], p[1], 5, 0, Math.PI * 2); g.fill();
      g.strokeStyle = "#2b2219"; g.lineWidth = 2; g.stroke();
    }
  }
  // 箱（壁4面と平らな屋根）。y0: 持ち上がり、wallH: 壁の高さ
  function box(g, poly, b, y0, open, roof = true) {
    const h = (b.h || 8) * (1 - 0.72 * open), c = Math.cos(S.yaw), sn = Math.sin(S.yaw);
    const C = [[b.x, b.z], [b.x + b.w, b.z], [b.x + b.w, b.z + b.d], [b.x, b.z + b.d]], N = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    for (let i = 0; i < 4; i++) {
      const nz = N[i][0] * sn + N[i][1] * c;
      if (nz <= 0) continue; // こちらを向いていない壁
      const a = C[i], q = C[(i + 1) % 4];
      const lit = 0.78 + 0.22 * (N[i][0] * -0.6 + N[i][1] * -0.8 > 0 ? 1 : 0);
      poly([proj(a[0], y0, a[1]), proj(q[0], y0, q[1]), proj(q[0], y0 + h, q[1]), proj(a[0], y0 + h, a[1])], shade(b.wall || "#b0a890", lit));
      // 窓（閉じているときだけ）
      if (!open && b.win !== false && h > 10) {
        const len = Math.hypot(q[0] - a[0], q[1] - a[1]), n = Math.floor(len / 9), rows = Math.max(1, Math.floor((h - 4) / 9));
        for (let r = 0; r < rows; r++) for (let k = 0; k < n; k++) {
          const u0 = (k + 0.28) / n, u1 = (k + 0.72) / n, v0 = y0 + 4 + r * 9, v1 = v0 + 5;
          const P = (u, v) => proj(a[0] + (q[0] - a[0]) * u, v, a[1] + (q[1] - a[1]) * u);
          poly([P(u0, v0), P(u1, v0), P(u1, v1), P(u0, v1)], b.winC || "#2a3a52");
        }
      }
    }
    if (roof && !open) poly(C.map(([x, z]) => proj(x, y0 + h, z)), b.roofC || shade(b.wall || "#b0a890", 0.7));
  }
  // 建物: 壁・窓・屋根。開くと持ち上がり、屋根が上へ外れて、中の部屋の床が見える
  function building(g, poly, b) {
    const o = ease(S.prog[b.id] || 0), y0 = o * 10, dim = S.opened && S.opened !== b.id ? 0.55 : 1;
    if (dim < 1) g.globalAlpha = 1;
    if (o > 0) floor(g, poly, b, y0, o);
    box(g, poly, b, y0, o, b.roof !== "gable");
    if (b.roof === "gable") gable(g, poly, b, y0 + b.h * (1 - 0.72 * o) + o * 26, 1 - o);
    else if (o > 0) { const h = y0 + b.h + o * 26; poly([[b.x, b.z], [b.x + b.w, b.z], [b.x + b.w, b.z + b.d], [b.x, b.z + b.d]].map(([x, z]) => proj(x, h, z)), b.roofC, 1 - o); }
    if (dim < 1) { const C = [[b.x, b.z], [b.x + b.w, b.z], [b.x + b.w, b.z + b.d], [b.x, b.z + b.d]]; poly(hull(C.flatMap(([x, z]) => [proj(x, 0, z), proj(x, b.h + (b.rh || 0), z)])), "#10141c", 0.35); }
  }
  // 切妻の屋根（長い辺に沿った棟）。瓦の屋根は横の筋を入れる
  function gable(g, poly, b, y, a) {
    if (a <= 0.01) return;
    const along = b.w >= b.d, rh = b.rh, ov = 3;
    const x0 = b.x - ov, x1 = b.x + b.w + ov, z0 = b.z - ov, z1 = b.z + b.d + ov;
    const c = Math.cos(S.yaw), sn = Math.sin(S.yaw);
    let slopes, ends;
    if (along) {
      const zm = (z0 + z1) / 2;
      slopes = [{ n: [0, -1], pts: [[x0, y, z0], [x1, y, z0], [x1, y + rh, zm], [x0, y + rh, zm]] }, { n: [0, 1], pts: [[x0, y, z1], [x1, y, z1], [x1, y + rh, zm], [x0, y + rh, zm]] }];
      ends = [{ n: [-1, 0], pts: [[b.x, y, b.z], [b.x, y, b.z + b.d], [b.x, y + rh, zm]] }, { n: [1, 0], pts: [[b.x + b.w, y, b.z], [b.x + b.w, y, b.z + b.d], [b.x + b.w, y + rh, zm]] }];
    } else {
      const xm = (x0 + x1) / 2;
      slopes = [{ n: [-1, 0], pts: [[x0, y, z0], [x0, y, z1], [xm, y + rh, z1], [xm, y + rh, z0]] }, { n: [1, 0], pts: [[x1, y, z0], [x1, y, z1], [xm, y + rh, z1], [xm, y + rh, z0]] }];
      ends = [{ n: [0, -1], pts: [[b.x, y, b.z], [b.x + b.w, y, b.z], [xm, y + rh, b.z]] }, { n: [0, 1], pts: [[b.x, y, b.z + b.d], [b.x + b.w, y, b.z + b.d], [xm, y + rh, b.z + b.d]] }];
    }
    const nz = (n) => n[0] * sn + n[1] * c;
    slopes.sort((p, q) => nz(p.n) - nz(q.n));
    for (const e of ends) if (nz(e.n) > 0) poly(e.pts.map((p) => proj(...p)), b.wall, a);
    for (const sl of slopes) {
      const lit = nz(sl.n) > 0 ? 1 : 0.8;
      poly(sl.pts.map((p) => proj(...p)), shade(b.roofC, lit), a);
      if (b.tiles) { // 瓦の筋
        g.globalAlpha = a * 0.5; g.strokeStyle = shade(b.roofC, 0.6); g.lineWidth = 1; g.beginPath();
        for (let k = 1; k < 5; k++) { const u = k / 5, P0 = sl.pts[0], P1 = sl.pts[1], P2 = sl.pts[2], P3 = sl.pts[3]; const A = proj(P0[0] + (P3[0] - P0[0]) * u, P0[1] + (P3[1] - P0[1]) * u, P0[2] + (P3[2] - P0[2]) * u), B = proj(P1[0] + (P2[0] - P1[0]) * u, P1[1] + (P2[1] - P1[1]) * u, P1[2] + (P2[2] - P1[2]) * u); g.moveTo(A[0], A[1]); g.lineTo(B[0], B[1]); }
        g.stroke(); g.globalAlpha = 1;
      }
    }
  }
  // 開いた建物の床と部屋の区切り
  function floor(g, poly, b, y0, o) {
    const cols = b.cols, rows = b.rows, cw = b.w / cols, cd = b.d / rows;
    poly([[b.x, b.z], [b.x + b.w, b.z], [b.x + b.w, b.z + b.d], [b.x, b.z + b.d]].map(([x, z]) => proj(x, y0 + 0.5, z)), "#e8dcc0", o);
    const info = S.blds.find((q) => q.id === b.id);
    const rooms = info ? info.rooms : [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const i = r * cols + c, rm = rooms[i], x0 = b.x + c * cw + 1.2, z0 = b.z + r * cd + 1.2, x1 = x0 + cw - 2.4, z1 = z0 + cd - 2.4;
      const col = !rm ? "#cfc6ae" : rm.here ? "#ffe28a" : rm.closed ? "#bdb5a0" : b.cell || "#f4ecd8";
      poly([[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => proj(x, y0 + 0.7, z)), col, o);
    }
  }
  function tree(g, x, z) {
    const a = proj(x, 0, z), b = proj(x, 9, z), r = Math.max(3, S.s * 5);
    g.strokeStyle = "#5a3a22"; g.lineWidth = Math.max(1.5, S.s * 1.2); g.beginPath(); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    g.fillStyle = S.geo.leaf; g.beginPath(); g.arc(b[0], b[1] - r * 0.4, r, 0, Math.PI * 2); g.fill();
    g.fillStyle = "rgba(255,255,255,.12)"; g.beginPath(); g.arc(b[0] - r * 0.3, b[1] - r * 0.7, r * 0.45, 0, Math.PI * 2); g.fill();
  }
  function gate(g, poly, gt) {
    for (const dx of [0, gt.w]) box(g, poly, { x: gt.x + dx - 1.5, z: gt.z - 1.5, w: 3, d: 3, h: 12, wall: "#8a8478", win: false }, 0, 0);
    const p = [proj(gt.x, 12, gt.z), proj(gt.x + gt.w, 12, gt.z), proj(gt.x + gt.w, 14, gt.z), proj(gt.x, 14, gt.z)];
    poly(p, "#5a5650");
  }
  // 今いる所（部屋のまん中、なければ建物の上）
  function herePos() {
    const b = S.blds.find((q) => q.here);
    if (!b) return null;
    const G = S.geo.blds.find((q) => q.id === b.id);
    const i = b.rooms.findIndex((r) => r.here), L = lift(b.id);
    if (i >= 0 && S.opened === b.id) { const c = i % G.cols, r = Math.floor(i / G.cols); return [G.x + (c + 0.5) * (G.w / G.cols), L + 1, G.z + (r + 0.5) * (G.d / G.rows)]; }
    return [G.x + G.w / 2, L + G.h + (G.roof === "gable" ? G.rh : 0) + 4, G.z + G.d / 2];
  }

  // ---------------------------------------------------------------- 名札（HTML。字は読みやすく、押せる範囲は広く）
  function buildTags() {
    // キーボードで名札を選んでいたときは、作り直したあとも同じ建物（開いたときは「この棟へ行く」）を選ぶ（指示書 109）
    const had = document.activeElement && S.layer.contains(document.activeElement) ? document.activeElement : null;
    const hadBld = had ? had.dataset.bld || null : null;
    S.layer.replaceChildren();
    S.tags = {}; S.rooms = [];
    for (const b of S.blds) {
      const tag = el("div", "c3-tag" + (S.opened === b.id ? " open" : ""));
      const nm = el("button", "c3-bld", b.name);
      nm.type = "button";
      nm.dataset.bld = b.id;
      nm.setAttribute("aria-label", `${b.name}を開く`);
      nm.addEventListener("click", (e) => { e.stopPropagation(); if (S.opened === b.id) return; openBld(b.id); });
      tag.append(nm);
      if (S.opened === b.id && b.go !== false) {
        const go = el("button", "c3-go", "この棟へ行く");
        go.type = "button";
        go.dataset.bld = b.id;
        go.addEventListener("click", (e) => { e.stopPropagation(); S.ctx.goBuilding(b.id); });
        tag.append(go);
      }
      if (S.opened && S.opened !== b.id) tag.hidden = true;
      S.layer.append(tag);
      S.tags[b.id] = tag;
      if (S.opened === b.id) {
        b.rooms.forEach((r, i) => {
          if (!r) return;
          const bt = el("button", "c3-room" + (r.here ? " here" : "") + (r.closed ? " closed" : ""));
          bt.type = "button";
          bt.dataset.key = r.key;
          bt.dataset.i = String(i);
          // 名前は言葉の切れ目（・）でだけ折る（「レゲ／エ・ス／カ」のように字の途中で折らない。指示書 102）
          const nm = el("span", "c3-nm");
          r.name.split(/(?<=・)/).forEach((w, k) => { if (k) nm.append(document.createElement("wbr")); nm.append(el("span", "c3-w", w)); });
          bt.append(nm);
          if (r.closed) { bt.append(el("small", "", "準備中")); bt.disabled = true; }
          if (r.here) bt.append(el("small", "c3-room-here", "いまここ")); // 開いた建物では、いまいる部屋の名札の中に出す（外の札は名札に重なるため）
          bt.setAttribute("aria-label", r.closed ? `${r.name}（準備中）` : `${r.name}へ行く`);
          bt.addEventListener("click", (e) => { e.stopPropagation(); S.ctx.go(b.id, r.key); });
          S.layer.append(bt);
          S.rooms.push({ bt, i, b: b.id });
        });
      }
    }
    const hereTag = el("span", "c3-here", "いまここ");
    hereTag.setAttribute("aria-hidden", "true");
    S.layer.append(hereTag);
    S.hereTag = hereTag;
    if (had) {
      const want = (S.opened && S.layer.querySelector(`.c3-go[data-bld="${S.opened}"]`)) || (hadBld && S.layer.querySelector(`.c3-bld[data-bld="${hadBld}"]`)) || (S.opened && S.layer.querySelector(`.c3-bld[data-bld="${S.opened}"]`));
      if (want) want.focus({ preventScroll: true });
    }
  }
  // 矢印で、その向きにあるいちばん近い名札へ移る（指示書 109。Tab でも順に回れる）
  function onKey(e) {
    if (!/^Arrow/.test(e.key) || !S.layer.contains(e.target)) return;
    const list = [...S.layer.querySelectorAll("button")].filter((b) => !b.disabled && !b.hidden && !b.closest("[hidden]") && b.getClientRects().length);
    const cur = e.target.getBoundingClientRect(), cx = cur.left + cur.width / 2, cy = cur.top + cur.height / 2;
    const dx = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0, dy = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    let best = null;
    for (const b of list) {
      if (b === e.target) continue;
      const r = b.getBoundingClientRect(), vx = r.left + r.width / 2 - cx, vy = r.top + r.height / 2 - cy, along = vx * dx + vy * dy;
      if (along <= 2) continue;
      const score = along + (Math.abs(vx * dy) + Math.abs(vy * dx)) * 2;
      if (!best || score < best.score) best = { b, score };
    }
    e.preventDefault();
    // その向きに名札がない（絵が動いている途中など）ときは、並びの順に次・前へ
    if (!best) { const i = list.indexOf(e.target), j = i + (dx + dy > 0 ? 1 : -1); if (i >= 0 && list[j]) best = { b: list[j] }; }
    if (best) best.b.focus({ preventScroll: true });
  }
  // 名札を絵の位置に合わせる
  function place() {
    const G = S.geo;
    const rp = [];
    for (const r of S.rooms) {
      const b = G.blds.find((q) => q.id === r.b), o = ease(S.prog[b.id] || 0);
      r.bt.hidden = o < 0.6;
      if (r.bt.hidden) continue;
      const c = r.i % b.cols, w = Math.floor(r.i / b.cols), cw = b.w / b.cols, cd = b.d / b.rows, L = lift(b.id);
      const p = proj(b.x + (c + 0.5) * cw, L + 1, b.z + (w + 0.5) * cd);
      // 部屋の床の4つの角が画面で横にどれだけ広がるか（建物を縦に置いたときも同じに測る）
      const xs = [[c, w], [c + 1, w], [c, w + 1], [c + 1, w + 1]].map(([i, j]) => proj(b.x + i * cw, L, b.z + j * cd)[0]);
      const span = S.openRot ? Math.max(...xs) - Math.min(...xs) : Math.abs(xs[1] - xs[0]);
      const wpx = Math.max(r.bt.classList.contains("here") ? 68 : 44, Math.min(160, span - 6)); // 「いまここ」の4字が1行に入る幅
      r.bt.style.width = `${Math.round(wpx)}px`; // 幅を決めてから高さを測る（狭い名札は言葉の切れ目で2行になる）
      // いちばん長い言葉が入らないときは、名札のほうが広がる（min-content）。広がった幅で重なりを見る
      rp.push({ r, b: b.id, w, x: p[0], y: p[1], wpx: r.bt.offsetWidth || wpx, h: r.bt.offsetHeight || 44 });
    }
    // 狭い画面では部屋の列が近くなるので、名札が重ならないよう、列の間を名札の高さ＋4px まで広げる（真ん中はそのまま）
    const byB = {};
    for (const e of rp) (byB[e.b] = byB[e.b] || []).push(e);
    for (const es of Object.values(byB)) {
      if (S.openRot) break; // 縦に置いたときは、部屋の列が横に並ぶので広げない（重なりは下の確かめで直す）
      const rows = [...new Set(es.map((e) => e.w))].sort((m, n) => m - n);
      if (rows.length < 2) continue;
      const ry = rows.map((w) => { const xs = es.filter((e) => e.w === w); return xs.reduce((s, e) => s + e.y, 0) / xs.length; });
      const need = Math.max(...es.map((e) => e.h)) + 4;
      let gap = Infinity;
      for (let k = 1; k < ry.length; k++) gap = Math.min(gap, ry[k] - ry[k - 1]);
      if (gap >= need) continue;
      const mid = (ry[0] + ry[ry.length - 1]) / 2, half = (ry.length - 1) / 2;
      for (const e of es) { const k = rows.indexOf(e.w); e.y += mid + (k - half) * need - ry[k]; }
    }
    const roomTop = {};
    for (const e of rp) roomTop[e.b] = Math.min(roomTop[e.b] ?? Infinity, e.y - e.h / 2);
    const boxes = [];
    for (const b of G.blds) {
      const tag = S.tags[b.id];
      if (!tag || tag.hidden) continue;
      const L = lift(b.id), o = ease(S.prog[b.id] || 0);
      const top = L + (b.h + (b.roof === "gable" ? b.rh : 0)) * (1 - 0.72 * o) + 6;
      const p = proj(b.x + b.w / 2, top, b.z + b.d / 2);
      let y = p[1] - tag.offsetHeight - 4;
      if (S.opened === b.id) { // 開いた建物の名札は、建物の上の外に
        const ys = [[b.x, b.z], [b.x + b.w, b.z], [b.x + b.w, b.z + b.d], [b.x, b.z + b.d]].map(([x, z]) => proj(x, L, z)[1]);
        y = Math.min(...ys, roomTop[b.id] ?? Infinity) - tag.offsetHeight - 6; // 部屋の名札より上に
      }
      let x = p[0] - tag.offsetWidth / 2;
      x = Math.max(2, Math.min(S.W - tag.offsetWidth - 2, x)); y = Math.max(2, Math.min(S.H - tag.offsetHeight - 2, y));
      // ほかの名札と重なったら、少し下げる
      for (let k = 0; k < 6; k++) { const hitB = boxes.find((q) => x < q.x + q.w && q.x < x + tag.offsetWidth && y < q.y + q.h && q.y < y + tag.offsetHeight); if (!hitB) break; y = hitB.y + hitB.h + 2; }
      boxes.push({ x, y, w: tag.offsetWidth, h: tag.offsetHeight, b: b.id });
      tag.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    }
    // 名札が地図の枠から出ないよう、横は枠の中に寄せる（建物を縦に置くと、端の名札が外へ出るため。指示書 102）
    for (const e of rp) e.x = Math.max(e.wpx / 2 + 2, Math.min(S.W - e.wpx / 2 - 2, e.x));
    // それでも重なる名札は、横か下の空いた所へずらす（上から順に。いちばん近い所。縦に長い枠では、下へだけずらすと枠から出るため）
    const placed = [];
    const hitP = (e, x, y) => placed.find((o) => o.b === e.b && Math.abs(o.x - x) < (o.wpx + e.wpx) / 2 + 2 && Math.abs(o.y - y) < (o.h + e.h) / 2 + 2);
    for (const e of [...rp].sort((m, n) => m.y - n.y)) {
      if (hitP(e, e.x, e.y)) {
        const c0 = [[e.x, e.y]], seen = [];
        let best = null;
        for (let k = 0; k < 4 && !best; k++) {
          const next = [];
          for (const [x, y] of c0) {
            const q = hitP(e, x, y);
            if (!q) continue;
            next.push([q.x + (q.wpx + e.wpx) / 2 + 3, y], [q.x - (q.wpx + e.wpx) / 2 - 3, y], [x, q.y + (q.h + e.h) / 2 + 3]);
          }
          for (const [x, y] of next) {
            if (seen.some(([a, b]) => Math.abs(a - x) < 1 && Math.abs(b - y) < 1)) continue;
            seen.push([x, y]);
            const inside = x - e.wpx / 2 >= 2 && x + e.wpx / 2 <= S.W - 2 && y + e.h / 2 <= S.H - 2;
            const onTag = boxes.some((q) => x - e.wpx / 2 < q.x + q.w + 2 && q.x - 2 < x + e.wpx / 2 && y - e.h / 2 < q.y + q.h + 2 && q.y - 2 < y + e.h / 2);
            if (inside && !onTag && !hitP(e, x, y)) { const d = Math.hypot(x - e.x, (y - e.y) * 1.5); if (!best || d < best.d) best = { x, y, d }; }
          }
          c0.length = 0; c0.push(...next);
        }
        if (best) { e.x = best.x; e.y = best.y; }
        else for (let k = 0; k < 8; k++) { const q = hitP(e, e.x, e.y); if (!q) break; e.y = q.y + (q.h + e.h) / 2 + 3; }
      }
      placed.push(e);
    }
    // 下へずらして枠の下から出た分は、その建物の名札をまとめて上へ戻す。建物の名札にかかるときは、建物の名札も上へ寄せる（上の枠は越えない）
    for (const [bid, es] of Object.entries(byB)) {
      const bottom = Math.max(...es.map((e) => e.y + e.h / 2)), top = Math.min(...es.map((e) => e.y - e.h / 2));
      const need = Math.max(0, bottom - (S.H - 2));
      if (!need) continue;
      const tb = boxes.find((q) => q.b === bid && q.x < Math.max(...es.map((e) => e.x + e.wpx / 2)) && Math.min(...es.map((e) => e.x - e.wpx / 2)) < q.x + q.w && q.y < top);
      let ceil = tb ? tb.y + tb.h + 4 : 2;
      if (tb && need > top - ceil) {
        const tu = Math.min(need - (top - ceil), tb.y - 2);
        if (tu > 0) { tb.y -= tu; ceil -= tu; S.tags[bid].style.transform = `translate(${Math.round(tb.x)}px, ${Math.round(tb.y)}px)`; }
      }
      const up = Math.min(need, Math.max(0, top - ceil));
      if (up > 0) for (const e of es) e.y -= up;
    }
    // 右下の「向きを戻す」にかかる名札は、そのボタンの左か上の空いている所へ寄せる
    const rs = S.reset && S.reset.offsetWidth ? { x: S.W - 6 - S.reset.offsetWidth, y: S.H - 6 - S.reset.offsetHeight, w: S.reset.offsetWidth, h: S.reset.offsetHeight } : null;
    if (rs) {
      const hitR = (e, x, y) => x - e.wpx / 2 < rs.x + rs.w + 2 && rs.x - 2 < x + e.wpx / 2 && y - e.h / 2 < rs.y + rs.h + 2 && rs.y - 2 < y + e.h / 2;
      const hitO = (e, x, y) => rp.some((o) => o !== e && Math.abs(o.x - x) < (o.wpx + e.wpx) / 2 + 2 && Math.abs(o.y - y) < (o.h + e.h) / 2 + 2) || boxes.some((q) => x - e.wpx / 2 < q.x + q.w && q.x < x + e.wpx / 2 && y - e.h / 2 < q.y + q.h && q.y < y + e.h / 2);
      for (const e of rp) {
        if (!hitR(e, e.x, e.y)) continue;
        const cands = [[rs.x - e.wpx / 2 - 4, e.y], [e.x, rs.y - e.h / 2 - 4], [rs.x - e.wpx / 2 - 4, rs.y - e.h / 2 - 4]];
        for (let k = 1; k <= 6; k++) cands.push([e.x, rs.y - e.h / 2 - 4 - k * (e.h + 4)], [rs.x - e.wpx / 2 - 4 - k * 24, e.y]);
        const c = cands.find(([x, y]) => x - e.wpx / 2 >= 2 && y - e.h / 2 >= 2 && y + e.h / 2 <= S.H - 2 && !hitR(e, x, y) && !hitO(e, x, y));
        if (c) { e.x = c[0]; e.y = c[1]; }
      }
    }
    for (const e of rp) {
      e.r.bt.style.transform = `translate(${Math.round(e.x - e.wpx / 2)}px, ${Math.round(e.y - e.h / 2)}px)`;
    }
    const hr = herePos();
    const inLabel = rp.some((e) => e.r.bt.classList.contains("here"));
    if (hr && S.hereTag && !inLabel) {
      // 「いまここ」は、建物と部屋の名札に重ならない向きに置く（印の右上・左上・右下・左下・真上・真下の順に試す）
      const p = proj(hr[0], hr[1], hr[2]), tg = S.hereTag;
      tg.hidden = false;
      const tw = tg.offsetWidth, th = tg.offsetHeight;
      const all = boxes.concat(rp.map((e) => ({ x: e.x - e.wpx / 2, y: e.y - e.h / 2, w: e.wpx, h: e.h })));
      const over = (x, y) => all.reduce((s, q) => s + Math.max(0, Math.min(x + tw, q.x + q.w) - Math.max(x, q.x)) * Math.max(0, Math.min(y + th, q.y + q.h) - Math.max(y, q.y)), 0);
      const fit = (x, y) => [Math.max(2, Math.min(S.W - tw - 2, x)), Math.max(2, Math.min(S.H - th - 2, y))];
      let best = null;
      for (const [dx, dy] of [[10, -th - 6], [-tw - 10, -th - 6], [10, 6], [-tw - 10, 6], [-tw / 2, -th - 10], [-tw / 2, 10], [14, -th / 2], [-tw - 14, -th / 2], [-tw / 2, -th - 30], [-tw / 2, 30], [24, -th - 24], [-tw - 24, -th - 24], [24, 24], [-tw - 24, 24]]) {
        const [x, y] = fit(p[0] + dx, p[1] + dy), o = over(x, y);
        if (!best || o < best.o) best = { x, y, o };
        if (!o) break;
      }
      // どの向きでも名札に重なるとき（ほかの建物を開いて、名札が多いとき）は字を出さず、光る印だけにする
      if (best.o > 0) tg.hidden = true;
      else tg.style.transform = `translate(${Math.round(best.x)}px, ${Math.round(best.y)}px)`;
    } else if (S.hereTag) S.hereTag.hidden = true;
  }

  window.Campus3D = {
    open, close, refresh,
    // 確認用（tests/ だけが使う）
    _state: () => (S ? { yaw: S.yaw, s: S.s, fit: S.fit, opened: S.opened, prog: { ...S.prog }, moving: !!(S.anim || S.vel || (S.drag && S.drag.moved)), perf: { n: S.perf.n, avg: S.perf.n ? S.perf.sum / S.perf.n : 0 }, W: S.W, H: S.H } : null),
    _perfReset: () => { if (S) S.perf = { n: 0, sum: 0 }; },
    _open: (id) => { if (S) openBld(id); },
    _screen: (id) => { if (!S) return null; const b = S.geo.blds.find((q) => q.id === id); const p = proj(b.x + b.w / 2, b.h * 0.5 + lift(id), b.z + b.d / 2); return { x: p[0], y: p[1] }; },
  };
})();
