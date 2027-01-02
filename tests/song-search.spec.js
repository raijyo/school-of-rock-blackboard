// 指示書 116 の確認: 「探す」で曲の名前からも探せる。偽物の YouTube のプレーヤー（tests/fake-yt.js）で確かめる
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const { mockDB } = require("./mock-db");

test.use({ trace: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (sessionStorage.getItem("ss116")) return;
      sessionStorage.setItem("ss116", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({ page }, testInfo) => {
  await page.close().catch(() => {});
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const useFakeYT = (page, cfg) => page.addInitScript((c) => { window.__fakeYT = c; }, cfg);
const playing = (page) => page.evaluate(() => (window.__fakeYTAll || []).filter((p) => p.state() === "playing").length);
const tapLoc = (page, testInfo, loc) => (testInfo.project.name === "スマホ" ? loc.tap() : loc.click());
const scene = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene);
const songs = (page) => page.evaluate(() => { const s = document.getElementById("search-sheet"); return s && !s.hidden ? [...s.querySelectorAll(".sheet-songs li")].map((l) => ({ t: l.querySelector(".ss-t").textContent, sub: l.querySelector(".ss-sub").textContent, play: !!l.querySelector(".ss-play") })) : []; });

// 3つの開き方: 廊下の「探す」、教室の黒板の上の欄、音楽室の黒板の上の欄
const OPEN = {
  廊下: async (page) => {
    await page.goto("index.html#/");
    await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
    await page.locator("#school .school-top .search-open").click();
    return page.locator("#hall-search-input");
  },
  黒板: async (page) => {
    await page.goto("index.html#/room/rock/");
    await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
    await page.locator("#search-input").click();
    return page.locator("#search-input");
  },
  音楽室: async (page) => {
    await page.goto("index.html#/music/guitar/");
    await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
    await page.locator("#search-input").click();
    return page.locator("#search-input");
  },
};
const WANT = [
  ["satisfaction", "(I Can’t Get No) Satisfaction", "The Rolling Stones", "1965"],
  ["purple haze", "Purple Haze", "Jimi Hendrix", "1967"],
  ["君は天然色", "君は天然色", "大瀧詠一", "1981"],
];

test("曲で探す（116）: 「satisfaction」「purple haze」「君は天然色」で、その曲と人が出る。廊下・黒板・音楽室のどこから開いても同じ", async ({ page }) => {
  test.setTimeout(150_000);
  await mockDB(page);
  const seen = {};
  for (const [where, open] of Object.entries(OPEN)) {
    const inp = await open(page);
    for (const [q, title, who, year] of WANT) {
      await inp.fill(q);
      await expect.poll(async () => (await songs(page)).map((s) => s.t), { timeout: 10_000, message: `${where}: ${q}` }).toContain(title);
      const got = await songs(page);
      const row = got.find((s) => s.t === title);
      expect(row.sub, `${where}: ${q} の人と年`).toContain(year);
      expect(row.sub, `${where}: ${q} の人（日本の学校の人は日本語の名前、世界の学校の人は英語の名前）`).toContain(who);
      seen[q] = seen[q] || JSON.stringify(got.map((s) => s.t));
      expect(JSON.stringify(got.map((s) => s.t)), `${where}: ${q} の結果は、ほかの開き方と同じ`).toBe(seen[q]);
    }
    // 大文字と小文字・全角半角・記号・先頭の The のゆれ
    for (const q of ["I CANT GET NO SATISFACTION", "ｐｕｒｐｌｅ　ｈａｚｅ", "long & winding road"]) {
      await inp.fill(q);
      await expect.poll(async () => (await songs(page)).length, { timeout: 5000, message: `${where}: ${q}` }).toBeGreaterThan(0);
    }
    // 決めたとき（Enter）も曲の段が出て、外へは調べに行かない
    await inp.fill("purple haze");
    await inp.press("Enter");
    await expect(page.locator("#search-sheet .sheet-songs .ss-t", { hasText: "Purple Haze" })).toBeVisible();
    await expect(page.locator("#search-sheet .sheet-msg")).toHaveCount(0);
  }
  // 曲を押すと、その人の黒板へ
  await page.locator("#search-input").fill("purple haze");
  await page.locator("#search-sheet .ss-go", { hasText: "Purple Haze" }).click();
  await expect(page).toHaveTitle(/ — Jimi Hendrix$/, { timeout: 10_000 });
  await expect(page.locator("#search-sheet")).toBeHidden();
});

test("曲で探す（116）: 人の名前で探したときは前と同じ。人の結果が先で、人も曲もないときはリクエストへ進む。曲の一覧は「探す」を開くまで読まない", async ({ page }) => {
  test.setTimeout(120_000);
  await mockDB(page);
  const files = [];
  page.on("request", (r) => files.push(new URL(r.url()).pathname.split("/").pop()));
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(1500);
  expect(files.filter((f) => f === "songsearch.js" || f === "principal_stories.json"), "開く前は読まない").toEqual([]);
  await page.locator("#school .school-top .search-open").click();
  await expect.poll(() => files.includes("songsearch.js"), { timeout: 10_000 }).toBe(true);
  const inp = page.locator("#hall-search-input");
  // 打ち間違い: 「もしかして」の人は、人の探し方（docs/request.js の localSearch）と同じ順で、曲の段より前
  await inp.fill("Led Zepelin");
  await inp.press("Enter");
  await expect(page.locator("#search-sheet .sheet-go", { hasText: "Led Zeppelin" })).toBeVisible();
  expect(await page.locator("#search-sheet .sheet-go").first().textContent()).toBe("Led Zeppelin");
  // 人と曲の両方が出るとき（「queen」の打ち間違い）: 人が先
  await inp.fill("Quen");
  await inp.press("Enter");
  await expect(page.locator("#search-sheet .sheet-go").first()).toBeVisible();
  const pos = await page.evaluate(() => { const s = document.getElementById("search-sheet"); const a = s.querySelector(".sheet-line"), b = s.querySelector(".sheet-songs"); return b ? a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING : 4; });
  expect(pos, "人の結果が先").toBeTruthy();
  // 黒板にいる人 → 今までどおり、その人の黒板へ
  await inp.fill("Queen");
  await inp.press("Enter");
  await expect(page).toHaveTitle(/の教室 — Queen$/, { timeout: 10_000 });
  // 人も曲もない → 今までどおり公開データベースで調べる
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.locator("#school .school-top .search-open").click();
  await inp.fill("Glasswing Orchestra");
  await inp.press("Enter");
  await expect(page.locator("#search-sheet .sheet-msg")).toHaveText("まだ黒板にいません");
  await expect(page.locator("#search-sheet .sheet-songs")).toHaveCount(0);
});

test("曲で探す（116）: 「▶」でページを移らずにかかる。2か所から同時に鳴らない。探す窓を閉じても小さくなって続く（122）。かけられないと覚えている曲には「▶」を出さない", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await useFakeYT(page, { dur: 600 });
  await mockDB(page);
  await page.goto("index.html#/room/rock/");
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  // 黒板の人の欄の「▶ 1曲聴く」（115）でビートルズをかけている途中に、黒板の上の欄から探してかける
  await expect.poll(async () => page.locator("#nodes g.node").count(), { timeout: 30_000 }).toBeGreaterThan(3);
  await page.evaluate(() => window.__board.select("b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d"));
  await tapLoc(page, testInfo, page.locator("#panel .bd-listen:visible").first());
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  const hash = await page.evaluate(() => location.hash);
  await page.locator("#panel-close").click();
  await page.locator("#search-input").click();
  await page.locator("#search-input").fill("purple haze");
  const play = page.locator("#search-sheet .sheet-songs li", { hasText: "Purple Haze" }).locator(".ss-play");
  await expect(play).toBeVisible({ timeout: 10_000 });
  const bb = await play.boundingBox();
  expect(Math.min(bb.width, bb.height), "▶ の押せる大きさ").toBeGreaterThanOrEqual(44);
  await tapLoc(page, testInfo, play);
  await expect(page.locator("#ss-dock")).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.SongSearch._state().yt), { timeout: 10_000 }).toBe("playing");
  await expect.poll(() => playing(page), { timeout: 5000 }).toBe(1);
  await expect(page.locator("#rp-dock"), "教室のプレーヤーは止まる").toHaveCount(0);
  expect(await page.evaluate(() => location.hash), "ページは移らない").toBe(hash);
  await expect(page.locator("#search-sheet .sheet-songs li.on")).toHaveCount(1);
  // 探す窓を閉じても止まらず、プレーヤーが小さくなる（指示書 122）。「×」で止まる
  await page.locator("#search-sheet .sheet-close").click();
  await expect(page.locator("#ss-dock.mini")).toBeVisible({ timeout: 3000 });
  expect(await playing(page), "窓を閉じても").toBe(1);
  await tapLoc(page, testInfo, page.locator("#ss-dock .ss-x"));
  await expect(page.locator("#ss-dock")).toHaveCount(0, { timeout: 3000 });
  expect(await playing(page)).toBe(0);
  // 廊下の窓でも、閉じると小さくなって続く
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.locator("#school .school-top .search-open").click();
  await page.locator("#hall-search-input").fill("satisfaction");
  await tapLoc(page, testInfo, page.locator("#search-sheet .sheet-songs li", { hasText: "Satisfaction" }).locator(".ss-play"));
  await expect.poll(() => playing(page), { timeout: 10_000 }).toBe(1);
  await page.locator(".hall-search-close").click();
  await expect(page.locator("#ss-dock.mini")).toBeVisible({ timeout: 3000 });
  await tapLoc(page, testInfo, page.locator("#ss-dock .ss-x"));
  await expect(page.locator("#ss-dock")).toHaveCount(0, { timeout: 3000 });
  expect(await playing(page)).toBe(0);
  // かけられないと覚えている曲（112）には「▶」を出さない
  const vid = await page.evaluate(() => window.SongSearch.findNow("purple haze")[0].video);
  await page.evaluate((v) => localStorage.setItem("yt.blocked.v1", JSON.stringify({ [v]: Date.now() })), vid);
  await page.locator("#school .school-top .search-open").click();
  await page.locator("#hall-search-input").fill("purple haze");
  await expect(page.locator("#search-sheet .sheet-songs li", { hasText: "Purple Haze" })).toBeVisible({ timeout: 10_000 });
  await expect(page.locator("#search-sheet .sheet-songs li", { hasText: "Purple Haze" }).locator(".ss-play")).toHaveCount(0);
});

