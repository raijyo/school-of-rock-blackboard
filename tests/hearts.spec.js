// ハート（指示書 008）の確認。スマホ（タッチ）と PC（マウス）の両方で動かす
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const isMobile = (testInfo) => testInfo.project.name === "スマホ";

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

// 最初の1回だけ localStorage を空にする（開き直しても残ることを確かめるため、毎回は消さない）
async function freshStart(page) {
  await page.goto("index.html#/");
  await page.evaluate(() => localStorage.clear());
}

async function shot(page, testInfo, name) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${name}.png`) });
}

async function openRoom(page, hash) {
  await page.goto(`index.html${hash}`);
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => page.locator("#nodes g.node:not(.hidden)").count(), { timeout: 30_000 }).toBeGreaterThan(3);
  await page.waitForTimeout(1200);
}

// その人の顔の真ん中（画面の座標）
const faceOf = (page, id) => page.evaluate((id) => {
  const g = [...document.querySelectorAll("#nodes g.node")].find((x) => x.dataset.id === id);
  const r = g.querySelector("circle.ring").getBoundingClientRect();
  return { id, x: r.left + r.width / 2, y: r.top + r.height / 2 };
}, id);

async function findPerson(page) {
  return page.evaluate(() => {
    const board = document.getElementById("board").getBoundingClientRect();
    const cx = board.left + board.width / 2, cy = board.top + board.height / 2;
    const list = [];
    for (const g of document.querySelectorAll("#nodes g.node:not(.hidden)")) {
      if (g.classList.contains("center")) continue;
      const ring = g.querySelector("circle.ring");
      if (!ring) continue;
      const r = ring.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      if (x < board.left + 70 || x > board.right - 70 || y < board.top + 90 || y > board.bottom - 110) continue;
      const hit = document.elementFromPoint(x, y);
      if (!hit || hit.closest(".node") !== g) continue;
      list.push({ id: g.dataset.id, x, y, d: Math.hypot(x - cx, y - cy) });
    }
    list.sort((a, b) => a.d - b.d);
    return list[0] || null;
  });
}

// 人のメニュー（スマホは長押し、PC は右クリック）を開く
async function openMenu(page, testInfo, p) {
  if (isMobile(testInfo)) {
    const cdp = await page.context().newCDPSession(page);
    const pt = [{ x: Math.round(p.x), y: Math.round(p.y), id: 0, radiusX: 2, radiusY: 2, force: 1 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt });
    await page.waitForTimeout(800);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await page.mouse.click(p.x, p.y, { button: "right" });
  }
  await expect(page.locator("#node-menu")).toBeVisible();
}

const press = (page, testInfo, locator) => (isMobile(testInfo) ? locator.tap() : locator.click());
const heartsOf = (page) => page.evaluate(() => (JSON.parse(localStorage.getItem("hearts") || "{}").hearts || []));
const markOf = (page, id) => page.locator(`#nodes g.node[data-id="${id}"] .heart-mark`);

test("メニューと解説のどちらからでもハートを付け外しでき、もう一方にもすぐ出る", async ({ page }, testInfo) => {
  await freshStart(page);
  await openRoom(page, "#/room/rock/");
  const p = await findPerson(page);
  expect(p).not.toBeNull();
  // メニューから付ける
  await openMenu(page, testInfo, p);
  const menuBtn = page.locator("#node-menu .heart-toggle");
  await expect(menuBtn).toHaveText("♡ ハートを付ける");
  await press(page, testInfo, menuBtn);
  await expect(menuBtn).toHaveText("♥ ハートを外す");
  await expect(markOf(page, p.id)).toHaveCount(1);
  await expect(page.locator("#hearts-count")).toHaveText("1");
  await shot(page, testInfo, "ハート_メニュー");
  // 解説を開くと、ハートが付いた状態で出る。そこから外す
  await press(page, testInfo, page.locator("#node-menu .nm-btn", { hasText: "解説" }));
  const panelBtn = page.locator("#panel .heart-toggle:visible");
  await expect(panelBtn).toHaveAttribute("aria-pressed", "true");
  await press(page, testInfo, panelBtn);
  await expect(panelBtn).toHaveAttribute("aria-pressed", "false");
  await expect(markOf(page, p.id)).toHaveCount(0);
  await expect(page.locator("#hearts-count")).toHaveText("");
  // 解説から付けると、メニューにも付いた状態で出る
  await press(page, testInfo, panelBtn);
  await expect(markOf(page, p.id)).toHaveCount(1);
  await page.locator("#panel-close").click();
  // 解説を開くと、その人はパネルの上の空きへ動く（指示書 017）ので、今の顔の位置を測り直す
  await openMenu(page, testInfo, await faceOf(page, p.id));
  await expect(page.locator(`#node-menu[data-id="${p.id}"] .heart-toggle`)).toHaveText("♥ ハートを外す");
});

