// 指示書 110 の確認: 教室のプレイリストを、ページを移らずにその場で聴く。偽物の YouTube のプレーヤー（tests/fake-yt.js）で確かめる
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

test("教室の一覧で「聴く」を押すと、ページを移らずにかかり、終わると次の曲へ進む。今の曲が一覧で分かる", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "スマホ（速さ）");
  test.setTimeout(120_000);
  test.skip(rock.length < 3, "ロックの一覧が3曲ない");
  await useFakeYT(page, { dur: 3 });
  await toRock(page, testInfo);
  const loaded = [];
  page.on("request", (r) => { const u = new URL(r.url()); loaded.push(u.pathname.split("/").pop()); });
  expect(loaded.filter((f) => f === "roomplayer.js" || f === "ytplayer.js"), "押す前は、プレーヤーを読まない").toEqual([]);
  expect(await page.locator("#rp-dock").count(), "入っただけではかけない").toBe(0);
  await openList(page, testInfo);
  const hash = await page.evaluate(() => location.hash);
  await tap(page, testInfo, page.locator(".playlist-listen").first());
  await expect.poll(() => rp(page), { timeout: 15_000 }).toMatchObject({ i: 0, state: "playing" });
  expect(await page.evaluate(() => location.hash), "ページを移らない").toBe(hash);
  expect(await page.evaluate(() => window.__fakeYTLoads.slice(-1)[0])).toBe(rock[0].video_id);
  // 今かかっている曲の印
  await expect(page.locator(".playlist-list > li").first()).toHaveClass(/rp-now/);
  await expect(page.locator(".playlist-list > li").first()).toContainText("かかっています");
  // 1曲ごとの YouTube へのリンクは残る（小さく）。「YouTube で全部聴く」も残る
  await expect(page.locator(".playlist-list > li").first().locator("a.playlist-yt")).toHaveAttribute("href", /youtube\.com\/watch\?v=/);
  await expect(page.locator(".playlist-all a")).toContainText("YouTube で全部聴く");
  // 映像は、200×200 より小さくしない。隠さない
  const yt = await page.locator("#rp-dock .rp-yt").boundingBox();
  expect(yt.width).toBeGreaterThanOrEqual(200);
  expect(yt.height).toBeGreaterThanOrEqual(200);
  // 終わると次へ
  await expect.poll(async () => (await rp(page)).i, { timeout: 20_000 }).toBe(1);
  expect(await page.evaluate(() => window.__fakeYTLoads.slice(-1)[0])).toBe(rock[1].video_id);
  await expect(page.locator(".playlist-list > li").nth(1)).toHaveClass(/rp-now/);
  await expect(page.locator("#rp-dock .rp-song")).toContainText(rock[1].title);
  // 小さなプレーヤーの「次へ」
  await tap(page, testInfo, page.locator(".playlist-close"));
  await tap(page, testInfo, page.locator("#rp-dock .rp-next"));
  await expect.poll(async () => (await rp(page)).i, { timeout: 5000 }).toBe(2);
  // 止める・続ける
  await tap(page, testInfo, page.locator("#rp-dock .rp-toggle"));
  await expect.poll(() => playing(page)).toBe(0);
  await expect(page.locator("#rp-dock .rp-toggle")).toHaveText("続ける");
  await tap(page, testInfo, page.locator("#rp-dock .rp-toggle"));
  await expect.poll(() => playing(page)).toBe(1);
  // 一覧に戻る
  await tap(page, testInfo, page.locator("#rp-dock .rp-list"));
  await expect(page.locator(".playlist-window")).toBeVisible();
  await expect(page.locator(".playlist-list > li").nth(2)).toHaveClass(/rp-now/);
});

test("かけられない曲は飛ばして「ここではかけられません」と出る。3曲続いたら止まって、そのことが出る", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "スマホ（速さ）");
  test.setTimeout(90_000);
  test.skip(rock.length < 5, "ロックの一覧が5曲ない");
  // 1曲目だけかけられない → 2曲目へ
  await useFakeYT(page, { dur: 600, bad: [rock[0].video_id, rock[2].video_id, rock[3].video_id, rock[4].video_id] });
  await toRock(page, testInfo);
  await openList(page, testInfo);
  await tap(page, testInfo, page.locator(".playlist-listen").first());
  await expect.poll(() => rp(page), { timeout: 15_000 }).toMatchObject({ i: 1, state: "playing" });
  await expect(page.locator(".playlist-list > li").first()).toContainText("ここではかけられません");
  // 2曲目のあと、3・4・5曲目が続けてかけられない → 止まる
  await tap(page, testInfo, page.locator(".playlist-close"));
  await tap(page, testInfo, page.locator("#rp-dock .rp-next"));
  await expect.poll(async () => (await rp(page)).state, { timeout: 15_000 }).toBe("stopped");
  expect((await rp(page)).bad.sort()).toEqual([0, 2, 3, 4]);
  await expect(page.locator("#rp-dock .rp-msg")).toContainText("続けて3曲かけられなかった");
  expect(await playing(page)).toBe(0);
  await tap(page, testInfo, page.locator("#rp-dock .rp-list"));
  for (const i of [2, 3, 4]) await expect(page.locator(".playlist-list > li").nth(i)).toContainText("ここではかけられません");
});

