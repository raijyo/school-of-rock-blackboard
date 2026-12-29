// 指示書 063 の確認: 校長室の問いかけ（校長 raijyo、お礼、君の1曲、別の日、壁の紙、肖像画、この端末だけに残る）。
// 謎の答えはこのファイルにも画面の写真にも出さない（解き終えた状態を作ってから部屋に入る）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const P = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "principal.json"), "utf8"));
const GRAPH = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "graph.json"), "utf8"));

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const KEY = "principal.v1";
async function shot(page, testInfo, name) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `${name}.png`), scale: "css" });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}
// 始める前の端末の中身（principal は校長室の紙。null なら何もない）
const start = (page, principal) => page.addInitScript((pr) => {
  try {
    if (!sessionStorage.getItem("p063")) {
      localStorage.clear();
      if (pr) localStorage.setItem("principal.v1", JSON.stringify(pr));
      sessionStorage.setItem("p063", "1");
    }
    for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
  } catch (_) { /* 使えなくてもよい */ }
}, principal || null);
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());
async function office(page) {
  await page.goto("about:blank");
  await page.goto("index.html#/");
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect.poll(() => page.evaluate(() => !!(window.Mystery && window.Mystery.ready() && window.Principal)), { timeout: 10_000 }).toBe(true);
  // 謎を解き終えた状態を作ってから入る（解いた人にも、次に入ったときにお礼が1回出る）
  await page.evaluate(() => { const m = window.Mystery.peek(); m.started = true; m.solved = { box: true, lock: true, frames: true, name: true }; window.Mystery.openOffice(); });
  await expect(page.locator(".mys-panel.office")).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.Principal.ready()), { timeout: 10_000 }).toBe(true);
}
const talk = (page) => page.locator(".mys-panel.office .prn-talk");
const lines = (page) => talk(page).locator(".prn-line");
const act = (page, label) => talk(page).locator(".prn-acts > *", { hasText: label });
const mem = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) || "null"), KEY);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const ago = (n, unit = "day") => {
  const d = new Date();
  if (unit !== "day") d.setDate(1); // 月末で日がずれないように、月の初めから数える
  if (unit === "day") d.setDate(d.getDate() - n);
  if (unit === "month") d.setMonth(d.getMonth() - n);
  if (unit === "year") d.setFullYear(d.getFullYear() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
// 顔を見せない: 校長室のどこにも、校長の顔の絵（img）がない。吹き出しは名札だけ
async function noFace(page) {
  await expect(page.locator(".mys-panel.office .mys-stage img")).toHaveCount(0);
  await expect(talk(page).locator("img")).toHaveCount(0);
}
// 吹き出しは2文まで、「まちがい」「正解」は言わない
async function fair(page) {
  for (const t of await lines(page).allTextContents()) {
    expect(t.split(/[。！？!?]/).filter((x) => x.trim()).length, t).toBeLessThanOrEqual(2);
    expect(t).not.toMatch(/まちがい|間違い|正解/);
  }
}
// 文字は15px以上、押す所は44px以上
async function sizes(page) {
  const bad = await page.evaluate(() => {
    const out = [];
    for (const e of document.querySelectorAll(".mys-panel.office .prn-talk *, .mys-panel.office .prn-wall *, .mys-panel.office .prn-ports *, .mys-panel.office .mys-stage button")) {
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const s = getComputedStyle(e);
      if (e.childNodes.length && [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) && parseFloat(s.fontSize) < 15) out.push(`${e.className} 文字 ${s.fontSize}`);
      if (e.matches("button, a, input") && (r.height < 44 || r.width < 44)) out.push(`${e.className} 大きさ ${Math.round(r.width)}×${Math.round(r.height)}`);
    }
    return out;
  });
  expect(bad).toEqual([]);
}

test("校長室（063）: 初めて入るとお礼が1文ずつ出て、そのまま1曲を教え、壁に紙が貼られる。2回目はお礼が出ず、押すと読み返せる", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await start(page);
  await office(page);
  await expect(page.locator(".mys-panel.office .prn-name")).toHaveText("校長 raijyo");
  await expect(page.locator(".mys-panel.office button", { hasText: "この人の黒板へ" }), "この人の黒板へ は出ない").toHaveCount(0);
  await expect(page.locator(".mys-away"), "外出中の紙はない").toHaveCount(0);
  // お礼は種明かしより先（上）に出る
  const above = await page.evaluate(() => {
    const t = document.querySelector(".mys-panel.office .prn-talk"), r = document.querySelector(".mys-panel.office .mys-reveal");
    return !!(t && r && (t.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING));
  });
  expect(above, "お礼は種明かしより先").toBe(true);
  for (let i = 0; i < P.thanks.length; i++) {
    await expect(lines(page)).toHaveText([P.thanks[i]]);
    await expect(talk(page).locator(".prn-tag")).toHaveText("校長 raijyo");
    await noFace(page);
    await fair(page);
    if (i === 0) { await sizes(page); await shot(page, testInfo, "063_お礼"); }
    if (i < P.thanks.length - 1) await act(page, "次へ").click();
  }
  // 最後の文から、そのまま「1曲選んで」へ
  await act(page, "1曲教える").click();
  await expect(lines(page)).toHaveText([P.lines.pick]);
  const artist = GRAPH.nodes.find((n) => n.name === "The Beatles") || GRAPH.nodes[0];
  await talk(page).locator(".prn-title").fill("Let It Be");
  await talk(page).locator(".prn-artist").fill(artist.ja || artist.name);
  await expect(talk(page).locator("datalist option").first(), "黒板の人から選べる").toHaveCount(1);
  await act(page, "決める").click();
  const listen = talk(page).locator(".prn-listen");
  await expect(listen).toHaveText("▶ 聴く");
  expect(await listen.getAttribute("href")).toMatch(/^https:\/\/music\.youtube\.com\/search\?q=/);
  await act(page, "聴いた").click();
  // 2つ聞く
  await expect(lines(page)).toHaveText([P.lines.mood, P.lines.heard]);
  await expect(talk(page).locator(".prn-mood")).toHaveCount(P.moods.length);
  await expect(talk(page).locator(".prn-heard")).toHaveAttribute("maxlength", "60");
  await sizes(page);
  await shot(page, testInfo, "063_問いかけ");
  await act(page, "壁に貼る").click(); // 気分を選ばないと貼れない
  expect((await mem(page)).songs[0].entries).toEqual([]);
  await talk(page).locator(".prn-mood", { hasText: P.moods[0] }).click();
  await talk(page).locator(".prn-heard").fill("帰り道の曲");
  await act(page, "壁に貼る").click();
  await expect(lines(page)).toHaveText([P.lines.again]);
  const m = await mem(page);
  expect(m.thanked).toBe(true);
  expect(m.songs[0]).toMatchObject({ title: "Let It Be", artistId: artist.id, entries: [{ date: today(), mood: P.moods[0], heard: "帰り道の曲" }] });
  const wall = page.locator(".mys-panel.office .prn-wall");
  await expect(wall.locator(".prn-paper")).toHaveCount(1);
  await expect(wall.locator(".prn-paper")).toContainText("帰り道の曲");
  await expect(wall).toContainText("この端末の中だけに残ります");
  await sizes(page);
  await shot(page, testInfo, "063_壁の紙");
  // 2回目: お礼は出ない。同じ日なので、今日の紙を見せるだけ（もう1曲は足せる）
  await office(page);
  // 2回目からは、お礼ではなく、時間帯の一言から（指示書 071）
  await expect(talk(page).locator(".prn-hello")).toHaveCount(1);
  await expect(talk(page)).not.toContainText(P.thanks[0]);
  await expect(wall.locator(".prn-paper")).toHaveCount(1);
  await page.locator(".mys-panel.office .prn-name").click();
  await expect(act(page, "もう一度聴く")).toHaveCount(0);
  await expect(act(page, "もう1曲教える")).toBeVisible();
  await act(page, "お礼を読み返す").click();
  await expect(lines(page)).toHaveText([P.thanks[0]]);
  // 絵の中の校長も押せる
  await page.locator(".mys-panel.office .prn-hit").click();
  await expect(act(page, "お礼を読み返す"), "お礼の途中は押しても変わらない").toHaveCount(0);
  await noFace(page);
});

test("校長室（063）: 別の日は同じ曲をすすめ、書くまで前の答えが見えない。書くと並べて出し、間で一言が変わる", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const prev = { date: ago(2, "month"), mood: "さびしい", heard: "前の日の答え" };
  await start(page, { thanked: true, songs: [{ id: "s1", title: "Blackbird", artist: "The Beatles", entries: [prev] }] });
  await office(page);
  await expect(talk(page).locator(".prn-hello"), "お礼はもう読んだ。時間帯の一言から（指示書 071）").toHaveCount(1);
  await expect(talk(page)).not.toContainText(P.thanks[0]);
  await expect(page.locator(".mys-panel.office"), "書くまで前の答えは見えない").not.toContainText("前の日の答え");
  await expect(page.locator(".mys-panel.office .prn-hidden")).toBeVisible();
  await page.locator(".mys-panel.office .prn-name").click();
  await act(page, "「Blackbird」をもう一度聴く").click();
  await expect(page.locator(".mys-panel.office")).not.toContainText("前の日の答え");
  await act(page, "聴いた").click();
  await expect(page.locator(".mys-panel.office")).not.toContainText("前の日の答え");
  await talk(page).locator(".prn-mood-free").fill("ねむい");
  await talk(page).locator(".prn-heard").fill("今日の答え");
  await act(page, "壁に貼る").click();
  // 前と今日を並べる
  const pair = talk(page).locator(".prn-pair .prn-paper");
  await expect(pair).toHaveCount(2);
  await expect(pair.nth(0)).toContainText("前の日の答え");
  await expect(pair.nth(1)).toContainText("今日の答え");
  await expect(pair.nth(1)).toContainText("ねむい");
  await expect(lines(page).last()).toHaveText(P.lines.compare);
  await expect(lines(page).first()).toHaveText(P.lines.gap.month.replace("{n}", "2"));
  await fair(page);
  await noFace(page);
  await sizes(page);
  await shot(page, testInfo, "063_別の日");
  // 壁には日付の順に2枚
  const papers = page.locator(".mys-panel.office .prn-wall .prn-paper");
  await expect(papers).toHaveCount(2);
  expect(await papers.evaluateAll((ps) => ps.map((p) => p.dataset.date))).toEqual([prev.date, today()]);
  // 同じ日にもう一度来たら、紙を見せるだけ
  await office(page);
  await expect(page.locator(".mys-panel.office .prn-wall .prn-paper")).toHaveCount(2);
  await page.locator(".mys-panel.office .prn-name").click();
  await expect(act(page, "もう一度聴く")).toHaveCount(0);
});

