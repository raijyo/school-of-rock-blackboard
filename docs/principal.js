// 校長室（指示書 063）: 校長 raijyo（このサイトを作った人）と、「君にとって音楽とは何か」の問いかけ。
// 校長は窓の外を見て立ち、顔は最後まで見せない。初めて入ったときにお礼を言い、そのあと「君の1曲」を聞く。
// 同じ曲を別の日に聴くと、前の日の答えと並べる（書くまで前の答えは見せない）。壁には、考えの違う人たちの肖像画。
// 答えは localStorage の "principal.v1" だけに残す（どこにも送らない）。謎解きを最初からにしても消えない。
// mystery.js の校長室（renderOffice）が mount() を呼ぶ。データは docs/data/principal.json
(function () {
  "use strict";
  const KEY = "principal.v1";
  const MAX_SONGS = 5, HEARD_MAX = 60;
  const doc = document;
  let P = null;
  // lastVisit: 最後に来た日（7日ぶり以上なら back の一言）。chats / quotes: 聞き終わるまで同じ話・名言を出さないための記録（指示書 071）
  // diary: 気分の日記（1日1曲。{ date, title, artist, artistId, mood, why, kind }。指示書 071。kind が "album" ならアルバム、なければ曲）
  const blank = () => ({ thanked: false, songs: [], lastVisit: "", chats: [], quotes: [], diary: [] });
  let mem = blank();
  let todayOverride = null; // 確認用（日付を動かす）

  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || "null");
      if (v && typeof v === "object") {
        mem = blank();
        mem.thanked = !!v.thanked;
        if (typeof v.lastVisit === "string") mem.lastVisit = v.lastVisit;
        if (Array.isArray(v.chats)) mem.chats = v.chats.filter((x) => typeof x === "string");
        if (Array.isArray(v.quotes)) mem.quotes = v.quotes.filter((x) => typeof x === "string");
        if (Array.isArray(v.diary)) mem.diary = v.diary.filter((e) => e && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && typeof e.title === "string")
          .map((e) => ({ date: e.date, title: e.title, artist: String(e.artist || ""), artistId: String(e.artistId || ""), mood: String(e.mood || ""), why: String(e.why || ""), ...(e.kind === "album" ? { kind: "album" } : {}) }));
        for (const k of Object.keys(v)) if (!(k in mem)) mem[k] = v[k]; // 知らない項目も消さずに残す
        if (Array.isArray(v.songs)) mem.songs = v.songs.filter((s) => s && typeof s.title === "string").slice(0, MAX_SONGS)
          .map((s) => ({ id: String(s.id || Math.random().toString(36).slice(2)), title: s.title, artist: String(s.artist || ""), artistId: s.artistId || "",
            entries: (Array.isArray(s.entries) ? s.entries : []).filter((e) => e && /^\d{4}-\d{2}-\d{2}$/.test(e.date)).map((e) => ({ date: e.date, mood: String(e.mood || ""), heard: String(e.heard || "") })) }));
      }
    } catch (_) { /* 読めなくても、その場では使える */ }
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch (_) { /* 書けなくても、その場では使える */ } }
  load();
  const ready = fetch("data/principal.json", { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).then((j) => { P = j; return j; }).catch(() => null);

  // 見ている人の日付（その端末の時刻）
  function today() {
    if (todayOverride) return todayOverride;
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  const days = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
  // 暦の上で何か月たったか（日付がまだ前の日に届いていなければ、その月は数えない）
  const months = (a, b) => { const [y1, m1, d1] = a.split("-").map(Number), [y2, m2, d2] = b.split("-").map(Number); return (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0); };
  const jpDate = (s) => { const [y, m, d] = s.split("-").map(Number); return `${y}年${m}月${d}日`; };
  const last = (s) => s.entries[s.entries.length - 1] || null;
  const doneToday = (s) => !!(last(s) && last(s).date === today());
  const due = () => mem.songs.filter((s) => s.entries.length && !doneToday(s));

  const el = (tag, cls, text) => { const x = doc.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; };
  const btn = (label, cls, fn) => { const b = el("button", cls, label); b.type = "button"; b.addEventListener("click", (e) => { e.stopPropagation(); fn(e); }); return b; };
  const listenURL = (s) => `https://music.youtube.com/search?q=${encodeURIComponent(`${s.title} ${s.artist}`.trim())}`;
  // 曲は「」、アルバムは『』と「アルバム」（指示書 071 の質問1への回答: 曲のない人は代表アルバム）
  const isAlbum = (e) => !!e && e.kind === "album";
  const songText = (e) => (isAlbum(e) ? `アルバム『${e.title}』` : `「${e.title}」`) + (e.artist ? ` ${e.artist}` : "");

  // ---------------------------------------------------------------- 部屋の絵（窓の前に、背を向けて立つ校長）
  // 顔は描かない（窓ガラスにも映さない）。ときどき頭が少し動き、肩が息で上下する。動きを減らす設定では止める
  const reduce = () => window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function partOfDay() {
    const h = todayOverride && window.__principalHour != null ? window.__principalHour : new Date().getHours();
    return h >= 5 && h < 10 ? "morning" : h >= 10 && h < 16 ? "noon" : h >= 16 && h < 19 ? "evening" : "night";
  }
  const SKY = {
    morning: ["#f7c9a0", "#f3dcb8", "#cfe3f0"], noon: ["#6aa8e0", "#8cc0ec", "#b4d8f4"],
    evening: ["#e8743a", "#f0a050", "#f6c878"], night: ["#0c1430", "#16204a", "#22305e"],
  };
  const LOOK = { suit: "#2e3444", suitHi: "#3e4658", shirt: "#e8e4d8", hair: "#2a2420", skin: "#d8a880", shoe: "#1a1a1a" };
  function draw(cv, t) {
    const g = cv.getContext("2d");
    if (!g) return;
    const R = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
    const look = { ...LOOK, ...((ui && ui.look) || {}) };
    const part = partOfDay();
    // スマホでは、窓と校長のところだけを切り出して大きく見せる（組んだ手が分かるように）
    g.setTransform(1, 0, 0, 1, -(ui && ui.crop || 0), 0);
    // 壁と床
    R(0, 0, 480, 150, "#4a3a5a"); for (let x = 0; x < 480; x += 40) R(x, 0, 2, 150, "#54446a");
    R(0, 150, 480, 50, "#7a4a2a"); for (let y = 160; y < 200; y += 12) R(0, y, 480, 2, "#6a3e22"); R(0, 146, 480, 4, "#2a1f34");
    // 大きな窓（校庭と空）
    const wx = 250, wy = 12, ww = 190, wh = 116;
    R(wx - 6, wy - 6, ww + 12, wh + 14, "#2e1a10");
    const sky = SKY[part];
    for (let k = 0; k < 3; k++) R(wx, wy + (k * wh * 0.6) / 3, ww, (wh * 0.6) / 3 + 1, sky[k]);
    if (part === "night") { for (let k = 0; k < 22; k++) { const sx = (k * 53) % ww, sy = (k * 29) % Math.round(wh * 0.55); if (reduce() || Math.floor(t / 600 + k) % 5) R(wx + sx, wy + 2 + sy, 2, 2, "#fff8d0"); } R(wx + 150, wy + 10, 10, 10, "#f4f1c8"); }
    else R(wx + (part === "morning" ? 24 : part === "evening" ? 140 : 90), wy + (part === "noon" ? 8 : 34), 14, 14, part === "evening" ? "#ffd06a" : "#fff4c0");
    R(wx, wy + wh * 0.6, ww, wh * 0.4, part === "night" ? "#1a3020" : "#5a9a4a"); // 校庭
    R(wx, wy + wh * 0.6, ww, 3, part === "night" ? "#24402c" : "#7ab86a");
    for (let k = 0; k < 5; k++) R(wx + 12 + k * 40, wy + wh * 0.6 - 14, 6, 14, part === "night" ? "#10201a" : "#3a7a3a"); // 木
    R(wx + 120, wy + wh * 0.6 + 10, 40, 16, part === "night" ? "#2a2a3a" : "#c9a05a"); // 遠くの校舎
    R(wx + ww / 2 - 2, wy, 4, wh, "#2e1a10"); R(wx, wy + wh * 0.45, ww, 3, "#2e1a10"); // 窓枠
    // 額（ゴールデンレコード）と棚
    R(40, 18, 88, 70, "#c9a24a"); R(46, 24, 76, 58, "#1a1a1a");
    g.fillStyle = "#e2b84a"; g.beginPath(); g.arc(84, 53, 24, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#1a1a1a"; g.beginPath(); g.arc(84, 53, 4, 0, Math.PI * 2); g.fill();
    R(150, 92, 80, 54, "#5a3418"); for (const y of [106, 122, 138]) R(150, y, 80, 3, "#3a2010");
    for (let k = 0; k < 6; k++) R(156 + k * 12, 96, 8, 10, ["#c0392b", "#2d6a9a", "#e2b84a", "#3a9a4a"][k % 4]);
    // 校長（窓の前。こちらに背を向けて立つ。3倍のドット）
    const still = reduce();
    const breath = still ? 0 : Math.round((Math.sin(t / (ui && ui.talking ? 520 : 1400)) + 1) * (ui && ui.talking ? 1.2 : 0.6)); // 肩が息で上下する
    const talking = !!(ui && ui.talking);
    // ときどき頭が少し動く。話しているあいだは、頭と肩が少し多く動く（指示書 071。顔は見せない）
    const nod = still ? 0 : talking ? (Math.sin(t / 240) > 0.3 ? 2 : 0) : (Math.floor(t / 4200) % 5 === 2 ? 2 : 0);
    const S = 3, cx = 345, base = 168;
    const B = (x, y, w, h, c) => R(cx + x * S, base + y * S, w * S, h * S, c);
    B(-5, -2, 4, 2, look.shoe); B(1, -2, 4, 2, look.shoe); // 靴
    B(-5, -16, 4, 14, look.suit); B(1, -16, 4, 14, look.suit); // 脚
    R(cx - 7 * S, base - 34 * S - breath, 14 * S, 19 * S + breath, look.suit); // 背中
    R(cx - 1 * S, base - 34 * S - breath, 2 * S, 16 * S + breath, look.suitHi); // 背中の縫い目
    R(cx - 8 * S, base - 33 * S - breath, 2 * S, 11 * S, look.suit); R(cx + 6 * S, base - 33 * S - breath, 2 * S, 11 * S, look.suit); // 腕
    R(cx - 6 * S, base - 22 * S - breath, 12 * S, 2 * S, look.suitHi); // 後ろで組んだ腕
    R(cx - 3 * S, base - 21 * S - breath, 6 * S, 3 * S, look.skin); R(cx - 1 * S, base - 21 * S - breath, 1 * S, 3 * S, "#b88860"); // 組んだ手
    R(cx - 3 * S, base - 36 * S - breath, 6 * S, 2 * S, look.shirt); // 襟
    R(cx - 2 * S, base - 38 * S - breath, 4 * S, 2 * S, look.skin); // 首の後ろ
    R(cx - 4 * S + nod, base - 45 * S - breath, 8 * S, 8 * S, look.hair); // 後ろ頭（顔は見せない）
    R(cx - 5 * S + nod, base - 42 * S - breath, 1 * S, 3 * S, look.skin); R(cx + 4 * S + nod, base - 42 * S - breath, 1 * S, 3 * S, look.skin); // 耳
    // 手前の机と、空いたいす
    R(20, 150, 150, 14, "#8a5028"); R(20, 146, 150, 6, "#a06030"); R(26, 164, 10, 32, "#4a2410"); R(154, 164, 10, 32, "#4a2410");
    R(70, 138, 30, 8, "#f4f1e6");
    R(190, 136, 34, 34, "#3a1a10"); R(194, 140, 26, 28, "#7a1f2a"); R(192, 170, 4, 26, "#3a1a10"); R(218, 170, 4, 26, "#3a1a10");
    return { cx, top: base - 45 * S, bottom: base };
  }
  const CROP = 150; // スマホで左を切る幅（机の端といすは残る）
  const FIG = { x: 318, y: 28, w: 54, h: 146 }; // 絵の中の校長（押せる所）
  let anim = 0;
  function animate(cv) {
    cancelAnimationFrame(anim);
    const step = (t) => {
      if (!cv.isConnected) return;
      draw(cv, t);
      if (!reduce()) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }

  // ---------------------------------------------------------------- 話す（名札だけ。顔の絵は出さない）
  let ui = null; // { box, talk, wall, ctx, state }
  function say(lines, buttons, who = "校長 raijyo") {
    const t = ui.talk;
    t.replaceChildren();
    if (who) t.append(el("b", "prn-tag", who));
    for (const l of [].concat(lines)) t.append(el("p", "prn-line", l));
    if (buttons && buttons.length) { const row = el("div", "prn-acts"); for (const b of buttons) row.append(b); t.append(row); }
    t.hidden = false;
    // 下のほうのカードを押したあとなど、校長の言葉が画面の上に隠れていたら、見える所まで戻す
    const body = t.closest(".mys-body");
    if (body && t.getBoundingClientRect().top < body.getBoundingClientRect().top) body.scrollTop += t.getBoundingClientRect().top - body.getBoundingClientRect().top - 8;
  }
  function close() { stopAuto(); ui.talking = false; ui.talk.classList.remove("long"); ui.talk.hidden = true; ui.talk.replaceChildren(); ui.state = null; renderWall(); }

  // お礼（1文ずつ押して進む。最後の文から「初めての日」につながる。やらずに閉じてもよい）
  function thanks(i = 0) {
    const T = (P && P.thanks) || [];
    if (!T.length) return menu();
    const lastLine = i >= T.length - 1;
    if (lastLine && !mem.thanked) { mem.thanked = true; save(); }
    say(T[i], lastLine ? [btn("1曲教える", "prn-go", () => pick()), btn("あとで", "prn-later", () => close())] : [btn("次へ", "prn-next", () => thanks(i + 1))]);
    ui.state = { kind: "thanks", i };
  }
  // 校長を押したとき（校長は話さず、できることのボタンだけ出す。別の日なら、同じ曲をもう一度すすめる）
  function menu() {
    stopAuto();
    ui.talking = false;
    ui.talk.classList.remove("long");
    const acts = [];
    if (TALK && TALK.chats && TALK.chats.length) acts.push(btn("話を聞く", "prn-chat-btn", () => chat()));
    if (TALK && liveComments().length) acts.push(btn("名言を聞く", "prn-quote-btn", () => quoteTalk()));
    acts.push(btn("今日の1曲", "prn-today-btn", () => mood()));
    for (const s of due()) acts.push(btn(`「${s.title}」をもう一度聴く`, "prn-again", () => listen(s)));
    if (mem.songs.length < MAX_SONGS) acts.push(btn(mem.songs.length ? "もう1曲教える" : "1曲教える", "prn-go", () => pick()));
    acts.push(btn("お礼を読み返す", "prn-reread", () => thanks(0)));
    say([], acts, "");
    ui.state = { kind: "menu" };
  }
  // 1曲選んで
  function pick() {
    const t = el("input", "prn-title"); t.type = "text"; t.placeholder = "曲名"; t.setAttribute("aria-label", "曲名"); t.maxLength = 80;
    const a = el("input", "prn-artist"); a.type = "text"; a.placeholder = "アーティスト（黒板の人から選べる）"; a.setAttribute("aria-label", "アーティスト"); a.maxLength = 80;
    const listId = "prn-names";
    a.setAttribute("list", listId);
    const dl = el("datalist"); dl.id = listId;
    for (const n of (ui.ctx.nodes() || []).slice(0, 6000)) { const o = el("option"); o.value = ui.ctx.name(n); dl.append(o); }
    const go = btn("決める", "prn-decide", () => {
      const title = t.value.trim();
      if (!title) { t.focus(); return; }
      const artist = a.value.trim();
      const hit = (ui.ctx.nodes() || []).find((n) => [n.name, n.ja, ui.ctx.name(n)].includes(artist));
      const s = { id: Math.random().toString(36).slice(2, 10), title, artist, artistId: hit ? hit.id : "", entries: [] };
      mem.songs.push(s);
      save();
      listen(s);
    });
    say(P.lines.pick, [go]);
    ui.talk.insertBefore(el("div", "prn-form", null), ui.talk.querySelector(".prn-acts")).append(t, a, dl);
    t.focus();
    ui.state = { kind: "pick" };
  }
  // 聴いてから2つ聞く
  function listen(s) {
    const a = el("a", "prn-listen", "▶ 聴く");
    a.href = listenURL(s); a.target = "_blank"; a.rel = "noopener";
    say([], [a, btn("聴いた", "prn-heard-btn", () => ask(s))], "");
    ui.talk.prepend(el("p", "prn-song", `「${s.title}」${s.artist ? ` ${s.artist}` : ""}`));
    ui.state = { kind: "listen", song: s.id };
    renderWall();
  }
  function ask(s) {
    let mood = "";
    const chips = el("div", "prn-moods");
    const free = el("input", "prn-mood-free"); free.type = "text"; free.placeholder = "自分で書く"; free.setAttribute("aria-label", "今日の気分（自分で書く）"); free.maxLength = 20;
    for (const m of P.moods || []) {
      const c = btn(m, "prn-mood", () => { mood = m; free.value = ""; for (const x of chips.querySelectorAll(".prn-mood")) x.classList.toggle("on", x === c); });
      chips.append(c);
    }
    free.addEventListener("input", () => { mood = free.value.trim(); for (const x of chips.querySelectorAll(".prn-mood")) x.classList.remove("on"); });
    const heard = el("input", "prn-heard"); heard.type = "text"; heard.maxLength = HEARD_MAX; heard.setAttribute("aria-label", "今日は何の曲に聞こえたか（60字まで）"); heard.placeholder = `${HEARD_MAX}字まで`;
    const post = btn("壁に貼る", "prn-post", () => {
      const h = heard.value.trim().slice(0, HEARD_MAX);
      if (!mood) { chips.classList.add("need"); return; }
      if (!h) { heard.focus(); return; }
      const prev = last(s);
      s.entries.push({ date: today(), mood, heard: h });
      save();
      if (!prev) { say(P.lines.again, [btn("閉じる", "prn-done", () => close())]); ui.state = { kind: "posted", song: s.id }; }
      else compare(s, prev);
      renderWall();
    });
    say([P.lines.mood], [post]);
    const acts = ui.talk.querySelector(".prn-acts");
    ui.talk.insertBefore(chips, acts);
    ui.talk.insertBefore(free, acts);
    ui.talk.insertBefore(el("p", "prn-line", P.lines.heard), acts);
    ui.talk.insertBefore(heard, acts);
    ui.state = { kind: "ask", song: s.id };
  }
  // 前の答えと今日の答えを並べる
  function compare(s, prev) {
    const now = last(s);
    const pair = el("div", "prn-pair");
    for (const e of [prev, now]) pair.append(paper(e, s));
    const n = days(prev.date, now.date), mo = months(prev.date, now.date);
    const G = P.lines.gap || {};
    const [k, v] = mo >= 12 ? ["year", Math.floor(mo / 12)] : mo >= 1 ? ["month", mo] : ["day", n];
    const gap = String(G[k] || "").replace("{n}", v);
    say([gap, P.lines.compare].filter(Boolean), [btn("閉じる", "prn-done", () => close())]);
    ui.talk.insertBefore(pair, ui.talk.querySelector(".prn-line"));
    ui.talk.querySelector(".prn-line").dataset.gap = k;
    ui.state = { kind: "compare", song: s.id };
  }
  function paper(e, s, del) {
    const p = el("div", "prn-paper");
    p.dataset.date = e.date;
    p.append(el("small", "prn-date", jpDate(e.date)), el("b", "prn-mood-v", e.mood), el("p", "prn-heard-v", e.heard));
    if (del) p.append(del);
    if (s) p.dataset.song = s.id;
    return p;
  }

  // ---------------------------------------------------------------- 壁（曲ごとに、日付の順の紙）
  function renderWall() {
    const w = ui.wall;
    w.replaceChildren();
    renderDiary(w);
    w.append(el("h3", "", "君の1曲の紙"));
    if (!mem.songs.length) { w.append(el("p", "prn-note", "まだ貼っていない。校長に話しかけると、1曲教えられる。")); }
    const writing = ui.state && (ui.state.kind === "listen" || ui.state.kind === "ask") ? ui.state.song : null;
    for (const s of mem.songs) {
      const sec = el("section", "prn-songwall");
      sec.dataset.song = s.id;
      sec.append(el("b", "prn-song", `「${s.title}」${s.artist ? ` ${s.artist}` : ""}`));
      // 別の日に来たら、聴いて答えを書くまで、前の答えを見せない
      if ((!doneToday(s) && s.entries.length && due().includes(s)) || writing === s.id) {
        sec.append(el("p", "prn-note prn-hidden", "今日の答えを書くと、前の紙が見られる"));
      } else {
        const row = el("div", "prn-papers");
        s.entries.forEach((e, i) => {
          const del = btn("消す", "prn-del", () => {
            if (del.dataset.sure !== "1") { del.dataset.sure = "1"; del.textContent = "本当に消す"; return; }
            s.entries.splice(i, 1);
            if (!s.entries.length) mem.songs = mem.songs.filter((x) => x !== s);
            save(); renderWall();
          });
          row.append(paper(e, s, del));
        });
        sec.append(row);
      }
      w.append(sec);
    }
    if (mem.songs.length) w.append(btn("全部を文字でコピー", "prn-copy", () => copyAll()));
    w.append(el("p", "prn-note", "この紙は、この端末の中だけに残ります。どこにも送りません"));
  }
  function textAll() {
    return mem.songs.map((s) => [`「${s.title}」${s.artist ? ` ${s.artist}` : ""}`, ...s.entries.map((e) => `  ${e.date} ${e.mood}: ${e.heard}`)].join("\n")).join("\n\n");
  }
  function copyAll() {
    const txt = textAll();
    const done = () => { const b = ui.wall.querySelector(".prn-copy"); if (b) b.textContent = "コピーした"; };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, () => fallback(txt, done));
    else fallback(txt, done);
  }
  function fallback(txt, done) {
    const ta = el("textarea", "prn-copytext"); ta.value = txt; ta.readOnly = true;
    ui.wall.append(ta); ta.select();
    try { doc.execCommand("copy"); } catch (_) { /* 選んであるので、手でコピーできる */ }
    done();
  }

  // ---------------------------------------------------------------- 肖像画（考えの違う人たち。どれが正しいとは言わない）
  function renderPortraits(box) {
    const list = ((P && P.portraits) || []).filter((x) => x && x.ja && x.src && x.src.url);
    const nodes = ui.ctx.nodes() || [];
    const row = el("div", "prn-portraits");
    for (const q of list) {
      const n = nodes.find((x) => x.id === q.id);
      if (!n) continue; // 黒板にいない人、言葉のない人は出さない
      const b = el("button", "prn-portrait");
      b.type = "button";
      b.dataset.id = q.id;
      if (ui.ctx.face) { const im = ui.ctx.face(n, 56); if (im) b.append(im); }
      b.append(el("small", "", ui.ctx.name(n)));
      b.addEventListener("click", (e) => { e.stopPropagation(); quote(q, n); });
      row.append(b);
    }
    if (!row.children.length) return;
    box.append(el("h3", "", "壁の肖像画"), row);
  }
  function quote(q, n, i = -1) {
    const acts = [];
    if (q.talk && q.talk.length) acts.push(btn(i < 0 ? "この授業のあらすじ" : i < q.talk.length - 1 ? "次へ" : "最初の言葉に戻る", "prn-talk-next", () => quote(q, n, i < q.talk.length - 1 ? i + 1 : -1)));
    if (q.video && q.video.url) { const a = el("a", "prn-video", `▶ ${q.video.name || "動画"} ↗`); a.href = q.video.url; a.target = "_blank"; a.rel = "noopener"; acts.push(a); }
    if (i < 0) {
      say([`「${q.ja}」`], acts, ui.ctx.name(n));
      const t = ui.talk;
      const acts0 = t.querySelector(".prn-acts");
      if (q.en) t.insertBefore(el("p", "prn-en", q.en), acts0);
      const a = el("a", "prn-src", `出典: ${q.src.name} ↗`); a.href = q.src.url; a.target = "_blank"; a.rel = "noopener";
      t.insertBefore(a, acts0);
    } else {
      say([q.talk[i]], acts, `この授業のあらすじ（${i + 1} / ${q.talk.length}）`);
    }
    ui.state = { kind: "portrait", id: q.id };
  }

  // ---------------------------------------------------------------- 長い話と名言（指示書 071）
  // 文は docs/data/principal_talk.json（変えない、足さない）。名言は docs/data/quotes.json の、text が同じもの
  let TALK = null, QUOTES = null, SONGS = {}, talkLoad = null;
  function loadTalk() {
    if (!talkLoad) {
      const get = (u) => fetch(u, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      talkLoad = Promise.all([get("data/principal_talk.json"), get("data/quotes.json"), get("data/songs.json")]).then(([t, q, sg]) => {
        TALK = t;
        SONGS = sg && sg.songs ? sg.songs : {}; // なくても「自分で書く」だけで動く
        QUOTES = Array.isArray(q) ? q : q && Array.isArray(q.quotes) ? q.quotes : [];
        return t;
      });
    }
    return talkLoad;
  }
  const quoteOf = (c) => (QUOTES || []).find((q) => q.text === c.text) || null;
  // 解説があり、名言の text が合うものだけ（合わないものは飛ばす）
  const liveComments = () => ((TALK && TALK.comments) || []).filter((c) => c && c.text && Array.isArray(c.say) && c.say.length && quoteOf(c));
  const nodeOf = (id) => (ui.ctx.nodes() || []).find((n) => n.id === id) || null;
  // 自動で話す（最初は切る。動きを減らす設定の人には、押して進む形だけ）
  let auto = false, autoT = 0;
  const canAuto = () => !reduce();
  function stopAuto() { clearTimeout(autoT); autoT = 0; }
  function autoNext(text, fn) {
    stopAuto();
    if (!auto || !canAuto()) return;
    autoT = setTimeout(fn, Math.max(3000, String(text || "").length * 90));
  }
  function autoBtn(redo) {
    if (!canAuto()) return null;
    const b = btn(auto ? "自動で話す: 入" : "自動で話す: 切", `prn-auto${auto ? " on" : ""}`, () => { auto = !auto; redo(); });
    b.setAttribute("aria-pressed", auto ? "true" : "false");
    return b;
  }
  // 話の箱は大きさを変えず、ボタンが動いて押し間違えないようにする
  function talkBox(head, lines, acts, tag) {
    ui.talking = true;
    say(lines, acts.filter(Boolean), tag);
    ui.talk.classList.add("long");
    if (head) ui.talk.insertBefore(head, ui.talk.querySelector(".prn-line") || ui.talk.querySelector(".prn-acts"));
  }
  // 話を聞く: 話を1つ。吹き出し1つに1文ずつ、「次へ」で進む。終わったら「もっと聞く」で次の話へ
  function nextChat() {
    const all = (TALK && TALK.chats) || [];
    let left = all.filter((c) => !mem.chats.includes(c.id));
    if (!left.length) { mem.chats = []; left = all.slice(); } // 全部聞き終わったら、また初めから
    const c = left[0];
    if (c) { mem.chats.push(c.id); save(); }
    return c;
  }
  function chat(c = null, i = 0) {
    c = c || nextChat();
    if (!c) return menu();
    const n = c.lines.length, line = c.lines[i];
    const redo = () => chat(c, i);
    const more = i >= n - 1;
    const go = more ? btn("もっと聞く", "prn-more", () => chat()) : btn("次へ", "prn-next", () => chat(c, i + 1));
    talkBox(el("p", "prn-title-line", `${c.title}（${i + 1} / ${n}）`), [line], [btn("止める", "prn-stop", () => menu()), autoBtn(redo), go]);
    ui.state = { kind: "chat", id: c.id, i };
    autoNext(line, () => (more ? chat() : chat(c, i + 1)));
  }
  // 名言を聞く: 名言を大きく見せ、校長が解説を1文ずつ話す。終わったら次の名言へ進み、止めるまで続く
  function nextComment() {
    const all = liveComments();
    if (!all.length) return null;
    let left = all.filter((c) => !mem.quotes.includes(c.text));
    if (!left.length) { mem.quotes = mem.quotes.slice(-1); left = all.filter((c) => !mem.quotes.includes(c.text)); } // 全部聞き終わったら、また初めから
    const lastId = (() => { const t = mem.quotes[mem.quotes.length - 1]; const c = all.find((x) => x.text === t); return c ? c.artist_id : ""; })();
    const other = left.filter((c) => c.artist_id !== lastId); // 同じ人の名言は続けて出さない
    if (other.length) left = other;
    const pop = (c) => { const nd = nodeOf(c.artist_id); return nd ? nd.pop || 0 : 0; };
    // 最初の5つは、黒板の知名度の高い人から。そのあとは混ぜて出す
    const c = mem.quotes.length < 5 ? left.slice().sort((a, b) => pop(b) - pop(a))[0] : left[Math.floor(Math.random() * left.length)];
    mem.quotes.push(c.text);
    if (mem.quotes.length > 400) mem.quotes = mem.quotes.slice(-400);
    save();
    return c;
  }
  function quoteHead(c) {
    const q = quoteOf(c), nd = nodeOf(c.artist_id);
    const box = el("div", "prn-quote");
    const who = el("div", "prn-q-who");
    if (nd && ui.ctx.face) { const im = ui.ctx.face(nd, 48); if (im) who.append(im); }
    const name = nd ? ui.ctx.name(nd) : q.name || "";
    if (nd && ui.ctx.board) {
      // 名前を押すと、黒板のその人へ。戻ると続きから
      who.append(btn(name, "prn-q-name", () => { resume = { kind: "quote", text: c.text, i: (ui.state && ui.state.i) || 0 }; stopAuto(); if (window.Mystery && window.Mystery.close) window.Mystery.close(); ui.ctx.board(nd.id); }));
    } else who.append(el("b", "prn-q-name", name));
    box.append(who);
    if (q.ja) box.append(el("p", "prn-q-ja", `「${q.ja}」`));
    box.append(el("p", "prn-q-en", q.text));
    const src = [q.where, q.date].filter(Boolean).join("、");
    if (q.url && /^https:\/\//.test(q.url)) { const a = el("a", "prn-q-src", `出典: ${src || "出典"} ↗`); a.href = q.url; a.target = "_blank"; a.rel = "noopener"; box.append(a); }
    else if (src) box.append(el("small", "prn-q-src", `出典: ${src}`));
    return box;
  }
  function quoteTalk(c = null, i = 0) {
    c = c || nextComment();
    if (!c) return menu();
    const n = c.say.length, line = c.say[i];
    const last1 = i >= n - 1;
    const go = btn(last1 ? "次の名言へ" : "次へ", "prn-next", () => (last1 ? quoteTalk() : quoteTalk(c, i + 1)));
    talkBox(quoteHead(c), [line], [btn("止める", "prn-stop", () => menu()), autoBtn(() => quoteTalk(c, i)), go]);
    ui.state = { kind: "quote", text: c.text, artist: c.artist_id, i };
    autoNext(line, () => (last1 ? quoteTalk() : quoteTalk(c, i + 1)));
  }
  let resume = null; // 名前から黒板へ行って戻ったとき、続きから
  // 入ったときの一言（時間帯ごと。7日以上来ていなければ back）
  function hello() {
    const H = (TALK && TALK.hello) || {};
    const gap = mem.lastVisit ? days(mem.lastVisit, today()) : 0;
    const part = partOfDay();
    const list = gap >= 7 && H.back && H.back.length ? H.back : H[part] || [];
    if (!list.length) return false;
    const line = list[Math.floor(Math.random() * list.length)];
    if (!todayEntry()) { mood(line); return true; } // 続けて「今日の気分は?」（今日の分をもう選んでいれば聞かない）
    menu();
    ui.talk.insertBefore(el("p", "prn-line prn-hello", line), ui.talk.querySelector(".prn-acts"));
    ui.talk.insertBefore(el("b", "prn-tag", "校長 raijyo"), ui.talk.firstChild);
    ui.state = { kind: "hello" };
    return true;
  }

  // ---------------------------------------------------------------- 今日の気分は?（指示書 071 の B）と気分の日記（C）
  const todayEntry = () => mem.diary.find((e) => e.date === today()) || null;
  const readJSON = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (_) { return null; } };
  // 日付で決まる並べ替え（同じ日は同じ6枚、日が変わると入れ替わる）
  function seeded(list, seed) {
    let h = 2166136261;
    for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) { h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; const j = h % (i + 1); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }
  const roomName = (id) => (ui.ctx.room ? ui.ctx.room(id) : "");
  // 6枚の候補を、決まった順に並べる（2枚ずつ: ハート、よく読む人、いちばん親しんでいる教室。足りない分は有名な人から）
  function moodCards() {
    const nodes = ui.ctx.nodes() || [];
    const byId = new Map(nodes.map((n) => [n.id, n]));
    // 曲があれば曲、なければ代表アルバム（albums の1枚目）。どちらもない人は飛ばす
    const albumOf = (n) => (n && (n.albums || []).find((a) => a && a.t)) || null;
    const has = (n) => !!n && ((SONGS[n.id] && SONGS[n.id].length) || !!albumOf(n));
    const groups = [];
    const hearts = ((readJSON("hearts") || {}).hearts || readJSON("hearts") || []);
    groups.push({ why: "ハートを付けた人", list: (Array.isArray(hearts) ? hearts : []).map((x) => byId.get(x && x.id)).filter(has) });
    const reads = Object.entries((readJSON("school.read") || {}).people || {}).sort((a, b) => (+b[1].n || 1) - (+a[1].n || 1) || b[1].at - a[1].at);
    groups.push({ why: "よく読む人", list: reads.map(([id]) => byId.get(id)).filter(has) });
    // いちばん親しんでいる教室: 入った回数 + 読んだ人の教室 + 「▶ 聴く」を押した回数（2倍）
    const score = {};
    for (const [k, v] of Object.entries(readJSON("school.visits") || {})) score[k] = (score[k] || 0) + (+v || 0);
    for (const [k, v] of Object.entries(readJSON("school.listens") || {})) score[k] = (score[k] || 0) + 2 * (+v || 0);
    for (const [id] of reads) { const n = byId.get(id); if (n && n.rooms && n.rooms[0]) score[n.rooms[0]] = (score[n.rooms[0]] || 0) + 1; }
    const room = Object.entries(score).sort((a, b) => b[1] - a[1])[0];
    // "jp:rock" は日本の学校のロックの教室。いちばん親しんでいるのが日本の教室なら、有名な人も日本の人から
    const jpRoom = !!room && room[0].startsWith("jp:"), rid = room ? room[0].replace(/^jp:/, "") : "";
    const inSchool = (n) => !jpRoom || !!n.jp;
    if (room) groups.push({ why: `よく行く${jpRoom ? "日本の" : ""}${roomName(rid) || ""}の教室から`, list: nodes.filter((n) => n.rooms && n.rooms[0] === rid && inSchool(n) && has(n)).sort((a, b) => (b.pop || 0) - (a.pop || 0)).slice(0, 30) });
    const famous = seeded(nodes.filter((n) => inSchool(n) && has(n)).sort((a, b) => (b.pop || 0) - (a.pop || 0)).slice(0, 120), today());
    const out = [], used = new Set();
    const take = (n, why) => { if (!n || used.has(n.id)) return false; used.add(n.id); out.push({ n, why }); return true; };
    // 1ページに6枚: 各組から2枚ずつ（重なったら次の人へ）、足りない分は有名な人から。「ほかの曲を見る」も同じ順で続ける
    const idx = groups.map(() => 0);
    let fi = 0;
    for (let page = 0; page < 50; page++) {
      const start = out.length;
      groups.forEach((g, gi) => { let k = 0; while (k < 2 && idx[gi] < g.list.length) if (take(g.list[idx[gi]++], g.why)) k++; });
      while (out.length - start < 6 && fi < famous.length) take(famous[fi++], "有名な人から");
      if (out.length - start < 6) break;
    }
    return out.map(({ n, why }) => {
      const list = SONGS[n.id];
      if (!list || !list.length) return { n, why, title: albumOf(n).t, artist: ui.ctx.name(n), kind: "album" };
      const song = list[seeded(list.map((_, i) => i), `${today()}:${n.id}`)[0]];
      return { n, why, title: song.t, artist: ui.ctx.name(n) };
    });
  }
  function mood(helloLine = null, page = 0) {
    stopAuto();
    ui.talking = false;
    ui.talk.classList.remove("long");
    const cards = moodCards();
    const six = cards.slice(page * 6, page * 6 + 6);
    const acts = [];
    if (cards.length > (page + 1) * 6) acts.push(btn("ほかの曲を見る", "prn-more-cards", () => mood(null, page + 1)));
    else if (page > 0) acts.push(btn("最初の6枚に戻る", "prn-more-cards", () => mood(null, 0)));
    acts.push(btn("自分で書く", "prn-own", () => ownSong()));
    acts.push(btn("あとで", "prn-later", () => menu()));
    say([helloLine, "今日の気分は?"].filter(Boolean), acts);
    if (helloLine) ui.talk.querySelector(".prn-line").classList.add("prn-hello");
    const grid = el("div", "prn-cards");
    for (const c of six) {
      const b = el("button", "prn-card");
      b.type = "button";
      b.dataset.id = c.n.id;
      if (ui.ctx.face) { const im = ui.ctx.face(c.n, 48); if (im) { im.classList.add("prn-card-face"); b.append(im); } }
      if (c.kind === "album") { b.classList.add("album"); b.append(el("span", "prn-card-kind", "アルバム")); }
      b.append(el("b", "prn-card-t", c.title), el("span", "prn-card-a", c.artist), el("small", "prn-card-why", c.why));
      b.addEventListener("click", (e) => { e.stopPropagation(); askMood({ title: c.title, artist: c.artist, artistId: c.n.id, why: c.why, ...(c.kind === "album" ? { kind: "album" } : {}) }); });
      grid.append(b);
    }
    ui.talk.insertBefore(grid, ui.talk.querySelector(".prn-acts"));
    ui.state = { kind: "mood", page, cards: six.map((c) => ({ id: c.n.id, title: c.title, why: c.why, album: c.kind === "album" })) };
  }
  function ownSong() {
    const t = el("input", "prn-title"); t.type = "text"; t.placeholder = "曲名"; t.setAttribute("aria-label", "曲名"); t.maxLength = 80;
    const a = el("input", "prn-artist"); a.type = "text"; a.placeholder = "アーティスト"; a.setAttribute("aria-label", "アーティスト"); a.maxLength = 80;
    const listId = "prn-names2";
    a.setAttribute("list", listId);
    const dl = el("datalist"); dl.id = listId;
    for (const n of (ui.ctx.nodes() || []).slice(0, 6000)) { const o = el("option"); o.value = ui.ctx.name(n); dl.append(o); }
    const go = btn("決める", "prn-decide", () => {
      const title = t.value.trim();
      if (!title) { t.focus(); return; }
      const artist = a.value.trim();
      const hit = (ui.ctx.nodes() || []).find((n) => [n.name, n.ja, ui.ctx.name(n)].includes(artist));
      askMood({ title, artist, artistId: hit ? hit.id : "", why: "自分で書いた" });
    });
    say(["今日の気分の1曲を書いて"], [go, btn("戻る", "prn-back", () => mood())]);
    ui.talk.insertBefore(el("div", "prn-form"), ui.talk.querySelector(".prn-acts")).append(t, a, dl);
    t.focus();
    ui.state = { kind: "own" };
  }
  // どんな気分?（選ばなくてもよい）
  function askMood(song) {
    let m = "";
    const chips = el("div", "prn-moods");
    const free = el("input", "prn-mood-free"); free.type = "text"; free.placeholder = "自分で書く"; free.setAttribute("aria-label", "どんな気分（自分で書く）"); free.maxLength = 20;
    for (const x of (P && P.moods) || []) {
      const c = btn(x, "prn-mood", () => { m = x; free.value = ""; for (const y of chips.querySelectorAll(".prn-mood")) y.classList.toggle("on", y === c); });
      chips.append(c);
    }
    free.addEventListener("input", () => { m = free.value.trim(); for (const y of chips.querySelectorAll(".prn-mood")) y.classList.remove("on"); });
    const done = () => { keep({ ...song, mood: m }); };
    say(["どんな気分?"], [btn("これにする", "prn-keep", done), btn("選ばない", "prn-skip", () => { m = ""; done(); })]);
    ui.talk.insertBefore(el("p", "prn-song", songText(song)), ui.talk.querySelector(".prn-line"));
    const acts = ui.talk.querySelector(".prn-acts");
    ui.talk.insertBefore(chips, acts);
    ui.talk.insertBefore(free, acts);
    ui.state = { kind: "askmood", title: song.title };
  }
  // 日記に残す（1日1曲。同じ日に選び直すと置き換える）
  function keep(e) {
    const entry = { date: today(), title: e.title, artist: e.artist || "", artistId: e.artistId || "", mood: e.mood || "", why: e.why || "", ...(isAlbum(e) ? { kind: "album" } : {}) };
    mem.diary = mem.diary.filter((x) => x.date !== entry.date).concat(entry).sort((a, b) => (a.date < b.date ? -1 : 1));
    save();
    const A = (TALK && TALK.after) || [];
    const a = el("a", "prn-listen", "▶ 聴く");
    a.href = listenURL(entry); a.target = "_blank"; a.rel = "noopener";
    say([A.length ? A[Math.floor(Math.random() * A.length)] : ""].filter(Boolean), [a, btn("閉じる", "prn-done", () => close())]);
    ui.talk.insertBefore(el("p", "prn-song", songText(entry)), ui.talk.querySelector(".prn-line") || ui.talk.querySelector(".prn-acts"));
    ui.state = { kind: "kept", date: entry.date };
    diaryMonth = entry.date.slice(0, 7);
    renderWall();
  }
  // 気分の日記（壁）: 月ごとのカレンダーと、気分ごとの一覧
  let diaryMonth = null, diaryView = "cal", diaryDay = null;
  const ym = (s) => { const [y, m] = s.split("-").map(Number); return { y, m }; };
  function shiftMonth(s, k) { const { y, m } = ym(s); const d = new Date(Date.UTC(y, m - 1 + k, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; }
  function renderDiary(w) {
    const sec = el("section", "prn-diary");
    sec.append(el("h3", "", "気分の日記"));
    if (!mem.diary.length) { sec.append(el("p", "prn-note", "まだ書いていない。校長の「今日の気分は?」で、1日1曲ずつ残る")); w.append(sec); return; }
    const tabs = el("div", "prn-diary-tabs");
    tabs.append(btn("カレンダー", `prn-tab${diaryView === "cal" ? " on" : ""}`, () => { diaryView = "cal"; renderWall(); }),
      btn("気分ごと", `prn-tab${diaryView === "mood" ? " on" : ""}`, () => { diaryView = "mood"; renderWall(); }));
    sec.append(tabs);
    const byId = new Map((ui.ctx.nodes() || []).map((n) => [n.id, n]));
    const face = (e, size) => { const n = byId.get(e.artistId); return n && ui.ctx.face ? ui.ctx.face(n, size) : null; };
    if (diaryView === "mood") {
      const groups = new Map();
      for (const e of mem.diary.slice().reverse()) { const k = e.mood || "（気分なし）"; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(e); }
      for (const [k, list] of groups) {
        const g = el("div", "prn-mood-group");
        g.dataset.mood = k;
        g.append(el("b", "", `${k}の日（${list.length}）`));
        const ul = el("ul", "prn-mood-list");
        for (const e of list) { const li = el("li", "", `${jpDate(e.date)} ${songText(e)}`); ul.append(li); }
        g.append(ul);
        sec.append(g);
      }
    } else {
      const cur = diaryMonth || today().slice(0, 7);
      const { y, m } = ym(cur);
      const nav = el("div", "prn-cal-nav");
      nav.append(btn("← 前の月", "prn-cal-prev", () => { diaryMonth = shiftMonth(cur, -1); diaryDay = null; renderWall(); }), el("b", "prn-cal-title", `${y}年${m}月`),
        btn("次の月 →", "prn-cal-next", () => { diaryMonth = shiftMonth(cur, 1); diaryDay = null; renderWall(); }));
      sec.append(nav);
      const grid = el("div", "prn-cal");
      for (const wd of ["日", "月", "火", "水", "木", "金", "土"]) grid.append(el("span", "prn-cal-wd", wd));
      const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), len = new Date(Date.UTC(y, m, 0)).getUTCDate();
      for (let i = 0; i < first; i++) grid.append(el("span", "prn-cal-empty"));
      for (let d = 1; d <= len; d++) {
        const date = `${cur}-${String(d).padStart(2, "0")}`;
        const e = mem.diary.find((x) => x.date === date);
        if (!e) { grid.append(el("span", "prn-cal-day", String(d))); continue; }
        const b = el("button", `prn-cal-day has${diaryDay === date ? " on" : ""}`);
        b.type = "button";
        b.dataset.date = date;
        b.append(el("small", "", String(d)));
        const f = face(e, 28);
        if (f) b.append(f);
        if (e.mood) b.append(el("span", "prn-cal-mood", e.mood.slice(0, 2)));
        b.addEventListener("click", (ev) => { ev.stopPropagation(); diaryDay = diaryDay === date ? null : date; renderWall(); });
        grid.append(b);
      }
      sec.append(grid);
      const e = diaryDay && mem.diary.find((x) => x.date === diaryDay);
      if (e) {
        const card = el("div", "prn-day");
        card.append(el("b", "", jpDate(e.date)), el("p", "prn-day-mood", e.mood ? `気分: ${e.mood}` : "気分: 書いていない"), el("p", "prn-day-song", songText(e)));
        const a = el("a", "prn-listen", "▶ 聴く"); a.href = listenURL(e); a.target = "_blank"; a.rel = "noopener";
        const del = btn("消す", "prn-del", () => {
          if (del.dataset.sure !== "1") { del.dataset.sure = "1"; del.textContent = "本当に消す"; return; }
          mem.diary = mem.diary.filter((x) => x.date !== e.date); diaryDay = null; save(); renderWall();
        });
        const row = el("div", "prn-acts"); row.append(a, del); card.append(row);
        sec.append(card);
      }
    }
    sec.append(btn("日記を全部、文字でコピー", "prn-diary-copy", () => {
      const txt = mem.diary.map((e) => `${e.date} ${e.mood || "-"}: ${isAlbum(e) ? "アルバム " : ""}${e.title}${e.artist ? ` / ${e.artist}` : ""}`).join("\n");
      const ok = () => { const b = sec.querySelector(".prn-diary-copy"); if (b) b.textContent = "コピーした"; };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(ok, () => fallback(txt, ok)); else fallback(txt, ok);
    }));
    w.append(sec);
  }

  // ---------------------------------------------------------------- 校長室に置く
  // stage: 絵の入る箱（canvas を中に作る）、after: お礼と問いかけを出す場所（種明かしより先）、ctx: mystery.js の ctx
  function mount(stage, after, ctx, look) {
    const cv = el("canvas", "mys-room prn-room");
    const crop = window.innerWidth < 640 ? CROP : 0;
    cv.width = 480 - crop; cv.height = 200;
    cv.setAttribute("aria-hidden", "true");
    stage.append(cv);
    const tag = el("button", "mys-pname prn-name", "校長 raijyo");
    tag.type = "button";
    tag.setAttribute("aria-label", "校長 raijyo に話しかける");
    stage.append(tag);
    const talk = el("div", "prn-talk");
    talk.setAttribute("role", "status");
    talk.hidden = true;
    const wall = el("section", "prn-wall");
    const ports = el("section", "prn-ports");
    after.append(talk, ports, wall);
    ui = { stage, talk, wall, ctx, look: look || {}, state: null, crop };
    draw(cv, 0);
    animate(cv);
    // 絵の中の校長も押せる（名札と同じ）
    const hit = el("button", "prn-hit");
    hit.type = "button";
    hit.setAttribute("aria-label", "校長 raijyo に話しかける");
    // 押せる所は、絵の中の校長に重ねる（切り出した幅に合わせて、割合で置く）
    const W = cv.width;
    Object.assign(hit.style, { left: `${((FIG.x - crop) / W) * 100}%`, top: `${(FIG.y / 200) * 100}%`, width: `${(FIG.w / W) * 100}%`, height: `${(FIG.h / 200) * 100}%` });
    stage.append(hit);
    const speak = () => { if (P && !(ui.state && ui.state.kind === "thanks")) menu(); };
    tag.addEventListener("click", (e) => { e.stopPropagation(); speak(); });
    hit.addEventListener("click", (e) => { e.stopPropagation(); speak(); });
    Promise.all([ready, loadTalk()]).then(() => {
      if (!P || !ui || ui.talk !== talk) return;
      renderPortraits(ports);
      renderWall();
      const first = !mem.thanked;
      // 黒板から戻ってきたら、名言の続きから
      const r = resume;
      resume = null;
      // 初めて入ったとき（すでに謎を解いた人も、次に入ったとき1回）お礼を言う。2回目からは、時間帯の一言から
      if (first) thanks(0);
      else if (r && r.kind === "quote") { const c = liveComments().find((x) => x.text === r.text); if (c) quoteTalk(c, Math.min(r.i, c.say.length - 1)); else hello(); }
      else hello();
      mem.lastVisit = today();
      save();
    });
  }

  window.Principal = {
    mount, ready: () => !!P, data: () => P,
    _mem: () => JSON.parse(JSON.stringify(mem)), _today: (s) => { todayOverride = s || null; }, _reload: () => load(),
    _state: () => (ui && ui.state ? { ...ui.state } : null), _text: textAll,
    _talking: () => !!(ui && ui.talking), _talk: () => TALK, _auto: (on) => { auto = !!on; }, _cards: () => (ui ? moodCards().map((c) => ({ id: c.n.id, title: c.title, why: c.why })) : []),
  };
})();
