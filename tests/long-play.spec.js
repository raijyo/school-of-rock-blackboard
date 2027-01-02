// 指示書 129 の確認: 長く遊んでも重くならないか。曲をかけたまま（偽物の YouTube のプレーヤー: tests/fake-yt.js）、
// 廊下 → 教室 → 黒板 → 解説 → 図書室 → 年の画面 → 道 → 校長室 → 職員室 → 地図 の1周をくり返し、
// 周ごとに、使っているメモリ・画面の部品の数・動き続けている仕事（タイマー・描き直し・イベントの受け口）の数と、廊下の1コマの時間を記録する。
// 校長室に入るとプレーヤーは止まる（指示書 122 の決まり）ので、曲は周ごとに教室でかけ直す。
//
// ふだんの自動確認は3周（1分以内。廊下の1コマの時間は測らない）。30周の長い版は、ほかの確認と同時に流さず、手で動かす:
//   cd tests && LONG_LOOPS=30 npx playwright test long-play.spec.js --project=PC
// 数は test-results の下の long-play-129/<教室の名前>.json にも書き出す
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const LOOPS = Math.max(3, +process.env.LONG_LOOPS || 3);
const LONG = LOOPS >= 10;
const EVERY = LONG ? 5 : 1; // 長い版は5周ごとに、短い版は毎周記録する
const DATA = path.join(__dirname, "..", "docs", "data");
const M1 = JSON.parse(fs.readFileSync(path.join(DATA, "mystery.json"), "utf8"));
const solvedM1 = { started: true, have: [], used: [], docs: [], solved: Object.fromEntries(Object.keys(M1.puzzles).map((k) => [k, true])), placed: [], frames: null, hints: {}, doneAt: "2026-12-30", lastSay: "", notes: [], noteSeen: 0 };
const QUEEN = "0383dadf-2a4e-4d10-a46a-e9e041da8eb3";
const BEATLES = "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d";

