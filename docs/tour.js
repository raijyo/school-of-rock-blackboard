/* 初めての人のツアーと、黒板の最初の案内（指示書 068）。
 *
 * - ツアー: 廊下 → 教室 → 黒板（年表）を、本人の手で1回たどってもらう。押してほしい所だけを明るく残し、ほかを少し暗くする
 *   （暗い所も押せる。操作はふさがない）。違う所を押しても止めず、いまの画面に合う回から続ける。はぐれたら「続きへ戻る」
 * - 黒板の最初の案内: 黒板を初めて開いたとき、4つの案内を1つずつ。ツアーの途中なら、これがツアーの黒板の部分になる
 * - 記録は端末の中だけ（tour.v1 = { intro, done, board }）。自動で出すのは1回だけ
 * app.js が、自動で出すときと「ツアーを見る」「？」を押したときにだけ読み込む（廊下を開く速さを落とさない）
 */
(() => {
  "use strict";
  const doc = document;
  const KEY = "tour.v1";
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (_) { return {}; } };
  const save = (o) => { try { localStorage.setItem(KEY, JSON.stringify({ ...load(), ...o })); } catch (_) { /* 残せなくても動く */ } };
  const A = () => window.__tourApp;
  const T = () => window.Touch;
  const reduced = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const el = (tag, cls, text) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // ---------------------------------------------------------------- 画面の部品
  let box = null, hole = null, timer = null, run = null;
  function ensure() {
    if (!hole) { hole = el("div", "tour-hole"); hole.setAttribute("aria-hidden", "true"); hole.hidden = true; doc.body.append(hole); }
    if (!box) {
      box = el("div", "tour-box");
      box.setAttribute("role", "dialog");
      box.setAttribute("aria-live", "polite");
      box.tabIndex = -1;
      // 箱の中を押しても、下の廊下や黒板は動かさない
      for (const ev of ["pointerdown", "pointerup", "mousedown", "touchstart", "click"]) box.addEventListener(ev, (e) => e.stopPropagation());
      box.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); stop("x"); } });
      doc.body.append(box);
      // 絵が読み込まれて箱の高さが変わったら、置き直す（画面の外へはみ出さない）
      if (window.ResizeObserver) {
        let lastH = 0, raf = 0;
        new ResizeObserver(() => {
          const h = box ? box.offsetHeight : 0;
          if (!box || Math.abs(h - lastH) < 2) return;
          lastH = h;
          cancelAnimationFrame(raf);
          raf = requestAnimationFrame(() => { if (box) { place(lastR); lastH = box.offsetHeight; } });
        }).observe(box);
      }
    }
  }
  function clear() {
    if (box) { box.remove(); box = null; }
    if (hole) { hole.remove(); hole = null; }
    clearInterval(timer);
    timer = null;
  }
  // 言葉の箱。text は2文まで。buttons: [{ label, act, main }]
  function show({ text, count, buttons = [], art = false, focus = false }) {
    ensure();
    box.replaceChildren();
    if (T() && T().closeX) T().closeX(box, () => stop("x"));
    const body = el("div", "tour-body");
    if (art) {
      const src = window.School && window.School.guideArt ? window.School.guideArt(3) : "";
      if (src) { const im = el("img", "tour-art"); im.alt = ""; im.addEventListener("load", () => place(lastR)); im.src = src; body.append(im); }
    }
    body.append(el("p", "tour-text", text));
    box.append(body);
    const row = el("div", "tour-row");
    if (count) row.append(el("span", "tour-count", count));
    const bs = el("div", "tour-btns");
    for (const b of buttons) {
      const x = el("button", `tour-btn${b.main ? " main" : ""}`, b.label);
      x.type = "button";
      if (b.cls) x.classList.add(b.cls);
      x.addEventListener("click", (e) => { e.stopPropagation(); b.act(); });
      bs.append(x);
    }
    row.append(bs);
    box.append(row);
    box.dataset.text = text;
    if (focus) { const m = box.querySelector(".tour-btn.main") || box.querySelector(".tour-btn"); (m || box).focus({ preventScroll: true }); }
  }
  // 押してほしい所を明るく残す（r: 画面の上の四角。null なら全体を少し暗くするだけ）。箱は、その所と右上のボタンにかからない所へ
  function spot(r) {
    ensure();
    const W = innerWidth, H = innerHeight;
    if (r && r.width > 0 && r.height > 0) {
      const pad = 6;
      const x = Math.max(2, r.left - pad), y = Math.max(2, r.top - pad);
      const w = Math.min(W - 4, r.right + pad) - x, h = Math.min(H - 4, r.bottom + pad) - y;
      hole.hidden = false;
      hole.classList.toggle("still", reduced());
      Object.assign(hole.style, { left: `${Math.round(x)}px`, top: `${Math.round(y)}px`, width: `${Math.round(Math.max(24, w))}px`, height: `${Math.round(Math.max(24, h))}px` });
    } else hole.hidden = true;
    place(r);
  }
  let lastR = null;
  function place(r) {
    lastR = r || null;
    if (!box) return;
    const W = innerWidth, H = innerHeight;
    const full = Math.min(360, W - 16);
    // 上のボタン（探す・メニュー・廊下へ戻るなど）の下から、下の端まで。廊下の案内図（ボタンの列）にも重ねない
    const top0 = 64, bot0 = H - 10;
    const rectIf = (q) => { const e = doc.querySelector(q); if (!e || e.hidden) return null; const x = e.getBoundingClientRect(); return x.width && x.height ? x : null; };
    const walls = [rectIf("#mini-map"), rectIf("#items-open"), rectIf(".mys-note-open"), rectIf("#school-overlay .tap-banner")].filter(Boolean);
    const hits = (c, bw, bh, o) => o && c.x < o.right + 4 && c.x + bw > o.left - 4 && c.y < o.bottom + 4 && c.y + bh > o.top - 4;
    const area = (c, bw, bh, o) => (o ? Math.max(0, Math.min(c.x + bw, o.right) - Math.max(c.x, o.left)) * Math.max(0, Math.min(c.y + bh, o.bottom) - Math.max(c.y, o.top)) : 0);
    // 幅の候補: いつもの幅、押す所の右・左に入る幅（細い目盛りの横など）
    const widths = [{ w: full, x: Math.round((W - full) / 2) }];
    if (r) {
      const rw = Math.min(full, W - r.right - 20), lw = Math.min(full, r.left - 20);
      if (rw >= 220) widths.push({ w: rw, x: Math.round(r.right + 12) });
      if (lw >= 220) widths.push({ w: lw, x: Math.round(r.left - 12 - lw) });
    }
    let best = null;
    for (const { w, x } of widths) {
      box.style.width = `${w}px`;
      const bh = box.offsetHeight || 120;
      const ys = [bot0 - bh, top0];
      if (r) ys.push(r.bottom + 12, r.top - bh - 12, Math.max(top0, Math.min(bot0 - bh, r.top)));
      for (const o of walls) ys.push(o.top - bh - 8, o.bottom + 8);
      for (const y of ys) {
        const c = { x, y, w };
        if (c.x < 8 || c.x + w > W - 8 || c.y < top0 || c.y + bh > bot0) continue;
        // 押す所に重ならないことが一番。次に案内図などに重ならないこと
        const cost = (hits(c, w, bh, r) ? 1e6 + area(c, w, bh, r) : 0) + walls.reduce((t, o) => t + (hits(c, w, bh, o) ? 1e3 + area(c, w, bh, o) / 100 : 0), 0);
        if (!best || cost < best.cost) best = { ...c, cost };
        if (!cost) break;
      }
      if (best && !best.cost) break;
    }
    if (!best) { box.style.width = `${full}px`; best = { x: Math.round((W - full) / 2), y: bot0 - (box.offsetHeight || 120), w: full }; }
    box.style.width = `${best.w}px`;
    box.style.left = `${Math.round(best.x)}px`;
    box.style.top = `${Math.round(Math.max(8, best.y))}px`;
  }

  // ---------------------------------------------------------------- どこを明るくするか
  const rectOf = (q) => { const e = typeof q === "string" ? doc.querySelector(q) : q; if (!e || e.hidden) return null; const r = e.getBoundingClientRect(); return r.width ? r : null; };
  const schoolScene = () => (window.School && window.School._debug ? (window.School._debug() || {}).scene : null);
  function touchRect(id) {
    const S = window.School;
    if (!S || !S._touchables) return null;
    const t = S._touchables().find((q) => q.id === id);
    if (!t || t.x == null || !t.w) return null;
    return { left: t.x - t.w / 2, top: t.y - t.h / 2, right: t.x + t.w / 2, bottom: t.y + t.h / 2, width: t.w, height: t.h, world: t.world };
  }
  const inView = (r) => r && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight;

  // ---------------------------------------------------------------- 黒板の4つの案内（ツアーの途中なら、ツアーの3〜6回目）
  const BOARD = [
    { key: "ruler", text: (a) => `丸い写真が、1組のアーティスト。${a.vertical() ? "上ほど古く、下ほど新しい" : "左ほど古く、右ほど新しい"}よ`, next: true },
    { key: "person", text: (a, g) => `${g.name}を押してみて。白い線は影響を与えたしるしで、押すとその人の線が光るよ` },
    { key: "linked", text: () => "線の先の人を押すと、その人へ進める。こうやって時代をさかのぼれるよ" },
    { key: "menu", text: (a) => `${a.touch() ? "長押し" : "右クリック"}で、解説・聴く・ハート。${a.touch() ? "2本の指" : "ホイール"}で大きくできるよ`, next: true },
  ];
  function boardTarget(g) {
    const a = A();
    if (!g.target || !a.exists(g.target)) g.target = a.center();
    g.name = a.name(g.target);
  }
  // 黒板のどの回か（本人が先に進めたら、それに合わせる）
  function boardStep(g) {
    const a = A();
    if (g.moved || (g.target && a.center() !== g.target)) { g.moved = true; return Math.max(g.b, 3); }
    if (a.selected() === g.target && g.b <= 2) return Math.max(g.b, 2);
    return g.b;
  }
  function boardRect(g, i) {
    const a = A();
    if (i === 0) return rectOf("#ruler");
    if (i === 1 || i === 3) return a.nodeBox(i === 1 ? g.target : a.center());
    // 線の先の人: 左右の列が出ていれば列を、なければ黒板の上の、つながっているいちばん近い人
    // 列は大きいので、さかのぼる側（影響を受けた）の上の3人だけを明るくする（箱を置く場所を残す）
    const vis = (sel) => [...doc.querySelectorAll(sel)].map((e) => e.getBoundingClientRect()).filter((q) => q.width && q.bottom > 0 && q.top < innerHeight).slice(0, 3);
    let chips = vis("#sides:not([hidden]) .side.in .side-chip");
    if (!chips.length) chips = vis("#sides:not([hidden]) .side.out .side-chip");
    if (chips.length) {
      const u = { left: Math.min(...chips.map((q) => q.left)), top: Math.min(...chips.map((q) => q.top)), right: Math.max(...chips.map((q) => q.right)), bottom: Math.max(...chips.map((q) => q.bottom)) };
      return { ...u, width: u.right - u.left, height: u.bottom - u.top };
    }
    const sides = rectOf("#sides .side.in") || rectOf("#sides");
    if (sides) return sides;
    for (const id of a.linked(g.target)) { const r = a.nodeBox(id); if (inView(r)) return r; }
    return null;
  }

  // ---------------------------------------------------------------- ツアー
  // mode: "tour"（廊下から）か "board"（黒板の案内だけ）
  function start(mode = "tour", { intro = false } = {}) {
    stop(null, true);
    run = { mode, step: mode === "tour" ? "corridor" : "board", g: { b: 0, target: null, moved: false }, lost: false, startedAt: Date.now() };
    if (T() && T().hold) T().hold(true); // ツアーの間は、自分から出る言葉（お祝い・豆知識・5秒の案内など）を待たせる
    save(mode === "tour" ? { intro: 1 } : { board: 1 });
    if (intro) { showIntro(); return; }
    go();
  }
  function go() {
    // ツアーを見た画面では、今の5秒の案内はもう出さない（黒板の案内だけのときは、黒板の一言だけ）
    if (T() && T().markTour) for (const k of run.mode === "tour" ? ["corridor", "classroom", "board"] : ["board"]) T().markTour(k);
    tick(true);
    timer = setInterval(() => tick(false), 250);
  }
  function showIntro() {
    show({
      text: "音楽の学校へようこそ。1分だけ案内しようか？", art: true, focus: true,
      buttons: [
        { label: "自分で歩く", act: () => stop("walk"), cls: "tour-walk" },
        { label: "案内してもらう", main: true, act: () => go(), cls: "tour-go" },
      ],
    });
    spot(null);
    if (box) box.classList.add("intro");
  }
  function stop(why, quiet) {
    if (!run && !box) return;
    const was = run;
    run = null;
    clear();
    if (was && was.mode === "tour") save({ done: 1 });
    if (T() && T().hold) T().hold(false);
    if (!quiet && was && window.__tourApp && window.__tourApp.onTourEnd) window.__tourApp.onTourEnd(why);
  }
  const N = () => (run && run.mode === "tour" ? 6 : 4);
  const countOf = (i) => `${i} / ${N()}`;
  let lastKey = "";
  function tick(first) {
    if (!run) return;
    const a = A();
    if (!a) return;
    const v = a.view(); // corridor / classroom / board / other
    let key, text, rect = null, buttons = [], i;
    if (run.mode === "board" && v !== "board") { stop("left"); return; } // 黒板の案内は、黒板を離れたら終わり
    if (run.mode === "tour" && run.step !== "end" && v === "corridor") {
      run.step = "corridor";
      i = 1;
      key = "corridor";
      text = "ドアの向こうは、ジャンルごとの教室。まずはロックのドアを押してみて";
      rect = touchRect("door-rock");
      // ロックのドアが画面の外なら、見える所まで寄せる（1回だけ）
      if ((!rect || !inView(rect)) && !run.looked && rect && rect.world != null && window.School._look) { run.looked = true; window.School._look(rect.world); rect = touchRect("door-rock"); }
      buttons = [{ label: "次へ", act: () => { run.skipDoor = true; a.enterRoom("rock"); } }];
    } else if (run.mode === "tour" && run.step !== "end" && v === "classroom") {
      run.step = "classroom";
      i = 2;
      key = "classroom";
      text = "黒板に、音楽の歴史がまるごと描いてあるよ。黒板を押してみて";
      rect = touchRect("board");
      buttons = [{ label: "次へ", act: () => a.toBoard() }];
    } else if (v === "board" && run.step !== "end") {
      if (run.step !== "board") { run.step = "board"; run.g = { b: 0, target: null, moved: false }; save({ board: 1 }); }
      // 解説や深い解説が開いている間は、閉じてから
      if (run.g.b === 0 && a.overlayOpen()) { spot(null); if (box) box.hidden = true; return; }
      if (box) box.hidden = false;
      boardTarget(run.g);
      const b = (run.g.b = boardStep(run.g));
      if (b === 3 && run.g.b3at == null) run.g.b3at = Date.now();
      // 最後の回: 解説やメニューが開いたら終わり
      if (b === 3 && a.overlayOpen() && Date.now() - run.g.b3at > 300) { finish(); return; }
      const S = BOARD[b];
      i = (run.mode === "tour" ? 3 : 1) + b;
      key = `board:${b}:${run.g.target}`;
      text = S.text(a, run.g);
      rect = boardRect(run.g, b);
      const nextB = () => { run.g.b = b + 1; if (b + 1 === 3) run.g.moved = true; if (run.g.b > 3) finish(); else tick(true); };
      buttons = [{ label: b === 3 ? "おしまい" : "次へ", main: !!S.next, act: nextB }];
    } else if (run.step === "end") {
      return;
    } else {
      // はぐれた: 続きへ戻る
      key = "lost";
      text = "案内の途中です。続きへ戻ろうか？";
      buttons = [{ label: "やめる", act: () => stop("quit") }, { label: "続きへ戻る", main: true, act: () => a.toCorridor() }];
    }
    if (key !== lastKey || first) {
      lastKey = key;
      show({ text, count: i ? countOf(i) : "", buttons, focus: first });
    }
    spot(rect);
  }
  function finish() {
    if (!run) return;
    if (run.mode !== "tour") { stop("done"); return; }
    run.step = "end";
    clearInterval(timer);
    timer = null;
    const a = A();
    const third = a.principalOpen() ? { label: "進路相談室へ行ってみる", act: () => { stop("career"); a.toCareer(); } } : { label: "開かずの校長室へ行ってみる", act: () => { stop("principal"); a.toPrincipal(); } };
    show({
      text: "案内はここまで。右下の地図で、どこへでも行けるよ", // 069: 地図を1回だけ光らせる（回の数は増やさない）
      count: `${N()} / ${N()}`, focus: true,
      buttons: [
        { label: "好きなアーティストを探す", act: () => { stop("search"); a.openSearch(); }, cls: "tour-end-search" },
        { label: "校内News を読む", act: () => { stop("news"); a.toNews(); }, cls: "tour-end-news" },
        { ...third, cls: "tour-end-third" },
      ],
    });
    if (box) box.classList.add("end");
    const mm = doc.getElementById("mini-map");
    spot(mm && !mm.hidden && mm.getClientRects().length ? mm.getBoundingClientRect() : null);
    lastKey = "end";
  }
  addEventListener("resize", () => { if (run) tick(false); });
  addEventListener("orientationchange", () => { if (run) setTimeout(() => tick(false), 300); });

  window.Tour = {
    // 自動で出すか（初めての人だけ。ツアーは廊下で、黒板の案内は黒板で）
    seen: () => load(),
    intro: () => start("tour", { intro: true }),
    start: () => start("tour"),
    board: () => start("board"),
    active: () => !!run,
    mode: () => (run ? run.mode : null),
    stop: () => stop("api"),
    _state: () => (run ? { mode: run.mode, step: run.step, b: run.g.b, target: run.g.target, text: box ? box.dataset.text : "" } : null),
  };
})();
