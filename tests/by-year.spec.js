// 指示書 124 の確認: 年を選んでその年の音楽を聴く。#/year/<年>（日本の学校は #/jp/year/<年>）
// 1950年から今年まで全部の年がエラーなく開く・何もない年の文・10年ごとの数・帯を速く送っても1回0.1秒以内（CPU を4倍遅く）・
// 「順に聴く」で続けてかかり、かけられない曲は飛ぶ・人を押して黒板へ行き「戻る」で同じ年・入口（廊下のメニューと黒板の年の目もり）・日本の学校
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const { mockDB } = require("./mock-db");
const { slowCPU } = require("./cpu-speed");

test.use({ trace: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (r) => r.abort());
  await page.addInitScript(() => {
    try {
      if (sessionStorage.getItem("by124")) return;
      sessionStorage.setItem("by124", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music", "tour"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({ page }, testInfo) => {
  await page.close().catch(() => {});
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const useFakeYT = (page, cfg) => page.addInitScript((c) => { window.__fakeYT = c; }, cfg);
const playing = (page) => page.evaluate(() => (window.__fakeYTAll || []).filter((p) => p.state() === "playing").length);
const yst = (page) => page.evaluate(() => window.YearView && window.YearView._state());
const tap = (page, testInfo, loc) => (testInfo.project.name === "スマホ" ? loc.tap() : loc.click());
async function openYear(page, y, jp) {
  await page.goto(`index.html#${jp ? "/jp" : ""}/year/${y}`);
  await expect(page.locator("#year .yr-title")).toHaveText(`${y}年`, { timeout: 40_000 });
}

test("その年の音楽（124）: 1950年から今年まで、どの年もエラーなく開く。何もない年は「この年の記録は、まだありません」。10年ごとの数", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "データの全部を見るのは1回");
  test.setTimeout(180_000);
  await mockDB(page);
  await openYear(page, 1971);
  const now = new Date().getFullYear();
  const res = await page.evaluate(async (now) => {
    const out = [];
    for (let y = 1950; y <= now; y++) {
      location.hash = `#/year/${y}`;
      for (let i = 0; i < 100 && window.YearView._state().y !== y; i++) await new Promise((r) => setTimeout(r, 20));
      const v = document.getElementById("year");
      out.push({ y, ok: window.YearView._state().y === y && document.querySelector("#year .yr-title").textContent === `${y}年`, empty: !!v.querySelector(".yr-empty"),
        songs: v.querySelectorAll(".yr-song").length, albums: v.querySelectorAll(".yr-album").length, people: v.querySelectorAll(".yr-who").length });
    }
    // 10年ごとの合計（全部の数。画面は「もっと見る」の前まで）
    const Y = window.YearView._index().Y, dec = {};
    for (const [y, b] of Y) { const d = `${Math.floor(y / 10) * 10}年代`; const x = dec[d] || (dec[d] = { songs: 0, albums: 0, people: 0 }); x.songs += b.songs.length; x.albums += b.albums.length; x.people += b.people.length; }
    return { out, dec };
  }, now);
  expect(res.out.filter((x) => !x.ok).map((x) => x.y), "開けなかった年").toEqual([]);
  for (const x of res.out) expect(x.empty, `${x.y}年: 何もないときだけ「まだありません」`).toBe(!x.songs && !x.albums && !x.people);
  const keys = Object.keys(res.dec).sort();
  console.log(`YEAR124 ${JSON.stringify(Object.fromEntries(keys.map((k) => [k, res.dec[k]])))}`);
  console.log(`YEAR124 何もない年: ${res.out.filter((x) => x.empty).map((x) => x.y).join("・") || "なし"}`);
});

test("その年の音楽（124）: CPU を4倍遅くしても、帯をすばやく送って1回の描き直しが0.1秒以内", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await mockDB(page);
  await openYear(page, 1965);
  const cpu = await slowCPU(page, "年を送る");
  const ms = [];
  for (let i = 0; i < 20; i++) {
    await page.locator("#year .yr-next").click();
    ms.push(+(await yst(page)).ms.toFixed(1));
  }
  // 帯の年を続けて押す
  for (const y of [1971, 1980, 1991, 2003, 1969]) {
    await page.locator(`#year .yr-strip button[data-y="${y}"]`).click();
    const s = await yst(page);
    expect(s.y).toBe(y);
    ms.push(+s.ms.toFixed(1));
  }
  await cpu.set(1);
  cpu.line(`年を変えて描き直す ${Math.max(...ms)}ms（いちばん長い回）`);
  console.log(`YEAR124 CPU×${cpu.rate}: 描き直し ${ms.join("・")}ms`);
  for (const t of ms) expect(t).toBeLessThanOrEqual(100);
  expect(await page.evaluate(() => location.hash), "住所も年に合う").toBe("#/year/1969");
});

test("その年の音楽（124）: 「順に聴く」で続けてかかり、かけられない曲は飛ぶ。最後の曲で止まり、次の年へは進まない", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await mockDB(page);
  await openYear(page, 1971);
  const vids = await page.evaluate(() => [...document.querySelectorAll("#year .yr-song")].map((li) => li.dataset.v).filter(Boolean));
  expect(vids.length, "1971年のかけられる曲").toBeGreaterThanOrEqual(3);
  // 2曲目はかけられない（150）、ほかは少しの長さ
  await page.evaluate((bad) => { window.__fakeYT = { dur: 5, bad: [bad], codes: { [bad]: 150 } }; }, vids[1]);
  await tap(page, testInfo, page.locator("#year .yr-all"));
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  expect(await page.evaluate(() => window.__fakeYTLoads[0])).toBe(vids[0]);
  await expect(page.locator("#year .yr-song.on")).toHaveCount(1);
  // 送って最後まで
  await page.evaluate(() => { window.__officeSpeed = 40; });
  await expect.poll(() => page.evaluate(() => window.RoomPlayer._state().state), { timeout: 60_000 }).toBe("done");
  const loads = await page.evaluate(() => window.__fakeYTLoads.slice());
  expect(loads[1], "かけられない曲のあとは次へ").toBe(vids[1]);
  expect(loads[2]).toBe(vids[2]);
  expect(loads[loads.length - 1], "最後の曲で止まる").toBe(vids[vids.length - 1]);
  await expect(page.locator("#rp-dock .rp-msg")).toHaveText("この年の曲の最後まで、かけ終わりました");
  expect((await yst(page)).y, "次の年へは進まない").toBe(1971);
  await page.evaluate(() => { window.__officeSpeed = 1; });
  // ほかの画面（このサイトについて）へ移ったら、年の画面は上に残らない（指示書 126 の作業で見つけた）
  await page.evaluate(() => { location.hash = "#/about"; });
  await expect(page.locator("#about")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("#year")).toBeHidden();
});

test("その年の音楽（124）: 人を押すとその人の黒板へ、「戻る」で同じ年へ。廊下のメニューと黒板の年の目もりから開く", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await mockDB(page);
  // 廊下のメニューから
  await page.goto("index.html#/");
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await page.locator("#school-menu-open").click();
  await page.locator("#school-year").click();
  await expect(page.locator("#year .yr-title")).toHaveText(`${new Date().getFullYear() - 50}年`, { timeout: 30_000 });
  // 年を変えて、人を押す
  await page.locator("#year .yr-strip button[data-y=\"1967\"]").click();
  const who = page.locator("#year .yr-who").first();
  const id = await who.getAttribute("data-id");
  await who.click();
  await expect.poll(() => page.evaluate(() => decodeURIComponent(location.hash)), { timeout: 20_000 }).toContain(id);
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 20_000 });
  await page.goBack();
  await expect(page.locator("#year .yr-title")).toHaveText("1967年", { timeout: 20_000 });
  // 「← 戻る」で、開く前の廊下へ
  await page.locator("#year .yr-back").click();
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 20_000 }).toBe("#/");
  // 黒板の年の目もり: 字の所を押すとその年。人の顔や名前の上では、今までどおりその人（年の画面は開かない）
  await page.goto("index.html#/room/rock/");
  await expect(page.locator("#ruler span[data-y]").first()).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1200);
  const findSpots = () => page.evaluate(() => {
    const v = document.getElementById("ruler").classList.contains("v"), out = { free: null, node: null };
    const R = document.getElementById("ruler").getBoundingClientRect();
    for (const e of document.querySelectorAll("#ruler span[data-y]")) {
      const r = e.getBoundingClientRect(), mx = (r.left + r.right) / 2, my = (r.top + r.bottom) / 2;
      if (v ? r.top < 120 || r.bottom > innerHeight - 160 : r.left < 80 || r.right > innerWidth - 80) continue;
      // 字の近く（上下・左右 20px まで）で、人のいない点を探す
      const pts = [[mx, my]];
      for (let d = -20; d <= 20; d += 5) for (let q = 0; q <= 1; q += 0.25) pts.push(v ? [R.left + (R.right - R.left) * q, my + d] : [mx + d, R.top + (R.bottom - R.top) * q]);
      for (const [x, cy] of pts) {
        if (x <= R.left || x >= R.right || cy <= R.top || cy >= R.bottom) continue;
        const kind = (px, py) => { const t = document.elementFromPoint(px, py), gp = t && t.closest && t.closest("#board g"); return gp && gp.querySelector(":scope > rect.hit") ? "node" : t && t.matches && t.matches("#board, #board rect.band") ? "free" : "other"; };
        let k = kind(x, cy);
        // 指で押すと近くの人に吸い寄せられるので、まわり 24px にも人がいない点だけを「人のいない所」にする
        if (k === "free") for (const [dx, dy] of [[-24, 0], [24, 0], [0, -24], [0, 24], [-17, -17], [17, 17], [-17, 17], [17, -17]]) if (kind(x + dx, cy + dy) === "node") k = null;
        if (k === "other") k = null;
        if (k && !out[k]) out[k] = { y: +e.dataset.y, x, cy };
      }
    }
    return out;
  });
  let spots = await findSpots();
  if (spots.node) {
    const h0 = await page.evaluate(() => location.hash);
    if (testInfo.project.name === "スマホ") await page.touchscreen.tap(spots.node.x, spots.node.cy); else await page.mouse.click(spots.node.x, spots.node.cy);
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => location.hash), "人の上は今までどおり").not.toMatch(/\/year\//);
    if (await page.evaluate((h) => location.hash !== h, h0)) await page.goto("index.html#/room/rock/");
    await page.waitForTimeout(1200);
    spots = await findSpots();
  }
  // 人の多い教室では字のまわりが人で埋まることがあるので、見つかるまで教室を変える
  for (const room of ["reggae", "classical", "jazz", "blues"]) {
    if (spots.free) break;
    await page.goto(`index.html#/room/${room}/`);
    await page.waitForTimeout(2000);
    spots = await findSpots();
  }
  const sp = spots.free;
  expect(sp, "人のいない所にある年の字").toBeTruthy();
  if (testInfo.project.name === "スマホ") await page.touchscreen.tap(sp.x, sp.cy); else await page.mouse.click(sp.x, sp.cy);
  await expect(page.locator("#year .yr-title")).toHaveText(`${sp.y}年`, { timeout: 20_000 });
});

test("その年の音楽（124）: 日本の学校でも使え、日本の学校の人だけが出る", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await mockDB(page);
  await openYear(page, 1985, true);
  const ids = await page.evaluate(() => [...document.querySelectorAll("#year .yr-who")].map((w) => w.dataset.id));
  expect(ids.length, "日本の学校の1985年に始めた人").toBeGreaterThan(0);
  const G = JSON.parse(require("fs").readFileSync(require("path").join(__dirname, "..", "docs", "data", "graph.json"), "utf8"));
  const jpOf = new Map(G.nodes.map((n) => [n.id, !!n.jp]));
  expect(ids.filter((id) => !jpOf.get(id)), "日本の人でない人").toEqual([]);
  await page.locator("#year .yr-who").first().click();
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 20_000 }).toMatch(/^#\/jp\/room\//);
  await page.goBack();
  await expect(page.locator("#year .yr-title")).toHaveText("1985年", { timeout: 20_000 });
  expect(await page.evaluate(() => location.hash)).toBe("#/jp/year/1985");
});
