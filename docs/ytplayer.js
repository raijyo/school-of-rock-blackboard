/* YouTube の公式の埋め込みプレーヤー（IFrame Player API。youtube-nocookie.com）を作る所。校長室（指示書 094）と図書室・深い解説（指示書 099）で使う。
 *
 * YTPlayer.create(box, { volume, meta }) で box の中にプレーヤーを1つ作り、同じものに次の曲を読ませて使う（スマホで2曲目から押さなくてよいように）。
 * 返すもの: load(id)・play()・pause()・stop()・seek(秒)・time()・duration()・volume(0〜100)・state()・info()
 * state(): unstarted / playing / paused / buffering / ended / cued / error。エラーは、次の曲を読ませるまで消さない
 * 確認では、決まった返事をする偽物（window.__OfficePlayer。tests/fake-yt.js）を使う。
 * 2か所から同時に鳴らさない（指示書 110）: どれかのプレーヤーで曲を読ませる・かけると、ほかのプレーヤーは止め、opts.onYield() で知らせる
 * PC は、プレーヤーの中の小さな音量の線が押す前に消えて使いにくいので、校長室の札に消えないつまみを置く（スマホは本体の音量で変える）。その値を volume() でもらう
 */
(function () {
  "use strict";
  const doc = document;
  const FINE = () => !!(window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches);
  const all = new Set();
  // かける前に、ほかのプレーヤーを止める
  function only(me, opts, P) {
    const load = P.load.bind(P), play = P.play.bind(P);
    const quiet = () => { for (const o of all) if (o.P !== P) { try { o.P.pause(); } catch (_) { /* よい */ } if (o.opts.onYield) o.opts.onYield(); } };
    P.load = (id) => { quiet(); me.id = id; me.ms = 0; me.kept = false; me.at = 0; load(id); };
    P.play = () => { quiet(); play(); };
    // 使い終わったら、プレーヤーの中身も片づける（YouTube の側に残ったままにしない。指示書 129）
    P.dispose = () => { all.delete(me); try { if (P.destroy) P.destroy(); } catch (_) { /* よい */ } };
    all.add(me);
    if (!watching) watching = setInterval(watch, 500);
    return P;
  }
  // ---- 聴いた曲（指示書 113）: 鳴っていた時間だけを足し（早送り・一時停止は数えない）、30秒になったら端末に残す。
  // 曲名・人・場所は、作った所が opts.meta(動画の番号) で返す。記録は localStorage の "heard.v1" だけ（どこにも送らない）
  const HEARD = "heard.v1", HEARD_MAX = 200, HEARD_MS = 30000;
  let watching = 0;
  function watch() {
    const now = performance.now(), sp = +window.__officeSpeed || 1; // 確認の早送り（校長室と同じ）
    for (const me of all) {
      let st = "";
      try { st = me.P.state(); } catch (_) { st = ""; }
      if (st === "playing" && me.id && me.at) me.ms += Math.min(2000, now - me.at) * sp;
      me.at = st === "playing" ? now : 0;
      if (!me.kept && me.id && me.ms >= HEARD_MS) { me.kept = true; keep(me.opts.meta ? me.opts.meta(me.id) : null, me.id); }
    }
  }
  function heardList() {
    try { const v = JSON.parse(localStorage.getItem(HEARD) || "null"); return v && Array.isArray(v.songs) ? v.songs.filter((x) => x && typeof x.v === "string") : []; } catch (_) { return []; }
  }
  function heardSave(list) { try { localStorage.setItem(HEARD, JSON.stringify({ v: 1, songs: list.slice(0, HEARD_MAX) })); } catch (_) { /* 書けなくても、その場では聴ける */ } }
  // 同じ曲（同じ動画、または同じ人の同じ題）は1つにまとめ、いちばん新しい日にする
  function keep(m, id) {
    if (!m || !m.title) return;
    const x = { v: id, t: String(m.title).slice(0, 120), a: String(m.artist || "").slice(0, 80), i: String(m.aid || "").slice(0, 60), p: String(m.place || "").slice(0, 20), at: Date.now() };
    const same = (y) => y.v === x.v || (y.t === x.t && y.a === x.a);
    heardSave([x, ...heardList().filter((y) => !same(y))]);
    doc.dispatchEvent(new CustomEvent("heard:changed"));
  }
  function heardDrop(id) { heardSave(heardList().filter((y) => y.v !== id)); doc.dispatchEvent(new CustomEvent("heard:changed")); }
  // ---- 好きな曲（指示書 119）: プレーヤーの「☆」で印をつけた曲。localStorage の "fav.v1" だけ（どこにも送らない）。新しい順
  const FAV = "fav.v1", FAV_MAX = 500;
  function favList() {
    try { const v = JSON.parse(localStorage.getItem(FAV) || "null"); return v && Array.isArray(v.songs) ? v.songs.filter((x) => x && typeof x.v === "string" && x.v) : []; } catch (_) { return []; }
  }
  const favHas = (id) => !!id && favList().some((y) => y.v === id);
  // s = { video_id, title, artist, artist_id }。on が false なら外す
  function favSet(s, on) {
    if (!s || !s.video_id) return;
    const rest = favList().filter((y) => y.v !== s.video_id);
    const list = on ? [{ v: s.video_id, t: String(s.title || "").slice(0, 120), a: String(s.artist || "").slice(0, 80), i: String(s.artist_id || "").slice(0, 60), at: Date.now() }, ...rest] : rest;
    try { localStorage.setItem(FAV, JSON.stringify({ v: 1, songs: list.slice(0, FAV_MAX) })); } catch (_) { /* 書けなくても、その場では聴ける */ }
    doc.dispatchEvent(new CustomEvent("fav:changed"));
  }
  function create(box, opts = {}) {
    const fake = window.__OfficePlayer && window.__OfficePlayer(box);
    if (fake) return only({ P: logged(fake), opts }, opts, fake);
    const P = logged(make0(box, opts)), me = { P, opts };
    return only(me, opts, P);
  }
  // 不具合の記録（指示書 126。index.html の window.bbLog）に、読んだ動画の番号・状態の変わり目・YouTube の番号つきの失敗を残す
  function logged(P) {
    if (!P || P.__logged) return P;
    P.__logged = true;
    const L = () => window.bbLog;
    let id = null, last = null;
    const load0 = P.load.bind(P), state0 = P.state.bind(P);
    P.load = (v) => { id = v; last = null; if (L()) L().add("player", `曲を読む: ${v}`); return load0(v); };
    P.state = () => {
      const s = state0();
      if (s !== last && id) {
        last = s;
        if (L()) {
          if (s === "error") { const inf = P.info ? P.info() : null; L().add("player", `かけられない: ${id}（${inf && inf.err != null ? inf.err : inf && inf.ready === false ? "準備できず" : "番号なし"}）`, true); }
          else L().add("player", `${id}: ${s}`);
        }
      }
      return s;
    };
    return P;
  }
  function make0(box, opts) {
    const vol = () => (opts.volume ? opts.volume() : 70);
    const MAP = { "-1": "unstarted", 0: "ended", 1: "playing", 2: "paused", 3: "buffering", 5: "cued" };
    let p = null, st = "unstarted", want = null, ready = false, err = null;
    const holder = doc.createElement("div");
    box.append(holder);
    // 読みこめないまま15秒たったら、再生できなかったことにする（止まったままにしない）
    setTimeout(() => { if (!ready && st === "unstarted") st = "error"; }, 15000);
    const call = (f, ...a) => { try { return p && p[f] ? p[f](...a) : 0; } catch (_) { return 0; } };
    const make = () => {
      try {
        p = new window.YT.Player(holder, {
          host: "https://www.youtube-nocookie.com", width: "100%", height: "100%",
          playerVars: { playsinline: 1, rel: 0, controls: FINE() ? 0 : 1, modestbranding: 1, origin: location.origin },
          events: {
            onReady: () => { ready = true; if (FINE()) call("setVolume", vol()); if (want) p.loadVideoById(want); },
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
    return {
      load(id) { want = id; st = "unstarted"; err = null; if (ready) call("loadVideoById", id); },
      play() { call("playVideo"); }, pause() { call("pauseVideo"); }, stop() { call("stopVideo"); },
      seek(sec) { call("seekTo", sec, true); }, time() { return +call("getCurrentTime") || 0; }, duration() { return +call("getDuration") || 0; },
      volume(v) { call("unMute"); call("setVolume", v); },
      state() { return st; },
      info() { return { st, ready, err, api: !!(window.YT && window.YT.Player), raw: call("getPlayerState"), frame: !!box.querySelector("iframe") }; },
      destroy() { want = null; ready = false; call("destroy"); p = null; },
    };
  }
  window.YTPlayer = { create, fine: FINE, heard: heardList, heardDrop, fav: favList, favHas, favSet };
})();
