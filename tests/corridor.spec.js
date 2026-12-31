// 廊下（指示書 013）の確認。スマホ（360×740・タッチ）と PC（1280×800・マウス）で動かす。
// 005 の操作（床の長押しで歩く、なぞって見渡す、ドアに入る、案内図）も、ここで今も動くことを確かめる。
const { slowCPU, addHeavy, COMPARE, watch } = require("./cpu-speed");
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const { enterByMap } = require("./school-helpers");

const isMobile = (testInfo) => testInfo.project.name.startsWith("スマホ"); // 「スマホ（速さ）」も（指示書 040）

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => { try { localStorage.clear(); } catch (_) { /* 使えなくてもよい */ } });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

async function openCorridor(page, hash = "#/") {
  await page.goto(`index.html${hash}`);
  await expect(page.locator("#school")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(400);
}
const dbg = (page) => page.evaluate(() => window.School._debug());
const look = async (page, x) => { await page.evaluate((x) => window.School._look(x), x); await page.waitForTimeout(150); };
const toScreen = (page, x, y) => page.evaluate(([x, y]) => window.School._toScreen(x, y), [x, y]);

// 指で押し続ける（本物の指のように、ときどき同じ場所で touchMove を送る）
async function holdTouch(page, p, ms) {
  const cdp = await page.context().newCDPSession(page);
  const pt = () => [{ x: Math.round(p.x), y: Math.round(p.y), id: 0, radiusX: 2, radiusY: 2, force: 1 }];
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt() });
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    await page.waitForTimeout(100);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pt() });
  }
  return { cdp, end: () => cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }) };
}

// 画面の1か所を軽く押す（スマホは指、PC はマウス）
async function tapAt(page, testInfo, p) {
  if (isMobile(testInfo)) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
}

// 廊下のキャンバスのある範囲（廊下のドット座標）の色を、粗く縮めて読む
const sample = (page, x0, y0, w, h, n = 8) => page.evaluate(([x0, y0, w, h, n]) => {
  const cv = document.getElementById("school-canvas");
  const d = window.School._debug();
  const k = cv.width / (d.VW * 1) / 1; // 1ドットの画素数（キャンバスの画素）
  const g = cv.getContext("2d");
  const out = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const px = Math.floor((x0 - d.camX + (w * (i + 0.5)) / n) * k), py = Math.floor((y0 + (h * (j + 0.5)) / n) * k);
    const v = g.getImageData(Math.max(0, px), Math.max(0, py), 1, 1).data;
    out.push(v[0], v[1], v[2]);
  }
  return out;
}, [x0, y0, w, h, n]);
const dist = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;

test("廊下: ドットの大きさがそろい、にじまない", async ({ page }) => {
  await openCorridor(page);
  const r = await page.evaluate(() => {
    const cv = document.getElementById("school-canvas");
    const d = window.School._debug();
    const dpr = window.devicePixelRatio || 1;
    const css = cv.getBoundingClientRect();
    // 半ドット1つが K×K 画素のかたまりで、中の色がそろっているか（ランダムに 200 か所）
    const g = cv.getContext("2d");
    const K = d.K;
    let bad = 0;
    for (let n = 0; n < 200; n++) {
      const bx = Math.floor(Math.random() * (cv.width / K - 1)) * K, by = Math.floor(Math.random() * (cv.height / K - 1)) * K;
      const px = g.getImageData(bx, by, K, K).data;
      for (let i = 4; i < px.length; i += 4) if (px[i] !== px[0] || px[i + 1] !== px[1] || px[i + 2] !== px[2]) { bad++; break; }
    }
    return { K, intK: Number.isInteger(K), cssW: css.width * dpr, w: cv.width, bad };
  });
  expect(r.intK, "半ドットは整数個の画素").toBe(true);
  expect(Math.abs(r.cssW - r.w), "キャンバスを拡大・縮小せずに表示").toBeLessThan(1.5);
  expect(r.bad, "半ドットのかたまりの中の色がそろう").toBe(0);
});

test("廊下: 10の教室の前が、名札を隠しても見分けられる", async ({ page }) => {
  await openCorridor(page);
  const d = await dbg(page);
  expect(d.doors.length).toBe(10);
  const sigs = [];
  for (const door of d.doors) {
    await look(page, door.x);
    // 名札（ドアの上）より下の、ドアと両わきの置き物
    sigs.push(await sample(page, door.x - 40, 44, 80, d.wallBase - 44, 10));
  }
  let min = Infinity;
  for (let i = 0; i < sigs.length; i++) for (let j = i + 1; j < sigs.length; j++) min = Math.min(min, dist(sigs[i], sigs[j]));
  expect(min, "どの2つの教室の前も色と形が違う").toBeGreaterThan(8);
});

