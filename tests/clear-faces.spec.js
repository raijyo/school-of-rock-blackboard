// 指示書 064 の確認: 窓の顔を画面の細かさのまま出す（HTML で重ねる）、1人の人を先に、額の壁のうしろに貼り紙を出さない、札の字が読める。
// 額の写真は、並びの答えが分からないように、札のところだけを撮る
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");
const GRAPH = require("./graph-data").loadGraph();
const BYID = new Map(GRAPH.nodes.map((n) => [n.id, n]));

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try { localStorage.clear(); for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1"); } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
async function shot(page, testInfo, name, clip) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `${name}.png`), scale: "css", clip });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());
const peeks = (page) => page.evaluate(() => window.School._peeks());
async function corridor(page, hash) {
  await page.goto(`index.html${hash}`);
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
}
// 顔がいちばん上まで出た人を待つ
async function waitFace(page) {
  let got = null;
  await expect.poll(async () => {
    const now = (await peeks(page)).now.filter((p) => p.shown && p.shown.face && p.shown.off === 0 && p.shown.alpha > 0.99);
    got = now[0] || null;
    return !!got;
  }, { timeout: 30_000, intervals: [100] }).toBe(true);
  return got;
}
const winOf = (page, i) => page.locator(`#school-overlay .peek-win[data-i="${i}"]`);

for (const [label, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
  test(`窓の顔（064）: ${label}の廊下で、顔は HTML で画面の細かさのまま出て、大きさが足り、窓からずれない`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await corridor(page, hash);
    const p = await waitFace(page);
    const win = winOf(page, p.i), face = win.locator(".peek-face");
    await expect(face).toHaveAttribute("data-id", p.id);
    const min = testInfo.project.use.isMobile ? 40 : 56;
    const fb = await face.boundingBox();
    expect(fb.width, "顔の直径（px）").toBeGreaterThanOrEqual(min);
    // 写真のシートを背景にしている（廊下の粗い点で描き直していない）
    expect(await face.evaluate((e) => getComputedStyle(e).backgroundImage)).toMatch(/faces-|room-/); // 教室ごとの小さなまとまり（指示書 088）からも
    // 顔の丸が、窓の中に入っている（窓の外は切る）
    const wb = await win.boundingBox();
    expect(fb.x).toBeGreaterThanOrEqual(wb.x - 0.5);
    expect(fb.x + fb.width).toBeLessThanOrEqual(wb.x + wb.width + 0.5);
    expect(fb.y + fb.height).toBeLessThanOrEqual(wb.y + wb.height + 0.5);
    // 窓は、そのドアの上にある
    const d = await dbg(page);
    const door = d.doors[p.i];
    const doorScreen = (door.x - d.camX) * d.scale;
    const c = wb.x + wb.width / 2;
    expect(Math.abs(c - doorScreen), "窓はドアの上").toBeLessThan(30 * d.scale / 2);
    // 拡大した写真（顔と窓のまわり）
    const pad = 24;
    await shot(page, testInfo, `064_窓の顔_${label}`, { x: Math.max(0, wb.x - pad), y: Math.max(0, wb.y - pad), width: wb.width + pad * 2, height: wb.height + pad * 2 });
    // 景色を横に動かしている間も、窓とドアの位置の差が変わらない（ずれない）
    const offs = [];
    for (let k = 0; k < 8; k++) {
      await page.evaluate(([x]) => window.School._look(x), [door.x + (k - 4) * 3]);
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const dd = await dbg(page);
      const b = await win.boundingBox().catch(() => null);
      if (!b) continue;
      offs.push(b.x + b.width / 2 - (dd.doors[p.i].x - dd.camX) * dd.scale);
    }
    expect(offs.length, "動かしている間も顔が出ている").toBeGreaterThan(3);
    expect(Math.max(...offs) - Math.min(...offs), "窓とドアの差（px）").toBeLessThan(2.5);
  });
}

test("窓の顔（064）: 写真のある1人の人がいる教室では、バンドは出ない", async ({ page }) => {
  test.setTimeout(90_000);
  await corridor(page, "#/");
  await page.evaluate(() => window.School._speed(4));
  const seen = [];
  const until = Date.now() + 20_000;
  while (Date.now() < until && seen.length < 6) {
    for (const p of (await peeks(page)).now) if (p.face && !seen.some((q) => q.id === p.id)) seen.push(p);
    await page.waitForTimeout(150);
  }
  expect(seen.length).toBeGreaterThan(0);
  // その教室に、写真のある1人の人がいるか（graph の human）
  const solo = (room) => GRAPH.nodes.some((n) => n.rooms && n.rooms[0] === room && n.human === true);
  for (const p of seen) if (solo(p.room)) expect(BYID.get(p.id).human, `${p.name}（${p.room}）は1人の人`).toBe(true);
});

for (const [label, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
  test(`額の壁（064）: ${label}の廊下で、うしろに貼り紙が重ならず、札の字が最後まで読める`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    await corridor(page, hash);
    await expect(page.locator("#school-overlay .frames-plate"), "謎解きを始める前は出ない").toBeHidden();
    await page.evaluate(() => { const m = window.Mystery.peek(); m.started = true; });
    const s = (await dbg(page)).spots.find((q) => q.kind === "frames");
    await page.evaluate((x) => window.School._look(x), s.x + s.w / 2);
    await page.waitForTimeout(400);
    const plate = page.locator("#school-overlay .frames-plate");
    await expect(plate).toBeVisible();
    await expect(plate).toHaveText("教えた者から、教わった者へ");
    // 字がはみ出さない（最後まで読める）、画面の中
    const fit = await plate.evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth, fs: parseFloat(getComputedStyle(e).fontSize) }));
    expect(fit.sw, "字が札に収まる").toBeLessThanOrEqual(fit.cw + 1);
    expect(fit.fs, "字の大きさ").toBeGreaterThanOrEqual(12);
    const pb = await plate.boundingBox();
    const vw = page.viewportSize().width;
    expect(pb.x).toBeGreaterThanOrEqual(0);
    expect(pb.x + pb.width).toBeLessThanOrEqual(vw);
    // 額の横木と額のあいだ（069 からホールの額は大きく、上へ。半ドット 78〜80）は、壁の色のまま（うしろに貼り紙がない）
    const same = await page.evaluate(([sx]) => {
      const cv = document.getElementById("school-canvas");
      const g = cv.getContext("2d"), d = window.School._debug(), K = d.K;
      const hx = (Math.round(sx * 2) - 4 - Math.round(d.camX * 2)) * K + Math.floor(K / 2); // 半ドット → 画面の画素（額を吊るひもをよける）
      const px = (hy) => [...g.getImageData(hx, hy * K + Math.floor(K / 2), 1, 1).data].slice(0, 3);
      return { a: px(78), b: px(80) };
    }, [s.x + s.w / 2]);
    expect(same.b, "額の上に貼り紙が見えない").toEqual(same.a);
    // 札のまわりだけを撮る（額の並びは写さない）
    await shot(page, testInfo, `064_額の札_${label}`, { x: Math.max(0, pb.x - 12), y: pb.y - 6, width: Math.min(vw, pb.width + 24), height: pb.height + 12 });
  });
}