test("一覧を閉じてもかかり続け、黒板を開いてもかかり、教室を出ても小さくなって続き（122）、「×」で止まる", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "スマホ（速さ）");
  test.setTimeout(90_000);
  await useFakeYT(page, { dur: 600 });
  await toRock(page, testInfo);
  await openList(page, testInfo);
  await tap(page, testInfo, page.locator(".playlist-listen").first());
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  await tap(page, testInfo, page.locator(".playlist-close"));
  await page.waitForTimeout(800);
  expect(await playing(page), "一覧を閉じても").toBe(1);
  await expect(page.locator("#rp-dock")).toBeVisible();
  await tap(page, testInfo, page.locator(".school-skip"));
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1200);
  expect(await playing(page), "黒板でも").toBe(1);
  await expect(page.locator("#rp-dock")).toBeVisible();
  // 黒板は、プレーヤーのぶん狭くなる（黒板の字が下に隠れない）
  const [board, dock] = [await page.locator("#classroom").boundingBox(), await page.locator("#rp-dock").boundingBox()];
  const over = Math.min(board.x + board.width, dock.x + dock.width) - Math.max(board.x, dock.x) > 1 && Math.min(board.y + board.height, dock.y + dock.height) - Math.max(board.y, dock.y) > 1;
  expect(over, "黒板とプレーヤーが重ならない").toBe(false);
  await tap(page, testInfo, page.locator("#to-hallway"));
  await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("corridor");
  await expect(page.locator("#rp-dock.mini")).toBeVisible();
  expect(await playing(page), "廊下でも（122）").toBe(1);
  await tap(page, testInfo, page.locator("#rp-dock .rp-x"));
  await expect.poll(() => playing(page), { timeout: 5000 }).toBe(0);
  await expect(page.locator("#rp-dock")).toHaveCount(0);
  expect(await page.evaluate(() => document.body.classList.contains("rp-dock") || document.body.classList.contains("dk-away"))).toBe(false);
});

test("2か所から同時に鳴らない: 教室 → 解説の曲、解説の曲 → 教室", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "スマホ（速さ）");
  test.setTimeout(120_000);
  const k = Object.keys(SONGS).find((id) => SONGS[id] && /^[A-Za-z0-9_-]{11}$/.test(SONGS[id].video_id || ""));
  test.skip(!k, "曲のある解説がない");
  await useFakeYT(page, { dur: 600 });
  await toRock(page, testInfo);
  await openList(page, testInfo);
  await tap(page, testInfo, page.locator(".playlist-listen").first());
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  await tap(page, testInfo, page.locator(".playlist-close"));
  // 教室の曲がかかっている間に、解説の曲をかける → 教室の曲は止まる
  await page.evaluate((id) => { location.hash = `#/deep/${id}`; }, k);
  await expect(page.locator("#deep .deep-listen-go")).toBeVisible({ timeout: 30_000 });
  expect(await playing(page), "解説を開いただけでは、教室の曲はそのまま").toBe(1);
  await tap(page, testInfo, page.locator("#deep .deep-listen-go"));
  await expect.poll(() => page.evaluate(() => window.__fakeYTLoads.slice(-1)[0]), { timeout: 10_000 }).toBe(SONGS[k].video_id);
  await expect.poll(() => playing(page)).toBe(1);
  await expect(page.locator("#rp-dock")).toHaveCount(0);
  // 解説の曲がかかっている状態から、教室へ戻って教室の曲をかける → 鳴るのは1つ
  await page.locator("#deep .deep-close").click();
  await toRock(page, testInfo);
  await openList(page, testInfo);
  await tap(page, testInfo, page.locator(".playlist-listen").nth(1));
  await expect.poll(() => rp(page), { timeout: 15_000 }).toMatchObject({ i: 1, state: "playing" });
  expect(await playing(page)).toBe(1);
});

