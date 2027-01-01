// 指示書 083 の確認: 部屋ごとに、名札・押せる印・吹き出し・画面のボタンの四角を集め、互いに重ならないことを見る（スマホ 360×740、PC 1280×800）
// わざと重ねてよい組は ALLOW に、組の名前で書く
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const M1 = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "mystery.json"), "utf8"));
const BEATLES = "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d";
// 第1章を解き終えた記録（校長室に入れる。答えは使わない）
const solvedM1 = { started: true, have: [], used: [], docs: [], solved: Object.fromEntries(Object.keys(M1.puzzles).map((k) => [k, true])), placed: [], frames: null, hints: {}, doneAt: "2026-12-30", lastSay: "", notes: [], noteSeen: 0 };

// 集める物（種類: 名札 label・印 mark・ボタン button）
const KINDS = [
  ["label", ".plate-label, .frames-plate, .seat-name, .seat-face, .staff-new, .music-plate, .tap-tag, .speech, .tap-say, .mini-map-label, .school-hint"],
  ["mark", ".tap-mark"],
  ["button", ".school-back, .school-skip, #items-open, .mys-note-open, #mini-map, .tap-help, .staff-menu, .chip, .music-frame, .music-btn, .music-back, #office button, #career button, #lesson button, #library button, .lib-count, .lib-shelf h2, .lib-newshelf h2, .search-open, #search-open, .hall-search, #office .ofc-yt"],
];
// わざと重ねてよい組（[a の種類と目印, b の種類と目印]。目印は class の一部）
const ALLOW = [
  ["mark", "label:tap-tag"], // 札は目印の上に重ねて出す（札のほうが手前。指示書 023）
  ["label:mini-map-label", "button:mini-map"], // 地図の題は地図の中
  ["button:ofc-record", "button:ofc-inst"], // 「レコードをかける」は、楽器を押せる所の上に一時だけ出す（手前。指示書 098）
];
const allowed = (a, b) => ALLOW.some(([x, y]) => (hit(a, x) && hit(b, y)) || (hit(a, y) && hit(b, x)));
const hit = (e, rule) => { const [k, c] = rule.split(":"); return e.kind === k && (!c || e.cls.split(/\s+/).includes(c) || e.id === c); };

