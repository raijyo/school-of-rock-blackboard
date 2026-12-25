// 音楽室（指示書 010）の確認。スマホ（360×740・タッチ）と PC（1280×800・マウス）で動かす
// 名手の楽器の印（inst）は、main に入れたあと Actions がデータを作り直すまで graph.json にない。
// そこで、data/canon_players.csv の名前で inst を手で付けた「試しのデータ」を graph.json の代わりに返して確かめる。
// 試しのデータでは、楽器ごとに30人を超えるよう、足りない分を有名な人で埋める（本当の名手ではない。画面の確認だけに使う）
const { test, expect } = require("@playwright/test");
const { enterByMap } = require("./school-helpers");
const fs = require("fs");
const path = require("path");

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("music.test")) { localStorage.clear(); sessionStorage.setItem("music.test", "1"); }
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* 使えなくてもよい */ }
  });
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

async function shot(page, testInfo, name) {
  const dir = path.join(__dirname, "screens", testInfo.project.name);
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `${name}.png`), scale: "css" });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}
const scene = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene);
const ROOT = path.join(__dirname, "..");
const graph = require("./graph-data").loadGraph(); // 形 2 でも元の形でも読める（指示書 004）
const INSTS = ["guitar", "bass", "drums", "keys", "vocal", "wind"];
const norm = (s) => (s || "").normalize("NFKC").toLowerCase().trim().replace(/^the\s+/, "").replace(/&/g, "and").replace(/[\s\-‐・･.'’!,]/g, "");

// 試しのデータ: CSV の名前に合う人に inst を付け、足りない楽器は有名な人で30人を超えるまで埋める。
// さらに、音楽室のためだけに集めた人（music_only）と線を1つずつ足し、学校に出ないことを確かめる
function trialGraph() {
  const g = JSON.parse(JSON.stringify(graph));
  const rows = fs.readFileSync(path.join(ROOT, "data", "canon_players.csv"), "utf8").trim().split("\n").slice(1);
  const want = new Map();
  for (const line of rows) {
    const name = line.startsWith('"') ? line.slice(1, line.indexOf('"', 1)) : line.split(",")[0];
    const inst = (line.startsWith('"') ? line.slice(line.indexOf('"', 1) + 2) : line.slice(name.length + 1)).split(",")[0];
    if (!want.has(norm(name))) want.set(norm(name), new Set());
    want.get(norm(name)).add(inst);
  }
  const real = new Map();
  for (const n of g.nodes) {
    const w = want.get(norm(n.name)) || want.get(norm(n.ja));
    if (w) { n.inst = INSTS.filter((i) => w.has(i)); real.set(n.id, n.inst.slice()); }
  }
  const people = g.nodes.filter((n) => n.human && !n.inst && n.since).sort((a, b) => (b.pop || 0) - (a.pop || 0));
  let k = 0;
  for (const i of INSTS) {
    while (g.nodes.filter((n) => (n.inst || []).includes(i)).length < 32) { const p = people[k++]; p.inst = [i]; }
  }
  const any = g.nodes.find((n) => n.inst && n.inst.includes("guitar"));
  g.nodes.push({ id: "trial-music-only", name: "Trial Music Only", genres: ["jazz"], human: true, since: 1960, year: 1940, rooms: ["jazz"], deg: 1, inst: ["guitar"], music_only: 1 });
  g.edges.push({ s: any.id, t: "trial-music-only", type: "influence", w: 0.8, dir: 1, src: [], music_only: 1 });
  return { g, real };
}
const trial = trialGraph();
async function useTrial(page) {
  await page.route("**/data/graph.json*", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(trial.g) }));
}

