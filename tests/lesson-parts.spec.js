// ほかの生成AIから届いた特別授業を出す画面（指示書 058）の確認。テスト用の作り物のデータ（tests/data/lessons/parts/）だけを使い、
// サイトのデータには置かない。スマホ（360×740・タッチ）と PC（1280×800・マウス）で動かす
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const TID = "00000000-0000-4000-8000-000000000058";
const dir = path.join(__dirname, "data", "lessons", "parts", TID);
const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"));
// scripts/lessons.py --assemble と同じ形に組む
function lesson(extraAlbums = 0) {
  const L = { ...read("lesson.json"), albums: [read("01.json"), read("02.json")], partial: true };
  for (let k = 0; k < extraAlbums; k++) L.albums.push({ ...read("02.json"), title: `Extra ${k}`, title_ja: `追加 ${k}`, release: `${1800 + k * 10}-01-01` });
  return L;
}

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

async function open(page, L, n = 0) {
  await page.route(`**/data/lessons/${TID}.json*`, (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(L) }));
  await page.goto(`index.html#/lesson/${TID}/${n}`);
  await expect(page.locator("#lesson")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".lesson-album")).toBeVisible();
}
const noSideOverflow = async (page) => {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  expect(o.sw, "横にはみ出していない").toBeLessThanOrEqual(o.w + 1);
};

test("特別授業（058）: 届いた1枚分と lesson.json からページができ、言葉の切りかえ・面のない曲・演奏のみが出る", async ({ page }) => {
  await open(page, lesson());
  await expect(page.locator("#lesson-count")).toHaveText("1 / 2作目");
  await expect(page.locator(".lesson-date")).toContainText("作曲・初演");
  await expect(page.locator(".lesson-toc-b").nth(1)).toHaveText("全楽章");
  await expect(page.locator("#lesson-s-tracks h3")).toHaveText("全楽章");
  await expect(page.locator(".lesson-side"), "面のない曲は面の見出しを出さない").toHaveCount(0);
  await expect(page.locator(".lesson-track .no").first()).toHaveText("1");
  const t2 = page.locator(".lesson-track").nth(1);
  await t2.locator("summary").click();
  await expect(t2.locator(".lesson-meta").filter({ hasText: "歌" })).toContainText("演奏のみ");
  await expect(t2.locator(".lesson-listen")).toHaveAttribute("href", /Test%20Composer%20Movement%202/);
  // Spotify の番号がない1枚は、チョークの絵と YouTube Music の検索
  await expect(page.locator(".lesson-jacket .lesson-chalk")).toBeVisible();
  await expect(page.locator(".lesson-jacket-link")).toHaveAttribute("href", /music\.youtube\.com\/search\?q=Test%20Composer%20Test%20Work%20No\.%201/);
  await expect(page.locator(".lesson-player")).toHaveCount(0);
  await noSideOverflow(page);
});

test("特別授業（058）: 全曲紹介のない1枚と、まだのまとめは「準備中」などの文が出る", async ({ page }) => {
  await open(page, lesson(), 1);
  await expect(page.locator(".lesson-tracks .lesson-soon")).toHaveText("この1枚は、解説と聴きどころだけです。");
  await page.locator("#lesson-next").click();
  await expect(page.locator("#lesson-count")).toHaveText("まとめ");
  await expect(page.locator(".lesson-soon")).toHaveText("全体のまとめは準備中です。");
  await noSideOverflow(page);
});

test("特別授業（058）: 枚数の多い先生は年代のボタンで飛べる", async ({ page }) => {
  await open(page, lesson(14));
  const decades = page.locator(".lesson-decade");
  expect(await decades.count()).toBeGreaterThanOrEqual(3);
  await decades.last().click();
  await expect(page.locator(".lesson-chip.on")).toBeVisible();
  const n = await page.locator("#lesson-count").textContent();
  expect(n).not.toBe("1 / 16作目");
  await noSideOverflow(page);
});
