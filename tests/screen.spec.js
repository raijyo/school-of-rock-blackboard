// 黒板アプリの画面の自動確認（スマホ: 360×740・タッチ、PC: 1280×800・マウス）
// どれも今の仕様をそのまま確かめるもので、仕様は変えない。
// スクリーンショットは tests/screens/<スマホ|PC>/ に残し、GitHub Actions の artifact にする。
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const isMobile = (testInfo) => testInfo.project.name === "スマホ";

// ---------------------------------------------------------------- 共通の道具

// JavaScript のエラーを集める。テストの最後に 0 件であることを確かめる
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  // 前のテストの記録（最後に開いた教室、向き、地域など）を持ち越さない
  await page.addInitScript(() => { try { localStorage.clear(); } catch (_) { /* 使えなくてもよい */ } });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

async function shot(page, testInfo, name) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: path.join(dir, `${name}.png`) });
}

async function noSideOverflow(page) {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  expect(o.sw, "横にはみ出していない").toBeLessThanOrEqual(o.w + 1);
}

// 黒板の教室を開き、人が描かれるまで待つ
async function openRoom(page, hash) {
  await page.goto(`index.html${hash}`);
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => page.locator("#nodes g.node:not(.hidden)").count(), { timeout: 30_000 }).toBeGreaterThan(3);
  // 入ったときのカメラの動きが落ち着くまで
  await page.waitForTimeout(1200);
}

const view = (page) => page.evaluate(() => {
  const t = document.getElementById("viewport").getAttribute("transform") || "";
  const m = t.match(/translate\(([-\d.e]+),\s*([-\d.e]+)\)\s*scale\(([-\d.e]+)\)/);
  return m ? { x: +m[1], y: +m[2], k: +m[3] } : null;
});

// 黒板の上で、ほかの部品に隠れていない人を1人選ぶ（真ん中の人と、選んでいる人は除く）
async function findPerson(page, { exclude = [] } = {}) {
  return page.evaluate((exclude) => {
    const board = document.getElementById("board").getBoundingClientRect();
    const center = decodeURIComponent((location.hash.match(/\/room\/[^/]+\/(.*)$/) || [])[1] || "");
    const cx = board.left + board.width / 2, cy = board.top + board.height / 2;
    const list = [];
    for (const g of document.querySelectorAll("#nodes g.node:not(.hidden)")) {
      const id = g.dataset.id;
      if (id === center || g.classList.contains("center") || exclude.includes(id) || g.classList.contains("selected")) continue;
      const ring = g.querySelector("circle.ring");
      if (!ring) continue;
      const r = ring.getBoundingClientRect();
      const x = r.left + r.width / 2, y = r.top + r.height / 2;
      // 端の部品（上のバー・ズーム・列）に隠れないよう、黒板の内側だけ
      if (x < board.left + 70 || x > board.right - 70 || y < board.top + 90 || y > board.bottom - 110) continue;
      const hit = document.elementFromPoint(x, y);
      if (!hit || hit.closest(".node") !== g) continue;
      list.push({ id, x, y, d: Math.hypot(x - cx, y - cy) });
    }
    // 真ん中から少し離れた人（真ん中へ来たかが分かるように）
    list.sort((a, b) => Math.abs(a.d - 140) - Math.abs(b.d - 140));
    return list[0] || null;
  }, exclude);
}

// 黒板の何もないところ（人に当たらず、ほかの部品もない場所）
async function findEmpty(page) {
  return page.evaluate(() => {
    const board = document.getElementById("board").getBoundingClientRect();
    // 人が増えて黒板が混んでも見つかるように、少し広く探す（2026-12-30 の更新でロックの教室の人が増えた）
    for (let fy = 0.2; fy <= 0.85; fy += 0.025) {
      for (let fx = 0.08; fx <= 0.92; fx += 0.025) {
        const x = board.left + board.width * fx, y = board.top + board.height * fy;
        const hit = document.elementFromPoint(x, y);
        if (!hit || !hit.closest("#board") || hit.closest(".node")) continue;
        // まわり 30px にも人がいないところ
        let near = false;
        for (const [dx, dy] of [[-30, 0], [30, 0], [0, -30], [0, 30]]) {
          const h = document.elementFromPoint(x + dx, y + dy);
          if (h && h.closest(".node")) near = true;
        }
        if (!near) return { x, y };
      }
    }
    return null;
  });
}

// スマホの指の操作は、Chrome の DevTools の命令で本物のタッチとして送る
async function touchSession(page) {
  return page.context().newCDPSession(page);
}
async function touch(cdp, type, points) {
  await cdp.send("Input.dispatchTouchEvent", {
    type,
    touchPoints: points.map((p, i) => ({ x: Math.round(p.x), y: Math.round(p.y), id: i, radiusX: 2, radiusY: 2, force: 1 })),
  });
}
async function swipe(page, cdp, from, to, steps = 12) {
  await touch(cdp, "touchStart", [from]);
  for (let i = 1; i <= steps; i++) {
    await touch(cdp, "touchMove", [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }]);
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(120); // 指を止めてから離す（慣性で流れないように）
  await touch(cdp, "touchEnd", []);
}

