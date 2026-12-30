// 指示書 065 の確認（1回目）: 謎解き 第2章の始まりと3つの謎。
// 2回に分けて入れたので、データの open が false の間は第2章を始められないことも確かめる（差し替えて試す）。答えはこのファイルにはあるが、画面の写真には出さない
// （写真は答えを入れる前の画面だけを撮る）。
const { test, expect } = require("@playwright/test");
const { openMap, closeMap } = require("./school-helpers");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const D2 = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "mystery2.json"), "utf8"));
const GRAPH = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "graph.json"), "utf8"));
const kinds = GRAPH.edge_types || ["influence"];
const KI = Math.max(0, kinds.indexOf("influence"));
const E = new Set(GRAPH.edges.filter((e) => (e[2] || 0) === KI).map((e) => `${GRAPH.nodes[e[0]].id}>${GRAPH.nodes[e[1]].id}`));

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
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
const fresh = (page, blockStorage = false) => page.addInitScript((block) => {
  if (block) { // 端末に残せないブラウザ（読むのも書くのも失敗する）
    const bad = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); }, removeItem() { throw new Error("blocked"); }, clear() { throw new Error("blocked"); }, key() { return null; }, length: 0 };
    Object.defineProperty(window, "localStorage", { configurable: true, get() { return bad; } });
    return;
  }
  try {
    if (!sessionStorage.getItem("m065")) { localStorage.clear(); sessionStorage.setItem("m065", "1"); }
    for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
  } catch (_) { /* 使えなくてもよい */ }
}, blockStorage);
// 2回目で出す状態を、データの差し替えで先に試す
const openData = (page) => page.route(/data\/mystery2\.json/, (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ ...D2, open: true }) }));
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());
const ready = (page) => page.evaluate(() => !!(window.Mystery && window.Mystery.ready() && window.Items && window.Items.ready() && window.Mystery2 && window.Mystery2.ready()));
async function corridor(page) {
  await page.goto("about:blank");
  await page.goto("index.html#/");
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect.poll(() => ready(page), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(300);
}
// 第1章を解き終えた状態（答えは入れない。記録だけ）
const solveChapter1 = (page) => page.evaluate(() => { const m = window.Mystery.peek(); m.started = true; m.solved = { box: true, lock: true, frames: true, name: true }; });
const panel = (page) => page.locator(".mys-panel");
// 第2章の始まりの棚のラジオ（指示書 074 でホールに移した）。押して「ラジオを聴く」
async function radio(page) {
  const r = await press(page, "spot-radio");
  expect(r.buttons.join(" ")).toContain("ラジオを聴く");
  // 吹き出しは廊下の案内に合わせて動くことがあるので、出たボタンをそのまま押す
  const b = page.locator("#school-overlay .tap-say button", { hasText: "ラジオを聴く" });
  await expect(b).toBeVisible();
  await b.evaluate((x) => x.click());
}
const radioShown = async (page) => { const s = ((await dbg(page)).spots || []).find((x) => x.kind === "radio"); return !!(s && s.shown); };
async function press(page, id) {
  const t = (await page.evaluate(() => window.School._touchables())).find((q) => q.id === id);
  expect(t, `${id} が押せる`).toBeTruthy();
  if (t.world != null) { await page.evaluate((x) => window.School._look(x), t.world); await page.waitForTimeout(250); }
  return page.evaluate((x) => window.School._fire(x), id);
}
// 押せるもの（ボタン）は 44px 以上・字は 15px 以上で、地の字（押せない）と色で見分けられる
async function tappable(page, scope) {
  const r = await page.evaluate((sel) => {
    const root = document.querySelector(sel);
    const bg = getComputedStyle(root).backgroundColor;
    // 右上の「×」は、どの窓でも同じ形の閉じるボタン（指示書 054）なので、ここでは大きさだけを見る
    const btns = [...root.querySelectorAll("button")].filter((b) => b.offsetParent);
    return {
      bg,
      btns: btns.map((b) => {
        const s = getComputedStyle(b), q = b.getBoundingClientRect();
        // すぐ外側の、色のついた地（吹き出しの中なら吹き出しの色）
        let up = b.parentElement, under = bg;
        while (up) { const c = getComputedStyle(up).backgroundColor; if (c && c !== "rgba(0, 0, 0, 0)" && c !== "transparent") { under = c; break; } up = up.parentElement; }
        const clear = s.backgroundColor === "rgba(0, 0, 0, 0)" || s.backgroundColor === "transparent";
        const edge = parseFloat(s.borderTopWidth) > 0 && s.borderTopColor !== under;
        return { t: b.textContent.trim().slice(0, 12), h: q.height, w: q.width, f: parseFloat(s.fontSize), stands: b.classList.contains("pop-x") || (!clear && s.backgroundColor !== under) || edge, cur: s.cursor };
      }),
      texts: [...root.querySelectorAll(".mys-what, .mys-prog, .mys-note")].map((x) => ({ tag: x.tagName, cur: getComputedStyle(x).cursor, f: parseFloat(getComputedStyle(x).fontSize) })),
    };
  }, scope);
  expect(r.btns.length).toBeGreaterThan(0);
  for (const b of r.btns) {
    expect(b.h, `「${b.t}」の高さ`).toBeGreaterThanOrEqual(44);
    expect(b.w, `「${b.t}」の幅`).toBeGreaterThanOrEqual(44);
    expect(b.f, `「${b.t}」の字`).toBeGreaterThanOrEqual(15);
    expect(b.stands, `「${b.t}」は地の色と違う色か枠で、押せると分かる`).toBe(true);
    expect(b.cur, `「${b.t}」は指の形`).toBe("pointer");
  }
  for (const x of r.texts) {
    expect(x.tag, "押せない字はボタンではない").not.toBe("BUTTON");
    expect(x.cur, "押せない字は指の形にならない").not.toBe("pointer");
    expect(x.f).toBeGreaterThanOrEqual(15);
  }
}
// 画面に「すること」と「進み具合」が1行ずつある
async function guided(page) {
  await expect(panel(page).locator(".mys-what")).toHaveCount(1);
  await expect(panel(page).locator(".mys-prog")).toHaveCount(1);
}

test("065: データの open が false の間は、第1章を解いても第2章は始められない（ラジオも放送室の扉も出ない）", async ({ page }) => {
  test.setTimeout(90_000);
  await fresh(page);
  await page.route(/data\/mystery2\.json/, (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ ...D2, open: false }) }));
  await corridor(page);
  await solveChapter1(page);
  expect(await page.evaluate(() => window.Mystery2.canStart())).toBe(false);
  expect(await radioShown(page), "ホールの棚のラジオは出ない").toBe(false);
  await page.evaluate(() => window.Mystery.openOffice());
  await expect(page.locator("#office")).toBeVisible();
  await page.evaluate(() => { location.hash = "#/"; });
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 10_000 }).toBe("corridor");
  const d = await dbg(page);
  expect(d.spots.find((s) => s.kind === "broadcast").shown).toBe(false);
  expect(d.spots.find((s) => s.kind === "panel").shown).toBe(false);
  await expect(page.locator('.school-map .map-go[data-go="spot-broadcast"]')).toBeHidden();
  // デバッグの合言葉で全部そろえても、1回目の間は第2章は始まらない
  await page.evaluate(() => { localStorage.setItem("debug.backup", "test"); window.Mystery._itemsOnly(); });
  expect(await page.evaluate(() => window.Mystery2.started())).toBe(false);
  expect(await page.evaluate(() => localStorage.getItem("mystery2.v1"))).toBeNull();
});

