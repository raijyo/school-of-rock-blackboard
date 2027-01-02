// 指示書 117 の確認: 高さか幅の決まった箱に、今のデータでいちばん長い名前・曲名・知らせを入れ、
// スマホ（360×740 と 360×640）と PC（1280×800 と 1920×1080）で、中の物どうしが重ならない・箱や画面の外に出ない・押せる物が44以上、の3つを見る。
// ときどきしか出ない物（知らせ・その人の言葉）は、出した状態で見る。偽物の YouTube のプレーヤー（tests/fake-yt.js）を使う
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");
const { mockDB } = require("./mock-db");

const DATA = path.join(__dirname, "..", "docs", "data");
const J = (f) => JSON.parse(fs.readFileSync(path.join(DATA, f), "utf8"));
const longest = (xs) => xs.filter(Boolean).reduce((a, b) => (String(b).length > String(a).length ? b : a), "");

// ---- 今のデータでいちばん長いもの
const PL = J("playlists.json"), SS = J("story_songs.json").songs, PS = J("principal_stories.json"), G = J("graph.json"), Q = J("quotes.json");
const LESSONS = J("lessons/index.json").ids.map((id) => J(`lessons/${id}.json`));
const ALBUMS = PS.talks.flatMap((t) => t.albums || []);
const L = {
  title: longest([...Object.values(PL).flatMap((l) => (Array.isArray(l) ? l.map((x) => x.title) : [])), ...Object.values(SS).map((x) => x.song), ...ALBUMS.map((a) => a.song), ...LESSONS.flatMap((x) => x.albums.flatMap((a) => (a.tracks || []).map((t) => t.title)))]),
  name: longest(G.nodes.map((n) => n.name)),
  ja: longest(G.nodes.map((n) => n.ja)),
  album: longest(G.nodes.flatMap((n) => (n.albums || []).map((a) => a.t))),
  quote: longest(Q.map((q) => q.ja)),
  where: longest(Q.map((q) => q.where)),
  speaker: longest(Q.map((q) => q.speaker)),
};
const ROCK_TEACHER = J("teachers.json").world.rock;

// 教室と職員室の人を、いちばん長い名前・アルバム名・言葉にする（データのファイルを、読むときに書きかえる）
async function longPeople(page, ids) {
  await page.route("**/data/graph.json*", async (r) => {
    const res = await r.fetch();
    const g = await res.json();
    for (const n of g.nodes) if (ids(n)) { n.name = L.name; if (n.ja) n.ja = L.ja; n.albums = [{ t: L.album, y: 1999 }, ...(n.albums || [])]; }
    await r.fulfill({ response: res, json: g });
  });
  await page.route("**/data/quotes.json*", async (r) => {
    const res = await r.fetch();
    const q = await res.json();
    const add = G.nodes.filter(ids).map((n) => ({ id: n.id, name: L.name, text: "x", ja: L.quote, where: L.where, date: "1999-01-01", url: "https://example.com/", checked_at: "2027-01-01", speaker: L.speaker }));
    await r.fulfill({ response: res, json: [...add, ...q] });
  });
}