test.use({ trace: "off", video: "off", screenshot: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e.stack || e).slice(0, 600)));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (r) => r.abort());
  await page.addInitScript((m1) => {
    window.__fakeYT = { dur: 36000 };
    window.__officeSpeed = 900; // 校長室の入る時の動きを早送り
    try {
      if (sessionStorage.getItem("lp129")) return;
      sessionStorage.setItem("lp129", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music", "tour"]) localStorage.setItem(`touch.tour.${k}`, "1");
      localStorage.setItem("mystery.v1", JSON.stringify(m1)); // 校長室の扉は開いている（答えは使わない）
    } catch (_) { /* よい */ }
  }, solvedM1);
  // 動き続けている仕事を数える: 止めていないタイマー（setInterval）、まだ来ていない setTimeout と描き直し（requestAnimationFrame）、
  // window と document のイベントの受け口（同じ関数を2回足しても1つ）
  await page.addInitScript(() => {
    const iv = new Set(), to = new Set(), raf = new Set(), L = new Map();
    const W = window, sI = W.setInterval, sT = W.setTimeout, cI = W.clearInterval, cT = W.clearTimeout, rA = W.requestAnimationFrame, cA = W.cancelAnimationFrame;
    W.setInterval = function (f, ms, ...a) { const id = sI.call(W, f, ms, ...a); iv.add(id); return id; };
    W.setTimeout = function (f, ms, ...a) { let id = 0; const g = typeof f === "function" ? function (...x) { to.delete(id); return f.apply(this, x); } : f; id = sT.call(W, g, ms, ...a); to.add(id); return id; };
    W.clearInterval = function (id) { iv.delete(id); to.delete(id); return cI.call(W, id); };
    W.clearTimeout = function (id) { iv.delete(id); to.delete(id); return cT.call(W, id); };
    // 描き直しの中から次の描き直しを頼んだ回数だけを数える（毎コマ頼み続けるものはここを通る。部品が変わったときに1回だけ頼むもの、
    // たとえば押せる印の見張り（touch.js）はコマの数が少ないときに割り算をぶれさせるので入れない）
    let req = 0, inRaf = 0;
    W.requestAnimationFrame = function (f) { let id = 0; if (inRaf) req++; id = rA.call(W, (t) => { raf.delete(id); inRaf++; try { f(t); } finally { inRaf--; } }); raf.add(id); return id; };
    // 描き直しを毎コマ頼み続けているもの（動き続けている描き直し）の数: 1秒の間に、描き直しの中から頼んだ回数 ÷ コマの数
    W.__rafLoops = () => new Promise((ok) => { let fr = 0; const r0 = req; const t0 = performance.now(); const tick = () => { fr++; if (performance.now() - t0 < 1000) rA.call(W, tick); else ok(Math.round((req - r0) / fr)); }; rA.call(W, tick); });
    W.cancelAnimationFrame = function (id) { raf.delete(id); return cA.call(W, id); };
    const add = EventTarget.prototype.addEventListener, rem = EventTarget.prototype.removeEventListener;
    const key = (t, type, fn, o) => `${t === W ? "w" : "d"}|${type}|${typeof o === "boolean" ? o : !!(o && o.capture)}`;
    const mine = (t) => t === W || t === document;
    EventTarget.prototype.addEventListener = function (type, fn, o) {
      if (mine(this) && fn) { const k = key(this, type, fn, o); const s = L.get(k) || new Set(); s.add(fn); L.set(k, s); }
      return add.call(this, type, fn, o);
    };
    EventTarget.prototype.removeEventListener = function (type, fn, o) {
      if (mine(this) && fn) { const s = L.get(key(this, type, fn, o)); if (s) s.delete(fn); }
      return rem.call(this, type, fn, o);
    };
    W.__work = () => {
      const by = {};
      let n = 0;
      for (const [k, s] of L) if (s.size) { by[k] = s.size; n += s.size; }
      return { intervals: iv.size, timeouts: to.size, rafs: raf.size, listeners: n, by };
    };
  });
});
test.afterEach(async ({ page }, testInfo) => {
  await page.close().catch(() => {});
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

const scene = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene);
const playing = (page) => page.evaluate(() => (window.__fakeYTAll || []).filter((p) => p.state() === "playing").length);
const hash = (page, h) => page.evaluate((x) => { location.hash = x; }, h);

// 1周。曲が止まっていたら（校長室のあと）教室でかけ直す
async function loop(page, testInfo) {
  const tap = (loc) => (testInfo.project.name === "スマホ" ? loc.tap() : loc.click());
  await hash(page, "#/");
  await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("corridor");
  // 教室
  await page.evaluate(() => window.School._fire("door-rock"));
  await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("classroom");
  if ((await playing(page)) !== 1) {
    await expect(page.locator(".playlist-open")).toBeVisible({ timeout: 15_000 });
    await tap(page.locator(".playlist-open"));
    await tap(page.locator(".playlist-listen").first());
    await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
    await tap(page.locator(".playlist-close"));
  }
  // 黒板 → 解説 → 図書室 → 年の画面 → 道（曲は続く）
  const steps = [
    ["#/room/rock/", () => expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 })],
    [`#/deep/${QUEEN}`, () => expect(page.locator("#deep")).toBeVisible({ timeout: 20_000 })],
    ["#/library/", () => expect(page.locator("#library .lib-book").first()).toBeVisible({ timeout: 30_000 })],
    ["#/year/1971", () => expect(page.locator("#year .yr-title")).toHaveText("1971年", { timeout: 30_000 })],
    [`#/path/${BEATLES}/${QUEEN}/`, () => expect(page.locator("#path .path-step").first()).toBeVisible({ timeout: 20_000 })],
  ];
  for (const [h, ready] of steps) {
    await hash(page, h);
    await ready();
    await page.waitForTimeout(250);
    expect(await playing(page), `${h}: 曲が続いている`).toBe(1);
  }
  // 校長室（ここでプレーヤーは止まる）→ 職員室 → 地図
  await hash(page, "#/office/");
  await expect(page.locator("#office")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(300);
  await hash(page, "#/staff/");
  await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("staff");
  await hash(page, "#/");
  await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("corridor");
  await page.locator("#mini-map").click();
  await expect(page.locator(".bigmap")).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(300);
  await page.locator(".bigmap-box .pop-x").click();
  await expect(page.locator(".bigmap")).toBeHidden({ timeout: 10_000 });
}

