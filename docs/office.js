// 校長室（指示書 074）: 画面いっぱいの部屋。することは1つ、座って校長の話を聞く。話しながら、おすすめのアルバムが次々出てくる。
// 校長は後ろ姿だけ（顔は見せない）。話の place に合わせて、窓・ギター・エレピ・オルガン・レコードの棚の前へ歩いて移る。
// 話は自動で進み、「次へ」のボタンはない。会話の窓を押すとすぐ次へ。右下に「止める／続ける」と「1つ戻る」。
// 文は docs/data/principal_stories.json（話とアルバム）、principal_talk.json（今までの話と名言への言葉）、principal.json（お礼と気分の言葉）。
// 文はここで作らない・変えない。どこまで聞いたかは localStorage の "office.v1"（日記とお礼は principal.js の "principal.v1"）。
(function () {
  "use strict";
  const KEY = "office.v1";
  const doc = document;
  const MOOD_WAIT = 12000; // 気分の質問に答えないとき、先へ進むまで
  const TYPE_MS = 35; // 1文字が出る間
  const DWELL_MIN = 2500, DWELL_PER = 80; // 吹き出しを出しておく時間: 文字がすべて出てから max(2.5秒, 1文字 80ミリ秒)
  const PLACES = ["window", "guitar", "epiano", "organ", "shelf"];

  // ---------------------------------------------------------------- 記録
  // heard: 聞き終えた話（古い順）、cur: 途中の話 { talk, step }、count: 聞き終えた話の数（2つにつき1回、今までの話か名言をはさむ）
  // extra: はさんだ数（今までの話と名言を交互に）、chats / quotes: はさんだもの（古い順）、places: 直前の話の居場所（同じ所が3回続かない）
  // shown: 紹介したアルバム [{ k, at }]（おすすめの棚）、kept: 棚に入れたもの、moodDay: 気分を聞いた日、visits: 入った回数
  const blank = () => ({ heard: [], cur: null, count: 0, extra: 0, chats: [], quotes: [], places: [], shown: [], kept: [], moodDay: "", visits: 0 });
  let mem = blank();
  function load() {
    mem = blank();
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || "null");
      if (!v || typeof v !== "object") return;
      for (const k of ["heard", "chats", "quotes", "places", "kept"]) if (Array.isArray(v[k])) mem[k] = v[k].filter((x) => typeof x === "string");
      if (Array.isArray(v.shown)) mem.shown = v.shown.filter((x) => x && typeof x.k === "string").map((x) => ({ k: x.k, at: +x.at || 0 }));
      for (const k of ["count", "extra", "visits"]) if (Number.isFinite(+v[k])) mem[k] = Math.max(0, +v[k] | 0);
      if (typeof v.moodDay === "string") mem.moodDay = v.moodDay;
      if (v.cur && typeof v.cur.talk === "string" && Number.isFinite(+v.cur.step)) mem.cur = { talk: v.cur.talk, step: Math.max(0, +v.cur.step | 0) };
      for (const k of Object.keys(v)) if (!(k in mem)) mem[k] = v[k]; // 知らない項目も消さずに残す
    } catch (_) { /* 読めなくても、その場では聞ける */ }
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch (_) { /* 書けなくても、その場では聞ける */ } }
  load();

  // ---------------------------------------------------------------- データ
  let S = null, TALK = null, QUOTES = [], JK = {}, loading = null;
  const get = (u) => fetch(u, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  function loadData() {
    if (!loading) {
      loading = Promise.all([get("data/principal_stories.json"), get("data/principal_talk.json"), get("data/quotes.json"), get("data/principal_jackets.json"),
        window.Principal && window.Principal.whenReady ? window.Principal.whenReady() : null]).then(([s, t, q, j]) => {
        S = s && Array.isArray(s.talks) ? s : null;
        TALK = t || {};
        QUOTES = Array.isArray(q) ? q : q && Array.isArray(q.quotes) ? q.quotes : [];
        JK = j && typeof j === "object" ? j : {};
        return S;
      });
    }
    return loading;
  }
  const P = () => (window.Principal && window.Principal.data && window.Principal.data()) || {};
  const albumKey = (a) => `${a.artist_id || a.artist}::${a.title}`;
  const allAlbums = () => (S ? S.talks.flatMap((t) => (t.albums || []).map((a) => ({ ...a, talk: t.id }))) : []);
  const albumByKey = (k) => allAlbums().find((a) => albumKey(a) === k) || null;
  const lines = (x) => [].concat(x || []).filter((l) => typeof l === "string" && l);
  const quoteOf = (c) => QUOTES.find((q) => q.text === c.text) || null;
  // 名言への言葉は、名言の原文が合い、言葉があるものだけ
  const liveComments = () => ((TALK && TALK.comments) || []).filter((c) => c && c.text && Array.isArray(c.say) && c.say.length && quoteOf(c));
  // 今までの話（principal_talk.json の chats）。なくなる機能（1曲教える、部屋の貼り物など）に触れる話は使わない（どれもなかった。指示書 074 の報告）
  const SKIP_CHATS = new Set([]);
  const liveChats = () => ((TALK && TALK.chats) || []).filter((c) => c && c.id && !SKIP_CHATS.has(c.id) && lines(c.lines).length);
  const today = () => (window.Principal && window.Principal.today ? window.Principal.today() : new Date().toISOString().slice(0, 10));
  const pick1 = (list) => list[Math.floor(Math.random() * list.length)];
  function shuffled(list) { const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  // ---------------------------------------------------------------- 話の順番
  // 吹き出し1つ（beat）: { text, place, card?: { kind: "album", a } | { kind: "quote", c }, talk?, step?, last?, ask? }
  // 話の吹き出しを順に並べる（話の文 → その話のアルバムを順に）
  function talkBeats(t) {
    const out = [];
    for (const l of lines(t.lines)) out.push({ text: l, place: t.place });
    for (const a of t.albums || []) for (const l of lines(a.say)) out.push({ text: l, place: t.place, card: { kind: "album", a: { ...a, talk: t.id } } });
    out.forEach((b, i) => { b.talk = t.id; b.step = i; b.last = i === out.length - 1; });
    return out;
  }
  // 次の話: 初めての人は1番目から。そのあとは、まだ聞いていない話から順番を混ぜて、同じ居場所が3回続かないように。全部聞いたら古く聞いたものから
  function nextTalk() {
    const all = S.talks;
    if (!mem.heard.length && !mem.count) return { t: all[0], end: false };
    const notHeard = all.filter((t) => !mem.heard.includes(t.id));
    const end = !notHeard.length;
    const cand = end ? mem.heard.map((id) => all.find((t) => t.id === id)).filter(Boolean) : shuffled(notHeard);
    const p = mem.places.slice(-2);
    const ok = (t) => !(p.length === 2 && p[0] === t.place && p[1] === t.place);
    const recent = new Set(mem.heard.slice(-3));
    const t = cand.find((x) => ok(x) && !(end && recent.has(x.id))) || cand.find(ok) || cand[0];
    return { t, end };
  }
  function markHeard(id) {
    const t = S.talks.find((x) => x.id === id);
    mem.heard = mem.heard.filter((x) => x !== id).concat(id);
    mem.places = mem.places.concat(t ? t.place : "").slice(-2);
    mem.count += 1;
    if (mem.cur && mem.cur.talk === id) mem.cur = null;
    save();
  }
  // 2つにつき1回はさむもの（今までの話と名言を交互に。片方がなければ、もう片方）
  function extraBeats(place) {
    const chats = liveChats(), comments = liveComments();
    const wantChat = mem.extra % 2 === 0;
    mem.extra += 1;
    const useChat = (wantChat && chats.length) || !comments.length;
    if (useChat && chats.length) {
      let left = chats.filter((c) => !mem.chats.includes(c.id));
      if (!left.length) { mem.chats = []; left = chats; }
      const c = left[0];
      mem.chats = mem.chats.concat(c.id);
      save();
      return lines(c.lines).map((l) => ({ text: l, place: PLACES.includes(c.place) ? c.place : place, extra: `chat:${c.id}` }));
    }
    if (comments.length) {
      let left = comments.filter((c) => !mem.quotes.includes(c.text));
      if (!left.length) { mem.quotes = []; left = comments; }
      const c = pick1(left);
      mem.quotes = mem.quotes.concat(c.text).slice(-400);
      save();
      return lines(c.say).map((l) => ({ text: l, place, card: { kind: "quote", c }, extra: "quote" }));
    }
    return [];
  }

  // ---------------------------------------------------------------- 進め方
  const E = { tl: [], ix: -1, phase: "open", paused: false, typed: 0, done: false, wait: 0, last: 0, timer: 0, place: "window", shownAt: 0 };
  const reduce = () => !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  // 次の吹き出しの束を作る
  function extend() {
    const H = (S && S.hello) || {};
    if (E.phase === "open") {
      const out = [];
      // いちばん最初に1回だけ、今までのお礼（principal.json の thanks）
      if (window.Principal && !window.Principal.thanked()) for (const l of lines(P().thanks)) out.push({ text: l, place: "window", thanks: true });
      if (out.length) out[out.length - 1].thanksEnd = true;
      // お礼を言ったあとは、同じあいさつ（よく来たね・ありがとう）をくり返さず、最後の1つだけ
      if (!mem.visits) for (const l of lines(H.first).slice(out.length ? -1 : 0)) out.push({ text: l, place: "window" });
      else { const l = pick1(lines(H.again)); if (l) out.push({ text: l, place: "window" }); }
      mem.visits += 1;
      save();
      E.phase = "talk";
      if (out.length) return out;
    }
    if (E.phase === "talk") {
      E.phase = "after";
      // 途中の話があれば、その続きから
      const cur = mem.cur && S.talks.find((t) => t.id === mem.cur.talk);
      if (cur) { const b = talkBeats(cur); const from = Math.min(mem.cur.step, b.length - 1); return b.slice(from); }
      const { t, end } = nextTalk();
      const b = talkBeats(t);
      if (end && !E.endSaid) { E.endSaid = true; const l = lines(H.end); if (l.length) return l.map((x) => ({ text: x, place: "window" })).concat(b); }
      return b;
    }
    if (E.phase === "after") {
      E.phase = "bridge";
      // 1日1回、最初の話が終わったところで、今日の気分
      if (mem.moodDay !== today() && H.mood_ask && (P().moods || []).length) return [{ text: H.mood_ask, place: E.place, ask: true }];
    }
    E.phase = "talk";
    const ex = mem.count > 0 && mem.count % 2 === 0 && !E.extraAt.has(mem.count) ? (E.extraAt.add(mem.count), extraBeats(E.place)) : [];
    if (ex.length) return ex;
    const br = pick1(lines(H.bridge));
    return br ? [{ text: br, place: E.place }] : extend();
  }
  E.extraAt = new Set();
  E.marked = new Set();

  // 気分に答えた／答えなかった: そのあとの吹き出しを、今の吹き出しのすぐあとに差し込む
  function moodAnswer(mood) {
    const H = S.hello || {};
    mem.moodDay = today();
    save();
    const shown = new Set(mem.shown.map((x) => x.k));
    const all = allAlbums();
    const fits = mood ? all.filter((a) => (a.moods || []).includes(mood)) : all;
    const fresh = fits.filter((a) => !shown.has(albumKey(a)));
    const a = pick1(fresh.length ? fresh : fits.length ? fits : all);
    const out = [];
    const say = mood ? (H.mood_say || {})[mood] : H.mood_skip;
    if (say) out.push({ text: say, place: E.place, moodReply: true });
    if (a) for (const l of lines(a.say)) out.push({ text: l, place: E.place, card: { kind: "album", a } });
    if (mood && a && window.Principal) window.Principal.addDiary({ title: a.title, artist: a.ja || a.artist, artistId: a.artist_id || "", mood, why: "校長のおすすめ", kind: "album" });
    E.tl.splice(E.ix + 1, 0, ...out);
    E.tl[E.ix].answered = mood || "";
    go(E.ix + 1);
  }

  // 吹き出しを出す
  function go(i) {
    if (!ui) return;
    while (i >= E.tl.length) { const more = extend(); if (!more || !more.length) break; E.tl.push(...more); }
    if (i >= E.tl.length) return;
    // 話の最後の吹き出しを読み終えたら、聞き終えた印
    const prev = E.tl[E.ix];
    if (prev && i > E.ix && prev.last && prev.talk && !E.marked.has(prev.talk)) { E.marked.add(prev.talk); markHeard(prev.talk); }
    if (prev && i > E.ix && prev.thanksEnd && window.Principal) window.Principal.setThanked();
    E.ix = Math.max(0, i);
    const b = E.tl[E.ix];
    if (b.talk && !b.last) { mem.cur = { talk: b.talk, step: b.step }; save(); }
    if (b.place) setPlace(b.place);
    E.typed = reduce() ? b.text.length : 0;
    E.wait = 0;
    E.shownAt = performance.now();
    if (b.card && b.card.kind === "album") remember(b.card.a);
    renderBeat(b);
  }
  function next() { if (E.tl[E.ix] && E.tl[E.ix].ask && E.tl[E.ix].answered === undefined) return; go(E.ix + 1); }
  function back() { if (E.ix > 0) go(E.ix - 1); }
  function remember(a) {
    const k = albumKey(a);
    mem.shown = mem.shown.filter((x) => x.k !== k).concat({ k, at: Date.now() });
    save();
  }
  // 自動で止まるとき: 止めた、ほかのタブを見ている、別の窓（ノート・持ち物・生徒手帳・おすすめの棚など）が開いている
  function blocked() {
    if (E.paused || doc.hidden) return true;
    if (ui && ui.shelf && !ui.shelf.hidden) return true;
    if (window.Mystery && window.Mystery.isOpen && window.Mystery.isOpen()) return true;
    const hb = doc.getElementById("handbook");
    if (hb && !hb.hidden) return true;
    const ip = doc.querySelector(".items-panel");
    if (ip && !ip.hidden) return true;
    if (window.Find && window.Find._state && window.Find._state().kind) return true; // 見つけたときの見せ場
    return false;
  }
  function tick() {
    if (!ui || !ui.root.isConnected || ui.root.hidden) return;
    const now = performance.now();
    const dt = Math.min(250, now - (E.last || now)) * (+window.__officeSpeed || 1); // 確認では早送りしてよい（指示書 074）
    E.last = now;
    const b = E.tl[E.ix];
    if (!b) return;
    const stop = blocked();
    if (ui.root.classList.contains("paused") !== stop) ui.root.classList.toggle("paused", stop);
    if (stop) return;
    if (E.typed < b.text.length) {
      E.typeAcc = (E.typeAcc || 0) + dt;
      const n = Math.floor(E.typeAcc / TYPE_MS);
      if (n > 0) { E.typeAcc -= n * TYPE_MS; E.typed = Math.min(b.text.length, E.typed + n); ui.text.textContent = b.text.slice(0, E.typed); }
      return;
    }
    E.wait += dt;
    if (b.ask && b.answered === undefined) {
      const left = Math.max(0, MOOD_WAIT - E.wait);
      if (ui.askBar) ui.askBar.style.width = `${(left / MOOD_WAIT) * 100}%`;
      if (left <= 0) moodAnswer("");
      return;
    }
    if (E.wait >= Math.max(DWELL_MIN, b.text.length * DWELL_PER)) next();
  }

  // ---------------------------------------------------------------- 画面
  const el = (tag, cls, text) => { const x = doc.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; };
  const btn = (label, cls, fn) => { const b = el("button", cls, label); b.type = "button"; b.addEventListener("click", (e) => { e.stopPropagation(); fn(e); }); return b; };
  let ui = null, ctx = { nodes: () => [], name: (n) => n.name, board: null, back: null, face: null };
  const nodeOf = (id) => (id ? (ctx.nodes() || []).find((n) => n.id === id || (n.alt || []).includes(id)) || null : null);
  const listenURL = (a) => `https://music.youtube.com/search?q=${encodeURIComponent(`${a.artist} ${a.title}`)}`;
  function build() {
    const root = doc.getElementById("office");
    root.replaceChildren();
    const head = el("header", "ofc-head");
    const backBtn = btn("← 戻る", "chip ofc-back", () => leave());
    head.append(backBtn, el("h1", "ofc-title", "校長室"));
    const stage = el("div", "ofc-stage");
    const cv = el("canvas", "ofc-room");
    cv.setAttribute("aria-hidden", "true");
    const shelfBtn = btn("", "ofc-shelf-hit", () => openShelf());
    shelfBtn.setAttribute("aria-label", "おすすめの棚（これまでに紹介されたアルバム）");
    shelfBtn.title = "おすすめの棚";
    const card = el("div", "ofc-card empty");
    card.setAttribute("aria-live", "off");
    const roombox = el("div", "ofc-roombox");
    roombox.append(cv, shelfBtn);
    stage.append(roombox, card);
    const talk = el("div", "ofc-talk");
    talk.setAttribute("role", "group");
    talk.setAttribute("aria-label", "校長の話（押すと次へ）");
    const tag = el("b", "ofc-tag", "校長 raijyo");
    const text = el("p", "ofc-text");
    const live = el("p", "ofc-live");
    live.setAttribute("aria-live", "polite");
    const ctl = el("div", "ofc-ctl");
    const pause = btn("止める", "ofc-pause", () => { E.paused = !E.paused; pause.textContent = E.paused ? "続ける" : "止める"; pause.setAttribute("aria-pressed", E.paused ? "true" : "false"); });
    pause.setAttribute("aria-pressed", "false");
    const prev = btn("1つ戻る", "ofc-prev", () => back());
    ctl.append(prev, pause);
    const top = el("div", "ofc-talk-top");
    top.append(tag, ctl);
    talk.append(top, text, live);
    talk.addEventListener("click", () => next());
    const shelf = el("div", "ofc-shelf has-x");
    shelf.hidden = true;
    shelf.setAttribute("role", "dialog");
    shelf.setAttribute("aria-label", "おすすめの棚");
    shelf.addEventListener("keydown", (e) => { if (e.key === "Escape") closeShelf(); });
    root.append(head, stage, talk, shelf);
    ui = { root, stage, cv, card, talk, text, live, pause, prev, shelf, shelfBtn, backBtn, onlyKept: false };
    window.addEventListener("resize", layout);
    layout();
  }
  // 吹き出しを画面に
  function renderBeat(b) {
    ui.text.textContent = b.text.slice(0, E.typed);
    ui.live.textContent = b.text; // 読み上げは、1つの吹き出しにつき1回
    ui.askBar = null;
    ui.talk.classList.toggle("asking", !!b.ask);
    if (b.ask && b.answered === undefined) {
      const chips = el("div", "ofc-moods");
      for (const m of P().moods || []) chips.append(btn(m, "ofc-mood", () => { if (E.tl[E.ix] === b && b.answered === undefined) moodAnswer(m); }));
      const bar = el("div", "ofc-askbar");
      const fill = el("i");
      bar.append(fill);
      // 気分の札は、ジャケットの札と同じ場所に出す（会話の窓に足すと、スマホで窓が画面の下へはみ出す）
      ui.card.dataset.key = "ask";
      ui.card.className = "ofc-card ask";
      ui.card.replaceChildren(chips, bar);
      ui.askBar = fill;
    } else renderCard(b.card || null);
    ui.prev.disabled = E.ix <= 0;
  }
  // ジャケットの札（アルバム）か、名言の札
  function renderCard(c) {
    const card = ui.card;
    const key = c ? (c.kind === "album" ? `a:${albumKey(c.a)}` : `q:${c.c.text}`) : "";
    if (card.dataset.key === key) return;
    card.dataset.key = key;
    card.replaceChildren();
    card.className = `ofc-card${c ? ` ${c.kind}` : " empty"}`;
    if (!c) return;
    if (c.kind === "quote") {
      const q = quoteOf(c.c) || {}, n = nodeOf(c.c.artist_id);
      const who = el("div", "ofc-q-who");
      if (n && ctx.face) { const im = ctx.face(n, 40); if (im) who.append(im); }
      who.append(el("b", "", n ? ctx.name(n) : q.name || ""));
      card.append(who);
      if (q.ja) card.append(el("p", "ofc-q-ja", `「${q.ja}」`));
      card.append(el("p", "ofc-q-en", q.text || c.c.text));
      const src = [q.where, q.date].filter(Boolean).join("、");
      if (q.url && /^https:\/\//.test(q.url)) { const a = el("a", "ofc-q-src", `出典: ${src || "出典"} ↗`); a.href = q.url; a.target = "_blank"; a.rel = "noopener"; card.append(a); }
      else if (src) card.append(el("small", "ofc-q-src", `出典: ${src}`));
      return;
    }
    const a = c.a;
    card.dataset.album = albumKey(a);
    card.append(jacket(a));
    const info = el("div", "ofc-info");
    const line = el("div", "ofc-a-line");
    line.append(el("b", "ofc-a-title", a.title), el("span", "ofc-a-artist", a.ja || a.artist), el("small", "ofc-a-year", a.year ? `${a.year}年` : ""));
    info.append(line);
    info.append(albumActs(a));
    card.append(info);
  }
  function albumActs(a) {
    const acts = el("div", "ofc-acts");
    const l = el("a", "ofc-listen", "▶ 聴く");
    l.href = listenURL(a); l.target = "_blank"; l.rel = "noopener";
    acts.append(l);
    const n = nodeOf(a.artist_id);
    if (n && ctx.board) acts.append(btn("黒板で見る", "ofc-board", () => { ctx.board(n.id); }));
    const k = albumKey(a);
    const keep = btn(mem.kept.includes(k) ? "♥ 棚に入れた" : "♡ 棚に入れる", `ofc-keep${mem.kept.includes(k) ? " on" : ""}`, () => {
      const on = !mem.kept.includes(k);
      mem.kept = on ? mem.kept.concat(k) : mem.kept.filter((x) => x !== k);
      save();
      keep.textContent = on ? "♥ 棚に入れた" : "♡ 棚に入れる";
      keep.classList.toggle("on", on);
      keep.setAttribute("aria-pressed", on ? "true" : "false");
      if (ui.shelf && !ui.shelf.hidden) renderShelf();
    });
    keep.setAttribute("aria-pressed", mem.kept.includes(k) ? "true" : "false");
    acts.append(keep);
    return acts;
  }
  // ジャケット: 公式の埋め込みプレーヤーだけ（画像は写さない）。番号がまだない1枚は、題とアーティスト名を書いた手描き風のレコード袋
  function jacket(a) {
    const box = el("div", "ofc-jacket");
    const j = JK[albumKey(a)];
    const sleeve = el("div", "ofc-sleeve");
    sleeve.setAttribute("aria-hidden", "true");
    sleeve.append(el("b", "", a.title), el("span", "", a.artist));
    // 袋の色は題で決まる（毎回同じ）
    let h = 0; for (const ch of a.title) h = (h * 31 + ch.charCodeAt(0)) % 360;
    sleeve.style.setProperty("--hue", String(h));
    box.append(sleeve);
    if (j && /^[0-9A-Za-z]{22}$/.test(j.spotify || "")) {
      box.classList.add("player");
      const small = window.innerWidth < 700;
      const f = el("iframe", "ofc-player");
      f.src = `https://open.spotify.com/embed/album/${j.spotify}`;
      f.title = `Spotify のプレーヤー: ${a.title}`;
      f.loading = "lazy";
      f.setAttribute("allow", "clipboard-write; encrypted-media; fullscreen; picture-in-picture");
      f.width = "100%";
      f.height = small ? "80" : "152";
      f.addEventListener("load", () => box.classList.add("ready"));
      box.append(f);
    }
    return box;
  }
  // おすすめの棚: これまでに紹介された全部（新しい順）。棚に入れたものだけに絞れる
  function openShelf() {
    if (!ui) return;
    ui.shelf.hidden = false;
    renderShelf();
    const x = ui.shelf.querySelector(".pop-x");
    if (x) x.focus({ preventScroll: true });
  }
  function closeShelf() { if (ui) { ui.shelf.hidden = true; ui.shelfBtn.focus({ preventScroll: true }); } }
  function renderShelf() {
    const sh = ui.shelf;
    sh.replaceChildren();
    const head = el("div", "ofc-shelf-head");
    head.append(el("h2", "", "おすすめの棚"));
    const x = btn("×", "pop-x ofc-shelf-x", () => closeShelf());
    x.setAttribute("aria-label", "閉じる");
    head.append(x);
    const filt = btn(ui.onlyKept ? "全部を見る" : "♥ 棚に入れたものだけ", "chip ofc-shelf-filter", () => { ui.onlyKept = !ui.onlyKept; renderShelf(); });
    filt.setAttribute("aria-pressed", ui.onlyKept ? "true" : "false");
    sh.append(head, filt);
    const list = mem.shown.slice().sort((a, b) => b.at - a.at).map((x) => albumByKey(x.k)).filter(Boolean).filter((a) => !ui.onlyKept || mem.kept.includes(albumKey(a)));
    if (!list.length) sh.append(el("p", "ofc-shelf-none", ui.onlyKept ? "まだ棚に入れたものはない。紹介の札の「♡ 棚に入れる」で入る" : "まだない。校長の話を聞いていると、ここに並んでいく"));
    const ul = el("ul", "ofc-shelf-list");
    for (const a of list) {
      const li = el("li", "ofc-shelf-item");
      li.dataset.album = albumKey(a);
      li.append(el("b", "", a.title), el("span", "", `${a.ja || a.artist}${a.year ? `（${a.year}年）` : ""}`), albumActs(a));
      ul.append(li);
    }
    sh.append(ul);
  }

  // ---------------------------------------------------------------- 部屋の絵（ドット）
  // スマホの縦は 180×200、PC の横は 320×180 の点で描いて、画面に合わせて拡げる。壁に貼り物は並べない
  let LAY = null;
  function layout() {
    if (!ui) return;
    const tall = window.innerWidth < 700 || window.innerHeight > window.innerWidth * 1.1;
    ui.root.classList.toggle("tall", tall);
    LAY = tall ? LAYOUT.tall : LAYOUT.wide;
    if (ui.cv.width !== LAY.w || ui.cv.height !== LAY.h) { ui.cv.width = LAY.w; ui.cv.height = LAY.h; }
    // 棚の押せる所を、絵の中の棚に重ねる
    const s = LAY.shelf;
    Object.assign(ui.shelfBtn.style, { left: `${(s.x / LAY.w) * 100}%`, top: `${(s.y / LAY.h) * 100}%`, width: `${(s.w / LAY.w) * 100}%`, height: `${(s.h / LAY.h) * 100}%` });
    if (E.place) me.x = LAY.at[E.place];
    // 会話の窓は、いちばん長い吹き出しが入る高さにそろえる（話が変わっても部屋の絵が動かない）
    const w = ui.text.clientWidth;
    if (w && S && w !== ui.measuredW) {
      ui.measuredW = w;
      const longest = allTexts().reduce((a, b) => (b.length > a.length ? b : a), "");
      const m = el("p", "ofc-text");
      Object.assign(m.style, { position: "absolute", visibility: "hidden", width: `${w}px`, left: "-9999px", top: "0" });
      m.textContent = longest;
      ui.talk.append(m);
      // 名札の行・余白・枠の分を足す
      const cs = getComputedStyle(ui.talk), px = (v) => parseFloat(v) || 0;
      const chrome = px(cs.paddingTop) + px(cs.paddingBottom) + px(cs.borderTopWidth) + px(cs.borderBottomWidth);
      const top = ui.talk.querySelector(".ofc-talk-top");
      const need = Math.ceil(chrome + (top ? top.offsetHeight : 0) + px(getComputedStyle(ui.text).marginTop) + m.offsetHeight + 4);
      m.remove();
      ui.root.style.setProperty("--talk-h", `${need}px`);
    }
  }
  function allTexts() {
    const H = (S && S.hello) || {};
    const out = [...lines(H.first), ...lines(H.again), ...lines(H.bridge), ...lines(H.end), ...lines(H.mood_ask), ...lines(H.mood_skip), ...Object.values(H.mood_say || {}), ...lines(P().thanks)];
    for (const t of (S && S.talks) || []) { out.push(...lines(t.lines)); for (const a of t.albums || []) out.push(...lines(a.say)); }
    for (const c of liveChats()) out.push(...lines(c.lines));
    for (const c of liveComments()) out.push(...lines(c.say));
    return out;
  }
  const LAYOUT = {
    wide: { w: 320, h: 180, floor: 136, shelf: { x: 6, y: 52, w: 48, h: 84 }, player: { x: 58, y: 112 }, organ: { x: 106, y: 100 }, leslie: { x: 137, y: 98 }, window: { x: 152, y: 14, w: 64, h: 62 },
      guitar: { x: 222, y: 70 }, amp: { x: 232, y: 112 }, epiano: { x: 258, y: 112 }, chair: { x: 150, y: 150 },
      at: { window: 184, guitar: 204, epiano: 274, organ: 107, shelf: 40 } },
    tall: { w: 180, h: 200, floor: 150, shelf: { x: 3, y: 62, w: 34, h: 88 }, player: { x: 7, y: 55, top: true }, organ: { x: 58, y: 116 }, leslie: { x: 98, y: 114 }, window: { x: 62, y: 10, w: 56, h: 50 },
      guitar: { x: 118, y: 86 }, amp: { x: 126, y: 128 }, epiano: { x: 142, y: 128 }, chair: { x: 78, y: 170 },
      at: { window: 90, guitar: 108, epiano: 158, organ: 59, shelf: 26 } },
  };
  const me = { x: 182, tx: 182, step: 0, sit: false };
  function setPlace(p) {
    if (!PLACES.includes(p)) p = "window";
    E.place = p;
    if (!LAY) return;
    me.tx = LAY.at[p];
    if (reduce()) me.x = me.tx; // 動きを減らす設定のときは、歩かずに切り替える
  }
  const LOOK = { suit: "#2e3444", suitHi: "#3e4658", shirt: "#e8e4d8", hair: "#2a2420", skin: "#d8a880", shoe: "#1a1a1a" };
  function draw(t) {
    const cv = ui.cv, g = cv.getContext("2d");
    if (!g || !LAY) return;
    const L = LAY, W = L.w, Hh = L.h, F = L.floor;
    const R = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
    const still = reduce();
    const album = !!(E.tl[E.ix] && E.tl[E.ix].card && E.tl[E.ix].card.kind === "album");
    // 壁と床（夜の部屋。スタンドの明かり）
    R(0, 0, W, F, "#3a2e48"); for (let x = 0; x < W; x += 24) R(x, 0, 1, F, "#43365a");
    R(0, F - 3, W, 3, "#241a30");
    R(0, F, W, Hh - F, "#6a3e22"); for (let y = F + 8; y < Hh; y += 10) R(0, y, W, 1, "#5a3218");
    // 夜の窓
    const w = L.window;
    R(w.x - 3, w.y - 3, w.w + 6, w.h + 7, "#2a1a10");
    R(w.x, w.y, w.w, w.h, "#0e1634"); R(w.x, w.y + w.h * 0.5, w.w, w.h * 0.5, "#16204a");
    for (let k = 0; k < 14; k++) { const sx = (k * 37) % (w.w - 2), sy = (k * 23) % Math.round(w.h * 0.6); if (still || Math.floor(t / 700 + k) % 5) R(w.x + 1 + sx, w.y + 1 + sy, 1, 1, "#fff6c8"); }
    R(w.x + w.w - 14, w.y + 6, 7, 7, "#f2eec0"); R(w.x + w.w - 12, w.y + 6, 5, 5, "#0e1634"); // 三日月
    R(w.x, w.y + w.h - 8, w.w, 8, "#0a1020"); for (let k = 0; k < 4; k++) R(w.x + 4 + k * (w.w / 4), w.y + w.h - 12, 3, 4, "#0a1020"); // 遠くの街の影
    for (let k = 0; k < 5; k++) R(w.x + 6 + k * (w.w / 5), w.y + w.h - 6, 1, 1, "#f0c060");
    R(w.x + w.w / 2 - 1, w.y, 2, w.h, "#2a1a10"); R(w.x, w.y + w.h * 0.48, w.w, 2, "#2a1a10");
    // レコードの棚（押すと「おすすめの棚」）
    const s = L.shelf;
    R(s.x, s.y, s.w, s.h, "#5a3418"); R(s.x + 2, s.y + 2, s.w - 4, s.h - 4, "#3e220e");
    const rows = Math.floor((s.h - 4) / 20);
    const COL = ["#c0392b", "#2d6a9a", "#e2b84a", "#3a9a4a", "#8a4ab0", "#d87a2a", "#e8e4d8", "#1a1a1a"];
    for (let r = 0; r < rows; r++) {
      const y = s.y + 4 + r * 20;
      R(s.x + 2, y + 17, s.w - 4, 2, "#5a3418");
      for (let k = 0; k * 3 + 4 < s.w - 6; k++) R(s.x + 4 + k * 3, y + 2 + ((k * 7 + r) % 3), 2, 15 - ((k * 7 + r) % 3), COL[(k * 5 + r * 3) % COL.length]);
    }
    // プレーヤー（アルバムの紹介のあいだ、盤が回り、針が下りる）
    const p = L.player;
    if (!p.top) { R(p.x - 2, p.y + 6, 30, F - p.y - 6, "#4a2a14"); R(p.x - 2, p.y + 4, 30, 3, "#6a3e22"); } // スマホの縦は幅がないので、棚の上に置く
    R(p.x, p.y - 4, 26, 9, "#2a2a2a"); R(p.x + 1, p.y - 3, 24, 7, "#3a3a3a");
    g.fillStyle = "#111"; g.beginPath(); g.ellipse(p.x + 11, p.y, 9, 3, 0, 0, Math.PI * 2); g.fill();
    if (album) { const k = still ? 0 : Math.floor(t / 120) % 4; R(p.x + 5 + k * 2, p.y - 1, 2, 1, "#c0392b"); R(p.x + 10, p.y, 3, 1, "#e2b84a"); }
    else R(p.x + 10, p.y - 1, 3, 2, "#e2b84a");
    R(p.x + 22, p.y - 6, 2, 3, "#bbb"); // 針の腕
    if (album) R(p.x + 15, p.y - 4, 8, 1, "#ddd"); else R(p.x + 22, p.y - 9, 1, 6, "#ddd");
    // ハモンド型のオルガンと回転スピーカーの箱
    const o = L.organ;
    R(o.x - 18, o.y, 38, F - o.y, "#7a4220"); R(o.x - 18, o.y, 38, 4, "#9a5a2a"); R(o.x - 16, o.y + 4, 34, 3, "#f4f1e6"); R(o.x - 16, o.y + 8, 34, 3, "#f4f1e6");
    for (let k = 0; k < 11; k++) { R(o.x - 15 + k * 3, o.y + 4, 1, 3, "#222"); R(o.x - 15 + k * 3, o.y + 8, 1, 3, "#222"); }
    for (let k = 0; k < 9; k++) R(o.x - 14 + k * 4, o.y - 4, 2, 4, ["#7a1a1a", "#e8e4d8", "#1a1a1a"][k % 3]); // ドローバー
    R(o.x - 14, F - 6, 30, 2, "#3a2010"); // ペダル
    const l = L.leslie;
    R(l.x - 7, l.y, 16, F - l.y, "#6a3a1a"); R(l.x - 5, l.y + 4, 12, 10, "#2a1a10"); R(l.x - 5, l.y + 20, 12, 12, "#2a1a10");
    const spin = E.place === "organ" && !still;
    for (let k = 0; k < 3; k++) { const ph = spin ? (Math.floor(t / 90) + k) % 3 : k; R(l.x - 4 + ph * 4, l.y + 5, 2, 8, "#c9a24a"); R(l.x - 4 + ((ph + 1) % 3) * 4, l.y + 22, 2, 8, "#8a6a3a"); }
    // スタンドのエレキギターとアンプ
    const gt = L.guitar, am = L.amp;
    R(am.x - 10, am.y, 22, F - am.y, "#1d1d1d"); R(am.x - 8, am.y + 4, 18, F - am.y - 8, "#3a3a3a"); R(am.x - 9, am.y + 1, 20, 2, "#c9a24a");
    R(gt.x - 1, gt.y + 50, 2, F - gt.y - 50, "#555"); R(gt.x - 6, F - 2, 12, 2, "#555"); // スタンド
    R(gt.x - 1, gt.y, 2, 32, "#7a4a22"); R(gt.x - 2, gt.y - 4, 4, 5, "#2a1a10"); // ネックとヘッド
    R(gt.x - 7, gt.y + 30, 14, 10, "#b0302a"); R(gt.x - 6, gt.y + 40, 12, 12, "#c0392b"); R(gt.x - 3, gt.y + 34, 6, 2, "#e8e4d8"); R(gt.x - 3, gt.y + 44, 6, 2, "#e8e4d8");
    if (E.place === "guitar" && !still && Math.floor(t / 300) % 2) R(gt.x, gt.y + 4, 1, 40, "#f4e8b0"); // 弦が光る
    // エレクトリック・ピアノ
    const e = L.epiano;
    R(e.x, e.y + 10, 2, F - e.y - 10, "#555"); R(e.x + 30, e.y + 10, 2, F - e.y - 10, "#555");
    R(e.x - 2, e.y + 2, 36, 8, "#c8432e"); R(e.x, e.y + 4, 32, 4, "#f4f1e6"); for (let k = 0; k < 10; k++) R(e.x + 1 + k * 3, e.y + 4, 1, 2, "#222");
    if (E.place === "epiano" && !still) R(e.x + 1 + (Math.floor(t / 220) % 10) * 3, e.y + 6, 2, 2, "#e2b84a");
    // 君が座るいす（手前）
    const c = L.chair;
    R(c.x, c.y - 14, 22, 4, "#7a1f2a"); R(c.x, c.y - 10, 22, 6, "#5a1520"); R(c.x + 1, c.y - 4, 2, Math.min(14, Hh - c.y + 4), "#3a1a10"); R(c.x + 19, c.y - 4, 2, Math.min(14, Hh - c.y + 4), "#3a1a10");
    // 校長（後ろ姿。顔は見せない）
    const moving = Math.abs(me.tx - me.x) > 0.5;
    if (moving) { const d = Math.sign(me.tx - me.x) * Math.min(Math.abs(me.tx - me.x), 1.2); me.x += d; me.step = Math.floor(t / 140) % 2; } else me.x = me.tx;
    const sit = !moving && (E.place === "organ" || E.place === "epiano");
    figure(g, R, me.x, F + 10, sit, moving ? me.step : -1, t, still);
  }
  function figure(g, R, cx, base, sit, step, t, still) {
    const look = LOOK, talking = E.typed < ((E.tl[E.ix] && E.tl[E.ix].text) || "").length;
    const breath = still ? 0 : Math.round((Math.sin(t / (talking ? 520 : 1400)) + 1) * 0.5);
    const nod = still ? 0 : talking ? (Math.sin(t / 240) > 0.4 ? 1 : 0) : 0;
    const B = (x, y, w, h, c) => R(cx + x, base + y, w, h, c);
    const up = sit ? 8 : 0; // 座ると低くなる（鍵盤の前では背中のまま座る）
    if (sit) { B(-8, -10, 16, 3, "#4a2a14"); B(-7, -7, 2, 7, "#3a1a10"); B(5, -7, 2, 7, "#3a1a10"); B(-5, -13, 4, 3, look.suit); B(1, -13, 4, 3, look.suit); }
    else {
      const a = step === 0 ? 1 : step === 1 ? -1 : 0;
      B(-5, -2 + (a > 0 ? -1 : 0), 4, 2, look.shoe); B(1, -2 + (a < 0 ? -1 : 0), 4, 2, look.shoe);
      B(-5, -16, 4, 14 + (a > 0 ? -1 : 0), look.suit); B(1, -16, 4, 14 + (a < 0 ? -1 : 0), look.suit);
    }
    const y0 = -34 + up - breath;
    B(-7, y0, 14, 19 + breath - (sit ? 2 : 0), look.suit);
    B(-1, y0, 2, 16 + breath - (sit ? 2 : 0), look.suitHi);
    if (sit) { B(-8, y0 + 1, 2, 9, look.suit); B(6, y0 + 1, 2, 9, look.suit); } // 腕は前（鍵盤に）
    else { B(-8, y0 + 1, 2, 11, look.suit); B(6, y0 + 1, 2, 11, look.suit); B(-6, y0 + 12, 12, 2, look.suitHi); B(-3, y0 + 13, 6, 3, look.skin); B(-1, y0 + 13, 1, 3, "#b88860"); } // 後ろで組んだ手
    B(-3, y0 - 2, 6, 2, look.shirt);
    B(-2, y0 - 4, 4, 2, look.skin);
    B(-4 + nod, y0 - 11, 8, 8, look.hair); // 後ろ頭（顔は見せない）
    B(-5 + nod, y0 - 8, 1, 3, look.skin); B(4 + nod, y0 - 8, 1, 3, look.skin);
  }
  let anim = 0;
  function loop(t) {
    if (!ui || ui.root.hidden || !ui.root.isConnected) { anim = 0; return; }
    draw(t);
    anim = requestAnimationFrame(loop);
  }

  // ---------------------------------------------------------------- 入る・出る
  let tickT = 0;
  async function show() {
    for (const id of ["classroom", "hallway", "news", "lesson", "career", "music", "about"]) { const x = doc.getElementById(id); if (x) x.hidden = true; }
    if (window.School && window.School.hide) window.School.hide();
    if (window.Mystery && window.Mystery.isOpen && window.Mystery.isOpen()) window.Mystery.close();
    const root = doc.getElementById("office");
    root.hidden = false;
    doc.title = "校長室 — 音楽の学校";
    if (!ui || ui.root !== root || !root.children.length) build();
    layout();
    window.scrollTo(0, 0);
    await loadData();
    if (!S) { ui.text.textContent = "校長は留守のようだ（話を読み込めなかった）"; return; }
    ui.measuredW = 0;
    layout();
    // 入るたびに、あいさつから。途中の話があれば、その続き
    E.tl = []; E.ix = -1; E.phase = "open"; E.endSaid = false; E.extraAt = new Set(); E.marked = new Set(); E.paused = false; E.last = 0;
    ui.pause.textContent = "止める"; ui.pause.setAttribute("aria-pressed", "false");
    ui.card.dataset.key = "";
    E.place = "window"; me.x = me.tx = LAY.at.window;
    go(0);
    clearInterval(tickT);
    tickT = setInterval(tick, 100);
    if (!anim) anim = requestAnimationFrame(loop);
  }
  function hide() {
    const root = doc.getElementById("office");
    if (root) root.hidden = true;
    clearInterval(tickT);
    tickT = 0;
    if (ui) { ui.shelf.hidden = true; const f = ui.card.querySelector("iframe"); if (f) f.remove(); ui.card.dataset.key = ""; }
  }
  function leave() { if (ctx.back) ctx.back(); else location.hash = "#/"; }
  const shown = () => { const r = doc.getElementById("office"); return !!(r && !r.hidden); };

  window.Office = {
    init(c) { ctx = { ...ctx, ...c }; }, show, hide, shown,
    // 見つけたときの見せ場（072）は、今の吹き出しの字が出終わるまで待つ（出ている間は、話が止まる）
    talking: () => shown() && !!E.tl[E.ix] && E.typed < E.tl[E.ix].text.length && !blocked(),
    // 確認用（tests/ だけが使う）
    _state: () => ({ ix: E.ix, beat: E.tl[E.ix] ? { text: E.tl[E.ix].text, place: E.tl[E.ix].place, talk: E.tl[E.ix].talk || null, ask: !!E.tl[E.ix].ask, thanks: !!E.tl[E.ix].thanks, card: E.tl[E.ix].card ? E.tl[E.ix].card.kind : null, album: E.tl[E.ix].card && E.tl[E.ix].card.a ? albumKey(E.tl[E.ix].card.a) : null, extra: E.tl[E.ix].extra || null } : null, paused: E.paused, blocked: shown() && blocked(), place: E.place, x: me.x, typed: E.typed }),
    _mem: () => JSON.parse(JSON.stringify(mem)), _reload: () => load(), _next: () => next(), _skip: (ms) => { const t = (E.tl[E.ix] || {}).text || ""; E.wait += ms; E.typed = t.length; if (ui) ui.text.textContent = t; tick(); },
    _data: () => S, _key: albumKey, _skipChats: () => [...SKIP_CHATS],
    _jump(talkId, step = 0) { const t = S && S.talks.find((x) => x.id === talkId); if (!t) return false; E.tl.splice(E.ix + 1, 0, ...talkBeats(t).slice(step)); go(E.ix + 1); return true; },
  };
})();
