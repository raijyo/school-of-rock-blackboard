// 指示書 074 の確認: 校長室を画面にする（座って、校長の話を聞く。話しながらアルバムが次々出てくる）。
// 謎の答えや、第2章に関わる物の場所は、このファイルにも画面の写真にも出さない（解き終えた記録だけを作ってから入る）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const DATA = path.join(__dirname, "..", "docs", "data");
const S = JSON.parse(fs.readFileSync(path.join(DATA, "principal_stories.json"), "utf8"));
const P = JSON.parse(fs.readFileSync(path.join(DATA, "principal.json"), "utf8"));
const M1 = JSON.parse(fs.readFileSync(path.join(DATA, "mystery.json"), "utf8"));
const lines = (x) => [].concat(x || []);
const albumKey = (a) => `${a.artist_id || a.artist}::${a.title}`;
const hasSong = () => true; // 確認では、どの盤もかけられる（tests/fake-songs.js）
const intro = (a) => `${a.ja || a.artist}の「${a.song || a.title}」をかけますね。`;

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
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
// 始める前の端末の中身。第1章は解き終えた記録（答えは使わない）。principal は校長室の記録（null なら何もない）
const solvedM1 = { started: true, have: [], used: [], docs: [], solved: Object.fromEntries(Object.keys(M1.puzzles).map((k) => [k, true])), placed: [], frames: null, hints: {}, doneAt: "2026-12-30", lastSay: "", notes: [], noteSeen: 0 };
async function seed(page, { principal = null, office = null, extra = {}, speed = 0 } = {}) {
  await require("./fake-songs").routeSongs(page);
  return page.addInitScript(([pr, of, ex, sp, m1]) => {
    try {
      if (sp) window.__officeSpeed = sp;
      if (sessionStorage.getItem("o074")) return;
      sessionStorage.setItem("o074", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
      localStorage.setItem("mystery.v1", JSON.stringify(m1));
      if (pr) localStorage.setItem("principal.v1", JSON.stringify(pr));
      if (of) localStorage.setItem("office.v1", JSON.stringify(of));
      for (const [k, v] of Object.entries(ex)) localStorage.setItem(k, v);
    } catch (_) { /* よい */ }
  }, [principal, office, extra, speed, solvedM1]);
}
const st = (page) => page.evaluate(() => window.Office && window.Office._state());
async function enter(page) {
  await page.goto("index.html#/office/");
  await expect(page.locator("#office")).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => ((await st(page)) || {}).beat, { timeout: 15_000 }).toBeTruthy();
}
// 早送りで流し、出た吹き出しを順に集める（押さない）。画面が出した順の記録（Office._history）を読むので、
// 早送りで1つの吹き出しが確認の見る間より短くても、落とさない
async function collect(page, until, ms = 60_000) {
  const t0 = Date.now();
  let seen = [];
  while (Date.now() - t0 < ms) {
    seen = (await page.evaluate(() => (window.Office && window.Office._history ? window.Office._history() : []))) || [];
    for (let n = 1; n <= seen.length; n++) if (until(seen.slice(0, n))) return seen.slice(0, n);
    await page.waitForTimeout(40);
  }
  return seen;
}

