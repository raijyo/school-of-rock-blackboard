// 進路相談室（指示書 024）の確認。スマホ（360×740・タッチ）と PC（1280×800・マウス）で動かす
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const { enterByMap } = require("./school-helpers");
const fs = require("fs");
const path = require("path");

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("career.test")) { localStorage.clear(); sessionStorage.setItem("career.test", "1"); }
      for (const k of ["corridor", "classroom", "staff", "board"]) localStorage.setItem(`touch.tour.${k}`, "1");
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
const scene = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene);
const graph = require("./graph-data").loadGraph(); // 形 2 でも元の形でも読める（指示書 004）
const QUEEN = "0383dadf-2a4e-4d10-a46a-e9e041da8eb3";
const BEATLES = "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d";

async function openCareer(page, hash = "#/career/") {
  await page.goto(`index.html${hash}`);
  await expect(page.locator("#career")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#career-talk .career-say")).toBeVisible();
}
// 結果が出るまで、答えを1つ目（または最後）で選び続ける
async function answerAll(page, testInfo, which = "first", midShot) {
  for (let i = 0; i < 8; i++) {
    const ans = page.locator("#career-ask .career-ans");
    if (!(await ans.count())) break;
    if (i === 1 && midShot) await shot(page, testInfo, midShot);
    await (which === "last" ? ans.last() : ans.first()).click();
    await page.waitForTimeout(150);
  }
  await expect(page.locator("#career-result .career-card")).toHaveCount(3, { timeout: 10_000 });
}
const cardIds = (page) => page.locator("#career-result .career-card").evaluateAll((els) => els.map((e) => e.dataset.id + "|" + e.querySelector("h3").textContent));

test("進路相談室（024）: 廊下のドア・案内図・URL から入れ、戻るで廊下のドアの前へ戻る", async ({ page }, testInfo) => {
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await enterByMap(page, page.locator('.school-map .map-room.special[data-special="career"]'));
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 20_000 }).toBe("#/career/");
  await expect(page.locator("#career")).toBeVisible();
  await expect(page.locator("#career-input")).toBeVisible();
  await page.waitForTimeout(400);
  await shot(page, testInfo, "024_部屋");
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  expect(o.sw, "横にはみ出していない").toBeLessThanOrEqual(o.w + 1);
  await page.locator("#career-back").click();
  await expect.poll(() => scene(page), { timeout: 15_000 }).toBe("corridor");
  // 廊下のドアの名札からも入れる
  const d = await page.evaluate(() => window.School && window.School._debug());
  const sp = d.specials.find((x) => x.id === "career");
  await page.evaluate((x) => window.School._look(x), sp.x);
  await page.waitForTimeout(300);
  await page.locator('.plate-label.special[data-special="career"]').click();
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 20_000 }).toBe("#/career/");
  // 日本の学校
  await openCareer(page, "#/jp/career/");
  await expect(page.locator("#career-input")).toBeVisible();
});

test("進路相談室（024）: 職員室の先生のメニューと、年表の解説から、名前が入った状態で始められる", async ({ page }) => {
  await page.goto("index.html#/staff/");
  await expect.poll(async () => ((await page.evaluate(() => window.School && window.School._staff())) || {}).scene, { timeout: 30_000 }).toBe("staff");
  const s = await page.evaluate(() => window.School && window.School._staff());
  const k = s.teachers.findIndex((t) => t.id === BEATLES);
  await page.mouse.click(s.screen[k].x, s.screen[k].y);
  await page.locator(".staff-menu .to-career").click();
  await expect.poll(() => page.evaluate(() => decodeURIComponent(location.hash))).toBe(`#/career/${BEATLES}`);
  await expect(page.locator("#career-ask .career-ans").first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("#career-who")).toContainText("ロック");
  // 戻るで職員室へ
  await page.locator("#career-back").click();
  await expect.poll(async () => ((await page.evaluate(() => window.School && window.School._staff())) || {}).scene, { timeout: 20_000 }).toBe("staff");
  // 年表の解説
  await page.goto(`index.html#/room/rock/${QUEEN}`);
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => page.locator("#nodes g.node").count(), { timeout: 30_000 }).toBeGreaterThan(3);
  await page.evaluate((id) => window.__board.select(id), QUEEN);
  if (!(await page.locator("#panel .career-btn").isVisible())) await page.locator("#panel-more").click(); // スマホは「詳しく」で広げる
  await page.locator("#panel .career-btn").click();
  await expect.poll(() => page.evaluate(() => decodeURIComponent(location.hash))).toBe(`#/career/${QUEEN}`);
  await expect(page.locator("#career-who")).toContainText("ロック");
  await page.locator("#career-back").click();
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 20_000 });
});

