// 教室と職員室のドット絵（指示書 007）の確認。前は公開中のページ（main）、後はこのブランチ。
// 画像は tests/screens/007/ に残し、CI ではログにも出す（「SHOT 名前 番号/数 base64」の行。作業する人がログから画像に戻す）
const { test, expect } = require("@playwright/test");
const { slowCPU, COMPARE, watch } = require("./cpu-speed");
require("./tour-off")(test);
const fs = require("fs");
const path = require("path");

const PUBLIC = "https://raijyo.github.io/school-of-rock-blackboard/index.html";
const NOON = "2026-12-24T03:00:00Z"; // 日本時間の昼
const ROOMS = ["rock", "blues", "jazz", "soul", "hiphop", "pop", "electronic", "folk", "reggae", "classical"];

async function shot(page, testInfo, name) {
  const dir = path.join(__dirname, "screens", "007");
  fs.mkdirSync(dir, { recursive: true });
  const buf = await page.screenshot({ path: path.join(dir, `${testInfo.project.name}_${name}.png`) });
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${name} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
}
const scene = (page) => page.evaluate(() => window.School && window.School._debug && window.School._debug().scene);
async function openRoom(page, base, hash, id, speed = 4) {
  await page.goto("about:blank");
  await page.goto(`${base}${hash}`, { timeout: 30_000 });
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  await page.evaluate((r) => window.School.enterClassroom(r), id);
  await expect.poll(async () => (await page.evaluate(() => window.School._room())).scene, { timeout: 15_000 }).toBe("classroom");
  await page.evaluate((k) => window.School._speed(k), speed);
}

for (const [when, base] of [["前", PUBLIC], ["後", "index.html"]]) {
  for (const [label, hash, id] of [["職員室", "#/staff/", null], ["ロック", "#/", "rock"], ["クラシック", "#/", "classical"], ["ヒップホップ", "#/", "hiphop"], ["日本のロック", "#/jp/", "rock"]]) {
    test(`ドット絵の画像（007）: ${label}・${when}`, async ({ page }, testInfo) => {
      const errs = [];
      page.on("pageerror", (e) => errs.push(String(e)));
      await page.clock.setFixedTime(new Date(NOON));
      try {
        if (id) await openRoom(page, base, hash, id);
        else {
          await page.goto(`${base}${hash}`, { timeout: 30_000 });
          await expect.poll(async () => (await page.evaluate(() => window.School && window.School._staff && window.School._staff().scene)), { timeout: 30_000 }).toBe("staff");
        }
      } catch (e) {
        test.skip(when === "前", `開けなかった: ${e}`);
        throw e;
      }
      await page.waitForTimeout(id ? 3600 : 2500);
      await shot(page, testInfo, `${label}_${when}`);
      if (when === "後") expect(errs, "JavaScript のエラー").toEqual([]);
    });
  }
}

test("ドット絵（007）: 1ドットが画面の画素の整数倍（偶数）で、キャンバスが引き伸ばされていない", async ({ page }) => {
  await openRoom(page, "index.html", "#/", "rock");
  const r = await page.evaluate(() => window.School._room());
  console.log(`教室: 1ドット ${r.dot} 画素（画面の倍率 ${r.dpr}）、キャンバス ${r.canvasW} 画素 / 表示 ${r.cssW} px`);
  expect(Number.isInteger(r.dot)).toBe(true);
  expect(r.dot % 2, "半ドットも整数の画素").toBe(0);
  expect(Math.abs(r.cssW * r.dpr - r.canvasW), "キャンバスを引き伸ばさない").toBeLessThan(0.6);
  const img = await page.evaluate(() => getComputedStyle(document.getElementById("school-canvas")).imageRendering);
  expect(["pixelated", "crisp-edges"]).toContain(img);
});

