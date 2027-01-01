// 指示書 109 の確認: PC でマウスを使わずに遊べる。スマホ（360×740）の画面と操作は変わらない。
// 謎解きの物の名前や場所は、この確認の文にも出さない（選ばれた物は「押せる印がある物か」だけを見る）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const M1 = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "mystery.json"), "utf8"));
const solvedM1 = { started: true, have: [], used: [], docs: [], solved: Object.fromEntries(Object.keys(M1.puzzles).map((k) => [k, true])), placed: [], frames: null, hints: {}, doneAt: 1767000000000 };

test.use({ trace: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (r) => r.abort());
});
test.afterEach(async ({ page }, testInfo) => {
  await page.close().catch(() => {});
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const seed = (page, solved) => page.addInitScript((m1) => {
  try {
    if (sessionStorage.getItem("kb109")) return;
    sessionStorage.setItem("kb109", "1");
    localStorage.clear();
    for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
    if (m1) localStorage.setItem("mystery.v1", JSON.stringify(m1)); // 校長室に入れるように（中身は確かめない）
  } catch (_) { /* よい */ }
}, solved ? solvedM1 : null);
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());
const scene = async (page) => ((await dbg(page)) || {}).scene;
// 選んでいる所が目に見えるか: キーで選んだボタンの枠（:focus-visible）か、物のまわりの枠
const shownSel = (page) => page.evaluate(() => {
  const a = document.activeElement;
  if (a && a !== document.body && a.matches(":focus-visible") && a.getClientRects().length && !a.closest("[hidden]")) {
    const s = getComputedStyle(a), r = a.getBoundingClientRect();
    const ring = a.querySelector && a.querySelector(".ring");
    const drawn = (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2) || (ring && parseFloat(getComputedStyle(ring).strokeWidth) >= 5);
    return { kind: "focus", drawn: !!drawn, on: r.width > 0 && r.height > 0 };
  }
  const k = document.querySelector(".tap-kbsel");
  if (k && k.getClientRects().length) return { kind: "mark", drawn: true, on: true };
  return { kind: "none", drawn: false, on: false };
});
async function expectSel(page, what) {
  await expect.poll(async () => { const s = await shownSel(page); return s.drawn && s.on ? "見える" : s.kind; }, { message: `${what}: 選んでいる所が見える`, timeout: 3000 }).toBe("見える");
}
const active = (page) => page.evaluate(() => { const a = document.activeElement; return a ? `${a.className && a.className.baseVal != null ? a.className.baseVal : a.className}|${a.getAttribute("aria-label") || a.textContent.trim().slice(0, 40)}` : ""; });
// Tab で、条件に合うボタンまで進む（マウスは使わない）
async function tabTo(page, re, n = 80, back = false) {
  for (let i = 0; i < n; i++) {
    await page.keyboard.press(back ? "Shift+Tab" : "Tab");
    if (re.test(await active(page))) return;
  }
  throw new Error(`Tab で見つからない: ${re}`);
}

test("キーボードだけで、廊下 → 教室 → 黒板で1人の解説 → 閉じる → 地図 → 図書室 → 1冊 → 閉じる → 校長室 まで行ける", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "PC のキーボードの確認");
  test.setTimeout(180_000);
  await seed(page, true);
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(500);
  // 廊下 → 教室（ドアの名札を Tab で選んで Enter）
  await page.keyboard.press("Tab");
  expect(await active(page)).toContain("plate-label");
  await expectSel(page, "廊下のドアの名札");
  await page.keyboard.press("Enter");
  await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("classroom");
  await expect.poll(() => page.evaluate(() => !window.Touch.windowOpen()), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(400);
  // 教室: 矢印で物や人を選ぶと、枠が出る
  await page.keyboard.press("ArrowDown");
  await expectSel(page, "教室の物");
  // 黒板へ
  await tabTo(page, /school-skip/);
  await expectSel(page, "黒板を見るボタン");
  await page.keyboard.press("Enter");
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(800);
  // 黒板の人: Enter で真ん中に、もう一度 Enter で解説
  await tabTo(page, /node/);
  const who = (await active(page)).split("|")[1];
  await expectSel(page, "黒板の人");
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate(() => document.activeElement && document.activeElement.classList && document.activeElement.classList.contains("node")), { timeout: 10_000 }).toBe(true);
  await expect.poll(() => active(page)).toContain(who.slice(0, 6));
  await page.keyboard.press("Enter");
  await expect(page.locator("#panel")).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!document.activeElement.closest("#panel"))).toBe(true);
  await expectSel(page, "解説");
  // 閉じる: 開く前の人へ戻る
  await page.keyboard.press("Escape");
  await expect(page.locator("#panel")).toBeHidden();
  expect(await active(page), "閉じると、開く前に選んでいた人へ戻る").toContain(who.slice(0, 6));
  // 廊下へ戻って、地図
  await tabTo(page, /← 廊下/, 80, true); // 黒板の人より前にある
  await page.keyboard.press("Enter");
  await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("corridor");
  await tabTo(page, /mini-map/);
  await page.keyboard.press("Enter");
  await expect(page.locator("#school-bigmap")).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!document.activeElement.closest("#school-bigmap"))).toBe(true);
  // 棟は矢印でも選べる
  await page.waitForTimeout(600); // 模型が寄り終わるまで
  await tabTo(page, /c3-bld/);
  const b0 = await active(page);
  await page.keyboard.press("ArrowRight");
  expect(await active(page), "矢印で隣の棟へ").not.toBe(b0);
  await expectSel(page, "地図の棟");
  await tabTo(page, /職員棟を開く/);
  await page.keyboard.press("Enter");
  await expect.poll(() => active(page), { timeout: 5000 }).toMatch(/^c3-go\|/);
  await expect.poll(() => page.locator("#school-bigmap .c3-room:visible").count(), { timeout: 5000 }).toBeGreaterThan(0);
  await tabTo(page, /図書室へ行く/);
  await expectSel(page, "地図の部屋");
  await page.keyboard.press("Enter");
  await expect(page.locator("#school-bigmap")).toBeHidden();
  await expect.poll(async () => ((await dbg(page)) || {}).atDoor, { timeout: 20_000 }).toBe("door-library");
  await page.keyboard.press("Enter");
  await expect(page.locator("#library")).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(500);
  // 図書室: 1冊開いて、Esc で閉じると、その本へ戻る
  await tabTo(page, /lib-book/);
  const book = await active(page);
  await expectSel(page, "図書室の本");
  await page.keyboard.press("Enter");
  await expect(page.locator(".lib-cover")).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!document.activeElement.closest(".lib-cover"))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator(".lib-cover")).toBeHidden();
  expect((await active(page)).split("|")[1], "閉じると、開いた本へ戻る").toBe(book.split("|")[1]);
  // 校長室（図書室から廊下へ戻り、地図から）
  await tabTo(page, /lib-back/, 80, true); // 本が増えても届くように、上にある「戻る」へは Shift+Tab で
  await page.keyboard.press("Enter");
  await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("corridor");
  await tabTo(page, /mini-map/);
  await page.keyboard.press("Enter");
  await expect(page.locator("#school-bigmap")).toBeVisible();
  await tabTo(page, /職員棟を開く/);
  await page.keyboard.press("Enter");
  await expect.poll(() => active(page), { timeout: 5000 }).toMatch(/^c3-go\|/);
  await expect.poll(() => page.locator("#school-bigmap .c3-room:visible").count(), { timeout: 5000 }).toBeGreaterThan(0);
  await tabTo(page, /校長室へ行く/);
  await page.keyboard.press("Enter");
  // 着くと出る言葉のボタンが選ばれる
  await expect.poll(() => page.evaluate(() => !!(document.activeElement && document.activeElement.closest(".tap-say"))), { timeout: 20_000 }).toBe(true);
  await expectSel(page, "校長室の前の言葉");
  await page.keyboard.press("Enter");
  await expect(page.locator("#office")).toBeVisible({ timeout: 20_000 });
  await page.keyboard.press("Tab");
  await expectSel(page, "校長室");
});

