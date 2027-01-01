// 画面の確認の、ファイルごとにかかった秒数を、自動確認の記録（ジョブのログ）から数えて ci-times.json に書く（指示書 121）。
// 使い方: node ci-times.js ログ1 ログ2 …（ログは GitHub の Actions の画面か gh api repos/…/actions/jobs/<番号>/logs で取る）
// 何回分かのログを渡すと、回ごとの平均にする。ci-split.js がこの秒数で機械に分ける（書いていないファイルは DEFAULT 秒として分ける）
const fs = require("fs");
const path = require("path");
const RE = /[✓✘-]\s+\d+\s+\[([^\]]+)\]\s+›\s+(\S+?\.spec\.js):\d+:\d+\s+›.*\(([\d.]+)(ms|s|m)\)\s*$/;
const UNIT = { ms: 0.001, s: 1, m: 60 };
const screen = {}, speed = {};
const runs = { screen: new Set(), speed: new Set() };
for (const f of process.argv.slice(2)) {
  const run = path.basename(f).replace(/_[^_]*$/, ""); // 同じ回のジョブは、名前の頭（run<番号>）をそろえて渡す
  for (const line of fs.readFileSync(f, "utf8").split("\n")) {
    const m = RE.exec(line);
    if (!m) continue;
    const [, proj, file, v, u] = m;
    const sec = +v * UNIT[u];
    const to = /速さ/.test(proj) ? speed : screen;
    (to[file] = to[file] || {})[run] = (to[file][run] || 0) + sec;
    runs[to === speed ? "speed" : "screen"].add(run);
  }
}
// 平均は、そのファイルが流れた回の数で割る（あとから足したファイルは、流れた回だけの平均）
const avg = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round((Object.values(v).reduce((a, b) => a + b, 0) / Object.keys(v).length) * 10) / 10]).sort((a, b) => b[1] - a[1]));
const out = { _: "画面の確認のファイルごとの秒数（スマホと PC の合計、速さは スマホ（速さ））。node ci-times.js <ジョブのログ…> で作る。ci-split.js が使う", screen: avg(screen), speed: avg(speed) };
fs.writeFileSync(path.join(__dirname, "ci-times.json"), JSON.stringify(out, null, 1) + "\n");
console.log(`screen ${Object.keys(out.screen).length}ファイル（${runs.screen.size}回）、speed ${Object.keys(out.speed).length}ファイル（${runs.speed.size}回）`);
