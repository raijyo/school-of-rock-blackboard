// 指示書 123 の確認: 深い解説を読み終えたら、いちばん下に「次に読む」を3人まで出す。
// 137人の全部で1人以上出ること（選ばれた理由の数も数える）、5人続けて進んで「戻る」5回で1人ずつ元の所へ帰ること、
// 世界と日本の両方の学校で使えること、図書室から開いた続きも図書室の本として「読みかけ」に入ること
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");
const { mockDB } = require("./mock-db");

const DATA = path.join(__dirname, "..", "docs", "data");
const J = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8"));
const STORIES = J("stories/index.json").people;
const G = J("graph.json");
const QUEEN = "0383dadf-2a4e-4d10-a46a-e9e041da8eb3";
// 日本の学校の人で、深い解説のある人
const JP = Object.keys(STORIES).find((k) => (G.nodes.find((n) => n.id === k) || {}).jp);

test.use({ trace: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (r) => r.abort());
  await page.addInitScript(() => {
    try {
      if (sessionStorage.getItem("rn123")) return;
      sessionStorage.setItem("rn123", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music", "tour"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({ page }, testInfo) => {
  await page.close().catch(() => {});
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const sc = (page) => page.locator("#deep .deep-scroll");
const deepKey = (page) => page.evaluate(() => { const m = location.hash.match(/\/deep\/([^/?]+)/); return m ? decodeURIComponent(m[1]) : null; });
async function toEnd(page) {
  await expect(page.locator("#deep .deep-title")).toBeVisible({ timeout: 20_000 });
  await sc(page).evaluate((e) => { e.scrollTop = e.scrollHeight; e.dispatchEvent(new Event("scroll")); });
  await expect(page.locator("#deep .deep-next")).toBeVisible({ timeout: 5000 });
  await sc(page).evaluate((e) => { e.scrollTop = e.scrollHeight; e.dispatchEvent(new Event("scroll")); });
  await page.waitForTimeout(400);
}

test("次に読む（123）: 137人の全部で1人以上出る。1. 文に出てくる人 2. 線でつながる人 3. 同じ教室の人、の数を出す", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC");
  test.setTimeout(180_000);
  await mockDB(page);
  await page.goto(`index.html#/deep/${QUEEN}`);
  await expect(page.locator("#deep .deep-title")).toBeVisible({ timeout: 30_000 });
  const res = await page.evaluate(async (keys) => {
    const out = {};
    for (const k of keys) out[k] = await window.__deepNext(k);
    return out;
  }, Object.keys(STORIES));
  const none = Object.keys(res).filter((k) => !res[k].length).map((k) => STORIES[k].name);
  const by = { 1: 0, 2: 0, 3: 0 }, first = { 1: 0, 2: 0, 3: 0 }, count = {};
  for (const l of Object.values(res)) { for (const x of l) by[x.by]++; if (l[0]) first[l[0].by]++; count[l.length] = (count[l.length] || 0) + 1; }
  console.log(`NEXT123 ${JSON.stringify({ people: Object.keys(res).length, items: by, first, count })}`);
  expect(Object.keys(res).length, "解説のある人").toBe(Object.keys(STORIES).length);
  expect(none, "「次に読む」が出ない人").toEqual([]);
  // 線のつながりの文は、線のデータにある言葉だけ。文に出ただけの人は「この文に出てくる人」
  for (const l of Object.values(res)) for (const x of l) {
    if (x.by === 1) expect(x.why).toMatch(/この文に出てくる人|影響を|メンバー|共演|音が近い/);
    if (x.by === 2) expect(x.why).toMatch(/影響を|メンバー|共演|音が近い/);
    if (x.by === 3) expect(x.why).toMatch(/^同じ.+の教室の人$/);
  }
});

test("次に読む（123）: 5人続けて進み、端末の「戻る」を5回押すと、1人ずつ元の読んでいた所へ帰る。「×」で最初に開く前の画面へ", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await mockDB(page);
  await page.goto("index.html#/room/rock/");
  await expect(page.locator("#search-input")).toBeVisible({ timeout: 30_000 });
  const start = await page.evaluate(() => location.hash);
  await page.evaluate((k) => { location.hash = `#/deep/${k}`; }, QUEEN);
  const chain = [QUEEN], tops = [];
  for (let i = 0; i < 5; i++) {
    await toEnd(page);
    tops.push(await sc(page).evaluate((e) => e.scrollTop));
    const next = await page.evaluate((seen) => { const b = [...document.querySelectorAll("#deep .deep-next-go")].find((x) => !seen.includes(x.dataset.k)); return b ? b.dataset.k : null; }, chain);
    expect(next, `${i + 1}人目の「次に読む」`).toBeTruthy();
    const go = page.locator(`#deep .deep-next-go[data-k="${next}"]`);
    const bb = await go.boundingBox();
    expect(Math.min(bb.width, bb.height), "押せる大きさ").toBeGreaterThanOrEqual(44);
    await go.click();
    await expect.poll(() => deepKey(page), { timeout: 10_000 }).toBe(next);
    await expect(page.locator("#deep .deep-title")).toHaveText(STORIES[next].title, { timeout: 20_000 });
    chain.push(next);
  }
  // 端末の「戻る」: 1人ずつ、読んでいた所（いちばん下）へ
  for (let i = 4; i >= 0; i--) {
    await page.goBack();
    await expect.poll(() => deepKey(page), { timeout: 10_000 }).toBe(chain[i]);
    await expect(page.locator("#deep .deep-title")).toHaveText(STORIES[chain[i]].title, { timeout: 20_000 });
    await page.waitForTimeout(500);
    const t = await sc(page).evaluate((e) => e.scrollTop);
    expect(Math.abs(t - tops[i]), `${5 - i}回目の「戻る」で、読んでいた所`).toBeLessThan(120);
  }
  // もう一度進んでから「×」: 続けて読んだ分もまとめて閉じ、黒板へ
  await toEnd(page);
  await page.locator("#deep .deep-next-go").first().click();
  await expect.poll(() => deepKey(page), { timeout: 10_000 }).not.toBe(QUEEN);
  await expect(page.locator("#deep .deep-title")).toBeVisible({ timeout: 20_000 });
  await page.locator("#deep .deep-close").click();
  await expect(page.locator("#deep")).toBeHidden({ timeout: 10_000 });
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 10_000 }).toBe(start);
});

test("次に読む（123）: 日本の学校でも出て、押すと日本の学校のまま開く。図書室から開いた続きは「読みかけ」に入る", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  expect(JP, "日本の学校の人の解説").toBeTruthy();
  await mockDB(page);
  await page.goto(`index.html#/jp/deep/${JP}`);
  await toEnd(page);
  expect(await page.locator("#deep .deep-next-go").count(), "日本の学校の人").toBeGreaterThanOrEqual(1);
  await page.locator("#deep .deep-next-go").first().click();
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 10_000 }).toMatch(/^#\/jp\/deep\//);
  { const k1 = await deepKey(page); await expect(page.locator("#deep .deep-title")).toHaveText(STORIES[k1].title, { timeout: 20_000 }); }
  // 図書室から開いて、続きへ。続きの本を途中まで読んで閉じると「読みかけ」に入る
  await page.goto("index.html#/library/");
  await expect(page.locator("#library .lib-book").first()).toBeVisible({ timeout: 30_000 });
  await page.locator(`#library .lib-book[data-k="${QUEEN}"]`).first().click();
  await page.locator("#library .lib-read").click();
  await toEnd(page);
  const k2 = await page.locator("#deep .deep-next-go").first().getAttribute("data-k");
  await page.locator("#deep .deep-next-go").first().click();
  await expect.poll(() => deepKey(page), { timeout: 10_000 }).toBe(k2);
  await expect(page.locator("#deep .deep-title")).toHaveText(STORIES[k2].title, { timeout: 20_000 }); // 続きの本の文が出てから
  await page.waitForTimeout(300);
  await sc(page).evaluate((e) => { e.scrollTop = Math.round((e.scrollHeight - e.clientHeight) / 2); e.dispatchEvent(new Event("scroll")); });
  await page.waitForTimeout(600);
  await page.locator("#deep .deep-close").click();
  await expect(page.locator("#library")).toBeVisible({ timeout: 10_000 });
  const reading = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("library.reading") || "{}")));
  expect(reading, "続きの本も読みかけに入る").toContain(k2);
});

