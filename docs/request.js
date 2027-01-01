/* アーティストのリクエスト（指示書 015）
 * 検索して黒板にいないとき、公開データベース（Wikidata・Wikipedia）で実在する音楽の人かを調べ、
 * 「リクエスト係の端末」（#/request-on を開いた端末）だけ、端末の中のリクエスト一覧に入れる。
 * 一覧は「まとめて送る」で、GitHub の Issue の作成画面を書き込んだ状態で開くだけ（自動では送らない。鍵も使わない）。
 * ほかの端末では「もしかして」と「まだ黒板にいません」「見つかりませんでした」だけを出す。
 * app.js から Requests.init(ctx) で、黒板のデータと画面の動かし方を受け取る
 */
(() => {
  "use strict";
  // 端末の地域の今日の日付（"2027-03-05"）。toISOString は世界の標準時の日付なので、日本の朝9時までは前の日になる（指示書 108）
  const localDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const KEY_ON = "school.requester";
  const KEY_LIST = "school.requests";
  const REPO = "raijyo/school-of-rock-blackboard";
  const OWNER = "raijyo";
  const TIMEOUT = 8000;
  const PER_ISSUE = 30;
  // 公開データベースの入口（確認用に差し替えられるよう、ここにまとめる）
  const API = {
    wikidata: "https://www.wikidata.org/w/api.php",
    sparql: "https://query.wikidata.org/sparql",
    wikipedia: (lang) => `https://${lang}.wikipedia.org/w/api.php`,
    issues: `https://api.github.com/repos/${REPO}/issues`,
    newIssue: `https://github.com/${REPO}/issues/new`,
  };

  const store = {
    get(k) { try { return window.localStorage.getItem(k); } catch (_) { return null; } },
    set(k, v) { try { window.localStorage.setItem(k, v); return true; } catch (_) { return false; } },
    del(k) { try { window.localStorage.removeItem(k); } catch (_) { /* ignore */ } },
  };
  const h = (tag, props = {}, ...children) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (k === "class") e.className = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (v !== undefined && v !== null) e.setAttribute(k, v);
    }
    for (const c of children.flat(Infinity)) if (c != null && c !== false) e.append(c);
    return e;
  };
  const $ = (s) => document.querySelector(s);

  // ---------------------------------------------------------------- 表記のゆれをそろえる
  // 全角半角（NFKC）、大文字小文字、ひらがな→カタカナ、先頭の The、長音・中黒・記号・空白
  function norm(s) {
    let t = String(s || "").normalize("NFKC").toLowerCase().trim();
    t = t.replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));
    t = t.replace(/^the\s+/, "").replace(/^ザ・/, "");
    t = t.replace(/[ー－―‐\-・･\s'’"“”.,!?！？:;：；&＆+＋/／()（）[\]「」『』~〜*＊#＃]/g, "");
    return t;
  }
  // 編集距離（max を超えたら打ち切り）
  function lev(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      let best = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < best) best = cur[j];
      }
      if (best > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  const allowed = (t) => (t.length <= 2 ? 0 : t.length <= 5 ? 1 : 2);

  // ---------------------------------------------------------------- 黒板の中を探す
  // exact: 同じ名前の人（今の学校）、world: 日本の学校で探して世界の学校にいる人、maybe: もしかして（3人まで）
  function localSearch(q, data, full, importance) {
    const t = norm(q.replace(/（.*）$/, ""));
    if (!t) return { exact: null, world: null, maybe: [] };
    const key = (n) => [norm(n.name), norm(n.ja)].filter(Boolean);
    const imp = (n) => (importance ? importance(n.id) : n.pop || 0);
    const exactIn = (nodes) => nodes.filter((n) => key(n).includes(t)).sort((a, b) => imp(b) - imp(a))[0] || null;
    const exact = exactIn(data.nodes);
    if (exact) return { exact, world: null, maybe: [] };
    // 世界の学校で日本の人を探したときは、そのまま日本の学校へ（raijyo さん 2026-12-26）
    const jp = data.edition === "world" && full ? exactIn(full.nodes) : null;
    if (jp) return { exact: jp, world: null, maybe: [] };
    const world = data.edition === "jp" && full ? exactIn(full.nodes) : null;
    const max = allowed(t);
    const scored = [];
    for (const n of (data.edition === "world" && full ? full : data).nodes) {
      let d = 99;
      for (const k of key(n)) {
        if (k.length >= 3 && t.length >= 3 && (k.startsWith(t) || k.includes(t))) d = Math.min(d, 1.5);
        const x = lev(t, k, max);
        if (x <= max) d = Math.min(d, x);
      }
      if (d < 99) scored.push({ n, d });
    }
    scored.sort((a, b) => a.d - b.d || imp(b.n) - imp(a.n));
    return { exact: null, world, maybe: scored.slice(0, 3).map((x) => x.n) };
  }

  // ---------------------------------------------------------------- 公開データベースに問い合わせる
  function withTimeout(ms) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), ms);
    return { signal: ac.signal, done: () => clearTimeout(t) };
  }
  async function getJSON(url, params, signal) {
    const u = new URL(url);
    for (const [k, v] of Object.entries(params || {})) u.searchParams.set(k, v);
    const r = await fetch(u.toString(), { signal, headers: { Accept: "application/json" } });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }
  const yearOf = (v) => { const m = /^[+-]?(\d{1,4})-/.exec(v || ""); return m ? +m[1] : null; };

  // 名前で探して、音楽の人（MusicBrainz の ID がある人）の候補を返す。
  // 返す形: { ok: true, items: [{ qid, mbid, name, ja, en, desc, start, exact }] } か { ok: false }
  async function lookup(q, signal) {
    const t = norm(q);
    const found = new Map(); // qid → { label, desc, matched }
    const take = (r, lang) => {
      for (const s of (r && r.search) || []) {
        const cur = found.get(s.id) || { id: s.id, labels: {}, descs: {}, terms: new Set() };
        cur.labels[lang] = s.label || cur.labels[lang];
        if (s.description) cur.descs[lang] = s.description;
        if (s.label) cur.terms.add(norm(s.label));
        if (s.match && s.match.text) cur.terms.add(norm(s.match.text));
        if (Array.isArray(s.aliases)) for (const a of s.aliases) cur.terms.add(norm(a));
        found.set(s.id, cur);
      }
    };
    const search = (lang) => getJSON(API.wikidata, { action: "wbsearchentities", search: q, language: lang, uselang: lang,
      type: "item", limit: "10", format: "json", origin: "*" }, signal);
    const [ja, en] = await Promise.all([search("ja"), search("en")]);
    take(ja, "ja"); take(en, "en");
    let items = await musicians([...found.values()], signal);
    items.forEach((it) => { it.exact = found.get(it.qid).terms.has(t); });
    // 名前が合う人がいなければ、Wikipedia の検索の候補（打ち間違いに強い）で補う
    if (!items.some((it) => it.exact)) {
      const titles = await Promise.all(["ja", "en"].map((lang) => getJSON(API.wikipedia(lang), {
        action: "opensearch", search: q, limit: "5", namespace: "0", profile: "fuzzy", format: "json", origin: "*" }, signal)
        .then((r) => ({ lang, titles: (r && r[1]) || [] })).catch(() => ({ lang, titles: [] }))));
      const more = [];
      for (const { lang, titles: ts } of titles) {
        if (!ts.length) continue;
        const r = await getJSON(API.wikipedia(lang), { action: "query", prop: "pageprops", ppprop: "wikibase_item", redirects: "1",
          titles: ts.join("|"), format: "json", origin: "*" }, signal).catch(() => null);
        for (const p of Object.values((r && r.query && r.query.pages) || {})) {
          const id = p.pageprops && p.pageprops.wikibase_item;
          if (id && !found.has(id)) { const cur = { id, labels: { [lang]: p.title }, descs: {}, terms: new Set([norm(p.title)]) }; found.set(id, cur); more.push(cur); }
        }
      }
      if (more.length) {
        const extra = await musicians(more, signal);
        extra.forEach((it) => { it.exact = false; });
        items = items.concat(extra);
      }
    }
    return { ok: true, items };
  }
  // 候補のうち音楽の人（P434 = MusicBrainz のアーティスト ID がある人）だけ。活動を始めた年も取る
  async function musicians(cands, signal) {
    if (!cands.length) return [];
    const ids = cands.slice(0, 20).map((c) => c.id);
    const query = `SELECT ?item ?mb ?start ?birth ?labelJa ?labelEn ?descJa ?descEn WHERE {
  VALUES ?item { ${ids.map((id) => `wd:${id}`).join(" ")} }
  ?item wdt:P434 ?mb .
  OPTIONAL { ?item wdt:P571|wdt:P2031 ?start }
  OPTIONAL { ?item wdt:P569 ?birth }
  OPTIONAL { ?item rdfs:label ?labelJa FILTER(LANG(?labelJa) = "ja") }
  OPTIONAL { ?item rdfs:label ?labelEn FILTER(LANG(?labelEn) = "en") }
  OPTIONAL { ?item schema:description ?descJa FILTER(LANG(?descJa) = "ja") }
  OPTIONAL { ?item schema:description ?descEn FILTER(LANG(?descEn) = "en") }
}`;
    const r = await getJSON(API.sparql, { query, format: "json" }, signal);
    const out = new Map();
    for (const b of (r && r.results && r.results.bindings) || []) {
      const qid = b.item.value.replace(/^.*\//, "");
      const c = cands.find((x) => x.id === qid);
      if (!c || out.has(qid)) {
        const o = out.get(qid);
        if (o) { const y = yearOf(b.start && b.start.value); if (y && (!o.start || y < o.start)) o.start = y; }
        continue;
      }
      const ja = (b.labelJa && b.labelJa.value) || c.labels.ja || null;
      const en = (b.labelEn && b.labelEn.value) || c.labels.en || null;
      if (ja) c.terms.add(norm(ja));
      if (en) c.terms.add(norm(en));
      out.set(qid, {
        qid, mbid: b.mb.value, ja, en, name: en || ja || qid,
        desc: (b.descJa && b.descJa.value) || c.descs.ja || (b.descEn && b.descEn.value) || c.descs.en || "",
        start: yearOf(b.start && b.start.value), birth: yearOf(b.birth && b.birth.value),
      });
    }
    return ids.filter((id) => out.has(id)).map((id) => out.get(id));
  }

  // 黒板にいない人のつながり（進路相談室で使う。指示書 038）: 影響を受けた人・与えた人・在籍したバンド・バンドにいた人と、ジャンルの名前
  // 返す: { ok, links: [{ qid, mbid, rel: "in"|"out"|"memberOf"|"hasMember" }], genres: [英語の名前], countries: [国の qid], articles: { ja, en } }
  // 指示書 075: 軽い問い合わせ（ジャンル・国・記事の題）と、重い問い合わせ（つながり）に分けた。重いほうが時間切れでも、軽いほうは使う
  const relBasicsQuery = (q) => `SELECT ?rel ?other ?gl WHERE {
  { ${q} wdt:P136 ?g . ?g rdfs:label ?gl FILTER(LANG(?gl) = "en") BIND("genre" AS ?rel) }
  UNION { ${q} wdt:P495|wdt:P27 ?other . BIND("country" AS ?rel) }
  UNION { ?art schema:about ${q} ; schema:isPartOf <https://ja.wikipedia.org/> ; schema:name ?gl . BIND("ja" AS ?rel) }
  UNION { ?art schema:about ${q} ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?gl . BIND("en" AS ?rel) }
} LIMIT 100`;
  const relLinksQuery = (q) => `SELECT ?rel ?other ?mb WHERE {
  { ${q} wdt:P737 ?other . BIND("in" AS ?rel) } UNION { ?other wdt:P737 ${q} . BIND("out" AS ?rel) }
  UNION { ${q} wdt:P463 ?other . BIND("memberOf" AS ?rel) } UNION { ?other wdt:P463 ${q} . BIND("hasMember" AS ?rel) }
  UNION { ${q} wdt:P527 ?other . BIND("hasMember" AS ?rel) } UNION { ?other wdt:P527 ${q} . BIND("memberOf" AS ?rel) }
  OPTIONAL { ?other wdt:P434 ?mb }
} LIMIT 300`;
  function relRead(r, out) {
    const seen = new Set(out.links.map((l) => `${l.rel}|${l.qid}`));
    for (const b of (r && r.results && r.results.bindings) || []) {
      const rel = b.rel && b.rel.value;
      if (rel === "genre") { if (b.gl && !out.genres.includes(b.gl.value)) out.genres.push(b.gl.value); continue; }
      if (rel === "ja" || rel === "en") { if (b.gl) out.articles[rel] = b.gl.value; continue; }
      if (!b.other) continue;
      const id = b.other.value.replace(/^.*\//, "");
      if (rel === "country") { if (!out.countries.includes(id)) out.countries.push(id); continue; }
      const k = `${rel}|${id}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.links.push({ qid: id, mbid: b.mb ? b.mb.value : null, rel });
    }
    return out;
  }
  const relBlank = () => ({ ok: true, links: [], genres: [], countries: [], articles: {} });
  // 軽いほうだけ（ジャンル・国・記事の題）
  async function relBasics(qid, signal) {
    if (!/^Q\d+$/.test(qid || "")) return { ok: false };
    return relRead(await getJSON(API.sparql, { query: relBasicsQuery(`wd:${qid}`), format: "json" }, signal), relBlank());
  }
  // 重いほうだけ（影響・メンバーのつながり）
  async function relLinks(qid, signal) {
    if (!/^Q\d+$/.test(qid || "")) return { ok: false };
    return relRead(await getJSON(API.sparql, { query: relLinksQuery(`wd:${qid}`), format: "json" }, signal), relBlank());
  }
  // 両方（前からの呼び方）。どちらかが取れれば ok
  async function relations(qid, signal) {
    if (!/^Q\d+$/.test(qid || "")) return { ok: false };
    const [a, b] = await Promise.allSettled([relBasics(qid, signal), relLinks(qid, signal)]);
    if (a.status !== "fulfilled" && b.status !== "fulfilled") throw a.reason || b.reason;
    const out = relBlank();
    for (const x of [a, b]) if (x.status === "fulfilled" && x.value.ok) { const v = x.value; out.links.push(...v.links); out.genres.push(...v.genres.filter((g) => !out.genres.includes(g))); out.countries.push(...v.countries.filter((c) => !out.countries.includes(c))); Object.assign(out.articles, v.articles); }
    return out;
  }
  // その人の Wikipedia の記事から、近い人を探す（進路相談室）: 記事に名前が出てくるページと、記事の内容が近いページの Wikidata の番号
  // 返す: Map(qid → { links: 名前が出てくる記事の数（日本語・英語で最大2）, like: 内容が近い順の番号（1から。なければ 0） })。取れなかった分は飛ばす
  async function around(articles, signal) {
    const out = new Map();
    const at = (qid) => { if (!out.has(qid)) out.set(qid, { links: 0, like: 0 }); return out.get(qid); };
    const ask = async (lang, params, put) => {
      let more = {};
      const seen = new Set();
      for (let i = 0; i < 4; i++) { // 1回で返りきらないときは続きを取る（4回まで）
        const r = await getJSON(API.wikipedia(lang), { action: "query", prop: "pageprops", ppprop: "wikibase_item", format: "json", origin: "*", ...params, ...more }, signal);
        for (const p of Object.values((r && r.query && r.query.pages) || {})) {
          const id = p.pageprops && p.pageprops.wikibase_item;
          if (id && !seen.has(id)) { seen.add(id); put(at(id), p); }
        }
        if (!r || !r.continue) break;
        more = r.continue;
      }
    };
    await Promise.all(Object.entries(articles || {}).flatMap(([lang, title]) => [
      ask(lang, { generator: "links", titles: title, redirects: "1", gplnamespace: "0", gpllimit: "500" }, (o) => { o.links++; }),
      ask(lang, { generator: "search", gsrsearch: `morelike:${title}`, gsrnamespace: "0", gsrlimit: "40" }, (o, p) => { const i = p.index || 40; o.like = o.like ? Math.min(o.like, i) : i; }),
    ].map((x) => x.catch(() => null))));
    return out;
  }

  // ---------------------------------------------------------------- リクエスト一覧（端末の中）
  const isOn = () => store.get(KEY_ON) === "1";
  function setOn(v) { if (v) store.set(KEY_ON, "1"); else { store.del(KEY_ON); } changed(); }
  function list() {
    try { const v = JSON.parse(store.get(KEY_LIST) || "[]"); return Array.isArray(v) ? v.filter((x) => x && /^Q\d+$/.test(x.qid)) : []; } catch (_) { return []; }
  }
  function save(xs) { store.set(KEY_LIST, JSON.stringify(xs)); changed(); }
  function add(it) {
    const xs = list();
    if (xs.some((x) => x.qid === it.qid)) return false; // 同じ人は1人分
    xs.push({ qid: it.qid, mbid: it.mbid, name: it.name, ja: it.ja || null, desc: it.desc || "", at: localDay(), sent: false });
    save(xs);
    return true;
  }
  function remove(qid) { save(list().filter((x) => x.qid !== qid)); }
  const unsent = () => list().filter((x) => !x.sent);
  // Issue の本文（1人1行の決まった形。Wikidata の ID、MusicBrainz の ID、データベースにある名前だけ）
  const line = (x) => `- ${x.qid} ${x.mbid} ${String(x.name).replace(/[\r\n<>`|]/g, " ").slice(0, 80)}`;
  function batches() {
    const xs = unsent(), out = [];
    for (let i = 0; i < xs.length; i += PER_ISSUE) {
      const part = xs.slice(i, i + PER_ISSUE);
      const title = `[リクエスト] ${part.length}人`;
      const body = ["黒板アプリからのアーティストのリクエストです。1行に1人（Wikidata の ID、MusicBrainz の ID、名前）。", "", ...part.map(line), ""].join("\n");
      out.push({ title, body, qids: part.map((x) => x.qid), url: `${API.newIssue}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}` });
    }
    return out;
  }
  // 送り終えたか: raijyo が作った「[リクエスト]」の Issue（公開の API。ログインなし）に、その ID の行があるか
  const LINE_RE = /^\s*-\s*(Q\d{1,12})\s+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/gim;
  function sentIds(issues) {
    const ids = new Set();
    for (const it of Array.isArray(issues) ? issues : []) {
      if (!it || it.pull_request || !it.user || it.user.login !== OWNER) continue;
      if (!String(it.title || "").startsWith("[リクエスト]")) continue;
      for (const m of String(it.body || "").matchAll(LINE_RE)) ids.add(m[1].toUpperCase());
    }
    return ids;
  }
  async function syncSent() {
    if (!unsent().length) return { ok: true, n: 0 };
    const tm = withTimeout(TIMEOUT);
    try {
      const r = await getJSON(API.issues, { state: "all", creator: OWNER, per_page: "100", sort: "created", direction: "desc" }, tm.signal);
      const ids = sentIds(r);
      let n = 0;
      const xs = list().map((x) => { if (!x.sent && ids.has(x.qid)) { n++; return { ...x, sent: true }; } return x; });
      if (n) save(xs);
      return { ok: true, n };
    } catch (_) {
      return { ok: false };
    } finally { tm.done(); }
  }
  // 送る画面（Issue の作成画面）を開いた人。本当に送ったかは画面から分からないので「送信済み」にはしない（指示書 038）
  function markOpened(qids) { const q = new Set(qids); save(list().map((x) => (q.has(x.qid) && !x.sent ? { ...x, opened: true } : x))); }
  function markAllSent() { save(list().map((x) => ({ ...x, sent: true }))); }
  // 黒板に来た人（ID で比べる）。来た人は一覧から消して知らせる
  function arrivals() {
    const full = ctx && ctx.full();
    if (!full) return [];
    const came = [];
    const xs = list().filter((x) => {
      const n = findNode(full, x);
      if (n && x.sent) { came.push(n); return false; }
      return true;
    });
    if (came.length) save(xs);
    return came;
  }
  // MusicBrainz の ID は、前の ID（別名 alt。指示書 037）でも同じ人とみなす
  const findNode = (full, x) => full.nodes.find((n) => n.qid === x.qid || (x.mbid && (n.mbid === x.mbid || n.id === x.mbid || (n.alt || []).includes(x.mbid)))) || null;

  // ---------------------------------------------------------------- 画面
  let ctx = null;
  function changed() {
    const on = isOn(), n = unsent().length, notYet = unsent().filter((x) => !x.opened).length;
    for (const b of document.querySelectorAll(".requests-open")) {
      b.hidden = !on;
      const c = b.querySelector(".requests-count");
      if (c) c.textContent = n ? ` ${n}` : "";
      // まだ GitHub へ送っていない人がいれば印を付ける。送る画面を開いただけの人は別の印（指示書 038）
      b.classList.toggle("unsent", notYet > 0);
      b.classList.toggle("opened", !notYet && n > 0);
      b.title = notYet ? `リクエストの一覧（まだ送っていない人が${notYet}人）` : n ? `リクエストの一覧（送る画面を開いた人が${n}人）` : "リクエストの一覧";
    }
    const panel = $("#requests");
    if (panel && !on) panel.hidden = true;
    if (panel && !panel.hidden) fillPanel();
  }
  function sheet() {
    let s = $("#search-sheet");
    if (!s) {
      s = h("div", { id: "search-sheet", class: "search-sheet", role: "status", "aria-live": "polite" });
      document.body.append(s);
    }
    s.hidden = false;
    return s;
  }
  function closeSheet() { const s = $("#search-sheet"); if (s) { s.hidden = true; delete s.dataset.live; } if (window.SongSearch) window.SongSearch.stop(); } // 探す窓を閉じたら、探した曲も止める（指示書 116）
  // 打っている途中の曲の段（指示書 116）: 前の検索の続きは捨てて、× と曲の段だけを出す。box がなければ、途中の段だけを閉じる
  function liveSheet(box) {
    const cur = $("#search-sheet");
    if (!box) { if (cur && !cur.hidden && cur.dataset.live) closeSheet(); return; }
    ++seq;
    const s = sheet();
    sheetHead(s);
    s.dataset.live = "1";
    s.append(box);
  }
  function sheetHead(s) {
    s.replaceChildren(h("button", { class: "sheet-close pop-x", "aria-label": "閉じる", onclick: closeSheet }, "×"));
    s.classList.add("has-x");
  }
  const period = (it) => (it.start ? `${it.start}年〜` : it.birth ? `${it.birth}年生まれ` : "");
  const label = (it) => it.ja || it.name;
  function maybeRow(s, res, goNode = ctx.goNode) {
    if (res.world) s.append(h("p", { class: "sheet-line" }, "世界の棟にいます: ",
      h("button", { class: "chip sheet-go", onclick: () => { closeSheet(); goNode(res.world, true); } }, `${ctx.dispName(res.world)} →`)));
    if (res.maybe.length) s.append(h("p", { class: "sheet-line" }, "もしかして: ",
      res.maybe.map((n) => h("button", { class: "chip sheet-go", onclick: () => { closeSheet(); goNode(n); } }, ctx.dispName(n)))));
  }
  let seq = 0;
  // 検索を決めたとき（Enter・候補を選んだとき）だけ呼ばれる
  // opts.goNode: 見つかった人をどうするか（進路相談室では、その人で相談を始める。指示書 024）
  async function search(q, opts) {
    const my = ++seq;
    const goNode = (opts && opts.goNode) || ctx.goNode;
    const res = localSearch(q, ctx.data(), ctx.full(), ctx.importance);
    if (res.exact) { closeSheet(); goNode(res.exact); return { went: res.exact }; }
    // 曲の名前で探す（指示書 116）: 人の結果のあとに、曲の段。曲が見つかったら、外へは調べに行かない（人も曲もないときは今までどおり）
    const extra = opts && opts.extra ? await opts.extra(q) : null;
    if (my !== seq) return { stale: true };
    const s = sheet();
    sheetHead(s);
    delete s.dataset.live;
    maybeRow(s, res, goNode);
    if (extra) s.append(extra);
    if (res.world) return { world: res.world }; // 世界の学校にいる人は、そこへ案内するだけ
    if (extra) {
      // 曲名にたまたま同じ言葉があるだけで、探しているのは黒板にいない人かもしれない（「Air」で「Family Affair」が出るなど）→ 人を調べてリクエストへ進む道を残す
      s.append(h("button", { class: "chip sheet-person", type: "button", onclick: () => search(q, { ...opts, extra: null }) }, `「${[...q].length > 20 ? `${[...q].slice(0, 20).join("")}…` : q}」という名前の人を調べる`));
      return { songs: true };
    }
    const msg = h("p", { class: "sheet-msg" }, "黒板にいないので、名前を Wikidata と Wikipedia に送って調べています…"); // 入れた名前を外へ送ることを書く（指示書 045）
    s.append(msg);
    const tm = withTimeout(TIMEOUT);
    let r;
    try { r = await lookup(q, tm.signal); } catch (_) { r = { ok: false }; } finally { tm.done(); }
    if (my !== seq) return { stale: true }; // 新しい検索が始まった
    if (!r.ok) { msg.textContent = "いま調べられません。もう一度試してください"; return { error: true }; }
    const full = ctx.full();
    const onBoard = (it) => findNode(full, it);
    const goTo = (n) => { closeSheet(); goNode(n, !ctx.data().nodes.includes(n)); return { went: n }; };
    const exact = r.items.filter((it) => it.exact);
    const exactNew = exact.filter((it) => !onBoard(it));
    // 名前が合う人が1人だけで、別の名前ですでに黒板にいる（ID で比べる）→ その人へ移る
    if (exact.length === 1 && !exactNew.length) return goTo(onBoard(exact[0]));
    const similar = "黒板にいる人の中に、似た名前の人がいます";
    if (!r.items.length) {
      msg.textContent = res.maybe.length ? similar : "見つかりませんでした。つづりを確かめてみてください";
      return { found: false };
    }
    if (!isOn()) {
      msg.textContent = exactNew.length ? "まだ黒板にいません" : res.maybe.length ? similar : "まだ黒板にいません";
      return { found: true };
    }
    // ここからはリクエスト係の端末だけ
    const done = (it) => {
      const added = add(it);
      // 入れなかったときは文だけ（replaceChildren に null を渡すと「null」と出るため。指示書 022）
      // 2回目でも「リクエスト済み」で終わらせず、黒板にいないことと、候補に入っていることを言う（指示書 038）
      msg.replaceChildren(...[
        added ? `${label(it)}${it.desc ? `（${it.desc}）` : ""}は、まだ黒板にいません。足す候補に入れました` : `${label(it)}は、まだ黒板にいません。足す候補に入れてあります`,
        added ? h("button", { class: "chip sheet-undo", onclick: () => { remove(it.qid); msg.textContent = `${label(it)}を足す候補から外しました`; } }, "取り消す") : null,
      ].filter(Boolean));
      return added;
    };
    // 入力と名前が合う音楽の人が1人だけ → 何も聞かずに入れる
    if (exactNew.length === 1 && exact.length === 1) return { added: done(exactNew[0]) ? exactNew[0] : null };
    // 名前は合わないが、黒板に似た名前の人がいる → 打ち間違いとみて「もしかして」だけ
    if (!exactNew.length && res.maybe.length) { msg.textContent = similar; return { found: false }; }
    // 同じ名前の人が複数いるか、名前が少し違うとき: 何の人かと時期を付けて5人まで。選んだ人だけを入れる
    const cands = (exactNew.length ? exactNew : r.items).slice(0, 5);
    msg.textContent = exactNew.length > 1 ? "同じ名前の人が何人かいます。足す候補に入れる人を選んでください" : "この中にいますか？ 選ぶと足す候補に入れます";
    const box = h("div", { class: "sheet-cands" });
    for (const it of cands) {
      box.append(h("button", { class: "sheet-cand", "data-qid": it.qid, onclick: () => {
        const n = onBoard(it);
        if (n) return goTo(n); // 選んだ人が別の名前で黒板にいる → 入れずにその人へ
        done(it);
        box.remove();
      } }, h("b", {}, label(it)), h("small", {}, [it.desc, period(it)].filter(Boolean).join("・") || it.qid)));
    }
    s.append(box);
    return { choose: cands.map((x) => x.qid) };
  }

  // 一覧の画面
  function fillPanel(message) {
    const p = $("#requests");
    const box = p.querySelector(".requests-list");
    box.replaceChildren();
    const xs = list();
    if (!xs.length) box.append(h("p", { class: "hearts-none" }, "まだありません。黒板にいない人を検索すると、ここに入ります。"));
    for (const x of xs) {
      box.append(h("div", { class: "heart-row" },
        h("span", { class: "heart-go" }, h("b", {}, x.ja || x.name), h("small", { class: x.sent ? "req-sent" : x.opened ? "req-opened" : "req-unsent" },
          [x.desc, x.sent ? "送信済み" : x.opened ? "送る画面を開いた（送ったかは分かりません）" : "まだ送っていません"].filter(Boolean).join("・"))),
        h("button", { class: "heart-del", title: "消す", "aria-label": `${x.ja || x.name}を消す`, onclick: () => remove(x.qid) }, "×")));
    }
    const n = unsent().length, notYet = unsent().filter((x) => !x.opened).length;
    p.querySelector(".requests-title").textContent = notYet ? `リクエスト（まだ送っていない人 ${notYet}人）` : n ? `リクエスト（送る画面を開いた人 ${n}人）` : "リクエスト";
    const send = p.querySelector(".requests-send");
    send.replaceChildren();
    for (const [i, b] of batches().entries()) {
      const k = batches().length > 1 ? `（${i + 1}）` : "";
      send.append(h("div", { class: "requests-batch" },
        h("a", { class: "btn requests-go", href: b.url, target: "_blank", rel: "noopener", onclick: () => { markOpened(b.qids); } }, `まとめて送る${k}（${b.qids.length}人）`),
        h("button", { class: "btn requests-copy", onclick: () => copy(`${b.title}\n\n${b.body}`, b) }, "題と本文をコピー")));
    }
    if (n) send.append(h("button", { class: "btn requests-mark", onclick: () => { markAllSent(); fillPanel("送信済みにしました"); } }, "送った（手で送信済みにする）"));
    p.querySelector(".requests-msg").textContent = message || "";
    // まだ送っていない人がいれば、「まとめて送る」が要ることを件数と一緒に（指示書 051）
    let need = p.querySelector(".requests-need");
    if (!need) { need = h("p", { class: "requests-need", role: "status" }); send.before(need); }
    need.textContent = notYet ? `まだ GitHub に送っていない人が ${notYet}人います。下の「まとめて送る」で送ってください` : "";
    need.hidden = !notYet;
  }
  async function copy(text, b) {
    let ok = false;
    try { if (navigator.clipboard) { await navigator.clipboard.writeText(text); ok = true; } } catch (_) { /* 表示だけ */ }
    const io = $("#requests .requests-io");
    io.hidden = false;
    io.value = text;
    io.select();
    fillPanel(ok ? "コピーしました。GitHub の Issue の画面で、1行目を題に、残りを本文に貼ってください" : "下の文字をコピーしてください");
    void b;
  }
  // 廊下と職員室の「リクエスト箱」（指示書 051）。係の端末では、名前を入れる欄と一覧を開く（閉じずに開く）
  function openBox() {
    const p = $("#requests");
    if (!p || !isOn()) return false;
    if (p.hidden) openPanel(); else fillPanel();
    const inp = p.querySelector(".requests-input");
    if (inp) setTimeout(() => inp.focus({ preventScroll: true }), 50);
    return true;
  }
  function openPanel() {
    const p = $("#requests");
    p.hidden = !p.hidden;
    if (p.hidden) return;
    p.querySelector(".requests-io").hidden = true;
    fillPanel("送ったかどうかを確かめています…");
    syncSent().then((r) => { if (!p.hidden) fillPanel(r.ok ? (r.n ? `${r.n}人が送信済みになりました` : "") : "送ったか確かめられませんでした。送ったときは「送った」を押してください"); });
  }
  function notifyArrivals() {
    const came = arrivals();
    if (!came.length) return;
    const bar = h("div", { class: "request-notice", role: "status" },
      `${came.map((n) => ctx.dispName(n)).join("、")}が黒板に来ました`,
      h("button", { class: "chip", onclick: () => { bar.remove(); ctx.goNode(came[0], !ctx.data().nodes.includes(came[0])); } }, "見る"),
      h("button", { class: "sheet-close pop-x", "aria-label": "閉じる", onclick: () => bar.remove() }, "×"));
    bar.classList.add("has-x");
    document.body.append(bar);
  }
  function init(c) {
    ctx = c;
    if (!$("#requests")) {
      const p = h("div", { id: "requests", class: "hearts requests", hidden: "" },
        h("div", { class: "hearts-head" }, h("b", { class: "requests-title" }, "リクエスト"),
          h("button", { class: "hearts-close pop-x", "aria-label": "閉じる", onclick: () => { p.hidden = true; } }, "×")),
        h("form", { class: "requests-form", onsubmit: (ev) => {
          ev.preventDefault();
          const inp = p.querySelector(".requests-input"), q = inp.value.trim();
          if (!q) { inp.focus(); return; }
          search(q).then(() => { inp.value = ""; });
        } },
          h("p", { class: "requests-lead" }, "聴きたいアーティストの名前を入れてください。黒板にいなければ候補に入ります。「まとめて送る」で送ると、次の朝の更新のあとに黒板に出ます"),
          h("div", { class: "requests-row" },
            h("input", { class: "requests-input", type: "text", "aria-label": "リクエストするアーティストの名前", placeholder: "名前（例: ビートルズ）", enterkeyhint: "go", autocomplete: "off" }),
            h("button", { class: "btn requests-add", type: "submit" }, "入れる"))),
        h("div", { class: "hearts-list requests-list" }),
        h("p", { class: "hearts-msg requests-msg", "aria-live": "polite" }),
        h("div", { class: "requests-send" }),
        h("textarea", { class: "hearts-io requests-io", rows: "4", hidden: "", "aria-label": "Issue の題と本文" }),
        h("p", { class: "hearts-note" }, "リクエストはこの端末の中だけに保存します。「まとめて送る」で GitHub の Issue の画面が開き、そこで送ると届きます。"));
      p.classList.add("has-x");
      document.body.append(p);
    }
    for (const b of document.querySelectorAll(".requests-open")) b.onclick = openPanel;
    changed();
    if (isOn()) {
      syncSent().then(() => notifyArrivals());
    }
  }

  window.Requests = { init, openBox, search, closeSheet, liveSheet, isOn, setOn, list, add, remove, batches, sentIds, syncSent, norm, lev, localSearch, lookup, relations, relBasics, relLinks, around, findNode, withTimeout, TIMEOUT, arrivals, API, _changed: changed };
})();
