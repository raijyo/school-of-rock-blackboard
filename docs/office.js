// 校長室（指示書 074）: 画面いっぱいの部屋。することは1つ、座って校長の話を聞く。話しながら、おすすめのアルバムが次々出てくる。
// 校長は後ろ姿だけ（顔は見せない）。話の place に合わせて、窓・ギター・エレピ・オルガン・レコードの棚の前へ歩いて移る。
// 話は自動で進み、「次へ」のボタンはない。会話の窓を押すとすぐ次へ。右下に「止める／続ける」と「1つ戻る」。
// レコードを聴く（指示書 094）: 話の初めを話したら、校長がプレーヤーにレコードをかけ、2人で聴く。曲の前半だけ、ぽつりぽつりと話し、
// 後半は黙って曲が終わるまで聴く。曲は YouTube の公式の埋め込みプレーヤー（youtube-nocookie.com）で、ジャケットの札の場所に出す。
// 曲の位置と終わりはプレーヤーの返事で決める。早送り（30秒）と「次の曲へ」がある。曲のために別のページへは移らない。
// 文は docs/data/principal_stories.json（話とアルバム）、principal_talk.json（今までの話と名言への言葉）、principal.json（お礼と気分の言葉）。
// 文はここで作らない・変えない。どこまで聞いたかは localStorage の "office.v1"（日記とお礼は principal.js の "principal.v1"）。
(function () {
  "use strict";
  const KEY = "office.v1";
  const doc = document;
  const MOOD_WAIT = 12000; // 気分の質問に答えないとき、先へ進むまで
  const SONG_QUIET = 10; // 曲が始まってから、黙っている秒数（指示書 094）
  const GAP_MIN = 6, GAP_MAX = 12; // 曲を聴きながらの吹き出しと吹き出しのあいだの、文字のない秒数
  const FF_SEC = 30; // 早送り1回で進む秒数
  const TYPE_MS = 90; // 1文字が出る間（校長は静かにゆっくり話す。raijyo さん 2026-12-31）
  const DWELL_MIN = 4000, DWELL_PER = 110; // 吹き出しを出しておく時間: 文字がすべて出てから max(4秒, 1文字 110ミリ秒)
  const PLACES = ["window", "guitar", "epiano", "organ", "shelf"];

  // ---------------------------------------------------------------- 記録
  // heard: 聞き終えた話（古い順）、cur: 途中の話 { talk, step }、count: 聞き終えた話の数（2つにつき1回、今までの話か名言をはさむ）
  // extra: はさんだ数（今までの話と名言を交互に）、chats / quotes: はさんだもの（古い順）、places: 直前の話の居場所（同じ所が3回続かない）
  // bad: かからなかった盤と、その時刻。vol: PC の音量（0〜100）
  // shown: 紹介したアルバム [{ k, at }]（おすすめの棚）、kept: 棚に入れたもの、moodDay: 気分を聞いた日、visits: 入った回数
  const blank = () => ({ heard: [], cur: null, count: 0, extra: 0, chats: [], quotes: [], places: [], shown: [], kept: [], moodDay: "", visits: 0, bad: {}, vol: 70 });
  let mem = blank();
  function load() {
    mem = blank();
    try {
      const v = JSON.parse(localStorage.getItem(KEY) || "null");
      if (!v || typeof v !== "object") return;
      for (const k of ["heard", "chats", "quotes", "places", "kept"]) if (Array.isArray(v[k])) mem[k] = v[k].filter((x) => typeof x === "string");
      if (Array.isArray(v.shown)) mem.shown = v.shown.filter((x) => x && typeof x.k === "string").map((x) => ({ k: x.k, at: +x.at || 0 }));
      for (const k of ["count", "extra", "visits"]) if (Number.isFinite(+v[k])) mem[k] = Math.max(0, +v[k] | 0);
      if (v.bad && typeof v.bad === "object" && !Array.isArray(v.bad)) for (const k of Object.keys(v.bad)) if (Number.isFinite(+v.bad[k])) mem.bad[k] = +v.bad[k];
      if (Number.isFinite(v.vol)) mem.vol = Math.max(0, Math.min(100, Math.round(v.vol)));
      if (typeof v.moodDay === "string") mem.moodDay = v.moodDay;
      if (v.cur && typeof v.cur.talk === "string" && Number.isFinite(+v.cur.step)) mem.cur = { talk: v.cur.talk, step: Math.max(0, +v.cur.step | 0), ...(Number.isFinite(+v.cur.album) ? { album: Math.max(0, +v.cur.album | 0) } : {}) };
      for (const k of Object.keys(v)) if (!(k in mem)) mem[k] = v[k]; // 知らない項目も消さずに残す
    } catch (_) { /* 読めなくても、その場では聞ける */ }
  }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch (_) { /* 書けなくても、その場では聞ける */ } }
  load();

  // ---------------------------------------------------------------- データ
  let S = null, TALK = null, QUOTES = [], SONGS = {}, loading = null;
  const get = (u) => fetch(u, { cache: "no-cache" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  function loadData() {
    if (!loading) {
      loading = Promise.all([get("data/principal_stories.json"), get("data/principal_talk.json"), get("data/quotes.json"), get("data/principal_songs.json"),
        window.Principal && window.Principal.whenReady ? window.Principal.whenReady() : null]).then(([s, t, q, j]) => {
        S = s && Array.isArray(s.talks) ? s : null;
        TALK = t || {};
        QUOTES = Array.isArray(q) ? q : q && Array.isArray(q.quotes) ? q.quotes : [];
        SONGS = (j && j.songs && typeof j.songs === "object") ? j.songs : {};
        return S;
      });
    }
    return loading;
  }
  const P = () => (window.Principal && window.Principal.data && window.Principal.data()) || {};
  const albumKey = (a) => `${a.artist_id || a.artist}::${a.title}`;
  const allAlbums = () => (S ? S.talks.flatMap((t) => (t.albums || []).map((a) => ({ ...a, talk: t.id }))) : []);
  const albumByKey = (k) => allAlbums().find((a) => albumKey(a) === k) || null;
  // かける1曲（principal_songs.json。公式の動画の番号があるものだけ）
  const songOf = (a) => { const x = a && SONGS[albumKey(a)]; return x && /^[A-Za-z0-9_-]{11}$/.test(x.video_id || "") ? x : null; };
  // 校長が選ぶのは、その場でかけられる盤だけ（raijyo さん 2026-12-31）。かからなかった盤（BAD）は3日のあいだ選ばない。
  // NOPLAY: プレーヤーそのものが読めないとき（通信がないなど）。そのときは盤の話をせず、話だけをする
  const BAD = new Set();
  let NOPLAY = false;
  const canPlay = (a) => !NOPLAY && !!songOf(a) && !BAD.has(albumKey(a)) && !(Date.now() - (mem.bad[albumKey(a)] || 0) < 3 * 86400000);
  // その話の、i 番目からあとでかけられる最初の盤（なければ -1）
  const nextDisc = (t, i = 0) => { const A = t.albums || []; for (let j = Math.max(0, i); j < A.length; j++) if (canPlay(A[j])) return j; return -1; };
  const talkOk = (t) => !(t.albums || []).length || nextDisc(t) >= 0;
  const songIntro = (a) => `${a.ja || a.artist}の「${a.song || a.title}」をかけますね。`;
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
  // 吹き出し1つ（beat）: { text, place, card?: { kind: "album", a } | { kind: "quote", c }, talk?, step?, last?, ask?, play?, then? }
  // 話の吹き出し（指示書 094）: 話の文の初めの1〜2つ → 1枚目のレコードをかける。残りの文は、曲を聴きながら話す
  function talkBeats(t, from = 0) {
    const L = lines(t.lines), k = L.length >= 4 ? 2 : Math.min(1, L.length);
    const disc = nextDisc(t, from), albums = disc >= 0; // かけられる盤がなければ、話だけ
    const out = [];
    if (from === 0 || !albums) for (const l of (albums ? L.slice(0, k) : L)) out.push({ text: l, place: t.place });
    if (albums) out.push(...albumBeats(t, disc, from === 0 ? L.slice(k) : []));
    out.forEach((b, i) => { b.talk = t.id; b.step = i; });
    if (!albums && out.length) out[out.length - 1].last = true;
    return out;
  }
  // 1枚のアルバム: 「○○の「曲名」をかけますね。」と言い終えたらかける（rest: まだ話していない話の文）
  function albumBeats(t, i, rest) {
    const a = { ...t.albums[i], talk: t.id };
    return [{ text: songIntro(a), place: "shelf", talk: t.id, card: { kind: "album", a }, play: { t, i, a, rest } }];
  }
  // 次の話: 初めての人は1番目から。そのあとは、まだ聞いていない話から順番を混ぜて、同じ居場所が3回続かないように。全部聞いたら古く聞いたものから
  function nextTalk() {
    const all = S.talks.filter(talkOk).length ? S.talks.filter(talkOk) : S.talks; // かけられる盤がある話だけ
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
      let cur = mem.cur && S.talks.find((t) => t.id === mem.cur.talk);
      if (cur && (cur.albums || []).length && nextDisc(cur, mem.cur.album || 0) < 0) { mem.cur = null; cur = null; }
      if (cur) return talkBeats(cur, mem.cur.album || 0); // 途中のアルバムから（指示書 094。曲は初めから）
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
    const all = allAlbums().filter(canPlay);
    const fits = mood ? all.filter((a) => (a.moods || []).includes(mood)) : all;
    const fresh = fits.filter((a) => !shown.has(albumKey(a)));
    const a = pick1(fresh.length ? fresh : fits.length ? fits : all);
    const out = [];
    const say = mood ? (H.mood_say || {})[mood] : H.mood_skip;
    if (say) out.push({ text: say, place: E.place, moodReply: true });
    if (a) out.push({ text: songIntro(a), place: "shelf", card: { kind: "album", a }, play: { t: null, i: 0, a, rest: [] } }); // その気分の1枚をかける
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
    if (b.talk && !b.last) { const al = b.play ? b.play.i : mem.cur && mem.cur.talk === b.talk ? mem.cur.album || 0 : 0; mem.cur = { talk: b.talk, step: b.step || 0, album: al }; save(); }
    if (b.place) setPlace(b.place);
    E.typed = reduce() ? b.text.length : 0;
    E.wait = 0;
    E.shownAt = performance.now();
    if (b.card && b.card.kind === "album") remember(b.card.a);
    renderBeat(b);
    const info = beatInfo(b);
    info.w = performance.now();
    if (E.song) { info.song = albumKey(E.song.a); info.at = E.song.tm; info.dur = E.song.dur; info.listen = !!b.listen; }
    HIST.push(info); if (HIST.length > 300) HIST.shift(); // 確認用: 出した吹き出しの順（早送りでも1つも落とさずに見られる）
    if (b.chat && !mem.chats.includes(b.chat)) { mem.chats = mem.chats.concat(b.chat); save(); }
  }
  const HIST = [];
  const beatInfo = (b) => ({ text: b.text, place: b.place, talk: b.talk || null, ask: !!b.ask, thanks: !!b.thanks, card: b.card ? b.card.kind : null, album: b.card && b.card.a ? albumKey(b.card.a) : null, extra: b.extra || null });
  function next() {
    const b = E.tl[E.ix];
    if (b && b.ask && b.answered === undefined) return;
    if (E.song) return; // 曲が鳴っているあいだは、押しても進まない（早送りか「次の曲へ」）
    if (b && b.play && !b.started) { startSong(b); return; }
    if (b && b.then) { const f = b.then; b.then = null; f(); return; }
    go(E.ix + 1);
  }
  function back() { if (E.ix > 0 && !E.song) go(E.ix - 1); }
  // 1枚を聴き終えた: 同じ話の次のアルバムへ。最後なら、聞き終えた印をつけて先へ
  function albumDone(t, i, rest) {
    const j = t ? nextDisc(t, i + 1) : -1;
    if (j >= 0) { E.tl.splice(E.ix + 1, 0, ...albumBeats(t, j, rest)); go(E.ix + 1); return; }
    if (t && !E.marked.has(t.id)) { E.marked.add(t.id); markHeard(t.id); }
    go(E.ix + 1);
  }

  // ---------------------------------------------------------------- レコードを聴く（指示書 094）
  // プレーヤーは1つだけ作り、同じものに次の曲を読ませる（スマホで2曲目から押さなくてよいように）。
  // 確認では、決まった返事をする偽物（window.__OfficePlayer）を使う。本物は YouTube の IFrame Player API
  // PC は、プレーヤーの中の小さな音量の線が押す前に消えて使いにくいので、札に消えないつまみを置く（スマホは本体の音量で変える）
  const FINE = () => !!(window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches);
  let PL = null;
  const DONE = []; // 確認用: 聴き終えた曲の記録（いつ話し始め、いつ黙ったか）
  function player() {
    if (PL) return PL;
    const box = ui.ytBox;
    PL = (window.__OfficePlayer && window.__OfficePlayer(box)) || ytPlayer(box);
    return PL;
  }
  function ytPlayer(box) {
    const MAP = { "-1": "unstarted", 0: "ended", 1: "playing", 2: "paused", 3: "buffering", 5: "cued" };
    let p = null, st = "unstarted", want = null, ready = false, err = null;
    const holder = doc.createElement("div");
    box.append(holder);
    // 読みこめないまま15秒たったら、再生できなかったことにする（止まったままにしない）
    setTimeout(() => { if (!ready && st === "unstarted") st = "error"; }, 15000);
    const make = () => {
      try {
        p = new window.YT.Player(holder, {
          host: "https://www.youtube-nocookie.com", width: "100%", height: "100%",
          playerVars: { playsinline: 1, rel: 0, controls: FINE() ? 0 : 1, modestbranding: 1, origin: location.origin },
          events: {
            onReady: () => { ready = true; if (FINE()) call("setVolume", mem.vol); if (want) p.loadVideoById(want); },
            onStateChange: (e) => { if (st !== "error") st = MAP[e.data] || st; }, // エラーのあとに来る返事で、エラーを消さない（次の曲を読むまで）
            onError: (e) => { st = "error"; err = e && e.data; },
          },
        });
      } catch (_) { st = "error"; }
    };
    if (window.YT && window.YT.Player) make();
    else {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { if (prev) prev(); make(); };
      if (!doc.getElementById("yt-api")) { const sc = doc.createElement("script"); sc.id = "yt-api"; sc.src = "https://www.youtube.com/iframe_api"; sc.onerror = () => { st = "error"; }; doc.head.append(sc); }
    }
    const call = (f, ...a) => { try { return p && p[f] ? p[f](...a) : 0; } catch (_) { return 0; } };
    return {
      load(id) { want = id; st = "unstarted"; err = null; if (ready) call("loadVideoById", id); },
      play() { call("playVideo"); }, pause() { call("pauseVideo"); }, stop() { call("stopVideo"); },
      seek(sec) { call("seekTo", sec, true); }, time() { return +call("getCurrentTime") || 0; }, duration() { return +call("getDuration") || 0; },
      volume(v) { call("unMute"); call("setVolume", v); },
      state() { return st; },
      info() { return { st, ready, err, api: !!(window.YT && window.YT.Player), raw: call("getPlayerState"), frame: !!box.querySelector("iframe") }; },
    };
  }
  // 曲を聴きながら話すもの: そのアルバムの say → 残っている話の文 → 今までの話を1つ
  function listenQueue(a, rest, t) {
    const q = lines(a.say).map((l) => ({ text: l, place: "window", talk: t ? t.id : null, card: { kind: "album", a }, listen: true }));
    for (const l of rest) q.push({ text: l, place: "window", talk: t ? t.id : null, rest: true, listen: true });
    const chats = liveChats().filter((c) => !mem.chats.includes(c.id));
    const c = chats[0];
    if (c) for (const l of lines(c.lines)) q.push({ text: l, place: "window", chat: c.id, extra: `chat:${c.id}`, listen: true });
    return q;
  }
  function startSong(b) {
    if (b.started) return;
    b.started = true;
    const { t, i, a, rest, resume } = b.play;
    const sd = songOf(a);
    const sg = { a, sd, t, i, resume, queue: listenQueue(a, rest || [], t), cur: null, nextAt: SONG_QUIET, tm: 0, dur: +sd.seconds || 0, phase: "play", wall: 0, played: false, log: [], beat: b };
    E.song = sg;
    ui.root.classList.add("playing");
    ui.card.classList.add("song");
    ui.prev.hidden = true;
    ui.sTitle.textContent = `「${a.song || a.title}」`;
    ui.sArtist.textContent = `${a.ja || a.artist}『${a.title}』`;
    ui.sKeep.textContent = mem.kept.includes(albumKey(a)) ? "♥" : "♡";
    ui.text.textContent = "";
    E.silent = true;
    setPlace("window");
    player().load(sd.video_id);
    if (E.paused) player().pause();
  }
  function hideBubble() { ui.text.textContent = ""; ui.live.textContent = ""; E.silent = true; }
  function songTick(dt, stop) {
    const sg = E.song, P = player();
    let st = P.state();
    sg.tm = P.time();
    const d = P.duration();
    if (d > 0) sg.dur = d;
    // 残り時間と進みの線
    const left = Math.max(0, sg.dur - sg.tm);
    ui.sTime.textContent = sg.dur ? `残り ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, "0")}` : "";
    ui.sBar.style.width = sg.dur ? `${Math.min(100, (sg.tm / sg.dur) * 100)}%` : "0%";
    if (sg.phase === "done") {
      sg.wall += dt;
      if (sg.wall >= 3000 && !stop) afterSong(sg);
      return;
    }
    if (st === "error") { songFail(sg); return; }
    if (st === "ended" || (sg.dur > 0 && sg.tm >= sg.dur - 0.2 && st !== "playing")) { songEnd(sg); return; }
    if (st === "playing") { sg.played = true; ui.recordBtn.hidden = true; }
    // 一度も鳴らないまま、読みこみ中が1分つづいたら、再生できなかったことにする（広告は1分より短い）
    if (!sg.played && st === "buffering" && !stop) { sg.buf = (sg.buf || 0) + dt; if (sg.buf > 60000) { songFail(sg); return; } }
    else if (!sg.played && !E.paused) {
      // 端末が自動の再生を止めたとき: レコードのそばに「レコードをかける」を1つだけ出す
      sg.wall += dt;
      if (sg.wall > 2500 && st !== "buffering") ui.recordBtn.hidden = false;
    }
    if (stop || st !== "playing") return; // 一時停止・読みこみ・広告のあいだは、話も止める
    const half = sg.dur > 0 ? sg.dur / 2 : 0;
    if (sg.cur) {
      const b = sg.cur;
      if (E.typed < b.text.length) {
        E.typeAcc = (E.typeAcc || 0) + dt;
        const n = Math.floor(E.typeAcc / TYPE_MS);
        if (n > 0) { E.typeAcc -= n * TYPE_MS; E.typed = Math.min(b.text.length, E.typed + n); ui.text.textContent = b.text.slice(0, E.typed); }
        return;
      }
      E.wait += dt;
      if (E.wait >= Math.max(DWELL_MIN, b.text.length * DWELL_PER)) {
        hideBubble();
        sg.log.push({ ev: "hide", at: sg.tm, w: performance.now() });
        sg.cur = null;
        sg.nextAt = sg.tm + GAP_MIN + Math.random() * (GAP_MAX - GAP_MIN);
      }
      return;
    }
    // 曲の半分まで来たら、もう新しいことは話さない
    if (half && sg.tm < half && sg.tm >= sg.nextAt && sg.queue.length) {
      const nb = sg.queue.shift();
      E.tl.splice(E.ix + 1, 0, nb);
      E.silent = false;
      go(E.ix + 1);
      sg.cur = nb;
      sg.log.push({ ev: "show", at: sg.tm, text: nb.text, w: performance.now() });
    }
  }
  // 曲が終わった: 針を上げて、数秒おいて次へ
  function songEnd(sg) {
    if (sg.phase === "done") return;
    sg.phase = "done";
    sg.wall = 0;
    if (sg.cur) { hideBubble(); sg.cur = null; }
    sg.log.push({ ev: "end", at: sg.tm, w: performance.now() });
    ui.recordBtn.hidden = true;
    DONE.push({ album: albumKey(sg.a), dur: sg.dur, log: sg.log }); if (DONE.length > 20) DONE.shift();
  }
  // 再生できなかった: 一言だけ言って、かけられる別の盤へ。その盤はしばらく選ばない
  const FAIL_SAY = "このレコードは、今日はうまくかからないようです。別のものにしますね。";
  function songFail(sg) {
    const info = PL && PL.info ? PL.info() : null, k = albumKey(sg.a);
    BAD.add(k);
    if (info && info.err) { mem.bad[k] = Date.now(); save(); } // 動画の側の理由（埋め込めない、消えたなど）
    else if (info && !info.ready) NOPLAY = true;
    stopSong();
    const rest = sg.queue.filter((b) => b.rest).map((b) => b.text);
    E.tl.splice(E.ix + 1, 0, { text: FAIL_SAY, place: "window", talk: sg.t ? sg.t.id : null, then: () => afterSongGo(sg, rest) });
    go(E.ix + 1);
  }
  function stopSong() {
    const sg = E.song;
    if (!sg) return;
    E.song = null;
    try { player().pause(); } catch (_) { /* よい */ }
    ui.root.classList.remove("playing");
    ui.card.classList.remove("song");
    ui.recordBtn.hidden = true;
    ui.prev.hidden = false;
    E.silent = false;
  }
  function afterSong(sg) {
    const rest = sg.queue.filter((b) => b.rest).map((b) => b.text); // 話しきれなかった話の文は、次の曲へ回す
    stopSong();
    afterSongGo(sg, rest);
  }
  function afterSongGo(sg, rest) {
    if (sg.resume) {
      const j = nextDisc(sg.resume.t, sg.resume.i);
      if (j >= 0) { E.tl.splice(E.ix + 1, 0, ...albumBeats(sg.resume.t, j, sg.resume.rest || [])); go(E.ix + 1); return; }
    }
    if (sg.t) albumDone(sg.t, sg.i, rest);
    else go(E.ix + 1);
  }
  // 早送り: 押すたびに30秒。終わりまで来たら次へ。半分をこえたら、話はそこでやめる
  function fastForward() {
    const sg = E.song;
    if (!sg || sg.phase !== "play") return;
    const P = player(), d = sg.dur || P.duration();
    const to = Math.min(d || Infinity, (P.time() || 0) + FF_SEC);
    if (d && to >= d - 0.5) { P.seek(d); songEnd(sg); return; }
    P.seek(to);
    sg.tm = to;
    if (d && to >= d / 2 && sg.cur) { hideBubble(); sg.log.push({ ev: "hide", at: to, w: performance.now() }); sg.cur = null; }
  }
  function nextSong() {
    const sg = E.song;
    if (!sg) return;
    try { player().pause(); } catch (_) { /* よい */ }
    if (sg.phase !== "done") songEnd(sg);
    sg.wall = 3000;
  }
  // 棚の「ここでかける」: 今の話を一度置いて、その1枚をかける。聴き終えたら、置いた話のアルバムからまた始める
  function playNow(a) {
    if (!ui || !canPlay(a)) return;
    closeShelf();
    let resume = null;
    if (E.song) { const sg = E.song; if (sg.t) resume = { t: sg.t, i: sg.i, rest: sg.queue.filter((b) => b.rest).map((b) => b.text) }; else if (sg.resume) resume = sg.resume; stopSong(); }
    else { const b = E.tl[E.ix]; if (b && b.play && !b.started && b.play.t) resume = { t: b.play.t, i: b.play.i, rest: b.play.rest }; }
    E.tl.splice(E.ix + 1, 0, { text: songIntro(a), place: "shelf", card: { kind: "album", a }, play: { t: null, i: 0, a, rest: [], resume } });
    go(E.ix + 1);
  }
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
    const stop = blocked();
    if (ui.root.classList.contains("paused") !== stop) ui.root.classList.toggle("paused", stop);
    if (E.song) { songTick(dt, stop); return; } // 曲が鳴っているあいだは、曲の位置で話す（指示書 094）
    if (!b) return;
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
    if (b.play && !b.started) { if (E.wait >= 1500) startSong(b); return; } // 言い終えたら、針を下ろす
    if (E.wait >= Math.max(DWELL_MIN, b.text.length * DWELL_PER)) next();
  }

  // ---------------------------------------------------------------- 画面
  const el = (tag, cls, text) => { const x = doc.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; };
  const btn = (label, cls, fn) => { const b = el("button", cls, label); b.type = "button"; b.addEventListener("click", (e) => { e.stopPropagation(); fn(e); }); return b; };
  let ui = null, ctx = { nodes: () => [], name: (n) => n.name, board: null, back: null, face: null };
  const nodeOf = (id) => (id ? (ctx.nodes() || []).find((n) => n.id === id || (n.alt || []).includes(id)) || null : null);
  function build() {
    const root = doc.getElementById("office");
    root.replaceChildren();
    PL = null; // プレーヤーは部屋を作り直したら作り直す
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
    // 曲の札（指示書 094）: プレーヤー・曲名・残り時間・進みの線・早送り・次の曲へ。プレーヤーは作り直さないよう、札の中に置いたまま
    const song = el("div", "ofc-song");
    const ytBox = el("div", "ofc-yt");
    const sInfo = el("div", "ofc-s-info");
    const sTitle = el("b", "ofc-s-title"), sArtist = el("span", "ofc-s-artist"), sTime = el("small", "ofc-s-time");
    const sLine = el("div", "ofc-s-line"), sBar = el("i");
    sLine.append(sBar);
    const ff = el("button", "ofc-ff", "早送り");
    ff.type = "button";
    ff.setAttribute("aria-label", "早送り（30秒）");
    // 押すたびに30秒。押しつづけると続けて進む
    let ffT = 0;
    const ffStop = () => { clearInterval(ffT); ffT = 0; };
    ff.addEventListener("pointerdown", (e) => { e.stopPropagation(); fastForward(); ffStop(); ffT = setInterval(fastForward, 400); });
    for (const ev of ["pointerup", "pointerleave", "pointercancel"]) ff.addEventListener(ev, ffStop);
    ff.addEventListener("click", (e) => { e.stopPropagation(); if (e.detail === 0) fastForward(); }); // キーボード
    const nx = btn("次の曲へ", "ofc-nextsong", () => nextSong());
    const sKeep = btn("♡", "ofc-s-keep", () => {
      const sg = E.song; if (!sg) return;
      const k = albumKey(sg.a), on = !mem.kept.includes(k);
      mem.kept = on ? mem.kept.concat(k) : mem.kept.filter((x) => x !== k);
      save();
      sKeep.textContent = on ? "♥" : "♡";
      sKeep.setAttribute("aria-pressed", on ? "true" : "false");
    });
    sKeep.setAttribute("aria-label", "棚に入れる");
    const sBtns = el("div", "ofc-s-btns");
    sBtns.append(ff, nx);
    const sHead = el("div", "ofc-s-head");
    sHead.append(sTitle, sKeep);
    const vol = el("label", "ofc-vol");
    const volIn = el("input");
    volIn.type = "range"; volIn.min = "0"; volIn.max = "100"; volIn.step = "1"; volIn.value = String(mem.vol);
    volIn.addEventListener("input", () => { mem.vol = +volIn.value; if (PL && PL.volume) PL.volume(mem.vol); });
    volIn.addEventListener("change", () => save());
    vol.append(el("span", "", "音量"), volIn);
    vol.hidden = !FINE();
    sInfo.append(sHead, sArtist, sTime, sLine, vol, sBtns);
    song.append(ytBox, sInfo);
    card.append(song);
    const roombox = el("div", "ofc-roombox");
    // 端末が自動の再生を止めたときだけ、レコードのそばに出す
    const recordBtn = btn("レコードをかける", "ofc-record", () => player().play()); // 鳴り始めたら消える
    recordBtn.hidden = true;
    roombox.append(cv, shelfBtn, recordBtn);
    stage.append(roombox, card);
    const talk = el("div", "ofc-talk");
    talk.setAttribute("role", "group");
    talk.setAttribute("aria-label", "校長の話（押すと次へ）");
    const tag = el("b", "ofc-tag", "校長 raijyo");
    const text = el("p", "ofc-text");
    const live = el("p", "ofc-live");
    live.setAttribute("aria-live", "polite");
    const ctl = el("div", "ofc-ctl");
    const pause = btn("止める", "ofc-pause", () => {
      E.paused = !E.paused; pause.textContent = E.paused ? "続ける" : "止める"; pause.setAttribute("aria-pressed", E.paused ? "true" : "false");
      if (E.song && E.song.phase === "play") { if (E.paused) player().pause(); else player().play(); } // 止めると、曲も話も止まる
    });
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
    ui = { root, stage, cv, card, talk, text, live, pause, prev, shelf, shelfBtn, backBtn, onlyKept: false, song, ytBox, sTitle, sArtist, sTime, sBar, sKeep, ff, nx, recordBtn };
    window.addEventListener("resize", layout);
    layout();
  }
  // 札の中身を入れ替える（曲の札とプレーヤーは外さない。外すとプレーヤーが読み直しになる）
  function setCard(nodes) {
    for (const c of [...ui.card.children]) if (c !== ui.song) c.remove();
    for (const n of nodes) ui.card.insertBefore(n, ui.song);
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
      ui.card.className = `ofc-card ask${E.song ? " song" : ""}`;
      setCard([chips, bar]);
      ui.askBar = fill;
    } else renderCard(b.card || null);
    ui.prev.disabled = E.ix <= 0;
    ui.prev.hidden = !!E.song; // 「1つ戻る」は、曲が鳴っていないときだけ
  }
  // ジャケットの札（アルバム）か、名言の札
  function renderCard(c) {
    const card = ui.card;
    const key = c ? (c.kind === "album" ? `a:${albumKey(c.a)}` : `q:${c.c.text}`) : "";
    if (card.dataset.key === key) return;
    card.dataset.key = key;
    setCard([]);
    card.className = `ofc-card${c ? ` ${c.kind}` : " empty"}${E.song ? " song" : ""}`;
    if (!c) return;
    if (c.kind === "quote") {
      const q = quoteOf(c.c) || {}, n = nodeOf(c.c.artist_id);
      const who = el("div", "ofc-q-who");
      if (n && ctx.face) { const im = ctx.face(n, 40); if (im) who.append(im); }
      who.append(el("b", "", n ? ctx.name(n) : q.name || ""));
      const out = [who];
      if (q.ja) out.push(el("p", "ofc-q-ja", `「${q.ja}」`));
      out.push(el("p", "ofc-q-en", q.text || c.c.text));
      const src = [q.where, q.date].filter(Boolean).join("、");
      if (q.url && /^https:\/\//.test(q.url)) { const a = el("a", "ofc-q-src", `出典: ${src || "出典"} ↗`); a.href = q.url; a.target = "_blank"; a.rel = "noopener"; out.push(a); }
      else if (src) out.push(el("small", "ofc-q-src", `出典: ${src}`));
      setCard(out);
      return;
    }
    const a = c.a;
    card.dataset.album = albumKey(a);
    const info = el("div", "ofc-info");
    const line = el("div", "ofc-a-line");
    line.append(el("b", "ofc-a-title", a.title), el("span", "ofc-a-artist", a.ja || a.artist), el("small", "ofc-a-year", a.year ? `${a.year}年` : ""));
    info.append(line);
    info.append(albumActs(a, false)); // 札には、別のページへ移るボタンを置かない（指示書 094）
    setCard([jacket(a), info]);
  }
  function albumActs(a, shelf = true) {
    const acts = el("div", "ofc-acts");
    // 棚の「聴く」は、この部屋でその曲をかける（別のページやアプリへは移らない。指示書 094）
    if (shelf && canPlay(a)) acts.append(btn("▶ ここでかける", "ofc-listen", () => playNow(a)));
    // 「黒板で見る」も置かない（部屋から別の画面へ移るボタンは「← 戻る」だけ。指示書 094）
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
  // ジャケット: 題とアーティスト名を書いた手描き風のレコード袋（この部屋では Spotify の札は使わない。指示書 094）
  function jacket(a) {
    const box = el("div", "ofc-jacket");
    const sleeve = el("div", "ofc-sleeve");
    sleeve.setAttribute("aria-hidden", "true");
    sleeve.append(el("b", "", a.title), el("span", "", a.artist));
    // 袋の色は題で決まる（毎回同じ）
    let h = 0; for (const ch of a.title) h = (h * 31 + ch.charCodeAt(0)) % 360;
    sleeve.style.setProperty("--hue", String(h));
    box.append(sleeve);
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
    const list = mem.shown.slice().sort((a, b) => b.at - a.at).map((x) => albumByKey(x.k)).filter(Boolean).filter((a) => canPlay(a) || mem.kept.includes(albumKey(a))) // かけられない盤は、棚に入れたものだけ残す
      .filter((a) => !ui.onlyKept || mem.kept.includes(albumKey(a)));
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
  // スマホの縦は 270×300、PC の横は 480×270 の点で描いて、画面に合わせて拡げる（指示書 079）。壁に貼り物は並べない。
  // 動かない物（壁・床・棚・楽器・明かりと影）は、大きさが変わったときに一度だけ描いて使い回し、毎コマは動く所と校長だけを描く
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
    // 「レコードをかける」は、プレーヤーの上に
    const pl = LAY.player;
    Object.assign(ui.recordBtn.style, { left: `${((pl.x + 44) / LAY.w) * 100}%`, top: `${((pl.y - 24) / LAY.h) * 100}%` });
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
  // 物の置き場所（点の位置）。at は校長が立つ・座る所（足元のまん中）
  const LAYOUT = {
    // 校長が立つ所・座る所（幅 28）が、ほかの物と重ならないように並べる。君のいすは、校長の足元より下（手前）
    wide: { id: "wide", w: 480, h: 270, floor: 204, shelf: { x: 9, y: 76, w: 72, h: 128 }, player: { x: 88, y: 166 }, organ: { x: 160, y: 148, w: 58 }, leslie: { x: 208, y: 142, w: 26 },
      window: { x: 228, y: 22, w: 96, h: 92 }, guitar: { x: 334, y: 100 }, amp: { x: 352, y: 168, w: 34 }, epiano: { x: 388, y: 166, w: 50 }, chair: { x: 210, y: 246 }, lamp: { x: 462 },
      at: { window: 276, guitar: 306, epiano: 413, organ: 160, shelf: 60 } },
    tall: { id: "tall", w: 270, h: 300, floor: 225, shelf: { x: 2, y: 92, w: 46, h: 133 }, player: { x: 6, y: 84, top: true }, organ: { x: 78, y: 172, w: 50 }, leslie: { x: 119, y: 168, w: 22 },
      window: { x: 100, y: 14, w: 86, h: 76 }, guitar: { x: 174, y: 126 }, amp: { x: 184, y: 190, w: 28 }, epiano: { x: 231, y: 188, w: 36 }, chair: { x: 100, y: 268 }, lamp: { x: 262 },
      at: { window: 146, guitar: 214, epiano: 249, organ: 78, shelf: 25 } },
  };
  const me = { x: 276, tx: 276, step: 0, sit: false, ph: 0 };
  function setPlace(p) {
    if (!PLACES.includes(p)) p = "window";
    E.place = p;
    if (!LAY) return;
    me.tx = LAY.at[p];
    if (reduce()) me.x = me.tx; // 動きを減らす設定のときは、歩かずに切り替える
  }
  const LOOK = { suit: "#2e3444", suitHi: "#424b60", suitLo: "#1f2430", shirt: "#ece8dc", hair: "#2a2420", gray: "#8a8478", skin: "#d8a880", skinLo: "#b88860", shoe: "#141414", shoeHi: "#4a4a4a" };
  // 点の絵の道具（四角・多角形・だ円・線・床の影）、決まった並びのばらつき、鍵盤は、音楽室・職員室と同じ部品（docs/pixel.js。指示書 081）
  const { pen, hash, keyboard } = window.Pixel;

  // ---- 動かない絵（壁・床・家具・楽器・明かり）。back は校長より奥、front は手前（君のいす）
  let layers = null;
  function paintStatic(L) {
    const mk = () => { const c = doc.createElement("canvas"); c.width = L.w; c.height = L.h; return c; };
    const back = mk(), front = mk();
    const g = back.getContext("2d");
    const pn = pen(g), { R, P, O, Ln, Sh, floorAt } = pn;
    const W = L.w, H = L.h, F = L.floor;
    floorAt(F);
    // 壁: 細い縞の壁紙と、下の腰板
    R(0, 0, W, F, "#3a2e48");
    for (let x = 0; x < W; x += 6) R(x, 0, 1, F, "#41344f");
    for (let x = 3; x < W; x += 24) R(x, 0, 1, F, "#47395a");
    const wain = F - Math.round((F - L.window.y - L.window.h) * 0.55);
    R(0, wain, W, F - wain, "#4a2c1e"); R(0, wain, W, 2, "#6a4028"); R(0, wain + 2, W, 1, "#2e1a10");
    for (let x = 6; x < W - 20; x += 40) { R(x, wain + 6, 32, F - wain - 12, "#422618"); R(x, wain + 6, 32, 1, "#2e1a10"); R(x, F - 7, 32, 1, "#5a3420"); R(x, wain + 6, 1, F - wain - 12, "#2e1a10"); }
    R(0, F - 4, W, 4, "#241a30"); R(0, F - 4, W, 1, "#5a3420");
    // 床: 板の継ぎ目と木目
    R(0, F, W, H - F, "#6a3e22");
    let row = 0;
    for (let y = F + 1; y < H; y += 8, row++) {
      R(0, y + 7, W, 1, "#4e2c16");
      for (let x = (row % 2) * 31 - 31; x < W; x += 62) R(x, y, 1, 7, "#4e2c16");
      for (let k = 0; k < W / 9; k++) { const gx = Math.floor(hash(row * 97 + k) * W), gw = 3 + Math.floor(hash(row * 31 + k) * 6); R(gx, y + 2 + (k % 4), gw, 1, (k % 3) ? "#734428" : "#5e361c"); }
    }
    // 月明かり（窓から右上の月の光が、床の左寄りに落ちる）
    const wn = L.window;
    g.globalAlpha = 0.13; P([[wn.x + 6, F + 2], [wn.x + wn.w - 4, F + 2], [wn.x + wn.w - 34, H - 4], [wn.x - 34, H - 4]], "#bcd0ff"); g.globalAlpha = 1;
    // スタンドの明かり（右の床。暖かい光が壁と床にひろがる）
    const lx = L.lamp.x;
    const glow = g.createRadialGradient(lx, F - 58, 4, lx, F - 40, W * 0.55);
    glow.addColorStop(0, "rgba(255,206,120,.36)"); glow.addColorStop(0.35, "rgba(255,180,90,.14)"); glow.addColorStop(1, "rgba(255,170,80,0)");
    g.fillStyle = glow; g.fillRect(0, 0, W, H);
    // 窓の枠・窓台・カーテンの棒（空とカーテンは毎コマ描く）
    R(wn.x - 6, wn.y - 6, wn.w + 12, wn.h + 12, "#2a1a10"); R(wn.x - 6, wn.y - 6, wn.w + 12, 2, "#4a2e1a"); R(wn.x - 4, wn.y - 4, wn.w + 8, wn.h + 8, "#3a2414");
    R(wn.x - 10, wn.y + wn.h + 4, wn.w + 20, 5, "#5a3420"); R(wn.x - 10, wn.y + wn.h + 4, wn.w + 20, 1, "#7a4c2e"); R(wn.x - 8, wn.y + wn.h + 9, wn.w + 16, 2, "#2e1a10");
    R(wn.x - 22, wn.y - 12, wn.w + 44, 3, "#8a6a3a"); O(wn.x - 22, wn.y - 11, 3, 3, "#a8844a"); O(wn.x + wn.w + 22, wn.y - 11, 3, 3, "#a8844a");
    // レコードの棚: 背の高さと厚みがばらばらの盤、少し傾いた1枚、床に立てかけた数枚
    const s = L.shelf;
    Sh(s.x, s.x + s.w, 10);
    R(s.x, s.y, s.w, s.h, "#5a3418"); R(s.x, s.y, s.w, 3, "#7a4826"); R(s.x + 3, s.y + 4, s.w - 6, s.h - 8, "#2e180a");
    for (let y = s.y + 6; y < s.y + s.h - 4; y += 7) R(s.x + 1, y, 1, 3, "#6a3e1e");
    const COL = ["#c0392b", "#2d6a9a", "#e2b84a", "#3a9a4a", "#8a4ab0", "#d87a2a", "#e8e4d8", "#1a1a1a", "#5a8aa8", "#a83a5a"];
    const rows = 4, rh = Math.floor((s.h - 8) / rows);
    for (let r = 0; r < rows; r++) {
      const y = s.y + 4 + r * rh, bottom = y + rh - 3;
      R(s.x + 3, bottom, s.w - 6, 3, "#6a3e1e"); R(s.x + 3, bottom, s.w - 6, 1, "#8a5430");
      let x = s.x + 4, k = 0;
      const tilt = r === 1 ? 6 + Math.floor(hash(r) * 6) : -1; // この段で、少し傾いた1枚
      while (x < s.x + s.w - 6) {
        const tw = 1 + Math.floor(hash(r * 131 + k) * 3), th = rh - 6 - Math.floor(hash(r * 53 + k) * 7), c = COL[Math.floor(hash(r * 7 + k * 3) * COL.length)];
        if (k === tilt) { P([[x, bottom], [x + tw, bottom], [x + tw + 5, bottom - th + 1], [x + 5, bottom - th + 1]], c); x += tw + 6; }
        else { R(x, bottom - th, tw, th, c); if (tw > 1) R(x, bottom - th, 1, th, "rgba(255,255,255,.18)"); x += tw + (hash(r * 17 + k) > 0.8 ? 1 : 0); }
        k++;
        if (r === 3 && x > s.x + s.w * 0.55) break; // いちばん下は半分だけ（残りは床に）
      }
    }
    // 床に立てかけた盤（ジャケットは無地の色と形だけ）
    const fl = [[s.x + s.w - 4, 20, "#2d6a9a"], [s.x + s.w + 1, 18, "#e2b84a"], [s.x + s.w + 5, 17, "#3a3a3a"]];
    if (!L.player.top) fl.length = 2;
    for (const [fx, sz, c] of fl) { P([[fx, F + 3], [fx + sz - 4, F + 3], [fx + sz, F - sz + 4], [fx + 4, F - sz + 4]], c); R(fx + 4, F - sz + 4, 2, sz - 2, "rgba(0,0,0,.25)"); }
    // プレーヤーの台（盤と針の腕は毎コマ）
    const p = L.player;
    if (!p.top) { Sh(p.x - 3, p.x + 41, 10); R(p.x - 3, p.y + 9, 44, F - p.y - 9, "#4a2a14"); R(p.x - 3, p.y + 6, 44, 4, "#6a3e22"); R(p.x, p.y + 14, 38, F - p.y - 18, "#3a2010"); R(p.x + 18, p.y + 14, 1, F - p.y - 18, "#2a160a"); O(p.x + 9, p.y + 26, 1, 1, "#c9a24a"); O(p.x + 28, p.y + 26, 1, 1, "#c9a24a"); }
    R(p.x, p.y - 6, 39, 12, "#2a2a2a"); R(p.x + 1, p.y - 5, 37, 10, "#4a3a2a"); R(p.x + 1, p.y - 5, 37, 1, "#6a5440"); R(p.x + 32, p.y + 1, 4, 2, "#c9a24a");
    // オルガン（2段の鍵盤・ドローバー・足鍵盤）と回転スピーカーの箱
    const o = L.organ, ow = o.w, ox = o.x - ow / 2;
    Sh(ox - 2, ox + ow + 2, 14);
    R(ox, o.y - 10, ow, 6, "#7a4220"); R(ox, o.y - 10, ow, 1, "#9a5a2a"); // ドローバーの台
    const DB = ["#5a1a14", "#5a1a14", "#e8e4d8", "#e8e4d8", "#1a1a1a", "#e8e4d8", "#1a1a1a", "#1a1a1a", "#e8e4d8"];
    for (let k = 0; k < 9; k++) { R(ox + 6 + k * 5, o.y - 16 + (k % 3), 2, 7 - (k % 3), "#c0b8a0"); R(ox + 5 + k * 5, o.y - 17 + (k % 3), 4, 2, DB[k]); }
    R(ox - 3, o.y - 4, ow + 6, 22, "#8a4a22"); R(ox - 3, o.y - 4, ow + 6, 1, "#aa6a3a");
    keyboard(R, ox + 2, o.y - 2, Math.floor((ow - 4) / 3), 3, 5, "#f4f1e6", "#1a1a1a", 3); // 上の段
    R(ox + 1, o.y + 3, ow - 2, 2, "#5a2e14");
    keyboard(R, ox + 4, o.y + 5, Math.floor((ow - 8) / 3), 3, 5, "#f4f1e6", "#1a1a1a", 3); // 下の段
    R(ox - 3, o.y + 10, ow + 6, 8, "#7a4220"); R(ox - 3, o.y + 17, ow + 6, 1, "#5a2e14");
    R(ox - 3, o.y + 18, 4, F - o.y - 18, "#7a4220"); R(ox + ow - 1, o.y + 18, 4, F - o.y - 18, "#7a4220"); // ほお板
    R(ox + 2, o.y + 18, ow - 4, F - o.y - 30, "#5e3218"); for (let k = 0; k < Math.floor((ow - 6) / 9); k++) R(ox + 4 + k * 9, o.y + 21, 6, F - o.y - 36, "#6a3a1c");
    R(ox + 2, F - 9, ow - 4, 6, "#3a2010"); for (let k = 0; k < Math.floor((ow - 6) / 4); k++) R(ox + 3 + k * 4, F - 8, 3, 4, (k % 7 === 2 || k % 7 === 6) ? "#1a1a1a" : "#c9a874"); // 足鍵盤
    const l = L.leslie, lw = l.w, lx0 = l.x - lw / 2;
    Sh(lx0, lx0 + lw, 12);
    R(lx0, l.y, lw, F - l.y, "#6a3a1a"); R(lx0, l.y, lw, 2, "#8a5226"); R(lx0 + 1, l.y + 2, 1, F - l.y - 2, "#7e4620");
    R(lx0 + 3, l.y + 5, lw - 6, 15, "#140c06"); R(lx0 + 3, l.y + 27, lw - 6, 20, "#140c06"); R(lx0 + 2, l.y + 24, lw - 4, 1, "#4a2810");
    R(lx0 + 2, F - 4, lw - 4, 3, "#3a2010");
    // スタンドのエレキギターとアンプ（アンプの布の目・つまみの列・赤い灯り）
    const am = L.amp, aw = am.w, ax = am.x - aw / 2;
    Sh(ax, ax + aw, 12);
    R(ax, am.y, aw, F - am.y, "#1d1d1d"); R(ax, am.y, aw, 1, "#3a3a3a");
    R(ax + 2, am.y + 2, aw - 4, 6, "#2a2a2a"); R(ax + 2, am.y + 2, aw - 4, 1, "#c9c4b0");
    for (let k = 0; k < Math.floor((aw - 10) / 5); k++) { O(ax + 7 + k * 5, am.y + 5, 1.6, 1.6, "#d0ccc0"); R(ax + 7 + k * 5, am.y + 4, 1, 1, "#1a1a1a"); }
    O(ax + aw - 5, am.y + 5, 1.5, 1.5, "#ff3a2a"); R(ax + aw - 6, am.y + 4, 1, 1, "#ffb0a0");
    const gy0 = am.y + 10, gh = F - am.y - 14;
    R(ax + 3, gy0, aw - 6, gh, "#3a3832");
    for (let yy = 0; yy < gh; yy++) for (let xx = (yy % 2); xx < aw - 6; xx += 2) R(ax + 3 + xx, gy0 + yy, 1, 1, "#4a4840");
    R(ax + 3, gy0, aw - 6, 1, "#c9c4b0"); R(ax + 3, gy0 + gh - 1, aw - 6, 1, "#c9c4b0");
    R(ax + 3, F - 2, 4, 2, "#0a0a0a"); R(ax + aw - 7, F - 2, 4, 2, "#0a0a0a");
    Pixel.guitar(pn, L.guitar.x, L.guitar.y, F); // スタンドのエレキギター（音楽室と同じ部品。docs/pixel.js）
    // エレクトリック・ピアノ（黒鍵は2つと3つの並び・足・ペダル）
    const e = L.epiano, ew = e.w;
    Sh(e.x - 2, e.x + ew + 2, 14);
    Ln(e.x + 4, e.y + 12, e.x + 1, F - 1, "#9a9a9a", 2); Ln(e.x + ew - 4, e.y + 12, e.x + ew - 1, F - 1, "#9a9a9a", 2);
    R(e.x + 3, e.y + 22, ew - 6, 2, "#7a7a7a");
    R(e.x + ew / 2 - 4, F - 3, 8, 3, "#2a2a2a"); R(e.x + ew / 2 - 3, F - 4, 6, 1, "#5a5a5a"); Ln(e.x + ew / 2, F - 4, e.x + ew / 2 + 4, e.y + 22, "#222"); // ペダルとコード
    R(e.x - 2, e.y - 4, ew + 4, 6, "#1e1e1e"); R(e.x - 2, e.y - 4, ew + 4, 1, "#4a4a4a"); // ふた
    R(e.x - 3, e.y + 2, ew + 6, 10, "#2a2a2a"); R(e.x - 3, e.y + 2, 3, 10, "#3a3a3a"); R(e.x + ew, e.y + 2, 3, 10, "#3a3a3a");
    keyboard(R, e.x, e.y + 3, Math.floor(ew / 3), 3, 7, "#f4f1e6", "#1a1a1a", 4);
    R(e.x - 3, e.y + 10, ew + 6, 2, "#8a8a8a");
    // 床のスタンドランプ（明かりの元）
    R(lx - 6, F - 2, 12, 2, "#2a2a2a"); R(lx - 1, F - 60, 2, 58, "#3a3a3a");
    P([[lx - 9, F - 60], [lx + 9, F - 60], [lx + 6, F - 74], [lx - 6, F - 74]], "#e8c070"); P([[lx - 7, F - 61], [lx + 7, F - 61], [lx + 5, F - 72], [lx - 5, F - 72]], "#f8dc98");
    g.globalAlpha = 0.25; O(lx, F, 22, 4, "#ffd890"); g.globalAlpha = 1;
    // 手前: 君が座るひじ掛けいす（後ろから見た形）
    const fg = front.getContext("2d"), pf = pen(fg);
    const c = L.chair, cw = 40;
    pf.O(c.x + cw / 2, c.y - 16, cw / 2, 9, "#5a1520"); pf.R(c.x, c.y - 16, cw, 22, "#5a1520");
    pf.O(c.x + cw / 2, c.y - 16, cw / 2 - 2, 7, "#7a1f2a"); pf.R(c.x + 2, c.y - 16, cw - 4, 20, "#7a1f2a");
    for (let k = 0; k < 3; k++) { pf.O(c.x + 10 + k * 10, c.y - 14, 1, 1, "#3a0a10"); pf.O(c.x + 15 + (k < 2 ? k * 10 : -100), c.y - 6, 1, 1, "#3a0a10"); } // ボタンどめ
    pf.R(c.x + 4, c.y - 20, cw - 8, 1, "#9a3040");
    pf.R(c.x - 7, c.y - 6, 9, 16, "#5a1520"); pf.O(c.x - 3, c.y - 6, 5, 4, "#7a1f2a"); pf.R(c.x + cw - 2, c.y - 6, 9, 16, "#5a1520"); pf.O(c.x + cw + 3, c.y - 6, 5, 4, "#7a1f2a"); // ひじ掛け
    pf.R(c.x - 6, c.y + 8, cw + 12, 6, "#4a1018");
    layers = { key: `${L.id}`, back, front };
  }

  // ---- 毎コマ描く所（夜空・カーテン・盤・回転スピーカー・鍵盤・校長）
  const PERF = { n: 0, sum: 0, last: 0 };
  function draw(t) {
    const cv = ui.cv, g = cv.getContext("2d");
    if (!g || !LAY) return;
    const t0 = performance.now();
    const L = LAY, F = L.floor, still = reduce();
    if (!layers || layers.key !== L.id) paintStatic(L);
    g.drawImage(layers.back, 0, 0);
    const { R, P, O, Ln } = pen(g);
    const album = !!(E.song && E.song.phase === "play"); // 針が下りて盤が回るのは、曲が鳴っているあいだ（指示書 094）
    // 夜の窓: 空・月・星（またたく）・遠くの街（窓の灯りが1つ、ときどき消える）
    const w = L.window;
    const sky = g.createLinearGradient(0, w.y, 0, w.y + w.h); sky.addColorStop(0, "#080e2a"); sky.addColorStop(1, "#1e2a5a");
    g.fillStyle = sky; g.fillRect(w.x, w.y, w.w, w.h);
    const mx = w.x + w.w * 0.76, my = w.y + w.h * 0.22;
    g.globalAlpha = 0.18; O(mx, my, 13, 13, "#f2eec0"); g.globalAlpha = 1;
    O(mx, my, 7, 7, "#f4f0c8"); O(mx + 3, my - 2, 6, 6, "#0c1432"); // 三日月
    for (let k = 0; k < 22; k++) {
      const sx = w.x + 2 + Math.floor(hash(k * 7 + 1) * (w.w - 4)), sy = w.y + 2 + Math.floor(hash(k * 11 + 3) * w.h * 0.55);
      if (Math.abs(sx - mx) < 10 && Math.abs(sy - my) < 10) continue;
      const tw = still ? 1 : (Math.sin(t / (500 + k * 37) + k) + 1) / 2;
      if (tw > 0.25) R(sx, sy, 1, 1, tw > 0.8 && k % 4 === 0 ? "#ffffff" : "#d8d4a8");
    }
    const base = w.y + w.h;
    for (let k = 0, x = w.x; x < w.x + w.w; k++) { // ビルの影と窓の灯り
      const bw = 7 + Math.floor(hash(k * 5 + 2) * 9), bh = 10 + Math.floor(hash(k * 13 + 5) * w.h * 0.3);
      R(x, base - bh, bw, bh, k % 2 ? "#0a0f22" : "#0d1328");
      for (let j = 0; j < 4; j++) {
        const wx = x + 2 + Math.floor(hash(k * 41 + j) * (bw - 3)), wy = base - bh + 3 + Math.floor(hash(k * 29 + j) * (bh - 5));
        if (hash(k * 61 + j) > 0.45) { const blink = k === 3 && j === 0 && !still && Math.floor(t / 4200) % 3 === 2; if (!blink) R(wx, wy, 1, 1, "#f0c060"); }
      }
      x += bw;
    }
    R(w.x + w.w / 2 - 1, w.y, 3, w.h, "#3a2414"); R(w.x, w.y + Math.round(w.h * 0.46), w.w, 3, "#3a2414"); R(w.x + w.w / 2 - 1, w.y, 1, w.h, "#5a3a20"); // 窓の桟
    // カーテン（すそが、ゆっくりゆれる）
    const sway = still ? 0 : Math.sin(t / 1800) * 2;
    for (const side of [-1, 1]) {
      const cx = side < 0 ? w.x - 18 : w.x + w.w + 4, cw = 14;
      P([[cx, w.y - 10], [cx + cw, w.y - 10], [cx + cw + (side < 0 ? sway : 0) + (side < 0 ? 2 : 0), base + 14], [cx + (side > 0 ? sway : 0) - (side > 0 ? 2 : 0), base + 14]], "#6a1a24");
      for (let k = 1; k < 4; k++) Ln(cx + k * 3.5, w.y - 9, cx + k * 3.5 + sway * (k / 4), base + 13, "#4a0e16");
      R(cx - 1, w.y + w.h * 0.55, cw + 2, 3, "#c9a24a"); // タッセル
    }
    // プレーヤー: 回る盤と針の腕（アルバムの紹介のあいだ、針が下りる）
    const p = L.player, dc = p.x + 16, dy = p.y - 1;
    O(dc, dy, 14, 4.5, "#111"); O(dc, dy, 10, 3.2, "#1c1c1c"); O(dc, dy, 6, 2, "#151515");
    O(dc, dy, 2.5, 1, album ? "#c0392b" : "#6a6a6a");
    if (album) { const a = still ? 0 : t / 300; R(dc + Math.cos(a) * 9, dy + Math.sin(a) * 3, 2, 1, "#5a5a5a"); }
    O(p.x + 33, p.y - 4, 2.5, 2.5, "#9a9a9a");
    if (album) Ln(p.x + 33, p.y - 4, dc + 6, dy, "#dcdcdc"); else Ln(p.x + 33, p.y - 4, p.x + 34, p.y + 4, "#dcdcdc");
    // 回転スピーカー: 格子の奥で回る影。格子は手前に描く
    const l = L.leslie, lw = l.w, lx0 = l.x - lw / 2;
    const spin = E.place === "organ" && !still;
    const ph = spin ? t / 160 : 0.6;
    for (const [yy, hh, sp] of [[l.y + 5, 15, 1], [l.y + 27, 20, -0.7]]) {
      const c = lx0 + 3 + (lw - 6) / 2 + Math.sin(ph * sp) * ((lw - 10) / 2);
      g.globalAlpha = 0.55; R(c - 3, yy + 1, 6, hh - 2, "#c9a24a"); g.globalAlpha = 0.3; R(c - 6, yy + 1, 12, hh - 2, "#8a6a3a"); g.globalAlpha = 1;
      for (let s = yy; s < yy + hh; s += 3) R(lx0 + 3, s, lw - 6, 1, "#7a4420");
    }
    // ギター: そばに立つと弦が光る
    const gt = L.guitar;
    if (E.place === "guitar" && !still && Math.floor(t / 300) % 2) Ln(gt.x, gt.y + 1, gt.x, gt.y + 67, "#f8ecb8");
    // 校長（後ろ姿。顔は見せない）。歩くとき・座るとき・話すときの小さな動き
    const moving = Math.abs(me.tx - me.x) > 0.5;
    if (moving) { const d = Math.sign(me.tx - me.x) * Math.min(Math.abs(me.tx - me.x), 1.8); me.x += d; me.ph += Math.abs(d); } else me.x = me.tx;
    const sit = !moving && (E.place === "organ" || E.place === "epiano");
    me.sit = sit;
    figure(g, R, O, me.x, sit ? F - 12 : F + 14, sit, moving ? me.ph : -1, t, still);
    g.drawImage(layers.front, 0, 0);
    const ms = performance.now() - t0;
    PERF.n++; PERF.sum += ms; PERF.last = ms;
  }
  // 校長の後ろ姿。cx は足元（座るときは腰かけ）のまん中、base はその高さ
  function figure(g, R, O, cx, base, sit, walk, t, still) {
    const look = LOOK, talking = E.typed < ((E.tl[E.ix] && E.tl[E.ix].text) || "").length;
    const breath = still ? 0 : (Math.sin(t / (talking ? 520 : 1500)) > 0.3 ? 1 : 0);
    const nod = still ? 0 : talking ? (Math.sin(t / 260) > 0.5 ? 1 : 0) : 0;
    const bob = walk >= 0 ? (Math.floor(walk / 4) % 2) : 0;
    const B = (x, y, w, h, c) => R(cx + x, base + y - bob, w, h, c);
    // 足元の影（明かりは右。影は左へ）
    g.globalAlpha = 0.3; O(cx - 6, (sit ? LAY.floor + 3 : base - 1), 14, 3, "#000"); g.globalAlpha = 1;
    let top;
    if (sit) {
      // 長いすに腰かける（鍵盤の前で、背中のまま）
      R(cx - 13, base, 26, 4, "#4a2a14"); R(cx - 13, base, 26, 1, "#6a3e22"); R(cx - 11, base + 4, 2, LAY.floor - base - 4, "#3a1a10"); R(cx + 9, base + 4, 2, LAY.floor - base - 4, "#3a1a10");
      B(-7, -3, 6, 3, look.suit); B(1, -3, 6, 3, look.suit);
      top = -40;
    } else {
      const s = walk >= 0 ? Math.sin(walk / 4) : 0, a = Math.round(s * 2);
      B(-7 + a, -3, 6, 3, look.shoe); B(1 - a, -3, 6, 3, look.shoe); B(-7 + a, -3, 3, 1, look.shoeHi); B(1 - a, -3, 3, 1, look.shoeHi);
      B(-6 + Math.round(a / 2), -24, 5, 21, look.suit); B(1 - Math.round(a / 2), -24, 5, 21, look.suit);
      B(-4 + Math.round(a / 2), -22, 1, 18, look.suitLo); B(3 - Math.round(a / 2), -22, 1, 18, look.suitLo); // ズボンの折り目
      top = -52;
    }
    const y0 = top - breath;
    // 上着（肩・背中の縫い目・すその切れ目）
    B(-10, y0 + 2, 20, 27 + breath, look.suit); B(-9, y0, 18, 3, look.suit);
    B(-10, y0 + 2, 2, 2, look.suitLo); B(8, y0 + 2, 2, 2, look.suitLo);
    B(-1, y0 + 4, 1, 22 + breath, look.suitLo); B(-1, y0 + 20 + breath, 1, 9, "#151820");
    B(-8, y0 + 3, 5, 1, look.suitHi); B(3, y0 + 3, 5, 1, look.suitHi);
    if (sit) {
      // 腕は前の鍵盤へ。指が動く
      const f = still ? 0 : (Math.floor(t / 170) % 3);
      B(-13, y0 + 3, 4, 12, look.suit); B(9, y0 + 3, 4, 12, look.suit);
      B(-14, y0 + 14 - (f === 1 ? 1 : 0), 3, 2, look.skin); B(11, y0 + 14 - (f === 2 ? 1 : 0), 3, 2, look.skin);
    } else {
      // 後ろで組んだ手
      B(-12, y0 + 3, 3, 15, look.suit); B(9, y0 + 3, 3, 15, look.suit);
      B(-9, y0 + 17, 18, 2, look.suitHi);
      B(-4, y0 + 18, 8, 4, look.skin); B(-1, y0 + 18, 1, 4, look.skinLo); B(-4, y0 + 21, 8, 1, look.skinLo);
      if (talking && !still && Math.sin(t / 700) > 0.6) B(2, y0 + 17, 3, 2, look.skin); // 話しながら指を少し動かす
    }
    B(-4, y0 - 2, 8, 3, look.shirt); // えり
    B(-3, y0 - 5, 6, 3, look.skin); B(-3, y0 - 3, 6, 1, look.skinLo); // 首
    // 後ろ頭（顔は見せない）。白いものが少し混じる
    B(-6 + nod, y0 - 17, 12, 12, look.hair); B(-5 + nod, y0 - 18, 10, 1, look.hair);
    B(-6 + nod, y0 - 10, 1, 4, look.gray); B(5 + nod, y0 - 10, 1, 4, look.gray); B(-3 + nod, y0 - 16, 2, 1, "#4a4038");
    B(-7 + nod, y0 - 12, 1, 4, look.skin); B(6 + nod, y0 - 12, 1, 4, look.skin); // 耳
  }
  let anim = 0;
  function loop(t) {
    if (!ui || ui.root.hidden || !ui.root.isConnected) { anim = 0; return; } // 部屋を出たら、描くのをやめる
    draw(t);
    anim = requestAnimationFrame(loop);
  }
  // 確認用: 物の範囲（点の位置）と、今の校長の範囲
  function boxes() {
    const L = LAY, F = L.floor;
    const o = L.organ, l = L.leslie, am = L.amp, gt = L.guitar, e = L.epiano, s = L.shelf, p = L.player, w = L.window, c = L.chair;
    const items = {
      shelf: { x: s.x, y: s.y, w: s.w, h: s.h }, window: { x: w.x - 18, y: w.y - 12, w: w.w + 36, h: w.h + 26 },
      player: p.top ? { x: p.x, y: p.y - 6, w: 39, h: 12 } : { x: p.x - 3, y: p.y - 6, w: 44, h: F - p.y + 6 },
      organ: { x: o.x - o.w / 2 - 3, y: o.y - 17, w: o.w + 6, h: F - o.y + 17 }, leslie: { x: l.x - l.w / 2, y: l.y, w: l.w, h: F - l.y },
      amp: { x: am.x - am.w / 2, y: am.y, w: am.w, h: F - am.y }, guitar: { x: gt.x - 13, y: gt.y - 11, w: 26, h: F - gt.y + 11 },
      epiano: { x: e.x - 3, y: e.y - 4, w: e.w + 6, h: F - e.y + 4 }, chair: { x: c.x - 7, y: c.y - 25, w: 54, h: 39 },
    };
    const sit = me.sit, base = sit ? F - 12 : F + 14, top = base + (sit ? -40 : -52) - 18;
    return { w: L.w, h: L.h, floor: F, items, me: { x: me.x - 14, y: top, w: 28, h: base - top, sit, place: E.place } };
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
    HIST.length = 0;
    BAD.clear(); NOPLAY = false;
    E.tl = []; E.ix = -1; E.phase = "open"; E.endSaid = false; E.extraAt = new Set(); E.marked = new Set(); E.paused = false; E.last = 0;
    stopSong();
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
    HIST.length = 0; // 出た吹き出しの記録は、入るたびに初めから
    if (ui) { ui.shelf.hidden = true; stopSong(); ui.card.dataset.key = ""; } // 部屋を出たら曲を止める。戻ったら、その話のアルバムから
  }
  function leave() { if (ctx.back) ctx.back(); else location.hash = "#/"; }
  const shown = () => { const r = doc.getElementById("office"); return !!(r && !r.hidden); };

  window.Office = {
    init(c) { ctx = { ...ctx, ...c }; }, show, hide, shown,
    // 見つけたときの見せ場（072）は、今の吹き出しの字が出終わるまで待つ（出ている間は、話が止まる）
    talking: () => shown() && !!E.tl[E.ix] && E.typed < E.tl[E.ix].text.length && !blocked(),
    // 確認用（tests/ だけが使う）
    _history: () => HIST.slice(),
    _state: () => ({ ix: E.ix, beat: E.tl[E.ix] ? beatInfo(E.tl[E.ix]) : null, paused: E.paused, blocked: shown() && blocked(), place: E.place, x: me.x, typed: E.typed }),
    _mem: () => JSON.parse(JSON.stringify(mem)), _reload: () => load(), _next: () => next(), _skip: (ms) => { const t = (E.tl[E.ix] || {}).text || ""; E.wait += ms; E.typed = t.length; if (ui) ui.text.textContent = t; tick(); },
    _data: () => S, _key: albumKey, _skipChats: () => [...SKIP_CHATS],
    _song: () => (E.song ? { album: albumKey(E.song.a), talk: E.song.t ? E.song.t.id : null, i: E.song.i, phase: E.song.phase, at: E.song.tm, dur: E.song.dur, left: E.song.queue.length, log: E.song.log.slice(), silent: !!E.silent } : null),
    _songs: () => SONGS, _done: () => JSON.parse(JSON.stringify(DONE)), _player: () => (PL && PL.info ? PL.info() : null),
    _play(k) { const a = albumByKey(k); if (!a || !canPlay(a)) return false; playNow(a); return true; },
    _beat(text, k) { const a = k ? albumByKey(k) : null; E.tl.splice(E.ix + 1, 0, { text, place: "window", card: a ? { kind: "album", a } : null }); go(E.ix + 1); return true; },
    _perf: () => ({ n: PERF.n, avg: PERF.n ? PERF.sum / PERF.n : 0, last: PERF.last }), _perfReset: () => { PERF.n = 0; PERF.sum = 0; },
    _boxes: () => (LAY ? boxes() : null),
    _place(p) { setPlace(p); me.x = me.tx; },
    _jump(talkId, step = 0) { const t = S && S.talks.find((x) => x.id === talkId); if (!t) return false; E.tl.splice(E.ix + 1, 0, ...talkBeats(t).slice(step)); go(E.ix + 1); return true; },
  };
})();
