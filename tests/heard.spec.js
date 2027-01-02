// 指示書 113 の確認: 聴いた曲を生徒手帳に残す。偽物の YouTube のプレーヤー（tests/fake-yt.js）で確かめ、時間は window.__officeSpeed で早める
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const PL = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "playlists.json"), "utf8"));
// 一覧は古い順（docs/playlist.js と同じ並べ方）
const rock = (PL.rock || []).slice().sort((a, b) => (Number(a.year) || 9999) - (Number(b.year) || 9999) || String(a.artist || "").localeCompare(String(b.artist || ""), "ja"));
const SONGS = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "story_songs.json"), "utf8")).songs;
const STORIES = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "stories", "index.json"), "utf8")).people;
const DATA = path.join(__dirname, "..", "docs", "data");
const PS = JSON.parse(fs.readFileSync(path.join(DATA, "principal_stories.json"), "utf8"));
const M1 = JSON.parse(fs.readFileSync(path.join(DATA, "mystery.json"), "utf8"));
const { allSongs, routeSongs } = require("./fake-songs");
const solvedM1 = { started: true, have: [], used: [], docs: [], solved: Object.fromEntries(Object.keys(M1.puzzles).map((k) => [k, true])), placed: [], frames: null, hints: {}, doneAt: "2026-12-30", lastSay: "", notes: [], noteSeen: 0 };

