/* 見つけたときの見せ場（指示書 072）。アイテム・ノートに書いたこと・謎が解けたとき・章が終わったときに出す。
 *
 * 3つの場面で 2.5〜3.5 秒:
 *   1 気づく（0〜0.6秒）: 自分の頭の上に「!」と小さく跳ねる。まわりが少し暗くなり、物のあった所が光る
 *   2 手に入れる（0.6〜1.5秒）: 物の絵があった場所から飛び出し、中央で大きくなる（物ごとの動き）。うしろで光の筋が回り、自分は両手を上げる
 *   3 見せる（1.5〜3.0秒）: 名前と説明の1文、「はじめて見つけた」「あと○個」の札。最後に「🎒 持ち物」（ノートは「📓 ノート」）へ飛び込み、ボタンが跳ねる
 * 画面を押すと、すぐ3の札まで進み、もう一度押す（か少し待つ）と終わる。押したものはそのまま動く。続けて見つけたときは順に出す（重ねない）。
 * 動きを減らす設定では、動かさず、絵と名前と説明だけを出す。ツアー（068）と校長の話（071）の途中は待ち、終わってから出す。
 * 物ごとの動きは docs/data/find_motions.json（id だけで持つ）。効果音は右上のメニューの「効果音」を入れたときだけ（Web Audio で作る）。
 * 見た目のクラス名は 049 のお祝いのもの（.celebrate .cel-img .cel-name .cel-bit）を引き継ぐ。
 */
