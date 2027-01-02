// 指示書 118 の確認: 曲のプレーヤーを1つの部品（docs/dock.js）にまとめたあと、
// どこから続けて押しても鳴るのは1つだけ。特別授業の全曲紹介にも、学校の中に動画がある曲だけ「▶ 1曲聴く」が出る
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const { mockDB } = require("./mock-db");

test.use({ trace: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (sessionStorage.getItem("op118")) return;
      sessionStorage.setItem("op118", "1");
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
const playing = (page) => page.evaluate(() => (window.__fakeYTAll || []).filter((p) => p.state() === "playing").length);
const docks = (page) => page.evaluate(() => [...document.querySelectorAll(".dk")].map((d) => d.id));
const tap = (page, testInfo, loc) => (testInfo.project.name === "スマホ" ? loc.tap() : loc.click());
const scene = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene);
const BEATLES = "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d";

test("1つの部品（118）: 教室のプレイリスト → 黒板の探す窓の「▶」→ 黒板の人の欄 → もう一度探す窓と続けて押しても、鳴るのは1つ、出ているプレーヤーも1つ", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await useFakeYT(page, { dur: 600 });
  await mockDB(page);
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(600);
  await tap(page, testInfo, page.locator(".plate-label").first());
  await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("classroom");
  await expect(page.locator(".playlist-open")).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(400);
  await tap(page, testInfo, page.locator(".playlist-open"));
  await expect(page.locator(".playlist-window")).toBeVisible();
  await tap(page, testInfo, page.locator(".playlist-listen").first());
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  await expect.poll(() => docks(page)).toEqual(["rp-dock"]);
  // 黒板を開いても、教室の曲はかかり続ける（110）
  await page.evaluate(() => { location.hash = "#/room/rock/"; });
  await expect(page.locator("#search-input")).toBeVisible({ timeout: 30_000 });
  const search = async (q, t) => {
    await page.locator("#search-input").click();
    await page.locator("#search-input").fill(q);
    await tap(page, testInfo, page.locator("#search-sheet .sheet-songs li", { hasText: t }).locator(".ss-play"));
    await expect.poll(() => docks(page), { timeout: 10_000 }).toEqual(["ss-dock"]);
    await expect.poll(() => playing(page), { timeout: 10_000 }).toBe(1);
    await expect.poll(() => page.evaluate(() => window.SongSearch._state().yt), { timeout: 10_000 }).toBe("playing");
    // 探す窓を閉じても止まらず、プレーヤーが小さくなる（指示書 122）。「×」で止める
    await page.locator("#search-sheet .sheet-close").click();
    await expect(page.locator("#ss-dock.mini")).toBeVisible({ timeout: 3000 });
    expect(await playing(page), "窓を閉じても").toBe(1);
    await page.locator("#ss-dock .ss-x").click();
    await expect.poll(() => docks(page), { timeout: 3000 }).toEqual([]);
  };
  await search("purple haze", "Purple Haze");
  // 黒板の人の欄から1曲（115）
  await page.evaluate((id) => window.__board.select(id), BEATLES);
  await tap(page, testInfo, page.locator("#panel .bd-listen:visible").first());
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  expect((await docks(page)).length, "出ているプレーヤー").toBe(1);
  await page.locator("#panel-close").click();
  await search("satisfaction", "Satisfaction");
});

test("特別授業（118）: 全曲紹介で、学校の中に動画がある曲だけ「▶ 1曲聴く」が出て、ページを移らずにかかる。授業を閉じても小さくなって続き（122）、「×」で止まる", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await useFakeYT(page, { dur: 600 });
  await mockDB(page);
  await page.goto(`index.html#/lesson/${BEATLES}/7`);
  await expect(page.locator("#lesson")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".lesson-album")).toBeVisible();
  const tr = page.locator(".lesson-track", { hasText: "A Day in the Life" });
  await tr.locator("summary").click();
  const play = tr.locator(".lesson-play");
  await expect(play).toBeVisible({ timeout: 15_000 });
  const bb = await play.boundingBox();
  expect(Math.min(bb.width, bb.height), "▶ の押せる大きさ").toBeGreaterThanOrEqual(44);
  await expect(tr.locator(".lesson-listen"), "YouTube Music の案内は残る").toHaveAttribute("href", /music\.youtube\.com/);
  // 学校の中に動画がない曲には出ない
  const other = page.locator(".lesson-track").first();
  await other.locator("summary").click();
  await expect(other.locator(".lesson-track-links")).toBeVisible();
  await page.waitForTimeout(800);
  await expect(other.locator(".lesson-play")).toHaveCount(0);
  const hash = await page.evaluate(() => location.hash);
  await tap(page, testInfo, play);
  await expect(page.locator("#ss-dock")).toBeVisible({ timeout: 10_000 });
  await expect(page.locator("#ss-dock .ss-song")).toContainText("A Day in the Life");
  await expect.poll(() => playing(page), { timeout: 10_000 }).toBe(1);
  expect(await page.evaluate(() => location.hash), "ページは移らない").toBe(hash);
  // プレーヤーが「次へ」などの押す物に重ならない
  const hit = await page.evaluate(() => {
    const d = document.getElementById("ss-dock").getBoundingClientRect(), out = [];
    for (const e of document.querySelectorAll("#lesson-prev, #lesson-next, #lesson-back")) {
      const r = e.getBoundingClientRect();
      if (r.width && r.left < d.right && d.left < r.right && r.top < d.bottom && d.top < r.bottom) out.push(e.id);
    }
    return out;
  });
  expect(hit, "プレーヤーに隠れる物").toEqual([]);
  await page.locator("#lesson-back").click();
  await expect(page.locator("#ss-dock.mini")).toBeVisible({ timeout: 5000 });
  expect(await playing(page), "授業を閉じても（122）").toBe(1);
  await tap(page, testInfo, page.locator("#ss-dock .ss-x"));
  await expect(page.locator("#ss-dock")).toHaveCount(0, { timeout: 3000 });
  expect(await playing(page)).toBe(0);
});
