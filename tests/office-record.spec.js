// 指示書 094 の確認: 校長とレコードを聴く。曲の前半だけ、ぽつりぽつり話し、後半は黙って聴く。
// 本物の YouTube にはつながず、決まった返事をする偽物のプレーヤー（tests/fake-yt.js）で、曲の時間を早送りして確かめる
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const DATA = path.join(__dirname, "..", "docs", "data");
const S = JSON.parse(fs.readFileSync(path.join(DATA, "principal_stories.json"), "utf8"));
const M1 = JSON.parse(fs.readFileSync(path.join(DATA, "mystery.json"), "utf8"));
const albumKey = (a) => `${a.artist_id || a.artist}::${a.title}`;
const { allSongs, routeSongs } = require("./fake-songs"); // どの盤もかけられることにした、確認用の曲の番号
const withSong = S.talks.flatMap((t) => t.albums || []);

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const solvedM1 = { started: true, have: [], used: [], docs: [], solved: Object.fromEntries(Object.keys(M1.puzzles).map((k) => [k, true])), placed: [], frames: null, hints: {}, doneAt: "2026-12-30", lastSay: "", notes: [], noteSeen: 0 };
// fake: 偽物のプレーヤーの決めごと（{ dur, autoplay, error }）。speed: 校長室と曲の時間の早送り
async function seed(page, { speed = 0, fake = {}, songs = allSongs() } = {}) {
  await routeSongs(page, songs);
  return page.addInitScript(([sp, fk, m1]) => {
    try {
      if (sp) window.__officeSpeed = sp;
      window.__fakeYT = fk;
      if (sessionStorage.getItem("o094")) return;
      sessionStorage.setItem("o094", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
      localStorage.setItem("mystery.v1", JSON.stringify(m1));
      localStorage.setItem("principal.v1", JSON.stringify({ thanked: true }));
    } catch (_) { /* よい */ }
  }, [speed, fake, solvedM1]);
}
const st = (page) => page.evaluate(() => window.Office && window.Office._state());
const song = (page) => page.evaluate(() => window.Office._song());
const done = (page) => page.evaluate(() => window.Office._done());
const hist = (page) => page.evaluate(() => window.Office._history());
async function enter(page) {
  await page.goto("index.html#/office/");
  await expect(page.locator("#office")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => ((await st(page)) || {}).beat, { timeout: 15_000 }).toBeTruthy();
}
// 1曲分の記録を調べる: 話し始めは曲の半分より前、最初は10秒黙る、吹き出しのあいだは6秒以上文字がない
function checkSong(d) {
  const show = d.log.filter((e) => e.ev === "show"), hide = d.log.filter((e) => e.ev === "hide");
  const half = d.dur / 2;
  const late = show.filter((e) => e.at >= half);
  const gaps = [];
  for (const h of hide) { const n = show.find((e) => e.w > h.w); if (n) gaps.push(n.at - h.at); }
  return { show: show.length, first: show.length ? show[0].at : null, lastStart: show.length ? show[show.length - 1].at : null, late: late.length, gaps, end: d.log.find((e) => e.ev === "end") };
}

test("レコード（094）: 180秒の曲で、話し始めはすべて90秒より前。初めの10秒は黙り、吹き出しのあいだに6秒以上文字のない間。終わるまで次の話は始まらず、終わったら先へ", async ({ page }) => {
  test.setTimeout(120_000);
  await seed(page, { speed: 20, fake: { dur: 180 } });
  await enter(page);
  // 1番目の話の1枚目を聴き終え、そのあとへ進むまで
  await expect.poll(async () => (await done(page)).length, { timeout: 60_000 }).toBeGreaterThanOrEqual(1);
  await expect.poll(async () => { const e = (await done(page))[0].log.find((x) => x.ev === "end").w; return (await hist(page)).filter((x) => x.w > e).length; }, { timeout: 30_000 }).toBeGreaterThan(0);
  const d = (await done(page))[0];
  const c = checkSong(d);
  console.log(`REC094 180秒の曲: 話した数=${c.show} 最初=${c.first}秒 最後に話し始めた=${c.lastStart}秒 あいだ=${c.gaps.map((g) => g.toFixed(1)).join(",")}秒`);
  expect(d.dur).toBe(180);
  expect(c.show, "曲の前半に何か話す").toBeGreaterThan(0);
  expect(c.first, "初めの10秒は黙っている").toBeGreaterThanOrEqual(10);
  expect(c.lastStart, "最後に話し始めたのは90秒より前").toBeLessThan(90);
  expect(c.late, "90秒からあとに話し始めた吹き出し").toBe(0);
  for (const g of c.gaps) expect(g, "吹き出しのあいだの、文字のない秒数").toBeGreaterThanOrEqual(6);
  // 曲のあいだに出た吹き出しは、曲を聴きながら話すものだけ。曲が終わってから次の話へ
  const H = await hist(page);
  const play = H.findIndex((b) => b.text.endsWith("をかけますね。"));
  const endW = c.end.w;
  const during = H.slice(play + 1).filter((b) => b.w < endW);
  expect(during.every((b) => b.listen), "曲のあいだに、次の話が始まっていない").toBe(true);
  const after = H.filter((b) => b.w > endW);
  expect(after.length, "曲が終わったら先へ進む").toBeGreaterThan(0);
  expect(after[0].w - endW, "針を上げて少しおいてから").toBeGreaterThanOrEqual(3000 / 20 - 30);
});

test("レコード（094）: 早送りは1回で30秒。押していって終わりまで来たら、次へ進む。半分をこえたら話はそこでやめる", async ({ page }) => {
  test.setTimeout(90_000);
  await seed(page, { speed: 1, fake: { dur: 180 } });
  await enter(page);
  const k = albumKey(withSong[0]);
  await page.evaluate((x) => window.Office._play(x), k);
  await expect.poll(async () => ((await song(page)) || {}).phase, { timeout: 15_000 }).toBe("play");
  await expect.poll(async () => (await page.evaluate(() => window.__fakeYTPlayer.state())), { timeout: 10_000 }).toBe("playing");
  const t0 = await page.evaluate(() => window.__fakeYTPlayer.time());
  await page.locator("#office .ofc-ff").click();
  const t1 = await page.evaluate(() => window.__fakeYTPlayer.time());
  console.log(`REC094 早送り: ${t0.toFixed(1)}秒 → ${t1.toFixed(1)}秒`);
  expect(t1 - t0, "1回で30秒").toBeGreaterThanOrEqual(29.5);
  expect(t1 - t0).toBeLessThan(31.5);
  // 半分をこえるところまで送ると、吹き出しは消え、そのあとは話さない
  await page.locator("#office .ofc-ff").click();
  await page.locator("#office .ofc-ff").click();
  const s = await song(page);
  expect(s.at, "半分をこえた").toBeGreaterThanOrEqual(90);
  await expect(page.locator("#office .ofc-text")).toHaveText("");
  const n = (await song(page)).log.filter((e) => e.ev === "show").length;
  await page.waitForTimeout(1500);
  expect((await song(page)).log.filter((e) => e.ev === "show").length, "半分のあとは話し始めない").toBe(n);
  // 残り時間と進みの線
  await expect(page.locator("#office .ofc-s-time")).toContainText("残り");
  // 終わりまで送ると、次へ
  const before = (await hist(page)).length;
  for (let i = 0; i < 4; i++) { if (!(await song(page)) || (await song(page)).phase !== "play") break; await page.locator("#office .ofc-ff").click(); }
  await expect.poll(async () => (await done(page)).length).toBe(1);
  await expect.poll(async () => await song(page), { timeout: 10_000 }).toBeNull();
  await expect.poll(async () => (await hist(page)).length, { timeout: 10_000 }).toBeGreaterThan(before);
});

test("レコード（094）: 「次の曲へ」で今の曲を終えて先へ。押しつづけると早送りが続く", async ({ page }) => {
  test.setTimeout(90_000);
  await seed(page, { speed: 1, fake: { dur: 600 } });
  await enter(page);
  await page.evaluate((x) => window.Office._play(x), albumKey(withSong[0]));
  await expect.poll(async () => (await page.evaluate(() => window.__fakeYTPlayer && window.__fakeYTPlayer.state())), { timeout: 15_000 }).toBe("playing");
  // 押しつづける（およそ1.5秒）
  const b = await page.locator("#office .ofc-ff").boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1500);
  await page.mouse.up();
  const t = await page.evaluate(() => window.__fakeYTPlayer.time());
  console.log(`REC094 押しつづけた早送り: ${t.toFixed(1)}秒`);
  expect(t, "押しつづけると何回も進む").toBeGreaterThanOrEqual(90);
  await page.locator("#office .ofc-nextsong").click();
  await expect.poll(async () => await song(page), { timeout: 10_000 }).toBeNull();
  expect((await done(page)).length).toBe(1);
});

