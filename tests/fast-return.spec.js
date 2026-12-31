// 2回目から速く開く（指示書 103）: 端末に置く置き場（docs/sw.js）の確かめ。
// GitHub Pages と同じく、公開のたびに全部のファイルへ公開の日時（Last-Modified）を付ける小さなサーバーを、この確認の中で動かす。
// 公開の回は、サーバーの中で切りかえる（回ごとに、index.html・app.js・school.js に回の印を足し、どの応答にも回の印の見出しを付ける）。
// ふだんの確認では置き場を使わない（playwright.config.js）。ここだけが使う
const { test, expect } = require("@playwright/test");
const { machineSpeed } = require("./cpu-speed");
const http = require("http");
const zlib = require("zlib");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const DOCS = path.join(__dirname, "..", "docs");
const TEXT = /\.(html|js|css|json|md|svg|txt|webmanifest)$/;
const TYPES = { html: "text/html", js: "text/javascript", css: "text/css", json: "application/json", svg: "image/svg+xml", jpg: "image/jpeg", png: "image/png", webp: "image/webp", txt: "text/plain", webmanifest: "application/manifest+json" };

// 公開の回: { name, at（公開の日時）, bad（この回なのに、別の回の日時で返すファイル。配る所に古いものが残っている場合）, sw（sw.js の中身を差しかえる） }
function pagesServer() {
  const S = { rel: null, seen: [], delay: 0 };
  const srv = http.createServer(async (req, res) => {
    let p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    if (p.endsWith("/")) p += "index.html";
    const R = S.rel;
    S.seen.push(p);
    let body;
    try { body = await fs.promises.readFile(path.join(DOCS, path.normalize(p).replace(/^(\.\.[/\\])+/, ""))); } catch (_) { res.writeHead(404); res.end(); return; }
    if (p === "/sw.js" && R.sw) body = Buffer.from(R.sw);
    if (p === "/index.html") body = Buffer.from(body.toString().replace("<head>", `<head>\n<meta name="bb-rel" content="${R.name}">`));
    if (p === "/app.js") body = Buffer.concat([body, Buffer.from(`\n;window.__bbRel = ${JSON.stringify(R.name)};\n`)]);
    if (p === "/school.js") body = Buffer.concat([body, Buffer.from(`\n;window.__bbRelSchool = ${JSON.stringify(R.name)};\n`)]);
    // 同じ回のファイルの日時は、0〜3秒ずれる（GitHub Pages で見た形）
    const h = parseInt(crypto.createHash("md5").update(p).digest("hex").slice(0, 4), 16) % 4;
    const at = (R.bad && R.bad.includes(p) ? R.badAt : R.at) + h * 1000;
    const ext = (p.match(/\.(\w+)$/) || [])[1] || "";
    const etag = `W/"${crypto.createHash("md5").update(body).update(String(at)).digest("hex")}"`;
    const head = { "Content-Type": TYPES[ext] || "application/octet-stream", ETag: etag, "Last-Modified": new Date(at).toUTCString(), "Cache-Control": "max-age=600", "X-BB-Rel": R.bad && R.bad.includes(p) ? "old" : R.name, Vary: "Accept-Encoding" };
    if (S.delay) await new Promise((ok) => setTimeout(ok, S.delay));
    if (req.headers["if-none-match"] === etag) { res.writeHead(304, head); res.end(); return; }
    if (TEXT.test(p) && /gzip/.test(req.headers["accept-encoding"] || "")) { const gz = zlib.gzipSync(body); res.writeHead(200, { ...head, "Content-Encoding": "gzip", "Content-Length": gz.length }); res.end(gz); return; }
    res.writeHead(200, { ...head, "Content-Length": body.length }); res.end(body);
  });
  return new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok({ S, url: `http://127.0.0.1:${srv.address().port}/`, close: () => srv.close() })));
}
// 回を作る。公開の日時は、回ごとに2分ずつ進める（GitHub Pages では、回と回のあいだは少なくとも48秒あいていた）
let clock = Date.parse("2026-12-31T12:00:00Z");
const release = (name, more = {}) => ({ name, at: (clock += 120_000), ...more });