test("校長室（074）: #/office/ で開き、部屋・会話の窓・ジャケットの札が重ならず全部見える。いちばん長い吹き出しでも切れない", async ({ page }, testInfo) => {
  test.setTimeout(90_000);
  await seed(page, { principal: { thanked: true } });
  await enter(page);
  // いちばん長い吹き出し（アルバムの札が出る所なら、札も一緒に）
  let best = null;
  for (const t of S.talks) {
    const all = [...lines(t.lines).map((x) => ({ x, card: false })), ...(t.albums || []).flatMap((a) => lines(a.say).map((x) => ({ x, card: true })))];
    all.forEach((b, i) => { if (!best || b.x.length > best.x.length || (b.x.length === best.x.length && b.card && !best.card)) best = { ...b, talk: t.id, step: i }; });
  }
  const bestAlbum = best.card ? S.talks.find((t) => t.id === best.talk).albums.find((a) => lines(a.say).includes(best.x)) : null;
  await page.evaluate(([x, k]) => { window.Office._beat(x, k); }, [best.x, bestAlbum ? albumKey(bestAlbum) : null]);
  await page.locator("#office .ofc-pause").click();
  await page.evaluate(() => window.Office._skip(0));
  await expect(page.locator("#office .ofc-text")).toHaveText(best.x);
  const measure = () => page.evaluate(() => {
    const box = (sel) => { const e = document.querySelector(sel); if (!e) return null; const q = e.getBoundingClientRect(); return { x: q.left, y: q.top, r: q.right, b: q.bottom, w: q.width, h: q.height }; };
    const text = document.querySelector("#office .ofc-text");
    return { vw: innerWidth, vh: innerHeight, room: box("#office .ofc-room"), talk: box("#office .ofc-talk"), card: box("#office .ofc-card"), text: box("#office .ofc-text"), head: box("#office .ofc-head"),
      empty: document.querySelector("#office .ofc-card").classList.contains("empty"), cut: text.scrollHeight > text.clientHeight + 1, scroll: document.scrollingElement.scrollHeight - innerHeight };
  });
  const inside = (r, b) => b.x >= -1 && b.y >= -1 && b.r <= r.vw + 1 && b.b <= r.vh + 1;
  const over = (a, b) => a.x < b.r - 1 && b.x < a.r - 1 && a.y < b.b - 1 && b.y < a.b - 1;
  const r0 = await measure();
  expect(r0.text.b <= r0.talk.b + 1 && !r0.cut, "いちばん長い吹き出しも切れない").toBe(true);
  expect(inside(r0, r0.talk), "いちばん長い吹き出しでも、会話の窓は画面の中").toBe(true);
  expect(r0.scroll, "画面を下へ送らなくても全部見える").toBeLessThanOrEqual(2);
  // 札が出ていなければ、アルバムの所へ移って札も見る
  if (!best.card) { const a0 = S.talks[0].albums[0]; await page.evaluate(([x, k]) => window.Office._beat(x, k), [lines(a0.say)[0], albumKey(a0)]); await page.evaluate(() => window.Office._skip(0)); }
  await page.waitForTimeout(300);
  const r = await measure();
  await shot(page, testInfo, "074_校長室");
  expect(r.empty, "ジャケットの札が出ている").toBe(false);
  for (const k of ["room", "talk", "card", "head"]) expect(inside(r, r[k]), `${k} が画面の中`).toBe(true);
  expect(over(r.room, r.talk), "部屋と会話の窓").toBe(false);
  expect(over(r.room, r.card), "部屋とジャケットの札").toBe(false);
  expect(over(r.card, r.talk), "ジャケットの札と会話の窓").toBe(false);
  expect(Math.round(r.talk.h), "会話の窓の高さは、話が変わっても同じ").toBe(Math.round(r0.talk.h));
  expect(r.scroll).toBeLessThanOrEqual(2);
  expect(r.room.w, "部屋の絵は小さくしすぎない").toBeGreaterThan(testInfo.project.name === "PC" ? 600 : 230);
  // 押せる所は 44px 以上、字は 15px 以上
  const small = await page.evaluate(() => [...document.querySelectorAll("#office button, #office a")].filter((b) => b.offsetParent && !b.classList.contains("ofc-shelf-hit"))
    .map((b) => ({ t: b.textContent.trim(), h: b.getBoundingClientRect().height, f: parseFloat(getComputedStyle(b).fontSize) })).filter((x) => x.h < 43.5 || x.f < 15));
  expect(small).toEqual([]);
  // 顔は見せない: 校長は名札だけで、顔の写真や絵は出さない
  await expect(page.locator("#office .ofc-tag")).toHaveText("校長 raijyo");
  await expect(page.locator("#office .ofc-room ~ img, #office .ofc-talk img")).toHaveCount(0);
});