test("065: 第1章をまだ解いていない人には、第2章のラジオは出ない（データを出したあとでも）", async ({ page }) => {
  test.setTimeout(90_000);
  await fresh(page);
  await openData(page);
  await corridor(page);
  expect(await page.evaluate(() => window.Mystery2.canStart())).toBe(false);
  const d = await dbg(page);
  expect(d.spots.find((s) => s.kind === "broadcast").shown).toBe(false);
  expect(await radioShown(page)).toBe(false);
});

test("065・074: 棚のラジオで始まり、廊下の端に放送室の扉と近道が出る。教室のドアとの位置はずれない", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await fresh(page);
  await openData(page);
  await corridor(page);
  const before = await dbg(page);
  await solveChapter1(page);
  // 校長室の中にはもうない（指示書 074）
  await page.evaluate(() => window.Mystery.openOffice());
  await expect(page.locator("#office")).toBeVisible();
  await expect(page.locator("#office .mys-radio, #office .mys-radio-btn")).toHaveCount(0);
  await page.evaluate(() => { location.hash = "#/"; });
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 10_000 }).toBe("corridor");
  expect(await radioShown(page)).toBe(true);
  await radio(page);
  await expect(panel(page).locator(".mys-doc")).toContainText(D2.docs.memo1.text.slice(0, 8));
  await guided(page);
  await shot(page, testInfo, "065_ラジオ");
  expect(await page.evaluate(() => window.Mystery2.started())).toBe(true);
  await page.evaluate(() => window.Mystery.close());
  await page.waitForTimeout(400);
  const after = await dbg(page);
  const bc = after.spots.find((s) => s.kind === "broadcast");
  expect(bc.shown).toBe(true);
  expect(bc.x + bc.w, "放送室の扉は、いちばん左の教室のドアより左").toBeLessThan(Math.min(...after.doors.map((x) => x.x)));
  // 左を広げた分だけ、ドアも自分も同じだけずれる（自分とドアの位置の関係は変わらない）
  const dx = after.doors[0].x - before.doors[0].x;
  expect(dx).toBeGreaterThan(0);
  expect(Math.round(after.me.x - before.me.x)).toBe(Math.round(dx));
  await openMap(page);
  await expect(page.locator('.school-map .map-go[data-go="spot-broadcast"]')).toBeVisible();
  await closeMap(page);
  const r = await press(page, "spot-broadcast");
  expect(r.text).toContain("0 / 3本");
  await page.evaluate((x) => window.School._look(x), bc.x + 40);
  await page.waitForTimeout(300);
  await shot(page, testInfo, "065_放送室の扉");
  // 配電盤も廊下に出る
  expect(after.spots.find((s) => s.kind === "panel").shown).toBe(true);
});

