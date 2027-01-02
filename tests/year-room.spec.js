// 指示書 127 の確認: その年の教室の絵。年の画面のいちばん上のドット絵の教室
// 7つの年の絵（スマホと PC）・人が1人の年とだれもいない年・帯を速く送っても1回の描き直しが0.1秒以内（CPU を4倍遅く）・
// 席の人を押すと名札（黒板へ・1曲聴く）・曲がかかっている間は機械が動き、その人が光る・押せる所の目印（人は →、物は !）・曲とアルバムの行の小さな顔
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const path = require("path");
const fs = require("fs");
const { mockDB } = require("./mock-db");
const { slowCPU } = require("./cpu-speed");

test.use({ trace: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (r) => r.abort());
  await page.addInitScript(() => {
    try {
      if (sessionStorage.getItem("yr127")) return;
      sessionStorage.setItem("yr127", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music", "tour", "year"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({ page }, testInfo) => {
  await page.close().catch(() => {});
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const room = (page) => page.evaluate(() => window.YearView._state().room);
const tap = (page, testInfo, loc) => (testInfo.project.name === "スマホ" ? loc.tap() : loc.click());
async function openYear(page, y, jp) {
  await page.goto(`index.html#${jp ? "/jp" : ""}/year/${y}`);
  await expect(page.locator("#year .yr-title")).toHaveText(`${y}年`, { timeout: 40_000 });
  await expect.poll(async () => (await room(page)).y, { timeout: 10_000 }).toBe(y);
}
const ERA = (y) => (y < 1950 ? "gramo" : y < 1970 ? "portable" : y < 1980 ? "stereo" : y < 1990 ? "boombox" : y < 2000 ? "cd" : y < 2010 ? "pc" : "phone");

test("年の教室（127）: 1950・1965・1975・1985・1995・2005・2015年の絵。席は大事な人から（スマホ8人・PC 14人）、年代の機械が変わる", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await mockDB(page);
  const dir = path.join(testInfo.outputDir, "..", "year-room-127");
  fs.mkdirSync(dir, { recursive: true });
  const max = testInfo.project.name === "PC" ? 14 : 8;
  for (const y of [1950, 1965, 1975, 1985, 1995, 2005, 2015]) {
    await openYear(page, y);
    const r = await room(page);
    const people = await page.evaluate((yy) => (window.YearView._index().Y.get(yy) || { people: [] }).people.map((n) => n.id), y);
    expect(r.seats, `${y}年: 席は大事な人から`).toEqual(people.slice(0, max));
    expect(r.era, `${y}年の機械`).toBe(ERA(y));
    expect(r.lay).toBe(testInfo.project.name === "PC" ? "wide" : "tall");
    await expect(page.locator("#year .yr-seat")).toHaveCount(Math.min(max, people.length));
    // 絵は画面の横からはみ出さない
    const b = await page.locator("#year .yr-room").boundingBox();
    expect(b.x >= 0 && b.x + b.width <= page.viewportSize().width + 0.5, `${y}年: 横にはみ出さない`).toBe(true);
    await page.waitForTimeout(300);
    await page.locator("#year .yr-roomwrap").screenshot({ path: path.join(dir, `${testInfo.project.name}-${y}.png`) });
    console.log(`YR127 ${testInfo.project.name} ${y}: 席 ${r.seats.length}人・${r.era}`);
  }
});

test("年の教室（127）: 人が1人の年と、だれもいない年でも絵がおかしくならない。日本の学校でも出る", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await mockDB(page);
  await openYear(page, 1971);
  const pick = await page.evaluate(() => {
    const ix = window.YearView._index(), one = [], none = [];
    for (let y = ix.min; y <= ix.max; y++) { const n = (ix.Y.get(y) || { people: [] }).people.length; if (n === 1) one.push(y); if (n === 0) none.push(y); }
    return { one: one.filter((y) => y >= 1900)[0] || one[0], none: none.filter((y) => y >= 1900)[0] || none[0] };
  });
  for (const [y, n] of [[pick.one, 1], [pick.none, 0]]) {
    expect(y, `${n}人の年`).toBeTruthy();
    await openYear(page, y);
    await expect(page.locator("#year .yr-seat")).toHaveCount(n);
    expect((await room(page)).seats.length).toBe(n);
    // 黒板に年が書いてある（絵が描かれている）
    const lit = await page.evaluate(() => { const c = document.querySelector("#year .yr-room-cv"); const g = c.getContext("2d"); const d = g.getImageData(0, 0, c.width, c.height).data; let k = 0; for (let i = 0; i < d.length; i += 16) if (d[i] > 235 && d[i + 1] > 230 && d[i + 2] > 215) k++; return k; });
    expect(lit, `${y}年: 黒板の字`).toBeGreaterThan(20);
    console.log(`YR127 ${n}人の年: ${y}`);
  }
  await openYear(page, 1985, true);
  const jp = await room(page);
  const G = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "graph.json"), "utf8"));
  const jpOf = new Map(G.nodes.map((n) => [n.id, !!n.jp]));
  expect(jp.seats.length).toBeGreaterThan(0);
  expect(jp.seats.filter((id) => !jpOf.get(id)), "日本の学校の人だけ").toEqual([]);
});

