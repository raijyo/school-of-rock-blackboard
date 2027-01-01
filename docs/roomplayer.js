/* 教室のプレイリストを、その場で聴く（指示書 110）。
 * 一覧の「▶ 聴く」を押したときに初めて読む（廊下を開くときには読まない）。プレーヤーは校長室・図書室と同じ docs/ytplayer.js で、1つだけ作る。
 * - 1曲終わったら一覧の次の曲へ。かけられない曲は飛ばして、一覧のその曲に「ここではかけられません」。続けて3曲かけられなかったら止める
 * - 一覧を閉じても、教室・その教室の黒板・解説にいる間はかかり続ける。教室を出たら止める
 * - 画面の端の小さなプレーヤー: YouTube の映像（200×200 より小さくしない）・曲名・止める・次へ・一覧に戻る。PC は消えない音量のつまみ（校長室と同じ値）
 * - 置き方: 縦長の画面（スマホ）は下、横長の画面（PC）は右上。教室の絵は、そのぶん空けて描き直す（docs/school.js の resize）。
 *   黒板と解説は、画面をそのぶん狭くする（プレーヤーの下に黒板の字や解説の字が隠れないように）
 */
(function () {
  "use strict";
  const doc = document;
  const S = { room: null, name: "", songs: [], i: -1, P: null, dock: null, t: 0, bad: new Set(), fails: 0, skips: 0, pick: -1, note: "", state: "idle", msg: "", lastSt: "", since: 0, codes: new Map() };
  // 動画の側の理由でかからなかった動画の記録（校長室と同じもの。docs/office.js。指示書 112）
  const O = () => window.Office || {};
  const blockedId = (id) => !!(O().ytBlocked && O().ytBlocked(id));
  const blockedAt = (i) => !!(S.songs[i] && blockedId(S.songs[i].video_id));
  // 知らせの中の曲名は、全角12字ぶんまで（スマホのプレーヤーの欄に収める。曲名の全部は一覧に出ている）
  const shortName = (t) => { let w = 0, o = ""; for (const c of t) { w += c.charCodeAt(0) < 0x250 ? 0.5 : 1; if (w > 12) return `${o.trimEnd()}…`; o += c; } return o; };
  const skipNote = (i) => { const s = S.songs[i]; return s ? `「${shortName(s.title || s.artist || "この曲")}」はここではかけられないので、次の曲をかけます` : ""; };
  // 「?yterr」を付けて開いたときだけ、かけられなかった曲に YouTube のエラーの番号を添える（指示書 111 の調べもの。ふだんは出さない）
  const showCodes = /[?&]yterr(=|&|$)/.test(location.search);
  const FINE = () => !!(window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches);
  const vol = () => (window.Office && window.Office.volume ? window.Office.volume() : 70);

  const css = `
#rp-dock { position: fixed; z-index: 95; display: flex; gap: 8px; box-sizing: border-box; padding: 8px; background: rgba(20, 40, 28, .96); color: #f4f1e6;
  border: 2px solid #f4f1e6; border-radius: 12px; font-family: var(--font, sans-serif); box-shadow: 0 4px 14px rgba(0,0,0,.45); }
#rp-dock.wide { top: max(10px, env(safe-area-inset-top)); right: 10px; width: 214px; flex-direction: column; }
#rp-dock.tall { left: 0; right: 0; bottom: 0; height: calc(212px + env(safe-area-inset-bottom)); padding: 6px 8px calc(6px + env(safe-area-inset-bottom)); border-radius: 12px 12px 0 0; border-bottom: 0; }
.rp-yt { flex: none; position: relative; width: 200px; height: 200px; min-width: 200px; min-height: 200px; background: #000; border-radius: 6px; overflow: hidden; }
.rp-yt > *, .rp-yt iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }
.rp-side { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.rp-song { margin: 0; font-size: 14px; line-height: 1.35; overflow-wrap: anywhere; }
.rp-msg { margin: 0; font-size: 13px; color: #ffd95a; min-height: 0; }
.rp-msg:empty { display: none; }
.rp-btns { display: flex; flex-wrap: wrap; gap: 6px; }
.rp-btns button { min-height: 44px; min-width: 44px; padding: 4px 10px; border: 2px solid #f4f1e6; border-radius: 8px; background: #f4f1e6; color: #1d3527; font: inherit; font-size: 14px; cursor: pointer; }
.rp-btns button.rp-list { background: transparent; color: #f4f1e6; }
/* スマホの縦: 右の欄は幅130・高さ200ほど。「止める」「次へ」を横に並べ、長い曲名と知らせは行数を決めて、ボタンに重ねない */
#rp-dock.tall .rp-side { gap: 4px; }
#rp-dock.tall .rp-btns { gap: 4px; margin-top: auto; }
#rp-dock.tall .rp-btns button { flex: 1 1 0; padding: 4px; white-space: nowrap; }
#rp-dock.tall .rp-btns button.rp-list { flex: 1 1 100%; }
#rp-dock.tall .rp-song, #rp-dock.tall .rp-msg { display: -webkit-box; -webkit-box-orient: vertical; overflow: hidden; flex: none; }
#rp-dock.tall .rp-song { font-size: 13px; -webkit-line-clamp: 5; }
#rp-dock.tall .rp-song:has(+ .rp-msg:not(:empty)) { -webkit-line-clamp: 2; }
#rp-dock.tall .rp-msg { font-size: 12px; line-height: 1.3; -webkit-line-clamp: 4; }
#rp-dock.tall .rp-msg:empty { display: none; }
#rp-dock .ofc-vol { display: flex; align-items: center; gap: 8px; font-size: 13px; min-height: 36px; }
#rp-dock .ofc-vol[hidden] { display: none; }
#rp-dock .ofc-vol input { flex: 1; min-width: 0; height: 36px; margin: 0; accent-color: #f3d86b; cursor: pointer; }
body.rp-tall #school { bottom: calc(212px + env(safe-area-inset-bottom)); }
body.rp-tall #school .school-hint { display: none; }
body.rp-tall #classroom, body.rp-tall .deep { bottom: calc(212px + env(safe-area-inset-bottom)); }
body.rp-wide #classroom, body.rp-wide .deep { right: 228px; }
body.rp-tall .mini-map, body.rp-tall .items-open, body.rp-tall .mys-note-open { margin-bottom: calc(212px + env(safe-area-inset-bottom)); }
body.rp-tall #school .playlist-open { display: none; }
/* 縦長の画面では、上のボタン（廊下・棟の札・黒板）と下のボタン（？・持ち物・地図）を1行ずつに詰める。押せる物は44以上（指示書 111） */
body.rp-tall #school .school-skip { top: calc(max(8px, env(safe-area-inset-top))); bottom: auto; right: 10px; min-height: 44px; padding: 6px 14px; }
body.rp-tall #school[data-scene="classroom"] .school-back { top: calc(max(8px, env(safe-area-inset-top))); min-height: 44px; }
body.rp-tall #school[data-scene="classroom"] .school-sign.rp-row { top: calc(max(8px, env(safe-area-inset-top)) + 9px); }
body.rp-tall #school[data-scene="classroom"] #school-overlay > .tap-help { bottom: 8px; width: 44px; height: 44px; }
body.rp-tall .items-open, body.rp-tall .mys-note-open { height: 44px; }
body.rp-tall .mini-map { width: 88px; height: 44px; bottom: calc(8px + env(safe-area-inset-bottom)); }
body.rp-tall .mini-map-label { font-size: 13px; }
body.rp-dock .playlist-backdrop { padding-right: 236px; }
@media (orientation: portrait) { body.rp-dock .playlist-backdrop { padding-right: 12px; padding-bottom: calc(224px + env(safe-area-inset-bottom)); } }
/* スマホの縦の画面で曲をかけている間は、一覧の上の帯を細くして、3曲以上が一度に見えるようにする（指示書 111） */
@media (orientation: portrait) and (max-width: 480px) {
  body.rp-dock .playlist-backdrop { padding-top: 6px; padding-bottom: calc(218px + env(safe-area-inset-bottom)); }
  body.rp-dock .playlist-header { padding: 6px 10px 6px 14px; }
  body.rp-dock .playlist-all { padding: 6px 16px; }
  body.rp-dock .playlist-list li { padding: 8px 2px; }
}
.playlist-list li.rp-now { outline: 3px solid #ffd95a; outline-offset: 2px; border-radius: 6px; }
.playlist-list .rp-m { display: block; font-size: 13px; }
.playlist-list .rp-now-mark { color: #7a5a00; }
.playlist-list .rp-bad-mark { color: #a23b2a; }
`;
  function addStyle() {
    if (doc.getElementById("rp-style")) return;
    const st = doc.createElement("style");
    st.id = "rp-style";
    st.textContent = css;
    doc.head.append(st);
  }
  function el(tag, cls, text) { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function ensureYT() {
    if (window.YTPlayer) return Promise.resolve(window.YTPlayer);
    return window.loadFresh("ytplayer.js").then((code) => {
      if (!window.YTPlayer) { const sc = doc.createElement("script"); sc.textContent = `${code}\n//# sourceURL=ytplayer.js`; doc.body.append(sc); }
      return window.YTPlayer;
    }).catch(() => null);
  }

  // 教室・その教室の黒板・解説のどれかにいるか（ほかへ移ったら止める）
  function here() {
    const school = doc.getElementById("school");
    if (school && !school.hidden) return school.dataset.place === "classroom" && window.PlaylistButton && window.PlaylistButton.room && window.PlaylistButton.room() === S.room;
    const deep = doc.getElementById("deep");
    if (deep && !deep.hidden) return true;
    if (/^#\/deep\//.test(location.hash)) return true; // 解説を開くところ
    const m = /^#\/room\/([^/]+)/.exec(location.hash);
    return !!(m && decodeURIComponent(m[1]) === S.room);
  }
  // 縦長の画面は下、横長の画面は右上
  const tall = () => innerWidth < innerHeight;
  function placeDock() {
    if (!S.dock) return;
    const t = tall();
    S.dock.classList.toggle("tall", t);
    S.dock.classList.toggle("wide", !t);
    const want = { "rp-dock": true, "rp-tall": t, "rp-wide": !t };
    let changed = false;
    for (const [k, v] of Object.entries(want)) if (doc.body.classList.contains(k) !== v) { doc.body.classList.toggle(k, v); changed = true; }
    if (changed) window.dispatchEvent(new Event("resize")); // 教室の絵を、プレーヤーのぶん空けて描き直す
    placeSign();
  }
  function build() {
    addStyle();
    const d = el("section");
    d.id = "rp-dock";
    d.setAttribute("aria-label", "教室のプレーヤー");
    const yt = el("div", "rp-yt");
    const side = el("div", "rp-side");
    const song = el("p", "rp-song");
    const msg = el("p", "rp-msg");
    msg.setAttribute("aria-live", "polite");
    const btns = el("div", "rp-btns");
    const toggle = el("button", "rp-toggle", "止める");
    toggle.type = "button";
    toggle.addEventListener("click", () => { S.note = ""; const st = S.P && S.P.state(); if (st === "playing" || st === "buffering") { S.P.pause(); S.state = "paused"; } else if (S.P) { S.P.play(); S.state = "playing"; } tick(); });
    const next = el("button", "rp-next", "次へ");
    next.type = "button";
    next.addEventListener("click", () => { S.note = ""; S.pick = S.i + 1; go(S.i + 1, true); });
    const list = el("button", "rp-list", "一覧に戻る");
    list.type = "button";
    list.addEventListener("click", () => { if (window.PlaylistButton && window.PlaylistButton.openList) window.PlaylistButton.openList(S.room, S.name, S.songs); });
    btns.append(toggle, next, list);
    const v = el("label", "ofc-vol rp-vol");
    const vin = el("input");
    vin.type = "range"; vin.min = "0"; vin.max = "100"; vin.step = "1"; vin.value = String(vol());
    vin.setAttribute("aria-label", "音量");
    vin.addEventListener("input", () => { if (window.Office && window.Office.setVolume) window.Office.setVolume(+vin.value); if (S.P && S.P.volume) S.P.volume(+vin.value); });
    v.append(el("span", "", "音量"), vin);
    v.hidden = !FINE();
    side.append(song, msg, btns, v);
    d.append(yt, side);
    doc.body.append(d);
    d.addEventListener("pointerdown", (e) => e.stopPropagation());
    S.dock = d;
    S.ui = { yt, song, msg, toggle, next, vin };
    return yt;
  }
  async function start(room, name, songs, i) {
    if (S.room !== room || !S.dock) { stop(); S.room = room; S.name = name; S.songs = songs; S.bad = new Set(); S.codes = new Map(); }
    S.songs = songs;
    const Y = await ensureYT();
    if (!Y) { S.msg = "プレーヤーを読みこめませんでした"; return; }
    if (!S.dock) {
      const box = build();
      S.P = Y.create(box, { volume: vol, onYield: () => { if (S.state === "playing" || S.state === "loading") stop(); },
        // 30秒鳴った曲を、生徒手帳の「聴いた曲」に残す（指示書 113）
        meta: (id) => { const s = S.songs.find((x) => x.video_id === id); return s ? { title: s.title, artist: s.artist, aid: s.artist_id, place: "教室" } : null; } });
    }
    placeDock();
    S.fails = 0; S.skips = 0; S.pick = i;
    S.note = blockedAt(i) ? skipNote(i) : ""; // 覚えている曲を押したとき（一覧では押せないが、念のため）
    go(i, false);
    clearInterval(S.t);
    S.t = setInterval(tick, 300);
    window.addEventListener("resize", placeDock);
    window.addEventListener("hashchange", tick);
  }
  // i 番目の曲（かけられないと分かっている曲は飛ばす）
  function go(i, skipBad) {
    if (!S.P) return;
    const n = S.songs.length;
    let k = i;
    // かけられないと覚えている曲は、いつも飛ばす（指示書 112）。この回にかからなかった曲は、次へ進むときだけ飛ばす
    for (let c = 0; c < n && k < n && ((skipBad && S.bad.has(k)) || blockedAt(k)); c++) k++;
    if (k >= n) { S.state = "done"; S.msg = "一覧の最後の曲まで、かけ終わりました"; S.P.pause(); tick(); return; }
    S.i = k;
    const s = S.songs[k];
    S.ui.song.textContent = `♪ ${s.artist || ""} — ${s.title || ""}`;
    S.msg = "";
    S.state = "loading"; S.since = performance.now();
    S.P.load(s.video_id);
    mark();
    tick();
  }
  // 縦長の画面では、棟の札を「← 廊下」の右に並べる（上のボタンを1行に。指示書 111）。入らないときは今までどおり下
  function placeSign() {
    const sign = doc.querySelector("#school .school-sign"), back = doc.querySelector("#school .school-back"), skip = doc.querySelector("#school .school-skip");
    if (!sign) return;
    const on = doc.body.classList.contains("rp-tall") && back && back.getClientRects().length;
    if (!on) { sign.style.left = ""; sign.classList.remove("rp-row"); return; }
    const sr = doc.getElementById("school").getBoundingClientRect(), br = back.getBoundingClientRect(), kr = skip && skip.getClientRects().length ? skip.getBoundingClientRect() : null;
    const fits = !kr || br.right + 8 + sign.offsetWidth + 8 <= kr.left;
    sign.style.left = fits ? `${Math.round(br.right - sr.left + 8)}px` : "";
    sign.classList.toggle("rp-row", fits);
  }
  function tick() {
    if (!S.P || !S.dock) return;
    if (!here()) { stop(); return; }
    placeSign();
    const st = S.P.state();
    if (S.state === "paused" && st === "playing") { S.state = "playing"; S.msg = ""; } // 映像の中の ▶ で始めたとき
    if (S.state === "loading" || S.state === "playing" || S.state === "paused") {
      if (st === "playing") { S.state = "playing"; S.fails = 0; S.skips = 0; }
      else if (st === "ended") { go(S.i + 1, true); return; }
      // 端末が自動でかけるのを止めたとき（スマホ）は、映像の中の ▶ を押してもらう
      else if (S.state === "loading" && (st === "unstarted" || st === "cued") && performance.now() - S.since > 4000) { S.state = "paused"; S.msg = "映像の ▶ を押すと始まります"; }
      else if (st === "error") {
        const inf = S.P.info ? S.P.info() : null;
        S.codes.set(S.i, inf && inf.err != null ? String(inf.err) : inf && !inf.ready ? "準備できず" : "番号なし");
        S.bad.add(S.i);
        if (O().videoSide && O().videoSide(inf && inf.err)) {
          // 動画の側の理由（番号 100・101・150）: 3日覚えて、「続けて3曲」には数えずに次へ。続けて10曲なら止める（指示書 112）
          O().ytBlock(S.songs[S.i].video_id);
          S.skips++; mark();
          if (S.skips >= 10) { S.state = "stopped"; S.msg = "続けて10曲かけられなかったので、止めました"; S.P.pause(); }
          else { if (S.i === S.pick) S.note = skipNote(S.i); go(S.i + 1, true); return; }
        } else {
          // プレーヤーそのものがかけられない（番号のないエラー、読み込みが終わらない）: 覚えずに、続けて3曲で止める
          S.fails++; mark();
          if (S.fails >= 3) { S.state = "stopped"; S.msg = "続けて3曲かけられなかったので、止めました"; S.P.pause(); }
          else { go(S.i + 1, true); return; }
        }
      }
    }
    const on = S.state === "playing" || S.state === "loading";
    S.ui.toggle.textContent = on ? "止める" : "続ける";
    S.ui.toggle.disabled = S.state === "stopped" || S.state === "done";
    S.ui.next.disabled = S.i >= S.songs.length - 1;
    const shownMsg = S.msg || S.note;
    if (S.ui.msg.textContent !== shownMsg) S.ui.msg.textContent = shownMsg;
    if (S.ui.vin && doc.activeElement !== S.ui.vin && +S.ui.vin.value !== vol()) S.ui.vin.value = String(vol());
    placeDock();
  }
  // 一覧の中で、今かかっている曲と、かけられない曲を分かるように
  function mark() {
    const n = window.RoomPlayer && window.RoomPlayer.now();
    doc.querySelectorAll(".playlist-list > li").forEach((li, i) => {
      const blk = blockedId(li.dataset.vid), bad = blk || !!(n && n.bad.includes(i)), now = !!(n && n.i === i && !bad && n.state !== "stopped" && n.state !== "done");
      li.classList.toggle("rp-now", now);
      // 覚えている間は「▶ 聴く」を出さず、「YouTube ↗」だけ（指示書 112）
      const ls = li.querySelector(".playlist-listen");
      if (ls) ls.hidden = blk;
      for (const x of li.querySelectorAll(".playlist-blocked")) x.remove(); // 一覧を作ったときの印は、ここで出し直す
      let m = li.querySelector(".rp-m");
      if (!now && !bad) { if (m) m.remove(); return; }
      if (!m) { m = el("small"); li.querySelector(".playlist-details").append(m); }
      m.className = `rp-m ${now ? "rp-now-mark" : "rp-bad-mark"}`;
      m.textContent = now ? "♪ かかっています" : `ここではかけられません${showCodes && S.codes.has(i) ? `（${S.codes.get(i)}）` : ""}`;
    });
  }
  function stop() {
    clearInterval(S.t); S.t = 0;
    window.removeEventListener("resize", placeDock);
    window.removeEventListener("hashchange", tick);
    if (S.P) { try { S.P.pause(); if (S.P.dispose) S.P.dispose(); } catch (_) { /* よい */ } }
    if (S.dock) S.dock.remove();
    const had = doc.body.classList.contains("rp-tall") || doc.body.classList.contains("rp-wide");
    doc.body.classList.remove("rp-dock", "rp-tall", "rp-wide");
    placeSign();
    if (had) window.dispatchEvent(new Event("resize"));
    S.P = S.dock = S.ui = null; S.i = -1; S.state = "idle"; S.msg = ""; S.note = ""; S.room = null;
    mark();
  }
  window.RoomPlayer = {
    start, stop, mark,
    now: () => (S.dock ? { room: S.room, i: S.i, bad: [...S.bad], state: S.state } : null),
    _state: () => ({ room: S.room, i: S.i, state: S.state, fails: S.fails, skips: S.skips, bad: [...S.bad], msg: S.msg, note: S.note, yt: S.P ? S.P.state() : null }),
  };
})();
