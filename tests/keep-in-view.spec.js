// 指示書 047 の確認: 廊下で遠くの物を押しても、押した物と吹き出しが画面に残る。持ち物のボタンがドアの名札に重ならない。
// 額の名前が単語の途中で折れない。小窓の名前は「・」・空白・全角半角・英語のちがいで不正解にならない（答えはこのファイルの外に書かない）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const M = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "mystery.json"), "utf8"));
const GRAPH = require("./graph-data").loadGraph();
const BYID = new Map(GRAPH.nodes.map((n) => [n.id, n]));

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("m047")) { localStorage.clear(); sessionStorage.setItem("m047", "1"); }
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
const ready = (page) => page.evaluate(() => !!(window.Mystery && window.Mystery.ready() && window.Items && window.Items.ready()));
async function corridor(page, hash = "#/") {
  await page.goto("about:blank");
  await page.goto(`index.html${hash}`);
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect.poll(() => ready(page), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(300);
}
// 実際の指（マウス）で、横になぞって廊下の先を見る
async function swipe(page, testInfo, dx) {
  const vp = page.viewportSize();
  const y = Math.round(vp.height * 0.62), x0 = Math.round(dx < 0 ? vp.width * 0.85 : vp.width * 0.15);
  const steps = 8;
  if (testInfo.project.use.hasTouch) {
    const cdp = await page.context().newCDPSession(page);
    const pt = (x) => [{ x: Math.round(x), y, id: 0, radiusX: 2, radiusY: 2, force: 1 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: pt(x0) });
    for (let k = 1; k <= steps; k++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: pt(x0 + (dx * k) / steps) }); await page.waitForTimeout(25); }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();
  } else {
    await page.mouse.move(x0, y);
    await page.mouse.down();
    for (let k = 1; k <= steps; k++) { await page.mouse.move(x0 + (dx * k) / steps, y); await page.waitForTimeout(25); }
    await page.mouse.up();
  }
  await page.waitForTimeout(150);
  // 指を離したあとの勢い（慣性）で景色が流れ終わるまで待つ。流れている途中に押す物の場所を読むと、押した瞬間にはもうずれているため
  let last = null;
  for (let i = 0; i < 30; i++) {
    const c = Math.round((await dbg(page)).camX);
    if (c === last) break;
    last = c;
    await page.waitForTimeout(120);
  }
}
async function toEnd(page, testInfo) {
  for (let i = 0; i < 60; i++) {
    const d = await dbg(page);
    if (d.camX >= d.worldW - d.VW - 1) return;
    await swipe(page, testInfo, -Math.round(page.viewportSize().width * 0.6));
  }
}
// その点を押したとき、いちばん手前がキャンバスか名札か（ほかの部品の上を押さない）
const freePoint = (page, x, y) => page.evaluate(([x, y]) => {
  const e = document.elementFromPoint(x, y);
  return !!e && (e.id === "school-canvas" || !!e.closest(".plate-label, .notice-board"));
}, [x, y]);
async function tap(page, testInfo, x, y) {
  if (testInfo.project.use.hasTouch) await page.touchscreen.tap(Math.round(x), Math.round(y));
  else await page.mouse.click(Math.round(x), Math.round(y));
}

