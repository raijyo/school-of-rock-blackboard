// 指示書 120 の確認: 2人をつなぐ道。道は docs/data/graph.json の線だけで出す（docs/path.js）。曲は偽物の YouTube のプレーヤー（tests/fake-yt.js）
const fs = require("fs");
const path = require("path");
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const { mockDB } = require("./mock-db");
const { slowCPU } = require("./cpu-speed");

test.use({ trace: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (sessionStorage.getItem("tp120")) return;
      sessionStorage.setItem("tp120", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* よい */ }
  });
});
test.afterEach(async ({ page }, testInfo) => {
  await page.close().catch(() => {});
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const BEATLES = "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d";
const NIRVANA = "5b11f4ce-a62d-471e-81fc-a69a8278c7da";
const MOZART = "b972f589-fb0e-474e-b64a-803b0364fa75", MJ = "f27ec8db-af05-4f36-916e-3d57f91ecf5e";
const DOORS = "9efff43b-3b29-4082-824e-bc82f646f93d", BECK = "309c62ba-7a22-4277-9f67-4a162526d18a";
const AKB = "be547bca-8718-4762-bf1b-34a3bdb4938f", MCZ = "3862143a-a878-4176-88d5-a0cfae83cdf6";
const CHAN = "283f3d8b-f210-473e-9182-8b37c3e97984"; // 黒板の線が1本もない人
const useFakeYT = (page, cfg) => page.addInitScript((c) => { window.__fakeYT = c; }, cfg);
const playing = (page) => page.evaluate(() => (window.__fakeYTAll || []).filter((p) => p.state() === "playing").length);
const tap = (page, testInfo, loc) => (testInfo.project.name === "スマホ" ? loc.tap() : loc.click());
const st = (page) => page.evaluate(() => (window.PathView ? window.PathView._state() : null));
const ph = (a, b, k) => `index.html#/path/${a}/${b ? `${b}/${k || ""}` : ""}`;
async function openPath(page, a, b, k, jp) {
  await page.goto(ph(a, b, k).replace("#/path", jp ? "#/jp/path" : "#/path"));
  await expect(page.locator("#path")).toBeVisible({ timeout: 30_000 });
  if (b) await expect.poll(async () => ((await st(page)) || {}).b === b && page.locator("#path .path-step").count(), { timeout: 15_000 }).toBeGreaterThan(0);
}
// 元のデータ（graph.json）の線。向きのある影響の線は「s が t に影響を与えた」
function rawEdges() {
  const g = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "graph.json"), "utf8"));
  const ids = g.nodes.map((n) => n.id);
  return { g, ids, edges: g.edges.map((r) => ({ s: ids[r[0]], t: ids[r[1]], type: g.edge_types[r[2]], w: r[3] })) };
}

test("2人をつなぐ道（120）: 黒板の人の欄の「だれかとつなぐ」→ 相手を探して選ぶと道が出る。住所で開き直しても同じ道。人を押すと黒板へ、「道に戻る」で帰れる", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await useFakeYT(page, { dur: 600 });
  await mockDB(page);
  await page.goto(`index.html#/room/rock/`);
  await expect(page.locator("#search-input")).toBeVisible({ timeout: 30_000 });
  await page.evaluate((id) => window.__board.select(id), BEATLES);
  if (testInfo.project.name === "スマホ") await page.locator("#panel-more").click();
  // 今のボタンの並びは変えず、最後に足す
  const order = await page.evaluate(() => [...document.querySelectorAll("#panel .listen > *")].map((e) => e.className));
  expect(order[order.length - 1]).toContain("path-btn");
  await tap(page, testInfo, page.locator("#panel .path-btn"));
  const inp = page.locator("#path .path-pick input");
  await expect(inp).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("#path .path-random")).toBeVisible();
  await inp.fill("nirvana");
  await tap(page, testInfo, page.locator("#path .path-cand", { hasText: "Nirvana" }).first());
  await expect(page.locator("#path .path-step").first()).toBeVisible({ timeout: 15_000 });
  const s1 = await st(page);
  expect(s1.ids[0]).toBe(BEATLES);
  expect(s1.ids[s1.ids.length - 1]).toBe(NIRVANA);
  expect(await page.evaluate(() => location.hash)).toBe(`#/path/${BEATLES}/${NIRVANA}/`);
  // 開き直しても同じ2人の同じ道
  await page.reload();
  await expect.poll(async () => ((await st(page)) || {}).ids, { timeout: 30_000 }).toEqual(s1.ids);
  // 人を押すと、その人の黒板へ。「← 道に戻る」で同じ道へ
  await tap(page, testInfo, page.locator("#path .path-who").last());
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 15_000 });
  expect(await page.evaluate(() => location.hash)).toContain(NIRVANA);
  await expect(page.locator("#path-return")).toBeVisible();
  await tap(page, testInfo, page.locator("#path-return"));
  await expect.poll(() => page.evaluate(() => location.hash)).toBe(`#/path/${BEATLES}/${NIRVANA}/`);
  await expect(page.locator("#path .path-step")).toHaveCount(s1.ids.length, { timeout: 15_000 });
  // おまかせ: 道のある人が選ばれる
  await tap(page, testInfo, page.locator("#path .path-change"));
  await tap(page, testInfo, page.locator("#path .path-random"));
  await expect.poll(async () => ((await st(page)) || {}).n, { timeout: 15_000 }).toBeGreaterThan(0);
  // 道がない2人は、その旨を1文で出す
  await page.goto(ph(BEATLES, CHAN));
  await expect(page.locator("#path .path-msg")).toHaveText("この2人をつなぐ道は、黒板の線からは見つかりませんでした。", { timeout: 15_000 });
});

