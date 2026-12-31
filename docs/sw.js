/* 2回目から速く開くための Service Worker（指示書 103・104）。
 *
 * このサイトの画面のファイル（index.html・JavaScript・CSS）とデータ（data/ の下）を、端末に「公開の回」ごとにまとめて置く。
 *
 * 公開の回の見分け方: GitHub Pages は公開のたびに全部のファイルを書き直し、どのファイルにも、その公開のときの日時（Last-Modified）を付ける。
 * 同じ回のファイルの日時は数秒しか違わず、回と回のあいだは40秒より長くあく（103 の報告に、測った数を書いた）。
 * そこで、index.html の日時を回の印にして、日時がその前後 WINDOW の中にあるファイルだけを、その回の組に入れる。手で番号を書きかえることはない。
 *
 * 開くとき（指示書 104）:
 * - index.html は、いつもネットに確かめる（ブラウザに残ったものは使わない。2秒まで待つ）
 * - ネットの回が置いてある回と同じなら、置いてある回の組で開く（速い）
 * - 新しい回が出ていたら、その場で新しい回の画面を開く。画面のファイル（JavaScript・CSS）を新しい回のものでそろえてから index.html を返すので、
 *   置いてある前の回のものは1つも混ざらない。データは、ページが読むときにネットの新しい回のものを読む。読んだものは新しい回の組に入れ、
 *   今回使わなかったファイルは、うしろで新しい回の組にそろえる
 * - 新しい回のファイルの中に、別の回の日時のものが返ってきたら（公開の途中など）、今回は置いてある回で開き、次に開くときにまた確かめる
 * - 2秒で返らなかったときと、ネットがないときだけ、置いてある回で開く。あとから新しい回だと分かったら、ページに知らせて、
 *   画面の端に「新しい画面があります」と「開き直す」を出す。勝手には読み直さない
 * - よその場所のもの（顔写真・YouTube・Spotify・Wikipedia など）は置かない。置く量は多くて30MB。置いておく回は、今の回と1つ前の回と、用意している回だけ
 * - 謎解き・ハートなどの記録（localStorage）には触らない
 *
 * やめるとき: このファイルを docs/sw-stop.txt の中身に置きかえて公開する（103 の報告に手順を書いた）。sw.js を消すだけでは、端末に残った Service Worker は止まらない
 */
"use strict";
const PRE = "bb-";
const META_CACHE = PRE + "meta";
const META_KEY = "meta.json";
const WINDOW = 20000; // 同じ公開の回とみなす日時の幅（ミリ秒）
const MAX_BYTES = 30 * 1024 * 1024; // 置く量の上限
const NAV_TIMEOUT = 2000; // index.html をネットに見に行って待つ時間
const BASE = new URL("./", self.registration.scope).href;
const INDEX = new URL("index.html", BASE).href;
// 置かないもの（このサイトの中でも、画面とデータではないもの）
const SKIP = /^(duet|codex|tests)\/|^sw\.js$|^sw-stop\.txt$/;
// 画面のファイル（新しい回で開く前に、そろえるもの）
const SCREEN = /\.(js|css)$/;
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

