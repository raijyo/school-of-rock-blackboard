// 指示書 092 の確認: 深い解説を並べた「図書室」。スマホ（360×740・タッチ）と PC（1280×800・マウス）で動かす
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const { enterByMap } = require("./school-helpers");
const fs = require("fs");
const path = require("path");

const INDEX = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "stories", "index.json"), "utf8")).people;
const KEYS = Object.keys(INDEX).filter((k) => INDEX[k] && INDEX[k].title);

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("lib.test")) { localStorage.clear(); sessionStorage.setItem("lib.test", "1"); }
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
const lib = (page) => page.evaluate(() => window.Library && window.Library._state());
async function openLib(page, hash = "#/library/") {
  await page.goto(`index.html${hash}`);
  await expect(page.locator("#library")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#library .lib-book").first()).toBeAttached({ timeout: 20_000 });
}

test("図書室（092）: 索引にある人が全員、世界と日本を合わせて、どこかの棚に1回だけ出る", async ({ page }, testInfo) => {
  await openLib(page, "#/library/");
  const w = await lib(page);
  await shot(page, testInfo, "092_図書室");
  await openLib(page, "#/jp/library/");
  const j = await lib(page);
  await shot(page, testInfo, "092_図書室_日本");
  const all = [...w.shelves, ...j.shelves].flatMap((s) => s.keys);
  console.log(`LIB092 世界 ${w.shelves.length}段 ${w.shelves.reduce((n, s) => n + s.keys.length, 0)}冊 / 日本 ${j.shelves.length}段 ${j.shelves.reduce((n, s) => n + s.keys.length, 0)}冊 / 索引 ${KEYS.length}人`);
  const count = new Map();
  for (const k of all) count.set(k, (count.get(k) || 0) + 1);
  expect(KEYS.filter((k) => !count.has(k)), "棚にいない人").toEqual([]);
  expect([...count].filter(([, n]) => n > 1).map(([k]) => k), "2回出る人").toEqual([]);
  expect(all.filter((k) => !KEYS.includes(k)), "索引にない本").toEqual([]);
  // 平置きの表紙（指示書 099）: 指で押せる大きさで、顔写真か頭の1文字・名前・題がある
  const bad = await page.evaluate(() => [...document.querySelectorAll("#library .lib-book")].filter((b) => { const r = b.getBoundingClientRect(); return r.width < 44 || r.height < 44 || !b.querySelector(".lib-face") || !b.querySelector(".lib-bname").textContent || !b.querySelector(".lib-btitle").textContent; }).length);
  expect(bad, "小さい・中身の足りない表紙").toBe(0);
});

test("図書室（092）: 廊下のドア・全体マップ・住所の3つから入れて、戻ると図書室のドアの前に立つ", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  // 全体マップから
  await enterByMap(page, page.locator('.school-map .map-room.special[data-special="library"]'));
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 20_000 }).toBe("#/library/");
  await expect(page.locator("#library")).toBeVisible();
  const atDoor = async () => {
    await expect.poll(() => scene(page), { timeout: 15_000 }).toBe("corridor");
    const d = await page.evaluate(() => window.School._debug());
    const sp = d.specials.find((x) => x.id === "library");
    return Math.abs(d.me.x - sp.x);
  };
  await page.locator("#library .lib-back").click();
  expect(await atDoor(), "図書室のドアの前").toBeLessThan(40);
  // 廊下のドアの名札から
  const d = await page.evaluate(() => window.School._debug());
  const sp = d.specials.find((x) => x.id === "library");
  await page.evaluate((x) => window.School._look(x), sp.x);
  await page.waitForTimeout(300);
  await shot(page, testInfo, "092_廊下のドア");
  await page.locator('.plate-label.special[data-special="library"]').click();
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 20_000 }).toBe("#/library/");
  await page.locator("#library .lib-back").click();
  expect(await atDoor()).toBeLessThan(40);
  // 住所の直接指定から（日本の学校も）
  await openLib(page, "#/jp/library/");
  expect((await lib(page)).ed).toBe("jp");
  await page.locator("#library .lib-back").click();
  await expect.poll(() => page.evaluate(() => location.hash), { timeout: 15_000 }).toBe("#/jp/");
  expect(await atDoor()).toBeLessThan(40);
});