test("廊下: どこに立っても、画面の中に動くものか触れるものがある", async ({ page }) => {
  await openCorridor(page);
  const d = await dbg(page);
  const things = [
    ...d.doors.filter((x) => x.open).map((x) => [x.x - 15, x.x + 15]),
    ...(d.specials || []).map((x) => [x.x - 15, x.x + 15]), // 職員室のドア（014）
    ...d.windows.map((x) => [x - 14, x + 14]),
    ...d.spots.map((s) => [s.x, s.x + s.w]),
    ...d.npcs.map((n) => [n.x - 5, n.x + 5]),
  ];
  for (let cam = 0; cam <= d.worldW - d.VW; cam += 5) {
    const n = things.filter(([a, b]) => b > cam && a < cam + d.VW).length;
    expect(n, `景色の左端が ${cam} のとき`).toBeGreaterThan(0);
  }
});

test("廊下: しかけは触ると動く（038 で外した4つは、041 で拾う場所と使い先になった）", async ({ page }, testInfo) => {
  await openCorridor(page);
  let d = await dbg(page);
  const QUIET = [];
  const kinds = d.spots.filter((s) => s.shown).map((s) => s.kind).filter((k) => k !== "board"); // 謎解きの額の壁は、始めるまで出ない（指示書 042）
  expect(kinds.filter((k) => !QUIET.includes(k)).length, "中身のあるしかけ（ロッカー・時計・トロフィー棚・自動販売機）").toBeGreaterThanOrEqual(4);
  for (const q of ["cowbell", "pick", "plant", "metronome"]) expect(kinds, `${q} がある`).toContain(q);
  for (const kind of kinds) {
    d = await dbg(page);
    const s = d.spots.find((q) => q.kind === kind);
    await look(page, s.x + s.w / 2);
    const p = (await dbg(page)).spots.find((q) => q.kind === kind).screen;
    // 生徒がしかけの前に立っていると生徒が押されるので、離れるのを待つ
    await expect.poll(() => page.evaluate((pt) => !window.School._touchables().some((t) => t.id.startsWith("npc-") && Math.abs(t.x - pt.x) < t.w / 2 + 4 && Math.abs(t.y - pt.y) < t.h / 2 + 4), p), { timeout: 15_000 }).toBe(true);
    // 前に押したもの（拾ったアイテムなど）の言葉が、次のしかけに重ならないように消しておく
    await page.evaluate(() => { for (const x of document.querySelectorAll("#school-overlay .tap-say")) x.remove(); });
    await tapAt(page, testInfo, p);
    if (QUIET.includes(kind)) {
      await page.waitForTimeout(300);
      expect((await dbg(page)).spots.find((q) => q.kind === kind).touched, `${kind} は押しても動かない`).toBeFalsy();
    } else await expect.poll(async () => (await dbg(page)).spots.find((q) => q.kind === kind).touched, { message: kind }).toBe(true);
  }
});

test("廊下: 掲示板の内容が graph.json と一致し、押すとその人の黒板へ移る", async ({ page }) => {
  await openCorridor(page);
  const nb = page.locator(".notice-board");
  await expect(nb).toHaveCount(1);
  const id = await nb.getAttribute("data-id");
  const text = await nb.innerText();
  const check = await page.evaluate(async ([id, text]) => {
    // 黒板が読んで元の形に戻したもの（分けた graph_more.json も足したもの。指示書 077）
    const g = window.__board.graph();
    const n = g.nodes.find((x) => x.id === id);
    if (!n) return "人が見つからない";
    const age = +(text.match(/今年で(\d+)年/) || [])[1];
    const title = (text.match(/『(.+)』/) || [])[1];
    const year = +(text.match(/・(\d{4})年/) || [])[1];
    const al = (n.albums || []).find((a) => a.t === title);
    if (!al) return `アルバムが見つからない: ${title}`;
    if (al.y !== year) return `年が違う: ${al.y} / ${year}`;
    if (new Date().getFullYear() - year !== age) return `今年で○年が違う: ${age}`;
    if (!text.includes(n.name) && !text.includes(n.ja)) return "名前が違う";
    return "ok";
  }, [id, text]);
  expect(check).toBe("ok");
  const d = await dbg(page);
  await look(page, d.spots.find((s) => s.kind === "board").x + 19);
  await nb.click();
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => decodeURIComponent(location.hash))).toContain(id);
});

