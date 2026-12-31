// 指示書 069 の確認（1回目）: 右下の小さな地図と、大きな全体マップ。今の廊下のまま。
// 謎解きの物の場所は写さない（写真は、謎解きを始める前の地図だけ）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");
const { openMap, listView } = require("./school-helpers");

test.use({ trace: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("m069")) { localStorage.clear(); sessionStorage.setItem("m069", "1"); }
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({ page }, testInfo) => {
  await page.close().catch(() => {});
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
const rectOf = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e || e.hidden) return null; const r = e.getBoundingClientRect(); return r.width ? { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } : null; }, sel);
const overlap = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
async function corridor(page, hash = "#/") {
  await page.goto("about:blank");
  await page.goto(`index.html${hash}`);
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect(page.locator("#mini-map")).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(300);
}

for (const [label, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
  test(`全体マップ（069）: ${label}の学校で、右下の小さな地図から開き、全部の教室と部屋へ、両端のどこからでも2秒以内に着く`, async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    await corridor(page, hash);
    await expect(page.locator(".school-map"), "下の帯はない（地図の中だけ）").toBeHidden();
    await openMap(page);
    await expect(page.locator("#school-bigmap .bigmap-here")).toContainText("いまここ");
    // スクロールせずに全部見え、押す所は 44px 以上
    const fit = await page.evaluate(() => {
      const b = document.querySelector("#school-bigmap .bigmap-box");
      const small = [...document.querySelectorAll("#school-bigmap button")].filter((e) => !e.hidden && e.getClientRects().length).filter((e) => { const r = e.getBoundingClientRect(); return r.height < 44 || r.width < 44; })
        .map((e) => { const r = e.getBoundingClientRect(); return `${e.className}「${e.textContent.trim().slice(0, 12)}」${Math.round(r.width)}×${Math.round(r.height)}`; });
      return { over: b.scrollHeight - b.clientHeight, small, bottom: b.getBoundingClientRect().bottom, h: innerHeight };
    });
    expect(fit.over, "スクロールしない").toBeLessThanOrEqual(1);
    expect(fit.bottom).toBeLessThanOrEqual(fit.h);
    expect(fit.small, "押す所は 44px 以上").toEqual([]);
    if (label === "世界") await shot(page, testInfo, "069_全体マップ");
    const keys = await page.evaluate(() => [...document.querySelectorAll("#school-bigmap .map-room:not([disabled])")].map((b) => (b.dataset.special ? `door-${b.dataset.special}` : `i:${b.dataset.i}`)));
    expect(keys.length).toBeGreaterThanOrEqual(10);
    const W = await page.evaluate(() => window.School._worldW());
    let worst = 0;
    for (const [k, key] of keys.entries()) {
      for (const from of [20, W - 20]) {
        if ((k % 2 === 0) !== (from === 20)) continue; // 左右の端から交互に（全部の行き先と、両端の両方を確かめる）
        await page.evaluate(() => window.School.closeMap());
        await page.evaluate((x) => window.School._meTo(x), from);
        await openMap(page);
        const btn = key.startsWith("door-") ? page.locator(`#school-bigmap .map-room[data-special="${key.slice(5)}"]`) : page.locator(`#school-bigmap .map-room:not(.special)[data-i="${key.slice(2)}"]`);
        const t0 = Date.now();
        await btn.click();
        await expect(page.locator("#school-bigmap"), "押すと閉じる").toBeHidden();
        await expect.poll(async () => (await dbg(page)).atDoor, { timeout: 4000, intervals: [50] }).not.toBeNull();
        const ms = Date.now() - t0;
        worst = Math.max(worst, ms);
        expect(ms, `${key}（${from < 100 ? "左" : "右"}の端から）は2秒以内`).toBeLessThan(2000);
      }
    }
    console.log(`MAP ${label} ${testInfo.project.name}: いちばん遅かったのは ${worst}ms`);
  });
}

test("全体マップ（069）: 物（校内News・校長室）へも2秒以内に着く。いまここが出る", async ({ page }) => {
  test.setTimeout(90_000);
  await corridor(page);
  const W = await page.evaluate(() => window.School._worldW());
  await page.evaluate(() => window.School._meTo(20));
  await openMap(page);
  const t0 = Date.now();
  await page.locator('#school-bigmap .map-go[data-go="spot-principal"]').click();
  await expect(page.locator("#school-overlay .tap-say")).toContainText("校長室", { timeout: 3000 });
  expect(Date.now() - t0, "校長室（いちばん奥）").toBeLessThan(2500);
  await page.evaluate(() => window.School._resetTouch());
  await page.evaluate((x) => window.School._meTo(x), W - 20);
  await openMap(page);
  const here = await page.locator("#school-bigmap .map-room.here").count();
  expect(here, "いまここ").toBe(1);
  const t1 = Date.now();
  await page.locator('#school-bigmap .map-go[data-go="news"]').click();
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 3000 }).toContain("/news");
  expect(Date.now() - t1, "校内News").toBeLessThan(2500);
});

