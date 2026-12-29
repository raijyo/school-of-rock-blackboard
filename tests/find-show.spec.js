// 指示書 072 の確認: 物やポスターを見つけたときの見せ場。
// 謎解きの物・文書・謎の見せ場は、名前を出すので写真を撮らない（数と決まった値で確かめる）。写真は学校のアイテムとポスターだけ
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const read = (f) => JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", f), "utf8"));
const T = read("trivia.json"), M = read("mystery.json"), M2 = read("mystery2.json"), MOT = read("find_motions.json").motions, G = read("graph.json");
const ASSIGNED = Object.fromEntries(Object.entries(MOT).flatMap(([m, ids]) => ids.map((i) => [i, m])));

test.use({ trace: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("f072")) { localStorage.clear(); sessionStorage.setItem("f072", "1"); }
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
const fire = (page, id) => page.evaluate((x) => window.School._fire(x), id);
const st = (page) => page.evaluate(() => window.Find._state());
async function corridor(page) {
  await page.goto("about:blank");
  await page.goto("index.html#/");
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect.poll(() => page.evaluate(() => !!(window.Items && window.Items.ready() && window.Find && window.Find._assigned())), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(300);
}
async function classroom(page, roomId) {
  await corridor(page);
  await page.evaluate((r) => window.School.enterClassroom(r), roomId);
  await expect.poll(async () => (await page.evaluate(() => window.School._room())).scene, { timeout: 15_000 }).toBe("classroom");
  await page.evaluate(() => window.School._speed(4));
  await expect.poll(async () => (await page.evaluate(() => window.School._room())).phase, { timeout: 20_000 }).toBe("seated");
}
async function tap(page, testInfo, x, y) {
  if (testInfo.project.use.hasTouch) await page.touchscreen.tap(Math.round(x), Math.round(y));
  else await page.mouse.click(Math.round(x), Math.round(y));
}
// いま見えている札（名前と説明）が画面の中にあるか
const cardIn = (page) => page.evaluate(() => {
  const out = [];
  for (const sel of [".fd-card", ".fd .cel-name", ".fd .fd-desc", ".fd .fd-tags", ".fd .fd-art"]) {
    const e = document.querySelector(sel);
    if (!e) continue;
    const r = e.getBoundingClientRect();
    if (r.width && (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1)) out.push(`${sel} ${Math.round(r.left)},${Math.round(r.top)}〜${Math.round(r.right)},${Math.round(r.bottom)}`);
  }
  return out;
});
const corridorItems = T.items.filter((x) => x.scene === "corridor");

test("見つけたとき（072）: 3つの場面で出る（気づく→手に入れる→見せる）。札ははみ出さず、物ごとの動きで、最後に持ち物へ飛び込んで数が1つ増える", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await corridor(page);
  const it = corridorItems[0];
  const phases = [];
  // 持ち物のボタンが跳ねたか、出た数（見張って覚える）
  await page.evaluate(() => {
    window.__bag = { bump: false, n: [] };
    const b = document.getElementById("items-open");
    if (b) new MutationObserver(() => { if (b.classList.contains("fd-bump")) window.__bag.bump = true; if (b.dataset.n && window.__bag.n[window.__bag.n.length - 1] !== b.dataset.n) window.__bag.n.push(b.dataset.n); }).observe(b, { attributes: true });
  });
  const t0 = Date.now();
  await fire(page, `spot-${it.spot}`);
  let bag = null, bumped = false, cardDone = false;
  for (let k = 0; k < 90; k++) {
    const s = await st(page);
    if (!s.kind) break;
    if (!phases.includes(s.phase)) phases.push(s.phase);
    if (s.phase === 3 && !cardDone) {
      cardDone = true;
      expect(s.motion, "物ごとの動き").toBe(ASSIGNED[it.id]);
      await expect(page.locator(".fd .cel-name")).toContainText(`${it.name}を手に入れた`);
      await expect(page.locator(".fd .fd-desc")).not.toHaveText("");
      await expect(page.locator(".fd .fd-tag").first()).toHaveText("はじめて見つけた");
      await expect(page.locator(".fd .fd-tag").nth(1)).toHaveText(`あと${T.items.length - 1}個`);
      expect(await cardIn(page), "札が画面の中").toEqual([]);
      await shot(page, testInfo, "072_見せる");
    }
    await page.waitForTimeout(50);
  }
  await page.waitForTimeout(300);
  const bagLog = await page.evaluate(() => window.__bag);
  bumped = bagLog.bump;
  bag = bagLog.n.join("→");
  const ms = Date.now() - t0;
  console.log(`FIND ${testInfo.project.name}: 場面 ${phases.join("→")} ${ms}ms 持ち物の数 ${bag}`);
  expect(phases.filter((p) => p > 0)).toEqual([1, 2, 3]);
  expect(ms, "2.5〜3.5秒ほど（確かめの待ち時間を含む）").toBeGreaterThan(2500);
  expect(ms).toBeLessThan(5000);
  expect(bumped, "持ち物のボタンが跳ねる").toBe(true);
  expect(bag, "持ち物の数が1つ増える").toBe("0→1");
});

test("見つけたとき（072）: 全部のアイテム・文書・謎・章の見せ場が最後まで出て、画面からはみ出さない。動きの割り当てがないアイテムはない", async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  await corridor(page);
  const motions = await page.evaluate(() => window.Find._motions());
  expect(new Set(Object.values(ASSIGNED)).size, "8種類以上").toBeGreaterThanOrEqual(8);
  for (const m of Object.values(ASSIGNED)) expect(motions, `動き ${m} の形がある`).toContain(m);
  const all = [
    ...T.items.map((x) => ({ kind: "item", id: x.id, name: x.name, desc: x.hint, art: x.id })),
    ...M.items.map((x) => ({ kind: "item", id: x.id, name: x.name, desc: x.hint, art: "memo" })),
    ...M2.items.map((x) => ({ kind: "item", id: x.id, name: x.name, desc: x.hint, art: "memo" })),
    ...Object.entries(M.docs).map(([id, d]) => ({ kind: "doc", id, text: `「${d.title}」をノートに書いた！`, to: "note", art: "memo" })),
    ...Object.entries(M2.docs).map(([id, d]) => ({ kind: "doc", id, text: `「${d.title}」をノートに書いた！`, to: "note", art: "memo" })),
    ...Object.keys(M.puzzles).map((id) => ({ kind: "solve", id, text: "謎が1つ解けた！", big: true, art: "memo" })),
    ...Object.keys(M2.puzzles).map((id) => ({ kind: "solve", id, text: "謎が1つ解けた！", big: true, art: "memo" })),
    { kind: "chapter", id: "name", text: "謎が全部解けた！ 第1章クリア", big: true, art: "memo" },
  ];
  let full = 0;
  for (const [i, o] of all.entries()) {
    await page.evaluate((x) => {
      const { art, ...rest } = x;
      window.Touch.celebrate({ ...rest, img: window.Items.artURL(art, 8), first: true, left: 2, count: 3 });
    }, o);
    await expect.poll(async () => (await st(page)).kind, { timeout: 3000, message: `${o.kind} ${o.id} が出る` }).toBe(o.kind);
    const s0 = await st(page);
    if (o.kind === "item") expect(s0.motion, `${o.id} の動き`).toBe(ASSIGNED[o.id]);
    // 種類ごとに1つは、押さずに最後まで見る。ほかは押して札まで進める
    const natural = i === 0 || all[i - 1].kind !== o.kind;
    if (!natural) await page.evaluate(() => window.Find.tap());
    await expect.poll(async () => (await st(page)).phase, { timeout: 3000 }).toBe(3);
    const bad = await cardIn(page);
    if (natural && (o.kind === "solve" || o.kind === "chapter" || bad.length)) {
      console.log(`FINDBOX ${o.kind} ${JSON.stringify(await page.evaluate(() => { const f = document.querySelector(".fd"); const r = f.getBoundingClientRect(); return { r: [r.left, r.top, r.width, r.height], ih: innerHeight, iw: innerWidth, cy: f.style.getPropertyValue("--cy"), sy: scrollY, n: document.querySelectorAll(".fd").length }; }))}`);
      await shot(page, testInfo, `072_${o.kind}`);
    }
    expect(bad, `${o.kind} ${o.id}: 札が画面の中`).toEqual([]);
    if (natural) { await expect.poll(async () => (await st(page)).kind, { timeout: 3000, message: `${o.kind} ${o.id} が終わる` }).toBeNull(); full++; }
    else await page.evaluate(() => window.Find.tap());
    await expect.poll(async () => (await st(page)).kind, { timeout: 2000 }).toBeNull();
  }
  expect(full, "種類ごとに最後まで見た").toBe(4);
});

