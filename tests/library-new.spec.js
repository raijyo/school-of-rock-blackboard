// 指示書 096 の確認: 図書室の「新しく入った本」の段と「新」の札、廊下の返却台に積む本。スマホ（360×740）と PC（1280×800）
// 入った日は docs/data/stories/index.json の added。仮の日付を書いた index.json を渡して、日をまたいで本が増える場合も見る
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const DATA = path.join(__dirname, "..", "docs", "data");
const INDEX = JSON.parse(fs.readFileSync(path.join(DATA, "stories", "index.json"), "utf8"));
const TEACHERS = JSON.parse(fs.readFileSync(path.join(DATA, "teachers.json"), "utf8"));

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("ln.test")) { localStorage.clear(); sessionStorage.setItem("ln.test", "1"); }
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

// 仮の入った日: keys の本を day に、ほかはすべて base に
function fakeIndex(days, base = "2026-12-20") {
  const people = {};
  for (const [k, x] of Object.entries(INDEX.people)) people[k] = { ...x, added: base };
  for (const [day, keys] of days) for (const k of keys) if (people[k]) people[k].added = day;
  return { ...INDEX, people };
}
async function routeIndex(page, idx) {
  await page.route(/\/data\/stories\/index\.json(\?.*)?$/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(idx) }));
}
async function openLib(page, hash = "#/library/") {
  await page.goto("about:blank"); // 同じ住所へは読み込み直さないので、いったん離れる（仮の index.json を読ませるため）
  await page.goto(`index.html${hash}`);
  await expect(page.locator("#library .lib-book").first()).toBeAttached({ timeout: 30_000 });
}
const newShelf = (page) => page.evaluate(() => [...document.querySelectorAll("#library .lib-newshelf .lib-book")].map((b) => ({ k: b.dataset.copy, isnew: b.classList.contains("isnew") })));
const shelfKeys = (page) => page.evaluate(() => [...document.querySelectorAll("#library .lib-shelf .lib-book[data-k]")].map((b) => b.dataset.k));

test("図書室（096）: 新しく入った本の段は、いちばん新しい日の本から順に多くて10冊。日をまたいで増えると入れ替わる。今までの段にも同じ本がある", async ({ page }) => {
  test.setTimeout(120_000);
  await openLib(page);
  const world = await shelfKeys(page);
  expect(world.length).toBeGreaterThan(14);
  // 1日目: 3冊が 12-30、4冊が 12-29
  const d1 = [["2026-12-30", world.slice(0, 3)], ["2026-12-29", world.slice(3, 7)]];
  await routeIndex(page, fakeIndex(d1));
  await openLib(page);
  let got = await newShelf(page);
  expect(got.map((b) => b.k).slice(0, 3).sort(), "いちばん新しい日の本が先").toEqual(world.slice(0, 3).sort());
  expect(got.map((b) => b.k).slice(3, 7).sort()).toEqual(world.slice(3, 7).sort());
  expect(got.length, "多くて10冊（足りない分は前の日の本）").toBe(10);
  // 今までの段にも同じ本がある（写し）。数は写しを数えない
  const shelves = await shelfKeys(page);
  for (const b of got) expect(shelves, `${b.k} は今までの段にもある`).toContain(b.k);
  await expect(page.locator("#library .lib-count")).toHaveText(`${world.length}冊`);
  // 2日目: 別の2冊が 12-31 に入った
  const d2 = [...d1, ["2026-12-31", world.slice(10, 12)]];
  await routeIndex(page, fakeIndex(d2));
  await openLib(page);
  got = await newShelf(page);
  expect(got.map((b) => b.k).slice(0, 2).sort(), "次の日に入った本が先頭に").toEqual(world.slice(10, 12).sort());
  expect(got.map((b) => b.k).slice(2, 5).sort()).toEqual(world.slice(0, 3).sort());
  expect(got.length).toBe(10);
  // 探しているときは出さない
  await page.locator("#library .lib-q").fill("zzzz");
  await expect(page.locator("#library .lib-newshelf")).toHaveCount(0);
});

