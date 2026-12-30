// 指示書 038 の確認: 案内図のボタンはドアの前で止まる、相談室で黒板にいない人を入れたとき、右上のボタンと札の重なり。
// スマホ（360×740・タッチ）と PC（1280×800・マウス）で動かす
const { test, expect } = require("@playwright/test");
const { openMap, mapClick } = require("./school-helpers");
require("./tour-off")(test);
const { mockDB } = require("./mock-db");
const fs = require("fs");
const path = require("path");

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("m038")) { localStorage.clear(); sessionStorage.setItem("m038", "1"); }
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
const listOf = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("school.requests") || "[]"));
async function becomeRequester(page) {
  await page.goto("index.html#/request-on");
  await expect.poll(() => page.evaluate(() => location.hash)).toBe("#/");
}

for (const [label, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
  test(`案内図（038）: ${label}の学校の下のボタンを全部押すと、どれもドアの前で止まり、入らない。そのあとドアを押すと入る`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.goto(`index.html${hash}`);
    await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
    await page.evaluate(() => window.School._speed(4));
    await openMap(page);
    const btns = page.locator(".school-map .map-room:not([disabled])");
    const n = await btns.count();
    expect(n).toBeGreaterThanOrEqual(5);
    for (let k = 0; k < n; k++) {
      const b = btns.nth(k);
      const want = await b.evaluate((el) => (el.dataset.special ? `door-${el.dataset.special}` : null));
      await mapClick(page, b);
      await expect.poll(async () => (await dbg(page)).atDoor, { timeout: 15_000, message: `${k} 番目のボタン` }).not.toBeNull();
      const d = await dbg(page);
      if (want) expect(d.atDoor).toBe(want);
      await expect(page.locator("#school-overlay .tap-going")).toContainText("ドアを押すと入ります");
      await expect(page.locator(`#school-overlay .tap-mark.hot[data-id="${d.atDoor}"]`)).toHaveCount(1);
      await page.waitForTimeout(400);
      expect((await dbg(page)).scene, "入らない").toBe("corridor");
      if (k === 0) {
        await shot(page, testInfo, `038_ドアの前_${label}`);
        // すでに前にいるときに押しても入らず、同じ案内
        await mapClick(page, b);
        await page.waitForTimeout(400);
        expect((await dbg(page)).scene).toBe("corridor");
        await expect(page.locator("#school-overlay .tap-going")).toContainText("ドアを押すと入ります");
      }
    }
    // 最後のドアの名札を押すと入る
    const last = (await dbg(page)).atDoor;
    const sp = last.replace(/^door-/, "");
    const plate = page.locator(`.plate-label.special[data-special="${sp}"]`);
    await plate.click();
    await expect.poll(async () => page.evaluate(() => (window.School._debug().scene !== "corridor") || document.getElementById("school").hidden), { timeout: 15_000 }).toBe(true);
  });
}

// ---- 進路相談室で、黒板にいない人を入れる
async function openCareer(page) {
  await page.goto("index.html#/career/");
  await expect(page.locator("#career-input")).toBeVisible({ timeout: 30_000 });
}
async function ask(page, name) {
  await page.locator("#career-input").fill(name);
  await page.locator("#career-input").press("Enter");
}
async function answerAll(page) {
  for (let i = 0; i < 8; i++) {
    const ans = page.locator("#career-ask .career-ans");
    if (!(await ans.count())) break;
    await ans.first().click();
    await page.waitForTimeout(120);
  }
  await expect(page.locator("#career-result .career-card").first()).toBeVisible({ timeout: 10_000 });
}