async function collect(page) {
  return page.evaluate((KINDS) => {
    const out = [];
    const vis = (e) => {
      if (e.hidden || e.closest("[hidden]")) return false;
      const cs = getComputedStyle(e);
      if (cs.visibility === "hidden" || cs.display === "none" || +cs.opacity === 0) return false;
      const r = e.getBoundingClientRect();
      return r.width > 1 && r.height > 1 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
    };
    for (const [kind, sel] of KINDS) for (const e of document.querySelectorAll(sel)) {
      if (!vis(e)) continue;
      const r = e.getBoundingClientRect();
      out.push({ kind, cls: String(e.className || ""), id: e.id || "", text: (e.textContent || "").trim().slice(0, 16), x: r.left, y: r.top, w: r.width, h: r.height, el: out.length });
      e.dataset.ovl = String(out.length - 1);
    }
    // 入れ子（ボタンの中の名札など）は重なりに数えない
    const nest = [];
    for (const e of document.querySelectorAll("[data-ovl]")) {
      let p = e.parentElement;
      while (p) { if (p.dataset && p.dataset.ovl) nest.push([+p.dataset.ovl, +e.dataset.ovl]); p = p.parentElement; }
    }
    for (const e of document.querySelectorAll("[data-ovl]")) delete e.dataset.ovl;
    return { items: out, nest };
  }, KINDS);
}
function overlaps({ items, nest }) {
  const nested = new Set(nest.map(([a, b]) => `${Math.min(a, b)}|${Math.max(a, b)}`));
  const res = [];
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i], b = items[j];
    if (nested.has(`${i}|${j}`) || allowed(a, b)) continue;
    const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x), oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (ox > 1 && oy > 1) res.push(`${a.kind}「${a.text || a.id || a.cls}」(${a.cls.split(" ")[0]}) と ${b.kind}「${b.text || b.id || b.cls}」(${b.cls.split(" ")[0]})`);
  }
  return res;
}
let shots = 0;
async function check(page, testInfo, where) {
  const got = await collect(page);
  const o = overlaps(got);
  console.log(`OVL083 ${testInfo.project.name} ${where} ${got.items.length}個 重なり${o.length}${o.length ? ": " + o.join(" / ") : ""}`);
  if (o.length && process.env.CI && shots < 4) {
    shots++;
    const b64 = (await page.screenshot({ scale: "css" })).toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_083_重なり${shots} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
  return o;
}

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript((m1) => {
    try {
      if (sessionStorage.getItem("v083")) return;
      sessionStorage.setItem("v083", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
      localStorage.setItem("mystery.v1", JSON.stringify(m1));
      localStorage.setItem("principal.v1", JSON.stringify({ thanked: true }));
    } catch (_) { /* よい */ }
  }, solvedM1);
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const scene = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene);

// 1月と7月の日付でも（季節の飾りが変わる。指示書 089）
for (const [when, iso] of [["", null], ["・1月の日付", "2027-01-10T03:00:00Z"], ["・7月の日付", "2027-07-10T03:00:00Z"]]) test(`重なり（083）: 廊下（教室棟・ホール・職員棟）と教室、世界と日本${when}`, async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  if (iso) await page.clock.setFixedTime(new Date(iso));
  const all = [];
  for (const ed of ["#/", "#/jp/"]) {
    await page.goto(`index.html${ed}`);
    await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
    const W = await page.evaluate(() => window.School._worldW());
    for (const f of [0, 0.2, 0.4, 0.6, 0.8, 1]) {
      await page.evaluate((v) => window.School._meTo(v), 20 + (W - 40) * f);
      await page.waitForTimeout(900);
      all.push(...(await check(page, testInfo, `${ed} 廊下 ${Math.round(f * 100)}%`)));
    }
    await page.evaluate(() => window.School.enterClassroom("rock"));
    await expect.poll(async () => (await page.evaluate(() => window.School._room())).scene, { timeout: 15_000 }).toBe("classroom");
    await page.waitForTimeout(2500);
    all.push(...(await check(page, testInfo, `${ed} 教室`)));
  }
  expect(all).toEqual([]);
});

test("重なり（083）: 職員室（世界と日本。先生どうしの話の吹き出しが出ている間も）", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const all = [];
  for (const h of ["#/staff/", "#/jp/staff/"]) {
    await page.goto(`index.html${h}`);
    await expect.poll(() => page.evaluate(() => window.School && window.School._staff && window.School._staff().scene), { timeout: 30_000 }).toBe("staff");
    // 吹き出しが出ている間を何回か見る
    let seen = 0;
    for (let k = 0; k < 40 && seen < 4; k++) {
      await page.waitForTimeout(500);
      const n = await page.evaluate(() => [...document.querySelectorAll(".speech")].filter((e) => !e.hidden).length);
      if (!n) continue;
      seen++;
      all.push(...(await check(page, testInfo, `${h} 吹き出し${n}つ`)));
    }
    expect(seen, "吹き出しが出た").toBeGreaterThan(0);
  }
  expect(all).toEqual([]);
});