test("図書室（092）: 本を選んで読み、閉じると同じ棚の同じ所に戻る。読んだ印が付き、再読み込みしても残る", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await openLib(page);
  const s = await lib(page);
  // 本がいちばん多い段の、まん中あたりの1冊
  const i = s.shelves.reduce((b, x, k) => (x.keys.length > s.shelves[b].keys.length ? k : b), 0);
  const key = s.shelves[i].keys[Math.floor(s.shelves[i].keys.length / 2)];
  const book = page.locator(`#library .lib-book[data-k="${key}"]`);
  await book.scrollIntoViewIfNeeded();
  await book.click();
  await expect(page.locator("#library .lib-cover")).toBeVisible();
  await expect(page.locator("#library .lib-ctitle")).toHaveText(INDEX[key].title);
  await shot(page, testInfo, "092_表紙");
  // 表紙は画面の中に収まり、中の物が重ならない
  const cv = await page.evaluate(() => {
    const c = document.querySelector("#library .lib-card").getBoundingClientRect();
    const parts = [...document.querySelectorAll("#library .lib-card > :not(.lib-x):not(.lib-who), #library .lib-card .lib-who > *, #library .lib-card .lib-x")].map((e) => { const r = e.getBoundingClientRect(); return { c: e.className, x: r.left, y: r.top, r: r.right, b: r.bottom }; });
    const over = [];
    for (let a = 0; a < parts.length; a++) for (let b = a + 1; b < parts.length; b++) { const p = parts[a], q = parts[b]; if (p.x < q.r - 1 && q.x < p.r - 1 && p.y < q.b - 1 && q.y < p.b - 1) over.push(`${p.c}|${q.c}`); }
    return { inside: c.left >= 0 && c.top >= 0 && c.right <= innerWidth && c.bottom <= innerHeight, over };
  });
  expect(cv.inside, "表紙は画面の中").toBe(true);
  expect(cv.over, "表紙の中で重なる物").toEqual([]);
  await page.locator("#library .lib-read").click();
  await expect.poll(() => page.evaluate(() => decodeURIComponent(location.hash))).toBe(`#/deep/${key}`);
  await expect(page.locator("#deep")).toBeVisible();
  await expect(page.locator("#deep .deep-article")).not.toContainText("読み込み中", { timeout: 15_000 });
  // 最後まで送ると「読んだ」になる
  await page.evaluate(() => { const sc = document.querySelector("#deep .deep-scroll"); sc.scrollTop = sc.scrollHeight; sc.dispatchEvent(new Event("scroll")); });
  await page.waitForTimeout(800);
  await expect.poll(() => page.evaluate(() => { try { const v = JSON.parse(localStorage.getItem("school.read") || "{}"); return Object.values(v.people || {}).some((x) => x.deep); } catch (_) { return false; } }), { timeout: 15_000 }).toBe(true);
  // 閉じると図書室の同じ所
  await page.locator("#deep .deep-close, #deep .pop-x").first().click();
  await expect.poll(() => page.evaluate(() => location.hash)).toBe("#/library/");
  await expect(page.locator("#library")).toBeVisible();
  await expect(page.locator("#deep")).toBeHidden();
  await page.waitForTimeout(300);
  const after = await page.evaluate((k) => { const b = document.querySelector(`#library .lib-book[data-k="${k}"]`); const r = b.getBoundingClientRect(), top = document.querySelector("#library .lib-index").getBoundingClientRect().bottom; return { seen: r.top >= top - 1 && r.bottom <= innerHeight + 1, focus: document.activeElement === b, read: b.classList.contains("read") }; }, key);
  expect(after.seen, "選んだ本が、索引に隠れず見えている").toBe(true);
  expect(after.focus, "選んだ本に戻る").toBe(true);
  expect(after.read, "読んだ印").toBe(true);
  await shot(page, testInfo, "092_読んだ印");
  // 再読み込みしても残る
  await page.reload();
  await expect(page.locator(`#library .lib-book[data-k="${key}"]`)).toHaveClass(/read/, { timeout: 30_000 });
  // 「おまかせで1冊」は、まだ読んでいない本から
  for (let n = 0; n < 5; n++) {
    await page.locator("#library .lib-pick").click();
    await expect(page.locator("#library .lib-cover")).toBeVisible();
    expect((await lib(page)).opened, "読んだ本は選ばない").not.toBe(key);
    await page.locator("#library .lib-x").click();
    await expect(page.locator("#library .lib-cover")).toBeHidden();
  }
});