test.use({ trace: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (r) => r.abort());
  await page.addInitScript(() => {
    try {
      if (sessionStorage.getItem("rp110")) return;
      sessionStorage.setItem("rp110", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({ page }, testInfo) => {
  await page.close().catch(() => {});
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const useFakeYT = (page, cfg) => page.addInitScript((c) => { window.__fakeYT = c; }, cfg);
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());
const scene = async (page) => ((await dbg(page)) || {}).scene;
const rp = (page) => page.evaluate(() => (window.RoomPlayer ? window.RoomPlayer._state() : null));
// 偽物のプレーヤーのうち、今鳴っているものの数
const playing = (page) => page.evaluate(() => (window.__fakeYTAll || []).filter((p) => p.state() === "playing").length);
const tap = (page, testInfo, loc) => (testInfo.project.name === "スマホ" ? loc.tap() : loc.click());

async function toRock(page, testInfo) {
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(600);
  await tap(page, testInfo, page.locator(".plate-label").first());
  await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("classroom");
  await expect(page.locator(".playlist-open")).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(400);
}
async function openList(page, testInfo) {
  await tap(page, testInfo, page.locator(".playlist-open"));
  await expect(page.locator(".playlist-window")).toBeVisible();
}
const heard = (page) => page.evaluate(() => { try { return (JSON.parse(localStorage.getItem("heard.v1") || "null") || { songs: [] }).songs; } catch (_) { return []; } });
const speed = (page, v) => page.evaluate((x) => { window.__officeSpeed = x; }, v);
// 解説（深い解説）のある人で、曲のある人
const deepKey = Object.keys(STORIES).find((k) => SONGS[k] && /^[A-Za-z0-9_-]{11}$/.test(SONGS[k].video_id || ""));

test("教室: 30秒鳴った曲が残る。30秒より前に止めた曲は残らない。一時停止と早送りは数えない", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "スマホ（速さ）");
  test.setTimeout(90_000);
  await useFakeYT(page, { dur: 600 });
  await toRock(page, testInfo);
  await openList(page, testInfo);
  await tap(page, testInfo, page.locator(".playlist-listen").first());
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  await tap(page, testInfo, page.locator(".playlist-close"));
  await speed(page, 10);
  await page.waitForTimeout(1800); // 約18秒
  await tap(page, testInfo, page.locator("#rp-dock .rp-toggle")); // 止める
  await page.evaluate(() => window.__fakeYTPlayer.seek(500)); // 早送り
  await page.waitForTimeout(3000); // 止めている間（数えない）
  expect(await heard(page), "30秒より前").toEqual([]);
  await tap(page, testInfo, page.locator("#rp-dock .rp-toggle")); // 続ける
  await expect.poll(async () => (await heard(page)).length, { timeout: 10_000 }).toBe(1);
  const h = (await heard(page))[0];
  expect(h.v).toBe(rock[0].video_id);
  expect(h.t).toBe(rock[0].title);
  expect(h.p).toBe("教室");
  // 別の曲へ移り、30秒より前に止めた曲は残らない
  await speed(page, 1);
  await tap(page, testInfo, page.locator("#rp-dock .rp-next"));
  await page.waitForTimeout(1500);
  await tap(page, testInfo, page.locator("#rp-dock .rp-toggle"));
  await page.waitForTimeout(1000);
  expect((await heard(page)).length, "2曲目は残らない").toBe(1);
});

test("解説と図書室: 30秒鳴った曲が、それぞれの場所で残る。同じ曲は1つにまとめる", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC");
  test.setTimeout(90_000);
  expect(deepKey, "曲のある解説").toBeTruthy();
  await useFakeYT(page, { dur: 600 });
  await page.goto(`index.html#/deep/${encodeURIComponent(deepKey)}`);
  await expect(page.locator("#deep .deep-listen-go")).toBeVisible({ timeout: 30_000 });
  await page.locator("#deep .deep-listen-go").click();
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  await speed(page, 30);
  await expect.poll(async () => (await heard(page)).length, { timeout: 10_000 }).toBe(1);
  let h = (await heard(page))[0];
  expect([h.v, h.t, h.p, h.i]).toEqual([SONGS[deepKey].video_id, SONGS[deepKey].song, "解説", deepKey]);
  // 図書室から「聴きながら読む」
  await speed(page, 1);
  await page.goto("index.html#/library/");
  await expect(page.locator("#library .lib-book").first()).toBeAttached({ timeout: 30_000 });
  const book = page.locator(`#library .lib-book[data-k="${deepKey}"]`);
  await book.scrollIntoViewIfNeeded();
  await book.click();
  await page.locator("#library .lib-listen-go").click();
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  await speed(page, 30);
  await expect.poll(async () => (await heard(page))[0].p, { timeout: 10_000 }).toBe("図書室");
  expect((await heard(page)).length, "同じ曲は1つ").toBe(1);
});

test("校長室: 30秒鳴った曲が残る", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC");
  test.setTimeout(90_000);
  await routeSongs(page, allSongs());
  await page.addInitScript(([m1]) => {
    window.__fakeYT = { dur: 120 };
    if (sessionStorage.getItem("o113")) return;
    sessionStorage.setItem("o113", "1");
    localStorage.setItem("mystery.v1", JSON.stringify(m1));
    localStorage.setItem("principal.v1", JSON.stringify({ thanked: true }));
  }, [solvedM1]);
  await page.goto("index.html#/office/");
  await expect(page.locator("#office")).toBeVisible({ timeout: 30_000 });
  await speed(page, 20);
  await expect.poll(async () => (await heard(page)).length, { timeout: 60_000 }).toBeGreaterThanOrEqual(1);
  const h = (await heard(page))[0];
  expect(h.p).toBe("校長室");
  expect(h.t.length, "曲名").toBeGreaterThan(0);
});

// 手帳の確認用に、聴いた曲を入れておく
const LONG = "An Extremely Long Song Title That Keeps Going Without Any Break Whatsoever Because Some Songs Really Are Named Like This";
async function seedHeard(page, n = 12) {
  await page.addInitScript(([n, long, q]) => {
    if (sessionStorage.getItem("h113")) return;
    sessionStorage.setItem("h113", "1");
    const now = Date.now();
    const songs = Array.from({ length: n }, (_, i) => ({ v: `vid${String(i).padStart(8, "0")}`, t: i === 1 ? long : `曲 ${i + 1}`, a: i === 0 ? "Queen" : `人 ${i + 1}`, i: i === 0 ? q : "", p: ["教室", "解説", "図書室", "校長室"][i % 4], at: now - i * 60000 }));
    localStorage.setItem("heard.v1", JSON.stringify({ v: 1, songs }));
  }, [n, LONG, "0383dadf-2a4e-4d10-a46a-e9e041da8eb3"]);
}
async function openHB(page) {
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.evaluate(() => window.__handbook.open());
  await expect(page.locator("#handbook .hb-heard li").first()).toBeVisible({ timeout: 15_000 });
}

test("手帳: 新しい順に10曲、「もっと見る」で続き。押すとページを移らずにかかり、2か所から同時に鳴らない。1曲ずつ消せる。人の名前で解説へ", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "スマホ（速さ）");
  test.setTimeout(90_000);
  await useFakeYT(page, { dur: 600 });
  await seedHeard(page, 12);
  await openHB(page);
  const lis = page.locator("#handbook .hb-heard li");
  await expect(lis).toHaveCount(10);
  await expect(lis.first()).toContainText("曲 1");
  await tap(page, testInfo, page.locator("#handbook .hd-more"));
  await expect(lis).toHaveCount(12);
  const hash = await page.evaluate(() => location.hash);
  await tap(page, testInfo, lis.nth(2).locator(".hd-play"));
  await expect(page.locator("#hd-dock")).toBeVisible();
  await expect.poll(() => playing(page), { timeout: 10_000 }).toBe(1);
  expect(await page.evaluate(() => window.__fakeYTLoads.slice(-1)[0])).toBe("vid00000002");
  expect(await page.evaluate(() => location.hash), "ページを移らない").toBe(hash);
  const yt = await page.locator("#hd-dock .hd-yt").boundingBox();
  expect([Math.round(yt.width), Math.round(yt.height)], "映像の大きさ").toEqual([200, 200]);
  // 別の曲を押しても、鳴るのは1つ
  await tap(page, testInfo, lis.nth(3).locator(".hd-play"));
  await expect.poll(() => playing(page), { timeout: 10_000 }).toBe(1);
  // 1曲消す
  await tap(page, testInfo, lis.nth(5).locator(".hd-del"));
  await expect(lis).toHaveCount(11);
  expect((await heard(page)).some((x) => x.v === "vid00000005"), "消した曲").toBe(false);
  // 手帳を閉じても止まらず、プレーヤーが小さくなる（指示書 122）。「×」で止まる
  await page.evaluate(() => { document.getElementById("handbook").hidden = true; });
  await expect(page.locator("#hd-dock.mini")).toBeVisible({ timeout: 5000 });
  expect(await playing(page), "手帳を閉じても").toBe(1);
  await tap(page, testInfo, page.locator("#hd-dock .hd-x"));
  await expect(page.locator("#hd-dock")).toHaveCount(0, { timeout: 5000 });
  await page.evaluate(() => window.__handbook.open());
  await expect(lis.first()).toBeVisible();
  // 人の名前を押すと、その人の解説へ
  await tap(page, testInfo, lis.first().locator(".hd-who"));
  await expect(page.locator("#handbook")).toBeHidden();
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 10_000 }).toContain("0383dadf-2a4e-4d10-a46a-e9e041da8eb3");
});

