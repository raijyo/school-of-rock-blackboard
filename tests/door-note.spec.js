// 指示書 045 の確認: ドアの前の「○○: ドアを押すと入ります」と「向かっています」が、いつも全部読める（ほかの札やボタンが上に重ならない）。
// 相談室と検索の、外へ送るものの説明。ジャンルの言葉から教室を決めるところ
const { test, expect } = require("@playwright/test");
const { openMap, mapClick } = require("./school-helpers");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("m045")) { localStorage.clear(); sessionStorage.setItem("m045", "1"); }
      for (const k of ["corridor", "classroom", "staff", "board"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* 使えなくてもよい */ }
  });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
async function shot(page, testInfo, name) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `${name}.png`), scale: "css" });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}
const dbg = (page) => page.evaluate(() => window.School._debug());

// 言葉の全部が画面の中にあり、言葉の上のどの点を押しても、いちばん手前が言葉（ほかの札やボタンが重なっていない）
const noteSeen = (page) => page.evaluate(() => {
  const g = document.querySelector("#school-overlay .tap-going");
  if (!g) return { ok: false, why: "言葉がない" };
  const r = g.getBoundingClientRect();
  const inside = r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
  // 言葉は押せない（pointer-events: none）ので、確かめる間だけ押せるようにして、いちばん手前を見る
  const pe = g.style.pointerEvents;
  g.style.pointerEvents = "auto";
  const bad = [];
  for (const fx of [0.06, 0.25, 0.5, 0.75, 0.94]) for (const fy of [0.2, 0.5, 0.8]) {
    const x = r.left + r.width * fx, y = r.top + r.height * fy;
    const e = document.elementFromPoint(x, y);
    if (!e || !g.contains(e)) bad.push(`${Math.round(x)},${Math.round(y)}:${e ? (e.id || e.className || e.tagName) : "なし"}`);
  }
  g.style.pointerEvents = pe;
  // 押せない札・目印・ボタンも、見えているものは重なっていないこと
  const hit = (a) => a.width && a.left < r.right && a.right > r.left && a.top < r.bottom && a.bottom > r.top;
  const over = [...document.querySelectorAll("#school-overlay .tap-tag, #school-overlay .tap-mark, #school-overlay .school-sign, #school-overlay > .tap-help, #school-top")]
    .filter((e) => getComputedStyle(e).visibility !== "hidden" && !e.hidden && getComputedStyle(e).display !== "none" && hit(e.getBoundingClientRect()))
    .map((e) => e.textContent.trim().slice(0, 16) || e.className);
  return { ok: inside && !bad.length && !over.length, inside, bad, over, text: g.textContent, rect: [r.left, r.top, r.right, r.bottom].map(Math.round) };
});

const WIDTHS = [360, 390, 412];
for (const [label, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
  test(`ドアの前の案内（045）: ${label}の廊下の下のボタンを全部押し、「向かっています」と「ドアを押すと入ります」がどれも全部見える`, async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    const phone = testInfo.project.use.hasTouch;
    const widths = phone ? WIDTHS : [null];
    for (const w of widths) {
      if (w) await page.setViewportSize({ width: w, height: 740 });
      await page.goto("about:blank");
      await page.goto(`index.html${hash}`);
      await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
      await page.evaluate(() => window.School._speed(4));
      await openMap(page);
      const btns = page.locator(".school-map .map-room:not([disabled])");
      const n = await btns.count();
      expect(n).toBeGreaterThanOrEqual(5);
      for (let k = 0; k < n; k++) {
        const b = btns.nth(k);
        const name = (await b.textContent()).trim();
        await mapClick(page, b);
        // 歩いている間の「向かっています」（すでにドアの前なら出ない）
        await page.waitForTimeout(150);
        const walk = await noteSeen(page);
        if (walk.text && /向かっています/.test(walk.text)) expect(walk, `${w || "PC"} ${label} ${name}: 向かっています`).toMatchObject({ ok: true });
        await expect.poll(async () => (await dbg(page)).atDoor, { timeout: 15_000, message: `${name} のボタン` }).not.toBeNull();
        await expect(page.locator("#school-overlay .tap-going")).toContainText("ドアを押すと入ります");
        await page.waitForTimeout(300);
        const at = await noteSeen(page);
        if (!at.ok) await shot(page, testInfo, `045_隠れた_${label}_${w || "PC"}_${k}`);
        expect(at, `${w || "PC"} ${label} ${name}: ドアを押すと入ります`).toMatchObject({ ok: true });
        if (k === 2 && (w === 360 || !w)) await shot(page, testInfo, `045_ドアの前_${label}_${w || "PC"}`);
      }
    }
  });
}

test("相談室（045）: 下の説明が、実際の動き（黒板にいない名前は Wikidata と Wikipedia に送る）と合っている", async ({ page }) => {
  await page.goto("index.html#/career/");
  await expect(page.locator("#career")).toBeVisible({ timeout: 30_000 });
  const note = page.locator("#career .career-note");
  await expect(note).toContainText("黒板にいない人の名前は、調べるために Wikidata と Wikipedia に送ります");
  await expect(note).not.toContainText("答えや入力は、どこにも送りません");
});

test("教室の決め方（045）: ジャンルの言葉の一部だけで、おかしな教室にならない", async ({ page }) => {
  await page.goto("index.html#/career/");
  await expect(page.locator("#career")).toBeVisible({ timeout: 30_000 });
  const cases = {
    dubstep: "electronic", "rock opera": "rock", trap: "hiphop", "trip hop": "electronic", "trip-hop": "electronic", "ska punk": "rock",
    ska: "reggae", dub: "reggae", reggae: "reggae", opera: "classical", "symphonic metal": "rock", "heavy metal": "rock", "rhythm and blues": "soul",
    "r&b": "soul", "new jack swing": "soul", "drum and bass": "electronic", "baroque pop": "pop", "chamber pop": "pop", "k-pop": "pop",
    "folk rock": "folk", "hip hop": "hiphop", "deep house": "electronic", "dub poetry": "reggae", "blues rock": "blues", jazz: "jazz", trapeze: null,
  };
  const got = await page.evaluate((c) => Object.fromEntries(Object.keys(c).map((g) => [g, window.Career._roomOfGenre(g)])), cases);
  expect(got).toEqual(cases);
});
