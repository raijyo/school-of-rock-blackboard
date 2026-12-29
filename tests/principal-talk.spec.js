// 指示書 071 の確認（1回目）: 校長の長い話と、名言の解説。
// 校長室の中身は写真に撮らない（画面の字は数と決まった値で確かめる）。謎の答えは出さない（解き終えた状態を作ってから入る）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const TALK = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "principal_talk.json"), "utf8"));
const QUOTES = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "quotes.json"), "utf8"));
const QTEXT = new Set((Array.isArray(QUOTES) ? QUOTES : QUOTES.quotes).map((q) => q.text));
const LIVE = TALK.comments.filter((c) => c.say && c.say.length && QTEXT.has(c.text));

test.use({ trace: "off", screenshot: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
});
test.afterEach(async ({ page }, testInfo) => {
  await page.close().catch(() => {});
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const start = (page, principal) => page.addInitScript((pr) => {
  try {
    if (!sessionStorage.getItem("p071")) {
      localStorage.clear();
      if (pr) localStorage.setItem("principal.v1", JSON.stringify(pr));
      localStorage.setItem("hearts", JSON.stringify({ v: 1, hearts: [{ id: "keep-me", name: "Keep", ja: "" }] }));
      sessionStorage.setItem("p071", "1");
    }
    for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
  } catch (_) { /* よい */ }
}, principal || null);
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());
async function office(page, skipMood = true) {
  await page.goto("about:blank");
  await page.goto("index.html#/");
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect.poll(() => page.evaluate(() => !!(window.Mystery && window.Mystery.ready() && window.Principal)), { timeout: 10_000 }).toBe(true);
  await page.evaluate(() => { const m = window.Mystery.peek(); m.started = true; m.solved = { box: true, lock: true, frames: true, name: true }; window.Mystery.openOffice(); });
  await expect(page.locator(".mys-panel.office")).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!(window.Principal.ready() && window.Principal._talk())), { timeout: 10_000 }).toBe(true);
  // 入ると「今日の気分は?」も聞かれる（2回目の B）。ここでは「あとで」で校長の選ぶ画面へ
  if (skipMood && ((await page.evaluate(() => window.Principal._state())) || {}).kind === "mood") await talk(page).locator(".prn-acts > *", { hasText: "あとで" }).click();
}
const talk = (page) => page.locator(".mys-panel.office .prn-talk");
const act = (page, label) => talk(page).locator(".prn-acts > *", { hasText: label });
const st = (page) => page.evaluate(() => window.Principal._state());
const OLD = { thanked: true, songs: [{ id: "s1", title: "Blackbird", artist: "The Beatles", entries: [{ date: "2026-01-02", mood: "なつかしい", heard: "前からの紙" }] }] };

test("校長（071）: 入ると時間帯の一言。押すと「話を聞く」「名言を聞く」「お礼を読み返す」。話は1文ずつ進み、「もっと聞く」で次の話へ", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page, OLD);
  await office(page, false);
  const hellos = Object.values(TALK.hello).flat();
  await expect(talk(page).locator(".prn-hello")).toHaveCount(1);
  expect(hellos).toContain(await talk(page).locator(".prn-hello").textContent());
  // 続けて「今日の気分は?」と聞く。「あとで」で校長の選ぶ画面へ
  await expect(talk(page).locator(".prn-line").last()).toHaveText("今日の気分は?");
  await act(page, "あとで").click();
  for (const l of ["話を聞く", "名言を聞く", "今日の1曲", "お礼を読み返す"]) await expect(act(page, l)).toHaveCount(1);
  await act(page, "話を聞く").click();
  const s0 = await st(page);
  const c = TALK.chats.find((x) => x.id === s0.id);
  expect(c, "話がある").toBeTruthy();
  // 箱の大きさは変わらず、ボタンの位置も動かない
  const box0 = await talk(page).boundingBox();
  const next0 = await act(page, c.lines.length > 1 ? "次へ" : "もっと聞く").boundingBox();
  for (let i = 0; i < c.lines.length; i++) {
    await expect(talk(page).locator(".prn-line")).toHaveText([c.lines[i]]);
    const b = await talk(page).boundingBox();
    expect(Math.abs(b.height - box0.height), "箱の高さは変わらない").toBeLessThan(2);
    const n = await act(page, i < c.lines.length - 1 ? "次へ" : "もっと聞く").boundingBox();
    expect(Math.abs(n.y - next0.y), "ボタンは動かない").toBeLessThan(2);
    if (i < c.lines.length - 1) await act(page, "次へ").click();
  }
  await act(page, "もっと聞く").click();
  const s1 = await st(page);
  expect(s1.id, "次は別の話").not.toBe(c.id);
  // 止めるとメニューへ
  await act(page, "止める").click();
  await expect(act(page, "話を聞く")).toHaveCount(1);
});

