// 指示書 049 の確認: アイテムや謎解きの文書・部品が見つかる場所には、拾う前も拾ったあとも目印・札・「？」の光がない。
// それでも指（マウス）で押せば手に入る。手に入れたときはお祝いが出て、はみ出さず、押すとすぐ終わり、二重に出ない。動きを減らす設定では紙吹雪なし
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const D = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "trivia.json"), "utf8"));

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("f049")) { localStorage.clear(); sessionStorage.setItem("f049", "1"); }
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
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
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());
const touchables = (page) => page.evaluate(() => window.School._touchables());
const ready = (page) => page.evaluate(() => !!(window.Items && window.Items.ready()));
const mem = (page) => page.evaluate(() => window.Items._mem());
const fire = (page, id) => page.evaluate((x) => window.School._fire(x), id);
async function corridor(page) {
  await page.goto("about:blank");
  await page.goto("index.html#/");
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
async function staffRoom(page) {
  await page.goto("about:blank");
  await page.goto("index.html#/staff/");
  await expect.poll(async () => page.evaluate(() => window.School && window.School._staff && window.School._staff().scene), { timeout: 30_000 }).toBe("staff");
  await expect.poll(() => ready(page), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(300);
}
async function goScene(page, sc) {
  const [kind, roomId] = sc.split(":");
  if (kind === "corridor") await corridor(page);
  else if (kind === "staff") await staffRoom(page);
  else await classroom(page, roomId);
}
const touchIdOf = (x) => (x.scene === "corridor" ? `spot-${x.spot}` : x.spot);
const byScene = () => {
  const m = new Map();
  for (const it of D.items) { if (!m.has(it.scene)) m.set(it.scene, []); m.get(it.scene).push(it); }
  return m;
};
async function tap(page, testInfo, x, y) {
  if (testInfo.project.use.hasTouch) await page.touchscreen.tap(Math.round(x), Math.round(y));
  else await page.mouse.click(Math.round(x), Math.round(y));
}
const freePoint = (page, x, y) => page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return !!e && e.id === "school-canvas"; }, [x, y]);
// 目印も札も「？」の光もないこと（その id の目印・札が画面に1つもない）
async function noMark(page, id, what, gone = false) {
  const t = (await touchables(page)).find((q) => q.id === id);
  // 拾うと物の絵ごと無くなる場所（日誌）は、押せるものから外れてよい
  if (gone && !t) { expect(await page.locator(`#school-overlay .tap-mark[data-id="${id}"], #school-overlay .tap-tag[data-id="${id}"]`).count(), `${what}: 目印・札が出ていない`).toBe(0); return; }
  expect(t, `${what}: 押せるものとして残る`).toBeTruthy();
  expect(t.mark, `${what}: 目印なし`).toBe(false);
  expect(t.verb || "", `${what}: 札に「拾う」「調べる」と出ない`).not.toMatch(/拾う|調べる/);
  expect(await page.locator(`#school-overlay .tap-mark[data-id="${id}"], #school-overlay .tap-tag[data-id="${id}"]`).count(), `${what}: 目印・札が出ていない`).toBe(0);
}
// 「？」を押して全部を光らせても、見つかる場所は光らない
async function glowCheck(page, ids, what) {
  await page.locator("#school-overlay .tap-help").click();
  await page.waitForTimeout(500);
  expect(await page.locator("#school-overlay .tap-mark.glow").count(), `${what}: 「？」でほかの物は光る`).toBeGreaterThan(0);
  for (const id of ids) expect(await page.locator(`#school-overlay .tap-mark[data-id="${id}"], #school-overlay .tap-tag[data-id="${id}"]`).count(), `${what} ${id}: 「？」でも光らない`).toBe(0);
}
const endCelebrate = (page) => page.evaluate(() => document.querySelectorAll(".celebrate").forEach((e) => e.remove()));