test.use({ trace: "off", video: "off" });
test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
  await page.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (r) => r.abort());
  await page.addInitScript(() => {
    try {
      if (sessionStorage.getItem("lt117")) return;
      sessionStorage.setItem("lt117", "1");
      localStorage.clear();
      for (const k of ["corridor", "classroom", "staff", "board", "music", "tour"]) localStorage.setItem(`touch.tour.${k}`, "1");
    } catch (_) { /* よい */ }
  });
  // 箱の中を調べる: 中の物（押せる物・字・絵）どうしが重ならない、箱と画面の外に出ない、押せる物が44以上
  await page.addInitScript(() => {
    window.__inspect = (sel, o = {}) => {
      const out = [];
      const roots = [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== "hidden");
      if (!roots.length) return [`${sel} が見えない`];
      const vw = document.documentElement.clientWidth, vh = innerHeight;
      // 謎解きの窓では、中の字（アイテムの名前など）を記録に出さない
      const name = (e) => `${e.className && typeof e.className === "string" ? `.${e.className.split(/\s+/)[0]}` : e.tagName.toLowerCase()}${o.hideText ? "" : `「${(e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 14)}」`}`;
      const vis = (e) => { const s = getComputedStyle(e); return e.getClientRects().length && s.visibility !== "hidden" && s.display !== "none" && +s.opacity !== 0 && (!e.checkVisibility || e.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true })) && !e.closest("details:not([open]) > :not(summary)"); };
      for (const root of roots) {
        const R = root.getBoundingClientRect();
        if (R.left < -0.5 || R.top < -0.5 || R.right > vw + 0.5 || R.bottom > vh + 0.5) out.push(`${name(root)}: 箱が画面の外（${Math.round(R.left)},${Math.round(R.top)}〜${Math.round(R.right)},${Math.round(R.bottom)}）`);
        const act = (e) => e.matches("button, a[href], input, select, textarea, [role=button]");
        const own = (e) => [...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
        const items = [...root.querySelectorAll("*")].filter((e) => vis(e) && !e.closest(o.skip || "#__none") && (act(e) || own(e) || e.matches("img, canvas, iframe, .rp-yt, .hd-yt, .ss-yt, .ofc-yt, .tag-face, .fake-yt")));
        // 見えている所: スクロールする箱（縦）で切れた分は除く。overflow で隠れて切れた所は「切れる」
        const clip = (e, r0) => {
          let r = { left: r0.left, right: r0.right, top: r0.top, bottom: r0.bottom };
          for (let a = e.parentElement; a; a = a.parentElement) {
            const s = getComputedStyle(a);
            if (s.overflowX !== "visible" || s.overflowY !== "visible") {
              const ar = a.getBoundingClientRect();
              if (/auto|scroll/.test(s.overflowY)) { r.top = Math.max(r.top, ar.top); r.bottom = Math.min(r.bottom, ar.bottom); }
              else if (r.bottom > ar.bottom + 1.5 || r.top < ar.top - 1.5) return { cut: `${name(a)} の中で上か下が切れる` };
              if (r.right > ar.right + 1.5 || r.left < ar.left - 1.5) return { cut: `${name(a)} の中で横が切れる` };
            }
            if (a === root) break;
          }
          return r.bottom - r.top > 0.5 ? r : null;
        };
        const rects = new Map();
        for (const e of items) {
          const list = [];
          for (const r0 of act(e) || !own(e) ? [e.getBoundingClientRect()] : [...e.getClientRects()]) {
            if (r0.width < 0.5 || r0.height < 0.5) continue;
            const r = clip(e, r0);
            if (r && r.cut) { out.push(`${name(e)}: ${r.cut}`); break; }
            if (r) list.push(r);
          }
          rects.set(e, list);
        }
        for (const e of items) {
          const list = rects.get(e);
          if (!list.length) continue;
          for (const r of list) {
            const pad = own(e) ? 1 : 0.5;
            if (r.left < R.left - pad || r.right > R.right + pad || r.top < R.top - pad || r.bottom > R.bottom + pad) { out.push(`${name(e)}: 箱の外に出る`); break; }
            if (r.left < -pad || r.right > vw + pad || r.top < -pad || r.bottom > vh + pad) { out.push(`${name(e)}: 画面の外に出る`); break; }
          }
          if (act(e) && !(o.small || []).some((x) => e.matches(x))) { const r = e.getBoundingClientRect(); if (r.width < 43.5 || r.height < 43.5) out.push(`${name(e)}: 押せる大きさが ${Math.round(r.width)}×${Math.round(r.height)}`); }
        }
        // 重なり（入れ子の物どうしは見ない）
        const shown = items.filter((e) => rects.get(e).length);
        for (let i = 0; i < shown.length; i++) for (let j = i + 1; j < shown.length; j++) {
          const a = shown[i], b = shown[j];
          if (a.contains(b) || b.contains(a)) continue;
          if (o.allow && o.allow.some(([x, y]) => (a.matches(x) && b.matches(y)) || (a.matches(y) && b.matches(x)))) continue;
          let hit = false;
          for (const p of rects.get(a)) for (const q of rects.get(b)) if (Math.min(p.right, q.right) - Math.max(p.left, q.left) > 1 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 1) hit = true;
          if (hit) out.push(`${name(a)} と ${name(b)} が重なる`);
        }
      }
      return [...new Set(out)];
    };
  });
});
test.afterEach(async ({ page }, testInfo) => {
  await page.close().catch(() => {});
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});

// スマホは2つの高さ、PC は2つ（1280×800 と、広い画面の 1920×1080: 指示書 128）
const SIZES = (testInfo) => (testInfo.project.name === "PC" ? [[1280, 800], [1920, 1080]] : [[360, 740], [360, 640]]);
const useFakeYT = (page, cfg) => page.addInitScript((c) => { window.__fakeYT = c; }, cfg);
const scene = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene);
// 44より小さくてよい物: PC の音量のつまみ（校長室と同じ高さ36。マウスだけで使う）
const SMALL = ["input[type=range]"];
const found = {}; // 見つかった所（報告用に、CI の記録に出す）
async function look(page, testInfo, label, sel, o) {
  const bad = await page.evaluate(([s, x]) => window.__inspect(s, x), [sel, { small: SMALL, ...(o || {}) }]);
  const vp = page.viewportSize();
  const key = `${label}（${vp.width}×${vp.height}）`;
  if (bad.length) { found[key] = bad; console.log(`LONGTEXT ${testInfo.project.name} ${key}: ${bad.join(" / ")}`); }
  expect.soft(bad, key).toEqual([]);
}
async function eachSize(page, testInfo, fn) {
  for (const [w, h] of SIZES(testInfo)) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(500);
    await fn(w, h);
  }
}
async function toRock(page) {
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(600);
  await page.locator(".plate-label").first().click();
  await expect.poll(async () => (await page.evaluate(() => window.School._room())).scene, { timeout: 20_000 }).toBe("classroom");
  await page.evaluate(() => window.School._speed(4));
  await expect.poll(async () => (await page.evaluate(() => window.School._room())).phase, { timeout: 20_000 }).toBe("seated");
  await page.evaluate(() => window.School._holdTeacher && window.School._holdTeacher(true));
  await expect.poll(() => page.evaluate(() => !!window.RoomPlayer), { timeout: 15_000 }).toBe(true);
}
const loadRP = (page) => page.evaluate(() => window.RoomPlayer || window.loadFresh("roomplayer.js").then((c) => { const sc = document.createElement("script"); sc.textContent = c; document.body.append(sc); }));

