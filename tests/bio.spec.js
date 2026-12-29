// 解説の土台（どんな人・あゆみ・音楽の特徴）。raijyo さん 2026-12-26「wikiに乗ってる情報のサマリーと
// プラスアルファくらいは解説に載ってないとページを開く意味がないよ」
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const PRINCE = "070d193a-845c-479f-980e-bef15710653e";

async function open(page, phone) {
  await page.addInitScript(() => { for (const k of ["corridor", "classroom", "staff", "board"]) localStorage.setItem(`touch.tour.${k}`, "1"); });
  await page.goto(`index.html#/room/soul/${PRINCE}`);
  await expect(page.locator(`#nodes .node[data-id="${PRINCE}"]`)).toBeVisible({ timeout: 30_000 });
  await page.evaluate((x) => window.__board.select(x), PRINCE);
  if (phone) await page.locator("#panel-more").click();
}

test("Prince の解説に、どんな人か・あゆみ・音楽の特徴・深い解説の入口がそろう", async ({ page }, testInfo) => {
  await open(page, testInfo.project.name === "スマホ");
  const bio = page.locator("#panel .bio");
  await expect(bio).toContainText("ミネアポリス", { timeout: 10_000 });
  expect(await bio.locator("li").count(), "あゆみ").toBeGreaterThan(3);
  await expect(bio).toContainText("音楽の特徴");
  await expect(bio.locator("a[href^='https://']").first()).toBeVisible();
  await expect(page.locator("#panel .deep-open")).toBeVisible();
  await expect(page.locator("#panel .trivia .about"), "同じ文を2回出さない").toHaveCount(0);
});

test("解説の土台が読めなくても、Wikipedia の短い要約が出る", async ({ page }, testInfo) => {
  await page.route("**/data/bio/*.json*", (r) => r.abort());
  await open(page, testInfo.project.name === "スマホ");
  await expect(page.locator("#panel .trivia .about")).toBeVisible({ timeout: 10_000 });
  await expect(page.locator("#panel .bio")).toHaveCount(0);
});

test("Wikipedia に記事がない人も、黒板のデータからのまとめと、その断りが出る", async ({ page }, testInfo) => {
  await page.route("**/data/bio/07.json*", (r) => r.fulfill({ json: { [PRINCE]: { s: "プリンスは、アメリカのミュージシャン。", k: "board" } } }));
  await open(page, testInfo.project.name === "スマホ");
  await expect(page.locator("#panel .bio")).toContainText("黒板のデータからまとめました", { timeout: 10_000 });
});
