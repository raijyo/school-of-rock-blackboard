// 人の ID（指示書 037）: データの作り直しで ID が変わった人も、前の ID（別名 alt）の URL と ♥ で、その人が開く。
// main のデータに別名が入るのは Actions が作り直したあとなので、graph.json の1人に別名を足した「試しのデータ」で確かめる
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const { loadGraph } = require("./graph-data");

const OLD = "00000000-0000-4000-8000-000000000037"; // 試しの「前の ID」
const g = loadGraph();
const person = g.nodes.find((n) => !n.music_only && n.since && n.rooms && n.rooms[0] === "rock" && n.name);
person.alt = [...(person.alt || []), OLD];
const body = JSON.stringify(g);

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.route("**/data/graph.json*", (route) => route.fulfill({ contentType: "application/json", body }));
  await page.addInitScript((old) => {
    try {
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
      // 前の ID で付けた ♥（名前も今と違うので、名前では探せない）
      localStorage.setItem("hearts", JSON.stringify({ v: 1, hearts: [{ id: old, name: "前の名前", ja: "" }] }));
    } catch (_) { /* 使えなくてもよい */ }
  }, OLD);
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

test("ID（037）: 前の ID の URL でその人が真ん中に開き、URL は今の ID に直る。前の ID の ♥ もその人に付く", async ({ page }) => {
  await page.goto(`index.html#/room/rock/${OLD}`);
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 10_000 }).toBe(`#/room/rock/${encodeURIComponent(person.id)}`);
  await expect(page).toHaveTitle(new RegExp(`— ${person.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
  await expect(page.locator(`#nodes g.node[data-id="${person.id}"] .heart-mark`)).toHaveCount(1);
  await expect(page.locator("#hearts-count")).toHaveText("1");
});