test("見つけたとき（072）: 押すとすぐ札、もう一度押すと終わる。続けて2つ見つけても重ならず順に出る。途中で別の画面へ行っても固まらず、記録が抜けない", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await corridor(page);
  const [a, b] = corridorItems;
  await fire(page, `spot-${a.spot}`);
  await fire(page, `spot-${b.spot}`);
  await expect.poll(async () => (await st(page)).kind, { timeout: 2000 }).toBe("item");
  const s1 = await st(page);
  expect(s1.queue, "2つめは待つ").toBe(1);
  const vp = page.viewportSize();
  await tap(page, testInfo, vp.width / 2, vp.height * 0.55);
  await expect.poll(async () => (await st(page)).phase, { timeout: 500, message: "押すとすぐ札" }).toBe(3);
  expect(await page.locator(".celebrate").count(), "重ならない").toBe(1);
  await tap(page, testInfo, vp.width / 2, vp.height * 0.55);
  await expect.poll(async () => (await st(page)).text, { timeout: 1500, message: "2つめが出る" }).toContain(b.name);
  // 途中で別の画面（黒板）へ行く
  await page.evaluate(() => { location.hash = "#/room/rock/"; });
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 20_000 });
  await expect.poll(async () => (await st(page)).kind, { timeout: 6000, message: "終わる" }).toBeNull();
  const have = await page.evaluate(() => window.Items.have());
  expect(have).toEqual(expect.arrayContaining([a.id, b.id]));
  // そのあとも出せる
  await page.evaluate(() => window.Touch.celebrate({ kind: "item", id: "key", name: "確かめ", img: window.Items.artURL("key", 8) }));
  await expect.poll(async () => (await st(page)).kind, { timeout: 2000 }).toBe("item");
});

