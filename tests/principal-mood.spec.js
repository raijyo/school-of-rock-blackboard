// 指示書 071 の確認（2回目）: 「今日の気分は?」の6枚のカードと、気分の日記。
// 校長室の中身は写真に撮らない（画面の字は数と決まった値で確かめる）。謎の答えは出さない（解き終えた状態を作ってから入る）
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const GRAPH = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "graph.json"), "utf8"));
const P = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "principal.json"), "utf8"));
const TALK = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "principal_talk.json"), "utf8"));
const byPop = GRAPH.nodes.slice().sort((a, b) => (b.pop || 0) - (a.pop || 0));
const room0 = (n) => (n.rooms || [])[0];
// 役ごとに、重ならない人を選ぶ（ハート2人、よく読む3人、ロックの教室3人。ほかに有名な人30人）
const rock = byPop.filter((n) => room0(n) === "rock").slice(0, 3);
const other = byPop.filter((n) => room0(n) && room0(n) !== "rock");
const H = other.slice(40, 42), R = other.slice(42, 45);
const FAMOUS = byPop.filter((n) => room0(n) !== "rock").slice(0, 30);
const SONGS = { _: "確認用", songs: {} };
const albumOf = (n) => (n.albums || []).find((a) => a.t);
const byId = new Map(GRAPH.nodes.map((n) => [n.id, n]));
for (const n of [...H, ...R, ...rock, ...FAMOUS]) SONGS.songs[n.id] = [{ t: `曲-${n.id.slice(0, 6)}`, rec: "x" }];

