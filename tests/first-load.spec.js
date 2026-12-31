// 最初に開く速さ（指示書 087）: スマホで初めて開いた人が、廊下を見て歩けるまでの時間を測る。
// 通信は遅い4G（下り1.6Mbps、往復150ミリ秒）、CPU は4倍遅く。3回ずつ測って真ん中の値を使う。
// 前（公開中のページ）と後（この版）を同じ条件で比べるため、どちらもこの確認の中の小さなサーバーから、
// 公開先と同じように圧縮（gzip）して送る（前のファイルは公開中のページから一度だけ取ってきて使う）。
// 題に「CPU を4倍遅くしても」を入れて、ほかの確認が終わってからひとりで流す（playwright.config.js）
const { test, expect } = require("@playwright/test");
const { machineSpeed } = require("./cpu-speed");
const http = require("http");
const zlib = require("zlib");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const PUBLIC = "https://raijyo.github.io/school-of-rock-blackboard/";
const DOCS = path.join(__dirname, "..", "docs");
const TEXT = /\.(html|js|css|json|md|svg|txt)$/;
const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", json: "application/json", md: "text/markdown", svg: "image/svg+xml", jpg: "image/jpeg", png: "image/png", webp: "image/webp", txt: "text/plain" };

// get(p) が中身（Buffer か null）を返す。公開先（GitHub Pages）と同じく、文字のファイルは gzip、ETag と max-age=600
function server(get) {
  const memo = new Map();
  const s = http.createServer(async (req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p.endsWith("/")) p += "index.html";
    let e = memo.get(p);
    if (!e) {
      const body = await get(p).catch(() => null);
      if (!body) { res.writeHead(404); res.end(); return; }
      const ext = (p.match(/\.(\w+)$/) || [])[1] || "";
      const gz = TEXT.test(p) ? zlib.gzipSync(body, { level: 9 }) : null;
      e = { body, gz, type: TYPES[ext] || "application/octet-stream", etag: `"${crypto.createHash("md5").update(body).digest("hex")}"` };
      memo.set(p, e);
    }
    const head = { "Content-Type": e.type, ETag: e.etag, "Cache-Control": "max-age=600", Vary: "Accept-Encoding" };
    if (req.headers["if-none-match"] === e.etag) { res.writeHead(304, head); res.end(); return; }
    if (e.gz && /gzip/.test(req.headers["accept-encoding"] || "")) { res.writeHead(200, { ...head, "Content-Encoding": "gzip", "Content-Length": e.gz.length }); res.end(e.gz); return; }
    res.writeHead(200, { ...head, "Content-Length": e.body.length }); res.end(e.body);
  });
  return new Promise((ok) => s.listen(0, "127.0.0.1", () => ok({ url: `http://127.0.0.1:${s.address().port}/`, close: () => s.close() })));
}
const local = (p) => fs.promises.readFile(path.join(DOCS, path.normalize(p).replace(/^(\.\.[/\\])+/, "")));
const remote = async (p) => { const r = await fetch(PUBLIC + p.replace(/^\//, "")); return r.ok ? Buffer.from(await r.arrayBuffer()) : null; };

// 開いてから、廊下の絵が出た時刻と、押して歩き出せた時刻を、ページの中で記録する
const WATCH = () => {
  try { localStorage.clear(); for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1"); } catch (_) { /* よい */ }
  const W = (window.__load = { drawn: null, walk: null });
  const tick = () => {
    const S = window.School;
    if (W.drawn == null && S && S._corrPerf && S._corrPerf().n > 0 && S._debug && /^corridor/.test(S._debug().scene)) W.drawn = performance.now();
    if (W.drawn != null && W.walk == null && W.x0 != null) { const d = S._debug(); if (d.me && Math.abs(d.me.tx - W.x0) > 1) W.walk = performance.now(); }
    if (W.walk == null) setTimeout(tick, 20);
  };
  tick();
};

// CPU の倍率は、機械の速さに合わせる（指示書 091。真ん中の速さの機械で4倍）。同じ確認の中では同じ倍率を使う
let CPU = null;
async function slow(page) {
  if (!CPU) { CPU = await machineSpeed(page); console.log(`CPU091 最初に開く速さ 機械の速さ=${CPU.ms.toFixed(1)}ms 倍率=${CPU.rate.toFixed(2)}`); }
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: (1.6e6 / 8), uploadThroughput: (750e3 / 8) });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU.rate });
  return cdp;
}