test("見つけたとき（072）: 動きを減らす設定では、動かさず、絵と名前と説明だけ", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await corridor(page);
  await fire(page, `spot-${corridorItems[0].spot}`);
  await expect(page.locator(".fd.calm")).toHaveCount(1, { timeout: 2000 });
  await expect(page.locator(".fd .cel-name")).toBeVisible();
  await expect(page.locator(".fd .fd-desc")).toBeVisible();
  await expect(page.locator(".fd .cel-img")).toBeVisible();
  expect(await page.locator(".fd .fd-rays, .fd .cel-bit, .fd .fd-spot").count(), "光の筋・紙吹雪なし").toBe(0);
  expect(await page.evaluate(() => document.querySelector(".fd .fd-art").getAnimations({ subtree: true }).length), "動かない").toBe(0);
});

test("見つけたとき（072）: 効果音は入れない限り鳴らない。入れると、見つけたときに鳴り、スマホでは震える", async ({ page }) => {
  await page.addInitScript(() => {
    window.__snd = { ctx: 0, osc: 0, vib: 0 };
    class FakeCtx {
      constructor() { window.__snd.ctx++; this.currentTime = 0; this.destination = {}; }
      createOscillator() { window.__snd.osc++; return { type: "", frequency: { setValueAtTime() {} }, connect: (g) => g, start() {}, stop() {} }; }
      createGain() { const g = { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (d) => d }; return g; }
    }
    window.AudioContext = FakeCtx;
    window.webkitAudioContext = FakeCtx;
    try { Object.defineProperty(navigator, "vibrate", { value: () => { window.__snd.vib++; return true; }, configurable: true }); } catch (_) { /* よい */ }
  });
  await corridor(page);
  await fire(page, `spot-${corridorItems[0].spot}`);
  await expect.poll(async () => (await st(page)).kind, { timeout: 2000 }).toBe("item");
  expect(await page.evaluate(() => window.__snd), "切ってあるときは鳴らず、震えない").toEqual({ ctx: 0, osc: 0, vib: 0 });
  await page.evaluate(() => window.Find._clear());
  await page.locator("#school-menu-open").click();
  await expect(page.locator("#school-sound")).toHaveText("🔈 効果音: 切");
  await page.locator("#school-sound").click();
  await expect(page.locator("#school-sound")).toHaveText("🔈 効果音: 入");
  await page.evaluate(() => { window.__snd.osc = 0; window.__snd.vib = 0; });
  await fire(page, `spot-${corridorItems[1].spot}`);
  await expect.poll(() => page.evaluate(() => window.__snd.osc), { timeout: 2000, message: "入れると鳴る" }).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.__snd.vib), "震える").toBeGreaterThan(0);
  await page.reload();
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await page.locator("#school-menu-open").click();
  await expect(page.locator("#school-sound"), "端末に覚える").toHaveText("🔈 効果音: 入");
});