test("進路相談室（024）: 名前を入れて質問に答え、第一志望と併願が出る。選び直し・1つ戻る・調査票が動く", async ({ page }, testInfo) => {
  await openCareer(page);
  await page.locator("#career-input").fill("Queen");
  await page.locator("#career-input").press("Enter");
  await expect(page.locator("#career-ask .career-ans").first()).toBeVisible({ timeout: 15_000 });
  // 先生はロックの教室の先生。「あと○枚まで絞れました」が答えるたびに減る
  await expect(page.locator("#career-who")).toContainText("ロック");
  await expect(page.locator("#career-talk")).toContainText("Queen"); // あいさつが、最初の質問と一緒に出る
  const left0 = await page.locator("#career-left").textContent();
  await page.locator("#career-ask .career-ans").first().click();
  const left1 = await page.locator("#career-left").textContent();
  expect(Number(left1.match(/\d+/)[0])).toBeLessThan(Number(left0.match(/\d+/)[0]));
  // 1つ戻る
  await page.locator("#career-ask .career-undo").click();
  await expect(page.locator("#career-left")).toHaveText(left0);
  // どちらでも
  await page.locator("#career-ask .career-any").click();
  await answerAll(page, testInfo, "first", "024_質問の途中");
  await expect(page.locator("#career-result .career-card.first .career-rank")).toHaveText("第一志望");
  await expect(page.locator("#career-result .career-card .career-path").first()).toBeVisible();
  await expect(page.locator("#career-result .career-card .career-why").first()).toContainText("Queen");
  await shot(page, testInfo, "024_結果");
  const first = await cardIds(page);
  // もう持っている → その1枚が入れかわる
  await page.locator("#career-result .career-card").first().locator(".career-own").click();
  const owned = await cardIds(page);
  expect(owned[0]).not.toBe(first[0]);
  // ピンとこない → 3枚とも新しく
  await page.locator('#career-ask [data-mode="nope"]').click();
  const nope = await cardIds(page);
  for (const x of nope) expect(owned).not.toContain(x);
  await page.locator('#career-ask [data-mode="adventure"]').click();
  await expect(page.locator("#career-result .career-card")).toHaveCount(3);
  await page.locator('#career-ask [data-mode="near"]').click();
  await expect(page.locator("#career-result .career-card")).toHaveCount(3);
  // 進路調査票
  const sheet = page.locator("#career-result .career-sheet");
  await sheet.scrollIntoViewIfNeeded();
  await expect(sheet).toContainText("第一志望");
  await expect(sheet.locator("img")).toHaveCount(0); // 紙には写真を入れない
  await shot(page, testInfo, "024_進路調査票");
  expect(await page.evaluate(() => window.Career._sheet())).toBeGreaterThan(5000);
  // 結果からも1つ戻れる
  await page.locator("#career-ask .career-undo").click();
  await expect(page.locator("#career-ask .career-ans").first()).toBeVisible();
});

test("進路相談室（024）: 3回続けて相談しても、同じレコードが出ない", async ({ page }, testInfo) => {
  const all = [];
  for (let k = 0; k < 3; k++) {
    await openCareer(page, `#/career/${QUEEN}`);
    await page.reload();
    await expect(page.locator("#career-ask .career-ans").first()).toBeVisible({ timeout: 15_000 });
    await answerAll(page, testInfo, k % 2 ? "last" : "first");
    const ids = (await cardIds(page)).map((x) => x.split("|").slice(1).join("|") + "@" + x.split("|")[0]);
    for (const x of ids) expect(all, `${k + 1}回目の ${x}`).not.toContain(x);
    all.push(...ids);
    await page.goto("index.html#/");
  }
});

test("進路相談室（024）: 通信が切れても、会話と結果が最後まで動く", async ({ page, context }, testInfo) => {
  await openCareer(page, `#/career/${BEATLES}`);
  await expect(page.locator("#career-ask .career-ans").first()).toBeVisible({ timeout: 15_000 });
  await context.setOffline(true);
  await answerAll(page, testInfo, "last");
  await expect(page.locator("#career-result .career-card .career-listen").first()).toBeVisible();
  await context.setOffline(false);
});

// 30人: 有名な人、あまり知られていない人、線が2本以下の人、日本の人、クラシックの人
function thirty() {
  // 音楽室だけの名手（music_only）は進路相談に出ないので選ばない
  const has = (n) => !n.music_only && (n.albums || []).some((a) => a.t) && n.rooms && n.rooms.length;
  const deg = new Map();
  for (const e of graph.edges) for (const id of [e.s, e.t]) deg.set(id, (deg.get(id) || 0) + 1);
  const pop = (n) => n.pop || 0;
  const by = (f) => graph.nodes.filter(f).sort((a, b) => pop(b) - pop(a));
  const out = [], seen = new Set();
  const take = (list, k, kind) => { for (const n of list) { if (k <= 0) break; if (seen.has(n.id)) continue; seen.add(n.id); out.push({ id: n.id, kind }); k--; } };
  take(by((n) => has(n) && !n.jp && n.rooms[0] !== "classical"), 8, "有名");
  take(by((n) => has(n) && pop(n) > 0 && pop(n) < 15 && (deg.get(n.id) || 0) >= 4 && !n.jp), 6, "あまり知られていない");
  take(by((n) => has(n) && (deg.get(n.id) || 0) <= 2), 5, "線が2本以下");
  take(by((n) => has(n) && n.jp), 6, "日本");
  take(by((n) => !n.music_only && n.rooms && n.rooms[0] === "classical"), 5, "クラシック");
  return out;
}