test("レコード（094）: 止める・プレーヤーの一時停止・読みこみ（広告の間も）で、話も止まる。続けると曲も話も戻る", async ({ page }) => {
  test.setTimeout(90_000);
  await seed(page, { speed: 10, fake: { dur: 180 } });
  await enter(page);
  await page.evaluate((x) => window.Office._play(x), albumKey(withSong[0]));
  // 話し始めるまで
  await expect.poll(async () => ((await song(page)) || { log: [] }).log.filter((e) => e.ev === "show").length, { timeout: 30_000 }).toBeGreaterThan(0);
  const frozen = async (what) => {
    const a = await song(page), ta = await page.locator("#office .ofc-text").textContent();
    await page.waitForTimeout(1200);
    const b = await song(page), tb = await page.locator("#office .ofc-text").textContent();
    expect(b.log.length, `${what}: 吹き出しが進まない`).toBe(a.log.length);
    expect(tb, `${what}: 文字が進まない`).toBe(ta);
    return b;
  };
  // 読みこみ・広告の間（プレーヤーが「読みこみ中」）
  await page.evaluate(() => { window.__fakeYTForce = "buffering"; });
  await frozen("読みこみ中");
  await page.evaluate(() => { window.__fakeYTForce = "paused"; });
  await frozen("プレーヤーの一時停止");
  await page.evaluate(() => { window.__fakeYTForce = ""; });
  // 「止める」: 曲も止まる
  await page.locator("#office .ofc-pause").click();
  await expect.poll(() => page.evaluate(() => window.__fakeYTPlayer.state())).toBe("paused");
  const s = await frozen("止める");
  await page.waitForTimeout(500);
  expect((await song(page)).at, "曲の位置も止まる").toBeCloseTo(s.at, 1);
  await page.locator("#office .ofc-pause").click();
  await expect.poll(() => page.evaluate(() => window.__fakeYTPlayer.state())).toBe("playing");
  await expect.poll(async () => (await song(page)).at, { timeout: 10_000 }).toBeGreaterThan(s.at + 1);
});

