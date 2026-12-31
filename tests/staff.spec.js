// 職員室と特別授業（指示書 014）の確認。スマホ（360×740・タッチ）と PC（1280×800・マウス）で動かす
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const { enterByMap } = require("./school-helpers");
const fs = require("fs");
const path = require("path");

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => { try { localStorage.clear(); } catch (_) { /* 使えなくてもよい */ } });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

const BEATLES = "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d";
const scene = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene);
// 読み込みの途中（School がまだない）では空を返し、待つ側（expect.poll）が続けて見られるようにする
const staff = (page) => page.evaluate(() => (window.School && window.School._staff ? window.School._staff() : {}));

async function corridor(page, hash = "#/") {
  await page.goto(`index.html${hash}`);
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
}
async function noSideOverflow(page) {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  expect(o.sw, "横にはみ出していない").toBeLessThanOrEqual(o.w + 1);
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

test("職員室（014）: 案内図から入れ、世界は10人の先生がいて、廊下へ戻れる", async ({ page }, testInfo) => {
  await corridor(page);
  await enterByMap(page, page.locator(".school-map .map-room.special[data-special=\"staff\"]"));
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 15_000 }).toBe("#/staff/");
  await expect.poll(async () => (await staff(page)).scene).toBe("staff");
  const s = await staff(page);
  expect(s.teachers.length).toBe(10);
  expect(s.teachers.find((t) => t.room === "rock").id).toBe(BEATLES);
  expect(s.teachers.find((t) => t.room === "electronic").id).toBe("5700dcd4-c139-4f31-aa3e-6382b9af9032"); // クラフトワーク
  await page.waitForTimeout(3500);
  await noSideOverflow(page);
  await shot(page, testInfo, "職員室");
  await page.locator(".school-back").click();
  await expect.poll(() => scene(page), { timeout: 15_000 }).toBe("corridor");
  expect(await page.evaluate(() => location.hash)).toBe("#/");
});

test("職員室（014）: 廊下の職員室のドアの名札からも入れる", async ({ page }) => {
  await corridor(page);
  const d = await page.evaluate(() => window.School._debug());
  // 職員室の奥に図書室のドアができた（指示書 092）ので、職員室のドアの所を見る
  await page.evaluate((x) => window.School._look(x), d.specials.find((x) => x.id === "staff").x);
  await page.waitForTimeout(300);
  await page.locator(".plate-label.special[data-special=\"staff\"]").click();
  await expect.poll(async () => (await staff(page)).scene, { timeout: 20_000 }).toBe("staff");
});

test("職員室（014）: 日本の学校は、開いている教室の先生だけがいる", async ({ page }) => {
  await page.goto("index.html#/jp/staff/");
  await expect.poll(async () => (await staff(page)).scene, { timeout: 30_000 }).toBe("staff");
  const s = await staff(page);
  expect(s.edition).toBe("jp");
  const open = await page.evaluate(async () => {
    const g = window.__board.graph(); // graph.json は形 2 のこともあるので、黒板が元の形に戻したもの（指示書 004）
    const jp = new Set(g.nodes.filter((n) => n.jp).map((n) => n.id));
    const linked = new Set(g.edges.filter((e) => jp.has(e.s) && jp.has(e.t)).flatMap((e) => [e.s, e.t]));
    // 線がない人も年表にいる（日本の学校の名簿 data/jp_rooms.csv）。海外で活動する人は、日本の人とつながりがあるときだけ
    const nodes = g.nodes.filter((n) => n.jp && (!n.abroad || linked.has(n.id) || n.asked));
    return g.rooms.filter((r) => nodes.filter((n) => n.rooms.includes(r.id)).length >= 12).map((r) => r.id);
  });
  expect(s.teachers.map((t) => t.room).sort()).toEqual(open.sort());
});

