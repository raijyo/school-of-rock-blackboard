// 指示書 050 の確認: 校内News をメモをピンでとめた掲示板に。廊下（世界・日本）と職員室の物から開け、戻れる。画像のない記事をなくす
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
require("./news-day").pin(test); // 時計はニュースのデータの日の昼（指示書 108）
const fs = require("fs");
const path = require("path");

const NEWS = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "news.json"), "utf8"));

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("n050")) { localStorage.clear(); sessionStorage.setItem("n050", "1"); }
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* 使えなくてもよい */ }
  });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
async function shot(page, testInfo, name, full = false) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `${name}.png`), scale: "css", fullPage: full });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());
const touchables = (page) => page.evaluate(() => window.School._touchables());
async function tap(page, testInfo, x, y) {
  if (testInfo.project.use.hasTouch) await page.touchscreen.tap(Math.round(x), Math.round(y));
  else await page.mouse.click(Math.round(x), Math.round(y));
}
// 掲示板の紙の決まり: 紙は傾けても2度まで。字が紙からはみ出さない。横にはみ出さない
async function paperRules(page, label) {
  const r = await page.evaluate(() => {
    const out = { papers: 0, tilt: [], over: [], sw: document.documentElement.scrollWidth, w: innerWidth };
    for (const p of document.querySelectorAll("#news .paper")) {
      if (!p.offsetParent) continue;
      out.papers++;
      const m = getComputedStyle(p).transform;
      if (m && m !== "none") {
        const v = m.match(/matrix\(([^)]+)\)/);
        if (v) { const [a, b] = v[1].split(",").map(Number); const deg = Math.abs(Math.atan2(b, a) * 180 / Math.PI); if (deg > 2.01) out.tilt.push(deg.toFixed(2)); }
      }
      const pr = p.getBoundingClientRect();
      for (const e of p.querySelectorAll(".news-headline, .news-summary, .news-artist, .news-links a, .news-place")) {
        const q = e.getBoundingClientRect();
        if (q.width && (q.right > pr.right + 3 || q.left < pr.left - 3)) out.over.push(e.textContent.trim().slice(0, 14));
      }
    }
    return out;
  });
  console.log(`PAPER ${label}: ${r.papers}枚`);
  expect(r.papers, `${label}: 紙がある`).toBeGreaterThan(3);
  expect(r.tilt, `${label}: 2度より傾いた紙`).toEqual([]);
  expect(r.over, `${label}: 紙からはみ出した字`).toEqual([]);
  expect(r.sw, `${label}: 横にはみ出さない`).toBeLessThanOrEqual(r.w + 1);
}

test("掲示板（050）: 一面・ジャンル面・来日だけ・これまでの記事が紙になり、傾きは2度まで、字が紙と画面からはみ出さない。前と後の画面写真", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  // 前（公開中のページ）。開けなければ飛ばす
  try {
    await page.goto("https://raijyo.github.io/school-of-rock-blackboard/#/news", { timeout: 20_000 });
    await page.waitForSelector("#news-list article", { timeout: 15_000 });
    await page.waitForTimeout(800);
    await shot(page, testInfo, "050_前_一面");
  } catch (_) { console.log("公開中のページは開けなかった"); }
  await page.goto("index.html#/news");
  await expect(page.locator("#news-list .paper").first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(800);
  await shot(page, testInfo, "050_後_一面");
  await paperRules(page, "一面");
  await page.mouse.wheel(0, 900);
  await page.waitForTimeout(500);
  await shot(page, testInfo, "050_後_一面の下");
  for (const pg of ["rock", "live", "archive"]) {
    await page.goto(`index.html#/news/${pg}`);
    await expect(page.locator("#news-list .paper").first()).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(500);
    await paperRules(page, pg);
    if (pg !== "archive") await shot(page, testInfo, `050_後_${pg}`);
  }
});

test("掲示板（050）: 一面の記事は全部に画像（写真かチラシ風の絵）がある。写真は出どころのリンク付きで、1つの面で同じ写真を2回使わない", async ({ page }, testInfo) => {
  await page.goto("index.html#/news");
  await expect(page.locator("#news-list .paper").first()).toBeVisible({ timeout: 30_000 });
  const front = await page.evaluate(() => [...document.querySelectorAll(".news-lead article:not(.size-s), .news-mids article:not(.size-s)")].map((a) => {
    const p = a.querySelector(".news-pic");
    return { pic: p ? p.dataset.pic : "", credit: !!a.querySelector(".news-photo figcaption a[href^='https://commons.wikimedia.org/wiki/File:']"), src: (a.querySelector(".news-photo img") || {}).src || "" };
  }));
  expect(front.length, "一面の大と中の記事").toBeGreaterThan(0);
  for (const f of front) expect(f.pic, "一面の記事に画像").not.toBe("");
  for (const f of front.filter((x) => x.pic !== "flyer")) expect(f.credit, "写真に Wikimedia Commons のリンク").toBe(true);
  // 面ごとに同じ写真がない
  const dup = await page.evaluate(() => [...document.querySelectorAll(".news-front, .news-page")].map((sec) => {
    const srcs = [...sec.querySelectorAll(".news-photo img")].map((i) => i.getAttribute("src"));
    return srcs.length - new Set(srcs).size;
  }));
  expect(dup.every((d) => d === 0), "1つの面で同じ写真").toBe(true);
  // 全体で、写真のある記事・公演が何本中何本か（報告に書く）
  const arts = NEWS.articles.length, artPics = NEWS.articles.filter((a) => a.pic).length;
  const tours = new Map();
  for (const v of NEWS.visits) { const k = `${v.artist}|${v.title || v.official_url}`; if (!tours.has(k)) tours.set(k, !!v.pic); else if (v.pic) tours.set(k, true); }
  console.log(`PICS ${testInfo.project.name}: 記事 ${artPics}/${arts}本、公演（ツアーごと）${[...tours.values()].filter(Boolean).length}/${tours.size}本に写真。一面の大と中 ${front.filter((f) => f.pic !== "flyer").length}/${front.length}本に写真`);
  // スマホで最初に読み込む画像は合わせて 500KB まで（記事の写真は1人1枚の小さな画像。顔のまとめ画像は読まない）
  const bytes = await page.evaluate(() => performance.getEntriesByType("resource").filter((e) => e.initiatorType === "img" || /\.(jpg|png|webp|gif)(\?|$)/.test(e.name))
    .reduce((s, e) => s + (e.transferSize || e.encodedBodySize || 0), 0));
  console.log(`IMGBYTES ${testInfo.project.name}: ${Math.round(bytes / 1024)}KB`);
  expect(bytes, "最初に読み込む画像").toBeLessThanOrEqual(500 * 1024);
  expect(await page.evaluate(() => performance.getEntriesByType("resource").some((e) => /faces-\d+(-[0-9a-f]+)?\.jpg/.test(e.name))), "顔のまとめ画像（700KB）は読まない").toBe(false);
});

