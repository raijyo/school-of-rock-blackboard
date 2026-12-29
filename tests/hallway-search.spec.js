// 廊下から検索とリクエスト（指示書 022）の確認。スマホ（360×740・タッチ）と PC（1280×800・マウス）で動かす。
// 公開データベースと GitHub の返事は、固定のデータに置き換える（tests/mock-db.js。015 の確認と同じ）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");
const { mockDB } = require("./mock-db");

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  // 押せるものの初めの案内（023）は見たことにする
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("t-kept")) {
        localStorage.clear();
        for (const k of ["corridor", "classroom", "staff", "board"]) localStorage.setItem(`touch.tour.${k}`, "1");
        sessionStorage.setItem("t-kept", "1");
      }
    } catch (_) { /* 使えなくてもよい */ }
  });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

const scene = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene);
const listOf = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("school.requests") || "[]"));

async function shot(page, testInfo, name) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `${name}.png`), scale: "css" });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}

// 開く場所: 世界と日本の廊下、職員室、校内News
const PLACES = [
  ["世界の廊下", "#/", async (page) => expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor"), "#school .school-top .search-open"],
  ["日本の廊下", "#/jp/", async (page) => expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor"), "#school .school-top .search-open"],
  ["職員室", "#/staff/", async (page) => expect.poll(() => page.evaluate(() => window.School && window.School._staff && window.School._staff().scene), { timeout: 30_000 }).toBe("staff"), "#school .school-top .search-open"],
  ["校内News", "#/news", async (page) => expect(page.locator("#news")).toBeVisible({ timeout: 30_000 }), "#news .search-open"],
];
async function open(page, hash, ready) {
  await page.goto("about:blank");
  await page.goto(`index.html${hash}`);
  await ready(page);
  await page.waitForTimeout(300);
}
async function hallFind(page, opener, text) {
  if (await page.locator("#hall-search").isHidden()) await page.locator(opener).click();
  const input = page.locator("#hall-search-input");
  await expect(input).toBeVisible();
  await input.fill(text);
  await input.press("Enter");
}

for (const [label, hash, ready, opener] of PLACES) {
  test(`廊下の検索（022）: ${label}で、黒板にいる人・打ち間違い・黒板にいない実在の人・でたらめな文字が、015 と同じ結果になる`, async ({ page }) => {
    await mockDB(page);
    // 黒板にいない実在の人（固定のデータ）
    await open(page, hash, ready);
    await hallFind(page, opener, "Glasswing Orchestra");
    await expect(page.locator("#search-sheet .sheet-msg")).toHaveText("まだ黒板にいません");
    expect(await listOf(page), "係でない端末は入れない").toEqual([]);
    await expect(page.locator("#search-sheet")).not.toContainText("リクエスト");
    // でたらめな文字
    await hallFind(page, opener, "あsdfqwzx");
    await expect(page.locator("#search-sheet .sheet-msg")).toHaveText("見つかりませんでした。つづりを確かめてみてください");
    // 打ち間違い → もしかして
    const jp = hash.startsWith("#/jp/");
    if (!jp) {
      await hallFind(page, opener, "Led Zepelin");
      await expect(page.locator("#search-sheet .sheet-go", { hasText: "Led Zeppelin" })).toBeVisible();
      // 黒板にいる人 → その人の教室の黒板へ
      await hallFind(page, opener, "Queen");
      await expect(page).toHaveTitle(/の教室 — Queen$/, { timeout: 10_000 });
      await expect(page.locator("#classroom")).toBeVisible();
      await expect(page.locator("#hall-search")).toBeHidden();
    } else {
      // 日本の学校で世界の人を探したとき → 世界の学校にいます
      await hallFind(page, opener, "Queen");
      await expect(page.locator("#search-sheet")).toContainText("世界の学校にいます");
      const go = page.locator("#search-sheet .sheet-go", { hasText: "クイーン" });
      await go.click();
      await expect(page).toHaveTitle(/^ロックの教室 — Queen$/, { timeout: 10_000 });
    }
  });
}

test("廊下の検索（022）: 日本の廊下で日本の学校にいる人を探すと、その人の教室の黒板へ。候補は全部の教室から出る", async ({ page }) => {
  await mockDB(page);
  await open(page, "#/jp/", PLACES[1][2]);
  await page.locator("#school .school-top .search-open").click();
  const info = await page.evaluate(() => {
    const opts = [...document.querySelectorAll("#hall-list option")].map((o) => o.value);
    return { n: opts.length, sample: opts.slice(0, 3) };
  });
  expect(info.n, "候補の数（全部の教室の人）").toBeGreaterThan(100);
  const who = await page.evaluate(() => {
    const opts = [...document.querySelectorAll("#hall-list option")].map((o) => o.value);
    return opts.find((v) => /（.+）$/.test(v)) || opts[0];
  });
  await page.locator("#hall-search-input").fill(who);
  await page.locator("#hall-search-input").press("Enter");
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 10_000 });
  expect(await page.evaluate(() => location.hash)).toMatch(/^#\/jp\/room\//);
});

test("廊下の検索（022）: 係の端末では、廊下だけで「検索 → リクエストに入る → 一覧 → まとめて送るのリンク」まで行ける", async ({ page }, testInfo) => {
  await mockDB(page);
  await page.goto("index.html#/request-on");
  await expect.poll(() => page.evaluate(() => location.hash)).toBe("#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  const req = page.locator("#school .school-top .requests-open");
  await expect(req).toBeVisible();
  await hallFind(page, "#school .school-top .search-open", "Glasswing Orchestra");
  await expect(page.locator("#search-sheet .sheet-msg")).toContainText("Glasswing Orchestra");
  await expect(page.locator("#search-sheet .sheet-msg")).toContainText("は、まだ黒板にいません。足す候補に入れました");
  await shot(page, testInfo, "022_廊下_リクエストに入れた");
  // 同じ人をもう一度: 「null」が付かない（015 で見つけた直し）
  await hallFind(page, "#school .school-top .search-open", "Glasswing Orchestra");
  await expect(page.locator("#search-sheet .sheet-msg")).toHaveText("Glasswing Orchestraは、まだ黒板にいません。足す候補に入れてあります");
  await expect(req.locator(".requests-count")).toHaveText(" 1");
  await page.locator(".hall-search-close").click();
  await expect(page.locator("#hall-search")).toBeHidden();
  await req.click();
  await expect(page.locator("#requests")).toBeVisible();
  await expect(page.locator("#requests .requests-title")).toHaveText("リクエスト（まだ送っていない人 1人）");
  const href = await page.locator("#requests a.requests-go").getAttribute("href");
  expect(href).toContain("github.com/raijyo/school-of-rock-blackboard/issues/new");
  await shot(page, testInfo, "022_廊下_リクエストの一覧");
  // 消せる
  await page.locator("#requests .heart-del").first().click();
  expect(await listOf(page)).toEqual([]);
});

test("廊下の検索（022）: 係でない端末には、廊下にリクエストの表示が出ない", async ({ page }) => {
  await open(page, "#/", PLACES[0][2]);
  await expect(page.locator("#school .school-top .requests-open")).toBeHidden();
  await page.locator("#school-menu-open").click();
  await expect(page.locator("#school-menu")).not.toContainText("リクエスト");
});

// 世界と日本のすべての教室の前に立ち、上のボタンが教室の名札に重ならない。ボタンはどれも縦横44px 以上
for (const [label, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
  test(`廊下の検索（022）: ${label}のすべての教室の前で、上のボタンが名札に重ならず、44px 以上`, async ({ page }, testInfo) => {
    await open(page, hash, PLACES[0][2]);
    const d = await page.evaluate(() => window.School._debug());
    const xs = [...d.doors.map((x) => x.x), ...d.specials.map((x) => x.x)];
    for (const x of xs) {
      await page.evaluate((x) => window.School._look(x), x);
      await page.waitForTimeout(120);
      const r = await page.evaluate(() => {
        const rect = (el) => el.getBoundingClientRect();
        const btns = [...document.querySelectorAll("#school .school-top button")].filter((b) => !b.hidden && rect(b).width > 0);
        const plates = [...document.querySelectorAll("#school-overlay .plate-label")].map(rect).filter((p) => p.right > 0 && p.left < innerWidth);
        const hit = [];
        for (const b of btns) for (const p of plates) {
          const a = rect(b);
          if (Math.min(a.right, p.right) - Math.max(a.left, p.left) > 0 && Math.min(a.bottom, p.bottom) - Math.max(a.top, p.top) > 0) hit.push(b.textContent);
        }
        return { hit, small: btns.filter((b) => rect(b).width < 44 || rect(b).height < 44).map((b) => b.textContent), n: btns.length };
      });
      expect(r.n).toBeGreaterThanOrEqual(2);
      expect(r.hit, `x=${x} で名札に重なるボタン`).toEqual([]);
      expect(r.small, "44px より小さいボタン").toEqual([]);
    }
    await page.locator("#school-menu-open").click();
    const small = await page.evaluate(() => [...document.querySelectorAll("#school-menu button")].filter((b) => b.getBoundingClientRect().height < 44).map((b) => b.textContent));
    expect(small, "メニューの中のボタン").toEqual([]);
    await shot(page, testInfo, `022_廊下_${label}_メニュー`);
  });
}

test("廊下の検索（022）: 検索を開いている間はプレーヤーが動かず、閉じたあとは今までどおり歩ける（×・Esc・戻る）", async ({ page }, testInfo) => {
  await open(page, "#/", PLACES[0][2]);
  const me = async () => (await page.evaluate(() => window.School._debug())).me;
  const floorTap = async () => {
    const d = await page.evaluate(() => window.School._debug());
    const p = await page.evaluate(({ x, y }) => window.School._toScreen(x, y), { x: d.me.x + 40, y: d.floorFar + 30 });
    if (testInfo.project.use.hasTouch) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y);
  };
  for (const how of ["×", "Esc", "戻る"]) {
    await page.locator("#school .school-top .search-open").click();
    await expect(page.locator("#hall-search")).toBeVisible();
    const m0 = await me();
    await floorTap();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.down("ArrowLeft"); await page.waitForTimeout(300); await page.keyboard.up("ArrowLeft");
    await page.waitForTimeout(600);
    const m1 = await me();
    expect(Math.abs(m1.x - m0.x) + Math.abs(m1.y - m0.y), `${how}: 開いている間は動かない`).toBeLessThan(1);
    if (how === "×") await page.locator(".hall-search-close").click();
    else if (how === "Esc") await page.keyboard.press("Escape");
    else await page.goBack();
    await expect(page.locator("#hall-search"), `${how} で閉じる`).toBeHidden();
    expect(await scene(page)).toBe("corridor");
    expect(await page.evaluate(() => location.hash)).toBe("#/");
    await floorTap();
    await expect.poll(async () => { const m = await me(); return Math.abs(m.x - m1.x) + Math.abs(m.y - m1.y); }, { timeout: 3000, message: `${how}: 閉じたあとは歩ける` }).toBeGreaterThan(5);
    await page.waitForTimeout(800);
  }
});

test("廊下の検索（022）: スマホで文字入力の画面が出た高さ（360×400）でも、入力欄と結果の1件目が見える", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "スマホだけ");
  await mockDB(page);
  await page.setViewportSize({ width: 360, height: 400 });
  await open(page, "#/", PLACES[0][2]);
  await hallFind(page, "#school .school-top .search-open", "Led Zepelin");
  await expect(page.locator("#search-sheet .sheet-go", { hasText: "Led Zeppelin" })).toBeVisible();
  const r = await page.evaluate(() => {
    const i = document.getElementById("hall-search-input").getBoundingClientRect();
    const first = document.querySelector("#search-sheet .sheet-line, #search-sheet .sheet-msg").getBoundingClientRect();
    return { i: [i.top, i.bottom], first: [first.top, first.bottom], h: innerHeight };
  });
  expect(r.i[0]).toBeGreaterThanOrEqual(0);
  expect(r.i[1]).toBeLessThanOrEqual(r.h);
  expect(r.first[0], "結果は入力欄の下").toBeGreaterThanOrEqual(r.i[1]);
  expect(r.first[1], "結果の1件目が見える").toBeLessThanOrEqual(r.h);
  await shot(page, testInfo, "022_廊下_文字入力の高さ");
});

