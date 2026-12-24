// 押せるものの決まり（指示書 023）の確認。スマホ（360×740・タッチ）と PC（1280×800・マウス）で動かす。
// 廊下・教室（ロック）・職員室で、School._touchables() に登録した押せるものを全部1つずつ押し、
// 0.1秒以内に押した場所が反応し（輪が出る）、起きたことの言葉か画面の変化が出ることを確かめる。
// あとで押せるものを足しても、登録すればここで自動で確かめられる。
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

const PUBLIC = "https://raijyo.github.io/school-of-rock-blackboard/index.html";

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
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
  await page.locator(".school-map .map-room").nth(n).click();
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
const armTimer = (page) => page.evaluate(() => {
  window.__down = 0;
  addEventListener("pointerdown", () => { window.__down = performance.now(); }, { capture: true, once: true });
});
// 押してから輪が出るまでの秒数（輪がなければ null）
const rippleDelay = (page) => page.evaluate(() => {
  const r = document.querySelector("#school-overlay .tap-ripple");
  return r && window.__down ? (+r.dataset.t - window.__down) / 1000 : null;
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
const order = (t) => (t.id === "notice" || t.id === "board" ? 3 : t.kind === "act" ? 0 : t.id === "duty" ? 1 : 2);

test("押せるもの（023）: 廊下の押せるものを全部押すと、0.1秒以内に反応し、結果が出る", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await seenTour(page);
  await corridor(page);
  const list = (await touchables(page)).sort((a, b) => order(a) - order(b));
  expect(list.length, "登録した押せるもの").toBeGreaterThanOrEqual(15);
  const done = [];
  for (const t0 of list) {
    if (t0.world != null) { await page.evaluate((x) => window.School._look(x), t0.world); await page.waitForTimeout(250); }
    const t = (await touchables(page)).find((q) => q.id === t0.id);
    const r = await pressOne(page, testInfo, t);
    done.push(r);
    await page.evaluate(() => { window.School._stopWalk(); window.School._resetTouch(); });
    if (t.id === "notice") break;
    await page.waitForTimeout(150);
  }
  console.log(`TOUCH 廊下 ${testInfo.project.name}: ${done.map((d) => `${d.name}=${d.result}${d.text ? `「${d.text}」` : ""}(${(d.delay * 1000).toFixed(0)}ms)`).join(" / ")}`);
  expect(done.length).toBe(list.length);
});

test("押せるもの（023）: 教室（ロック）の押せるものを全部押すと、0.1秒以内に反応し、結果が出る", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await seenTour(page);
  await classroom(page);
  await page.evaluate(() => window.School._holdTeacher(true));
  const list = (await touchables(page)).sort((a, b) => order(a) - order(b));
  expect(list.some((t) => t.id === "window") && list.some((t) => t.id === "poster") && list.some((t) => t.id === "prop-left"), "窓・ポスター・楽器が押せる").toBe(true);
  const done = [];
  for (const t0 of list) {
    const t = (await touchables(page)).find((q) => q.id === t0.id);
    done.push(await pressOne(page, testInfo, t));
    if (t.id === "board") break;
    await page.evaluate(() => window.School._resetTouch());
    await page.waitForTimeout(150);
  }
  console.log(`TOUCH 教室 ${testInfo.project.name}: ${done.map((d) => `${d.name}=${d.result}${d.text ? `「${d.text}」` : ""}(${(d.delay * 1000).toFixed(0)}ms)`).join(" / ")}`);
  expect(done.length).toBe(list.length);
});

test("押せるもの（023）: 職員室の押せるものを全部押すと、0.1秒以内に反応し、結果が出る", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await seenTour(page);
  await staffRoom(page);
  const list = (await touchables(page)).sort((a, b) => order(a) - order(b));
  expect(list.some((t) => t.id === "s-phone") && list.some((t) => t.id === "s-whiteboard"), "黒電話と予定表が押せる").toBe(true);
  const done = [];
  for (const t0 of list) {
    const t = (await touchables(page)).find((q) => q.id === t0.id);
    done.push(await pressOne(page, testInfo, t));
    await page.evaluate(() => window.School._resetTouch());
    await page.waitForTimeout(150);
  }
  console.log(`TOUCH 職員室 ${testInfo.project.name}: ${done.map((d) => `${d.name}=${d.result}${d.text ? `「${d.text}」` : ""}(${(d.delay * 1000).toFixed(0)}ms)`).join(" / ")}`);
  expect(done.length).toBe(list.length);
});

