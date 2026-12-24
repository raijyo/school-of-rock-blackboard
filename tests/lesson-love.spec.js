// 特別授業の深い解説（指示書 043）の確認。今の解説は1字も変えず、別の読みものとして足す
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const BEATLES = "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d";
const DIR = path.join(__dirname, "..", "docs", "data", "lessons");
const L = JSON.parse(fs.readFileSync(path.join(DIR, `${BEATLES}.json`), "utf8"));
const DEEP = path.join(DIR, "deep", BEATLES);
const FROZEN = JSON.parse(fs.readFileSync(path.join(DEEP, "frozen.json"), "utf8"));
const IDX = JSON.parse(fs.readFileSync(path.join(DEEP, "index.json"), "utf8")).files;
const FIRST = L.albums.findIndex((a) => a.deep);

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try { if (!sessionStorage.getItem("love.test")) { localStorage.clear(); sessionStorage.setItem("love.test", "1"); } } catch (_) { /* 使えなくてもよい */ }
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
async function open(page, i) {
  await page.goto(`index.html#/lesson/${BEATLES}/${i}`);
  await expect(page.locator(".lesson-no")).toHaveText(`${i + 1}枚目`, { timeout: 30_000 });
}
const noSide = (sel) => (page) => page.evaluate((q) => { const e = q ? document.querySelector(q) : document.documentElement; return e.scrollWidth <= e.clientWidth + 1; }, sel);
const body = (f) => fs.readFileSync(path.join(DEEP, `${f}.md`), "utf8").replace(/^---\n[\s\S]*?\n---\n/, "");
const chars = (b) => b.split("\n").filter((l) => !l.startsWith("#")).join("\n")
  .replace(/\[([^\]\n]+)\]\((id|listen):([^)\n]*(?:\([^)\n]*\)[^)\n]*)*)\)/g, (m, a, k) => (k === "id" ? a : "")).replace(/\s/g, "").length;

test("深い解説（043）: 今ある解説と曲の紹介は1字も変わっていない。深い解説のファイルと字数", async () => {
  const h = crypto.createHash("sha256");
  for (const a of L.albums) {
    for (const k of ["period", "change", "about", "comment"]) h.update(Buffer.concat([Buffer.from(a[k] || "", "utf8"), Buffer.from([0])]));
    for (const t of a.tracks || []) h.update(Buffer.concat([Buffer.from(t.note || "", "utf8"), Buffer.from([0])]));
  }
  expect(h.digest("hex"), "今の解説の指紋").toBe(FROZEN.digest);
  expect(FIRST, "深い解説のある1枚").toBeGreaterThanOrEqual(0);
  for (const a of L.albums) {
    if (!a.deep) continue;
    const n = chars(body(a.deep));
    expect(n, `${a.title} の字数`).toBeGreaterThanOrEqual(2500);
    expect(n, `${a.title} の字数`).toBeLessThanOrEqual(4000);
    for (const t of (a.tracks || []).filter((x) => x.pick)) {
      expect(t.deep, `${a.title}「${t.title}」に深い解説`).toBeTruthy();
      const k = chars(body(t.deep));
      expect(k, `${t.title} の字数`).toBeGreaterThanOrEqual(200);
      expect(k, `${t.title} の字数`).toBeLessThanOrEqual(900);
      expect(IDX[t.deep], `${t.deep} が一覧にある`).toBeTruthy();
    }
    expect(IDX[a.deep], `${a.deep} が一覧にある`).toBeTruthy();
  }
});

