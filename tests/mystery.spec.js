// 指示書 042 の確認: 謎解き 第1章。何もない状態から、画面の操作だけで校長室に入って種明かしを見るまで。
// 3つの謎はどの順でも解ける。間違い・足りないもの・合わない組み合わせには、手がかりになる返事が出る。
const { test, expect } = require("@playwright/test");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const M = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "mystery.json"), "utf8"));
const GRAPH = require("./graph-data").loadGraph();
const BYID = new Map(GRAPH.nodes.map((n) => [n.id, n]));

test.beforeEach(async ({ page }, testInfo) => {
  testInfo.jsErrors = [];
  page.on("pageerror", (e) => testInfo.jsErrors.push(String(e)));
});
test.afterEach(async ({}, testInfo) => {
  expect(testInfo.jsErrors, "JavaScript のエラー").toEqual([]);
});
const fresh = (page) => page.addInitScript(() => {
  try {
    if (!sessionStorage.getItem("m042")) { localStorage.clear(); sessionStorage.setItem("m042", "1"); }
    for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
  } catch (_) { /* 使えなくてもよい */ }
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
const dbg = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug());
const mem = (page) => page.evaluate(() => window.Mystery._mem());
const ready = (page) => page.evaluate(() => !!(window.Mystery && window.Mystery.ready() && window.Items && window.Items.ready()));
async function corridor(page, hash = "#/") {
  await page.goto("about:blank");
  await page.goto(`index.html${hash}`);
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 30_000 }).toBe("corridor");
  await expect.poll(() => ready(page), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(300);
}
async function classroom(page, roomId) {
  await corridor(page);
  await page.evaluate((r) => window.School.enterClassroom(r), roomId);
  await expect.poll(async () => (await page.evaluate(() => window.School._room())).scene, { timeout: 15_000 }).toBe("classroom");
  await page.evaluate(() => window.School._speed(4));
  await expect.poll(async () => (await page.evaluate(() => window.School._room())).phase, { timeout: 20_000 }).toBe("seated");
}
async function staffRoom(page) {
  await page.goto("about:blank");
  await page.goto("index.html#/staff/");
  await expect.poll(async () => page.evaluate(() => window.School && window.School._staff && window.School._staff().scene), { timeout: 30_000 }).toBe("staff");
  await expect.poll(() => ready(page), { timeout: 10_000 }).toBe(true);
  await page.waitForTimeout(300);
}
async function musicRoom(page) {
  await page.goto("about:blank");
  await page.goto("index.html#/music/");
  await expect(page.locator("#music-room")).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => ready(page), { timeout: 10_000 }).toBe(true);
}
// 押せるものを押す（廊下では見える所まで寄ってから）。吹き出しの言葉とボタンを返す
async function press(page, id) {
  const t = (await page.evaluate(() => window.School._touchables())).find((q) => q.id === id);
  expect(t, `${id} が押せる`).toBeTruthy();
  if (t.world != null) { await page.evaluate((x) => window.School._look(x), t.world); await page.waitForTimeout(250); }
  await page.evaluate(() => { for (const x of document.querySelectorAll("#school-overlay .tap-say")) x.remove(); });
  return page.evaluate((x) => window.School._fire(x), id);
}
const sayBtn = (page, label) => page.locator("#school-overlay .tap-say button", { hasText: label }).click();
const panel = (page) => page.locator(".mys-panel:not([hidden])");
const closePanel = (page) => panel(page).locator(".mys-close").click();
async function openMysteryTab(page) {
  await page.locator("#items-open").click();
  await page.locator(".items-tab[data-tab=mystery]").click();
  await expect(page.locator(".mys-items")).toBeVisible();
}
// ノート（指示書 061）を学校の中の「📓 ノート」のボタンから開く
async function openNote(page) {
  await expect(page.locator(".mys-note-open")).toBeVisible({ timeout: 5000 });
  await page.locator(".mys-note-open").click();
  await expect(panel(page).locator(".mys-notebook")).toBeVisible();
}

