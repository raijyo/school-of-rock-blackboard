// 指示書 061 の確認: 謎解きのノート、案内の減らし方、「この学校について」、デバッグの合言葉。
// 謎の答えはこのファイルの文と画面の写真に出さない（答えは docs/data/mystery.json から読むだけ）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const M = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "mystery.json"), "utf8"));
const TRIVIA = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "trivia.json"), "utf8"));

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const fresh = (page) => page.addInitScript(() => {
  try {
    if (!sessionStorage.getItem("m061")) { localStorage.clear(); sessionStorage.setItem("m061", "1"); }
    for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
  } catch (_) { /* 使えなくてもよい */ }
});
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());
const mem = (page) => page.evaluate(() => window.Mystery._mem());
const ready = (page) => page.evaluate(() => !!(window.Mystery && window.Mystery.ready() && window.Items && window.Items.ready()));
async function corridor(page, hash = "#/") {
  await page.goto("about:blank");
  await page.goto(`index.html${hash}`);
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect.poll(() => ready(page), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(300);
}
async function classroom(page, roomId) {
  await corridor(page);
  await page.evaluate((r) => window.School.enterClassroom(r), roomId);
  await expect.poll(async () => (await page.evaluate(() => window.School._room())).scene, { timeout: 15_000 }).toBe("classroom");
  await page.evaluate(() => window.School._speed(4));
  await expect.poll(async () => (await page.evaluate(() => window.School._room())).phase, { timeout: 20_000 }).toBe("seated");
}
async function press(page, id) {
  const t = (await page.evaluate(() => window.School._touchables())).find((q) => q.id === id);
  expect(t, `${id} が押せる`).toBeTruthy();
  if (t.world != null) { await page.evaluate((x) => window.School._look(x), t.world); await page.waitForTimeout(250); }
  await page.evaluate(() => { for (const x of document.querySelectorAll("#school-overlay .tap-say")) x.remove(); });
  return page.evaluate((x) => window.School._fire(x), id);
}
const panel = (page) => page.locator(".mys-panel:not([hidden])");
const rect = (loc) => loc.evaluate((e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; });
const overlap = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
// 答えの言葉（ヒントや一言に出てはいけない）。画面には出さず、比べるだけ
const ANSWERS = [M.puzzles.lock.answer, "バッハ", M.puzzles.box.answer.join("")];

test("ノート（061）: 始める前はボタンがない。始めると「📓 ノート」が出て、見つけた順に手掛かりが書かれ、新しいと印が付き、開くと消える", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await fresh(page);
  await corridor(page);
  await expect(page.locator(".mys-note-open")).toHaveCount(0);
  const r = await press(page, "spot-principal");
  expect(r.text, "扉の最初の言葉で、謎解きの始まりだと分かる").toContain("謎解きが始まる");
  expect(r.buttons, "「この学校について」へのボタン").toContain("この学校について");
  const btn = page.locator(".mys-note-open");
  await expect(btn).toBeVisible({ timeout: 5000 });
  await expect(btn).toHaveClass(/has-new/);
  // 持ち物のボタンや案内図と重ならない
  const items = await rect(page.locator("#items-open"));
  const nb = await rect(btn);
  expect(overlap(items, nb), "持ち物と重ならない").toBeFalsy();
  if (await page.locator("#mini-map").isVisible()) expect(overlap(await rect(page.locator("#mini-map")), nb), "小さな地図と重ならない（指示書 069）").toBeFalsy();
  // 手掛かりを見つけた順: 日誌 1、扉 → クラシックの紙（右、左の順に拾う）
  await classroom(page, "classical");
  await press(page, "prop-right");
  await press(page, "prop-left");
  const keys = (await mem(page)).notes.map((n) => n.k);
  expect(keys.slice(0, 4)).toEqual(["doc:diary1", "doc:door-note", "doc:paper-b", "doc:paper-a"]);
  await btn.click();
  await expect(panel(page).locator(".mys-notebook")).toBeVisible();
  const entries = await panel(page).locator(".mys-entry").evaluateAll((es) => es.map((e) => e.dataset.note));
  expect(entries.slice(0, 4)).toEqual(keys.slice(0, 4));
  const where = await panel(page).locator(".mys-entry .mys-where").allTextContents();
  expect(where[2], "見つけた場所を書く").toContain("クラシックの教室");
  await panel(page).locator(".mys-close").click();
  await expect(btn).not.toHaveClass(/has-new/);
  // 進み具合は、見つけた仕掛けの分だけ（まだ見つけていない謎を名前で並べない）
  await btn.click();
  const prog = await panel(page).locator(".mys-progress").innerText();
  for (const k of ["lock", "frames", "name"]) expect(prog, `${M.puzzles[k].name} はまだ見つけていない`).not.toContain(M.puzzles[k].name);
});

