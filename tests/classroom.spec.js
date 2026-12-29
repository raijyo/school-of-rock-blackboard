// 教室（指示書 006）の確認。先生が黒板に書く樹形図、生徒の雑談、日直。
// スマホ（360×740・タッチ）と PC（1280×800・マウス）で動かす。
// 待ち時間を短くするため、教室の中の時間を School._speed(4) で4倍に速めて数える（「60秒」は教室の中の時間）。
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const { enterByMap } = require("./school-helpers");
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
  await enterByMap(page, page.locator(".school-map .map-room").nth(n));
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
    // graph.json は形 2 のこともあるので、黒板が読み込んで元の形に戻したものを使う（指示書 004）
    const g = await page.evaluate(() => window.__board.graph().edges);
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

test("教室（021）: 日直は今日の日直（実在のメンバーか、あるあるの名前）で、黒板の右端に縦書き。押すとグループ名が出て、変えた名前が開き直しても教室を変えても残り、おまかせで戻る", async ({ page }) => {
  await enter(page, "#/", 0, 1);
  const duty = page.locator(".duty");
  await expect(duty).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.School._dutyReady())).toBe(true);
  const r = await room(page);
  const today = r.dutyToday;
  expect(r.duty, "今日の日直").toBe(today.name);
  if (today.satire) expect(r.satire).toContain(today.name);
  else expect(r.dutyCands.map((x) => x.name)).toContain(today.name);
  await expect(page.locator(".duty-n")).toHaveText(today.name);
  const st = await duty.evaluate((el) => ({ wm: getComputedStyle(el).writingMode, b: el.getBoundingClientRect() }));
  expect(st.wm).toBe("vertical-rl");
  const board = r.board;
  expect(st.b.right, "黒板の右端").toBeLessThanOrEqual(board.x + board.w + 2);
  expect(st.b.right).toBeGreaterThan(board.x + board.w * 0.8);
  expect(st.b.top).toBeGreaterThanOrEqual(board.y - 2);
  // 押すと、名前とグループ名（あるあるの日は「本日の日直（このクラスのあるある）」）
  await duty.click();
  await expect(page.locator(".duty-info-name")).toHaveText(today.name);
  await expect(page.locator(".duty-info-sub")).toHaveText(today.satire ? "本日の日直（このクラスのあるある）" : `（${today.group}）`);
  await page.locator(".duty-change").click();
  const inp = page.locator(".duty-edit input");
  await expect(inp).toBeVisible();
  // 記号を入れても、文字のまま
  const name = "<b>ナマエ</b>";
  await inp.fill(name);
  await page.locator(".duty-ok").click();
  await expect(page.locator(".duty-n")).toHaveText(name);
  expect(await page.locator(".duty-n b").count(), "タグとして読まれない").toBe(0);
  // 10文字まで
  await duty.click();
  await page.locator(".duty-change").click();
  await page.locator(".duty-edit input").fill("アイウエオカキクケコサシス");
  await page.locator(".duty-ok").click();
  await expect(page.locator(".duty-n")).toHaveText("アイウエオカキクケコ");
  await duty.click();
  await expect(page.locator(".duty-info-sub")).toHaveText("自分で決めた日直の名前");
  await page.locator(".duty-change").click();
  await page.locator(".duty-edit input").fill(name);
  await page.locator(".duty-ok").click();
  // 開き直しても、教室を変えても残る
  await page.reload();
  await expect(page.locator("#school")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await enterByMap(page, page.locator(".school-map .map-room").nth(2));
  await expect.poll(async () => (await room(page)).scene, { timeout: 15_000 }).toBe("classroom");
  await expect(page.locator(".duty-n")).toHaveText(name);
  // 先生が日直の名前を呼ぶ
  await page.evaluate(() => window.School._speed(4));
  await expect.poll(async () => (await room(page)).log.some((e) => e.who === "teacher" && e.text.includes(name)), { timeout: 20_000 }).toBe(true);
  // おまかせで、この教室の今日の日直に戻る（端末には残らない）
  await duty.click();
  await page.locator(".duty-change").click();
  await page.locator(".duty-auto").click();
  const r2 = await room(page);
  await expect(page.locator(".duty-n")).toHaveText(r2.dutyToday.name);
  expect(await page.evaluate(() => localStorage.getItem("school.duty"))).toBeNull();
});

test("教室（021）: 前の作り名（シールド・ミジカスギ）が端末に残っていても、今日の日直に変わる", async ({ page }) => {
  await page.addInitScript(() => { try { if (!sessionStorage.getItem("t-old")) { localStorage.setItem("school.duty", "シールド・ミジカスギ"); sessionStorage.setItem("t-old", "1"); } } catch (_) { /* ignore */ } });
  await enter(page, "#/", 0, 1);
  const r = await room(page);
  await expect(page.locator(".duty-n")).toHaveText(r.dutyToday.name);
  expect(await page.evaluate(() => localStorage.getItem("school.duty")), "前の作り名は消える").toBeNull();
});