test("校長室（063）: 間が1日・1か月・1年で一言が変わる。曲は5曲まで", async ({ page }) => {
  test.setTimeout(120_000);
  const song = (id, date) => ({ id, title: `曲${id}`, artist: "", entries: [{ date, mood: "うれしい", heard: "前" }] });
  await start(page, { thanked: true, songs: [song("a", ago(1)), song("b", ago(3, "month")), song("c", ago(1, "year")), song("d", today()), song("e", today())] });
  await office(page);
  for (const [id, k, n] of [["a", "day", 1], ["b", "month", 3], ["c", "year", 1]]) {
    await page.locator(".mys-panel.office .prn-name").click();
    await expect(act(page, "もう1曲教える"), "5曲あるので、もう増やせない").toHaveCount(0);
    await act(page, `「曲${id}」をもう一度聴く`).click();
    await act(page, "聴いた").click();
    await talk(page).locator(".prn-mood").first().click();
    await talk(page).locator(".prn-heard").fill("今日");
    await act(page, "壁に貼る").click();
    await expect(lines(page).first()).toHaveText(P.lines.gap[k].replace("{n}", String(n)));
  }
});

test("校長室（063）: 紙は1枚ずつ消せて、全部を文字でコピーできる。謎解きを最初からにしても消えない", async ({ page, context }) => {
  test.setTimeout(120_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
  await start(page, { thanked: true, songs: [{ id: "s1", title: "Imagine", artist: "John Lennon", entries: [{ date: ago(5), mood: "うれしい", heard: "一枚目" }, { date: ago(1), mood: "つかれた", heard: "二枚目" }] }] });
  await office(page);
  await page.locator(".mys-panel.office .prn-name").click();
  await act(page, "もう一度聴く").click();
  await act(page, "聴いた").click();
  await talk(page).locator(".prn-mood").first().click();
  await talk(page).locator(".prn-heard").fill("三枚目");
  await act(page, "壁に貼る").click();
  const wall = page.locator(".mys-panel.office .prn-wall");
  await expect(wall.locator(".prn-paper")).toHaveCount(3);
  await wall.locator(".prn-copy").click();
  await expect(wall.locator(".prn-copy")).toHaveText("コピーした");
  const text = await page.evaluate(() => window.Principal._text());
  expect(text).toContain("「Imagine」 John Lennon");
  for (const w of ["一枚目", "二枚目", "三枚目"]) expect(text).toContain(w);
  // 1枚消す（もう一度押して確かめる）
  const del = wall.locator(".prn-paper", { hasText: "二枚目" }).locator(".prn-del");
  await del.click();
  await expect(del).toHaveText("本当に消す");
  await del.click();
  await expect(wall.locator(".prn-paper")).toHaveCount(2);
  expect((await mem(page)).songs[0].entries.map((e) => e.heard)).toEqual(["一枚目", "三枚目"]);
  // 謎解きを最初からにしても、校長室の紙は残る
  await page.evaluate(() => window.Mystery.reset());
  expect((await mem(page)).songs[0].entries.length).toBe(2);
  // 「この学校について」に1行ある
  await page.goto("index.html#/about");
  await expect(page.locator("#about")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".about-principal")).toContainText("この端末の中だけに残ります");
});

