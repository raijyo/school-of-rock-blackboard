// 指示書 092 の確認: 深い解説を並べた「図書室」。スマホ（360×740・タッチ）と PC（1280×800・マウス）で動かす
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const { enterByMap } = require("./school-helpers");
const fs = require("fs");
const path = require("path");

const INDEX = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "stories", "index.json"), "utf8")).people;
const KEYS = Object.keys(INDEX).filter((k) => INDEX[k] && INDEX[k].title);

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("lib.test")) { localStorage.clear(); sessionStorage.setItem("lib.test", "1"); }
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
const scene = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene);
const lib = (page) => page.evaluate(() => window.Library && window.Library._state());
async function openLib(page, hash = "#/library/") {
  await page.goto(`index.html${hash}`);
  await expect(page.locator("#library")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#library .lib-book").first()).toBeAttached({ timeout: 20_000 });
}

test("図書室（092）: 索引にある人が全員、世界と日本を合わせて、どこかの棚に1回だけ出る", async ({ page }, testInfo) => {
  await openLib(page, "#/library/");
  const w = await lib(page);
  await shot(page, testInfo, "092_図書室");
  await openLib(page, "#/jp/library/");
  const j = await lib(page);
  await shot(page, testInfo, "092_図書室_日本");
  const all = [...w.shelves, ...j.shelves].flatMap((s) => s.keys);
  console.log(`LIB092 世界 ${w.shelves.length}段 ${w.shelves.reduce((n, s) => n + s.keys.length, 0)}冊 / 日本 ${j.shelves.length}段 ${j.shelves.reduce((n, s) => n + s.keys.length, 0)}冊 / 索引 ${KEYS.length}人`);
  const count = new Map();
  for (const k of all) count.set(k, (count.get(k) || 0) + 1);
  expect(KEYS.filter((k) => !count.has(k)), "棚にいない人").toEqual([]);
  expect([...count].filter(([, n]) => n > 1).map(([k]) => k), "2回出る人").toEqual([]);
  expect(all.filter((k) => !KEYS.includes(k)), "索引にない本").toEqual([]);
  // 背表紙は指で押せる幅（44px 以上）。名前が縦に書いてある
  const narrow = await page.evaluate(() => [...document.querySelectorAll("#library .lib-shelf:not([hidden]) .lib-book")].filter((b) => b.getBoundingClientRect().width < 44).length);
  expect(narrow, "44px より細い背表紙").toBe(0);
  expect(await page.locator("#library .lib-book").first().evaluate((b) => getComputedStyle(b).writingMode)).toBe("vertical-rl");
});

test("図書室（092）: 廊下のドア・全体マップ・住所の3つから入れて、戻ると図書室のドアの前に立つ", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  // 全体マップから
  await enterByMap(page, page.locator('.school-map .map-room.special[data-special="library"]'));
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 20_000 }).toBe("#/library/");
  await expect(page.locator("#library")).toBeVisible();
  const atDoor = async () => {
    await expect.poll(() => scene(page), { timeout: 15_000 }).toBe("corridor");
    const d = await page.evaluate(() => window.School._debug());
    const sp = d.specials.find((x) => x.id === "library");
    return Math.abs(d.me.x - sp.x);
  };
  await page.locator("#library .lib-back").click();
  expect(await atDoor(), "図書室のドアの前").toBeLessThan(40);
  // 廊下のドアの名札から
  const d = await page.evaluate(() => window.School._debug());
  const sp = d.specials.find((x) => x.id === "library");
  await page.evaluate((x) => window.School._look(x), sp.x);
  await page.waitForTimeout(300);
  await shot(page, testInfo, "092_廊下のドア");
  await page.locator('.plate-label.special[data-special="library"]').click();
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 20_000 }).toBe("#/library/");
  await page.locator("#library .lib-back").click();
  expect(await atDoor()).toBeLessThan(40);
  // 住所の直接指定から（日本の学校も）
  await openLib(page, "#/jp/library/");
  expect((await lib(page)).ed).toBe("jp");
  await page.locator("#library .lib-back").click();
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 15_000 }).toBe("#/jp/");
  expect(await atDoor()).toBeLessThan(40);
});

