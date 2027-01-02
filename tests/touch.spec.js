// 押せるものの決まり（指示書 023）の確認。スマホ（360×740・タッチ）と PC（1280×800・マウス）で動かす。
// 廊下・教室（ロック）・職員室で、School._touchables() に登録した押せるものを全部1つずつ押し、
// 0.1秒以内に押した場所が反応し（輪が出る）、起きたことの言葉か画面の変化が出ることを確かめる。
// あとで押せるものを足しても、登録すればここで自動で確かめられる。
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const { enterByMap } = require("./school-helpers");
const fs = require("fs");
const path = require("path");

const PUBLIC = "https://raijyo.github.io/school-of-rock-blackboard/index.html";
// 押したあとに出る言葉に、実在の人（graph.json の名前）が入っているか（指示書 038 の決まり）
const NAMES = [...new Set(require("./graph-data").loadGraph().nodes.flatMap((n) => [n.name, n.ja]).filter((x) => x && x.length >= 2))];
const hasRealName = (text) => NAMES.some((nm) => text.includes(nm));
// 指示書 041 からは、アイテムが手に入る・使える（どこで見つかるかを言う）ことも、押したあとの中身になる
const ITEM_NAMES = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "trivia.json"), "utf8")).items.map((x) => x.name);
// 指示書 042 の謎解き: 文書（日誌など）とアイテムが手に入る、仕掛けの画面へ進める
const MYS = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "mystery.json"), "utf8"));
ITEM_NAMES.push(...MYS.items.map((x) => x.name), ...Object.values(MYS.docs).map((x) => x.title), "校長室");
// 指示書 069: 謎解きを始める前の額の壁（ホール）の布は、押すと「まだ布がかかっている」とだけ言う（謎解きの額のこと）
ITEM_NAMES.push("まだ布がかかっている");
const aboutItem = (text) => ITEM_NAMES.some((nm) => text.includes(nm));
function realRule(done, where) {
  for (const d of done) if (d.kind === "act" && d.result === "say") expect(hasRealName(d.text) || aboutItem(d.text), `${where}の${d.name}: 押したあとに実在の人・作品の名前か、アイテムのことが出る（「${d.text}」）`).toBe(true);
}

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e) + (e.stack || "")));
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

// 初めの案内を見たことにする（押す確認の邪魔をしないように）／まっさらにする
const seenTour = (page) => page.addInitScript(() => {
  try {
    localStorage.clear();
    for (const k of ["corridor", "classroom", "staff", "board"]) localStorage.setItem(`touch.tour.${k}`, "1");
  } catch (_) { /* 使えなくてもよい */ }
});
const freshOnce = (page) => page.addInitScript(() => {
  try { if (!sessionStorage.getItem("t-kept")) { localStorage.clear(); sessionStorage.setItem("t-kept", "1"); } } catch (_) { /* 使えなくてもよい */ }
});

const scene = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene);
const touchables = (page) => page.evaluate(() => window.School._touchables());

async function corridor(page, base = "index.html", hash = "#/") {
  await page.goto("about:blank");
  await page.goto(`${base}${hash}`);
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(600);
}
async function classroom(page, base = "index.html", n = 0) {
  await corridor(page, base);
  await enterByMap(page, page.locator(".school-map .map-room").nth(n));
  await expect.poll(async () => (await page.evaluate(() => window.School._room())).scene, { timeout: 15_000 }).toBe("classroom");
  if (base === "index.html") await page.evaluate(() => window.School._speed(4));
  await expect.poll(async () => (await page.evaluate(() => window.School._room())).phase, { timeout: 15_000 }).toBe("seated");
}
async function staffRoom(page, base = "index.html") {
  await page.goto("about:blank");
  await page.goto(`${base}#/staff/`);
  await expect.poll(async () => (await page.evaluate(() => window.School && window.School._staff && window.School._staff().scene)), { timeout: 30_000 }).toBe("staff");
  await page.waitForTimeout(600);
}

// 指（スマホ）かマウス（PC）で1回押す
async function tap(page, testInfo, x, y) {
  if (testInfo.project.use.hasTouch) await page.touchscreen.tap(Math.round(x), Math.round(y));
  else await page.mouse.click(Math.round(x), Math.round(y));
}

