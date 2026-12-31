// 廊下の下の案内図のボタンは、ドアの前で止まって入らない（指示書 038）。教室へ入る確認は、ボタンのあとにドアの名札を押す。
// 公開中の前の版（自動で入る）と比べる確認でも使えるよう、ボタンだけで入ったときは、そのまま進む
const { expect } = require("@playwright/test");

// 全体マップ（指示書 069）: 案内図のボタンは、右下の小さな地図を押して開く大きな地図の中にある
async function openMap(page) {
  if (await page.locator("#school-bigmap").isVisible().catch(() => false)) return;
  // 069 より前の画面（比べる写真の「前」）では、案内図が下の帯に出ている
  if (!(await page.evaluate(() => !!(window.School && window.School.openMap)))) return;
  const mini = page.locator("#mini-map");
  if (await mini.isVisible().catch(() => false)) await mini.click();
  else await page.evaluate(() => window.School.openMap());
  await expect(page.locator("#school-bigmap")).toBeVisible();
  await listView(page);
}
// 指示書 100 からは、開くと立体の模型。一覧のボタンを押す確認は、「一覧で見る」に切り替えてから
async function listView(page) {
  const v = page.locator("#school-bigmap .bigmap-view");
  if ((await page.locator("#school-bigmap").getAttribute("data-view")) === "model" && (await v.count())) await v.click();
}
async function closeMap(page) {
  if (await page.locator("#school-bigmap").isVisible().catch(() => false)) await page.evaluate(() => window.School.closeMap());
}
// 地図を開いて、そのボタンを押す
async function mapClick(page, btn) {
  await openMap(page);
  await btn.click();
}

async function enterByMap(page, btn) {
  const i = await btn.getAttribute("data-i"), sp = await btn.getAttribute("data-special");
  await mapClick(page, btn);
  const state = () => page.evaluate(() => {
    const g = document.querySelector("#school-overlay .tap-going");
    if (g && /ドアを押すと入ります/.test(g.textContent)) return "door";
    const d = window.School && window.School._debug && window.School._debug();
    return !d || d.scene !== "corridor" || document.getElementById("school").hidden || (d.me && d.me.y < d.floorFar) ? "in" : "walk";
  });
  await expect.poll(state, { timeout: 20_000 }).not.toBe("walk");
  if ((await state()) !== "door") return;
  const plate = sp ? page.locator(`.plate-label.special[data-special="${sp}"]`) : page.locator(`.plate-label[data-i="${i}"]`);
  await plate.click();
}

module.exports = { enterByMap, openMap, closeMap, mapClick, listView };
