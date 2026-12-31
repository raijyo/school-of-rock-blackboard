// 長い文を読みやすくする（指示書 105）: 深い解説と特別授業の「文字」のボタン（大きさ 小・中・大、書体 手書き・ゴシック）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const JIMI = "06fb1c8b-566e-4cb2-985b-b467c90781d4"; // 深い解説に曲のプレーヤーがある人
const BEATLES = "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d";
const SIZES = ["小", "中", "大"];
const FONTS = ["手書き", "ゴシック"];

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.route(/open\.spotify\.com|scdn\.co|spotifycdn/, (r) => r.abort());
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
function save(testInfo, name, buf) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${name}.png`), buf);
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}
async function openDeep(page, id = JIMI) {
  await page.goto(`index.html#/deep/${id}`);
  await expect(page.locator("#deep .deep-article h2.deep-title")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#deep > .read-btn")).toBeVisible({ timeout: 15_000 });
}
async function openLesson(page, i = 0) {
  await page.goto(`index.html#/lesson/${BEATLES}/${i}`);
  await expect(page.locator(".lesson-no")).toHaveText(`${i + 1}枚目`, { timeout: 30_000 });
  await expect(page.locator("#lesson > .read-btn")).toBeVisible({ timeout: 15_000 });
}
// 「文字」を押して選ぶ
async function choose(page, btn, size, font) {
  await page.locator(btn).click();
  const panel = page.locator(".read-panel");
  await expect(panel).toBeVisible();
  if (size) await panel.getByRole("button", { name: size, exact: true }).click();
  if (font) await panel.getByRole("button", { name: font, exact: true }).click();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
}
// 重なり・はみ出し・1行の字数を調べる（box: 段落の入れ物、sc: 送る所。なければ画面）
const look = (page, box, sc) => page.evaluate(([box, sc]) => {
  const B = document.querySelector(box), S = sc ? document.querySelector(sc) : document.documentElement;
  const out = { over: [], side: S.scrollWidth - S.clientWidth, wide: 0, maxChars: 0 };
  const kids = [...B.children].filter((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && getComputedStyle(e).position !== "sticky"; });
  for (let i = 1; i < kids.length; i++) {
    const a = kids[i - 1].getBoundingClientRect(), b = kids[i].getBoundingClientRect();
    if (b.top < a.bottom - 1 && b.left < a.right && a.left < b.right) out.over.push(`${kids[i - 1].className || kids[i - 1].tagName}/${kids[i].className || kids[i].tagName}`);
  }
  const view = S === document.documentElement ? window.innerWidth : S.getBoundingClientRect().right;
  for (const e of B.querySelectorAll("p, h2, h3, li, iframe, .deep-listen, .lesson-track, .lesson-jacket")) {
    const r = e.getBoundingClientRect();
    if (r.width > 0 && r.right > view + 1) out.wide++;
  }
  // 1行の字数: 全角1字の幅（その段落の字の大きさ、1em）で、段落の幅を割る
  for (const p of B.querySelectorAll("p.lesson-text, .deep-article > p:not([class])")) { // 本文の段落（小さな字の説明書きは除く）
    const r = p.getBoundingClientRect();
    if (!r.width) continue;
    const s = document.createElement("span"); s.style.cssText = "display:inline-block;width:1em;height:1px"; p.append(s);
    const w = s.getBoundingClientRect().width; s.remove();
    out.maxChars = Math.max(out.maxChars, r.width / w);
  }
  return out;
}, [box, sc]);