// 押す前に、押した瞬間の時刻を記録する用意
// 輪は、押したあとすぐに画面が移ると消えてしまうので、出た時刻を見張って覚えておく
const armTimer = (page) => page.evaluate(() => {
  window.__down = 0;
  window.__ripple = 0;
  addEventListener("pointerdown", () => { window.__down = performance.now(); }, { capture: true, once: true });
  if (window.__rippleObs) window.__rippleObs.disconnect();
  window.__rippleObs = new MutationObserver((ms) => {
    for (const m of ms) for (const n of m.addedNodes) if (!window.__ripple && n.classList && n.classList.contains("tap-ripple")) window.__ripple = +n.dataset.t || performance.now();
  });
  window.__rippleObs.observe(document.body, { childList: true, subtree: true });
});
// 押してから輪が出るまでの秒数（輪がなければ null）
const rippleDelay = (page) => page.evaluate(() => {
  const r = document.querySelector("#school-overlay .tap-ripple");
  const t = window.__ripple || (r ? +r.dataset.t : 0);
  return t && window.__down ? (t - window.__down) / 1000 : null;
});

// 押した結果が見えるか（言葉、名札、先生のメニュー、日直の札、向かっている印、画面の移動）
async function resultShown(page, entry) {
  return page.evaluate((e) => {
    const vis = (sel) => [...document.querySelectorAll(sel)].some((el) => !el.hidden && el.getBoundingClientRect().width > 0);
    if (e.result === "say") {
      const s = document.querySelector("#school-overlay .tap-say");
      return !!(s && s.textContent.trim() && s.getBoundingClientRect().width > 0);
    }
    if (e.result === "tag") return vis("#school-overlay .name-tag");
    if (e.result === "menu") return vis("#school-overlay .staff-menu");
    if (e.result === "dialog") return vis("#school-overlay .duty-info");
    if (e.result === "poster") return vis(".fp .fp-sheet"); // 教室のポスターは大きな1枚になる（指示書 072）
    if (e.result === "go") return vis("#school-overlay .tap-going") || location.hash !== e.hash || document.getElementById("school").hidden || (window.School._room().phase === "zoom");
    return false;
  }, entry);
}

// 1つ押して、0.1秒以内の反応と、結果を確かめる。結果の記録を返す
async function pressOne(page, testInfo, t) {
  const hash = await page.evaluate(() => location.hash);
  const before = (await page.evaluate(() => window.School._touchLog())).length;
  await armTimer(page);
  await tap(page, testInfo, t.x, t.y);
  const delay = await rippleDelay(page);
  if (delay == null) {
    // 分からないときの手がかり（押した場所にあったもの、押した記録）
    const why = await page.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y);
      return { at: el ? `${el.tagName}.${el.className}` : null, log: window.School._touchLog().slice(-3), room: window.School._room().phase || null };
    }, { x: t.x, y: t.y });
    console.log(`NORIPPLE ${testInfo.project.name} ${t.id} ${JSON.stringify(t)} ${JSON.stringify(why)}`);
  }
  expect(delay, `${t.name}: 押した場所に輪が出る`).not.toBeNull();
  expect(delay, `${t.name}: 0.1秒以内に反応する`).toBeLessThan(0.1);
  await expect.poll(async () => (await page.evaluate(() => window.School._touchLog())).slice(before).map((x) => x.id), { timeout: 3000, message: `${t.name} が押せた` }).toContain(t.id);
  const e = (await page.evaluate(() => window.School._touchLog())).slice(before).find((x) => x.id === t.id);
  await expect.poll(() => resultShown(page, { ...e, hash }), { timeout: 3000, message: `${t.name}: 結果（${e.result}）が見える` }).toBe(true);
  return { id: t.id, name: t.name, kind: t.kind, result: e.result, text: e.text, delay };
}

