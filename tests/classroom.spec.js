// 教室（指示書 006）の確認。先生が黒板に書く樹形図、生徒の雑談、日直。
// スマホ（360×740・タッチ）と PC（1280×800・マウス）で動かす。
// 待ち時間を短くするため、教室の中の時間を School._speed(4) で4倍に速めて数える（「60秒」は教室の中の時間）。
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  // 前のテストの記録は消す。ただし同じテストの中で開き直したときは消さない（日直の名前が残るかを見るため）
  await page.addInitScript(() => {
    try { if (!sessionStorage.getItem("t-kept")) { localStorage.clear(); sessionStorage.setItem("t-kept", "1"); } } catch (_) { /* 使えなくてもよい */ }
  });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

const room = (page) => page.evaluate(() => window.School._room());

// 廊下の案内図から教室に入る（n は案内図の順番。0 ロック、2 ジャズ、9 クラシック）
async function enter(page, hash, n, speed = 4) {
  await page.goto(`index.html${hash}`);
  await expect(page.locator("#school")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await page.locator(".school-map .map-room").nth(n).click();
  await expect.poll(async () => (await room(page)).scene, { timeout: 15_000 }).toBe("classroom");
  await page.evaluate((k) => window.School._speed(k), speed);
}

// 黒板の名前（書き終わったもの）
const boardNames = (page) => page.evaluate(() => [...document.querySelectorAll(".board-name")].map((el) => {
  const r = el.getBoundingClientRect();
  return { id: el.dataset.id, text: el.querySelector(".w").textContent, full: el.dataset.full, font: parseFloat(getComputedStyle(el).fontSize), x: r.left, y: r.top, w: r.width, h: r.height };
}));

for (const [label, hash, n] of [["ロック", "#/", 0], ["ジャズ", "#/", 2], ["クラシック", "#/", 9], ["日本のロック", "#/jp/", 0]]) {
  test(`教室（006）: ${label}の黒板に、先生を含む5人以上の名前が読め、線が graph.json のつながりと一致する`, async ({ page }) => {
    await enter(page, hash, n);
    await expect.poll(async () => { const r = await room(page); return r.tree && r.tree.done; }, { timeout: 20_000 }).toBe(true);
    const r = await room(page);
    expect(r.tree.center, "最初の樹形図の真ん中は先生").toBe(r.teacherId);
    const names = await boardNames(page);
    const vw = page.viewportSize();
    const ok = names.filter((m) => m.text && m.text === m.full && m.font >= 10 && m.w > 0 && m.x >= 0 && m.x + m.w <= vw.width + 1);
    console.log(`${label}: ${names.map((m) => `${m.text}(${m.font}px)`).join(" / ")}`);
    expect(ok.length, "読める名前（10px 以上、書き終わり、画面の中）").toBeGreaterThanOrEqual(5);
    expect(ok.some((m) => m.id === r.teacherId), "先生の名前がある").toBe(true);
    // 線は graph.json のつながりと一致する（左: 影響を受けた人、右: 影響を与えた人。点線はメンバーと似ている人）
    const g = await page.evaluate(async () => (await (await fetch("data/graph.json")).json()).edges);
    const has = (type, s, t) => g.some((e) => e.type === type && e.s === s && e.t === t);
    for (const it of r.tree.items) {
      const c = r.tree.center;
      const found = it.kind === "influence" ? (it.side === "L" ? has("influence", it.id, c) : has("influence", c, it.id))
        : has(it.kind, it.id, c) || has(it.kind, c, it.id);
      expect(found, `${it.kind} ${it.side} ${it.id}`).toBe(true);
    }
    // 黒板の名前どうしが重ならない
    const shown = names.filter((m) => m.text);
    for (let i = 0; i < shown.length; i++) for (let j = i + 1; j < shown.length; j++) {
      const a = shown[i], b = shown[j];
      const ox = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)), oy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
      expect(ox * oy, `${a.text} と ${b.text} が重ならない`).toBeLessThan(4);
    }
  });
}

test("教室（006）: ふきだしと先生が、黒板の名前を隠し続けない", async ({ page }) => {
  await enter(page, "#/", 0);
  await expect.poll(async () => { const r = await room(page); return r.tree && r.tree.done; }, { timeout: 20_000 }).toBe(true);
  const covered = new Map(), seen = new Map();
  for (let k = 0; k < 40; k++) {
    const s = await page.evaluate(() => {
      const rects = [...document.querySelectorAll(".speech:not([hidden])")].map((el) => el.getBoundingClientRect());
      const t = window.School._room().teacher;
      if (t) rects.push(t.rect);
      return [...document.querySelectorAll(".board-name")].filter((el) => el.querySelector(".w").textContent).map((el) => {
        const r = el.getBoundingClientRect();
        let worst = 0;
        for (const q of rects) {
          const ox = Math.max(0, Math.min(r.right, q.x + q.width) - Math.max(r.left, q.x)), oy = Math.max(0, Math.min(r.bottom, q.y + q.height) - Math.max(r.top, q.y));
          worst = Math.max(worst, (ox * oy) / Math.max(1, r.width * r.height));
        }
        return { key: `${el.dataset.id}`, worst };
      });
    });
    for (const m of s) {
      seen.set(m.key, (seen.get(m.key) || 0) + 1);
      if (m.worst > 0.3) covered.set(m.key, (covered.get(m.key) || 0) + 1);
    }
    await page.waitForTimeout(250);
  }
  for (const [key, n] of seen) {
    const c = covered.get(key) || 0;
    if (n >= 4) expect(c / n, `${key} が隠れていた割合`).toBeLessThan(0.5);
  }
});

