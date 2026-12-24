// 廊下の下の案内図のボタンは、ドアの前で止まって入らない（指示書 038）。教室へ入る確認は、ボタンのあとにドアの名札を押す
const { expect } = require("@playwright/test");

async function enterByMap(page, btn) {
  const i = await btn.getAttribute("data-i"), sp = await btn.getAttribute("data-special");
  await btn.click();
  await expect(page.locator("#school-overlay .tap-going")).toContainText("ドアを押すと入ります", { timeout: 20_000 });
  const plate = sp ? page.locator(`.plate-label.special[data-special="${sp}"]`) : page.locator(`.plate-label[data-i="${i}"]`);
  await plate.click();
}

module.exports = { enterByMap };