test("廊下: ほかの生徒が3人以上いて、近づくとこちらを見る", async ({ page }, testInfo) => {
  await openCorridor(page);
  const d = await dbg(page);
  expect(d.npcs.length).toBeGreaterThanOrEqual(3);
  expect(d.npcs.some((n) => n.walk), "歩く人").toBe(true);
  expect(d.npcs.some((n) => n.chat), "立ち話をする人").toBe(true);
  expect(d.npcs.some((n) => n.carry), "楽器を運ぶ人").toBe(true);
  // 立ち話の2人のそばへ歩いていく
  const pair = d.npcs.filter((n) => n.chat);
  const x = (pair[0].x + pair[1].x) / 2;
  await look(page, x);
  await tapAt(page, testInfo, await toScreen(page, x, pair[0].y + 14));
  await expect.poll(async () => (await dbg(page)).npcs.filter((n) => n.chat).some((n) => n.look), { timeout: 15_000 }).toBe(true);
});

test("廊下: 近づくとドアが少し開く", async ({ page }, testInfo) => {
  await openCorridor(page);
  const d = await dbg(page);
  const door = d.doors[1];
  await look(page, door.x);
  const pt = await toScreen(page, door.x + 8, d.floorFar + 16);
  // 押す所に廊下の生徒が立っていると、生徒に話しかけることになる（指示書 039）ので、生徒が通り過ぎるのを待つ
  await expect.poll(() => page.evaluate(({ x, y }) => !window.School._touchables().some((t) => t.id.startsWith("npc-") && Math.abs(t.x - x) < t.w / 2 + 4 && Math.abs(t.y - y) < t.h / 2 + 4), pt), { timeout: 15_000 }).toBe(true);
  await tapAt(page, testInfo, pt);
  await expect.poll(async () => (await dbg(page)).doors[1].ajar, { timeout: 15_000 }).toBeGreaterThan(0.5);
  expect((await dbg(page)).scene, "入りはしない").toBe("corridor");
});

for (const [label, iso, part] of [["昼", "2026-12-24T03:00:00Z", "day"], ["夜", "2026-12-24T12:00:00Z", "night"]]) {
  test(`廊下: 日本時間の${label}は、窓の外が${label}になる`, async ({ page }) => {
    await page.clock.setFixedTime(new Date(iso));
    await openCorridor(page);
    const d = await dbg(page);
    expect(d.part).toBe(part);
    expect(d.month, "季節の飾りは日本時間の月").toBe(12);
    const w = d.windows[0];
    await look(page, w);
    const px = await sample(page, w - 12, 22, 24, 10, 4);
    const bright = px.reduce((a, b) => a + b, 0) / px.length;
    if (part === "day") expect(bright, "昼の空は明るい").toBeGreaterThan(120);
    else expect(bright, "夜の空は暗い").toBeLessThan(90);
  });
}

test("廊下: 視差効果を減らす設定では、光と飾りが止まる", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openCorridor(page);
  const d = await dbg(page);
  const a = await sample(page, 0, 10, d.VW, d.wallBase - 12, 16);
  await page.waitForTimeout(700);
  const b = await sample(page, 0, 10, d.VW, d.wallBase - 12, 16);
  expect(dist(a, b)).toBe(0);
});

test("廊下（005）: 床を押し続けると歩き、離すと止まる。なぞると景色だけ動く", async ({ page }, testInfo) => {
  await openCorridor(page);
  const d0 = await dbg(page);
  // 画面の右寄りの床（画面の外を押さないように）
  const p = await toScreen(page, d0.camX + d0.VW * 0.8, d0.floorFar + 30);
  if (isMobile(testInfo)) {
    const h = await holdTouch(page, p, 900);
    await h.end();
  } else {
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.waitForTimeout(900);
    await page.mouse.up();
  }
  const d1 = await dbg(page);
  expect(d1.me.x, "押している間に歩いた").toBeGreaterThan(d0.me.x + 10);
  await page.waitForTimeout(300);
  const d2 = await dbg(page);
  expect(Math.abs(d2.me.x - d2.me.tx), "離すと止まる").toBeLessThan(1);
  // なぞって見渡す
  const a = await toScreen(page, d2.camX + d2.VW * 0.75 - 25, d2.floorFar + 40); // a.x+100 から左へなぞる（画面の中）
  if (isMobile(testInfo)) {
    const cdp = await page.context().newCDPSession(page);
    const pt = (x) => [{ x: Math.round(x), y: Math.round(a.y), id: 0, radiusX: 2, radiusY: 2, force: 1 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt(a.x + 100) });
    for (let k = 1; k <= 6; k++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pt(a.x + 100 - k * 30) }); await page.waitForTimeout(30); }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await page.mouse.move(a.x + 100, a.y);
    await page.mouse.down();
    for (let k = 1; k <= 6; k++) { await page.mouse.move(a.x + 100 - k * 30, a.y); await page.waitForTimeout(30); }
    await page.mouse.up();
  }
  await page.waitForTimeout(200);
  const d3 = await dbg(page);
  expect(d3.camX, "景色が動いた").toBeGreaterThan(d2.camX + 10);
  expect(Math.abs(d3.me.x - d2.me.x), "自分は動かない").toBeLessThan(1);
});