const lmOf = (res) => { const v = res && res.headers.get("last-modified"); const t = v ? Date.parse(v) : NaN; return Number.isFinite(t) ? t : null; };
const same = (a, b) => a != null && b != null && Math.abs(a - b) <= WINDOW;
const relName = (id) => `${PRE}rel-${id}`;
const isOurs = (url) => url.startsWith(BASE) && !SKIP.test(url.slice(BASE.length).split(/[?#]/)[0]);
// 置き場の中の名前。ページが付ける回の印（?bbr=）は外す（ブラウザの中の一時置き場で、別の回の同じファイルを使わせないための印）
const keyOf = (url) => { const u = new URL(url); u.hash = ""; u.searchParams.delete("bbr"); return u.href; };

// 覚えておくこと: 今の回（cur）・1つ前の回（prev）・ページごとに使っている回・置いた量
let metaMem = null;
async function meta() {
  if (metaMem) return metaMem;
  try {
    const r = await (await caches.open(META_CACHE)).match(META_KEY);
    metaMem = r ? await r.json() : {};
  } catch (_) { metaMem = {}; }
  metaMem.clients = metaMem.clients || {};
  metaMem.bytes = metaMem.bytes || {};
  return metaMem;
}
async function saveMeta() {
  const m = await meta();
  // もう開いていないページの分は消す
  try {
    const ids = new Set((await self.clients.matchAll({ includeUncontrolled: true })).map((c) => c.id));
    // 開いたばかりのページは、まだ一覧に出ないことがあるので、10分は残す
    const now = Date.now();
    for (const [k, v] of Object.entries(m.clients)) if (!ids.has(k) && now - (v.t || 0) > 600000) delete m.clients[k];
  } catch (_) { /* そのまま */ }
  await (await caches.open(META_CACHE)).put(META_KEY, new Response(JSON.stringify(m), { headers: { "Content-Type": "application/json" } }));
}

// 応答を、その回の組に入れる（日時が回に合い、上限を超えないときだけ）。入れたら true
const gone = () => !!(self.serviceWorker && self.serviceWorker.state === "redundant"); // 新しい形に入れかわったあとは、何も置かない
async function store(id, req, res) {
  if (gone()) return false;
  if (!res || !res.ok || res.status !== 200 || res.type !== "basic") return false;
  if (!same(lmOf(res), id)) return false;
  const m = await meta();
  const blob = await res.clone().blob();
  const total = Object.values(m.bytes).reduce((a, b) => a + b, 0);
  if (total + blob.size > MAX_BYTES) return false;
  const headers = new Headers(res.headers);
  await (await caches.open(relName(id))).put(keyOf(req.url || req), new Response(blob, { status: 200, statusText: res.statusText, headers }));
  m.bytes[relName(id)] = (m.bytes[relName(id)] || 0) + blob.size;
  return true;
}

// 今の回・1つ前の回・用意している回のほかは消す
async function prune() {
  const m = await meta();
  const keep = new Set([m.cur, m.prev, m.building, m.ready].filter((x) => x != null).map(relName));
  for (const k of await caches.keys()) {
    if (k.startsWith(PRE + "rel-") && !keep.has(k)) { await caches.delete(k); delete m.bytes[k]; }
  }
}
async function drop(id) { if (id == null) return; const m = await meta(); await caches.delete(relName(id)); delete m.bytes[relName(id)]; }

// 回 from の組にあるファイルのうち want に合うものを、回 id の組にそろえる（もうあるものは読まない）。
// 別の回の日時のものが返ってきたら、そこでやめて false を返す（公開の途中・配る所に古いものが残っている）
async function fill(id, from, want) {
  if (from == null) return true;
  const c = await caches.open(relName(id));
  const urls = (await (await caches.open(relName(from))).keys()).map((r) => r.url).filter((u) => u !== INDEX && want(new URL(u).pathname));
  let ok = true;
  const queue = urls.slice();
  const worker = async () => {
    while (ok && queue.length) {
      const u = queue.shift();
      if (await c.match(u)) continue;
      let res;
      try { res = await fetch(u, { cache: "no-cache" }); } catch (_) { ok = false; return; }
      if (res.status === 404) continue; // その回で消えたファイル
      if (!res.ok || !same(lmOf(res), id)) { ok = false; return; }
      await store(id, u, res); // 上限を超えた分は置かない（ページが読むときにネットから読む）
    }
  };
  await Promise.all([worker(), worker(), worker(), worker(), worker(), worker()]);
  return ok && !gone();
}

// 新しい回（id）の組を、うしろでそろえる。
// - もう今の回にしたとき（開いたときに切りかえた）: 1つ前の回の組の一覧から、今回の画面で使わなかったファイルをそろえる
// - まだのとき（2秒で返らず、あとから新しい回だと分かった）: 今の回の組の一覧から全部そろえて、「用意した回」にしておく。次に開いたときに、すぐ切りかわる
let building = null;
function build(id) {
  if (building) return building;
  building = (async () => {
    const m = await meta();
    if (m.cur != null && id < m.cur && !same(m.cur, id)) return; // 前の回には戻らない
    const adopted = m.cur != null && same(m.cur, id);
    if (!adopted && m.ready != null && same(m.ready, id)) return; // もう用意してある
    const from = adopted ? m.prev : m.cur;
    if (!adopted) {
      m.building = id;
      if (m.prev != null) { await drop(m.prev); m.prev = null; } // 置く量を空ける
    }
    const ok = await fill(id, from, () => true);
    m.building = null;
    if (!ok) {
      if (!adopted && !(m.cur != null && same(m.cur, id))) await drop(id);
      m.last = `そろえられなかった: ${new Date(id).toISOString()}`;
    } else {
      if (!adopted && !(m.cur != null && same(m.cur, id))) m.ready = id;
      m.last = `そろえた: ${new Date(id).toISOString()}`;
    }
    await prune();
    await saveMeta();
  })().catch(() => {}).finally(() => { building = null; });
  return building;
}

// まだ組がないとき（初めて Service Worker が動いたとき）: 開いているページが読んだファイルの一覧をもらって、その回の組を作る
async function firstFill(id, urls) {
  const m = await meta();
  if (m.cur == null || !same(m.cur, id)) return;
  const c = await caches.open(relName(id));
  for (const u of urls) {
    if (!isOurs(u) || await c.match(keyOf(u))) continue;
    try { await store(id, u, await fetch(u, { cache: "no-cache" })); } catch (_) { /* 次の機会に */ }
  }
  await saveMeta();
}

const withTimeout = (p, ms) => new Promise((ok, ng) => { const t = setTimeout(() => ng(new Error("timeout")), ms); p.then((v) => { clearTimeout(t); ok(v); }, (e) => { clearTimeout(t); ng(e); }); });

// ページに「新しい画面があります」を出してもらう（開いたばかりのページは、少しのあいだ一覧に出ないので、何回か探す）
async function tell(cid) {
  for (let i = 0; i < 20 && cid; i++) {
    const c = await self.clients.get(cid);
    if (c) { c.postMessage({ type: "bb-new" }); return; }
    await sleep(250);
  }
}
const newer = (a, b) => a != null && (b == null || (a > b && !same(a, b))); // a が b より新しい回

async function onNavigate(e) {
  // 103 の形が付けた先読み（navigation preload）は使わない。ブラウザに10分まで残った前の回の index.html の場合があるため
  if (e.preloadResponse) e.waitUntil(Promise.resolve(e.preloadResponse).catch(() => {}));
  const netP = fetch(INDEX, { cache: "no-cache" });
  const m = await meta();
  const cur = m.cur;
  const cachedP = cur != null ? caches.open(relName(cur)).then((c) => c.match(INDEX)) : Promise.resolve(null);
  let net = null;
  try { net = await withTimeout(netP, NAV_TIMEOUT); } catch (_) { net = null; }
  const cid = e.resultingClientId;
  const cached = await cachedP;
  // どの回で開いたかを覚える
  const use = (id) => { if (cid) m.clients[cid] = { rel: id, t: Date.now() }; };
  if (net && net.ok) {
    const id = lmOf(net);
    if (id == null) return net; // 日時がない（ふつうは起きない）: 置いたものは使わない
    if (cached && !newer(id, cur)) {
      // 置いてある回と同じ（か、配る所に残っていた前の回の index.html）: 置いてある回で開く
      if (m.newer != null && !newer(m.newer, cur)) m.newer = null;
      use(cur); e.waitUntil(saveMeta());
      return cached;
    }
    if (cached) {
      // 新しい回が出ている: 画面のファイルを新しい回のものでそろえてから、新しい回の index.html を返す
      if (m.prev != null && !(m.ready != null && same(m.ready, m.prev))) { await drop(m.prev); m.prev = null; } // 置く量を空ける
      const ok = await fill(id, cur, (p) => SCREEN.test(p));
      if (ok && await store(id, INDEX, net.clone())) {
        m.prev = cur; m.cur = id; m.ready = null; m.newer = null;
        m.last = `開くときに切りかえた: ${new Date(id).toISOString()}`;
        use(id);
        await prune();
        await saveMeta();
        e.waitUntil(build(id)); // 今回の画面で使わなかったファイルは、うしろでそろえる
        return net;
      }
      // 別の回のファイルが返ってきた（公開の途中）か、届かなかった: 今回は置いてある回で開き、次に開くときにまた確かめる
      if (!(m.ready != null && same(m.ready, id))) await drop(id);
      m.last = `公開の途中なので切りかえなかった: ${new Date(id).toISOString()}`;
      use(cur);
      await prune();
      e.waitUntil(saveMeta());
      return cached;
    }
    // 置いてある回がない: ネットの回で開き、その回の組を作り始める
    m.cur = id; m.prev = null;
    await store(id, INDEX, net.clone());
    use(id);
    await prune();
    await saveMeta();
    return net;
  }
  if (cached) {
    // 2秒で返らなかった・ネットがない: 置いてある回で開く。あとで返ってきて新しい回だと分かったら、ページに知らせて、うしろで用意する
    use(cur); e.waitUntil(saveMeta());
    e.waitUntil(netP.then(async (r) => {
      const id = lmOf(r);
      if (!r.ok || !newer(id, cur)) return;
      m.newer = id; await saveMeta();
      await tell(cid);
      await build(id);
    }).catch(() => {}));
    return cached;
  }
  return net || netP;
}

async function onFetch(e) {
  const m = await meta();
  const cid = e.clientId;
  const id = cid && m.clients[cid] ? m.clients[cid].rel : m.cur;
  if (id == null) return fetch(e.request);
  const c = await caches.open(relName(id));
  const hit = await c.match(keyOf(e.request.url));
  if (hit) return hit;
  // 組にないものは、ネットに確かめて読む（ブラウザに残った前の回のものは使わない）
  let res = await fetch(e.request, { cache: "no-cache" });
  // そのページの回より前の回のものが返ってきたら、もう1回だけ、途中に残ったものを使わずに読む
  const lm = lmOf(res);
  if (res.ok && lm != null && lm < id && !same(lm, id)) {
    try { const r2 = await fetch(e.request, { cache: "reload" }); if (r2.ok) res = r2; } catch (_) { /* 最初のものを使う */ }
  }
  // その回のファイルなら組に入れる。別の回のもの（その回の組にまだなかったもの）は、そのまま渡して、組には入れない
  if (res.ok) e.waitUntil(store(id, e.request.url, res.clone()).then((ok) => ok && saveMeta()).catch(() => {}));
  return res;
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  // 先読み（navigation preload）は使わない（103 の形が付けたものを外す。ブラウザに残った前の回の index.html が返ることがあるため）
  try { if (self.registration.navigationPreload) await self.registration.navigationPreload.disable(); } catch (_) { /* なくてもよい */ }
  // 103 の形が途中で止まったときの印を消す
  { const m = await meta(); if (m.building != null) { m.building = null; await prune(); await saveMeta(); } }
  await self.clients.claim();
  // 開いているページに、読んだファイルの一覧をたずねる（返事は message で届く）
  for (const c of await self.clients.matchAll({ type: "window" })) c.postMessage({ type: "bb-list?" });
})()));
self.addEventListener("message", (e) => {
  const d = e.data || {};
  if (d.type === "bb-list" && Array.isArray(d.urls) && d.index) {
    e.waitUntil((async () => {
      const m = await meta();
      // ページが開いた index.html の日時で、組を始める（まだ組がないときだけ）
      if (m.cur == null) {
        let res = null;
        try { res = await fetch(INDEX, { cache: "no-cache" }); } catch (_) { return; }
        const id = lmOf(res);
        if (id == null || !res.ok) return;
        m.cur = id;
        await store(id, INDEX, res);
        if (e.source && e.source.id) m.clients[e.source.id] = { rel: id, t: Date.now() };
        await saveMeta();
      }
      await firstFill(m.cur, d.urls);
    })());
  }
  if (d.type === "bb-hello") {
    // 開いたページが、自分より新しい回がもう分かっているかをたずねる（2秒で返らずに開いたページ）
    e.waitUntil((async () => {
      const m = await meta();
      const c = e.source && e.source.id && m.clients[e.source.id];
      if (c && newer(m.newer, c.rel)) e.source.postMessage({ type: "bb-new" });
    })());
  }
  if (d.type === "bb-state") {
    e.waitUntil((async () => { const m = await meta(); e.source && e.source.postMessage({ type: "bb-state", cur: m.cur, prev: m.prev, building: m.building, ready: m.ready, newer: m.newer, last: m.last, bytes: m.bytes, caches: await caches.keys() }); })());
  }
});
self.addEventListener("fetch", (e) => {
  const r = e.request;
  if (r.method !== "GET" || r.headers.has("range")) return;
  if (r.mode === "navigate") {
    const p = new URL(r.url).pathname, b = new URL(BASE).pathname;
    if (p === b || p === b + "index.html") e.respondWith(onNavigate(e).catch(() => fetch(r)));
    return;
  }
  if (!isOurs(r.url) || r.cache === "no-store") return;
  e.respondWith(onFetch(e).catch(() => fetch(r)));
});