test("校長室（074・094）: 入ってから何も押さずに、あいさつ → 話 → レコードをかけて聴く → 気分の質問（答えなくても進む）→ 次の話まで進む", async ({ page }) => {
  test.setTimeout(120_000);
  await seed(page, { principal: { thanked: true }, speed: 40 });
  await enter(page);
  const seen = await collect(page, (s) => new Set(s.filter((b) => b.talk).map((b) => b.talk)).size >= 2 && new Set(s.map((b) => b.album).filter(Boolean)).size >= 3);
  const talks = [...new Set(seen.filter((b) => b.talk).map((b) => b.talk))];
  const albums = [...new Set(seen.map((b) => b.album).filter(Boolean))];
  expect(lines(S.hello.first)).toContain(seen[0].text);
  expect(seen[0].talk, "あいさつが先").toBeNull();
  expect(talks[0], "初めての人は1番目の話から").toBe(S.talks[0].id);
  expect(talks.length, "次の話へ進む").toBeGreaterThanOrEqual(2);
  expect(albums.length, "アルバムが3枚以上出る").toBeGreaterThanOrEqual(3);
  // 1番目の話: 話の文の初め → 「○○の「曲名」をかけますね。」→ 曲を聴きながら、アルバムの言葉と残りの話の文（曲の前半に入るだけ）
  const T0 = S.talks[0], L0 = lines(T0.lines), k0 = L0.length >= 4 ? 2 : 1, a0 = T0.albums[0];
  expect(hasSong(a0), "1番目の話の1枚目は曲がある").toBe(true);
  const first = seen.filter((b) => b.talk === T0.id).map((b) => b.text);
  expect(first.slice(0, k0 + 1)).toEqual([...L0.slice(0, k0), intro(a0)]);
  const during = first.slice(k0 + 1);
  const want = [...lines(a0.say), ...L0.slice(k0)];
  expect(during.length, "曲を聴きながら、何か話す").toBeGreaterThan(0);
  expect(during, "アルバムの言葉 → 残りの話の文の順").toEqual(want.slice(0, during.length));
  // 気分の質問は最初の話のあと。答えなくても、決まった言葉を言って先へ
  const ask = seen.findIndex((b) => b.ask);
  expect(ask, "気分の質問が出た").toBeGreaterThan(seen.findIndex((b) => b.talk === S.talks[0].id));
  expect(seen[ask].text).toBe(S.hello.mood_ask);
  expect(seen[ask + 1].text).toBe(S.hello.mood_skip);
  const m = await page.evaluate(() => ({ o: window.Office._mem(), d: window.Principal._mem().diary }));
  expect(m.o.moodDay, "今日は聞いた").toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(m.d, "答えなかった日は日記に足さない").toEqual([]);
  expect(m.o.heard).toContain(S.talks[0].id);
  expect(m.o.shown.length).toBeGreaterThanOrEqual(3);
});

test("校長室（074）: 会話の窓を押すと次へ。止める・続ける・1つ戻るが動く", async ({ page }) => {
  test.setTimeout(90_000);
  await seed(page, { principal: { thanked: true } });
  await enter(page);
  const a = await st(page);
  await page.locator("#office .ofc-text").click();
  await expect.poll(async () => (await st(page)).ix).toBe(a.ix + 1);
  // 止めると進まない（早送りしても）
  await page.locator("#office .ofc-pause").click();
  await expect(page.locator("#office .ofc-pause")).toHaveText("続ける");
  await page.evaluate(() => { window.__officeSpeed = 60; });
  const b = await st(page);
  await page.waitForTimeout(1500);
  expect((await st(page)).ix, "止めている間は進まない").toBe(b.ix);
  expect((await st(page)).paused).toBe(true);
  // 1つ戻る
  await page.locator("#office .ofc-prev").click();
  await expect.poll(async () => (await st(page)).ix).toBe(b.ix - 1);
  expect((await st(page)).beat.text).toBe(a.beat.text);
  // 続ける
  await page.locator("#office .ofc-pause").click();
  await expect(page.locator("#office .ofc-pause")).toHaveText("止める");
  await expect.poll(async () => (await st(page)).ix, { timeout: 10_000 }).toBeGreaterThan(b.ix);
  // 別の窓（ノート）を開いている間は、自動で止まる
  await page.evaluate(() => window.Mystery.openNote());
  await expect.poll(async () => (await st(page)).blocked).toBe(true);
  const c = await st(page);
  await page.waitForTimeout(1200);
  expect((await st(page)).ix, "ノートを開いている間は進まない").toBe(c.ix);
  await page.evaluate(() => window.Mystery.close());
  await expect.poll(async () => (await st(page)).ix, { timeout: 10_000 }).toBeGreaterThan(c.ix);
});