test("長い文（117）: 教室のプレーヤー。いちばん長い曲名と人の名前、「かけられないので次の曲」の知らせを出した状態", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await useFakeYT(page, { dur: 600, bad: ["lt_bad_0001"], code: 150 });
  await toRock(page);
  await page.evaluate((x) => window.RoomPlayer.start("rock", "ロック", [{ video_id: "lt_bad_0001", title: x.title, artist: x.name }, { video_id: "lt_ok_00001", title: x.title, artist: x.name }], 0), L);
  await expect(page.locator("#rp-dock .rp-msg")).not.toBeEmpty({ timeout: 10_000 });
  await eachSize(page, testInfo, () => look(page, testInfo, "教室のプレーヤー", "#rp-dock"));
});

test("長い文（122）: 移ったあとの小さくしたプレーヤー。いちばん長い曲名と人の名前で、廊下・図書室・解説に移った状態（スマホの横向きも）", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await useFakeYT(page, { dur: 900 });
  await toRock(page);
  await page.evaluate((x) => window.RoomPlayer.start("rock", "ロック", [{ video_id: "lt_ok_00122", title: x.title, artist: x.name }, { video_id: "lt_ok_00123", title: x.title, artist: x.name }], 0), L);
  await expect(page.locator("#rp-dock")).toBeVisible({ timeout: 10_000 });
  const sizes = testInfo.project.name === "PC" ? [[1280, 800]] : [[360, 740], [360, 640], [740, 360]];
  for (const [h, n] of [["#/library/", "図書室"], ["#/deep/0383dadf-2a4e-4d10-a46a-e9e041da8eb3", "解説"], ["#/", "廊下"]]) {
    await page.evaluate((x) => { location.hash = x; }, h);
    await expect(page.locator("#rp-dock.mini")).toBeVisible({ timeout: 20_000 });
    for (const [w, hh] of sizes) {
      await page.setViewportSize({ width: w, height: hh });
      await page.waitForTimeout(600);
      await look(page, testInfo, `小さくしたプレーヤー（${n}）`, "#rp-dock");
    }
    if (testInfo.project.name !== "PC") await page.setViewportSize({ width: 360, height: 740 });
  }
});

test("長い文（123）: 解説の「次に読む」。解説のある人を全部いちばん長い名前と題にし、「読んだ」の印も出した状態", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const ST = J("stories/index.json").people, Q = "0383dadf-2a4e-4d10-a46a-e9e041da8eb3";
  const title = longest(Object.values(ST).map((x) => x.title));
  await longPeople(page, (n) => !!ST[n.id]);
  await page.route("**/data/stories/index.json*", async (r) => {
    const res = await r.fetch();
    const j = await res.json();
    for (const v of Object.values(j.people)) v.title = title;
    await r.fulfill({ response: res, json: j });
  });
  await page.addInitScript(([ids, q]) => { try { if (!localStorage.getItem("school.read")) localStorage.setItem("school.read", JSON.stringify({ v: 1, people: Object.fromEntries(ids.filter((k) => k !== q).map((k) => [k, { at: Date.now(), deep: true, n: 1 }])), lessons: {} })); } catch (_) { /* よい */ } }, [Object.keys(ST), Q]);
  await page.goto(`index.html#/deep/${Q}`);
  await expect(page.locator("#deep .deep-title")).toBeVisible({ timeout: 30_000 });
  await eachSize(page, testInfo, async () => {
    await page.locator("#deep .deep-scroll").evaluate((e) => { e.scrollTop = e.scrollHeight; e.dispatchEvent(new Event("scroll")); });
    await expect(page.locator("#deep .deep-next-go").first()).toBeVisible({ timeout: 5000 });
    // 箱ごと見えるように、箱の頭を画面の上へ
    await page.locator("#deep .deep-next").evaluate((e) => e.scrollIntoView({ block: "start" }));
    await page.waitForTimeout(300);
    await expect(page.locator("#deep .deep-next-read").first()).toBeVisible();
    await look(page, testInfo, "解説の「次に読む」", "#deep .deep-next");
  });
});