// 目印と札が、人の顔・名札・黒板の字・ボタンに重ならない
const overlaps = (page) => page.evaluate(() => {
  const rects = (sel) => [...document.querySelectorAll(sel)].filter((el) => !el.hidden && getComputedStyle(el).display !== "none")
    .map((el) => ({ el, r: el.getBoundingClientRect() })).filter((x) => x.r.width > 0 && x.r.height > 0);
  const marks = rects("#school-overlay .tap-mark, #school-overlay .tap-tag");
  const avoid = rects("#school-overlay .seat-face, #school-overlay .seat-name, #school-overlay .staff-name, #school-overlay .board-name, #school-overlay .plate-label, #school-overlay .notice-board, #school-overlay .duty, #school button, #school-overlay .school-map");
  const out = [];
  for (const m of marks) for (const a of avoid) {
    const w = Math.min(m.r.right, a.r.right) - Math.max(m.r.left, a.r.left), h = Math.min(m.r.bottom, a.r.bottom) - Math.max(m.r.top, a.r.top);
    if (w > 1 && h > 1) out.push(`${m.el.className}「${m.el.textContent}」×${a.el.className}「${(a.el.textContent || "").slice(0, 12)}」`);
  }
  return { marks: marks.length, out };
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

// 動く・移る順: その場で起きるもの → 閉じた教室 → 歩いて向かうドア → 画面が移るもの（掲示板・黒板）は最後
const order = (t) => (t.id === "notice" || t.id === "board" || t.id === "s-news" ? 3 : t.kind === "act" ? 0 : t.id === "duty" ? 1 : 2);

test("押せるもの（023）: 廊下の押せるものを全部押すと、0.1秒以内に反応し、結果が出る", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await seenTour(page);
  await corridor(page);
  // 窓からのぞく人（指示書 053）は数秒で引っ込むので、tests/window-faces.spec.js で確かめる
  // 自分の生徒（生徒手帳。指示書 052）は手帳が開いてほかを押せなくなるので、tests/handbook.spec.js で確かめる
  // 校内News の掲示板（指示書 050）も画面が移るもので、掲示板（notice）と両方は1回で押せないので、tests/news-board.spec.js で確かめる
  // 今日の時間割の紙（指示書 125）も画面が移るので、すぐ下の確認で1つだけ押す
  const list = (await touchables(page)).filter((t) => !t.id.startsWith("peek-") && t.id !== "me" && t.id !== "news" && t.id !== "today" && t.id !== "rock").sort((a, b) => order(a) - order(b));
  expect(list.length, "登録した押せるもの").toBeGreaterThanOrEqual(15);
  const done = [];
  for (const t0 of list) {
    if (t0.world != null) { await page.evaluate((x) => window.School._look(x), t0.world); await page.waitForTimeout(250); }
    // 前に押したものの言葉（ボタンつきは指で押せる）が、次に押すもの（廊下の生徒など）に重ならないように消しておく
    await page.evaluate(() => { for (const s of document.querySelectorAll("#school-overlay .tap-say")) s.remove(); });
    let t = (await touchables(page)).find((q) => q.id === t0.id);
    if (!t && t0.id === "spot-cloth") continue; // 額の壁の布（指示書 069）は、日誌や校長室の扉を押して謎解きが始まると消える
    // 歩いている生徒は、ドアの名札や案内図の下を通る。上に名札などがあるときはそちらが押されるので、
    // 生徒は「上に何もない生徒」を1人選んで押す（生徒はみな同じ「話しかける」。指示書 039）
    if (t0.id.startsWith("npc-")) {
      if (done.some((d) => d.id.startsWith("npc-"))) continue;
      const free = () => page.evaluate(() => window.School._touchables().filter((q) => q.id.startsWith("npc-")).map((q) => {
        const el = document.elementFromPoint(q.x, q.y);
        return { ...q, at: el ? `${el.tagName}.${typeof el.className === "string" ? el.className : ""}` : "none" };
      }));
      // 生徒は歩いて画面の外へ行くので、1人ずつ見に行く。見つけたときの一覧の生徒をそのまま押す
      // （見つけたあとで一覧を取り直すと、その間に生徒が画面の外へ出て、押す相手がいなくなることがあった）
      let k = 0, all = [];
      await expect.poll(async () => {
        all = await free();
        if (all.some((q) => q.at.startsWith("CANVAS"))) return true;
        const q = all[k++ % all.length];
        if (q && q.world != null) { await page.evaluate((x) => window.School._look(x), q.world); await page.waitForTimeout(300); }
        all = await free();
        return all.some((x) => x.at.startsWith("CANVAS"));
      }, { timeout: 20_000, message: "上に何もない生徒がいる" }).toBe(true);
      console.log(`NPCAT ${testInfo.project.name} ${all.map((q) => `${q.id}:${q.at}`).join(" ")}`);
      t = all.find((q) => q.at.startsWith("CANVAS"));
    }
    if (!t) throw new Error(`${t0.id} が一覧から消えた。直前に押したもの: ${done.slice(-3).map((d) => `${d.name}=${d.result}`).join(" / ")}、画面: ${JSON.stringify(await page.evaluate(() => [location.hash, window.School._debug().scene]))}、${testInfo.jsErrors.join(" ")}`);
    const r = await pressOne(page, testInfo, t);
    done.push(r);
    await page.evaluate(() => { window.School._stopWalk(); window.School._resetTouch(); });
    if (t.id === "notice") break;
    await page.waitForTimeout(150);
  }
  console.log(`TOUCH 廊下 ${testInfo.project.name}: ${done.map((d) => `${d.name}=${d.result}${d.text ? `「${d.text}」` : ""}(${(d.delay * 1000).toFixed(0)}ms)`).join(" / ")}`);
  expect(done.length, "押したもの（生徒は1人）").toBe(list.filter((q) => !q.id.startsWith("npc-")).length + (list.some((q) => q.id.startsWith("npc-")) ? 1 : 0));
  realRule(done, "廊下");
});

test("押せるもの（023・125）: 廊下の「今日の時間割」の紙を押すと、0.1秒以内に反応し、近くへ歩いてから時間割が開く", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await seenTour(page);
  await corridor(page);
  let t = (await touchables(page)).find((q) => q.id === "today");
  expect(t, "今日の時間割の紙").toBeTruthy();
  if (t.world != null) { await page.evaluate((x) => window.School._look(x), t.world); await page.waitForTimeout(250); t = (await touchables(page)).find((q) => q.id === "today"); }
  const r = await pressOne(page, testInfo, t);
  console.log(`TOUCH 今日の時間割 ${testInfo.project.name}: ${r.result}(${(r.delay * 1000).toFixed(0)}ms)`);
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 20_000 }).toBe("#/today/");
});

