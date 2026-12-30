// 校長室の記録（指示書 063・071・074）。校長室は docs/office.js の画面になり（074）、ここは端末に残る記録と、その見せ方だけ。
// 記録は localStorage の "principal.v1"（どこにも送らない。謎解きを最初からにしても消えない）:
//   thanked: お礼を聞いた / songs: 前の版で教えた「君の1曲」の紙 / diary: 気分の日記（1日1枚）/ そのほか知らない項目も消さずに残す
// 生徒手帳の「校長室の記録」（records）と、ノートの肖像画（portraits）が使う。データは docs/data/principal.json
(function () {
  "use strict";
  const KEY = "principal.v1";
  const MAX_SONGS = 5;
  const doc = document;
  let P = null;
  const blank = () => ({ thanked: false, songs: [], lastVisit: "", chats: [], quotes: [], diary: [] });
  let mem = blank();
  let todayOverride = null; // 確認用（日付を動かす）

  function load() {
    mem = blank();
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || "null");
      if (v && typeof v === "object") {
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
  const jpDate = (s) => { const [y, m, d] = s.split("-").map(Number); return `${y}年${m}月${d}日`; };
  const el = (tag, cls, text) => { const x = doc.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; };
  const btn = (label, cls, fn) => { const b = el("button", cls, label); b.type = "button"; b.addEventListener("click", (e) => { e.stopPropagation(); fn(e); }); return b; };
  const listenURL = (s) => `https://music.youtube.com/search?q=${encodeURIComponent(`${s.title} ${s.artist}`.trim())}`;
  // 曲は「」、アルバムは『』と「アルバム」（指示書 071 の質問1への回答: 曲のない人は代表アルバム）
  const isAlbum = (e) => !!e && e.kind === "album";
  const songText = (e) => (isAlbum(e) ? `アルバム『${e.title}』` : `「${e.title}」`) + (e.artist ? ` ${e.artist}` : "");
  function fallback(txt, done) {
    const ta = el("textarea", "prn-copytext"); ta.value = txt; ta.readOnly = true;
    (ui && ui.box ? ui.box : doc.body).append(ta); ta.select();
    try { doc.execCommand("copy"); } catch (_) { /* 選んであるので、手でコピーできる */ }
    done();
  }
  function copy(txt, done) {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(done, () => fallback(txt, done));
    else fallback(txt, done);
  }

  // ---------------------------------------------------------------- 校長室の記録（生徒手帳の中。指示書 074）
  // お礼（読み返す）、気分の日記、前の版で教えた曲の紙。消すのは1枚ずつ（2回押す）
  let ui = null; // { box, ctx }
  function renderWall() { if (ui && ui.box.isConnected) records(ui.box, ui.ctx); }
  function records(box, ctx) {
    ui = { box, ctx };
    box.replaceChildren();
    if (P && (P.thanks || []).length && mem.thanked) {
      const t = el("details", "prn-thanks");
      t.append(el("summary", "", "校長のお礼を読み返す"));
      for (const l of P.thanks) t.append(el("p", "prn-line", l));
      box.append(t);
    }
    renderDiary(box);
    box.append(el("h3", "", "校長に教えた曲"));
    if (!mem.songs.length) box.append(el("p", "prn-note", "教えた曲はない"));
    for (const s of mem.songs) {
      const sec = el("section", "prn-songwall");
      sec.dataset.song = s.id;
      sec.append(el("b", "prn-song", `「${s.title}」${s.artist ? ` ${s.artist}` : ""}`));
      const row = el("div", "prn-papers");
      s.entries.forEach((e, i) => {
        const del = btn("消す", "prn-del", () => {
          if (del.dataset.sure !== "1") { del.dataset.sure = "1"; del.textContent = "本当に消す"; return; }
          s.entries.splice(i, 1);
          if (!s.entries.length) mem.songs = mem.songs.filter((x) => x !== s);
          save(); renderWall();
        });
        const p = el("div", "prn-paper");
        p.dataset.date = e.date;
        p.dataset.song = s.id;
        p.append(el("small", "prn-date", jpDate(e.date)), el("b", "prn-mood-v", e.mood), el("p", "prn-heard-v", e.heard), del);
        row.append(p);
      });
      sec.append(row);
      box.append(sec);
    }
    if (mem.songs.length) box.append(btn("教えた曲を全部、文字でコピー", "prn-copy", () => copy(textAll(), () => { const b = box.querySelector(".prn-copy"); if (b) b.textContent = "コピーした"; })));
    box.append(el("p", "prn-note", "この記録は、この端末の中だけに残ります。どこにも送りません"));
  }
  function textAll() {
    return mem.songs.map((s) => [`「${s.title}」${s.artist ? ` ${s.artist}` : ""}`, ...s.entries.map((e) => `  ${e.date} ${e.mood}: ${e.heard}`)].join("\n")).join("\n\n");
  }
  const hasRecords = () => !!(mem.thanked || mem.diary.length || mem.songs.length);

  // ---------------------------------------------------------------- 肖像画と言葉（ノートの中。指示書 063・074）。考えの違う人たち。どれが正しいとは言わない
  function portraits(box, ctx) {
    const list = ((P && P.portraits) || []).filter((x) => x && x.ja && x.src && x.src.url);
    const nodes = ctx.nodes() || [];
    for (const q of list) {
      const n = nodes.find((x) => x.id === q.id);
      if (!n) continue; // 黒板にいない人、言葉のない人は出さない
      const card = el("div", "prn-portrait");
      card.dataset.id = q.id;
      const who = el("div", "prn-q-who");
      if (ctx.face) { const im = ctx.face(n, 48); if (im) who.append(im); }
      who.append(el("b", "", ctx.name(n)));
      card.append(who, el("p", "prn-q-ja", `「${q.ja}」`));
      if (q.en) card.append(el("p", "prn-en", q.en));
      const a = el("a", "prn-src", `出典: ${q.src.name} ↗`); a.href = q.src.url; a.target = "_blank"; a.rel = "noopener";
      card.append(a);
      if (q.talk && q.talk.length) {
        const d = el("details", "prn-talk-sum");
        d.append(el("summary", "", "この授業のあらすじ"));
        for (const l of q.talk) d.append(el("p", "", l));
        card.append(d);
      }
      if (q.video && q.video.url) { const v = el("a", "prn-video", `▶ ${q.video.name || "動画"} ↗`); v.href = q.video.url; v.target = "_blank"; v.rel = "noopener"; card.append(v); }
      box.append(card);
    }
    return box.children.length;
  }

  // 気分の日記（壁）: 月ごとのカレンダーと、気分ごとの一覧
  let diaryMonth = null, diaryView = "cal", diaryDay = null;
  const ym = (s) => { const [y, m] = s.split("-").map(Number); return { y, m }; };
  function shiftMonth(s, k) { const { y, m } = ym(s); const d = new Date(Date.UTC(y, m - 1 + k, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; }
  function renderDiary(w) {
    const sec = el("section", "prn-diary");
    sec.append(el("h3", "", "気分の日記"));
    if (!mem.diary.length) { sec.append(el("p", "prn-note", "まだない。校長室で「今日の気分は？」に答えると、その日の1枚が残る")); w.append(sec); return; }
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


  // 気分の日記に1日分を足す（校長室で気分に答えたとき。指示書 074）。同じ日に答え直すと置き換える
  function addDiary(e) {
    const entry = { date: today(), title: e.title, artist: e.artist || "", artistId: e.artistId || "", mood: e.mood || "", why: e.why || "", ...(isAlbum(e) ? { kind: "album" } : {}) };
    mem.diary = mem.diary.filter((x) => x.date !== entry.date).concat(entry).sort((a, b) => (a.date < b.date ? -1 : 1));
    save();
    return entry;
  }
  let talking = () => !!(window.Office && window.Office.talking && window.Office.talking());
  window.Principal = {
    ready: () => !!P, whenReady: () => ready, data: () => P, today, records, portraits, hasRecords, addDiary,
    thanked: () => mem.thanked, setThanked() { if (!mem.thanked) { mem.thanked = true; save(); } },
    _mem: () => JSON.parse(JSON.stringify(mem)), _today: (s) => { todayOverride = s || null; }, _reload: () => load(), _text: textAll,
    _talking: () => talking(),
  };
})();
