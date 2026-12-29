// 指示書 041 の確認: アイテムを拾って使うと、音楽のトリビアが聞ける。持ち物とトリビア帳
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const D = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "trivia.json"), "utf8"));
const GRAPH = require("./graph-data").loadGraph();
const BYID = new Map(GRAPH.nodes.map((n) => [n.id, n]));

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
// まっさらにしてから（同じテストの中で開き直したときは消さない）
const fresh = (page) => page.addInitScript(() => {
  try {
    if (!sessionStorage.getItem("i041")) { localStorage.clear(); sessionStorage.setItem("i041", "1"); }
    for (const k of ["corridor", "classroom", "staff", "board"]) localStorage.setItem(`touch.tour.${k}`, "1");
  } catch (_) { /* 使えなくてもよい */ }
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
async function tap(page, testInfo, x, y) {
  if (testInfo.project.use.hasTouch) await page.touchscreen.tap(Math.round(x), Math.round(y));
  else await page.mouse.click(Math.round(x), Math.round(y));
}
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());
const itemsReady = (page) => page.evaluate(() => !!(window.Items && window.Items.ready()));
async function corridor(page, hash = "#/") {
  await page.goto("about:blank");
  await page.goto(`index.html${hash}`);
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect.poll(() => itemsReady(page), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(300);
}
async function classroom(page, roomId) {
  await corridor(page);
  await page.evaluate((r) => window.School.enterClassroom(r), roomId);
  await expect.poll(async () => (await page.evaluate(() => window.School._room())).scene, { timeout: 15_000 }).toBe("classroom");
  await page.evaluate(() => window.School._speed(4));
  await expect.poll(async () => (await page.evaluate(() => window.School._room())).phase, { timeout: 20_000 }).toBe("seated");
}
async function staffRoom(page) {
  await page.goto("about:blank");
  await page.goto("index.html#/staff/");
  await expect.poll(async () => page.evaluate(() => window.School && window.School._staff && window.School._staff().scene), { timeout: 30_000 }).toBe("staff");
  await expect.poll(() => itemsReady(page), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(300);
}
const fire = (page, id) => page.evaluate((x) => window.School._fire(x), id);
const mem = (page) => page.evaluate(() => window.Items._mem());
// 拾う場所・使い先の、画面の中の押せるもの
const touchIdOf = (x) => (x.scene === "corridor" ? `spot-${x.spot}` : x.spot);
const sceneOf = (x) => x.scene.split(":");

test("トリビア（041）: データの決まり（12種類以上、60以上、1つの使い先に3つ以上、同じ人は3つまで、本文40〜140字、出典、graph.json の人）", async () => {
  expect(D.items.length).toBeGreaterThanOrEqual(12);
  expect(D.trivia.length).toBeGreaterThanOrEqual(60);
  const per = new Map(), perT = new Map();
  for (const t of D.trivia) {
    expect(t.body.length, `${t.tid} の本文`).toBeGreaterThanOrEqual(40);
    expect(t.body.length, `${t.tid} の本文`).toBeLessThanOrEqual(140);
    expect(t.url, t.tid).toMatch(/^https:\/\//);
    const n = BYID.get(t.id);
    expect(n, `${t.tid}: graph.json の人`).toBeTruthy();
    if (t.edition === "jp") expect(n.jp, `${t.tid}: 日本の学校の人`).toBeTruthy();
    per.set(t.id, (per.get(t.id) || 0) + 1);
    perT.set(t.target, (perT.get(t.target) || 0) + 1);
  }
  for (const [id, k] of per) expect(k, `${BYID.get(id).name}: 3つまで`).toBeLessThanOrEqual(3);
  for (const tg of D.targets) expect(perT.get(tg.id) || 0, `${tg.name}: 3つ以上`).toBeGreaterThanOrEqual(3);
  for (const it of D.items) expect(D.trivia.some((t) => t.item === it.id), `${it.name}: 使い道がある`).toBe(true);
  const rooms = new Set(D.targets.filter((t) => t.scene.startsWith("classroom:") && perT.get(t.id)).map((t) => t.scene.split(":")[1]));
  for (const r of ["rock", "pop", "jazz", "blues", "soul", "hiphop", "electronic", "folk", "reggae", "classical"]) expect(rooms.has(r), `${r} の教室に使い先`).toBe(true);
  expect(D.trivia.filter((t) => t.edition === "jp").length, "日本の人の話").toBeGreaterThanOrEqual(10);
});

test("トリビア（041）: 何も持っていない状態から、全部のアイテムを拾い、全部の使い先で使える。持っていない・合わない・同じ組み合わせのときも次が分かる。開き直しても残る", async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  await fresh(page);
  // 持っていないとき: どこで見つかるかを言う
  await corridor(page);
  const none = await fire(page, "spot-cowbell");
  expect(none.text, "持っていないとき").toMatch(/があれば.+見つかるかも/);
  // 拾う（廊下 → 職員室 → 教室）
  const byScene = new Map();
  for (const it of D.items) { const k = it.scene; if (!byScene.has(k)) byScene.set(k, []); byScene.get(k).push(it); }
  for (const [sc, list] of byScene) {
    const [kind, roomId] = sc.split(":");
    if (kind === "corridor") await corridor(page);
    else if (kind === "staff") await staffRoom(page);
    else await classroom(page, roomId);
    for (const it of list) {
      const r = await fire(page, touchIdOf(it));
      expect(r && r.text, `${it.name} を拾う`).toContain(`${it.name}を手に入れた`);
      expect(r.text, `${it.name}: 使い先のヒント`).toContain(it.hint);
    }
  }
  expect((await mem(page)).have.sort(), "全部のアイテム").toEqual(D.items.map((x) => x.id).sort());
  // 合わないものを選んで使ったとき: 何が合いそうかを言う
  await corridor(page);
  await page.evaluate(() => window.Items.select("memo"));
  const wrong = await fire(page, "spot-cowbell");
  expect(wrong.text, "合わないとき").toContain("が合いそう");
  await page.evaluate(() => window.Items.select(null));
  // 使う（全部の使い先で、合うアイテムのボタンを押す）。同じ組み合わせをもう一度使うと別の話
  const heardBefore = (await mem(page)).heard.length;
  const tByScene = new Map();
  for (const tg of D.targets) { if (!tByScene.has(tg.scene)) tByScene.set(tg.scene, []); tByScene.get(tg.scene).push(tg); }
  let used = 0;
  for (const [sc, list] of tByScene) {
    const [kind, roomId] = sc.split(":");
    if (kind === "corridor") await corridor(page);
    else if (kind === "staff") await staffRoom(page);
    else await classroom(page, roomId);
    for (const tg of list) {
      const items = [...new Set(D.trivia.filter((t) => t.target === tg.id).map((t) => t.item))];
      for (const iid of items) {
        const name = D.items.find((x) => x.id === iid).name;
        const seen = [];
        for (let k = 0; k < 2; k++) {
          const r = await fire(page, touchIdOf(tg));
          expect(r.buttons, `${tg.name}: 「${name}を使う」`).toContain(`${name}を使う`);
          await page.locator("#school-overlay .tap-say button", { hasText: `${name}を使う` }).click();
          const say = page.locator("#school-overlay .tap-say.trivia");
          await expect(say, `${tg.name} × ${name}: トリビア`).toBeVisible();
          const text = await say.locator(".tap-say-t").textContent();
          expect(text).toMatch(/【.+】/);
          seen.push(text.match(/【(.+?)】/)[1]);
          used++;
          if (used === 1) await shot(page, testInfo, "041_トリビア");
        }
        const pool = D.trivia.filter((t) => t.target === tg.id && t.item === iid);
        if (pool.length >= 2) expect(seen[0], `${tg.name} × ${name}: 2回目は別の話`).not.toBe(seen[1]);
      }
    }
  }
  expect((await mem(page)).heard.length).toBeGreaterThan(heardBefore);
  // 開き直しても残る
  await corridor(page);
  const m = await mem(page);
  expect(m.have.length, "開き直しても持ち物が残る").toBe(D.items.length);
  expect(m.heard.length, "開き直しても聞いた話が残る").toBeGreaterThan(0);
  // 持ち物とトリビア帳
  await page.locator("#items-open").click();
  await expect(page.locator(".items-panel")).toBeVisible();
  await expect(page.locator(".items-card:not(.missing)")).toHaveCount(D.items.length);
  await shot(page, testInfo, "041_持ち物");
  await page.locator(".items-tab[data-tab=book]").click();
  await expect(page.locator(".items-tab[data-tab=book]")).toContainText(`${m.heard.length} / ${D.trivia.length}`);
  await expect(page.locator(".book-row:not(.unknown)").first()).toBeVisible();
  await shot(page, testInfo, "041_トリビア帳");
  const fsz = await page.locator(".book-row:not(.unknown) p").first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  expect(fsz, "文字は15px以上").toBeGreaterThanOrEqual(15);
  // 最初からやり直す（確かめてから消す）
  await page.locator(".items-reset").click();
  await page.locator(".items-reset-no").click();
  expect((await mem(page)).have.length).toBe(D.items.length);
  await page.locator(".items-reset").click();
  await page.locator(".items-reset-yes").click();
  expect((await mem(page)).have.length).toBe(0);
});

for (const [label, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
  test(`トリビア（041）: ${label}の学校で、廊下から始めて1分以内に、1つ拾って1回使える（指で押す）`, async ({ page }, testInfo) => {
    await fresh(page);
    const t0 = Date.now();
    await corridor(page, hash);
    const press = async (id) => {
      const s = (await dbg(page)).spots.find((q) => `spot-${q.kind}` === id);
      await page.evaluate((x) => window.School._look(x), s.x + s.w / 2);
      await page.waitForTimeout(250);
      const t = (await page.evaluate(() => window.School._touchables())).find((q) => q.id === id);
      await page.evaluate(() => { for (const x of document.querySelectorAll("#school-overlay .tap-say")) x.remove(); });
      await tap(page, testInfo, t.x, t.y);
    };
    await press("spot-locker");
    await expect(page.locator("#school-overlay .tap-say")).toContainText("ドラムのスティックを手に入れた");
    await expect(page.locator("#school-overlay .tap-say .tap-say-img"), "アイテムの絵").toBeVisible();
    await expect(page.locator("#school-overlay .tap-say"), "初めての人への案内").toContainText("使えそうなものを探して押してみよう");
    await press("spot-cowbell");
    await page.locator("#school-overlay .tap-say button", { hasText: "ドラムのスティックを使う" }).click();
    await expect(page.locator("#school-overlay .tap-say.trivia")).toBeVisible();
    const text = await page.locator("#school-overlay .tap-say.trivia .tap-say-t").textContent();
    const title = text.match(/【(.+?)】/)[1];
    const t = D.trivia.find((x) => x.title === title);
    expect(t, "trivia.json の話").toBeTruthy();
    if (t.work) await expect(page.locator("#school-overlay .tap-say.trivia button", { hasText: "▶ 聴く" }), "曲があれば「▶ 聴く」").toBeVisible();
    await expect(page.locator("#school-overlay .tap-say.trivia button", { hasText: "この人の黒板へ" })).toBeVisible();
    if (label === "日本" && D.trivia.some((x) => x.target === "cowbell" && x.edition === "jp")) expect(t.edition, "日本の人の話").toBe("jp");
    expect(Date.now() - t0, "1分以内").toBeLessThan(60_000);
  });
}

test("トリビア（041）: localStorage が使えなくてもエラーにならず、その場では拾える", async ({ page }) => {
  await page.addInitScript(() => {
    const bad = () => { throw new Error("blocked"); };
    Object.defineProperty(window, "localStorage", { get: bad, configurable: true });
  });
  await corridor(page);
  const r = await fire(page, "spot-locker");
  expect(r.text).toContain("ドラムのスティックを手に入れた");
  expect((await mem(page)).have).toContain("sticks");
});

test("トリビア（041）: 持ち物のボタンは、廊下・教室・職員室・音楽室・進路相談室で、ほかのボタン・札・顔に重ならず、文字は15px以上", async ({ page }, testInfo) => {
  await fresh(page);
  const check = async (where) => {
    const btn = page.locator("#items-open");
    await expect(btn, `${where}に持ち物のボタン`).toBeVisible();
    const r = await page.evaluate(() => {
      const b = document.getElementById("items-open").getBoundingClientRect();
      const fs = parseFloat(getComputedStyle(document.getElementById("items-open")).fontSize);
      const others = [...document.querySelectorAll("button, .school-sign, .plate-label, .seat-face, .seat-name, .staff-name, .tap-help, a, input, select")]
        .filter((el) => el.id !== "items-open" && !el.closest(".items-panel") && el.offsetParent !== null)
        .map((el) => ({ el, r: el.getBoundingClientRect() })).filter((x) => x.r.width > 0 && x.r.height > 0);
      // 重なる所に、その部品が本当に見えているか（年表の外にはみ出して隠れている顔は数えない）
      const shown = (x) => {
        const cx = (Math.max(b.left, x.r.left) + Math.min(b.right, x.r.right)) / 2, cy = (Math.max(b.top, x.r.top) + Math.min(b.bottom, x.r.bottom)) / 2;
        return document.elementsFromPoint(cx, cy).some((e) => e === x.el || x.el.contains(e));
      };
      const hit = others.filter((x) => Math.min(b.right, x.r.right) - Math.max(b.left, x.r.left) > 1 && Math.min(b.bottom, x.r.bottom) - Math.max(b.top, x.r.top) > 1 && shown(x))
        .map((x) => `${x.el.tagName}.${x.el.className}「${(x.el.textContent || "").trim().slice(0, 10)}」`);
      return { fs, hit, inside: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight };
    });
    expect(r.fs, `${where}: 15px以上`).toBeGreaterThanOrEqual(15);
    expect(r.inside, `${where}: 画面の中`).toBe(true);
    expect(r.hit, `${where}: 重なり`).toEqual([]);
  };
  await corridor(page);
  await page.waitForTimeout(500);
  await check("廊下");
  await shot(page, testInfo, "041_持ち物のボタン_廊下");
  await classroom(page, "rock");
  await page.waitForTimeout(500);
  await check("教室");
  await staffRoom(page);
  await page.waitForTimeout(500);
  await check("職員室");
  await page.goto("index.html#/career/");
  await expect(page.locator("#career")).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(600);
  await check("進路相談室");
  await page.goto("index.html#/music/");
  await expect(page.locator("#music")).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(600);
  await shot(page, testInfo, "041_持ち物のボタン_音楽室");
  await check("音楽室");
});
