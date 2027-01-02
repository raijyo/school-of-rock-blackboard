// 指示書 122 の確認: 曲をかけたまま学校を歩く。教室でかけた曲は、黒板・解説・廊下・別の教室・図書室の本と移っても、
// 同じプレーヤーで途切れずに続く（動画の枠を作り直さない・位置が戻らない）。かけた画面を離れたらプレーヤーは小さくなり、
// どの画面でも、閉じる「×」・戻る・持ち物・地図のボタンと重ならない（スマホ 360×740・360×640・横向き、PC 1280×800）。
// 別の曲を始めたとき・校長室に入ったときは止まる。偽物の YouTube のプレーヤー（tests/fake-yt.js）を使う
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");
const { mockDB } = require("./mock-db");

const DATA = path.join(__dirname, "..", "docs", "data");
const M1 = JSON.parse(fs.readFileSync(path.join(DATA, "mystery.json"), "utf8"));
const solvedM1 = { started: true, have: [], used: [], docs: [], solved: Object.fromEntries(Object.keys(M1.puzzles).map((k) => [k, true])), placed: [], frames: null, hints: {}, doneAt: "2026-12-30", lastSay: "", notes: [], noteSeen: 0 };
const QUEEN = "0383dadf-2a4e-4d10-a46a-e9e041da8eb3"; // 深い解説のある人
const BEATLES = "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d";
const SONGS = JSON.parse(fs.readFileSync(path.join(DATA, "story_songs.json"), "utf8")).songs;