test("押せるもの（023）: ホールの「ロックの街めぐり」の板書を押すと、0.1秒以内に反応し、近くへ歩いてから板書が大きく開く", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await seenTour(page);
  await corridor(page);
  let t = (await touchables(page)).find((q) => q.id === "rock");
  expect(t, "ロックの街めぐりの板書").toBeTruthy();
  if (t.world != null) { await page.evaluate((x) => window.School._look(x), t.world); await page.waitForTimeout(250); t = (await touchables(page)).find((q) => q.id === "rock"); }
  await pressOne(page, testInfo, t);
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 20_000 }).toBe("#/rock/");
  await expect(page.locator("#rock .rk-svg")).toBeVisible();
});

test("廊下: ドアに入りかけたところで止めても、画面が止まらず、廊下を続けられる", async ({ page }, testInfo) => {
  await seenTour(page);
  await corridor(page);
  const door = (await touchables(page)).find((t) => t.id === "door-rock");
  if (door.world != null) await page.evaluate((x) => window.School._meTo(x), door.world);
  await page.waitForTimeout(250);
  const at = (await touchables(page)).find((t) => t.id === "door-rock");
  await tap(page, testInfo, at.x, at.y);
  await expect.poll(() => page.evaluate(() => window.School._debug().entering), { timeout: 15_000, intervals: [20] }).toBeGreaterThan(0);
  await page.evaluate(() => window.School._stopWalk());
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => [window.School._debug().scene, window.School._debug().entering])).toEqual(["corridor", 0]);
  expect((await touchables(page)).some((t) => t.id === "door-pop"), "ほかのドアが押せる").toBe(true);
});

test("押せるもの（023）: 教室（ロック）の押せるものを全部押すと、0.1秒以内に反応し、結果が出る", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await seenTour(page);
  await classroom(page);
  await page.evaluate(() => window.School._holdTeacher(true));
  const list = (await touchables(page)).sort((a, b) => order(a) - order(b));
  expect(list.some((t) => t.id === "poster") && list.some((t) => t.id === "prop-left") && list.some((t) => t.id === "clock"), "ポスター・楽器・時計が押せる").toBe(true);
  expect(list.some((t) => t.id === "window"), "窓は押せるものから外した（指示書 038）").toBe(false);
  const done = [];
  for (const t0 of list) {
    const t = (await touchables(page)).find((q) => q.id === t0.id);
    done.push(await pressOne(page, testInfo, t));
    if (t.id === "board") break;
    await page.evaluate(() => { if (window.Find) { window.Find.closePoster(true); window.Find.end(); } window.School._resetTouch(); });
    await page.waitForTimeout(150);
  }
  console.log(`TOUCH 教室 ${testInfo.project.name}: ${done.map((d) => `${d.name}=${d.result}${d.text ? `「${d.text}」` : ""}(${(d.delay * 1000).toFixed(0)}ms)`).join(" / ")}`);
  expect(done.length).toBe(list.length);
  realRule(done, "教室");
});

