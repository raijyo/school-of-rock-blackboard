// リクエストされた人（指示書 015）は、だれともつながっていなくても、世界と日本のどちらの学校でも黒板の真ん中に開く
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const { loadGraph } = require("./graph-data");

const g = loadGraph();
const person = { id: "00000000-0000-4000-8000-000000000015", name: "線のないバンド", genres: ["alternative rock"],
  since: 2001, since_by: "active", pop: 2, jp: 1, area: "as", rooms: ["rock"], deg: 0, asked: 1 };
g.nodes.push(person);
const body = JSON.stringify(g);

for (const [name, base] of [["世界", "#/room/rock/"], ["日本", "#/jp/room/rock/"]]) {
  test(`リクエスト: 線のない人も${name}の学校の黒板に出る`, async ({ page }) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.route("**/data/graph.json*", (route) => route.fulfill({ contentType: "application/json", body }));
    await page.addInitScript(() => localStorage.setItem("touch.tour.board", "1"));
    await page.goto(`index.html${base}${person.id}`);
    await expect(page.locator(`#nodes g.node[data-id="${person.id}"]`)).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveTitle(new RegExp(`— ${person.name}$`));
    expect(errors, "JavaScript のエラー").toEqual([]);
  });
}
