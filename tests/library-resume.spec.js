// 指示書 107 の確認: 読みかけの本に戻れる。読んでいた所は段落の番号と段落の中の割合で覚える。
// スマホ（360×740・タッチ）と PC（1280×800・マウス）で動かす
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const INDEX = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "stories", "index.json"), "utf8")).people;
const PHONE = { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
const PC = { viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false };

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("resume.test")) { localStorage.clear(); sessionStorage.setItem("resume.test", "1"); }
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
const lib = (page) => page.evaluate(() => window.Library && window.Library._state());
async function openLib(page) {
  await page.goto("index.html#/library/");
  await expect(page.locator("#library")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#library .lib-shelf .lib-book").first()).toBeAttached({ timeout: 20_000 });
}
// 世界の図書室の、長い本から n 冊
async function longBooks(page, n) {
  const s = await lib(page);
  return s.shelves.flatMap((x) => x.keys).filter((k) => INDEX[k]).sort((a, b) => (INDEX[b].chars || 0) - (INDEX[a].chars || 0)).slice(0, n);
}
const deepReady = async (page) => {
  await expect(page.locator("#deep")).toBeVisible();
  await expect(page.locator("#deep .deep-article")).not.toContainText("読み込み中", { timeout: 15_000 });
  await page.waitForTimeout(250);
};
// 棚の本 → 表紙 → 読む
async function readFromShelf(page, k) {
  const book = page.locator(`#library .lib-shelf .lib-book[data-k="${k}"]`);
  await book.scrollIntoViewIfNeeded();
  await book.click();
  await expect(page.locator("#library .lib-cover")).toBeVisible();
  await page.locator("#library .lib-read").click();
  await deepReady(page);
}
// 本文の、全体のうち frac の所まで送る（指やホイールと同じく scroll が起きる）
async function readTo(page, frac) {
  await page.evaluate((f) => { const sc = document.querySelector("#deep .deep-scroll"); sc.scrollTop = Math.round((sc.scrollHeight - sc.clientHeight) * f); sc.dispatchEvent(new Event("scroll")); }, frac);
  await page.waitForTimeout(400);
}
async function closeDeep(page) {
  await page.locator("#deep .deep-close").click();
  await expect(page.locator("#deep")).toBeHidden();
  await expect(page.locator("#library")).toBeVisible();
  await page.waitForTimeout(200);
}
// 今、画面のいちばん上にある段落（番号と字の始め）
const topPara = (page) => page.evaluate(() => {
  const sc = document.querySelector("#deep .deep-scroll"), kids = [...document.querySelector("#deep .deep-article").children];
  const top = sc.getBoundingClientRect().top, bottom = sc.getBoundingClientRect().bottom;
  const i = kids.findIndex((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.bottom > top + 1; });
  const r = kids[i].getBoundingClientRect();
  return { i, text: kids[i].textContent.slice(0, 24), seen: r.top < bottom && r.bottom > top, f: (top - r.top) / r.height, size: document.documentElement.dataset.rs || "中" };
});
const resumeShelf = (page) => page.evaluate(() => [...document.querySelectorAll("#library .lib-resume .lib-book")].map((b) => ({ k: b.dataset.resume, pct: +b.dataset.pct, bar: (b.querySelector(".lib-pbar i") || {}).style?.width || "", text: (b.querySelector(".lib-pct") || {}).textContent || "" })));

test("107: 半分まで読んで閉じ、文字を「小」から「大」にして開き直しても、同じ段落が画面に出る", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => { if (!sessionStorage.getItem("resume.size")) { sessionStorage.setItem("resume.size", "1"); localStorage.setItem("read.text", JSON.stringify({ s: "s" })); } });
  await openLib(page);
  const [k] = await longBooks(page, 1);
  await readFromShelf(page, k);
  await readTo(page, 0.5);
  const before = await topPara(page);
  expect(before.size).toBe("s");
  await closeDeep(page);
  // 「読みかけ」に1冊。割合の数と細い線
  const shelf = await resumeShelf(page);
  expect(shelf.map((x) => x.k)).toEqual([k]);
  expect(shelf[0].pct).toBeGreaterThan(30);
  expect(shelf[0].pct).toBeLessThan(70);
  expect(shelf[0].text).toBe(`${shelf[0].pct}%`);
  expect(shelf[0].bar).toBe(`${shelf[0].pct}%`);
  // 文字を「大」にして、開き直す
  await page.evaluate(() => localStorage.setItem("read.text", JSON.stringify({ s: "l" })));
  await page.reload();
  await expect(page.locator(`#library .lib-resume .lib-book[data-resume="${k}"]`)).toBeVisible({ timeout: 30_000 });
  await shot(page, testInfo, "107_読みかけ");
  await page.locator(`#library .lib-resume .lib-book[data-resume="${k}"]`).click();
  await expect.poll(() => page.evaluate(() => decodeURIComponent(location.hash))).toBe(`#/deep/${k}`);
  await expect(page.locator("#library .lib-cover")).toBeHidden(); // 表紙を通らず、すぐ読む
  await deepReady(page);
  const after = await topPara(page);
  console.log(`RESUME107 ${testInfo.project.name} 小 ${before.i}段落目 ${before.f.toFixed(2)}「${before.text}」→ 大 ${after.i}段落目 ${after.f.toFixed(2)}「${after.text}」`);
  expect(after.size).toBe("l");
  expect(after.i, "同じ段落").toBe(before.i);
  expect(after.text).toBe(before.text);
  expect(after.seen).toBe(true);
  expect(Math.abs(after.f - before.f), "段落の中の同じあたり").toBeLessThan(0.12);
  await shot(page, testInfo, "107_続きから");
});