test("校長室（063）: 壁の肖像画は2人。押すと言葉と出典、バーンスタインはあらすじと動画。言葉や出典のない人は出ない", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  // 作り物のデータ: 出典のない人と、黒板にいない人を足しても出ない
  await page.route("**/data/principal.json*", async (route) => {
    const res = await route.fetch();
    const j = await res.json();
    j.portraits.push({ id: GRAPH.nodes[1].id, ja: "作り物", en: "Made up.", src: { name: "", url: "" } });
    j.portraits.push({ id: "not-on-the-board", ja: "作り物", en: "Made up.", src: { name: "作り物", url: "https://example.com/" } });
    j.portraits.push({ id: GRAPH.nodes[2].id, ja: "", en: "", src: { name: "作り物", url: "https://example.com/" } });
    await route.fulfill({ response: res, body: JSON.stringify(j) });
  });
  await start(page, { thanked: true, songs: [] });
  await office(page);
  const ports = page.locator(".mys-panel.office .prn-portrait");
  await expect(ports).toHaveCount(2);
  expect(await ports.evaluateAll((ps) => ps.map((p) => p.dataset.id))).toEqual(P.portraits.map((q) => q.id));
  const b = P.portraits[0];
  await ports.nth(0).click();
  await expect(lines(page)).toHaveText([`「${b.ja}」`]);
  await expect(talk(page).locator(".prn-en")).toHaveText(b.en);
  await expect(talk(page).locator(".prn-src")).toHaveAttribute("href", b.src.url);
  await expect(talk(page).locator(".prn-video")).toHaveAttribute("href", b.video.url);
  await sizes(page);
  await shot(page, testInfo, "063_肖像画");
  // あらすじは「この授業のあらすじ」と書いて、押して進む（本人の言葉に見せない）
  await act(page, "この授業のあらすじ").click();
  for (let i = 0; i < b.talk.length; i++) {
    await expect(talk(page).locator(".prn-tag")).toHaveText(`この授業のあらすじ（${i + 1} / ${b.talk.length}）`);
    await expect(lines(page)).toHaveText([b.talk[i]]);
    await act(page, i < b.talk.length - 1 ? "次へ" : "最初の言葉に戻る").click();
  }
  await expect(lines(page)).toHaveText([`「${b.ja}」`]);
  const l = P.portraits[1];
  await ports.nth(1).click();
  await expect(lines(page)).toHaveText([`「${l.ja}」`]);
  await expect(talk(page).locator(".prn-src")).toHaveAttribute("href", l.src.url);
  await expect(act(page, "この授業のあらすじ"), "レノンにはあらすじがない").toHaveCount(0);
});