// 廊下にいる状態で、ごみを片づけてから数える
async function sample(page, cdp) {
  // 画面から外した部品は、ブラウザが少し遅れて片づける。ごみ集めを間をあけて4回して、片づけ終わってから数える
  await page.waitForTimeout(500);
  for (let i = 0; i < 4; i++) { await cdp.send("HeapProfiler.collectGarbage"); await page.waitForTimeout(400); }
  // 一瞬だけ出入りする物（押せる印、1回だけの描き直しなど）でぶれないよう、0.5秒おきに3回数えて、いちばん少ない値
  const R = [];
  for (let i = 0; i < 3; i++) {
    const m = Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
    const w = await page.evaluate(() => window.__work());
    // 窓からのぞく人（053・064）の顔は、出る時と数が決まっていないので、部品の数からは外す。そのかわり、のぞいている人より多く残っていないかを見る
    const { dom, peekEls, peekNow } = await page.evaluate(() => {
      const all = document.getElementsByTagName("*").length;
      const wins = [...document.querySelectorAll(".peek-win")];
      const inPeek = wins.reduce((n, w) => n + 1 + w.getElementsByTagName("*").length, 0);
      return { dom: all - inPeek, peekEls: wins.length, peekNow: window.School._peeks().now.length };
    });
    expect(peekEls, `のぞいている顔の部品（${peekEls}）が、のぞいている人（${peekNow}）より多く残っていない`).toBeLessThanOrEqual(peekNow);
    R.push({ heapMB: +(m.JSHeapUsedSize / 1048576).toFixed(2), nodes: m.Nodes, dom, jsListeners: m.JSEventListeners, docs: m.Documents, ...w });
    await page.waitForTimeout(300);
  }
  const low = (k) => Math.min(...R.map((r) => r[k]));
  const out = { ...R[0] };
  for (const k of ["heapMB", "nodes", "dom", "jsListeners", "docs", "intervals", "timeouts", "listeners"]) out[k] = low(k);
  // 毎コマの描き直しの数も、一瞬だけ動くもの（閉じる動きなど）でぶれないよう、3回数えていちばん少ない値。続いているものは毎回数に入る
  const rf = [];
  for (let i = 0; i < 3; i++) rf.push(await page.evaluate(() => window.__rafLoops()));
  out.rafs = Math.min(...rf);
  out.cls = await page.evaluate(() => { const m = {}; for (const e of document.querySelectorAll("*")) { if (e.closest(".peek-win")) continue; const k = `${e.tagName}.${typeof e.className === "string" ? e.className.split(" ")[0] : ""}`; m[k] = (m[k] || 0) + 1; } return m; });
  return out;
}
// 廊下の1コマ（動かす・描く）の時間。1コマは 0.5ms ほどで、時計の細かさ（0.1ms）に近いので、測る間は CPU を4倍遅くして長くする。
// 窓からのぞく人（指示書 053）は出る時と数が決まっておらず、出ている間は1コマが長くなるので、だれものぞいていない 0.3 秒だけを集め、まん中の値
async function frameMs(page, cdp) {
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  await page.waitForTimeout(300);
  const v = [];
  for (let i = 0; i < 60 && v.length < 12; i++) {
    const r = await page.evaluate(async () => {
      const S = window.School, quiet = () => !S._peeks().now.length;
      if (!quiet()) return null;
      S._corrPerfReset();
      await new Promise((ok) => setTimeout(ok, 300));
      const p = S._corrPerf();
      return quiet() && p.n >= 5 ? p.sum / p.n : null;
    });
    if (r != null) v.push(r); else await page.waitForTimeout(150);
  }
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  v.sort((x, y) => x - y);
  return v.length ? +v[Math.floor(v.length / 2)].toFixed(3) : null;
}