test("校長（071）: 名言は解説つきで、止めるまで続く。50回続けても同じ名言が出ず、同じ人が続かない。最初の5つは知名度の高い人から", async ({ page }) => {
  test.setTimeout(180_000);
  await start(page, OLD);
  await office(page);
  await act(page, "名言を聞く").click();
  const seen = [], who = [];
  const pops = await page.evaluate(() => Object.fromEntries((window.__board.graph().nodes || []).map((n) => [n.id, n.pop || 0])));
  for (let k = 0; k < Math.min(50, LIVE.length); k++) {
    const s = await st(page);
    expect(s.kind).toBe("quote");
    const c = LIVE.find((x) => x.text === s.text);
    expect(c, "解説のある名言だけ").toBeTruthy();
    expect(seen, "同じ名言は出ない").not.toContain(s.text);
    if (who.length) expect(s.artist, "同じ人の名言は続けて出さない").not.toBe(who[who.length - 1]);
    seen.push(s.text); who.push(s.artist);
    // 名言の本文・原文・出典が出る
    await expect(talk(page).locator(".prn-q-en")).toHaveText(c.text);
    await expect(talk(page).locator(".prn-q-ja")).toHaveCount(1);
    await expect(talk(page).locator(".prn-q-src")).toHaveCount(1);
    // 解説を1つずつ
    for (let i = 0; i < c.say.length; i++) {
      await expect(talk(page).locator(".prn-line")).toHaveText([c.say[i]]);
      await act(page, i < c.say.length - 1 ? "次へ" : "次の名言へ").click();
    }
  }
  // 最初の5人は、黒板の知名度の高い順（同じ人を続けない決まりの範囲で）
  const firstPops = who.slice(0, 5).map((id) => pops[id] || 0);
  const allPops = LIVE.map((c) => pops[c.artist_id] || 0).sort((a, b) => b - a);
  expect(Math.min(...firstPops), "最初の5つは有名な人").toBeGreaterThanOrEqual(allPops[Math.min(allPops.length - 1, 9)]);
  await act(page, "止める").click();
  await expect(act(page, "名言を聞く")).toHaveCount(1);
});

test("校長（071）: 自動で話すを入れると勝手に進み、「止める」で止まる。最初は切ってある。動きを減らす設定では出ない", async ({ page }) => {
  test.setTimeout(90_000);
  await start(page, OLD);
  await office(page);
  await act(page, "話を聞く").click();
  await expect(act(page, "自動で話す: 切")).toHaveCount(1);
  const a = await st(page);
  await act(page, "自動で話す").click();
  await expect(act(page, "自動で話す: 入")).toHaveCount(1);
  await expect.poll(async () => JSON.stringify(await st(page)), { timeout: 15_000 }).not.toBe(JSON.stringify(a));
  await act(page, "止める").click();
  const b = await st(page);
  await page.waitForTimeout(4000);
  expect(await st(page)).toEqual(b);
  // 動きを減らす設定
  await page.emulateMedia({ reducedMotion: "reduce" });
  await act(page, "話を聞く").click();
  await expect(act(page, "自動で話す")).toHaveCount(0);
});

test("校長（071）: 名前から黒板へ行って戻ると続きから。途中で閉じても固まらない。前からの記録（紙・お礼・ハート）は消えない", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page, OLD);
  await office(page);
  await act(page, "名言を聞く").click();
  const s = await st(page);
  const c = LIVE.find((x) => x.text === s.text);
  if (c.say.length > 1) await act(page, "次へ").click();
  const mid = await st(page);
  await talk(page).locator(".prn-q-name").click();
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 20_000 });
  // 戻る
  await page.evaluate(() => { location.hash = "#/"; });
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 20_000 }).toBe("corridor");
  await page.evaluate(() => window.Mystery.openOffice());
  await expect.poll(async () => (await st(page)) || {}, { timeout: 10_000 }).toMatchObject({ kind: "quote", text: mid.text, i: mid.i });
  // 途中で閉じて開き直す
  await page.evaluate(() => window.Mystery.close());
  await page.evaluate(() => window.Mystery.openOffice());
  await expect(talk(page)).toBeVisible();
  // 今日の気分をまだ選んでいないので、入ると聞かれる。校長を押すと選ぶ画面
  await page.locator(".mys-panel.office .prn-name").click();
  await expect(act(page, "話を聞く")).toHaveCount(1);
  const m = await page.evaluate(() => JSON.parse(localStorage.getItem("principal.v1")));
  expect(m.thanked).toBe(true);
  expect(m.songs).toMatchObject(OLD.songs);
  expect(await page.evaluate(() => localStorage.getItem("hearts"))).toContain("keep-me");
});

test("校長（071）: 名言が長くても、校長の言葉はスクロールせずに見える", async ({ page }) => {
  await start(page, OLD);
  await office(page);
  await act(page, "名言を聞く").click();
  for (let i = 0; i < 24; i++) {
    const r = await talk(page).evaluate((t) => {
      const b = (q) => t.querySelector(q).getBoundingClientRect();
      const q = t.querySelector(".prn-quote");
      return { line: b(".prn-line").bottom, acts: b(".prn-acts").top, quote: b(".prn-quote").bottom, top: b(".prn-line").top, over: t.scrollHeight - t.clientHeight, h: q.clientHeight };
    });
    expect(r.line, "言葉はボタンに隠れない").toBeLessThanOrEqual(r.acts + 1);
    expect(r.quote, "名言の枠と重ならない").toBeLessThanOrEqual(r.top + 1);
    expect(r.over, "箱そのものはスクロールしない").toBeLessThanOrEqual(1);
    expect(r.h).toBeGreaterThan(110);
    await talk(page).locator(".prn-next").click();
  }
});