test("065: 謎1 電話。数字を押すだけで回り、使っていない数字・順の違いに、それぞれの返事が出る。合うと赤い線", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await fresh(page);
  await openData(page);
  await corridor(page);
  await page.evaluate(() => { localStorage.setItem("debug.backup", "test"); window.Mystery._itemsOnly(); });
  await page.evaluate(() => { const m = window.Mystery2.peek(); m.have = []; m.wireTaken = false; });
  // カセットを教室で拾い、裏返すと数字が1つ
  const P = D2.puzzles.phone;
  await page.evaluate(() => window.Mystery.open("phone"));
  await guided(page);
  await expect(panel(page).locator(".mys-pad-key")).toHaveCount(10);
  await tappable(page, ".mys-panel");
  await shot(page, testInfo, "065_電話");
  const dial = async (s) => { for (const c of s) await panel(page).locator(".mys-pad-key", { hasText: new RegExp(`^${c}$`) }).click(); };
  // 「1つ消す」で1けた戻る
  await dial("1");
  await expect(panel(page).locator(".mys-dialed")).toContainText("1");
  await panel(page).locator(".mys-pad-del").click();
  await expect(panel(page).locator(".mys-dialed")).toContainText("まだ");
  // 使っていない数字
  const backs = P.tapes.map((id) => D2.items.find((x) => x.id === id).back);
  const unused = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(String).find((c) => !backs.includes(c));
  await dial(unused + P.answer.slice(1));
  await expect(panel(page).locator(".mys-say")).toContainText("使われていない");
  // 数字は合っていて、順が違う
  const wrong = P.answer[1] + P.answer[0] + P.answer.slice(2);
  await dial(wrong);
  await expect(panel(page).locator(".mys-say")).toContainText("呼び出し音");
  await expect(panel(page).locator(".mys-say")).toContainText("1本目から違う");
  await dial(P.answer.slice(0, 2) + P.answer[3] + P.answer[2]);
  await expect(panel(page).locator(".mys-say")).toContainText("2本目まで合っている");
  await dial(P.answer);
  expect(await page.evaluate(() => window.Mystery2.solved("phone"))).toBe(true);
  await panel(page).locator("button", { hasText: "電話の台の下を見る" }).click();
  expect(await page.evaluate(() => window.Mystery2.has("w-red"))).toBe(true);
  // 返事はノートの第2章に残る
  await page.evaluate(() => window.Mystery.openNote());
  await expect(panel(page).locator(".mys-chapter", { hasText: "第2章" })).toBeVisible();
  await expect(panel(page).locator(".mys-chapter", { hasText: "第1章" })).toBeVisible();
});

