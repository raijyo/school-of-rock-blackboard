// 黒板アプリの画面の自動確認。docs/ を http.server で開き、スマホと PC の両方で動かす
const { defineConfig } = require("@playwright/test");
// 時計を先の日付にして流すとき（指示書 108。BB_NOW=2027-07-15T12:00:00+09:00 など）。ふだんは読まない
if (process.env.BB_NOW) require("./fake-now");

const SPEED = /CPU を4倍遅くしても/;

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
    // 2回目から速く開くための置き場（指示書 103。docs/sw.js）は、ふだんの確認では使わない（置いたものが次の確認に残らないように。
    // また、置き場を通ると page.route で差しかえた答えが届かなくなるため）。置き場の確認（fast-return.spec.js）だけが使う
    serviceWorkers: "block",
  },
  // 描画の速さ（CPU を4倍遅くして測るもの）は、ほかの確認がすべて終わってから、ひとりで流す。
  // 3つ並べて流している間に測ると、ほかの確認に CPU を取られて、遅く出てしまうため（指示書 040）
  projects: [
    {
      name: "スマホ",
      grepInvert: SPEED,
      use: { browserName: "chromium", viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    },
    {
      name: "PC",
      grepInvert: SPEED,
      use: { browserName: "chromium", viewport: { width: 1280, height: 800 }, hasTouch: false, isMobile: false },
    },
    {
      name: "スマホ（速さ）",
      grep: SPEED,
      dependencies: ["スマホ", "PC"],
      fullyParallel: false,
      // 速さの確認どうしも並べず、1つずつ流す（並べると互いに CPU を取り合い、遅く出るため。103 の回答）
      workers: 1,
      use: { browserName: "chromium", viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    },
  ],
  webServer: {
    command: "python3 -m http.server 8000 --bind 127.0.0.1 -d ../docs",
    url: "http://127.0.0.1:8000/index.html",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
});