test("長い文（124）: その年の音楽。1971年の曲・アルバム・始めた人を、いちばん長い曲名・アルバム名・名前にした状態（曲をかけている間も）", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await useFakeYT(page, { dur: 900 });
  const y71 = (v) => /1971/.test(String(v || ""));
  await longPeople(page, (n) => y71(n.since) || (n.albums || []).some((a) => a.y === 1971));
  await page.route("**/data/playlists.json*", async (r) => {
    const res = await r.fetch();
    const j = await res.json();
    for (const l of Object.values(j)) if (Array.isArray(l)) for (const x of l) if (y71(x.year)) x.title = L.title;
    await r.fulfill({ response: res, json: j });
  });
  await page.goto("index.html#/year/1971");
  await expect(page.locator("#year .yr-title")).toHaveText("1971年", { timeout: 40_000 });
  await eachSize(page, testInfo, () => look(page, testInfo, "その年の音楽", "#year", { skip: ".yr-strip, .yr-room" }));
  await page.locator("#year .yr-play").first().click();
  await expect(page.locator("#rp-dock")).toBeVisible({ timeout: 10_000 });
  await eachSize(page, testInfo, async () => { await look(page, testInfo, "その年の音楽（曲をかけている間）", "#year", { skip: ".yr-strip, .yr-room" }); await look(page, testInfo, "年のプレーヤー", "#rp-dock"); });
  // 年の教室の絵（指示書 127）: 絵の上の物は絵に重ねて置くので、上の確認からは外し、ここで名札と押せる大きさを見る
  await eachSize(page, testInfo, async () => {
    await page.locator("#year .yr-room").scrollIntoViewIfNeeded();
    const seats = await page.locator("#year .yr-seat").all();
    expect(seats.length, "1971年の席").toBeGreaterThan(0);
    for (const b of seats) { const r = await b.boundingBox(); expect(r.width >= 44 && r.height >= 44, `席の押せる大きさ ${r.width}×${r.height}`).toBe(true); }
    const h = await page.locator("#year .yr-room > .tap-help").boundingBox();
    expect(h.width >= 44 && h.height >= 44, "「？」の押せる大きさ").toBe(true);
    const rb = await page.locator("#year .yr-room").boundingBox(), vw = page.viewportSize().width;
    expect(rb.x >= 0 && rb.x + rb.width <= vw + 0.5 && h.x + h.width <= vw + 0.5, "絵と「？」は横にはみ出さない").toBe(true);
    await page.locator("#year .yr-seat").first().click();
    await expect(page.locator("#year .yr-tag")).toBeVisible();
    await look(page, testInfo, "年の教室の名札", "#year .yr-tag");
    await page.locator("#year .yr-tag .pop-x").click();
  });
});

test("長い文（125）: 今日の時間割。4つの行を、いちばん長い名前・曲名・解説の題にした状態（曲をかけている間も）", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await useFakeYT(page, { dur: 900 });
  await longPeople(page, () => true);
  await page.route("**/data/playlists.json*", async (r) => {
    const res = await r.fetch();
    const j = await res.json();
    for (const l of Object.values(j)) if (Array.isArray(l)) for (const x of l) x.title = L.title;
    await r.fulfill({ response: res, json: j });
  });
  const SI = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "stories", "index.json"), "utf8"));
  const longTitle = longest(Object.values(SI.people || {}).map((x) => x.title));
  await page.route("**/data/stories/index.json*", async (r) => {
    const res = await r.fetch();
    const j = await res.json();
    for (const x of Object.values(j.people || {})) x.title = longTitle;
    await r.fulfill({ response: res, json: j });
  });
  await page.goto("index.html#/today/");
  await expect(page.locator("#today .tt-row")).toHaveCount(4, { timeout: 40_000 });
  await eachSize(page, testInfo, () => look(page, testInfo, "今日の時間割", "#today"));
  await page.locator('#today .tt-row[data-i="0"] .tt-go').click();
  await expect(page.locator("#rp-dock")).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#today .tt-row[data-i="0"] .tt-next')).toBeVisible();
  await eachSize(page, testInfo, async () => { await look(page, testInfo, "今日の時間割（曲をかけている間）", "#today"); await look(page, testInfo, "時間割のプレーヤー", "#rp-dock"); });
});

test("長い文（117）: 黒板のプレーヤー（人の名前のボタンつき）。いちばん長い名前と曲名、「かけられませんでした」の知らせ", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await useFakeYT(page, { dur: 600, bad: ["lt_bad_0002"], code: 150 });
  await page.goto("index.html#/room/rock/");
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await loadRP(page);
  await page.evaluate((x) => window.RoomPlayer.start("rock", x.name, [{ video_id: "lt_bad_0002", title: x.title, artist: x.name }], 0, "b10bbbfc-cf9e-42e0-be17-e2c3e1d2600d", { label: x.name, to() {} }), L);
  await expect(page.locator("#rp-dock .rp-msg")).not.toBeEmpty({ timeout: 10_000 });
  await eachSize(page, testInfo, () => look(page, testInfo, "黒板のプレーヤー", "#rp-dock"));
});

test("長い文（117）: 生徒手帳の「聴いた曲」の行と、手帳のプレーヤー。いちばん長い曲名と名前、「今かけられません」の知らせ", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await useFakeYT(page, { dur: 600, bad: ["lt_bad_0003"] });
  await page.addInitScript((x) => {
    if (sessionStorage.getItem("lt117h")) return;
    sessionStorage.setItem("lt117h", "1");
    localStorage.setItem("heard.v1", JSON.stringify({ v: 1, songs: [{ v: "lt_bad_0003", t: x.title, a: x.name, i: "", p: "校長室", at: Date.now() }] }));
  }, L);
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.evaluate(() => window.__handbook.open());
  await expect(page.locator("#handbook .hb-heard li").first()).toBeVisible({ timeout: 15_000 });
  await page.locator("#handbook .hd-play").first().click();
  await expect(page.locator("#hd-dock .hd-msg")).not.toBeEmpty({ timeout: 10_000 });
  await eachSize(page, testInfo, async () => {
    await look(page, testInfo, "手帳のプレーヤー", "#hd-dock");
    await page.locator("#handbook .hb-heard li").first().scrollIntoViewIfNeeded();
    await look(page, testInfo, "手帳の「聴いた曲」の行", "#handbook .hb-heard li");
  });
});