test("065: 謎1 のカセットは別々の4つの教室で拾えて、持ち物で裏返すと数字が出る", async ({ page }) => {
  test.setTimeout(150_000);
  await fresh(page);
  await openData(page);
  await corridor(page);
  await page.evaluate(() => { localStorage.setItem("debug.backup", "test"); window.Mystery._itemsOnly(); const m = window.Mystery2.peek(); m.have = []; });
  const tapes = D2.items.filter((x) => x.spot);
  expect(new Set(tapes.map((x) => x.spot)).size).toBe(4);
  for (const t of tapes) {
    const r = await page.evaluate((w) => { const x = window.Mystery.spot(w); return x && x.text; }, t.spot);
    expect(r, t.spot).toContain(t.name);
    expect(await page.evaluate((w) => window.Mystery.spot(w), t.spot), "2回目は何も出ない").toBeNull();
  }
  await page.evaluate((id) => window.Mystery.open("examine2", { id }), tapes[0].id);
  await panel(page).locator(".mys-flip").click();
  await expect(panel(page).locator(".mys-back")).toContainText("数字");
});

test("065: 謎2 ロッカー。「3組は先生、入れるのは生徒」と書いてあり、違う人には、3組のうちだれから教わったかを返す", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await fresh(page);
  await openData(page);
  await corridor(page);
  await page.evaluate(() => { localStorage.setItem("debug.backup", "test"); window.Mystery._itemsOnly(); const m = window.Mystery2.peek(); m.have = []; });
  const P = D2.puzzles.locker;
  await page.evaluate(() => window.Mystery.open("locker"));
  await guided(page);
  await expect(panel(page).locator(".mys-what")).toContainText("3組は先生、入れるのは生徒");
  await tappable(page, ".mys-panel");
  await shot(page, testInfo, "065_ロッカー");
  // 1組からだけ教わった人
  const one = GRAPH.nodes.find((n) => E.has(`${P.three[0]}>${n.id}`) && !E.has(`${P.three[1]}>${n.id}`) && !E.has(`${P.three[2]}>${n.id}`) && n.id !== P.answer);
  const input = panel(page).locator(".mys-name-in");
  await input.fill(one.name);
  await panel(page).locator(".mys-answer").click();
  await expect(panel(page).locator(".mys-say")).toContainText("あと2組");
  await input.fill("だれでもない名前");
  await panel(page).locator(".mys-answer").click();
  await expect(panel(page).locator(".mys-say")).toContainText("黒板にいる人");
  const ans = GRAPH.nodes.find((n) => n.id === P.answer);
  await input.fill(ans.name);
  await panel(page).locator(".mys-answer").click();
  expect(await page.evaluate(() => window.Mystery2.solved("locker"))).toBe(true);
  expect(await page.evaluate(() => window.Mystery2.has("w-blue"))).toBe(true);
});