test("105: 大きさ3つ×書体2つの全部で、深い解説と特別授業の本文・見出し・曲のプレーヤーが重ならず、横にはみ出さない。PC は1行が全角45字まで", async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  const pc = testInfo.project.name === "PC";
  for (const [where, open, btn, box, sc] of [["深い解説", openDeep, "#deep > .read-btn", "#deep .deep-article", "#deep .deep-scroll"], ["特別授業", openLesson, "#lesson > .read-btn", "#lesson-card", null]]) {
    await open(page);
    for (const size of SIZES) for (const font of FONTS) {
      await choose(page, btn, size, font);
      await page.waitForTimeout(150);
      const o = await look(page, box, sc);
      console.log(`READ105 ${testInfo.project.name} ${where} ${size}・${font}: 重なり ${o.over.length} 横のはみ出し ${o.side}px はみ出した物 ${o.wide} 1行の字数 ${o.maxChars.toFixed(1)}`);
      expect(o.over, `${where} ${size}・${font}: 重ならない`).toEqual([]);
      expect(o.side, `${where} ${size}・${font}: 横にはみ出さない`).toBeLessThanOrEqual(1);
      expect(o.wide, `${where} ${size}・${font}: 画面の外へ出る物がない`).toBe(0);
      if (pc) expect(o.maxChars, `${where} ${size}・${font}: 1行が全角45字まで`).toBeLessThanOrEqual(45.5);
      if ((size === "大" && font === "ゴシック") || (size === "小" && font === "手書き")) save(testInfo, `105_${where}_${size}_${font}`, await page.screenshot());
    }
    await choose(page, btn, "中", "手書き");
  }
});

test("105: 途中まで読んで大きさや書体を変えても、読んでいた段落が画面の同じ所に残る", async ({ page }) => {
  // 深い解説
  await openDeep(page);
  const deepTop = (i) => page.evaluate((i) => { const sc = document.querySelector("#deep .deep-scroll"); const p = document.querySelectorAll("#deep .deep-article > p")[i]; return Math.round(p.getBoundingClientRect().top - sc.getBoundingClientRect().top); }, i);
  await page.evaluate(() => { const sc = document.querySelector("#deep .deep-scroll"); const p = document.querySelectorAll("#deep .deep-article > p")[8]; sc.scrollTop += p.getBoundingClientRect().top - sc.getBoundingClientRect().top - 120; });
  await page.waitForTimeout(200);
  for (const [s, f] of [["大", null], [null, "ゴシック"], ["小", null], ["中", "手書き"]]) {
    const before = await deepTop(8);
    await choose(page, "#deep > .read-btn", s, f);
    const after = await deepTop(8);
    expect(Math.abs(after - before), `深い解説 ${s || f}: 段落が同じ所（${before} → ${after}）`).toBeLessThanOrEqual(3);
  }
  // 特別授業
  await openLesson(page);
  const sel = "#lesson-card .lesson-text";
  const n = await page.locator(sel).count();
  const k = Math.min(n - 1, 3);
  await page.locator(sel).nth(k).scrollIntoViewIfNeeded();
  await page.evaluate(([sel, k]) => window.scrollBy(0, document.querySelectorAll(sel)[k].getBoundingClientRect().top - 140), [sel, k]);
  await page.waitForTimeout(200);
  const lessonTop = () => page.evaluate(([sel, k]) => Math.round(document.querySelectorAll(sel)[k].getBoundingClientRect().top), [sel, k]);
  for (const [s, f] of [["大", "ゴシック"], ["小", "手書き"], ["中", null]]) {
    const before = await lessonTop();
    await choose(page, "#lesson > .read-btn", s, f);
    const after = await lessonTop();
    expect(Math.abs(after - before), `特別授業 ${s}: 段落が同じ所（${before} → ${after}）`).toBeLessThanOrEqual(3);
  }
});

