/* 押せるものの決まり（指示書 023）。サイト全体で同じ目印・札・反応を使う。
 *
 * - 目印: 押せるものの角に小さな丸。「→」はどこかへ移る・画面が開くもの（go）、「！」はその場で何か起きるもの（act）。
 *   近い順に3つまでを明るく弾ませ、残りは控えめにする。人の顔・名札・黒板の字・ボタンに重ねない（avoid の四角をよける）
 * - 札: 近いもの（PC はマウスを乗せたもの）に「名前: 押すと起きること」
 * - 反応: 押した瞬間に輪が広がる（press）。起きたことは短い言葉で出す（say）。歩いて向かうときは行き先に「向かっています」（going）
 * - 初めての人には1回だけ順に光らせて教え（tour）、「？」でもう一度、全部を3秒ほど光らせて名前を出す（help）
 * - 絵や短い言葉だけのボタンは、長押し（PC はマウスを乗せる）で説明を出す（data-tip）
 * - 上に重なって出るもの（3秒以上出る言葉・メニュー・窓）には、右上の同じ場所に同じ形の「×」を付ける（closeX。指示書 054）
 * 新しく押せるものを足すときは、ここの関数を使う（docs/duet/README.md の「押せるものの決まり」）
 */
(() => {
  "use strict";
  const doc = document;
  const div = (cls, text) => { const e = doc.createElement("div"); e.className = cls; if (text != null) e.textContent = text; return e; };
  const hit = (a, b) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  const store = {
    get(k) { try { return window.localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) { try { window.localStorage.setItem(k, v); } catch (_) { /* 保存できなくても動く */ } },
  };

  function layer(host) {
    let L = host.querySelector(":scope > .touch-layer");
    if (!L) { L = div("touch-layer"); L.setAttribute("aria-hidden", "true"); host.append(L); }
    return L;
  }

  // 目印・札・輪・行き先の言葉を、景色と同じだけ毎コマ動かす。
  // 置き場所の計算（sync）は重いので0.12秒ごと。そのあいだに景色だけが動くと、光が遅れてついてくるように見えるため
  // pan: 景色の左端の位置（画素）。place で置いたときの pan からの差だけ、margin-left でずらす
  // （translate は弾む動きが使っている）
  // range: 画面の端に寄せて置くもの（札・行き先の言葉）の { x: 寄せる前の left, lo, hi: left の端 }。動かすときも端で止める
  function place(L, e) { e._pan0 = L._pan || 0; e._range = null; e.style.marginLeft = ""; }
  function follow(host, pan) {
    const L = layer(host);
    if (L._pan === pan) return;
    L._pan = pan;
    for (const e of L.children) {
      if (e._pan0 == null) continue;
      let dx = e._pan0 - pan;
      const q = e._range;
      if (q) dx = Math.max(q.lo, Math.min(q.hi, q.x + dx)) - Math.max(q.lo, Math.min(q.hi, q.x));
      dx = dx.toFixed(1);
      e.style.marginLeft = e.classList.contains("tap-ripple") ? `calc(-28px + ${dx}px)` : `${dx}px`;
    }
  }

  // 目印を置ける場所を、角の順に試す（よける四角と、ほかの目印に重ならない所）
  const MARK = 16;
  // 目印どうしは GAP だけ離す（小さな物が並ぶ所で、どの目印がどの物のものか分かるように。指示書 018 の 023 の直し）
  const GAP = 6;
  const grow = (a, g) => ({ x: a.x - g, y: a.y - g, w: a.w + 2 * g, h: a.h + 2 * g });
  function placeMark(box, avoid, used, W, H, others = []) {
    const c = [
      [box.x + box.w - MARK / 2, box.y - MARK / 2], [box.x - MARK / 2, box.y - MARK / 2],
      [box.x + box.w + 2, box.y + box.h / 2 - MARK / 2], [box.x - MARK - 2, box.y + box.h / 2 - MARK / 2],
      [box.x + box.w - MARK / 2, box.y + box.h - MARK / 2], [box.x + box.w / 2 - MARK / 2, box.y - MARK - 2],
      [box.x + box.w / 2 - MARK / 2, box.y + box.h + 2], [box.x - MARK / 2, box.y + box.h - MARK / 2],
    ];
    // まずは、ほかの押せる物の上にもかからない所。なければ、かかってもよい所
    for (const strict of [true, false]) {
      for (const [x, y] of c) {
        const r = { x, y, w: MARK, h: MARK };
        if (x < 0 || y < 0 || x + MARK > W || y + MARK > H) continue;
        // 近くの目印は上へ 4px はずむ（tap-bob）ので、よける所との間はその分も見る（指示書 083）
        const up = { x, y: y - 4, w: MARK, h: MARK + 4 };
        if (avoid.some((a) => hit(up, a)) || used.some((a) => hit(r, grow(a, GAP)))) continue;
        if (strict && others.some((a) => hit(r, a))) continue;
        return r;
      }
    }
    return null;
  }
  // 札を置ける場所（目印の上、下、左右）
  function placeTag(box, w, h, avoid, W, H) {
    const c = [
      [box.x + box.w / 2 - w / 2, box.y - h - 6], [box.x + box.w / 2 - w / 2, box.y + box.h + 6],
      [box.x + box.w + 8, box.y + box.h / 2 - h / 2], [box.x - w - 8, box.y + box.h / 2 - h / 2],
      [box.x, box.y - h - 6], [box.x + box.w - w, box.y - h - 6], [box.x, box.y + box.h + 6], [box.x + box.w - w, box.y + box.h + 6],
      [box.x + box.w / 2 - w / 2, box.y - 2 * h - 10], [box.x + box.w / 2 - w / 2, box.y + box.h + h + 10],
    ];
    for (const [x0, y0] of c) {
      const x = Math.max(2, Math.min(W - w - 2, x0)), y = Math.max(2, Math.min(H - h - 2, y0));
      const r = { x, y, w, h, x0 };
      if (hit(r, box) || avoid.some((a) => hit(r, a))) continue;
      return r;
    }
    return null;
  }

  // 目印と札を、今の位置に合わせる。items: [{ id, kind: "go"|"act", name, verb, box: {x,y,w,h} }]（host の中の画素）
  // focus: 近さを測る点。avoid: 重ねてはいけない四角。tagIds: 札を出す人（近いもの・マウスを乗せたもの）
  // hot: 目立たせる目印（案内図のボタンで前まで来たドア。指示書 038）
  // ready: 合うアイテムを持っている使い先（少し目立たせる。指示書 041）
  const lastItems = new Map(); // 置き場所 → 押せる印を付けた物（確認用）
  function sync(host, items, { focus, avoid = [], tagIds = [], glow = false, seq = false, hot = [], ready = [], kb = null } = {}) {
    const L = layer(host);
    const W = host.clientWidth, H = host.clientHeight;
    // 初めの案内の文（tap-banner）の上には、目印も札も置かない（指示書 018 の 023 の直し）
    const hb = host.getBoundingClientRect();
    // 「？」のボタン（押せるものを光らせる）の上にも置かない（指示書 083）
    avoid = [...avoid, ...[...L.querySelectorAll(".tap-banner"), ...host.querySelectorAll(":scope > .tap-help")].map((b) => {
      const a = b.getBoundingClientRect();
      return { x: a.left - hb.left - 4, y: a.top - hb.top - 4, w: a.width + 8, h: a.height + 8 };
    })];
    const marks = new Map([...L.querySelectorAll(".tap-mark")].map((e) => [e.dataset.id, e]));
    const tags = new Map([...L.querySelectorAll(".tap-tag")].map((e) => [e.dataset.id, e]));
    const dist = (it) => (focus ? Math.hypot(it.box.x + it.box.w / 2 - focus.x, it.box.y + it.box.h / 2 - focus.y) : 0);
    const shown = items.filter((it) => it.box && it.box.x + it.box.w > 0 && it.box.x < W && it.box.y + it.box.h > 0 && it.box.y < H);
    lastItems.set(host, shown); // 確認用（指示書 095）: 押せる印を付けた物の一覧
    const near = new Set([...shown].sort((a, b) => dist(a) - dist(b)).slice(0, 3).map((it) => it.id));
    const used = [];
    const keep = new Set();
    let k = 0;
    for (const it of shown) {
      const r = placeMark(it.box, avoid, used, W, H, shown.filter((o) => o !== it && !o.person && o.id !== "board").map((o) => o.box));
      if (!r) continue;
      used.push(r);
      keep.add(it.id);
      let m = marks.get(it.id);
      if (!m) { m = div("tap-mark"); m.dataset.id = it.id; L.append(m); }
      const hotIt = hot.includes(it.id);
      m.className = `tap-mark ${it.kind}${near.has(it.id) || glow || hotIt ? " near" : " far"}${glow || hotIt ? " glow" : ""}${hotIt ? " hot" : ""}${ready.includes(it.id) ? " ready" : ""}`;
      m.textContent = it.kind === "go" ? "→" : "!";
      // 初めの案内では、順に光らせる
      m.style.animationDelay = glow && seq ? `${(k++ * 0.18).toFixed(2)}s` : "";
      // 置き場所は left・top で決める（transform で置くと、CSS の scale が置き場所ごと縮めてずれるため）
      place(L, m);
      m.style.left = `${Math.round(r.x)}px`;
      m.style.top = `${Math.round(r.y)}px`;
    }
    for (const [id, m] of marks) if (!keep.has(id)) m.remove();
    // キーボードで選んでいる物（指示書 109。PC でキーを使ったときだけ）: 物のまわりに枠を出し、札も出す
    let sel = L.querySelector(":scope > .tap-kbsel");
    const kbIt = kb ? shown.find((it) => it.id === kb) : null;
    if (kbIt) {
      if (!sel) { sel = div("tap-kbsel"); sel.setAttribute("aria-hidden", "true"); L.append(sel); }
      place(L, sel);
      const b = kbIt.box;
      sel.style.left = `${Math.round(b.x - 4)}px`;
      sel.style.top = `${Math.round(b.y - 4)}px`;
      sel.style.width = `${Math.round(b.w + 8)}px`;
      sel.style.height = `${Math.round(b.h + 8)}px`;
      sel.dataset.id = kbIt.id;
      if (!tagIds.includes(kbIt.id)) tagIds = [...tagIds, kbIt.id];
    } else if (sel) sel.remove();
    // 札
    const want = glow ? shown.map((it) => it.id) : tagIds;
    const tagKeep = new Set();
    const tagAvoid = [...avoid]; // 札は目印の上に重なってよい（札のほうが手前）
    for (const id of want) {
      const it = shown.find((x) => x.id === id);
      if (!it) continue;
      let t = tags.get(id);
      if (!t) { t = div(`tap-tag ${it.kind}`); t.dataset.id = id; L.append(t); }
      const text = glow ? it.name : `${it.name}: ${it.verb}`;
      if (t.textContent !== text) t.textContent = text;
      place(L, t);
      t.style.left = "-9999px";
      const r = placeTag(it.box, t.offsetWidth || 80, t.offsetHeight || 20, tagAvoid, W, H);
      if (!r) { t.remove(); continue; }
      tagAvoid.push(r);
      t.style.left = `${Math.round(r.x)}px`;
      t.style.top = `${Math.round(r.y)}px`;
      t._range = { x: r.x0, lo: 2, hi: W - r.w - 2 };
      tagKeep.add(id);
    }
    for (const [id, t] of tags) if (!tagKeep.has(id)) t.remove();
  }

  // 押した瞬間の反応: その場所に輪が広がる
  function press(host, x, y) {
    const L = layer(host);
    for (const o of L.querySelectorAll(".tap-ripple")) o.remove();
    const r = div("tap-ripple");
    r.dataset.t = String(performance.now());
    place(L, r);
    r.style.left = `${Math.round(x)}px`;
    r.style.top = `${Math.round(y)}px`;
    L.append(r);
    setTimeout(() => r.remove(), 900);
    return r;
  }
  // 物を押した瞬間に箱（ふきだしなど）を出すと、その指を離したときの「クリック」が、出たばかりの箱の
  // 「×」やボタンに当たり、すぐ消えたり別の画面へ移ったりする。箱の上で押しはじめたクリックだけを通す
  // （detail が 0 のクリックは、キーボードや読み上げから押したもの）
  let lastDown = null;
  window.addEventListener("pointerdown", (e) => { lastDown = e.target; }, { capture: true, passive: true });
  function ownClicksOnly(el) {
    if (el._own) return;
    el._own = true;
    el.addEventListener("click", (e) => {
      if (e.detail > 0 && lastDown && !el.contains(lastDown)) { e.stopPropagation(); e.preventDefault(); }
    }, true);
  }
  // 起きたことを短い言葉で（buttons: [{ label, act }]）。前の言葉は消す
  // img: 言葉の上に大きく出す絵（拾ったアイテム。指示書 041）
  // 右上の「×」（指示書 054）。上に重なって出るものに、同じ形・同じ場所で付ける。押せる範囲は 44×44px。
  // 押しても後ろの物や床が押されたことにならない（指・マウスの押し始めから離すまで、外へ伝えない）
  function closeX(el, onClose) {
    ownClicksOnly(el);
    let x = el.querySelector(":scope > .pop-x");
    if (!x) {
      x = doc.createElement("button");
      x.type = "button";
      x.className = "pop-x";
      x.setAttribute("aria-label", "閉じる");
      x.textContent = "×";
      const stop = (e) => e.stopPropagation();
      for (const ev of ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend"]) x.addEventListener(ev, stop, { passive: true });
      el.prepend(x);
    }
    x.onclick = (e) => { e.stopPropagation(); e.preventDefault(); onClose(); };
    el.classList.add("has-x");
    return x;
  }
  function say(host, x, y, text, { buttons = [], sec = 3.2, id = "", cls = "", img = "" } = {}) {
    const L = layer(host);
    for (const o of L.querySelectorAll(".tap-say")) o.remove();
    const b = div("tap-say");
    ownClicksOnly(b);
    if (cls) for (const c of cls.split(" ").filter(Boolean)) b.classList.add(c);
    b.dataset.id = id;
    b.setAttribute("role", "status");
    if (img) { const im = doc.createElement("img"); im.className = "tap-say-img"; im.alt = ""; im.src = img; b.append(im); }
    const p = div("tap-say-t", text);
    b.append(p);
    if (buttons.length) {
      const row = div("tap-say-b");
      for (const { label, act } of buttons) {
        const btn = doc.createElement("button");
        btn.type = "button";
        btn.textContent = label;
        btn.addEventListener("click", (e) => { e.stopPropagation(); b.remove(); act(); });
        btn.addEventListener("pointerdown", (e) => e.stopPropagation());
        row.append(btn);
      }
      b.append(row);
      b.classList.add("has-buttons");
      b.addEventListener("pointerdown", (e) => e.stopPropagation()); // 言葉の上を押しても、廊下を歩き出さない
    }
    if (sec >= 3 || buttons.length) closeX(b, () => b.remove()); // 3秒以上出る言葉には「×」（指示書 054）
    L.append(b);
    // 置ける範囲は、host の中で、しかも画面に見えている所（「×」が画面の外に出ないように。指示書 054）
    const hr = host.getBoundingClientRect();
    const x0 = Math.max(0, -hr.left), x1 = Math.min(host.clientWidth, innerWidth - hr.left);
    const y0 = Math.max(0, -hr.top), y1 = Math.min(host.clientHeight, innerHeight - hr.top);
    const w = b.offsetWidth, h = b.offsetHeight;
    const bx = Math.max(x0 + 4, Math.min(x1 - w - 4, x - w / 2));
    const by = Math.max(y0 + 4, y - h - 14 > y0 + 4 ? y - h - 14 : Math.min(y1 - h - 4, y + 18));
    b.style.left = `${Math.round(bx)}px`;
    b.style.top = `${Math.round(by)}px`;
    clearTimeout(b._t);
    const life = (buttons.length ? sec + 3 : sec) * 1000;
    // お祝い（指示書 049）が出ている間は、吹き出しを隠して待たせ、お祝いが終わってから出す（重なって読めないので。指示書 055）
    if (celQ || (celEl && celEl.isConnected) || (window.Find && window.Find.busy())) { b.classList.add("cel-wait"); celWait.push({ b, life }); return b; }
    b._t = setTimeout(() => b.remove(), life);
    // キーボードで調べたとき（指示書 109）: ボタンのある言葉は、最初のボタンを選ぶ。選んでいる間は消さない。Esc で閉じる
    if (buttons.length && kbMode) {
      const first = b.querySelector(".tap-say-b button");
      if (first) {
        first.focus({ preventScroll: true });
        b.addEventListener("focusin", () => clearTimeout(b._t));
        b.addEventListener("focusout", (e) => { if (!b.contains(e.relatedTarget)) { clearTimeout(b._t); b._t = setTimeout(() => b.remove(), 3000); } });
        b.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); b.remove(); } });
      }
    }
    return b;
  }
  // 押したものが動いたことを、元の大きさの1.35倍まで広がる枠で見せる（1.6秒）
  function pulse(host, box) {
    const L = layer(host);
    const p = div("tap-pulse");
    place(L, p);
    p.style.left = `${Math.round(box.x)}px`;
    p.style.top = `${Math.round(box.y)}px`;
    p.style.width = `${Math.round(box.w)}px`;
    p.style.height = `${Math.round(box.h)}px`;
    L.append(p);
    setTimeout(() => p.remove(), 1700);
    return p;
  }
  // 画面の下に短く出す言葉（年表のボタンなどで、押した結果を言葉でも伝える）
  let noteEl = null, noteT = 0;
  function note(text, sec = 1.6) {
    if (!noteEl) { noteEl = div("tap-note"); noteEl.setAttribute("role", "status"); doc.body.append(noteEl); }
    noteEl.textContent = text;
    noteEl.classList.remove("has-x");
    if (sec >= 3) closeX(noteEl, () => { clearTimeout(noteT); noteEl.hidden = true; noteEl.classList.remove("show"); }); // 3秒以上なら「×」（指示書 054）
    noteEl.hidden = false;
    noteEl.classList.remove("show");
    void noteEl.offsetWidth;
    noteEl.classList.add("show");
    clearTimeout(noteT);
    noteT = setTimeout(() => { noteEl.hidden = true; noteEl.classList.remove("show"); }, sec * 1000);
    return noteEl;
  }
  // 歩いて向かうとき、行き先に出す印
  // 行き先の言葉は、いつも全部読めるようにする（指示書 045）: 画面の端からはみ出さず、1行に入らなければ2行にする。
  // opts.avoid の部品（右上のボタン、「？」、学校の札など）に重なるときは、その下へずらす。重なる札と目印は、その間しまう
  function going(host, x, y, text = "向かっています", opts) {
    const L = layer(host);
    let g = L.querySelector(".tap-going");
    if (!g) { g = div("tap-going"); L.append(g); }
    if (g.textContent !== text) g.textContent = text;
    const lr = L.getBoundingClientRect();
    const W = lr.width || window.innerWidth, H = lr.height || window.innerHeight, M = 8;
    g.style.maxWidth = `${Math.max(120, Math.round(W - 2 * M))}px`;
    place(L, g);
    g.style.left = `${Math.round(x)}px`;
    g.style.top = `${Math.round(y)}px`;
    let r = g.getBoundingClientRect();
    let gx = x, gy = y;
    g._range = { x, lo: x + M - (r.left - lr.left), hi: x + (W - M) - (r.right - lr.left) };
    if (r.left - lr.left < M) gx += M - (r.left - lr.left);
    else if (r.right - lr.left > W - M) gx -= (r.right - lr.left) - (W - M);
    if (r.top - lr.top < M) gy += M - (r.top - lr.top);
    const avoid = ((opts && opts.avoid) || []).filter(Boolean).map((e) => e.getBoundingClientRect()).filter((a) => a.width && a.height);
    const box = () => ({ left: r.left + (gx - x), right: r.right + (gx - x), top: r.top + (gy - y), bottom: r.bottom + (gy - y) });
    const hit = (a, b) => a.left < b.right + 3 && a.right + 3 > b.left && a.top < b.bottom + 3 && a.bottom + 3 > b.top;
    for (let i = 0; i < 4; i++) {
      const b = box(), a = avoid.find((q) => hit(q, b));
      if (!a) break;
      gy += a.bottom - b.top + 6;
    }
    gy = Math.min(gy, H - M);
    g.style.left = `${Math.round(gx)}px`;
    g.style.top = `${Math.round(gy)}px`;
    // 重なる札・目印は、言葉が出ている間しまう
    const gb = g.getBoundingClientRect();
    for (const o of L.querySelectorAll(".tap-tag, .tap-mark")) {
      const ob = o.getBoundingClientRect();
      o.classList.toggle("under-going", hit(ob, gb));
    }
    return g;
  }
  function clearGoing(host) { const L = layer(host); for (const o of L.querySelectorAll(".tap-going")) o.remove(); for (const o of L.querySelectorAll(".under-going")) o.classList.remove("under-going"); }

  // 「？」のボタン（押すと、その画面の押せるもの全部が3秒ほど光り、名前が出る）
  function helpButton(host, onHelp) {
    let b = host.querySelector(":scope > .tap-help");
    if (!b) {
      b = doc.createElement("button");
      b.type = "button";
      b.className = "tap-help";
      b.textContent = "？";
      b.setAttribute("aria-label", "押せるものを光らせる");
      b.dataset.tip = "押せるものを光らせる";
      host.append(b);
    }
    b.onclick = (e) => { e.stopPropagation(); onHelp(); };
    b.onpointerdown = (e) => e.stopPropagation();
    return b;
  }
  // 初めて来た人に1回だけ: 押せるものを順に光らせて「光っているものは押せます」
  function tourDone(key) { return store.get(`touch.tour.${key}`) === "1"; }
  function markTour(key) { store.set(`touch.tour.${key}`, "1"); }
  // ツアー（指示書 068）の間は、自分から出る言葉を待たせる: 5秒の案内は出さず、お祝いはツアーが終わってから1回だけ出す
  let held = false, heldCel = null;
  function hold(on) {
    held = !!on;
    if (!held && heldCel) { const q = heldCel; heldCel = null; celebrate(q); }
  }
  function banner(host, text, sec = 3) {
    if (held) return null;
    const L = layer(host);
    for (const o of L.querySelectorAll(".tap-banner")) o.remove();
    const b = div("tap-banner", text);
    if (sec >= 3) closeX(b, () => b.remove()); // 指示書 054
    L.append(b);
    setTimeout(() => b.remove(), sec * 1000);
    return b;
  }

  // 絵や短い言葉だけのボタンの説明（data-tip）。長押し（0.45秒）か、マウスを乗せると出る
  let tipEl = null, tipTimer = null;
  // 説明の言葉: data-tip。なければ、字が4文字以下のボタンの aria-label か title
  function tipOf(el) {
    if (el.dataset.tip) return el.dataset.tip;
    const label = el.getAttribute("aria-label") || el.getAttribute("title");
    return label && (el.textContent || "").trim().length <= 4 ? label : "";
  }
  const tipTarget = (t) => t && t.closest && t.closest("[data-tip], button[aria-label], button[title]");
  function showTip(el) {
    const text = tipOf(el);
    if (!text) return;
    if (!tipEl) { tipEl = div("tap-tip"); tipEl.setAttribute("role", "tooltip"); doc.body.append(tipEl); }
    tipEl.textContent = text;
    tipEl.hidden = false;
    const r = el.getBoundingClientRect();
    const w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    const x = Math.max(4, Math.min(window.innerWidth - w - 4, r.left + r.width / 2 - w / 2));
    const y = r.top - h - 8 > 4 ? r.top - h - 8 : r.bottom + 8;
    tipEl.style.left = `${Math.round(x)}px`;
    tipEl.style.top = `${Math.round(y)}px`;
  }
  let pendingTip = null, hideTimer = null;
  function hideTip() { clearTimeout(tipTimer); clearTimeout(hideTimer); if (tipEl) tipEl.hidden = true; }
  // 指を離して少したったら説明を消す。そのあいだに次の長押しが始まっていたら、その説明は止めない
  // （前は、ボタンを押して1.6秒以内に別のボタンを長押しすると、前の「消す」がその説明まで止めていた）
  const hideLater = () => { clearTimeout(hideTimer); hideTimer = setTimeout(() => { if (!pendingTip && tipEl) tipEl.hidden = true; }, 1600); };

  // ボタンやリンクは、押した瞬間に沈む（どの画面でも）
  function wire() {
    if (wire.done) return;
    wire.done = true;
    const sel = "button, a, [role=button], .tap";
    doc.addEventListener("pointerdown", (e) => {
      const el = e.target.closest && e.target.closest(sel);
      if (el) { el.classList.add("tap-pressed"); setTimeout(() => el.classList.remove("tap-pressed"), 220); }
      const t = tipTarget(e.target);
      clearTimeout(tipTimer);
      clearTimeout(hideTimer);
      pendingTip = null;
      if (t && tipOf(t) && e.pointerType !== "mouse") { pendingTip = t; tipTimer = setTimeout(() => { pendingTip = null; showTip(t); }, 450); }
    }, true);
    for (const ev of ["pointerup", "pointercancel"]) doc.addEventListener(ev, () => { clearTimeout(tipTimer); pendingTip = null; hideLater(); }, true);
    // 長押しの間に画面のほかの所が動いても（年表の慣性のスクロールなど）、説明は出す。押している物ごと動いたときだけやめる
    doc.addEventListener("scroll", (e) => {
      const tg = e.target === doc ? doc.documentElement : e.target;
      if (pendingTip && !(tg && tg.contains && tg.contains(pendingTip))) return;
      clearTimeout(tipTimer); pendingTip = null; hideLater();
    }, true);
    doc.addEventListener("pointerover", (e) => {
      if (e.pointerType !== "mouse") return;
      const t = tipTarget(e.target);
      if (t && tipOf(t)) { clearTimeout(tipTimer); tipTimer = setTimeout(() => showTip(t), 350); } else hideTip();
    });
  }
  // 開くのに 0.3 秒以上かかるところは「読み込み中」
  function loading(promise, text = "読み込み中…") {
    let el = null;
    const t = setTimeout(() => { el = div("tap-loading", text); el.setAttribute("role", "status"); doc.body.append(el); }, 300);
    const done = () => { clearTimeout(t); if (el) el.remove(); };
    Promise.resolve(promise).then(done, done);
    return promise;
  }

  // ---- 手に入れたときのお祝い（指示書 049）。光の輪と音符・星の紙吹雪、絵が跳ねて出て名前、最後に「🎒 持ち物」へ吸い込まれる。
  // 全部で2秒ほど。押すのを止めない（指でどこかを押すと、すぐ終わる。押したものはそのまま動く）。
  // 続けて呼ばれたら（0.3秒以内）1回だけ出す（豪華なほうを残す）。動きを減らす設定では、紙吹雪なしで絵と名前だけ
  let celEl = null, celT = [], celQ = null, celWait = [];
  const reduced = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  function clearCelebrate() {
    for (const t of celT) clearTimeout(t);
    celT = [];
    if (celEl) { celEl.remove(); celEl = null; }
  }
  function endCelebrate() {
    clearCelebrate();
    releaseSays();
  }
  // 待たせていた吹き出しを出す（お祝いの名前が消えたとき。押して終わらせたときも、すぐ出る）
  function releaseSays() {
    if (celQ) return; // 次のお祝いが控えているときは、吹き出しはまだ待つ
    const w = celWait;
    celWait = [];
    for (const { b, life } of w) { if (!b.isConnected) continue; b.classList.remove("cel-wait"); clearTimeout(b._t); b._t = setTimeout(() => b.remove(), life); }
  }
  function celebrate(o) {
    // 見つけたときの見せ場（指示書 072。docs/find.js）があれば、そちらで順に出す（ツアーなどの途中は、そちらが待たせる）
    if (window.Find && window.Find.show) { window.Find.show(o); return; }
    if (held) { if (!heldCel || (o.big && !heldCel.big)) heldCel = o; return; }
    if (celQ) { if (o.big && !celQ.big) celQ = o; return; }
    celQ = o;
    setTimeout(() => { const q = celQ; celQ = null; showCelebrate(q); }, 300);
  }
  function showCelebrate({ name = "", img = "", text = "", big = false, to = "" }) {
    clearCelebrate();
    const box = div(`celebrate${big ? " big" : ""}`);
    box.setAttribute("role", "status");
    box.setAttribute("aria-live", "polite");
    const ring = div("cel-ring");
    box.append(ring);
    if (!reduced()) {
      const n = big ? 34 : 20, marks = ["♪", "♫", "★", "✦", "♪", "★"], colors = ["#ffd95a", "#ff8fa6", "#8fd3ff", "#b9f28f", "#f4f1e6"];
      for (let i = 0; i < n; i++) {
        const c = div("cel-bit", marks[i % marks.length]);
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.4, r = (big ? 150 : 110) + Math.random() * 60;
        c.style.setProperty("--dx", `${Math.round(Math.cos(a) * r)}px`);
        c.style.setProperty("--dy", `${Math.round(Math.sin(a) * r - 30)}px`);
        c.style.color = colors[i % colors.length];
        c.style.animationDelay = `${(Math.random() * 0.15).toFixed(2)}s`;
        box.append(c);
      }
    }
    if (img) { const im = doc.createElement("img"); im.className = "cel-img"; im.alt = ""; im.src = img; box.append(im); }
    box.append(div("cel-name", text || `${name}を手に入れた！`));
    doc.body.append(box);
    celEl = box;
    // 最後に「🎒 持ち物」（ノートに書いたことは「📓 ノート」）のボタンへ飛んで吸い込まれる
    celT.push(setTimeout(() => {
      const bag = to === "note" ? doc.querySelector(".mys-note-open") : doc.getElementById("items-open"), im = box.querySelector(".cel-img");
      if (bag && im && bag.getClientRects().length) {
        const a = im.getBoundingClientRect(), b = bag.getBoundingClientRect();
        im.style.setProperty("--fx", `${Math.round(b.left + b.width / 2 - (a.left + a.width / 2))}px`);
        im.style.setProperty("--fy", `${Math.round(b.top + b.height / 2 - (a.top + a.height / 2))}px`);
        im.classList.add("fly");
      }
      box.classList.add("out"); // 名前はここで消し、待たせていた吹き出しを出す
      releaseSays();
    }, 1400));
    celT.push(setTimeout(endCelebrate, 2000));
  }
  // 画面のどこかを押すと、すぐ終わる（押したものは止めない）
  doc.addEventListener("pointerdown", () => { if (celEl) endCelebrate(); }, { capture: true, passive: true });

  // 確認用（指示書 095）: いま見えている部屋の、押せる印を付けた物（画面の座標）
  function items() {
    const out = [];
    for (const [host, list] of lastItems) {
      if (!host.isConnected || host.closest("[hidden]") || !host.getClientRects().length) continue;
      const b = host.getBoundingClientRect();
      for (const it of list) out.push({ id: it.id, kind: it.kind, name: it.name || "", x: b.left + it.box.x + it.box.w / 2, y: b.top + it.box.y + it.box.h / 2, w: it.box.w, h: it.box.h });
    }
    return out;
  }
  // ---------------------------------------------------------------- キーボード（指示書 109）
  // PC でキーを使っているか（Tab・矢印・WASD・Enter・スペース・Esc を押すと入り、マウスや指で押すと抜ける）。スマホの画面と操作は変えない
  let kbMode = false;
  const KB_KEYS = new Set(["Tab", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Enter", " ", "Escape", "a", "w", "s", "d"]);
  const touchFirst = () => !!(window.matchMedia && window.matchMedia("(hover: none), (pointer: coarse)").matches);
  window.addEventListener("keydown", (e) => { if (!touchFirst() && KB_KEYS.has(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) kbMode = true; }, { capture: true });
  window.addEventListener("pointerdown", (e) => { if (e.pointerType) kbMode = false; }, { capture: true, passive: true });
  // 文字を入れる欄（探す・合言葉・気分など）に打っているとき
  const typing = (t) => !!(t && t.closest && (t.closest("input, textarea, select, [contenteditable='true'], [contenteditable='']")));
  // 窓（role="dialog"）: いちばん手前に開いているもの。窓の中は Tab が外へ出ず、Esc で閉じると、開く前に選んでいた所へ戻る
  const openDialogs = () => [...doc.querySelectorAll('[role="dialog"]')].filter((d) => {
    if (!d.isConnected || d.hidden || d.closest("[hidden]") || !d.getClientRects().length) return false;
    const cs = getComputedStyle(d);
    return cs.display !== "none" && cs.visibility !== "hidden";
  });
  const topDialog = () => {
    const list = openDialogs();
    if (!list.length) return null;
    // 後から開いた（文書の後ろにある、または重なりが上の）ものを手前とみなす
    return list.sort((a, b) => (+getComputedStyle(a).zIndex || 0) - (+getComputedStyle(b).zIndex || 0) || (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)).pop();
  };
  const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
  const focusables = (d) => [...d.querySelectorAll(FOCUSABLE)].filter((e) => !e.closest("[hidden]") && e.getClientRects().length && getComputedStyle(e).visibility !== "hidden" && !e.closest('[inert]'));
  const openers = new Map(); // 窓 → 開く前に選んでいた所
  let known = new Set();
  function watchDialogs() {
    const now = new Set(openDialogs());
    for (const d of now) if (!known.has(d)) {
      const a = doc.activeElement;
      if (a && a !== doc.body && !d.contains(a)) openers.set(d, a);
      // キーボードで開いた窓は、中へ選択を移す（後ろの画面へ移らないように）
      if (kbMode && !d.contains(doc.activeElement)) {
        const f = focusables(d);
        const first = f.find((e) => !e.classList.contains("pop-x")) || f[0];
        if (first) first.focus({ preventScroll: true });
        else { if (!d.hasAttribute("tabindex")) d.setAttribute("tabindex", "-1"); d.focus({ preventScroll: true }); }
      }
    }
    for (const d of known) if (!now.has(d)) {
      const o = openers.get(d);
      openers.delete(d);
      // 閉じた窓の中に選択があったとき（または選択がなくなったとき）だけ、開く前の所へ戻す
      const a = doc.activeElement;
      if (kbMode && o && o.isConnected && (!a || a === doc.body || d.contains(a) || !a.isConnected) && !o.closest("[hidden]")) o.focus({ preventScroll: true });
    }
    known = now;
  }
  let watchT = 0;
  const watchSoon = () => { if (!watchT) watchT = requestAnimationFrame(() => { watchT = 0; watchDialogs(); }); };
  new MutationObserver(watchSoon).observe(doc.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "open"] });
  // Tab は、いちばん手前の窓の中だけを回る
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const d = topDialog();
    if (!d) return;
    const f = focusables(d);
    if (!f.length) { e.preventDefault(); return; }
    const i = f.indexOf(doc.activeElement);
    if (i < 0) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); return; }
    if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    else if (e.shiftKey && i === 0) { e.preventDefault(); f[f.length - 1].focus(); }
  }, { capture: true });
  // Esc: いちばん手前の窓が、自分の Esc で閉じなかったときは、その窓の「×」（閉じる）を押す
  let escTop = null;
  window.addEventListener("keydown", (e) => { escTop = e.key === "Escape" && !typing(e.target) ? topDialog() : null; }, { capture: true });
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !escTop) return;
    const d = escTop;
    escTop = null;
    if (!openDialogs().includes(d)) return; // その窓の Esc で閉じた
    const x = d.querySelector(':scope > .pop-x, .pop-x, [aria-label="閉じる"], .lib-x, .deep-close');
    if (x) { e.preventDefault(); x.click(); }
  });

  window.Touch = { kbMode: () => kbMode, typing, windowOpen: () => topDialog(), _items: items, celebrate, _release: releaseSays, hold, held: () => held, closeX, tipOf, sync, follow, press, pulse, note, say, going, clearGoing, helpButton, tourDone, markTour, banner, wire, loading, showTip, hideTip, layer };
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", wire); else wire();
})();