test("開き直しても残り、世界の学校と日本の学校で同じハートが見える", async ({ page }, testInfo) => {
  await freshStart(page);
  // 日本の学校の人に付ける
  await openRoom(page, "#/jp/room/rock/");
  const p = await findPerson(page);
  expect(p).not.toBeNull();
  await openMenu(page, testInfo, p);
  await press(page, testInfo, page.locator("#node-menu .heart-toggle"));
  await expect(markOf(page, p.id)).toHaveCount(1);
  // 開き直す
  await page.reload();
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await expect(markOf(page, p.id)).toHaveCount(1);
  // 世界の学校の同じ人（同じ教室の真ん中にして見る）
  await openRoom(page, `#/room/rock/${encodeURIComponent(p.id)}`);
  await expect(markOf(page, p.id)).toHaveCount(1);
  await expect(page.locator("#hearts-count")).toHaveText("1");
});

test("一覧から別の教室の人へ移れ、一覧からも外せる", async ({ page }, testInfo) => {
  await freshStart(page);
  // クラシックの教室の人に付ける
  await openRoom(page, "#/room/classical/");
  const p = await findPerson(page);
  expect(p).not.toBeNull();
  await openMenu(page, testInfo, p);
  await press(page, testInfo, page.locator("#node-menu .heart-toggle"));
  // ロックの教室へ行き、一覧から移る
  await openRoom(page, "#/room/rock/");
  await press(page, testInfo, page.locator("#hearts-open"));
  await expect(page.locator("#hearts")).toBeVisible();
  await expect(page.locator("#hearts .heart-row")).toHaveCount(1);
  await shot(page, testInfo, "ハート_一覧");
  await press(page, testInfo, page.locator("#hearts .heart-go").first());
  await expect.poll(() => page.evaluate(() => decodeURIComponent(location.hash))).toContain(`/room/classical/${p.id}`);
  await expect(page.locator("#hearts")).toBeHidden();
  // 一覧から外す
  await press(page, testInfo, page.locator("#hearts-open"));
  await press(page, testInfo, page.locator("#hearts .heart-del").first());
  await expect(page.locator("#hearts .heart-row")).toHaveCount(0);
  await expect(page.locator("#hearts .hearts-none")).toBeVisible();
  expect(await heartsOf(page)).toEqual([]);
});