test("図書室（099）: スマホは1段に3冊、PC は6〜8冊。縦に送ると全部見られ、索引は上に残る。見出しを押すとその所へ飛ぶ", async ({ page }, testInfo) => {
  await openLib(page);
  const per = await page.evaluate(() => { const g = document.querySelector("#library .lib-grid"); return getComputedStyle(g).gridTemplateColumns.split(" ").length; });
  console.log(`LIB099 ${testInfo.project.name}: 1段に${per}冊`);
  if (testInfo.project.name === "PC") { expect(per).toBeGreaterThanOrEqual(6); expect(per).toBeLessThanOrEqual(8); } else expect(per).toBe(3);
  await expect(page.locator("#library .lib-shelf[hidden]")).toHaveCount(0);
  // いちばん下まで送っても、索引は上に残る
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(300);
  const ix = await page.locator("#library .lib-index").boundingBox();
  expect(Math.abs(ix.y), "索引が画面の上にある").toBeLessThan(2);
  const last = await page.locator("#library .lib-book").last().boundingBox();
  expect(last.y + last.height, "最後の本まで見える").toBeLessThanOrEqual(page.viewportSize().height + 1);
  await shot(page, testInfo, "099_図書室_下まで");
  // 見出しを押すと、その段が索引のすぐ下に来る
  const s = await lib(page);
  const target = s.shelves[Math.floor(s.shelves.length / 2)];
  await page.locator(`#library .lib-jumps button[data-jump="${target.id}"]`).click();
  await expect.poll(async () => { const r = await page.locator(`#library .lib-shelf[data-room="${target.id}"]`).boundingBox(), q = await page.locator("#library .lib-index").boundingBox(); return Math.abs(r.y - (q.y + q.height)) < 30; }, { timeout: 5000 }).toBe(true);
});

test("図書室（092・099）: 廊下を開くときは、図書室のファイルも本の索引も、曲の一覧もプレーヤーを作るファイルも読まない", async ({ page }) => {
  const got = [];
  page.on("request", (r) => got.push(r.url()));
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(3000);
  expect(got.filter((u) => /library\.js|stories\/index\.json|story_songs\.json|ytplayer\.js/.test(u)), "廊下で読んだ図書室のもの").toEqual([]);
  // 図書室に入ると読む
  await page.evaluate(() => { location.hash = "#/library/"; });
  await expect(page.locator("#library .lib-book").first()).toBeAttached({ timeout: 20_000 });
  expect(got.some((u) => /library\.js/.test(u))).toBe(true);
  expect(got.some((u) => /stories\/index\.json/.test(u))).toBe(true);
});