test("図書室（096）: 世界と日本で、その学校の人だけが新しく入った本に出る", async ({ page }) => {
  for (const h of ["#/library/", "#/jp/library/"]) {
    await openLib(page, h);
    const mine = new Set(await shelfKeys(page));
    const got = await newShelf(page);
    expect(got.length, h).toBeGreaterThan(0);
    for (const b of got) expect(mine.has(b.k), `${h} ${b.k} はこの学校の本`).toBe(true);
  }
});

test("図書室（096）: 読むと「新」が消え、読み込み直しても消えたまま", async ({ page }) => {
  test.setTimeout(90_000);
  await openLib(page);
  const world = await shelfKeys(page);
  const k = world[0];
  await routeIndex(page, fakeIndex([["2026-12-31", [k]]]));
  await openLib(page);
  const first = (await newShelf(page))[0];
  expect(first.k).toBe(k);
  expect(first.isnew, "まだ読んでいない本に「新」").toBe(true);
  await expect(page.locator(`#library .lib-book[data-k="${k}"] .lib-new`)).toBeVisible();
  // 深く読む（10秒）
  await page.locator(`#library .lib-book[data-copy="${k}"]`).click();
  await page.locator("#library .lib-read").click();
  await expect(page.locator("#deep")).toBeVisible();
  await page.waitForTimeout(11_000);
  await page.locator("#deep .deep-close").click();
  await expect(page.locator("#library")).toBeVisible();
  await expect.poll(async () => (await newShelf(page))[0].isnew, { timeout: 5000 }).toBe(false);
  await page.reload();
  await expect(page.locator("#library .lib-book").first()).toBeAttached({ timeout: 30_000 });
  expect((await newShelf(page))[0].isnew, "読み込み直しても消えたまま").toBe(false);
  await expect(page.locator(`#library .lib-book[data-k="${k}"] .lib-new`)).toBeHidden();
});

test("廊下（096）: 前に図書室に来たあとに本が入ったら、図書室のドアの横の返却台に本を積む。図書室に入ると消える。廊下で読む量は1KBより多く増えない", async ({ page }) => {
  test.setTimeout(90_000);
  // teachers.json に足したのは、学校ごとのいちばん新しい日だけ
  expect(JSON.stringify({ stories_new: TEACHERS.stories_new }).length, "廊下が読む teachers.json に足した分").toBeLessThan(1024);
  expect(TEACHERS.stories_new.world, "世界の学校の日").toMatch(/^\d{4}-\d{2}-\d{2}$/);
  const dbg = () => page.evaluate(() => window.School && window.School._debug && window.School._debug());
  // まだ図書室に来たことがない: 積まない
  await page.goto("index.html#/");
  await expect.poll(async () => ((await dbg()) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  expect((await dbg()).libNew, "来たことがないときは積まない").toBe(false);
  // 前に来た日が、いちばん新しい日より前
  await page.evaluate(() => localStorage.setItem("library.seen.world", "2000-01-01"));
  await page.reload();
  await expect.poll(async () => ((await dbg()) || {}).libNew, { timeout: 30_000 }).toBe(true);
  // 図書室に入ると消える
  await page.evaluate(() => { location.hash = "#/library/"; });
  await expect(page.locator("#library .lib-book").first()).toBeAttached({ timeout: 30_000 });
  await page.evaluate(() => { location.hash = "#/"; });
  await expect.poll(async () => ((await dbg()) || {}).libNew, { timeout: 30_000 }).toBe(false);
  // 廊下を開くときは、本の索引を読まない
  const asked = [];
  page.on("request", (r) => asked.push(r.url()));
  await page.reload();
  await expect.poll(async () => ((await dbg()) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(1500);
  expect(asked.filter((u) => /stories\/index\.json/.test(u)), "廊下では本の索引を読まない").toEqual([]);
});