test("レコード（094）: 一度も鳴らないまま読みこみ中が1分つづくと、再生できなかったことにして先へ進む（広告より長い）", async ({ page }) => {
  test.setTimeout(60_000);
  await seed(page, { speed: 30, fake: { dur: 180 } });
  await enter(page);
  await page.evaluate(() => { window.__fakeYTForce = "buffering"; });
  await page.evaluate((x) => window.Office._play(x), albumKey(withSong[0]));
  await expect.poll(async () => ((await song(page)) || {}).phase, { timeout: 15_000 }).toBe("play");
  // 30倍の早送りで、50秒ぶん（およそ1.7秒）はまだ待つ
  await page.waitForTimeout(1200);
  expect(await song(page), "1分より前は待つ").not.toBeNull();
  await expect.poll(async () => await song(page), { timeout: 10_000 }).toBeNull();
  expect((await done(page)).length, "曲は聴き終えていない").toBe(0);
  await page.evaluate(() => { window.__fakeYTForce = ""; });
});

test("レコード（094）: 端末が自動の再生を止めたときは「レコードをかける」が1つだけ出て、押すと鳴る。2曲目からは押さなくても鳴る", async ({ page }) => {
  test.setTimeout(90_000);
  await seed(page, { speed: 1, fake: { dur: 180, autoplay: false } });
  await enter(page);
  await page.evaluate((x) => window.Office._play(x), albumKey(withSong[0]));
  const btn = page.locator("#office .ofc-record");
  await expect(btn).toBeVisible({ timeout: 10_000 });
  await expect(btn).toHaveCount(1);
  await expect(btn).toHaveText("レコードをかける");
  expect(await page.evaluate(() => window.__fakeYTPlayer.state())).toBe("unstarted");
  await btn.click();
  await expect.poll(() => page.evaluate(() => window.__fakeYTPlayer.state())).toBe("playing");
  await expect(btn).toBeHidden();
  const plays = await page.evaluate(() => window.__fakeYTPlays || 0);
  // 2曲目: 同じプレーヤーに読ませるので、押さなくても鳴る
  await page.locator("#office .ofc-nextsong").click();
  await expect.poll(async () => await song(page), { timeout: 10_000 }).toBeNull();
  await page.evaluate((x) => window.Office._play(x), albumKey(withSong[1]));
  await expect.poll(async () => ((await song(page)) || {}).phase, { timeout: 15_000 }).toBe("play");
  await expect.poll(() => page.evaluate(() => window.__fakeYTPlayer.state()), { timeout: 10_000 }).toBe("playing");
  await page.waitForTimeout(3000);
  await expect(btn, "2曲目は押さなくてよい").toBeHidden();
  expect(await page.evaluate(() => window.__fakeYTPlays || 0), "2曲目で押していない").toBe(plays);
  expect(await page.evaluate(() => (window.__fakeYTLoads || []).length), "同じプレーヤーに2曲を読ませた").toBe(2);
});