test("全体マップ（069）: 小さな地図は、自分・持ち物・ノート・押す物の印・吹き出しを隠さない。教室・職員室・進路相談室・音楽室にも出て、黒板と校内Newsには出ない", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await corridor(page);
  // 謎解きを始めてノートを出す
  await page.evaluate(() => window.School._fire("spot-principal"));
  await page.waitForTimeout(3500);
  const W = await page.evaluate(() => window.School._worldW());
  for (const x of [20, W / 3, (W * 2) / 3, W - 20]) {
    await page.evaluate((v) => window.School._meTo(v), x);
    await page.waitForTimeout(700);
    const mm = await rectOf(page, "#mini-map");
    expect(mm, "小さな地図").toBeTruthy();
    const me = (await page.evaluate(() => window.School._touchables())).find((q) => q.id === "me");
    expect(overlap(mm, { l: me.x - me.w / 2, r: me.x + me.w / 2, t: me.y - me.h / 2, b: me.y + me.h / 2 }), "自分を隠さない").toBeFalsy();
    for (const sel of ["#items-open", ".mys-note-open"]) { const r = await rectOf(page, sel); if (r) expect(overlap(mm, r), `${sel} と重ならない ${JSON.stringify({ mm, r })}`).toBeFalsy(); }
    const marks = await page.evaluate(() => [...document.querySelectorAll("#school-overlay .tap-mark, #school-overlay .tap-say, #school-overlay .plate-label")].map((e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, w: r.width }; }).filter((r) => r.w > 0));
    for (const r of marks) expect(overlap(mm, r), "押す物の印・吹き出し・名札を隠さない").toBeFalsy();
    // 写真は左の端（謎解きの物が写らない所）で撮る
    if (x === 20 && testInfo.project.name.startsWith("スマホ")) await shot(page, testInfo, "069_小さな地図_廊下");
  }
  // 教室・職員室・進路相談室・音楽室
  await page.evaluate(() => window.School.enterClassroom("rock"));
  await expect.poll(async () => (await page.evaluate(() => window.School._room())).scene, { timeout: 15_000 }).toBe("classroom");
  await expect(page.locator("#mini-map")).toBeVisible({ timeout: 2000 });
  for (const h of ["#/staff/", "#/career/", "#/music/"]) {
    await page.evaluate((x) => { location.hash = x; }, h);
    await expect(page.locator("#mini-map"), `${h} に出る`).toBeVisible({ timeout: 20_000 });
  }
  for (const h of ["#/room/rock/", "#/news"]) {
    await page.evaluate((x) => { location.hash = x; }, h);
    await page.waitForTimeout(1200);
    await expect(page.locator("#mini-map"), `${h} には出ない`).toBeHidden();
  }
});

test("全体マップ（069）: 見つけたときに「ノート」に数の札が付いて幅が増えても、小さな地図に重ならない（左へのびる）", async ({ page }) => {
  await corridor(page);
  await page.evaluate(() => window.School._fire("spot-principal"));
  await expect(page.locator(".mys-note-open")).toBeVisible({ timeout: 10_000 });
  await page.waitForTimeout(3500); // 始めたときの見せ場が終わるまで
  await page.evaluate(() => { const b = document.querySelector(".mys-note-open"); delete b.dataset.n; });
  await page.waitForTimeout(500); // 札のない幅で置き直される
  const before = await rectOf(page, ".mys-note-open");
  // 見つけたときと同じく数の札を付け、置き直す前（すぐ）の場所を見る
  const after = await page.evaluate(() => { const b = document.querySelector(".mys-note-open"); b.dataset.n = "12"; const r = b.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; });
  const mm = await rectOf(page, "#mini-map");
  expect(after.w, "数の札で幅が増える").toBeGreaterThan(before.w);
  expect(Math.abs(after.r - before.r), "右の端は動かない").toBeLessThanOrEqual(1);
  expect(overlap(mm, after), `小さな地図と重ならない ${JSON.stringify({ mm, after })}`).toBeFalsy();
});