const INIT = () => { try { for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1"); } catch (_) { /* よい */ } };
async function open(page, base) {
  await page.goto("about:blank"); // 同じ住所へは読み込み直さないので、いったん離れる
  await page.goto(`${base}index.html#/`);
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
}
// 開いた画面が、どの回のものでできているか（index.html・app.js・school.js・データ）
async function marks(page) {
  return page.evaluate(async () => {
    const hdr = async (u) => { try { return (await fetch(u, { cache: "no-cache" })).headers.get("x-bb-rel"); } catch (_) { return "とれない"; } };
    return {
      index: (document.querySelector('meta[name="bb-rel"]') || {}).content,
      app: window.__bbRel, school: window.__bbRelSchool,
      graph: await hdr("data/graph.json"), news: await hdr("data/news.json"), playlists: await hdr("data/playlists.json"), style: await hdr("style.css"),
    };
  });
}
const allOf = (m) => [...new Set(Object.values(m))];
// 置き場の様子（今の回・作っている回・置いた量・置き場の名前）
const swState = (page) => page.evaluate(() => new Promise((ok) => {
  const c = navigator.serviceWorker.controller;
  if (!c) { ok(null); return; }
  const f = (e) => { if (e.data && e.data.type === "bb-state") { navigator.serviceWorker.removeEventListener("message", f); ok(e.data); } };
  navigator.serviceWorker.addEventListener("message", f);
  c.postMessage({ type: "bb-state" });
  setTimeout(() => ok(null), 3000);
}));
const relKeys = (page) => page.evaluate(async () => { const out = {}; for (const k of await caches.keys()) out[k] = (await (await caches.open(k)).keys()).map((r) => new URL(r.url).pathname.split("/").pop()); return out; });
// 初めて開いたあと、置き場が用意されて、そのページが読んだファイルが置かれるまで待つ
async function waitFilled(page) {
  await expect.poll(async () => { const s = await swState(page); return s && s.cur != null && !s.building; }, { timeout: 30_000 }).toBe(true);
  await expect.poll(async () => { const k = await relKeys(page); const r = Object.entries(k).find(([n]) => n.startsWith("bb-rel-")); return r ? ["app.js", "school.js", "graph.json", "style.css", "index.html"].every((f) => r[1].includes(f)) : false; }, { timeout: 30_000 }).toBe(true);
}
// 置き場の今の回が、その公開の回か（回の印は index.html の日時なので、公開の日時と数秒ずれる）
const relOf = (s) => s && s.cur;
const isRel = (s, R) => !!(s && s.cur != null && Math.abs(s.cur - R.at) <= 5000);

test.describe("置き場（103）", () => {
  test.use({ serviceWorkers: "allow" });
  test.beforeEach(async ({}, testInfo) => { test.skip(testInfo.project.name !== "PC", "置き場の動きはスマホと PC で同じなので、PC で1回だけ確かめる"); });

  test("公開の回が変わっても、次の次に開くまでに必ず新しい画面になり、古い画面と新しいデータが混ざらない（画面の変更・データだけの更新・公開の途中）。記録は残る", async ({ page }) => {
    test.setTimeout(240_000);
    const sv = await pagesServer();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    try {
      await page.addInitScript(INIT);
      const A = (sv.S.rel = release("A"));
      await open(page, sv.url);
      await page.evaluate(() => localStorage.setItem("mystery.v1", JSON.stringify({ test: "記録" })));
      await waitFilled(page);
      const log = [];
      const step = async (want, what) => {
        await open(page, sv.url);
        const m = await marks(page);
        log.push(`${what}: ${JSON.stringify(m)}`);
        console.log(`SW103 ${what}: ${allOf(m).join("・")}（index=${m.index} app=${m.app} school=${m.school} graph=${m.graph} news=${m.news} playlists=${m.playlists} style=${m.style}）`);
        expect(allOf(m), `${what}: 1つの回だけでできている`).toEqual([want]);
        return m;
      };
      await step("A", "2回目に開く（A のまま）");
      // 画面の変更を公開（B）。次に開くとまだ A、うしろで B を用意し、その次に開くと B
      const B = (sv.S.rel = release("B"));
      await step("A", "B を公開したあと、1回目に開く");
      await expect.poll(async () => isRel(await swState(page), B), { timeout: 30_000 }).toBe(true);
      await step("B", "B を公開したあと、2回目に開く");
      // データだけの更新（1日に何回もある自動更新と同じ。中身は同じでも、公開の日時は全部変わる）
      const C = (sv.S.rel = release("C"));
      await step("B", "データの自動更新（C）のあと、1回目に開く");
      await expect.poll(async () => isRel(await swState(page), C), { timeout: 30_000 }).toBe(true);
      await step("C", "データの自動更新（C）のあと、2回目に開く");
      // 公開の途中（配る所に、前の回のファイルが残っている）: 新しい組は作らず、C のまま。直ったら D に切りかわる
      const D = (sv.S.rel = release("D", { bad: ["/data/graph.json"], badAt: C.at }));
      await step("C", "D の公開の途中で、1回目に開く");
      await page.waitForTimeout(3000);
      expect(isRel(await swState(page), C), "混ざった組は使わない").toBe(true);
      await step("C", "D の公開の途中で、2回目に開く");
      delete D.bad;
      await step("C", "D がそろったあと、1回目に開く");
      await expect.poll(async () => isRel(await swState(page), D), { timeout: 30_000 }).toBe(true);
      await step("D", "D がそろったあと、2回目に開く");
      // 置いてある回は、今の回と1つ前の回だけ
      const keys = Object.keys(await relKeys(page)).filter((k) => k.startsWith("bb-rel-")).map((k) => Number(k.slice(7))).sort();
      console.log(`SW103 置いてある回: ${keys.map((k) => new Date(k).toISOString()).join(" ")}`);
      expect(keys.length, "今の回と1つ前の回だけ").toBe(2);
      expect(Math.abs(keys[0] - C.at) <= 5000 && Math.abs(keys[1] - D.at) <= 5000, "C と D").toBe(true);
      const st = await swState(page);
      const total = Object.values(st.bytes).reduce((a, b) => a + b, 0);
      console.log(`SW103 置いた量: ${(total / 1024 / 1024).toFixed(1)}MB（上限30MB）`);
      expect(total).toBeLessThan(30 * 1024 * 1024);
      // 遊んでいる途中に、勝手に読み直さない（同じページのまま、新しい回を公開しても、ページは変わらない）
      const E = (sv.S.rel = release("E"));
      const before = await page.evaluate(() => performance.timeOrigin);
      await page.evaluate(() => fetch("data/graph.json"));
      await page.waitForTimeout(3000);
      expect(await page.evaluate(() => performance.timeOrigin), "読み直していない").toBe(before);
      expect((await marks(page)).index).toBe("D");
      void E;
      // 記録は残る
      expect(await page.evaluate(() => localStorage.getItem("mystery.v1"))).toBe(JSON.stringify({ test: "記録" }));
      expect(errors).toEqual([]);
    } finally { sv.close(); }
  });

  test("置いたものをやめる道: sw.js を sw-stop.txt の中身にして公開すると、置いたものが消えて今までどおりネットから読む。記録は残る", async ({ page }) => {
    test.setTimeout(180_000);
    const sv = await pagesServer();
    try {
      await page.addInitScript(INIT);
      sv.S.rel = release("A");
      await open(page, sv.url);
      await page.evaluate(() => localStorage.setItem("hearts", JSON.stringify({ v: 1, hearts: ["x"] })));
      await waitFilled(page);
      await open(page, sv.url);
      expect((await marks(page)).index).toBe("A");
      // やめる形を公開（同時に画面も新しい回にする）
      const stop = fs.readFileSync(path.join(DOCS, "sw-stop.txt"), "utf8");
      sv.S.rel = release("F", { sw: stop });
      await open(page, sv.url); // ここで、ブラウザが sw.js の新しい形を見つけて入れかえる
      await expect.poll(async () => (await page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith("bb-")))).length, { timeout: 30_000 }).toBe(0);
      await open(page, sv.url);
      const m = await marks(page);
      console.log(`SW103 やめたあとに開く: ${JSON.stringify(m)}`);
      expect(allOf(m), "ネットの今の回（F）で開く").toEqual(["F"]);
      // 置き場は、また用意されても何も置かない（やめる形には、読みこみを受けもつ所がない）
      await page.waitForTimeout(7000);
      expect((await page.evaluate(async () => (await caches.keys()).filter((k) => k.startsWith("bb-")))), "置いたものはない").toEqual([]);
      expect(await page.evaluate(() => localStorage.getItem("hearts")), "記録は残る").toBe(JSON.stringify({ v: 1, hearts: ["x"] }));
    } finally { sv.close(); }
  });

  test("ネットを切っても、置いてある画面で廊下を歩き、教室に入れる。「今はつながっていません」と出る", async ({ page, context }) => {
    test.setTimeout(180_000);
    const sv = await pagesServer();
    try {
      await page.addInitScript(INIT);
      sv.S.rel = release("A");
      await open(page, sv.url);
      await waitFilled(page);
      await open(page, sv.url); // 教室で使うデータも置く
      await page.evaluate(() => window.School.enterClassroom("rock"));
      await expect.poll(async () => (await page.evaluate(() => window.School._room())).id, { timeout: 15_000 }).toBe("rock");
      await page.waitForTimeout(1500);
      await context.setOffline(true);
      await open(page, sv.url);
      await expect(page.locator(".toast").filter({ hasText: "今はつながっていません" })).toBeVisible({ timeout: 5000 });
      expect((await marks(page)).index).toBe("A");
      // 廊下を歩く
      const x0 = await page.evaluate(() => window.School._debug().me.x);
      await page.evaluate(() => window.School._look(200));
      const box = await page.locator("#school-canvas").boundingBox();
      await page.mouse.click(box.x + box.width * 0.7, box.y + box.height * 0.8);
      await expect.poll(() => page.evaluate(() => window.School._debug().me.x), { timeout: 10_000 }).not.toBe(x0);
      // 教室に入る
      await page.evaluate(() => window.School.enterClassroom("rock"));
      await expect.poll(async () => (await page.evaluate(() => window.School._room())).id, { timeout: 15_000 }).toBe("rock");
      console.log("SW103 ネットなし: 廊下を歩けた・ロックの教室に入れた・「今はつながっていません」が出た");
    } finally { await context.setOffline(false); sv.close(); }
  });
});