test("進路相談室（024）: 30人で最後まで進み、全員に3枚。答えを逆にすると第一志望が変わり、質問はどれも候補を分け、道すじの線は graph.json にある", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "データの確かめは PC で1回だけ");
  test.setTimeout(180_000);
  await openCareer(page);
  const edges = new Set(graph.edges.map((e) => `${e.s}|${e.t}|${e.type}`));
  const people = thirty();
  expect(people.length).toBe(30);
  let changed = 0;
  const report = [];
  for (const p of people) {
    const A = await page.evaluate((id) => window.Career._run(id, "first"), p.id);
    const B = await page.evaluate((id) => window.Career._run(id, "last"), p.id);
    for (const R of [A, B]) {
      expect(R.results.length, `${R.name}: 3枚`).toBe(3);
      for (const q of R.qs) {
        const sets = q.answers.map((a) => a.keep.slice().sort().join(","));
        expect(new Set(sets).size, `${R.name}: ${q.type} の答えで残る人が変わる`).toBe(sets.length);
        for (const a of q.answers) {
          expect(a.keep.length, `${R.name}: ${q.type}/${a.key} で候補が残る`).toBeGreaterThan(0);
          expect(a.keep.length, `${R.name}: ${q.type}/${a.key} で絞れる`).toBeLessThan(q.before);
        }
      }
      // 理由に引いた答えでその人が残っていて、外れた答えがあればそう書いてある（指示書 025）。選び直し3種類と「もう持っている」のあとも
      for (const [when, list] of [["結果", R.results], ...Object.entries(R.after)]) {
        for (const x of list) {
          expect(x.check.citedOk, `${R.name} ${when} ${x.name}: 「${x.check.cited}」の候補にいる`).toBe(true);
          expect(x.check.missedOk, `${R.name} ${when} ${x.name}: 外れた答え（${x.check.missed.join("、")}）が書いてある`).toBe(true);
        }
      }
      for (const x of R.results) {
        if (x.fallback) continue;
        for (const st of x.path) if (st.e) expect(edges.has(`${st.e.s}|${st.e.t}|${st.e.type}`), `${R.name} → ${x.name} の線`).toBe(true);
      }
    }
    if (A.results[0].id !== B.results[0].id) changed++;
    report.push({ kind: p.kind, name: A.name, total: A.total,
      A: { qs: A.qs.map((q) => `${q.text}→${q.answers.find((a) => a.key === q.chose).label}`), res: A.results.map((x) => `『${x.album}』${x.name}`) },
      B: { qs: B.qs.map((q) => `${q.text}→${q.answers.find((a) => a.key === q.chose).label}`), res: B.results.map((x) => `『${x.album}』${x.name}`) } });
  }
  console.log(`CAREER30 ${JSON.stringify(report)}`);
  console.log(`CAREER30_CHANGED ${changed}`);
  expect(changed, "答えを全部逆にすると、第一志望が変わる人").toBeGreaterThanOrEqual(27);
});

test("進路相談室（025）: Bill Evans で答えたとき、結果と「もっと冒険したい」のあとの理由が、答えと合っている", async ({ page }) => {
  const BILL = graph.nodes.find((n) => n.name === "Bill Evans").id;
  await openCareer(page, `#/career/${BILL}`);
  for (const want of ["ジャズの教室", "1954年よりあと", "John Coltraneのほう", "ほかの国"]) {
    const ans = page.locator("#career-ask .career-ans");
    if (!(await ans.count())) break;
    const hit = ans.filter({ hasText: want });
    await ((await hit.count()) ? hit.first() : ans.first()).click();
    await page.waitForTimeout(150);
  }
  await answerAll(page, test.info());
  const ok = async (when) => {
    const s = await page.evaluate(() => window.Career._state());
    for (const r of s.results) {
      expect(r.check.citedOk, `${when}: ${r.why}`).toBe(true);
      expect(r.check.missedOk, `${when}: ${r.why}`).toBe(true);
    }
  };
  await ok("結果");
  await page.locator('#career-ask [data-mode="adventure"]').click();
  await ok("もっと冒険したい");
});

test("進路相談室（025）: 最初の画面で、画面の下まで黒板の緑になっている", async ({ page }) => {
  await openCareer(page);
  const at = await page.evaluate(() => { const el = document.elementFromPoint(window.innerWidth / 2, window.innerHeight - 3); return el && !!el.closest("#career"); });
  expect(at, "画面のいちばん下も進路相談室の地").toBe(true);
});