test("深い解説（043）: 今の解説の下の「深く読む」から開き、目次・読んだ所の線・文の中の「▶ 聴く」・プレーヤーへ戻る・続きから読む が動く", async ({ page }, testInfo) => {
  await open(page, FIRST);
  const entry = page.locator(".lesson-deep");
  await expect(entry).toBeVisible();
  await expect(entry.locator(".deep-entry-title")).toHaveText(IDX[L.albums[FIRST].deep].title);
  // 今の解説（この1枚）の下にある
  expect(await page.evaluate(() => {
    const secs = [...document.querySelectorAll("#lesson-card .lesson-sec")];
    const d = secs.findIndex((s) => s.classList.contains("lesson-deep"));
    const about = secs.findIndex((s) => s.querySelector("h3") && s.querySelector("h3").textContent === "この1枚");
    return d > about && about >= 0;
  }), "今の解説の下").toBe(true);
  await shot(page, testInfo, "043_入口");
  await entry.locator(".deep-open").click();
  const v = page.locator("#deep");
  await expect(v).toBeVisible();
  await expect(v.locator(".deep-title")).toHaveText(IDX[L.albums[FIRST].deep].title);
  await expect(v.locator(".deep-article h3").first()).toBeVisible();
  // 文字の大きさと行の間、横にはみ出さない
  const st = await v.locator(".deep-article p").nth(3).evaluate((e) => { const c = getComputedStyle(e); return { fs: parseFloat(c.fontSize), lh: parseFloat(c.lineHeight) / parseFloat(c.fontSize) }; });
  expect(st.fs, "本文は17px以上").toBeGreaterThanOrEqual(17);
  expect(st.lh, "行の間").toBeGreaterThanOrEqual(1.8);
  expect(await noSide(".deep-scroll")(page), "横にはみ出さない").toBe(true);
  if (testInfo.project.name === "PC") {
    const w = await v.locator(".deep-article p").nth(3).evaluate((e) => e.clientWidth / parseFloat(getComputedStyle(e).fontSize));
    expect(w, "PC では1行40字くらいまで").toBeLessThanOrEqual(42);
  }
  // 文の中の「▶ 聴く」
  const li = v.locator(".deep-listen").first();
  await expect(li).toBeVisible();
  expect(await li.getAttribute("href")).toMatch(/^https:\/\/music\.youtube\.com\/search\?q=/);
  await shot(page, testInfo, "043_読む画面");
  // 目次から章へ移り、読んだ所の線が伸びる
  const toc = v.locator(".deep-toc-b");
  expect(await toc.count(), "目次").toBeGreaterThanOrEqual(4);
  await toc.nth(3).click();
  await expect.poll(() => v.locator(".deep-scroll").evaluate((e) => e.scrollTop), { message: "章へ移る" }).toBeGreaterThan(300);
  const bar = await v.locator(".deep-progress span").evaluate((e) => parseFloat(e.style.width));
  expect(bar, "読んだ所の線").toBeGreaterThan(5);
  const at = await v.locator(".deep-scroll").evaluate((e) => e.scrollTop);
  // プレーヤーへ戻る（閉じて、その1枚のジャケットへ）
  await v.locator(".deep-player").click();
  await expect(v).toBeHidden();
  await expect.poll(() => page.evaluate(() => decodeURIComponent(location.hash)), { message: "特別授業の1枚に戻る" }).toBe(`#/lesson/${BEATLES}/${FIRST}`);
  await expect(page.locator(".lesson-jacket")).toBeVisible();
  // もう一度開くと、続きから
  console.log(`LOVEDBG before ${testInfo.project.name} ${await page.evaluate(() => JSON.stringify({ at: window.__deepLast, ls: Object.keys(localStorage).filter((x) => x.startsWith("deep.pos")).map((x) => [x, localStorage.getItem(x)]) }))}`);
  await page.locator(".lesson-deep .deep-open").click();
  await expect(v).toBeVisible();
  await page.waitForTimeout(1000);
  console.log(`LOVEDBG after ${testInfo.project.name} ${await page.evaluate(() => JSON.stringify({ at: window.__deepLast, hash: location.hash, top: document.querySelector("#deep .deep-scroll").scrollTop, ls: Object.keys(localStorage).filter((x) => x.startsWith("deep.pos")).map((x) => [x, localStorage.getItem(x)]) }))}`);
  await expect.poll(() => v.locator(".deep-scroll").evaluate((e) => e.scrollTop), { message: "続きから" }).toBeGreaterThan(at - 40);
  await v.locator(".deep-close-end").scrollIntoViewIfNeeded();
  await v.locator(".deep-close-end").click();
  await expect(v).toBeHidden();
  await expect(page.locator(".lesson-no")).toHaveText(`${FIRST + 1}枚目`);
});

test("深い解説（043）: 聴きどころの曲の「この曲を深く読む」が開く。深い解説のない1枚には入口が出ない。URL で直接開いて閉じると、その1枚に戻る", async ({ page }) => {
  await open(page, FIRST);
  const a = L.albums[FIRST];
  const t = a.tracks.find((x) => x.pick && x.deep);
  await page.locator(`.lesson-picks [data-deep="${t.deep}"]`).click();
  await expect(page.locator("#deep")).toBeVisible();
  await expect(page.locator("#deep .deep-title")).toHaveText(IDX[t.deep].title);
  await page.locator("#deep .deep-close").click();
  await expect(page.locator("#deep")).toBeHidden();
  // 全曲の一覧の中にも
  await page.locator(".lesson-track.pick summary").first().click();
  await expect(page.locator(".lesson-track.pick[open] .deep-open")).toBeVisible();
  // まだ深い解説のない1枚
  const none = L.albums.findIndex((x) => !x.deep);
  if (none >= 0) { await open(page, none); await expect(page.locator(".lesson-deep")).toHaveCount(0); }
  // URL で直接
  await page.goto("about:blank");
  await page.goto(`index.html#/deep/${encodeURIComponent(`lesson~${BEATLES}~${FIRST}~${a.deep}`)}`);
  await expect(page.locator("#deep .deep-title")).toHaveText(IDX[a.deep].title, { timeout: 30_000 });
  await page.locator("#deep .deep-close").click();
  await expect(page.locator(".lesson-no")).toHaveText(`${FIRST + 1}枚目`, { timeout: 15_000 });
});