test("見つける楽しさ（049）: 全部のアイテムの場所で、拾う前も拾ったあとも目印・札がなく、「？」でも光らない。指（マウス）で押せば全部拾える", async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  for (const [sc, list] of byScene()) {
    await goScene(page, sc);
    const ids = list.map(touchIdOf);
    for (const it of list) await noMark(page, touchIdOf(it), `${it.name}（拾う前）`);
    await glowCheck(page, ids, `${sc} 拾う前`);
    await page.waitForTimeout(3200);
    for (const it of list) {
      const id = touchIdOf(it);
      // 画面の中で押せる所に持ってきて、指で押す
      let t = (await touchables(page)).find((q) => q.id === id);
      if (t.world != null) {
        await page.evaluate((x) => window.School._look(x), t.world);
        await page.waitForTimeout(200);
        t = (await touchables(page)).find((q) => q.id === id);
      }
      // 前の言葉や歩いている生徒に隠れていたら、少し待つか、物の中の別の点を押す
      await page.evaluate(() => document.querySelectorAll("#school-overlay .tap-say").forEach((e) => e.remove()));
      let pt = null;
      for (let k = 0; k < 10 && !pt; k++) {
        t = (await touchables(page)).find((q) => q.id === id);
        for (const [dx, dy] of [[0, 0], [-0.3, 0], [0.3, 0], [0, -0.3], [0, 0.3]]) {
          const px = t.x + dx * t.w, py = t.y + dy * t.h;
          if (await freePoint(page, px, py)) { pt = [px, py]; break; }
        }
        if (!pt) await page.waitForTimeout(300);
      }
      expect(pt, `${it.name}: 押せる所が見えている`).toBeTruthy();
      await tap(page, testInfo, pt[0], pt[1]);
      await expect.poll(async () => (await mem(page)).have.includes(it.id), { timeout: 8000, message: `${it.name} が手に入る` }).toBe(true);
      await endCelebrate(page);
      await page.waitForTimeout(400);
      await noMark(page, id, `${it.name}（拾ったあと）`);
    }
    await glowCheck(page, ids, `${sc} 拾ったあと`);
  }
  expect((await mem(page)).have.sort(), "全部のアイテム").toEqual(D.items.map((x) => x.id).sort());
});

test("見つける楽しさ（049）: 謎解きの文書・部品が見つかる場所も、始める前も後も目印・札がない。使い先を兼ねる置き物は使い先の目印のまま", async ({ page }) => {
  await corridor(page);
  await noMark(page, "spot-diary", "日誌（始める前）");
  const r = await fire(page, "spot-diary");
  expect(r.text, "日誌は押せば拾える").toContain("校長の日誌 1");
  await endCelebrate(page);
  await page.waitForTimeout(300);
  await noMark(page, "spot-diary", "日誌（拾ったあと）", true);
  // 教室の置き物（始めてから）
  for (const [room, side] of [["jazz", 0], ["rock", 0], ["classical", 1]]) {
    await classroom(page, room);
    const id = side === 0 ? "prop-left" : "prop-right";
    await noMark(page, id, `${room} の${side === 0 ? "左" : "右"}の置き物`);
    await glowCheck(page, [id], `${room}`);
  }
  // 使い先を兼ねる置き物（クラシックの左）は、使い先の目印が残る
  await classroom(page, "classical");
  const t = (await touchables(page)).find((q) => q.id === "prop-left");
  expect(t.mark, "使い先の置き物には目印").toBe(true);
  expect(t.verb, "札は使い方").not.toMatch(/拾う|調べる/);
});

