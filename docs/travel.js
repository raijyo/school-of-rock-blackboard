// 世界の学校と日本の学校の行き来（指示書 069 の3回目）。廊下から別の学校の廊下へ行くときだけ出す移動の場面。
// 1. 自分が校舎の出口へ走り、扉が開いて外へ出る → 2. 2つの校舎のあいだの道を、横に流れる景色の中で走る
// → 3. 向こうの校舎が近づき、名前の札が大きく出て、玄関に入る。2.5〜4秒。読み込みが長引いたら、着くまで道を走り続ける。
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
    root.setAttribute("aria-label", to === "jp" ? "日本の学校へ移動中" : "世界の学校へ移動中");
    const cv = el("canvas", "travel-cv");
    cv.setAttribute("aria-hidden", "true");
    const sign = el("div", "travel-sign", to === "jp" ? "日本の学校" : "世界の学校");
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
    if (!aborted && window.School && window.School._walkTo && window.School._debug) {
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
    // 遠くの山（ゆっくり）
    R(0, ground - P * 14, W, P * 14, r.sky.far || "#9bb8c8");
    for (let x = -P * 20; x < W + P * 20; x += P * 2) { const wx = x + ((scroll * 0.2 * dir) % (P * 40)); const hh = P * (6 + Math.round(5 * Math.abs(Math.sin(x / (P * 9))))); R(wx, ground - hh, P * 2, hh, r.sky.hill || "#6f9a6a"); }
    // 道と歩道
    R(0, ground, W, H - ground, "#6a6a6a"); R(0, ground, W, P * 2, "#9a9a8a");
    for (let x = -P * 30; x < W + P * 30; x += P * 16) R(x - ((scroll * dir) % (P * 16)), ground + P * 9, P * 7, P, "#e8e4d0");
    // 道ぞいの物（手前、速く）: 日本の側は提灯・桜や紅葉・瓦屋根、世界の側はれんが・街灯・旗
    const leaf = month >= 3 && month <= 5 ? "#f4b6c8" : month >= 9 && month <= 11 ? "#d8602a" : "#4f8a4a";
    for (let k = -2; k < 9; k++) {
      const base = k * P * 34 - ((scroll * dir) % (P * 34)) * 1;
      const x = dir > 0 ? base : W - base;
      const side = (k + Math.floor(scroll / (P * 34))) % 2 === 0;
      // 出たばかりは出てきた学校の側の景色、道の半ばから着く先の景色
      const useJp = ph === "exit" ? fromJp : ph === "arrive" ? jp : roadT > (T2 - T1) / 2 ? jp : fromJp;
      if (side) { // 木
        R(x, ground - P * 14, P * 2, P * 14, "#4a3a2a");
        R(x - P * 5, ground - P * 22, P * 12, P * 9, useJp ? leaf : night ? "#1e2a24" : "#4f8a4a");
        R(x - P * 3, ground - P * 25, P * 8, P * 4, useJp ? leaf : night ? "#243228" : "#62a05a");
      } else if (useJp) { // 提灯の柱と瓦屋根の小さな門
        R(x, ground - P * 20, P, P * 20, "#3a2a1a");
        R(x - P * 3, ground - P * 19, P * 7, P * 5, "#d8402e"); R(x - P * 2, ground - P * 18, P * 5, P * 3, night ? "#ffb08a" : "#e8543e");
        R(x - P * 8, ground - P * 26, P * 17, P * 2, "#3a3a44"); R(x - P * 9, ground - P * 25, P * 19, P, "#5a5a66");
      } else { // 街灯と旗、れんがの塀
        R(x, ground - P * 24, P, P * 24, "#2a2a30"); R(x - P * 2, ground - P * 26, P * 5, P * 3, night ? "#fff2a0" : "#d8d2b0");
        R(x + P, ground - P * 22, P * 6, P * 4, ["#c0392b", "#2e86c1", "#27ae60"][Math.abs(k) % 3]);
        for (let b = 0; b < 3; b++) for (let c2 = 0; c2 < 4; c2++) R(x - P * 10 + c2 * P * 5 + (b % 2) * P * 2, ground - P * 3 * (b + 1), P * 4, P * 2, "#a0522d");
      }
    }
    // 校舎（出口と、着く先の玄関）
    const runner = { x: W / 2, y: ground };
    const BW = P * 60;
    if (ph === "exit" || (ph === "road" && scroll < W)) {
      // 出てきた校舎（扉が開き、自分が出て走り出す。道に出ると後ろへ流れていく）
      const p = ph === "exit" ? Math.min(1, t / T1) : 1;
      const door = W / 2 - dir * P * 16 - (ph === "road" ? dir * scroll : 0);
      building(R, g, P, door - BW / 2, ground, fromJp, p, true);
      if (ph === "exit") runner.x = door + dir * p * P * 16;
    } else if (ph === "arrive") {
      const p = Math.min(1, ta / (TOTAL - T2));
      const door = W / 2 + dir * P * 14 + dir * W * 0.6 * (1 - p);
      building(R, g, P, door - BW / 2, ground, jp, p, false);
      r.sign.hidden = false;
      r.sign.classList.toggle("big", p > 0.15);
      runner.x = W / 2 + dir * p * P * 16;
      if (p > 0.85) runner.hide = true;
    }
    // 小さなできごと（5回に1回ほど）
    if (r.event && ph === "road") {
      const e = r.event, q = (t - T1) / (T2 - T1);
      if (e === "cat") { const cx = W / 2 - dir * P * 14 + Math.sin(t * 9) * P; R(cx, ground - P * 4, P * 6, P * 3, "#2a2a2a"); R(cx + dir * P * 5, ground - P * 6, P * 3, P * 3, "#2a2a2a"); R(cx - dir * P * 2, ground - P * 6, P, P * 3, "#2a2a2a"); }
      if (e === "player") { const px = W * (dir > 0 ? 1 - q : q); person(R, P, px, ground, "#3a7ad8", -dir, t, true); }
      if (e === "notes") for (let k = 0; k < 6; k++) { const nx = (W * (k + 0.5)) / 6, ny = ((t * 120 + k * 70) % ground); R(nx, ny, P * 2, P * 2, "#2b2219"); R(nx + P * 2, ny - P * 4, P / 2 + 1, P * 5, "#2b2219"); }
    }
    if (!runner.hide) person(R, P, runner.x, runner.y, "#c0392b", dir, t, false);
    if (night) { g.fillStyle = "rgba(12,16,40,.35)"; g.fillRect(0, 0, W, H); }
  }

  function person(R, P, x, y, coat, dir, t, guitar) {
    const step = Math.floor(t * 10) % 2;
    R(x - P * 2, y - P * 14, P * 4, P * 4, "#f2c9a0"); // 頭
    R(x - P * 2, y - P * 15, P * 4, P * 2, "#2a1d14");
    R(x - P * 3, y - P * 10, P * 6, P * 6, coat);
    R(x - P * 2 + (step ? P : -P), y - P * 4, P * 2, P * 4, "#2b2b3a"); R(x + (step ? -P : P), y - P * 4, P * 2, P * 4, "#2b2b3a");
    R(x + dir * P * 3, y - P * 9 + (step ? P : 0), P * 2, P * 3, "#f2c9a0");
    if (guitar) { R(x - dir * P * 5, y - P * 12, P * 2, P * 8, "#7a4a22"); R(x - dir * P * 6, y - P * 6, P * 4, P * 4, "#a8743e"); }
  }

  // 校舎の正面: 日本の学校は瓦屋根と木の色、世界の学校はれんが。open は扉の開き方（0→1）
  function building(R, g, P, x, y, jp, open, exit) {
    const w = P * 60, h = P * 40;
    R(x, y - h, w, h, jp ? "#e8e0c8" : "#a0522d");
    if (!jp) for (let b = 0; b < 10; b++) for (let c = 0; c < 12; c++) R(x + c * P * 5 + (b % 2) * P * 2, y - h + b * P * 4, P * 4, P, "#8a4422");
    if (jp) { R(x - P * 4, y - h - P * 6, w + P * 8, P * 6, "#3a3a44"); for (let k = 0; k < 16; k++) R(x - P * 4 + k * P * 4, y - h - P * 6, P, P * 6, "#5a5a66"); }
    else R(x - P * 2, y - h - P * 3, w + P * 4, P * 3, "#6a3018");
    for (let k = 0; k < 4; k++) { R(x + P * 4 + k * P * 14, y - h + P * 8, P * 8, P * 8, "#bfe6f8"); R(x + P * 8 + k * P * 14, y - h + P * 8, P, P * 8, "#f4f1e6"); }
    const dx = x + w / 2 - P * 7, dw = P * 14, dh = P * 16;
    R(dx - P, y - dh - P, dw + P * 2, dh + P, "#3a2716");
    R(dx, y - dh, dw, dh, "#1d1712");
    const o = Math.max(0, Math.min(1, exit ? open * 1.6 : 1 - Math.abs(open - 0.5) * 0.2));
    R(dx, y - dh, (dw / 2) * (1 - o), dh, jp ? "#9a6a3e" : "#5a3a20"); R(dx + dw - (dw / 2) * (1 - o), y - dh, (dw / 2) * (1 - o), dh, jp ? "#9a6a3e" : "#5a3a20");
  }

  window.Travel = { start, running: () => !!run, _state: () => (run ? { phase: run.phase, first: run.first, still: run.still, event: run.event, t: (performance.now() - run.t0) / 1000 } : null), _seen: seenCount, _last: () => last };
})();