// 2回目に開いて歩けるまで（スマホの速さの設定: 遅い4G・CPU 4倍遅く）。前（置き場なし）と後（置き場あり）を、同じサーバーで比べる。
// 087 と同じ測り方（確認の側から床を押し続ける）は、確認の側とページのやりとりにかかる時間（1回0.2〜0.4秒）が入るので、
// ページの中からも、廊下の絵が出たときから0.05秒ごとに床を押し（指で押したのと同じ形の知らせを送る）、歩き出した時刻を測る（walkIn）。
// 指で押したことがページに届くのは、ページの手が空いたとき。ページの中から押しても同じで、確認の側とのやりとりの時間だけが入らない
const WATCH_IN = () => {
  const W = (window.__in = { walk: null });
  const tap = () => {
    const S = window.School;
    if (!S || !S._corrPerf || !(S._corrPerf().n > 0) || !/^corridor/.test(S._debug().scene)) { setTimeout(tap, 20); return; }
    const d = S._debug(), cv = document.getElementById("school-canvas");
    if (W.x0 != null && Math.abs(d.me.tx - W.x0) > 1) { W.walk = performance.now(); return; }
    W.x0 = d.me.tx;
    const r = cv.getBoundingClientRect(), x = Math.min(r.right - 20, r.left + (d.me.x + 30 - d.camX) * d.scale), y = r.top + (d.me.y - 2) * d.scale;
    const o = { clientX: x, clientY: y, pointerId: 7, pointerType: "touch", isPrimary: true, bubbles: true, cancelable: true };
    cv.dispatchEvent(new PointerEvent("pointerdown", o));
    cv.dispatchEvent(new PointerEvent("pointerup", o));
    // 押したことを受けて、行き先が決まったら、その時刻で歩けたことにする
    if (Math.abs(S._debug().me.tx - W.x0) > 1) { W.walk = performance.now(); return; }
    setTimeout(tap, 50);
  };
  setTimeout(tap, 0);
};
const WATCH = () => {
  try { for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1"); } catch (_) { /* よい */ }
  const W = (window.__load = { drawn: null, walk: null });
  const tick = () => {
    const S = window.School;
    if (W.drawn == null && S && S._corrPerf && S._corrPerf().n > 0 && S._debug && /^corridor/.test(S._debug().scene)) W.drawn = performance.now();
    if (W.drawn != null && W.walk == null && W.x0 != null) { const d = S._debug(); if (d.me && Math.abs(d.me.tx - W.x0) > 1) W.walk = performance.now(); }
    if (W.walk == null) setTimeout(tick, 20);
  };
  tick();
};
async function walkTime(page, base) {
  await page.goto(`${base}index.html#/`, { waitUntil: "commit" });
  await expect.poll(() => page.evaluate(() => window.__load && window.__load.drawn), { timeout: 90_000, intervals: [100] }).not.toBeNull();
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
  const sw = await page.evaluate(() => !!(navigator.serviceWorker && navigator.serviceWorker.controller));
  return { drawn: t.drawn, walk: t.walk, sw };
}
let CPU = null;
async function slow(page) {
  if (!CPU) { CPU = await machineSpeed(page); console.log(`CPU091 2回目に開く速さ 機械の速さ=${CPU.ms.toFixed(1)}ms 倍率=${CPU.rate.toFixed(2)}`); }
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: (1.6e6 / 8), uploadThroughput: (750e3 / 8) });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: CPU.rate });
}
const mid = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const sec = (ms) => `${(ms / 1000).toFixed(2)}秒`;