async function tapAt(page, testInfo, p) {
  if (isMobile(testInfo)) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
}

// 人をタップして、その人が真ん中に来て、左右の列が出るまで
async function selectPerson(page, testInfo) {
  const p = await findPerson(page);
  expect(p, "タップできる人が見つかる").not.toBeNull();
  await tapAt(page, testInfo, p);
  await expect.poll(() => page.evaluate(() => decodeURIComponent(location.hash)), { timeout: 10_000 }).toContain(p.id);
  await expect(page.locator("#sides")).toBeVisible();
  await expect(page.locator("#sides .side.in .side-h")).toContainText("影響を受けた");
  await expect(page.locator("#sides .side.out .side-h")).toContainText("影響を与えた");
  return p;
}

// ---------------------------------------------------------------- 廊下と教室が開く

test("廊下が開く", async ({ page }, testInfo) => {
  await page.goto("index.html#/");
  await expect(page.locator("#school")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#school-canvas")).toBeVisible();
  // 名札（教室のドア）が出ている
  await expect.poll(() => page.locator("#school-overlay .plate-label").count()).toBeGreaterThan(5);
  await page.waitForTimeout(500);
  await noSideOverflow(page);
  await shot(page, testInfo, "廊下");
});

for (const [name, hash] of [["ロック", "#/room/rock/"], ["クラシック", "#/room/classical/"], ["日本のロック", "#/jp/room/rock/"]]) {
  test(`${name}の教室が開いて人が表示される`, async ({ page }, testInfo) => {
    await openRoom(page, hash);
    await expect(page.locator("#room-title")).toContainText(name === "日本のロック" ? "日本のロックの教室" : `${name}の教室`);
    await noSideOverflow(page);
    await shot(page, testInfo, `教室_${name}`);
  });
}

// ---------------------------------------------------------------- 選ぶ・外す

test("人をタップすると真ん中に来て、左右に影響の列が出る", async ({ page }, testInfo) => {
  await openRoom(page, "#/room/rock/");
  const p = await selectPerson(page, testInfo);
  // カメラがその人へ動き終わるまで待ってから、位置を確かめる
  await page.waitForTimeout(1500);
  const pos = await page.evaluate((id) => {
    const g = [...document.querySelectorAll("#nodes g.node")].find((n) => n.dataset.id === id);
    const r = g.querySelector("circle.ring").getBoundingClientRect();
    const b = document.getElementById("board").getBoundingClientRect();
    return { dx: (r.left + r.width / 2 - (b.left + b.width / 2)) / b.width, dy: (r.top + r.height / 2 - (b.top + b.height / 2)) / b.height, sel: g.classList.contains("selected") };
  }, p.id);
  expect(pos.sel, "選んだ人に印が付く").toBe(true);
  // ズームの部品をしまうようになり（指示書 003）、顔を隠さない空きの場所の選び方が少し変わったので、横は 0.25 まで
  expect(Math.abs(pos.dx), "横の真ん中に来る").toBeLessThan(0.25);
  expect(Math.abs(pos.dy), "縦の真ん中に来る").toBeLessThan(0.25);
  await noSideOverflow(page);
  await shot(page, testInfo, "人を選んだとき");
});

test("何もないところをタップすると、選択が外れて列が消える", async ({ page }, testInfo) => {
  await openRoom(page, "#/room/rock/");
  await selectPerson(page, testInfo);
  await page.waitForTimeout(1500);
  const e = await findEmpty(page);
  expect(e, "何もない場所が見つかる").not.toBeNull();
  await tapAt(page, testInfo, e);
  await expect(page.locator("#sides")).toBeHidden();
  await expect(page.locator("#nodes g.node.selected")).toHaveCount(0);
});

test("黒板を動かすと、列がしまわれる", async ({ page }, testInfo) => {
  await openRoom(page, "#/room/rock/");
  await selectPerson(page, testInfo);
  await page.waitForTimeout(1500);
  const e = await findEmpty(page);
  if (isMobile(testInfo)) {
    const cdp = await touchSession(page);
    await swipe(page, cdp, e, { x: e.x, y: e.y - 120 });
  } else {
    await page.mouse.move(e.x, e.y);
    await page.mouse.down();
    await page.mouse.move(e.x + 120, e.y, { steps: 10 });
    await page.mouse.up();
  }
  await expect(page.locator("#sides")).toBeHidden();
});

// ---------------------------------------------------------------- スマホだけ

test.describe("スマホの指の操作", () => {
  test.beforeEach(({}, testInfo) => test.skip(!isMobile(testInfo), "スマホだけ"));

  test("1本指の縦スワイプで黒板が動く", async ({ page }) => {
    await openRoom(page, "#/room/rock/");
    const b = await page.locator("#board").boundingBox();
    const v0 = await view(page);
    const from = { x: b.x + b.width / 2, y: b.y + b.height * 0.65 };
    const cdp = await touchSession(page);
    await swipe(page, cdp, from, { x: from.x, y: from.y - 200 });
    const v1 = await view(page);
    // 縦の画面では年代が縦に並ぶので、上下のどちらかに大きく動いていればよい
    expect(Math.hypot(v1.x - v0.x, v1.y - v0.y), "黒板が動いた量（px）").toBeGreaterThan(80);
    expect(v1.k, "縦スワイプでは倍率は変わらない").toBeCloseTo(v0.k, 5);
  });

  test("2本指のピンチで拡大・縮小する", async ({ page }) => {
    await openRoom(page, "#/room/rock/");
    const b = await page.locator("#board").boundingBox();
    const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    const cdp = await touchSession(page);
    const pinch = async (d0, d1) => {
      await touch(cdp, "touchStart", [{ x: c.x - d0, y: c.y }, { x: c.x + d0, y: c.y }]);
      for (let i = 1; i <= 10; i++) {
        const d = d0 + ((d1 - d0) * i) / 10;
        await touch(cdp, "touchMove", [{ x: c.x - d, y: c.y }, { x: c.x + d, y: c.y }]);
        await page.waitForTimeout(16);
      }
      await touch(cdp, "touchEnd", []);
      await page.waitForTimeout(300);
    };
    const k0 = (await view(page)).k;
    await pinch(40, 120); // 広げる
    const k1 = (await view(page)).k;
    expect(k1, "広げると拡大").toBeGreaterThan(k0 * 1.5);
    await pinch(120, 40); // つまむ
    const k2 = (await view(page)).k;
    expect(k2, "つまむと縮小").toBeLessThan(k1 / 1.5);
  });

  test("0.5秒の長押しでメニューが出る", async ({ page }, testInfo) => {
    await openRoom(page, "#/room/rock/");
    const p = await findPerson(page);
    expect(p).not.toBeNull();
    const cdp = await touchSession(page);
    await touch(cdp, "touchStart", [p]);
    await page.waitForTimeout(800);
    await expect(page.locator("#node-menu")).toBeVisible();
    await touch(cdp, "touchEnd", []);
    await expect(page.locator("#node-menu")).toContainText("解説");
    await shot(page, testInfo, "長押しのメニュー");
  });
});

// ---------------------------------------------------------------- PC だけ

test.describe("PC のマウスの操作", () => {
  test.beforeEach(({}, testInfo) => test.skip(isMobile(testInfo), "PC だけ"));

  test("人の写真の上からでも、マウスのドラッグで黒板が動く", async ({ page }) => {
    await openRoom(page, "#/room/rock/");
    const p = await findPerson(page);
    expect(p).not.toBeNull();
    const v0 = await view(page);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.move(p.x + 220, p.y + 60, { steps: 15 });
    await page.waitForTimeout(120);
    await page.mouse.up();
    const v1 = await view(page);
    expect(v1.x - v0.x, "横に動いた量（px）").toBeGreaterThan(150);
    expect(v1.y - v0.y, "縦に動いた量（px）").toBeGreaterThan(30);
  });

  test("ホイールで拡大・縮小する", async ({ page }) => {
    await openRoom(page, "#/room/rock/");
    const b = await page.locator("#board").boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    const k0 = (await view(page)).k;
    await page.mouse.wheel(0, -400);
    await expect.poll(async () => (await view(page)).k).toBeGreaterThan(k0 * 1.1);
    const k1 = (await view(page)).k;
    await page.mouse.wheel(0, 400);
    await page.mouse.wheel(0, 400);
    await expect.poll(async () => (await view(page)).k).toBeLessThan(k1 / 1.1);
  });

  test("右クリックでメニューが出る", async ({ page }, testInfo) => {
    await openRoom(page, "#/room/rock/");
    const p = await findPerson(page);
    expect(p).not.toBeNull();
    await page.mouse.click(p.x, p.y, { button: "right" });
    await expect(page.locator("#node-menu")).toBeVisible();
    await expect(page.locator("#node-menu")).toContainText("解説");
    await shot(page, testInfo, "右クリックのメニュー");
  });
});

// ---------------------------------------------------------------- 検索

test("検索窓で「Queen」を探すと、その人へ移る", async ({ page }, testInfo) => {
  await openRoom(page, "#/room/rock/");
  const input = page.locator("#search-input");
  await input.click();
  await input.fill("Queen");
  await input.press("Enter");
  await expect(page).toHaveTitle(/— Queen$/, { timeout: 10_000 });
  await expect(page.locator("#search-input")).toHaveValue("");
  await page.waitForTimeout(1200);
  await shot(page, testInfo, "検索_Queen");
});