test("図書室（092・099）: 300冊に増やした仮のデータでも、縦に送る動きが平均30fps以上", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  // 黒板の人から300人を選び、仮の索引を作る（題と書き出しは仮の文）
  const graph = require("./graph-data").loadGraph();
  const people = {};
  for (const n of graph.nodes.filter((x) => x.rooms && x.rooms.length && !x.jp).slice(0, 300)) people[n.id] = { name: n.name, title: `仮の題 ${n.name}`, lead: "仮の書き出し。", chars: 1500 };
  await page.route("**/data/stories/index.json*", (r) => r.fulfill({ json: { people } }));
  await openLib(page);
  const s = await lib(page);
  const n = s.shelves.reduce((a, x) => a + x.keys.length, 0);
  expect(n, "仮のデータの本").toBeGreaterThanOrEqual(280);
  // 2秒のあいだ、毎コマ縦へ送り（平置き。指示書 099）、そのあいだのコマ数を数える
  const r = await page.evaluate(() => new Promise((ok) => {
    const el = document.scrollingElement;
    let f = 0, dir = 1;
    const t0 = performance.now();
    const step = (t) => {
      f++;
      el.scrollTop += dir * 40;
      if (el.scrollTop <= 0 || el.scrollTop >= el.scrollHeight - innerHeight - 1) dir = -dir;
      if (t - t0 < 2000) requestAnimationFrame(step); else ok({ fps: (f * 1000) / (t - t0), h: el.scrollHeight });
    };
    requestAnimationFrame(step);
  }));
  console.log(`LIB099 ${testInfo.project.name} 仮の${n}冊（高さ ${r.h}px）: ${r.fps.toFixed(1)}fps`);
  expect(r.fps).toBeGreaterThanOrEqual(30);
});

// 指示書 099: 探す欄。日本語・英語・カタカナ・ひらがなの名前から見つかる（10人）
const YOMI = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "yomi.json"), "utf8")).yomi;
const kataToHira = (s) => s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
function searchCases() {
  const graph = require("./graph-data").loadGraph();
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const world = KEYS.map((k) => byId.get(k)).filter((n) => n && !n.jp && n.ja && /[\u30a1-\u30f6]/.test(n.ja));
  const jp = KEYS.map((k) => byId.get(k)).filter((n) => n && n.jp && YOMI[n.id]);
  const out = [];
  // 世界の人: 英語の名前の一部（4人）、カタカナ（2人）、ひらがな（1人）
  world.slice(0, 4).forEach((n) => out.push({ hash: "#/library/", id: n.id, how: "英語", q: n.name.split(" ").pop().slice(0, 6) }));
  world.slice(4, 6).forEach((n) => out.push({ hash: "#/library/", id: n.id, how: "カタカナ", q: n.ja.split("・").pop() }));
  world.slice(6, 7).forEach((n) => out.push({ hash: "#/library/", id: n.id, how: "ひらがな", q: kataToHira(n.ja.split("・").pop()) }));
  // 日本の人: 日本語（漢字など）・ひらがなの読み・英語の名前（3人）
  const kan = jp.find((n) => /[\u4e00-\u9fff]/.test(n.ja));
  out.push({ hash: "#/jp/library/", id: kan.id, how: "日本語", q: n2(kan.ja) });
  const hi = jp.find((n) => n !== kan && /[\u4e00-\u9fff]/.test(n.ja));
  out.push({ hash: "#/jp/library/", id: hi.id, how: "ひらがな", q: YOMI[hi.id].slice(0, 4) });
  const en = jp.find((n) => n !== kan && n !== hi);
  out.push({ hash: "#/jp/library/", id: en.id, how: "英語", q: en.name.toLowerCase() });
  return out;
}
const n2 = (s) => [...s].slice(0, 2).join("");

