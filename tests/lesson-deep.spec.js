// 特別授業を深くする（指示書 018）の確認: ジャケット（Spotify の公式の埋め込み）、全曲紹介、目次、つながらないとき
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const BEATLES = "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d";

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => { try { localStorage.clear(); } catch (_) { /* 使えなくてもよい */ } });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

async function noSideOverflow(page) {
  const o = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, w: window.innerWidth }));
  expect(o.sw, "横にはみ出していない").toBeLessThanOrEqual(o.w + 1);
}
function save(testInfo, name, buf) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${name}.png`), buf);
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}
async function open(page, i) {
  await page.goto(`index.html#/lesson/${BEATLES}/${i}`);
  await expect(page.locator(".lesson-no")).toHaveText(`${i + 1}枚目`, { timeout: 30_000 });
}
const lesson = (page) => page.evaluate(async (id) => (await (await fetch(`data/lessons/${id}.json`)).json()), BEATLES);

test("018: Spotify につながらなくても、解説・チョークの絵・アルバムのページへのリンクが出る", async ({ page }) => {
  await page.route(/open\.spotify\.com|scdn\.co|spotifycdn/, (r) => r.abort());
  await open(page, 0);
  await expect(page.locator(".lesson-jacket-stage.off")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".lesson-jacket .lesson-chalk")).toBeVisible();
  await expect(page.locator(".lesson-jacket-msg")).toContainText("開けませんでした");
  await expect(page.locator(".lesson-jacket-link")).toHaveAttribute("href", "https://open.spotify.com/album/3KzAvEXcqJKBF97HrXwlgf");
  await expect(page.locator("iframe")).toHaveCount(0);
  await expect(page.locator("#lesson-s-text .lesson-text")).toBeVisible();
  await expect(page.locator(".lesson-track")).toHaveCount(14);
  await noSideOverflow(page);
});

test("018・019・020: 全曲紹介のある1枚は全曲が曲順に並び、押すと開き、「全部開く」が効く。ない1枚は「準備中」", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await page.route(/open\.spotify\.com|scdn\.co|spotifycdn/, (r) => r.abort()); // 画面の動きだけを見る
  const L = await (async () => { await page.goto("index.html"); return lesson(page); })();
  // 最初の4枚（018）は曲数も確かめる。あとから全曲紹介を足した1枚（019・020）も同じ確かめ方
  const counts = { 0: 14, 1: 14, 2: 13, 3: 14 };
  for (let i = 0; i < L.albums.length; i++) {
    await open(page, i);
    const a = L.albums[i];
    if (!(a.tracks || []).length) {
      await expect(page.locator(".lesson-soon")).toHaveText("全曲紹介は準備中です。");
      await expect(page.locator(".lesson-picks li")).not.toHaveCount(0);
      continue;
    }
    if (i in counts) expect(a.tracks.length).toBe(counts[i]);
    const tr = page.locator(".lesson-track");
    await expect(tr).toHaveCount(a.tracks.length);
    // 曲順（A面1曲目から）と、A面・B面の区切り
    const nos = await page.locator(".lesson-track .no").allTextContents();
    expect(nos).toEqual(a.tracks.map((t) => `${t.side}${t.no}`));
    await expect(page.locator(".lesson-side")).toHaveText([...new Set(a.tracks.map((t) => `${t.side}面`))]);
    // 聴きどころの3曲に印
    await expect(page.locator(".lesson-track.pick")).toHaveCount(a.picks.length);
    // 1曲を押して開く（スマホはタッチで）
    const first = tr.nth(1).locator("summary");
    await first.scrollIntoViewIfNeeded();
    if (testInfo.project.name === "スマホ") await first.tap(); else await first.click();
    await expect(tr.nth(1)).toHaveJSProperty("open", true);
    await expect(tr.nth(1).locator(".lesson-track-body .lesson-text")).toBeVisible();
    await expect(tr.nth(1).locator(".lesson-listen")).toHaveAttribute("href", /^https:\/\/music\.youtube\.com\/search\?q=/);
    // もう一度押すと閉じる
    if (testInfo.project.name === "スマホ") await first.tap(); else await first.click();
    await expect(tr.nth(1)).toHaveJSProperty("open", false);
    // 全部開く → 全部閉じる
    const all = page.locator(".lesson-allopen");
    await all.scrollIntoViewIfNeeded();
    if (testInfo.project.name === "スマホ") await all.tap(); else await all.click();
    await expect(all).toHaveText("全部閉じる");
    expect(await tr.evaluateAll((ds) => ds.every((d) => d.open))).toBe(true);
    // 開いた状態で、本文が16px以上・横にはみ出さない
    const small = await page.locator(".lesson-card .lesson-text, .lesson-meta, .lesson-track .tt b, .lesson-track-links a").evaluateAll((els) => els.filter((e) => parseFloat(getComputedStyle(e).fontSize) < 16).length);
    expect(small, `${i + 1}枚目の小さい字`).toBe(0);
    await noSideOverflow(page);
    if (i === 0) {
      await page.locator(".lesson-track").nth(0).scrollIntoViewIfNeeded();
      save(testInfo, "018_全曲", await page.screenshot({ scale: "css" }));
    }
    if (testInfo.project.name === "スマホ") await all.tap(); else await all.click();
    await expect(all).toHaveText("全部開く");
  }
});