test("押せるもの（023）: 職員室の押せるものを全部押すと、0.1秒以内に反応し、結果が出る", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await seenTour(page);
  await staffRoom(page);
  const list = (await touchables(page)).sort((a, b) => order(a) - order(b));
  expect(list.some((t) => t.id === "s-calendar") && list.some((t) => t.id === "s-whiteboard"), "カレンダーと予定表が押せる").toBe(true);
  for (const id of ["s-pot", "s-window"]) expect(list.some((t) => t.id === id), `${id} は押せるものから外した（指示書 038）`).toBe(false);
  const done = [];
  for (const t0 of list) {
    const t = (await touchables(page)).find((q) => q.id === t0.id);
    done.push(await pressOne(page, testInfo, t));
    await page.evaluate(() => window.School._resetTouch());
    await page.waitForTimeout(150);
  }
  console.log(`TOUCH 職員室 ${testInfo.project.name}: ${done.map((d) => `${d.name}=${d.result}${d.text ? `「${d.text}」` : ""}(${(d.delay * 1000).toFixed(0)}ms)`).join(" / ")}`);
  expect(done.length).toBe(list.length);
  realRule(done, "職員室");
});

test("押せるもの（023）: 同じものを何度も押すと、違う反応が返る", async ({ page }, testInfo) => {
  await seenTour(page);
  await staffRoom(page);
  const texts = [];
  for (let i = 0; i < 3; i++) {
    const t = (await touchables(page)).find((q) => q.id === "s-whiteboard");
    await pressOne(page, testInfo, t);
    texts.push((await page.evaluate(() => window.School._touchLog())).pop().text);
    await page.evaluate(() => window.School._resetTouch());
    await page.waitForTimeout(200);
  }
  expect(new Set(texts).size, texts.join(" / ")).toBeGreaterThanOrEqual(2);
});

for (const [label, open] of [["廊下", (p) => corridor(p)], ["教室", (p) => classroom(p)], ["職員室", (p) => staffRoom(p)]]) {
  test(`押せるもの（023）: ${label}の目印と札は、顔・名札・黒板の字・ボタンに重ならない（ふだんと「？」のとき）`, async ({ page }) => {
    await seenTour(page);
    await open(page);
    if (label === "教室") await page.evaluate(() => window.School._holdTeacher(true));
    await page.waitForTimeout(800);
    // 先生の顔が出たり引っこんだりした直後は、次の置き直し（0.12秒ごと）までずれることがあるので、少し待って見直す
    const settled = async () => { let o = await overlaps(page); for (let i = 0; i < 4 && o.out.length; i++) { await page.waitForTimeout(150); o = await overlaps(page); } return o; };
    const a = await settled();
    expect(a.marks, "目印が出ている").toBeGreaterThan(0);
    expect(a.out, "ふだん").toEqual([]);
    await page.locator("#school-overlay .tap-help").click();
    await page.waitForTimeout(500);
    const b = await settled();
    expect(b.out, "「？」を押したとき").toEqual([]);
    expect(await page.locator("#school-overlay .tap-mark.glow").count(), "「？」で全部が光る").toBeGreaterThan(0);
    expect(await page.locator("#school-overlay .tap-tag").count(), "「？」で名前が出る").toBeGreaterThan(0);
  });
}