test("相談室（038）: 係の端末で、つながる人がいる人（Glasswing Orchestra）を入れると、Wikidata のつながりから相談でき、最後に1回だけ聞く", async ({ page }, testInfo) => {
  await mockDB(page);
  await becomeRequester(page);
  await openCareer(page);
  await ask(page, "Glasswing Orchestra");
  await expect(page.locator("#career-talk")).toContainText("Glasswing Orchestraは、Queenなどとつながりがありました");
  expect(await listOf(page), "名前を入れただけでは増えない").toEqual([]);
  await expect(page.locator("body")).not.toContainText("受け付けました");
  await shot(page, testInfo, "038_相談室_つながり");
  await expect(page.locator("#career-ask .career-ans").first()).toBeVisible();
  expect(await listOf(page)).toEqual([]);
  await answerAll(page);
  const path0 = page.locator("#career-result .career-card").first().locator(".career-path");
  await expect(path0).toContainText("Glasswing Orchestra");
  await expect(path0).toContainText("まだ黒板にいない人");
  await expect(path0).toContainText("Queen");
  await expect(path0).toContainText("出典: Wikidata");
  await expect(page.locator("#career-ask .career-addq")).toContainText("Glasswing Orchestraを黒板に加えてほしい？");
  await shot(page, testInfo, "038_相談室_最後の質問");
  await page.locator("#career-ask .career-add-yes").click();
  await expect(page.locator("#career-ask .career-addq")).toContainText("加えてほしい人の一覧に入れたよ");
  expect((await listOf(page)).map((x) => x.qid)).toEqual(["Q9000002"]);
  // 選び直しても、もう聞かない
  await page.locator('#career-ask [data-mode="nope"]').click();
  await expect(page.locator("#career-ask .career-addq")).toHaveCount(0);
  // 同じ人をもう一度入れても、「リクエスト済み」で終わらず、相談が続き、質問は出ない
  await page.locator("#career-ask button", { hasText: "最初から" }).click();
  await ask(page, "Glasswing Orchestra");
  await expect(page.locator("#career-ask .career-ans").first()).toBeVisible();
  await expect(page.locator("body")).not.toContainText("リクエスト済み");
  await answerAll(page);
  await expect(page.locator("#career-ask .career-addq")).toHaveCount(0);
  expect((await listOf(page)).length).toBe(1);
});

test("相談室（038）: 教室だけ分かる人（いいえ）・何も分からない人（教室を選ぶ）・途中でやめた人・通信が切れたとき", async ({ page }, testInfo) => {
  await mockDB(page);
  await becomeRequester(page);
  await openCareer(page);
  // 教室だけ分かる: 似た教室の人から。最後に「いいえ」
  await ask(page, "Mira Testwood");
  await expect(page.locator("#career-talk")).toContainText("Mira Testwoodは、ポップの人のようですね");
  await answerAll(page);
  await expect(page.locator("#career-result .career-path").first()).toContainText("直接のつながりは見つかっていません");
  await page.locator("#career-ask .career-add-no").click();
  await expect(page.locator("#career-ask .career-addq")).toHaveCount(0);
  expect(await listOf(page)).toEqual([]);
  // 何も分からない: 教室を選んで始められる。途中でやめたときは聞かない
  await page.locator("#career-ask button", { hasText: "最初から" }).click();
  await ask(page, "Nanimo Testo");
  await expect(page.locator("#career-ask .career-pickroom").first()).toBeVisible();
  await shot(page, testInfo, "038_相談室_教室を選ぶ");
  // 教室を押したら、すぐ質問が始まる（raijyo さん 2026-12-30「選んでも何も起きない」）
  await page.locator('#career-ask .career-pickroom[data-room="rock"]').click();
  await expect(page.locator("#career-talk")).toContainText("ロックの教室で、Nanimo Testoに近い人");
  await expect(page.locator("#career-ask .career-ans").first()).toBeVisible();
  await page.goto("index.html#/");
  await openCareer(page);
  expect(await listOf(page)).toEqual([]);
  // 係の端末でも、通信が切れたときは止まらずに言い、一覧は増えない
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await mockDB(page, { offline: true });
  await ask(page, "Glasswing Orchestra");
  await expect(page.locator("#career-talk")).toContainText("いま調べられません");
  await expect(page.locator("#career-ask button", { hasText: "もう一度入れる" })).toBeVisible();
  expect(await listOf(page)).toEqual([]);
});

test("相談室: 黒板にいない人は、記事のつながり・ジャンル・年の近い人から、その人の名前のまま相談できる。教室はあとから変えられる", async ({ page }, testInfo) => {
  await mockDB(page);
  await openCareer(page);
  await ask(page, "雨宿りテスト団");
  await expect(page.locator("#career-talk")).toContainText("雨宿りテスト団は、", { timeout: 15_000 });
  await expect(page.locator("#career-talk")).toContainText("Queenなどとつながりがありました");
  await expect(page.locator("#career-ask .career-ans").first()).toBeVisible();
  await shot(page, testInfo, "相談室_黒板にいない人");
  await page.locator("#career-ask .career-other").click();
  await expect(page.locator("#career-ask .career-pickroom").first()).toBeVisible();
  await page.locator('#career-ask .career-pickroom[data-room="reggae"]').click();
  await expect(page.locator("#career-talk")).toContainText("レゲエ・スカの教室で、雨宿りテスト団に近い人");
  await answerAll(page);
  await expect(page.locator("#career-result .career-card")).toHaveCount(3);
  await expect(page.locator("#career-result")).toContainText(/同じジャンル（ska punk）|ジャンルの近い人/);
  // どの教室を選んでも、質問か結果が出る
  for (let i = 0; ; i++) {
    await page.locator("#career-ask .career-other").click();
    const n = await page.locator("#career-ask .career-pickroom").count();
    if (i >= n) break;
    const b = page.locator("#career-ask .career-pickroom").nth(i), room = await b.innerText();
    await b.click();
    await expect(page.locator("#career-talk"), room).toContainText(`${room}の教室で`);
    await expect(page.locator("#career-ask .career-ans").first(), room).toBeVisible();
  }
});