test("窓を Esc で閉じると、開く前に選んでいた所へ戻る（持ち物・ノート・地図）。窓の中は Tab が外へ出ない", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "PC のキーボードの確認");
  test.setTimeout(90_000);
  await seed(page, false);
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(500);
  for (const [re, box] of [[/items-open/, "#items-panel, .items-panel"], [/mys-note-open/, ".mys-panel, #mys-panel"], [/mini-map/, "#school-bigmap"]]) {
    if (!(await page.evaluate((s) => { const q = { "/items-open/": ".items-open", "/mys-note-open/": ".mys-note-open", "/mini-map/": "#mini-map" }[s]; const e = document.querySelector(q); return !!(e && e.getClientRects().length); }, String(re)))) continue;
    await tabTo(page, re);
    const from = await active(page);
    await page.keyboard.press("Enter");
    await expect.poll(() => page.evaluate(() => !!(window.Touch && window.Touch.windowOpen())), { timeout: 5000 }).toBe(true);
    const win = await page.evaluate(() => { const d = window.Touch.windowOpen(); return d.id || d.className; });
    // 選択は、窓が開いた次の画面の描き直しで移る（docs/touch.js の watchSoon）。遅い機械では、その前に見てしまうことがあるので少し待つ
    await expect.poll(() => page.evaluate(() => { const d = window.Touch.windowOpen(); return !!d && d.contains(document.activeElement); }), { message: `${win}: 開くと、窓の中が選ばれる`, timeout: 3000 }).toBe(true);
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => window.Touch.windowOpen() && window.Touch.windowOpen().contains(document.activeElement)), `${win}: Tab が窓の外へ出ない`).toBe(true);
    }
    // 窓が開いている間は、矢印で後ろの廊下を歩かない
    const x0 = (await dbg(page)).me.x;
    await page.keyboard.down("ArrowRight"); await page.waitForTimeout(500); await page.keyboard.up("ArrowRight");
    expect((await dbg(page)).me.x, `${win}: 窓の後ろで歩かない`).toBe(x0);
    await page.keyboard.press("Escape");
    await expect.poll(() => page.evaluate(() => !!window.Touch.windowOpen()), { timeout: 5000 }).toBe(false);
    await expect.poll(() => active(page), { timeout: 3000 }).toBe(from);
    void box;
  }
});

