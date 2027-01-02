// 指示書 115 の確認: 黒板の人の欄から、その人とつながりの人の1曲を聴く。偽物の YouTube のプレーヤー（tests/fake-yt.js）で確かめる
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const DATA = path.join(__dirname, "..", "docs", "data");
const PL = JSON.parse(fs.readFileSync(path.join(DATA, "playlists.json"), "utf8"));
const SS = JSON.parse(fs.readFileSync(path.join(DATA, "story_songs.json"), "utf8")).songs;
const BEATLES = "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d";
// 曲の選び方（docs/roomplayer.js の pick と同じ順。114 と同じ）
function expected(id, room) {
  const fromPl = (r) => (PL[r] || []).find((q) => q.artist_id === id && q.video_id);
  let x = fromPl(room);
  if (x) return x.video_id;
  if (SS[id] && SS[id].video_id) return SS[id].video_id;
  for (const r of Object.keys(PL)) if (r !== room && (x = fromPl(r))) return x.video_id;
  return null;
}

test.use({ trace: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (r) => r.abort());
  await page.addInitScript(() => {
    try {
      if (sessionStorage.getItem("bl115")) return;
      sessionStorage.setItem("bl115", "1");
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
const rp = (page) => page.evaluate(() => (window.RoomPlayer ? window.RoomPlayer._state() : null));
const playing = (page) => page.evaluate(() => (window.__fakeYTAll || []).filter((p) => p.state() === "playing").length);
const loads = (page) => page.evaluate(() => (window.__fakeYTLoads || []).slice());
const hashId = (page) => page.evaluate(() => decodeURIComponent(location.hash).split("/").pop());
const tapLoc = (page, testInfo, loc) => (testInfo.project.name === "スマホ" ? loc.tap() : loc.click());

async function board(page, id) {
  await page.goto(`index.html#/room/rock/${id}`);
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => page.locator("#nodes g.node").count(), { timeout: 30_000 }).toBeGreaterThan(3);
  await page.evaluate((x) => window.__board.select(x), id);
  await expect(page.locator("#panel")).toBeVisible();
}
const mainBtn = (page) => page.locator("#panel .bd-listen:visible").first();

test("黒板（115）: ビートルズを選んで1曲聴き、つながりの ▶ で別の人の曲に替わる。黒板の真ん中はビートルズのまま。プレーヤーの名前を押すとその人へ戻る", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await useFakeYT(page, { dur: 600 });
  await board(page, BEATLES);
  await expect(mainBtn(page)).toBeVisible({ timeout: 15_000 });
  expect((await mainBtn(page).boundingBox()).height, "押せる大きさ").toBeGreaterThanOrEqual(44);
  await tapLoc(page, testInfo, mainBtn(page));
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  expect((await loads(page)).slice(-1)[0], "ビートルズの曲").toBe(expected(BEATLES, "rock"));
  await expect(page.locator("#rp-dock .rp-who")).toBeVisible();
  await expect(page.locator("#rp-dock .rp-next")).toBeHidden();
  // つながりの一覧: 曲のある人にだけ ▶
  if (await page.locator("#panel-more").isVisible() && await page.locator("#panel.peek").count()) await page.locator("#panel-more").click(); // スマホは「詳しく」で広げる
  const rel = await page.evaluate(() => [...document.querySelectorAll("#panel .rel li > button.who[data-id]")].map((b) => ({ id: b.dataset.id, has: !!b.parentNode.querySelector(".bd-rel") })));
  expect(rel.length, "つながりの一覧がある").toBeGreaterThan(3);
  for (const r of rel) expect(r.has, `${r.id}: ${expected(r.id, "rock") ? "曲のある人に ▶" : "曲のない人には出ない"}`).toBe(!!expected(r.id, "rock"));
  const other = rel.find((r) => r.has && r.id !== BEATLES);
  const b = page.locator(`#panel .rel li > button.who[data-id="${other.id}"] + .bd-rel`).first();
  await b.scrollIntoViewIfNeeded();
  const bb = await b.boundingBox();
  expect(Math.min(bb.width, bb.height), "▶ の押せる大きさ").toBeGreaterThanOrEqual(44);
  await tapLoc(page, testInfo, b);
  await expect.poll(async () => (await rp(page)).who, { timeout: 10_000 }).toBe(other.id);
  expect((await loads(page)).slice(-1)[0], "つながりの人の曲に替わる").toBe(expected(other.id, "rock"));
  expect(await playing(page), "鳴っているのは1つ").toBe(1);
  expect(await hashId(page), "黒板の真ん中はビートルズのまま").toBe(BEATLES);
  // 別の人を選んでも曲は続く
  const third = rel.find((r) => r.id !== other.id && r.id !== BEATLES);
  await page.evaluate((x) => window.__board.select(x), third.id);
  await page.waitForTimeout(800);
  expect(await playing(page), "別の人を選んでも続く").toBe(1);
  expect((await rp(page)).who).toBe(other.id);
  // プレーヤーの名前を押すと、その人へ黒板が戻る
  await tapLoc(page, testInfo, page.locator("#rp-dock .rp-who"));
  await expect.poll(() => hashId(page), { timeout: 10_000 }).toBe(other.id);
  expect(await playing(page), "黒板が替わっても続く").toBe(1);
  // 聴いた曲は「黒板」として残る（30秒）
  await page.evaluate(() => { window.__officeSpeed = 20; });
  await expect.poll(() => page.evaluate(() => { try { return (JSON.parse(localStorage.getItem("heard.v1")) || { songs: [] }).songs.map((s) => s.p); } catch (_) { return []; } }), { timeout: 20_000 }).toContain("黒板");
  // 廊下へ戻っても止まらず、プレーヤーが小さくなる（指示書 122）。「×」で止まる
  await tapLoc(page, testInfo, page.locator("#to-hallway"));
  await expect(page.locator("#rp-dock.mini")).toBeVisible({ timeout: 15_000 });
  expect(await playing(page), "廊下でも続く").toBe(1);
  await tapLoc(page, testInfo, page.locator("#rp-dock .rp-x"));
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(0);
  await expect(page.locator("#rp-dock")).toHaveCount(0);
});

test("黒板（115）: スマホでもプレーヤーと欄が出ているときに選んだ人の顔が見え、文字とボタンが重ならない。押せる物は44以上", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await useFakeYT(page, { dur: 600 });
  await board(page, BEATLES);
  await expect(mainBtn(page)).toBeVisible({ timeout: 15_000 });
  await tapLoc(page, testInfo, mainBtn(page));
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  // いちばん長い名前と曲名・知らせを出しても、プレーヤーの中で重ならない
  await page.evaluate(() => {
    document.querySelector("#rp-dock .rp-who").textContent = "The Extremely Long Named Orchestra and Their Friends From Everywhere";
    document.querySelector("#rp-dock .rp-song").textContent = "♪ とても長い名前の曲の2009年リマスター版のライブ録音（完全版）";
    document.querySelector("#rp-dock .rp-msg").textContent = "この曲はここではかけられませんでした";
  });
  await page.waitForTimeout(1200);
  const res = await page.evaluate((id) => {
    const out = [];
    const d = document.querySelector("#rp-dock").getBoundingClientRect();
    if (d.bottom > innerHeight + 0.5 || d.right > innerWidth + 0.5) out.push("プレーヤーが画面からはみ出す");
    const R = [...document.querySelectorAll("#rp-dock .rp-who, #rp-dock .rp-song, #rp-dock .rp-msg, #rp-dock .rp-btns button")].filter((e) => e.getClientRects().length).map((e) => [e.className, e.getBoundingClientRect(), e.scrollWidth - e.clientWidth, e]);
    R.forEach(([n, a, over, e], i) => {
      if (a.bottom > d.bottom + 0.5 || a.right > d.right + 0.5 || (over > 1 && !e.classList.contains("rp-who"))) out.push(`${n} がはみ出す`);
      if (e.tagName === "BUTTON" && (a.height < 44 || a.width < 44)) out.push(`${n} が小さい`);
      for (const [m, b] of R.slice(i + 1)) if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5) out.push(`${n} と ${m} が重なる`);
    });
    // 選んだ人の顔（黒板の丸）が、欄とプレーヤーに隠れずに見える
    const g = document.querySelector(`#nodes g.node[data-id="${id}"]`) || [...document.querySelectorAll("#nodes g.node")].find((x) => x.__id === id);
    const face = g && (g.querySelector("circle, image") || g).getBoundingClientRect();
    const pn = document.querySelector("#panel").getBoundingClientRect();
    if (!face) out.push("選んだ人が見つからない");
    else {
      const cx = face.left + face.width / 2, cy = face.top + face.height / 2;
      if (cx < 0 || cx > innerWidth || cy < 0) out.push("顔が画面の外");
      const inside = (r) => cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom;
      if (inside(pn) || inside(d)) out.push("顔が欄かプレーヤーの下に隠れる");
    }
    // 欄の「▶ 1曲聴く」
    for (const b of document.querySelectorAll("#panel .bd-listen")) { if (!b.getClientRects().length) continue; const r = b.getBoundingClientRect(); if (r.height < 44 || r.width < 44) out.push("▶ 1曲聴く が小さい"); if (b.scrollWidth - b.clientWidth > 1) out.push("▶ 1曲聴く の字がはみ出す"); }
    return out;
  }, BEATLES);
  expect(res).toEqual([]);
});