test("手帳: 教室で鳴っている曲があっても、手帳で押すと教室の曲は止まる", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC");
  test.setTimeout(90_000);
  await useFakeYT(page, { dur: 600 });
  await seedHeard(page, 3);
  await toRock(page, testInfo);
  await openList(page, testInfo);
  await tap(page, testInfo, page.locator(".playlist-listen").first());
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  await tap(page, testInfo, page.locator(".playlist-close"));
  await page.evaluate(() => window.__handbook.open());
  await expect(page.locator("#handbook .hb-heard li").first()).toBeVisible({ timeout: 15_000 });
  await tap(page, testInfo, page.locator("#handbook .hb-heard li").first().locator(".hd-play"));
  await expect(page.locator("#hd-dock")).toBeVisible();
  await page.waitForTimeout(800);
  expect(await playing(page), "鳴っているのは1つ").toBe(1);
  await expect(page.locator("#rp-dock"), "教室のプレーヤーは片付く").toHaveCount(0);
});

for (const vp of [{ width: 360, height: 740 }, { width: 1280, height: 800 }]) {
  test(`手帳: 長い曲名でも重ならず、横にはみ出さない（${vp.width}×${vp.height}）`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== (vp.width < 500 ? "スマホ" : "PC"));
    test.setTimeout(60_000);
    await useFakeYT(page, { dur: 600, error: true });
    await seedHeard(page, 4);
    await openHB(page);
    await page.locator("#handbook .hb-heard").scrollIntoViewIfNeeded();
    const r = await page.evaluate(() => {
      const hb = document.getElementById("handbook");
      const out = { wide: hb.scrollWidth - hb.clientWidth, hits: [], small: [] };
      for (const li of document.querySelectorAll("#handbook .hb-heard li")) {
        const bs = [...li.querySelectorAll("button, .hd-title, .hd-sub span")].map((e) => ({ e, r: e.getBoundingClientRect() })).filter((x) => x.r.width);
        const lr = li.getBoundingClientRect();
        for (const x of bs) if (x.r.right > lr.right + 1 || x.r.left < lr.left - 1) out.hits.push(`はみ出し ${x.e.className}`);
        for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
          const a = bs[i], b = bs[j];
          if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
          if (Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 1 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 1) out.hits.push(`${a.e.className || a.e.textContent} × ${b.e.className || b.e.textContent}`);
        }
        for (const b of li.querySelectorAll("button")) { const q = b.getBoundingClientRect(); if (q.width < 43.5 || q.height < 43.5) out.small.push(`${b.className} ${Math.round(q.width)}×${Math.round(q.height)}`); }
      }
      return out;
    });
    expect(r.wide, "横にはみ出す").toBeLessThanOrEqual(0);
    expect(r.hits, "重なる物").toEqual([]);
    expect(r.small, "44より小さいボタン").toEqual([]);
    // 長い曲名の曲をかけて、かからなかった知らせも出ているとき、プレーヤーの中身がはみ出さず、重ならない
    await tap(page, testInfo, page.locator("#handbook .hb-heard li").nth(1).locator(".hd-play"));
    await expect(page.locator("#hd-dock")).toBeVisible();
    await expect(page.locator("#hd-dock .hd-msg")).toHaveText("この曲は今かけられません", { timeout: 10_000 });
    const dock = await page.evaluate(() => {
      const d = document.getElementById("hd-dock").getBoundingClientRect(), R = [...document.querySelectorAll("#hd-dock .hd-song, #hd-dock .hd-msg, #hd-dock button")].map((e) => [e.className, e.getBoundingClientRect()]).filter(([, r]) => r.width), out = []; // 出ていない物（小さいときだけの「×」）は見ない
      R.forEach(([n, a], i) => {
        if (a.bottom > Math.min(d.bottom, innerHeight) + 0.5 || a.right > d.right + 0.5) out.push(`${n} がはみ出す`);
        if (i && a.top < R[i - 1][1].bottom - 0.5) out.push(`${R[i - 1][0]} と ${n} が重なる`);
      });
      return out;
    });
    expect(dock, "手帳のプレーヤー").toEqual([]);
  });
}

