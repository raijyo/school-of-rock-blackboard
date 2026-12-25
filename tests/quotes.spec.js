// 指示書 039 の確認: 廊下の生徒に話しかけると、近くの教室の人の名言を紹介する。教室・職員室の名札には、その人自身の言葉だけ
const { test, expect } = require("@playwright/test");
const { enterByMap } = require("./school-helpers");
const fs = require("fs");
const path = require("path");

const QUOTES = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "quotes.json"), "utf8"));
const GRAPH = require("./graph-data").loadGraph();
const BYID = new Map(GRAPH.nodes.map((n) => [n.id, n]));
<<<<<<< HEAD
// 前の ID（別名 alt）で書いた言葉も、その人の言葉（指示書 037。画面の nodeById と同じ）
for (const n of GRAPH.nodes) for (const a of n.alt || []) if (!BYID.has(a)) BYID.set(a, n);
=======
for (const n of GRAPH.nodes) for (const a of n.alt || []) if (!BYID.has(a)) BYID.set(a, n); // 前の ID（別名）でも引ける（指示書 037）
>>>>>>> origin/main

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("q039")) { localStorage.clear(); sessionStorage.setItem("q039", "1"); }
      for (const k of ["corridor", "classroom", "staff", "board"]) localStorage.setItem(`touch.tour.${k}`, "1");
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
async function tap(page, testInfo, x, y) {
  if (testInfo.project.use.hasTouch) await page.touchscreen.tap(Math.round(x), Math.round(y));
  else await page.mouse.click(Math.round(x), Math.round(y));
}
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());

async function corridor(page, hash) {
  await page.goto("about:blank");
  await page.goto(`index.html${hash}`);
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect.poll(async () => (await dbg(page)).quotes, { timeout: 10_000 }).toBeGreaterThan(0);
  await page.waitForTimeout(500);
}

// 吹き出しが画面の中にあり、文字が15px以上か
const bubble = (page) => page.evaluate(() => {
  const b = document.querySelector("#school-overlay .tap-say.quote");
  if (!b) return null;
  const r = b.getBoundingClientRect();
  const sizes = [b.querySelector(".tap-say-t"), ...b.querySelectorAll("button")].map((x) => parseFloat(getComputedStyle(x).fontSize));
  return { text: b.querySelector(".tap-say-t").textContent, buttons: [...b.querySelectorAll("button")].map((x) => x.textContent),
    inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, minFont: Math.min(...sizes) };
});

