// 指示書 100 の確認: 立体の校内マップと日本の棟。スマホ（360×740・タッチ）と PC（1280×800・マウス）で動かす
// 謎解きの物の場所は写さない（写真は、謎解きを始める前の地図だけ。見つけていない場所は模型に出ない）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");
const { slowCPU } = require("./cpu-speed");

test.use({ trace: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("c3")) { localStorage.clear(); sessionStorage.setItem("c3", "1"); }
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({ page }, testInfo) => {
  await page.close().catch(() => {});
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
async function shot(page, testInfo, name, clip) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `${name}.png`), scale: "css", ...(clip ? { clip } : {}) });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());
const c3 = (page) => page.evaluate(() => window.Campus3D && window.Campus3D._state());
async function corridor(page, hash = "#/") {
  await page.goto("about:blank");
  await page.goto(`index.html${hash}`);
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect(page.locator("#mini-map")).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(300);
}
// 右下の小さな地図から開く（開くと模型）
async function openModel(page) {
  if (!(await page.locator("#school-bigmap").isVisible().catch(() => false))) {
    if (await page.locator("#mini-map").isVisible().catch(() => false)) await page.locator("#mini-map").click();
    else await page.evaluate(() => window.School.openMap());
  }
  await expect(page.locator("#school-bigmap")).toBeVisible();
  await expect(page.locator("#school-bigmap")).toHaveAttribute("data-view", "model");
  await expect(page.locator("#school-bigmap .c3-wrap.model")).toBeVisible({ timeout: 15_000 });
  await expect.poll(() => c3(page), { timeout: 10_000 }).toBeTruthy();
}
async function openBuilding(page, id) {
  // ほかの建物が開いているときは、その建物の名札は隠れているので、先に「向きを戻す」で全体に戻す
  const cur = ((await c3(page)) || {}).opened;
  if (cur && cur !== id) {
    await page.locator("#school-bigmap .c3-reset").click();
    await expect.poll(async () => ((await c3(page)) || {}).opened, { timeout: 5000 }).toBe(null);
  }
  await page.locator(`#school-bigmap .c3-bld[data-bld="${id}"]`).click();
  await expect.poll(async () => ((await c3(page)) || {}).opened, { timeout: 5000 }).toBe(id);
  await expect.poll(async () => (((await c3(page)) || {}).prog || {})[id], { timeout: 5000 }).toBe(1);
  await page.waitForTimeout(300);
}
// 開いた建物の名札（四角・字の大きさ）
const roomRects = (page) => page.evaluate(() => [...document.querySelectorAll("#school-bigmap .c3-room")].filter((e) => !e.hidden).map((e) => {
  const r = e.getBoundingClientRect(), f = Math.min(...[...e.querySelectorAll("*"), e].map((x) => parseFloat(getComputedStyle(x).fontSize)));
  return { key: e.dataset.key, text: e.textContent, x: r.left, y: r.top, w: r.width, h: r.height, font: f };
}));
const over = (a, b) => Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 1 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 1;