for (const [label, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
  test(`押した物を画面に残す（047）: ${label}の廊下で、左に生徒がいるまま右端まで見渡して押すと、押した物と吹き出しがずっと画面の中にある`, async ({ page }, testInfo) => {
    test.setTimeout(300_000); // 端まで4回なぞるので、廊下の長さのぶんかかる（前から2.9分。ホールを広げて3分を超えた）
    const kinds = [["spot", (t) => t.id.startsWith("spot-")], ["door", (t) => t.id.startsWith("door-")], ["npc", (t) => t.id.startsWith("npc-")], ["notice", (t) => t.id === "notice"]];
    const done = [];
    for (const [kind, pick] of kinds) {
      await corridor(page, hash);
      const d0 = await dbg(page);
      await toEnd(page, testInfo);
      const d1 = await dbg(page);
      expect(d1.camX, "右へ見渡した").toBeGreaterThan(d0.camX + 100);
      const vp = page.viewportSize();
      const inView = (t) => t.x != null && t.x > 30 && t.x < vp.width - 30 && t.y > 60 && t.y < vp.height - 200;
      let t = null;
      for (const c of (await touchables(page)).filter(pick).filter(inView)) if (await freePoint(page, c.x, c.y)) { t = c; break; }
      if (!t) {
        // 右の端にない種類は、左へ少しずつ戻って探す
        for (let i = 0; i < 12 && !t; i++) {
          await swipe(page, testInfo, Math.round(vp.width * 0.5));
          for (const c of (await touchables(page)).filter(pick).filter(inView)) if (await freePoint(page, c.x, c.y)) { t = c; break; }
        }
      }
      if (!t) continue;
      const me0 = (await dbg(page)).me;
      // PC では、掲示は廊下の始まり（生徒のいる所）と同じ画面に入るので、遠くから押すことはできない
      if (kind === "notice" && Math.abs(me0.x - (t.world || 0)) <= d1.VW / 2) continue;
      if (kind !== "npc") expect(Math.abs(me0.x - (t.world || 0)), `${kind}: 生徒は遠く（画面の外）にいる`).toBeGreaterThan(d1.VW / 2);
      await page.evaluate(() => { for (const x of document.querySelectorAll("#school-overlay .tap-say")) x.remove(); });
      await tap(page, testInfo, t.x, t.y);
      // 押した直後から、生徒が着くか教室に入るまで
      let saw = false;
      for (let k = 0; k < 30; k++) {
        await page.waitForTimeout(150);
        const d = await dbg(page);
        if (!d || d.scene !== "corridor" || d.me === undefined || (await page.evaluate(() => document.getElementById("school").hidden))) break;
        const now = (await touchables(page)).find((q) => q.id === t.id);
        // 拾った物は消える（押した物がなくなったら、吹き出しだけを見る）
        if (kind !== "npc" && now) {
          expect(now.x > 0 && now.x < vp.width, `${kind} ${t.id}: 押した物が画面の中（${k}）`).toBe(true);
        }
        const say = await page.evaluate(() => {
          const b = document.querySelector("#school-overlay .tap-say");
          if (!b) return null;
          const r = b.getBoundingClientRect();
          return { inside: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight };
        });
        if (say) { saw = true; expect(say.inside, `${kind}: 吹き出しが画面の中（${k}）`).toBe(true); }
        if (k === 2) await shot(page, testInfo, `047_押したあと_${label}_${kind}`);
        const arrived = Math.hypot(d.me.tx - d.me.x, d.me.ty - d.me.y) < 1;
        if (arrived && k > 3) {
          // 着いたときにも、吹き出しが残っている（言葉の出る物）
          if (saw) expect(await page.locator("#school-overlay .tap-say").count(), `${kind}: 着いたときも吹き出しがある`).toBeGreaterThan(0);
          break;
        }
      }
      done.push(kind);
    }
    expect(done, "確かめた種類").toEqual(expect.arrayContaining(["spot", "door"]));
  });
}

test("持ち物のボタン（047）: 廊下のどこまで動いても、ドアの名札に重ならない", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  for (const hash of ["#/", "#/jp/"]) {
    await corridor(page, hash);
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(450); // ボタンの置き場所は 0.4 秒ごとに見直す
      const hit = await page.evaluate(() => {
        const b = document.getElementById("items-open");
        if (!b || b.hidden) return ["ボタンがない"];
        const r = b.getBoundingClientRect();
        return [...document.querySelectorAll("#school .plate-label, #school .notice-board, #school .school-sign, #school-overlay > .tap-help, #school-top button, #school .school-map button")]
          .filter((e) => e.offsetParent !== null)
          .map((e) => ({ e, q: e.getBoundingClientRect() }))
          .filter(({ q }) => q.width && q.left < r.right && q.right > r.left && q.top < r.bottom && q.bottom > r.top)
          .map(({ e }) => (e.textContent || "").trim().slice(0, 12));
      });
      expect(hit, `${hash} ${i}: 持ち物のボタンに重なる名札`).toEqual([]);
      const d = await dbg(page);
      if (d.camX >= d.worldW - d.VW - 1) break;
      await swipe(page, testInfo, -Math.round(page.viewportSize().width * 0.5));
    }
  }
  await shot(page, testInfo, "047_持ち物のボタン");
});

