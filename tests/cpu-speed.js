// 速さの確認で CPU を遅くするときの倍率を、その機械の速さに合わせて決める（指示書 091）。
// GitHub の機械は、回によって速さが2倍近く違う。同じ「4倍遅く」でも、遅い機械では本当はもっと遅くなり、
// 絵のプログラムを変えていないのに確認が落ちることがあった。
// 測る直前に、同じページで、決まった量の計算と点の描画（サイトのプログラムは使わない）にかかる時間を測り、
// 「その時間 × 倍率」がいつも同じ（基準の時間 × 4）になるように倍率を決める。速い機械は4倍より大きく、遅い機械は4倍より小さくなる。
//
// 基準の時間（REF_MS）は、GitHub の機械で何回も測った時間の真ん中にする。真ん中の速さの機械では、今までどおり4倍になる
// （今までの回と同じくらいの厳しさ）。合格の線（30コマ/秒など）は変えない。

const REF_MS = Number(process.env.CPU_REF_MS || 0) || 34; // 基準の時間（ミリ秒）。指示書 091 の報告に、決めた数字の元を書いた
const BASE_RATE = 4; // 今までの倍率
const MIN_RATE = 2;
const MAX_RATE = 8;

// ページの中で動かす、決まった量の仕事（計算と、小さな板への点の描画）。1回の時間（ミリ秒）を返す
function work() {
  const cv = document.createElement("canvas");
  cv.width = 320;
  cv.height = 180;
  const g = cv.getContext("2d");
  const big = document.createElement("canvas");
  big.width = 640;
  big.height = 360;
  const G = big.getContext("2d");
  G.imageSmoothingEnabled = false;
  const once = () => {
    const t0 = performance.now();
    // 計算: 決まった数の掛け算・足し算と、配列の読み書き
    const a = new Float64Array(4096);
    let s = 0;
    for (let k = 0; k < 300000; k++) {
      const i = k & 4095;
      a[i] = a[i] * 0.999 + Math.sin(k * 0.001) * 0.5;
      s += a[i];
    }
    // 描画: 1ドットずつの四角を並べ、拡大して写す（廊下の絵と同じ種類の仕事）
    for (let r = 0; r < 4; r++) {
      for (let y = 0; y < 180; y += 2) for (let x = 0; x < 320; x += 2) {
        g.fillStyle = (x + y + r) & 2 ? "#e8dcc0" : "#8a6440";
        g.fillRect(x, y, 2, 2);
      }
      G.drawImage(cv, 0, 0, 640, 360);
    }
    G.getImageData(0, 0, 1, 1); // 描き終わるまで待つ
    window.__cpuSink = s;
    return performance.now() - t0;
  };
  once();
  once(); // 慣らし
  // ページのほかの仕事（読み込みや描画）が割り込むと長く出るので、11回のうちいちばん短い時間をその機械の速さにする
  let best = Infinity;
  for (let k = 0; k < 11; k++) best = Math.min(best, once());
  return best;
}

// その機械の速さ（決まった仕事の時間、ミリ秒）と、使う倍率
function measure(ms) {
  const rate = Math.max(MIN_RATE, Math.min(MAX_RATE, (BASE_RATE * REF_MS) / ms));
  return { ms, rate: Math.round(rate * 100) / 100 };
}
// 速さの確認（スマホ（速さ））では、最初に1回だけ測り、その倍率を全部の速さの確認で使う（103 の回答）。
// 確認ごとに測ると、混み具合で倍率が 2.3〜6.4 倍とばらつき、同じ画面でも厳しさが変わったため。
// 速さの確認は1つずつ流す（playwright.config.js の workers: 1）ので、最初の1回は、ほかの確認が動いていないときに測る。
// 測った数は、この回の確認の記録の置き場（test-results。流すたびに空になる）に置き、ほかの速さの確認はそれを読む
const fs = require("fs");
const path = require("path");
const onceFile = () => {
  try { const p = require("@playwright/test").test.info().project; return /速さ/.test(p.name) ? path.join(p.outputDir, "cpu-speed-once.json") : null; } catch (_) { return null; }
};
async function machineSpeed(page) {
  const ONCE = onceFile();
  if (ONCE) { try { return JSON.parse(fs.readFileSync(ONCE, "utf8")); } catch (_) { /* まだ測っていない */ } }
  const s = measure(await page.evaluate(work));
  if (ONCE) {
    fs.mkdirSync(path.dirname(ONCE), { recursive: true });
    fs.writeFileSync(ONCE, JSON.stringify(s));
    console.log(`CPU091 速さの確認の最初に1回だけ測った: 機械の速さ=${s.ms.toFixed(1)}ms（基準 ${REF_MS}ms） 倍率=${s.rate.toFixed(2)}（このあとの速さの確認は全部この倍率）`);
  }
  return s;
}

// CPU を遅くする。label は記録に出す名前。戻り値の set(1) で元に戻す。fixed を渡すと、その倍率（比べるため）
async function slowCPU(page, label, cdp, fixed) {
  const s = await machineSpeed(page);
  if (fixed) s.rate = fixed;
  cdp = cdp || (await page.context().newCDPSession(page));
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: s.rate });
  const line = (result) => console.log(`CPU091 ${label} 機械の速さ=${s.ms.toFixed(1)}ms（基準 ${REF_MS}ms） 倍率=${s.rate.toFixed(2)} 結果=${result}`);
  return { ...s, cdp, line, set: (r) => cdp.send("Emulation.setCPUThrottlingRate", { rate: r }) };
}

// 1コマに、決まった量の重い計算を足す（確認が本当に遅くなったときに落ちるかを見るため）。
// ms: CPU を遅くしていないときに、この時間かかる量
async function addHeavy(page, ms) {
  await page.evaluate((ms) => {
    const step = () => { let s = 0; for (let k = 0; k < 10000; k++) s += Math.sqrt(k); return s; };
    const t0 = performance.now();
    let n = 0;
    while (performance.now() - t0 < 200) { step(); n++; }
    const per = Math.max(1, Math.round((n * ms) / 200));
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) => raf((t) => { let s = 0; for (let k = 0; k < per; k++) s += step(); window.__cpuSink = s; cb(t); });
  }, ms);
}

// 測っている間に、ページで何が起きていたか（50ミリ秒を超える長い仕事と、届いたファイル）を見張る。
// stop() で「長い仕事: 開始ms:長さms …／届いたファイル: 名前 …」の1行を返す（落ちた回の原因を記録から追えるように）
async function watch(page) {
  await page.evaluate(() => {
    const W = (window.__watch = { t0: performance.now(), long: [], obs: null });
    try {
      W.obs = new PerformanceObserver((l) => { for (const e of l.getEntries()) W.long.push([Math.round(e.startTime - W.t0), Math.round(e.duration)]); });
      W.obs.observe({ type: "longtask", buffered: false });
    } catch (_) { /* 見張れなくてもよい */ }
  });
  return {
    stop: () => page.evaluate(() => {
      const W = window.__watch;
      if (W.obs) W.obs.disconnect();
      const t1 = performance.now();
      const files = performance.getEntriesByType("resource").filter((e) => e.responseEnd > W.t0 && e.responseEnd <= t1)
        .map((e) => `${e.name.split("/").pop().split("?")[0]}@${Math.round(e.responseEnd - W.t0)}`);
      return `長い仕事: ${W.long.map((x) => x.join(":")).join(" ") || "なし"}／届いたファイル: ${files.join(" ") || "なし"}`;
    }),
  };
}

module.exports = { watch, slowCPU, machineSpeed, addHeavy, REF_MS };