test("欄に「a」「w」「s」「d」やスペースを打っても、後ろで歩かない", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "PC のキーボードの確認");
  test.setTimeout(90_000);
  await seed(page, false);
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(500);
  const inputs = await page.evaluate(() => [...document.querySelectorAll("input, textarea")].filter((e) => e.type !== "checkbox" && e.type !== "radio" && e.type !== "hidden" && e.getClientRects().length).length);
  // 廊下の「探す」欄（開いてから打つ）
  const open = page.locator(".hall-find-open, #hall-find-open, [aria-label*='探す']").first();
  if (await open.count()) { await open.focus(); await page.keyboard.press("Enter"); }
  const inp = page.locator("input:visible, textarea:visible").first();
  test.skip(!(inputs || (await inp.count())), "欄がない");
  await inp.focus();
  const me0 = (await dbg(page)).me;
  for (const k of ["a", "w", "s", "d", " ", "d", "d", "d"]) { await page.keyboard.down(k); await page.waitForTimeout(120); await page.keyboard.up(k); }
  await page.waitForTimeout(300);
  const me1 = (await dbg(page)).me;
  expect([me1.x, me1.y], "打っている間、後ろの人は動かない").toEqual([me0.x, me0.y]);
  expect(await inp.inputValue()).toContain("awsd");
});

