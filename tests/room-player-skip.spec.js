// 指示書 112 の確認: かけられない曲で止まらない。偽物の YouTube のプレーヤー（tests/fake-yt.js）に YouTube のエラーの番号を返させて確かめる
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const PL = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "playlists.json"), "utf8"));
// 一覧は古い順（docs/playlist.js と同じ並べ方）
const rock = (PL.rock || []).slice().sort((a, b) => (Number(a.year) || 9999) - (Number(b.year) || 9999) || String(a.artist || "").localeCompare(String(b.artist || ""), "ja"));
const SONGS = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "story_songs.json"), "utf8")).songs;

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
const blockedRec = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("yt.blocked.v1") || "{}"));
const loads = (page) => page.evaluate(() => (window.__fakeYTLoads || []).slice());
const li = (page, i) => page.locator(".playlist-list > li").nth(i);
const ids = (a, b) => rock.slice(a, b).map((s) => s.video_id);

test("最初の3曲が 150 を返すとき、1曲目を押すと4曲目がかかり、そのことが出る。開き直すと3曲に「▶ 聴く」が出ず、3日たつとまた出る", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await useFakeYT(page, { dur: 600, codes: Object.fromEntries(ids(0, 3).map((id) => [id, 150])), bad: ids(0, 3) });
  await toRock(page, testInfo);
  await openList(page, testInfo);
  await tap(page, testInfo, page.locator(".playlist-listen").first());
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  expect((await loads(page)).slice(-1)[0], "4曲目がかかる").toBe(rock[3].video_id);
  await expect(page.locator("#rp-dock .rp-msg")).toHaveText(`「${rock[0].title}」はここではかけられないので、次の曲をかけます`);
  // 知らせが出ていても、曲名・知らせ・ボタンは重ならず、プレーヤーの中に収まる（長い曲名と長い知らせでも）
  for (const long of [false, true]) {
    if (long) await page.evaluate(() => { document.querySelector("#rp-dock .rp-song").textContent = "♪ とても長い名前のバンドとその仲間たち — とても長い名前の曲の2009年リマスター版のライブ録音"; });
    const bad = await page.evaluate(() => {
      const d = document.querySelector("#rp-dock").getBoundingClientRect(), R = [...document.querySelectorAll("#rp-dock .rp-song, #rp-dock .rp-msg, #rp-dock .rp-btns button")].map((e) => [e.textContent.slice(0, 8), e.getBoundingClientRect(), e.scrollWidth - e.clientWidth]);
      const out = [];
      R.forEach(([n, a, over], i) => {
        if (a.bottom > d.bottom + 0.5 || a.right > d.right + 0.5 || over > 1) out.push(`${n} がはみ出す`);
        if (/^(止める|次へ|一覧)/.test(n) && a.height < 44) out.push(`${n} が小さい`);
        for (const [m, b] of R.slice(i + 1)) if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5) out.push(`${n} と ${m} が重なる`);
      });
      return out;
    });
    expect(bad, long ? "長い曲名のとき" : "知らせが出ているとき").toEqual([]);
  }
  expect(Object.keys(await blockedRec(page)).sort(), "3曲を覚える").toEqual(ids(0, 3).sort());
  for (let i = 0; i < 3; i++) await expect(li(page, i).locator(".playlist-listen")).toBeHidden();
  // 開き直す（同じ端末）
  await page.reload();
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(600);
  await tap(page, testInfo, page.locator(".plate-label").first());
  await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("classroom");
  await expect(page.locator(".playlist-open")).toBeVisible({ timeout: 15_000 });
  await openList(page, testInfo);
  for (let i = 0; i < 3; i++) {
    await expect(li(page, i).locator(".playlist-listen"), `${i + 1}曲目の「▶ 聴く」`).toBeHidden();
    await expect(li(page, i)).toContainText("ここではかけられません");
    await expect(li(page, i).locator(".playlist-yt")).toBeVisible();
  }
  await expect(li(page, 3).locator(".playlist-listen")).toBeVisible();
  // 3日たつと、また出る（記録の時刻を3日と1分前にする）
  await page.evaluate(() => { const v = JSON.parse(localStorage.getItem("yt.blocked.v1")); for (const k of Object.keys(v)) v[k] = Date.now() - 3 * 86400000 - 60000; localStorage.setItem("yt.blocked.v1", JSON.stringify(v)); });
  await tap(page, testInfo, page.locator(".playlist-close"));
  await openList(page, testInfo);
  for (let i = 0; i < 3; i++) await expect(li(page, i).locator(".playlist-listen"), `3日たった ${i + 1}曲目`).toBeVisible();
  await expect(li(page, 0)).not.toContainText("ここではかけられません");
});

test("全部の曲が 150 を返すとき、10曲で止まり、そのことが出る", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "スマホ（速さ）");
  test.setTimeout(90_000);
  await useFakeYT(page, { dur: 600, error: true, code: 150 });
  await toRock(page, testInfo);
  await openList(page, testInfo);
  await tap(page, testInfo, page.locator(".playlist-listen").first());
  await expect.poll(async () => ((await rp(page)) || {}).state, { timeout: 20_000 }).toBe("stopped");
  expect((await loads(page)).length, "試した曲").toBe(10);
  await expect(page.locator("#rp-dock .rp-msg")).toHaveText("続けて10曲かけられなかったので、止めました");
  expect(Object.keys(await blockedRec(page)).length, "覚えた曲").toBe(10);
});

test("プレーヤーそのものがかけられないとき（番号のないエラー）は3曲で止まり、曲を「かけられない」と覚えない", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "スマホ（速さ）");
  test.setTimeout(90_000);
  await useFakeYT(page, { dur: 600, error: true, notReady: true });
  await toRock(page, testInfo);
  await openList(page, testInfo);
  await tap(page, testInfo, page.locator(".playlist-listen").first());
  await expect.poll(async () => ((await rp(page)) || {}).state, { timeout: 20_000 }).toBe("stopped");
  expect((await loads(page)).length, "試した曲").toBe(3);
  await expect(page.locator("#rp-dock .rp-msg")).toHaveText("続けて3曲かけられなかったので、止めました");
  expect(await blockedRec(page), "覚えた曲").toEqual({});
  await expect(li(page, 0).locator(".playlist-listen"), "止まったあとも押せる").toBeVisible();
});

test("教室でかからなかった動画は校長室でも避ける記録に入り、記録の書き出しには入らない", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC");
  test.setTimeout(90_000);
  await useFakeYT(page, { dur: 600, codes: { [rock[0].video_id]: 150 }, bad: [rock[0].video_id] });
  await toRock(page, testInfo);
  await openList(page, testInfo);
  await tap(page, testInfo, page.locator(".playlist-listen").first());
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  expect(await page.evaluate((id) => window.Office.ytBlocked(id), rock[0].video_id), "校長室の側から見える").toBe(true);
  const keys = await page.evaluate(async () => {
    if (!window.Record) { const code = await (await fetch("record.js")).text(); (0, eval)(code); }
    localStorage.setItem("office.v1", JSON.stringify({ heard: [], bad: { "x::y": Date.now() } }));
    const r = window.Record.collect().keys;
    return { names: Object.keys(r), officeBad: r["office.v1"] ? JSON.parse(r["office.v1"]).bad : null, unknown: window.Record.unknownKeys() };
  });
  expect(keys.names, "書き出しに入らない").not.toContain("yt.blocked.v1");
  expect(keys.officeBad, "校長室のかからなかった盤も移さない").toEqual({});
  expect(keys.unknown, "移さないものの一覧に入っている").not.toContain("yt.blocked.v1");
});
