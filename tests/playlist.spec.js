const { test, expect } = require("@playwright/test");

const songs = [
  { year: "1991", artist: "後の人", title: "新しい曲", why: "新しい理由", video_id: "new-id" },
  { year: "1957", artist: "先の人", title: "古い曲", why: "古い理由", video_id: "old-id" },
];

async function routePlaylists(page, playlistData = { rock: songs }, channels = {}) {
  await page.route("**/data/playlists.json", (route) => route.fulfill({ json: playlistData }));
  await page.route("**/data/playlist_channels.json", (route) => route.fulfill({ json: channels }));
}

async function enterRoom(page, hash = "#/room/rock/") {
  await page.addInitScript(() => {
    for (const key of ["corridor", "classroom", "staff", "board", "music"]) localStorage.setItem(`touch.tour.${key}`, "1");
  });
  await page.goto("index.html#/");
  await expect.poll(() => page.evaluate(() => !!window.School && window.School._room().scene), { timeout: 30_000 }).toBe("corridor");
  const roomId = hash.match(/room\/([^/]+)/)?.[1] || "rock";
  await page.evaluate((id) => window.School.enterClassroom(id), roomId);
  await expect.poll(() => page.evaluate(() => window.School._room().scene), { timeout: 15_000 }).toBe("classroom");
}

function overlaps(a, b) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

test("曲のある教室で古い順に表示し、YouTube へのリンクを作る", async ({ page }) => {
  await routePlaylists(page);
  await enterRoom(page);
  const button = page.getByRole("button", { name: "🎧 この教室のプレイリスト" });
  await expect(button).toBeVisible();
  await button.click();
  await expect(page.getByRole("heading", { name: "ロックのプレイリスト（2曲）" })).toBeVisible();
  await expect(page.locator(".playlist-list li").nth(0)).toContainText("1957年　先の人 — 古い曲");
  await expect(page.locator(".playlist-list li").nth(1)).toContainText("1991年　後の人 — 新しい曲");
  // 「▶ 聴く」はその場でかけるボタン。1曲ごとの YouTube へのリンクは小さく残す（指示書 110）
  await expect(page.locator(".playlist-list li").first().getByRole("button", { name: "▶ 聴く" })).toBeVisible();
  await expect(page.locator(".playlist-list li").first().getByRole("link", { name: "YouTube ↗" })).toHaveAttribute("href", "https://www.youtube.com/watch?v=old-id");
  await expect(page.locator(".playlist-list a").first()).toHaveAttribute("rel", "noopener");
  await expect(page.locator(".playlist-all a")).toHaveAttribute("href", "https://www.youtube.com/watch_videos?video_ids=old-id,new-id");
  await expect(page.locator(".playlist-all a")).toHaveAttribute("target", "_blank");
});

test("曲がない、読み込み失敗、日本の学校ではボタンを出さない", async ({ page }) => {
  await routePlaylists(page, { rock: [] });
  await enterRoom(page);
  await expect(page.locator(".playlist-open")).toHaveCount(0);
  await page.unroute("**/data/playlists.json");
  await page.route("**/data/playlists.json", (route) => route.fulfill({ status: 500, body: "failed" }));
  await page.evaluate(() => window.PlaylistButton.showRoom("rock", "world", "ロック"));
  await expect(page.locator(".playlist-open")).toHaveCount(0);
  await page.evaluate(() => window.PlaylistButton.showRoom("rock", "jp", "ロック"));
  await expect(page.locator(".playlist-open")).toHaveCount(0);
});

test("廊下へ戻るとボタンが消える", async ({ page }) => {
  await routePlaylists(page);
  await enterRoom(page);
  await expect(page.locator(".playlist-open")).toBeVisible();
  await page.locator(".school-back").click();
  await expect(page.locator(".playlist-open")).toHaveCount(0);
});

test("窓を開いたまま職員室や黒板へ移っても、ボタンと窓が残らない", async ({ page }) => {
  await routePlaylists(page);
  for (const to of ["#/staff/", "#/room/rock/"]) {
    await enterRoom(page);
    await page.locator(".playlist-open").click();
    await expect(page.locator(".playlist-window")).toBeVisible();
    await page.evaluate((h) => { location.hash = h; }, to);
    await expect(page.locator(".playlist-open")).toHaveCount(0);
    await expect(page.locator(".playlist-window")).toHaveCount(0);
  }
});

test("チャンネルの番号があると公開プレイリストを開き、✕ と Esc で閉じる", async ({ page }) => {
  await routePlaylists(page, { rock: songs }, { rock: "PL123" });
  await enterRoom(page);
  await page.locator(".playlist-open").click();
  const all = page.locator(".playlist-all a");
  await expect(all).toHaveAttribute("href", "https://www.youtube.com/playlist?list=PL123");
  await page.getByRole("button", { name: "閉じる" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.locator(".playlist-open").click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("ロック以外の教室は、その教室のプレイリストを開く", async ({ page }) => {
  await routePlaylists(page, { rock: songs, jazz: songs }, { rock: "PLrock", jazz: "PLjazz" });
  await enterRoom(page, "#/room/jazz/");
  await page.locator(".playlist-open").click();
  await expect(page.locator(".playlist-all a")).toHaveAttribute("href", "https://www.youtube.com/playlist?list=PLjazz");
});

test("一覧の外側で閉じ、ボタンは画面内で他の操作と重ならない", async ({ page }) => {
  await routePlaylists(page);
  await enterRoom(page);
  await page.locator(".playlist-open").click();
  // 右下の地図は、窓の後ろに隠れる
  const front = await page.evaluate(() => { const r = document.querySelector(".mini-map").getBoundingClientRect(); return !!document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2).closest(".playlist-backdrop"); });
  expect(front, "窓が地図より手前").toBe(true);
  await page.locator(".playlist-backdrop").click({ position: { x: 2, y: 2 } });
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const button = page.locator(".playlist-open");
  const box = await button.boundingBox();
  const viewport = page.viewportSize();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
  expect(box.height).toBeGreaterThanOrEqual(44);
  for (const selector of [".school-back", ".school-skip", ".mini-map", ".duty-n", "#items-open", ".board-title", ".school-sign"]) {
    const other = page.locator(selector).first();
    if (await other.isVisible().catch(() => false)) {
      const otherBox = await other.boundingBox();
      expect(overlaps(box, otherBox), `playlist button overlaps ${selector}`).toBe(false);
    }
  }
});
