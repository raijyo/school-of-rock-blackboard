// 画面の確認を、何台かの機械に、かかる秒数がそろうように分ける（指示書 121。ファイルの数ではなく秒数で）。
// node ci-split.js screen <何台目> <全部で何台>  → その機械で流す確認のファイルの名前を、空白で区切って出す（スマホと PC の両方で流す）
// node ci-split.js speed <何台目> <全部で何台>   → 速さの確認（スマホ（速さ）。1つずつ流す）のファイル
// 秒数は ci-times.json（node ci-times.js で作る）。書いていない新しいファイルは DEFAULT 秒とする。
// 全部のファイルが、どれか1台にだけ入る（確認を減らさない）。秒数の長いファイルから順に、いちばん空いている機械に入れる
const fs = require("fs");
const path = require("path");
const DEFAULT = { screen: 30, speed: 0 };
const [kind, nth, count] = [process.argv[2], +process.argv[3], +process.argv[4]];
if (!["screen", "speed"].includes(kind) || !(nth >= 1 && nth <= count)) { console.error("使い方: node ci-split.js screen|speed <何台目> <全部で何台>"); process.exit(2); }
const times = JSON.parse(fs.readFileSync(path.join(__dirname, "ci-times.json"), "utf8"))[kind] || {};
const files = fs.readdirSync(__dirname).filter((f) => f.endsWith(".spec.js")).sort();
// 速さの確認は、速さの確認があるファイル（秒数の記録があるもの）だけを分け、ほかのファイルは最後の機械に渡す（速さの確認がなければ何も流れない）
const known = kind === "speed" ? files.filter((f) => times[f]) : files;
const rest = kind === "speed" ? files.filter((f) => !times[f]) : [];
const sec = (f) => (times[f] != null ? times[f] : DEFAULT[kind]);
const bins = Array.from({ length: count }, () => ({ t: 0, f: [] }));
for (const f of [...known].sort((a, b) => sec(b) - sec(a) || a.localeCompare(b))) {
  const b = bins.reduce((m, x) => (x.t < m.t ? x : m), bins[0]);
  b.t += sec(f); b.f.push(f);
}
bins[count - 1].f.push(...rest);
if (process.env.SPLIT_SHOW) for (const [i, b] of bins.entries()) console.error(`${kind} ${i + 1}/${count}: ${Math.round(b.t)}秒 ${b.f.length}ファイル`);
const mine = bins[nth - 1].f;
if (!mine.length) { console.error("この機械に入るファイルがありません"); process.exit(3); } // 空のまま流すと全部が流れるので止める
// playwright はファイルの名前を正規表現として前の方からも合わせる（record.spec.js が office-record.spec.js にも当たる）ので、/ から $ までで合わせる
console.log(mine.map((f) => `/${f.replace(/[.]/g, "\\.")}$`).join(" "));
