// 指示書 053 の確認: 廊下の教室の窓から、その教室の人がたまに顔をのぞかせる。押すと名前と「この人の黒板へ」
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");
const GRAPH = require("./graph-data").loadGraph();
const BYID = new Map(GRAPH.nodes.map((n) => [n.id, n]));

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try { localStorage.clear(); for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1"); } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
async function shot(page, testInfo, name) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `${name}.png`), scale: "css" });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());
const peeks = (page) => page.evaluate(() => window.School._peeks());
const touchables = (page) => page.evaluate(() => window.School._touchables());
async function tap(page, testInfo, x, y) {
  if (testInfo.project.use.hasTouch) await page.touchscreen.tap(Math.round(x), Math.round(y));
  else await page.mouse.click(Math.round(x), Math.round(y));
}
async function corridor(page, hash) {
  await page.goto(`index.html${hash}`);
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
}

for (const [label, hash, jp] of [["世界", "#/", false], ["日本", "#/jp/", true]]) {
  test(`窓の顔（053）: ${label}の廊下で、着いて5秒以内に1人出て、10の教室の全部で、その教室の人だけが出る`, async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const t0 = Date.now();
    await corridor(page, hash);
    await expect.poll(async () => (await peeks(page)).now.length, { timeout: 5000, message: "5秒以内に1人" }).toBeGreaterThan(0);
    console.log(`PEEK ${label} 最初の顔まで ${Date.now() - t0}ms（読み込みを含む）`);
    // 最初の顔の画面写真（だれか分かる大きさ）
    await page.waitForTimeout(500);
    await shot(page, testInfo, `053_窓の顔_${label}`);
    // 時間を速めて、全部の教室を見て回る
    await page.evaluate(() => window.School._speed(6));
    const d = await dbg(page);
    const rooms = d.doors.filter((x) => x.open);
    const seen = new Map();
    for (const r of rooms) {
      await page.evaluate((x) => window.School._look(x), r.x);
      await expect.poll(async () => (await peeks(page)).seen.some((s) => s.room === r.id), { timeout: 40_000, message: `${r.id} の窓に顔` }).toBe(true);
    }
    // 1つの窓を、速めた時間で2分ほど見る
    const r0 = rooms[0];
    await page.evaluate((x) => window.School._look(x), r0.x);
    await page.waitForTimeout(20_000);
    const all = (await peeks(page)).seen;
    for (const s of all) {
      const n = BYID.get(s.id);
      expect(n && n.rooms[0], `${s.id}（${s.room}）はその教室の人`).toBe(s.room);
      if (jp) expect(n.jp, `${n.name} は日本の人`).toBeTruthy();
      if (!seen.has(s.room)) seen.set(s.room, new Set());
      seen.get(s.room).add(s.id);
    }
    console.log(`PEEK ${label}: ${[...seen.entries()].map(([k, v]) => `${k}=${v.size}人`).join(" ")}`);
    expect(seen.size, "10の教室の全部").toBe(rooms.length);
    expect(seen.get(r0.id).size, "同じ窓に3人以上の違う人").toBeGreaterThanOrEqual(3);
    // 画面の中で同時に出るのは2人まで
    for (let k = 0; k < 10; k++) {
      const now = (await peeks(page)).now;
      const dd = await dbg(page);
      const onScreen = now.filter((p) => { const x = dd.doors[p.i].x; return x > dd.camX - 10 && x < dd.camX + dd.VW + 10; });
      expect(onScreen.length, "同時に2人まで").toBeLessThanOrEqual(2);
      await page.waitForTimeout(300);
    }
  });
}

test("窓の顔（053）: 顔を押すと近くまで歩いて名前が出て、「この人の黒板へ」でその人の黒板へ行ける", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await corridor(page, "#/");
  let t = null;
  await expect.poll(async () => {
    const list = (await touchables(page)).filter((q) => q.id.startsWith("peek-") && q.x != null);
    const vp = page.viewportSize();
    t = list.find((q) => q.x > 20 && q.x < vp.width - 20 && q.y > 60) || null;
    return !!t;
  }, { timeout: 40_000, message: "画面の中に顔" }).toBe(true);
  const name = t.name;
  await tap(page, testInfo, t.x, t.y);
  const say = page.locator("#school-overlay .tap-say");
  await expect(say).toContainText(`${name}がのぞいている`, { timeout: 6000 });
  await shot(page, testInfo, "053_顔を押した");
  await say.locator("button", { hasText: "この人の黒板へ" }).click();
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
});

// 053 の報告で「自動の確認では見ていない」としたところ（2026-12-26 の自己点検で足した）
for (const reduce of [true, false]) {
  test(`窓の顔（053）: 動きを減らす設定${reduce ? "では、上下に動かず薄く入れ替わる" : "でないときは、下から出て見回す"}`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    if (reduce) await page.emulateMedia({ reducedMotion: "reduce" });
    await corridor(page, "#/");
    const offs = [], alphas = [], dirs = new Set();
    let shotTaken = false;
    const until = Date.now() + 15_000;
    while (Date.now() < until) {
      const now = (await peeks(page)).now.filter((p) => p.shown);
      for (const p of now) { offs.push(p.shown.off); alphas.push(p.shown.alpha); dirs.add(p.shown.dir); }
      if (reduce && !shotTaken && now.some((p) => p.shown.alpha > 0.99)) {
        shotTaken = true;
        await shot(page, testInfo, "053_動きを減らす設定");
      }
      await page.waitForTimeout(80);
    }
    console.log(`PEEKMOTION reduce=${reduce} 見た回数=${offs.length} ずれの最大=${Math.max(...offs)} 薄さ=${Math.min(...alphas).toFixed(2)}〜${Math.max(...alphas).toFixed(2)} 向き=${[...dirs].join(",")}`);
    expect(offs.length, "顔が出た").toBeGreaterThan(5);
    if (reduce) {
      expect(Math.max(...offs), "上下に動かない").toBe(0);
      expect(Math.min(...alphas), "薄く出入りする").toBeLessThan(0.9);
      expect([...dirs], "見回さない").toEqual(["down"]);
    } else {
      expect(Math.max(...offs), "下から出る").toBeGreaterThan(0);
      expect(Math.min(...alphas), "薄くしない").toBe(1);
      expect(dirs.size, "見回す").toBeGreaterThan(1);
    }
  });
}
