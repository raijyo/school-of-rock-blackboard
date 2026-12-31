// 指示書 102 の確認: 図書室の探す欄で、もう片方の棟の本と、本のない人。スマホ（360×740）と PC（1280×800）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("lf.test")) { localStorage.clear(); sessionStorage.setItem("lf.test", "1"); }
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
async function openLib(page, hash) {
  await page.goto("about:blank");
  await page.goto(`index.html${hash}`);
  await expect(page.locator("#library .lib-book").first()).toBeAttached({ timeout: 30_000 });
}
const press = async (page, loc, project) => (project.startsWith("スマホ") ? loc.tap() : loc.click());
// その棟の本を5冊（棚の頭から、名前の違う人）
const fiveBooks = (page) => page.evaluate(() => {
  const seen = new Set(), out = [];
  for (const b of document.querySelectorAll("#library .lib-shelf .lib-book[data-k]")) {
    const name = b.title;
    if (!name || seen.has(name) || name.length < 2) continue;
    seen.add(name); out.push({ k: b.dataset.k, name });
    if (out.length >= 5) break;
  }
  return out;
});

for (const [from, to, toHash, fromHash] of [["world", "jp", "#/jp/library/", "#/library/"], ["jp", "world", "#/library/", "#/jp/library/"]]) {
  test(`図書室（102）: ${from === "world" ? "世界" : "日本"}の棟で、もう片方の棟の本を5人探し、2回押すまでに本が開く。「← 戻る」で元の図書室の探した所へ`, async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const project = testInfo.project.name;
    await openLib(page, toHash);
    const five = await fiveBooks(page);
    expect(five.length).toBe(5);
    for (const [i, b] of five.entries()) {
      await openLib(page, fromHash);
      await page.locator("#library .lib-q").fill(b.name);
      const far = page.locator(`#library .lib-far .lib-book[data-far="${b.k}"]`);
      await expect(far, `${b.name} がもう片方の棟の段に出る`).toBeVisible();
      await expect(page.locator("#library .lib-far h2")).toContainText(to === "jp" ? "日本の棟の図書室にあります" : "世界の棟の図書室にあります");
      await press(page, far, project); // 1回目: 隣の棟の図書室へ移って表紙
      await expect.poll(() => page.evaluate(() => location.hash)).toBe(toHash);
      await expect(page.locator("#library .lib-cover")).toBeVisible();
      await expect(page.locator("#library .lib-cover .lib-who")).toContainText(b.name);
      if (i === 0) {
        // 「← 戻る」で、元の図書室の探した所へ
        await page.locator("#library .lib-x").click();
        await press(page, page.locator("#library .lib-back"), project);
        await expect.poll(() => page.evaluate(() => location.hash)).toBe(fromHash);
        await expect(page.locator("#library .lib-q")).toHaveValue(b.name);
        await expect(far).toBeVisible();
        await press(page, far, project);
        await expect(page.locator("#library .lib-cover")).toBeVisible();
      }
      await press(page, page.locator("#library .lib-cover .lib-read"), project); // 2回目: 読む
      await expect.poll(() => page.evaluate(() => location.hash), { message: `${b.name} の本が開く` }).toContain(`/deep/${encodeURIComponent(b.k)}`);
      console.log(`LIBFAR ${project} ${from}→${to}: 「${b.name}」と打つ → 本を押す → 読む`);
    }
  });
}

test("図書室（102）: 本のない、黒板にいる人を探すと「まだありません」と、黒板で開くボタン", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await openLib(page, "#/library/");
  // 両方の棟の本の人を除いた、黒板の人を1人
  const who = await page.evaluate(async () => {
    const idx = await fetch("data/stories/index.json").then((r) => r.json());
    const have = new Set(Object.keys(idx.people || {}));
    const nodes = window.__board.all().nodes;
    const n = nodes.find((x) => !have.has(x.id) && x.name && x.name.length >= 5 && !/[^A-Za-z ]/.test(x.name) && x.rooms && x.rooms.length && !nodes.some((y) => y !== x && (y.name || "").toLowerCase().includes(x.name.toLowerCase())));
    return n ? { id: n.id, name: n.name } : null;
  });
  expect(who).toBeTruthy();
  await page.locator("#library .lib-q").fill(who.name);
  await expect(page.locator("#library .lib-nobook")).toContainText("本は、まだありません");
  await page.locator("#library .lib-nobook .lib-board").click();
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 15_000 }).toMatch(/#\/(jp\/)?room\//);
  console.log(`LIBFAR ${testInfo.project.name} 本のない人: ${who.name} → 黒板 ${await page.evaluate(() => location.hash)}`);
});
