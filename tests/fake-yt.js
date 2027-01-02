// 校長室のレコード（指示書 094）の確認で使う、偽物の YouTube のプレーヤー。本物の YouTube にはつながない。
// window.__fakeYT で決める: { dur: 曲の秒数, autoplay: false（端末が自動の再生を止める）, error: true（再生できない）, bad: [かけられない曲の ID]（指示書 110）,
//   codes: { 曲の ID: YouTube のエラーの番号 }・code: 番号（既定。なければ番号のないエラー）・notReady: true（プレーヤーが読めない）（指示書 112） }
// window.__fakeYTForce = "buffering" などにすると、そのあいだは止まって見える（読みこみ・広告の代わり）。
// 曲の時間は、校長室の早送り（window.__officeSpeed）と同じ速さで進む。window.__realYT が true なら使わない（本物を試す確認）
module.exports = function fakeYT() {
  window.__OfficePlayer = (box) => {
    if (window.__realYT) return null;
    const cfg = () => window.__fakeYT || {};
    let id = null, st = "unstarted", t = 0, last = performance.now(), allowed = cfg().autoplay !== false;
    const el = document.createElement("div");
    el.className = "fake-yt";
    el.style.cssText = "background:#111";
    box.append(el);
    const dur = () => (cfg().durations && cfg().durations[id]) || cfg().dur || 180;
    const step = () => {
      const now = performance.now();
      if (st === "playing" && !window.__fakeYTForce) { t += ((now - last) / 1000) * (+window.__officeSpeed || 1); if (t >= dur()) { t = dur(); st = "ended"; } }
      last = now;
    };
    const P = {
      load(v) { step(); id = v; t = 0; (window.__fakeYTLoads = window.__fakeYTLoads || []).push(v); (window.__fakeYTLoadAt = window.__fakeYTLoadAt || []).push(performance.now()); st = cfg().error || (cfg().bad && cfg().bad.includes(v)) ? "error" : allowed ? "playing" : "unstarted"; },
      play() { step(); allowed = true; if (st !== "ended" && st !== "error") st = "playing"; window.__fakeYTPlays = (window.__fakeYTPlays || 0) + 1; },
      pause() { step(); if (st === "playing") st = "paused"; },
      stop() { step(); if (st === "playing") st = "paused"; },
      volume(v) { window.__fakeYTVol = v; },
      seek(s) { step(); t = Math.max(0, Math.min(s, dur())); },
      time() { step(); return t; },
      duration() { return id ? dur() : 0; },
      state() { step(); return window.__fakeYTForce || st; },
      // 使い終わったプレーヤー（指示書 129）: 数える一覧から外し、枠も外す
      destroy() { step(); st = "paused"; const a = window.__fakeYTAll || [], k = a.indexOf(P); if (k >= 0) a.splice(k, 1); el.remove(); },
      info() { const c = cfg(), code = c.codes && id in c.codes ? c.codes[id] : c.code; return { st, ready: !c.notReady, err: st === "error" && code != null ? code : null }; },
    };
    window.__fakeYTPlayer = P;
    (window.__fakeYTAll = window.__fakeYTAll || []).push(P); // 2か所から同時に鳴らないかの確認（指示書 110）
    return P;
  };
};