test("図書室（092）: 本を選んで読み、閉じると同じ棚の同じ所に戻る。読んだ印が付き、再読み込みしても残る", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await openLib(page);
  const s = await lib(page);
  // 本がいちばん多い段の、まん中あたりの1冊
  const i = s.shelves.reduce((b, x, k) => (x.keys.length > s.shelves[b].keys.length ? k : b), 0);
  if (!(await page.locator("#library .lib-nav").isHidden())) { for (let k = 0; k < i; k++) await page.locator("#library .lib-next").click(); }
  const key = s.shelves[i].keys[Math.floor(s.shelves[i].keys.length / 2)];
  const book = page.locator(`#library .lib-book[data-k="${key}"]`);
  await book.scrollIntoViewIfNeeded();
  const before = await page.evaluate((k) => { const b = document.querySelector(`#library .lib-book[data-k="${k}"]`); return { left: b.parentElement.scrollLeft, y: window.scrollY }; }, key);
  await book.click();
  await expect(page.locator("#library .lib-cover")).toBeVisible();
  await expect(page.locator("#library .lib-ctitle")).toHaveText(INDEX[key].title);
  await shot(page, testInfo, "092_表紙");
  // 表紙は画面の中に収まり、中の物が重ならない
  const cv = await page.evaluate(() => {
    const c = document.querySelector("#library .lib-card").getBoundingClientRect();
    const parts = [...document.querySelectorAll("#library .lib-card > :not(.lib-x):not(.lib-who), #library .lib-card .lib-who > *, #library .lib-card .lib-x")].map((e) => { const r = e.getBoundingClientRect(); return { c: e.className, x: r.left, y: r.top, r: r.right, b: r.bottom }; });
    const over = [];
    for (let a = 0; a < parts.length; a++) for (let b = a + 1; b < parts.length; b++) { const p = parts[a], q = parts[b]; if (p.x < q.r - 1 && q.x < p.r - 1 && p.y < q.b - 1 && q.y < p.b - 1) over.push(`${p.c}|${q.c}`); }
    return { inside: c.left >= 0 && c.top >= 0 && c.right <= innerWidth && c.bottom <= innerHeight, over };
  });
  expect(cv.inside, "表紙は画面の中").toBe(true);
  expect(cv.over, "表紙の中で重なる物").toEqual([]);
  await page.locator("#library .lib-read").click();
  await expect.poll(() => page.evaluate(() => decodeURIComponent(location.hash))).toBe(`#/deep/${key}`);
  await expect(page.locator("#deep")).toBeVisible();
  await expect(page.locator("#deep .deep-article")).not.toContainText("読み込み中", { timeout: 15_000 });
  // 最後まで送ると「読んだ」になる
  await page.evaluate(() => { const sc = document.querySelector("#deep .deep-scroll"); sc.scrollTop = sc.scrollHeight; sc.dispatchEvent(new Event("scroll")); });
  await page.waitForTimeout(800);
  await expect.poll(() => page.evaluate(() => { try { const v = JSON.parse(localStorage.getItem("school.read") || "{}"); return Object.values(v.people || {}).some((x) => x.deep); } catch (_) { return false; } }), { timeout: 15_000 }).toBe(true);
  // 閉じると図書室の同じ所
  await page.locator("#deep .deep-close, #deep .pop-x").first().click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe("#/library/");
  await expect(page.locator("#library")).toBeVisible();
  await expect(page.locator("#deep")).toBeHidden();
  const after = await page.evaluate((k) => { const b = document.querySelector(`#library .lib-book[data-k="${k}"]`); const r = b.getBoundingClientRect(), p = b.parentElement.getBoundingClientRect(); return { left: b.parentElement.scrollLeft, inRow: r.left >= p.left - 1 && r.right <= p.right + 1, focus: document.activeElement === b, read: b.classList.contains("read"), cur: window.Library._state().cur }; }, key);
  expect(after.cur, "同じ段").toBe(i);
  expect(after.inRow, "選んだ本が見えている").toBe(true);
  expect(Math.abs(after.left - before.left), "横の位置も同じ").toBeLessThan(60);
  expect(after.focus, "選んだ本に戻る").toBe(true);
  expect(after.read, "読んだ印").toBe(true);
  await shot(page, testInfo, "092_読んだ印");
  // 再読み込みしても残る
  await page.reload();
  await expect(page.locator(`#library .lib-book[data-k="${key}"]`)).toHaveClass(/read/, { timeout: 30_000 });
  // 「おまかせで1冊」は、まだ読んでいない本から
  for (let n = 0; n < 5; n++) {
    await page.locator("#library .lib-pick").click();
    await expect(page.locator("#library .lib-cover")).toBeVisible();
    expect((await lib(page)).opened, "読んだ本は選ばない").not.toBe(key);
    await page.locator("#library .lib-x").click();
    await expect(page.locator("#library .lib-cover")).toBeHidden();
  }
});