test("押せるもの（023）: 初めの案内は1回だけ出て、「？」でもう一度見られる", async ({ page }) => {
  await freshOnce(page);
  await corridor(page);
  await expect(page.locator("#school-overlay .tap-banner")).toBeVisible({ timeout: 4000 });
  await expect(page.locator("#school-overlay .tap-banner")).toContainText("光っているものは押せます");
  // 光るのは順に始まるので、少し待って数える
  await expect.poll(() => page.locator("#school-overlay .tap-mark.glow").count(), { timeout: 3000 }).toBeGreaterThan(0);
  // 開き直すと、もう出ない
  await page.reload();
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(2500);
  expect(await page.locator("#school-overlay .tap-banner").count(), "2回目は出ない").toBe(0);
  // 「？」で、全部が光って名前が出る（3秒ほど）
  await page.locator("#school-overlay .tap-help").click();
  await page.waitForTimeout(300);
  expect(await page.locator("#school-overlay .tap-mark.glow").count()).toBeGreaterThan(0);
  expect(await page.locator("#school-overlay .tap-tag").count()).toBeGreaterThan(0);
  await page.waitForTimeout(3300);
  expect(await page.locator("#school-overlay .tap-mark.glow").count(), "3秒ほどで戻る").toBe(0);
});

test("押せるもの（023）: 動きを減らす設定では、弾む・光る動きを止める", async ({ page }) => {
  await seenTour(page);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await corridor(page);
  await page.locator("#school-overlay .tap-help").click();
  await page.waitForTimeout(300);
  const anim = await page.evaluate(() => [...document.querySelectorAll("#school-overlay .tap-mark")].map((m) => getComputedStyle(m).animationName));
  expect(anim.length).toBeGreaterThan(0);
  expect(anim.every((a) => a === "none"), anim.join(",")).toBe(true);
});

test("押せるもの（023）: PC でマウスを乗せると、名前と起きることの札が出て、指の形になる", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "マウスは PC だけ");
  await seenTour(page);
  await staffRoom(page);
  const t = (await touchables(page)).find((q) => q.id === "s-whiteboard");
  await page.mouse.move(t.x, t.y);
  await expect(page.locator("#school-overlay .tap-tag", { hasText: "予定表: 読む" })).toBeVisible({ timeout: 2000 });
  expect(await page.evaluate(() => getComputedStyle(document.getElementById("school-canvas")).cursor)).toBe("pointer");
  await page.mouse.move(5, 400);
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => getComputedStyle(document.getElementById("school-canvas")).cursor)).toBe("default");
});

test("押せるもの（023）: 年表のボタンは、長押し（PCはマウスを乗せる）で説明が出て、押した結果が言葉でも出る", async ({ page }, testInfo) => {
  await seenTour(page);
  await page.goto("about:blank");
  await page.goto("index.html#/room/rock/");
  // ズームの部品は「🔍 ズーム」で出す（指示書 003）
  await expect(page.locator("#zoom-toggle")).toBeVisible({ timeout: 30_000 });
  await page.locator("#zoom-toggle").click();
  await expect(page.locator(".tap-note")).toContainText("ズームのボタンを出しました");
  await expect(page.locator("#zoom-fit")).toBeVisible();
  if (!testInfo.project.use.hasTouch) { await page.mouse.move(640, 60); await page.waitForTimeout(500); } // 「ズーム」のボタンの説明を消す
  await page.waitForTimeout(800);
  const fit = page.locator("#zoom-fit");
  // ズームの部品は使い終わって6秒で閉じる（指示書 003）。確認の機械が遅いと、長押しの前に閉じて下の人を押してしまうので、
  // 長押しの直前に、開いていることを確かめてから位置を測る
  const cdp = testInfo.project.use.hasTouch ? await page.context().newCDPSession(page) : null;
  // それでも、位置を測ってから押すまでの間に閉じることがあるので、説明が出なければ、開き直して押し直す（3回まで）
  for (let n = 1; ; n++) {
    if (!(await fit.isVisible())) { await page.locator("#zoom-toggle").click(); await expect(fit).toBeVisible(); }
    const b = await fit.boundingBox();
    if (testInfo.project.use.hasTouch) {
      const pt = { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2), id: 0, radiusX: 2, radiusY: 2, force: 1 };
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [pt] });
      await page.waitForTimeout(700);
    } else await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    const shown = await expect(page.locator(".tap-tip")).toContainText("全体", { timeout: 2000 }).then(() => null, (e) => e);
    if (testInfo.project.use.hasTouch) await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    if (!shown) break;
    if (n === 3 || (await fit.isVisible())) throw shown; // 部品が開いたままなのに説明が出ないのは、本当の間違い
  }
  // ズームの部品は、使い終わって6秒たつと閉じる（指示書 003）。確認の機械が遅くて閉じていたら、もう一度出してから押す
  if (!(await fit.isVisible())) {
    // 手がかり: そのときの画面と、見えていない理由
    const why = await page.evaluate(() => {
      const st = (q) => { const e = document.querySelector(q); if (!e) return "なし"; const c = getComputedStyle(e); const r = e.getBoundingClientRect(); return `${c.display}/${c.visibility}/${e.hidden ? "hidden" : ""}/${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.x)},${Math.round(r.y)}`; };
      return { hash: location.hash, school: st("#school"), classroom: st("#classroom"), toggle: st("#zoom-toggle"), box: st(".zoom"), boxCls: (document.querySelector(".zoom") || {}).className, body: document.body.className, panel: st("#panel") };
    });
    console.log(`ZOOMWHY ${testInfo.project.name} ${JSON.stringify(why)}`);
    await shot(page, testInfo, "年表のボタン_見えない");
    await page.locator("#zoom-toggle").click();
  }
  await fit.click();
  await expect(page.locator(".tap-note")).toContainText("全体を表示しました");
  await page.locator("#zoom-home").click();
  await expect(page.locator(".tap-note")).toContainText("真ん中の人へ戻りました");
});