test(`長く遊ぶ（129）: 曲をかけたまま、廊下から地図までの1周を${LOOPS}回。メモリ・部品の数・動き続けている仕事が増え続けず、廊下の1コマの時間も変わらない`, async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC" && !process.env.LONG_LOOPS, "ふだんの自動確認では PC だけ（スマホは下の確認）");
  test.setTimeout(LOOPS >= 10 ? LOOPS * 60_000 : 90_000);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  const t0 = Date.now();
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  const rec = [];
  for (let k = 1; k <= LOOPS; k++) {
    await loop(page, testInfo);
    if (k === 1 || k % EVERY === 0 || k === LOOPS) {
      const s = await sample(page, cdp);
      // 廊下の1コマは長い版だけで測る（ふだんの自動確認は、ほかの確認と同時に流れて CPU を取り合い、時間がぶれるため）
      if (LONG && (k === 1 || k === LOOPS || k % 10 === 0)) s.frameMs = await frameMs(page, cdp);
      s.loop = k; s.sec = Math.round((Date.now() - t0) / 1000);
      rec.push(s);
      console.log(`LONGPLAY ${testInfo.project.name} ${k}周目: ${JSON.stringify({ ...s, by: undefined, cls: undefined })}`);
      if (rec.length > 1) { const p0 = rec[1].cls, p1 = s.cls; const d = Object.keys({ ...p0, ...p1 }).filter((q) => p0[q] !== p1[q]); if (d.length) console.log(`LONGPLAY 部品の違い: ${JSON.stringify(Object.fromEntries(d.map((q) => [q, [p0[q] || 0, p1[q] || 0]])))}`); }
    }
  }
  const out = path.join(testInfo.outputDir, "..", "long-play-129");
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, `${testInfo.project.name}.json`), JSON.stringify(rec, null, 1));
  // 比べるのは、長い版は5周目と最後、短い版は2周目と最後（1周目は、初めて開く画面の読み込みが入るので外す）
  const a = rec.find((r) => r.loop === (LOOPS >= 10 ? 5 : 2)), b = rec[rec.length - 1], f = rec[0];
  expect(b.heapMB, `メモリの増え方（${a.loop}周目 ${a.heapMB}MB → ${b.loop}周目 ${b.heapMB}MB）が1割以内`).toBeLessThanOrEqual(a.heapMB * 1.1);
  // 画面の部品の数と、動き続けている仕事（止めていないタイマー、毎コマの描き直し、window と document の受け口）の数は同じ
  for (const k of ["dom", "docs", "intervals", "rafs", "listeners"]) expect(b[k], `${k}（${a.loop}周目と${b.loop}周目）が同じ`).toBe(a[k]);
  expect(b.by, "window と document の受け口の内訳").toEqual(a.by);
  // 画面から外した部品のうち、ブラウザがまだ片づけていない物も数えた数（Nodes）と、全部の部品の受け口（JSEventListeners）は、
  // 片づけの間合いで少し前後するので、増え続けていないこと（1% 以内）を見る。直す前は30周で Nodes が約 2.4%、受け口が約 5.7% 増えていた
  expect(b.nodes, `残っている部品（${a.loop}周目 ${a.nodes} → ${b.loop}周目 ${b.nodes}）が増え続けない`).toBeLessThanOrEqual(a.nodes * 1.01);
  expect(b.jsListeners, `部品の受け口（${a.loop}周目 ${a.jsListeners} → ${b.loop}周目 ${b.jsListeners}）が増え続けない`).toBeLessThanOrEqual(a.jsListeners * 1.01);
  if (!LONG) return;
  expect(f.frameMs && b.frameMs, "廊下の1コマを測れた").toBeTruthy();
  expect(b.frameMs, `廊下の1コマ（1周目 ${f.frameMs}ms → ${b.loop}周目 ${b.frameMs}ms）が1割以内`).toBeLessThanOrEqual(f.frameMs * 1.1);
});