test("図書室（092）: スマホでは1段ずつ見せ、横になぞって本を送る", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "スマホだけ");
  await openLib(page);
  const s = await lib(page);
  await expect(page.locator("#library .lib-shelf:not([hidden])")).toHaveCount(1);
  await expect(page.locator("#library .lib-nav")).toBeVisible();
  await page.locator("#library .lib-next").click();
  await expect(page.locator("#library .lib-shelf:not([hidden])")).toHaveAttribute("data-room", s.shelves[1].id);
  // いちばん本の多い段でなぞる
  const i = s.shelves.reduce((b, x, k) => (x.keys.length > s.shelves[b].keys.length ? k : b), 0);
  await page.evaluate((k) => { const want = k; const L = window.Library; while (L._state().cur < want) document.querySelector("#library .lib-next").click(); while (L._state().cur > want) document.querySelector("#library .lib-prev").click(); }, i);
  const row = page.locator("#library .lib-shelf:not([hidden]) .lib-row");
  const box = await row.boundingBox();
  const left0 = await row.evaluate((r) => r.scrollLeft);
  const cdp = await page.context().newCDPSession(page);
  // 指で右から左へなぞる（タッチの押す・動かす・離すを順に送る）
  const x0 = Math.round(box.x + box.width * 0.85), y = Math.round(box.y + box.height / 2);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y }] });
  for (let k = 1; k <= 12; k++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 - k * 20, y }] }); await page.waitForTimeout(16); }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(600);
  console.log(`LIB092 なぞった: ${JSON.stringify(await row.evaluate((r) => ({ left: r.scrollLeft, sw: r.scrollWidth, cw: r.clientWidth })))}`);
  const left1 = await row.evaluate((r) => r.scrollLeft);
  expect(left1 - left0, "横になぞると本が送られる").toBeGreaterThan(80);
  expect(await page.evaluate(() => window.scrollX), "ページは横に動かない").toBe(0);
});

test("図書室（092）: 廊下を開くときは、図書室のファイルも本の索引も読まない", async ({ page }) => {
  const got = [];
  page.on("request", (r) => got.push(r.url()));
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(3000);
  expect(got.filter((u) => /library\.js|stories\/index\.json/.test(u)), "廊下で読んだ図書室のもの").toEqual([]);
  // 図書室に入ると読む
  await page.evaluate(() => { location.hash = "#/library/"; });
  await expect(page.locator("#library .lib-book").first()).toBeAttached({ timeout: 20_000 });
  expect(got.some((u) => /library\.js/.test(u))).toBe(true);
  expect(got.some((u) => /stories\/index\.json/.test(u))).toBe(true);
});

test("図書室（092）: 300冊に増やした仮のデータでも、なぞって動かすのが平均30fps以上", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  // 黒板の人から300人を選び、仮の索引を作る（題と書き出しは仮の文）
  const graph = require("./graph-data").loadGraph();
  const people = {};
  for (const n of graph.nodes.filter((x) => x.rooms && x.rooms.length && !x.jp).slice(0, 300)) people[n.id] = { name: n.name, title: `仮の題 ${n.name}`, lead: "仮の書き出し。", chars: 1500 };
  await page.route("**/data/stories/index.json*", (r) => r.fulfill({ json: { people } }));
  await openLib(page);
  const s = await lib(page);
  const n = s.shelves.reduce((a, x) => a + x.keys.length, 0);
  expect(n, "仮のデータの本").toBeGreaterThanOrEqual(280);
  const i = s.shelves.reduce((b, x, k) => (x.keys.length > s.shelves[b].keys.length ? k : b), 0);
  await page.evaluate((k) => { const L = window.Library; while (L._state().cur < k && !document.querySelector("#library .lib-next").disabled && !document.querySelector("#library .lib-nav").hidden) document.querySelector("#library .lib-next").click(); }, i);
  const sel = testInfo.project.name === "PC" ? `#library .lib-shelf[data-i="${i}"] .lib-row` : "#library .lib-shelf:not([hidden]) .lib-row";
  await page.locator(sel).scrollIntoViewIfNeeded();
  // 2秒のあいだ、毎コマ横へ送り、そのあいだのコマ数を数える
  const r = await page.evaluate((q) => new Promise((ok) => {
    const row = document.querySelector(q);
    let f = 0, dir = 1;
    const t0 = performance.now();
    const step = (t) => {
      f++;
      row.scrollLeft += dir * 24;
      if (row.scrollLeft <= 0 || row.scrollLeft >= row.scrollWidth - row.clientWidth - 1) dir = -dir;
      if (t - t0 < 2000) requestAnimationFrame(step); else ok({ fps: (f * 1000) / (t - t0), books: row.children.length, w: row.scrollWidth });
    };
    requestAnimationFrame(step);
  }), sel);
  console.log(`LIB092 ${testInfo.project.name} 仮の${n}冊（この段 ${r.books}冊、幅 ${r.w}px）: ${r.fps.toFixed(1)}fps`);
  expect(r.fps).toBeGreaterThanOrEqual(30);
});