test("廊下の検索（022）: スマホの係の端末で、教室の上のバーの検索の欄を押すと広がり、名前全体が見える", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "スマホだけ");
  await mockDB(page);
  await page.goto("index.html#/request-on");
  await expect.poll(() => page.evaluate(() => location.hash)).toBe("#/");
  await page.goto("about:blank");
  await page.goto("index.html#/room/rock/");
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  const input = page.locator("#search-input");
  const before = (await input.boundingBox()).width;
  await input.click();
  await input.fill("Red Hot Chili Peppers");
  await page.waitForTimeout(200);
  const r = await input.evaluate((el) => ({ w: el.clientWidth, sw: el.scrollWidth }));
  console.log(`BARSEARCH 前 ${before.toFixed(0)}px → 押したあと ${r.w}px（文字の幅 ${r.sw}px）`);
  expect(r.sw, "打った名前が全部入る").toBeLessThanOrEqual(r.w + 1);
  await shot(page, testInfo, "022_教室_検索の欄");
});

// 報告用の画像: 廊下の右上、検索を開いたところ、職員室と校内News の検索
test("廊下の検索（022）: 画像", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await mockDB(page);
  await open(page, "#/", PLACES[0][2]);
  await shot(page, testInfo, "022_廊下_右上");
  await hallFind(page, "#school .school-top .search-open", "Led Zepelin");
  await expect(page.locator("#search-sheet .sheet-go", { hasText: "Led Zeppelin" })).toBeVisible();
  await shot(page, testInfo, "022_廊下_検索");
  await open(page, "#/staff/", PLACES[2][2]);
  await hallFind(page, "#school .school-top .search-open", "Glasswing Orchestra");
  await expect(page.locator("#search-sheet .sheet-msg")).toHaveText("まだ黒板にいません");
  await shot(page, testInfo, "022_職員室_検索");
  await open(page, "#/news", PLACES[3][2]);
  await shot(page, testInfo, "022_校内News");
});