test("書き出した文字を、まっさらな状態で読み込むと同じ一覧に戻る。壊れた文字では止まらない", async ({ page }, testInfo) => {
  await freshStart(page);
  // 3人に付ける（データの最初の3人）
  await page.evaluate(async () => {
    const g = await (await fetch("data/graph.json")).json();
    const pick = g.nodes.filter((n) => n.rooms && n.rooms.length).slice(0, 3);
    localStorage.setItem("hearts", JSON.stringify(pick.map((n) => ({ id: n.id, name: n.name, ja: n.ja || "" }))));
  });
  await page.reload(); // 保存したハートを読み直す
  await openRoom(page, "#/room/rock/");
  await press(page, testInfo, page.locator("#hearts-open"));
  await expect(page.locator("#hearts .heart-row")).toHaveCount(3);
  await press(page, testInfo, page.locator("#hearts-export"));
  const text = await page.locator("#hearts-io").inputValue();
  expect(text.length).toBeGreaterThan(10);
  const before = JSON.parse(text).hearts; // 書き出した中身
  expect(before).toHaveLength(3);
  // まっさらにして読み込む
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await press(page, testInfo, page.locator("#hearts-open"));
  await expect(page.locator("#hearts .heart-row")).toHaveCount(0);
  await page.locator("#hearts-io").fill(text);
  await press(page, testInfo, page.locator("#hearts-import"));
  await expect(page.locator("#hearts .heart-row")).toHaveCount(3);
  expect(await heartsOf(page)).toEqual(before);
  // 壊れた文字
  for (const bad of ["{これは壊れています", "[1,2,3]", '{"hearts":"x"}', ""]) {
    await page.locator("#hearts-io").fill(bad);
    await press(page, testInfo, page.locator("#hearts-import"));
    await expect(page.locator("#hearts-msg")).toContainText("読み込めませんでした");
    await expect(page.locator("#hearts .heart-row")).toHaveCount(3);
  }
  expect(await heartsOf(page)).toEqual(before);
});

for (const count of [0, 1, 100]) {
  test(`${count}件の一覧が崩れない`, async ({ page }, testInfo) => {
    await freshStart(page);
    await page.evaluate(async (count) => {
      const g = await (await fetch("data/graph.json")).json();
      const pick = g.nodes.filter((n) => n.rooms && n.rooms.length).slice(0, count);
      localStorage.setItem("hearts", JSON.stringify(pick.map((n) => ({ id: n.id, name: n.name, ja: n.ja || "" }))));
    }, count);
    await page.reload(); // 保存したハートを読み直す
    await openRoom(page, "#/room/rock/");
    await press(page, testInfo, page.locator("#hearts-open"));
    await expect(page.locator("#hearts .heart-row")).toHaveCount(count);
    const box = await page.evaluate(() => {
      const r = document.getElementById("hearts").getBoundingClientRect();
      const list = document.getElementById("hearts-list");
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, w: innerWidth, h: innerHeight,
        sw: document.documentElement.scrollWidth, listScroll: list.scrollHeight > list.clientHeight };
    });
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(box.w);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.bottom).toBeLessThanOrEqual(box.h);
    expect(box.sw, "横にはみ出していない").toBeLessThanOrEqual(box.w + 1);
    if (count === 100) expect(box.listScroll, "100件は一覧の中でスクロールする").toBe(true);
    // 書き出し・読み込みのボタンが画面の中にある
    await expect(page.locator("#hearts-export")).toBeInViewport();
    await expect(page.locator("#hearts-import")).toBeInViewport();
    await shot(page, testInfo, `ハート_一覧_${count}件`);
  });
}

test("localStorage が使えなくても、黒板は今までどおり動く", async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    const deny = () => { throw new DOMException("denied", "SecurityError"); };
    for (const k of ["getItem", "setItem", "removeItem", "clear", "key"]) Storage.prototype[k] = deny;
  });
  await openRoom(page, "#/room/rock/");
  const p = await findPerson(page);
  expect(p).not.toBeNull();
  // 人を選べる
  if (isMobile(testInfo)) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y);
  await expect(page.locator("#sides")).toBeVisible();
  // ハートも付け外しはでき（保存はされない）、止まらない
  await page.waitForTimeout(1500);
  // 左右の列が出ているとほかの人が隠れることがあるので、そのときは選んだ人（真ん中の人）で
  const q = (await findPerson(page)) || (await faceOf(page, await page.evaluate(() => document.querySelector("#nodes g.node.center").dataset.id)));
  await openMenu(page, testInfo, q);
  await press(page, testInfo, page.locator("#node-menu .heart-toggle"));
  await expect(markOf(page, q.id)).toHaveCount(1);
  await press(page, testInfo, page.locator("#hearts-open"));
  await expect(page.locator("#hearts .heart-row")).toHaveCount(1);
});
