// 一時的な調べ（103 の下調べ）: 公開ページの応答の見出しを記録に出す。サイトの中身は変えない
const { test } = require("@playwright/test");
test("公開ページの応答の見出し", async ({ request }, testInfo) => {
  test.skip(testInfo.project.name !== "PC", "PC だけ");
  const base = "https://raijyo.github.io/school-of-rock-blackboard/";
  for (const f of ["", "index.html", "app.js", "school.js", "style.css", "data/graph.json", "data/about.json", "data/news.json", "data/bio/index.json", "img/news/x-missing.png", "manifest.webmanifest", "sw.js"]) {
    for (let k = 0; k < 2; k++) {
      const r = await request.get(base + f, { headers: { "Cache-Control": "no-cache" } }).catch((e) => null);
      if (!r) { console.log(`HDR ${f} 失敗`); continue; }
      const h = r.headers();
      console.log(`HDR ${f || "/"} ${r.status()} lm=${h["last-modified"]} etag=${h["etag"]} cc=${h["cache-control"]} age=${h["age"]} xc=${h["x-cache"]} served=${h["x-served-by"]} via=${h["via"]}`);
    }
  }
});