test("長い文（117）: 探す窓の曲の段と、探した曲のプレーヤー。いちばん長い曲名と名前", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await useFakeYT(page, { dur: 600, bad: ["lt_bad_0004"] });
  await mockDB(page);
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.locator("#school .school-top .search-open").click();
  await page.locator("#hall-search-input").fill("rock and roll");
  await expect(page.locator("#search-sheet .sheet-songs li").first()).toBeVisible({ timeout: 10_000 });
  await page.evaluate((x) => {
    const S = window.SongSearch, n = S._nodes().find((q) => q.name === "The Beatles");
    window.Requests.liveSheet(S.section([0, 1, 2, 3, 4].map((i) => ({ title: x.title, year: "1999", video: i ? `lt_ok_0000${i}` : "lt_bad_0004", node: { ...n, name: x.name, ja: x.ja } }))));
  }, L);
  await page.locator("#search-sheet .ss-play").first().click();
  await expect(page.locator("#ss-dock .ss-msg")).not.toBeEmpty({ timeout: 10_000 });
  await eachSize(page, testInfo, async () => {
    await look(page, testInfo, "探す窓", "#search-sheet");
    await look(page, testInfo, "探した曲のプレーヤー", "#ss-dock");
  });
});

test("長い文（117）: 教室の名札。先生と四すみの生徒を、いちばん長い名前・アルバム名・その人の言葉にする", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  await useFakeYT(page, { dur: 600 });
  await longPeople(page, (n) => (n.rooms || []).includes("rock"));
  await toRock(page);
  await page.waitForTimeout(800);
  const pick = async () => {
    const all = (await page.evaluate(() => window.School._touchables())).filter((t) => t.person && t.x != null);
    const kids = all.filter((t) => t.id !== "teacher");
    const by = (f) => kids.reduce((a, b) => (f(b) < f(a) ? b : a));
    return [...new Map([all.find((t) => t.id === "teacher"), by((t) => t.x + t.y), by((t) => -t.x + t.y), by((t) => t.x - t.y), by((t) => -t.x - t.y)].filter(Boolean).map((t) => [t.id, t])).values()];
  };
  await eachSize(page, testInfo, async () => {
    await page.waitForTimeout(600);
    for (const t of await pick()) {
      await page.evaluate(() => window.School._resetTouch());
      await page.mouse.click(t.x, t.y);
      await expect(page.locator("#school-overlay .name-tag")).toBeVisible();
      await page.waitForTimeout(900); // 曲のボタンは、データを見てから足す
      await look(page, testInfo, `教室の名札（${t.id === "teacher" ? "先生" : t.id.slice(0, 10)}）`, "#school-overlay .name-tag");
      if (process.env.LT_SHOT && t.id !== "teacher" && page.viewportSize().height === 740) await page.screenshot({ path: `${process.env.LT_SHOT}_名札_${t.id.slice(2, 10)}.png` });
    }
  });
});

test("長い文（117）: 職員室の先生のメニュー。いちばん長い名前とその人の言葉", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const T = J("teachers.json").world;
  const ids = new Set(Object.values(T));
  await longPeople(page, (n) => ids.has(n.id));
  await page.goto("index.html#/staff/");
  await expect.poll(() => page.evaluate(() => window.School && window.School._staff && window.School._staff().scene), { timeout: 30_000 }).toBe("staff");
  await page.waitForTimeout(800);
  const rooms = Object.keys(T);
  await eachSize(page, testInfo, async () => {
    await page.waitForTimeout(600);
    for (const r of [rooms[0], rooms[Math.floor(rooms.length / 2)], rooms[rooms.length - 1]]) {
      await page.evaluate(() => window.School._resetTouch());
      await page.evaluate((x) => window.School._fire(`t-${x}`), r);
      await expect(page.locator("#school-overlay .staff-menu")).toBeVisible();
      await look(page, testInfo, `職員室のメニュー（${r}）`, "#school-overlay .staff-menu");
      if (process.env.LT_SHOT && page.viewportSize().height === 740) await page.screenshot({ path: `${process.env.LT_SHOT}_職員室_${r}.png` });
    }
  });
});

test("長い文（117）: 持ち物の窓とノートの窓。アイテムと手掛かりを全部持った状態", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await expect.poll(() => page.evaluate(() => !!(window.Mystery && window.Mystery.ready() && window.Items && window.Items.ready && window.Items.ready())), { timeout: 20_000 }).toBe(true);
  await page.evaluate(() => { window.Mystery.debugFill(); window.Items.fillAll(); });
  await eachSize(page, testInfo, async () => {
    await page.evaluate(() => window.Items.open());
    await expect(page.locator(".items-panel")).toBeVisible();
    const tabs = await page.locator(".items-panel .items-tab").all();
    for (const tab of tabs) {
      await tab.click();
      await page.waitForTimeout(200);
      await look(page, testInfo, `持ち物の窓（${tabs.indexOf(tab) + 1}つ目の札）`, ".items-panel", { hideText: true, small: SMALL });
    }
    await page.evaluate(() => window.Items.close());
    await page.evaluate(() => window.Mystery.openNote());
    await expect(page.locator(".mys-panel")).toBeVisible();
    await look(page, testInfo, "ノートの窓", ".mys-panel", { hideText: true, small: SMALL });
    await page.evaluate(() => window.Mystery.close());
  });
});

