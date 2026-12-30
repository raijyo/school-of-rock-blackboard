// 自己点検（2026-12-27）: 前の版の記録を持ったまま最新版を開いても、エラーなく続けられる。
// 生徒手帳（読んだ記録）、謎解き第1章の途中、第1章を解いた人、校長室の「君の1曲」、壊れた第2章の記録。
// 謎の答えや部屋の中身は使わない（記録の形だけを作る）。失敗しても画面の字を残さないよう、写真とトレースは撮らない。
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const GRAPH = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "graph.json"), "utf8"));
const M1 = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "mystery.json"), "utf8"));
const people = GRAPH.nodes.slice(0, 5).map((n) => n.id);

test.use({ trace: "off", screenshot: "off", video: "off" });
test.afterEach(async ({ page }) => { await page.close().catch(() => {}); });

// 065 より前の版が残した形（mystery.v1 に notes・noteSeen がない、mystery2.v1 がない）
const OLD = {
  middle: { started: true, have: [M1.items[0].id], used: [], docs: [M1.items[0].doc].filter(Boolean), solved: {}, placed: [], frames: null, hints: {}, doneAt: null, lastSay: "" },
  solved: { started: true, have: [], used: [], docs: [], solved: Object.fromEntries(Object.keys(M1.puzzles).map((k) => [k, true])), placed: [], frames: null, hints: {}, doneAt: "2026-12-27T00:00:00.000Z", lastSay: "" },
};
const principal = { thanked: true, songs: [{ id: "s1", title: "Blackbird", artist: "The Beatles", entries: [{ date: "2026-12-27", mood: "うれしい", heard: "前の版で書いた紙" }] }] };
const read = { v: 1, people: Object.fromEntries(people.map((id, i) => [id, { at: 1700000000000 + i, deep: i % 2 === 0 }])), lessons: {} };

function seed(page, mys, extra = {}) {
  return page.addInitScript(([m, pr, rd, ex]) => {
    try {
      if (sessionStorage.getItem("old-rec")) return;
      sessionStorage.setItem("old-rec", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
      if (m) localStorage.setItem("mystery.v1", JSON.stringify(m));
      localStorage.setItem("principal.v1", JSON.stringify(pr));
      localStorage.setItem("school.read", JSON.stringify(rd));
      for (const [k, v] of Object.entries(ex)) localStorage.setItem(k, v);
    } catch (_) { /* よい */ }
  }, [mys, principal, read, extra]);
}
async function open(page, testInfo) {
  testInfo.errs = [];
  page.on("pageerror", () => testInfo.errs.push("JavaScript のエラー"));
  await page.goto("index.html#/");
  await expect.poll(() => page.evaluate(() => !!(window.School && window.School._debug && window.School._debug().scene === "corridor")), { timeout: 30_000 }).toBe(true);
  await expect.poll(() => page.evaluate(() => !!(window.Mystery && window.Mystery.ready() && window.Mystery2 && window.Mystery2.ready() && window.Principal)), { timeout: 10_000 }).toBe(true);
}
// あちこちを開いて、エラーが出ないか
async function walk(page) {
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("school:me"))); // 生徒手帳
  await page.waitForTimeout(400);
  await page.keyboard.press("Escape");
  await page.evaluate(() => { if (window.Mystery.started()) window.Mystery.openNote(); });
  await page.waitForTimeout(300);
  await page.evaluate(() => window.Mystery.close());
  await page.goto("index.html#/staff/");
  await expect.poll(() => page.evaluate(() => !!(window.School && window.School._staff && window.School._staff().scene === "staff")), { timeout: 20_000 }).toBe(true);
  await page.goto("index.html#/music/");
  await expect(page.locator("#music-room")).toBeVisible({ timeout: 20_000 });
  await page.goto("index.html#/");
  await expect.poll(() => page.evaluate(() => !!(window.School && window.School._debug && window.School._debug().scene === "corridor")), { timeout: 20_000 }).toBe(true);
}