test("音楽室（010）: 廊下の案内図から入り、楽器を押すと名手の年表が開き、楽器を切り替えられる", async ({ page }, testInfo) => {
  await useTrial(page);
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await enterByMap(page, page.locator('.school-map .map-room.special[data-special="music"]'));
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 20_000 }).toBe("#/music/");
  await expect(page.locator("#music")).toBeVisible();
  await expect(page.locator("#music .music-spot")).toHaveCount(6);
  await expect(page.locator("#music .music-btn")).toHaveCount(6);
  await expect(page.locator("#music .music-btn.wait")).toHaveCount(0);
  await expect(page.locator("#music .music-person").first()).toBeVisible();
  await page.waitForTimeout(500);
  // 楽器の名札どうしが重ならない
  const plates = await page.locator("#music .music-plate").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; }));
  for (let i = 0; i < plates.length; i++) for (let j = i + 1; j < plates.length; j++) {
    const [a, b] = [plates[i], plates[j]];
    expect(a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3], `名札 ${i} と ${j} が重なる`).toBe(false);
  }
  await shot(page, testInfo, "010_音楽室");
  // 6つの楽器それぞれに30人以上（試しのデータ）
  await page.locator('#music .music-spot[data-inst="guitar"]').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toMatch(/^#\/music\/guitar\//);
  await expect(page.locator("#classroom")).toBeVisible();
  await expect(page.locator("#room-title")).toHaveText(testInfo.project.name === "スマホ" ? "ギターの名手" : "音楽室: ギターの名手");
  await expect(page.locator("#music-bar .music-inst-chip")).toHaveCount(6);
  await expect(page.locator("#nodes .node").first()).toBeVisible();
  await page.waitForTimeout(800);
  await shot(page, testInfo, "010_ギターの年表");
  const info = await page.evaluate(() => window.__board.info());
  expect(info.edition).toBe("music");
  for (const [id, c] of info.rooms) expect(c, `${id} の人数`).toBeGreaterThanOrEqual(30);
  console.log(`MUSIC rooms ${JSON.stringify(info.rooms)} via ${info.via} edges ${info.edges}`);
  // 楽器の切り替え
  await page.locator('#music-bar .music-inst-chip[data-inst="bass"]').click();
  await expect.poll(() => page.evaluate(() => location.hash)).toMatch(/^#\/music\/bass\//);
  await expect(page.locator("#room-title")).toHaveText(testInfo.project.name === "スマホ" ? "ベースの名手" : "音楽室: ベースの名手");
  // ジャンルで絞る
  await page.selectOption("#music-genre", "jazz");
  await expect.poll(() => page.evaluate(() => window.__board.info().nodes)).toBeLessThan(info.nodes);
  await page.waitForTimeout(600);
  await shot(page, testInfo, "010_ベース_ジャズ");
  await page.selectOption("#music-genre", "");
  // 戻ると音楽室、もう一度戻ると廊下の音楽室のドアの前
  await page.locator("#to-hallway").click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe("#/music/");
  await page.locator("#music .music-back").click();
  await expect.poll(() => scene(page), { timeout: 20_000 }).toBe("corridor");
});

test("音楽室（010）: 決まった9人が正しい楽器に出る（試しのデータ）。解説に楽器と在籍したバンド", async ({ page }, testInfo) => {
  await useTrial(page);
  await page.goto("index.html#/music/guitar/");
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  const must = [["Jimi Hendrix", "guitar"], ["B. B. King", "guitar"], ["Django Reinhardt", "guitar"], ["James Jamerson", "bass"], ["Jaco Pastorius", "bass"],
    ["John Bonham", "drums"], ["Buddy Rich", "drums"], ["Miles Davis", "wind"], ["John Coltrane", "wind"]];
  const missing = [];
  for (const [name, inst] of must) {
    const rooms = await page.evaluate((n) => window.__board.roomsOf(n), name);
    if (!rooms) { missing.push(name); continue; } // 今の graph.json にまだいない人（Actions で集める）
    expect(rooms, name).toContain(inst);
  }
  console.log(`MUSIC must-missing ${JSON.stringify(missing)}`);
  // 学校のデータにいる人は、全員そろっていること（いない人は Actions のデータ作り直しで入る）
  for (const n of missing) expect(graph.nodes.some((x) => x.name === n), `${n} は今の graph.json にいない`).toBe(false);
  // ジミ・ヘンドリックスを選ぶと、楽器・ジャンル・在籍したバンド
  const jimi = graph.nodes.find((n) => n.name === "Jimi Hendrix");
  await page.goto(`index.html#/music/guitar/${encodeURIComponent(jimi.id)}`);
  await expect(page.locator(`#nodes .node[data-id="${jimi.id}"]`)).toBeVisible({ timeout: 20_000 });
  await page.evaluate((id) => window.__board.select(id), jimi.id);
  await expect(page.locator("#panel")).toBeVisible();
  if (testInfo.project.name === "スマホ") await page.locator("#panel-more").click();
  await expect(page.locator("#panel .music-info")).toContainText("楽器: ギター");
  await expect(page.locator("#panel .music-info")).toContainText("在籍したバンド");
  await page.waitForTimeout(400);
  await shot(page, testInfo, "010_解説");
});