test("長い文（117）: 地図の名札（模型と一覧）", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(600);
  await eachSize(page, testInfo, async () => {
    await page.evaluate(() => window.School.openMap());
    await expect(page.locator("#school-bigmap")).toBeVisible();
    await page.waitForTimeout(1500);
    if (await page.locator("#school-bigmap .c3-bld").count()) await look(page, testInfo, "地図の名札（模型）", "#school-bigmap", { allow: [[".bigmap-plan", "*"]], small: SMALL });
    await page.evaluate(() => { const v = document.querySelector("#school-bigmap .bigmap-view"); if (document.getElementById("school-bigmap").dataset.view === "model") v.click(); });
    await page.waitForTimeout(500);
    await look(page, testInfo, "地図の名札（一覧）", "#school-bigmap", { small: SMALL });
    await page.evaluate(() => window.School.closeMap());
  });
});

test("長い文（117）: 案内の文（廊下のツアーの話しかけと1場面目、黒板の案内の全部の場面）", async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  let scenes = 0;
  const see = async (label) => { await expect(page.locator(".tour-box:not([hidden])")).toBeVisible({ timeout: 15_000 }); await page.waitForTimeout(700); await eachSize(page, testInfo, () => look(page, testInfo, label, ".tour-box:not([hidden])")); scenes++; };
  // 黒板の案内（「？」で開き、「次へ」で進む）
  await page.goto("index.html#/room/rock/");
  await expect(page.locator("#classroom")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(800);
  await page.locator("#board-guide").click();
  for (let i = 0; i < 8; i++) {
    await see(`黒板の案内の${i + 1}場面目`);
    const next = page.locator(".tour-box .tour-btn", { hasText: /^次へ$/ });
    if (!(await next.count())) break;
    await next.first().click();
    await page.waitForTimeout(900);
  }
  // 廊下のツアー（話しかけと1場面目。2場面目からは、案内のとおりに押して進む。tests/tour.spec.js が見る）
  await page.evaluate(() => { const c = document.querySelector(".tour-box:not([hidden]) .tour-btn:last-child"); if (c) c.click(); location.hash = "#/"; });
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.waitForTimeout(800);
  // 画面の大きさを変えると案内は閉じるので、大きさごとに始め直す
  await eachSize(page, testInfo, async () => {
    await page.evaluate(() => window.Tour.intro());
    await expect(page.locator(".tour-box:not([hidden]) .tour-btn.main")).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(700);
    await look(page, testInfo, "廊下のツアーの話しかけ", ".tour-box:not([hidden])");
    await page.evaluate(() => document.querySelector(".tour-box:not([hidden]) .tour-btn.main").click());
    await expect(page.locator(".tour-box:not([hidden]) .tour-count")).toBeVisible({ timeout: 15_000 });
    await page.waitForTimeout(700);
    await look(page, testInfo, "廊下のツアーの1場面目", ".tour-box:not([hidden])");
    scenes++;
    await page.evaluate(() => window.Tour.stop && window.Tour.stop());
  });
  console.log(`LONGTEXT-TOUR ${testInfo.project.name} ${scenes}場面`);
  expect(scenes, "案内の場面を見た数").toBeGreaterThanOrEqual(3);
});

test("長い文（117）: 校長室の曲名の欄。いちばん長い曲名", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const M1 = J("mystery.json");
  const solvedM1 = { started: true, have: [], used: [], docs: [], solved: Object.fromEntries(Object.keys(M1.puzzles).map((k) => [k, true])), placed: [], frames: null, hints: {}, doneAt: "2026-12-30", lastSay: "", notes: [], noteSeen: 0 };
  const songs = Object.fromEntries(ALBUMS.map((a, i) => [`${a.artist_id || a.artist}::${a.title}`, { song: L.title, video_id: `test${String(i).padStart(7, "0")}`, seconds: 180 }]));
  await page.route("**/data/principal_songs.json*", (r) => r.fulfill({ json: { songs } }));
  await page.route("**/data/principal_stories.json*", async (r) => { const res = await r.fetch(); const j = await res.json(); for (const t of j.talks) for (const a of t.albums || []) if (a.song) a.song = L.title; await r.fulfill({ response: res, json: j }); });
  await page.addInitScript(([m1]) => {
    window.__fakeYT = { dur: 600 };
    if (sessionStorage.getItem("o117")) return;
    sessionStorage.setItem("o117", "1");
    localStorage.setItem("mystery.v1", JSON.stringify(m1));
    localStorage.setItem("principal.v1", JSON.stringify({ thanked: true }));
  }, [solvedM1]);
  await page.goto("index.html#/office/");
  await expect(page.locator("#office")).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => { window.__officeSpeed = 20; });
  await expect(page.locator("#office .ofc-s-title")).toContainText(L.title, { timeout: 60_000 });
  await page.evaluate(() => { window.__officeSpeed = 1; });
  await eachSize(page, testInfo, async () => {
    await page.waitForTimeout(500);
    await look(page, testInfo, "校長室の曲名の欄", "#office .ofc-song");
  });
});