test("図書室（099）: 探す欄で、日本語・英語・カタカナ・ひらがなの名前から見つかる（10人）。合わない本は出ない", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "スマホで確かめる（比べ方は PC と同じ）");
  test.setTimeout(90_000);
  const cases = searchCases();
  expect(cases.length).toBe(10);
  let ed = "";
  for (const c of cases) {
    if (c.hash !== ed) { await openLib(page, c.hash); ed = c.hash; }
    await page.locator("#library .lib-q").fill(c.q);
    const book = page.locator(`#library .lib-book[data-k="${c.id}"]`);
    await expect(book, `${c.how}「${c.q}」で見つかる`).toBeVisible();
    const n = await page.locator("#library .lib-book").count();
    console.log(`LIB099 探す: ${c.how}「${c.q}」→ ${n}冊（目当ての本あり）`);
    expect(n, `${c.how}「${c.q}」で、全部の本は出ない`).toBeLessThan(KEYS.length / 2);
  }
  await page.locator("#library .lib-q").fill("zzqqxx");
  await expect(page.locator("#library .lib-book")).toHaveCount(0);
  await expect(page.locator("#library .lib-count")).toContainText("見つかりませんでした");
  await page.locator("#library .lib-q").fill("");
  await expect(page.locator("#library .lib-book").first()).toBeVisible();
});

test("図書室（099）: スマホで、好きな1人の本まで3回の操作で着く（3人）。名前の並びは ABC とあいうえお", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "スマホだけ");
  test.setTimeout(90_000);
  const cases = searchCases();
  for (const c of [cases[0], cases[4], cases[7]]) {
    await page.goto("about:blank"); // 毎回、開いたばかりの図書室から
    await openLib(page, c.hash);
    // 1. 探す欄を押す 2. 名前を打つ 3. 本を押す
    await page.locator("#library .lib-q").tap();
    await page.keyboard.type(c.q);
    const book = page.locator(`#library .lib-book[data-k="${c.id}"]`);
    const r = await book.boundingBox();
    expect(r && r.y + r.height <= page.viewportSize().height, `「${c.q}」の本が、送らずに見える`).toBe(true);
    await book.tap();
    await expect(page.locator("#library .lib-cover")).toBeVisible();
    expect((await lib(page)).opened).toBe(c.id);
    console.log(`LIB099 3回の操作: 探す欄を押す → 「${c.q}」と打つ → 本を押す（${c.hash}）`);
    await page.locator("#library .lib-x").tap();
  }
  // 名前の並び: 世界は ABC、日本はあいうえお。見出しは本のある文字だけ
  await openLib(page, "#/library/");
  await page.locator("#library .lib-sort button", { hasText: "名前" }).tap();
  const w = await lib(page);
  expect(w.by).toBe("name");
  const heads = w.shelves.map((s) => s.name);
  expect(heads.every((x) => /^[A-Z#]$/.test(x)), `世界の見出し ${heads.join("")}`).toBe(true);
  expect([...heads].sort((a, b) => (a === "#") - (b === "#") || a.localeCompare(b))).toEqual(heads);
  expect(w.shelves.every((s) => s.keys.length > 0)).toBe(true);
  await shot(page, testInfo, "099_図書室_名前");
  await openLib(page, "#/jp/library/");
  // 並べ方は学校を変えても続く。もう「名前」なら押さない（今の並べ方は押せない印になっている。指示書 095）
  const byName = page.locator("#library .lib-sort button", { hasText: "名前" });
  if ((await byName.getAttribute("aria-pressed")) !== "true") await byName.tap();
  const j = await lib(page);
  const order = "あかさたなはまやらわ";
  const jh = j.shelves.map((s) => s.name);
  console.log(`LIB099 名前の見出し: 世界 ${heads.join(" ")} / 日本 ${jh.join(" ")}`);
  expect(jh.filter((x) => x !== "ほか").every((x, i, a) => order.includes(x) && (i === 0 || order.indexOf(a[i - 1]) < order.indexOf(x)))).toBe(true);
  await shot(page, testInfo, "099_図書室_日本_名前");
});

// 指示書 099: 聴きながら読む（偽物のプレーヤー tests/fake-yt.js で確かめる。本物の YouTube にはつながない）
const SONGS = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "story_songs.json"), "utf8")).songs;
const fakeState = (page) => page.evaluate(() => (window.__fakeYTPlayer ? window.__fakeYTPlayer.state() : null));
const withSong = () => KEYS.filter((k) => SONGS[k] && /^[A-Za-z0-9_-]{11}$/.test(SONGS[k].video_id || ""));
// 開いている図書室で、曲のある本（♪ の付いた本）
const shelfWithSong = (page) => page.evaluate(() => [...document.querySelectorAll("#library .lib-book[data-k]")].filter((b) => b.querySelector(".lib-note")).map((b) => b.dataset.k));
// 偽物のプレーヤーは tests/tour-off.js がどの確認でも入れている。ここでは決めごと（曲の長さ・再生できない）だけ渡す
const useFakeYT = (page, cfg) => page.addInitScript((c) => { window.__fakeYT = c; }, cfg);