test("曲で探す（116）: スマホで文字を打つキーボードが出た高さでも結果が2つ以上見える。長い曲名でも重ならず、押せる物は44以上", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await useFakeYT(page, { dur: 600 });
  await mockDB(page);
  const phone = testInfo.project.name === "スマホ";
  if (phone) await page.setViewportSize({ width: 360, height: 400 }); // 360×740 でキーボードが出たとき
  for (const where of ["廊下", "黒板"]) {
    const inp = await OPEN[where](page);
    await inp.fill("rock and roll");
    await expect.poll(async () => (await songs(page)).length, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
    const vis = await page.evaluate(() => [...document.querySelectorAll("#search-sheet .sheet-songs li")].filter((l) => { const r = l.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }).length);
    expect(vis, `${where}: 見えている結果`).toBeGreaterThanOrEqual(2);
    // いちばん長い曲名と人の名前で5曲
    await page.evaluate(() => {
      const S = window.SongSearch;
      const titles = S._all().map((x) => x.t).sort((a, b) => b.length - a.length);
      const nodes = S._nodes().sort((a, b) => Math.max(b.name.length, (b.ja || "").length) - Math.max(a.name.length, (a.ja || "").length));
      const hits = titles.slice(0, 5).map((t, i) => ({ title: t, year: "1999", video: "vid" + i, node: nodes[i] }));
      window.Requests.liveSheet(S.section(hits));
    });
    const bad = await page.evaluate(() => {
      const out = [], s = document.getElementById("search-sheet"), sr = s.getBoundingClientRect();
      if (sr.left < 0 || sr.right > innerWidth + 0.5 || sr.top < 0) out.push("窓が画面の外");
      for (const li of s.querySelectorAll(".sheet-songs li")) {
        const g = li.querySelector(".ss-go").getBoundingClientRect(), p = li.querySelector(".ss-play").getBoundingClientRect();
        if (Math.min(g.right, p.right) - Math.max(g.left, p.left) > 0.5 && Math.min(g.bottom, p.bottom) - Math.max(g.top, p.top) > 0.5) out.push(`${li.innerText.slice(0, 20)}: 曲名と ▶ が重なる`);
        if (g.right > sr.right + 0.5 || p.right > sr.right + 0.5) out.push("窓の外に出る");
        if (g.height < 44 || p.width < 44 || p.height < 44) out.push("44より小さい");
        const t = li.querySelector(".ss-t"); if (t.scrollWidth > t.clientWidth + 1) out.push("曲名がはみ出る");
      }
      return out;
    });
    expect(bad, `${where}: 長い曲名`).toEqual([]);
    const vis2 = await page.evaluate(() => [...document.querySelectorAll("#search-sheet .sheet-songs li")].filter((l) => { const r = l.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }).length);
    if (phone) expect(vis2, `${where}: 長い曲名でも、スクロールせずに見える結果`).toBeGreaterThanOrEqual(1);
    expect(await page.evaluate(() => { const s = document.getElementById("search-sheet"); return s.scrollHeight <= s.clientHeight + 1 || getComputedStyle(s).overflowY === "auto"; }), `${where}: 入りきらないときは窓の中をスクロールできる`).toBe(true);
    // かけている間（スマホは下にプレーヤー）も、窓とプレーヤーは重ならない
    await inp.fill("rock and roll");
    await expect.poll(async () => (await songs(page)).length, { timeout: 10_000 }).toBeGreaterThanOrEqual(2);
    await tapLoc(page, testInfo, page.locator("#search-sheet .sheet-songs .ss-play").first());
    await expect(page.locator("#ss-dock")).toBeVisible();
    const ov = await page.evaluate(() => { const a = document.getElementById("search-sheet").getBoundingClientRect(), b = document.getElementById("ss-dock").getBoundingClientRect(); return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5; });
    if (phone) expect(ov, `${where}: 窓とプレーヤーが重なる`).toBe(false);
    // 出ていない物（小さいときだけの「×」）は見ない
    const btns = await page.evaluate(() => [...document.querySelectorAll("#ss-dock button")].filter((b) => b.getClientRects().length).map((b) => { const r = b.getBoundingClientRect(); return [b.textContent, r.width >= 44 && r.height >= 44 && r.bottom <= innerHeight + 0.5]; }));
    for (const [t, ok] of btns) expect(ok, `${where}: プレーヤーの「${t}」`).toBe(true);
    // 窓を閉じても小さくなって続く（指示書 122）。「×」で止める
    await page.locator("#search-sheet .sheet-close").click();
    await expect(page.locator("#ss-dock.mini")).toBeVisible({ timeout: 3000 });
    await tapLoc(page, testInfo, page.locator("#ss-dock .ss-x"));
    await expect(page.locator("#ss-dock")).toHaveCount(0, { timeout: 3000 });
  }
});

test("曲名にたまたま同じ言葉があっても、黒板にいない人を調べてリクエストへ進める（「Air」で「Family Affair」が出るとき）", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const calls = await mockDB(page);
  const inp = await OPEN["廊下"](page);
  await inp.fill("Air");
  await inp.press("Enter");
  await expect(page.locator("#search-sheet .sheet-songs li").first()).toBeVisible();
  const more = page.locator("#search-sheet .sheet-person");
  await expect(more).toHaveText("「Air」という名前の人を調べる");
  const r = await more.boundingBox();
  expect(r.height, "押せる大きさ").toBeGreaterThanOrEqual(testInfo.project.name === "スマホ" ? 44 : 30);
  const before = calls ? calls.wd : 0;
  await tapLoc(page, testInfo, more);
  await expect(page.locator("#search-sheet .sheet-msg")).toBeVisible();
  await expect(page.locator("#search-sheet .sheet-songs")).toHaveCount(0);
  if (calls) await expect.poll(() => calls.wd, { message: "人を調べに行く" }).toBeGreaterThan(before);
});
