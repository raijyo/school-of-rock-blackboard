// 指示書 094: 本物の YouTube の埋め込みプレーヤーで、校長室のレコードを1曲、最後まで流す。
// いちばん短い曲を選ぶ。曲の位置はプレーヤーの返事（getCurrentTime）で、10秒ごとにログへ書く。早送りはしない
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const SONGS = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "principal_songs.json"), "utf8")).songs;
const M1 = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "mystery.json"), "utf8"));
const solvedM1 = { started: true, have: [], used: [], docs: [], solved: Object.fromEntries(Object.keys(M1.puzzles).map((k) => [k, true])), placed: [], frames: null, hints: {}, doneAt: "2026-12-30", lastSay: "", notes: [], noteSeen: 0 };

async function shot(page, name) {
  const b64 = (await page.screenshot({ scale: "css" })).toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
  for (let i = 0; i < n; i++) console.log(`SHOT ${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
}
test("本物の YouTube で1曲を最後まで流す（指示書 094）", async ({ page }) => {
  const [key, sd] = Object.entries(SONGS).filter(([, v]) => /^[A-Za-z0-9_-]{11}$/.test(v.video_id || "")).sort((a, b) => (a[1].seconds || 999) - (b[1].seconds || 999))[0];
  console.log(`YT094 曲: ${sd.song}（${sd.seconds}秒）`);
  await page.addInitScript((m1) => {
    window.__realYT = true;
    try {
      if (sessionStorage.getItem("yt094")) return;
      sessionStorage.setItem("yt094", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
      localStorage.setItem("mystery.v1", JSON.stringify(m1));
      localStorage.setItem("principal.v1", JSON.stringify({ thanked: true }));
    } catch (_) { /* よい */ }
  }, solvedM1);
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log(`YT094 console: ${m.text().slice(0, 200)}`); });
  page.on("requestfailed", (r) => { if (/youtube|ytimg|googlevideo/.test(r.url())) console.log(`YT094 読めなかった: ${r.url().slice(0, 90)} ${r.failure() && r.failure().errorText}`); });
  await page.goto("index.html#/office/");
  await expect(page.locator("#office")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => !!(window.Office && window.Office._state().beat)), { timeout: 20_000 }).toBe(true);
  await page.evaluate((k) => window.Office._play(k), key);
  const t0 = Date.now();
  let last = null, pressed = false, ended = false, shots = 0;
  while (Date.now() - t0 < 10 * 60_000) {
    const s = await page.evaluate(() => window.Office._song());
    const d = await page.evaluate(() => window.Office._done());
    if (d.some((x) => x.album.length) && !s) { ended = true; last = d[d.length - 1]; break; }
    if (s) last = s;
    if (!s && last && !d.length) { console.log("YT094 曲が鳴らないまま、校長は先へ進んだ"); break; }
    if (s && s.at < 0.5 && Date.now() - t0 > 120_000) { console.log("YT094 2分たっても曲が進まないので、やめる"); break; }
    // 自動の再生が止められたら、ボタンを押す（人が押すのと同じ）
    if (!pressed && (await page.locator("#office .ofc-record").isVisible())) { pressed = true; console.log("YT094 「レコードをかける」が出たので押す"); await page.locator("#office .ofc-record").click(); }
    const pi = await page.evaluate(() => window.Office._player());
    console.log(`YT094 ${Math.round((Date.now() - t0) / 1000)}秒: ${s ? `段階=${s.phase} 曲の位置=${s.at.toFixed(1)}秒 長さ=${s.dur}秒 話した数=${s.log.filter((e) => e.ev === "show").length}` : "曲なし"} プレーヤー=${JSON.stringify(pi)}`);
    if (shots < 3 && Date.now() - t0 > shots * 40_000 + 15_000) { shots++; await shot(page, `YT094_${shots}`); }
    await page.waitForTimeout(10_000);
  }
  const fin = await page.evaluate(() => window.Office._done());
  const end = fin.length ? fin[fin.length - 1].log.find((e) => e.ev === "end") : null;
  console.log(`YT094 結果: 終わりまで=${ended} 最後の位置=${end ? end.at.toFixed(1) : "-"}秒 長さ=${fin.length ? fin[fin.length - 1].dur : "-"}秒 押した=${pressed}`);
  // プレーヤーは出て、API も返事をしているのに、一度も鳴らないまま読みこみ中のとき: YouTube の側がこの機械への配信を断っている。
  // 校長室のプログラムの失敗ではないので、試せなかったと書いて終える（報告の「確認できていない点」に書く）
  const pi = await page.evaluate(() => window.Office._player());
  if (!ended && pi && pi.ready && pi.api && pi.frame && (!last || (last.at || 0) < 0.5)) {
    console.log(`YT094 試せなかった: プレーヤーは出たが、曲が始まらない（${JSON.stringify(pi)}）。YouTube がこの機械に曲を送らなかった`);
    test.skip(true, "YouTube がこの機械に曲を送らなかった");
  }
  expect(ended, "曲が終わって先へ進んだ").toBe(true);
  expect(end.at, "曲の終わりまで流れた").toBeGreaterThanOrEqual(fin[fin.length - 1].dur - 2);
  void last;
});