test("相談室（075）: 記事の内容が近い人が、ほかの教室のポップの人ばかりでも、3枚のうち2枚以上は決まった教室（ジャズ）の人になる", async ({ page }) => {
  await mockDB(page);
  await openCareer(page);
  await ask(page, "Testo Fusion Ensemble");
  await expect(page.locator("#career-talk")).toContainText("Testo Fusion Ensembleは、", { timeout: 15_000 });
  await answerAll(page);
  const live = await page.evaluate(() => window.Career._live());
  expect(live.outs[0].room).toBe("jazz");
  expect(live.results.filter((x) => x.room === "jazz").length, JSON.stringify(live.results.map((x) => x.name))).toBeGreaterThanOrEqual(2);
});

test("相談室（075）: つながりの問い合わせだけ遅いときも、ジャンルから15秒以内に質問が始まる", async ({ page }) => {
  await mockDB(page, { linksSlow: 20_000 });
  await openCareer(page);
  const t0 = Date.now();
  await ask(page, "Glasswing Orchestra");
  await expect(page.locator("#career-talk")).toContainText("Glasswing Orchestraは、ロックの人のようですね", { timeout: 15_000 });
  await expect(page.locator("#career-ask .career-ans").first()).toBeVisible();
  expect(Date.now() - t0).toBeLessThan(15_000);
});

test("相談室（038）: 係でない端末では、最後の質問が出ない。通信が切れたときは止まらずに言う", async ({ page }) => {
  const calls = await mockDB(page);
  await openCareer(page);
  await ask(page, "Glasswing Orchestra");
  await expect(page.locator("#career-ask .career-ans").first()).toBeVisible();
  await answerAll(page);
  await expect(page.locator("#career-ask .career-addq")).toHaveCount(0);
  expect(await listOf(page)).toEqual([]);
  void calls;
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await mockDB(page, { offline: true });
  await page.locator("#career-ask button", { hasText: "最初から" }).click();
  await ask(page, "Glasswing Orchestra");
  await expect(page.locator("#career-talk")).toContainText("いま調べられません");
  await expect(page.locator("#career-ask button", { hasText: "もう一度入れる" })).toBeVisible();
});

// ---- 右上のボタンと「世界の学校」の札
for (const w of [360, 390, 412]) {
  test(`廊下（038）: リクエストのボタンが出ている幅 ${w} で、右上のボタンが学校の札に重ならない`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "スマホ", "スマホの幅で確かめる");
    await page.setViewportSize({ width: w, height: 740 });
    await becomeRequester(page);
    await page.evaluate(() => localStorage.setItem("school.requests", JSON.stringify([{ qid: "Q9000002", mbid: "x", name: "Glasswing Orchestra", sent: false }])));
    for (const hash of ["#/", "#/jp/"]) {
      await page.goto(`index.html${hash}`);
      await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
      await expect(page.locator("#school-top .requests-open")).toBeVisible();
      await page.waitForTimeout(400);
      const hit = await page.evaluate(() => {
        const r = (el) => el && el.getBoundingClientRect();
        const s = r(document.querySelector(".school-sign")), help = r(document.querySelector("#school-overlay > .tap-help"));
        const bs = [...document.querySelectorAll("#school-top > button:not([hidden])")].map(r);
        const over = (a, b) => a && b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        return { sign: bs.some((b) => over(s, b)), help: bs.some((b) => over(help, b)) || over(s, help) };
      });
      expect(hit, `${hash} 幅 ${w}`).toEqual({ sign: false, help: false });
    }
    if (w === 360) await shot(page, testInfo, "038_右上と札_360");
  });
}