test("名言（039）: データの決まり（数、1人3つまで、同じページから2つまで、字数、出典、graph.json にいる人）", async () => {
  expect(QUOTES.length).toBeGreaterThanOrEqual(100);
  const per = new Map(), perUrl = new Map(), rooms = new Map(), texts = new Set();
  for (const q of QUOTES) {
    for (const k of ["id", "name", "text", "ja", "where", "date", "url", "checked_at"]) expect(String(q[k] || "").trim(), `${q.name} の ${k}`).not.toBe("");
    expect(q.url, q.name).toMatch(/^https:\/\//);
    expect(q.text.length, `${q.name}: 原文は200字以内`).toBeLessThanOrEqual(200);
    expect(texts.has(q.text), `${q.name}: 同じ言葉`).toBe(false);
    texts.add(q.text);
    const n = BYID.get(q.id);
    expect(n, `${q.name}: graph.json にいる`).toBeTruthy();
    per.set(n.id, (per.get(n.id) || 0) + 1);
    perUrl.set(q.url, (perUrl.get(q.url) || 0) + 1);
    const r = q.jp ? "jp" : n.rooms[0];
    rooms.set(r, (rooms.get(r) || 0) + 1);
  }
  for (const [id, k] of per) expect(k, `${BYID.get(id).name}: 1人3つまで`).toBeLessThanOrEqual(3);
  for (const [u, k] of perUrl) expect(k, `${u}: 同じページから2つまで`).toBeLessThanOrEqual(2);
  for (const r of ["rock", "pop", "jazz", "blues", "soul", "hiphop", "electronic", "folk", "reggae", "classical"]) expect(rooms.get(r) || 0, `${r} の教室`).toBeGreaterThanOrEqual(8);
  expect(rooms.get("jp") || 0, "日本の学校").toBeGreaterThanOrEqual(20);
});

for (const [label, hash] of [["世界", "#/"], ["日本", "#/jp/"]]) {
  test(`名言（039）: ${label}の廊下で、歩いている生徒に5回続けて話しかけると、毎回違う名言と、だれの言葉か・出どころが出る`, async ({ page }, testInfo) => {
    await corridor(page, hash);
    const list = await page.evaluate(() => window.School._touchables());
    const npcs = list.filter((t) => t.id.startsWith("npc-"));
    expect(npcs.length, "生徒が押せるものに入っている").toBeGreaterThanOrEqual(3);
    expect(npcs.every((t) => t.name === "生徒" && t.verb === "話しかける"), "札は「生徒: 話しかける」").toBe(true);
    const d0 = await dbg(page);
    const k = d0.npcs.findIndex((n) => n.walk);
    await page.evaluate((x) => window.School._look(x), d0.npcs[k].x);
    await page.waitForTimeout(300);
    const seen = [];
    for (let i = 0; i < 5; i++) {
      const t = (await page.evaluate(() => window.School._touchables())).find((q) => q.id === `npc-${k}`);
      await tap(page, testInfo, t.x, t.y);
      await expect.poll(() => bubble(page), { timeout: 3000 }).not.toBeNull();
      const b = await bubble(page);
      expect(b.text, "名言を生徒が紹介する形").toMatch(/^「.+」って、.+が言ってたよ\n.+、\d{3,4}年$/s);
      expect(b.buttons).toEqual(["出典 ↗", "この人の黒板へ"]);
      expect(b.inside, "吹き出しが画面からはみ出さない").toBe(true);
      expect(b.minFont, "文字は15px以上").toBeGreaterThanOrEqual(15);
      // 出した言葉が quotes.json の、その学校の言葉か
      const ja = b.text.match(/^「(.+)」って/s)[1];
      const q = QUOTES.find((x) => x.ja === ja);
      expect(q, "quotes.json の言葉").toBeTruthy();
      expect(!!q.jp, `${label}の学校の人の言葉`).toBe(label === "日本");
      seen.push(ja);
      if (i === 0) {
        expect((await dbg(page)).npcs[k].talk, "話しかけると立ち止まる").toBe(true);
        await shot(page, testInfo, `039_廊下の名言_${label}`);
      }
      await page.evaluate(() => { const s = document.querySelector("#school-overlay .tap-say"); if (s) s.remove(); window.School._stopWalk(); });
      await page.waitForTimeout(150);
    }
    expect(new Set(seen).size, `5回とも違う言葉（${seen.join(" / ")}）`).toBe(5);
  });
}

test("名言（039）: 教室の生徒と先生の名札には、その人自身の言葉だけが出る", async ({ page }, testInfo) => {
  await corridor(page, "#/");
  await enterByMap(page, page.locator(".school-map .map-room").nth(0));
  await expect.poll(async () => (await page.evaluate(() => window.School._room())).scene, { timeout: 15_000 }).toBe("classroom");
  await page.evaluate(() => window.School._speed(4));
  await expect.poll(async () => (await page.evaluate(() => window.School._room())).phase, { timeout: 20_000 }).toBe("seated");
  await page.evaluate(() => window.School._holdTeacher && window.School._holdTeacher(true));
  const people = (await page.evaluate(() => window.School._touchables())).filter((t) => t.person);
  const idOf = (t) => (t.id === "teacher" ? null : t.id.slice(2));
  const teacherId = await page.evaluate(() => window.School._room().teacherId);
  let withQ = 0, without = 0;
  for (const t of people) {
    const id = idOf(t) || teacherId;
    if (!id) continue;
    await tap(page, testInfo, t.x, t.y);
    await expect(page.locator("#school-overlay .name-tag")).toBeVisible();
    const own = QUOTES.filter((q) => q.id === id).map((q) => `「${q.ja}」`);
    const shown = await page.locator("#school-overlay .name-tag .own-quote p").allTextContents();
    if (own.length) {
      withQ++;
      expect(shown.length, `${t.name}: その人の言葉が出る`).toBe(1);
      expect(own, `${t.name}: 出たのはその人自身の言葉`).toContain(shown[0]);
      const fs15 = await page.locator("#school-overlay .name-tag .own-quote p").evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
      expect(fs15).toBeGreaterThanOrEqual(15);
      const r = await page.locator("#school-overlay .name-tag").boundingBox();
      const vp = page.viewportSize();
      expect(r.x >= 0 && r.y >= 0 && r.x + r.width <= vp.width && r.y + r.height <= vp.height, `${t.name}: 名札が画面の中`).toBe(true);
      if (withQ === 1) await shot(page, testInfo, "039_名札の言葉");
    } else {
      without++;
      expect(shown, `${t.name}: 言葉のない人には出ない`).toEqual([]);
    }
    await page.evaluate(() => { const g = document.querySelector("#school-overlay .name-tag"); if (g) g.hidden = true; });
  }
  console.log(`QUOTES ${testInfo.project.name} ロックの教室: 言葉のある人 ${withQ}、ない人 ${without}`);
  expect(withQ, "ロックの教室に、言葉のある人が1人以上いる").toBeGreaterThan(0);
});