test("掲示板（050）: 外の画像が読めないときも、紙が崩れず、チラシ風の絵にかわる", async ({ page }, testInfo) => {
  await page.route("**/img/news/**", (r) => r.abort());
  await page.goto("index.html#/news");
  await expect(page.locator("#news-list .paper").first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  // 写真は見える所に来てから読む（loading=lazy）ので、画面の中の写真で確かめる
  const left = await page.evaluate(() => [...document.querySelectorAll("#news-list .news-photo img")]
    .filter((i) => /img\/news\//.test(i.getAttribute("src")) && i.getBoundingClientRect().top < innerHeight && i.getBoundingClientRect().bottom > 0).length);
  expect(left, "画面の中の読めなかった写真は残らない").toBe(0);
  expect(await page.locator("#news-list .news-flyer").count()).toBeGreaterThan(0);
  await paperRules(page, "画像なし");
  await shot(page, testInfo, "050_画像が読めないとき");
});

for (const [label, start] of [["世界の廊下", "#/"], ["日本の廊下", "#/jp/"]]) {
  test(`掲示板（050）: ${label}の校内Newsの掲示板を押すと、近づいてから News が開き、「← 戻る」で${label}へ戻る`, async ({ page }, testInfo) => {
    await page.goto(`index.html${start}`);
    await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
    const t0 = (await touchables(page)).find((q) => q.id === "news");
    expect(t0, "校内News の掲示板が押せるもの").toBeTruthy();
    expect(t0.name + ": " + t0.verb).toBe("校内News: 読む");
    expect(t0.kind, "目印は「→」（移るもの）").toBe("go");
    await page.evaluate((x) => window.School._look(x), t0.world);
    await page.waitForTimeout(300);
    const t = (await touchables(page)).find((q) => q.id === "news");
    await expect(page.locator(".news-obj")).toBeVisible();
    await expect(page.locator(".news-obj .news-obj-paper b")).not.toHaveText("新しい記事", { timeout: 10_000 });
    await shot(page, testInfo, `050_${label}の掲示板`);
    await tap(page, testInfo, t.x, t.y);
    await expect(page.locator("#news")).toBeVisible({ timeout: 10_000 });
    await page.locator("#news-back").click();
    await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 15_000 }).toBe("corridor");
    expect(await page.evaluate(() => location.hash)).toBe(start === "#/" ? "#/" : "#/jp/");
  });
}

test("掲示板（050）: 新しい記事が増えていたら「NEW」。News を見たら消える", async ({ page }) => {
  await page.goto("index.html#/");
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect(page.locator(".news-obj-new")).toBeVisible({ timeout: 10_000 });
  await page.evaluate(() => { location.hash = "#/news"; });
  await expect(page.locator("#news")).toBeVisible();
  const latest = NEWS.articles.map((a) => a.date).sort().pop();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("news.seen")), { timeout: 10_000 }).toBe(latest);
  await page.locator("#news-back").click();
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 15_000 }).toBe("corridor");
  await expect(page.locator(".news-obj-new")).toBeHidden();
  await page.reload();
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(1500);
  await expect(page.locator(".news-obj-new")).toBeHidden();
});

test("掲示板（050）: 職員室の新聞を押すと News が開き、「← 戻る」で職員室へ戻る", async ({ page }, testInfo) => {
  await page.goto("index.html#/staff/");
  await expect.poll(() => page.evaluate(() => window.School && window.School._staff && window.School._staff().scene), { timeout: 30_000 }).toBe("staff");
  await page.waitForTimeout(400);
  const t = (await touchables(page)).find((q) => q.id === "s-news");
  expect(t, "職員室の新聞").toBeTruthy();
  const free = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return !!e && e.id === "school-canvas"; }, [t.x, t.y]);
  expect(free, "新聞の上に何も重なっていない").toBe(true);
  await shot(page, testInfo, "050_職員室の新聞");
  await tap(page, testInfo, t.x, t.y);
  await expect(page.locator("#news")).toBeVisible({ timeout: 10_000 });
  await page.locator("#news-back").click();
  await expect.poll(() => page.evaluate(() => window.School && window.School._staff && window.School._staff().scene), { timeout: 15_000 }).toBe("staff");
});