// 何も教わらずに見て分かるかを確かめる画像（前は公開中のページ、後はこのブランチ）。廊下・ロックの教室・職員室
for (const [label, open] of [["廊下", (p, base) => corridor(p, base)], ["ロックの教室", (p, base) => classroom(p, base)], ["職員室", (p, base) => staffRoom(p, base)]]) {
  test(`押せるもの（023）: 画像 ${label}（前と後）`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.clock.setFixedTime(new Date("2026-12-24T03:00:00Z"));
    await seenTour(page);
    for (const [when, base] of [["前", PUBLIC], ["後", "index.html"]]) {
      await open(page, base);
      await page.waitForTimeout(1500);
      await shot(page, testInfo, `023_${label}_${when}`);
      if (when === "後") {
        await page.locator("#school-overlay .tap-help").click();
        await page.waitForTimeout(700);
        await shot(page, testInfo, `023_${label}_後_？`);
      }
    }
  });
}

// 指示書 018 の「023 の小さな直し」
test("押せるもの（018 で直した）: 初めの案内の文の上に、札や目印が重ならない", async ({ page }, testInfo) => {
  await freshOnce(page);
  await page.goto("about:blank");
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await expect(page.locator("#school-overlay .tap-banner")).toBeVisible({ timeout: 4000 });
  let worst = [];
  for (let k = 0; k < 10; k++) {
    await page.waitForTimeout(200);
    const o = await page.evaluate(() => {
      const b = document.querySelector("#school-overlay .tap-banner");
      if (!b) return null;
      const br = b.getBoundingClientRect();
      return [...document.querySelectorAll("#school-overlay .tap-tag, #school-overlay .tap-mark")].map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => Math.min(r.right, br.right) - Math.max(r.left, br.left) > 1 && Math.min(r.bottom, br.bottom) - Math.max(r.top, br.top) > 1)
        .map(({ el }) => el.textContent);
    });
    if (o === null) break;
    if (k >= 1 && o.length) worst = o; // 出た直後の 0.2 秒は、次の並べ直しを待つ
    if (k === 2) await shot(page, testInfo, "018_023_案内と札");
  }
  expect(worst, "案内の文に重なった札・目印").toEqual([]);
});

test("押せるもの（038）: 動くだけのしかけ（ポット・窓）は、絵は残り、目印も札も出ず、押しても反応しない（黒電話・戸棚・鉢植え・書類の棚は 041 で中身が付いた）", async ({ page }, testInfo) => {
  await seenTour(page);
  await staffRoom(page);
  const ids = ["s-pot", "s-window"];
  const all = await touchables(page);
  for (const id of ids) expect(all.find((t) => t.id === id), `${id} は登録しない`).toBeUndefined();
  // 「？」で全部光らせても、外したものの目印と札は出ない
  await page.locator("#school-overlay .tap-help").click();
  await page.waitForTimeout(500);
  for (const id of ids) {
    await expect(page.locator(`#school-overlay .tap-mark[data-id="${id}"]`)).toHaveCount(0);
    await expect(page.locator(`#school-overlay .tap-tag[data-id="${id}"]`)).toHaveCount(0);
  }
  await shot(page, testInfo, "038_職員室_外したしかけ");
});