test("案内（061）: 次に調べる場所は、ノートで押したときだけ1か所ずつ。ほかの画面には出ない。一言と日誌に行き先がなく、ヒントに答えがない", async ({ page }) => {
  test.setTimeout(120_000);
  await fresh(page);
  await corridor(page);
  await press(page, "spot-diary");
  expect(M.docs.diary1.text, "日誌 1 は場所を名指ししない").not.toMatch(/音楽室|職員室|額の壁|引き出し|箱/);
  for (const it of M.items) expect(it.hint, `${it.name} の一言`).not.toMatch(/教室|音楽室|職員室|廊下|校長室|扉|引き出し|額の壁/);
  for (const [k, p] of Object.entries(M.puzzles)) for (const h of p.hints) for (const a of ANSWERS) expect(h.includes(a), `${k} のヒントに答えがない`).toBe(false);
  // 扉・持ち物に「次に調べる場所」はない
  await press(page, "spot-principal");
  await page.evaluate(() => window.Mystery.open("door"));
  await expect(panel(page).locator(".mys-next")).toHaveCount(0);
  await panel(page).locator(".mys-close").click();
  await page.locator("#items-open").click();
  await page.locator(".items-tab[data-tab=mystery]").click();
  await expect(page.locator(".items-panel .mys-next")).toHaveCount(0);
  await page.locator(".items-close").click();
  // ノートで押すと1か所。もう一度押すと次の1か所。今の進み具合に合う
  await page.locator(".mys-note-open").click();
  await expect(panel(page).locator(".mys-next")).toHaveCount(0);
  const all = await page.evaluate(() => window.Mystery._next());
  expect(all.length).toBeGreaterThan(1);
  await panel(page).locator(".mys-next-btn").click();
  await expect(panel(page).locator(".mys-next")).toHaveText(`次に調べる場所: ${all[0]}`);
  await panel(page).locator(".mys-next-btn").click();
  await expect(panel(page).locator(".mys-next")).toHaveText(`次に調べる場所: ${all[1]}`);
  for (const s of all) expect(s, "場所と物だけ（何をするかは書かない）").not.toMatch(/弾く|組み合わせ|並べ|番号|はめる/);
  // 閉じたら隠れる
  await panel(page).locator(".mys-close").click();
  await page.locator(".mys-note-open").click();
  await expect(panel(page).locator(".mys-next")).toHaveCount(0);
  await panel(page).locator(".mys-close").click();
  // 紙を2枚拾ったあとは、もう用の済んだ「クラシックの教室」は出ない
  await classroom(page, "classical");
  await press(page, "prop-left");
  await press(page, "prop-right");
  const after = await page.evaluate(() => window.Mystery._next());
  expect(after, "用の済んだ場所").not.toContain("クラシックの教室");
});

test("ノート（061）: 前の版の途中の記録で開いても、進み具合と文書が残り、ノートに並ぶ", async ({ page }) => {
  await fresh(page);
  await page.goto("index.html#/");
  await page.evaluate((reward) => localStorage.setItem("mystery.v1", JSON.stringify({ started: true, have: ["m-frame-rj", reward], used: [], docs: ["diary1", "door-note", "box-note", "clipping"], solved: { box: true }, placed: [], frames: null, hints: { box: 3 }, doneAt: null, lastSay: "" })), M.puzzles.box.reward);
  await corridor(page);
  const m = await mem(page);
  expect(m.solved.box).toBe(true);
  expect(m.docs).toEqual(["diary1", "door-note", "box-note", "clipping"]);
  expect(m.notes.map((n) => n.k)).toEqual(["doc:diary1", "doc:door-note", "doc:box-note", "doc:clipping", "item:m-frame-rj", "solved:box"]);
  await page.locator(".mys-note-open").click();
  await expect(panel(page).locator(".mys-entry")).toHaveCount(6);
  await expect(panel(page).locator(".mys-entry.solved")).toHaveCount(1);
  await expect(panel(page).locator('.mys-entry[data-note="doc:box-note"] .mys-done-tag'), "解けた謎の手掛かりに印").toHaveCount(1);
  // 前の版で3段目まで見ていても、ヒントは2段まで
  await panel(page).locator(".mys-close").click();
  await page.evaluate(() => window.Mystery.open("lock"));
  await page.locator(".mys-panel:not([hidden]) .mys-hint-btn").click();
  await page.locator(".mys-panel:not([hidden]) .mys-hint-btn").click();
  await expect(panel(page).locator(".mys-hint")).toHaveCount(2);
  await expect(panel(page).locator(".mys-hint-btn")).toHaveCount(0);
});