test("廊下（005）: 案内図から教室に入り、黒板まで進める", async ({ page }) => {
  await openCorridor(page);
  await enterByMap(page, page.locator(".school-map .map-room").nth(3));
  await expect.poll(() => page.evaluate(() => window.School._debug().scene), { timeout: 15_000 }).toBe("classroom");
  await page.locator(".school-skip").click();
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
});

test("日本の学校の廊下も開き、下駄箱がある", async ({ page }) => {
  await openCorridor(page, "#/jp/");
  const d = await dbg(page);
  expect(d.spots.find((s) => s.kind === "locker").label).toBe("下駄箱");
  await expect(page.locator(".notice-board")).toHaveCount(1);
});

// CPU を遅くしたスマホで、歩いている間の描画の速さ。倍率は機械の速さに合わせる（指示書 091。真ん中の速さの機械で4倍）
async function walkFps(page, testInfo, label, heavy, fixed) {
  await openCorridor(page);
  if (heavy) await addHeavy(page, heavy);
  const cpu = await slowCPU(page, label, null, fixed);
  const d = await dbg(page);
  const p = await toScreen(page, d.camX + d.VW - 6, d.floorFar + 30);
  const h = await holdTouch(page, p, 400);
  const w = await watch(page);
  const fpsP = page.evaluate(() => new Promise((done) => {
    let n = 0; const t0 = performance.now();
    const f = (t) => { n++; if (t - t0 < 3000) requestAnimationFrame(f); else done((n * 1000) / (t - t0)); };
    requestAnimationFrame(f);
  }));
  // 測っている間も指を置いたまま（ときどき touchMove）
  const t0 = Date.now();
  while (Date.now() - t0 < 2900) {
    await page.waitForTimeout(100);
    await h.cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: Math.round(p.x), y: Math.round(p.y), id: 0, radiusX: 2, radiusY: 2, force: 1 }] });
  }
  const fps = await fpsP;
  const seen = await w.stop();
  const moved = (await dbg(page)).me.x - d.me.x;
  await h.end();
  await cpu.set(1);
  cpu.line(`${fps.toFixed(1)}コマ/秒 ${seen}`);
  return { fps, moved, cpu };
}

test("廊下: CPU を4倍遅くしても、歩いている間に平均30fps以上", async ({ page }, testInfo) => {
  test.skip(!isMobile(testInfo), "スマホの設定で測る");
  if (COMPARE) await walkFps(page, testInfo, "廊下（比べるため、今までの4倍）", 0, 4);
  const { fps, moved, cpu } = await walkFps(page, testInfo, "廊下");
  console.log(`FPS ${testInfo.project.name} CPU×4: ${fps.toFixed(1)} fps（歩いた距離 ${moved.toFixed(0)} ドット、倍率 ${cpu.rate.toFixed(2)}）`);
  testInfo.annotations.push({ type: "fps", description: fps.toFixed(1) });
  expect(moved, "測っている間、歩いていた").toBeGreaterThan(20);
  expect(fps).toBeGreaterThanOrEqual(30);
});

// 確認が本当の遅さに気づくか（指示書 091）: 1コマに10ミリ秒（CPU を遅くしていないとき）の重い計算を足すと、上の確認の線に届かない
test("速さの確認（091）: CPU を4倍遅くしても…の確認は、1コマに10ミリ秒の重い計算を足すと落ちる", async ({ page }, testInfo) => {
  test.skip(!isMobile(testInfo), "スマホの設定で測る");
  const { fps } = await walkFps(page, testInfo, "廊下（10ミリ秒の重い計算を足した）", 10);
  console.log(`FPS091 重い計算を足した廊下: ${fps.toFixed(1)} fps（線は30）`);
  expect(fps, "重い計算を足すと30コマ/秒に届かない").toBeLessThan(30);
});
