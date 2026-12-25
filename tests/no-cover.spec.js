// 指示書 017: 人を選んだあとに出るもの（左右の列・長押しのメニュー・解説）が、その人の顔と名前を隠さない
// 選んだ人の「顔（写真の丸）と名前」の四角と、出ている部品の四角を比べる。
// 画面の大きさ: スマホは 360×740・412×915・横向き 740×360、PC は 1280×800
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const isMobile = (testInfo) => testInfo.project.name === "スマホ";
const SIZES = { スマホ: [[360, 740], [412, 915], [740, 360]], PC: [[1280, 800]] };

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  page.on("console", (m) => { if (m.text().startsWith("重なり")) console.log(`[${testInfo.title}] ${m.text()}`); });
  await page.addInitScript(() => { try { localStorage.clear(); } catch (_) { /* 使えなくてもよい */ } });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

async function shot(page, testInfo, name) {
  const dir = path.join(__dirname, "screens", "017");
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `${name}.png`), scale: "css" });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}

async function openRoom(page, hash) {
  await page.goto("about:blank"); // 同じ URL への goto は開き直さないため
  await page.goto(`index.html${hash}`);
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => page.locator("#nodes g.node:not(.hidden)").count(), { timeout: 30_000 }).toBeGreaterThan(3);
  await page.waitForTimeout(1200);
}

// その人の顔の真ん中（ほかの部品に隠れていなければ）
const facePoint = (page, id) => page.evaluate((id) => {
  const g = [...document.querySelectorAll("#nodes g.node")].find((x) => x.dataset.id === id);
  const ring = g && g.querySelector("circle.ring");
  if (!ring) return null;
  const r = ring.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  const hit = document.elementFromPoint(x, y);
  return hit && hit.closest("g.node") === g ? { x, y } : null;
}, id);

// 選んだ人の顔と名前の四角に重なっている部品の名前（重なりがなければ空）
const covering = (page, id) => page.evaluate((id) => {
  const g = [...document.querySelectorAll("#nodes g.node")].find((x) => x.dataset.id === id);
  if (!g || g.classList.contains("hidden")) return ["その人が黒板に出ていない"];
  const rs = [g.querySelector("circle.ring"), g.querySelector("text.name")].filter(Boolean).map((e) => e.getBoundingClientRect());
  const box = { left: Math.min(...rs.map((r) => r.left)), right: Math.max(...rs.map((r) => r.right)),
    top: Math.min(...rs.map((r) => r.top)), bottom: Math.max(...rs.map((r) => r.bottom)) };
  const bad = [];
  const board = document.getElementById("board").getBoundingClientRect();
  if (box.left < board.left - 1 || box.right > board.right + 1 || box.top < board.top - 1 || box.bottom > board.bottom + 1) bad.push("黒板の外");
  const parts = { 上の帯: "#classroom .bar", 線の種類: "#legend", ズーム: ".zoom", 足あと: "#trail", 下の帯: ".scale",
    左右の列: "#sides .side", メニュー: "#node-menu", 解説: "#panel" };
  for (const [name, sel] of Object.entries(parts)) {
    for (const e of document.querySelectorAll(sel)) {
      if (e.hidden || e.closest("[hidden]") || getComputedStyle(e).display === "none" || getComputedStyle(e).visibility === "hidden") continue;
      const r = e.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      if (r.right > box.left && r.left < box.right && r.bottom > box.top && r.top < box.bottom) bad.push(name);
      if (r.right > box.left && r.left < box.right && r.bottom > box.top && r.top < box.bottom) console.log(`重なり ${name} ${JSON.stringify([r.left, r.top, r.right, r.bottom].map(Math.round))} 顔と名前 ${JSON.stringify([box.left, box.top, box.right, box.bottom].map(Math.round))} 黒板 ${JSON.stringify([board.left, board.top, board.right, board.bottom].map(Math.round))}`);
    }
  }
  return bad;
}, id);

