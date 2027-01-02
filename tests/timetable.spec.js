// 指示書 125 の確認: 今日の時間割。#/today/（日本の学校は #/jp/today/）
// これから60日分（同じ人が2回出ない・同じ教室が2日続かない・4つの時間が全部埋まる。最初の7日分を報告用に出す）・
// 同じ日は同じ時間割で、日付（日本時間）が変わると、次に廊下へ来たときに変わる・4つとも終えると手帳の月の表に印（読み直しても残り、書き出しにも入る）・
// 日本の学校で道が作れない日は「つながる人の曲」・入口（廊下の紙とメニュー）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const { mockDB } = require("./mock-db");

test.use({ trace: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (r) => r.abort());
  await page.addInitScript(() => {
    try {
      // 確かめる日（日本時間の日付）。sessionStorage に入れておくと、読み直しても同じ日
      const d = sessionStorage.getItem("tt125.day");
      if (d) window.__ttDay = d;
      if (sessionStorage.getItem("tt125")) return;
      sessionStorage.setItem("tt125", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music", "tour"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({ page }, testInfo) => {
  await page.close().catch(() => {});
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const setDay = (page, d) => page.evaluate((x) => { sessionStorage.setItem("tt125.day", x); window.__ttDay = x; }, d);
const rows = (page) => page.locator("#today .tt-row");
const rowText = (page) => page.locator("#today .tt-what").allInnerTexts();
async function openToday(page, jp) {
  await page.goto(`index.html#${jp ? "/jp" : ""}/today/`);
  await expect(rows(page)).toHaveCount(4, { timeout: 40_000 });
}
// 60日分を、まっさらな記録から作る（端末の記録は使わない）
const sim = (page, start, days) => page.evaluate(([s, n]) => {
  const T = window.Timetable, C = T._C();
  const t0 = performance.now();
  const ps = T.simulate(C, s, n);
  const nm = (id) => C.name(C.byId.get(id) || { name: id });
  return {
    ms: performance.now() - t0, pool: C.pool().length,
    days: ps.map((p) => p && { d: p.d, p: p.p, r: p.r, full: p.full, who: nm(p.p), songs: p.songs.map((x) => `${x.artist}『${x.title}』`), rel: p.songs[0] ? p.songs[0].artist_id : null,
      near: (C.adj.get(p.p) || []).map((x) => x.to), path: p.path && { a: p.path.a, ids: p.path.ids, names: p.path.ids.map(nm), withSong: p.path.ids.filter((id) => { const m = C.byId.get(id); return C.rp.pickNow(id, m.rooms[0], m.name); }).length },
      nb: p.nb ? p.nb.length : 0, y: p.y, first: T._firstYear(C.byId.get(p.p)) }),
  };
}, [start, days]);
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

test("今日の時間割（125）: これから60日分。同じ人が2回出ない・同じ教室が2日続かない・4つの時間が全部埋まる（世界と日本）", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "作るだけなので1回");
  test.setTimeout(150_000);
  await mockDB(page);
  for (const jp of [false, true]) {
    await openToday(page, jp);
    const r = await sim(page, today(), 60);
    const name = jp ? "日本" : "世界";
    expect(r.days.every(Boolean), `${name}: 60日とも作れる`).toBe(true);
    for (const x of r.days) {
      expect(x.full, `${name} ${x.d}: 4つの時間が全部埋まる`).toBe(true);
      expect(x.songs.length, `${name} ${x.d}: 1時間目は3曲`).toBe(3);
      expect(x.rel === x.p || x.near.includes(x.rel), `${name} ${x.d}: 1曲目は2時間目の人か、じかにつながる人の曲`).toBe(true);
      expect(x.y, `${name} ${x.d}: 4時間目は2時間目の人が始めた年`).toBe(x.first);
      if (x.path) {
        expect(x.path.a, `${name} ${x.d}: 道は2時間目の人から`).toBe(x.p);
        expect(x.path.ids.length, `${name} ${x.d}: 道は4〜6人`).toBeGreaterThanOrEqual(4);
        expect(x.path.ids.length).toBeLessThanOrEqual(6);
        expect(x.path.withSong, `${name} ${x.d}: 曲のある人が2人以上`).toBeGreaterThanOrEqual(2);
      } else {
        expect(jp, `${name} ${x.d}: 道が作れないのは日本の学校だけ`).toBe(true);
        expect(x.nb, `${name} ${x.d}: つながる人の曲`).toBeGreaterThan(0);
      }
    }
    for (let i = 1; i < r.days.length; i++) expect(r.days[i].r, `${name} ${r.days[i].d}: 前の日と同じ教室が続かない`).not.toBe(r.days[i - 1].r);
    const people = r.days.map((x) => x.p);
    if (!jp) expect(new Set(people).size, "世界: 60日で同じ人が2回出ない").toBe(60);
    else {
      // 日本の学校は解説のある人が60人より少ない。4つの時間が全部埋まる人を一巡してから、また同じ人が出る（前の日と同じ人は続かない）
      for (let i = 1; i < people.length; i++) expect(people[i], "日本: 前の日と同じ人が続かない").not.toBe(people[i - 1]);
      const first = people.findIndex((id, i) => people.indexOf(id) !== i);
      console.log(`TT125 日本: 同じ人が初めてまた出たのは ${first + 1}日目`);
      expect(first, "日本: 10日より前に同じ人が出ない").toBeGreaterThanOrEqual(10);
    }
    console.log(`TT125 ${name}: 解説のある人 ${r.pool}人・60日で ${new Set(people).size}人・道が作れず「つながる人の曲」にした日 ${r.days.filter((x) => !x.path).length}日・60日分を作る時間 ${r.ms.toFixed(0)}ms`);
    for (const x of r.days.slice(0, 7)) console.log(`TT125 ${name} ${x.d} | 聴く: ${x.songs.join("・")} | 読む: ${x.who} | つながり: ${x.path ? x.path.names.join(" → ") : `つながる人の曲（${x.nb}曲）`} | その年: ${x.y}`);
  }
});

test("今日の時間割（125）: 同じ日は何度開いても同じ。日付が変わると、次に廊下へ来たときに変わる。廊下の紙とメニューから開く", async ({ page }) => {
  test.setTimeout(150_000);
  await mockDB(page);
  await page.goto("index.html#/");
  await setDay(page, "2027-03-01");
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  // 廊下のメニューから
  await page.locator("#school-menu-open").click();
  await page.locator("#school-today").click();
  await expect(rows(page)).toHaveCount(4, { timeout: 40_000 });
  await expect(page.locator("#today .tt-date")).toHaveText("3月1日（月）");
  const a = await rowText(page);
  expect(a.every((t) => t.length > 0)).toBe(true);
  // 読み直しても同じ
  await page.reload();
  await expect(rows(page)).toHaveCount(4, { timeout: 40_000 });
  expect(await rowText(page)).toEqual(a);
  // 「← 戻る」で廊下へ。紙は今日の日付
  await page.locator("#today .tt-back").click();
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 20_000 }).toBe("#/");
  await expect.poll(() => page.evaluate(() => window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await expect(page.locator(".tt-paper")).toHaveAttribute("data-day", "2027-03-01");
  // 日付が変わる（開いたままでも、次に廊下へ来たときに変わる）
  await setDay(page, "2027-03-02");
  await page.evaluate(() => { location.hash = "#/today/"; });
  await expect(rows(page)).toHaveCount(4, { timeout: 40_000 });
  await page.locator("#today .tt-back").click();
  await expect.poll(() => page.evaluate(() => window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await expect(page.locator(".tt-paper")).toHaveAttribute("data-day", "2027-03-02");
  await expect(page.locator(".tt-paper small")).toHaveText("3月2日");
  // 廊下の紙から（近づいて押す）
  const r = await page.evaluate(() => window.School._fire("today"));
  expect(r).toBeTruthy();
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 20_000 }).toBe("#/today/");
  await expect(rows(page)).toHaveCount(4, { timeout: 40_000 });
  await expect(page.locator("#today .tt-date")).toHaveText("3月2日（火）");
  const b = await rowText(page);
  expect(b, "次の日は変わる").not.toEqual(a);
  // 前の日の人とは違う人・違う教室
  const hist = await page.evaluate(() => JSON.parse(localStorage.getItem("tt.hist")).world);
  expect(hist.map((h) => h.d)).toEqual(["2027-03-01", "2027-03-02"]);
  expect(hist[1].p).not.toBe(hist[0].p);
  expect(hist[1].r).not.toBe(hist[0].r);
  // ほかの画面へ移ったら、時間割の画面は上に残らない
  await page.evaluate(() => { location.hash = "#/about"; });
  await expect(page.locator("#about")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("#today")).toBeHidden();
});

test("今日の時間割（125）: 1時間目から「次の時間へ」で4つとも終えると「済」がそろい、手帳の月の表に印がつく。読み直しても残り、書き出しにも入る", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "スマホ（速さ）", "速さの確認ではない");
  test.setTimeout(240_000);
  await mockDB(page);
  await page.goto("index.html#/");
  await setDay(page, "2027-02-10");
  await openToday(page);
  await page.evaluate(() => { window.__fakeYT = { dur: 4 }; window.__officeSpeed = 40; });
  const tap = (loc) => (testInfo.project.name === "スマホ" ? loc.tap() : loc.click());
  // 1時間目: その場で3曲続けてかかり、終わると「済」
  await tap(page.locator('#today .tt-row[data-i="0"] .tt-go'));
  await expect.poll(() => page.evaluate(() => window.RoomPlayer && window.RoomPlayer._state().room), { timeout: 20_000 }).toMatch(/^♪tt:world:2027-02-10:0$/);
  await expect.poll(() => page.evaluate(() => window.RoomPlayer._state().state), { timeout: 90_000 }).toBe("done");
  await expect(page.locator('#today .tt-row[data-i="0"] .tt-mark')).toBeVisible({ timeout: 10_000 });
  expect(await page.evaluate(() => window.__fakeYTLoads.length), "3曲").toBe(3);
  await page.evaluate(() => { window.__officeSpeed = 1; });
  // 2時間目へ（深い解説）。10秒で「読んだ」になり「済」
  await tap(page.locator('#today .tt-row[data-i="0"] .tt-next'));
  await expect(page.locator("#deep")).toBeVisible({ timeout: 30_000 });
  const foot1 = page.locator("#deep .tt-foot .tt-next");
  await expect(foot1).toHaveText(/次の時間へ（3時間目 (つながり|つながる人の曲)）/, { timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("tt.plan")).world.marks[1]), { timeout: 20_000 }).toBe(1);
  // 3時間目へ（道）。いちばん下まで見ると「済」
  await foot1.scrollIntoViewIfNeeded();
  await tap(foot1);
  await expect(page.locator("#path")).toBeVisible({ timeout: 30_000 });
  const foot2 = page.locator("#path .tt-foot .tt-next");
  await expect(foot2).toHaveText("次の時間へ（4時間目 その年）", { timeout: 20_000 });
  await foot2.scrollIntoViewIfNeeded();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("tt.plan")).world.marks[2]), { timeout: 20_000 }).toBe(1);
  // 4時間目へ（年）
  await tap(foot2);
  const y = await page.evaluate(() => JSON.parse(localStorage.getItem("tt.plan")).world.y);
  await expect(page.locator("#year .yr-title")).toHaveText(`${y}年`, { timeout: 30_000 });
  const foot3 = page.locator("#year .tt-foot .tt-next");
  await expect(foot3).toHaveText("時間割に戻る");
  await foot3.scrollIntoViewIfNeeded();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("tt.plan")).world.marks[3]), { timeout: 20_000 }).toBe(1);
  await tap(foot3);
  await expect(rows(page)).toHaveCount(4, { timeout: 30_000 });
  await expect(page.locator("#today .tt-mark:visible")).toHaveCount(4);
  await expect(page.locator("#today .tt-all")).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("tt.done"))["2027-02-10"])).toBe(1);
  // 手帳の月の表（読み直しても残る）
  await page.reload();
  await page.evaluate(() => { location.hash = "#/"; });
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await page.evaluate(() => window.__handbook.open());
  const cal = page.locator("#handbook .hb-tt");
  await expect(cal.locator("h3")).toHaveText("時間割を終えた日（2027年2月）");
  await expect(cal.locator("td.on")).toHaveCount(1);
  await expect(cal.locator("td.on .hb-tt-d")).toHaveText("10");
  // 先月までさかのぼれる
  await cal.locator(".hb-tt-flip").click();
  await expect(page.locator("#handbook .hb-tt h3")).toHaveText("時間割を終えた日（2027年1月）");
  await expect(page.locator("#handbook .hb-tt td.on")).toHaveCount(0);
  await expect(page.locator("#handbook .hb-tt .hb-tt-flip")).toHaveText("今月 →");
  // 書き出し（101）に入る
  await page.goto("index.html#/about/");
  await expect(page.locator("#about .rec-export")).toBeVisible({ timeout: 30_000 });
  const rec = await page.evaluate(() => window.Record.collect());
  expect(JSON.parse(rec.keys["tt.done"])["2027-02-10"]).toBe(1);
  expect(await page.evaluate(() => window.Record.unknownKeys())).toEqual([]);
});