test.use({ trace: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e.stack || e).slice(0, 600)));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (r) => r.abort());
  await page.addInitScript((m1) => {
    try {
      if (sessionStorage.getItem("kp122")) return;
      sessionStorage.setItem("kp122", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music", "tour"]) localStorage.setItem(`touch.tour.${k}`, "1");
      localStorage.setItem("mystery.v1", JSON.stringify(m1)); // 校長室の扉は開いている（答えは使わない）
    } catch (_) { /* よい */ }
  }, solvedM1);
  // 見えているプレーヤーの下に隠れた物。スクロールする箱で切れた所は除き、その点でいちばん上に出ているのがプレーヤーのときだけ数える
  await page.addInitScript(() => {
    window.__under = (only) => {
      const d = [...document.querySelectorAll(".dk")].find((x) => x.getClientRects().length);
      if (!d) return ["プレーヤーがない"];
      const R = d.getBoundingClientRect(), out = [];
      const sel = only || "button, a[href], input, select, textarea, [role=button], p, li, h1, h2, h3, h4";
      for (const e of document.querySelectorAll(sel)) {
        if (d.contains(e) || e.closest("svg")) continue;
        const s = getComputedStyle(e);
        if (s.visibility === "hidden" || s.display === "none" || !e.getClientRects().length) continue;
        if (e.checkVisibility && !e.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true })) continue;
        const b = e.getBoundingClientRect();
        const r = { l: b.left, r: b.right, t: b.top, b: b.bottom };
        for (let a = e.parentElement; a; a = a.parentElement) {
          const cs = getComputedStyle(a);
          if (cs.overflowX !== "visible" || cs.overflowY !== "visible") { const q = a.getBoundingClientRect(); r.l = Math.max(r.l, q.left); r.r = Math.min(r.r, q.right); r.t = Math.max(r.t, q.top); r.b = Math.min(r.b, q.bottom); }
        }
        const l = Math.max(r.l, R.left), t = Math.max(r.t, R.top), rr = Math.min(r.r, R.right), bb = Math.min(r.b, R.bottom);
        if (rr - l < 2 || bb - t < 2) continue;
        const top = document.elementFromPoint((l + rr) / 2, (t + bb) / 2);
        if (top && d.contains(top)) out.push(`${e.tagName.toLowerCase()}.${String(e.className || "").split(/\s+/)[0]}「${(e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 16)}」`);
      }
      return out;
    };
  });
});
test.afterEach(async ({ page }, testInfo) => {
  await page.close().catch(() => {});
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const useFakeYT = (page, cfg) => page.addInitScript((c) => { window.__fakeYT = c; }, cfg);
const playing = (page) => page.evaluate(() => (window.__fakeYTAll || []).filter((p) => p.state() === "playing").length);
const tap = (page, testInfo, loc) => (testInfo.project.name === "スマホ" ? loc.tap() : loc.click());
const scene = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene);
const rp = (page) => page.evaluate(() => window.RoomPlayer && window.RoomPlayer._state());
const mini = (page) => page.evaluate(() => { const d = document.getElementById("rp-dock"); return d ? d.classList.contains("mini") : null; });
// 同じプレーヤーか（動画の枠を作り直していない）と、今の曲の位置
const same = (page) => page.evaluate(() => { const d = document.getElementById("rp-dock"), f = d && d.querySelector(".fake-yt"); return !!(d && d.__kp === 1 && f && f.__kp === 1); });
const pos = (page) => page.evaluate(() => { const p = (window.__fakeYTAll || []).find((q) => q.state() === "playing"); return p ? p.time() : -1; });
// 閉じる「×」・戻る・持ち物・地図のボタン（どの画面にもあるもの）
const KEY = ".pop-x, .deep-close, .lib-x, .items-close, .mys-close, .school-back, #to-hallway, #path-return, .path-back, #about-back, #news-back, #lesson-back, .music-back, .career-back, .lib-back, .hall-search-close, .sheet-close, .items-open, .mys-note-open, .mini-map, .school-skip";

async function startInRoom(page, testInfo, again) {
  if (again) { await page.evaluate(() => { location.hash = "#/"; }); } else await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(600);
  if (again) await page.evaluate(() => window.School._fire("door-rock")); // 廊下のほかの所にいるとき
  else await tap(page, testInfo, page.locator(".plate-label").first());
  await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("classroom");
  await expect(page.locator(".playlist-open")).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(400);
  await tap(page, testInfo, page.locator(".playlist-open"));
  await tap(page, testInfo, page.locator(".playlist-listen").first());
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  await tap(page, testInfo, page.locator(".playlist-close"));
  await page.evaluate(() => { const d = document.getElementById("rp-dock"); d.__kp = 1; d.querySelector(".fake-yt").__kp = 1; });
  return (await rp(page)).room;
}
async function go(page, hash) {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await page.waitForTimeout(1500);
}

test("歩いても続く（122）: 教室 → 黒板 → 解説 → 廊下 → 別の教室 → 図書室の本と移っても、同じプレーヤーで同じ曲が途切れずに続く", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await useFakeYT(page, { dur: 900 });
  await mockDB(page);
  const room = await startInRoom(page, testInfo);
  const loads0 = await page.evaluate(() => window.__fakeYTLoads.length);
  let last = await pos(page);
  const step = async (name, wantMini) => {
    await expect.poll(() => mini(page), { message: `${name}: プレーヤーの大きさ`, timeout: 5000 }).toBe(wantMini);
    expect(await playing(page), `${name}: 鳴っている`).toBe(1);
    expect(await same(page), `${name}: 同じプレーヤー（枠を作り直さない）`).toBe(true);
    expect(await page.evaluate(() => window.__fakeYTLoads.length), `${name}: 曲を読み直していない`).toBe(loads0);
    const p = await pos(page);
    expect(p, `${name}: 位置が戻らない`).toBeGreaterThanOrEqual(last);
    last = p;
  };
  await go(page, `#/room/${room}/`);
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await step("その教室の黒板", false);
  await go(page, `#/room/${room}/${QUEEN}`);
  await page.evaluate((k) => { location.hash = `#/deep/${k}`; }, QUEEN);
  await expect(page.locator("#deep")).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(800);
  await step("黒板から開いた解説", false);
  await page.locator("#deep .deep-close").click();
  await go(page, "#/");
  await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("corridor");
  await step("廊下", true);
  // 別の教室（教室の扉を押す）
  const other = await page.evaluate((r) => window.School._touchables().find((t) => /^door-/.test(t.id) && t.id !== `door-${r}` && t.mark !== false && !/office|library|staff|career|music|news/.test(t.id)), room);
  await page.evaluate((id) => window.School._fire(id), other.id);
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("classroom");
  await page.waitForTimeout(1200);
  await step("別の教室", true);
  await go(page, "#/library/");
  await expect(page.locator("#library .lib-book").first()).toBeVisible({ timeout: 30_000 });
  await step("図書室", true);
  await page.locator("#library .lib-book[data-k]").first().click();
  await page.locator("#library .lib-read").click();
  await expect(page.locator("#deep")).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(800);
  await step("図書室の本", true);
  // 小さいプレーヤーにも「☆」「止める」「次へ」。一覧は、移ったあとも次の曲へ進む
  for (const k of ["fav", "toggle", "next", "x"]) await expect(page.locator(`#rp-dock .rp-${k}`), k).toBeVisible();
  await page.evaluate(() => { window.__officeSpeed = 900; });
  await expect.poll(() => page.evaluate(() => window.__fakeYTLoads.length), { timeout: 15_000, message: "次の曲へ進む" }).toBeGreaterThan(loads0);
  await page.evaluate(() => { window.__officeSpeed = 1; });
  expect(await same(page), "次の曲も同じプレーヤー").toBe(true);
  // 「止める」は止めるだけ。「×」で閉じる
  await tap(page, testInfo, page.locator("#rp-dock .rp-toggle"));
  await expect.poll(() => playing(page), { timeout: 5000 }).toBe(0);
  await expect(page.locator("#rp-dock")).toBeVisible();
  await tap(page, testInfo, page.locator("#rp-dock .rp-x"));
  await expect(page.locator("#rp-dock")).toHaveCount(0);
  expect(await page.evaluate(() => [...document.body.classList].filter((c) => /^(rp-|dk-)/.test(c))), "空けた所も元に戻る").toEqual([]);
});

