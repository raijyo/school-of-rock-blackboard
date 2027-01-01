// 指示書 119 の確認: 好きな曲に印（☆ → ★）をつけて、生徒手帳の「好きな曲」から続けて聴く。偽物の YouTube のプレーヤー（tests/fake-yt.js）で確かめる
const fs = require("fs");
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const { mockDB } = require("./mock-db");

test.use({ trace: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (sessionStorage.getItem("fv119")) return;
      sessionStorage.setItem("fv119", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({ page }, testInfo) => {
  await page.close().catch(() => {});
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const BEATLES = "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d";
const LONG = "Everybody's Got Something to Hide Except Me and My Monkey";
const useFakeYT = (page, cfg) => page.addInitScript((c) => { window.__fakeYT = c; }, cfg);
const playing = (page) => page.evaluate(() => (window.__fakeYTAll || []).filter((p) => p.state() === "playing").length);
const favs = (page) => page.evaluate(() => { try { return (JSON.parse(localStorage.getItem("fav.v1") || "null") || { songs: [] }).songs; } catch (_) { return []; } });
const tap = (page, testInfo, loc) => (testInfo.project.name === "スマホ" ? loc.tap() : loc.click());
const scene = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene);
const rp = (page) => page.evaluate(() => (window.RoomPlayer ? window.RoomPlayer._state() : null));
async function toRock(page, testInfo) {
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(600);
  await tap(page, testInfo, page.locator(".plate-label").first());
  await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("classroom");
  await expect(page.locator(".playlist-open")).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(400);
}
async function openHB(page) {
  await page.evaluate(() => window.__handbook.open());
  await expect(page.locator("#handbook .hb-fav li").first()).toBeVisible({ timeout: 15_000 });
}
// 好きな曲を入れておく（新しい順）
const seedFav = (page, songs) => page.addInitScript((s) => {
  if (sessionStorage.getItem("fv119seed")) return;
  sessionStorage.setItem("fv119seed", "1");
  const now = Date.now();
  localStorage.setItem("fav.v1", JSON.stringify({ v: 1, songs: s.map((x, i) => ({ i: "", ...x, at: now - i * 60000 })) }));
}, songs);

test("好きな曲（119）: 教室・名札・探す窓・特別授業・手帳のどのプレーヤーでも「☆」で印がつき、手帳の「好きな曲」に新しい順に出る。もう一度で外れ、読み直しても残る", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await useFakeYT(page, { dur: 600 });
  await mockDB(page);
  await toRock(page, testInfo);
  // 教室のプレイリスト
  await tap(page, testInfo, page.locator(".playlist-open"));
  await tap(page, testInfo, page.locator(".playlist-listen").first());
  const star = page.locator("#rp-dock .dk-fav");
  await expect(star).toHaveText("☆");
  await expect(star).toHaveAttribute("aria-pressed", "false");
  const bb = await star.boundingBox();
  expect(Math.min(bb.width, bb.height), "☆ の押せる大きさ").toBeGreaterThanOrEqual(44);
  await tap(page, testInfo, star);
  await expect(star).toHaveText("★");
  await expect(star).toHaveAttribute("aria-pressed", "true");
  const first = (await rp(page)).song;
  expect((await favs(page)).map((x) => x.v)).toEqual([first.video_id]);
  // 同じ曲をもう一度押すと外れ、また押すと戻る
  await tap(page, testInfo, star);
  await expect(star).toHaveText("☆");
  expect(await favs(page)).toEqual([]);
  await tap(page, testInfo, star);
  // 名札の「▶ 1曲聴く」（114）は教室のプレーヤーと同じ部品。ここでは黒板の人の欄（115）と探す窓で確かめる
  await page.evaluate(() => { location.hash = "#/room/rock/"; });
  await expect(page.locator("#search-input")).toBeVisible({ timeout: 30_000 });
  await page.evaluate((id) => window.__board.select(id), BEATLES);
  await tap(page, testInfo, page.locator("#panel .bd-listen:visible").first());
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  await tap(page, testInfo, page.locator("#rp-dock .dk-fav"));
  const board = (await rp(page)).song;
  await page.locator("#panel-close").click();
  await page.locator("#search-input").click();
  await page.locator("#search-input").fill("purple haze");
  await tap(page, testInfo, page.locator("#search-sheet .sheet-songs li", { hasText: "Purple Haze" }).locator(".ss-play"));
  await expect(page.locator("#ss-dock .dk-fav")).toHaveText("☆", { timeout: 10_000 });
  await tap(page, testInfo, page.locator("#ss-dock .dk-fav"));
  await expect(page.locator("#ss-dock .dk-fav")).toHaveText("★");
  await page.locator("#search-sheet .sheet-close").click();
  // 特別授業
  await page.goto(`index.html#/lesson/${BEATLES}/7`);
  await expect(page.locator(".lesson-album")).toBeVisible({ timeout: 30_000 });
  const tr = page.locator(".lesson-track", { hasText: "A Day in the Life" });
  await tr.locator("summary").click();
  await tap(page, testInfo, tr.locator(".lesson-play"));
  await expect(page.locator("#ss-dock .ss-song")).toContainText("A Day in the Life", { timeout: 10_000 });
  // 黒板の人の欄と同じ曲なら、もう ★ が出ている（どこでも同じ印）
  const lessonV = await page.evaluate(() => window.SongSearch._state().v);
  const had = (await favs(page)).some((x) => x.v === lessonV);
  await expect(page.locator("#ss-dock .dk-fav")).toHaveText(had ? "★" : "☆");
  if (!had) await tap(page, testInfo, page.locator("#ss-dock .dk-fav"));
  await expect(page.locator("#ss-dock .dk-fav")).toHaveText("★");
  const got = await favs(page);
  const n = new Set([first.video_id, board.video_id, lessonV]).size + 1;
  expect(got.length, "印をつけた曲").toBe(n);
  if (!had) expect(got[0].t, "新しい順").toBe("A Day in the Life");
  expect(got.map((x) => x.v)).toContain(first.video_id);
  expect(got.map((x) => x.v)).toContain(board.video_id);
  // 読み直しても残り、手帳の「好きな曲」に出る。手帳のプレーヤーでも ★ が出て、外せる
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await openHB(page);
  await expect(page.locator("#handbook .hb-fav li")).toHaveCount(n);
  await expect(page.locator("#handbook .hb-fav li").first()).toContainText(got[0].t);
  await expect(page.locator("#handbook .hb-heard h3").first()).toContainText("好きな曲");
  // 手帳の「聴いた曲」の行にも「☆」。押すと好きな曲のいちばん上に入り、★ になる
  await page.evaluate(() => { localStorage.setItem("heard.v1", JSON.stringify({ v: 1, songs: [{ v: "heard00001", t: "聴いた曲のためし", a: "人", i: "", p: "教室", at: Date.now() }] })); document.dispatchEvent(new CustomEvent("heard:changed")); });
  const hrow = page.locator("#handbook .hb-heard li.hd-4").first();
  await expect(hrow.locator(".fv-mark")).toHaveText("☆");
  await tap(page, testInfo, hrow.locator(".fv-mark"));
  await expect(page.locator("#handbook .hb-fav li")).toHaveCount(n + 1);
  await expect(page.locator("#handbook .hb-fav li").first()).toContainText("聴いた曲のためし");
  await expect(page.locator("#handbook .hb-heard li.hd-4").first().locator(".fv-mark")).toHaveText("★");
  await tap(page, testInfo, page.locator("#handbook .hb-heard li.hd-4").first().locator(".fv-mark"));
  await expect(page.locator("#handbook .hb-fav li")).toHaveCount(n);
  // 好きな曲の「▶」は手帳の中でかかる
  await tap(page, testInfo, page.locator("#handbook .hb-fav li").nth(1).locator(".hd-play"));
  await expect.poll(() => playing(page), { timeout: 10_000 }).toBe(1);
  await expect(page.locator("#hd-dock")).toBeVisible();
  await tap(page, testInfo, page.locator("#handbook .hb-fav li").nth(1).locator(".fv-star"));
  await expect(page.locator("#handbook .hb-fav li")).toHaveCount(n - 1);
  await tap(page, testInfo, page.locator("#handbook .hb-fav li").first().locator(".fv-star"));
  await expect(page.locator("#handbook .hb-fav li")).toHaveCount(n - 2);
  expect((await favs(page)).length).toBe(n - 2);
});

test("好きな曲（119）: 「全部聴く」で新しい順に続けてかかり、かけられない曲は飛ぶ。最後まで行ったら止まる。手帳を閉じて廊下を歩いても鳴り続け、教室の曲を始めると止まる", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  // 4曲: 2曲目は動画の側の理由でかからない（112: 飛ばして3日覚える）、3曲目はもう覚えている
  await useFakeYT(page, { dur: 600, bad: ["fav0000002"], codes: { fav0000002: 150 } });
  await seedFav(page, [{ v: "fav0000001", t: "一曲目", a: "人 1" }, { v: "fav0000002", t: "二曲目", a: "人 2" }, { v: "fav0000003", t: "三曲目", a: "人 3" }, { v: "fav0000004", t: "四曲目", a: "人 4" }]);
  await page.addInitScript(() => { if (!localStorage.getItem("yt.blocked.v1")) localStorage.setItem("yt.blocked.v1", JSON.stringify({ fav0000003: Date.now() })); });
  await mockDB(page);
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await openHB(page);
  await expect(page.locator("#handbook .hb-fav li").nth(2)).toContainText("ここではかけられません");
  await tap(page, testInfo, page.locator("#handbook .fv-all"));
  await expect.poll(() => page.evaluate(() => (window.__fakeYTLoads || []).slice()), { timeout: 15_000 }).toEqual(["fav0000001"]);
  await expect.poll(() => playing(page), { timeout: 10_000 }).toBe(1);
  await expect(page.locator("#rp-dock .dk-fav")).toHaveText("★");
  // 手帳を閉じる → 廊下で鳴り続ける。「止める」は見える所にある
  await page.evaluate(() => { const x = document.querySelector("#handbook .close-x, #handbook [aria-label='閉じる']"); if (x) x.click(); else document.getElementById("handbook").hidden = true; });
  await expect(page.locator("#handbook")).toBeHidden();
  await page.waitForTimeout(1200);
  expect(await playing(page), "手帳を閉じても").toBe(1);
  const tg = await page.locator("#rp-dock .rp-toggle").boundingBox();
  const vp = page.viewportSize();
  expect(tg.x >= 0 && tg.y >= 0 && tg.x + tg.width <= vp.width && tg.y + tg.height <= vp.height, "「止める」が画面の中").toBe(true);
  // 廊下を歩く（床を押す）
  const cv = await page.locator("#school canvas").first().boundingBox();
  await page.mouse.click(cv.x + cv.width * 0.7, cv.y + cv.height * 0.85);
  await page.waitForTimeout(1500);
  expect(await scene(page)).toBe("corridor");
  expect(await playing(page), "廊下を歩いても").toBe(1);
  // 曲が終わると次へ。2曲目はかからないので飛び、3曲目は覚えているので読まずに4曲目。最後で止まる
  await page.evaluate(() => { window.__officeSpeed = 600; });
  await expect.poll(() => page.evaluate(() => window.__fakeYTLoads.slice()), { timeout: 15_000 }).toEqual(["fav0000001", "fav0000002", "fav0000004"]);
  await expect.poll(async () => (await rp(page)).state, { timeout: 15_000 }).toBe("done");
  await expect(page.locator("#rp-dock .rp-msg")).toHaveText("好きな曲の最後まで、かけ終わりました");
  expect(await playing(page)).toBe(0);
  expect(await page.evaluate(() => window.ytMemo.blocked("fav0000002")), "かからなかった曲を覚える").toBe(true);
  await page.evaluate(() => { window.__officeSpeed = 1; });
  // もう一度「全部聴く」→ 教室に入っても鳴り続ける → 教室のプレイリストを始めると、好きな曲は止まって教室の曲に
  await openHB(page);
  await tap(page, testInfo, page.locator("#handbook .fv-all"));
  await expect.poll(async () => { const s = await rp(page); return s && s.fav && s.state; }, { timeout: 10_000 }).toBe("playing");
  await page.evaluate(() => { document.getElementById("handbook").hidden = true; });
  await page.waitForTimeout(400);
  await tap(page, testInfo, page.locator(".plate-label").first());
  await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("classroom");
  await page.waitForTimeout(800);
  expect((await rp(page)).fav, "教室に入っても").toBe(true);
  expect(await playing(page)).toBe(1);
  // 部屋の側の曲: 名札の「▶ 1曲聴く」（114。スマホでは好きな曲をかけている間、プレイリストのボタンは詰めて隠す）
  await page.evaluate(() => window.School._speed(4));
  await expect.poll(async () => (await page.evaluate(() => window.School._room())).phase, { timeout: 20_000 }).toBe("seated");
  await page.evaluate(() => window.School._holdTeacher && window.School._holdTeacher(true));
  const ppl = (await page.evaluate(() => window.School._touchables())).filter((t) => t.person && t.id !== "teacher");
  let started = false;
  for (const t of ppl) {
    await page.evaluate(() => { const g = document.querySelector("#school-overlay .name-tag"); if (g) g.hidden = true; });
    if (testInfo.project.name === "スマホ") await page.touchscreen.tap(t.x, t.y); else await page.mouse.click(t.x, t.y);
    await page.waitForTimeout(900);
    const b = page.locator("#school-overlay .name-tag:not([hidden]) .tag-listen");
    if (await b.count()) { await tap(page, testInfo, b); started = true; break; }
  }
  expect(started, "名札から1曲").toBe(true);
  await expect.poll(async () => (await rp(page)).fav, { timeout: 10_000 }).toBe(false);
  await expect.poll(() => playing(page), { timeout: 10_000 }).toBe(1);
  await expect.poll(() => page.evaluate(() => document.querySelectorAll(".dk").length)).toBe(1);
});

test("好きな曲（119）: 100曲に印をつけても、スマホ（360×740）で手帳がすぐ開き、並ぶのは10曲ずつ。長い曲名でも重ならず、横にはみ出さない", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "スマホの大きさで見る");
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 360, height: 740 });
  await useFakeYT(page, { dur: 600 });
  await seedFav(page, Array.from({ length: 100 }, (_, i) => ({ v: `fav${String(i).padStart(7, "0")}`, t: i % 3 === 0 ? LONG : `曲 ${i + 1}`, a: i % 2 ? "Grandmaster Flash and the Furious Five" : `人 ${i + 1}` })));
  await mockDB(page);
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  const t0 = Date.now();
  await openHB(page);
  const ms = Date.now() - t0;
  console.log(`FAV119 100曲の手帳が開くまで ${ms}ms`);
  expect(ms, "手帳が開くまで").toBeLessThan(3000);
  await expect(page.locator("#handbook .hb-fav li")).toHaveCount(10);
  await expect(page.locator("#handbook .hb-heard h3").first()).toContainText("100曲");
  await page.locator("#handbook .hb-heard .hd-more").first().click();
  await expect(page.locator("#handbook .hb-fav li")).toHaveCount(20);
  const bad = await page.evaluate(() => {
    const out = [], hb = document.querySelector("#handbook .handbook") || document.getElementById("handbook"), hr = hb.getBoundingClientRect();
    if (hb.scrollWidth > hb.clientWidth + 1) out.push("手帳が横にはみ出す");
    const all = document.querySelectorAll("#handbook .fv-head h3, #handbook .fv-all");
    const rs = [...all].map((e) => e.getBoundingClientRect());
    if (rs.length === 2 && rs[0].right > rs[1].left && rs[0].bottom > rs[1].top && rs[1].bottom > rs[0].top) out.push("見出しと「全部聴く」");
    for (const li of document.querySelectorAll("#handbook .hb-fav li")) {
      const p = li.querySelector(".hd-play").getBoundingClientRect(), m = li.querySelector(".hd-main").getBoundingClientRect(), s = li.querySelector(".fv-star").getBoundingClientRect();
      if (p.right > m.left || m.right > s.left) out.push(`重なる: ${li.dataset.v}`);
      if (s.right > hr.right + 1 || p.left < hr.left - 1) out.push(`はみ出す: ${li.dataset.v}`);
      if (Math.min(p.width, p.height, s.width, s.height) < 44) out.push(`小さい: ${li.dataset.v}`);
    }
    return out;
  });
  expect(bad).toEqual([]);
});

