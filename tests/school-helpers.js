// 廊下の下の案内図のボタンは、ドアの前で止まって入らない（指示書 038）。教室へ入る確認は、ボタンのあとにドアの名札を押す。
// 公開中の前の版（自動で入る）と比べる確認でも使えるよう、ボタンだけで入ったときは、そのまま進む
const { expect } = require("@playwright/test");

async function enterByMap(page, btn) {
  const i = await btn.getAttribute("data-i"), sp = await btn.getAttribute("data-special");
  await btn.click();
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

module.exports = { enterByMap };