test("長い文（120）: 2人をつなぐ道。7人の道で、全員をいちばん長い名前にし、曲をかけてプレーヤーも出した状態", async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await useFakeYT(page, { dur: 600 });
  const SEVEN = new Set(["9efff43b-3b29-4082-824e-bc82f646f93d", "309c62ba-7a22-4277-9f67-4a162526d18a"]);
  // 道の7人（The Doors から Beck）を、全部いちばん長い名前にする（道の選び方は名前を見ないので、同じ7人）
  await longPeople(page, () => true);
  await page.goto("index.html#/path/9efff43b-3b29-4082-824e-bc82f646f93d/309c62ba-7a22-4277-9f67-4a162526d18a/");
  await expect(page.locator("#path .path-step")).toHaveCount(7, { timeout: 30_000 });
  await expect.poll(() => page.locator("#path .path-play").count(), { timeout: 15_000 }).toBeGreaterThan(0);
  await expect(page.locator("#path .path-step").first()).toContainText(L.name);
  expect(SEVEN.size).toBe(2);
  await eachSize(page, testInfo, () => look(page, testInfo, "2人をつなぐ道", "#path"));
  await page.locator("#path .path-all").click();
  await expect(page.locator("#rp-dock")).toBeVisible({ timeout: 10_000 });
  await eachSize(page, testInfo, async () => { await look(page, testInfo, "2人をつなぐ道（曲をかけている間）", "#path"); await look(page, testInfo, "道のプレーヤー", "#rp-dock"); });
});

test("長い文（117）: 図書室の本の札と表紙。いちばん長い名前の本", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await page.goto("index.html#/library/");
  await expect(page.locator("#library .lib-book").first()).toBeAttached({ timeout: 30_000 });
  const k = await page.evaluate(() => [...document.querySelectorAll("#library .lib-book[data-k]")].reduce((a, b) => ((b.title || "").length > (a.title || "").length ? b : a)).dataset.k);
  await eachSize(page, testInfo, async () => {
    const book = page.locator(`#library .lib-book[data-k="${k}"]`).first();
    await book.scrollIntoViewIfNeeded();
    await look(page, testInfo, "図書室の本の札", `#library .lib-book[data-k="${k}"]`);
    await book.click();
    await expect(page.locator("#library .lib-cover")).toBeVisible();
    await look(page, testInfo, "図書室の表紙", "#library .lib-cover > *");
    await page.keyboard.press("Escape");
    await page.evaluate(() => { const c = document.querySelector("#library .lib-cover"); if (c && !c.hidden) c.click(); });
  });
});

test.afterAll(() => { if (Object.keys(found).length) console.log(`LONGTEXT まとめ ${JSON.stringify(found)}`); });