test("105: 選んだものは、読み込み直しても、ほかの人の解説や特別授業を開いても残る。「文字」は押せると分かる見た目", async ({ page }) => {
  await openDeep(page);
  const b = page.locator("#deep > .read-btn");
  const st = await b.evaluate((e) => { const s = getComputedStyle(e), r = e.getBoundingClientRect(); return { bg: s.backgroundColor, border: s.borderTopWidth, h: r.height, cursor: s.cursor }; });
  expect(st.bg).not.toBe("rgba(0, 0, 0, 0)");
  expect(st.border).not.toBe("0px");
  expect(st.h).toBeGreaterThanOrEqual(44);
  expect(st.cursor).toBe("pointer");
  await choose(page, "#deep > .read-btn", "大", "ゴシック");
  const font = () => page.evaluate(() => { const a = document.querySelector("#deep .deep-article p, #lesson-card .lesson-text"); return getComputedStyle(a).fontFamily; });
  expect(await font()).toMatch(/Hiragino Sans|system-ui/);
  await page.reload();
  await expect(page.locator("#deep .deep-article h2.deep-title")).toBeVisible({ timeout: 30_000 });
  expect(await page.evaluate(() => ({ ...document.documentElement.dataset }))).toMatchObject({ rs: "l", rf: "goth" });
  expect(await font()).toMatch(/Hiragino Sans|system-ui/);
  // ほかの人の解説
  const other = fs.readdirSync(path.join(__dirname, "..", "docs", "data", "stories")).filter((f) => f.endsWith(".md") && !f.startsWith(JIMI))[0].slice(0, -3);
  await openDeep(page, other);
  expect(await font()).toMatch(/Hiragino Sans|system-ui/);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector("#deep .deep-article")).zoom)).toBe("1.2");
  await page.locator("#deep > .read-btn").click();
  await expect(page.locator(".read-panel").getByRole("button", { name: "大", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".read-panel").getByRole("button", { name: "ゴシック", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  // 特別授業
  await openLesson(page);
  expect(await page.evaluate(() => getComputedStyle(document.querySelector("#lesson-card .lesson-text")).fontFamily)).toMatch(/Hiragino Sans|system-ui/);
  // 廊下などほかの画面の書体は変えない
  expect(await page.evaluate(() => getComputedStyle(document.querySelector("#lesson-title")).fontFamily)).toMatch(/Yomogi/);
  // 端末の設定として覚え、ほかの端末へは移さない（指示書 101 の一覧）
  expect(await page.evaluate(() => localStorage.getItem("read.text"))).toBe(JSON.stringify({ s: "l", f: "goth" }));
});

test("105: 特別授業で読み進めると、画面の上に読んだ所までの線が出る。廊下を開くときは reading.js を読まない", async ({ page }) => {
  const asked = [];
  page.on("request", (r) => asked.push(r.url()));
  await page.goto("index.html#/");
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(1500);
  expect(asked.filter((u) => /reading\.js/.test(u)), "廊下では読まない").toEqual([]);
  await openLesson(page);
  await page.evaluate(() => window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) / 2));
  await expect(page.locator(".read-prog")).toBeVisible();
  const w = await page.locator(".read-prog").evaluate((e) => e.getBoundingClientRect().width / innerWidth);
  expect(w).toBeGreaterThan(0.3);
  expect(w).toBeLessThan(0.7);
});

// 特別授業の右下の「文字」は、「持ち物」のボタンが右下に出ているときも重ならない（進路相談室から開いた直後など）
test("105: 特別授業の「文字」は、右下の「持ち物」に重ならない", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto(`index.html#/lesson/${BEATLES}`);
  await expect(page.locator("#lesson > .read-btn")).toBeVisible({ timeout: 30_000 });
  // 「持ち物」を右下に出す（進路相談室から来た直後と同じ置き方。持ち物の側は0.4秒ごとに置き直すので、その間に見る）
  const over = async () => page.evaluate(async () => {
    const ib = document.getElementById("items-open");
    ib.hidden = false; ib.style.left = ib.style.top = ""; ib.style.right = "10px"; ib.style.bottom = "10px";
    await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
    const a = document.querySelector("#lesson > .read-btn").getBoundingClientRect(), b = ib.getBoundingClientRect();
    return { hit: !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top), shown: !ib.hidden, a: a.toJSON(), b: b.toJSON() };
  });
  let r = null;
  for (let k = 0; k < 5; k++) { r = await over(); if (r.shown) break; }
  console.log(`DODGE ${JSON.stringify(r)}`);
  expect(r.shown, "持ち物のボタンが出ている間に見た").toBe(true);
  expect(r.hit, "「文字」と「持ち物」が重ならない").toBe(false);
  expect(r.a.bottom, "「文字」は画面の中").toBeLessThanOrEqual(page.viewportSize().height);
  // 「持ち物」が消えたら、もとの右下に戻る
  await expect.poll(() => page.evaluate(() => document.getElementById("items-open").hidden), { timeout: 5000 }).toBe(true);
  await expect.poll(() => page.evaluate(() => document.querySelector("#lesson > .read-btn").style.bottom), { timeout: 5000 }).toBe("");
});
