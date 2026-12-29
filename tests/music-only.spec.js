// 音楽室の年表は、選んだ楽器の名手だけを黒板に並べる（指示書 040）。スマホ（360×740）と PC（1280×800）
// 今の graph.json（名手の楽器 inst が入っている）で確かめる
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const graph = require("./graph-data").loadGraph();

const INSTS = ["guitar", "bass", "drums", "keys", "vocal", "wind"];
const instOf = new Map(graph.nodes.filter((n) => n.inst && n.inst.length).map((n) => [n.id, n.inst]));
const genreOf = new Map(graph.nodes.map((n) => [n.id, (n.rooms && n.rooms[0]) || "other"]));
const hasInst = INSTS.every((i) => graph.nodes.filter((n) => (n.inst || []).includes(i)).length >= 10);

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try { for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1"); } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

// 黒板の上に見えている人（隠れていない、画面の中にいる人）
const onBoard = (page) => page.evaluate(() => {
  const r = document.querySelector("#board").getBoundingClientRect();
  return [...document.querySelectorAll("#nodes .node:not(.hidden)")].filter((g) => {
    const b = g.getBoundingClientRect();
    return b.width > 0 && b.right > r.left && b.left < r.right && b.bottom > r.top && b.top < r.bottom;
  }).map((g) => g.dataset.id);
});
// ボタンは閉じたズームの中にもあるので、画面の上で押さずに click() を呼ぶ（押したときと同じ動き）
async function zoom(page, id) {
  await page.evaluate((x) => document.getElementById(x).click(), id);
  await page.waitForTimeout(450);
}
// 人を押す（スマホは指、PC はマウス。顔の輪の真ん中）
async function pressNode(page, testInfo, id) {
  const ring = await page.locator(`#nodes g.node[data-id="${id}"] circle.ring`).boundingBox();
  if (!ring) return false;
  const x = ring.x + ring.width / 2, y = ring.y + ring.height / 2;
  if (testInfo.project.name === "スマホ") await page.touchscreen.tap(x, y); else await page.mouse.click(x, y);
  return true;
}
function check(ids, inst, label, genre) {
  const wrong = ids.filter((id) => !(instOf.get(id) || []).includes(inst) || (genre && genreOf.get(id) !== genre));
  expect.soft(wrong, `${inst} ${label}: ほかの楽器の人が黒板にいる`).toEqual([]);
}

test("音楽室（040）: 6つの楽器の年表の黒板には、その楽器の名手だけが並ぶ（開いた直後・全体・10年・2年・人を押したあと・ジャンル）", async ({ page }, testInfo) => {
  test.skip(!hasInst, "graph.json に名手の楽器がまだない");
  test.setTimeout(120_000);
  const counts = {};
  for (const inst of INSTS) {
    await page.goto(`index.html#/music/${inst}/`);
    await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("#nodes .node").first()).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(700);
    const first = await onBoard(page);
    counts[inst] = first.filter((id) => (instOf.get(id) || []).includes(inst)).length;
    console.log(`MUSICONLY ${testInfo.project.name} ${inst} 開いた直後に見える名手 ${counts[inst]}、ほかの人 ${first.length - counts[inst]}`);
    check(first, inst, "開いた直後");
    for (const z of ["zoom-fit", "zoom-10", "zoom-2"]) {
      await zoom(page, z);
      check(await onBoard(page), inst, z);
    }
    // 人を押す（真ん中の人のほかの、その楽器の名手）
    await zoom(page, "zoom-home");
    const center = await page.evaluate(() => decodeURIComponent(location.hash.split("/")[3] || ""));
    const other = (await onBoard(page)).find((id) => id !== center);
    if (other) {
      await pressNode(page, testInfo, other);
      await page.waitForTimeout(900);
      check(await onBoard(page), inst, "人を押したあと");
    }
    // ジャンルで絞る（いちばん人の多いジャンル）
    const genre = await page.locator("#music-genre option").nth(1).getAttribute("value");
    if (genre) {
      await page.selectOption("#music-genre", genre);
      await page.waitForTimeout(700);
      check(await onBoard(page), inst, `ジャンル ${genre}`, genre);
      await page.selectOption("#music-genre", "");
    }
  }
  console.log(`MUSICONLY ${testInfo.project.name} 開いた直後に見える名手 ${JSON.stringify(counts)}`);
});

test("音楽室（040）: Jimi Hendrix を押すと、ほかの楽器の人とのつながりが左右の列に出て、押すとその人の年表か教室へ移る", async ({ page }, testInfo) => {
  test.skip(!hasInst, "graph.json に名手の楽器がまだない");
  const jimi = graph.nodes.find((n) => n.name === "Jimi Hendrix");
  const openJimi = async () => {
    await page.goto("about:blank"); // 開き直す（前に選んだ人が残らないように）
    await page.goto(`index.html#/music/guitar/${encodeURIComponent(jimi.id)}`);
    await expect(page.locator(`#nodes .node[data-id="${jimi.id}"]`)).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(900);
    await pressNode(page, testInfo, jimi.id);
    await expect(page.locator("#sides")).toBeVisible({ timeout: 10_000 });
  };
  await openJimi();
  const chips = page.locator("#sides .side-chip.other-room:not(.outside)");
  const outside = page.locator("#sides .side-chip.outside");
  console.log(`MUSICONLY ${testInfo.project.name} Jimi の列: ほかの楽器 ${await chips.count()}、どの年表にもいない人 ${await outside.count()}、列の字 ${JSON.stringify((await page.locator("#sides").innerText()).slice(0, 300))}`);
  await expect(chips.first()).toBeVisible();
  await expect(chips.first().locator(".sr")).toContainText("の年表へ");
  // ほかの楽器の人を押すと、その人の楽器の年表へ
  const to = await chips.first().getAttribute("data-id");
  await chips.first().click({ timeout: 5000 });
  await expect.poll(() => page.evaluate(() => decodeURIComponent(location.hash))).toMatch(new RegExp(`^#/music/(${INSTS.join("|")})/`));
  const hash = await page.evaluate(() => decodeURIComponent(location.hash));
  const inst = hash.split("/")[2];
  expect(hash).toContain(to);
  expect(inst).not.toBe("guitar");
  expect(instOf.get(to)).toContain(inst);
  await expect(page.locator(`#nodes .node[data-id="${to}"]`)).toBeVisible({ timeout: 20_000 });
  // どの年表にもいない人を押すと、教室の黒板へ
  await openJimi();
  await expect(outside.first()).toBeVisible();
  await expect(outside.first().locator(".sr")).toContainText("の教室へ");
  const who = await outside.first().getAttribute("data-id");
  await outside.first().click({ timeout: 5000 });
  await expect.poll(() => page.evaluate(() => location.hash)).toMatch(/^#\/room\//);
  await expect(page.locator(`#nodes .node[data-id="${who}"]`)).toBeVisible({ timeout: 20_000 });
});
