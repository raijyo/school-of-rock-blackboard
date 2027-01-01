// 指示書 108 の確認: 端末の時計を先の日付にして、主な画面（廊下・教室・図書室・校長室・職員室・地図・生徒手帳・校内News）を開く。
// エラー、中身のない枠、横のはみ出しがないか。スマホ（360×740・タッチ）と PC（1280×800・マウス）で動かす。
// プルリクエストごとには3つの日付だけ。全部の日付（2027年2〜12月の1日と月末、12/31 から 1/1 へ変わる瞬間、2028-02-29）は、
// 週1回の自動実行（.github/workflows/future-dates.yml）で FUTURE_ALL=1 にして流す。どちらも、画面の確認とは別の機械で流す。
// 画面は手元の docs/ を開き、公開ページやほかの所へは取りに行かない（127.0.0.1 のほかへの読み込みは止める）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const M1 = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "mystery.json"), "utf8"));
const solvedM1 = { started: true, have: [], used: [], docs: [], solved: Object.fromEntries(Object.keys(M1.puzzles).map((k) => [k, true])), placed: [], frames: null, hints: {}, doneAt: 1767000000000 };

// 日本時間の昼（12時）。月末は、その月の最後の日
const pad = (n) => String(n).padStart(2, "0");
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const ALL = [];
for (let m = 2; m <= 12; m++) ALL.push(`2027-${pad(m)}-01`, `2027-${pad(m)}-${pad(lastDay(2027, m))}`);
ALL.push("2028-02-29");
const EVERY_PR = ["2027-07-31", "2028-02-29"]; // と、年の変わり目（下の確認）
const DATES = process.env.FUTURE_ALL ? ALL : EVERY_PR;

// 画面の確認（screen-check.yml）の機械では流さない。別の機械（future-dates.yml）で、プルリクエストごとに流す
test.skip(process.env.FUTURE_OFF === "1", "先の日付の確認は future-dates.yml で流す");

// 端末の時計の地域は日本（使う人の多くは日本。生徒手帳の日記のように、端末の地域の日付で出る所があるため）
test.use({ timezoneId: "Asia/Tokyo" });

const SCREENS = ["廊下", "地図", "教室", "生徒手帳", "図書室", "職員室", "校内News", "校長室"];

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (r) => r.abort());
  await page.addInitScript((m1) => {
    try {
      if (sessionStorage.getItem("future.test")) return;
      sessionStorage.setItem("future.test", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
      localStorage.setItem("mystery.v1", JSON.stringify(m1)); // 校長室に入れるように（中身は確かめない）
      // 校長の日記（書いた日は 2026年12月）。カレンダーは今の月から出る
      localStorage.setItem("principal.v1", JSON.stringify({ thanked: true, songs: [], chats: [], quotes: [], diary: [{ date: "2026-12-28", title: "Kind of Blue", artist: "Miles Davis", artistId: "", mood: "おちついている", why: "有名な人から", kind: "album" }] }));
    } catch (_) { /* よい */ }
  }, solvedM1);
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

// 画面の見た目の点検: 横にはみ出す物、中身のない枠（線か色のある箱で、字も絵もないもの）
const look = (page) => page.evaluate(() => {
  const W = document.documentElement.clientWidth;
  const out = { side: document.documentElement.scrollWidth - W, wide: [], empty: [] };
  const shown = (e) => { const s = getComputedStyle(e); if (s.visibility === "hidden" || s.display === "none" || +s.opacity === 0) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const name = (e) => `${e.tagName.toLowerCase()}${e.id ? `#${e.id}` : ""}${typeof e.className === "string" && e.className ? `.${e.className.trim().split(/\s+/).join(".")}` : ""}`;
  for (const e of document.querySelectorAll("body *")) {
    if (e.closest("[hidden]") || !shown(e)) continue;
    const s = getComputedStyle(e);
    if (s.position === "fixed" || e.closest("canvas, svg, iframe")) { /* 画面に貼り付いた物も、はみ出しは見る */ }
    const r = e.getBoundingClientRect();
    // 横に送れる所の中は、はみ出して当たり前
    let inScroll = false;
    for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) { const ps = getComputedStyle(p); if (/(auto|scroll|hidden|clip)/.test(ps.overflowX)) { inScroll = true; break; } }
    if (!inScroll && (r.left < -1 || r.right > W + 1) && r.width < W * 3) out.wide.push(name(e));
    const boxed = (parseFloat(s.borderTopWidth) > 0 && s.borderTopStyle !== "none") || (s.backgroundColor !== "rgba(0, 0, 0, 0)" && s.backgroundColor !== "transparent");
    if (boxed && r.width >= 60 && r.height >= 40 && !/^(canvas|img|svg|iframe|video|input|textarea|select|button|hr|progress)$/i.test(e.tagName)
      && !e.textContent.trim() && !e.querySelector("canvas, img, svg, iframe, video, input, textarea, select, picture") && s.backgroundImage === "none"
      && ![...e.querySelectorAll("*")].some((c) => getComputedStyle(c).backgroundImage !== "none")
      && !(r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9)) out.empty.push(name(e)); // 画面いっぱいの暗幕は枠ではない
  }
  out.wide = [...new Set(out.wide)].slice(0, 8);
  out.empty = [...new Set(out.empty)].slice(0, 8);
  return out;
});
const scene = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene);

