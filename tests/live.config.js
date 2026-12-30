// 本物の Wikidata・Wikipedia の返事で確かめる（指示書 075）。.github/workflows/career-live.yml から手で動かすときだけ使う。
// ふだんの画面の確認（playwright.config.js）には入れない（毎回は本物を呼ばない）
const { defineConfig } = require("@playwright/test");

module.exports = defineConfig({
  testDir: ".",
  testMatch: "*.live.js",
  timeout: 36 * 60_000,
  expect: { timeout: 20_000 },
  workers: 1,
  retries: 0,
  reporter: "list",
  outputDir: "test-results-live",
  use: { baseURL: "http://127.0.0.1:8000/", browserName: "chromium", viewport: { width: 1280, height: 800 }, trace: "off", screenshot: "off" },
  webServer: {
    command: "python3 -m http.server 8000 --bind 127.0.0.1 -d ../docs",
    url: "http://127.0.0.1:8000/index.html",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