test("校長が選ぶのは、その場でかけられる盤だけ。かけられる盤のない話は出ず、棚にも、かけられない盤は出ない", async ({ page }) => {
  test.setTimeout(120_000);
  // 3つの話の1枚ずつだけがかけられる（1番目の話はかけられない）
  const some = S.talks.filter((t) => (t.albums || []).length >= 2).slice(2, 5).map((t) => t.albums[1]);
  const keys = some.map(albumKey), all = allSongs();
  await seed(page, { speed: 40, fake: { dur: 60 }, songs: Object.fromEntries(keys.map((k) => [k, all[k]])) });
  await page.addInitScript((k) => { if (!localStorage.getItem("office.v1")) localStorage.setItem("office.v1", JSON.stringify({ shown: [{ k, at: 1 }], visits: 1 })); }, albumKey(S.talks[0].albums[0]));
  await enter(page);
  await expect.poll(async () => new Set((await done(page)).map((d) => d.album)).size, { timeout: 90_000 }).toBe(3);
  const H = await hist(page);
  expect([...new Set(H.map((b) => b.album).filter(Boolean))].sort()).toEqual(keys.slice().sort());
  expect(H.some((b) => b.talk === S.talks[0].id), "かけられる盤のない話").toBe(false);
  await page.locator("#office .ofc-shelf-hit").click();
  const items = page.locator("#office .ofc-shelf-item");
  await expect(items).toHaveCount(3);
  await expect(items.locator(".ofc-listen")).toHaveCount(3);
});

test("レコード（094）: かからなかった盤は、一言だけ言って別の盤へ。その盤はもう選ばない。曲の番号が1つもなくても、話だけで進む", async ({ page }) => {
  test.setTimeout(120_000);
  await seed(page, { speed: 40, fake: { dur: 60, error: true } });
  await enter(page);
  await expect.poll(async () => (await hist(page)).some((b) => b.text.includes("今日はうまくかからないようです")), { timeout: 60_000 }).toBe(true);
  await page.evaluate(() => { window.__fakeYT = { dur: 60 }; });
  await expect.poll(async () => (await done(page)).length, { timeout: 60_000 }).toBeGreaterThanOrEqual(2);
  const H = await hist(page), i = H.findIndex((b) => b.text.includes("今日はうまくかからないようです"));
  const bad = H.slice(0, i).map((b) => b.album).filter(Boolean).pop();
  expect(H.slice(i + 1).some((b) => b.album === bad), "かからなかった盤を、また選ばない").toBe(false);
});

test("レコード（094）: かけられる盤が1つもないときは、盤の話をせず、話だけで先へ進む", async ({ page }) => {
  test.setTimeout(90_000);
  await seed(page, { speed: 40, songs: {} });
  await enter(page);
  await expect.poll(async () => new Set((await hist(page)).map((b) => b.talk).filter(Boolean)).size, { timeout: 60_000 }).toBeGreaterThanOrEqual(3);
  const H = await hist(page);
  expect(H.filter((b) => b.album || b.text.includes("をかけますね"))).toEqual([]);
});