test.use({ trace: "off", screenshot: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
});
test.afterEach(async ({ page }, testInfo) => {
  await page.close().catch(() => {});
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const OLD = { thanked: true, songs: [{ id: "s1", title: "Blackbird", artist: "The Beatles", entries: [{ date: "2026-01-02", mood: "なつかしい", heard: "前からの紙" }] }] };
const start = (page, init, songs = SONGS) => Promise.all([
  page.addInitScript((x) => {
    try {
      if (!sessionStorage.getItem("p071b")) {
        localStorage.clear();
        for (const [k, v] of Object.entries(x)) localStorage.setItem(k, JSON.stringify(v));
        sessionStorage.setItem("p071b", "1");
      }
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* よい */ }
  }, { "principal.v1": OLD, ...init }),
  page.route("**/data/songs.json", (route) => (songs ? route.fulfill({ contentType: "application/json", body: JSON.stringify(songs) }) : route.fulfill({ status: 404, body: "" }))),
]);
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());
async function office(page, day) {
  await page.goto("about:blank");
  await page.goto("index.html#/");
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect.poll(() => page.evaluate(() => !!(window.Mystery && window.Mystery.ready() && window.Principal && window.Principal.ready())), { timeout: 10_000 }).toBe(true);
  await page.evaluate((d) => { if (d) window.Principal._today(d); const m = window.Mystery.peek(); m.started = true; m.solved = { box: true, lock: true, frames: true, name: true }; window.Mystery.openOffice(); }, day || null);
  await expect(page.locator(".mys-panel.office")).toBeVisible();
}
const talk = (page) => page.locator(".mys-panel.office .prn-talk");
const wall = (page) => page.locator(".mys-panel.office .prn-wall");
const act = (page, label) => talk(page).locator(".prn-acts > *", { hasText: label });
const st = (page) => page.evaluate(() => window.Principal._state());
const mem = (page) => page.evaluate(() => window.Principal._mem());

test("今日の気分（071）: 記録のない人は、有名な人から6枚。同じ日は同じ6枚、「ほかの曲を見る」で次の6枚", async ({ page }) => {
  test.setTimeout(120_000);
  await start(page, {});
  await office(page, "2026-12-29");
  await expect.poll(async () => ((await st(page)) || {}).kind, { timeout: 10_000 }).toBe("mood");
  const hellos = Object.values(TALK.hello).flat();
  expect(hellos).toContain(await talk(page).locator(".prn-hello").textContent());
  await expect(talk(page).locator(".prn-line").last()).toHaveText("今日の気分は?");
  const cards = talk(page).locator(".prn-card");
  await expect(cards).toHaveCount(6);
  const a = await st(page);
  expect(a.cards.every((c) => c.why === "有名な人から")).toBe(true);
  // 曲があれば曲、なければ代表アルバム（071 の質問1への回答）。アルバムのカードには「アルバム」
  expect(a.cards.every((c) => (c.album ? !SONGS.songs[c.id] && albumOf(byId.get(c.id)).t === c.title : SONGS.songs[c.id][0].t === c.title))).toBe(true);
  for (const [k, c] of a.cards.entries()) await expect(cards.nth(k).locator(".prn-card-kind")).toHaveCount(c.album ? 1 : 0);
  await expect(cards.first().locator(".prn-card-why")).toHaveText("有名な人から");
  // 次の6枚は重ならない
  await act(page, "ほかの曲を見る").click();
  const b = await st(page);
  expect(b.page).toBe(1);
  expect(b.cards.filter((c) => a.cards.some((x) => x.id === c.id))).toEqual([]);
  // 同じ日に入り直すと同じ6枚
  await page.evaluate(() => window.Mystery.close());
  await office(page, "2026-12-29");
  await expect.poll(async () => ((await st(page)) || {}).cards, { timeout: 10_000 }).toEqual(a.cards);
  // 次の日は入れ替わる
  await page.evaluate(() => window.Mystery.close());
  await office(page, "2026-12-30");
  await expect.poll(async () => JSON.stringify(((await st(page)) || {}).cards), { timeout: 10_000 }).not.toBe(JSON.stringify(a.cards));
});

test("今日の気分（071）: ハート2枚、よく読む人2枚、よく行く教室2枚の順に、理由と合って出る", async ({ page }) => {
  test.setTimeout(120_000);
  const now = Date.now();
  await start(page, {
    hearts: { v: 1, hearts: H.map((n) => ({ id: n.id, name: n.name, ja: n.ja || "" })) },
    "school.read": { v: 1, people: { [R[0].id]: { at: now - 5e3, deep: false, n: 2 }, [R[1].id]: { at: now - 9e3, deep: true, n: 7 }, [R[2].id]: { at: now, deep: false, n: 1 } }, lessons: {} },
    "school.visits": { rock: 9 },
  });
  await office(page, "2026-12-29");
  await expect.poll(async () => ((await st(page)) || {}).kind, { timeout: 10_000 }).toBe("mood");
  const s = await st(page);
  expect(s.cards.map((c) => c.id)).toEqual([H[0].id, H[1].id, R[1].id, R[0].id, rock[0].id, rock[1].id]);
  expect(s.cards.map((c) => c.why)).toEqual(["ハートを付けた人", "ハートを付けた人", "よく読む人", "よく読む人", "よく行くロックの教室から", "よく行くロックの教室から"]);
  // 2ページ目: 残りの人（よく読む3人目、ロックの教室の次の2人。曲のない人は代表アルバム）と、足りない分は有名な人から
  await act(page, "ほかの曲を見る").click();
  const t = await st(page);
  expect(t.cards.slice(0, 2).map((c) => c.id)).toEqual([R[2].id, rock[2].id]);
  expect(t.cards.slice(0, 3).map((c) => c.why)).toEqual(["よく読む人", "よく行くロックの教室から", "よく行くロックの教室から"]);
  expect(room0(byId.get(t.cards[2].id))).toBe("rock");
  expect(t.cards.slice(3).every((c) => c.why === "有名な人から")).toBe(true);
});

test("気分の日記（071）: 選ぶと積み重なり、同じ日は置き換わる。気分ごとでも見られ、1つずつ消せる。再読み込みしても残り、前からの記録は消えない", async ({ page }) => {
  test.setTimeout(150_000);
  const hearts = { v: 1, hearts: [{ id: "keep-me", name: "Keep", ja: "" }] };
  const read = { v: 1, people: { "keep-read": { at: 1, deep: true } }, lessons: { "l1": 2 } };
  await start(page, { hearts, "school.read": read });
  await office(page, "2026-12-28");
  await expect.poll(async () => ((await st(page)) || {}).kind, { timeout: 10_000 }).toBe("mood");
  // 1日目: カードを選び、気分を選ぶ
  const first = (await st(page)).cards[0];
  await talk(page).locator(".prn-card").first().click();
  await expect(talk(page).locator(".prn-line")).toHaveText(["どんな気分?"]);
  await expect(talk(page).locator(".prn-mood")).toHaveCount(P.moods.length);
  await talk(page).locator(".prn-mood", { hasText: "さびしい" }).click();
  await act(page, "これにする").click();
  await expect(talk(page).locator(".prn-line")).toHaveCount(1);
  expect(TALK.after).toContain(await talk(page).locator(".prn-line").textContent());
  await expect(act(page, "▶ 聴く")).toHaveAttribute("href", /^https:\/\/music\.youtube\.com\/search\?q=/);
  await expect(wall(page).locator(".prn-cal-day.has")).toHaveCount(1);
  // 2日目: 「自分で書く」。気分は選ばない
  await page.evaluate(() => window.Mystery.close());
  await office(page, "2026-12-29");
  await expect.poll(async () => ((await st(page)) || {}).kind, { timeout: 10_000 }).toBe("mood");
  await act(page, "自分で書く").click();
  await talk(page).locator(".prn-title").fill("自作の歌");
  await talk(page).locator(".prn-artist").fill("だれか");
  await act(page, "決める").click();
  await act(page, "選ばない").click();
  // 同じ日に選び直すと置き換わる（今日の1曲から）
  await page.locator(".mys-panel.office .prn-name").click();
  await act(page, "今日の1曲").click();
  await talk(page).locator(".prn-card").nth(1).click();
  await talk(page).locator(".prn-mood-free").fill("ねむい");
  await act(page, "これにする").click();
  let m = await mem(page);
  expect(m.diary.map((e) => [e.date, e.mood])).toEqual([["2026-12-28", "さびしい"], ["2026-12-29", "ねむい"]]);
  expect(m.diary[0]).toMatchObject({ artistId: first.id, title: first.title, why: first.why });
  // 今日の分を選んだので、入り直しても聞かない
  await page.evaluate(() => window.Mystery.close());
  await office(page, "2026-12-29");
  await expect(talk(page).locator(".prn-hello")).toHaveCount(1);
  await expect(talk(page).locator(".prn-card")).toHaveCount(0);
  // 再読み込みしても残る
  await page.reload();
  await office(page, "2026-12-29");
  m = await mem(page);
  expect(m.diary.length).toBe(2);
  // カレンダー: 12月に2日。日を押すと気分と曲。前の月へ戻れる
  await expect(wall(page).locator(".prn-cal-title")).toHaveText("2026年12月");
  await expect(wall(page).locator(".prn-cal-day.has")).toHaveCount(2);
  await wall(page).locator('.prn-cal-day[data-date="2026-12-28"]').click();
  await expect(wall(page).locator(".prn-day-mood")).toHaveText("気分: さびしい");
  await expect(wall(page).locator(".prn-day .prn-listen")).toHaveAttribute("href", /^https:\/\/music\.youtube\.com\//);
  await wall(page).locator(".prn-cal-prev").click();
  await expect(wall(page).locator(".prn-cal-title")).toHaveText("2026年11月");
  await expect(wall(page).locator(".prn-cal-day.has")).toHaveCount(0);
  // 気分ごと
  await wall(page).locator(".prn-tab", { hasText: "気分ごと" }).click();
  await expect(wall(page).locator(".prn-mood-group")).toHaveCount(2);
  await expect(wall(page).locator('.prn-mood-group[data-mood="さびしい"] li')).toHaveCount(1);
  // 1つずつ消せる（2回押して消える）
  await wall(page).locator(".prn-tab", { hasText: "カレンダー" }).click();
  await wall(page).locator(".prn-cal-next").click();
  await wall(page).locator('.prn-cal-day[data-date="2026-12-29"]').click();
  await wall(page).locator(".prn-del").click();
  expect((await mem(page)).diary.length).toBe(2);
  await wall(page).locator(".prn-del").click();
  m = await mem(page);
  expect(m.diary.map((e) => e.date)).toEqual(["2026-12-28"]);
  // 前からの記録は1つも消えない
  expect(m.thanked).toBe(true);
  expect(m.songs, "君の1曲の紙はそのまま（読み込むとき、空の artistId が足されるだけ）").toMatchObject(OLD.songs);
  const ls = await page.evaluate(() => ({ h: JSON.parse(localStorage.getItem("hearts")), r: JSON.parse(localStorage.getItem("school.read")) }));
  expect(ls.h.hearts.map((x) => x.id)).toContain("keep-me");
  expect(ls.r.people["keep-read"]).toMatchObject({ at: 1, deep: true });
  expect(ls.r.lessons.l1).toBe(2);
  // デバッグの「謎だけ最初から」でも日記は消えない
  await page.evaluate(() => window.Mystery.debugClear && window.Mystery.debugClear());
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("principal.v1")).diary.length)).toBe(1);
});