test("職員室（014）: 教室の先生と職員室の先生が、すべて同じ人", async ({ page }) => {
  for (const hash of ["#/", "#/jp/"]) {
    await corridor(page, hash);
    const want = await page.evaluate(() => window.School._debug().doors.filter((d) => d.open).map((d) => [d.id, window.School._teacherOf(d.id)]));
    await page.evaluate((h) => { location.hash = `${h}staff/`; }, hash);
    await expect.poll(async () => (await staff(page)).scene, { timeout: 15_000 }).toBe("staff");
    const got = (await staff(page)).teachers.map((t) => [t.room, t.id]);
    expect(got).toEqual(want);
    // 実際に教室に入って、先生を見る（ロックの教室）
    await page.evaluate((h) => { location.hash = h; }, hash);
    await expect.poll(() => scene(page), { timeout: 15_000 }).toBe("corridor");
    await enterByMap(page, page.locator(".school-map .map-room").nth(0));
    await expect.poll(async () => (await page.evaluate(() => window.School._room())).scene, { timeout: 15_000 }).toBe("classroom");
    const r = await page.evaluate(() => window.School._room());
    expect(r.teacherId).toBe(want.find((x) => x[0] === r.id)[1]);
  }
});

test("職員室（014）: 先生を押すと選べ、特別授業はある先生だけ。「教室へ行く」で教室に入る", async ({ page }) => {
  await page.goto("index.html#/staff/");
  await expect.poll(async () => (await staff(page)).scene, { timeout: 30_000 }).toBe("staff");
  const s = await staff(page);
  const k = s.teachers.findIndex((t) => t.id === BEATLES);
  await page.mouse.click(s.screen[k].x, s.screen[k].y);
  const menu = page.locator(".staff-menu");
  await expect(menu).toBeVisible();
  await expect(menu.locator(".to-room")).toBeVisible();
  await expect(menu.locator(".to-board")).toBeVisible();
  await expect(menu.locator(".to-lesson")).toBeVisible();
  // 特別授業がない先生（ボブ・ディラン）では出ない
  const j = s.teachers.findIndex((t) => t.room === "folk");
  await page.mouse.click(s.screen[j].x, s.screen[j].y);
  await expect(menu.locator(".to-room")).toBeVisible();
  await expect(menu.locator(".to-lesson")).toHaveCount(0);
  await menu.locator(".to-room").click();
  await expect.poll(async () => (await page.evaluate(() => window.School._room())).id, { timeout: 15_000 }).toBe("folk");
  // 「黒板で見る」
  await page.goto("index.html#/staff/");
  await expect.poll(async () => (await staff(page)).scene, { timeout: 30_000 }).toBe("staff");
  await page.mouse.click(s.screen[k].x, s.screen[k].y);
  await menu.locator(".to-board").click();
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => decodeURIComponent(location.hash))).toContain(BEATLES);
});

test("職員室（014）: 先生同士の短い会話が出て、同じ文は2回まで", async ({ page }) => {
  await page.goto("index.html#/staff/");
  await expect.poll(async () => (await staff(page)).scene, { timeout: 30_000 }).toBe("staff");
  await page.evaluate(() => window.School._speed(4));
  await page.waitForTimeout(8000);
  const log = (await staff(page)).log;
  console.log(log.map((e) => `${e.reply ? "  └" : ""}${e.text}`).join("\n"));
  expect(log.filter((e) => e.reply).length).toBeGreaterThanOrEqual(3);
  const c = new Map();
  for (const e of log) c.set(e.text, (c.get(e.text) || 0) + 1);
  expect(Math.max(...c.values())).toBeLessThanOrEqual(2);
});

test("特別授業（014）: ビートルズの13枚が発売順に出て、本文が16px以上で、横にはみ出さない", async ({ page }, testInfo) => {
  await page.goto(`index.html#/lesson/${BEATLES}`);
  await expect(page.locator("#lesson")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".lesson-chip")).toHaveCount(14);
  const L = await page.evaluate(async (id) => (await (await fetch(`data/lessons/${id}.json`)).json()), BEATLES);
  expect(L.albums.length).toBe(13);
  const dates = L.albums.map((a) => a.release);
  expect([...dates].sort()).toEqual(dates);
  const titles = [];
  for (let i = 0; i < 13; i++) {
    const t = await page.locator(".lesson-album").textContent();
    titles.push(t);
    const small = await page.locator(".lesson-card .lesson-text, .lesson-card .lesson-picks li, .lesson-card .lesson-sources").evaluateAll((els) => els.filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).length);
    expect(small, `${i + 1}枚目の本文`).toBe(0);
    await noSideOverflow(page);
    await expect(page.locator(".lesson-sources li")).not.toHaveCount(0);
    await expect(page.locator(".lesson-foot")).toContainText("本人の言葉ではありません");
    if (i === 0) await shot(page, testInfo, "特別授業");
    await page.locator("#lesson-next").click();
  }
  expect(titles[0]).toContain("プリーズ・プリーズ・ミー");
  expect(titles[12]).toContain("レット・イット・ビー");
  // 最後はまとめ
  await expect(page.locator(".lesson-album")).toHaveText(/まとめ/);
  await expect(page.locator(".lesson-others li")).not.toHaveCount(0);
  await expect(page.locator("#lesson-next")).toBeDisabled();
  // 年表から好きな1枚へ
  await page.locator(".lesson-chip").nth(6).click();
  await expect(page.locator(".lesson-album")).toContainText("リボルバー");
  expect(await page.evaluate(() => location.hash)).toBe(`#/lesson/${BEATLES}/6`);
});

