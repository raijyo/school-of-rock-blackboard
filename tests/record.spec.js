// 指示書 101 の確認: 記録をほかの端末へ移す（書き出す・読みこむ・合わせる・元に戻す・壊れたファイル・名前の一覧の漏れ）
// 謎解きの答えや場所は使わない（番号と印だけの記録で確かめる）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const DOCS = path.join(__dirname, "..", "docs");
const JIMI = "06fb1c8b-566e-4cb2-985b-b467c90781d4";
const BEATLES = "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d";
const PHONE = { viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 };
const PC = { viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false };

// ---------------------------------------------------------------- 名前の一覧の漏れ（ファイルを読んで調べる）
function loadRecord() {
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(DOCS, "record.js"), "utf8"), sandbox);
  return sandbox.window.Record;
}
// ソースから、localStorage に残す名前を集める（直接・store 経由・名前を入れた定数・教室ごとの回数）。`a.${x}` は "a." として返す
function keysIn(src) {
  const out = new Set();
  const add = (k, tpl) => { if (!k) return; out.add(tpl ? k.split("${")[0] : k); };
  for (const m of src.matchAll(/localStorage\.(?:get|set|remove)Item\(\s*(["'`])([^"'`]+)\1?/g)) add(m[2], m[1] === "`");
  for (const m of src.matchAll(/\b(?:store|LS)\.(?:get|set|del)\(\s*(["'`])([^"'`]+)/g)) add(m[2], m[1] === "`");
  for (const m of src.matchAll(/\b([A-Z][A-Z0-9_]*)\s*=\s*"([a-z][a-zA-Z0-9]*(?:\.[a-zA-Z0-9]+)*)"/g)) if (/KEY|SEEN|OWNED/.test(m[1]) || m[2].includes(".")) add(m[2]);
  for (const m of src.matchAll(/bumpRoom\(\s*"([^"]+)"/g)) add(m[1]);
  return [...out].filter((k) => /^[a-z][a-zA-Z0-9.]*$/.test(k) && !/\.(json|js|png|jpg|css|html)$/.test(k) && !/^(www|data|img)\./.test(k));
}
function missing(R, keys) {
  return keys.filter((k) => (k.endsWith(".")
    ? !(k in R.LIST.carryPrefix) && !R.LIST.skipPrefix.includes(k)
    : !R.kindOf(k) && !R.LIST.skip.includes(k) && !R.LIST.skipPrefix.some((p) => k.startsWith(p))));
}

test("記録を移す（101）: 学校が残している名前は、どれも一覧（移す・移さない）にある。新しい名前を足すと、この確認が失敗する", async ({}, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "ファイルを読むだけなので1回");
  const R = loadRecord();
  const files = fs.readdirSync(DOCS).filter((f) => f.endsWith(".js") && f !== "record.js");
  const all = new Set();
  for (const f of files) for (const k of keysIn(fs.readFileSync(path.join(DOCS, f), "utf8"))) all.add(k);
  console.log(`REC101 見つけた名前 ${all.size}: ${[...all].sort().join(" ")}`);
  expect(all.size).toBeGreaterThan(20);
  expect(missing(R, [...all]), "一覧にない名前").toEqual([]);
  // 試しに新しい記録を足す
  const fake = 'const NEW_KEY = "practice.notes.v1"; localStorage.setItem(NEW_KEY, "1"); store.set(`trial.${x}`, 1);';
  expect(missing(R, keysIn(fake)).sort(), "足した名前が漏れとして出る").toEqual(["practice.notes.v1", "trial."]);
});

// ---------------------------------------------------------------- 画面
async function device(browser, use, init) {
  const ctx = await browser.newContext({ ...use, baseURL: "http://127.0.0.1:8000/", acceptDownloads: true });
  const page = await ctx.newPage();
  page.__errors = [];
  page.on("pageerror", (e) => page.__errors.push(String(e)));
  await page.addInitScript((data) => {
    try {
      if (!sessionStorage.getItem("rec.init")) {
        sessionStorage.setItem("rec.init", "1");
        localStorage.clear();
        for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
        for (const [k, v] of Object.entries(data || {})) localStorage.setItem(k, v);
      }
    } catch (_) { /* よい */ }
  }, init || {});
  return { ctx, page };
}
async function openAbout(page) {
  await page.goto("about:blank");
  await page.goto("index.html#/about/");
  await expect(page.locator("#about .rec-export")).toBeVisible({ timeout: 30_000 });
}
const carried = (page) => page.evaluate(() => { const out = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (window.Record.kindOf(k)) out[k] = localStorage.getItem(k); } return out; });
// 不具合の記録（指示書 126 の "debug.log"）は、ページを開くたびに「開いた」などが増える、その端末の出来事の記録なので比べない（移す記録ではない）
const allLS = (page) => page.evaluate(() => { const out = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k !== "debug.log") out[k] = localStorage.getItem(k); } return out; });
const J = (s) => { try { return JSON.parse(s); } catch (_) { return s; } };
async function exportFile(page) {
  const [dl] = await Promise.all([page.waitForEvent("download"), page.locator("#about .rec-export").click()]);
  const p = await dl.path();
  return { name: dl.suggestedFilename(), text: fs.readFileSync(p, "utf8") };
}
async function load(page, name, buf) {
  await page.locator("#about .rec-box input[type=file]").setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(buf) });
}

// 端末A（スマホ）の記録
const A = {
  "items.v1": JSON.stringify({ have: ["pick", "sixpence"], heard: [], sel: null, taught: true, done: false }),
  "hearts": JSON.stringify({ v: 1, hearts: [{ id: BEATLES, name: "The Beatles", ja: "" }] }),
  "school.read": JSON.stringify({ v: 1, people: { [JIMI]: { at: 1767000000000, deep: true, n: 2 } }, lessons: {} }),
  "school.grade": "2",
  "mystery.v1": JSON.stringify({ started: true, have: ["pick"], used: [], docs: ["diary1"], solved: { box: true }, placed: [], frames: null, hints: {}, doneAt: null,
    lastSay: "最後の言葉のためし", notes: [{ k: "doc:diary1" }, { k: "say:lock:a", t: "返事の言葉のためし" }], noteSeen: 2 }),
  "principal.v1": JSON.stringify({ thanked: true, songs: [], lastVisit: "2026-12-30", chats: [], quotes: [], diary: [{ date: "2026-12-30", title: "Abbey Road", artist: "The Beatles", artistId: BEATLES, mood: "明るい", why: "ためし" }] }),
  "library.seen.world": "2026-12-30",
  "panel.w": "420", // 端末だけの設定（移さない）
};
// 端末B（PC）の、別の記録
const B = {
  "items.v1": JSON.stringify({ have: ["sticks"], heard: [], sel: null, taught: true, done: false }),
  "hearts": JSON.stringify({ v: 1, hearts: [{ id: JIMI, name: "Jimi Hendrix", ja: "" }] }),
  "school.read": JSON.stringify({ v: 1, people: { [BEATLES]: { at: 1767100000000, deep: true, n: 1 } }, lessons: {} }),
  "school.grade": "1",
  "principal.v1": JSON.stringify({ thanked: false, songs: [], lastVisit: "2026-12-31", chats: [], quotes: [], diary: [{ date: "2026-12-30", title: "Abbey Road", artist: "The Beatles", artistId: BEATLES, mood: "静か", why: "ためし" }] }),
};

test("記録を移す（101）: スマホで書き出したファイルを、まっさらな PC で読みこむと同じになる。謎解きの言葉はファイルに入らない", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "スマホ", "2つの端末を1つの確認で使う");
  test.setTimeout(120_000);
  const a = await device(browser, PHONE, A);
  await openAbout(a.page);
  const f = await exportFile(a.page);
  expect(f.name).toMatch(/^音楽の学校の記録_\d{4}-\d{2}-\d{2}\.json$/);
  expect(f.text, "謎解きのノートの言葉").not.toContain("返事の言葉のためし");
  expect(f.text, "最後に言われた言葉").not.toContain("最後の言葉のためし");
  const file = JSON.parse(f.text);
  expect(Object.keys(file.keys)).not.toContain("panel.w");
  console.log(`REC101 書き出した名前: ${Object.keys(file.keys).sort().join(" ")}（${f.text.length}字）`);
  const fromA = await carried(a.page);
  await a.ctx.close();
  // まっさらな PC
  const b = await device(browser, PC, {});
  await openAbout(b.page);
  await load(b.page, f.name, f.text);
  await expect(b.page.locator("#about .rec-sum")).toContainText("読んだ本: 1冊");
  await expect(b.page.locator("#about .rec-sum")).toContainText("ハート: 1");
  await expect(b.page.locator("#about .rec-sum")).toContainText("第1章の途中");
  await expect(b.page.locator('#about .rec-mode input[value="merge"]')).toBeChecked(); // はじめは「合わせる」
  await Promise.all([b.page.waitForEvent("load"), b.page.locator("#about .rec-go").click()]);
  await expect(b.page.locator("#about .rec-undo")).toBeVisible({ timeout: 30_000 });
  const got = await carried(b.page);
  for (const [k, v] of Object.entries(file.keys)) expect(J(got[k]), `${k} が同じ`).toEqual(J(v));
  // 謎解きは、言葉を外した形で同じ（番号と印は同じ）
  expect(J(got["mystery.v1"]).solved).toEqual(J(fromA["mystery.v1"]).solved);
  expect(J(got["mystery.v1"]).notes.map((n) => n.k)).toEqual(J(fromA["mystery.v1"]).notes.map((n) => n.k));
  expect(b.page.__errors).toEqual([]);
  await b.ctx.close();
});

test("記録を移す（101）: 両方に違う記録があるとき「合わせる」で減るものがない。「元に戻す」で読みこむ前とすべて同じ", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "2つの端末を1つの確認で使う");
  test.setTimeout(120_000);
  const a = await device(browser, PHONE, A);
  await openAbout(a.page);
  const f = await exportFile(a.page);
  await a.ctx.close();
  const b = await device(browser, PC, B);
  await openAbout(b.page);
  const before = await allLS(b.page);
  await load(b.page, f.name, f.text);
  await Promise.all([b.page.waitForEvent("load"), b.page.locator("#about .rec-go").click()]);
  await expect(b.page.locator("#about .rec-undo")).toBeVisible({ timeout: 30_000 });
  const got = await carried(b.page);
  expect(J(got["items.v1"]).have.sort(), "持ち物は両方").toEqual(["pick", "sixpence", "sticks"]);
  expect(J(got["hearts"]).hearts.map((x) => x.id).sort(), "ハートは両方").toEqual([BEATLES, JIMI].sort());
  expect(Object.keys(J(got["school.read"]).people).sort(), "読んだ本は両方").toEqual([BEATLES, JIMI].sort());
  expect(got["school.grade"], "学年は進んでいるほう").toBe("2");
  const moods = J(got["principal.v1"]).diary.map((d) => `${d.date}:${d.mood}`).sort();
  expect(moods, "同じ日の違う気分は両方").toEqual(["2026-12-30:明るい", "2026-12-30:静か"]);
  expect(J(got["mystery.v1"]).solved, "謎解きは進んでいるほう").toEqual({ box: true });
  // 元に戻す
  await Promise.all([b.page.waitForEvent("load"), b.page.locator("#about .rec-undo").click()]);
  await expect(b.page.locator("#about .rec-export")).toBeVisible({ timeout: 30_000 });
  const after = await allLS(b.page);
  for (const k of new Set([...Object.keys(before), ...Object.keys(after)])) expect(after[k], `${k} が読みこむ前と同じ`).toBe(before[k]);
  expect(b.page.__errors).toEqual([]);
  await b.ctx.close();
});

test("記録を移す（101）: 壊れたファイル5種類は読みこまずに理由を出し、今の記録は変わらない。ファイルの字は HTML として扱わない", async ({ browser }, testInfo) => {
  test.setTimeout(120_000);
  const use = testInfo.project.name === "PC" ? PC : PHONE;
  const b = await device(browser, use, B);
  await openAbout(b.page);
  const before = await allLS(b.page);
  const ok = { app: "music-school-record", v: 1, at: "2026-12-31T00:00:00Z" };
  const broken = [
    ["壊れた JSON", "{ \"app\": \"music-school-record\", \"v\": 1, \"keys\": {"],
    ["別の物のファイル", JSON.stringify({ app: "other-app", v: 1, keys: {} })],
    ["大きすぎる", JSON.stringify({ ...ok, keys: { "school.grade": "1" }, pad: "x".repeat(2 * 1024 * 1024 + 10) })],
    ["名前の入れ物が違う", JSON.stringify({ ...ok, keys: [["hearts", "[]"]] })],
    ["版が違う", JSON.stringify({ ...ok, v: 2, keys: { "school.grade": "5" } })],
  ];
  for (const [why, text] of broken) {
    await load(b.page, "broken.json", text);
    await expect(b.page.locator("#about .rec-bad"), why).toBeVisible();
    await expect(b.page.locator("#about .rec-go"), why).toHaveCount(0);
    console.log(`REC101 ${testInfo.project.name} ${why}: ${await b.page.locator("#about .rec-bad").textContent()}`);
    expect(await allLS(b.page), `${why}: 今の記録は変わらない`).toEqual(before);
  }
  // 字の中の HTML と、一覧にない名前・形の違う値
  const evil = JSON.stringify({ app: "music-school-record", v: 1, at: "<img src=x onerror=\"window.__evil=1\">",
    keys: { "news.seen": "<img src=x onerror=\"window.__evil=2\">", "evil.key": "1", "hearts": "<b>x</b>", "school.grade": "3" } });
  await load(b.page, "evil.json", evil);
  await expect(b.page.locator("#about .rec-sum")).toBeVisible();
  expect(await b.page.locator("#about .rec-view img, #about .rec-view b:not(.rec-opt b)").count()).toBe(0);
  await expect(b.page.locator("#about .rec-sum")).toContainText("いつの記録: 分からない");
  await Promise.all([b.page.waitForEvent("load"), b.page.locator("#about .rec-go").click()]);
  await expect(b.page.locator("#about .rec-undo")).toBeVisible({ timeout: 30_000 });
  const got = await allLS(b.page);
  expect(got["evil.key"], "一覧にない名前は捨てる").toBeUndefined();
  expect(got["news.seen"], "形の違う値は捨てる").toBeUndefined();
  expect(got["hearts"]).toBe(before["hearts"]);
  expect(got["school.grade"]).toBe("3");
  expect(await b.page.evaluate(() => window.__evil)).toBeUndefined();
  expect(b.page.__errors).toEqual([]);
  await b.ctx.close();
});

test("記録を移す（101）: デバッグの間に書き出すと、元の持ち物のほうを書き出す", async ({ browser }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "1回");
  const orig = A["items.v1"], dbg = JSON.stringify({ have: ["pick", "sixpence", "sticks", "memo", "key"], heard: [], sel: null, taught: true, done: true });
  const b = await device(browser, PC, { ...A, "items.v1": dbg, "debug.backup": JSON.stringify({ "items.v1": orig, "mystery.v1": A["mystery.v1"], "mystery2.v1": null, "school.grade": "2", "posters.v1": null }) });
  await openAbout(b.page);
  const f = await exportFile(b.page);
  expect(J(JSON.parse(f.text).keys["items.v1"])).toEqual(J(orig));
  await b.ctx.close();
});

