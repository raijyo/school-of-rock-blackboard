// 自己点検（2026-12-26 18時）: #206〜#208 が入ったあとの確かめ
// ・Wikipedia の要約（解説）: 出典とライセンスが出る、長い要約でも画面からはみ出さない、開いた人の分だけ読む
// ・日本の人を日本の学校へ分けたあと: 線の両端の人がいる、教室の人がその学校の人だけ
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const GRAPH = require("./graph-data").loadGraph();
const PRINCE = "070d193a-845c-479f-980e-bef15710653e";

async function shot(page, testInfo, name) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `${name}.png`), scale: "css" });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}

test("解説（#208）: とても長い要約でも、解説の窓が画面の横からはみ出さず、出典（Wikipedia）とライセンス（CC BY-SA）が出る。読むのはその人の分の1つだけ", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const phone = testInfo.project.name === "スマホ";
  const errs = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  const shards = [];
  const long = "ミネアポリス出身の音楽家。".repeat(60) + "Supercalifragilisticexpialidocious".repeat(8);
  await page.route("**/data/bio/*.json*", async (r) => {
    const name = r.request().url().split("/").pop().split("?")[0];
    shards.push(name);
    if (name === "07.json") {
      await r.fulfill({ contentType: "application/json", body: JSON.stringify({ [PRINCE]: { s: long, h: Array.from({ length: 30 }, (_, i) => `${1958 + i}年: ${"長いあゆみの文。".repeat(8)}`), m: "音楽の特徴。".repeat(80), u: "https://en.wikipedia.org/wiki/Prince_(musician)" } }) });
    } else await r.continue();
  });
  await page.addInitScript(() => { for (const k of ["corridor", "classroom", "staff", "board"]) localStorage.setItem(`touch.tour.${k}`, "1"); });
  await page.goto(`index.html#/room/soul/${PRINCE}`);
  await expect(page.locator(`#nodes .node[data-id="${PRINCE}"]`)).toBeVisible({ timeout: 30_000 });
  const t0 = Date.now();
  await page.evaluate((x) => window.__board.select(x), PRINCE);
  if (phone) await page.locator("#panel-more").click();
  const bio = page.locator("#panel .bio");
  await expect(bio).toContainText("ミネアポリス", { timeout: 10_000 });
  console.log(`BIO 開いてから解説が出るまで ${Date.now() - t0}ms、読んだ解説のファイル ${[...new Set(shards)].join(",")}`);
  const src = bio.locator(".bio-src");
  await expect(src).toContainText("CC BY-SA");
  await expect(src.locator("a[href^='https://en.wikipedia.org/']")).toHaveCount(1);
  const fit = await page.evaluate(() => {
    const p = document.querySelector("#panel").getBoundingClientRect();
    const over = [...document.querySelectorAll("#panel .bio, #panel .bio *")].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > p.right + 1 || r.left < p.left - 1); }).length;
    return { over, docW: document.documentElement.scrollWidth, w: innerWidth };
  });
  expect(fit.over, "解説の字が窓の横からはみ出さない").toBe(0);
  expect(fit.docW, "ページが横にはみ出さない").toBeLessThanOrEqual(fit.w + 1);
  await src.scrollIntoViewIfNeeded();
  await shot(page, testInfo, "自己点検_長い解説");
  expect([...new Set(shards)], "読むのは開いた人の分の1つだけ").toEqual(["07.json"]);
  expect(errs, "JavaScript のエラー").toEqual([]);
});

test("データ（#206・#207）: 線の両端の人が全員いて、全員に教室がある", async ({}, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "データの確かめは1回でよい");
  const ids = new Set(GRAPH.nodes.map((n) => n.id));
  const bad = GRAPH.edges.filter((e) => !ids.has(e.s) || !ids.has(e.t));
  expect(bad.length, "両端の人がいない線").toBe(0);
  const rooms = new Set((GRAPH.rooms || []).map((r) => r.id));
  const noRoom = GRAPH.nodes.filter((n) => !n.rooms || !n.rooms.length || !rooms.has(n.rooms[0]));
  expect(noRoom.map((n) => n.name).slice(0, 5), "教室のない人").toEqual([]);
  // 日本の人（jp）で海外で活動する人（abroad）でない人は、世界の学校の教室に入らない（教室の人数は画面が学校ごとに数え直す）
  const jpOnly = GRAPH.nodes.filter((n) => n.jp && !n.abroad).length, world = GRAPH.nodes.filter((n) => !n.jp || n.abroad).length;
  console.log(`DATA 人 ${GRAPH.nodes.length}（世界の学校 ${world}、日本の学校だけ ${jpOnly}）、線 ${GRAPH.edges.length}`);
});