test("好きな曲（119）: 記録を移す（101）の書き出しと読み込みで印が移り、両方の印が合わさる。好きな曲の入っていない前の形の記録も読める", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "2つの端末を1つの確認で使う");
  test.setTimeout(120_000);
  const base = testInfo.project.use.baseURL;
  const dev = async (init) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, baseURL: base, acceptDownloads: true });
    const page = await ctx.newPage();
    const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
    await page.addInitScript((data) => { if (sessionStorage.getItem("rec.init")) return; sessionStorage.setItem("rec.init", "1"); localStorage.clear(); for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1"); for (const [k, v] of Object.entries(data)) localStorage.setItem(k, v); }, init);
    await page.goto("index.html#/about/");
    await expect(page.locator("#about .rec-export")).toBeVisible({ timeout: 30_000 });
    return { ctx, page, errs };
  };
  const exportFile = async (page) => { const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("#about .rec-export").click()]); return fs.readFileSync(await dl.path(), "utf8"); };
  const load = async (page, text) => {
    await page.locator("#about .rec-box input[type=file]").setInputFiles({ name: "rec.json", mimeType: "application/json", buffer: Buffer.from(text) });
    await Promise.all([page.waitForEvent("load"), page.locator("#about .rec-go").click()]);
    await expect(page.locator("#about .rec-undo")).toBeVisible({ timeout: 30_000 });
  };
  const fv = (list) => JSON.stringify({ v: 1, songs: list.map(([v, t, at]) => ({ v, t, a: "人", i: "", at })) });
  const favOf = (page) => page.evaluate(() => (JSON.parse(localStorage.getItem("fav.v1") || "null") || { songs: [] }).songs.map((x) => x.v));
  const a = await dev({ "fav.v1": fv([["favA000002", "A2", 1767000200000], ["favA000001", "A1", 1767000100000]]), "hearts": JSON.stringify({ v: 1, hearts: [{ id: BEATLES, name: "The Beatles", ja: "" }] }) });
  const text = await exportFile(a.page);
  expect(Object.keys(JSON.parse(text).keys), "書き出しに入る").toContain("fav.v1");
  expect(a.errs).toEqual([]);
  await a.ctx.close();
  // 別の印がある端末で「合わせる」: 両方が新しい順に
  const b = await dev({ "fav.v1": fv([["favB000001", "B1", 1767000150000]]) });
  await load(b.page, text);
  expect(await favOf(b.page)).toEqual(["favA000002", "favB000001", "favA000001"]);
  // 好きな曲の入っていない前の形の記録（119 より前に書き出したもの）を読んでも、印は減らない
  const old = JSON.parse(text);
  delete old.keys["fav.v1"];
  await load(b.page, JSON.stringify(old));
  expect(await favOf(b.page)).toEqual(["favA000002", "favB000001", "favA000001"]);
  await expect(b.page.locator("#about .rec-undo")).toBeVisible();
  expect(b.errs).toEqual([]);
  await b.ctx.close();
});

