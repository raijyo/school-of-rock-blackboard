// 年の種類を画面で見せる（指示書 012）。スマホ（360×740）と PC（1280×800）の両方で動かす
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

async function shot(page, testInfo, name) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}.png`);
  await page.screenshot({ path: file });
  const b64 = fs.readFileSync(file).toString("base64");
  const step = 60000;
  for (let i = 0; i * step < b64.length; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${Math.ceil(b64.length / step)} ${b64.slice(i * step, (i + 1) * step)}`);
}

async function openBoard(page, room, id) {
  await page.goto(`index.html#/room/${room}/${encodeURIComponent(id)}`);
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => page.locator("#nodes g.node:not(.hidden)").count(), { timeout: 30_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(1200);
  // 生徒の会話の年（school.js）を見るので、学校のファイルを読んでおく（黒板を直接開いたときはあとで読む。指示書 073）
  await page.evaluate(() => window.__ensureSchool && window.__ensureSchool());
}

const graph = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "graph.json"), "utf8"));
const pickOf = (kind) => graph.nodes.filter((n) => n.since_by === kind && n.since && n.rooms && n.rooms.length)
  .sort((a, b) => (b.pop || 0) - (a.pop || 0))[0];

const EXPECT = {
  release: (y) => ({ label: `${y}〜`, say: `${y}年にデビューしたよ`, note: "最初のレコードが出た年" }),
  formed: (y) => ({ label: `結成 ${y}`, say: `${y}年に結成したよ`, note: "結成した年" }),
  active: (y) => ({ label: `活動 ${y}〜`, say: `${y}年から活動してるよ`, note: "活動を始めた年" }),
  guess: (y) => ({ label: `${y}ごろ`, say: `${y}年ごろから活動してるよ`, note: "見当を付けた年" }),
};

for (const kind of Object.keys(EXPECT)) {
  test(`年の種類（012）: ${kind} の人は、年表の名札・解説・生徒の会話で同じ書き方になり、文字が切れたり重なったりしない`, async ({ page }, testInfo) => {
    const n = pickOf(kind);
    expect(n, `${kind} の人がデータにいる`).toBeTruthy();
    const want = EXPECT[kind](n.since);
    await openBoard(page, n.rooms[0], n.id);
    // 年表の名札
    const node = page.locator(`#nodes g.node[data-id="${n.id}"]`);
    await expect(node).toHaveCount(1);
    const sub = node.locator("text.sub");
    await expect(sub).toContainText(want.label);
    // 名札の文字が黒板からはみ出さず、ほかの人の名札と重ならない
    const clash = await page.evaluate((id) => {
      const g = [...document.querySelectorAll("#nodes g.node")].find((x) => x.dataset.id === id);
      const own = [g.querySelector("text.name"), g.querySelector("text.sub")].map((t) => t.getBoundingClientRect());
      const board = document.getElementById("board").getBoundingClientRect();
      const out = own.some((r) => r.width > 0 && (r.left < board.left - 1 || r.right > board.right + 1));
      const hits = [];
      for (const o of document.querySelectorAll("#nodes g.node:not(.hidden)")) {
        if (o === g) continue;
        for (const t of o.querySelectorAll("text.name, text.sub")) {
          const r = t.getBoundingClientRect();
          if (!r.width) continue;
          for (const m of own) if (m.width && r.left < m.right - 2 && r.right > m.left + 2 && r.top < m.bottom - 2 && r.bottom > m.top + 2) hits.push(o.dataset.id);
        }
      }
      return { out, hits };
    }, n.id);
    expect(clash.out, "名札が黒板からはみ出さない").toBe(false);
    expect(clash.hits, "名札がほかの人と重ならない").toEqual([]);
    // 解説: その年が何の年かを1行で書く
    await page.evaluate((id) => window.__board.select(id), n.id);
    const note = page.locator("#panel .since-note");
    await expect(note).toBeVisible();
    await expect(note).toContainText(want.note);
    await expect(note).toContainText(String(n.since));
    const fits = await note.evaluate((e) => e.scrollWidth <= e.clientWidth + 1);
    expect(fits, "解説の1行が横に切れない").toBe(true);
    await shot(page, testInfo, `012_${kind}`);
    // 教室の生徒の会話と名札
    const t = await page.evaluate((n) => window.School._yearTexts(n), n);
    expect(t.label).toBe(want.label);
    expect(t.say).toBe(want.say);
  });
}

test("年の種類（012）: since_by のない古い graph.json でも、エラーなく今までどおり「1962〜」と出る", async ({ page }, testInfo) => {
  const old = JSON.parse(JSON.stringify(graph));
  for (const n of old.nodes) delete n.since_by;
  await page.route(/data\/graph\.json/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(old) }));
  const n = pickOf("formed") || pickOf("active");
  await openBoard(page, n.rooms[0], n.id);
  await expect(page.locator(`#nodes g.node[data-id="${n.id}"] text.sub`)).toContainText(`${n.since}〜`);
  await page.evaluate((id) => window.__board.select(id), n.id);
  await expect(page.locator("#panel")).toBeVisible();
  await expect(page.locator("#panel .since-note")).toHaveCount(0);
  const t = await page.evaluate((n) => { const m = { ...n }; delete m.since_by; return window.School._yearTexts(m); }, n);
  expect(t.label).toBe(`${n.since}〜`);
  expect(t.say).toBe(`${n.since}年から活動してるよ`);
});
