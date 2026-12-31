// 廊下の最初の絵（103 の続き）: 開いて最初の1枚は、見えている所と左右1画面分だけを描き、全体は手が空いたときに描き直す。
// 見た目が変わらないこと、描いていない所が見えないこと、押せる所と季節の飾りが今までどおりなことを確かめ、写真を記録に出す
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => { try { localStorage.clear(); for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1"); } catch (_) { /* よい */ } });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const out = (name, buf) => {
  if (!process.env.CI) return;
  const b64 = buf.toString("base64"), n = Math.ceil(b64.length / 60000);
  for (let i = 0; i < n; i++) console.log(`SHOT ${name} ${i + 1}/${n} ${b64.slice(i * 60000, (i + 1) * 60000)}`);
};
const S = (page, f, a) => page.evaluate(([f, a]) => window.School[f](...(a || [])), [f, a]);

for (const [school, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
  test(`廊下の最初の絵（${school}）: 最初は見えている所だけを描き、あとで全体を描く。描いた所の見た目は全体と同じ`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await page.addInitScript(() => { window.__noIdleRebuild = true; });
    await page.goto(`index.html${hash}`);
    await expect.poll(() => page.evaluate(() => window.School && window.School._corrPerf && window.School._corrPerf().n), { timeout: 30_000 }).toBeGreaterThan(0);
    const clip = await S(page, "_statClip");
    expect(clip, "最初は一部だけ描く").toBeTruthy();
    const cam = await S(page, "_camU");
    expect(clip.x0 <= cam && cam < clip.x1).toBe(true);
    // 一部だけ描いたものと全体を描いたものを、同じ廊下の様子（データが届く前・届いたあと）で比べる
    const W = await page.evaluate(() => window.School._debug().worldW);
    const lite = await S(page, "_statCheck");
    console.log(`FIRST ${testInfo.project.name} ${school}: 最初に描いた幅 ${clip.x0}〜${clip.x1}（全体 ${W * 2}）、色の指紋 一部=${lite.part} 全体=${lite.whole}、色がちがう点 ${lite.diff}/${lite.px}（いちばん大きいちがい ${lite.max}）`);
    // PC の CI では、ふちのなめらかにする計算で、50点ほどが 255 のうち 2 だけちがうことがある（目では分からない）。それより大きいちがいはない
    expect(lite.max, "一部だけ描いた所は、全体を描いたときと同じ（色のちがいは 255 のうち 4 まで）").toBeLessThanOrEqual(4);
    expect(lite.diff, "一部だけ描いた所は、全体を描いたときと同じ（ちがう点は 0.1% まで）").toBeLessThanOrEqual(lite.px * 0.001);
    await expect.poll(() => page.evaluate(() => window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
    await page.waitForTimeout(500);
    const full = await S(page, "_statCheck");
    console.log(`FIRST ${testInfo.project.name} ${school}: データが届いたあと、色の指紋 一部=${full.part} 全体=${full.whole}、色がちがう点 ${full.diff}/${full.px}（いちばん大きいちがい ${full.max}）`);
    // PC の CI では、ふちのなめらかにする計算で、50点ほどが 255 のうち 2 だけちがうことがある（目では分からない）。それより大きいちがいはない
    expect(full.max, "データが届いたあとも同じ（色のちがいは 255 のうち 4 まで）").toBeLessThanOrEqual(4);
    expect(full.diff, "データが届いたあとも同じ（ちがう点は 0.1% まで）").toBeLessThanOrEqual(full.px * 0.001);
    // 描いていない所へ目を向けると、全体を描く
    await S(page, "_look", [W - 10]);
    await expect.poll(() => S(page, "_statClip"), { timeout: 5000 }).toBeNull();
  });
}

test("廊下の最初の絵: 描き直す前に歩いて先へ進んでも、描いていない所は見えない。押せる所と1月の飾りは今までどおり（写真）", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const P = testInfo.project.name;
  await page.addInitScript(() => { window.__noIdleRebuild = true; });
  await page.clock.setFixedTime(new Date("2027-01-01T03:00:00Z"));
  await page.goto("index.html#/");
  await expect.poll(() => page.evaluate(() => window.School && window.School._corrPerf && window.School._corrPerf().n), { timeout: 30_000 }).toBeGreaterThan(0);
  expect(await S(page, "_statClip")).toBeTruthy();
  await page.addStyleTag({ content: ".tap-banner { display: none !important; }" });
  out(`${P}_最初の1枚`, await page.screenshot({ scale: "css" }));
  // 床を押して、先へ歩く（描いた幅の外へ）
  const box = await page.locator("#school-canvas").boundingBox();
  for (let k = 0; k < 6; k++) {
    const before = await S(page, "_camU");
    await page.mouse.click(box.x + box.width * 0.92, box.y + box.height * 0.8);
    await page.waitForTimeout(1200);
    const clip = await S(page, "_statClip");
    const cam = await S(page, "_camU");
    const vw = await page.evaluate(() => Math.ceil(document.getElementById("school-canvas").width / window.School._debug().K));
    // 見えている幅は、いつも描いてある（一部だけのときは、その幅の中）
    if (clip) expect(cam >= clip.x0 && cam + vw <= clip.x1, `見えている所 ${cam}〜${cam + vw} が描いた幅 ${clip.x0}〜${clip.x1} の中`).toBe(true);
    if (!clip) { console.log(`FIRST ${P}: ${k + 1}回目に歩いた所（${before}→${cam}）で全体を描いた`); break; }
  }
  expect(await S(page, "_statClip"), "先へ進むと全体を描く").toBeNull();
  out(`${P}_歩いて先へ進んだ所`, await page.screenshot({ scale: "css" }));
  // 押せる所（教室の名札）と、1月の飾り
  expect((await page.evaluate(() => window.School._debug())).month).toBe(1);
  const plates = await page.locator("#school-overlay .plate-label").count();
  expect(plates, "教室の名札").toBeGreaterThan(5);
  await S(page, "_look", [45]);
  await page.waitForTimeout(600);
  out(`${P}_1月の飾り_入り口`, await page.screenshot({ scale: "css" }));
});

// 指示書 106: 開いてすぐ、廊下の端まで勢いよくなぞっても、描かれていない所が出ない。
// 毎コマ、廊下の絵が見せた幅（_corrPerf().view: 見せる幅と、一部だけ描いているときの描いた幅）を、ページの中で見張る
test("廊下の最初の絵（106）: 開いてすぐ端まで勢いよくなぞっても、描かれていない所が出ない", async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => { window.__noIdleRebuild = true; });
  await page.goto("index.html#/");
  await expect.poll(() => page.evaluate(() => window.School && window.School._corrPerf && window.School._corrPerf().n), { timeout: 30_000 }).toBeGreaterThan(0);
  expect(await S(page, "_statClip"), "最初は一部だけ描く").toBeTruthy();
  await page.evaluate(() => {
    const W = (window.__edge = { frames: 0, bad: [], clipFrames: 0, last: -1 });
    const tick = () => {
      const p = window.School._corrPerf();
      if (p.n !== W.last) {
        W.last = p.n; W.frames++;
        const v = p.view;
        if (v) { W.clipFrames++; if (v[0] < v[2] || v[1] > v[3]) W.bad.push(`${v[0]}〜${v[1]} / ${v[2]}〜${v[3]}`); }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  // 右から左へ、短い間隔で大きくなぞるのを、廊下の右の端に着くまでくり返す
  const box = await page.locator("#school-canvas").boundingBox();
  const y = box.y + box.height * 0.75, end = async () => { const d = await page.evaluate(() => { const S = window.School; return { cam: S._camU(), W: S._debug().worldW * 2, vw: Math.ceil(document.getElementById("school-canvas").width / S._debug().K) }; }); return d.cam + d.vw >= d.W - 4; };
  for (let k = 0; k < 40 && !(await end()); k++) {
    await page.mouse.move(box.x + box.width * 0.9, y);
    await page.mouse.down();
    for (let s = 1; s <= 5; s++) await page.mouse.move(box.x + box.width * (0.9 - s * 0.16), y);
    await page.mouse.up();
    await page.waitForTimeout(60);
  }
  await page.waitForTimeout(800);
  const w = await page.evaluate(() => window.__edge);
  console.log(`EDGE106 見張ったコマ ${w.frames}（一部だけ描いていたコマ ${w.clipFrames}）、描いていない所が見えたコマ ${w.bad.length} ${w.bad.slice(0, 3).join(" ")}`);
  expect(w.clipFrames, "一部だけ描いている間を見張った").toBeGreaterThan(0);
  expect(await end(), "廊下の右の端まで来た").toBe(true);
  expect(w.bad, "描いていない所が見えたコマ").toEqual([]);
  expect(await S(page, "_statClip"), "端まで来たので全体を描いた").toBeNull();
});