test("ポスター（072）: 壁からはがれて大きな1枚になり、閉じると戻る。初めての1枚は「新しいポスター」。3種類を別々に数え、ポスター帳の数と合い、再読み込みしても残る", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await classroom(page, "rock");
  const total = await page.evaluate(() => window.School.posterAll().length);
  expect(total, "教室ごとに3枚").toBe(G.rooms.filter((r) => r.count >= 12).length * 3);
  const seenKinds = [];
  for (let k = 0; k < 4; k++) {
    await fire(page, "poster");
    await expect(page.locator(".fp .fp-sheet")).toBeVisible({ timeout: 2000 });
    await page.waitForTimeout(900);
    const key = await page.locator(".fp").getAttribute("data-key");
    const isNew = await page.locator(".fp .fp-new").count();
    expect(isNew, `${key}: 初めての1枚だけ「新しいポスター」`).toBe(k < 3 ? 1 : 0);
    seenKinds.push(key);
    const r = await page.evaluate(() => {
      const out = [];
      for (const sel of [".fp-sheet", ".fp-name", ".fp-head", ".fp-photo", ".fp-acts"]) {
        const e = document.querySelector(`.fp ${sel}`);
        const b = e.getBoundingClientRect();
        if (b.left < -2 || b.top < -2 || b.right > innerWidth + 2 || b.bottom > innerHeight + 2) out.push(`${sel} ${Math.round(b.left)},${Math.round(b.top)}〜${Math.round(b.right)},${Math.round(b.bottom)}`);
      }
      return out;
    });
    expect(r, "画面の中").toEqual([]);
    for (const sel of [".fp-name", ".fp-head"]) expect(parseFloat(await page.locator(`.fp ${sel}`).evaluate((e) => getComputedStyle(e).fontSize)), `${sel} は大きな字`).toBeGreaterThanOrEqual(17);
    if (k === 0) await shot(page, testInfo, "072_ポスター");
    await page.locator(".fp .fp-close").click();
    await expect(page.locator(".fp")).toHaveCount(0, { timeout: 1500 });
  }
  expect(new Set(seenKinds).size, "3種類").toBe(3);
  expect(seenKinds[3], "4回目は1回目と同じ種類").toBe(seenKinds[0]);
  const book = await page.evaluate(() => Object.keys(window.Find.posterBook().seen).sort());
  expect(book).toEqual([...new Set(seenKinds)].sort());
  // 黒板で見る
  await fire(page, "poster");
  await page.locator(".fp .fp-board").click();
  await expect(page.locator(".fp")).toHaveCount(0);
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 20_000 });
  // 生徒手帳: 「ポスター 3 / ○」。押すと、もう一度開く。再読み込みしても残る
  await corridor(page);
  await page.evaluate(() => window.__handbook.open());
  await expect(page.locator("#handbook .hb-stat", { hasText: "ポスター" })).toContainText(`3 / ${total}`);
  await expect(page.locator("#handbook .hb-poster:not(.none)")).toHaveCount(3);
  await expect(page.locator("#handbook .hb-poster.none")).toHaveCount(total - 3);
  await page.locator("#handbook .hb-poster:not(.none)").first().click();
  await expect(page.locator(".fp .fp-sheet")).toBeVisible({ timeout: 2000 });
  expect(await page.locator(".fp .fp-new").count(), "もう見た1枚").toBe(0);
  await page.locator(".fp .fp-close").click();
});