test("次に読む（123）: 特別授業の中の深い解説には付けない。解説を開くときに読むファイルは増えない", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC");
  test.setTimeout(90_000);
  await mockDB(page);
  await page.goto("index.html#/room/rock/");
  await expect(page.locator("#search-input")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(2000);
  const got = [];
  page.on("request", (r) => { const u = new URL(r.url()); if (u.hostname === "127.0.0.1") got.push(u.pathname.replace(/^\//, "")); });
  await page.evaluate((k) => { location.hash = `#/deep/${k}`; }, QUEEN);
  await toEnd(page);
  await page.waitForTimeout(1000);
  // 読むのは、解説の文・解説の一覧・図書室の曲の一覧だけ（「次に読む」のための新しいファイルはない）
  expect(got.filter((f) => !/^data\/stories\/|^data\/story_songs\.json$|^img\/|^reading\.js$|\.woff2?$/.test(f)), "解説を開いて読んだファイル").toEqual([]);
  expect(await page.locator("#deep .deep-next-go").count()).toBeGreaterThanOrEqual(1);
  expect(await page.locator("#deep .deep-next-go").count()).toBeLessThanOrEqual(3);
  // 特別授業の深い解説
  const lid = J("lessons/index.json").ids[0];
  const f = Object.keys(J(`lessons/deep/${lid}/index.json`).files)[0];
  await page.goto(`index.html#/deep/${encodeURIComponent(`lesson~${lid}~0~${f}`)}`);
  await expect(page.locator("#deep .deep-title")).toBeVisible({ timeout: 30_000 });
  await sc(page).evaluate((e) => { e.scrollTop = e.scrollHeight; e.dispatchEvent(new Event("scroll")); });
  await page.waitForTimeout(800);
  expect(await page.locator("#deep .deep-next-go").count(), "特別授業の中").toBe(0);
});
