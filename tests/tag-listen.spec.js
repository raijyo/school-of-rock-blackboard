// 指示書 114 の確認: 教室の名札からその人の1曲を聴く。偽物の YouTube のプレーヤー（tests/fake-yt.js）で確かめ、時間は window.__officeSpeed で早める
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const DATA = path.join(__dirname, "..", "docs", "data");
const PL = JSON.parse(fs.readFileSync(path.join(DATA, "playlists.json"), "utf8"));
const SS = JSON.parse(fs.readFileSync(path.join(DATA, "story_songs.json"), "utf8")).songs;
const rock = (PL.rock || []).slice().sort((a, b) => (Number(a.year) || 9999) - (Number(b.year) || 9999) || String(a.artist || "").localeCompare(String(b.artist || ""), "ja"));
// 曲の選び方（docs/roomplayer.js の pick と同じ順）: その教室のプレイリスト → 図書室の1曲 → ほかの教室のプレイリスト
function expected(id, room, blocked = []) {
  const ok = (v) => v && !blocked.includes(v);
  const fromPl = (r) => (PL[r] || []).find((q) => q.artist_id === id && ok(q.video_id));
  let x = fromPl(room);
  if (x) return x.video_id;
  if (SS[id] && ok(SS[id].video_id)) return SS[id].video_id;
  for (const r of Object.keys(PL)) if (r !== room && (x = fromPl(r))) return x.video_id;
  return null;
}
// 候補がちょうど1つの人（その曲を「かけられない」にするとボタンが出なくなる）
function candidates(id) {
  const v = new Set();
  for (const r of Object.keys(PL)) for (const q of PL[r] || []) if (q.artist_id === id && q.video_id) v.add(q.video_id);
  if (SS[id] && SS[id].video_id) v.add(SS[id].video_id);
  return [...v];
}