test("校長室（074）: 動きを減らす設定でも自動で進み、文字は一度に出る。校長は歩かずに居場所を変える", async ({ browser }, testInfo) => {
  test.setTimeout(90_000);
  const u = testInfo.project.use;
  const ctx = await browser.newContext({ viewport: u.viewport, hasTouch: u.hasTouch, isMobile: u.isMobile, baseURL: "http://127.0.0.1:8000/", reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.addInitScript(() => { document.addEventListener("DOMContentLoaded", () => { try { localStorage.setItem("tour.v1", JSON.stringify({ intro: 1, board: 1 })); } catch (_) { /* よい */ } }); });
  await seed(page, { principal: { thanked: true }, speed: 20 });
  await enter(page);
  const s0 = await st(page);
  expect(s0.typed, "文字は一度に出る").toBe(s0.beat.text.length);
  // 居場所が変わる話まで進むと、校長はその場所にすぐいる
  const seen = await collect(page, (s) => s.some((b) => b.place && b.place !== "window"), 40_000);
  const moved = seen.find((b) => b.place !== "window");
  expect(moved, "自動で進んで、居場所の違う話まで来た").toBeTruthy();
  const s = await st(page);
  // 居場所が同じあいだは、立つ位置も同じ（歩く途中の位置を通らない）
  let same = null;
  for (let i = 0; i < 10 && !same; i++) {
    const p1 = await st(page);
    await page.waitForTimeout(100);
    const p2 = await st(page);
    if (p1.place === p2.place) same = [p1.x, p2.x];
  }
  expect(same, "居場所が同じ間を見られた").toBeTruthy();
  expect(Math.abs(same[0] - same[1]), "歩かない").toBeLessThan(0.01);
  expect(s.ix).toBeGreaterThan(s0.ix);
  await ctx.close();
});

test("今日の気分（074）: 答えると決まった言葉のあと、その気分の1枚が出て、日記に残る", async ({ page }) => {
  test.setTimeout(120_000);
  await seed(page, { principal: { thanked: true, diary: [{ date: "2026-12-01", title: "前の日記", artist: "X", artistId: "", mood: "なつかしい", why: "" }] }, speed: 40 });
  await enter(page);
  await collect(page, (s) => s.some((b) => b.ask), 60_000);
  await page.evaluate(() => { window.__officeSpeed = 1; });
  await expect.poll(async () => (await st(page)).beat.ask).toBe(true);
  const mood = P.moods[0];
  // 気分の札は8つとも、札の場所の中に全部見える
  const out = await page.evaluate(() => {
    const c = document.querySelector("#office .ofc-card").getBoundingClientRect();
    return [...document.querySelectorAll("#office .ofc-mood")].filter((b) => { const r = b.getBoundingClientRect(); return r.top < c.top || r.bottom > c.bottom || r.left < c.left || r.right > c.right || r.bottom > window.innerHeight; }).map((b) => b.textContent);
  });
  expect(out, "はみ出す気分の札").toEqual([]);
  await page.locator("#office .ofc-mood", { hasText: mood }).click();
  await expect.poll(async () => (await st(page)).beat.text).toBe(S.hello.mood_say[mood]);
  await page.locator("#office .ofc-text").click();
  const s = await st(page);
  expect(s.beat.text, "その気分の1枚をかける").toMatch(/をかけますね。$/);
  expect(s.beat.card).toBe("album");
  const a = S.talks.flatMap((t) => t.albums).find((x) => albumKey(x) === s.beat.album);
  expect(a.moods, "その気分の1枚").toContain(mood);
  const d = await page.evaluate(() => window.Principal._mem().diary);
  expect(d.length, "前の日記は残る").toBe(2);
  const e = d.find((x) => x.date !== "2026-12-01");
  expect(e).toMatchObject({ title: a.title, mood, kind: "album" });
  // 今日はもう聞かない
  await page.goto("index.html#/");
  await enter(page);
  await page.evaluate(() => { window.__officeSpeed = 40; });
  const seen = await collect(page, (x) => new Set(x.filter((b) => b.talk).map((b) => b.talk)).size >= 2, 40_000);
  expect(seen.some((b) => b.ask), "同じ日にもう一度は聞かない").toBe(false);
});

test("校長室（074）: 出て入り直すと続きから話す。聞き終えた話はすぐにくり返さない", async ({ page }) => {
  test.setTimeout(120_000);
  await seed(page, { principal: { thanked: true }, speed: 40 });
  await enter(page);
  // 1番目の話を聞き終えて、2番目の話の途中まで
  const seen = await collect(page, (s) => s.filter((b) => b.talk && b.talk !== S.talks[0].id).length >= 2);
  await page.locator("#office .ofc-pause").click();
  const cur = await page.evaluate(() => window.Office._mem().cur);
  const second = seen.filter((b) => b.talk && b.talk !== S.talks[0].id)[0].talk;
  expect(cur.talk).toBe(second);
  // 「← 戻る」で廊下の校長室の扉の前へ
  await page.locator("#office .ofc-back").click();
  await expect.poll(() => page.evaluate(() => window.School._debug().scene), { timeout: 15_000 }).toBe("corridor");
  const d = await page.evaluate(() => window.School._debug());
  const door = d.spots.find((s) => s.kind === "principal");
  expect(Math.abs(d.me.x - (door.x + door.w / 2)), "扉の前に立つ").toBeLessThan(30);
  // 入り直す: あいさつのあと、続きから
  await page.evaluate(() => window.Mystery.openOffice());
  await expect(page.locator("#office")).toBeVisible();
  const again = await collect(page, (s) => s.some((b) => b.talk), 30_000);
  expect(lines(S.hello.again)).toContain(again[0].text);
  const t = again.find((b) => b.talk);
  expect(t.talk).toBe(cur.talk);
  // 止めた話の、そのアルバムから（初めのアルバムなら話の初めから。曲は初めから聴き直す）
  const T = S.talks.find((x) => x.id === cur.talk), al = cur.album || 0, A = T.albums[al];
  const head = al === 0 ? lines(T.lines)[0] : hasSong(A) ? intro(A) : lines(A.say)[0];
  expect(t.text, "止めた話のアルバムから").toBe(head);
  // 聞き終えた1番目の話は、すぐには出ない
  const more = await collect(page, (s) => new Set(s.filter((b) => b.talk).map((b) => b.talk)).size >= 3, 60_000);
  expect(more.filter((b) => b.talk === S.talks[0].id)).toEqual([]);
});

test("校長室（074）: いちばん最初に1回だけお礼。2回目は出ない。今までの記録は残り、生徒手帳から見られる", async ({ page }) => {
  test.setTimeout(120_000);
  const old = { songs: [{ id: "s1", title: "Blackbird", artist: "The Beatles", entries: [{ date: "2026-12-27", mood: "うれしい", heard: "前の版で書いた紙" }] }],
    diary: [{ date: "2026-12-28", title: "Kind of Blue", artist: "Miles Davis", artistId: "", mood: "おちついている", why: "有名な人から", kind: "album" }], chats: ["school"], quotes: [], future: { x: 1 } };
  await seed(page, { principal: old, speed: 40 });
  await enter(page);
  const seen = await collect(page, (s) => s.some((b) => b.talk), 30_000);
  const T = lines(P.thanks);
  expect(seen.slice(0, T.length).map((b) => b.text), "お礼が先").toEqual(T);
  expect(seen[T.length].text, "お礼のあとは、同じあいさつをくり返さない").toBe(lines(S.hello.first).slice(-1)[0]);
  const pr = await page.evaluate(() => JSON.parse(localStorage.getItem("principal.v1")));
  expect(pr.thanked).toBe(true);
  expect(pr.songs.length, "教えた曲は残る").toBe(1);
  expect(pr.diary.length, "日記は残る").toBe(1);
  expect(pr.future, "知らない項目も消さない").toEqual({ x: 1 });
  // 2回目はお礼が出ない
  await page.goto("index.html#/");
  await enter(page);
  const s2 = await st(page);
  expect(T).not.toContain(s2.beat.text);
  // 生徒手帳の「校長室の記録」: お礼を読み返せる、日記、教えた曲
  await page.goto("index.html#/");
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("school:me")));
  await page.waitForTimeout(600); // 開いてすぐの押し間違いを受け付けない間
  await page.locator("#handbook .hb-office > summary").click();
  await expect(page.locator("#handbook .prn-thanks")).toBeVisible();
  // 日記のカレンダーは今の月から出る。日記を書いた 2026年12月まで「← 前の月」で戻る（年が変わっても同じ確かめ方になるように）
  const title = page.locator("#handbook .prn-cal-title");
  for (let i = 0; i < 36 && (await title.textContent()) !== "2026年12月"; i++) await page.locator("#handbook .prn-cal-prev").click();
  await expect(title).toHaveText("2026年12月");
  await expect(page.locator("#handbook .prn-cal-day.has"), "日記を書いた日に印").toHaveAttribute("data-date", "2026-12-28");
  await expect(page.locator("#handbook .prn-heard-v")).toContainText("前の版で書いた紙");
});