test("教室の矢印で選ぶのは、押せる印のある物と人だけ", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "PC のキーボードの確認");
  test.setTimeout(90_000);
  await seed(page, false);
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(500);
  await tabTo(page, /plate-label/);
  await page.keyboard.press("Enter");
  await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("classroom");
  // 教室へ移る間の絵（窓）が消えてから、キーを使う
  await expect.poll(() => page.evaluate(() => !window.Touch.windowOpen()), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(300);
  const seen = new Set();
  for (const k of ["ArrowDown", "ArrowRight", "ArrowRight", "ArrowUp", "ArrowUp", "ArrowLeft", "ArrowLeft", "ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown", "ArrowDown", "ArrowDown", "ArrowRight"]) {
    await page.keyboard.press(k);
    await page.waitForTimeout(150);
    const r = await page.evaluate(() => { const s = document.querySelector(".tap-kbsel"); return s ? { id: s.dataset.id, marked: !!document.querySelector(`.tap-mark[data-id="${CSS.escape(s.dataset.id)}"]`) } : null; });
    expect(r, "矢印で何かが選ばれる").not.toBeNull();
    expect(r.marked, "選ばれた物には押せる印がある").toBe(true);
    seen.add(r.id);
  }
  expect(seen.size, "矢印で別の物へ移る").toBeGreaterThan(3);
  // Enter で調べる（指で押したのと同じ反応が出る）
  const n0 = await page.evaluate(() => window.School._touchLog().length);
  const sel = await page.evaluate(() => document.querySelector(".tap-kbsel").dataset.id);
  await page.keyboard.press("Enter");
  await expect.poll(() => page.evaluate((id) => window.School._touchLog().slice(-3).some((x) => x.id === id), sel), { timeout: 10_000 }).toBe(true);
  expect(await page.evaluate(() => window.School._touchLog().length)).toBeGreaterThan(n0);
});

test("スマホ（360×740）では、キーの枠やキーの案内を出さない", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "スマホの確認");
  test.setTimeout(90_000);
  await seed(page, false);
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(500);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(400);
  expect(await page.locator(".tap-kbsel").count(), "キーの枠は出ない").toBe(0);
  await page.locator(".tap-help").first().tap();
  await page.waitForTimeout(400);
  expect(await page.locator("#school-overlay").innerText(), "キーの案内は出ない").not.toContain("キー:");
});

test("地図をキーで開くと、いまいる棟の名札が選ばれる。上のボタンを選んでいるときの矢印は、名札へ移る", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "PC のキーボードの確認");
  test.setTimeout(90_000);
  await seed(page, false);
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(500);
  await tabTo(page, /mini-map/);
  await page.keyboard.press("Enter");
  await expect(page.locator("#school-bigmap")).toBeVisible();
  await expect.poll(() => active(page), { timeout: 10_000 }).toBe("c3-bld|世界の棟を開く");
  await expectSel(page, "いまいる棟の名札");
  // 上の「一覧で見る」へ移ってから矢印を押すと、名札へ戻る（一覧には切り替わらない）
  await page.locator("#school-bigmap .bigmap-view").focus();
  await page.keyboard.press("ArrowDown");
  expect(await active(page)).toBe("c3-bld|世界の棟を開く");
  expect(await page.locator("#school-bigmap").getAttribute("data-view")).toBe("model");
  await page.keyboard.press("ArrowRight");
  expect(await active(page), "矢印で隣の棟へ").toMatch(/^c3-bld\|/);
  expect(await active(page)).not.toBe("c3-bld|世界の棟を開く");
});

test("スマホの教室で、人の札の「×」がほかのボタンの下に隠れない", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "スマホの確認");
  test.setTimeout(90_000);
  await seed(page, false);
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(800);
  await page.locator(".plate-label").first().tap();
  await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("classroom");
  await page.waitForTimeout(800);
  // 前の列のまん中あたりの席の人を押す（札が画面の上まで伸びる）
  let shown = false;
  for (const [x, y] of [[180, 500], [180, 560], [110, 500], [250, 500]]) {
    await page.touchscreen.tap(x, y);
    await page.waitForTimeout(900);
    if (await page.locator("#school-overlay .name-tag .pop-x").count()) { shown = true; break; }
  }
  test.skip(!shown, "札が出なかった");
  const hit = await page.evaluate(() => {
    const out = [];
    for (const x of document.querySelectorAll("#school-overlay .name-tag .pop-x")) {
      const r = x.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      out.push(!!(top && x.contains(top)));
    }
    return out;
  });
  expect(hit.every(Boolean), "札の「×」がいちばん手前にある").toBe(true);
});