test("音楽室（010）: 音楽室のためだけの人と線は、世界と日本の学校に出ない（人数とつながりの数が前と同じ）", async ({ page }) => {
  await useTrial(page);
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  const world = await page.evaluate(() => window.__board.info());
  expect(world.edition).toBe("world");
  // 今の graph.json にも音楽室だけの人と線（music_only）があるので、それを除いた数と比べる
  const school = { nodes: graph.nodes.filter((n) => !n.music_only), edges: graph.edges.filter((e) => !e.music_only) };
  expect(world.nodes).toBe(school.nodes.length);
  expect(world.edges).toBe(school.edges.length);
  expect(world.rooms).toEqual(graph.rooms.map((r) => [r.id, r.count]));
  // 日本の学校も、試しのデータなしのときと同じ
  await page.goto("index.html#/jp/");
  await expect.poll(() => page.evaluate(() => window.__board.info().edition), { timeout: 30_000 }).toBe("jp");
  const jp = await page.evaluate(() => window.__board.info());
  const ids = new Set(school.nodes.filter((n) => n.jp).map((n) => n.id));
  const edges = school.edges.filter((e) => ids.has(e.s) && ids.has(e.t));
<<<<<<< HEAD
  const used = new Set(edges.flatMap((e) => [e.s, e.t]));
  // 日本の学校の先生（指示書 036）は、日本の人とのつながりがなくても入る
  const tjp = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "teachers.json"), "utf8")).jp || {};
  for (const id of Object.values(tjp)) if (ids.has(id)) used.add(id);
=======
  // リクエストされた人（asked）は、線がなくても入る（指示書 015）
  const used = new Set([...edges.flatMap((e) => [e.s, e.t]), ...school.nodes.filter((n) => n.jp && n.asked).map((n) => n.id)]);
>>>>>>> origin/main
  expect(jp.edges).toBe(edges.length);
  expect(jp.nodes).toBe(used.size);
  // 音楽室には、その人が出る
  await page.goto("index.html#/music/guitar/trial-music-only");
  await expect(page.locator('#nodes .node[data-id="trial-music-only"]')).toBeVisible({ timeout: 20_000 });
});

test("音楽室（010）: データを作り直す前（inst がない）は、楽器が「準備中」になりエラーが出ない", async ({ page }, testInfo) => {
  const plain = JSON.parse(JSON.stringify(graph));
  for (const n of plain.nodes) delete n.inst;
  await page.route("**/data/graph.json*", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(plain) }));
  await page.goto("index.html#/music/");
  await expect(page.locator("#music")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#music .music-btn.wait")).toHaveCount(6);
  await expect(page.locator("#music .music-spot.wait")).toHaveCount(6);
  await page.locator('#music .music-btn[data-inst="drums"]').click();
  await expect(page.locator("#music-notice")).toContainText("準備中");
  await page.goto("index.html#/music/guitar/");
  await expect(page.locator("#music")).toBeVisible();
  await expect(page.locator("#music-notice")).toContainText("ギターの名手は、まだデータがありません");
  await expect(page.locator("#classroom")).toBeHidden();
  await shot(page, testInfo, "010_準備中");
});