test("今日の気分（071）: 代表曲のデータが読めなくても、代表アルバムのカードで6枚そろう。日記・一覧・コピーでもアルバムと分かり、前の記録も読める", async ({ page, context }) => {
  test.setTimeout(120_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]).catch(() => {});
  await start(page, { "principal.v1": { ...OLD, diary: [{ date: "2026-12-20", title: "前の曲", artist: "だれか", artistId: "", mood: "うれしい", why: "" }] } }, null);
  await office(page, "2026-12-29");
  await expect.poll(async () => ((await st(page)) || {}).kind, { timeout: 10_000 }).toBe("mood");
  const cards = talk(page).locator(".prn-card");
  await expect(cards).toHaveCount(6);
  const s1 = await st(page);
  expect(s1.cards.every((c) => c.album && albumOf(byId.get(c.id)).t === c.title), "6枚とも代表アルバム").toBe(true);
  await expect(cards.locator(".prn-card-kind")).toHaveCount(6);
  await expect(cards.first().locator(".prn-card-kind")).toHaveText("アルバム");
  await expect(act(page, "ほかの曲を見る")).toHaveCount(1);
  const c0 = s1.cards[0], n0 = byId.get(c0.id);
  await cards.first().click();
  await expect(talk(page).locator(".prn-song")).toContainText(`アルバム『${c0.title}』`);
  await act(page, "選ばない").click();
  // 「▶ 聴く」はアーティスト名とアルバム名で探す
  const href = await talk(page).locator("a.prn-listen").getAttribute("href");
  const q = decodeURIComponent(new URL(href).searchParams.get("q"));
  expect(q).toContain(c0.title);
  expect(q).toContain(n0.name);
  const m = await mem(page);
  expect(m.diary.map((e) => [e.date, e.title, e.kind || ""])).toEqual([["2026-12-20", "前の曲", ""], ["2026-12-29", c0.title, "album"]]);
  // 日記の日・気分ごと・コピーでもアルバムと分かる。前の曲はそのまま
  await page.evaluate(() => window.Mystery.close());
  await office(page, "2026-12-29");
  await wall(page).locator('.prn-cal-day[data-date="2026-12-29"]').click();
  await expect(wall(page).locator(".prn-day-song")).toContainText(`アルバム『${c0.title}』`);
  await wall(page).locator('.prn-cal-day[data-date="2026-12-20"]').click();
  await expect(wall(page).locator(".prn-day-song")).toHaveText("「前の曲」 だれか");
  await wall(page).locator(".prn-tab", { hasText: "気分ごと" }).click();
  await expect(wall(page).locator(".prn-mood-list li", { hasText: c0.title })).toContainText("アルバム『");
  const copied = await page.evaluate(async () => {
    let got = "";
    if (navigator.clipboard) navigator.clipboard.writeText = (t) => { got = t; return Promise.resolve(); };
    document.querySelector(".mys-panel.office .prn-diary-copy").click();
    await new Promise((r) => setTimeout(r, 100));
    return got;
  });
  expect(copied).toContain(`2026-12-29 -: アルバム ${c0.title}`);
  expect(copied).toContain("2026-12-20 うれしい: 前の曲 / だれか");
});

