// 指示書 093: 友達に送ったときに出る絵（1200×630）を、本物の廊下の点の絵から一度だけ作る（作ったら、このファイルは消す）。
// 実在の人の写真は出さない（写真のファイルは読ませない）。外の画像作成サービスは使わない
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);

test("093 送ったときの絵を作る", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "PC だけ");
  await page.route(/\.(jpe?g|webp|gif)(\?|$)/i, (r) => r.abort());
  await page.route(/wikimedia|wikipedia|ytimg|scdn/, (r) => r.abort());
  await page.addInitScript(() => { try { for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1"); } catch (_) { /* よい */ } });
  await page.setViewportSize({ width: 1200, height: 630 });
  // 季節の飾りは月で変わるので、どの季節に送っても合う4月（桜）の廊下にする
  await page.clock.setFixedTime(new Date("2027-04-10T03:00:00Z"));
  await page.goto("index.html#/");
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(2500);
  await page.addStyleTag({ content: "#school-overlay, .school-top, #school-top, #mini-map, .mini-map, .school-hint, #items-open, .mys-note-open, .tap-help, .toast, #loading { display: none !important; }" });
  await page.evaluate(async () => {
    await document.fonts.ready;
    const d = document.createElement("div");
    d.style.cssText = "position:fixed;left:0;right:0;top:395px;height:215px;z-index:99999;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;background:rgba(23,48,31,.86);border-top:6px solid #f4f1e6;border-bottom:6px solid #f4f1e6;color:#f4f1e6;font-family:Yomogi,'Hiragino Maru Gothic ProN',sans-serif;";
    d.innerHTML = '<div style="font-size:112px;line-height:1;letter-spacing:.08em">音楽の学校</div><div style="font-size:40px;letter-spacing:.1em;color:#f3d86b">音楽の系譜を黒板で</div>';
    document.body.append(d);
  });
  await page.waitForTimeout(800);
  for (const [name, q] of [["share_q82", 82]]) {
    const b64 = (await page.screenshot({ type: "jpeg", quality: q })).toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    console.log(`MAKE093 ${name} ${Math.round((b64.length * 3) / 4 / 1024)}KB`);
    for (let i = 0; i < n; i++) console.log(`SHOT ${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
});