test("018: 目次で「全曲」「影響」「出典」へ移れ、カバー曲の元の歌手が黒板にいれば押して移れる", async ({ page }) => {
  await page.route(/open\.spotify\.com|scdn\.co|spotifycdn/, (r) => r.abort());
  await open(page, 1);
  for (const [t, id] of [["全曲", "#lesson-s-tracks"], ["影響", "#lesson-s-inf"], ["出典", "#lesson-s-src"], ["解説", "#lesson-s-text"]]) {
    await page.locator(".lesson-toc-b", { hasText: t }).click();
    console.log(`目次「${t}」: scrollY=${await page.evaluate(() => window.scrollY)} 高さ=${await page.evaluate(() => document.documentElement.scrollHeight)} y=${(await page.locator(id).boundingBox()).y}`);
    // 上の目次の下に来る。ページの下の端に近い場所は、それ以上動けないので、画面の中に見えていればよい
    await expect.poll(async () => page.evaluate((id) => {
      const y = document.querySelector(id).getBoundingClientRect().top;
      const atEnd = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      return y > -5 && (y < 140 || (atEnd && y < window.innerHeight - 40));
    }, id), { timeout: 5000 }).toBe(true);
  }
  // 「ロール・オーバー・ベートーヴェン」の元の歌手チャック・ベリーへ
  const t = page.locator(".lesson-track", { hasText: "ロール・オーバー・ベートーヴェン" });
  await t.locator("summary").click();
  const p = t.locator(".lesson-person.link", { hasText: "チャック・ベリー" });
  await expect(p).toBeVisible();
  await p.click();
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => page.evaluate(() => decodeURIComponent(location.hash))).toContain("592a3b6d-c42b-4567-99c9-ecf63bd66499");
});

test("018: 13枚とも、公式のプレーヤーの中に本物のジャケットが出る（ジャケットの一覧の画像を作る）", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "一覧の画像は PC で1回だけ作る");
  test.setTimeout(240_000);
  const L = await (async () => { await page.goto("index.html"); return lesson(page); })();
  const notes = [];
  for (let i = 0; i < 13; i++) {
    await open(page, i);
    // 読み込むのは開いている1枚の分だけ
    await expect(page.locator("iframe.lesson-player")).toHaveCount(1, { timeout: 15_000 });
    await expect(page.locator("iframe.lesson-player")).toHaveAttribute("src", `https://open.spotify.com/embed/album/${L.albums[i].spotify}`);
    await expect(page.locator("iframe.lesson-player")).toHaveAttribute("loading", "lazy");
    await expect(page.locator("iframe.lesson-player")).toHaveAttribute("title", /Spotify のプレーヤー/);
    await expect(page.locator(".lesson-jacket-stage.ready")).toBeVisible({ timeout: 30_000 });
    const fr = page.frameLocator("iframe.lesson-player");
    const img = fr.locator("img").first();
    await expect(img).toBeVisible({ timeout: 30_000 });
    const info = await img.evaluate((e) => ({ src: e.currentSrc || e.src, w: e.naturalWidth, shown: e.getBoundingClientRect().width }));
    await page.waitForTimeout(1500); // 絵が描き終わるのを待つ
    notes.push(`${i + 1} ${L.albums[i].title}: ${info.w}px の絵を ${Math.round(info.shown)}px で表示（${info.src.split("/")[2]}）`);
    expect(info.w, `${i + 1}枚目のジャケットの絵`).toBeGreaterThan(100);
    const el = page.locator(".lesson-jacket-stage");
    await el.scrollIntoViewIfNeeded();
    save(testInfo, `018_jacket_${String(i + 1).padStart(2, "0")}`, await el.screenshot());
    if (i === 0) save(testInfo, "018_1枚目_PC", await page.screenshot({ scale: "css" }));
  }
  console.log(notes.join("\n"));
});

test("018: 画面全体の写真（スマホ）", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "スマホだけ");
  await open(page, 0);
  await expect(page.locator(".lesson-jacket-stage.ready, .lesson-jacket-stage.off")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  save(testInfo, "018_1枚目_スマホ", await page.screenshot({ scale: "css" }));
  await noSideOverflow(page);
});

test("018: 職員室と教室の会話で、亡くなったあとの録音や編集盤を本人の作品として話さない（クラシックの教室は年を使わない）", async ({ page }) => {
  await page.goto("index.html#/staff/");
  await expect.poll(() => page.evaluate(() => window.School && window.School._staff && window.School._staff().scene), { timeout: 30_000 }).toBe("staff");
  const MOZART = "b972f589-fb0e-474e-b64a-803b0364fa75";
  expect(await page.evaluate((id) => window.School._datedAlbums(id), MOZART)).toEqual([]);
  const beatles = await page.evaluate((id) => window.School._datedAlbums(id), BEATLES);
  expect(beatles.length).toBeGreaterThan(0);
  // 職員室の会話の記録に、モーツァルト先生の作品の年が出てこない
  const log = (await page.evaluate(() => window.School._staff().log)).map((e) => e.text).join("\n");
  expect(log).not.toMatch(/Da Ponte|The Best of Mozart/);
});
