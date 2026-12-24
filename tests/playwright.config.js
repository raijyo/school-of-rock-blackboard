// 黒板アプリの画面の自動確認。docs/ を http.server で開き、スマホと PC の両方で動かす
const { defineConfig } = require("@playwright/test");

module.exports = defineConfig({
  testDir: ".",
  testMatch: "*.spec.js",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  // 確認が増えて、自動確認の20分の制限に近づいたので、CI でも3つ並べて流す（指示書 040）
  workers: process.env.CI ? 3 : undefined,
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never", outputFolder: "report" }]] : "list",
  outputDir: "test-results",
  use: {
    baseURL: "http://127.0.0.1:8000/",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "スマホ",
      use: { browserName: "chromium", viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    },
    {
      name: "PC",
      use: { browserName: "chromium", viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false },
    },
  ],
  webServer: {
    command: "python3 -m http.server 8000 --bind 127.0.0.1 -d ../docs",
    url: "http://127.0.0.1:8000/index.html",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
