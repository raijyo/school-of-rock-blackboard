// 指示書 082 の確認: 職員室の絵を細かくする（10人の机がそれぞれ違う・名札とボタンと印が見える・描く速さ・部屋を出ると止まる）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const IDX = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "lessons", "index.json"), "utf8"));
const BEATLES = "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d";

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  // 「新しい授業」の印が出るように、前に見た枚数を少なくしておく（ビートルズ）
  await page.addInitScript((base) => {
    try {
      if (sessionStorage.getItem("s082")) return;
      sessionStorage.setItem("s082", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
      localStorage.setItem("lessons.seen.v1", JSON.stringify({ base, seen: {} }));
    } catch (_) { /* よい */ }
  }, { ...(IDX.counts || {}), [BEATLES]: 1 });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const staff = (page) => page.evaluate(() => (window.School && window.School._staff ? window.School._staff() : {}));
async function open(page, hash) {
  await page.goto(`index.html${hash}`);
  await expect.poll(async () => (await staff(page)).scene, { timeout: 30_000 }).toBe("staff");
  await page.waitForTimeout(800);
}
async function shot(page, testInfo, name) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `${name}.png`), scale: "css" });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}
// 机の左右（机の上の物を置くところ）の絵の指紋。先生の顔と体は入れない
const deskPrints = (page) => page.evaluate(() => {
  const s = window.School._staff(), cv = document.getElementById("school-canvas"), r = cv.getBoundingClientRect(), k = cv.width / r.width;
  const g = cv.getContext("2d"), scale = (s.screen[1] ? Math.abs(s.screen[1].x - s.screen[0].x) : 100) / 50; // 1ドットの大きさ（隣の席は 50 ドット）
  return s.teachers.map((t, i) => {
    const p = s.screen[i], cx = p.x - r.left, top = p.y - r.top + 8 * scale; // 席の点
    let h = 0;
    for (const [x0, x1] of [[-19, -9], [9, 20]]) {
      const d = g.getImageData(Math.round((cx + x0 * scale) * k), Math.round((top - 10 * scale) * k), Math.round((x1 - x0) * scale * k), Math.round(8 * scale * k)).data;
      for (let j = 0; j < d.length; j += 16) h = (Math.imul(h, 31) + d[j] * 3 + d[j + 1] * 5 + d[j + 2] * 7) | 0;
    }
    return { room: t.room, h };
  });
});

for (const [label, hash] of [["世界", "#/staff/"], ["日本", "#/jp/staff/"]]) {
  test(`職員室の絵（082）: ${label}の学校の、先生の机がそれぞれ違い、名札と印が見える`, async ({ page }, testInfo) => {
    await open(page, hash);
    const s = await staff(page);
    const prints = await deskPrints(page);
    expect(prints.length).toBe(s.teachers.length);
    expect(new Set(prints.map((p) => p.h)).size, `机の上の景色（${prints.map((p) => p.room).join("・")}）`).toBe(prints.length);
    // 名札と印: 画面の中にあり、名札どうし・印と名札が重ならない
    const g = await page.evaluate(() => {
      const box = (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, vis: getComputedStyle(e).visibility !== "hidden" && r.width > 0 }; };
      return { names: [...document.querySelectorAll(".staff-name")].map(box), marks: [...document.querySelectorAll(".staff-new")].map(box), vw: innerWidth, vh: innerHeight };
    });
    const ov = (a, b) => a.x < b.x + b.w - 1 && b.x < a.x + a.w - 1 && a.y < b.y + b.h - 1 && b.y < a.y + a.h - 1;
    expect(g.names.length).toBe(s.teachers.length);
    for (const n of [...g.names, ...g.marks]) expect(n.vis && n.x >= 0 && n.x + n.w <= g.vw + 1, "画面の中に見える").toBe(true);
    for (let i = 0; i < g.names.length; i++) for (let j = i + 1; j < g.names.length; j++) expect(ov(g.names[i], g.names[j]), `名札 ${i} と ${j}`).toBe(false);
    for (const m of g.marks) for (const n of g.names) expect(ov(m, n), "印と名札").toBe(false);
    if (label === "世界") expect(g.marks.length, "ビートルズの先生に「新しい授業」の印").toBe(1);
    await shot(page, testInfo, `082_職員室_${label}`);
    // 先生を押すと出るボタン（特別授業など）も画面の中
    const k = s.teachers.findIndex((t) => t.id === BEATLES);
    if (k >= 0) {
      await page.mouse.click(s.screen[k].x, s.screen[k].y);
      await expect(page.locator(".staff-menu .to-lesson")).toBeVisible();
      const b = await page.locator(".staff-menu").boundingBox();
      expect(b.x >= 0 && b.y >= 0 && b.x + b.width <= g.vw + 1, "ボタンが画面の中").toBe(true);
    }
  });
}

test("職員室の絵（082）: 1コマを描く時間と、部屋を出ると描くのをやめること", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "PC", "速さはスマホの確認の設定で測る");
  await open(page, "#/staff/");
  await page.evaluate(() => window.School._staffPerfReset());
  await page.waitForTimeout(3000);
  const p = await page.evaluate(() => window.School._staffPerf());
  console.log(`ART082 描いたコマ=${p.n} 平均=${(p.sum / Math.max(1, p.n)).toFixed(2)}ms 最後=${p.last.toFixed(2)}ms`);
  expect(p.n, "動いている").toBeGreaterThan(30);
  expect(p.sum / p.n, "1コマの平均（ミリ秒）").toBeLessThanOrEqual(8);
  await page.evaluate(() => { location.hash = "#/"; });
  await page.waitForTimeout(600);
  const n1 = (await page.evaluate(() => window.School._staffPerf())).n;
  await page.waitForTimeout(1500);
  expect((await page.evaluate(() => window.School._staffPerf())).n, "職員室を出たら描かない").toBe(n1);
});
