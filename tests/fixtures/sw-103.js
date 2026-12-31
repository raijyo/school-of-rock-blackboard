// 指示書 103 で公開した docs/sw.js（main の a98646e）。103 の形を端末に置いている人が、104 の形へ入れかわる道を確かめるために使う（tests/fast-return.spec.js）
/* 2回目から速く開くための Service Worker（指示書 103）。
 *
 * このサイトの画面のファイル（index.html・JavaScript・CSS）とデータ（data/ の下）を、端末に「公開の回」ごとにまとめて置く。
 *
 * 公開の回の見分け方: GitHub Pages は公開のたびに全部のファイルを書き直し、どのファイルにも、その公開のときの日時（Last-Modified）を付ける。
 * 同じ回のファイルの日時は数秒しか違わず、回と回のあいだは40秒より長くあく（報告に、測った数を書いた）。
 * そこで、index.html の日時を回の印にして、日時がその前後 WINDOW の中にあるファイルだけを、その回の組に入れる。手で番号を書きかえることはない。
 *
 * - index.html: いつもネットを先に見る（2秒まで待つ）。返らないときだけ、置いてある回の index.html を使う
 * - 開いたとき、ネットの index.html が置いてある回と同じなら、その回の組で開く
 * - 新しい回が出ていたら、今回は置いてある回の組のまま開き、うしろで新しい回の組を作る。次に開いたときに切りかわる。遊んでいる途中に読み直させることはしない
 * - 新しい回の組を作る途中で、別の回のファイルが返ってきたら（公開が続いたときなど）、その組は捨てて、次に開いたときに作り直す。古い組と新しい組を混ぜない
 * - よその場所のもの（顔写真・YouTube・Spotify・Wikipedia など）は置かない。置く量は多くて30MB。置いておく回は、今の回と1つ前の回だけ
 * - 謎解き・ハートなどの記録（localStorage）には触らない
 *
 * やめるとき: このファイルを docs/sw-stop.txt の中身に置きかえて公開する（報告に手順を書いた）。sw.js を消すだけでは、端末に残った Service Worker は止まらない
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

// 今の回と1つ前の回のほかは消す
async function prune() {
  const m = await meta();
  const keep = new Set([m.cur, m.prev].filter((x) => x != null).map(relName).concat(m.building != null ? [relName(m.building)] : []));
  for (const k of await caches.keys()) {
    if (k.startsWith(PRE + "rel-") && !keep.has(k)) { await caches.delete(k); delete m.bytes[k]; }
  }
}

// 新しい回（id）の組を、今の回の組にあるファイルの一覧から作る。全部そろったら、今の回にする
let building = null;
function build(id, indexRes) {
  if (building) return building;
  building = (async () => {
    const m = await meta();
    if (m.cur != null && (same(m.cur, id) || id < m.cur)) return; // 同じ回か、前の回には戻らない
    const name = relName(id);
    m.building = id;
    await caches.delete(name); m.bytes[name] = 0;
    const from = m.cur != null ? await caches.open(relName(m.cur)) : null;
    const urls = from ? (await from.keys()).map((r) => r.url).filter((u) => u !== INDEX) : [];
    let ok = true, why = "";
    const queue = urls.slice();
    const worker = async () => {
      while (ok && queue.length) {
        const u = queue.shift();
        let res;
        try { res = await fetch(u, { cache: "no-cache" }); } catch (_) { ok = false; why = `${u} 届かない`; return; }
        if (res.status === 404) continue; // その回で消えたファイル
        if (!res.ok) { ok = false; why = `${u} ${res.status}`; return; }
        if (!same(lmOf(res), id)) { ok = false; why = `${u} の日時が別の回`; return; } // 別の回のファイル（公開が続いた・配る所に古いものが残っている）
        if (!(await store(id, u, res))) { /* 上限を超えた分は置かない（開くときにネットから読む） */ }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    if (!ok || gone()) { await caches.delete(name); delete m.bytes[name]; m.building = null; m.last = `作れなかった: ${why || "入れかわった"}`; await saveMeta(); return; }
    await store(id, INDEX, indexRes);
    if (m.cur != null && !same(m.cur, id)) m.prev = m.cur;
    m.cur = id; m.building = null; m.last = `切りかえた: ${urls.length}個`;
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

async function onNavigate(e) {
  // ネットの index.html（Service Worker が起きるのと同時に取りに行く navigation preload があれば、それを使う）と、置いてある index.html を同時に見る
  const netP = Promise.resolve(e.preloadResponse).then((r) => r || fetch(INDEX, { cache: "no-cache" }));
  const m = await meta();
  const cachedP = m.cur != null ? caches.open(relName(m.cur)).then((c) => c.match(INDEX)) : Promise.resolve(null);
  let net = null;
  try { net = await withTimeout(netP, NAV_TIMEOUT); } catch (_) { net = null; }
  const cid = e.resultingClientId;
  const cached = await cachedP;
  // どの回で開いたかを覚える（書きこみは待たずに返す）
  const use = (id) => { if (cid) { m.clients[cid] = { rel: id, t: Date.now() }; e.waitUntil(saveMeta()); } };
  if (net && net.ok) {
    const id = lmOf(net);
    if (id == null) return net; // 日時がない（ふつうは起きない）: 置いたものは使わない
    if (cached && (same(m.cur, id) || id < m.cur)) {
      // 置いてある回と同じ（か、ブラウザに残っていた前の回の index.html）: 置いてある回で開く。
      // navigation preload の答えは、ブラウザに10分まで残ったものの場合があるので、うしろでもう一度ネットに確かめる
      use(m.cur);
      e.waitUntil(fetch(INDEX, { cache: "no-cache" }).then((r) => { const nid = lmOf(r); if (r.ok && nid != null && nid > m.cur && !same(m.cur, nid)) return build(nid, r); }).catch(() => {}));
      return cached;
    }
    if (cached) {
      // 新しい回が出ている: 今回は置いてある回で開き、うしろで新しい回の組を作る
      use(m.cur);
      e.waitUntil(build(id, net.clone()));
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
    use(m.cur);
    // 2秒で返らなかったときも、あとで返ってきたら、新しい回かどうかを見ておく
    e.waitUntil(netP.then((r) => { const id = lmOf(r); if (r.ok && id != null && id > m.cur && !same(m.cur, id)) return build(id, r); }).catch(() => {}));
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
  const res = await fetch(e.request);
  // その回のファイルなら組に入れる。別の回のもの（その回の組にまだなかったもの）は、そのまま渡して、組には入れない
  if (res.ok) e.waitUntil(store(id, e.request.url, res.clone()).then((ok) => ok && saveMeta()).catch(() => {}));
  return res;
}

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  // 開くとき、Service Worker が起きるのを待たずに、ネットへ index.html を取りに行く
  try { if (self.registration.navigationPreload) await self.registration.navigationPreload.enable(); } catch (_) { /* なくてもよい */ }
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
  if (d.type === "bb-state") {
    e.waitUntil((async () => { const m = await meta(); e.source && e.source.postMessage({ type: "bb-state", cur: m.cur, prev: m.prev, building: m.building, last: m.last, bytes: m.bytes, caches: await caches.keys() }); })());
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