test("お祝い（049・072）: 手に入れたとき、はみ出さず名前が読める。押すと札まで進み、続けて手に入れても重ならず順に出る。3秒ほどで消える", async ({ page }, testInfo) => {
  await corridor(page);
  await fire(page, "spot-vending");
  await expect(page.locator(".celebrate")).toHaveCount(1, { timeout: 2000 });
  await page.waitForTimeout(1700); // 3つめの場面（名前と説明の札）
  const box = await page.evaluate(() => {
    const n = document.querySelector(".celebrate .cel-name"), im = document.querySelector(".celebrate .cel-img");
    const r = n.getBoundingClientRect(), i = im.getBoundingClientRect();
    return { text: n.textContent, l: r.left, r: r.right, t: r.top, b: r.bottom, il: i.left, ir: i.right, it: i.top, ib: i.bottom, fs: parseFloat(getComputedStyle(n).fontSize), w: innerWidth, h: innerHeight, bits: document.querySelectorAll(".celebrate .cel-bit").length };
  });
  console.log(`CELEBRATE ${testInfo.project.name}: ${JSON.stringify(box)}`);
  expect(box.text).toContain("を手に入れた");
  expect(box.fs, "名前の文字").toBeGreaterThanOrEqual(15);
  for (const [a, b] of [[box.l, box.r], [box.il, box.ir]]) { expect(a).toBeGreaterThanOrEqual(0); expect(b).toBeLessThanOrEqual(box.w); }
  for (const [a, b] of [[box.t, box.b], [box.it, box.ib]]) { expect(a).toBeGreaterThanOrEqual(0); expect(b).toBeLessThanOrEqual(box.h); }
  expect(box.bits, "紙吹雪").toBeGreaterThan(0);
  await shot(page, testInfo, "049_お祝い");
  // 3秒ほどで消える
  await expect(page.locator(".celebrate")).toHaveCount(0, { timeout: 2500 });
  // 続けて2つ手に入れても、出るのは1つずつ（2つめは待つ）
  await fire(page, "spot-locker");
  await fire(page, "spot-pick");
  await page.waitForTimeout(600);
  expect(await page.locator(".celebrate").count(), "二重に出ない").toBe(1);
  const first = await page.evaluate(() => window.Find._state());
  expect(first.queue, "2つめは待っている").toBe(1);
  // お祝いの間に床を押すと、すぐ名前と説明の札まで進み、歩き出す（止まらない）。もう一度押すと終わり、2つめが出る
  const before = (await dbg(page)).me;
  const vp = page.viewportSize();
  const d0 = await dbg(page), meX = (before.x - d0.camX) * d0.scale, fx = meX < vp.width / 2 ? vp.width * 0.8 : vp.width * 0.2;
  expect(await freePoint(page, fx, vp.height * 0.5), "床が見えている").toBe(true);
  await tap(page, testInfo, fx, vp.height * 0.5);
  await expect.poll(() => page.evaluate(() => window.Find._state().phase), { timeout: 500 }).toBe(3);
  await expect(page.locator(".celebrate .cel-name")).toBeVisible();
  await expect.poll(async () => { const m = (await dbg(page)).me; return Math.abs(m.tx - before.tx) + Math.abs(m.x - before.x); }, { timeout: 4000, message: "押した所へ歩く（止まらない）" }).toBeGreaterThan(5);
  await tap(page, testInfo, fx, vp.height * 0.5);
  await expect.poll(() => page.evaluate(() => window.Find._state().text), { timeout: 1500, message: "2つめが出る" }).not.toBe(first.text);
  await page.evaluate(() => window.Find._clear());
  // 全部そろったときは、少し豪華に
  for (const it of D.items) await page.evaluate((id) => window.Items.give(id), it.id);
  await page.evaluate(() => window.Touch.celebrate({ name: "テスト", big: true, text: "これで全部そろった" }));
  await expect(page.locator(".celebrate.big")).toHaveCount(1, { timeout: 1000 });
  await page.waitForTimeout(500);
  await shot(page, testInfo, "049_お祝い_豪華");
});

test("お祝い（049）: 動きを減らす設定では、紙吹雪が出ず、絵と名前だけ", async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await corridor(page);
  await fire(page, "spot-vending");
  await expect(page.locator(".celebrate")).toHaveCount(1, { timeout: 2000 });
  expect(await page.locator(".celebrate .cel-bit").count(), "紙吹雪なし").toBe(0);
  await expect(page.locator(".celebrate .cel-name")).toBeVisible();
  await expect(page.locator(".celebrate .cel-img")).toBeVisible();
  await shot(page, testInfo, "049_お祝い_動きを減らす");
});

test("お祝い: ノートに書いたことは「手に入れた」と言わず、「ノートに書いた」と言って「📓 ノート」へ飛ぶ", async ({ page }) => {
  await corridor(page);
  await fire(page, "spot-principal");
  const name = page.locator(".celebrate .cel-name");
  await expect(name).toContainText("をノートに書いた", { timeout: 5000 });
  await expect(name).not.toContainText("手に入れた");
  // 絵の行き先が、ノートのボタンの中（飛んでいる間に一度で測る）
  let d = null;
  await expect.poll(async () => {
    d = await page.evaluate(() => {
      const im = document.querySelector(".celebrate .cel-img.fly"), nb = document.querySelector(".mys-note-open");
      if (!im || !nb || !im.offsetParent) return null;
      const b = nb.getBoundingClientRect(), p = im.offsetParent.getBoundingClientRect();
      return { fx: parseFloat(im.style.getPropertyValue("--fx")), cx: p.left + im.offsetLeft + im.offsetWidth / 2, bx: b.left + b.width / 2 };
    });
    return !!d;
  }, { timeout: 4000, intervals: [50] }).toBe(true);
  expect(Math.sign(d.fx) || 0, "ノートのほうへ").toBe(Math.sign(Math.round(d.bx - d.cx)) || 0);
});
