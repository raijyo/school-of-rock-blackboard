// 指示書 111 の確認: スマホで曲をかけている間の教室の大きさ・ボタンの並び・一覧。偽物の YouTube のプレーヤー（tests/fake-yt.js）で確かめる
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
async function playFirst(page, testInfo) {
  await openList(page, testInfo);
  await tap(page, testInfo, page.locator(".playlist-listen").first());
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
}
// 教室の物どうし・プレーヤーとの重なりを調べる。押せる物は44以上か
const layout = (page) => page.evaluate(() => {
  const shown = (e) => !e.closest("[hidden]") && e.getClientRects().length && getComputedStyle(e).visibility !== "hidden" && getComputedStyle(e).display !== "none";
  const box = (e) => e.getBoundingClientRect();
  const name = (e) => `${String(e.className || e.id).split(" ")[0]}「${e.textContent.trim().slice(0, 10)}」`;
  const over = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  const btnSel = "#mini-map, #items-open, .mys-note-open, #school-overlay .tap-help, .school-skip, .school-back";
  const btns = [...document.querySelectorAll(btnSel)].filter(shown);
  const marks = [...document.querySelectorAll(".school-sign, .seat-face:not([hidden]), .seat-name, .board-name, .board-title, .row-era, .speech:not([hidden])")].filter(shown);
  const dock = document.getElementById("rp-dock");
  const hits = [];
  const things = [...btns, ...marks];
  for (let i = 0; i < things.length; i++) for (let j = i + 1; j < things.length; j++) {
    const a = things[i], b = things[j];
    if (!btns.includes(a) && !btns.includes(b)) continue; // 顔と名札どうしは、今までの確認が見ている
    if (over(box(a), box(b))) hits.push(`${name(a)} × ${name(b)}`);
  }
  if (dock) for (const e of things) if (over(box(e), box(dock))) hits.push(`${name(e)} × プレーヤー`);
  const small = btns.filter((e) => box(e).height < 43.5 || box(e).width < 43.5).map((e) => `${name(e)} ${Math.round(box(e).width)}×${Math.round(box(e).height)}`);
  const sch = document.getElementById("school").getBoundingClientRect();
  const faces = [...document.querySelectorAll(".seat-face:not([hidden]), .seat-name")].filter(shown).map(box);
  const outside = faces.filter((r) => r.top < sch.top - 1 || r.bottom > sch.bottom + 1 || r.left < -1 || r.right > innerWidth + 1).length;
  const yt = dock && dock.querySelector(".rp-yt").getBoundingClientRect();
  return { hits, small, outside, faces: faces.length, yt: yt ? [Math.round(yt.width), Math.round(yt.height)] : null };
});

// しばらく見張って、吹き出しもボタンやプレーヤーにかからないこと
async function watch(page) {
  const all = [];
  for (let i = 0; i < 20; i++) { const L = await layout(page); all.push(...L.hits); await page.waitForTimeout(500); }
  return [...new Set(all)];
}