async function tap(page, testInfo, p) {
  if (isMobile(testInfo)) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
}
async function longPress(page, testInfo, p, label = "") {
  console.log(`長押し ${label} ${JSON.stringify(p)}`);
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
// 動きが止まるまで待つ（押したあと、黒板がその人へ動く。確認の機械が遅いと700ミリ秒では止まりきらないため、
// 黒板の中の人の位置が2回続けて変わらなくなるまで、最長5秒待つ）
async function settle(page) {
  await page.waitForTimeout(400);
  const pos = () => page.evaluate(() => {
    const n = document.getElementById("nodes");
    const r = n ? n.getBoundingClientRect() : { left: 0, top: 0, width: 0 };
    const sel = document.querySelector("#nodes g.node.selected circle.ring, #nodes g.node.center circle.ring");
    const q = sel ? sel.getBoundingClientRect() : { left: 0, top: 0 };
    return [r.left, r.top, r.width, q.left, q.top].map((v) => Math.round(v)).join(",");
  });
  let last = await pos(), same = 0;
  for (let i = 0; i < 25 && same < 2; i++) {
    await page.waitForTimeout(200);
    const now = await pos();
    same = now === last ? same + 1 : 0;
    last = now;
  }
}
const selectedId = (page) => page.evaluate(() => (document.querySelector("#nodes g.node.selected") || {}).dataset?.id || null);

// 黒板に出ている人のうち、顔を押せる人を、上・下・左・右の端とよその教室から1人ずつ
const edgePeople = (page) => page.evaluate(() => {
  const board = document.getElementById("board").getBoundingClientRect();
  const list = [];
  for (const g of document.querySelectorAll("#nodes g.node:not(.hidden)")) {
    if (g.classList.contains("center")) continue;
    const ring = g.querySelector("circle.ring");
    const r = ring.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    // 顔の丸が黒板の中に全部見えている人だけ（画面の縁で半分切れている人は押さない）
    if (r.left < board.left || r.right > board.right || r.top < board.top || r.bottom > board.bottom) continue;
    const hit = document.elementFromPoint(x, y);
    if (!hit || hit.closest("g.node") !== g) continue;
    list.push({ id: g.dataset.id, x, y, door: g.classList.contains("door") });
  }
  const by = (f) => [...list].sort(f)[0];
  const out = { 上の端: by((a, b) => a.y - b.y), 下の端: by((a, b) => b.y - a.y), 左の端: by((a, b) => a.x - b.x), 右の端: by((a, b) => b.x - a.x) };
  const door = list.find((p) => p.door);
  if (door) out["よその教室"] = door;
  return out;
});

// 黒板の真ん中にした人で: タップ（左右の列）→ 長押し（メニュー）→ 解説
async function checkCenter(page, testInfo, id, label, tag) {
  await openRoom(page, `#/room/rock/${encodeURIComponent(id)}`);
  let p = await facePoint(page, id);
  expect(p, `${label}の顔を押せる`).not.toBeNull();
  await tap(page, testInfo, p);
  await expect(page.locator("#sides")).toBeVisible();
  await settle(page);
  expect(await covering(page, id), `${label}: タップ（左右の列）`).toEqual([]);
  if (tag) await shot(page, testInfo, `017_後_${tag}_タップ`);
  p = await facePoint(page, id);
  expect(p, `${label}の顔を押せる（列が出たあと）`).not.toBeNull();
  await longPress(page, testInfo, p);
  await settle(page);
  expect(await covering(page, id), `${label}: 長押し（メニュー）`).toEqual([]);
  if (tag) await shot(page, testInfo, `017_後_${tag}_長押し`);
  await press(page, testInfo, page.locator("#node-menu .nm-btn", { hasText: "解説" }));
  await expect(page.locator("#panel")).toBeVisible();
  await settle(page);
  expect(await covering(page, id), `${label}: 解説`).toEqual([]);
  if (tag) await shot(page, testInfo, `017_後_${tag}_解説`);
}

const ROCK = {};
async function rockPeople(page) {
  if (ROCK.list) return ROCK.list;
  const g = await page.evaluate(() => fetch("data/graph.json").then((r) => r.json()));
<<<<<<< HEAD
  const rock = g.nodes.filter((n) => (n.rooms || []).includes("rock") && n.since && !n.music_only); // 音楽室だけの人は教室に出ない（指示書 010）
=======
  const rock = g.nodes.filter((n) => !n.music_only && (n.rooms || []).includes("rock") && n.since); // 音楽室だけの人は、教室の黒板にいない
>>>>>>> origin/main
  rock.sort((a, b) => a.since - b.since || (b.pop || 0) - (a.pop || 0));
  const byName = (name) => rock.find((n) => n.name === name);
  ROCK.list = [
    ["The Beatles", byName("The Beatles")],
    ["Creedence Clearwater Revival", byName("Creedence Clearwater Revival")],
    ["Red Hot Chili Peppers", byName("Red Hot Chili Peppers")],
    ["年表のいちばん上の人", rock[0]],
    ["年表のいちばん下の人", rock[rock.length - 1]],
  ].filter(([, n]) => n).map(([label, n]) => ({ label, id: n.id, name: n.name }));
  return ROCK.list;
}

for (const project of ["スマホ", "PC"]) {
  for (const [w, hgt] of SIZES[project]) {
    const size = `${w}×${hgt}`;
    test.describe(`${project} ${size}`, () => {
      test.beforeEach(async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== project, `${project}だけ`);
        await page.setViewportSize({ width: w, height: hgt });
      });

      for (let i = 0; i < 5; i++) {
        test(`真ん中の人 ${i + 1}: タップ・長押し・解説で顔と名前が隠れない`, async ({ page }, testInfo) => {
          await page.goto("index.html#/room/rock/");
          const list = await rockPeople(page);
          test.skip(!list[i], "その人がいない");
          const tag = i === 0 ? `${project}_${size}` : null;
          await checkCenter(page, testInfo, list[i].id, `${list[i].label}（${list[i].name}）`, tag);
          if (i === 0 && isMobile(testInfo) && w < 700) {
            // 解説の頭の名前が1文字で切れていない
            const nameW = await page.locator("#panel .peek-head .pk-name").evaluate((e) => e.clientWidth);
            expect(nameW, "解説の頭の名前の幅（px）").toBeGreaterThan(100);
          }
        });
      }

      test("端の人とよその教室の人: 長押し・解説・タップで顔と名前が隠れない", async ({ page }, testInfo) => {
        test.setTimeout(120_000);
        await openRoom(page, "#/room/rock/");
        const edges = await edgePeople(page);
        const names = Object.keys(edges);
        expect(names.length, "端の人が見つかる").toBeGreaterThanOrEqual(4);
        for (const label of names) {
          await openRoom(page, "#/room/rock/");
          const p0 = (await edgePeople(page))[label];
          if (!p0) continue;
          const id = p0.id;
          await longPress(page, testInfo, p0, `${size} ${label}`);
          await settle(page);
          expect(await covering(page, id), `${label}: 長押し（メニュー）`).toEqual([]);
          await press(page, testInfo, page.locator("#node-menu .nm-btn", { hasText: "解説" }));
          await expect(page.locator("#panel")).toBeVisible();
          await settle(page);
          expect(await covering(page, id), `${label}: 解説`).toEqual([]);
          // タップ: その人が黒板の真ん中になり（よその教室の人はその教室へ）、左右の列が出る
          await page.locator("#panel-close").click();
          await openRoom(page, "#/room/rock/");
          const p1 = (await edgePeople(page))[label];
          if (!p1) continue;
          await tap(page, testInfo, p1);
          await expect.poll(() => page.evaluate(() => decodeURIComponent(location.hash)), { timeout: 10_000 }).toContain(p1.id);
          await expect(page.locator("#sides")).toBeVisible();
          await page.waitForTimeout(1300);
          const sel = await selectedId(page);
          expect(sel, `${label}: 選ばれている`).toBe(p1.id);
          expect(await covering(page, p1.id), `${label}: タップ（左右の列）`).toEqual([]);
          if (label === "よその教室") await shot(page, testInfo, `017_後_${project}_${size}_よその教室`);
        }
      });
    });
  }
}