// 1回分: 廊下の絵が出るまで、押して歩けるまで、ロックの教室に入って顔がそろうまで（ミリ秒）と、開いてから歩けるまでに読んだファイル
async function once(page, base, cached) {
  if (!cached) await page.addInitScript(WATCH);
  await page.goto(`${base}index.html#/`, { waitUntil: "commit" });
  await expect.poll(() => page.evaluate(() => window.__load && window.__load.drawn), { timeout: 90_000, intervals: [100] }).not.toBeNull();
  // 床を押し続けて、歩き出したときを記録する（押したことが届くのは、ページの手が空いたとき）
  for (let k = 0; k < 400; k++) {
    const pt = await page.evaluate(() => {
      const d = window.School._debug(), cv = document.getElementById("school-canvas").getBoundingClientRect();
      window.__load.x0 = d.me.tx;
      return { x: Math.min(cv.right - 20, cv.left + (d.me.x + 30 - d.camX) * d.scale), y: cv.top + (d.me.y - 2) * d.scale };
    });
    await page.touchscreen.tap(pt.x, pt.y);
    if (await page.evaluate(() => window.__load.walk != null)) break;
    await page.waitForTimeout(150);
  }
  const t = await page.evaluate(() => window.__load);
  const files = await page.evaluate((until) => performance.getEntriesByType("resource").filter((e) => e.startTime <= until)
    .map((e) => ({ name: new URL(e.name).pathname.split("/").pop() || "index", start: Math.round(e.startTime), end: Math.round(e.responseEnd), size: e.transferSize, body: e.encodedBodySize })), t.walk);
  const nav = await page.evaluate(() => { const n = performance.getEntriesByType("navigation")[0]; return { size: n.transferSize, end: Math.round(n.responseEnd) }; });
  // 廊下の絵が出るまでに読み終えた量（送られた大きさ）
  const before = nav.size + files.filter((f) => f.end <= t.drawn).reduce((a, f) => a + f.size, 0);
  // 歩けるようになってからの8秒の、1秒ごとのコマ数と、廊下の絵を作り直した回数（原因を調べるための記録）
  if (!cached) {
    const tl = await page.evaluate(() => new Promise((ok) => {
      const out = [], long = [];
      try { new PerformanceObserver((l) => { for (const e of l.getEntries()) long.push(Math.round(e.startTime) + ":" + Math.round(e.duration)); }).observe({ type: "longtask", buffered: false }); } catch (_) { /* なし */ }
      let n = 0, t0 = performance.now(), b0 = window.School._corrPerf().builds || 0;
      const f = () => { n++; const t = performance.now(); if (t - t0 >= 1000) { const P = window.School._corrPerf(); out.push(`${n}コマ/作り直し${(P.builds || 0) - b0}/${window.School._debug().scene}`); n = 0; t0 = t; b0 = P.builds || 0; } if (out.length < 8) requestAnimationFrame(f); else ok({ out, long }); };
      requestAnimationFrame(f);
    }));
    console.log(`LOAD087 歩けるようになってから: ${tl.out.join(" ")} 長い仕事: ${tl.long.slice(0, 30).join(" ")}`);
  }
  // ロックの教室へ入って、生徒と先生の顔の写真がそろうまで
  const t0 = await page.evaluate(() => { window.School.enterClassroom("rock"); return performance.now(); });
  await expect.poll(() => page.evaluate(() => {
    const els = [...document.querySelectorAll("#school-overlay .seat-face")];
    if (els.length < 10) return false;
    const urls = new Set(els.map((e) => (e.style.backgroundImage.match(/url\("?([^")]+)"?\)/) || [])[1]).filter(Boolean).map((u) => new URL(u, location.href).href));
    const done = new Map(performance.getEntriesByType("resource").map((e) => [e.name, e.responseEnd]));
    if (![...urls].every((u) => done.has(u))) return false;
    // 写真が届いた時刻か、ブラウザに残っていて届く前にそろった（2回目に開いたとき）ならそろったのを見た時刻
    window.__load.rock = Math.max(performance.now(), ...[...urls].map((u) => done.get(u)));
    return true;
  }), { timeout: 120_000, intervals: [100] }).toBe(true);
  const rock = await page.evaluate(() => window.__load.rock);
  return { drawn: t.drawn, walk: t.walk, rock: Math.max(0, rock - t0), files, nav, before };
}

// 廊下の絵が出るまでに読む量の上限（送られた大きさ）。黒板のデータ（graph.json、圧縮して約560KB）を待つ形に戻ると超える
const LIMIT_KB = 700;
const mid = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const sec = (ms) => `${(ms / 1000).toFixed(2)}秒`;

for (const [when, get] of [["前", remote], ["後", local]]) test(`最初に開く速さ（087）: 遅い4G・CPU を4倍遅くしても測る（${when}）`, async ({ browser }, testInfo) => {
  test.setTimeout(900_000);
  const sv = await server(get);
  try {
    // 前のファイルを公開先から取ってくる時間が入らないよう、1回ふつうに開いて、サーバーに覚えさせておく
    { const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }); await once(await ctx.newPage(), sv.url, false); await ctx.close(); }
    const runs = [], again = [];
    for (let k = 0; k < 3; k++) {
      const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
      const page = await ctx.newPage();
      await slow(page);
      const r = await once(page, sv.url, false);
      runs.push(r);
      console.log(`LOAD087 ${when} ${k + 1}回目 廊下の絵=${sec(r.drawn)} 歩ける=${sec(r.walk)} ロックの顔=${sec(r.rock)}`);
      if (k === 0) {
        console.log(`LOAD087 ${when} 開いてから歩けるまでに読んだファイル（開いた順、送られた大きさ）: index.html ${(r.nav.size / 1024).toFixed(0)}KB`);
        for (const f of r.files.sort((a, b) => a.start - b.start)) console.log(`LOAD087 ${when}   ${f.name} ${(f.size / 1024).toFixed(0)}KB ${sec(f.start)}〜${sec(f.end)}`);
        console.log(`LOAD087 ${when} 合計 ${((r.nav.size + r.files.reduce((s, f) => s + f.size, 0)) / 1024).toFixed(0)}KB、廊下の絵が出るまでに ${(r.before / 1024).toFixed(0)}KB`);
      }
      // 2回目に開いたとき（ブラウザに残ったファイルを使う）
      const p2 = await ctx.newPage();
      await slow(p2);
      await p2.addInitScript(WATCH);
      const r2 = await once(p2, sv.url, true);
      again.push(r2);
      console.log(`LOAD087 ${when} ${k + 1}回目・2回目に開く 廊下の絵=${sec(r2.drawn)} 歩ける=${sec(r2.walk)} ロックの顔=${sec(r2.rock)}`);
      await ctx.close();
    }
    const m = (a, k) => mid(a.map((r) => r[k]));
    if (when === "後") for (const r of runs) expect(r.before / 1024, "廊下の絵が出るまでに読む量（KB）").toBeLessThanOrEqual(LIMIT_KB);
    console.log(`LOAD087 ${when} 真ん中の値: 廊下の絵=${sec(m(runs, "drawn"))} 歩ける=${sec(m(runs, "walk"))} ロックの顔=${sec(m(runs, "rock"))} ／ 2回目に開く: 廊下の絵=${sec(m(again, "drawn"))} 歩ける=${sec(m(again, "walk"))} ロックの顔=${sec(m(again, "rock"))}`);
  } finally { sv.close(); }
});