(() => {
  "use strict";
  const doc = document;
  const div = (cls, text) => { const e = doc.createElement("div"); e.className = cls; if (text != null) e.textContent = text; return e; };
  const reduced = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const store = {
    get(k) { try { return window.localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) { try { window.localStorage.setItem(k, v); } catch (_) { /* 保存できなくても動く */ } },
  };

  // ---------------------------------------------------------------- 物ごとの動き
  // どの id がどの動きかは find_motions.json。ここは動きの形だけ（絵の要素に Web Animations で付ける）
  let MOT = null; // { id: motion }
  fetch("data/find_motions.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((j) => {
    MOT = {};
    if (j && j.motions) for (const [m, ids] of Object.entries(j.motions)) for (const id of ids) MOT[id] = m;
  }).catch(() => { MOT = {}; });
  const D = 900; // 2の場面の長さ
  const MOTIONS = {
    // レコード: 回りながら出る
    spin: [{ transform: "rotate(-540deg) scale(.4)" }, { transform: "rotate(-90deg) scale(1.1)", offset: 0.7 }, { transform: "rotate(0) scale(1)" }],
    // 鍵: 光が走る（光の帯は別の要素）。少し傾いて止まる
    shine: [{ transform: "rotate(-25deg) scale(.6)" }, { transform: "rotate(10deg) scale(1.1)", offset: 0.6 }, { transform: "rotate(0) scale(1)" }],
    // 弦やピック: はじけて震える
    twang: [{ transform: "translateX(0) scale(.6)" }, { transform: "translateX(-9px) scale(1.1)", offset: 0.35 }, { transform: "translateX(8px)", offset: 0.48 },
      { transform: "translateX(-6px)", offset: 0.6 }, { transform: "translateX(4px)", offset: 0.72 }, { transform: "translateX(-2px)", offset: 0.85 }, { transform: "translateX(0) scale(1)" }],
    // 線（ケーブル）: 巻いたものがほどける
    coil: [{ transform: "rotate(-200deg) scaleX(.15)" }, { transform: "rotate(-30deg) scaleX(.7)", offset: 0.5 }, { transform: "rotate(8deg) scaleX(1.1)", offset: 0.8 }, { transform: "rotate(0) scaleX(1)" }],
    // 硬貨: 回って弾む
    coin: [{ transform: "translateY(0) scaleX(1)" }, { transform: "translateY(-38px) scaleX(-1)", offset: 0.3 }, { transform: "translateY(0) scaleX(1)", offset: 0.55 },
      { transform: "translateY(-14px) scaleX(-1)", offset: 0.75 }, { transform: "translateY(0) scaleX(1)" }],
    // テープ: 巻き戻る（反対回りに速く回り、止まる）
    rewind: [{ transform: "rotate(720deg) scale(.5)" }, { transform: "rotate(60deg) scale(1)", offset: 0.75 }, { transform: "rotate(0) scale(1)" }],
    // 紙: 折り目が開く
    unfold: [{ transform: "scaleY(.06) scaleX(.5)" }, { transform: "scaleY(.06) scaleX(1)", offset: 0.35 }, { transform: "scaleY(1.08) scaleX(1)", offset: 0.75 }, { transform: "scaleY(1) scaleX(1)" }],
    // スティック: 打つように2回弾む
    drum: [{ transform: "translateY(-30px) scaleY(1)" }, { transform: "translateY(4px) scaleY(.8)", offset: 0.25 }, { transform: "translateY(-18px) scaleY(1.05)", offset: 0.45 },
      { transform: "translateY(3px) scaleY(.85)", offset: 0.65 }, { transform: "translateY(0) scaleY(1)" }],
    // ガラスや針: すべり込んで光る
    slide: [{ transform: "translateX(-70px) skewX(-20deg)", opacity: 0 }, { transform: "translateX(6px) skewX(8deg)", opacity: 1, offset: 0.6 }, { transform: "translateX(0) skewX(0)" }],
    // マイクや弱音器: 音の輪が広がる（輪は別の要素）。ふくらんで戻る
    wave: [{ transform: "scale(.5)" }, { transform: "scale(1.18)", offset: 0.4 }, { transform: "scale(.94)", offset: 0.7 }, { transform: "scale(1)" }],
    // 額: くるっと回って立つ
    flip: [{ transform: "perspective(400px) rotateY(-180deg) scale(.6)" }, { transform: "perspective(400px) rotateY(20deg) scale(1.05)", offset: 0.7 }, { transform: "perspective(400px) rotateY(0) scale(1)" }],
    // 文書: 封筒や紙が開く
    letter: [{ transform: "perspective(400px) rotateX(85deg) scale(.6)" }, { transform: "perspective(400px) rotateX(-12deg) scale(1.05)", offset: 0.6 }, { transform: "perspective(400px) rotateX(0) scale(1)" }],
    // 見つけた物の動きが決まっていないとき
    pop: [{ transform: "scale(.3)" }, { transform: "scale(1.15)", offset: 0.6 }, { transform: "scale(1)" }],
  };
  // 謎が解けたときの動き（謎の id ごと）。解けた中身は書かない（錠が外れる、額が順に光る、鍵盤が下りる）
  const SOLVE = { box: "unlock", lock: "unlock", locker: "unlock", frames: "frames", panel: "frames", phone: "keys", name: "keys", broadcast: "keys" };

  // ---------------------------------------------------------------- 効果音（最初は切。入れたときだけ鳴らす）
  const SOUND_KEY = "sound.v1";
  const soundOn = () => store.get(SOUND_KEY) === "1";
  let actx = null;
  function tone(seq) {
    if (!soundOn()) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      const t0 = actx.currentTime + 0.02;
      for (const [f, at, len, type = "square", vol = 0.06] of seq) {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(f, t0 + at);
        g.gain.setValueAtTime(0.0001, t0 + at);
        g.gain.exponentialRampToValueAtTime(vol, t0 + at + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
        o.connect(g).connect(actx.destination);
        o.start(t0 + at);
        o.stop(t0 + at + len + 0.02);
      }
    } catch (_) { /* 音が出せない端末でも動く */ }
  }
  // 音の並び（周波数, 始まり, 長さ）。決まった音階を上がるだけ（既存の曲の旋律は使わない）
  const SND = {
    find: [[784, 0, 0.09], [988, 0.08, 0.09], [1175, 0.16, 0.09], [1568, 0.24, 0.22]],
    doc: [[660, 0, 0.08, "triangle", 0.08], [880, 0.09, 0.16, "triangle", 0.08]],
    solve: [[523, 0, 0.1], [659, 0.1, 0.1], [784, 0.2, 0.1], [1047, 0.3, 0.3], [784, 0.3, 0.3, "triangle", 0.05]],
    chapter: [[523, 0, 0.12], [659, 0.12, 0.12], [784, 0.24, 0.12], [1047, 0.36, 0.16], [988, 0.54, 0.1], [1047, 0.66, 0.5], [523, 0.66, 0.5, "triangle", 0.06]],
    poster: [[392, 0, 0.06, "sawtooth", 0.03], [523, 0.05, 0.06, "sawtooth", 0.03], [784, 0.12, 0.2, "triangle", 0.07]],
  };
  function buzz(ms) { if (soundOn() && navigator.vibrate) { try { navigator.vibrate(ms); } catch (_) { /* 震えない端末 */ } } }
  function sound(kind) { tone(SND[kind] || SND.find); buzz(kind === "chapter" ? [30, 40, 30, 40, 60] : kind === "solve" ? [25, 30, 45] : 25); }

  // ---------------------------------------------------------------- 待たせる（ツアーと校長の話の途中は出さない）
  const busyElse = () => (window.Tour && window.Tour.active && window.Tour.active())
    || (window.Principal && window.Principal._talking && window.Principal._talking())
    || (window.Touch && window.Touch.held && window.Touch.held());

  // ---------------------------------------------------------------- 1回の見せ場
  let cur = null; // { box, timers, anims, phase, o, done }
  const queue = [];
  let waitT = null;
  // 見せ場の要素がほかから消されていたら（確かめなどで）、終わったことにする
  function alive() { if (cur && !cur.box.isConnected) end(); return !!cur; }
  const busy = () => alive() || queue.length > 0;

  function show(o) {
    o = { ...o, kind: o.kind || (o.to === "note" ? "doc" : o.big && /解けた/.test(o.text || "") ? "solve" : o.name ? "item" : "plain") };
    // 同じものが続けて来たら1回だけ（同じ文書を2つの道から書いたときなど）
    const key = `${o.kind}:${o.id || o.text || o.name}`;
    if ((alive() && cur.key === key) || queue.some((q) => q.key === key)) return;
    o.key = key;
    if (!o.from && window.School && window.School._lastTouchRect) o.from = window.School._lastTouchRect();
    queue.push(o);
    pump();
  }
  function pump() {
    if (alive() || !queue.length) return;
    if (busyElse()) { clearTimeout(waitT); waitT = setTimeout(pump, 400); return; }
    start(queue.shift());
  }

  // 絵と札は画面の上寄りに出す（下の自分の生徒が両手を上げるのが見えるように）
  function center() { return { x: innerWidth / 2, y: innerHeight < 520 ? Math.max(70, innerHeight * 0.24) : Math.max(130, innerHeight * 0.3) }; }
  function target(o) {
    const b = o.to === "note" ? doc.querySelector(".mys-note-open") : o.kind === "item" ? doc.getElementById("items-open") : null;
    return b && b.getClientRects().length ? b : null;
  }
  function textOf(o) {
    if (o.text) return o.text;
    return o.name ? `${o.name}を手に入れた！` : "";
  }

  function start(o) {
    const big = o.big || o.kind === "solve" || o.kind === "chapter";
    const calm = reduced();
    const box = div(`celebrate fd fdk-${o.kind}${big ? " big" : ""}${calm ? " calm" : ""}`);
    box.setAttribute("role", "status");
    box.setAttribute("aria-live", "polite");
    box.dataset.kind = o.kind;
    const dim = div("fd-dim"), spot = div("fd-spot"), rays = div("cel-ring fd-rays");
    box.append(dim);
    if (!calm) box.append(spot, rays);
    if (o.kind === "chapter" && !calm) box.append(div("fd-rays fd-rays2"));
    // 絵（大きくしてもにじまない）
    const art = div("fd-art");
    if (o.img) { const im = doc.createElement("img"); im.className = "cel-img"; im.alt = ""; im.src = o.img; art.append(im); }
    const motion = o.kind === "item" ? (MOT && MOT[o.id]) || "pop" : o.kind === "doc" ? "letter" : big ? SOLVE[o.id] || "keys" : "pop";
    box.dataset.motion = motion;
    if (motion === "shine") art.append(div("fd-shine"));
    if (motion === "wave") for (let i = 0; i < 3; i++) art.append(div("fd-wave"));
    if (motion === "rewind") art.append(div("fd-rew", "◀◀"));
    if (["unlock", "frames", "keys"].includes(motion)) art.append(solveArt(motion));
    box.append(art);
    // 札
    const card = div("fd-card");
    card.append(div("cel-name", textOf(o)));
    if (o.desc) card.append(div("fd-desc", o.desc));
    const tags = [];
    if (o.first) tags.push("はじめて見つけた");
    if (o.left != null) tags.push(o.left > 0 ? `あと${o.left}個` : "これで全部そろった");
    if (tags.length) { const t = div("fd-tags"); for (const x of tags) t.append(div("fd-tag", x)); card.append(t); }
    box.append(card);
    // 紙吹雪（049 の音符と星）。豪華なときほど多い
    if (!calm) {
      const n = o.kind === "chapter" ? 44 : big ? 30 : 16, marks = ["♪", "♫", "★", "✦", "♪", "★"], colors = ["#ffd95a", "#ff8fa6", "#8fd3ff", "#b9f28f", "#f4f1e6"];
      for (let i = 0; i < n; i++) {
        const c = div("cel-bit", marks[i % marks.length]);
        const a = (i / n) * Math.PI * 2 + Math.random() * 0.4, r = (big ? 160 : 110) + Math.random() * 70;
        c.style.setProperty("--dx", `${Math.round(Math.cos(a) * r)}px`);
        c.style.setProperty("--dy", `${Math.round(Math.sin(a) * r - 30)}px`);
        c.style.color = colors[i % colors.length];
        c.style.animationDelay = `${(0.6 + Math.random() * 0.25).toFixed(2)}s`;
        box.append(c);
      }
    }
    doc.body.append(box);
    cur = { box, art, card, timers: [], anims: [], phase: 0, o, key: o.key, motion, calm };
    const c = center();
    box.style.setProperty("--cx", `${Math.round(c.x)}px`);
    box.style.setProperty("--cy", `${Math.round(c.y)}px`);
    const fr = o.from && o.from.w ? o.from : null;
    if (fr) { spot.style.left = `${Math.round(fr.x + fr.w / 2)}px`; spot.style.top = `${Math.round(fr.y + fr.h / 2)}px`; }
    else spot.hidden = true;
    sound(o.kind === "doc" ? "doc" : o.kind === "chapter" ? "chapter" : big ? "solve" : "find");
    if (calm) { phase(3, true); later(() => end(), 2600); return; }
    // 1 気づく
    cur.phase = 1;
    if (window.School && window.School._react) window.School._react("bang");
    // 2 手に入れる（あった場所から中央へ）
    const dx = fr ? fr.x + fr.w / 2 - c.x : 0, dy = fr ? fr.y + fr.h / 2 - c.y : 40;
    art.style.opacity = "0";
    later(() => {
      if (!cur || cur.box !== box) return;
      cur.phase = 2;
      if (window.School && window.School._react) window.School._react("cheer");
      art.style.opacity = "";
      anim(art, [{ transform: `translate(${dx}px, ${dy}px) scale(.35)`, opacity: 0.2 }, { transform: "translate(0, 0) scale(1)", opacity: 1 }], { duration: 520, easing: "cubic-bezier(.2,1.3,.4,1)", fill: "both" });
      const inner = art.querySelector(".cel-img");
      if (inner) anim(inner, MOTIONS[motion] || MOTIONS.pop, { duration: D, easing: "ease-out", fill: "both" });
    }, 600);
    later(() => phase(3), 1500);
    later(() => fly(), 2550);
    later(() => end(), 3000);
  }
  // 謎が解けたときの絵: 錠が外れる / 額が順に光る / 鍵盤が下りる
  function solveArt(kind) {
    const w = div(`fd-solve fd-${kind}`);
    if (kind === "unlock") { w.append(div("fd-shackle"), div("fd-lockbody")); }
    else if (kind === "frames") { for (let i = 0; i < 3; i++) { const f = div("fd-fr"); f.style.animationDelay = `${0.65 + i * 0.22}s`; w.append(f); } }
    else { for (let i = 0; i < 7; i++) { const k = div("fd-key"); k.style.animationDelay = `${0.65 + i * 0.09}s`; w.append(k); } }
    return w;
  }
  function anim(el, frames, opt) {
    if (!el.animate) return null;
    const a = el.animate(frames, opt);
    if (cur) cur.anims.push(a);
    return a;
  }
  function later(fn, ms) { if (cur) cur.timers.push(setTimeout(fn, ms)); }
  // 3 見せる
  function phase(n, now) {
    if (!cur || cur.phase >= n) return;
    cur.phase = n;
    cur.box.classList.add("show");
    if (now) {
      for (const a of cur.anims) { try { a.finish(); } catch (_) { /* もう終わっている */ } }
      cur.art.style.opacity = "";
      cur.box.classList.add("now");
    }
  }
  // 最後に持ち物（ノート）へ飛び込む。ボタンが跳ねて数が1つ増える
  function fly() {
    if (!cur) return;
    const o = cur.o, b = target(o);
    cur.box.classList.add("out"); // 名前はここで消し、待たせていた吹き出しを出す（055）
    if (!queue.length && window.Touch && window.Touch._release) window.Touch._release();
    if (!b) return;
    const a = cur.art.getBoundingClientRect(), r = b.getBoundingClientRect();
    const im = cur.art.querySelector(".cel-img");
    if (im) {
      im.style.setProperty("--fx", `${Math.round(r.left + r.width / 2 - (a.left + a.width / 2))}px`);
      im.style.setProperty("--fy", `${Math.round(r.top + r.height / 2 - (a.top + a.height / 2))}px`);
      im.classList.add("fly");
    }
    anim(cur.art, [{ transform: "translate(0,0) scale(1)", opacity: 1 }, { transform: `translate(${Math.round(r.left + r.width / 2 - (a.left + a.width / 2))}px, ${Math.round(r.top + r.height / 2 - (a.top + a.height / 2))}px) scale(.2)`, opacity: 0.25 }],
      { duration: 420, easing: "cubic-bezier(.6,0,.9,.4)", fill: "forwards" });
    const box = cur.box;
    if (o.count != null) { b.dataset.n = String(Math.max(0, o.count - 1)); clearTimeout(b._fdn); }
    cur.bumped = true;
    setTimeout(() => bump(b, o), 400);
    return box;
  }
  function bump(b, o) {
    if (!b || !b.isConnected) return;
    // 数は跳ねている間だけ出す（1つ前の数から1つ増える）
    if (o.count != null) { b.dataset.n = String(o.count); clearTimeout(b._fdn); b._fdn = setTimeout(() => { delete b.dataset.n; }, 1800); }
    b.classList.remove("fd-bump");
    void b.offsetWidth;
    b.classList.add("fd-bump");
    setTimeout(() => b.classList.remove("fd-bump"), 600);
  }
  function tap() {
    if (!cur) return;
    if (cur.phase < 3) {
      for (const t of cur.timers) clearTimeout(t);
      cur.timers = [];
      phase(3, true);
      later(() => end(), 1800); // 押さなくても、少し待てば終わる
      return;
    }
    end();
  }
  function end() {
    if (!cur) return;
    const { box, timers, o } = cur;
    for (const t of timers) clearTimeout(t);
    for (const a of cur.anims) { try { a.cancel(); } catch (_) { /* よい */ } }
    const b = target(o);
    if (b && !cur.bumped) bump(b, o);
    box.remove();
    cur = null;
    if (window.School && window.School._react) window.School._react(null);
    if (queue.length) setTimeout(pump, 250);
    else if (window.Touch && window.Touch._release) window.Touch._release();
  }

  // ---------------------------------------------------------------- ポスター（指示書 072）
  // 教室のポスターを押すと、壁からはがれて浮き、くるくると開いて大きな1枚になる。閉じると巻かれて壁に戻る。
  // 初めて見た1枚は「新しいポスター」と、手に入れたときと同じ光と音。ポスター帳（posters.v1）に、教室と種類で覚える（端末の中だけ）
  const POSTER_KEY = "posters.v1";
  function posterBook() {
    let v = null;
    try { v = JSON.parse(store.get(POSTER_KEY) || "null"); } catch (_) { v = null; }
    return v && typeof v === "object" && v.seen && typeof v.seen === "object" ? v : { v: 1, seen: {} };
  }
  function savePosterBook(b) { store.set(POSTER_KEY, JSON.stringify(b)); }
  // 教室ごとの色と字の形（本物の公演ポスターのように）
  const STYLE = {
    rock: { bg: "#151515", ink: "#f4f1e6", accent: "#e8443a", font: "Impact, 'Arial Black', sans-serif", tilt: -2 },
    blues: { bg: "#123a6b", ink: "#f2efe4", accent: "#8fd3ff", font: "Georgia, 'Times New Roman', serif", tilt: 1 },
    jazz: { bg: "#1b1408", ink: "#f6e7b8", accent: "#d9a520", font: "'Didot', 'Bodoni 72', Georgia, serif", tilt: 0 },
    soul: { bg: "#4a1d5c", ink: "#ffe7c2", accent: "#ff9a3c", font: "'Cooper Black', 'Trebuchet MS', sans-serif", tilt: 2 },
    hiphop: { bg: "#f2d21b", ink: "#141414", accent: "#141414", font: "'Arial Black', Impact, sans-serif", tilt: -3 },
    pop: { bg: "#ff7aa8", ink: "#ffffff", accent: "#3a1a5c", font: "'Trebuchet MS', 'Hiragino Maru Gothic ProN', sans-serif", tilt: 2 },
    electronic: { bg: "#06121f", ink: "#7ff7ff", accent: "#ff3df2", font: "'Courier New', ui-monospace, monospace", tilt: 0 },
    folk: { bg: "#e9dcc0", ink: "#3b2a18", accent: "#7a4b1e", font: "'Palatino Linotype', Palatino, serif", tilt: -1 },
    reggae: { bg: "#0d5a2c", ink: "#ffe14a", accent: "#e23b2e", font: "'Arial Black', 'Trebuchet MS', sans-serif", tilt: 3 },
    classical: { bg: "#f4f1e6", ink: "#2b2219", accent: "#8a1c1c", font: "'Times New Roman', 'Hiragino Mincho ProN', 'Yu Mincho', serif", tilt: 0 },
  };
  const KIND_JA = { old: "いちばん古い", new: "いちばん新しい", top: "影響の多い" };
  let pcur = null;
  function poster(o) {
    closePoster(true);
    const st = STYLE[o.room] || STYLE.rock;
    const book = posterBook(), isNew = !book.seen[o.key];
    if (isNew) { book.seen[o.key] = Date.now(); savePosterBook(book); }
    const calm = reduced();
    const wrap = div(`fp${isNew ? " new" : ""}${calm ? " calm" : ""}`);
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-label", `${o.roomName}の教室のポスター`);
    wrap.dataset.key = o.key;
    wrap.append(div("fp-dim"));
    if (isNew && !calm) wrap.append(div("fd-rays fp-rays"));
    const sheet = div("fp-sheet");
    sheet.style.setProperty("--bg", st.bg); sheet.style.setProperty("--ink", st.ink); sheet.style.setProperty("--accent", st.accent);
    sheet.style.setProperty("--pfont", st.font); sheet.style.setProperty("--tilt", `${st.tilt}deg`);
    sheet.dataset.room = o.room;
    sheet.append(div("fp-top", `${o.school}　${o.roomName}の教室`), div("fp-head", o.head));
    const sw = Math.min(360, innerWidth * 0.82, (innerHeight - 120) * 0.7), size = Math.max(64, Math.round(Math.min(210, sw * 0.58)));
    const ph = o.photo ? o.photo(size) : div("fp-photo none", o.name.slice(0, 1));
    ph.style.width = ph.style.height = `${size}px`;
    sheet.append(ph, div("fp-name", o.name));
    if (o.en) sheet.append(div("fp-en", o.en));
    if (o.sub) sheet.append(div("fp-sub", o.sub));
    const foot = div("fp-foot", "音楽の学校　ポスター帳");
    if (o.credit) { const a = doc.createElement("a"); a.className = "fp-credit"; a.href = o.credit; a.target = "_blank"; a.rel = "noopener"; a.textContent = "写真: Wikimedia Commons"; a.addEventListener("click", (e) => e.stopPropagation()); foot.append(a); }
    sheet.append(foot);
    if (isNew) ph.append(div("fp-new", "新しいポスター")); // 写真の角に貼る（「×」や字に重ねない）
    wrap.append(sheet);
    const acts = div("fp-acts");
    const bb = doc.createElement("button"); bb.type = "button"; bb.className = "chip fp-board"; bb.textContent = "黒板で見る";
    const cb = doc.createElement("button"); cb.type = "button"; cb.className = "chip fp-close"; cb.textContent = "閉じる";
    bb.addEventListener("click", (e) => { e.stopPropagation(); closePoster(true); if (o.board) o.board(); });
    cb.addEventListener("click", (e) => { e.stopPropagation(); closePoster(); });
    acts.append(bb, cb);
    wrap.append(acts);
    if (window.Touch && window.Touch.closeX) window.Touch.closeX(sheet, () => closePoster());
    wrap.addEventListener("pointerdown", (e) => { if (e.target.classList.contains("fp-dim")) { e.stopPropagation(); closePoster(); } });
    wrap.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.preventDefault(); closePoster(); } });
    doc.body.append(wrap);
    pcur = { wrap, sheet, o, from: o.from || null, anims: [], tilt: st.tilt };
    cb.focus({ preventScroll: true });
    if (isNew) sound("poster");
    if (!calm && sheet.animate) {
      const r = sheet.getBoundingClientRect(), f = o.from;
      const dx = f ? f.x + f.w / 2 - (r.left + r.width / 2) : 0, dy = f ? f.y + f.h / 2 - (r.top + r.height / 2) : 30;
      const s0 = f ? Math.max(0.05, Math.min(0.3, f.w / r.width)) : 0.3;
      // はがれて浮き（傾いて手前へ）、くるくると開く（上から下へ広がる）
      pcur.anims.push(sheet.animate([
        { transform: `translate(${dx}px, ${dy}px) scale(${s0}) rotate(0deg)`, clipPath: "inset(0 0 92% 0)", offset: 0 },
        { transform: `translate(${dx * 0.6}px, ${dy * 0.6 - 30}px) scale(${s0 * 1.6}) rotate(-14deg) perspective(600px) rotateX(35deg)`, clipPath: "inset(0 0 92% 0)", offset: 0.3 },
        { transform: `translate(0, -10px) scale(1) rotate(${st.tilt * 2}deg)`, clipPath: "inset(0 0 40% 0)", offset: 0.7 },
        { transform: `translate(0, 0) scale(1) rotate(${st.tilt}deg)`, clipPath: "inset(0 0 0 0)", offset: 1 },
      ], { duration: 760, easing: "cubic-bezier(.3,.8,.3,1)", fill: "both" }));
    }
    return wrap;
  }
  function closePoster(now) {
    if (!pcur) return;
    const { wrap, sheet, from, tilt } = pcur;
    pcur = null;
    if (now || reduced() || !sheet.animate) { wrap.remove(); return; }
    wrap.classList.add("closing");
    const r = sheet.getBoundingClientRect();
    const dx = from ? from.x + from.w / 2 - (r.left + r.width / 2) : 0, dy = from ? from.y + from.h / 2 - (r.top + r.height / 2) : 30;
    const s0 = from ? Math.max(0.05, Math.min(0.3, from.w / r.width)) : 0.3;
    // 下から巻き上げて小さくなり、壁に戻る
    const a = sheet.animate([
      { transform: `translate(0,0) scale(1) rotate(${tilt}deg)`, clipPath: "inset(0 0 0 0)" },
      { transform: `translate(0, -10px) scale(.9) rotate(4deg)`, clipPath: "inset(0 0 70% 0)", offset: 0.45 },
      { transform: `translate(${dx}px, ${dy}px) scale(${s0}) rotate(0deg)`, clipPath: "inset(0 0 92% 0)", opacity: 0.6 },
    ], { duration: 480, easing: "cubic-bezier(.6,0,.6,1)", fill: "forwards" });
    a.onfinish = () => wrap.remove();
    setTimeout(() => wrap.remove(), 700);
  }

  // 画面のどこかを押すと先へ（1回目: 札まで、2回目: 終わる）。押したもの（床など）は、そのまま動く（049 と同じ）
  doc.addEventListener("pointerdown", () => { if (alive()) tap(); }, { capture: true, passive: true });

  // ---------------------------------------------------------------- 効果音のボタン（右上のメニュー）
  function wireSound() {
    const b = doc.getElementById("school-sound");
    if (!b || b._wired) return;
    b._wired = true;
    // メニューの行は、見出しにだけ絵文字（指示書 131）
    const label = () => { b.textContent = `効果音: ${soundOn() ? "入" : "切"}`; b.setAttribute("aria-pressed", soundOn() ? "true" : "false"); };
    label();
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      store.set(SOUND_KEY, soundOn() ? "0" : "1");
      label();
      if (soundOn()) tone(SND.doc);
    });
  }
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", wireSound); else wireSound();

  window.Find = {
    show, busy, sound, soundOn, tap, end, _clear() { queue.length = 0; end(); },
    poster, closePoster, posterOpen: () => !!pcur, posterBook, posterKey: POSTER_KEY,
    // 確かめ用
    _state: () => (cur ? { kind: cur.o.kind, phase: cur.phase, motion: cur.motion, text: textOf(cur.o), queue: queue.length } : { kind: null, phase: 0, queue: queue.length }),
    _motions: () => Object.keys(MOTIONS),
    _assigned: () => (MOT ? { ...MOT } : null),
  };
})();
