/* 曲のプレーヤーの部品（指示書 118）。教室（docs/roomplayer.js。名札と黒板からの1曲も）・手帳（docs/heard.js）・探す窓（docs/songsearch.js）・特別授業で同じものを使う。
 * 初めて曲をかけるときに読む（廊下や教室を開くときには読まない）。中のプレーヤーは docs/ytplayer.js（校長室・図書室と同じ）。
 * - 動画の枠（200×200 より小さくしない）・曲名・知らせ・「止める」・閉じるボタン・スマホ（縦長: 下）と PC（横長: 右上か右下）の置き方・長い曲名の切り方は、ここだけで作る
 * - かけられなかった曲を覚えて次から飛ばすこと（指示書 112。記録そのものは docs/index.html に1つ）と、「聴いた曲」に残す曲名・人・場所（指示書 113）も、ここに1つだけ置く
 * Dock.make(o) → D。o = { id, p（class の頭）, label, kind: "list"（教室: 上の右、ボタンを1行に）| "one"（そのほか: 下の右）, body: [出ている間, 縦長, 横長] の body の class,
 *   place: 場所（"教室" など。関数でもよい）, vol: PC の音量のつまみ, who: 名前のボタンを押したとき, extra: [{ k, text, click }]（「止める」と閉じるの間）,
 *   close: { k, text, click }, stop: 後ろへ届かせないできごと, toggle: 「止める」を押したとき（なければ止める・続ける）, onYield, onPlace: 置き直したあと }
 * D = { el, ui, P, load(曲), place(), destroy() }。曲 = { video_id, title, artist, artist_id, place }。どのプレーヤーにも「☆」（好きな曲。指示書 119）が出る
 */
