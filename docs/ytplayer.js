/* YouTube の公式の埋め込みプレーヤー（IFrame Player API。youtube-nocookie.com）を作る所。校長室（指示書 094）と図書室・深い解説（指示書 099）で使う。
 *
 * YTPlayer.create(box, { volume }) で box の中にプレーヤーを1つ作り、同じものに次の曲を読ませて使う（スマホで2曲目から押さなくてよいように）。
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
    P.load = (id) => { quiet(); load(id); };
    P.play = () => { quiet(); play(); };
    P.dispose = () => { all.delete(me); };
    all.add(me);
    return P;
  }
  function create(box, opts = {}) {
    const fake = window.__OfficePlayer && window.__OfficePlayer(box);
    if (fake) return only({ P: fake, opts }, opts, fake);
    const P = make0(box, opts), me = { P, opts };
    return only(me, opts, P);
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
    };
  }
  window.YTPlayer = { create, fine: FINE };
})();
