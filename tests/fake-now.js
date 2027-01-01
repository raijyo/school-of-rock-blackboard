// 指示書 108: 時計を先の日付にして、確認の全部を流すためのもの。環境変数 BB_NOW（例 2027-07-15T12:00:00+09:00）があるときだけ
// playwright.config.js が読む。ふだんの確認では読まない。
// - ブラウザ: このサイトの画面の Date を、その日時から進める（タイマーや画面の描き直しは本物の速さのまま）。
//   確認の中で page.clock.setFixedTime などで時計を決めているものは、その確認の時計が先に効く
// - 確認の側（Node）: Date を同じだけずらす（「今日」を Node で計算して画面と比べる確認が、同じ日を使うように）
const at = Date.parse(process.env.BB_NOW || "");
if (Number.isFinite(at)) {
  const RealDate = Date, off = at - RealDate.now();
  class FakeDate extends RealDate {
    constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + off); }
    static now() { return RealDate.now() + off; }
  }
  global.Date = FakeDate;
  const { chromium } = require("playwright-core");
  const BT = Object.getPrototypeOf(chromium);
  if (!BT.__bbNow) {
    BT.__bbNow = true;
    const launch = BT.launch;
    BT.launch = async function (...args) {
      const browser = await launch.apply(this, args);
      const BP = Object.getPrototypeOf(browser);
      if (!BP.__bbNow) {
        BP.__bbNow = true;
        const newContext = BP.newContext;
        BP.newContext = async function (...a) {
          const ctx = await newContext.apply(this, a);
          // このサイトの画面（127.0.0.1）の中だけ、時計をずらす。よその画面（YouTube・Spotify の埋め込みなど）には触らない
          // （Playwright の clock はよその画面の時計も替え、その画面のエラーになるため）。確認の中で page.clock を使うと、そちらが先に効く
          await ctx.addInitScript((off) => {
            if (!/^http:\/\/127\.0\.0\.1[:/]/.test(location.href)) return;
            const R = Date;
            function D(...a) {
              if (!new.target) return new R(R.now() + off).toString();
              return a.length ? new R(...a) : new R(R.now() + off);
            }
            D.prototype = R.prototype;
            D.now = () => R.now() + off;
            D.parse = R.parse;
            D.UTC = R.UTC;
            Object.defineProperty(D.prototype, "constructor", { value: D, writable: true, configurable: true });
            window.Date = D;
          }, off);
          return ctx;
        };
      }
      return browser;
    };
  }
}