test("今日の時間割（125）: 日本の学校でも作れ、道が作れない日は3時間目が「つながる人の曲」になり、その場で続けてかかる", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "スマホ（速さ）", "速さの確認ではない");
  test.setTimeout(150_000);
  await mockDB(page);
  await openToday(page, true);
  // 道が作れない日を探す（まっさらな記録で、その日だけ作ったとき）
  const d = await page.evaluate(() => {
    const T = window.Timetable, C = T._C();
    let day = "2027-01-02";
    for (let i = 0; i < 120; i++) {
      const p = T.plan(C, day, []);
      if (p && !p.path) return { d: day };
      const t = new Date(`${day}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + 1); day = t.toISOString().slice(0, 10);
    }
    return null;
  });
  expect(d, "道が作れない日").toBeTruthy();
  await page.evaluate(() => localStorage.removeItem("tt.plan"));
  await setDay(page, d.d);
  await page.evaluate(() => { localStorage.removeItem("tt.hist"); location.hash = "#/jp/"; });
  await openToday(page, true);
  await expect(page.locator('#today .tt-row[data-i="2"] .tt-k')).toHaveText("つながる人の曲");
  const p = await page.evaluate(() => JSON.parse(localStorage.getItem("tt.plan")).jp);
  // 日本の学校の人だけ
  const G = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "..", "docs", "data", "graph.json"), "utf8"));
  const jpOf = new Map(G.nodes.map((n) => [n.id, !!n.jp]));
  expect(jpOf.get(p.p), "読む人は日本の学校の人").toBe(true);
  await page.evaluate(() => { window.__fakeYT = { dur: 4 }; });
  await (testInfo.project.name === "スマホ" ? page.locator('#today .tt-row[data-i="2"] .tt-go').tap() : page.locator('#today .tt-row[data-i="2"] .tt-go').click());
  await expect.poll(() => page.evaluate(() => window.RoomPlayer && window.RoomPlayer._state().room), { timeout: 20_000 }).toBe(`♪tt:jp:${d.d}:2`);
  await expect(page.locator('#today .tt-row[data-i="2"] .tt-next')).toHaveText("次の時間へ（4時間目 その年）");
  await page.evaluate(() => { window.__officeSpeed = 1; });
});

test("今日の時間割（125）: 4時間目の年の言い方が、データの種類と合っている", async ({ page }) => {
  await page.goto("/#/today/");
  await page.waitForFunction(() => window.Timetable && window.Timetable._yearText);
  const r = await page.evaluate(() => {
    const T = window.Timetable, t = (n) => T._yearText(n, T._firstYear(n), "A");
    const al = [{ t: "代表作", y: 1971 }];
    return [t({ since: 1961, since_by: "release", albums: al }), t({ since: 1912, since_by: "active" }), t({ since: 1965, since_by: "formed", albums: al }),
      t({ since: 1761, since_by: "active", albums: al }), t({ since: 1950, since_by: "guess", albums: al })];
  });
  expect(r).toEqual(["1961年（Aの最初のディスクの年）", "1912年（Aが活動を始めた年）", "1965年（Aが結成した年）", "1971年（A『代表作』の年）", "1971年（A『代表作』の年）"]);
});