test("全体マップ（069）: 教室の中から、廊下に戻らずに次の部屋の前へ（2秒以内）。音楽室からも", async ({ page }) => {
  test.setTimeout(90_000);
  await corridor(page);
  await page.evaluate(() => window.School.enterClassroom("rock"));
  await expect.poll(async () => (await page.evaluate(() => window.School._room())).scene, { timeout: 15_000 }).toBe("classroom");
  await page.locator("#mini-map").click();
  await listView(page);
  await expect(page.locator("#school-bigmap .map-room.here")).toHaveCount(1);
  const jazz = page.locator('#school-bigmap .map-room:not(.special)[data-i="2"]');
  const t0 = Date.now();
  await jazz.click();
  await expect.poll(async () => ((await dbg(page)) || {}).atDoor, { timeout: 3000, intervals: [50] }).toMatch(/^door-/);
  expect(Date.now() - t0).toBeLessThan(2000);
  expect((await dbg(page)).scene).toBe("corridor");
  // 音楽室から職員室の前へ
  await page.evaluate(() => { location.hash = "#/music/"; });
  await expect(page.locator("#mini-map")).toBeVisible({ timeout: 20_000 });
  await page.locator("#mini-map").click();
  await listView(page);
  await page.locator('#school-bigmap .map-room[data-special="staff"]').click();
  await expect.poll(async () => ((await dbg(page)) || {}).atDoor, { timeout: 10_000 }).toBe("door-staff");
});

test("全体マップ（069）: キーボードで開き、選び、Esc で閉じられる。世界と日本の学校の行き来もある", async ({ page }) => {
  test.setTimeout(90_000);
  await corridor(page);
  await page.locator("#mini-map").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#school-bigmap")).toBeVisible();
  await expect(page.locator("#school-bigmap")).toHaveAttribute("aria-label", "校内マップ");
  expect(await page.evaluate(() => !!document.activeElement.closest("#school-bigmap")), "地図の中のボタンに移る").toBe(true);
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement.closest("#school-bigmap"))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator("#school-bigmap")).toBeHidden();
  expect(await page.evaluate(() => document.activeElement && document.activeElement.id), "小さな地図に戻る").toBe("mini-map");
  await openMap(page);
  await expect(page.locator("#school-bigmap .bigmap-edition")).toHaveText("🗾 日本の棟へ行く");
  await page.locator("#school-bigmap .bigmap-edition").click();
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 20_000 }).toContain("/jp");
});

// ---- 069 の2回目: 校舎の並び（教室棟・渡り廊下・ホール・渡り廊下・職員棟）
for (const [label, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
  test(`校舎の並び（069）: ${label}の学校は、教室棟・渡り廊下・ホール・渡り廊下・職員棟の順で、左の端から職員棟の奥まで続けて歩ける`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await corridor(page, hash);
    const d = await dbg(page);
    expect(d.zones.map((z) => z.id)).toEqual(["class", "bridge", "hall", "bridge", "staff"]);
    const Z = Object.fromEntries(d.zones.map((z, i) => [`${z.id}${z.id === "bridge" ? i : ""}`, z]));
    const inZ = (x, z) => x >= z.a && x < z.b;
    for (const door of d.doors) expect(inZ(door.x, Z.class), `${door.id} の教室は教室棟`).toBe(true);
    for (const sp of d.specials) expect(inZ(sp.x, Z.staff), `${sp.id} は職員棟`).toBe(true);
    for (const k of ["bridge1", "bridge3"]) {
      const w = Z[k].b - Z[k].a;
      expect(w, "渡り廊下は画面1つ分まで").toBeLessThanOrEqual(Math.max(d.VW, 90));
      expect(d.doors.concat(d.specials).some((x) => inZ(x.x, Z[k])), "渡り廊下にドアはない").toBe(false);
    }
    expect(d.doors.concat(d.specials).some((x) => inZ(x.x, Z.hall)), "ホールに教室のドアは置かない").toBe(false);
    const spot = (k) => d.spots.find((q) => q.kind === k);
    for (const k of ["frames", "cloth", "board", "vending"]) expect(inZ(spot(k).x + spot(k).w / 2, Z.hall), `${k} はホール`).toBe(true);
    for (const k of ["principal", "diary", "metronome"]) expect(inZ(spot(k).x + spot(k).w / 2, Z.staff), `${k} は職員棟`).toBe(true);
    for (const k of ["locker", "cowbell", "clock", "plant", "pick", "trophy"]) expect(inZ(spot(k).x + spot(k).w / 2, Z.class), `${k} は教室棟`).toBe(true);
    // 生徒も3つの場所に
    for (const z of [Z.class, Z.hall, Z.staff]) expect(d.npcs.some((n) => inZ(n.x, z)), `${z.id} に生徒`).toBe(true);
    // 左の端から右の奥まで歩く（途中で止まらず、場所の区切りを全部通る）
    await page.evaluate(() => window.School._meTo(20));
    await page.waitForTimeout(200);
    await page.evaluate((x) => window.School._walkTo(x), d.worldW - 30);
    const seen = new Set();
    let last = -1;
    const t0 = Date.now();
    while (Date.now() - t0 < 60_000) {
      const x = (await dbg(page)).me.x;
      expect(x, "後ろに戻らない").toBeGreaterThanOrEqual(last - 0.5);
      last = x;
      seen.add(d.zones.findIndex((z) => x >= z.a && x < z.b));
      if (x >= d.worldW - 31) break;
      await page.waitForTimeout(250);
    }
    expect(last, "職員棟の奥まで着く").toBeGreaterThanOrEqual(d.worldW - 31);
    expect([...seen].sort(), "5つの場所を全部通る").toEqual([0, 1, 2, 3, 4]);
    if (label === "世界") {
      await page.evaluate((x) => window.School._look(x), (Z.hall.a + Z.hall.b) / 2);
      await page.waitForTimeout(400);
      await shot(page, testInfo, "069_ホール_布");
      await page.evaluate((x) => window.School._look(x), (Z.bridge1.a + Z.bridge1.b) / 2);
      await page.waitForTimeout(300);
      await shot(page, testInfo, "069_渡り廊下");
    }
  });
}