test("校長室（063）: 校長はいつも背を向けて立ち、動きを減らす設定では止まる", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await start(page, { thanked: true, songs: [] });
  await office(page);
  const cv = page.locator(".mys-panel.office .prn-room");
  await expect(cv).toBeVisible();
  const a = await cv.evaluate((c) => c.toDataURL());
  await page.waitForTimeout(1500);
  expect(await cv.evaluate((c) => c.toDataURL()), "止まっている").toBe(a);
  // 組んだ手が分かる大きさ（絵の中で幅 18 の手が、画面で 12px 以上になる。スマホは窓と校長のところを切り出す）
  const scale = (await cv.boundingBox()).width / (await cv.evaluate((c) => c.width));
  expect(18 * scale, "組んだ手の幅（px）").toBeGreaterThanOrEqual(12);
  // 押せる所が、絵の中の校長に重なる
  const hb = await page.locator(".mys-panel.office .prn-hit").boundingBox(), cb = await cv.boundingBox();
  const cx = cb.x + (345 - (await page.evaluate(() => (innerWidth < 640 ? 150 : 0)))) * scale;
  expect(hb.x).toBeLessThan(cx);
  expect(hb.x + hb.width).toBeGreaterThan(cx);
  await noFace(page);
  await shot(page, testInfo, "063_校長");
});