test.describe("360×740", () => {
  test.use({ viewport: { width: 360, height: 740 } });
  test("曲をかけている間、教室の絵の幅は240以上。顔・名札・ボタン・プレーヤーが重ならず、下の行のボタンは44以上", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "スマホ");
    test.setTimeout(90_000);
    await useFakeYT(page, { dur: 600 });
    await toRock(page, testInfo);
    const before = (await dbg(page)).room;
    await playFirst(page, testInfo);
    await tap(page, testInfo, page.locator(".playlist-close"));
    await page.waitForTimeout(1500);
    const d = (await dbg(page)).room;
    expect(d.w, "教室の絵の幅").toBeGreaterThanOrEqual(240);
    const L = await layout(page);
    expect(L.faces, "顔と名札が出ている").toBeGreaterThan(20);
    expect(L.hits, "重なる物").toEqual([]);
    expect(L.small, "44より小さいボタン").toEqual([]);
    expect(L.outside, "教室の外にはみ出た顔と名札").toBe(0);
    expect(L.yt, "映像の大きさ").toEqual([200, 200]);
    expect(await watch(page), "しばらくの間に重なった物").toEqual([]);
    // 教室を出ても止まらず、プレーヤーが小さくなる（指示書 122）。「×」で止めて、教室に戻ると、元の大きさ
    await tap(page, testInfo, page.locator(".school-back"));
    await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("corridor");
    await expect(page.locator("#rp-dock.mini")).toBeVisible();
    await tap(page, testInfo, page.locator("#rp-dock .rp-x"));
    await expect(page.locator("#rp-dock")).toHaveCount(0);
    await page.waitForTimeout(600);
    await tap(page, testInfo, page.locator(".plate-label").first());
    await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("classroom");
    await page.waitForTimeout(800);
    expect((await dbg(page)).room, "元の大きさ").toEqual(before);
  });

  test("一覧は、曲をかけている間も3曲以上が一度に見え、「✕」がいつも押せる。1曲分は題と説明が横いっぱい、ボタンはその下", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "スマホ");
    test.setTimeout(90_000);
    await useFakeYT(page, { dur: 600 });
    await toRock(page, testInfo);
    await playFirst(page, testInfo);
    await page.waitForTimeout(800);
    const look = () => page.evaluate(() => {
      const L = document.querySelector(".playlist-list").getBoundingClientRect();
      const lis = [...document.querySelectorAll(".playlist-list > li")];
      const full = lis.filter((e) => { const r = e.getBoundingClientRect(); return r.top >= L.top - 1 && r.bottom <= L.bottom + 1; }).length;
      const c = document.querySelector(".playlist-close"), cr = c.getBoundingClientRect();
      const top = document.elementFromPoint(cr.left + cr.width / 2, cr.top + cr.height / 2);
      const li = lis[0], d = li.querySelector(".playlist-details").getBoundingClientRect(), b = li.querySelector(".playlist-listen").getBoundingClientRect(), y = li.querySelector(".playlist-yt").getBoundingClientRect();
      const dock = document.getElementById("rp-dock").getBoundingClientRect(), win = document.querySelector(".playlist-window").getBoundingClientRect();
      return { full, closeOk: !!top && (top === c || c.contains(top)) && cr.top >= 0 && cr.bottom <= innerHeight, wide: d.width / li.getBoundingClientRect().width, below: b.top >= d.bottom - 1 && y.top >= d.bottom - 1, btn: [Math.round(b.height), Math.round(y.height)], overDock: win.bottom > dock.top + 1 };
    });
    let r = await look();
    expect(r.full, "一度に見える曲").toBeGreaterThanOrEqual(3);
    expect(r.closeOk, "「✕」が押せる").toBe(true);
    expect(r.wide, "題と説明の幅").toBeGreaterThan(0.95);
    expect(r.below, "ボタンは題と説明の下").toBe(true);
    expect(Math.min(...r.btn), "ボタンの高さ").toBeGreaterThanOrEqual(44);
    expect(r.overDock, "一覧がプレーヤーにかかる").toBe(false);
    // 下の方までたどっても「✕」は押せる
    await page.locator(".playlist-list").evaluate((e) => { e.scrollTop = e.scrollHeight; });
    await page.waitForTimeout(300);
    r = await look();
    expect(r.closeOk, "下までたどっても「✕」が押せる").toBe(true);
    await tap(page, testInfo, page.locator(".playlist-close"));
    await expect(page.locator(".playlist-window")).toHaveCount(0);
  });

  test("「?yterr」を付けて開いたときだけ、かけられなかった曲に番号を添える", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "スマホ");
    test.setTimeout(90_000);
    await useFakeYT(page, { dur: 600, bad: [rock[0].video_id] });
    await page.goto("index.html?yterr#/");
    await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
    await page.waitForTimeout(600);
    await tap(page, testInfo, page.locator(".plate-label").first());
    await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("classroom");
    await playFirst(page, testInfo);
    await expect(page.locator(".playlist-list > li").first().locator(".rp-m")).toHaveText(/^ここではかけられません（.+）$/);
  });
});

test.describe("360×640", () => {
  test.use({ viewport: { width: 360, height: 640 } });
  test("曲をかけている間も、重ならず、全部の席が見える", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "スマホ");
    test.setTimeout(90_000);
    await useFakeYT(page, { dur: 600 });
    await toRock(page, testInfo);
    await playFirst(page, testInfo);
    await tap(page, testInfo, page.locator(".playlist-close"));
    await page.waitForTimeout(1500);
    const L = await layout(page);
    expect(L.faces, "顔と名札が出ている").toBeGreaterThan(20);
    expect(L.hits, "重なる物").toEqual([]);
    expect(L.small, "44より小さいボタン").toEqual([]);
    expect(L.outside, "教室の外にはみ出た顔と名札").toBe(0);
    expect(L.yt, "映像の大きさ").toEqual([200, 200]);
    expect(await watch(page), "しばらくの間に重なった物").toEqual([]);
  });
});