(function () {
  "use strict";
  const doc = document;
  const FINE = () => !!(window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches);
  const vol = () => (window.Office && window.Office.volume ? window.Office.volume() : 70);
  // ---- かけられなかった動画の記録（指示書 112）。校長室のレコードと同じ1つの記録（docs/index.html の window.ytMemo）
  const M = () => window.ytMemo;
  const blocked = (id) => M().blocked(id), block = (id) => M().block(id), videoSide = (code) => M().videoSide(code);
  // かからなかったときの理由（番号）。動画の側の理由なら覚えて true
  function failed(D) {
    const inf = D.P && D.P.info ? D.P.info() : null;
    const side = videoSide(inf && inf.err);
    if (side && D.song) block(D.song.video_id);
    return { side, code: inf && inf.err != null ? String(inf.err) : inf && !inf.ready ? "準備できず" : "番号なし" };
  }

  const css = `
.dk { position: fixed; z-index: 95; display: flex; gap: 8px; box-sizing: border-box; color: #f4f1e6; border: 2px solid #f4f1e6; font-family: var(--font, sans-serif); }
.dk.dk-list { padding: 8px; background: rgba(20, 40, 28, .96); border-radius: 12px; box-shadow: 0 4px 14px rgba(0,0,0,.45); }
.dk.dk-one { background: #1d3527; box-shadow: 0 6px 24px rgba(0,0,0,.6); }
.dk.dk-list.wide { top: max(10px, env(safe-area-inset-top)); right: 10px; width: 214px; flex-direction: column; }
.dk.dk-one.wide { right: 10px; bottom: 10px; width: 420px; padding: 6px; border-radius: 12px; }
.dk.tall { left: 0; right: 0; bottom: 0; height: calc(212px + env(safe-area-inset-bottom)); padding: 6px 8px calc(6px + env(safe-area-inset-bottom)); border-radius: 12px 12px 0 0; border-bottom: 0; }
.dk-yt { flex: none; position: relative; width: 200px; height: 200px; min-width: 200px; min-height: 200px; background: #000; border-radius: 6px; overflow: hidden; }
.dk-yt > *, .dk-yt iframe { position: absolute; inset: 0; width: 100%; height: 100%; border: 0; }
.dk-side { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.dk-song { margin: 0; font-size: 14px; line-height: 1.35; overflow-wrap: anywhere; }
.dk-msg { margin: 0; font-size: 13px; color: #ffd95a; }
.dk-msg:empty { display: none; }
.dk button { min-height: 44px; min-width: 44px; padding: 4px 10px; border: 2px solid #f4f1e6; border-radius: 8px; background: #f4f1e6; color: #1d3527; font: inherit; font-size: 14px; cursor: pointer; }
.dk button.dk-close { background: transparent; color: #f4f1e6; }
.dk-btns, .dk-row { display: flex; flex-wrap: wrap; gap: 6px; }
.dk-row .dk-toggle { flex: 1 1 0; }
.dk .dk-fav { flex: none; width: 44px; padding: 0; border-color: #ffd95a; background: transparent; color: #ffd95a; font-size: 22px; line-height: 1; }
.dk .dk-fav[aria-pressed="true"] { background: #ffd95a; color: #1d3527; }
.dk .dk-who { align-self: flex-start; max-width: 100%; padding: 2px 10px; border-color: #ffd95a; background: transparent; color: #ffd95a; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dk .dk-who[hidden] { display: none; }
.dk .ofc-vol { display: flex; align-items: center; gap: 8px; font-size: 13px; min-height: 36px; }
.dk .ofc-vol[hidden] { display: none; }
.dk .ofc-vol input { flex: 1; min-width: 0; height: 36px; margin: 0; accent-color: #f3d86b; cursor: pointer; }
/* スマホの縦: 右の欄は高さ200。ボタンは下にそろえ、長い曲名と知らせは行数を決めて、ボタンに重ねない */
.dk.tall .dk-side { gap: 4px; }
.dk.tall .dk-song, .dk.tall .dk-msg { display: -webkit-box; -webkit-box-orient: vertical; overflow: hidden; flex: none; }
.dk.tall .dk-msg { line-height: 1.3; }
.dk.tall .dk-msg:empty { display: none; }
.dk-one.tall .dk-song { -webkit-line-clamp: 3; }
.dk-one.tall .dk-row, .dk-one.tall > .dk-side > .dk-toggle { margin-top: auto; }
.dk-list.tall .dk-btns { gap: 4px; margin-top: auto; }
.dk-list.tall .dk-btns button { flex: 1 1 0; padding: 4px; white-space: nowrap; }
/* スマホの縦の教室: 「止める」「次へ」の下の行に「☆」と「一覧に戻る」（ボタンの行を増やさない） */
.dk-list.tall .dk-btns button.dk-fav { flex: none; order: 2; }
.dk-list.tall .dk-btns button.dk-close { order: 3; }
.dk-list.tall .dk-btns button.dk-close { flex: 1 1 0; }
.dk-list.tall .dk-song { font-size: 13px; -webkit-line-clamp: 5; }
.dk-list.tall .dk-song:has(+ .dk-msg:not(:empty)) { -webkit-line-clamp: 2; }
.dk-list.tall .dk-msg { font-size: 12px; -webkit-line-clamp: 4; }
.dk-list.tall .dk-who { font-size: 13px; flex: none; }
.dk-list.tall .dk-who:not([hidden]) + .dk-song { -webkit-line-clamp: 2; }
.dk-list.tall .dk-who:not([hidden]) + .dk-song:has(+ .dk-msg:not(:empty)) { -webkit-line-clamp: 1; }
`;
  function el(tag, cls, text) { const e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function addStyle() { if (doc.getElementById("dk-style")) return; const st = el("style"); st.id = "dk-style"; st.textContent = css; doc.head.append(st); }
  const ensureYT = () => window.loadJS("ytplayer.js", "YTPlayer");
  const tall = () => innerWidth < innerHeight;

  async function make(o) {
    const Y = await ensureYT();
    if (!Y) return null;
    addStyle();
    const p = o.p, c = (k) => `${p}-${k} dk-${k}`;
    const d = el("section", `dk dk-${o.kind || "one"}`);
    d.id = o.id;
    d.setAttribute("aria-label", o.label);
    const ui = { yt: el("div", c("yt")), song: el("p", c("song")), msg: el("p", c("msg")) };
    const side = el("div", c("side"));
    ui.msg.setAttribute("aria-live", "polite");
    const btn = (k, text, click, cls) => { const b = el("button", cls || c(k), text); b.type = "button"; b.addEventListener("click", click); return (ui[k] = b); };
    const D = { el: d, ui, P: null, song: null, o };
    if (o.who) { const w = btn("who", "", () => o.who(), c("who")); w.hidden = true; side.append(w); }
    side.append(ui.song, ui.msg);
    // 好きな曲の印（指示書 119）。押すと ★、もう一度で外す。記録は docs/ytplayer.js
    // 手帳のプレーヤー（o.fav: false）は、手帳の行の「☆」で印をつけるので、ここには出さない
    const fav = btn("fav", "☆", () => { if (!D.song || !window.YTPlayer) return; Y.favSet(D.song, !Y.favHas(D.song.video_id)); });
    const favNow = () => { const on = !!(D.song && Y.favHas(D.song.video_id)); fav.textContent = on ? "★" : "☆"; fav.setAttribute("aria-pressed", String(on)); fav.setAttribute("aria-label", on ? "好きな曲から外す" : "好きな曲に入れる"); fav.title = fav.getAttribute("aria-label"); fav.disabled = !D.song; };
    const useFav = o.fav !== false;
    if (useFav) { favNow(); doc.addEventListener("fav:changed", favNow); }
    const buttons = [btn("toggle", "止める", () => { if (o.toggle) o.toggle(D); else { const st = D.P.state(); if (st === "playing" || st === "buffering") D.P.pause(); else D.P.play(); } })];
    for (const x of o.extra || []) buttons.push(btn(x.k, x.text, x.click));
    buttons.push(btn(o.close.k, o.close.text, o.close.click, `${p}-${o.close.k} dk-close`));
    if (o.kind === "list") { const row = el("div", c("btns")); row.append(...(useFav ? [fav] : []), ...buttons); side.append(row); }
    else if (useFav) { const row = el("div", c("row")); row.append(fav, buttons.shift()); side.append(row, ...buttons); }
    else side.append(...buttons);
    if (o.vol) {
      const v = el("label", `ofc-vol ${p}-vol`), vin = el("input");
      vin.type = "range"; vin.min = "0"; vin.max = "100"; vin.step = "1"; vin.value = String(vol());
      vin.setAttribute("aria-label", "音量");
      vin.addEventListener("input", () => { if (window.Office && window.Office.setVolume) window.Office.setVolume(+vin.value); if (D.P && D.P.volume) D.P.volume(+vin.value); });
      v.append(el("span", "", "音量"), vin);
      v.hidden = !FINE();
      side.append(v);
      ui.vin = vin;
    }
    d.append(ui.yt, side);
    for (const ev of o.stop || ["pointerdown", "mousedown", "touchstart", "click"]) d.addEventListener(ev, (e) => e.stopPropagation()); // 後ろの画面に届かせない
    doc.body.append(d);
    // 30秒鳴った曲を、生徒手帳の「聴いた曲」に残す（指示書 113）。曲名・人・場所は、読ませた曲から
    const seen = new Map();
    D.P = Y.create(ui.yt, { volume: vol, onYield: () => o.onYield && o.onYield(D), meta: (id) => { const s = seen.get(id); return s ? { title: s.title, artist: s.artist, aid: s.artist_id, place: s.place || (typeof o.place === "function" ? o.place() : o.place) } : null; } });
    D.load = (s) => { D.song = s; seen.set(s.video_id, s); if (useFav) favNow(); D.P.load(s.video_id); };
    D.failed = () => failed(D);
    const [bOn, bTall, bWide] = o.body;
    D.place = () => {
      const t = tall();
      d.classList.toggle("tall", t); d.classList.toggle("wide", !t);
      let changed = false;
      for (const [k, v] of [[bOn, true], [bTall, t], [bWide, !t]]) if (doc.body.classList.contains(k) !== v) { doc.body.classList.toggle(k, v); changed = true; }
      if (ui.vin && doc.activeElement !== ui.vin && +ui.vin.value !== vol()) ui.vin.value = String(vol());
      if (o.onPlace) o.onPlace(changed);
    };
    window.addEventListener("resize", D.place);
    D.destroy = () => {
      window.removeEventListener("resize", D.place);
      doc.removeEventListener("fav:changed", favNow);
      try { D.P.pause(); if (D.P.dispose) D.P.dispose(); } catch (_) { /* よい */ }
      d.remove();
      const had = o.body.some((k) => doc.body.classList.contains(k));
      doc.body.classList.remove(...o.body);
      return had;
    };
    D.place();
    return D;
  }
  window.Dock = { make, blocked, block, videoSide, ensureYT, fine: FINE, volume: vol };
})();