test("2回目に開く速さ（103）: 遅い4G・CPU を4倍遅くしても、置き場ありで歩けるまでが、置き場なしの半分より短い", async ({ browser }) => {
  test.setTimeout(900_000);
  const sv = await pagesServer();
  sv.S.rel = release("A");
  const res = {}, res3 = {};
  try {
    for (const [when, sw] of [["前（置き場なし）", "block"], ["後（置き場あり）", "allow"]]) {
      const times = [];
      for (let k = 0; k < 3; k++) {
        const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, serviceWorkers: sw });
        const p1 = await ctx.newPage();
        await p1.addInitScript(WATCH);
        await walkTime(p1, sv.url);
        if (sw === "allow") await waitFilled(p1);
        else await p1.waitForTimeout(6000);
        await p1.close();
        // ページの中から押して測る（この数で比べる）
        const p2 = await ctx.newPage();
        await slow(p2);
        await p2.addInitScript(WATCH);
        await p2.addInitScript(WATCH_IN);
        await p2.addInitScript(() => { window.__lt = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(`${Math.round(e.startTime)}:${Math.round(e.duration)}`); }).observe({ type: "longtask", buffered: true }); } catch (_) { /* なし */ } });
        await p2.goto(`${sv.url}index.html#/`, { waitUntil: "commit" });
        await expect.poll(() => p2.evaluate(() => window.__in && window.__in.walk), { timeout: 90_000, intervals: [100] }).not.toBeNull();
        const r = { ...(await p2.evaluate(() => ({ drawn: window.__load.drawn, walk: window.__in.walk }))), sw: await p2.evaluate(() => !!navigator.serviceWorker.controller) };
        // どこに時間がかかったか（原因を調べるための記録）: index.html が届いた時刻、最後の JavaScript が届いた時刻、長い仕事
        const where = await p2.evaluate((walk) => {
          const n = performance.getEntriesByType("navigation")[0];
          const js = performance.getEntriesByType("resource").filter((e) => /\.js(\?|$)/.test(e.name) && e.startTime < walk);
          return { index: Math.round(n.responseEnd), js: Math.round(Math.max(0, ...js.map((e) => e.responseEnd))), long: (window.__lt || []).filter((s) => +s.split(":")[0] < walk).join(" ") };
        }, r.walk);
        console.log(`LOAD103 ${when} ${k + 1}回目 中身: index.html=${where.index}ms 最後の JavaScript=${where.js}ms 長い仕事（始まり:長さ）=${where.long}`);
        await p2.close();
        // 087 と同じ測り方（確認の側から押す）
        const p3 = await ctx.newPage();
        await slow(p3);
        await p3.addInitScript(WATCH);
        const r3 = await walkTime(p3, sv.url);
        await p3.close();
        times.push(r.walk);
        (res3[when] = res3[when] || []).push(r3.walk);
        console.log(`LOAD103 ${when} ${k + 1}回目・2回目に開く 廊下の絵=${sec(r.drawn)} 歩ける=${sec(r.walk)}（087 と同じ測り方では ${sec(r3.walk)}。置き場が受けもった: ${r.sw ? "はい" : "いいえ"}）`);
        if (sw === "allow") expect(r.sw, "置き場が受けもつ").toBe(true);
        await ctx.close();
      }
      res[when] = mid(times);
      console.log(`LOAD103 ${when} 2回目に開いて歩けるまでの真ん中の値 ${sec(res[when])}（087 と同じ測り方では ${sec(mid(res3[when]))}）`);
    }
    expect(res["後（置き場あり）"], "後が前の半分より短い").toBeLessThan(res["前（置き場なし）"] / 2);
  } finally { sv.close(); }
});
