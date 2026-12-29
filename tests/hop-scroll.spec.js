// raijyo さん 2026-12-29: 黒板で A を選んでいるときに B を選んだら、画面は A から B へ動く（B のすぐ横からではなく）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);

test("黒板で人から人へ移ると、画面が A の所から B へ、戻らずに動く", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.addInitScript(() => {
    try { for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1"); } catch (_) { /* 使えなくてもよい */ }
  });
  const A = "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d"; // The Beatles
  const B = "65f4f0c5-ef9e-490c-aee3-909e7ae6b2ab"; // Metallica（20年ほど右・下にいる）
  await page.goto(`index.html#/room/rock/${A}`);
  await expect(page.locator(`#nodes > g[data-id="${A}"]`)).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  const log = await page.evaluate(async (id) => {
    const at = (i) => {
      const g = document.querySelector(`#nodes > g[data-id="${i}"]`);
      if (!g || g.classList.contains("hidden")) return null;
      const q = g.querySelector("circle").getBoundingClientRect();
      return { x: q.x + q.width / 2, y: q.y + q.height / 2 };
    };
    const A = location.hash.split("/").pop(), before = { a: at(A), b: at(id) }, out = [];
    location.hash = location.hash.replace(/[^/]*$/, id);
    const t0 = performance.now();
    await new Promise((done) => {
      const f = () => { out.push({ a: at(A), b: at(id) }); performance.now() - t0 < 2500 ? requestAnimationFrame(f) : done(); };
      requestAnimationFrame(f);
    });
    return { before, out, v: innerHeight > innerWidth };
  }, B);
  const ax = log.v ? "y" : "x";
  const seen = log.out.filter((o) => o.b);
  expect(seen.length).toBeGreaterThan(3);
  // 出だし: B は、押す前にいた所（または前の人から見た向きの先）から動き始める
  const first = seen[0].b[ax], last = seen.at(-1).b[ax];
  const from = log.before.b ? log.before.b[ax] : null;
  if (from !== null) expect(Math.abs(first - from), "B の出だしの位置").toBeLessThan(Math.abs(from - last) * 0.35 + 5);
  expect(first - last, "B は遠くから来る").toBeGreaterThan(300);
  // 途中で逆もどりしない
  for (let i = 1; i < seen.length; i++) expect(seen[i].b[ax] - seen[i - 1].b[ax], `${i}コマ目`).toBeLessThan(3);
  expect(errors).toEqual([]);
});