test("前の版の記録: 第1章の途中の人は、続きから遊べて、第2章は出ない", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await seed(page, OLD.middle);
  await open(page, testInfo);
  const r = await page.evaluate(() => ({ s1: window.Mystery.started(), have: window.Mystery._mem().have.length, s2: window.Mystery2.started(), can: window.Mystery2.canStart() }));
  await walk(page);
  const notes = await page.evaluate(() => { window.Mystery.openNote(); return { ch2: document.querySelectorAll(".mys-panel .mys-chapter").length }; });
  const left = await page.evaluate(() => JSON.parse(localStorage.getItem("principal.v1")).songs.length);
  const readLeft = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("school.read")).people).length);
  const errs = testInfo.errs.slice();
  await page.close();
  expect(errs).toEqual([]);
  expect(r).toEqual({ s1: true, have: 1, s2: false, can: false });
  expect(notes.ch2, "第2章を始めていないので、ノートは章の見出しなし").toBe(0);
  expect(left, "校長室の1曲は残る").toBe(1);
  expect(readLeft, "生徒手帳の読んだ記録は残る").toBe(people.length);
});

test("前の版の記録: 第1章を解いた人は、校長室に入れて、1曲は生徒手帳に残る。第2章を始められる", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await seed(page, OLD.solved);
  await open(page, testInfo);
  const r = await page.evaluate(() => ({ radio: (window.School._debug().spots.find((x) => x.kind === "radio") || {}).shown ? 1 : 0, opened: window.Mystery.opened(), can: window.Mystery2.canStart(), s2: window.Mystery2.started() }));
  // 校長室は画面（指示書 074）。前の版の「君の1曲」は、生徒手帳の「校長室の記録」で見られる
  await page.evaluate(() => window.Mystery.openOffice());
  await expect(page.locator("#office")).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window.Office._state().beat || {}).text || ""), { timeout: 10_000 }).not.toBe("");
  await page.evaluate(() => { location.hash = "#/"; });
  await expect.poll(() => page.evaluate(() => !!(window.School._debug() && window.School._debug().scene === "corridor")), { timeout: 20_000 }).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("school:me")));
  await page.waitForTimeout(600); // 開いてすぐの押し間違いを受け付けない間
  await page.locator("#handbook .hb-office > summary").click();
  await expect(page.locator("#handbook .prn-songwall")).toHaveCount(1);
  await expect(page.locator("#handbook .prn-heard-v")).toContainText("前の版で書いた紙");
  await page.keyboard.press("Escape");
  await walk(page);
  const left = await page.evaluate(() => JSON.parse(localStorage.getItem("principal.v1")).songs.length);
  const m1 = await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem("mystery.v1")).solved).length);
  const errs = testInfo.errs.slice();
  await page.close();
  expect(errs).toEqual([]);
  expect(r).toEqual({ radio: 1, opened: true, can: true, s2: false });
  expect(left).toBe(1);
  expect(m1, "第1章の解いた記録は残る").toBe(Object.keys(M1.puzzles).length);
});

test("前の版の記録: 第2章の記録が壊れていても、エラーにならず、第1章の記録は消えない", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await seed(page, OLD.solved, { "mystery2.v1": '{"started":true,"have":"x","chain":{"L":3},"paths":[null,{"ids":"a"}],"plugged":5' });
  await open(page, testInfo);
  await page.evaluate(() => window.Mystery.openOffice());
  await expect(page.locator("#office")).toBeVisible();
  await page.evaluate(() => { location.hash = "#/"; });
  await walk(page);
  const r = await page.evaluate(() => ({ s2: window.Mystery2.started(), m1: !!localStorage.getItem("mystery.v1") }));
  // 形の違う第2章の記録（読める JSON だが型が違う）
  await page.evaluate(() => { localStorage.setItem("mystery2.v1", JSON.stringify({ started: true, have: "x", chain: { L: 3 }, paths: [null, { ids: "a" }], plugged: 5, solved: [] })); window.Mystery2._reload(); });
  const r2 = await page.evaluate(() => { const m = window.Mystery2._mem(); return { have: Array.isArray(m.have), L: Array.isArray(m.chain.L), paths: m.paths.length, plugged: Array.isArray(m.plugged) }; });
  await page.evaluate(() => { window.Mystery.openNote(); });
  await page.waitForTimeout(300);
  const errs = testInfo.errs.slice();
  await page.close();
  expect(errs).toEqual([]);
  expect(r).toEqual({ s2: false, m1: true });
  expect(r2).toEqual({ have: true, L: true, paths: 0, plugged: true });
});