test("図書室（099）: 「聴きながら読む」で曲が始まり、最後まで読み進めても止まらない。帯が出て、本文の最後の行を隠さない。閉じると止まる", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await useFakeYT(page, { dur: 600 });
  await openLib(page);
  const ks = await shelfWithSong(page);
  expect(ks.length, "曲のある本").toBeGreaterThan(0);
  const k = ks[0];
  const book = page.locator(`#library .lib-book[data-k="${k}"]`);
  await book.scrollIntoViewIfNeeded();
  await expect(book.locator(".lib-note"), "曲のある本に ♪").toHaveCount(1);
  await book.click();
  await expect(page.locator("#library .lib-song")).toContainText(SONGS[k].song);
  await page.locator("#library .lib-listen-go").click();
  await expect(page.locator("#deep")).toBeVisible();
  await expect(page.locator("#deep .deep-yt")).toHaveCount(1, { timeout: 15_000 });
  await expect.poll(() => fakeState(page), { timeout: 10_000 }).toBe("playing");
  expect(await page.evaluate(() => location.hash), "別のページへ移らない").toContain("/deep/");
  await shot(page, testInfo, "099_聴きながら読む");
  // 最後まで読み進める
  await page.evaluate(() => { const sc = document.querySelector("#deep .deep-scroll"); sc.scrollTop = sc.scrollHeight; sc.dispatchEvent(new Event("scroll")); });
  await expect(page.locator("#deep .deep-bar")).toBeVisible({ timeout: 5000 });
  await page.waitForTimeout(1200);
  expect(await fakeState(page), "読み進めても止まらない").toBe("playing");
  const cover = await page.evaluate(() => {
    const bar = document.querySelector("#deep .deep-bar").getBoundingClientRect();
    const ps = [...document.querySelectorAll("#deep .deep-article p, #deep .deep-article li, #deep .deep-close-end")].filter((e) => e.getClientRects().length);
    const last = ps[ps.length - 1].getBoundingClientRect();
    return { bar: bar.top, last: last.bottom };
  });
  expect(cover.last, "本文の最後が帯に隠れない").toBeLessThanOrEqual(cover.bar + 1);
  await shot(page, testInfo, "099_下の帯");
  // 帯の「止める・続ける」
  await page.locator("#deep .deep-bar-play").click();
  await expect.poll(() => fakeState(page)).toBe("paused");
  await page.locator("#deep .deep-bar-play").click();
  await expect.poll(() => fakeState(page)).toBe("playing");
  // 閉じると止まる
  await page.locator("#deep .deep-close").click();
  await expect(page.locator("#deep")).toBeHidden();
  expect(await fakeState(page), "閉じると止まる").toBe("paused");
  await expect(page.locator(".deep-yt")).toHaveCount(0);
});

test("図書室（099）: 曲のない本に、押せない聴くボタンが出ない。曲のある本だけに ♪", async ({ page }) => {
  await openLib(page);
  const r = await page.evaluate((S) => [...document.querySelectorAll("#library .lib-book[data-k]")].map((b) => ({ k: b.dataset.k, note: !!b.querySelector(".lib-note"), song: !!S[b.dataset.k] })), SONGS);
  expect(r.filter((x) => x.note !== x.song), "♪ と曲の有無が合わない本").toEqual([]);
  const none = r.find((x) => !x.song);
  if (none) {
    const b = page.locator(`#library .lib-book[data-k="${none.k}"]`);
    await b.scrollIntoViewIfNeeded();
    await b.click();
    await expect(page.locator("#library .lib-cover")).toBeVisible();
    await expect(page.locator("#library .lib-listen-go"), "曲のない本").toHaveCount(0);
    await expect(page.locator("#library .lib-read")).toBeVisible();
  }
});