test("107: 3冊を途中で閉じると新しい順に3冊。4冊目でいちばん古いものが外れる。最後まで読むと外れ、なくなると段も出ない", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await openLib(page);
  expect(await page.locator("#library .lib-resume").count(), "読みかけがないときは段を出さない").toBe(0);
  const ks = await longBooks(page, 4);
  // 開いてすぐ閉じた本は入れない
  await readFromShelf(page, ks[0]);
  await closeDeep(page);
  expect(await page.locator("#library .lib-resume").count()).toBe(0);
  for (let i = 0; i < 4; i++) {
    await readFromShelf(page, ks[i]);
    await readTo(page, 0.2 + i * 0.1);
    await closeDeep(page);
    const want = ks.slice(0, i + 1).reverse().slice(0, 3);
    expect((await resumeShelf(page)).map((x) => x.k), `${i + 1}冊目を閉じたあと`).toEqual(want);
  }
  // 画面の中: 見出しと本が、ほかの押せるものに重ならず、横にはみ出さない
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(200);
  const look = await page.evaluate(() => {
    const sec = document.querySelector("#library .lib-resume");
    const mine = [sec.querySelector("h2"), ...sec.querySelectorAll(".lib-book")];
    const others = [...document.querySelectorAll("#library button, #library input, #library h2, #library .lib-count")].filter((e) => !sec.contains(e) && e.getBoundingClientRect().height > 0 && !e.closest(".lib-cover"));
    const over = [];
    for (const a of mine) for (const b of others) {
      const p = a.getBoundingClientRect(), q = b.getBoundingClientRect();
      if (p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1) over.push(`${a.className}|${b.className || b.tagName}`);
    }
    const outside = mine.filter((e) => { const r = e.getBoundingClientRect(); return r.left < 0 || r.right > innerWidth; }).length;
    const bars = [...sec.querySelectorAll(".lib-prog")].map((p) => { const r = p.getBoundingClientRect(), b = p.closest(".lib-book").getBoundingClientRect(); return r.left >= b.left - 0.5 && r.right <= b.right + 0.5 && r.bottom <= b.bottom + 0.5; });
    const small = [...sec.querySelectorAll(".lib-book")].filter((b) => { const r = b.getBoundingClientRect(); return r.width < 44 || r.height < 44; }).length;
    return { over, outside, side: document.documentElement.scrollWidth - document.documentElement.clientWidth, bars, small };
  });
  expect(look.over, "重なる物").toEqual([]);
  expect(look.outside, "横にはみ出す物").toBe(0);
  expect(look.side, "ページが横にはみ出す").toBeLessThanOrEqual(0);
  expect(look.bars.every(Boolean), "線と数は本の中").toBe(true);
  expect(look.small, "押しにくい小さい本").toBe(0);
  await shot(page, testInfo, "107_読みかけ3冊");
  // 読みかけから開いて最後まで読むと外れる。閉じると読みかけの段のあった所へ戻る
  let left = [ks[3], ks[2], ks[1]];
  for (const k of [ks[3], ks[2], ks[1]]) {
    await page.locator(`#library .lib-resume .lib-book[data-resume="${k}"]`).click();
    await deepReady(page);
    await readTo(page, 1);
    await closeDeep(page);
    left = left.filter((x) => x !== k);
    expect((await resumeShelf(page)).map((x) => x.k), "最後まで読んだ本は外れる").toEqual(left);
    if (left.length) { const top = await page.evaluate(() => document.querySelector("#library .lib-resume").getBoundingClientRect().top); expect(top).toBeLessThan(740); }
  }
  expect(await page.locator("#library .lib-resume").count(), "空の枠も出さない").toBe(0);
  // 再読み込みしても出ない
  await page.reload();
  await expect(page.locator("#library .lib-shelf .lib-book").first()).toBeAttached({ timeout: 30_000 });
  expect(await page.locator("#library .lib-resume").count()).toBe(0);
});