test.use({ trace: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (r) => r.abort());
  await page.addInitScript(() => {
    try {
      if (sessionStorage.getItem("tl114")) return;
      sessionStorage.setItem("tl114", "1");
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
const room = (page) => page.evaluate(() => window.School._room());
const rp = (page) => page.evaluate(() => (window.RoomPlayer ? window.RoomPlayer._state() : null));
const playing = (page) => page.evaluate(() => (window.__fakeYTAll || []).filter((p) => p.state() === "playing").length);
const loads = (page) => page.evaluate(() => (window.__fakeYTLoads || []).slice());
const speed = (page, v) => page.evaluate((x) => { window.__officeSpeed = x; }, v);
const press = (page, testInfo, x, y) => (testInfo.project.name === "スマホ" ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
const tapLoc = (page, testInfo, loc) => (testInfo.project.name === "スマホ" ? loc.tap() : loc.click());
const closeTag = (page) => page.evaluate(() => { const g = document.querySelector("#school-overlay .name-tag"); if (g) g.hidden = true; });
const note = (page) => page.evaluate(() => { const n = document.querySelector("#school-overlay .seat-note"); if (!n || n.hidden || !n.getClientRects().length) return null; const r = n.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, r: { l: r.left, t: r.top, rr: r.right, b: r.bottom } }; });

async function toRock(page) {
  await page.goto("index.html#/");
  await expect.poll(async () => ((await page.evaluate(() => window.School && window.School._debug && window.School._debug())) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(600);
  await page.locator(".plate-label").first().click();
  await expect.poll(async () => (await room(page)).scene, { timeout: 20_000 }).toBe("classroom");
  await page.evaluate(() => window.School._speed(4));
  await expect.poll(async () => (await room(page)).phase, { timeout: 20_000 }).toBe("seated");
  await page.evaluate(() => window.School._holdTeacher && window.School._holdTeacher(true));
  await expect.poll(() => page.evaluate(() => !!window.RoomPlayer), { timeout: 15_000 }).toBe(true);
  await page.waitForTimeout(500);
}
const people = (page) => page.evaluate(() => window.School._touchables()).then((a) => a.filter((t) => t.person));
async function openTag(page, testInfo, t) {
  await closeTag(page);
  await press(page, testInfo, t.x, t.y);
  await expect(page.locator("#school-overlay .name-tag")).toBeVisible();
  await page.waitForTimeout(700); // 曲のボタンは、データを見てから足す。開いてすぐの押しは受けない
}
const idOf = async (page, t) => (t.id === "teacher" ? (await room(page)).teacherId : t.id.slice(2));

test("名札（114）: ロックの教室で、曲のある人の名札にだけ「▶ 1曲聴く」が出る。押すとその人の曲がかかり、終わると止まる。「次へ」は出ない", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await useFakeYT(page, { dur: 40 });
  await toRock(page);
  const list = await people(page);
  let withB = 0, without = 0;
  for (const t of list) {
    await openTag(page, testInfo, t);
    const id = await idOf(page, t);
    const want = expected(id, "rock");
    const n = await page.locator("#school-overlay .name-tag .tag-listen").count();
    expect(n, `${t.id}: ${want ? "曲のある人にはボタン" : "曲のない人にはボタンを出さない"}`).toBe(want ? 1 : 0);
    if (want) withB++; else without++;
  }
  expect(withB, "曲のある人がいる").toBeGreaterThan(3);
  expect(without, "曲のない人もいる（ボタンが出ないことを確かめる）").toBeGreaterThan(0);
  await closeTag(page);
  // 前の席の生徒で聴く
  const t = list.find((q) => q.id !== "teacher" && expected(q.id.slice(2), "rock"));
  const id = t.id.slice(2);
  await openTag(page, testInfo, t);
  const b = page.locator("#school-overlay .name-tag .tag-listen");
  expect((await b.boundingBox()).height, "押せる大きさ").toBeGreaterThanOrEqual(44);
  await tapLoc(page, testInfo, b);
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  expect((await loads(page)).slice(-1)[0], "その人の曲").toBe(expected(id, "rock"));
  await expect(page.locator("#rp-dock")).toBeVisible();
  await expect(page.locator("#rp-dock .rp-next")).toBeHidden();
  await expect(page.locator("#rp-dock .rp-list")).toHaveText("閉じる");
  expect((await room(page)).scene, "ページは移らない").toBe("classroom");
  // 終わると止まる（次の曲へは進まない）
  const n0 = (await loads(page)).length;
  await speed(page, 20);
  await expect.poll(async () => (await rp(page)).state, { timeout: 20_000 }).toBe("done");
  await page.waitForTimeout(800);
  expect((await loads(page)).length, "次の曲を読まない").toBe(n0);
  expect(await playing(page)).toBe(0);
  expect(await note(page), "止まったら音符は消える").toBeNull();
  // 「閉じる」でプレーヤーが消える
  await tapLoc(page, testInfo, page.locator("#rp-dock .rp-list"));
  await expect(page.locator("#rp-dock")).toHaveCount(0);
});

test("名札（114）: かけると名札は閉じ、かけている間に開いた名札は、全員分ともプレーヤーの下に入らない", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await useFakeYT(page, { dur: 600 });
  await toRock(page);
  const first = (await people(page)).find((t) => t.id !== "teacher" && expected(t.id.slice(2), "rock"));
  await openTag(page, testInfo, first);
  await tapLoc(page, testInfo, page.locator("#school-overlay .name-tag .tag-listen"));
  await expect.poll(() => playing(page), { timeout: 10_000 }).toBe(1);
  await expect(page.locator("#school-overlay .name-tag")).toBeHidden();
  // 絵の大きさが変わったとき、前の吹き出しは残らない
  await page.evaluate(() => { const e = document.querySelector("#school-overlay .speech"); e.textContent = "残った言葉"; e.hidden = false; window.dispatchEvent(new Event("resize")); });
  await expect(page.locator("#school-overlay .speech", { hasText: "残った言葉" })).toBeHidden({ timeout: 300 });
  await page.waitForTimeout(600);
  for (const t of (await people(page)).filter((x) => x.id !== "teacher")) {
    await openTag(page, testInfo, t);
    const over = await page.evaluate(() => { const a = document.querySelector("#school-overlay .name-tag").getBoundingClientRect(), b = document.getElementById("rp-dock").getBoundingClientRect(); return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5; });
    expect(over, `${t.id} の名札がプレーヤーに重なる`).toBe(false);
    expect(await page.evaluate(() => { const r = document.querySelector("#school-overlay .name-tag").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 0.5 && r.top >= 0; }), `${t.id} の名札が画面に収まる`).toBe(true);
  }
});

test("名札（114）: 先生の名札からも聴ける。聴いた曲は生徒手帳の「聴いた曲」に教室として残る", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await useFakeYT(page, { dur: 600 });
  await toRock(page);
  const t = (await people(page)).find((q) => q.id === "teacher");
  const id = await idOf(page, t);
  const want = expected(id, "rock");
  test.skip(!want, "ロックの先生に曲がない");
  await openTag(page, testInfo, t);
  await tapLoc(page, testInfo, page.locator("#school-overlay .name-tag .tag-listen"));
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  expect((await loads(page)).slice(-1)[0]).toBe(want);
  await speed(page, 20);
  await expect.poll(() => page.evaluate(() => { try { return (JSON.parse(localStorage.getItem("heard.v1")) || { songs: [] }).songs.map((s) => `${s.v}:${s.p}:${s.i}`); } catch (_) { return []; } }), { timeout: 20_000 })
    .toEqual([`${want}:教室:${id}`]);
});

test("名札（114）: プレイリストをかけている途中で名札から聴くと、前の曲は止まり、2か所から同時に鳴らない。音符はかかっている人の席だけに出て、止めると消える", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await useFakeYT(page, { dur: 600 });
  await toRock(page);
  // プレイリストの1曲目（その人が教室にいれば、その席に音符）
  await tapLoc(page, testInfo, page.locator(".playlist-open"));
  await tapLoc(page, testInfo, page.locator(".playlist-listen").first());
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  await tapLoc(page, testInfo, page.locator(".playlist-close"));
  const list = await people(page);
  const seatOf = (aid) => list.find((q) => q.id === `p-${aid}`);
  const inRoom = seatOf(rock[0].artist_id);
  if (inRoom) {
    await expect.poll(() => note(page), { timeout: 5000 }).not.toBeNull();
    const n = await note(page);
    expect(Math.abs(n.x - inRoom.x), "プレイリストの曲の人の席の近く").toBeLessThan(80);
  }
  // 別の人の名札から
  const t = list.find((q) => q.id !== "teacher" && q.id !== `p-${rock[0].artist_id}` && expected(q.id.slice(2), "rock"));
  await openTag(page, testInfo, t);
  await tapLoc(page, testInfo, page.locator("#school-overlay .name-tag .tag-listen"));
  await expect.poll(async () => (await rp(page)).single, { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(600);
  expect(await playing(page), "鳴っているのは1つ").toBe(1);
  expect((await loads(page)).slice(-1)[0]).toBe(expected(t.id.slice(2), "rock"));
  expect(await page.evaluate(() => (window.__fakeYTAll || []).length), "プレーヤーは1つ").toBe(1);
  await closeTag(page);
  await page.waitForTimeout(400);
  // 音符は、かかっている人の席だけ。顔・名札・吹き出し・席の名前に重ならない
  await expect.poll(() => note(page), { timeout: 5000 }).not.toBeNull();
  const n = await note(page);
  const near = list.filter((q) => q.id !== "teacher").map((q) => [q.id, Math.hypot(q.x - n.x, q.y - n.y)]).sort((a, b) => a[1] - b[1]);
  expect(near[0][0], "いちばん近い席が、かかっている人").toBe(t.id);
  expect(await page.locator("#school-overlay .seat-note").count(), "音符は1つ").toBe(1);
  for (let k = 0; k < 6; k++) {
    const hit = await page.evaluate(() => {
      const n = document.querySelector("#school-overlay .seat-note");
      if (!n || n.hidden) return [];
      const a = n.getBoundingClientRect();
      return [...document.querySelectorAll("#school-overlay .seat-face:not([hidden]), #school-overlay .seat-name, #school-overlay .name-tag:not([hidden]), #school-overlay .speech:not([hidden])")]
        .filter((e) => { const b = e.getBoundingClientRect(); return b.width && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5; }).map((e) => e.className);
    });
    expect(hit, "音符がほかのものに重ならない").toEqual([]);
    await page.waitForTimeout(500);
  }
  // 止めると消え、続けるとまた出る
  await tapLoc(page, testInfo, page.locator("#rp-dock .rp-toggle"));
  await expect.poll(() => note(page), { timeout: 3000 }).toBeNull();
  await tapLoc(page, testInfo, page.locator("#rp-dock .rp-toggle"));
  await expect.poll(() => note(page), { timeout: 3000 }).not.toBeNull();
  // 廊下へ出ても止まらず、プレーヤーが小さくなる（指示書 122）。「×」で止まる
  await tapLoc(page, testInfo, page.locator(".school-back"));
  await expect(page.locator("#rp-dock.mini")).toBeVisible({ timeout: 10_000 });
  expect(await playing(page), "廊下でも続く").toBe(1);
  await tapLoc(page, testInfo, page.locator("#rp-dock .rp-x"));
  await expect.poll(() => playing(page), { timeout: 10_000 }).toBe(0);
});

test("名札（114）: その人の曲が「ここではかけられない」曲しかないときは、ボタンを出さない", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await useFakeYT(page, { dur: 600 });
  await toRock(page);
  const list = await people(page);
  // 教室にいる、曲のある生徒の候補をすべて「かけられない」にしておく（112 の記録）
  const t = list.find((q) => q.id !== "teacher" && expected(q.id.slice(2), "rock"));
  const blk = candidates(t.id.slice(2));
  await page.evaluate((b) => { const o = {}; for (const v of b) o[v] = Date.now(); localStorage.setItem("yt.blocked.v1", JSON.stringify(o)); }, blk);
  expect(await page.evaluate((b) => b.every((v) => window.Office.ytBlocked(v)), blk), "かけられない曲として覚えている").toBe(true);
  await openTag(page, testInfo, t);
  await expect(page.locator("#school-overlay .name-tag .tag-listen")).toHaveCount(0);
  // ほかの人には出る
  const u = list.find((q) => q.id !== "teacher" && q.id !== t.id && expected(q.id.slice(2), "rock", blk));
  await openTag(page, testInfo, u);
  await expect(page.locator("#school-overlay .name-tag .tag-listen")).toHaveCount(1);
});

test("名札（114）: いちばん長い名前と曲名でも、名札とプレーヤーがはみ出さず、押せる物は44以上", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await useFakeYT(page, { dur: 600 });
  await toRock(page);
  const list = await people(page);
  // 教室でいちばん長い名前の、曲のある人（画面の中に収まるか）
  let t = list.find((q) => q.id !== "teacher" && expected(q.id.slice(2), "rock")), longest = 0;
  for (const q of list) {
    if (q.id === "teacher" || !expected(q.id.slice(2), "rock")) continue;
    await openTag(page, testInfo, q);
    const n = (await page.locator("#school-overlay .name-tag b").textContent()).length;
    const inside = await page.evaluate(() => { const r = document.querySelector("#school-overlay .name-tag").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 0.5 && r.top >= 0 && r.bottom <= innerHeight + 0.5; });
    expect(inside, `${q.id}: 名札が画面の中`).toBe(true);
    if (n > longest) { longest = n; t = q; }
  }
  await openTag(page, testInfo, t);
  // それより長い名前を入れても、名札の中で折り返して、ボタンがはみ出さない
  await page.evaluate(() => { const b = document.querySelector("#school-overlay .name-tag b"); b.textContent = "The Extremely Long Named Orchestra and Their Friends From Everywhere"; });
  await page.waitForTimeout(400);
  const tagBad = await page.evaluate(() => {
    const g = document.querySelector("#school-overlay .name-tag"), r = g.getBoundingClientRect(), out = [];
    for (const e of g.querySelectorAll("b, small, button:not(.close-x)")) { const a = e.getBoundingClientRect(); if (a.right > r.right + 0.5 || a.left < r.left - 0.5 || e.scrollWidth - e.clientWidth > 1) out.push(`${e.textContent.slice(0, 8)} がはみ出す`); }
    for (const e of g.querySelectorAll(".tag-listen")) if (e.getBoundingClientRect().height < 44 || e.getBoundingClientRect().width < 44) out.push("▶ 1曲聴く が小さい");
    return out;
  });
  expect(tagBad, "名札").toEqual([]);
  await tapLoc(page, testInfo, page.locator("#school-overlay .name-tag .tag-listen"));
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  // いちばん長い曲名と知らせを両方出して、スマホの大きさでもプレーヤーの中に収まるか
  await page.evaluate(() => {
    document.querySelector("#rp-dock .rp-song").textContent = "♪ The Extremely Long Named Orchestra and Their Friends — とても長い名前の曲の2009年リマスター版のライブ録音（完全版）";
    document.querySelector("#rp-dock .rp-msg").textContent = "この曲はここではかけられませんでした";
  });
  await page.waitForTimeout(300);
  const bad = await page.evaluate(() => {
    const d = document.querySelector("#rp-dock").getBoundingClientRect(), out = [];
    if (d.bottom > innerHeight + 0.5 || d.right > innerWidth + 0.5) out.push("プレーヤーが画面からはみ出す");
    const R = [...document.querySelectorAll("#rp-dock .rp-song, #rp-dock .rp-msg, #rp-dock .rp-btns button")].filter((e) => e.getClientRects().length).map((e) => [e.textContent.slice(0, 8), e.getBoundingClientRect(), e.scrollWidth - e.clientWidth]);
    R.forEach(([n, a, over], i) => {
      if (a.bottom > d.bottom + 0.5 || a.right > d.right + 0.5 || over > 1) out.push(`${n} がはみ出す`);
      if (/^(止める|続ける|閉じる)/.test(n) && (a.height < 44 || a.width < 44)) out.push(`${n} が小さい`);
      for (const [m, b] of R.slice(i + 1)) if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5) out.push(`${n} と ${m} が重なる`);
    });
    return out;
  });
  expect(bad, "プレーヤー").toEqual([]);
});
