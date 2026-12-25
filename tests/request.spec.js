// アーティストのリクエスト（指示書 015）の確認。公開データベースと GitHub の返事は、固定のデータに置き換える
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const { mb, mockDB } = require("./mock-db");

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

async function openRoom(page, hash = "#/room/rock/") {
  await page.goto("about:blank"); // 開き直す（同じページの # だけを変えると読み込み直さない）
  await page.goto(`index.html${hash}`);
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
}
async function find(page, text) {
  const input = page.locator("#search-input");
  await input.click();
  await input.fill(text);
  await input.press("Enter");
}
const listOf = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("school.requests") || "[]"));
async function becomeRequester(page) {
  await page.goto("index.html#/request-on");
  await expect(page.locator(".toast")).toHaveText("この端末でリクエストできるようにしました");
  await expect.poll(() => page.evaluate(() => location.hash)).toBe("#/");
}
async function shot(page, testInfo, name) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `${name}.png`), scale: "css" });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}

test("リクエスト（015）: 打ち間違いと表記のゆれで、黒板にいる人へ案内される", async ({ page }, testInfo) => {
  await mockDB(page);
  await openRoom(page);
  // ひらがな・長音 → そのまま移る
  await find(page, "びーとるず");
  await expect(page).toHaveTitle(/— The Beatles$/, { timeout: 10_000 });
  await find(page, "ＱＵＥＥＮ");
  await expect(page).toHaveTitle(/— Queen$/, { timeout: 10_000 });
  // 打ち間違い → もしかして
  await find(page, "Led Zepelin");
  await expect(page.locator("#search-sheet .sheet-go", { hasText: "Led Zeppelin" })).toBeVisible();
  await shot(page, testInfo, "リクエスト_もしかして");
  await page.locator("#search-sheet .sheet-go", { hasText: "Led Zeppelin" }).click();
  await expect(page).toHaveTitle(/— Led Zeppelin$/, { timeout: 10_000 });
  // 「Quen」: もしかして Queen を出す。別のバンド「Quen」も実在するが、係でない端末なので一覧には入れない
  await find(page, "Quen");
  await expect(page.locator("#search-sheet .sheet-go", { hasText: "Queen" })).toBeVisible();
  await expect(page.locator("#search-sheet .sheet-msg")).toHaveText("まだ黒板にいません");
  expect(await listOf(page)).toEqual([]);
});