test("107: 前からの px だけの記録があっても、エラーなく、これまでどおりその所から開く", async ({ page }) => {
  test.setTimeout(60_000);
  await openLib(page);
  const [k, k2] = await longBooks(page, 2);
  await page.evaluate(([a, b]) => { localStorage.setItem(`deep.pos.${a}`, "900"); localStorage.setItem(`deep.pos.${b}`, "こわれた"); }, [k, k2]);
  await readFromShelf(page, k);
  const top = await page.evaluate(() => document.querySelector("#deep .deep-scroll").scrollTop);
  expect(Math.abs(top - 900), "前の記録の長さの所").toBeLessThan(3);
  await closeDeep(page);
  // 閉じると新しい形で残る。読みかけにも入る
  const saved = await page.evaluate((a) => JSON.parse(localStorage.getItem(`deep.pos.${a}`)), k);
  expect(Number.isInteger(saved.b)).toBe(true);
  expect((await resumeShelf(page)).map((x) => x.k)).toEqual([k]);
  // こわれた記録は、いちばん上から
  await readFromShelf(page, k2);
  expect(await page.evaluate(() => document.querySelector("#deep .deep-scroll").scrollTop)).toBe(0);
  await closeDeep(page);
});

test("107: 記録を移すと、読みかけもほかの端末へ移り、その段落から開く。こちらの読みかけも消えない", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "2つの端末を1つの確認で使う");
  test.setTimeout(150_000);
  const device = async (use) => {
    const ctx = await browser.newContext({ ...use, baseURL: "http://127.0.0.1:8000/", acceptDownloads: true });
    const page = await ctx.newPage();
    page.__errors = [];
    page.on("pageerror", (e) => page.__errors.push(String(e)));
    await page.addInitScript(() => {
      try {
        if (!sessionStorage.getItem("rec.init")) { sessionStorage.setItem("rec.init", "1"); localStorage.clear(); }
        for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
      } catch (_) { /* よい */ }
    });
    return { ctx, page };
  };
  // スマホで2冊を途中まで
  const a = await device(PHONE);
  await openLib(a.page);
  const ks = await longBooks(a.page, 3);
  const spots = {};
  for (const k of [ks[0], ks[1]]) {
    await readFromShelf(a.page, k);
    await readTo(a.page, 0.4);
    spots[k] = await topPara(a.page);
    await closeDeep(a.page);
  }
  await a.page.goto("index.html#/about/");
  await expect(a.page.locator("#about .rec-export")).toBeVisible({ timeout: 30_000 });
  const [dl] = await Promise.all([a.page.waitForEvent("download"), a.page.locator("#about .rec-export").click()]);
  const text = fs.readFileSync(await dl.path(), "utf8");
  expect(Object.keys(JSON.parse(text).keys)).toContain("library.reading");
  expect(Object.keys(JSON.parse(text).keys).some((x) => x.startsWith("deep.pos.")), "端末ごとの位置は移さない").toBe(false);
  expect(a.page.__errors).toEqual([]);
  await a.ctx.close();
  // PC は別の1冊を途中まで読んでいる
  const b = await device(PC);
  await openLib(b.page);
  await readFromShelf(b.page, ks[2]);
  await readTo(b.page, 0.3);
  await closeDeep(b.page);
  await b.page.goto("index.html#/about/");
  await expect(b.page.locator("#about .rec-export")).toBeVisible({ timeout: 30_000 });
  await b.page.locator("#about .rec-box input[type=file]").setInputFiles({ name: dl.suggestedFilename(), mimeType: "application/json", buffer: Buffer.from(text) });
  await Promise.all([b.page.waitForEvent("load"), b.page.locator("#about .rec-go").click()]);
  await expect(b.page.locator("#about .rec-undo")).toBeVisible({ timeout: 30_000 });
  await openLib(b.page);
  const got = (await resumeShelf(b.page)).map((x) => x.k);
  expect(got.sort(), "両方の読みかけ").toEqual([ks[0], ks[1], ks[2]].sort());
  // 移ってきた本は、スマホで読んでいた段落から（画面の幅が違っても）
  await b.page.locator(`#library .lib-resume .lib-book[data-resume="${ks[0]}"]`).click();
  await deepReady(b.page);
  const p = await topPara(b.page);
  console.log(`RESUME107 移した読みかけ: スマホ ${spots[ks[0]].i}段落目 → PC ${p.i}段落目`);
  expect(p.i).toBe(spots[ks[0]].i);
  expect(b.page.__errors).toEqual([]);
  await b.ctx.close();
});

test("107: ページの題は「音楽の学校 — 音楽の系譜を黒板で」（og:title と同じ）", async ({ page }) => {
  const html = fs.readFileSync(path.join(__dirname, "..", "docs", "index.html"), "utf8"); // 書いてある題（開いたあとに app.js が付ける題ではなく）
  const og = /<meta property="og:title" content="([^"]+)">/.exec(html)[1];
  expect(/<title>([^<]+)<\/title>/.exec(html)[1]).toBe(og);
  expect(og).toBe("音楽の学校 — 音楽の系譜を黒板で");
  await page.goto("index.html");
  await expect(page).toHaveTitle(og, { timeout: 30_000 });
});