test("2人をつなぐ道（120）: 同じ長さの道がいくつもあるときは「別の道」で3つまで出る。日本の学校でも使える", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await mockDB(page);
  await openPath(page, DOORS, BECK);
  const s0 = await st(page);
  expect(s0.ids.length, "7人の道").toBe(7);
  if (s0.n > 1) {
    await tap(page, testInfo, page.locator("#path .path-next"));
    await expect.poll(async () => ((await st(page)) || {}).k, { timeout: 10_000 }).toBe(1);
    const s1 = await st(page);
    expect(s1.ids, "別の道は違う道").not.toEqual(s0.ids);
    expect(s1.n).toBeLessThanOrEqual(3);
  }
  // 日本の学校
  await openPath(page, AKB, MCZ, 0, true);
  const j = await st(page);
  expect(j.ids[0]).toBe(AKB);
  expect(j.ids[j.ids.length - 1]).toBe(MCZ);
  expect(await page.evaluate(() => location.hash)).toMatch(/^#\/jp\/path\//);
  await tap(page, testInfo, page.locator("#path .path-who").nth(1));
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 15_000 }).toMatch(/^#\/jp\/room\//);
  await tap(page, testInfo, page.locator("#path-return"));
  await expect.poll(() => page.evaluate(() => location.hash)).toMatch(/^#\/jp\/path\//);
});

test("2人をつなぐ道（120）: 影響の向きが、線のデータと10組で合っている", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "データの確かめは1回");
  test.setTimeout(120_000);
  await mockDB(page);
  const { edges } = rawEdges();
  const infl = new Set(edges.filter((e) => e.type === "influence").map((e) => `${e.s}>${e.t}`));
  const pairs = [[BEATLES, NIRVANA], [DOORS, BECK], [MOZART, MJ], [BEATLES, MJ], [NIRVANA, MOZART], [MJ, DOORS], [BECK, BEATLES], ["06fb1c8b-566e-4cb2-985b-b467c90781d4", NIRVANA], [MJ, "06fb1c8b-566e-4cb2-985b-b467c90781d4"], [DOORS, MOZART]];
  let checked = 0;
  for (const [a, b] of pairs) {
    await openPath(page, a, b);
    const s = await st(page);
    const texts = await page.locator("#path .path-link").allTextContents();
    expect(texts.length).toBe(s.ids.length - 1);
    texts.forEach((t, i) => {
      const up = s.ids[i], down = s.ids[i + 1];
      if (/影響を与えた/.test(t)) { expect(infl.has(`${up}>${down}`), `${up} が ${down} に影響`).toBe(true); checked++; }
      if (/影響を受けた/.test(t)) { expect(infl.has(`${down}>${up}`), `${down} が ${up} に影響`).toBe(true); checked++; }
    });
  }
  console.log(`PATH120 向きを確かめた影響の線: ${checked}本（10組）`);
  expect(checked).toBeGreaterThanOrEqual(10);
});

