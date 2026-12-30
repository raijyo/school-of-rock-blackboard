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
  Q9000008: { ja: "雨宿りテスト団", en: "Amayadori Test Dan", desc: "日本のスカパンク・バンド", mb: mb(8), start: "1995" }, // つながりは Wikipedia の記事からだけ
  Q9000009: { en: "Nanimo Testo", desc: "", mb: mb(9) }, // 名前だけで、何も分からない
  Q9000010: { en: "Testo Fusion Ensemble", desc: "American jazz ensemble", mb: mb(10), start: "2004" }, // 記事の内容が近いのは、別の教室のポップの人ばかり（指示書 075 の続き）
  Q15862: { en: "Queen", ja: "クイーン", desc: "イギリスのロックバンド", mb: "0383dadf-2a4e-4d10-a46a-e9e041da8eb3", start: "1970" },
};
const SEARCH = {
  "春風テストバンド": ["Q9000001"], "glasswing orchestra": ["Q9000002"], "mira testwood": ["Q9000003"],
  "genesis test": ["Q9000004", "Q9000005"], "barack testbama": ["Q9000006"], "quen": ["Q9000007", "Q15862"],
  "the queen band": ["Q15862"], "雨宿りテスト団": ["Q9000008"], "nanimo testo": ["Q9000009"], "testo fusion ensemble": ["Q9000010"],
};
// 別名で当たったとき（Wikidata は match に当たった別名を返す）
const ALIAS = { "the queen band": { Q15862: "The Queen Band" } };
// 進路相談室で使うつながり（指示書 038）: qid → { links: [[相手, 向き]], genres: [英語のジャンル名] }
const REL = {
  Q9000002: { links: [["Q15862", "in"]], genres: ["rock music"] }, // Glasswing Orchestra は Queen から影響を受けた
  Q9000003: { links: [], genres: ["pop music"] }, // Mira Testwood: つながりはなく、ジャンルだけ
  Q9000001: { links: [], genres: [] }, // 春風テストバンド: 説明（日本のロックバンド）だけ
  Q9000008: { links: [], genres: ["ska punk"], countries: ["Q17"], articles: { ja: "雨宿りテスト団" } },
  Q9000010: { links: [], genres: ["jazz fusion"], countries: ["Q30"], articles: { en: "Testo Fusion Ensemble" } },
};
// Wikipedia の記事に名前が出てくる人・内容が近い人（題名 → Wikidata の番号。2回に分けて返す）
const WIKI = { "雨宿りテスト団": { links: [["Q742464", "Q17"], ["Q15862"]], like: ["Q742464"] },
  // 本物でよく起きた形: 英語の記事の「内容が近い」が、同じ国のポップの人ばかり（ABBA・Spice Girls・Backstreet Boys・NSYNC・Destiny's Child）
  "Testo Fusion Ensemble": { links: [[]], like: ["Q18233", "Q55641", "Q17140", "Q154454", "Q153056"] } };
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
    // つながりの問い合わせ。重いほう（P737: 影響・メンバー）と軽いほう（P136: ジャンル・国・記事の題）に分かれている（指示書 075）
    const heavy = /P737/.test(query), light = /P136/.test(query);
    if (heavy || light) {
      if (opt.relOffline) return route.abort("internetdisconnected");
      if (heavy && opt.linksSlow) await new Promise((r) => setTimeout(r, opt.linksSlow)); // 本物でよくある: 重いほうだけ時間がかかる
      const r = REL[ids[0]] || { links: [], genres: [] };
      const bindings = [...(heavy ? r.links : []).map(([q, rel]) => ({ rel: { value: rel }, other: { value: `http://www.wikidata.org/entity/${q}` }, ...(DB[q] && DB[q].mb ? { mb: { value: DB[q].mb } } : {}) })),
        ...(light ? r.genres : []).map((g) => ({ rel: { value: "genre" }, gl: { value: g } })),
        ...(light ? r.countries || [] : []).map((q) => ({ rel: { value: "country" }, other: { value: `http://www.wikidata.org/entity/${q}` } })),
        ...Object.entries(light ? r.articles || {} : {}).map(([lang, t]) => ({ rel: { value: lang }, gl: { value: t } }))];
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
    const gen = u.searchParams.get("generator"), w = WIKI[(u.searchParams.get("titles") || u.searchParams.get("gsrsearch") || "").replace("morelike:", "")];
    if (gen && w) {
      const k = +(u.searchParams.get("gplcontinue") || 0), ids = gen === "links" ? w.links[k] : w.like;
      return json(route, { ...(gen === "links" && w.links[k + 1] ? { continue: { gplcontinue: String(k + 1), continue: "x" } } : {}),
        query: { pages: Object.fromEntries(ids.map((q, i) => [i, { index: i + 1, pageprops: { wikibase_item: q } }])) } });
    }
    return json(route, { query: { pages: {} } });
  });
  await page.route(/https:\/\/api\.github\.com\/.*/, (route) => { calls.gh++; return json(route, opt.issues || []); });
  return calls;
}

module.exports = { mb, DB, REL, mockDB };