test("この学校について（061）: 名前が変わり、謎解きがあることと始め方が書いてある。手掛かりのある場所や答えは書かない", async ({ page }) => {
  await page.goto("index.html#/about");
  await expect(page.locator("#about")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".about-title")).toHaveText("この学校について");
  expect(await page.title()).toContain("この学校について");
  await expect(page.locator("#school-about")).toContainText("この学校について");
  const secs = await page.locator("#about-body .about-sec h2").allTextContents();
  expect(secs.indexOf("開かずの校長室（謎解き）"), "上から2番目").toBe(1);
  const t = await page.locator("#about-body .about-sec").nth(1).innerText();
  for (const w of ["校長室", "鍵", "手掛かり", "ノート", "続きから", "解かなくても"]) expect(t, w).toContain(w);
  for (const w of ["音楽室", "職員室", "クラシック", "ジャズ", "ブルース", "額", "引き出し", ...ANSWERS]) expect(t.includes(w), `${w} を書かない`).toBe(false);
});

// テスト用の合言葉（本物の合言葉は、リポジトリのどこにも書かない）
const WORD = "テスト用の、ちがう言葉";
function testDebugJson(word) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.pbkdf2Sync(Buffer.from(word.trim().normalize("NFKC"), "utf8"), salt, 1000, 32, "sha256").toString("hex");
  return JSON.stringify({ salt: salt.toString("hex"), iterations: 1000, hash });
}
test("デバッグ（061・070）: 違う合言葉では何も変わらない。合うと全アイテムがそろい、謎も全部解け、印が出て、「やめる」で元に戻る", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await page.route("**/data/debug.json*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: testDebugJson(WORD) }));
  await fresh(page);
  await corridor(page);
  await press(page, "spot-locker"); // 041 のアイテムを1つだけ持っている
  const before = { items: await page.evaluate(() => window.Items.have()), mys: await mem(page) };
  const celebs = [];
  await page.exposeFunction("__celeb", (t) => celebs.push(t));
  await page.evaluate(() => { const c = window.Touch.celebrate; window.Touch.celebrate = (o) => { window.__celeb(o.text || o.name || ""); return c(o); }; });
  await page.evaluate(() => { location.hash = "#/about"; });
  await expect(page.locator("#about")).toBeVisible();
  await page.locator(".about-debug-open").click();
  // スマホで日本語を打てる欄か（password の欄だと、スマホのキーボードが英数字だけになる）
  await expect(page.locator(".debug-word")).toHaveAttribute("type", "text");
  await page.locator(".debug-word").fill("まちがい");
  await page.locator(".debug-go").click();
  await expect(page.locator(".debug-msg")).toContainText("ちがいます");
  expect(await page.evaluate(() => window.Items.have()), "違う合言葉では変わらない").toEqual(before.items);
  await page.locator(".debug-word").fill(`  ${WORD} `);
  await page.locator(".debug-go").click();
  await expect(page.locator(".debug-msg")).toContainText("謎も全部解けた");
  const have = await page.evaluate(() => window.Items.have());
  expect(have.sort()).toEqual(TRIVIA.items.map((x) => x.id).sort());
  const m = await mem(page);
  expect(m.started).toBe(true);
  expect(m.have.sort()).toEqual(M.items.map((x) => x.id).sort());
  expect(Object.keys(m.solved).sort(), "謎は全部解けたことにする（指示書 070）").toEqual(Object.keys(M.puzzles).sort());
  expect(await page.evaluate(() => window.Mystery.opened()), "校長室の扉は開いている").toBe(true);
  expect(m.docs.sort()).toEqual(Object.keys(M.docs).sort());
  expect(celebs.length, "お祝いはまとめて1回").toBe(1);
  await expect(page.locator("#debug-badge")).toBeVisible();
  // 読み込み直しても印が出る
  await page.reload();
  await expect(page.locator("#debug-badge")).toBeVisible({ timeout: 30_000 });
  // やめると、入れる前に戻る
  await page.locator("#debug-badge .debug-stop").click();
  await page.waitForLoadState("load");
  await expect.poll(() => ready(page), { timeout: 30_000 }).toBe(true);
  await expect(page.locator("#debug-badge")).toHaveCount(0);
  expect(await page.evaluate(() => window.Items.have())).toEqual(before.items);
  expect((await mem(page)).started).toBe(before.mys.started);
  expect((await mem(page)).have).toEqual(before.mys.have);
});
