// 指示書 068 より前の確認は、「ツアーと黒板の案内を見たことがある人」の状態で始める（tests/tour.spec.js はツアーそのものを確かめる）。
// それぞれの確認が localStorage を消したあとでも効くように、画面の読み込みが終わったところで足す（ツアーを出すか決めるのは、そのあと）
module.exports = function tourOff(test) {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        try { if (!localStorage.getItem("tour.v1")) localStorage.setItem("tour.v1", JSON.stringify({ intro: 1, board: 1 })); } catch (_) { /* よい */ }
      });
    });
  });
};
