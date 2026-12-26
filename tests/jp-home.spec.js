// 日本の人を廊下から探すと、日本の学校の教室へ入る（raijyo さん 2026-12-26「LOSTAGE の教室が間違っている」）
const { test, expect } = require("@playwright/test");
const { loadGraph } = require("./graph-data");

const LOSTAGE = "080d552a-7f29-490c-86c1-34108c547a98";
const g = loadGraph();
const alone = { id: "00000000-0000-4000-8000-000000000226", name: "海外の線だけのひと", genres: ["rock"], since: 2001, pop: 2, jp: 1, area: "as", rooms: ["rock"], deg: 0 };
g.nodes.push(alone);
const body = JSON.stringify(g);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { for (const k of ["corridor", "classroom", "staff", "board"]) localStorage.setItem(`touch.tour.${k}`, "1"); });
  await page.route("**/data/graph.json*", (route) => route.fulfill({ contentType: "application/json", body }));
});
async function find(page, hash, text) {
  await page.goto(`index.html${hash}`);
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await page.locator("#school .school-top .search-open").click();
  const input = page.locator("#hall-search-input");
  await input.fill(text);
  await input.press("Enter");
}
const hashOf = (page) => page.evaluate(() => decodeURIComponent(location.hash));

test("世界の廊下から日本の人を探すと、日本の学校の教室へ", async ({ page }) => {
  await find(page, "#/", "LOSTAGE");
  await expect.poll(() => hashOf(page)).toBe(`#/jp/room/rock/${LOSTAGE}`);
  await expect(page.locator(`#nodes g.node[data-id="${LOSTAGE}"]`)).toBeVisible({ timeout: 30_000 });
});
test("世界の人は、今までどおり世界の学校の教室へ", async ({ page }) => {
  await find(page, "#/", "Blind Melon");
  await expect.poll(() => hashOf(page)).toMatch(/^#\/room\/rock\//);
});
test("日本の学校にいない日本の人は、世界の学校へ（行き止まりにしない）", async ({ page }) => {
  await find(page, "#/", alone.name);
  await expect.poll(() => hashOf(page)).toBe(`#/room/rock/${alone.id}`);
});