test("特別授業（014）: 左右になぞると進み、影響の人を押すとその人の黒板へ", async ({ page }, testInfo) => {
  await page.goto(`index.html#/lesson/${BEATLES}/3`);
  await expect(page.locator(".lesson-album")).toContainText("ビートルズ・フォー・セール", { timeout: 30_000 });
  // プレーヤーの上ではなく、本文の上でなぞる（プレーヤーの上は「前」「次」で進む。指示書 018）
  await page.locator("#lesson-s-text").scrollIntoViewIfNeeded();
  const box = await page.locator("#lesson-card").boundingBox();
  const tb = await page.locator("#lesson-s-text").boundingBox();
  const y = tb.y + 20;
  if (testInfo.project.name === "スマホ") {
    const cdp = await page.context().newCDPSession(page);
    const pt = (x) => [{ x: Math.round(x), y: Math.round(y), id: 0, radiusX: 2, radiusY: 2, force: 1 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt(box.x + box.width - 30) });
    for (let k = 1; k <= 8; k++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pt(box.x + box.width - 30 - k * 25) });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await page.mouse.move(box.x + box.width - 30, y);
    await page.mouse.down();
    await page.mouse.move(box.x + 40, y, { steps: 8 });
    await page.mouse.up();
  }
  await expect(page.locator(".lesson-album")).toContainText("ヘルプ!");
  const dylan = page.locator(".lesson-person.link", { hasText: "ボブ・ディラン" }).first();
  await dylan.click();
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => decodeURIComponent(location.hash))).toContain("72c536dc-7137-4477-a521-567eeb840fa8");
});

test("特別授業（014）: リンクから開いても、端末の戻るボタンでも迷子にならない", async ({ page }) => {
  // 職員室 → 特別授業 → 戻るボタンで職員室
  await page.goto("index.html#/staff/");
  await expect.poll(async () => (await staff(page)).scene, { timeout: 30_000 }).toBe("staff");
  const s = await staff(page);
  const k = s.teachers.findIndex((t) => t.id === BEATLES);
  await page.mouse.click(s.screen[k].x, s.screen[k].y);
  await page.locator(".staff-menu .to-lesson").click();
  await expect(page.locator("#lesson")).toBeVisible();
  await page.locator("#lesson-next").click();
  await page.locator("#lesson-next").click();
  await page.goBack();
  await expect.poll(async () => (await staff(page)).scene, { timeout: 15_000 }).toBe("staff");
  await expect(page.locator("#lesson")).toBeHidden();
  // 授業の「← 戻る」でも職員室へ
  await page.goForward();
  await expect(page.locator("#lesson")).toBeVisible();
  await page.locator("#lesson-back").click();
  await expect.poll(async () => (await staff(page)).scene, { timeout: 15_000 }).toBe("staff");
  // 授業のリンクを直接開いたときは、「← 戻る」で職員室へ
  await page.goto(`index.html#/lesson/${BEATLES}/5`);
  await expect(page.locator(".lesson-album")).toContainText("ラバー・ソウル", { timeout: 30_000 });
  await page.locator("#lesson-back").click();
  await expect.poll(async () => (await staff(page)).scene, { timeout: 15_000 }).toBe("staff");
  // ない先生の授業
  await page.goto("index.html#/lesson/no-such-id");
  await expect(page.locator(".lesson-empty")).toBeVisible({ timeout: 30_000 });
  // 職員室を直接開き、戻るボタンで前の画面（廊下）へ
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.evaluate(() => { location.hash = "#/staff/"; });
  await expect.poll(async () => (await staff(page)).scene, { timeout: 15_000 }).toBe("staff");
  await page.goBack();
  await expect.poll(() => scene(page), { timeout: 15_000 }).toBe("corridor");
});