test("校内マップ（100）: 模型の建物 → 部屋と押して、世界の棟・日本の棟・職員棟のすべての部屋の前に着く。棟をまたぐときも", async ({ browser }, testInfo) => {
  test.setTimeout(420_000);
  // 棟をまたぐ動きは、動きを減らす設定（1秒ほど）で確かめる（すべての部屋を回るため）
  const u = testInfo.project.use;
  const ctx = await browser.newContext({ viewport: u.viewport, hasTouch: u.hasTouch, isMobile: u.isMobile, baseURL: "http://127.0.0.1:8000/", reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => { try { for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1"); } catch (_) { /* よい */ } });
  await corridor(page, "#/");
  const first = await page.evaluate(() => window.School._campus().rooms);
  // 行き先の一覧（準備中の教室と、ホールの物は除く。ホールの物は下の確認で）
  const targets = [];
  for (const b of first) for (const r of b.rooms) if (!r.closed && (r.key.startsWith("room:") || r.key.startsWith("sp:"))) targets.push({ b: b.id, key: r.key });
  expect(targets.filter((x) => x.b === "world").length, "世界の棟の教室").toBeGreaterThanOrEqual(8);
  expect(targets.filter((x) => x.b === "jp").length, "日本の棟の教室").toBeGreaterThanOrEqual(5);
  expect(targets.filter((x) => x.b === "staff").length, "職員棟の部屋").toBeGreaterThanOrEqual(4);
  // 世界 → 日本 → 世界…と、行ったり来たりしながら全部を回る
  const order = [];
  const W = targets.filter((x) => x.b === "world"), J = targets.filter((x) => x.b === "jp"), S2 = targets.filter((x) => x.b === "staff");
  for (let i = 0; i < Math.max(W.length, J.length); i++) { if (W[i]) order.push(W[i]); if (J[i]) order.push(J[i]); }
  order.push(...S2);
  const log = [], tagLog = [];
  // 立つ場所を変えるたびに、全体の模型で、建物の名札と「いまここ」が重ならないかを数える（指示書 102）
  const checkTags = async (where) => {
    await page.waitForTimeout(250);
    const R = await page.evaluate(() => [...document.querySelectorAll("#school-bigmap .c3-tag:not([hidden]) button, #school-bigmap .c3-here:not([hidden])")].map((e) => { const r = e.getBoundingClientRect(); return { key: e.textContent, x: r.left, y: r.top, w: r.width, h: r.height }; }));
    let n = 0;
    for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) if (over(R[i], R[j])) { n++; tagLog.push(`${where}: ${R[i].key} と ${R[j].key}`); }
    return { n, here: R.some((r) => r.key === "いまここ") };
  };
  let hereShown = 0, checked = 0;
  for (const t of order) {
    await openModel(page);
    const ck = await checkTags(`${(await dbg(page)).edition}:${(await dbg(page)).atDoor || "廊下"}`);
    checked++; if (ck.here) hereShown++;
    await openBuilding(page, t.b);
    const ed0 = (await dbg(page)).edition;
    await page.locator(`#school-bigmap .c3-room[data-key="${t.key}"]`).click();
    await expect(page.locator("#school-bigmap")).toBeHidden();
    const id = t.key.split(":")[1];
    const wantEd = t.b === "jp" ? "jp" : t.b === "world" ? "world" : ed0;
    await expect.poll(async () => { const d = await dbg(page); return d && d.scene === "corridor" && d.edition === wantEd && d.atDoor; }, { timeout: 15_000, message: `${t.b} の ${id}` }).toBe(`door-${id}`);
    log.push(`${t.b}:${id}${ed0 !== wantEd ? "（棟をまたぐ）" : ""}`);
  }
  await openModel(page);
  { const ck = await checkTags("最後の部屋"); checked++; if (ck.here) hereShown++; }
  console.log(`C3MAP ${testInfo.project.name} 着いた所 ${log.length}: ${log.join(" ")}`);
  console.log(`C3HERE ${testInfo.project.name} 立った所 ${checked}・「いまここ」の字が出た ${hereShown}・名札の重なり ${tagLog.length}${tagLog.length ? `\n  ${tagLog.join("\n  ")}` : ""}`);
  expect(tagLog, "建物の名札と「いまここ」が重ならない").toEqual([]);
  await ctx.close();
});

test("校内マップ（100）: ホールの物と「この棟へ行く」。今の棟・隣の棟・ホール・職員棟の入り口へ行ける", async ({ page }) => {
  test.setTimeout(120_000);
  await corridor(page, "#/");
  const zone = async () => { const d = await dbg(page); return d.zones.find((z) => d.me.x >= z.a && d.me.x < z.b).id; };
  for (const [b, z] of [["hall", "hall"], ["staff", "staff"], ["world", "class"]]) {
    await openModel(page);
    await openBuilding(page, b);
    await page.locator(`#school-bigmap .c3-go[data-bld="${b}"]`).click();
    await expect(page.locator("#school-bigmap")).toBeHidden();
    await expect.poll(zone, { timeout: 10_000, message: `${b} の入り口` }).toBe(z);
  }
  // 隣の棟の入り口
  await openModel(page);
  await openBuilding(page, "jp");
  await page.locator('#school-bigmap .c3-go[data-bld="jp"]').click();
  await expect.poll(async () => ((await dbg(page)) || {}).edition, { timeout: 20_000 }).toBe("jp");
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 20_000 }).toBe("corridor");
  // ホールの校内News
  await corridor(page, "#/");
  await openModel(page);
  await openBuilding(page, "hall");
  await page.locator('#school-bigmap .c3-room[data-key="go:news"]').click();
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 10_000 }).toContain("/news");
});