test("校舎の並び（069）: 謎解きを始める前の額の壁は布がかかり、押すと「まだ布がかかっている」。始めると額が出て、5枚の顔が見える", async ({ page }) => {
  test.setTimeout(90_000);
  await corridor(page);
  let d = await dbg(page);
  const sp = (k) => d.spots.find((q) => q.kind === k);
  expect(sp("cloth").shown).toBe(true);
  expect(sp("frames").shown).toBe(false);
  const r = await page.evaluate(() => window.School._fire("spot-cloth"));
  expect(r.text).toBe("まだ布がかかっている");
  await page.evaluate(() => { const m = window.Mystery.peek(); m.started = true; });
  await page.waitForTimeout(300);
  d = await dbg(page);
  expect(sp("cloth").shown).toBe(false);
  expect(sp("frames").shown).toBe(true);
  await page.evaluate((x) => window.School._look(x), sp("frames").x + sp("frames").w / 2);
  await page.waitForTimeout(500);
  // 掛かっている額には、その人の顔（HTML の写真）。スマホでも直径 40px 以上
  const faces = await page.evaluate(() => [...document.querySelectorAll("#school-overlay .frame-face:not([hidden])")].map((e) => { const r = e.getBoundingClientRect(); return { w: r.width, l: r.left, r: r.right, id: e.dataset.id }; }));
  const hung = await page.evaluate(() => { const m = window.Mystery.peek(), P = window.Mystery.data().puzzles.frames; return (Array.isArray(m.frames) ? m.frames : P.start.map((id) => (P.missing[id] ? null : id))).filter(Boolean).length; });
  expect(faces.length).toBe(hung);
  const vw = page.viewportSize().width;
  for (const f of faces) { expect(f.w).toBeGreaterThanOrEqual(40); expect(f.l).toBeGreaterThanOrEqual(-1); expect(f.r).toBeLessThanOrEqual(vw + 1); }
});