test("今日の気分（071）: 日本の学校の教室をよく使う人には、日本の人のカードが出る", async ({ page }) => {
  test.setTimeout(90_000);
  await start(page, { "school.visits": { "jp:rock": 9, rock: 2 } }, null);
  await office(page, "2026-12-29");
  await expect.poll(async () => ((await st(page)) || {}).kind, { timeout: 10_000 }).toBe("mood");
  await expect(talk(page).locator(".prn-card")).toHaveCount(6);
  const s1 = await st(page);
  expect(s1.cards.slice(0, 2).map((c) => c.why)).toEqual(["よく行く日本のロックの教室から", "よく行く日本のロックの教室から"]);
  expect(s1.cards.slice(0, 2).every((c) => room0(byId.get(c.id)) === "rock")).toBe(true);
  expect(s1.cards.map((c) => [c.id, !!byId.get(c.id).jp]).filter((x) => !x[1]), "6枚とも日本の人").toEqual([]);
});

test("今日の気分（071）: カードと日記は、字が15px以上、押す所が44px以上で、画面からはみ出さない（いちばん長いアルバム名でも）", async ({ page }) => {
  test.setTimeout(90_000);
  // いちばん長い代表アルバム名の人をハートに入れ、曲のデータからは外す（アルバムのカードになる）
  const LONG = GRAPH.nodes.filter((n) => !n.music_only && albumOf(n)).sort((a, b) => albumOf(b).t.length - albumOf(a).t.length)[0];
  const sg = { _: "確認用", songs: Object.fromEntries(Object.entries(SONGS.songs).filter(([k]) => k !== LONG.id)) };
  await start(page, { hearts: { v: 1, hearts: [{ id: LONG.id, name: LONG.name, ja: LONG.ja || "" }] },
    "principal.v1": { ...OLD, diary: [{ date: "2026-12-20", title: albumOf(LONG).t, artist: LONG.name, artistId: LONG.id, mood: "うれしい", why: "", kind: "album" }] } }, sg);
  await office(page, "2026-12-29");
  await expect.poll(async () => ((await st(page)) || {}).kind, { timeout: 10_000 }).toBe("mood");
  await expect(talk(page).locator(".prn-card")).toHaveCount(6);
  await expect(talk(page).locator(`.prn-card.album[data-id="${LONG.id}"] .prn-card-t`)).toHaveText(albumOf(LONG).t);
  await wall(page).locator('.prn-cal-day[data-date="2026-12-20"]').click();
  await expect(wall(page).locator(".prn-day")).toBeVisible();
  const bad = await page.evaluate(() => {
    const out = [], W = innerWidth;
    for (const e of document.querySelectorAll(".mys-panel.office .prn-cards *, .mys-panel.office .prn-cards, .mys-panel.office .prn-diary *")) {
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const s = getComputedStyle(e);
      if ([...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) && parseFloat(s.fontSize) < 15) out.push(`${e.className} 文字 ${s.fontSize}`);
      if (e.matches("button, a") && (r.height < 44 || r.width < 44)) out.push(`${e.className} 大きさ ${Math.round(r.width)}×${Math.round(r.height)}`);
      if (r.left < -1 || r.right > W + 1) out.push(`${e.className} 横にはみ出す ${Math.round(r.left)}〜${Math.round(r.right)}`);
      // 枠（カード・日の札）の中に収まる
      const box = e.closest(".prn-card, .prn-day");
      if (box && box !== e) { const b = box.getBoundingClientRect(); if (r.left < b.left - 1 || r.right > b.right + 1) out.push(`${e.className} 枠からはみ出す`); }
    }
    return out;
  });
  expect(bad).toEqual([]);
});

test("今日の気分: カードは写真の右に題と名前が並び、下のカードを押しても次の問いが見える", async ({ page }) => {
  await start(page, {}, null);
  await office(page);
  const cards = talk(page).locator(".prn-card");
  await expect(cards).toHaveCount(6);
  for (let i = 0; i < 6; i++) {
    const r = await cards.nth(i).evaluate((c) => {
      const f = c.querySelector(".prn-card-face"), t = c.querySelector(".prn-card-t").getBoundingClientRect(), box = c.getBoundingClientRect();
      return { face: f ? f.getBoundingClientRect().right : box.left, left: t.left, room: box.right - t.left, w: box.width };
    });
    expect(r.left, "題は写真の右").toBeGreaterThanOrEqual(r.face);
    expect(r.room / r.w, "題の幅が細くならない").toBeGreaterThan(0.6);
  }
  await cards.last().click();
  const v = await talk(page).evaluate((t) => ({ top: t.getBoundingClientRect().top, body: t.closest(".mys-body").getBoundingClientRect().top }));
  expect(v.top, "校長の言葉が画面の上に隠れない").toBeGreaterThanOrEqual(v.body - 1);
});