test("音量（PC）: 札に消えないつまみがあり、動かすとプレーヤーの音量が変わる。入り直しても残る。スマホには出さない", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  await seed(page, { fake: { dur: 180 } });
  await enter(page);
  await page.evaluate((x) => window.Office._play(x), albumKey(withSong[0]));
  await expect(page.locator("#office .ofc-song")).toBeVisible({ timeout: 15_000 });
  const vol = page.locator("#office .ofc-vol input");
  if (testInfo.project.name.startsWith("スマホ")) { await expect(vol).toBeHidden(); return; }
  await expect(vol).toBeVisible();
  const b = await vol.boundingBox();
  expect(b.height, "つまみの押せる高さ").toBeGreaterThanOrEqual(32);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.waitForTimeout(4000); // 上にカーソルを置いたままでも消えない
  await expect(vol).toBeVisible();
  await vol.click({ position: { x: b.width * 0.25, y: b.height / 2 } });
  const v = await page.evaluate(() => window.__fakeYTVol);
  expect(v).toBeGreaterThan(10);
  expect(v).toBeLessThan(40);
  await page.reload();
  await enter(page);
  expect(await page.evaluate(() => window.Office._mem().vol)).toBe(v);
});

test("レコード（094）: 校長室では、別のページやアプリへ移るボタンがない（出典のリンクだけ）。棚の「ここでかける」は部屋で鳴る", async ({ page }) => {
  test.setTimeout(90_000);
  await seed(page, { speed: 30, fake: { dur: 60 } });
  await page.addInitScript(() => { window.__opened = []; const o = window.open; window.open = (...a) => { window.__opened.push(String(a[0])); return null; }; void o; });
  let popups = 0;
  page.on("popup", () => { popups += 1; });
  await enter(page);
  await expect.poll(async () => new Set((await hist(page)).map((b) => b.album).filter(Boolean)).size, { timeout: 60_000 }).toBeGreaterThanOrEqual(3);
  await page.locator("#office .ofc-pause").click();
  // 札と棚にあるリンク: 名言の出典だけ
  await page.locator("#office .ofc-shelf-hit").click();
  await expect(page.locator("#office .ofc-shelf")).toBeVisible();
  const links = await page.evaluate(() => [...document.querySelectorAll("#office a[href]")].filter((a) => !a.classList.contains("ofc-q-src")).map((a) => `${a.className} ${a.getAttribute("href")}`));
  expect(links, "出典のほかのリンク").toEqual([]);
  const bad = await page.evaluate(() => [...document.querySelectorAll("#office button")].map((b) => b.textContent.trim()).filter((t) => /聴く ↗|Spotify|YouTube|黒板で見る|開く/.test(t)));
  expect(bad, "別のページへ移るボタン").toEqual([]);
  // 棚の「ここでかける」を押すと、部屋でその曲が鳴る（ページは変わらない）
  const url = page.url();
  const item = page.locator("#office .ofc-shelf-item").filter({ has: page.locator(".ofc-listen") }).first();
  await expect(item).toBeVisible();
  const k = await item.getAttribute("data-album");
  await item.locator(".ofc-listen").click();
  await expect(page.locator("#office .ofc-shelf")).toBeHidden();
  await page.locator("#office .ofc-pause").click();
  await expect.poll(async () => ((await song(page)) || {}).album, { timeout: 15_000 }).toBe(k);
  expect(page.url(), "ページは変わらない").toBe(url);
  expect(popups, "別の窓は開かない").toBe(0);
  expect(await page.evaluate(() => window.__opened), "window.open は呼ばない").toEqual([]);
  // 部屋を出ると曲は止まる（30倍の速さでは、60秒の曲が2秒で終わるので、出る前に鳴り終わっていることもある。鳴りつづけていなければよい）
  await page.locator("#office .ofc-back").click();
  await expect.poll(() => page.evaluate(() => window.__fakeYTPlayer.state()), { timeout: 10_000 }).toMatch(/^(paused|ended)$/);
});

test("レコード（094）: 校長室に Spotify の札は出さない。曲は youtube-nocookie で読む（本物を読むときの決まり）", async ({ page }) => {
  test.setTimeout(60_000);
  // プレーヤーを作る所は図書室と共通の docs/ytplayer.js（指示書 099）
  const src = fs.readFileSync(path.join(__dirname, "..", "docs", "office.js"), "utf8");
  const yt = fs.readFileSync(path.join(__dirname, "..", "docs", "ytplayer.js"), "utf8");
  expect(yt).toContain("https://www.youtube-nocookie.com");
  expect(src + yt).not.toMatch(/open\.spotify\.com|principal_jackets/);
  await seed(page, { speed: 30, fake: { dur: 60 } });
  await enter(page);
  await expect.poll(async () => new Set((await hist(page)).map((b) => b.album).filter(Boolean)).size, { timeout: 60_000 }).toBeGreaterThanOrEqual(2);
  await expect(page.locator("#office iframe[src*='spotify']")).toHaveCount(0);
});