test("2人をつなぐ道（120）: 「順に聴く」で3人以上が続けてかかり、かけられない曲は飛ぶ。かかっている人が光り、ページを移らない", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await useFakeYT(page, { dur: 600 });
  await mockDB(page);
  await openPath(page, MOZART, MJ);
  await expect.poll(() => page.locator("#path .path-play").count(), { timeout: 15_000 }).toBeGreaterThanOrEqual(3);
  const n = await page.locator("#path .path-play").count();
  await expect.poll(async () => ((await st(page)) || {}).vids.length, { timeout: 10_000 }).toBe(n);
  const vids = (await st(page)).vids;
  console.log(`PATH120 順に聴く: ${(await st(page)).ids.length}人の道で、曲のある人 ${vids.length}人`);
  // 2番目に曲のある人の曲は、動画の側の理由でかからない（112: 飛ばして覚える）
  await page.evaluate((v) => { window.__fakeYT.bad = [v]; window.__fakeYT.codes = { [v]: 150 }; }, vids[1]);
  const hash = await page.evaluate(() => location.hash);
  const order = await page.evaluate(() => [...document.querySelectorAll("#path .path-step")].filter((li) => li.querySelector(".path-play")).map((li) => li.dataset.id));
  await tap(page, testInfo, page.locator("#path .path-all"));
  await expect.poll(() => playing(page), { timeout: 15_000 }).toBe(1);
  await expect(page.locator("#path .path-step.on")).toHaveCount(1);
  expect(await page.locator("#path .path-step.on").getAttribute("data-id"), "かかっている人が光る").toBe(order[0]);
  // 曲が終わると次の人へ。かからない曲は飛ばす。最後で止まる
  await page.evaluate(() => { window.__officeSpeed = 600; });
  await expect.poll(async () => (await page.evaluate(() => window.RoomPlayer._state().state)), { timeout: 20_000 }).toBe("done");
  const loads = await page.evaluate(() => window.__fakeYTLoads.slice());
  expect(loads, "端から1人1曲ずつ").toEqual(vids);
  expect(vids.length - 1, "かかった曲（かからない1曲を除く）").toBeGreaterThanOrEqual(3);
  expect(await page.evaluate((v) => window.ytMemo.blocked(v), vids[1]), "かからない曲を覚える").toBe(true);
  await expect(page.locator("#rp-dock .rp-msg")).toHaveText("道の最後の人まで、かけ終わりました");
  expect(await page.evaluate(() => location.hash), "ページは移らない").toBe(hash);
  await page.evaluate(() => { window.__officeSpeed = 1; });
});

test("2人をつなぐ道（120）: CPU を4倍遅くしても、道を出すまで0.5秒以内", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await mockDB(page);
  await openPath(page, BEATLES, NIRVANA);
  const cpu = await slowCPU(page, "道を出す");
  const times = [];
  for (const [a, b] of [[DOORS, BECK], [MOZART, MJ], [BEATLES, MJ]]) {
    const ms = await page.evaluate(([a, b]) => new Promise((done) => {
      document.getElementById("path").replaceChildren(); // 前の道が残っていると、すぐ出たように見えるため
      const t0 = performance.now();
      location.hash = `#/path/${a}/${b}/`;
      const f = () => { const s = window.PathView && window.PathView._state(); if (s && s.ids[s.ids.length - 1] === b && document.querySelector("#path .path-step")) done(performance.now() - t0); else requestAnimationFrame(f); };
      requestAnimationFrame(f);
    }), [a, b]);
    times.push(Math.round(ms));
  }
  await cpu.set(1);
  cpu.line(`道を出すまで ${times.join("・")}ms`);
  console.log(`PATH120 CPU×${cpu.rate}: 道を出すまで ${times.join("・")}ms`);
  for (const t of times) expect(t).toBeLessThanOrEqual(500);
});

test("2人をつなぐ道（120）: 200組を無作為に選んで、道が出た割合と長さの内訳（世界と日本の学校）", async ({}, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "データだけの確かめは1回");
  global.window = global.window || {};
  // 画面を使わない、道の探し方だけ（docs/path.js）
  const code = fs.readFileSync(path.join(__dirname, "..", "docs", "path.js"), "utf8");
  const sandbox = { window: {}, document: { createElement: () => ({}) } };
  new Function("window", "document", code)(sandbox.window, sandbox.document);
  const P = sandbox.window.PathView;
  const { g, edges } = rawEdges();
  const nodes = g.nodes.filter((n) => !n.music_only);
  const jp = new Set(nodes.filter((n) => n.jp).map((n) => n.id));
  const linked = new Set(edges.filter((e) => jp.has(e.s) && jp.has(e.t)).flatMap((e) => [e.s, e.t]));
  const schools = { 世界: new Set(nodes.filter((n) => !n.jp || n.abroad).map((n) => n.id)), 日本: new Set(nodes.filter((n) => n.jp && (!n.abroad || linked.has(n.id) || n.asked)).map((n) => n.id)) };
  let seed = 120;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (const [name, set] of Object.entries(schools)) {
    const adj = new Map([...set].map((id) => [id, []]));
    for (const e of edges) if (set.has(e.s) && set.has(e.t)) { adj.get(e.s).push({ to: e.t, e }); adj.get(e.t).push({ to: e.s, e }); }
    const arr = [...set], lens = {}, tiers = [0, 0, 0];
    let found = 0;
    for (let i = 0; i < 200; i++) {
      const a = arr[Math.floor(rnd() * arr.length)];
      let b = a;
      while (b === a) b = arr[Math.floor(rnd() * arr.length)];
      const r = P.find(adj, a, b, {});
      if (!r.paths.length) continue;
      found++; tiers[r.tier]++;
      const k = r.len + 1;
      lens[k] = (lens[k] || 0) + 1;
    }
    console.log(`PATH120 ${name}の学校: 200組のうち道が出た ${found}組。人数の内訳 ${Object.entries(lens).map(([k, v]) => `${k}人:${v}`).join(" ")}。影響だけ ${tiers[0]}、メンバー・共演も ${tiers[1]}、音が近いも ${tiers[2]}`);
    expect(found, `${name}の学校で道が出た組`).toBeGreaterThan(100);
  }
});