// スマホで別のアプリに移って戻ったとき（別のタブを前に出して、戻す）と、画面を消して点けたとき（ページを止めて、動かす）に、
// 廊下の絵が動き続け、小さくしたプレーヤーの曲名と「止める／続ける」が、実際にかかっている曲と合っている
test("長く遊ぶ（129）: スマホで別のアプリに移って戻ったとき・画面を消して点けたときも、絵と曲の表示が合っている", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "スマホの確認");
  test.setTimeout(90_000);
  const cdp = await page.context().newCDPSession(page);
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.evaluate(() => window.School._fire("door-rock"));
  await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("classroom");
  await expect(page.locator(".playlist-open")).toBeVisible({ timeout: 15_000 });
  await page.locator(".playlist-open").tap();
  await page.locator(".playlist-listen").first().tap();
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  await page.locator(".playlist-close").tap();
  await page.locator("#school .school-back").tap();
  await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("corridor");
  await expect(page.locator("#rp-dock.mini")).toBeVisible({ timeout: 10_000 });
  // 表示と、実際にかかっている曲が合っているか
  const agree = async (what) => {
    await expect.poll(() => page.evaluate(() => document.visibilityState), { timeout: 10_000, message: `${what}: 画面が見えている` }).toBe("visible");
    const n0 = await page.evaluate(() => window.School._corrPerf().n);
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => window.School._corrPerf().n), `${what}: 廊下の絵が動いている`).toBeGreaterThan(n0);
    await expect.poll(() => page.evaluate(() => {
      const R = window.RoomPlayer._state(), P = (window.__fakeYTAll || []).find((p) => p.state() === "playing");
      const d = document.getElementById("rp-dock");
      return { playing: !!P, same: !!(P && R.song && (window.__fakeYTLoads || []).slice(-1)[0] === R.song.video_id), shown: d ? (d.querySelector(".dk-song") || {}).textContent.includes(R.song ? R.song.title : "?") : false, btn: d ? d.querySelector(".rp-toggle").textContent : "", mini: !!(d && d.classList.contains("mini")) };
    }), { timeout: 5_000, message: `${what}: 曲名・ボタンが、かかっている曲と合う` }).toEqual({ playing: true, same: true, shown: true, btn: "止める", mini: true });
  };
  await agree("移る前");
  // 別のアプリに移って戻る: 画面が見えなくなった知らせ（visibilitychange）を出し、ページを止める。3秒たったら動かし、見えるに戻す
  const vis = (v) => page.evaluate((h) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
    Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event(h ? "pagehide" : "pageshow"));
  }, v);
  await vis(true);
  await cdp.send("Page.setWebLifecycleState", { state: "frozen" });
  await page.waitForTimeout(3000);
  await cdp.send("Page.setWebLifecycleState", { state: "active" });
  await vis(false);
  await agree("別のアプリから戻ったとき");
  // 画面を消して点ける（ページが止まり、また動く）
  await cdp.send("Page.setWebLifecycleState", { state: "frozen" });
  await page.waitForTimeout(3000);
  await cdp.send("Page.setWebLifecycleState", { state: "active" });
  await agree("画面を点けたとき");
  // 曲を止めてから移って戻っても、「続ける」のまま（勝手に鳴り出さない）
  await page.locator("#rp-dock .rp-toggle").tap();
  await expect.poll(() => playing(page)).toBe(0);
  await cdp.send("Page.setWebLifecycleState", { state: "frozen" });
  await page.waitForTimeout(1500);
  await cdp.send("Page.setWebLifecycleState", { state: "active" });
  await page.waitForTimeout(800);
  expect(await playing(page), "止めた曲は止まったまま").toBe(0);
  await expect(page.locator("#rp-dock .rp-toggle")).toHaveText("続ける");
});