for (const [label, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
  test(`教室（021）: ${label}の学校の開いている全部の教室で、日直は実在のメンバーか、その教室のあるあるの名前（30日分で2〜4割）`, async ({ page }, testInfo) => {
    await enter(page, hash, 0, 1);
    await expect.poll(() => page.evaluate(() => window.School._dutyReady())).toBe(true);
    const plan = await page.evaluate(() => window.School._dutyPlan(30, "2027-01-01"));
    expect(plan.length).toBeGreaterThanOrEqual(5);
    for (const r of plan) {
      expect(r.cands.length, `${r.name}の候補の人数`).toBeGreaterThanOrEqual(8);
      // 候補は、その教室が本籍（最初の教室）のバンドのメンバーか、duty.json で足した人だけ（ジャンルの合わないバンドを入れない）
      r.bandRooms.forEach((b, i) => expect(b === r.id || b === "extra" || b === "borrowed", `${r.name}: ${r.cands[i]}`).toBe(true));
      expect(new Set(r.satire).size, `${r.name}のあるあるの名前`).toBeGreaterThanOrEqual(8);
      for (const x of r.satire) expect([...x].length, x).toBeLessThanOrEqual(10);
      const sat = r.days.filter((d) => d.satire).length / r.days.length;
      expect(sat, `${r.name}: あるあるの日の割合`).toBeGreaterThanOrEqual(0.2);
      expect(sat).toBeLessThanOrEqual(0.4);
      for (const d of r.days) expect(d.satire ? r.satire.includes(d.name) : !!d.group, `${r.name} ${d.day} ${d.name}`).toBe(true);
      // 前の日と同じ人にならない
      for (let i = 1; i < r.days.length; i++) expect(r.days[i].name, `${r.name} ${r.days[i].day}`).not.toBe(r.days[i - 1].name);
    }
    // 全部の教室が同じ日にそろって、あるあるの名前にならない
    for (let i = 0; i < 30; i++) expect(plan.every((r) => r.days[i].satire), `${plan[0].days[i].day}`).toBe(false);
    if (testInfo.project.name === "PC") console.log(`DUTYPLAN ${label} ${JSON.stringify(plan.map((r) => ({ name: r.name, cands: r.cands, bandRooms: r.bandRooms, satire: r.satire, days: r.days.slice(0, 14).map((d) => `${d.day.slice(5)} ${d.name}${d.group ? `（${d.group}）` : ""}`) })))}`);
  });
}

test("教室（021）: いちばん長い名前の日直でも、途中で切れず、黒板の名前に重ならない", async ({ page }, testInfo) => {
  // 世界の学校の全部の教室の候補で、いちばん長い名前の人が日直になる日と教室を探して、その日にする
  await enter(page, "#/", 0, 1);
  await expect.poll(() => page.evaluate(() => window.School._dutyReady())).toBe(true);
  const day = await page.evaluate(() => {
    const out = [];
    for (const r of window.School._dutyPlan(400, "2027-01-01")) for (const d of r.days) if (!d.satire) out.push({ ...d, room: r.id });
    out.sort((a, b) => [...b.name].length - [...a.name].length);
    const ids = ["rock", "blues", "jazz", "soul", "hiphop", "pop", "electronic", "folk", "reggae", "classical"]; // 案内図の順
    return { ...out[0], n: ids.indexOf(out[0].room) };
  });
  console.log(`いちばん長い日直: ${day.day} ${day.room} ${day.name}（${[...day.name].length}文字）`);
  // 教室に入り直して、樹形図を書き終わるまで（同じ URL への goto は開き直さないので、いったん空のページへ）
  await page.goto("about:blank");
  await page.goto("index.html#/");
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await page.evaluate((k) => window.School._dutyDay(k), day.day);
  await enterByMap(page, page.locator(".school-map .map-room").nth(day.n));
  await expect.poll(async () => (await room(page)).scene, { timeout: 15_000 }).toBe("classroom");
  await page.evaluate(() => window.School._speed(4));
  await expect(page.locator(".duty-n")).toHaveText(day.name);
  await expect.poll(async () => { const r = await room(page); return r.tree && r.tree.done; }, { timeout: 20_000 }).toBe(true);
  const box = await page.locator(".duty").evaluate((el) => {
    const r = el.getBoundingClientRect(), n = el.querySelector(".duty-n");
    return { x: r.left, y: r.top, w: r.width, h: r.height, over: n.scrollHeight > el.clientHeight + 1 || el.scrollHeight > el.clientHeight + 1, font: parseFloat(getComputedStyle(el).fontSize) };
  });
  expect(box.over, "名前が下で切れていない").toBe(false);
  expect(box.font, "字の大きさ（px）").toBeGreaterThanOrEqual(9);
  const names = await boardNames(page);
  for (const m of names.filter((q) => q.text && q.w > 0)) {
    const hit = m.x < box.x + box.w && m.x + m.w > box.x && m.y < box.y + box.h && m.y + m.h > box.y;
    expect(hit, `黒板の名前「${m.text}」と日直が重ならない`).toBe(false);
  }
  const dir = path.join(__dirname, "screens", "021");
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `日直_長い名前_${testInfo.project.name}.png`), scale: "css" });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT 021_長い名前_${testInfo.project.name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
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
    await enterByMap(page, page.locator(".school-map .map-room").nth(0));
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