test("校長室（074）: 部屋に貼り物や種明かしはない。ノートで見られる。棚を押すとおすすめの棚（新しい順、棚に入れたものに絞れる）", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await seed(page, { principal: { thanked: true }, speed: 40 });
  await enter(page);
  for (const sel of [".mys-reveal", ".mys-golden", ".mys-radio", ".prn-portrait", ".prn-wall", ".prn-card", ".prn-go"]) await expect(page.locator(`#office ${sel}`), sel).toHaveCount(0);
  // ノートの中へ移したもの
  await page.evaluate(() => window.Mystery.openNote());
  const note = page.locator(".mys-panel:not([hidden])");
  await expect(note.locator(".mys-reveal")).toHaveCount(1);
  await expect(note.locator(".mys-explains .mys-explain")).toHaveCount(4);
  await expect(note.locator(".mys-track")).toHaveCount(M1.golden.length);
  await expect(note.locator(".prn-portrait")).toHaveCount(P.portraits.length);
  await page.evaluate(() => window.Mystery.close());
  // 3枚紹介されるまで聞く
  await collect(page, (s) => new Set(s.map((b) => b.album).filter(Boolean)).size >= 3, 60_000);
  await page.locator("#office .ofc-pause").click();
  const shown = await page.evaluate(() => window.Office._mem().shown.slice().sort((a, b) => b.at - a.at).map((x) => x.k));
  await page.locator("#office .ofc-shelf-hit").click();
  const shelf = page.locator("#office .ofc-shelf");
  await expect(shelf).toBeVisible();
  expect(await page.evaluate(() => window.Office._state().blocked), "棚を開いている間は止まる").toBe(true);
  const keys = await shelf.locator(".ofc-shelf-item").evaluateAll((xs) => xs.map((x) => x.dataset.album));
  expect(keys, "新しい順").toEqual(shown);
  await shelf.locator(".ofc-shelf-item").nth(1).locator(".ofc-keep").click();
  await shelf.locator(".ofc-shelf-filter").click();
  await expect(shelf.locator(".ofc-shelf-item")).toHaveCount(1);
  await expect(shelf.locator(".ofc-shelf-item")).toHaveAttribute("data-album", shown[1]);
  await shot(page, testInfo, "074_おすすめの棚");
  await shelf.locator(".ofc-shelf-x").click();
  await expect(shelf).toBeHidden();
  expect(await page.evaluate(() => window.Office._mem().kept)).toEqual([shown[1]]);
});