test("年の教室（127）: CPU を4倍遅くしても、帯をすばやく送る間の1回の描き直しが0.1秒以内。止まってから絵を描き直す", async ({ page }) => {
  test.setTimeout(150_000);
  await mockDB(page);
  await openYear(page, 1971);
  const cpu = await slowCPU(page);
  const ms = [], rms = [];
  for (let i = 0; i < 20; i++) {
    await page.locator("#year .yr-next").click();
    ms.push((await page.evaluate(() => window.YearView._state().ms)));
  }
  // 速く送っている間は、絵は前の年のまま（止まってから描く）
  await expect.poll(async () => (await room(page)).y, { timeout: 5_000 }).toBe(1991);
  const r = await room(page);
  rms.push(r.ms);
  for (const y of [1960, 1999, 2010]) { await page.locator(`#year .yr-strip button[data-y="${y}"]`).click(); await page.waitForTimeout(400); rms.push((await room(page)).ms); }
  console.log(`YR127 CPU×${cpu.rate}: 一覧の描き直し ${ms.map((x) => x.toFixed(1)).join("・")}ms / 絵 ${rms.map((x) => x.toFixed(1)).join("・")}ms（いちばん長い絵 ${(await room(page)).max.toFixed(1)}ms）`);
  for (const x of ms) expect(x, "一覧の1回の描き直し").toBeLessThanOrEqual(100);
  for (const x of rms) expect(x, "絵の1回の描き直し").toBeLessThanOrEqual(100);
  expect((await room(page)).max, "絵のいちばん長い描き直し").toBeLessThanOrEqual(100);
});

test("年の教室（127）: 席の人を押すと名札（黒板へ・1曲聴く）。曲がかかっている間は機械が動き、その人が光る。押せる所の目印は人が →、物が !", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await mockDB(page);
  await page.addInitScript(() => { window.__fakeYT = { dur: 600 }; });
  await openYear(page, 1971);
  // 目印: 人の数の → と、機械の !
  const seats = await page.locator("#year .yr-seat").count();
  await expect.poll(() => page.locator("#year .yr-room .tap-mark.go").count(), { timeout: 5_000 }).toBe(seats);
  await expect(page.locator("#year .yr-room .tap-mark.act")).toHaveCount(1);
  await tap(page, testInfo, page.locator("#year .yr-room > .tap-help"));
  await expect(page.locator("#year .yr-room .tap-mark.glow").first()).toBeVisible();
  await expect(page.locator("#year .yr-room .tap-tag").first()).toBeVisible();
  // 曲とアルバムの行に小さな顔
  expect(await page.locator("#year .yr-song .yr-go .mini-face").count()).toBe(await page.locator("#year .yr-song").count());
  expect(await page.locator("#year .yr-album .yr-go .mini-face").count()).toBe(await page.locator("#year .yr-album").count());
  // 曲のある人の席を押す
  await page.waitForTimeout(3200); // 「？」の光が消えるのを待つ
  let target = null;
  for (const b of await page.locator("#year .yr-seat").all()) {
    await tap(page, testInfo, b);
    await expect(page.locator("#year .yr-tag")).toBeVisible();
    await expect(page.locator("#year .yr-tag .yr-tag-go")).toHaveText("この人を中心に黒板を見る");
    if (await page.locator("#year .yr-tag .yr-tag-listen").count()) { target = await b.getAttribute("data-id"); break; }
    await page.waitForTimeout(300);
    if (await page.locator("#year .yr-tag .yr-tag-listen").count()) { target = await b.getAttribute("data-id"); break; }
    await page.locator("#year .yr-tag .pop-x").click();
  }
  expect(target, "曲のある人").toBeTruthy();
  // 名札は画面からはみ出さない
  const tb = await page.locator("#year .yr-tag").boundingBox();
  expect(tb.x >= 0 && tb.x + tb.width <= page.viewportSize().width + 0.5).toBe(true);
  const before = await page.evaluate(() => document.querySelector("#year .yr-room-cv").toDataURL());
  await tap(page, testInfo, page.locator("#year .yr-tag .yr-tag-listen"));
  await expect(page.locator("#year .yr-tag")).toHaveCount(0);
  await expect.poll(async () => (await room(page)).playing, { timeout: 15_000 }).toBe(target);
  await expect(page.locator("#year .yr-face.on, #year .yr-seat")).not.toHaveCount(0);
  // 機械が動く（絵が時間で変わる）
  const a = await page.evaluate(() => document.querySelector("#year .yr-room-cv").toDataURL());
  await page.waitForTimeout(700);
  const b2 = await page.evaluate(() => document.querySelector("#year .yr-room-cv").toDataURL());
  expect(a !== before, "その人が光る").toBe(true);
  expect(b2 !== a, "機械が動く").toBe(true);
  // 小さいプレーヤーは年の画面のまま（ほかへ移っていない）
  expect(await page.evaluate(() => location.hash)).toBe("#/year/1971");
  // 名札の「この人を中心に黒板を見る」で、その人の黒板へ。戻ると同じ年
  await tap(page, testInfo, page.locator(`#year .yr-seat[data-id="${target}"]`));
  await tap(page, testInfo, page.locator("#year .yr-tag .yr-tag-go"));
  await expect.poll(() => page.evaluate(() => decodeURIComponent(location.hash)), { timeout: 20_000 }).toContain(target);
  await page.goBack();
  await expect(page.locator("#year .yr-title")).toHaveText("1971年", { timeout: 20_000 });
});
