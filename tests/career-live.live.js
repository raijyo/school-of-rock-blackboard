// 指示書 075: 進路相談室を、本物の Wikidata・Wikipedia の返事で確かめる。黒板にいない20人を1人ずつ入れて、最後まで相談する。
// 問い合わせは1人ずつ、間を空ける。結果は表にして、ログ（LIVE で始まる行）と tests/live-out/career.md に書く
const { test, expect } = require("@playwright/test");
const fs = require("fs");
const path = require("path");

// 分けたデータ（graph_more.json。指示書 077）も足した形で読む（ジャンル・アルバムを使うため）
const GRAPH = require("./graph-data").loadGraph();
// graph.json にいないことを、この確認の初めにも確かめる（いたら表に書いて飛ばす）
const PEOPLE = [
  // 日本の人（data/jp_rooms_check.md の、見つからなかった人から5人）
  "吾妻光良", "陳信輝", "思い出野郎Aチーム", "田我流", "KEMURI",
  "toe", "七尾旅人", "中村佳穂", "Ovall", "民謡クルセイダーズ",
  // 海外の人
  "Khruangbin", "Tinariwen", "Nubya Garcia", "Snarky Puppy", "Rhiannon Giddens",
  "Kae Tempest", "Arooj Aftab", "Anoushka Shankar", "Mdou Moctar", "Tems",
];
// 「ジャンル」を理由に数えるのは、その人に合う教室（一般に知られている音楽のジャンルから、確かめる側が決めた。画面のコードは使わない）の人のときだけ。
// 前は「その人に決まった教室と同じ」で数えていたので、教室の決め方がずれていても理由があることになっていた
const FIT = {
  吾妻光良: ["blues", "jazz"], 陳信輝: ["rock"], 思い出野郎Aチーム: ["soul", "pop"], 田我流: ["hiphop"], KEMURI: ["rock", "reggae"],
  toe: ["rock"], 七尾旅人: ["folk", "rock", "pop"], 中村佳穂: ["pop", "soul", "jazz"], Ovall: ["soul", "jazz", "hiphop"], 民謡クルセイダーズ: ["folk", "reggae", "soul"],
  Khruangbin: ["rock", "soul"], Tinariwen: ["blues", "rock", "folk"], "Nubya Garcia": ["jazz"], "Snarky Puppy": ["jazz", "soul"], "Rhiannon Giddens": ["folk", "blues"],
  "Kae Tempest": ["hiphop"], "Arooj Aftab": ["jazz", "folk", "classical"], "Anoushka Shankar": ["classical", "folk", "jazz"], "Mdou Moctar": ["rock", "blues"], Tems: ["soul", "hiphop", "pop"],
};
// ジャンルの言葉の重なり（"jazz fusion" と "jazz" は重なる。music・and などは数えない）
const words = (gs) => new Set(gs.flatMap((g) => g.toLowerCase().split(/[^a-z&]+/)).filter((w) => w.length >= 3 && !["music", "and", "the"].includes(w)));
const overlap = (a, b) => { const A = words(a), B = words(b); return [...A].some((w) => B.has(w)); };
const names = new Set(GRAPH.nodes.flatMap((n) => [n.name, n.ja].filter(Boolean).map((x) => x.toLowerCase())));
const byId = new Map(GRAPH.nodes.map((n) => [n.id, n]));
// 黒板の線（影響・似ている・メンバー）。結果の人が、つながった人から1本先にいるかを見る
const ADJ = new Map();
for (const e of require("./graph-data").loadGraph().edges) for (const [a, b] of [[e.s, e.t], [e.t, e.s]]) { if (!ADJ.has(a)) ADJ.set(a, []); ADJ.get(a).push(b); }