test("記録を移す（101）: 廊下を開くときは読まない。「この学校について」の中で、ボタンが44px以上で重ならない", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  const asked = [];
  page.on("request", (r) => asked.push(new URL(r.url()).pathname));
  await page.goto("index.html#/");
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && (window.School._debug() || {}).scene), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(1500);
  expect(asked.filter((p) => p.endsWith("/record.js")), "廊下では record.js を読まない").toEqual([]);
  await page.goto("index.html#/about/");
  await expect(page.locator("#about .rec-export")).toBeVisible({ timeout: 30_000 });
  await page.locator("#about .rec-box").scrollIntoViewIfNeeded();
  const R = await page.evaluate(() => [...document.querySelectorAll("#about .rec-box button")].filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return { t: e.textContent, x: r.left, y: r.top, w: r.width, h: r.height }; }));
  for (const r of R) expect(r.h >= 44 && r.w >= 44, `${r.t} ${r.w}×${r.h}`).toBe(true);
  for (let i = 0; i < R.length; i++) for (let j = i + 1; j < R.length; j++) {
    const o = Math.min(R[i].x + R[i].w, R[j].x + R[j].w) - Math.max(R[i].x, R[j].x) > 1 && Math.min(R[i].y + R[i].h, R[j].y + R[j].h) - Math.max(R[i].y, R[j].y) > 1;
    expect(o, `${R[i].t} と ${R[j].t}`).toBe(false);
  }
  // 開いたこの端末に、一覧にない名前がない
  expect(await page.evaluate(() => window.Record.unknownKeys())).toEqual([]);
  console.log(`REC101 ${testInfo.project.name} ボタン: ${R.map((r) => `${r.t} ${Math.round(r.w)}×${Math.round(r.h)}`).join(" / ")}`);
});