test("図書室（099）: 部屋を出入りしても、ほかの人へ移っても、プレーヤーは1つだけ。黒板から開いた解説にも「この人の曲を聴く」", async ({ page }) => {
  test.setTimeout(90_000);
  await useFakeYT(page, { dur: 600 });
  await openLib(page);
  const ks = await shelfWithSong(page);
  test.skip(ks.length < 2, "曲のある本が2冊ない");
  // 黒板などから、住所で直接開いた解説
  await page.goto(`index.html#/deep/${ks[0]}`);
  await expect(page.locator("#deep")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#deep .deep-listen-go")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator("#deep .deep-listen-go")).toHaveText("♪ この人の曲を聴く");
  expect(await fakeState(page), "押していないのに鳴らさない").toBeNull();
  await page.locator("#deep .deep-listen-go").click();
  await expect.poll(() => fakeState(page), { timeout: 10_000 }).toBe("playing");
  // 図書室へ行き（同じページのまま）、別の人で聴く
  await page.evaluate(() => { location.hash = "#/library/"; });
  await expect(page.locator("#library")).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#deep")).toBeHidden();
  await expect(page.locator(".deep-yt")).toHaveCount(0);
  expect(await fakeState(page), "部屋を移ると止まる").toBe("paused");
  for (const k of ks.slice(0, 2)) {
    const b = page.locator(`#library .lib-book[data-k="${k}"]`);
    await b.scrollIntoViewIfNeeded();
    await b.click();
    await page.locator("#library .lib-listen-go").click();
    await expect.poll(() => fakeState(page), { timeout: 10_000 }).toBe("playing");
    expect(await page.locator(".deep-yt").count(), "プレーヤーは1つ").toBe(1);
    await page.locator("#deep .deep-close").click();
    await expect(page.locator("#deep")).toBeHidden();
    expect(await page.locator(".deep-yt").count()).toBe(0);
  }
});

test("図書室（099）: 再生できない曲は「この曲は今かけられません」と出て、読むほうは続けられる。曲が終わったら次の曲を始めず「もう一度」", async ({ page }) => {
  test.setTimeout(60_000);
  const ks = withSong();
  await useFakeYT(page, { dur: 600, error: true });
  await page.goto(`index.html#/deep/${ks[0]}`);
  await expect(page.locator("#deep .deep-listen-go")).toBeVisible({ timeout: 30_000 });
  await page.locator("#deep .deep-listen-go").click();
  await expect(page.locator("#deep .deep-listen-msg")).toHaveText("この曲は今かけられません", { timeout: 10_000 });
  await expect(page.locator("#deep .deep-article p").last()).toBeVisible();
  // 終わり（2秒の曲）。閉じて開き直す
  await page.locator("#deep .deep-close").click();
  await expect(page.locator("#deep")).toBeHidden();
  await page.evaluate(() => { window.__fakeYT = { dur: 2 }; });
  await page.evaluate((k) => { location.hash = `#/deep/${k}`; }, ks[0]);
  await expect(page.locator("#deep .deep-listen-go")).toBeVisible({ timeout: 30_000 });
  await page.locator("#deep .deep-listen-go").click();
  await expect(page.locator("#deep .deep-listen-again")).toBeVisible({ timeout: 10_000 });
  const loads = await page.evaluate(() => (window.__fakeYTLoads || []).length);
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => (window.__fakeYTLoads || []).length), "次の曲を始めない").toBe(loads);
  expect(await fakeState(page)).toBe("ended");
  await page.locator("#deep .deep-listen-again").click();
  await expect.poll(() => fakeState(page)).toBe("playing");
});
