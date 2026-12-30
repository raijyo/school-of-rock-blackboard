// 指示書 080 の確認: 特別授業を先生20人分に備える。作りものの授業（tests の中だけ）で、両方の学校の職員室から開けるか、
// 途中の授業の枚数、「新しい授業」の印、長い日本語の題を確かめる。docs/data/lessons/ には何も足さない
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const DATA = path.join(__dirname, "..", "docs", "data");
const T = JSON.parse(fs.readFileSync(path.join(DATA, "teachers.json"), "utf8"));
const IDX = JSON.parse(fs.readFileSync(path.join(DATA, "lessons", "index.json"), "utf8"));
const BEATLES = "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d";
const TPL = JSON.parse(fs.readFileSync(path.join(DATA, "lessons", `${BEATLES}.json`), "utf8"));
const JP = T.jp.rock; // 日本の学校のロックの先生
const ONE = T.world.folk; // 世界の学校のフォークの先生（今は授業がない）

// 作りものの授業。n 枚、日本語の長い題
function fake(id, n, { partial = true, ja = "作りもの先生" } = {}) {
  const albums = Array.from({ length: n }, (_, i) => ({
    ...TPL.albums[i % TPL.albums.length],
    title: i % 3 === 0 ? `作りものの題 ${i + 1} ねむれない夜のための、とても長い名前のついたアルバム` : `Fake Album ${i + 1}`,
    title_ja: i % 3 === 0 ? `ねむれない夜のための、とても長い名前のついた作りもののアルバム その${i + 1}` : `作りもの ${i + 1}`,
    release: `${1990 + i}-0${(i % 9) + 1}-01`, spotify: "", deep: undefined,
  }));
  return { ...TPL, id, name: ja, ja, room: "rock", scope: `作りものの${n}枚`, albums, partial, summary: partial ? {} : TPL.summary };
}
async function serve(page, lessons) {
  const ids = [...IDX.ids, ...Object.keys(lessons)];
  const counts = { ...(IDX.counts || {}), ...Object.fromEntries(Object.entries(lessons).map(([k, v]) => [k, v().albums.length])) };
  await page.route("**/data/lessons/index.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ ids, counts }) }));
  for (const [id, make] of Object.entries(lessons)) {
    await page.route(`**/data/lessons/${id}.json*`, (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(make()) }));
  }
}

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (sessionStorage.getItem("l080")) return;
      sessionStorage.setItem("l080", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const staff = (page) => page.evaluate(() => (window.School && window.School._staff ? window.School._staff() : {}));
async function openStaff(page, hash) {
  await page.goto(`index.html${hash}`);
  await expect.poll(async () => (await staff(page)).scene, { timeout: 30_000 }).toBe("staff");
}
async function tapTeacher(page, id) {
  const s = await staff(page);
  const k = s.teachers.findIndex((t) => t.id === id);
  expect(k, `${id} が職員室にいる`).toBeGreaterThanOrEqual(0);
  await page.mouse.click(s.screen[k].x, s.screen[k].y);
  await expect(page.locator(".staff-menu")).toBeVisible();
}
async function shot(page, testInfo, name) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `${name}.png`), scale: "css" });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}
// 最後のまとめまで進み、どのページも横にはみ出さず、題が切れたり重なったりしない
async function walk(page, n) {
  await expect(page.locator("#lesson .lesson-chip")).toHaveCount(n + 1);
  for (let i = 0; i <= n; i++) {
    const o = await page.evaluate(() => {
      const c = document.querySelector("#lesson-card"), t = document.querySelector("#lesson-time");
      const chips = [...t.querySelectorAll(".lesson-chip")].map((e) => e.getBoundingClientRect());
      const over = chips.some((a, j) => chips.some((b, k) => k > j && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
      const h1 = document.querySelector("#lesson .lesson-album");
      return { sw: document.documentElement.scrollWidth, w: window.innerWidth, card: c.scrollWidth <= c.clientWidth + 1, over, tall: Math.max(...chips.map((r) => r.height)), h1: h1 ? h1.scrollWidth <= h1.clientWidth + 1 : true };
    });
    expect(o.sw, `${i}: 横にはみ出さない`).toBeLessThanOrEqual(o.w + 1);
    expect(o.card && o.h1, `${i}: 題が切れない`).toBe(true);
    expect(o.over, `${i}: 年表の札が重ならない`).toBe(false);
    expect(o.tall, `${i}: 長い題の札も高くなりすぎない`).toBeLessThan(140);
    if (i < n) await page.locator("#lesson-next").click();
  }
  await expect(page.locator("#lesson .lesson-chip.summary.on")).toBeVisible();
}

test("特別授業（080）: 日本の学校の職員室から、作りものの12枚の授業が開き、最後まで見られ、戻ると日本の学校の職員室に立つ", async ({ page }, testInfo) => {
  await serve(page, { [JP]: () => fake(JP, 12, { partial: false, ja: "作りもの日本の先生" }) });
  await openStaff(page, "#/jp/staff/");
  expect((await staff(page)).edition).toBe("jp");
  await tapTeacher(page, JP);
  await page.locator(".staff-menu .to-lesson").click();
  await expect(page.locator("#lesson")).toBeVisible({ timeout: 15_000 });
  expect(await page.evaluate(() => location.hash)).toMatch(/^#\/jp\/lesson\//);
  await expect(page.locator("#lesson-progress")).toBeHidden();
  await shot(page, testInfo, "080_日本の先生の授業");
  await walk(page, 12);
  await page.locator("#lesson-back").click();
  await expect.poll(async () => (await staff(page)).scene, { timeout: 15_000 }).toBe("staff");
  expect((await staff(page)).edition, "日本の学校の職員室に戻る").toBe("jp");
});

test("特別授業（080）: 世界の学校の職員室から、1枚だけの授業が開き、「いま1枚。続きは届きしだい」と出て、戻ると世界の職員室", async ({ page }, testInfo) => {
  await serve(page, { [ONE]: () => fake(ONE, 1) });
  await openStaff(page, "#/staff/");
  await tapTeacher(page, ONE);
  await page.locator(".staff-menu .to-lesson").click();
  await expect(page.locator("#lesson-progress")).toHaveText("いま1枚。続きは届きしだい", { timeout: 15_000 });
  await shot(page, testInfo, "080_1枚だけの授業");
  await walk(page, 1);
  await page.locator("#lesson-back").click();
  await expect.poll(async () => (await staff(page)).scene, { timeout: 15_000 }).toBe("staff");
  expect((await staff(page)).edition).toBe("world");
  // ビートルズの授業は、今までどおり（枚数の行は出ない）
  await page.goto(`index.html#/lesson/${BEATLES}`);
  await expect(page.locator(".lesson-album")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#lesson-progress")).toBeHidden();
  // ビートルズ・マイケル・ジャクソンの題は、今までどおり全部見える（「…」で切れない）
  for (const id of [BEATLES, "f27ec8db-af05-4f36-916e-3d57f91ecf5e"]) {
    await page.goto(`index.html#/lesson/${id}`);
    await expect(page.locator("#lesson .lesson-chip").first()).toBeVisible({ timeout: 30_000 });
    const cut = await page.evaluate(() => [...document.querySelectorAll(".lesson-chip-t")].filter((e) => e.scrollHeight > e.clientHeight + 1).map((e) => e.textContent));
    expect(cut, "題が切れていない").toEqual([]);
  }
});

test("特別授業（080）: 同じ人が両方の学校の先生でも、授業は1つで、どちらの職員室からも開く", async ({ page }) => {
  // 両方の学校にいる人（日本の人で、海外でも活動している人）を、作りもので両方の学校の先生にする
  const g = require("./graph-data").loadGraph();
  const jp = new Set(g.nodes.filter((n) => n.jp).map((n) => n.id));
  const linked = new Set(g.edges.filter((e) => jp.has(e.s) && jp.has(e.t)).flatMap((e) => [e.s, e.t]));
  const both = g.nodes.find((n) => n.jp && n.abroad && (linked.has(n.id) || n.asked) && !n.music_only && n.rooms && n.rooms.length);
  test.skip(!both, "両方の学校にいる人がいない");
  const room = both.rooms[0], t2 = JSON.parse(JSON.stringify(T));
  t2.world[room] = both.id; t2.jp[room] = both.id;
  await page.route("**/data/teachers.json*", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(t2) }));
  await serve(page, { [both.id]: () => fake(both.id, 4, { ja: "両方の学校の先生" }) });
  const got = [];
  page.on("request", (q) => { if (q.url().includes(`/data/lessons/${both.id}.json`)) got.push(q.url()); });
  for (const hash of ["#/staff/", "#/jp/staff/"]) {
    await openStaff(page, hash);
    await tapTeacher(page, both.id);
    await page.locator(".staff-menu .to-lesson").click();
    await expect(page.locator("#lesson-title")).toContainText("両方の学校の先生", { timeout: 15_000 });
    await page.locator("#lesson-back").click();
    await expect.poll(async () => (await staff(page)).edition, { timeout: 15_000 }).toBe(hash.includes("jp") ? "jp" : "world");
  }
  expect(new Set(got.map((u) => new URL(u).pathname)).size, "授業のファイルは1つ").toBe(1);
});

test("特別授業（080）: 枚数が増えたときだけ「新しい授業」の印が出て、開くと消える。初めて来たときは出ない", async ({ page }, testInfo) => {
  let n = 3;
  await serve(page, { [JP]: () => fake(JP, n) });
  await openStaff(page, "#/jp/staff/");
  expect((await staff(page)).fresh, "初めて来たときは印を出さない").toEqual([]);
  await expect(page.locator(".staff-new")).toHaveCount(0);
  // 届いた分が増えた（3枚 → 5枚）
  n = 5;
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await serve(page, { [JP]: () => fake(JP, n) });
  await page.goto("about:blank"); // 次の日に開き直した形（同じ URL への goto は読み直さない）
  await openStaff(page, "#/jp/staff/");
  await expect.poll(async () => (await staff(page)).fresh).toEqual([JP]);
  await expect(page.locator(".staff-new")).toHaveCount(1);
  await expect(page.locator(".staff-new")).toHaveText("新しい授業");
  await shot(page, testInfo, "080_新しい授業の印");
  await tapTeacher(page, JP);
  await expect(page.locator(".staff-menu .to-lesson")).toContainText("新しい授業");
  await page.locator(".staff-menu .to-lesson").click();
  await expect(page.locator("#lesson-progress")).toHaveText("いま5枚。続きは届きしだい", { timeout: 15_000 });
  await page.locator("#lesson-back").click();
  await expect.poll(async () => (await staff(page)).scene, { timeout: 15_000 }).toBe("staff");
  expect((await staff(page)).fresh, "開いたら消える").toEqual([]);
  await expect(page.locator(".staff-new")).toHaveCount(0);
  // 世界の学校の職員室では、ほかの先生に印は出ない（ビートルズ・マイケル・ジャクソンは、初めて来たときの枚数のまま）
  await openStaff(page, "#/staff/");
  expect((await staff(page)).fresh).toEqual([]);
});