test("校内マップ（100）: 開いた建物の部屋の名札は14px以上で、押せる範囲が44px以上、名札どうしが重ならない。全体・回した所・開いた所の絵", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  for (const hash of ["#/", "#/jp/"]) {
    await corridor(page, hash);
    await openModel(page);
    if (hash === "#/") await shot(page, testInfo, "100_全体");
    for (const b of ["world", "jp", "hall", "staff"]) {
      await openBuilding(page, b);
      const R = await roomRects(page);
      const box = await page.locator("#school-bigmap .c3-wrap").boundingBox();
      const extra = await page.evaluate(() => [...document.querySelectorAll("#school-bigmap .c3-tag:not([hidden]) button, #school-bigmap .c3-reset, #school-bigmap .c3-here:not([hidden])")].map((e) => { const r = e.getBoundingClientRect(); return { key: e.className, x: r.left, y: r.top, w: r.width, h: r.height, font: parseFloat(getComputedStyle(e).fontSize) }; }));
      console.log(`C3LABEL ${testInfo.project.name} ${hash} ${b}: ${R.length}枚 いちばん小さい字=${Math.min(...R.map((r) => r.font))}px 幅=${Math.min(...R.map((r) => r.w)).toFixed(0)} 高さ=${Math.min(...R.map((r) => r.h)).toFixed(0)}`);
      expect(R.length, `${b} の部屋`).toBeGreaterThan(0);
      // 名札の字が、言葉の途中で折れない（指示書 102）
      const broken = await page.evaluate(() => [...document.querySelectorAll("#school-bigmap .c3-room:not([hidden]) .c3-w")].filter((w) => w.getClientRects().length > 1).map((w) => w.textContent));
      expect(broken, `${b} の名札で、言葉の途中で折れたもの`).toEqual([]);
      for (const r of R) {
        expect(r.font, `${r.text} の字`).toBeGreaterThanOrEqual(14);
        expect(r.w >= 44 && r.h >= 44, `${r.text} の押せる範囲 ${r.w}×${r.h}`).toBe(true);
        expect(r.x >= box.x - 1 && r.y >= box.y - 1 && r.x + r.w <= box.x + box.width + 1 && r.y + r.h <= box.y + box.height + 1, `${r.text} が地図の中`).toBe(true);
      }
      const all = [...R, ...extra];
      for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) expect(over(all[i], all[j]), `${all[i].text || all[i].key} と ${all[j].text || all[j].key}（${[all[i], all[j]].map((q) => `${Math.round(q.x)},${Math.round(q.y)} ${Math.round(q.w)}×${Math.round(q.h)}`).join(" / ")}）`).toBe(false);
      for (const e of extra) expect(e.font, `${e.key} の字`).toBeGreaterThanOrEqual(14);
      if (hash === "#/" && (b === "world" || b === "staff")) await shot(page, testInfo, `100_開いた_${b}`);
      if (hash === "#/jp/" && b === "jp") await shot(page, testInfo, "100_開いた_日本の棟");
    }
    await page.locator("#school-bigmap .c3-reset").click();
    await expect.poll(async () => ((await c3(page)) || {}).opened, { timeout: 5000 }).toBe(null);
  }
  // 回したところ
  await corridor(page, "#/");
  await openModel(page);
  const y0 = (await c3(page)).yaw;
  await page.evaluate(() => { const s = window.Campus3D._state(); window.__y = s.yaw; });
  const cv = await page.locator("#school-bigmap .c3-wrap canvas").boundingBox();
  await page.mouse.move(cv.x + cv.width * 0.8, cv.y + cv.height * 0.85);
  await page.mouse.down();
  for (let k = 1; k <= 10; k++) await page.mouse.move(cv.x + cv.width * 0.8 - k * 14, cv.y + cv.height * 0.85);
  await page.mouse.up();
  await page.waitForTimeout(900);
  expect(Math.abs((await c3(page)).yaw - y0), "なぞると回る").toBeGreaterThan(0.5);
  // 回したあとも、「いまここ」が建物の名札に重ならない
  const tags = await page.evaluate(() => [...document.querySelectorAll("#school-bigmap .c3-tag:not([hidden]) button, #school-bigmap .c3-here:not([hidden])")].map((e) => { const r = e.getBoundingClientRect(); return { key: e.textContent, x: r.left, y: r.top, w: r.width, h: r.height }; }));
  for (let i = 0; i < tags.length; i++) for (let j = i + 1; j < tags.length; j++) expect(over(tags[i], tags[j]), `回したあと ${tags[i].key} と ${tags[j].key}`).toBe(false);
  await shot(page, testInfo, "100_回した");
});

