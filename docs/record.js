// 記録を移す（指示書 101）: この端末の記録を1つのファイルに書き出し、ほかの端末で読みこむ。どこのサーバーにも送らない。
// 「この学校について」の「記録を移す」を開いたときだけ読む（廊下では読まない）。
// 移す記録の名前は LIST に1か所で並べる。localStorage にあって LIST にない名前は unknownKeys() が返す（tests/record.spec.js が見張る）。
// 読みこむファイルは信用しない: 大きさ・形・名前・値の形を確かめ、一覧にない名前は捨てる。画面に出す字は textContent だけで、HTML として扱わない。
// 謎解きのノートの言葉と、最後に言われた言葉は書き出さない（答えや場所が読めないように。番号や印は残す）。
(function () {
  "use strict";
  const APP = "music-school-record", VER = 1, MAX = 2 * 1024 * 1024, MAX_VALUE = 512 * 1024;
  const UNDO = "record.undo";
  // 形: obj（JSON の {}）、arr（JSON の []）、json（{} か []）、num（数の字）、day（日付の字）、flag（"1"）、text（短い字）
  const LIST = {
    carry: {
      "items.v1": "obj", "mystery.v1": "obj", "mystery2.v1": "obj", "office.v1": "obj", "principal.v1": "obj",
      "hearts": "json", "school.read": "obj", "school.grade": "num", "school.visits": "obj", "school.listens": "obj", "school.attn": "obj",
      "posters.v1": "obj", "lessons.seen.v1": "obj", "career.seen": "arr", "career.owned": "arr", "news.seen": "text",
      "tour.v1": "obj", "travel.seen": "num", "school.duty": "text", "school.requests": "arr",
      "library.reading": "obj", // 図書室の読みかけ（指示書 107）。本ごとに段落・割合・時刻
      "heard.v1": "obj", // 聴いた曲（指示書 113）。曲ごとに動画の番号・曲名・人・場所・時刻
      "fav.v1": "obj", // 好きな曲（指示書 119）。曲ごとに動画の番号・曲名・人・印をつけた時刻
      "tt.done": "obj", // 今日の時間割を4つとも終えた日（指示書 125）。{ "2027-01-02": 1 }
    },
    carryPrefix: { "touch.tour.": "flag", "library.seen.": "day" },
    // 移さないもの（その端末だけの設定と、一時の印）。報告の表と同じ
    // yt.blocked.v1: この端末でかからなかった動画（3日。端末や国で違うので移さない。指示書 112）
    // year.last: その年の音楽で最後に見た年（指示書 124。次に開く年だけなので移さない）
    // debug.log: 不具合の記録（指示書 126。その端末で起きたことなので移さない）
    // tt.plan・tt.hist: 今日の時間割とこれまでの読む人（指示書 125）。移した先の端末で、その日の分を作り直す（終えた日の印 tt.done は移す）
    skip: ["panel.w", "read.text", "orient", "regionFilter", "sound.v1", "board.menuUsed", "school.requester", "debug.backup", "yt.blocked.v1", "year.last", "tt.plan", "tt.hist", "debug.log", UNDO],
    skipPrefix: ["deep.pos."],
  };
  const DEBUG_KEYS = ["items.v1", "mystery.v1", "mystery2.v1", "school.grade", "posters.v1"]; // app.js の DEBUG_KEYS と同じ
  const kindOf = (k) => LIST.carry[k] || Object.entries(LIST.carryPrefix).find(([p]) => k.startsWith(p) && /^[a-z0-9]{1,20}$/i.test(k.slice(p.length)))?.[1] || null;
  const skipped = (k) => LIST.skip.includes(k) || LIST.skipPrefix.some((p) => k.startsWith(p));
  const LS = {
    keys() { try { const out = []; for (let i = 0; i < localStorage.length; i++) out.push(localStorage.key(i)); return out; } catch (_) { return []; } },
    get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch (_) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (_) { /* よい */ } },
  };
  function unknownKeys() { return LS.keys().filter((k) => k && !kindOf(k) && !skipped(k)); }

  // ---------------------------------------------------------------- 値の形
  const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
  function valid(kind, raw) {
    if (typeof raw !== "string" || raw.length > MAX_VALUE) return false;
    if (kind === "num") return /^\d{1,9}$/.test(raw);
    if (kind === "day") return /^\d{4}-\d{2}-\d{2}([T ][\d:.Z+-]{0,20})?$/.test(raw);
    if (kind === "flag") return raw === "1";
    if (kind === "text") return raw.length <= 200 && !/[<>]/.test(raw);
    let v;
    try { v = JSON.parse(raw); } catch (_) { return false; }
    return kind === "obj" ? isObj(v) : kind === "arr" ? Array.isArray(v) : isObj(v) || Array.isArray(v);
  }
  // 謎解きの記録は、ノートの言葉と最後の言葉を外す（番号・印だけ）
  function scrub(k, raw) {
    // 校長室の記録の「かからなかった盤」は、端末や国で違うので移さない（指示書 112）
    if (k === "office.v1") { try { const v = JSON.parse(raw); if (v && typeof v === "object" && "bad" in v) { v.bad = {}; return JSON.stringify(v); } } catch (_) { /* そのまま */ } return raw; }
    if (k !== "mystery.v1" && k !== "mystery2.v1") return raw;
    try {
      const v = JSON.parse(raw);
      if (Array.isArray(v.notes)) v.notes = v.notes.filter((n) => n && typeof n.k === "string").map((n) => ({ k: n.k }));
      if ("lastSay" in v) v.lastSay = "";
      return JSON.stringify(v);
    } catch (_) { return raw; }
  }

  // ---------------------------------------------------------------- 書き出す
  function collect() {
    const keys = {};
    let backup = null;
    try { backup = JSON.parse(LS.get("debug.backup") || "null"); } catch (_) { backup = null; }
    for (const k of LS.keys()) {
      const kind = kindOf(k);
      if (!kind) continue;
      let raw = LS.get(k);
      // デバッグの間は、元の持ち物のほう（debug.backup）を書き出す
      if (isObj(backup) && DEBUG_KEYS.includes(k)) raw = typeof backup[k] === "string" ? backup[k] : null;
      if (raw != null && valid(kind, raw)) keys[k] = scrub(k, raw);
    }
    if (isObj(backup)) for (const k of DEBUG_KEYS) if (!(k in keys) && typeof backup[k] === "string" && valid(kindOf(k), backup[k])) keys[k] = scrub(k, backup[k]);
    return { app: APP, v: VER, at: new Date().toISOString(), keys };
  }
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  function fileOf() {
    const text = JSON.stringify(collect(), null, 1);
    const name = `音楽の学校の記録_${today()}.json`;
    return { text, name, blob: new Blob([text], { type: "application/json" }) };
  }
  function download() {
    const f = fileOf();
    const a = document.createElement("a");
    a.href = URL.createObjectURL(f.blob);
    a.download = f.name;
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    return f;
  }
  function canShare() {
    try { const f = new File(["{}"], "a.json", { type: "application/json" }); return !!(navigator.canShare && navigator.share && navigator.canShare({ files: [f] })); } catch (_) { return false; }
  }
  async function share() {
    const f = fileOf();
    const file = new File([f.blob], f.name, { type: "application/json" });
    try { await navigator.share({ files: [file], title: "音楽の学校の記録" }); return true; } catch (_) { return false; }
  }

  // ---------------------------------------------------------------- 読みこむ
  // 返すもの: { ok, why } か { ok: true, rec: { at, keys } }。keys は確かめたものだけ
  function parse(text, size) {
    if ((size != null ? size : text.length) > MAX) return { ok: false, why: "ファイルが大きすぎます（2MBまで）。" };
    let v;
    try { v = JSON.parse(text); } catch (_) { return { ok: false, why: "ファイルが壊れているか、記録のファイルではありません。" }; }
    if (!isObj(v) || v.app !== APP || !isObj(v.keys)) return { ok: false, why: "音楽の学校の記録のファイルではありません。" };
    if (v.v !== VER) return { ok: false, why: "この記録のファイルは、今の学校では読めない形です。" };
    const keys = {};
    for (const [k, raw] of Object.entries(v.keys)) { const kind = kindOf(k); if (kind && valid(kind, raw)) keys[k] = scrub(k, raw); } // 一覧にない名前と、形の違う値は捨てる
    const at = typeof v.at === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(v.at) && !isNaN(Date.parse(v.at)) ? v.at : ""; // 日時の形だけ（ブラウザはほかの字も日付に読んでしまう）
    return { ok: true, rec: { at, keys } };
  }
  // 中身の見出し（いつ・読んだ本・ハート・謎解きの章）。答えや場所は出さない
  function summary(keys) {
    const j = (k) => { try { return JSON.parse(keys[k] || "null"); } catch (_) { return null; } };
    const read = j("school.read"), hearts = j("hearts"), m1 = j("mystery.v1"), m2 = j("mystery2.v1");
    const books = read && isObj(read.people) ? Object.values(read.people).filter((x) => x && x.deep).length : 0;
    const solved = (m) => (m && isObj(m.solved) ? Object.values(m.solved).filter(Boolean).length : 0);
    let mys = "まだ始めていない";
    if (m2 && m2.started) mys = m2.doneAt ? "第2章を解いた" : "第2章の途中";
    else if (m1 && m1.started) mys = m1.doneAt ? "第1章を解いた" : `第1章の途中（解いた謎 ${solved(m1)}）`;
    const hl = Array.isArray(hearts) ? hearts : hearts && Array.isArray(hearts.hearts) ? hearts.hearts : [];
    return { books, hearts: hl.length, mys };
  }

  // ---------------------------------------------------------------- 合わせる
  const DAY = /^\d{4}-\d{2}-\d{2}/;
  const keyOfItem = (x) => (isObj(x) ? (typeof x.id === "string" ? `id:${x.id}` : typeof x.k === "string" ? `k:${x.k}` : typeof x.qid === "string" ? `q:${x.qid}` : null) : null);
  // 2つの値を、どちらも減らさずに合わせる: 配列は足す（id か k が同じものは中を合わせる）、数は大きいほう、真偽はどちらか、日付は新しいほう、
  // 字は今のほう（空なら来たほう）、{} は中を合わせる
  function mergeVal(a, b) {
    if (a === undefined || a === null) return b;
    if (b === undefined || b === null) return a;
    if (Array.isArray(a) && Array.isArray(b)) {
      const out = a.slice(), idx = new Map(), seen = new Set(a.map((x) => JSON.stringify(x)));
      a.forEach((x, i) => { const k = keyOfItem(x); if (k) idx.set(k, i); });
      for (const x of b) {
        const k = keyOfItem(x);
        if (k && idx.has(k)) { out[idx.get(k)] = mergeVal(out[idx.get(k)], x); continue; }
        const s = JSON.stringify(x);
        if (seen.has(s)) continue;
        seen.add(s); if (k) idx.set(k, out.length); out.push(x);
      }
      return out;
    }
    if (isObj(a) && isObj(b)) { const out = { ...a }; for (const [k, v] of Object.entries(b)) out[k] = mergeVal(a[k], v); return out; }
    if (typeof a === "number" && typeof b === "number") return Math.max(a, b);
    if (typeof a === "boolean" && typeof b === "boolean") return a || b;
    if (typeof a === "string" && typeof b === "string") { if (!a) return b; if (DAY.test(a) && DAY.test(b)) return a > b ? a : b; return a; }
    return a;
  }
  // 謎解きは、進んでいるほうを使う（2つを混ぜると、解いていない謎が解けたことになるため）
  const progress = (m) => (isObj(m) ? (m.doneAt ? 1e6 : 0) + (isObj(m.solved) ? Object.values(m.solved).filter(Boolean).length * 1000 : 0) + (Array.isArray(m.have) ? m.have.length * 10 : 0) + (Array.isArray(m.notes) ? m.notes.length : 0) + (m.started ? 1 : 0) : -1);
  function mergeKey(k, cur, inc) {
    if (cur == null) return inc;
    const kind = kindOf(k);
    if (kind === "num") return String(Math.max(+cur || 0, +inc || 0));
    if (kind === "day") return cur > inc ? cur : inc;
    if (kind === "flag") return "1";
    if (kind === "text") return k === "news.seen" ? (cur > inc ? cur : inc) : cur || inc;
    let a, b;
    try { a = JSON.parse(cur); } catch (_) { return inc; }
    try { b = JSON.parse(inc); } catch (_) { return cur; }
    if (k === "mystery.v1" || k === "mystery2.v1") return progress(b) > progress(a) ? inc : cur;
    // 読みかけ（指示書 107）: 本ごとに、新しく読んだほうを使う（段落と割合は混ぜない）。多くて3冊
    if (k === "library.reading" && isObj(a) && isObj(b)) {
      const at = (x) => (isObj(x) && typeof x.at === "string" ? x.at : "");
      const out = { ...a };
      for (const [id, x] of Object.entries(b)) if (at(x) > at(out[id])) out[id] = x;
      return JSON.stringify(Object.fromEntries(Object.entries(out).sort((p, q) => at(q[1]).localeCompare(at(p[1]))).slice(0, 3)));
    }
    // 聴いた曲（指示書 113）と好きな曲（119）: 同じ動画は新しいほうを使い、新しい順に多くて200曲（好きな曲は500曲）
    if ((k === "heard.v1" || k === "fav.v1") && isObj(a) && isObj(b)) {
      const by = new Map();
      for (const x of [...(Array.isArray(a.songs) ? a.songs : []), ...(Array.isArray(b.songs) ? b.songs : [])]) if (isObj(x) && typeof x.v === "string" && (!by.has(x.v) || (+x.at || 0) > (+by.get(x.v).at || 0))) by.set(x.v, x);
      return JSON.stringify({ v: 1, songs: [...by.values()].sort((p, q) => (+q.at || 0) - (+p.at || 0)).slice(0, k === "fav.v1" ? 500 : 200) });
    }
    return JSON.stringify(mergeVal(a, b));
  }
  function carriedNow() { const out = {}; for (const k of LS.keys()) if (kindOf(k)) out[k] = LS.get(k); return out; }
  // 読みこむ: 今の記録を1つだけ控えてから。mode は "merge"（合わせる）か "replace"（置きかえる）
  function apply(rec, mode) {
    if (LS.get("debug.backup")) return { ok: false, why: "デバッグを終えてから読みこんでください。" };
    const now = carriedNow();
    if (!LS.set(UNDO, JSON.stringify({ at: new Date().toISOString(), keys: now }))) return { ok: false, why: "この端末に控えを残せないので、読みこめませんでした。" };
    if (mode === "replace") for (const k of Object.keys(now)) LS.del(k);
    for (const [k, v] of Object.entries(rec.keys)) LS.set(k, mode === "replace" ? v : mergeKey(k, now[k], v));
    return { ok: true };
  }
  function undoInfo() { try { const u = JSON.parse(LS.get(UNDO) || "null"); return u && isObj(u.keys) ? u : null; } catch (_) { return null; } }
  function undo() {
    const u = undoInfo();
    if (!u) return false;
    for (const k of Object.keys(carriedNow())) LS.del(k);
    for (const [k, v] of Object.entries(u.keys)) if (kindOf(k) && typeof v === "string") LS.set(k, v);
    LS.del(UNDO);
    return true;
  }

  // ---------------------------------------------------------------- 画面（「この学校について」の中）
  const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; };
  const btn = (label, cls, fn) => { const b = el("button", cls, label); b.type = "button"; b.addEventListener("click", fn); return b; };
  const when = (iso) => { const d = new Date(iso); return isNaN(d) ? "いつか分からない" : `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}時${String(d.getMinutes()).padStart(2, "0")}分`; };
  function addStyle() {
    if (document.getElementById("rec-style")) return;
    const s = document.createElement("style");
    s.id = "rec-style";
    s.textContent = `.rec-acts { display: flex; flex-wrap: wrap; gap: 8px; margin: 8px 0; }
.rec-acts .chip, .rec-view .chip { min-height: 44px; }
.rec-msg, .rec-bad, .rec-done, .rec-head { font-size: 16px; line-height: 1.7; margin: 6px 0; overflow-wrap: anywhere; }
.rec-bad { color: #ffb4a8; }
.rec-sum { margin: 4px 0 8px; padding-left: 1.2em; font-size: 16px; line-height: 1.7; }
.rec-mode { display: flex; flex-direction: column; gap: 6px; margin: 6px 0 10px; }
.rec-opt { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-height: 44px; font-size: 16px; cursor: pointer; }
.rec-opt input { width: 22px; height: 22px; margin: 0; }
.rec-opt small { flex-basis: 100%; padding-left: 28px; font-size: 14px; color: var(--chalk-dim, #cfc6ae); }`;
    document.head.append(s);
  }
  function mount(box, reload) {
    addStyle();
    box.replaceChildren();
    const msg = el("p", "rec-msg");
    msg.setAttribute("aria-live", "polite");
    const out = btn("この端末の記録を書き出す", "chip rec-export", () => { const f = download(); msg.textContent = `「${f.name}」を保存しました。ほかの端末で「ほかの端末の記録を読みこむ」から開いてください。`; });
    const acts = el("div", "rec-acts");
    acts.append(out);
    if (canShare()) acts.append(btn("共有で送る", "chip rec-share", async () => { if (await share()) msg.textContent = "送りました。"; }));
    const file = el("input");
    file.type = "file";
    file.accept = ".json,application/json";
    file.hidden = true;
    const inBtn = btn("ほかの端末の記録を読みこむ", "chip rec-import", () => file.click());
    acts.append(inBtn, file);
    const view = el("div", "rec-view");
    box.append(acts, msg, view);
    const u = undoInfo();
    if (u) {
      const ub = btn("元に戻す", "chip rec-undo", () => { if (undo()) reload(); });
      view.append(el("p", "rec-done", `${when(u.at)}に記録を読みこみました。読みこむ前に戻せます。`), ub);
    }
    file.addEventListener("change", async () => {
      const f = file.files && file.files[0];
      file.value = "";
      if (!f) return;
      if (f.size > MAX) { show({ ok: false, why: "ファイルが大きすぎます（2MBまで）。" }); return; }
      let text = "";
      try { text = await f.text(); } catch (_) { show({ ok: false, why: "ファイルを読めませんでした。" }); return; }
      show(parse(text, f.size));
    });
    function show(r) {
      view.replaceChildren();
      if (!r.ok) { view.append(el("p", "rec-bad", `読みこみませんでした: ${r.why}`)); return; }
      const s = summary(r.rec.keys);
      const ul = el("ul", "rec-sum");
      for (const t of [`いつの記録: ${r.rec.at ? when(r.rec.at) : "分からない"}`, `読んだ本: ${s.books}冊`, `ハート: ${s.hearts}`, `謎解き: ${s.mys}`]) ul.append(el("li", "", t));
      const pick = el("div", "rec-mode");
      pick.setAttribute("role", "radiogroup");
      pick.setAttribute("aria-label", "読みこみ方");
      const radio = (val, label, on, note) => {
        const lab = el("label", "rec-opt"), r0 = el("input");
        r0.type = "radio"; r0.name = "rec-mode"; r0.value = val; r0.checked = on;
        lab.append(r0, el("b", "", label), el("small", "", note));
        return lab;
      };
      pick.append(radio("merge", "合わせる", true, "両方の記録を足します。謎解きは進んでいるほう"), radio("replace", "置きかえる", false, "この端末の記録を、ファイルの記録にします"));
      const go = btn("読みこむ", "chip rec-go", () => {
        const mode = (pick.querySelector("input:checked") || {}).value === "replace" ? "replace" : "merge";
        const res = apply(r.rec, mode);
        if (!res.ok) { view.append(el("p", "rec-bad", `読みこみませんでした: ${res.why}`)); return; }
        reload();
      });
      view.append(el("p", "rec-head", "このファイルの記録:"), ul, pick, go);
    }
  }

  window.Record = { mount, unknownKeys, LIST, kindOf, collect, parse, summary, mergeKey, apply, undo, undoInfo };
})();