test("小さなプレーヤーが、地図・持ち物・「？」・生徒の顔と名札・黒板の字に重ならない", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "スマホ（速さ）");
  test.setTimeout(90_000);
  await useFakeYT(page, { dur: 600 });
  await toRock(page, testInfo);
  await openList(page, testInfo);
  await tap(page, testInfo, page.locator(".playlist-listen").first());
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  await tap(page, testInfo, page.locator(".playlist-close"));
  await page.waitForTimeout(1500);
  const r = await page.evaluate(() => {
    const d = document.getElementById("rp-dock").getBoundingClientRect();
    const sel = "#mini-map, #items-open, .mys-note-open, #school-overlay .tap-help, .seat-face:not([hidden]), .seat-name, .board-name, .board-title, .teacher-name, .school-skip, .school-back, .school-sign, .row-era";
    const hit = [];
    for (const e of document.querySelectorAll(sel)) {
      if (e.closest("[hidden]") || !e.getClientRects().length || getComputedStyle(e).visibility === "hidden" || getComputedStyle(e).display === "none") continue;
      const b = e.getBoundingClientRect();
      if (Math.min(b.right, d.right) - Math.max(b.left, d.left) > 1 && Math.min(b.bottom, d.bottom) - Math.max(b.top, d.top) > 1) hit.push(`${e.className || e.id}「${e.textContent.trim().slice(0, 12)}」`);
    }
    // 画面の中に収まる
    const inside = d.left >= 0 && d.top >= 0 && d.right <= innerWidth + 1 && d.bottom <= innerHeight + 1;
    return { hit, inside, faces: document.querySelectorAll(".seat-face:not([hidden])").length };
  });
  expect(r.faces, "生徒の顔が出ている").toBeGreaterThan(5);
  expect(r.hit, "重なる物").toEqual([]);
  expect(r.inside, "画面の中").toBe(true);
  // 教室の物どうし（ボタンと顔・名札）も、プレーヤーを出したせいで重ならない
  const sameAsBefore = await page.evaluate(() => {
    const btn = [...document.querySelectorAll("#mini-map, #items-open, #school-overlay .tap-help, .school-skip, .school-back")].filter((e) => e.getClientRects().length).map((e) => e.getBoundingClientRect());
    const faces = [...document.querySelectorAll(".seat-face:not([hidden]), .seat-name")].map((e) => e.getBoundingClientRect());
    let n = 0;
    for (const a of btn) for (const b of faces) if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2) n++;
    return n;
  });
  expect(sameAsBefore, "ボタンが生徒の顔や名札に重ならない").toBe(0);
  // 生徒の吹き出しも、プレーヤーの下に出ない（しばらく見張る）
  const seen = [], under = [];
  for (let i = 0; i < 24; i++) {
    const s = await page.evaluate(() => {
      const d = document.getElementById("rp-dock").getBoundingClientRect();
      return [...document.querySelectorAll(".speech:not([hidden])")].filter((e) => e.getClientRects().length && e.textContent.trim()).map((e) => {
        const b = e.getBoundingClientRect();
        return { t: e.textContent.trim().slice(0, 12), hit: Math.min(b.right, d.right) - Math.max(b.left, d.left) > 1 && Math.min(b.bottom, d.bottom) - Math.max(b.top, d.top) > 1 };
      });
    });
    for (const x of s) { seen.push(x.t); if (x.hit) under.push(x.t); }
    await page.waitForTimeout(500);
  }
  expect(under, "プレーヤーの下に出た吹き出し").toEqual([]);
});

test("PC のキーボードだけで、かける・止める・次へ ができる", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "PC のキーボードの確認");
  test.setTimeout(90_000);
  await useFakeYT(page, { dur: 600 });
  await toRock(page, testInfo);
  const active = () => page.evaluate(() => { const a = document.activeElement; return a ? `${a.className}|${(a.getAttribute("aria-label") || a.textContent).trim().slice(0, 20)}` : ""; });
  const tabTo = async (re) => { for (let i = 0; i < 80; i++) { await page.keyboard.press("Tab"); if (re.test(await active())) return; } throw new Error(`Tab で見つからない: ${re}`); };
  await tabTo(/playlist-open/);
  await page.keyboard.press("Enter");
  await expect(page.locator(".playlist-window")).toBeVisible();
  await tabTo(/playlist-listen/);
  await page.keyboard.press("Enter");
  await expect.poll(() => rp(page), { timeout: 15_000 }).toMatchObject({ i: 0, state: "playing" });
  await page.keyboard.press("Escape");
  await expect(page.locator(".playlist-window")).toHaveCount(0);
  expect(await playing(page)).toBe(1);
  await tabTo(/rp-toggle/);
  await page.keyboard.press("Enter");
  await expect.poll(() => playing(page)).toBe(0);
  await page.keyboard.press("Enter");
  await expect.poll(() => playing(page)).toBe(1);
  await tabTo(/rp-next/);
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await rp(page)).i).toBe(1);
  // 音量のつまみ（校長室と同じ値）
  await tabTo(/音量/);
  await page.keyboard.press("ArrowLeft");
  await expect.poll(() => page.evaluate(() => window.Office.volume())).toBe(69);
});