test("校内マップ（100）: 12px より短い動きは「押した」（建物が開く）、それより長くなぞると回る（建物は開かない）", async ({ page }) => {
  await corridor(page, "#/");
  await openModel(page);
  const p = await page.evaluate(() => window.Campus3D._screen("world"));
  const cv = await page.locator("#school-bigmap .c3-wrap canvas").boundingBox();
  const x = cv.x + p.x, y = cv.y + p.y;
  const y0 = (await c3(page)).yaw;
  // 8px 動いて離す → 押した
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 4, y); await page.mouse.move(x + 8, y); await page.mouse.up();
  await expect.poll(async () => (await c3(page)).opened, { timeout: 3000 }).toBe("world");
  // 開くときは、建物を決まった向き（4つの向きのどれか、と少し斜め）に直すので、その直しのぶん（90度ごと）は除いて比べる
  { const q = Math.PI / 2, d = ((((await c3(page)).yaw - y0) % q) + q) % q; expect(Math.min(d, q - d) < 0.4, "押しただけでは回らない（開くときの向きの直しだけ）").toBe(true); }
  await page.locator("#school-bigmap .c3-reset").click();
  await expect.poll(async () => (await c3(page)).opened, { timeout: 3000 }).toBe(null);
  await page.waitForTimeout(600);
  // 40px なぞる → 回る。開かない
  const p2 = await page.evaluate(() => window.Campus3D._screen("world"));
  const y1 = (await c3(page)).yaw;
  await page.mouse.move(cv.x + p2.x, cv.y + p2.y); await page.mouse.down();
  for (let k = 1; k <= 5; k++) await page.mouse.move(cv.x + p2.x + k * 8, cv.y + p2.y);
  await page.mouse.up();
  await page.waitForTimeout(300);
  const s = await c3(page);
  expect(s.opened, "なぞったときは開かない").toBe(null);
  expect(Math.abs(s.yaw - y1), "回った").toBeGreaterThan(0.2);
});