// 画面ごとに、プレーヤーの下に隠れた物を調べる。ページごとスクロールする画面は、いちばん下まで送ってから
const SCREENS = [
  { n: "廊下", h: "#/", ready: async (page) => expect.poll(() => scene(page), { timeout: 20_000 }).toBe("corridor") },
  { n: "黒板（別の教室）", h: "#/room/jazz/", ready: (page) => expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 }) },
  { n: "解説（別の画面から）", h: `#/deep/${QUEEN}`, ready: (page) => expect(page.locator("#deep")).toBeVisible({ timeout: 20_000 }), end: "deep" },
  { n: "図書室", h: "#/library/", ready: (page) => expect(page.locator("#library .lib-book").first()).toBeVisible({ timeout: 30_000 }), end: "page" },
  { n: "このサイトについて", h: "#/about", ready: (page) => expect(page.locator("#about")).toBeVisible({ timeout: 20_000 }), end: "page" },
  { n: "校内News", h: "#/news", ready: (page) => expect(page.locator("#news")).toBeVisible({ timeout: 20_000 }), end: "page" },
  { n: "職員室", h: "#/staff/", ready: async (page) => expect.poll(() => scene(page), { timeout: 20_000 }).toBe("staff") },
  { n: "特別授業", h: `#/lesson/${BEATLES}`, ready: (page) => expect(page.locator("#lesson")).toBeVisible({ timeout: 20_000 }), end: "page" },
  { n: "進路相談室", h: "#/career/", ready: (page) => expect(page.locator("#career")).toBeVisible({ timeout: 20_000 }), end: "page" },
  { n: "音楽室", h: "#/music/", ready: (page) => expect(page.locator("#music")).toBeVisible({ timeout: 20_000 }), end: "page" },
  { n: "2人をつなぐ道", h: `#/path/${BEATLES}/${QUEEN}/`, ready: (page) => expect(page.locator("#path .path-step").first()).toBeVisible({ timeout: 20_000 }), end: "path" },
  { n: "その年の音楽", h: "#/year/1971", ready: (page) => expect(page.locator("#year .yr-title")).toHaveText("1971年", { timeout: 30_000 }), end: "year" },
  { n: "今日の時間割", h: "#/today/", ready: (page) => expect(page.locator("#today .tt-row")).toHaveCount(4, { timeout: 30_000 }), end: "today" },
  { n: "ロックの街めぐり", h: "#/rock/", ready: (page) => expect(page.locator("#rock .rk-svg")).toBeVisible({ timeout: 30_000 }), end: "page" },
  { n: "持ち物", h: "#/", ready: async (page) => { await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("corridor"); await page.locator("#items-open").click(); await expect(page.locator(".items-panel")).toBeVisible(); } },
  { n: "校内マップ", h: "#/", ready: async (page) => { await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("corridor"); await page.locator("#mini-map").click(); await expect(page.locator(".bigmap")).toBeVisible(); } },
  { n: "生徒手帳", h: "#/", ready: async (page) => { await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("corridor"); await page.evaluate(() => window.__handbook.open()); await expect(page.locator("#handbook")).toBeVisible(); } },
];
async function toEnd(page, how) {
  await page.evaluate((k) => {
    const sc = k === "deep" ? document.querySelector("#deep .deep-scroll") : k === "path" || k === "year" || k === "today" ? document.getElementById(k) : null;
    if (sc) { sc.scrollTop = sc.scrollHeight; sc.dispatchEvent(new Event("scroll")); } else window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
  }, how);
  await page.waitForTimeout(500);
  // 送ったあとに中身が増えることがあるので、止まるまで送り直す
  for (let i = 0; i < 6; i++) {
    const more = await page.evaluate((k) => {
      const sc = k === "deep" ? document.querySelector("#deep .deep-scroll") : k === "path" || k === "year" || k === "today" ? document.getElementById(k) : document.scrollingElement;
      const gap = sc.scrollHeight - sc.clientHeight - sc.scrollTop;
      if (gap > 2) { if (sc === document.scrollingElement) window.scrollTo({ top: sc.scrollHeight, behavior: "instant" }); else sc.scrollTop = sc.scrollHeight; }
      return gap > 2;
    }, how);
    if (!more) break;
    await page.waitForTimeout(400);
  }
}
const SIZES = [
  { n: "スマホ 360×740", p: "スマホ", w: 360, h: 740 },
  { n: "スマホ 360×640", p: "スマホ", w: 360, h: 640 },
  { n: "スマホの横向き 740×360", p: "スマホ", w: 740, h: 360 },
  { n: "PC 1280×800", p: "PC", w: 1280, h: 800 },
];
for (const sz of SIZES) {
  test(`重ならない（122）: ${sz.n}。小さくしたプレーヤーが、どの画面でも「×」・戻る・持ち物・地図と重ならない。ページの終わりと解説の最後の行も隠れない`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== sz.p);
    test.setTimeout(240_000);
    await useFakeYT(page, { dur: 3000 });
    await mockDB(page);
    await page.setViewportSize({ width: sz.w, height: sz.h });
    await startInRoom(page, testInfo);
    await page.waitForTimeout(1200); // 持ち物とノートのボタンは 0.4 秒ごとに置き直す
    // 曲をかけた教室でも（小さくする前の大きさで）重ならない
    expect(await page.evaluate((k) => window.__under(k), KEY), "曲をかけた教室").toEqual([]);
    const bad = {};
    for (const s of SCREENS) {
      await page.evaluate((h) => { if (location.hash === h) location.hash = "#/about"; }, s.h);
      await go(page, s.h);
      await s.ready(page);
      await page.waitForTimeout(700);
      expect(await mini(page), `${s.n}: 小さくなる`).toBe(true);
      expect(await playing(page), `${s.n}: 鳴っている`).toBe(1);
      // ページごとスクロールする画面（スマホの縦）は、中の物がプレーヤーの下を通る。いちばん下まで送ったときに隠れないことを見る
      const flow = s.end === "page" && sz.w < sz.h;
      const k = flow ? [] : await page.evaluate((q) => window.__under(q), KEY);
      if (s.end) await toEnd(page, s.end);
      const all = s.end === "page" || s.end === "deep" || s.end === "path" || s.end === "year" || !s.end ? await page.evaluate(() => window.__under()) : [];
      const hit = [...new Set([...k, ...all])];
      if (hit.length) bad[s.n] = hit;
      // 開いた窓（持ち物・地図・手帳）を閉じる
      await page.evaluate(() => { for (const q of [".items-panel .pop-x", ".items-panel .items-close", "#school-bigmap .pop-x", ".bigmap .pop-x"]) { const x = document.querySelector(q); if (x && x.getClientRects().length) { x.click(); break; } } const hb = document.getElementById("handbook"); if (hb && !hb.hidden) hb.hidden = true; });
      await page.keyboard.press("Escape").catch(() => {});
    }
    expect(bad, "プレーヤーの下に隠れた物").toEqual({});
  });
}