test("065: 謎3 配電盤。押すと選ばれ、「この線を抜く」で決める。違う線には印が残り、名前から黒板へ行ける", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await fresh(page);
  await openData(page);
  await corridor(page);
  await page.evaluate(() => { localStorage.setItem("debug.backup", "test"); window.Mystery._itemsOnly(); const m = window.Mystery2.peek(); m.have = []; });
  const P = D2.puzzles.panel;
  const r = await press(page, "spot-panel");
  expect(r.buttons).toContain("配電盤を開ける");
  await page.evaluate(() => window.Mystery.open("panel2"));
  await guided(page);
  await expect(panel(page).locator(".mys-wire")).toHaveCount(6);
  await expect(panel(page).locator(".mys-pull")).toHaveCount(0);
  await tappable(page, ".mys-panel");
  await shot(page, testInfo, "065_配電盤");
  const wrong = P.answer === 0 ? 1 : 0;
  await panel(page).locator(".mys-wire-pick").nth(wrong).click();
  await expect(panel(page).locator(".mys-wire").nth(wrong)).toHaveClass(/sel/);
  await panel(page).locator(".mys-pull").click();
  await expect(panel(page).locator(".mys-wire").nth(wrong).locator(".mys-wire-ok")).toContainText("正しい向きだった");
  expect(await page.evaluate(() => window.Mystery2.solved("panel"))).toBe(false);
  // 名前を押すと黒板へ。廊下へ戻ると、配電盤の続き（印は残っている）
  await panel(page).locator(".mys-person").first().click();
  await expect(panel(page)).toBeHidden();
  await expect.poll(() => page.evaluate(() => location.hash)).not.toBe("#/");
  await page.goBack();
  await expect(panel(page).locator(".mys-wire")).toHaveCount(6, { timeout: 15_000 });
  await expect(panel(page).locator(".mys-wire-ok")).toHaveCount(1);
  await panel(page).locator(".mys-wire-pick").nth(P.answer).click();
  await panel(page).locator(".mys-pull").click();
  expect(await page.evaluate(() => window.Mystery2.solved("panel"))).toBe(true);
  expect(await page.evaluate(() => window.Mystery2.has("w-yellow"))).toBe(true);
});

test("065: 3本の線を扉に差すと 3 / 3本。第2章だけを最初からにでき、第1章の記録は残る", async ({ page }) => {
  test.setTimeout(120_000);
  await fresh(page);
  await openData(page);
  await corridor(page);
  await solveChapter1(page);
  await page.evaluate(() => { localStorage.setItem("debug.backup", "test"); window.Mystery._itemsOnly(); });
  await page.evaluate(() => window.Mystery.open("bdoor"));
  await expect(panel(page).locator(".mys-prog")).toContainText("3 / 3本");
  expect(await page.evaluate(() => window.Mystery2.opened())).toBe(true);
  await page.evaluate(() => window.Mystery.openNote());
  const ch1 = await page.evaluate(() => localStorage.getItem("mystery.v1"));
  await panel(page).locator(".mys-reset2 button", { hasText: "第2章を最初から" }).click();
  await panel(page).locator(".mys-reset2 .mys-reset-yes").click();
  expect(await page.evaluate(() => window.Mystery2.started())).toBe(false);
  expect(await page.evaluate(() => localStorage.getItem("mystery.v1"))).toBe(ch1);
});

test("065: 端末に残せないブラウザでも、その場では第2章を始めて遊べる", async ({ page }) => {
  test.setTimeout(120_000);
  await fresh(page, true);
  await openData(page);
  await corridor(page);
  await solveChapter1(page);
  await radio(page);
  expect(await page.evaluate(() => window.Mystery2.started())).toBe(true);
  await page.evaluate(() => window.Mystery.open("locker"));
  await expect(panel(page).locator(".mys-name-in")).toBeVisible();
});