test("校内マップ（100）: 動きを減らす設定では、回る勢いと持ち上がる動きを出さず、すぐ切り替える", async ({ browser }, testInfo) => {
  const u = testInfo.project.use;
  const ctx = await browser.newContext({ viewport: u.viewport, hasTouch: u.hasTouch, isMobile: u.isMobile, baseURL: "http://127.0.0.1:8000/", reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => { try { for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1"); } catch (_) { /* よい */ } });
  await corridor(page, "#/");
  await openModel(page);
  await page.locator('#school-bigmap .c3-bld[data-bld="staff"]').click();
  const s = await c3(page);
  expect(s.opened).toBe("staff");
  expect(s.prog.staff, "すぐ開く（持ち上がる途中がない）").toBe(1);
  await page.locator("#school-bigmap .c3-reset").click();
  // なぞって離したら、勢いで回り続けない
  const cv = await page.locator("#school-bigmap .c3-wrap canvas").boundingBox();
  await page.mouse.move(cv.x + 40, cv.y + cv.height - 30); await page.mouse.down();
  for (let k = 1; k <= 8; k++) await page.mouse.move(cv.x + 40 + k * 20, cv.y + cv.height - 30);
  await page.mouse.up();
  const a = (await c3(page)).yaw;
  await page.waitForTimeout(500);
  expect((await c3(page)).yaw, "離したら止まる").toBe(a);
  await ctx.close();
});

test("校内マップ（100）: 画面に「日本の学校」「世界の学校」の言葉が残っていない", async ({ page }) => {
  test.setTimeout(90_000);
  const bad = /日本の学校|世界の学校/;
  for (const hash of ["#/", "#/jp/"]) {
    await corridor(page, hash);
    await page.locator("#school-menu-open").click();
    expect(await page.evaluate(() => document.body.innerText), `${hash} 廊下とメニュー`).not.toMatch(bad);
    await page.locator("#school-menu-open").click();
    await openModel(page);
    expect(await page.evaluate(() => document.body.innerText + [...document.querySelectorAll("[aria-label]")].map((e) => e.getAttribute("aria-label")).join(" ")), `${hash} 地図`).not.toMatch(bad);
    await expect(page.locator("#school-bigmap .bigmap-edition")).toHaveText(hash === "#/" ? "🗾 日本の棟へ行く" : /^[🌍🌏] 世界の棟へ行く$/u);
  }
  for (const h of ["#/about", "#/library/", "#/jp/library/", "#/jp/staff/"]) {
    await page.goto(`index.html${h}`);
    await page.waitForTimeout(2500);
    expect(await page.evaluate(() => document.body.innerText + document.title), h).not.toMatch(bad);
  }
});

test("校内マップ（100）: 模型のプログラムは地図を開くときに読む。廊下を開くときには読まない。地図を閉じると描かない", async ({ page }) => {
  const got = [];
  page.on("request", (r) => got.push(r.url()));
  await corridor(page, "#/");
  await page.waitForTimeout(2500);
  expect(got.filter((u) => /campus3d\.js/.test(u)), "廊下で読んだ模型のプログラム").toEqual([]);
  await openModel(page);
  expect(got.some((u) => /campus3d\.js/.test(u))).toBe(true);
  await page.evaluate(() => window.School.closeMap());
  await page.waitForTimeout(300);
  expect(await c3(page), "閉じると止まる").toBeNull();
});

test("校内マップ（100）: CPU を4倍遅くしても、模型を回しているあいだ平均30fps以上", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await corridor(page, "#/");
  await openModel(page);
  const cpu = await slowCPU(page, "校内マップを回す");
  const cv = await page.locator("#school-bigmap .c3-wrap canvas").boundingBox();
  const cdp = await page.context().newCDPSession(page);
  // 指を置く所: 模型の絵の上（名札や「向きを戻す」の上ではない所）。右から左へ動かす途中も絵の上
  const { x0, y } = await page.evaluate(({ x, y, w, h }) => {
    const cvs = document.querySelector("#school-bigmap .c3-wrap canvas");
    const on = (px, py) => document.elementFromPoint(px, py) === cvs;
    for (let fy = 0.5; fy < 0.95; fy += 0.05) {
      const py = Math.round(y + h * fy);
      const xs = []; for (let fx = 0.1; fx <= 0.9; fx += 0.02) xs.push(Math.round(x + w * fx));
      if (xs.every((px) => on(px, py))) return { x0: Math.round(x + w * 0.9), y: py };
    }
    return { x0: Math.round(x + w * 0.9), y: Math.round(y + h * 0.5) };
  }, { x: cv.x, y: cv.y, w: cv.width, h: cv.height });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y, id: 0, radiusX: 2, radiusY: 2, force: 1 }] });
  await page.evaluate(() => window.Campus3D._perfReset());
  const fpsP = page.evaluate(() => new Promise((done) => {
    let n = 0; const t0 = performance.now();
    const f = (t) => { n++; if (t - t0 < 2000) requestAnimationFrame(f); else done((n * 1000) / (t - t0)); };
    requestAnimationFrame(f);
  }));
  const t0 = Date.now();
  let k = 0;
  while (Date.now() - t0 < 2000) {
    k++;
    const x = x0 - ((k * 6) % Math.round(cv.width * 0.8));
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y, id: 0, radiusX: 2, radiusY: 2, force: 1 }] });
    await page.waitForTimeout(16);
  }
  const fps = await fpsP;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  const s = await c3(page);
  await cpu.set(1);
  cpu.line(`${fps.toFixed(1)}コマ/秒（模型を描いた ${s.perf.n}回、1回 ${s.perf.avg.toFixed(2)}ms）`);
  console.log(`C3FPS ${testInfo.project.name}: ${fps.toFixed(1)}fps 描いた回数=${s.perf.n} 1回=${s.perf.avg.toFixed(2)}ms 倍率=${cpu.rate.toFixed(2)}`);
  expect(s.perf.n, "回しているあいだ描いている").toBeGreaterThan(20);
  expect(fps).toBeGreaterThanOrEqual(30);
});
