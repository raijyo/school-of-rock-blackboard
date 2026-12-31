// 世界の棟と日本の棟の行き来（指示書 069 の3回目・100）。廊下から隣の棟の廊下へ行くときだけ出す移動の場面。
// 1. 自分が棟の出口へ走り、扉が開いて渡り廊下へ出る → 2. 敷地の中の渡り廊下を、柱のあいだに校庭の見える中で走る
// → 3. 隣の棟の入り口が近づき、名前の札が大きく出て、中へ入る。2.5〜4秒。読み込みが長引いたら、着くまで道を走り続ける。
// 初めての行き来は最後まで見せる。2回目からは押すと飛ばせる。動きを減らす設定では、名前の札だけを1秒ほど。
// app.js が廊下を開いたあとで読み込む（黒板だけのときは読まない）
(() => {
  const SEEN = "travel.seen";
  const T1 = 0.8, T2 = 2.4, TOTAL = 3.2; // 出口まで / 道 / 着く
  const seenCount = () => { try { return +localStorage.getItem(SEEN) || 0; } catch (_) { return 0; } };
  const reduce = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  let run = null, count = 0, last = null;

  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }

  // to: "jp" | "world"。go(): 着く先へ移る（hash を変える）。ready(): 着く先の廊下が出たか
  function start({ to, go, ready, sky }) {
    if (run) return false; // 続けて押しても、1つだけ
    count++;
    const first = seenCount() === 0, still = reduce();
    const event = !still && (count % 5 === 0 || Math.random() < 0.2) ? ["cat", "player", "notes"][Math.floor(Math.random() * 3)] : null;
    const root = el("div", "travel");
    root.id = "travel";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-modal", "true");
    root.setAttribute("aria-label", to === "jp" ? "日本の棟へ移動中" : "世界の棟へ移動中");
    const cv = el("canvas", "travel-cv");
    cv.setAttribute("aria-hidden", "true");
    const sign = el("div", "travel-sign", to === "jp" ? "日本の棟" : "世界の棟");
    sign.hidden = true;
    const skip = el("div", "travel-skip", "押すと飛ばす");
    skip.hidden = first || still;
    root.append(cv, sign, skip);
    document.body.append(root);
    const startHash = location.hash;
    run = { to, root, cv, sign, t0: performance.now(), first, still, event, ready, sky: sky || {}, phase: "exit", skipped: false, arrivedAt: 0, startHash, target: null, done: false };
    root.dataset.phase = still ? "sign" : "exit";
    root.dataset.event = event || "";
    root.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); if (!run || run.first || run.still) return; run.skipped = true; });
    root.addEventListener("keydown", (e) => { if ((e.key === "Escape" || e.key === "Enter" || e.key === " ") && run && !run.first) { e.preventDefault(); run.skipped = true; } });
    root.tabIndex = -1;
    root.focus({ preventScroll: true });
    go();
    run.target = location.hash;
    // 途中で端末の「戻る」を押したら、止めて元の廊下のまま
    run.onHash = () => { if (run && location.hash !== run.target) end(true); };
    window.addEventListener("hashchange", run.onHash);
    if (still) { sign.hidden = false; sign.classList.add("big"); }
    requestAnimationFrame(frame);
    return true;
  }

  function end(aborted) {
    if (!run) return;
    const r = run;
    run = null;
    window.removeEventListener("hashchange", r.onHash);
    if (!aborted) { try { localStorage.setItem(SEEN, String(seenCount() + 1)); } catch (_) { /* よい */ } }
    r.root.classList.add("out");
    setTimeout(() => r.root.remove(), 240);
    if (!aborted && window.School && window.School._walkTo && window.School._debug && !(window.School._mapCross && window.School._mapCross())) {
      // 着いた先の廊下で、自分が歩き出す
      const d = window.School._debug();
      if (d && d.me) { window.School._walkTo(d.me.x + (r.to === "jp" ? 40 : -40)); last = { x: d.me.x, to: r.to }; }
    }
  }

  function frame(now) {
    if (!run) return;
    const r = run, t = (now - r.t0) / 1000;
    const ok = !!(r.ready && r.ready());
    if (r.still) {
      // 名前の札だけを1秒ほど（着く先が出るまで待つ）
      if (t > 1 && ok) { end(false); return; }
      requestAnimationFrame(frame);
      return;
    }
    let ph = t < T1 ? "exit" : t < T2 ? "road" : "arrive";
    // 読み込みが長引いたら、着くまで道を走り続ける
    if (ph === "arrive" && !ok && !r.arrivedAt) ph = "road";
    if (ph === "arrive" && !r.arrivedAt) r.arrivedAt = t;
    if (r.skipped && ok) { end(false); return; }
    if (r.phase !== ph) { r.phase = ph; r.root.dataset.phase = ph; }
    const ta = r.arrivedAt ? t - r.arrivedAt : 0;
    if (ph === "arrive" && ta >= TOTAL - T2) { end(false); return; }
    draw(r, t, ph, ta);
    requestAnimationFrame(frame);
  }

  // ---- 絵（ドット絵ふう。画面の高さで大きさを決める）
  function draw(r, t, ph, ta) {
    const cv = r.cv, W = window.innerWidth, H = window.innerHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const g = cv.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.imageSmoothingEnabled = false;
    const P = Math.max(3, Math.round(H / 120)); // 1ドットの大きさ（CSS px）
    const R = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.ceil(w), Math.ceil(h)); };
    const jp = r.to === "jp", dir = jp ? 1 : -1; // 日本へは右へ、世界へは左へ走る
    const sky = r.sky.bands || ["#5aa9e6", "#73bbec", "#8fd0f0", "#bfe6f8"];
    const ground = H * 0.72;
    sky.forEach((c, k) => R(0, (k * ground) / 4, W, ground / 4 + 1, c));
    // 道のりの進み（0→1）。景色が流れる量
    const roadT = ph === "exit" ? 0 : ph === "road" ? t - T1 : (r.arrivedAt - T1) + ta;
    const scroll = roadT * W * 0.55;
    const fromJp = !jp, month = r.sky.month || 1, night = r.sky.part === "night";
    // 敷地の中の渡り廊下（指示書 100）: 柱と屋根のあいだから、校庭と木が見える。床は渡り廊下の板
    const roofY = H * 0.16;
    // 遠くの校庭（ゆっくり流れる）: 芝・白線・木
    R(0, ground - P * 16, W, P * 16, night ? "#1e3424" : month >= 3 && month <= 10 ? "#6aa25a" : "#8a9a6a");
    for (let x = -P * 40; x < W + P * 40; x += P * 40) { const wx = x - ((scroll * 0.25 * dir) % (P * 40)); R(wx, ground - P * 9, P * 30, P, night ? "#6a7a6a" : "#f4f1e6"); }
    const leaf = month >= 3 && month <= 5 ? "#f4b6c8" : month >= 9 && month <= 11 ? "#d8602a" : night ? "#1e2a24" : "#4f8a4a";
    for (let x = -P * 30; x < W + P * 30; x += P * 26) {
      const wx = x - ((scroll * 0.35 * dir) % (P * 26));
      R(wx + P * 3, ground - P * 20, P * 2, P * 6, "#4a3a2a"); R(wx, ground - P * 28, P * 8, P * 9, leaf); R(wx + P * 2, ground - P * 31, P * 4, P * 3, leaf);
    }
    // 屋根の裏と梁、床、手すり
    R(0, 0, W, roofY, night ? "#2a2a30" : "#5a5a62"); R(0, roofY - P * 2, W, P * 2, "#3a3a42");
    for (let x = -P * 20; x < W + P * 20; x += P * 17) R(x - ((scroll * dir) % (P * 17)), roofY - P * 5, P * 2, P * 3, "#44444c");
    R(0, ground, W, H - ground, "#8a7a62"); R(0, ground, W, P * 2, "#a8987a");
    for (let x = -P * 20; x < W + P * 20; x += P * 12) R(x - ((scroll * dir) % (P * 12)), ground + P * 2, P, H - ground, "#76684e");
    R(0, ground - P * 7, W, P, "#c8c0a8"); R(0, ground - P * 4, W, P, "#b0a890");
    // 柱（手前、速く流れる）
    for (let k = -2; k < 9; k++) {
      const x = k * P * 34 - ((scroll * dir) % (P * 34));
      R(x, roofY, P * 3, ground - roofY, "#d8d2c0"); R(x + P * 3, roofY, P, ground - roofY, "#a8a290");
    }
    // 校舎（出口と、着く先の玄関）
    const runner = { x: W / 2, y: ground };
    const BW = P * 60;
    if (ph === "exit" || (ph === "road" && scroll < W)) {
      // 出てきた校舎（扉が開き、自分が出て走り出す。道に出ると後ろへ流れていく）
      const p = ph === "exit" ? Math.min(1, t / T1) : 1;
      const door = W / 2 - dir * P * 16 - (ph === "road" ? dir * scroll : 0);
      building(R, g, P, door - BW / 2, ground, fromJp, p, true, night);
      if (ph === "exit") runner.x = door + dir * p * P * 16;
    } else if (ph === "arrive") {
      const p = Math.min(1, ta / (TOTAL - T2));
      const door = W / 2 + dir * P * 14 + dir * W * 0.6 * (1 - p);
      building(R, g, P, door - BW / 2, ground, jp, p, false, night);
      r.sign.hidden = false;
      r.sign.classList.toggle("big", p > 0.15);
      runner.x = W / 2 + dir * p * P * 16;
      if (p > 0.85) runner.hide = true;
    }
    // 小さなできごと（5回に1回ほど）
    if (r.event && ph === "road") {
      const e = r.event, q = (t - T1) / (T2 - T1);
      if (e === "cat") { const cx = W / 2 - dir * P * 14 + Math.sin(t * 9) * P; R(cx, ground - P * 4, P * 6, P * 3, "#2a2a2a"); R(cx + dir * P * 5, ground - P * 6, P * 3, P * 3, "#2a2a2a"); R(cx - dir * P * 2, ground - P * 6, P, P * 3, "#2a2a2a"); }
      if (e === "player") { const px = W * (dir > 0 ? 1 - q : q); person(g, P, px, ground, -dir, t, { hair: "#c98a3a" }); }
      if (e === "notes") for (let k = 0; k < 6; k++) { const nx = (W * (k + 0.5)) / 6, ny = ((t * 120 + k * 70) % ground); R(nx, ny, P * 2, P * 2, "#2b2219"); R(nx + P * 2, ny - P * 4, P / 2 + 1, P * 5, "#2b2219"); }
    }
    if (night) { g.fillStyle = "rgba(12,16,40,.35)"; g.fillRect(0, 0, W, H); }
    if (!runner.hide) person(g, P, runner.x, runner.y + P * 2, dir, t); // 夜でも自分は暗くしない
  }

  // 走る人は、廊下の自分と同じ絵（School.drawMe）
  function person(g, P, x, y, dir, t, o = {}) {
    if (window.School && window.School.drawMe) window.School.drawMe(g, x, y, P * 0.36, { dir: dir > 0 ? "right" : "left", frame: Math.floor(t * 10), ...o });
  }

  // 校舎の正面: 日本の学校は瓦屋根と木の色、世界の学校はれんが。open は扉の開き方（0→1）
  function building(R, g, P, x, y, jp, open, exit, night) {
    const w = P * 60, h = P * 40;
    R(x, y - h, w, h, jp ? "#e8e0c8" : "#a0522d");
    if (!jp) for (let b = 0; b < 10; b++) for (let c = 0; c < 12; c++) R(x + c * P * 5 + (b % 2) * P * 2, y - h + b * P * 4, P * 4, P, "#8a4422");
    if (jp) { R(x - P * 4, y - h - P * 6, w + P * 8, P * 6, "#3a3a44"); for (let k = 0; k < 16; k++) R(x - P * 4 + k * P * 4, y - h - P * 6, P, P * 6, "#5a5a66"); }
    else R(x - P * 2, y - h - P * 3, w + P * 4, P * 3, "#6a3018");
    for (let k = 0; k < 4; k++) { R(x + P * 4 + k * P * 14, y - h + P * 8, P * 8, P * 8, night ? "#ffd978" : "#bfe6f8"); R(x + P * 8 + k * P * 14, y - h + P * 8, P, P * 8, "#f4f1e6"); }
    const dx = x + w / 2 - P * 7, dw = P * 14, dh = P * 16;
    R(dx - P, y - dh - P, dw + P * 2, dh + P, "#3a2716");
    R(dx, y - dh, dw, dh, "#1d1712");
    const o = Math.max(0, Math.min(1, exit ? open * 1.6 : 1 - Math.abs(open - 0.5) * 0.2));
    R(dx, y - dh, (dw / 2) * (1 - o), dh, jp ? "#9a6a3e" : "#5a3a20"); R(dx + dw - (dw / 2) * (1 - o), y - dh, (dw / 2) * (1 - o), dh, jp ? "#9a6a3e" : "#5a3a20");
  }

  window.Travel = { start, running: () => !!run, _state: () => (run ? { phase: run.phase, first: run.first, still: run.still, event: run.event, t: (performance.now() - run.t0) / 1000 } : null), _seen: seenCount, _last: () => last };
})();