test("鳴るのは1つ（122）: 小さくしたプレーヤーで鳴っている間に、探す窓の曲・図書室の本の曲を始めると前の曲は止まる。校長室に入ると止まる", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await useFakeYT(page, { dur: 900 });
  await mockDB(page);
  await startInRoom(page, testInfo);
  // 探す窓の曲（別の曲）を始める → 教室の曲は止まって片付き、鳴るのは1つ
  await go(page, "#/room/jazz/");
  await expect(page.locator("#search-input")).toBeVisible({ timeout: 30_000 });
  expect(await mini(page)).toBe(true);
  await page.locator("#search-input").click();
  await page.locator("#search-input").fill("purple haze");
  await tap(page, testInfo, page.locator("#search-sheet .sheet-songs li", { hasText: "Purple Haze" }).locator(".ss-play"));
  await expect(page.locator("#rp-dock")).toHaveCount(0, { timeout: 10_000 });
  await expect.poll(() => playing(page), { timeout: 10_000 }).toBe(1);
  await page.locator("#search-sheet .sheet-close").click();
  await expect(page.locator("#ss-dock.mini")).toBeVisible({ timeout: 5000 });
  // 図書室の本の曲（解説の中のプレーヤー）を始める → 探す窓の曲は止まる
  await go(page, "#/library/");
  await expect(page.locator("#library .lib-book").first()).toBeVisible({ timeout: 30_000 });
  expect(await playing(page), "図書室でも").toBe(1);
  // 図書室の曲のある本を開いて、その曲をかける
  const k = await page.evaluate((ids) => { const b = [...document.querySelectorAll("#library .lib-book[data-k]")].find((e) => ids.includes(e.dataset.k)); return b ? b.dataset.k : null; }, Object.keys(SONGS));
  expect(k, "曲のある本").toBeTruthy();
  await page.locator(`#library .lib-book[data-k="${k}"]`).first().click();
  await page.locator("#library .lib-read").click();
  await expect(page.locator("#deep .deep-listen-go")).toBeVisible({ timeout: 30_000 });
  expect(await playing(page), "本を開いただけでは、探した曲はそのまま").toBe(1);
  await tap(page, testInfo, page.locator("#deep .deep-listen-go"));
  await expect.poll(() => page.evaluate(() => window.__fakeYTLoads.slice(-1)[0]), { timeout: 10_000 }).toBe(SONGS[k].video_id);
  await expect(page.locator("#ss-dock")).toHaveCount(0, { timeout: 10_000 });
  await expect.poll(() => playing(page), { timeout: 10_000 }).toBe(1);
  await page.locator("#deep .deep-close").click();
  // もう一度教室の曲をかけて、校長室に入る → 止まる
  await startInRoom(page, testInfo, true);
  await tap(page, testInfo, page.locator(".school-back")); // 教室から廊下へ
  await expect(page.locator("#rp-dock.mini")).toBeVisible({ timeout: 10_000 });
  await go(page, "#/office/");
  await expect(page.locator("#office")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#rp-dock")).toHaveCount(0, { timeout: 5000 });
  expect((await rp(page)).state, "教室の曲は止まる").toBe("idle");
  expect(await page.evaluate(() => document.querySelectorAll(".dk").length), "小さいプレーヤーも残らない").toBe(0);
});