// 1つの画面を開いて、出たことを確かめる
async function open(page, which) {
  // 前の画面で開いた生徒手帳は閉じておく（開いたままだと、次の画面の上に残るため）
  await page.evaluate(() => { const hb = document.getElementById("handbook"); if (hb && !hb.hidden) { const x = hb.querySelector(".pop-x"); if (x) x.click(); else hb.hidden = true; } });
  if (which === "廊下") {
    await page.goto("index.html#/");
    await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
    await expect(page.locator("#school")).toBeVisible();
  } else if (which === "地図") {
    await page.evaluate(() => window.School.openMap());
    await expect(page.locator("#school-bigmap")).toBeVisible();
    await page.waitForTimeout(600);
  } else if (which === "教室") {
    await page.evaluate(() => { if (window.School.closeMap) window.School.closeMap(); location.hash = "#/room/rock/"; });
    await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("#nodes .node").first()).toBeVisible({ timeout: 20_000 });
  } else if (which === "生徒手帳") {
    await page.goto("index.html#/");
    await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("school:me")));
    await expect(page.locator("#handbook")).toBeVisible();
    await page.waitForTimeout(600); // 開いてすぐの押し間違いを受け付けない間
    const office = page.locator("#handbook .hb-office");
    if ((await office.count()) && !(await office.evaluate((d) => d.open))) await office.locator("> summary").click();
  } else if (which === "図書室") {
    await page.goto("index.html#/library/");
    await expect(page.locator("#library .lib-shelf .lib-book").first()).toBeAttached({ timeout: 30_000 });
  } else if (which === "職員室") {
    await page.goto("index.html#/staff/");
    await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("staff");
  } else if (which === "校内News") {
    await page.goto("index.html#/news");
    await expect(page.locator("#news")).toBeVisible({ timeout: 30_000 });
    await expect(page.locator("#news")).not.toContainText("読み込み中", { timeout: 15_000 });
  } else if (which === "校長室") {
    await page.goto("index.html#/office/");
    await expect(page.locator("#office")).toBeVisible({ timeout: 30_000 });
  }
  await page.waitForTimeout(400);
}
// 日付に合った中身が出ているか（日付で変わる所）
async function dated(page, which, ymd) {
  const [y, m] = ymd.split("-").map(Number);
  if (which === "生徒手帳") {
    const t = page.locator("#handbook .prn-cal-title");
    if (await t.count()) {
      await expect(t, "日記のカレンダーは今の月").toHaveText(`${y}年${m}月`);
      expect(await page.locator("#handbook .prn-cal-day").count(), "その月の日の数").toBe(lastDay(y, m));
    }
  }
}

async function visit(page, testInfo, ymd) {
  const bad = [];
  for (const which of SCREENS) {
    await open(page, which);
    await dated(page, which, ymd);
    const l = await look(page);
    if (l.side > 0 || l.wide.length || l.empty.length) bad.push(`${which}: 横に${l.side}px ${l.wide.join(" ")} ／ 空の枠 ${l.empty.join(" ")}`);
    if (testInfo.jsErrors.length) bad.push(`${which}: ${testInfo.jsErrors.join(" / ")}`);
  }
  return bad;
}

for (const ymd of DATES) {
  test(`108: ${ymd} の昼に、主な画面がエラーなく開き、空の枠もはみ出しもない`, async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    await page.clock.setSystemTime(new Date(`${ymd}T12:00:00+09:00`)); // 時計はここから進む
    const bad = await visit(page, testInfo, ymd);
    console.log(`FUTURE108 ${testInfo.project.name} ${ymd}: ${bad.length ? bad.join(" | ") : "よい"}`);
    expect(bad, `${ymd} の画面`).toEqual([]);
  });
}

test("108: 12月31日から1月1日に変わる瞬間をまたいでも、エラーなく開き、新しい年の画面になる", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await page.clock.setSystemTime(new Date("2027-12-31T23:59:45+09:00"));
  await open(page, "廊下");
  await open(page, "生徒手帳");
  await dated(page, "生徒手帳", "2027-12-31");
  // 年が変わるまで待つ（廊下を開いたまま）
  await page.goto("index.html#/");
  await expect.poll(() => page.evaluate(() => new Date().getTime() >= Date.parse("2028-01-01T00:00:05+09:00")), { timeout: 30_000, intervals: [500] }).toBe(true);
  await page.waitForTimeout(500);
  expect(testInfo.jsErrors, "年が変わる間のエラー").toEqual([]);
  const bad = await visit(page, testInfo, "2028-01-01");
  console.log(`FUTURE108 ${testInfo.project.name} 年の変わり目: ${bad.length ? bad.join(" | ") : "よい"}`);
  expect(bad).toEqual([]);
});

test("108: 日本の朝9時より前に謎を解いた日や、リクエストの候補に入れた日は、その日の日付で残る（世界の標準時の前の日にならない）", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "記録の日付だけなので1回");
  await page.clock.setSystemTime(new Date("2027-03-05T07:30:00+09:00")); // 世界の標準時では 3月4日 22:30
  await open(page, "廊下");
  await expect.poll(() => page.evaluate(() => !!(window.Mystery && window.Mystery.ready && window.Mystery.ready() && window.Requests)), { timeout: 20_000 }).toBe(true);
  const got = await page.evaluate(() => {
    window.Mystery.debugFill();
    window.Requests.add({ qid: "Q108", mbid: "", name: "日付の確かめ", desc: "" });
    const m2 = JSON.parse(localStorage.getItem("mystery2.v1") || "{}");
    return { solved: window.Mystery.peek().doneAt, asked: window.Requests.list().find((x) => x.qid === "Q108").at, paths: (m2.paths || []).map((p) => p.at) };
  });
  console.log(`FUTURE108 記録の日付: ${JSON.stringify(got)}`);
  expect(got.solved, "謎を解いた日").toBe("2027-03-05");
  expect(got.asked, "リクエストの候補に入れた日").toBe("2027-03-05");
  for (const at of got.paths) expect(at, "道を貼った日").toBe("2027-03-05");
});
