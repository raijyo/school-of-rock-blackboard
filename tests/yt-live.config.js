// 校長室のレコード（指示書 094）を本物の YouTube で1曲、最後まで流してみる。.github/workflows/office-yt-live.yml だけが使う。
// ふだんの画面の確認（playwright.config.js）には入れない（毎回は本物を呼ばない）
const { defineConfig } = require("@playwright/test");

module.exports = defineConfig({
  testDir: ".",
  testMatch: "*.ytlive.js",
  timeout: 12 * 60_000,
  expect: { timeout: 20_000 },
  workers: 1,
  retries: 0,
  reporter: "list",
  outputDir: "test-results-ytlive",
  use: {
    baseURL: "http://127.0.0.1:8000/", browserName: "chromium", viewport: { width: 1280, height: 800 }, trace: "off", screenshot: "off",
    // 確認の中では、押さなくても音の出る再生を許す（押したときの動きは、ふだんの確認で偽物のプレーヤーを使って見る）
    launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] },
  },
  webServer: {
    command: "python3 -m http.server 8000 --bind 127.0.0.1 -d ../docs",
    url: "http://127.0.0.1:8000/index.html",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