test("手帳: 1曲もないときは段を出さない。記録を書き出してほかの端末で読みこむと、聴いた曲が移る", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC");
  test.setTimeout(60_000);
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.evaluate(() => window.__handbook.open());
  await expect(page.locator("#handbook")).toBeVisible();
  await page.waitForTimeout(800);
  await expect(page.locator("#handbook .hb-heard")).toHaveCount(0);
  const r = await page.evaluate(async () => {
    if (!window.Record) { const code = await (await fetch("record.js")).text(); (0, eval)(code); }
    const a = { v: 1, songs: [{ v: "aaaaaaaaaaa", t: "A", a: "X", i: "", p: "教室", at: 1000 }, { v: "bbbbbbbbbbb", t: "B", a: "Y", i: "", p: "解説", at: 3000 }] };
    const b = { v: 1, songs: [{ v: "aaaaaaaaaaa", t: "A", a: "X", i: "", p: "図書室", at: 5000 }, { v: "ccccccccccc", t: "C", a: "Z", i: "", p: "校長室", at: 2000 }] };
    localStorage.setItem("heard.v1", JSON.stringify(a));
    const out = window.Record.collect();
    const merged = JSON.parse(window.Record.mergeKey("heard.v1", JSON.stringify(a), JSON.stringify(b)));
    return { has: "heard.v1" in out.keys, kind: window.Record.kindOf("heard.v1"), merged: merged.songs.map((x) => `${x.v.slice(0, 1)}:${x.p}`) };
  });
  expect(r.has, "書き出しに入る").toBe(true);
  expect(r.kind).toBe("obj");
  expect(r.merged, "合わせると、同じ曲は新しいほう、新しい順").toEqual(["a:図書室", "b:解説", "c:校長室"]);
});