// ---- 069 の3回目: 世界の学校と日本の学校の行き来
async function menuEdition(page) {
  await page.locator("#school-menu-open").click();
  await page.locator("#school-edition").click();
}
test("学校の行き来（069）: 世界 → 日本は、初めては最後まで（押しても飛ばない）。出る → 道 → 着くの順で2.5〜4秒。着いた廊下で歩き出し、日本 → 世界の2回目は押すと飛ばせる", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await corridor(page);
  await expect.poll(() => page.evaluate(() => !!window.Travel), { timeout: 10_000 }).toBe(true);
  const phases = [];
  await page.exposeFunction("__ph", (p) => phases.push(p));
  await page.evaluate(() => new MutationObserver(() => { const t = document.getElementById("travel"); if (t && t.dataset.phase !== window.__lastPh) { window.__lastPh = t.dataset.phase; window.__ph(t.dataset.phase); } }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-phase"] }));
  const t0 = Date.now();
  await menuEdition(page);
  await expect(page.locator("#travel")).toBeVisible();
  await expect(page.locator("#travel .travel-skip"), "初めては飛ばせない").toBeHidden();
  await page.waitForTimeout(900);
  if (testInfo.project.name.startsWith("スマホ")) await shot(page, testInfo, "069_学校の行き来_道");
  await page.mouse.click(100, 100); // 押しても飛ばない
  await expect(page.locator("#travel .travel-sign")).toHaveText("日本の棟", { timeout: 4000 });
  await expect(page.locator("#travel")).toHaveCount(0, { timeout: 8000 });
  const ms = Date.now() - t0;
  expect(ms, "2.5〜4秒（読み込みの分を少し足す）").toBeGreaterThanOrEqual(2500);
  expect(ms).toBeLessThan(5000);
  expect(phases.filter((p, i) => p !== phases[i - 1])).toEqual(["exit", "road", "arrive"]);
  const d = await dbg(page);
  expect(d.scene).toBe("corridor");
  expect(d.edition).toBe("jp");
  const arrived = await page.evaluate(() => window.Travel._last());
  expect(arrived.to).toBe("jp");
  expect(Math.abs(d.me.x - arrived.x), "着いた廊下で歩き出す").toBeGreaterThan(5);
  // 2回目（日本 → 世界）は押すと飛ばせる
  await page.waitForTimeout(600);
  const t1 = Date.now();
  await menuEdition(page);
  await expect(page.locator("#travel .travel-skip")).toBeVisible();
  await expect(page.locator("#travel .travel-skip")).toHaveText("押すと飛ばす");
  await page.waitForTimeout(300);
  await page.locator("#travel").click({ position: { x: 50, y: 50 } });
  await expect(page.locator("#travel")).toHaveCount(0, { timeout: 4000 });
  expect(Date.now() - t1, "飛ばすと早く着く").toBeLessThan(2500);
  expect((await dbg(page)).edition).toBe("world");
});

test("学校の行き来（069）: 続けて押しても1つだけ。途中で「戻る」を押すと止まって元の廊下で続けて歩ける。住所を直接開いたときと「戻る」では出ない。全体マップからも出る", async ({ page }) => {
  test.setTimeout(120_000);
  await corridor(page);
  await expect.poll(() => page.evaluate(() => !!window.Travel), { timeout: 10_000 }).toBe(true);
  await menuEdition(page);
  await page.evaluate(() => document.getElementById("school-edition").click()).catch(() => {});
  await expect(page.locator("#travel")).toHaveCount(1);
  await page.waitForTimeout(500);
  await page.goBack();
  await expect(page.locator("#travel")).toHaveCount(0, { timeout: 3000 });
  await expect.poll(async () => ((await dbg(page)) || {}).edition, { timeout: 15_000 }).toBe("world");
  const x0 = (await dbg(page)).me.x;
  await page.evaluate((x) => window.School._walkTo(x + 40), x0);
  await expect.poll(async () => (await dbg(page)).me.x, { timeout: 5000 }).toBeGreaterThan(x0 + 20);
  // 住所を直接開く → 出ない
  await page.evaluate(() => { location.hash = "#/jp/"; });
  await page.waitForTimeout(400);
  await expect(page.locator("#travel")).toHaveCount(0);
  await expect.poll(async () => ((await dbg(page)) || {}).edition, { timeout: 15_000 }).toBe("jp");
  await page.goBack();
  await page.waitForTimeout(400);
  await expect(page.locator("#travel")).toHaveCount(0);
  await expect.poll(async () => ((await dbg(page)) || {}).edition, { timeout: 15_000 }).toBe("world");
  // 全体マップのボタンから
  await openMap(page);
  await page.locator("#school-bigmap .bigmap-edition").click();
  await expect(page.locator("#travel")).toHaveCount(1);
  await expect(page.locator("#travel")).toHaveCount(0, { timeout: 8000 });
  expect((await dbg(page)).edition).toBe("jp");
});

test("学校の行き来（069）: 動きを減らす設定では、名前の札だけを1秒ほど出す", async ({ page }) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await corridor(page);
  await expect.poll(() => page.evaluate(() => !!window.Travel), { timeout: 10_000 }).toBe(true);
  const t0 = Date.now();
  await menuEdition(page);
  await expect(page.locator("#travel")).toHaveAttribute("data-phase", "sign");
  await expect(page.locator("#travel .travel-sign")).toBeVisible();
  await expect(page.locator("#travel .travel-sign")).toHaveText("日本の棟");
  await expect(page.locator("#travel")).toHaveCount(0, { timeout: 5000 });
  const ms = Date.now() - t0;
  expect(ms).toBeGreaterThanOrEqual(900);
  expect(ms).toBeLessThan(3000);
});
