// 一時的な確認（自己点検 2026-12-28 3:38）: 束003 の10人の解説が、スマホと PC の幅で崩れずに開くか。マージしない
const { test, expect } = require("@playwright/test");
const IDS = ["0383dadf-2a4e-4d10-a46a-e9e041da8eb3","056e4f3e-d505-4dad-8ec1-d04f521cbb56","164f0d73-1234-4e2c-8743-d77bf2191051","1d543e07-d0d2-4834-a8db-d65c50c2a856","2ce02909-598b-44ef-a456-151ba0a3bd70","561d854a-6a28-4aa7-8c99-323e6ce46c2a","7db6aae5-6644-4513-9bfc-ca2e79d4469c","ec79fc88-5258-48c5-8a58-c06419911e01","f3def1b0-565b-44f5-81c5-d079dda8e65f","f86f1f07-d182-45ce-ae93-ef610880ca72"];
for (const id of IDS) {
  test(`束003 ${id}`, async ({ page }, testInfo) => {
    const errs = [];
    page.on("pageerror", (e) => errs.push(String(e)));
    await page.goto(`index.html#/deep/${id}`);
    await expect(page.locator("#deep .deep-title")).not.toBeEmpty({ timeout: 30_000 });
    const r = await page.evaluate(() => {
      const W = window.innerWidth;
      const art = document.querySelector("#deep .deep-article");
      const box = art.getBoundingClientRect();
      const out = [];
      for (const el of document.querySelectorAll("#deep .deep-article *, #deep .deep-sources *, #deep .deep-title, #deep .deep-meta")) {
        const b = el.getBoundingClientRect();
        if (!b.width) continue;
        if (b.right > W + 1 || b.left < -1) out.push(`画面外 ${el.tagName}.${el.className} ${Math.round(b.left)}-${Math.round(b.right)}/${W}`);
        if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflowX === "visible" && el.clientWidth) out.push(`はみ出し ${el.tagName}.${el.className} ${el.scrollWidth}>${el.clientWidth}`);
      }
      const h2 = [...art.querySelectorAll(":scope > h3")].map((h) => h.textContent.trim());
      const srcs = [...document.querySelectorAll("#deep .deep-sources a")].map((a) => a.href);
      const raw = /\]\(|^#|\*\*/m.test(art.innerText);
      return { side: document.documentElement.scrollWidth > W + 1, out: out.slice(0, 8), h2: h2.length, srcs: srcs.length, raw, fs: parseFloat(getComputedStyle(art.querySelector(":scope > p:not(.deep-kicker):not(.deep-meta)")).fontSize), artW: Math.round(box.width), W };
    });
    console.log("RES", testInfo.project.name, id, JSON.stringify(r));
    for (const [nm, sel] of [["top", null], ["src", "#deep .deep-sources"]]) {
      if (sel) await page.locator(sel).evaluate((e) => e.scrollIntoView({ block: "start" }));
      const buf = await page.screenshot({ scale: "css" });
      const b64 = buf.toString("base64"), size = 6000, n = Math.ceil(b64.length / size);
      for (let i = 0; i < n; i++) console.log(`SHOT ${testInfo.project.name}_${id.slice(0, 8)}_${nm} ${i + 1}/${n} ${b64.slice(i * size, (i + 1) * size)}`);
    }
    expect(errs).toEqual([]);
    expect(r.side, "横にはみ出さない").toBe(false);
    expect(r.out, "画面からはみ出す部品").toEqual([]);
    expect(r.h2, "見出し").toBeGreaterThan(0);
    expect(r.srcs, "出典のリンク").toBeGreaterThan(0);
    expect(r.raw, "Markdown の記号が字のまま残る").toBe(false);
    expect(r.fs).toBeGreaterThanOrEqual(16);
  });
}