test("校長室（074）: 扉がまだ開いていないときに住所を開くと、廊下の扉の前へ。音は自動で鳴らさない", async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(() => { try { if (!sessionStorage.getItem("o074b")) { localStorage.clear(); sessionStorage.setItem("o074b", "1"); } for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1"); } catch (_) { /* よい */ } });
  await page.goto("index.html#/office/");
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await expect(page.locator("#office")).toBeHidden();
  expect(await page.evaluate(() => location.hash)).toBe("#/");
  const d = await page.evaluate(() => window.School._debug());
  const door = d.spots.find((s) => s.kind === "principal");
  expect(Math.abs(d.me.x - (door.x + door.w / 2)), "扉の前に立つ").toBeLessThan(30);
  expect(await page.evaluate(() => document.querySelectorAll("audio[autoplay], video[autoplay]").length)).toBe(0);
});

test("第2章（074）: 前の版で第2章を途中まで進めた端末でも、そのまま続けられる（始まりの物は第2章の途中と分かる）", async ({ page }) => {
  test.setTimeout(90_000);
  const mid = { started: true, have: [], used: [], docs: ["memo1"], solved: {}, plugged: [], hints: {}, marks: [], notes: [{ k: "doc:memo1" }], noteSeen: 1, doneAt: null, wireTaken: false, chain: { L: [], R: [] }, paths: [] };
  await seed(page, { principal: { thanked: true }, extra: { "mystery2.v1": JSON.stringify(mid) } });
  await page.goto("index.html#/");
  await expect.poll(() => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene), { timeout: 30_000 }).toBe("corridor");
  await expect.poll(() => page.evaluate(() => !!(window.Mystery2 && window.Mystery2.ready())), { timeout: 15_000 }).toBe(true);
  expect(await page.evaluate(() => window.Mystery2.started()), "第2章の途中のまま").toBe(true);
  const d = await page.evaluate(() => window.School._debug());
  for (const k of ["radio", "broadcast", "panel"]) expect(d.spots.find((s) => s.kind === k).shown, `${k} が出ている`).toBe(true);
  const r = await page.evaluate(() => window.School._fire("spot-radio"));
  expect(r.text).toContain("第2章の途中");
  await page.evaluate(() => window.Mystery.openNote());
  await expect(page.locator(".mys-panel:not([hidden]) .mys-chapter")).toHaveCount(2);
  const m2 = await page.evaluate(() => JSON.parse(localStorage.getItem("mystery2.v1")));
  expect(m2.docs, "途中の記録は消えない").toEqual(["memo1"]);
});

test("校長室（094）: 曲の札（プレーヤー・曲名・残り時間・早送り・次の曲へ）が全部見え、部屋と会話の窓に重ならない", async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  // いちばん長い曲名の1枚
  const all = S.talks.flatMap((t) => t.albums || []).filter(hasSong).sort((a, b) => `${b.song}${b.ja || b.artist}`.length - `${a.song}${a.ja || a.artist}`.length);
  await seed(page, { principal: { thanked: true } });
  await enter(page);
  await page.evaluate((k) => window.Office._play(k), albumKey(all[0]));
  await expect.poll(async () => ((await page.evaluate(() => window.Office._song())) || {}).phase, { timeout: 15_000 }).toBe("play");
  await expect(page.locator("#office .ofc-song")).toBeVisible();
  await page.waitForTimeout(500);
  const r = await page.evaluate(() => {
    const box = (e) => { const q = e.getBoundingClientRect(); return { x: q.left, y: q.top, r: q.right, b: q.bottom, w: q.width, h: q.height }; };
    const card = document.querySelector("#office .ofc-card"), c = box(card), out = [];
    for (const e of card.querySelectorAll(".ofc-yt, .ofc-s-title, .ofc-s-artist, .ofc-s-time, .ofc-s-line, .ofc-ff, .ofc-nextsong, .ofc-s-keep")) {
      const q = box(e);
      if (q.b > c.b + 1 || q.r > c.r + 1 || q.x < c.x - 1 || q.y < c.y - 1 || q.w < 4) out.push([e.className, q]);
    }
    return { out, yt: box(document.querySelector("#office .ofc-yt")), card: c, room: box(document.querySelector("#office .ofc-room")), talk: box(document.querySelector("#office .ofc-talk")), vh: innerHeight, vw: innerWidth, scroll: document.scrollingElement.scrollHeight - innerHeight };
  });
  await shot(page, testInfo, "094_曲を聴いている");
  expect(r.out, "札からはみ出したもの").toEqual([]);
  expect(r.yt.w, "プレーヤーは 200×200 以上").toBeGreaterThanOrEqual(199.5);
  expect(r.yt.h).toBeGreaterThanOrEqual(199.5);
  const over = (a, b) => a.x < b.r - 1 && b.x < a.r - 1 && a.y < b.b - 1 && b.y < a.b - 1;
  expect(over(r.room, r.card), "部屋と曲の札").toBe(false);
  expect(over(r.card, r.talk), "曲の札と会話の窓").toBe(false);
  for (const k of ["card", "talk", "room"]) expect(r[k].b <= r.vh + 1 && r[k].r <= r.vw + 1, `${k} が画面の中`).toBe(true);
  expect(r.scroll).toBeLessThanOrEqual(2);
  // 曲のあいだは「1つ戻る」を出さない
  await expect(page.locator("#office .ofc-prev")).toBeHidden();
});
