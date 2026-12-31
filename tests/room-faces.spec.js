// 教室の顔（指示書 088）: 20の教室（世界と日本）すべてで、写真のある人の顔が出る。
// 教室ごとの小さなまとまりにいない人は、今までの大きなまとまりから出る
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => { try { localStorage.clear(); } catch (_) { /* 使えなくてもよい */ } });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

for (const [school, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) test(`教室の顔（088）: ${school}の10の教室で、写真のある人の顔が出る`, async ({ page }) => {
  test.setTimeout(300_000);
  await page.goto(`index.html${hash}`);
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  const rooms = await page.evaluate(() => window.School._debug().doors.filter((d) => d.open).map((d) => d.id));
  expect(rooms.length).toBeGreaterThan(0);
  let small = 0, big = 0;
  for (const id of rooms) {
    await page.evaluate((id) => window.School.enterClassroom(id), id);
    await expect.poll(async () => (await page.evaluate(() => window.School._room())).scene, { timeout: 15_000 }).toBe("classroom");
    // 生徒がこちらを向いて、顔が出るまで
    await page.waitForTimeout(2500);
    const r = await page.evaluate(async () => {
      const els = [...document.querySelectorAll("#school-overlay .seat-face")];
      const urls = [...new Set(els.map((e) => (e.style.backgroundImage.match(/url\("?([^")]+)"?\)/) || [])[1]).filter(Boolean))];
      const ok = await Promise.all(urls.map((u) => new Promise((done) => { const im = new Image(); im.onload = () => done(im.naturalWidth > 0); im.onerror = () => done(false); im.src = u; })));
      const kids = els.filter((e) => e.dataset.k != null); // 生徒（先生の顔は、こちらを向いたときだけ出る）
      return { n: kids.length, shown: kids.filter((e) => !e.hidden && e.style.backgroundImage).length, urls, ok };
    });
    expect(r.n, `${id} の教室の顔の数`).toBeGreaterThan(0);
    expect(r.ok.every(Boolean), `${id} の教室の顔の写真が読める（${r.urls.join(" ")}）`).toBe(true);
    expect(r.shown, `${id} の教室で、写真のある人の顔が出ている`).toBe(r.n);
    small += r.urls.filter((u) => /room-/.test(u)).length; big += r.urls.filter((u) => /faces-/.test(u)).length;
    console.log(`ROOMFACES088 ${school} ${id} 顔=${r.n} 写真のまとまり=${r.urls.map((u) => u.split("/").pop().split("?")[0]).join(",")}`);
    await page.evaluate(() => document.querySelector("#school-overlay .school-back").click());
    await expect.poll(() => page.evaluate(() => window.School._debug().scene), { timeout: 15_000 }).toBe("corridor");
  }
  expect(small, "教室ごとの小さなまとまりを使っている").toBeGreaterThan(0);
});

test("教室の顔（088）: 1つのまとまりに、同じ人が2回入っていない", () => {
  const { rooms } = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "..", "docs", "data", "faces.json"), "utf8"));
  for (const [k, ids] of Object.entries(rooms)) expect(new Set(ids).size, k).toBe(ids.length);
});