test("先生の樹形図（007）: ロックの教室の最初の樹形図は、半分以上がロックの教室の人。10教室の顔ぶれ", async ({ page }, testInfo) => {
  const lines = [];
  for (const id of ROOMS) {
    await openRoom(page, "index.html", "#/", id);
    const t = await page.evaluate(() => {
      const r = window.School._room();
      return { center: r.tree.center, items: r.tree.items, room: r.id };
    });
    const info = await page.evaluate(async (t) => {
      const g = await (await fetch("data/graph.json")).json();
      const B = new Map(g.nodes.map((n) => [n.id, n]));
      const nm = (id) => { const n = B.get(id); return { name: n.ja || n.name, since: n.since, inRoom: n.rooms.includes(t.room) }; };
      return { center: nm(t.center), L: t.items.filter((x) => x.side === "L").map((x) => ({ ...nm(x.id), kind: x.kind })), R: t.items.filter((x) => x.side === "R").map((x) => ({ ...nm(x.id), kind: x.kind })) };
    }, t);
    const f = (x) => `${x.name}（${x.since}${x.inRoom ? "" : "・ほかの教室"}${x.kind && x.kind !== "influence" ? "・点線" : ""}）`;
    lines.push(`${id}: ${f(info.center)} ／ 左 ${info.L.map(f).join("、")} ／ 右 ${info.R.map(f).join("、")}`);
    const max = testInfo.project.name === "PC" ? 3 : 2;
    expect(info.L.length).toBeLessThanOrEqual(max);
    expect(info.R.length).toBeLessThanOrEqual(max);
    if (id === "rock") {
      const all = [info.center, ...info.L, ...info.R];
      expect(all.filter((x) => x.inRoom).length * 2, "ロックの教室の人が半分以上").toBeGreaterThanOrEqual(all.length);
    }
  }
  console.log(`TREES ${testInfo.project.name}\n${lines.join("\n")}`);
});

test("速さ（007）: CPU を4倍遅くしても、教室と職員室の描画が平均30fps以上", async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith("スマホ"), "スマホの設定で測る");
  await openRoom(page, "index.html", "#/", "rock", 1);
  const cpu = await slowCPU(page, "教室と職員室");
  const measure = () => page.evaluate(() => new Promise((ok) => {
    let n = 0; const t0 = performance.now();
    const f = () => { n++; if (performance.now() - t0 < 5000) requestAnimationFrame(f); else ok((n * 1000) / (performance.now() - t0)); };
    requestAnimationFrame(f);
  }));
  await page.waitForTimeout(1500);
  const wr = await watch(page);
  const fpsRoom = await measure();
  console.log(`CPU091 教室を測っている間 ${await wr.stop()}`);
  let room4 = null, staff4 = null;
  if (COMPARE) { await cpu.set(4); await page.waitForTimeout(500); room4 = await measure(); await cpu.set(cpu.rate); }
  await page.evaluate(() => { location.hash = "#/staff/"; });
  await expect.poll(async () => (await page.evaluate(() => window.School._staff().scene)), { timeout: 30_000 }).toBe("staff");
  await page.waitForTimeout(1500);
  const fpsStaff = await measure();
  if (COMPARE) { await cpu.set(4); await page.waitForTimeout(500); staff4 = await measure(); console.log(`CPU091 教室と職員室（比べるため、今までの4倍） 機械の速さ=${cpu.ms.toFixed(1)}ms 倍率=4.00 結果=教室 ${room4.toFixed(1)}コマ/秒 職員室 ${staff4.toFixed(1)}コマ/秒`); }
  await cpu.set(1);
  cpu.line(`教室 ${fpsRoom.toFixed(1)}コマ/秒 職員室 ${fpsStaff.toFixed(1)}コマ/秒`);
  console.log(`FPS 教室 ${fpsRoom.toFixed(1)} 職員室 ${fpsStaff.toFixed(1)}（CPU 倍率 ${cpu.rate.toFixed(2)}、5秒の平均）`);
  expect(fpsRoom).toBeGreaterThanOrEqual(30);
  expect(fpsStaff).toBeGreaterThanOrEqual(30);
});

test("10の教室（007）: 名札を隠した絵", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "PC で撮る");
  test.setTimeout(120_000);
  await page.clock.setFixedTime(new Date(NOON));
  for (const id of ROOMS) {
    await openRoom(page, "index.html", "#/", id);
    await page.addStyleTag({ content: "#school-overlay { visibility: hidden !important; }" });
    await page.waitForTimeout(400);
    await shot(page, testInfo, `名札なし_${id}`);
  }
});

test("人の絵（007）: 見本を描く", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "PC で1回だけ");
  await page.goto("index.html#/");
  await expect.poll(() => scene(page), { timeout: 30_000 }).toBe("corridor");
  const url = await page.evaluate(() => window.School._peopleSheet(4));
  const buf = Buffer.from(url.split(",")[1], "base64");
  const dir = path.join(__dirname, "screens", "007");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "人の見本.png"), buf);
  if (process.env.CI) {
    const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
    for (let i = 0; i < n; i++) console.log(`SHOT 人の見本 ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
  }
});
