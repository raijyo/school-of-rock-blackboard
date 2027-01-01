// 校内News の確認は、ニュースのデータの日（docs/data/news.json のいちばん新しい記事の日。毎日の更新で進む）の昼に、
// 画面の時計を合わせて動かす（指示書 108）。時計が先の日付のときでも、データにある公演と記事が「終わった」「古い」にならず、
// 今日と同じ結果になるように。確かめる中身は変えない。
// 時計はこのサイトの画面（127.0.0.1）の中だけで替え、よその画面（埋め込みのプレーヤーなど）には触らない
const fs = require("fs");
const path = require("path");

const news = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "docs", "data", "news.json"), "utf8"));
const days = [news.checked_at, news.articles_checked_at, ...(news.articles || []).map((a) => a && a.date)].filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d || ""));
const DAY = days.sort().slice(-1)[0];
const NOW = Date.parse(`${DAY}T12:00:00+09:00`);

// 画面の Date を、開いたときに at（ミリ秒）から始めて、本物の速さで進める
function setNow(page, at = NOW) {
  return page.addInitScript((at) => {
    if (!/^http:\/\/127\.0\.0\.1[:/]/.test(location.href)) return;
    const R = Date, t0 = performance.now(), now = () => Math.round(at + performance.now() - t0);
    function D(...a) {
      if (!new.target) return new R(now()).toString();
      return a.length ? new R(...a) : new R(now());
    }
    D.prototype = R.prototype;
    D.now = now;
    D.parse = R.parse;
    D.UTC = R.UTC;
    Object.defineProperty(D.prototype, "constructor", { value: D, writable: true, configurable: true });
    window.Date = D;
  }, at);
}
// 日本時間の日付（YYYY-MM-DD）。データの日から n 日ずらした日
const jstDay = (n = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(NOW + n * 86400000));

module.exports = { DAY, NOW, setNow, jstDay, pin: (test) => test.beforeEach(async ({ page }) => { await setNow(page); }) };