// ---------------------------------------------------------------- 広い画面（指示書 128）
// PC の3つの大きさで、その年の音楽と2人をつなぐ道が、片側に寄らず（片側の空きが横幅の3分の1まで）、はみ出さず、重ならない。
// 小さくしたプレーヤー（122）が出て幅が縮んだときも。キーボードで進む順番が、見た目の並び（年は左の列の上から下、次に右の列。道は左から右、次の段）と合う
const WIDE = [[1280, 800], [1600, 900], [1920, 1080]];
const SEVEN_PATH = "#/path/9efff43b-3b29-4082-824e-bc82f646f93d/309c62ba-7a22-4277-9f67-4a162526d18a/";
async function sides(page, sel) {
  return page.evaluate((s) => {
    let L = Infinity, R = -Infinity;
    for (const e of document.querySelectorAll(s)) { const b = e.getBoundingClientRect(); if (b.width < 2 || b.height < 2) continue; L = Math.min(L, b.left); R = Math.max(R, b.right); }
    const v = document.querySelector("#year:not([hidden]), #path:not([hidden])").getBoundingClientRect();
    return { left: Math.round(L - v.left), right: Math.round(v.right - R), w: Math.round(v.width), over: document.querySelector("#year:not([hidden]), #path:not([hidden])").scrollWidth - Math.round(v.width) };
  }, sel);
}
// Tab を押して進んだ順に、押せる物の位置を集める
async function tabOrder(page, start, within, n) {
  await page.locator(start).first().focus();
  const out = [];
  for (let i = 0; i < n; i++) {
    const r = await page.evaluate((w) => {
      const e = document.activeElement;
      if (!e || !e.closest(w)) return null;
      const b = e.getBoundingClientRect();
      return { x: b.left, y: b.top + window.scrollY + (e.closest("#year, #path") || document.body).scrollTop, col: e.closest(".yr-col-songs") ? 0 : e.closest(".yr-col-more") ? 1 : -1, step: e.closest(".path-step") ? [e.closest(".path-step").getBoundingClientRect().left, e.closest(".path-step").getBoundingClientRect().top + (e.closest("#path") || document.body).scrollTop] : null };
    }, within);
    if (!r) break;
    out.push(r);
    await page.keyboard.press("Tab");
  }
  return out;
}
test("広い画面（128）: その年の音楽と2人をつなぐ道。PC の3つの大きさと、小さくしたプレーヤーが出た状態で、片側に寄らず、はみ出さず、重ならない。キーボードの順番も見た目どおり", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "PC の広い画面の確認");
  test.setTimeout(240_000);
  await useFakeYT(page, { dur: 900 });
  await longPeople(page, () => true);
  const yearOK = async (what) => {
    for (const [w, h] of WIDE) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(700);
      await look(page, testInfo, `広い画面: その年の音楽${what}`, "#year", { skip: ".yr-strip, .yr-room" });
      const sd = await sides(page, "#year .yr-head, #year .yr-room, #year .yr-col, #year .yr-strip");
      expect(sd.over, `その年の音楽${what}（${w}×${h}）: 横にはみ出さない`).toBeLessThanOrEqual(0);
      expect(Math.max(sd.left, sd.right), `その年の音楽${what}（${w}×${h}）: 片側の空き ${JSON.stringify(sd)}`).toBeLessThanOrEqual(sd.w / 3);
      const cols = await page.evaluate(() => [...document.querySelectorAll("#year .yr-col")].map((e) => { const b = e.getBoundingClientRect(); return [b.left, b.right, b.top]; }));
      expect(cols.length).toBe(2);
      if (sd.w >= 1024 + 24) expect(cols[1][0], `（${w}×${h}）曲とアルバムが2列に並ぶ`).toBeGreaterThan(cols[0][1]);
      else expect(cols[1][2], `（${w}×${h}）狭いときは1列`).toBeGreaterThan(cols[0][2]);
      const rb = await page.locator("#year .yr-room").boundingBox(), hb = await page.locator("#year .yr-room > .tap-help").boundingBox();
      const vr = await page.evaluate(() => document.querySelector("#year").getBoundingClientRect().right);
      expect(rb.x >= 0 && hb.x + hb.width <= vr + 0.5, `（${w}×${h}）教室の絵と「？」が画面の中`).toBe(true);
    }
  };
  const pathOK = async (what) => {
    for (const [w, h] of WIDE) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(700);
      await look(page, testInfo, `広い画面: 2人をつなぐ道${what}`, "#path");
      const sd = await sides(page, "#path .path-head, #path .path-step, #path .path-tools");
      expect(sd.over, `道${what}（${w}×${h}）: 横にはみ出さない`).toBeLessThanOrEqual(0);
      expect(Math.max(sd.left, sd.right), `道${what}（${w}×${h}）: 片側の空き ${JSON.stringify(sd)}`).toBeLessThanOrEqual(sd.w / 3);
      const st = await page.evaluate(() => [...document.querySelectorAll("#path .path-step")].map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top)]; }));
      expect(st[1][0], `（${w}×${h}）道は横に並ぶ`).toBeGreaterThan(st[0][0]);
    }
  };
  // その年の音楽（いちばん長い名前で）
  await page.goto("index.html#/year/1971");
  await expect(page.locator("#year .yr-title")).toHaveText("1971年", { timeout: 40_000 });
  await yearOK("");
  // キーボード: 「順に聴く」から Tab で進むと、左の列（曲）を上から下、次に右の列（アルバム・始めた人）を上から下
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.waitForTimeout(500);
  const yo = await tabOrder(page, "#year .yr-all", "#year .yr-body", 40);
  expect(yo.length).toBeGreaterThan(10);
  for (let i = 1; i < yo.length; i++) {
    expect(yo[i].col >= yo[i - 1].col, `年の画面の Tab ${i}: 列が戻らない`).toBe(true);
    if (yo[i].col === yo[i - 1].col) expect(yo[i].y >= yo[i - 1].y - 1, `年の画面の Tab ${i}: 同じ列では上から下`).toBe(true);
  }
  expect(yo.some((r) => r.col === 1), "Tab で右の列まで進む").toBe(true);
  // 2人をつなぐ道（7人、いちばん長い名前で）
  await page.goto(`index.html${SEVEN_PATH}`);
  await expect(page.locator("#path .path-step")).toHaveCount(7, { timeout: 30_000 });
  await expect.poll(() => page.locator("#path .path-play").count(), { timeout: 15_000 }).toBeGreaterThan(0);
  await pathOK("");
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.waitForTimeout(500);
  const po = (await tabOrder(page, "#path .path-who", "#path .path-list", 30)).filter((r) => r.step);
  expect(po.length).toBeGreaterThanOrEqual(7);
  for (let i = 1; i < po.length; i++) {
    const [x0, y0] = po[i - 1].step, [x1, y1] = po[i].step;
    expect(y1 > y0 + 1 || (Math.abs(y1 - y0) <= 1 && x1 >= x0), `道の Tab ${i}: 左から右、次の段へ（${x0},${y0} → ${x1},${y1}）`).toBe(true);
  }
  // 小さくしたプレーヤー: 道で曲をかけてから年の画面へ（右に小さいプレーヤーが出て、その分狭くなる）
  await page.locator("#path .path-all").click();
  await expect(page.locator("#rp-dock")).toBeVisible({ timeout: 10_000 });
  await page.evaluate(() => { location.hash = "#/year/1971"; });
  await expect(page.locator("#rp-dock.mini")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("#year .yr-title")).toHaveText("1971年", { timeout: 20_000 });
  await yearOK("（小さくしたプレーヤー）");
  // 年の画面で曲をかけてから道へ
  await page.locator("#year .yr-play").first().click();
  await expect.poll(() => page.evaluate(() => (window.RoomPlayer._state() || {}).room), { timeout: 10_000 }).toMatch(/year/);
  await page.evaluate((h) => { location.hash = h; }, SEVEN_PATH);
  await expect(page.locator("#path .path-step")).toHaveCount(7, { timeout: 30_000 });
  await expect(page.locator("#rp-dock.mini")).toBeVisible({ timeout: 20_000 });
  await pathOK("（小さくしたプレーヤー）");
});