test("進路相談室（075）: 黒板にいない20人を本物の返事で相談する", async ({ page }) => {
  const rows = [];
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem("live075")) { localStorage.clear(); sessionStorage.setItem("live075", "1"); }
      for (const k of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${k}`, "1");
      localStorage.setItem("tour.v1", JSON.stringify({ intro: 1, board: 1 }));
    } catch (_) { /* よい */ }
  });
  for (const who of PEOPLE) {
    if (names.has(who.toLowerCase())) { rows.push({ who, skip: "黒板にいる" }); continue; }
    const row = { who };
    try {
      await page.goto("about:blank");
      await page.goto("index.html#/career/");
      await expect(page.locator("#career-input")).toBeVisible({ timeout: 60_000 });
      const t0 = Date.now();
      await page.locator("#career-input").fill(who);
      await page.locator("#career-input").press("Enter");
      const first = page.locator(".career-answers button, .career-pickroom, .career-cand");
      await first.first().waitFor({ state: "visible", timeout: 40_000 });
      row.first = (Date.now() - t0) / 1000;
      if (await page.locator(".career-cand").count()) {
        row.cands = await page.locator(".career-cand b").allTextContents();
        await page.locator(".career-cand").first().click();
        await page.locator(".career-answers button, .career-pickroom").first().waitFor({ state: "visible", timeout: 40_000 });
      }
      row.ask = (Date.now() - t0) / 1000;
      row.say = (await page.locator("#career-talk p").last().textContent().catch(() => "")) || "";
      // 教室を選ぶ形になったら、いちばん上の教室を選ぶ。選ぶと質問が始まるか
      if (await page.locator(".career-pickroom").count() && !(await page.locator(".career-answers button").count())) {
        // 人が選ぶときと同じく、その人に合う教室を選ぶ（なければいちばん上）
        const fitBtn = page.locator((FIT[who] || []).map((r) => `.career-pickroom[data-room="${r}"]`).join(", ") || ".career-pickroom");
        const btn = (await fitBtn.count()) ? fitBtn.first() : page.locator(".career-pickroom").first();
        row.pickedRoom = await btn.getAttribute("data-room");
        await btn.click();
        row.afterPick = await page.locator(".career-answers button").first().waitFor({ state: "visible", timeout: 10_000 }).then(() => "質問が出た", () => "何も起きない");
      }
      // 最後まで答える（いちばん上の答え）
      for (let i = 0; i < 14; i++) {
        const b = page.locator(".career-answers button").first();
        if (!(await b.isVisible().catch(() => false))) break;
        row.answers = (row.answers || []).concat([((await b.textContent().catch(() => "")) || "").trim().slice(0, 24)]);
        await b.click();
        await page.waitForTimeout(250);
      }
      let live = await page.evaluate(() => window.Career._live());
      // 「ちがう教室で探す」→ 別の教室を選ぶと、質問が始まるか（raijyo さんの「選んでも何も起きない」）
      const other = page.locator(".career-other");
      if (await other.first().isVisible().catch(() => false)) {
        await other.first().click();
        const cur = live.outs[0] ? live.outs[0].room : null;
        const alt = page.locator(`.career-pickroom:not([data-room="${cur}"])`).first();
        if (await alt.isVisible().catch(() => false)) {
          row.repick = await alt.getAttribute("data-room");
          await alt.click();
          row.afterRepick = await page.locator(".career-answers button").first().waitFor({ state: "visible", timeout: 10_000 }).then(() => "質問が出た", () => "何も起きない");
        }
      } else row.afterRepick = "ボタンなし";
      live = { ...live, outs: live.outs.length ? live.outs : [] };
      // 2回目: 質問にはどれも「どちらでも」と答える（答えの選び方によらない、点の付け方そのものの3枚）
      try {
        await page.waitForTimeout(3000);
        await page.goto("about:blank");
        await page.goto("index.html#/career/");
        await expect(page.locator("#career-input")).toBeVisible({ timeout: 60_000 });
        await page.locator("#career-input").fill(who);
        await page.locator("#career-input").press("Enter");
        await page.locator(".career-answers button, .career-pickroom, .career-cand").first().waitFor({ state: "visible", timeout: 40_000 });
        if (await page.locator(".career-cand").count()) {
          await page.locator(".career-cand").first().click();
          await page.locator(".career-answers button, .career-pickroom").first().waitFor({ state: "visible", timeout: 40_000 });
        }
        if (await page.locator(".career-pickroom").count() && !(await page.locator(".career-answers button").count())) {
          const fitBtn = page.locator((FIT[who] || []).map((r) => `.career-pickroom[data-room="${r}"]`).join(", ") || ".career-pickroom");
          await ((await fitBtn.count()) ? fitBtn.first() : page.locator(".career-pickroom").first()).click();
        }
        for (let i = 0; i < 14; i++) {
          const b = page.locator(".career-answers .career-any").first();
          if (!(await b.isVisible().catch(() => false))) break;
          await b.click();
          await page.waitForTimeout(250);
        }
        const l2 = await page.evaluate(() => window.Career._live());
        const o2 = l2.outs[0] || null;
        row.any = l2.results.map((x) => {
          const n = byId.get(x.id) || {};
          return { name: x.name, near: !!((o2 && (n.rooms || []).includes(o2.room)) || overlap(o2 ? o2.genres : [], n.genres || [])) };
        });
      } catch (e) { row.anyErr = String(e).split("\n")[0].slice(0, 120); }
      const o = live.outs[0] || null;
      row.room = o ? o.room : row.pickedRoom || null;
      row.roomFits = row.room ? (FIT[who] || []).includes(row.room) : false;
      row.since = o ? o.since : null;
      row.wd = o ? o.links.filter((l) => l.type === "influence" || l.type === "member").length : 0;
      row.mention = o ? o.links.filter((l) => l.type === "mention").length : 0;
      row.like = o ? o.links.filter((l) => l.type === "like").length : 0;
      row.genres = o ? o.genres.slice(0, 8) : [];
      row.desc = o ? o.desc : "";
      row.roomScore = o ? o.roomScore : [];
      row.top = o ? o.links.slice(0, 5).map((l) => { const n = byId.get(l.to); return n ? n.ja || n.name : l.to; }) : [];
      const linked = new Set(o ? o.links.map((l) => l.to) : []);
      const top12 = new Set(o ? o.links.slice(0, 12).map((l) => l.to) : []); // 1本先を数えるのは、強いつながりの12人から
      row.results = live.results.map((x) => {
        const n = byId.get(x.id) || {};
        const why = [];
        // つながり: その人と線でつながった人か、その人から1本先の人（画面の「道すじ」と同じ数え方）
        if (linked.has(x.id) || (ADJ.get(x.id) || []).some((y) => top12.has(y))) why.push("つながり");
        if ((n.rooms || []).some((r) => (FIT[who] || []).includes(r))) why.push("ジャンル");
        if (row.since && x.year && Math.abs(x.year - row.since) <= 10) why.push("年");
        // 近い（指示書 075 の続き）: 決まった教室の人か、ジャンルの言葉が重なる人
        const near = (row.room && (n.rooms || []).includes(row.room)) || overlap(o ? o.genres : [], n.genres || []);
        return { name: x.name, album: x.album, year: x.year, room: x.room, ok: why, near };
      });
    } catch (e) {
      row.err = String(e).split("\n")[0].slice(0, 160);
    }
    rows.push(row);
    console.log(`LIVE ${JSON.stringify(row)}`);
    await page.waitForTimeout(4000); // 問い合わせの間を空ける
  }
  // 表
  const md = ["| 人 | 質問か教室まで | 教室（合う?） | ちがう教室で探す | つながり（Wikidata・記事に名前・内容が近い） | 近い | 出た3枚（理由） | 「どちらでも」で答えた3枚 |", "|---|---|---|---|---|---|---|---|"];
  for (const r of rows) {
    if (r.skip) { md.push(`| ${r.who} | （${r.skip}） | | | | | | |`); continue; }
    if (r.err) { md.push(`| ${r.who} | 止まった: ${r.err} | | | | | | |`); continue; }
    const res = (r.results || []).map((x) => `${x.near ? "" : "△"}${x.name}『${x.album}』（${x.ok.join("・") || "理由なし"}）`).join("<br>");
    md.push(`| ${r.who} | ${r.ask.toFixed(1)}秒${r.cands ? "（候補から選んだ）" : ""}${r.pickedRoom ? `（教室を選ぶ形→${r.afterPick}）` : ""} | ${r.room || "-"}（${r.roomFits ? "合う" : "合わない"}） | ${r.repick ? `${r.repick}→${r.afterRepick}` : r.afterRepick || "-"} | ${r.wd}・${r.mention}・${r.like} | ${(r.results || []).filter((x) => x.near).length}/3 | ${res} | ${r.any ? `${r.any.filter((x) => x.near).length}/3 ${r.any.map((x) => `${x.near ? "" : "△"}${x.name}`).join("、")}` : r.anyErr || "-"} |`);
  }
  const ok2 = rows.filter((r) => r.results && r.results.filter((x) => x.ok.length).length >= 2).length;
  const fast = rows.filter((r) => r.ask != null && r.ask <= 15).length;
  const fits = rows.filter((r) => r.roomFits).length;
  const near2 = rows.filter((r) => r.results && r.results.filter((x) => x.near).length >= 2).length;
  const nearAll = rows.reduce((s, r) => s + ((r.results || []).filter((x) => x.near).length), 0);
  const anyAll = rows.reduce((s, r) => s + ((r.any || []).filter((x) => x.near).length), 0);
  const any2 = rows.filter((r) => r.any && r.any.filter((x) => x.near).length >= 2).length;
  md.push("", `15秒以内に質問か教室: ${fast} / ${rows.filter((r) => !r.skip).length} 人。3枚のうち2枚以上に理由: ${ok2} 人。合う教室になった: ${fits} 人。3枚のうち2枚以上が近い（決まった教室かジャンルが重なる）: ${near2} 人（近い1枚の合計 ${nearAll} / 60）。「どちらでも」で答えたとき、2枚以上が近い: ${any2} 人（合計 ${anyAll} / 60）`);
  const out = path.join(__dirname, "live-out");
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, "career.md"), md.join("\n") + "\n");
  for (const l of md) console.log(`LIVETABLE ${l}`);
});