// 教室に入ってから、生徒と先生の顔の写真がそろうまで（指示書 088）。087 と同じ遅い4G・CPU 4倍遅くで、
// 黒板のデータが届いた廊下から、世界のロックと日本のジャズの教室に入る。3回ずつの真ん中の値
async function roomFaces(page, base, hash, id) {
  await page.addInitScript(WATCH);
  await page.goto(`${base}index.html${hash}`, { waitUntil: "commit" });
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 90_000, intervals: [100] }).toBe("corridor");
  await page.waitForTimeout(1000);
  const t0 = await page.evaluate((id) => { window.School.enterClassroom(id); return performance.now(); }, id);
  let t1 = null;
  await expect.poll(async () => { t1 = await page.evaluate(() => {
    const els = [...document.querySelectorAll("#school-overlay .seat-face")];
    if (els.length < 3) return null;
    const urls = new Set(els.map((e) => (e.style.backgroundImage.match(/url\("?([^")]+)"?\)/) || [])[1]).filter(Boolean).map((u) => new URL(u, location.href).href));
    const done = new Map(performance.getEntriesByType("resource").map((e) => [e.name, e.responseEnd]));
    if (![...urls].every((u) => done.has(u))) return null;
    return { at: Math.max(performance.now(), ...[...urls].map((u) => done.get(u))), sheets: urls.size, size: [...urls].reduce((a, u) => a + ((performance.getEntriesByName(u)[0] || {}).transferSize || 0), 0) };
  }); return t1; }, { timeout: 120_000, intervals: [100] }).not.toBeNull();
  return { ms: t1.at - t0, sheets: t1.sheets, size: t1.size };
}
for (const [when, get] of [["前", remote], ["後", local]]) test(`教室の顔（088）: 遅い4G・CPU を4倍遅くしても測る（${when}）`, async ({ browser }, testInfo) => {
  test.setTimeout(900_000);
  const sv = await server(get);
  try {
    { const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }); for (const [h, id] of [["#/", "rock"], ["#/jp/", "jazz"]]) await roomFaces(await ctx.newPage(), sv.url, h, id); await ctx.close(); }
    for (const [school, h, id] of [["世界", "#/", "rock"], ["日本", "#/jp/", "jazz"]]) {
      const ms = [];
      for (let k = 0; k < 3; k++) {
        const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
        const page = await ctx.newPage();
        await slow(page);
        const r = await roomFaces(page, sv.url, h, id);
        ms.push(r.ms);
        console.log(`FACES088 ${when} ${school} ${id} ${k + 1}回目 顔がそろうまで=${sec(r.ms)}（写真のまとまり ${r.sheets}枚、${(r.size / 1024).toFixed(0)}KB）`);
        await ctx.close();
      }
      console.log(`FACES088 ${when} ${school} ${id} 真ん中の値 ${sec(mid(ms))}`);
    }
  } finally { sv.close(); }
});