// ---- 謎ごとの手順（画面の操作だけ）
async function solveBox(page, wrongFirst) {
  await classroom(page, "classical");
  expect((await press(page, "prop-left")).text).toContain("破れた紙（左）");
  expect((await press(page, "prop-right")).text).toContain("破れた紙（右）");
  await openMysteryTab(page);
  if (wrongFirst && (await page.locator("[data-mitem=m-frame-rj]").count())) {
    await page.locator("[data-mitem=m-paper-a] .mys-combine").click();
    await page.locator("[data-mitem=m-frame-rj] .mys-combine").click();
    await expect(page.locator(".mys-items .mys-say"), "合わない組み合わせ").toContainText("組み合わせられない");
  }
  await page.locator("[data-mitem=m-paper-a] .mys-combine").click();
  await page.locator("[data-mitem=m-paper-b] .mys-combine").click();
  await expect(page.locator(".mys-items .mys-say")).toContainText("ぴったり");
  await expect(page.locator("[data-mitem=m-paper]")).toBeVisible();
  await page.locator(".items-close").click();
  await musicRoom(page);
  await page.locator(".music-mbox").click();
  await expect(panel(page)).toBeVisible();
  await panel(page).locator(".mys-flip").click();
  await expect(panel(page).locator(".mys-box")).toContainText(String(M.puzzles.box.year));
  const key = (j) => panel(page).getByRole("button", { name: j, exact: true }).click();
  if (wrongFirst) {
    for (const j of ["ド", "レ", "ミ", "ファ"]) await key(j);
    await expect(panel(page).locator(".mys-say"), "間違いの返事").toContainText("開かない");
  }
  for (const j of ["シ♭", "ラ", "ド", "シ"]) await key(j);
  await expect(panel(page).locator(".mys-say.ok")).toContainText("バッハ");
  await closePanel(page);
}
async function solveLock(page, wrongFirst) {
  await classroom(page, "jazz");
  expect((await press(page, "prop-left")).text).toContain("切り抜き");
  await staffRoom(page);
  const r = await press(page, "s-drawer");
  expect(r.text).toContain("ジャズの先生");
  await sayBtn(page, "番号を回す");
  await expect(panel(page)).toBeVisible();
  // 初めは 1900。そのまま開けると、手がかりの返事
  await panel(page).locator(".mys-open").click();
  await expect(panel(page).locator(".mys-say"), "1900 のときの返事").toContainText(M.puzzles.lock.trapSay.slice(0, 8));
  if (wrongFirst) {
    await panel(page).locator(".mys-up").nth(3).click();
    await panel(page).locator(".mys-up").nth(3).click();
    await panel(page).locator(".mys-open").click();
    await expect(panel(page).locator(".mys-say")).toContainText("開かない");
    await panel(page).locator(".mys-down").nth(3).click();
  } else await panel(page).locator(".mys-up").nth(3).click();
  await panel(page).locator(".mys-open").click();
  await expect(panel(page).locator(".mys-say.ok")).toContainText("ルイ・アームストロング");
  await closePanel(page);
}
async function solveFrames(page) {
  await classroom(page, "blues");
  expect((await press(page, "prop-right")).text).toContain("額");
  await classroom(page, "rock");
  expect((await press(page, "prop-left")).text).toContain("額");
  await corridor(page);
  await press(page, "spot-frames");
  await sayBtn(page, "額を並べ替える");
  await expect(panel(page)).toBeVisible();
  await expect(panel(page).locator(".mys-frame.empty")).toHaveCount(0);
  // 動かす額、入れたい場所の順に押す（引きずらない）。答えの順になるまで
  const order = M.puzzles.frames.order;
  for (let i = 0; i < 5; i++) {
    const cur = (await mem(page)).frames;
    if (cur[i] === order[i]) continue;
    const j = cur.indexOf(order[i]);
    await panel(page).locator(`.mys-frame[data-i="${j}"]`).click();
    await panel(page).locator(`.mys-frame[data-i="${i}"]`).click();
  }
  await expect(panel(page).locator(".mys-say.ok")).toContainText("ブラインド・ウィリー・ジョンソン");
  await closePanel(page);
}
async function solveDoor(page, testInfo) {
  await corridor(page);
  const r = await press(page, "spot-principal");
  await sayBtn(page, "レコードをはめる");
  await expect(panel(page).locator(".mys-slot.on")).toHaveCount(3);
  await expect(panel(page).locator(".mys-last"), "次にすることが書いてある").toContainText("名前を当てると開く");
  const inp = panel(page).locator(".mys-name-in");
  await inp.fill(BYID.get(M.puzzles.name.three[0]).name);
  await panel(page).locator(".mys-answer").click();
  await expect(panel(page).locator(".mys-say"), "違う人の返事").toBeVisible();
  await inp.fill(BYID.get(M.puzzles.name.answer).name);
  await panel(page).locator(".mys-answer").click();
  // 校長室は画面（指示書 074）。種明かしと集めたものは、ノートの中へ移した
  await expect(page.locator("#office")).toBeVisible();
  await expect(page).toHaveURL(/#\/office\/$/);
  if (testInfo) await shot(page, testInfo, "042_校長室");
  await page.evaluate(() => window.Mystery.openNote());
  await expect(panel(page).locator(".mys-reveal")).toContainText("ゴールデンレコード");
  await expect(panel(page).locator(".mys-track")).toHaveCount(27);
  await page.evaluate(() => window.Mystery.close());
  return r;
}

test("謎解き（042・061）: データの決まり（謎4つ、ヒント2段、文書は100字まで、ゴールデンレコード27曲、出てくる人が graph.json にいる）", async () => {
  expect(Object.keys(M.puzzles).sort()).toEqual(["box", "frames", "lock", "name"]);
  for (const p of Object.values(M.puzzles)) expect(p.hints.length).toBe(2);
  for (const d of Object.values(M.docs)) expect(d.text.length).toBeLessThanOrEqual(100);
  expect(M.golden.length).toBe(27);
  for (const t of M.golden) for (const id of t.ids || []) expect(BYID.get(id), `ゴールデンレコード ${t.n}`).toBeTruthy();
  for (const id of [M.puzzles.box.person, M.puzzles.lock.person, M.puzzles.name.answer, ...M.puzzles.name.three, ...M.puzzles.frames.order]) expect(BYID.get(id), id).toBeTruthy();
  expect(String(BYID.get(M.puzzles.lock.person).year)).toBe(M.puzzles.lock.answer);
});

test("謎解き（042）: 始めるまでは何も増えない。校長室の扉と日誌のほかに押せるものは出ず、職員室の引き出しもない", async ({ page }) => {
  await fresh(page);
  await corridor(page);
  const ids = (await page.evaluate(() => window.School._touchables())).map((t) => t.id);
  expect(ids).toContain("spot-principal");
  expect(ids).toContain("spot-diary");
  expect(ids).not.toContain("spot-frames");
  expect((await mem(page)).started).toBe(false);
  await staffRoom(page);
  expect((await page.evaluate(() => window.School._touchables())).map((t) => t.id)).not.toContain("s-drawer");
  await musicRoom(page);
  await expect(page.locator(".music-mbox")).toHaveCount(0);
});

test("謎解き（042）: 何もない状態から、画面の操作だけで校長室に入って種明かしを見るまで行ける。間違い・足りないもの・合わない組み合わせにも返事が出る。開き直しても続きから", async ({ page }, testInfo) => {
  test.setTimeout(240_000);
  await fresh(page);
  await corridor(page);
  // 落ちている日誌を押すと始まる
  const d = await press(page, "spot-diary");
  expect(d.text).toContain("校長の日誌 1");
  await shot(page, testInfo, "042_廊下の端");
  expect((await mem(page)).started).toBe(true);
  // レコードが足りないときの扉
  const door = await press(page, "spot-principal");
  expect(door.text, "足りないとき").toContain("0 / 3");
  await sayBtn(page, "扉を調べる");
  await expect(panel(page)).toContainText("はめたレコード 0 / 3");
  // 次に調べる場所は、扉には出ない。ノートで押した人にだけ、1か所ずつ（指示書 061）
  await expect(panel(page).locator(".mys-next")).toHaveCount(0);
  await shot(page, testInfo, "042_扉");
  await panel(page).locator(".mys-note-btn").click();
  await expect(panel(page).locator(".mys-notebook")).toBeVisible();
  await expect(panel(page).locator(".mys-next")).toHaveCount(0);
  await panel(page).locator(".mys-next-btn").click();
  await expect(panel(page).locator(".mys-next")).toHaveCount(1);
  await closePanel(page);
  await expect(panel(page), "ノートを閉じると扉に戻る").toContainText("はめたレコード 0 / 3");
  await closePanel(page);
  // 額が足りないときの額の壁
  await press(page, "spot-frames");
  await sayBtn(page, "額を並べ替える");
  await expect(panel(page).locator(".mys-say")).toContainText("足りない");
  await closePanel(page);
  await solveFrames(page);
  // 開き直しても続きから
  await page.reload();
  await expect.poll(() => ready(page), { timeout: 20_000 }).toBe(true);
  expect((await mem(page)).solved.frames, "開き直しても残る").toBe(true);
  await solveBox(page, true);
  await solveLock(page, true);
  // ノートに、記録（解けた3つ）と、見つけた手掛かり（解けた印と分かったこと）（指示書 061）
  await corridor(page);
  await openNote(page);
  await expect(panel(page).locator(".mys-progress li.done")).toHaveCount(3);
  await expect(panel(page).locator(".mys-entry").first()).toBeVisible();
  await expect(panel(page).locator(".mys-entry.solved")).toHaveCount(3);
  await closePanel(page);
  // 持ち物の「謎解き」はアイテムだけ
  await openMysteryTab(page);
  await expect(page.locator(".mys-items .mys-card").first()).toBeVisible();
  await expect(page.locator(".items-panel .mys-next, .items-panel .mys-doc, .items-panel .mys-hint-btn")).toHaveCount(0);
  await shot(page, testInfo, "042_持ち物の謎解き");
  await page.locator(".items-close").click();
  await solveDoor(page, testInfo);
  await expect(page.locator("#office .ofc-tag"), "校長は raijyo（指示書 063）").toContainText("校長 raijyo");
  await expect(page.locator(".mys-away"), "「外出中」の紙はもうない").toHaveCount(0);
  // 開いたあとはいつでも入れる。「← 戻る」で廊下の校長室の扉の前へ（指示書 074）
  await page.locator("#office .ofc-back").click();
  await expect.poll(async () => ((await dbg(page)) || {}).scene, { timeout: 10_000 }).toBe("corridor");
  await page.waitForTimeout(300);
  const again = await press(page, "spot-principal");
  expect(again.buttons).toContain("校長室に入る");
  // デバッグで全部そろえた記録は、ここまで画面で解いた人の記録と同じ形（指示書 070）
  const natural = await mem(page);
  const filled = await page.evaluate(() => { window.Mystery.debugFill(); return window.Mystery._mem(); });
  const uniq = (a) => [...new Set(a)].sort();
  const keys = (m) => uniq(m.notes.map((x) => x.k).filter((k) => !k.startsWith("say:") && !k.startsWith("back:")));
  for (const f of ["have", "used", "placed"]) expect(uniq(filled[f]), f).toEqual(uniq(natural[f]));
  expect(filled.solved).toEqual(natural.solved);
  expect(filled.frames).toEqual(natural.frames);
  expect(filled.answerName).toEqual(natural.answerName);
  expect(filled.started).toBe(true);
  expect(typeof filled.doneAt).toBe(typeof natural.doneAt);
  for (const k of keys(natural)) expect(keys(filled), `ノートの ${k.split(":")[0]}`).toContain(k);
  for (const d of natural.docs) expect(filled.docs).toContain(d);
  expect(Object.keys(filled).sort(), "記録の項目も同じ").toEqual(Object.keys(natural).sort());
});

test("謎解き（042）: 額が先に並べてあって、残りを掛けて順がそろったときも、レコードが手に入る。そろう前は明かりの数が出る", async ({ page }) => {
  const P = M.puzzles.frames, miss = Object.keys(P.missing);
  const put = async (frames) => {
    await page.goto("about:blank");
    await page.goto("index.html#/");
    await expect.poll(() => ready(page), { timeout: 20_000 }).toBe(true);
    await page.evaluate(([fr, have]) => { localStorage.setItem("mystery.v1", JSON.stringify({ started: true, have, docs: ["diary1"], frames: fr })); }, [frames, Object.values(P.missing)]);
    await corridor(page);
    await press(page, "spot-frames");
    await sayBtn(page, "額を並べ替える");
  };
  await fresh(page);
  const o = P.order;
  await put([o[0], o[1], o[2], o[4], o[3]]);
  await expect(panel(page).locator(".mys-lit"), "惜しい並び").toContainText("明かり 3 / 4");
  expect((await mem(page)).have).not.toContain(P.reward);
  // 最後の1枚を先頭へ、1回で動かせる（raijyo さんが止まった並び）
  await put([o[1], o[2], o[3], o[4], o[0]]);
  await expect(panel(page).locator(".mys-lit")).toContainText("明かり 3 / 4");
  await panel(page).locator('.mys-frame[data-i="4"]').click();
  await panel(page).locator('.mys-frame[data-i="0"]').click();
  await expect(panel(page).locator(".mys-say.ok")).toContainText("ブラインド・ウィリー・ジョンソン");
  await put(o.map((id) => (miss.includes(id) ? null : id)));
  await expect(panel(page).locator(".mys-say.ok")).toContainText("ブラインド・ウィリー・ジョンソン");
  expect((await mem(page)).have).toContain(P.reward);
});

test("謎解き（042）: 3つの謎は、6通りの順番のどれで解いても詰まない", async ({ page }) => {
  test.skip(test.info().project.name !== "PC", "順番を全部試すのは PC だけ（スマホは上の確認で最後まで行く）");
  test.setTimeout(600_000);
  const orders = [["box", "lock", "frames"], ["box", "frames", "lock"], ["lock", "box", "frames"], ["lock", "frames", "box"], ["frames", "box", "lock"], ["frames", "lock", "box"]];
  const f = { box: (p) => solveBox(p, false), lock: (p) => solveLock(p, false), frames: (p) => solveFrames(p) };
  for (const o of orders) {
    // 記録を消すためだけに学校を1回開いていたのをやめ、同じサイトの小さなファイルで消す（消してから開く学校は同じ。指示書 121）
    await page.goto("data/teachers.json");
    await page.evaluate(() => { localStorage.clear(); for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1"); });
    await corridor(page);
    await press(page, "spot-principal"); // 扉を押しても始まる
    expect((await mem(page)).started, o.join("→")).toBe(true);
    for (const k of o) await f[k](page);
    await solveDoor(page, null);
    expect((await mem(page)).solved, o.join("→")).toEqual({ box: true, lock: true, frames: true, name: true });
  }
});

test("謎解き（042・074）: 解き終えた人のノートに、種明かしと解いた日がある。校長室は画面で開く", async ({ page }) => {
  test.setTimeout(120_000);
  await fresh(page);
  await corridor(page);
  await page.evaluate(() => { const m = window.Mystery.peek(); m.started = true; m.solved = { box: true, lock: true, frames: true, name: true }; m.doneAt = "2026-12-25"; });
  await press(page, "spot-principal");
  await sayBtn(page, "校長室に入る");
  await expect(page.locator("#office")).toBeVisible();
  await page.evaluate(() => window.Mystery.openNote());
  await expect(panel(page).locator(".mys-date")).toContainText("2026年12月25日");
  await expect(panel(page).locator(".mys-explains .mys-explain")).toHaveCount(4);
});

test("謎解き（042）: localStorage が使えなくてもエラーにならず、その場では始められる", async ({ page }) => {
  await page.addInitScript(() => {
    const bad = () => { throw new Error("blocked"); };
    Object.defineProperty(window, "localStorage", { get: bad, configurable: true });
  });
  await corridor(page);
  const r = await press(page, "spot-diary");
  expect(r.text).toContain("校長の日誌 1");
  expect((await mem(page)).started).toBe(true);
});

test("謎解き（042・061）: 仕掛けの画面のボタンは44px以上、文字は15px以上。ノートの「謎解きを最初から」は 041 の持ち物を残して消す", async ({ page }) => {
  await fresh(page);
  await corridor(page);
  await press(page, "spot-locker"); // 041 のアイテム（ドラムのスティック）
  await press(page, "spot-diary");
  await musicRoom(page);
  await page.locator(".music-mbox").click();
  const r = await panel(page).evaluate((p) => [...p.querySelectorAll("button")].filter((b) => b.offsetParent).map((b) => {
    const x = b.getBoundingClientRect();
    return { t: b.textContent.trim(), w: x.width, h: x.height, fs: parseFloat(getComputedStyle(b).fontSize) };
  }));
  for (const b of r) {
    expect(b.h, `「${b.t}」の高さ`).toBeGreaterThanOrEqual(44);
    expect(b.w, `「${b.t}」の幅`).toBeGreaterThanOrEqual(44);
    expect(b.fs, `「${b.t}」の文字`).toBeGreaterThanOrEqual(15);
  }
  // ノート（仕掛けの画面から開ける）の文字も15px以上
  await panel(page).locator(".mys-note-btn").click();
  const fs = await panel(page).locator(".mys-notes").evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  expect(fs, "ノートの文字").toBeGreaterThanOrEqual(15);
  await panel(page).locator(".mys-reset-btn").click();
  await panel(page).locator(".mys-reset-yes").click();
  expect((await mem(page)).started).toBe(false);
  expect(await page.evaluate(() => window.Items.has("sticks")), "041 の持ち物は残る").toBe(true);
});