test("重なり（083・092）: 音楽室・校長室・進路相談室・特別授業・図書室", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const all = [];
  await page.goto("index.html#/music/");
  await expect(page.locator("#music .music-spot")).toHaveCount(6, { timeout: 30_000 });
  await page.waitForTimeout(800);
  all.push(...(await check(page, testInfo, "音楽室")));
  await page.goto("index.html#/office/");
  await expect(page.locator("#office")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  all.push(...(await check(page, testInfo, "校長室")));
  // 曲を聴いている間（指示書 094）と、端末が自動の再生を止めたときの「レコードをかける」
  await page.evaluate(() => { window.__fakeYT = { dur: 180, autoplay: false }; const k = Object.keys(window.Office._songs()).find((x) => /^[A-Za-z0-9_-]{11}$/.test(window.Office._songs()[x].video_id || "")); window.Office._play(k); });
  await expect(page.locator("#office .ofc-record")).toBeVisible({ timeout: 15_000 });
  all.push(...(await check(page, testInfo, "校長室・レコードをかける")));
  await page.locator("#office .ofc-record").click();
  await expect(page.locator("#office .ofc-song")).toBeVisible();
  await page.waitForTimeout(800);
  all.push(...(await check(page, testInfo, "校長室・曲を聴いている")));
  await page.goto("index.html#/career/");
  await expect(page.locator("#career")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1200);
  all.push(...(await check(page, testInfo, "進路相談室")));
  await page.goto(`index.html#/lesson/${BEATLES}`);
  await expect(page.locator("#lesson .lesson-album")).toBeVisible({ timeout: 30_000 });
  all.push(...(await check(page, testInfo, "特別授業")));
  // 図書室（指示書 092）: 世界と日本の棚（本の表紙は tests/library.spec.js で、画面の中に収まるかを見る）
  for (const h of ["#/library/", "#/jp/library/"]) {
    await page.goto(`index.html${h}`);
    await expect(page.locator("#library .lib-book").first()).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(400);
    all.push(...(await check(page, testInfo, `図書室 ${h}`)));
  }
  expect(all).toEqual([]);
});

// 教室（指示書 086）: 生徒の吹き出しが出ている間も、顔・名札・下の案内の文・ボタンに重ならない
test("重なり（086）: 教室で生徒の吹き出しが出ている間と、下の案内の文（世界と日本）", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const all = [];
  for (const ed of ["#/", "#/jp/"]) {
    await page.goto(`index.html${ed}`);
    await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
    await page.evaluate(() => window.School.enterClassroom("rock"));
    await expect.poll(async () => (await page.evaluate(() => window.School._room())).scene, { timeout: 15_000 }).toBe("classroom");
    await page.waitForTimeout(1500);
    all.push(...(await check(page, testInfo, `${ed} 教室 はじめ`)));
    // 画面が変わるたびに、吹き出しと下の案内の文が重なっていないかも見る（一瞬だけの重なりを、たまたまでなく見つける）
    await page.evaluate(() => {
      window.__hintHits = [];
      const tick = () => {
        if (!window.__hintHits) return;
        const h = document.querySelector("#school-overlay .school-hint");
        if (h && getComputedStyle(h).visibility !== "hidden") {
          const a = h.getBoundingClientRect();
          for (const e of document.querySelectorAll("#school-overlay .speech:not([hidden])")) {
            const b = e.getBoundingClientRect();
            if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) window.__hintHits.push(e.textContent.slice(0, 16));
          }
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.evaluate(() => window.School._speed(4)); // 話す間合いを早める（確認用）
    let seen = 0;
    for (let k = 0; k < 24 && seen < 6; k++) {
      await page.waitForTimeout(400);
      const on = await page.locator("#school-overlay .speech:not([hidden]):not(.teacher)").count();
      if (!on) continue;
      seen++;
      all.push(...(await check(page, testInfo, `${ed} 教室 生徒の吹き出し${seen}`)));
    }
    const said = (await page.evaluate(() => window.School._room())).log.filter((x) => x.who !== "teacher").length;
    await page.evaluate(() => window.School._speed(1));
    console.log(`OVL086 ${testInfo.project.name} ${ed} 生徒が話した回数=${said} 見た回数=${seen}`);
    expect(said, "生徒が話した").toBeGreaterThan(0);
    const hits = await page.evaluate(() => { const r = window.__hintHits; window.__hintHits = null; return r; });
    expect([...new Set(hits)], "吹き出しが下の案内の文に重なった").toEqual([]);
  }
  expect(all).toEqual([]);
});
