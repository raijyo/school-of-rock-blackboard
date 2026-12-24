// 公開データベース（Wikidata・Wikipedia）と GitHub の返事を、固定のデータに置き換える（指示書 015・022 の確認で使う）
const mb = (n) => `${n.toString(16).padStart(8, "0")}-0000-4000-8000-000000000000`;
// 固定の Wikidata: 検索の言葉 → 見つかる項目。音楽の人には mb（MusicBrainz の ID）がある
const DB = {
  Q9000001: { ja: "春風テストバンド", en: "Harukaze Test Band", desc: "日本のロックバンド", mb: mb(1), start: "1999" },
  Q9000002: { en: "Glasswing Orchestra", desc: "イギリスのロックバンド", mb: mb(2), start: "1984" },
  Q9000003: { en: "Mira Testwood", desc: "アメリカの歌手", mb: mb(3), birth: "1990" },
  Q9000004: { en: "Genesis Test", desc: "イギリスのプログレッシブ・ロックバンド", mb: mb(4), start: "1967" },
  Q9000005: { en: "Genesis Test", desc: "フランスのエレクトロニックの二人組", mb: mb(5), start: "2008" },
  Q9000006: { en: "Barack Testbama", desc: "アメリカの政治家" }, // 音楽の人ではない（MusicBrainz の ID がない）
  Q9000007: { en: "Quen", desc: "ポーランドのロックバンド", mb: mb(7), start: "2011" }, // 打ち間違いと同じ名前の別のバンド
  Q15862: { en: "Queen", ja: "クイーン", desc: "イギリスのロックバンド", mb: "0383dadf-2a4e-4d10-a46a-e9e041da8eb3", start: "1970" },
};
const SEARCH = {
  "春風テストバンド": ["Q9000001"], "glasswing orchestra": ["Q9000002"], "mira testwood": ["Q9000003"],
  "genesis test": ["Q9000004", "Q9000005"], "barack testbama": ["Q9000006"], "quen": ["Q9000007", "Q15862"],
  "the queen band": ["Q15862"],
};
// 別名で当たったとき（Wikidata は match に当たった別名を返す）
const ALIAS = { "the queen band": { Q15862: "The Queen Band" } };
// 進路相談室で使うつながり（指示書 038）: qid → { links: [[相手, 向き]], genres: [英語のジャンル名] }
const REL = {
  Q9000002: { links: [["Q15862", "in"]], genres: ["rock music"] }, // Glasswing Orchestra は Queen から影響を受けた
  Q9000003: { links: [], genres: ["pop music"] }, // Mira Testwood: つながりはなく、ジャンルだけ
  Q9000001: { links: [], genres: [] }, // 春風テストバンド: 何も分からない
};
const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(body) });

async function mockDB(page, opt = {}) {
  const calls = { wd: 0, sparql: 0, gh: 0 };
  await page.route(/https:\/\/www\.wikidata\.org\/w\/api\.php.*/, async (route) => {
    calls.wd++;
    if (opt.offline) return route.abort("internetdisconnected");
    if (opt.slow) await new Promise((r) => setTimeout(r, 9500));
    const u = new URL(route.request().url());
    const q = (u.searchParams.get("search") || "").toLowerCase();
    const lang = u.searchParams.get("language");
    const ids = SEARCH[q] || [];
    return json(route, { search: ids.map((id) => ({ id, label: (lang === "ja" && DB[id].ja) || DB[id].en, description: DB[id].desc, match: (ALIAS[q] && ALIAS[q][id]) ? { type: "alias", text: ALIAS[q][id] } : { type: "label", text: (lang === "ja" && DB[id].ja) || DB[id].en } })) });
  });
  await page.route(/https:\/\/query\.wikidata\.org\/sparql.*/, async (route) => {
    calls.sparql++;
    const query = new URL(route.request().url()).searchParams.get("query") || "";
    const ids = [...query.matchAll(/wd:(Q\d+)/g)].map((m) => m[1]);
    if (/P737/.test(query)) { // つながりの問い合わせ
      if (opt.relOffline) return route.abort("internetdisconnected");
      const r = REL[ids[0]] || { links: [], genres: [] };
      const bindings = [...r.links.map(([q, rel]) => ({ rel: { value: rel }, other: { value: `http://www.wikidata.org/entity/${q}` }, ...(DB[q] && DB[q].mb ? { mb: { value: DB[q].mb } } : {}) })),
        ...r.genres.map((g) => ({ rel: { value: "genre" }, gl: { value: g } }))];
      return json(route, { results: { bindings } });
    }
    const bindings = ids.filter((id) => DB[id] && DB[id].mb).map((id) => {
      const d = DB[id], b = { item: { value: `http://www.wikidata.org/entity/${id}` }, mb: { value: d.mb } };
      if (d.start) b.start = { value: `${d.start}-01-01T00:00:00Z` };
      if (d.birth) b.birth = { value: `${d.birth}-05-01T00:00:00Z` };
      if (d.ja) b.labelJa = { value: d.ja };
      if (d.en) b.labelEn = { value: d.en };
      b.descJa = { value: d.desc };
      return b;
    });
    return json(route, { results: { bindings } });
  });
  await page.route(/https:\/\/(ja|en)\.wikipedia\.org\/w\/api\.php.*/, (route) => {
    const u = new URL(route.request().url());
    if (u.searchParams.get("action") === "opensearch") return json(route, [u.searchParams.get("search"), [], [], []]);
    return json(route, { query: { pages: {} } });
  });
  await page.route(/https:\/\/api\.github\.com\/.*/, (route) => { calls.gh++; return json(route, opt.issues || []); });
  return calls;
}

module.exports = { mb, DB, REL, mockDB };