test("リクエスト（015）: 日本の学校で探して世界の学校にいる人は、世界の学校へ案内する", async ({ page }) => {
  await mockDB(page);
  await openRoom(page, "#/jp/room/rock/");
  await find(page, "Queen");
  const go = page.locator("#search-sheet .sheet-go", { hasText: "クイーン" }); // 日本の学校では日本語の名前で出す
  await expect(go).toBeVisible();
  await expect(page.locator("#search-sheet")).toContainText("世界の学校にいます");
  await go.click();
  await expect(page).toHaveTitle(/^ロックの教室 — Queen$/, { timeout: 10_000 });
  expect(await page.evaluate(() => location.hash)).toMatch(/^#\/room\//);
});

test("リクエスト（015）: 初めての端末では出ず、#/request-on で出て、開き直しても残り、#/request-off で消える", async ({ page }) => {
  await mockDB(page);
  await openRoom(page);
  await expect(page.locator(".requests-open").first()).toBeHidden();
  expect(await page.locator("a[href*='github.com']").count()).toBe(0);
  await find(page, "Glasswing Orchestra");
  await expect(page.locator("#search-sheet .sheet-msg")).toHaveText("まだ黒板にいません");
  expect(await listOf(page)).toEqual([]);
  await expect(page.locator("#search-sheet")).not.toContainText("リクエスト");
  await becomeRequester(page);
  await openRoom(page);
  await expect(page.locator("#classroom .requests-open")).toBeVisible();
  await page.reload();
  await expect(page.locator("#classroom .requests-open")).toBeVisible({ timeout: 30_000 });
  await page.goto("index.html#/request-off");
  await expect.poll(() => page.evaluate(() => location.hash)).toBe("#/");
  await openRoom(page);
  await expect(page.locator(".requests-open").first()).toBeHidden();
});

test("リクエスト（015）: 係の端末で、黒板にいない3組（日本・海外・個人）が聞かれずに入り、取り消せて、開き直しても残る", async ({ page }, testInfo) => {
  await mockDB(page);
  await becomeRequester(page);
  await openRoom(page);
  for (const [q, name] of [["春風テストバンド", "春風テストバンド"], ["Glasswing Orchestra", "Glasswing Orchestra"], ["Mira Testwood", "Mira Testwood"]]) {
    await find(page, q);
    await expect(page.locator("#search-sheet .sheet-msg")).toContainText(`${name}`);
    await expect(page.locator("#search-sheet .sheet-msg")).toContainText("は、まだ黒板にいません。足す候補に入れました");
  }
  await shot(page, testInfo, "リクエスト_入れた");
  expect((await listOf(page)).map((x) => x.qid)).toEqual(["Q9000001", "Q9000002", "Q9000003"]);
  await expect(page.locator("#classroom .requests-count")).toHaveText(" 3");
  // 取り消す
  await page.locator("#search-sheet .sheet-undo").click();
  expect((await listOf(page)).map((x) => x.qid)).toEqual(["Q9000001", "Q9000002"]);
  await find(page, "Mira Testwood");
  await expect(page.locator("#search-sheet .sheet-msg")).toContainText("は、まだ黒板にいません。足す候補に入れました");
  // 同じ人を2回検索しても1人分
  await find(page, "Mira Testwood");
  await expect(page.locator("#search-sheet .sheet-msg")).toHaveText("Mira Testwoodは、まだ黒板にいません。足す候補に入れてあります"); // 「null」が付かない（022）
  expect((await listOf(page)).length).toBe(3);
  // 開き直しても残る
  await page.reload();
  await expect(page.locator("#classroom .requests-count")).toHaveText(" 3", { timeout: 30_000 });
  // 一覧と「まとめて送る」（実際には送らない）
  await page.locator("#classroom .requests-open").click();
  await expect(page.locator("#requests")).toBeVisible();
  await expect(page.locator("#requests .requests-title")).toHaveText("リクエスト（まだ送っていない人 3人）");
  const href = await page.locator("#requests a.requests-go").getAttribute("href");
  await expect(page.locator("#requests a.requests-go")).toHaveCount(1);
  const u = new URL(href);
  expect(u.origin + u.pathname).toBe("https://github.com/raijyo/school-of-rock-blackboard/issues/new");
  expect(u.searchParams.get("title")).toBe("[リクエスト] 3人");
  const body = u.searchParams.get("body");
  for (const [q, n] of [["Q9000001", 1], ["Q9000002", 2], ["Q9000003", 3]]) expect(body).toContain(`- ${q} ${mb(n)} `);
  expect(u.searchParams.get("labels")).toBeNull();
  expect(body).not.toMatch(/Mozilla|Chrome|localStorage/);
  await shot(page, testInfo, "リクエスト_一覧");
  // 1人ずつ消せる
  await page.locator("#requests .heart-del").first().click();
  await expect(page.locator("#requests .requests-title")).toHaveText("リクエスト（まだ送っていない人 2人）");
  // 廊下の一覧の画面にも数が出る
  await page.goto("index.html#/");
  await page.locator("#school-menu-open").click(); // 一覧はメニューの中（指示書 022）
  await page.locator("#school-list").click();
  await expect(page.locator("#hallway .requests-count")).toHaveText(" 2");
});

test("リクエスト（015）: 同じ名前が複数なら選んだ人だけ、入力の途中では何も入らない、音楽でない人とでたらめな文字は入らない", async ({ page }) => {
  await mockDB(page);
  await becomeRequester(page);
  await openRoom(page);
  // 入力の途中（Enter を押さない）。外を押して入力を離れても入らない
  await page.locator("#search-input").click();
  await page.locator("#search-input").pressSequentially("Glasswing Orch");
  await page.locator("#classroom .bar").click({ position: { x: 3, y: 3 } }); // 入力中は題が隠れるので（022）、バーの端を押して入力を離れる
  await page.waitForTimeout(500);
  expect(await listOf(page)).toEqual([]);
  // 同じ名前が2人
  await find(page, "Genesis Test");
  const c = page.locator("#search-sheet .sheet-cand");
  await expect(c).toHaveCount(2);
  await expect(c.nth(1)).toContainText("フランス");
  await expect(c.nth(1)).toContainText("2008年〜");
  expect(await listOf(page)).toEqual([]);
  await c.nth(1).click();
  expect((await listOf(page)).map((x) => x.qid)).toEqual(["Q9000005"]);
  // 音楽の人ではない / でたらめ
  await find(page, "Barack Testbama");
  await expect(page.locator("#search-sheet .sheet-msg")).toHaveText("見つかりませんでした。つづりを確かめてみてください");
  await find(page, "あsdfqwzx");
  await expect(page.locator("#search-sheet .sheet-msg")).toHaveText("見つかりませんでした。つづりを確かめてみてください");
  expect((await listOf(page)).map((x) => x.qid)).toEqual(["Q9000005"]);
  // 似た名前の人（Queen）が黒板にいても、同じ名前の別のバンド「Quen」がいればリクエストに入れ、もしかしても出す
  await find(page, "Quen");
  await expect(page.locator("#search-sheet .sheet-go", { hasText: "Queen" })).toBeVisible();
  await expect(page.locator("#search-sheet .sheet-msg")).toContainText("Quen（ポーランドのロックバンド）は、まだ黒板にいません。足す候補に入れました");
  // 別の名前ですでに黒板にいる人は、入れずにその人へ移る
  await find(page, "The Queen Band");
  await expect(page).toHaveTitle(/— Queen$/, { timeout: 10_000 });
  expect((await listOf(page)).map((x) => x.qid)).toEqual(["Q9000005", "Q9000007"]);
});

test("リクエスト（015）: 送信済みの判定は、raijyo が作った [リクエスト] の Issue にある ID だけ", async ({ page }) => {
  const issues = [
    { number: 120, title: "[リクエスト] 2人", user: { login: "raijyo" }, body: `- Q9000001 ${mb(1)} Harukaze Test Band\n- Q9000002 ${mb(2)} Glasswing Orchestra\n` },
    { number: 121, title: "[リクエスト] 1人", user: { login: "someone" }, body: `- Q9000003 ${mb(3)} Mira Testwood\nraijyo` },
    { number: 122, title: "質問", user: { login: "raijyo" }, body: `- Q9000003 ${mb(3)} Mira Testwood` },
  ];
  const calls = await mockDB(page, { issues });
  await becomeRequester(page);
  await page.evaluate(([a, b, c]) => {
    localStorage.setItem("school.requests", JSON.stringify([
      { qid: "Q9000001", mbid: a, name: "Harukaze Test Band", sent: false }, { qid: "Q9000002", mbid: b, name: "Glasswing Orchestra", sent: false },
      { qid: "Q9000003", mbid: c, name: "Mira Testwood", sent: false }]));
  }, [mb(1), mb(2), mb(3)]);
  await openRoom(page);
  // 開いたときに確かめる（係の端末だけ）
  await expect.poll(async () => (await listOf(page)).map((x) => [x.qid, x.sent])).toEqual([["Q9000001", true], ["Q9000002", true], ["Q9000003", false]]);
  await page.locator("#classroom .requests-open").click();
  await expect(page.locator("#requests .requests-title")).toHaveText("リクエスト（まだ送っていない人 1人）");
  expect(calls.gh).toBeGreaterThan(0);
  // 判定に使う関数そのものも確かめる
  const ids = await page.evaluate((iss) => [...window.Requests.sentIds(iss)], issues);
  expect(ids.sort()).toEqual(["Q9000001", "Q9000002"]);
});

test("リクエスト（015）: GitHub が使えないときは、手で「送った」にでき、黒板に来た人は一覧から消えて知らせる", async ({ page }) => {
  await page.route(/https:\/\/api\.github\.com\/.*/, (route) => route.abort("internetdisconnected"));
  await becomeRequester(page);
  await page.evaluate(() => {
    localStorage.setItem("school.requests", JSON.stringify([
      { qid: "Q9000002", mbid: "00000002-0000-4000-8000-000000000000", name: "Glasswing Orchestra", sent: false },
      { qid: "Q15862", mbid: "0383dadf-2a4e-4d10-a46a-e9e041da8eb3", name: "Queen", sent: true }]));
  });
  await openRoom(page);
  // 送信済みの Queen は黒板にいるので、一覧から消して知らせる
  await expect(page.locator(".request-notice")).toContainText("Queenが黒板に来ました");
  expect((await listOf(page)).map((x) => x.qid)).toEqual(["Q9000002"]);
  await page.locator(".request-notice .chip").click();
  await expect(page).toHaveTitle(/— Queen$/, { timeout: 10_000 });
  await page.locator("#classroom .requests-open").click();
  await expect(page.locator("#requests .requests-msg")).toContainText("確かめられませんでした");
  await page.locator("#requests .requests-mark").click();
  expect((await listOf(page)).map((x) => x.sent)).toEqual([true]);
});

test("リクエスト（015）: 通信が切れたときと、返事が遅いときも、画面が止まらない", async ({ page }) => {
  await mockDB(page, { offline: true });
  await becomeRequester(page);
  await openRoom(page);
  await find(page, "Glasswing Orchestra");
  await expect(page.locator("#search-sheet .sheet-msg")).toHaveText("いま調べられません。もう一度試してください");
  // 画面は動く（ほかの人を探せる）
  await find(page, "Queen");
  await expect(page).toHaveTitle(/— Queen$/, { timeout: 10_000 });
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await mockDB(page, { slow: true });
  const t0 = Date.now();
  await find(page, "Glasswing Orchestra");
  await expect(page.locator("#search-sheet .sheet-msg")).toHaveText("黒板にいないので、名前を Wikidata と Wikipedia に送って調べています…");
  await page.locator("#search-sheet .sheet-close").click(); // 待っている間も押せる
  await find(page, "Glasswing Orchestra");
  await expect(page.locator("#search-sheet .sheet-msg")).toHaveText("いま調べられません。もう一度試してください", { timeout: 12_000 });
  expect(Date.now() - t0).toBeLessThan(15_000);
  expect(await listOf(page)).toEqual([]);
});

// 本物の公開データベースに1回問い合わせる（結果は報告用にログへ。外部が止まっていても、ほかの確認は止めない）
test("リクエスト（015）: 本物の Wikidata に問い合わせる（記録のため）", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "1回だけ");
  await openRoom(page);
  const r = await page.evaluate(async () => {
    const out = {};
    for (const q of ["Radiohead", "米津玄師", "Quen"]) {
      const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 15000);
      try { const x = await window.Requests.lookup(q, ac.signal); out[q] = x.items.slice(0, 3).map((i) => `${i.qid} ${i.mbid} ${i.name}${i.exact ? "（名前が合う）" : ""} ${i.desc}`); }
      catch (e) { out[q] = `失敗: ${e}`; } finally { clearTimeout(t); }
    }
    return out;
  });
  console.log(`REAL ${JSON.stringify(r)}`);
});