test("生徒手帳: 好きな曲は教室ごとの一覧より上。いちばん下まで送っても「×」が右上に見えて、押すと閉じる", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await page.addInitScript(() => localStorage.setItem("fav.v1", JSON.stringify({ v: 1, songs: [{ v: "fav00000001", t: "ためしの曲", a: "ためしの人", i: "", at: Date.now() }] })));
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  const hb = page.locator("#handbook");
  await openHB(page);
  const y = await page.evaluate(() => [".hb-fav", ".hb-rooms"].map((q) => document.querySelector(`#handbook ${q}`).getBoundingClientRect().top));
  expect(y[0], "好きな曲が上").toBeLessThan(y[1]);
  const at = () => page.evaluate(() => { const h = document.getElementById("handbook"), a = h.getBoundingClientRect(), b = h.querySelector(".pop-x").getBoundingClientRect(); return { r: Math.round(a.right - b.right), t: Math.round(b.top - a.top), side: h.scrollWidth - h.clientWidth }; });
  for (const where of ["上", "下"]) {
    if (where === "下") await page.evaluate(() => { const h = document.getElementById("handbook"); h.scrollTop = h.scrollHeight; });
    const p = await at();
    expect(p.r, `${where}: 右端`).toBeLessThanOrEqual(20); // PC は横にスクロールの棒の幅がある
    expect(p.t, `${where}: 上端`).toBeLessThanOrEqual(6);
    expect(p.side, `${where}: 横にはみ出さない`).toBe(0);
  }
  await tap(page, testInfo, hb.locator(".pop-x"));
  await expect(hb).toBeHidden();
});