test("ポスター（072）: デバッグで全部そろい、やめると元に戻る", async ({ page }) => {
  test.setTimeout(120_000);
  const WORD = "テスト用の、べつの言葉";
  const salt = crypto.randomBytes(16);
  const hash = crypto.pbkdf2Sync(Buffer.from(WORD.normalize("NFKC"), "utf8"), salt, 1000, 32, "sha256").toString("hex");
  await page.route("**/data/debug.json*", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ salt: salt.toString("hex"), iterations: 1000, hash }) }));
  await classroom(page, "rock");
  await fire(page, "poster");
  await expect(page.locator(".fp .fp-sheet")).toBeVisible({ timeout: 2000 });
  await page.locator(".fp .fp-close").click();
  const total = await page.evaluate(() => window.School.posterAll().length);
  await corridor(page);
  await expect.poll(() => page.evaluate(() => !!(window.Mystery && window.Mystery.ready())), { timeout: 15_000 }).toBe(true);
  await page.evaluate(() => { location.hash = "#/about"; });
  await expect(page.locator("#about")).toBeVisible();
  await page.locator(".about-debug-open").click();
  await page.locator(".debug-word").fill(WORD);
  await page.locator(".debug-go").click();
  await expect(page.locator(".debug-msg")).toHaveText("全部のアイテムを入れ、謎も全部解けた状態にしました");
  expect(await page.evaluate(() => Object.keys(window.Find.posterBook().seen).length), "全部そろう").toBe(total);
  await page.evaluate(() => window.Find._clear());
  await page.locator(".debug-stop").first().click();
  await expect.poll(() => page.evaluate(() => (window.Find ? Object.keys(window.Find.posterBook().seen).length : -1)), { timeout: 20_000, message: "やめると元に戻る" }).toBe(1);
});

test("見つけたとき（072）: CPU を4倍遅くしたスマホで、始まりから終わりまで平均30fps以上", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith("スマホ"), "スマホの設定で測る");
  await corridor(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const fpsP = page.evaluate(() => new Promise((done) => {
    let n = 0; const t0 = performance.now();
    const f = (t) => { n++; if (t - t0 < 3000) requestAnimationFrame(f); else done((n * 1000) / (t - t0)); };
    requestAnimationFrame(f);
  }));
  await fire(page, `spot-${corridorItems[0].spot}`);
  const fps = await fpsP;
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  console.log(`FPS 見せ場 ${testInfo.project.name} CPU×4: ${fps.toFixed(1)} fps`);
  expect(fps).toBeGreaterThanOrEqual(30);
});

test("見つけたとき（072）: ツアーと校長の話の途中には割り込まず、終わってから出す", async ({ page }) => {
  await corridor(page);
  await page.evaluate(() => { window.__talk = true; const P = window.Principal; P._talking = () => window.__talk; });
  await page.evaluate(() => window.Touch.celebrate({ kind: "item", id: "key", name: "確かめ", img: window.Items.artURL("key", 8) }));
  await page.waitForTimeout(900);
  expect((await st(page)).kind, "校長の話の途中は出ない").toBeNull();
  expect((await st(page)).queue).toBe(1);
  await page.evaluate(() => { window.__talk = false; });
  await expect.poll(async () => (await st(page)).kind, { timeout: 2000, message: "話が終わったら出る" }).toBe("item");
  await page.evaluate(() => window.Find._clear());
  // ツアーの間（自分から出る言葉を待たせている間）も同じ
  await page.evaluate(() => window.Touch.hold(true));
  await page.evaluate(() => window.Touch.celebrate({ kind: "item", id: "pick", name: "確かめ2", img: window.Items.artURL("pick", 8) }));
  await page.waitForTimeout(900);
  expect((await st(page)).kind, "ツアーの途中は出ない").toBeNull();
  await page.evaluate(() => window.Touch.hold(false));
  await expect.poll(async () => (await st(page)).kind, { timeout: 2000, message: "ツアーが終わったら出る" }).toBe("item");
});
