// 日本の人は日本の学校の教室に出る（raijyo さん 2026-12-26「LOSTAGE の教室が間違っている」「世界のポップの教室に akb48 とかはおかしい」）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const { loadGraph } = require("./graph-data");

const g = loadGraph();
const idOf = (name) => g.nodes.find((n) => n.name === name).id;
const LOSTAGE = idOf("LOSTAGE"), AKB = idOf("AKB48");

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { for (const k of ["corridor", "classroom", "staff", "board"]) localStorage.setItem(`touch.tour.${k}`, "1"); });
});
const hashOf = (page) => page.evaluate(() => decodeURIComponent(location.hash));
async function corridor(page, hash) {
  await page.goto(`index.html${hash}`);
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
}
async function find(page, text) {
  await page.locator("#school .school-top .search-open").click();
  const input = page.locator("#hall-search-input");
  await input.fill(text);
  await input.press("Enter");
}

test("データ: 世界の学校の教室に、海外で活動する人のほかに日本の人がいない", async () => {
  // Wikidata に国がないと日本の印が付かず、世界の教室に出てしまう。日本語（ひらがな・漢字）の名前の人で見張る
  const left = g.nodes.filter((n) => !n.jp && !n.music_only && !n.area && /[ぁ-ゟ一-鿿々]/.test(n.name));
  expect(left.map((n) => n.name)).toEqual([]);
  for (const name of ["AKB48", "藤江れいな", "Number Girl", "LOSTAGE"]) expect(g.nodes.find((n) => n.name === name), name).toMatchObject({ jp: 1 });
  expect(g.nodes.filter((n) => n.abroad).length, "海外で活動する人は少しだけ").toBeLessThan(30);
});
test("世界の廊下から日本の人を探すと、日本の学校の教室へ。世界の人は世界の学校の教室へ", async ({ page }) => {
  await corridor(page, "#/");
  await find(page, "LOSTAGE");
  await expect.poll(() => hashOf(page)).toBe(`#/jp/room/rock/${LOSTAGE}`);
  await expect(page.locator(`#nodes g.node[data-id="${LOSTAGE}"]`)).toBeVisible({ timeout: 30_000 });
  await page.goto("about:blank");
  await corridor(page, "#/");
  await find(page, "Blind Melon");
  await expect.poll(() => hashOf(page)).toMatch(/^#\/room\/rock\//);
});
test("世界のポップの教室に AKB48 がいない。前の URL は日本の教室で開き直す", async ({ page }) => {
  await corridor(page, "#/");
  const names = await page.evaluate((id) => ({ akb: window.__board.roomsOf("AKB48"), beatles: window.__board.roomsOf("The Beatles") }), AKB);
  expect(names.akb).toBe(null);
  expect(names.beatles).toContain("rock");
  await page.goto("about:blank");
  await page.goto(`index.html#/room/pop/${AKB}`);
  await expect.poll(() => hashOf(page), { timeout: 30_000 }).toBe(`#/jp/room/pop/${AKB}`);
  await expect(page.locator(`#nodes g.node[data-id="${AKB}"]`)).toBeVisible({ timeout: 30_000 });
});
test("学校が分かれても、海外の人とのつながりは左右の列のドアで行き来できる", async ({ page }) => {
  await corridor(page, "#/");
  await find(page, "LOSTAGE");
  const chip = page.locator("#sides .side-chip.outside", { hasText: "フガジ" });
  await expect(chip).toContainText("世界のロックの教室へ", { timeout: 30_000 });
  await chip.click();
  await expect.poll(() => hashOf(page)).toMatch(/^#\/room\/rock\//);
  await expect(page.locator("#sides .side-chip.outside", { hasText: "LOSTAGE" })).toContainText("日本のロックの教室へ");
});