test("額の壁（047）: 額の名前が、単語の途中で折れない", async ({ page }, testInfo) => {
  await corridor(page);
  await page.evaluate(() => { window.Mystery.peek().started = true; });
  await page.waitForTimeout(300);
  const t = (await touchables(page)).find((q) => q.id === "spot-frames");
  expect(t).toBeTruthy();
  await page.evaluate((x) => window.School._look(x), t.world);
  await page.waitForTimeout(250);
  await page.evaluate(() => window.School._fire("spot-frames"));
  await page.locator("#school-overlay .tap-say button", { hasText: "額を並べ替える" }).click();
  const p = page.locator(".mys-panel:not([hidden])");
  await expect(p.locator(".mys-frame").first()).toBeVisible();
  const r = await page.evaluate(() => {
    const out = [];
    for (const s of document.querySelectorAll(".mys-panel:not([hidden]) .mys-frame small")) {
      const tn = s.firstChild;
      if (!tn || tn.nodeType !== 3) continue;
      const text = tn.textContent;
      for (const m of text.matchAll(/[A-Za-z]{2,}/g)) {
        const rg = document.createRange();
        rg.setStart(tn, m.index); rg.setEnd(tn, m.index + m[0].length);
        const lines = new Set([...rg.getClientRects()].map((q) => Math.round(q.top)));
        if (lines.size > 1) out.push(m[0]);
      }
    }
    const row = document.querySelector(".mys-panel:not([hidden]) .mys-frames");
    const frames = [...document.querySelectorAll(".mys-panel:not([hidden]) .mys-frame")].map((f) => f.getBoundingClientRect());
    return { broken: out, side: row.scrollWidth <= row.clientWidth + 1, inside: frames.every((q) => q.left >= 0 && q.right <= innerWidth) };
  });
  await shot(page, testInfo, "047_額の壁");
  expect(r.broken, "単語の途中で折れた名前").toEqual([]);
  expect(r.side, "横にすべらせずに全部見える").toBe(true);
  expect(r.inside, "額が画面の中").toBe(true);
});

test("小窓の名前（047）: 「・」なし・空白入り・全角・英語の名前でも、同じ人として扱う", async ({ page }) => {
  const n = BYID.get(M.puzzles.name.answer);
  const ja = n.ja || n.name;
  const full = (s) => s.replace(/[A-Za-z0-9]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0)).replace(/ /g, "　");
  const variants = [ja.replace(/[・･]/g, ""), ja.replace(/[・･]/g, " "), ja.replace(/[・･]/g, "　"), n.name, n.name.toLowerCase(), full(n.name)].filter((v, i, a) => v && a.indexOf(v) === i);
  for (const v of variants) {
    await corridor(page);
    await page.evaluate((recs) => { const m = window.Mystery.peek(); m.started = true; m.solved = { box: true, lock: true, frames: true }; m.placed = recs.slice(); }, ["box", "lock", "frames"].map((k) => M.puzzles[k].reward));
    const t = (await touchables(page)).find((q) => q.id === "spot-principal");
    await page.evaluate((x) => window.School._look(x), t.world);
    await page.waitForTimeout(250);
    await page.evaluate(() => window.School._fire("spot-principal"));
    await page.locator("#school-overlay .tap-say button", { hasText: /扉を調べる|レコードをはめる|名前を答える/ }).click();
    const p = page.locator(".mys-panel:not([hidden])");
    await p.locator(".mys-name-in").fill(v);
    await p.locator(".mys-answer").click();
    await expect(page.locator("#office"), `入れ方 ${variants.indexOf(v) + 1}`).toBeVisible({ timeout: 5000 }); // 校長室は画面（指示書 074）
  }
});