test("押せるもの（023）: 同じものを何度も押すと、違う反応が返る", async ({ page }, testInfo) => {
  await seenTour(page);
  await staffRoom(page);
  const texts = [];
  for (let i = 0; i < 3; i++) {
    const t = (await touchables(page)).find((q) => q.id === "s-pot");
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
  expect(await page.locator("#school-overlay .tap-mark.glow").count()).toBeGreaterThan(0);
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
  const t = (await touchables(page)).find((q) => q.id === "s-phone");
  await page.mouse.move(t.x, t.y);
  await expect(page.locator("#school-overlay .tap-tag", { hasText: "黒電話: 出てみる" })).toBeVisible({ timeout: 2000 });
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
  const b = await fit.boundingBox();
  if (testInfo.project.use.hasTouch) {
    const cdp = await page.context().newCDPSession(page);
    const pt = { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2), id: 0, radiusX: 2, radiusY: 2, force: 1 };
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [pt] });
    await page.waitForTimeout(700);
    await expect(page.locator(".tap-tip")).toContainText("全体");
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await expect(page.locator(".tap-tip")).toContainText("全体", { timeout: 2000 });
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

test("押せるもの（018 で直した）: 職員室の黒電話・ポット・戸棚の目印が離れていて、どれがどれのものか分かる", async ({ page }, testInfo) => {
  await seenTour(page);
  await staffRoom(page);
  const ids = ["s-phone", "s-pot", "s-cupboard"];
  const all = await touchables(page);
  const items = ids.map((id) => all.find((t) => t.id === id));
  const marks = await page.evaluate((ids) => ids.map((id) => {
    const m = document.querySelector(`#school-overlay .tap-mark[data-id="${id}"]`);
    if (!m) return null;
    const r = m.getBoundingClientRect();
    return { id, x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, t: r.top, r: r.right, b: r.bottom };
  }), ids);
  console.log(`MARKS 職員室 ${testInfo.project.name}: ${JSON.stringify(marks)} / ${JSON.stringify(items.map((t) => [t.id, Math.round(t.x), Math.round(t.y), t.w, t.h]))}`);
  for (const m of marks) expect(m, "目印がある").not.toBeNull();
  // 目印どうしが 4px 以上離れている
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
    const a = marks[i], b = marks[j];
    const gx = Math.max(a.l, b.l) - Math.min(a.r, b.r), gy = Math.max(a.t, b.t) - Math.min(a.b, b.b);
    expect(Math.max(gx, gy), `${a.id} と ${b.id} の目印のすき間`).toBeGreaterThanOrEqual(4);
  }
  // それぞれの目印にいちばん近い物は、その目印の物
  const d = (m, t) => Math.hypot(Math.max(Math.abs(m.x - t.x) - t.w / 2, 0), Math.max(Math.abs(m.y - t.y) - t.h / 2, 0));
  for (const m of marks) {
    const near = [...items].sort((p, q) => d(m, p) - d(m, q))[0];
    expect(near.id, `${m.id} の目印にいちばん近い物`).toBe(m.id);
  }
  await shot(page, testInfo, "018_023_職員室の目印");
  // 物を押すと、その物が反応する
  for (const t of items) {
    const before = (await page.evaluate(() => window.School._touchLog())).length;
    await tap(page, testInfo, t.x, t.y);
    await expect.poll(async () => (await page.evaluate(() => window.School._touchLog())).slice(before).map((x) => x.id)[0], { timeout: 3000 }).toBe(t.id);
    await page.evaluate(() => window.School._resetTouch());
    await page.waitForTimeout(150);
  }
});
