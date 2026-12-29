// 日本の学校の先生（指示書 036）の確認。スマホ（360×740・タッチ）と PC（1280×800・マウス）で動かす
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => { try { localStorage.clear(); } catch (_) { /* 使えなくてもよい */ } });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

const JP = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "teachers.json"), "utf8")).jp;
const HIROMI = "8472f0ce-c57d-46f2-93db-d4a6f6e6473a";
const scene = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene);
const staff = (page) => page.evaluate(() => window.School && window.School._staff());
async function shot(page, testInfo, name) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `${name}.png`), scale: "css" });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}
// 日本の学校で開いている教室（12人以上）
const openRooms = (page) => page.evaluate(() => window.School && window.School._debug().doors.filter((d) => d.open).map((d) => d.id));

test("日本の先生（036）: 職員室・教室・進路相談室の先生が表のとおり", async ({ page }, testInfo) => {
  await page.goto("index.html#/jp/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  const open = await openRooms(page);
  expect(open).toContain("jazz");
  // 教室（入らずに確かめる。ジャズは入って名札も見る）
  for (const r of open) expect(await page.evaluate((x) => window.School._teacherOf(x), r), r).toBe(JP[r]);
  await page.evaluate(() => window.School.enterClassroom("jazz"));
  await expect(page.locator("#school-overlay .teacher-name")).toContainText("上原ひろみ", { timeout: 15_000 });
  await page.waitForTimeout(1500);
  await shot(page, testInfo, "036_日本のジャズの教室");
  // 職員室
  await page.goto("index.html#/jp/staff/");
  await expect.poll(async () => ((await staff(page)) || {}).scene, { timeout: 30_000 }).toBe("staff");
  const s = await staff(page);
  expect(s.teachers.length).toBe(open.length);
  for (const t of s.teachers) expect(t.id, t.room).toBe(JP[t.room]);
  await page.waitForTimeout(2500);
  await shot(page, testInfo, "036_日本の職員室");
  // 先生同士の会話（おかしな文が出ないかを人の目で見るため、ログに出す）
  await page.evaluate(() => window.School._speed(4));
  await page.waitForTimeout(12000);
  const log = (await staff(page)).log;
  console.log(`JPSTAFF ${testInfo.project.name}\n` + log.map((e) => `${e.reply ? "  └" : ""}${e.text}`).join("\n"));
  expect(log.length).toBeGreaterThan(0);
  for (const e of log) expect(e.text, "名前が抜けた文").not.toMatch(/undefined|null|NaN|^、|先生先生/);
  // 進路相談室: 本業がソウル・ファンクの宇多田ヒカルは宇多田ヒカル先生、ジャズの松居慶子は上原ひろみ先生
  for (const [id, room, want] of [[JP.soul, "soul", "宇多田ヒカル"], ["__KEIKO__", "jazz", "上原ひろみ"]]) {
    const who = id !== "__KEIKO__" ? id : await page.evaluate(() => {
      const g = window.__board.graph();
      const n = g.nodes.find((x) => x.ja === "松居慶子" && x.jp);
      return n ? n.id : null;
    });
    if (!who) continue;
    await page.goto(`index.html#/jp/career/${encodeURIComponent(who)}`);
    await expect(page.locator("#career-who")).toContainText(want, { timeout: 20_000 });
    console.log(`JPCAREER ${room} ${await page.locator("#career-who").textContent()}`);
  }
});

test("日本の先生（036）: 表の人をデータから外すと、その教室が本業の人が自動で先生になる", async ({ page }, testInfo) => {
  // graph.json の上原ひろみの ID を書き換えて、データにいないのと同じにする
  await page.route(/data\/graph\.json/, async (route) => {
    const res = await route.fetch();
    const body = (await res.text()).split(HIROMI).join("00000000-0000-0000-0000-00000000dead");
    await route.fulfill({ response: res, body });
  });
  await page.goto("index.html#/jp/staff/");
  await expect.poll(async () => ((await staff(page)) || {}).scene, { timeout: 30_000 }).toBe("staff");
  const s = await staff(page);
  const t = s.teachers.find((x) => x.room === "jazz");
  expect(t, "ジャズの先生がいる").toBeTruthy();
  expect(t.id).not.toBe(HIROMI);
  const n = await page.evaluate((id) => window.__board.graph().nodes.find((x) => x.id === id), t.id);
  expect(n.rooms[0], `${n.name} の本業`).toBe("jazz");
  console.log(`JPAUTO jazz → ${n.name}（${n.rooms.join(" / ")}）`);
  await page.goto("index.html#/jp/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  expect(await page.evaluate(() => window.School._teacherOf("jazz"))).toBe(t.id);
  await page.evaluate(() => window.School.enterClassroom("jazz"));
  await expect(page.locator("#school-overlay .teacher-name")).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(1500);
  await shot(page, testInfo, "036_外したときのジャズの教室");
});