test("教室（006）: 60秒の間に、ふきだしが20回以上、2人のかけ合いが5組以上、同じ文は2回まで", async ({ page }, testInfo) => {
  await enter(page, "#/", 0);
  await expect.poll(async () => (await room(page)).clock, { timeout: 40_000, intervals: [1000] }).toBeGreaterThan(60);
  const log = (await room(page)).log.filter((e) => e.t <= 60);
  const pairs = log.filter((e) => e.reply).length;
  const count = new Map();
  for (const e of log) count.set(e.text, (count.get(e.text) || 0) + 1);
  const most = Math.max(...count.values());
  console.log(`${testInfo.project.name}: ふきだし ${log.length} 回、かけ合い ${pairs} 組、同じ文の最多 ${most} 回`);
  for (const e of log) console.log(`  ${e.t.toFixed(1)}s ${e.reply ? "  └" : ""}${e.who === "teacher" ? "先生" : "生徒"}: ${e.text}`);
  expect(log.length).toBeGreaterThanOrEqual(20);
  expect(pairs).toBeGreaterThanOrEqual(5);
  expect(most).toBeLessThanOrEqual(2);
  // ふきだしは同時に2つまで
  expect(await page.locator(".speech").count()).toBe(2);
});

test("教室（006）: 日直の名前が黒板の右端に縦書きで見え、変えた名前が開き直しても残り、記号は文字のまま出る", async ({ page }) => {
  await enter(page, "#/", 0, 1);
  const duty = page.locator(".duty");
  await expect(duty).toBeVisible();
  const r = await room(page);
  expect(r.dutyNames, "最初は候補の名前").toContain(r.duty);
  await expect(page.locator(".duty-n")).toHaveText(r.duty);
  const st = await duty.evaluate((el) => ({ wm: getComputedStyle(el).writingMode, b: el.getBoundingClientRect() }));
  expect(st.wm).toBe("vertical-rl");
  const board = r.board;
  expect(st.b.right, "黒板の右端").toBeLessThanOrEqual(board.x + board.w + 2);
  expect(st.b.right).toBeGreaterThan(board.x + board.w * 0.8);
  expect(st.b.top).toBeGreaterThanOrEqual(board.y - 2);
  // おまかせで別の候補が出る
  await duty.click();
  const inp = page.locator(".duty-edit input");
  await expect(inp).toBeVisible();
  const before = await inp.inputValue();
  await page.locator(".duty-auto").click();
  const auto = await inp.inputValue();
  expect(r.dutyNames).toContain(auto);
  expect(auto).not.toBe(before);
  // 記号を入れても、文字のまま
  const name = "<b>ナマエ</b>";
  await inp.fill(name);
  await page.locator(".duty-ok").click();
  await expect(page.locator(".duty-n")).toHaveText(name);
  expect(await page.locator(".duty-n b").count(), "タグとして読まれない").toBe(0);
  // 10文字まで
  await duty.click();
  await page.locator(".duty-edit input").fill("アイウエオカキクケコサシス");
  await page.locator(".duty-ok").click();
  await expect(page.locator(".duty-n")).toHaveText("アイウエオカキクケコ");
  await duty.click();
  await page.locator(".duty-edit input").fill(name);
  await page.locator(".duty-ok").click();
  // 開き直しても残る
  await page.reload();
  await expect(page.locator("#school")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await page.locator(".school-map .map-room").nth(0).click();
  await expect.poll(async () => (await room(page)).scene, { timeout: 15_000 }).toBe("classroom");
  await expect(page.locator(".duty-n")).toHaveText(name);
  // 先生が日直の名前を呼ぶ
  await page.evaluate(() => window.School._speed(4));
  await expect.poll(async () => (await room(page)).log.some((e) => e.who === "teacher" && e.text.includes(name)), { timeout: 20_000 }).toBe(true);
});

// 報告用の画像（教室のロック。前は公開中のページ、後はこのブランチ）。CI ではログにも出す
const PUBLIC = "https://raijyo.github.io/school-of-rock-blackboard/index.html";
for (const [when, base] of [["前", PUBLIC], ["後", "index.html"]]) {
  test(`教室の画像: ${when}`, async ({ page }, testInfo) => {
    try {
      await page.goto(`${base}#/`, { timeout: 30_000 });
    } catch (e) {
      test.skip(true, `開けなかった: ${e}`);
    }
    await expect(page.locator("#school")).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
    await page.locator(".school-map .map-room").nth(0).click();
    await page.waitForTimeout(500);
    const fast = await page.evaluate(() => !!window.School._speed);
    if (fast) {
      await page.evaluate(() => window.School._speed(4));
      await expect.poll(async () => { const r = await room(page); return r.tree && r.tree.done; }, { timeout: 20_000 }).toBe(true);
      await page.evaluate(() => window.School._speed(1));
      await page.waitForTimeout(1500);
    } else {
      await page.waitForTimeout(9000);
    }
    const shotName = `${testInfo.project.name}_教室_${when}`;
    const dir = path.join(__dirname, "screens", "教室の前後");
    fs.mkdirSync(dir, { recursive: true });
    const buf = await page.screenshot({ path: path.join(dir, `${shotName}.png`), scale: "css" });
    if (process.env.CI) {
      const b64 = buf.toString("base64");
      const size = 6000;
      const n = Math.ceil(b64.length / size);
      for (let i = 0; i < n; i++) console.log(`SHOT ${shotName} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
    }
  });
}
