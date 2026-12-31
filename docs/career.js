/* 進路相談室（指示書 024）
 *
 * 好きなアーティストを入れると、先生と1問ずつ話しながら、次に聴く1枚を決める部屋。
 * - 候補: 好きな人から線（影響・似ている・メンバー）を1〜2本たどった人のアルバム（graph.json の albums）
 * - 質問: 今残っている候補を、いちばんよく分ける質問を選ぶ（どの答えでも3人以上残り、答えで残る人が変わるものだけ）
 * - 結果: 第一志望1枚と併願2枚。道すじ（線）と、薦める理由（線の種類・年・教室・選んだ答え）を出す
 * - 外へは何も送らない。前に薦めたレコードと「もう持っている」は、この端末（localStorage）にだけ覚える
 *
 * 点の付け方は、下の SCORE にまとめてある（README の「進路相談室の点の付け方」に同じことを書いた）。
 */
(function () {
  "use strict";

  // ---------------------------------------------------------------- 点の付け方（ここ1か所で決める）
  const SCORE = {
    type: { influence: 1.0, member: 0.9, similar: 0.75, mention: 0.6, like: 0.8, other: 0.5 }, // 線の種類ごとの重み
    hop2: 0.5, // 線を2本たどった人は、1本の人の半分
    late: -0.8, // 最初の活動から35年より後のアルバム（亡くなったあとの編集盤など）しかない人
    close: { base: -0.3, sim: 1.4, year: 0.3 }, // 黒板にいない人の相談で、ジャンル・年の近さから足した人（ジャンルの重なり 0〜1 にかける・年が12年以内）
    out: { sim: 1.4, room: 0.6, year: 0.3, home: 0.3, keep: 40 }, // 黒板にいない人の相談: ジャンルの重なり・同じ教室・年が12年以内・同じ国（日本か外か）を足し、近い順に40人だけを候補に残す
    fallback: -3, // 直接のつながりがなく、同じ教室・同じ年代から補った人
    fame: 0.35, // 重要度（0〜1 にならしたもの）にかける
    sameRoom: 0.4, // 好きな人と同じ教室の人
    adventure: { hop2: 1.2, otherRoom: 0.8, hidden: 0.8 }, // 「もっと冒険したい」
    near: { hop1: 1.2, sameRoom: 0.8 }, // 「もっと近いのがいい」
  };
  const LATE_YEARS = 35;
  const MIN_GROUP = 3; // 答えのどれを選んでも、3人以上は残る質問だけ出す
  const STOP_AT = 4; // 残りがこの人数以下になったら結果へ
  const MAX_Q = 5, MIN_POOL = 30;
  // 質問の種類の好み（分け方が同じくらいなら、話として面白いほうを先に）
  const PREFER = { jp: 0.1, year: -0.1, dir: 0.35, pair: 0.3, era: 0.25, near: 0.15, hop: 0.05, area: 0.05, kind: 0, fame: -0.15 };
  // mention・like は、黒板にいない人を入れたときだけの線（Wikipedia の記事に名前が出てくる・記事の内容が近い）
  const TYPES = ["influence", "similar", "member", "mention", "like"];

  const AREA = { na: "北米", uk: "イギリス", eu: "ヨーロッパ", as: "アジア・オセアニア", la: "中南米・アフリカ" }; // 年表の「地域」と同じ分け方

  // ---------------------------------------------------------------- 候補を集める
  // G: { nodes, byId(Map), adj(Map id → [{ to, e }]), imp(id) → 数 }
  function albumOf(n, skip) {
    const al = (n.albums || []).filter((a) => a.t && !skip(n, a));
    if (!al.length) return null;
    const base = n.since || n.year || 0;
    const ok = al.find((a) => !a.y || !base || (a.y >= base - 3 && a.y <= base + LATE_YEARS));
    return { a: ok || al[0], late: !ok };
  }
  const akey = (id, t) => `${id}|${t}`;

  // ジャンルの重なり（0〜1）。めずらしいジャンルが重なるほど高い（rock だけの重なりは低く数える）。
  // 「ska punk」と「Japanese ska」のように、言葉の一部が同じものも近いとみる（top は、名前がそっくり同じジャンルだけ）
  const feats = (n) => {
    const f = new Set();
    for (const g of n.genres || []) { const t = g.toLowerCase(); f.add(t); for (const w of t.split(/[^a-z&]+/)) if (w.length >= 3 && w !== "music" && w !== "and") f.add(`~${w}`); }
    return f;
  };
  function genreSim(G) {
    if (!G.df) {
      G.df = new Map();
      for (const n of G.nodes) for (const g of feats(n)) G.df.set(g, (G.df.get(g) || 0) + 1);
    }
    const idf = (g) => Math.log((G.nodes.length + 1) / (1 + (G.df.get(g) || 0)));
    return (a, b) => {
      const A = [...feats(a)].filter((g) => G.df.has(g)), B = feats(b);
      const tot = A.reduce((s, g) => s + idf(g), 0), hit = A.filter((g) => B.has(g)).sort((x, y) => idf(y) - idf(x));
      return { v: tot ? hit.reduce((s, g) => s + idf(g), 0) / tot : 0, top: hit.find((g) => g[0] !== "~") || null };
    };
  }
  const yearOfNode = (n) => n.since || n.year || n.guess || 0;

  function gather(G, seeds, opt = {}) {
    const S = new Set(seeds.map((n) => n.id));
    const skip = opt.skip || (() => false);
    const best = new Map();
    const put = (c, path, str, hop) => {
      if (S.has(c.id)) return;
      const cur = best.get(c.id);
      if (cur && cur.str >= str) return;
      best.set(c.id, { n: c, path, str, hop });
    };
    for (const s of seeds) {
      let direct = 0;
      for (const { to, e } of G.adj.get(s.id) || []) {
        if (!TYPES.includes(e.type)) continue;
        const m = G.byId.get(to);
        if (!m || (s.pick && !(m.rooms || []).includes(s.pick))) continue; // 教室を選んだときは、その教室の人だけ
        const w1 = SCORE.type[e.type] * (e.w || 0.6);
        put(m, [{ id: s.id }, { id: m.id, e }], w1, 1);
        if (s.out && ++direct > 8) continue; // 黒板にいない人は、つながりの強い8人の先だけ
        for (const { to: t2, e: e2 } of G.adj.get(m.id) || []) {
          if (!TYPES.includes(e2.type) || t2 === s.id) continue;
          const c = G.byId.get(t2);
          if (!c || (s.pick && !(c.rooms || []).includes(s.pick))) continue;
          put(c, [{ id: s.id }, { id: m.id, e }, { id: c.id, e: e2 }], SCORE.hop2 * (e.type === "mention" || e.type === "like" ? 0.4 : 1) * w1 * SCORE.type[e2.type] * (e2.w || 0.6), 2);
        }
      }
    }
    const out = [];
    for (const x of best.values()) {
      const al = albumOf(x.n, skip);
      if (!al) continue;
      out.push({ ...x, album: al.a, late: al.late, rel: relOf(x.path), seed: x.path[0].id, via: x.hop === 2 ? x.path[1].id : null });
    }
    // 直接のつながりが少ない人: 同じ教室・同じ年代の人で補う（「直接のつながりは見つからなかったので」と言う）
    // 黒板にいない人は、つながりがあっても、ジャンルと年の近い人をいつも足す（つながりが有名な人だけに寄らないように）
    const want = seeds[0].out ? Math.max(MIN_POOL, out.length + 20) : MIN_POOL;
    if (out.length < want) {
      const s = seeds[0], room = s.rooms && s.rooms[0], y = yearOfNode(s), have = new Set(out.map((x) => x.n.id));
      // 年代の近い順（15年ずつの幅で区切り、その中は重要度の高い順）
      const gap = (n) => (y ? Math.floor(Math.abs(n.since - y) / 15) : 0);
      const near = G.nodes.filter((n) => !S.has(n.id) && !have.has(n.id) && n.rooms && n.rooms[0] === room && n.since)
        .sort((a, b) => gap(a) - gap(b) || G.imp(b.id) - G.imp(a.id));
      const sim = s.out ? genreSim(G) : null;
      // 黒板にいない人: ジャンルの重なり・年の近さ・国で近い順（有名な順にはしない）
      const close = sim && G.nodes.filter((n) => !S.has(n.id) && !have.has(n.id) && n.rooms && n.rooms.length && (!s.pick || n.rooms.includes(s.pick)))
        .map((n) => ({ n, g: sim(s, n) })).filter((q) => q.g.v > 0 || (q.n.rooms || []).includes(room))
        .map((q) => ({ ...q, v: q.g.v * 3 + (q.n.rooms[0] === room ? 0.6 : 0) - (y && yearOfNode(q.n) ? Math.min(3, Math.abs(yearOfNode(q.n) - y) / 12) : 1.5) + (s.jp != null && !!q.n.jp === !!s.jp ? 1 : 0) }))
        .sort((a, b) => b.v - a.v || G.imp(b.n.id) - G.imp(a.n.id));
      for (const { n, g } of close || near.map((n) => ({ n, g: null }))) {
        if (out.length >= want) break;
        const al = albumOf(n, skip);
        if (!al) continue;
        out.push({ n, path: [{ id: s.id }, { id: n.id, e: null }], str: 0, hop: 9, album: al.a, late: al.late, rel: "fallback", seed: s.id, via: null, fallback: true, ...(g ? { close: true, sim: g.v, genre: g.top, sameAge: !!y && !!yearOfNode(n) && Math.abs(yearOfNode(n) - y) <= 12 } : {}) });
      }
    }
    // 黒板にいない人の相談: 線を2本たどると、ジャンルも教室も遠い有名な人が大勢入る（ジャズの人にポップのグループが並ぶなど）。
    // どの答えを選んでも近い人が残るように、その人との近さを付け、近い人だけを候補にする
    for (const s of seeds.filter((q) => q.out)) {
      const sim = genreSim(G), y = yearOfNode(s), room = (s.rooms || [])[0], O = SCORE.out;
      const mine = out.filter((x) => x.seed === s.id);
      for (const x of mine) {
        const g = sim(s, x.n).v, inRoom = (x.n.rooms || []).includes(room), e = x.path[1].e;
        x.fit = g * O.sim + (x.n.rooms[0] === room ? O.room : inRoom ? O.room / 2 : 0) + (y && yearOfNode(x.n) && Math.abs(yearOfNode(x.n) - y) <= 12 ? O.year : 0) + (s.jp != null && !!x.n.jp === !!s.jp ? O.home : 0);
        x.far = !inRoom && g < 0.25 && !(x.hop === 1 && e && (e.type === "influence" || e.type === "member" || e.w >= 0.45)); // 教室もジャンルもちがい、強いつながりもない
      }
      const near = mine.filter((x) => !x.far).sort((a, b) => b.str * 2 + b.fit - a.str * 2 - a.fit);
      if (near.length < 8) continue; // 近い人が少なすぎるときは、そのまま
      const keep = new Set(near.slice(0, O.keep));
      for (let i = out.length - 1; i >= 0; i--) if (out[i].seed === s.id && !keep.has(out[i])) out.splice(i, 1);
    }
    // 重要度を、候補の中で 0〜1 にならす
    const imps = out.map((x) => G.imp(x.n.id)).sort((a, b) => a - b);
    const rankOf = (v) => (imps.length > 1 ? imps.filter((q) => q < v).length / (imps.length - 1) : 0.5);
    for (const x of out) x.fame = rankOf(G.imp(x.n.id));
    return out;
  }
  // 好きな人から見て、その人はルーツ（影響を受けた先）か、その先（影響を与えた先）か、横（似ている・メンバー）か
  function relOf(path) {
    let dir = null;
    for (let i = 1; i < path.length; i++) {
      const e = path[i].e;
      if (!e || e.type !== "influence") return "side";
      const d = e.t === path[i - 1].id ? "root" : "branch"; // e.s が e.t に影響を与えた。前の人が e.t なら、この人は前の人のルーツ
      if (dir && dir !== d) return "side";
      dir = d;
    }
    return dir || "side";
  }

  // ---------------------------------------------------------------- 質問
  // それぞれの質問は、答えごとに「残す人」を決める test を持つ。text は名前を入れて作る（3通り以上）
  const nm = (G, id) => G.name(G.byId.get(id));
  function questionKinds(G, seeds, pool) {
    const s = seeds[0], sn = G.name(s), sy = s.since || s.year;
    const room = s.rooms && s.rooms[0];
    const pick = (f) => { const x = pool.filter(f).sort((a, b) => G.imp(b.n.id) - G.imp(a.n.id))[0]; return x ? G.name(x.n) : ""; };
    const eg = (f) => { const p = pick(f); return p ? `（${p}など）` : ""; };
    const qs = [];
    qs.push({ type: "dir", text: [
      `${sn}が聴いて育った音と、${sn}に憧れた人の音、どちらへ進みたい？`,
      `${sn}のルーツをさかのぼるか、${sn}の影響を受けた人へ進むか。どちらにしますか？`,
      `${sn}より前の源流と、${sn}から続く流れ。行ってみたいのはどちら？`,
    ], answers: [
      { key: "root", label: `ルーツへ${eg((x) => x.rel === "root")}`, said: "ルーツをたどりたい", test: (x) => x.rel === "root" },
      { key: "branch", label: `その先へ${eg((x) => x.rel === "branch")}`, said: `${sn}に憧れた人へ進みたい`, test: (x) => x.rel === "branch" },
      { key: "side", label: `横のつながり${eg((x) => x.rel === "side")}`, said: `${sn}と似ている人や仲間がいい`, test: (x) => x.rel === "side" },
    ] });
    if (sy) qs.push({ type: "era", text: [
      `${sn}が出てくる${sy}年より前の時代と、あとの時代。どちらが気になる？`,
      `時代でいうと、${sy}年より昔と、それより新しいの、どっち？`,
      `${sn}の${sy}年を真ん中にして、さかのぼる？ それとも新しいほう？`,
    ], answers: [
      { key: "before", label: `${sy}年より前${eg((x) => x.n.since && x.n.since < sy)}`, said: `${sy}年より前の時代がいい`, test: (x) => !!x.n.since && x.n.since < sy },
      { key: "after", label: `${sy}年よりあと${eg((x) => x.n.since && x.n.since > sy)}`, said: `${sy}年よりあとの時代がいい`, test: (x) => !!x.n.since && x.n.since > sy },
    ] });
    if (room) qs.push({ type: "near", text: [
      `地元で進学するか、遠くの学校へ行くか。${G.roomName(room)}の教室の人と、ほかの教室の人なら？`,
      `${G.roomName(room)}の中で探す？ それとも、ほかのジャンルの教室までのぞいてみる？`,
      `同じ${G.roomName(room)}の教室と、別の教室。どちらから選びましょうか。`,
    ], answers: [
      { key: "same", label: `${G.roomName(room)}の教室${eg((x) => x.n.rooms[0] === room)}`, said: "地元で進学", test: (x) => x.n.rooms[0] === room },
      { key: "other", label: `ほかの教室${eg((x) => x.n.rooms[0] !== room)}`, said: "遠くの学校へ", test: (x) => x.n.rooms[0] !== room },
    ] });
    qs.push({ type: "hop", text: [
      `${sn}から線1本でたどれる近い人と、2本先の少し遠い人。どちらにしますか？`,
      `${sn}と直接つながっている人にする？ それとも、もう一つ先まで足をのばす？`,
      `近道と寄り道なら、どっち？ ${sn}のすぐとなりか、そのとなりのとなりか。`,
    ], answers: [
      { key: "hop1", label: `線1本${eg((x) => x.hop === 1)}`, said: "線1本でたどれる近い人", test: (x) => x.hop === 1 },
      { key: "hop2", label: `線2本${eg((x) => x.hop === 2)}`, said: "2本先の少し遠い人", test: (x) => x.hop === 2 },
    ] });
    qs.push({ type: "fame", text: [
      "定番の名盤と、知る人ぞ知る掘り出し物。どちらがいい？",
      `${sn}が好きな人なら、まずは定番から？ それとも、あまり知られていない人？`,
      "よく名前が出てくる人と、黒板の端にいる人。どちらを聴いてみたい？",
    ], answers: [
      { key: "canon", label: `定番${eg((x) => x.fame >= 0.5)}`, said: "定番がいい", test: (x) => x.fame >= 0.5 },
      { key: "hidden", label: `掘り出し物${eg((x) => x.fame < 0.5)}`, said: "掘り出し物がいい", test: (x) => x.fame < 0.5 },
    ] });
    if (s.area) qs.push({ type: "area", text: [
      `${sn}と同じ${AREA[s.area] || "地域"}の人と、ほかの国の人。どちらにしますか？`,
      `国でいうと、${AREA[s.area] || "同じ地域"}の中か、外か。どっちが気になる？`,
      `${AREA[s.area] || "同じ地域"}から選ぶ？ それとも海の向こう？`,
    ], answers: [
      { key: "home", label: `${AREA[s.area] || "同じ地域"}${eg((x) => x.n.area === s.area)}`, said: `${AREA[s.area] || "同じ地域"}の人がいい`, test: (x) => x.n.area === s.area },
      { key: "away", label: `ほかの国${eg((x) => x.n.area && x.n.area !== s.area)}`, said: "ほかの国の人がいい", test: (x) => !!x.n.area && x.n.area !== s.area },
    ] });
    qs.push({ type: "jp", text: [
      "日本の人と、世界の人。どちらから選びましょうか。",
      `${sn}の次は、日本の人にする？ それとも海外の人？`,
      "国内で探すか、世界で探すか。どちらにしますか？",
    ], answers: [
      { key: "jp", label: `日本の人${eg((x) => !!x.n.jp)}`, said: "日本の人がいい", test: (x) => !!x.n.jp },
      { key: "world", label: `世界の人${eg((x) => !x.n.jp)}`, said: "世界の人がいい", test: (x) => !x.n.jp },
    ] });
    qs.push({ type: "kind", text: [
      "バンドと、ひとりの人。聴きたいのはどちら？",
      `${sn}の次は、グループにする？ それともソロの人？`,
      "大勢で鳴らす音と、ひとりの音。どちらの気分ですか？",
    ], answers: [
      { key: "band", label: `バンド・グループ${eg((x) => !x.n.human)}`, said: "バンドがいい", test: (x) => !x.n.human },
      { key: "solo", label: `ひとりの人${eg((x) => !!x.n.human)}`, said: "ソロの人がいい", test: (x) => !!x.n.human },
    ] });
    // アルバムの年: 今の候補のまん中の年より古い1枚か、新しい1枚か
    const ys = pool.map((x) => x.album.y).filter(Boolean).sort((p, q) => p - q);
    if (ys.length >= 4) {
      const mid = ys[Math.floor(ys.length / 2)];
      qs.push({ type: "year", text: [
        `レコードの年でいうと、${mid}年より前に出た1枚と、${mid}年からあとの1枚。どちらにしますか？`,
        `古いレコードと新しいレコード、どっちを聴きたい？ さかいめは${mid}年です。`,
        `${mid}年をさかいに、昔の1枚にする？ それとも最近の1枚？`,
      ], answers: [
        { key: "old", label: `${mid}年より前${eg((x) => x.album.y && x.album.y < mid)}`, said: `${mid}年より前に出た1枚がいい`, test: (x) => !!x.album.y && x.album.y < mid },
        { key: "new", label: `${mid}年からあと${eg((x) => x.album.y && x.album.y >= mid)}`, said: `${mid}年からあとの1枚がいい`, test: (x) => !!x.album.y && x.album.y >= mid },
      ] });
    }
    // 具体的な2人: 2本先の人を、だれを通ってたどり着いたかで分ける
    const vias = new Map();
    for (const x of pool) if (x.via) vias.set(x.via, (vias.get(x.via) || 0) + 1);
    const top = [...vias.entries()].sort((a, b) => b[1] - a[1] || G.imp(b[0]) - G.imp(a[0]));
    if (top.length >= 2) {
      const [A, B] = [top[0][0], top[1][0]], an = nm(G, A), bn = nm(G, B);
      const under = (v) => (x) => x.via === v || x.n.id === v;
      qs.push({ type: "pair", text: [
        `この2人なら、どちらが気になる？ ${an}と${bn}。`,
        `${an}と${bn}、どちらのまわりを探しましょうか。`,
        `${sn}のとなりに${an}と${bn}がいます。どちらの道を行く？`,
      ], answers: [
        { key: "A", label: `${an}のほう`, said: `${an}が気になる`, test: under(A) },
        { key: "B", label: `${bn}のほう`, said: `${bn}が気になる`, test: under(B) },
      ] });
    }
    return qs;
  }
  // 答えごとに残る人を数え、どの答えでも3人以上残り、答えで残る人が変わる質問だけを残す。分け方がいちばん平らなものを選ぶ
  function bestQuestion(G, seeds, pool, asked) {
    let best = null;
    for (const q of questionKinds(G, seeds, pool)) {
      if (asked.includes(q.type)) continue;
      const min = pool.length >= 12 ? MIN_GROUP : asked.length < 3 ? 1 : 2; // 3問までは、少ない人でも聞けるように
      const ans = q.answers.map((a) => ({ ...a, keep: pool.filter(a.test) })).filter((a) => a.keep.length >= min);
      if (ans.length < 2) continue;
      const sets = ans.map((a) => a.keep.map((x) => x.n.id).sort().join(","));
      if (new Set(sets).size < sets.length) continue;
      if (ans.some((a) => a.keep.length === pool.length)) continue; // 絞れない答えがある質問は出さない
      const tot = ans.reduce((s, a) => s + a.keep.length, 0);
      let H = 0;
      for (const a of ans) { const p = a.keep.length / tot; H -= p * Math.log(p); }
      const v = H / Math.log(ans.length) + Math.min(...ans.map((a) => a.keep.length)) / pool.length + (PREFER[q.type] || 0);
      if (!best || v > best.v) best = { ...q, answers: ans, v };
    }
    return best;
  }

  // ---------------------------------------------------------------- 結果
  function rank(G, pool, mode) {
    const sc = (x) => {
      const seedRoom = (G.byId.get(x.seed).rooms || [])[0];
      let v = x.str * 2 + x.fame * SCORE.fame + (x.late ? SCORE.late : 0) + (x.close ? SCORE.close.base + x.sim * SCORE.close.sim + (x.sameAge ? SCORE.close.year : 0) : x.fallback ? SCORE.fallback : 0) + (x.fit && !x.close ? x.fit : 0) + (x.n.rooms[0] === seedRoom ? SCORE.sameRoom : 0);
      if (mode === "adventure") v += (x.hop === 2 ? SCORE.adventure.hop2 : 0) + (x.n.rooms[0] !== seedRoom ? SCORE.adventure.otherRoom : 0) + (1 - x.fame) * SCORE.adventure.hidden - x.str;
      if (mode === "near") v += (x.hop === 1 ? SCORE.near.hop1 : 0) + (x.n.rooms[0] === seedRoom ? SCORE.near.sameRoom : 0);
      return v;
    };
    return pool.map((x) => ({ x, v: sc(x) })).sort((a, b) => b.v - a.v || a.x.n.id.localeCompare(b.x.n.id)).map((q) => q.x);
  }
  // 残りから3枚。足りないときは、ひとつ前の段階の候補から足す
  function pickThree(G, stack, mode, avoid) {
    const got = [], seen = new Set();
    for (let i = stack.length - 1; i >= 0 && got.length < 3; i--) {
      for (const x of rank(G, stack[i], mode)) {
        if (got.length >= 3) break;
        if (seen.has(x.n.id) || (avoid && avoid.has(x.n.id))) continue;
        seen.add(x.n.id); got.push(x);
      }
    }
    return got;
  }

  // 薦める理由（線の種類・年・教室・選んだ答えから作る。音の感想は書かない）
  // answers: これまでの答え [{ said, keep: Set(その答えで残った人の id) }]（「どちらでも」は入れない）。
  // 理由に引くのは、その1枚の人が本当に残っていた答えだけ（指示書 025）。前の段階の候補から足した1枚には、外れた答えを正直に書く
  function reason(G, x, answers) {
    const s = G.byId.get(x.seed), sn = G.name(s), cn = G.name(x.n);
    const parts = [];
    const fit = x.self ? [] : answers.filter((a) => a.keep.has(x.n.id));
    const miss = x.self ? [] : answers.filter((a) => !a.keep.has(x.n.id));
    x.cited = fit.length ? fit[fit.length - 1].said : null;
    x.missed = miss.map((a) => a.said);
    if (miss.length === 1) parts.push(`「${miss[0].said}」に合う人がもういなかったので、その前の答えから選びました。`);
    else if (miss.length > 1) parts.push("いくつかの答えには合いませんが、");
    if (x.cited) parts.push(`「${x.cited}」と答えたので、`);
    if (x.self) parts.push(`${sn}本人の1枚です。`);
    else if (x.close) {
      parts.push(`${x.genre ? `${sn}と同じジャンル（${x.genre}）` : x.sim > 0.15 ? `${sn}とジャンルの近い人` : `${G.roomName(s.rooms[0])}の教室`}で、${x.sameAge ? "年も近い" : "近いところにいる"}${cn}にしました。`);
    } else if (x.fallback) parts.push(`${sn}と直接のつながりは見つからなかったので、同じ${G.roomName(s.rooms[0])}の教室で、年の近い${cn}にしました。`);
    else if (x.hop === 1) {
      const e = x.path[1].e;
      const how = e.type === "influence" ? (x.rel === "root" ? `${sn}が影響を受けた` : `${sn}から影響を受けた`) : e.type === "member" ? `${sn}のメンバー・関係者の` : e.type === "mention" ? `${sn}の記事（Wikipedia）に名前が出てくる` : e.type === "like" ? `${sn}と記事（Wikipedia）の内容が近い` : `${sn}と似ていると言われる`;
      parts.push(`${how}${cn}にしました。`);
    } else {
      const m = nm(G, x.via);
      const e1 = x.path[1].e, e2 = x.path[2].e;
      const l1 = e1.type === "influence" ? (e1.t === s.id ? `${sn}が影響を受けた${m}` : `${sn}から影響を受けた${m}`) : e1.type === "member" ? `${sn}の仲間の${m}` : e1.type === "mention" ? `${sn}の記事に名前が出てくる${m}` : e1.type === "like" ? `${sn}と記事の内容が近い${m}` : `${sn}と似ている${m}`;
      const l2 = e2.type === "influence" ? (e2.t === x.via ? "が影響を受けた" : "から影響を受けた") : e2.type === "member" ? "の仲間の" : "と似ている";
      parts.push(`${l1}${l2}${cn}にしました。`);
    }
    const y = x.album.y, sy = s.since;
    if (y && x.late) parts.push(`この1枚は${y}年に出たものです。`);
    else if (y && sy && Math.abs(y - sy) <= 60) {
      const what = s.since_by === "release" ? "最初のレコードを出す" : s.since_by === "formed" ? "結成する" : "活動を始める";
      const what2 = s.since_by === "release" ? "最初のレコードを出した" : s.since_by === "formed" ? "結成した" : "活動を始めた";
      if (y < sy) parts.push(`${sn}が${what}${sy - y}年前の1枚です。`);
      else if (y === sy) parts.push(`${sn}が${what2}のと同じ${y}年の1枚です。`);
      else parts.push(`${sn}が${what2}${y - sy}年あとの1枚です。`);
    }
    return parts.join("");
  }

  // ---------------------------------------------------------------- 相談の進め方（画面なしでも動く。確認から使う）
  function Session(G, seeds, opt = {}) {
    const st = { seeds, said: [], asked: [], stack: [], answers: [], q: null, done: false, results: null, mode: null, shown: new Set() };
    const skip = (n, a) => (opt.skip ? opt.skip(n, a) : false);
    st.stack.push(gather(G, seeds, { skip }));
    st.total = st.stack[0].length;
    const next = () => {
      const pool = st.stack[st.stack.length - 1];
      if (st.asked.length >= MAX_Q || (st.asked.length >= 3 && pool.length <= STOP_AT) || pool.length < 2) return finish();
      const q = bestQuestion(G, seeds, pool, st.asked);
      if (!q) return finish();
      st.q = q;
      return st;
    };
    const finish = () => {
      st.q = null; st.done = true;
      st.results = pickThree(G, st.stack, st.mode, st.shown);
      // 「もっと近いのがいい」のときだけ、好きな人本人の1枚を1枚まで（併願の2枚目に）
      if (st.mode === "near") {
        const s = seeds[0], al = albumOf(s, skip);
        if (al && !st.shown.has(s.id)) {
          const self = { n: s, path: [{ id: s.id }], str: 0, hop: 0, album: al.a, late: al.late, rel: "self", seed: s.id, via: null, self: true, fame: 1 };
          if (st.results.length >= 3) st.results[2] = self; else st.results.push(self);
        }
      }
      for (const x of st.results) x.why = reason(G, x, st.cites());
      return st;
    };
    // 理由に使える答え（「どちらでも」は合う・外れるに数えない）
    st.cites = () => st.answers.map((a, i) => (a.key === "any" ? null : { said: st.said[i], keep: a.keepIds })).filter(Boolean);
    st.answer = (key) => {
      const q = st.q;
      if (!q) return st;
      st.asked.push(q.type);
      if (key === "any") { st.stack.push(st.stack[st.stack.length - 1]); st.said.push(null); }
      else {
        const a = q.answers.find((x) => x.key === key);
        st.stack.push(a.keep); st.said.push(a.said);
      }
      const chosen = q.answers.find((x) => x.key === key);
      st.answers.push({ type: q.type, key, text: q.text, keepIds: chosen ? new Set(chosen.keep.map((x) => x.n.id)) : null, options: q.answers.map((a) => ({ key: a.key, label: a.label, n: a.keep.length })) });
      return next();
    };
    st.back = () => {
      if (!st.answers.length) return st;
      st.answers.pop(); st.asked.pop(); st.said.pop(); st.stack.pop();
      st.done = false; st.results = null;
      st.q = bestQuestion(G, seeds, st.stack[st.stack.length - 1], st.asked);
      if (!st.q) return finish();
      return st;
    };
    // 結果のあと: 選び直し
    st.retry = (mode) => {
      for (const x of st.results || []) st.shown.add(x.n.id);
      st.mode = mode || null;
      const before = st.shown.size;
      finish();
      if (!st.results.length && before) { st.shown.clear(); finish(); }
      return st;
    };
    // 1枚だけ入れかえる（「もう持っている」）
    st.replace = (id) => {
      const i = (st.results || []).findIndex((x) => x.n.id === id);
      if (i < 0) return st;
      const avoid = new Set([...st.shown, ...st.results.map((x) => x.n.id)]);
      const alt = pickThree(G, st.stack, st.mode, avoid)[0];
      st.shown.add(id);
      if (alt) { alt.why = reason(G, alt, st.cites()); st.results[i] = alt; } else st.results.splice(i, 1);
      return st;
    };
    st.saidList = () => st.said.filter(Boolean);
    next();
    return st;
  }

  const Engine = { SCORE, gather, genreSim, relOf, questionKinds, bestQuestion, rank, pickThree, reason, Session, akey, albumOf };
  if (typeof module !== "undefined" && module.exports) { module.exports = Engine; return; }
  window.CareerEngine = Engine;
})();

// ---------------------------------------------------------------- 進路相談室の画面（指示書 024）
(function () {
  "use strict";
  if (typeof window === "undefined" || !window.CareerEngine) return;
  const E = window.CareerEngine;
  const $ = (s) => document.querySelector(s);
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "class") el.className = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const c of kids.flat(3)) if (c != null && c !== false) el.append(c.nodeType ? c : String(c));
    return el;
  }
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (_) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* 保存できなくても動く */ } },
  };
  const SEEN = "career.seen", OWNED = "career.owned"; // 前に薦めた1枚と「もう持っている」（この端末だけ）
  const seenSet = () => new Set(store.get(SEEN) || []);
  const ownedSet = () => new Set(store.get(OWNED) || []);
  function remember(key, list) { const s = store.get(key) || []; for (const x of list) if (!s.includes(x)) s.push(x); store.set(key, s.slice(-400)); }

  let ctx = null, G = null, st = null, seeds = [], teacher = null, embeds = null, said = 0, lastLine = {}, adding = false;
  let outs = []; // この相談に入れた、黒板にいない人 [{ node, links }]
  const LINES = {
    hello: ["{s}が好きなんですね。では、次に聴く1枚を一緒に決めましょう。", "{s}ですね。そこから、次の1枚を探してみましょう。", "なるほど、{s}。では、いくつか聞かせてください。"],
    ok: ["なるほど、「{a}」ですね。", "「{a}」、と。分かりました。", "では、「{a}」で考えます。", "「{a}」ですね。書いておきます。"],
    any: ["では、ここは決めずに進みましょう。", "どちらでも、ですね。次へいきます。", "分かりました。ここは広いまま残します。"],
    back: ["では、ひとつ前の質問に戻りましょう。", "もう一度、さっきの質問から。", "ひとつ戻りますね。"],
    result: ["この3枚にしました。", "3枚まで絞れました。第一志望はこちらです。", "決まりました。調査票に書いておきますね。"],
    retry: ["では、選び直します。", "別の3枚を出してみます。", "もう一度、棚から探しますね。"],
  };
  // 同じ種類の文は、続けて同じものを出さない
  function line(kind, vars) {
    const list = LINES[kind];
    let i = (lastLine[kind] == null ? said++ : lastLine[kind] + 1) % list.length;
    lastLine[kind] = i;
    return list[i].replace(/\{(\w)\}/g, (_, k) => vars[k] || "");
  }
  function pickText(q) { const i = (said++) % q.text.length; return q.text[i]; }

  function graph() {
    const d = ctx.data();
    if (G && G.d === d && G.outs === outs) return G;
    G = { d, nodes: d.nodes, byId: ctx.byId(), adj: ctx.adj(), imp: ctx.imp, name: ctx.dispName, roomName: ctx.roomName, outs };
    if (outs.length) { // 黒板にいない人を、この相談のあいだだけ足す（黒板には出さない）
      G.byId = new Map(G.byId); G.adj = new Map(G.adj);
      for (const o of outs) { G.byId.set(o.node.id, o.node); G.adj.set(o.node.id, o.links); }
    }
    return G;
  }
  async function loadEmbeds() {
    if (embeds) return embeds;
    try { const r = await fetch("data/album_embeds.json", { cache: "no-cache" }); embeds = r.ok ? await r.json() : { albums: [] }; } catch (_) { embeds = { albums: [] }; }
    embeds.map = new Map((embeds.albums || []).map((a) => [E.akey(a.artist_id, a.title), a.spotify]));
    return embeds;
  }

  // ---- 部屋の絵（ドットで描く。押せるものはない）
  const RW = 160, RH = 78;
  function drawRoom(cv, k, total) {
    const css = cv.getBoundingClientRect().width || 320;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const U = Math.max(1, Math.floor((css * dpr) / RW));
    cv.width = RW * U; cv.height = RH * U;
    cv.style.aspectRatio = `${RW} / ${RH}`;
    const g = cv.getContext("2d");
    g.imageSmoothingEnabled = false;
    const R = (x, y, w, hh, c) => { g.fillStyle = c; g.fillRect(x * U, y * U, w * U, hh * U); };
    // 壁と床
    R(0, 0, RW, 54, "#c9c2a8"); R(0, 50, RW, 4, "#a89c7c"); R(0, 54, RW, RH - 54, "#8a6038");
    for (let x = 0; x < RW; x += 16) R(x, 54, 1, RH - 54, "#73502e");
    // 窓
    R(116, 6, 34, 26, "#5a4a30"); R(118, 8, 30, 22, "#9fd0e8"); R(132, 8, 2, 22, "#5a4a30"); R(118, 18, 30, 2, "#5a4a30");
    // 本棚とレコード
    R(4, 8, 30, 46, "#6a4424"); R(6, 10, 26, 42, "#4a2e18");
    const cols = ["#d8402e", "#2f6fd0", "#e2b84a", "#3aa05a", "#8a4ad0", "#f4f1e6", "#222", "#e07a30"];
    for (let r = 0; r < 4; r++) { R(6, 20 + r * 10, 26, 2, "#6a4424"); for (let i = 0; i < 12; i++) R(7 + i * 2, 11 + r * 10, 1, 8, cols[(i * 3 + r) % cols.length]); }
    // 「進路」の貼り紙
    R(44, 8, 22, 28, "#fbf8ee"); R(44, 8, 22, 1, "#ffffff"); R(54, 6, 2, 3, "#d8402e");
    g.fillStyle = "#2b2219"; g.font = `bold ${9 * U}px ${getComputedStyle(document.body).fontFamily}`; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("進", 55 * U, 16 * U); g.fillText("路", 55 * U, 27 * U);
    // 先生の席（先生がいないときは空いたいす）
    if (teacher) {
      R(74, 26, 16, 22, "#4a5a7a"); R(72, 30, 4, 14, "#4a5a7a"); R(88, 30, 4, 14, "#4a5a7a");
      R(78, 14, 8, 12, "#e8c4a0"); R(77, 12, 10, 4, "#3a2a1a");
    } else {
      R(74, 22, 16, 4, "#5a3a20"); R(75, 26, 2, 20, "#5a3a20"); R(87, 26, 2, 20, "#5a3a20");
    }
    // 机
    R(40, 44, 84, 6, "#7a4a24"); R(40, 44, 84, 1, "#9a6a3a"); R(44, 50, 4, 16, "#5a3418"); R(116, 50, 4, 16, "#5a3418");
    // 湯のみ
    R(116, 39, 6, 5, "#5f8a6a"); R(116, 39, 6, 1, "#8ab09a"); R(118, 36, 1, 2, "#e8e8e8");
    // 調査票
    R(46, 41, 14, 3, "#fbf8ee"); R(47, 42, 11, 1, "#9a9a9a");
    // レコードの山（残りの人数で減る）
    const n = total ? Math.max(1, Math.round((k / total) * 10)) : 10;
    for (let i = 0; i < n; i++) { R(94, 42 - i * 2, 18, 2, i % 2 ? "#1b1b1f" : "#2c2c33"); R(94 + 7, 42 - i * 2, 4, 1, cols[i % cols.length]); }
    // 自分（後ろ姿）
    R(70, 60, 24, 18, "#2e4a7a"); R(76, 50, 12, 12, "#3a2a1a"); R(77, 51, 10, 2, "#4a3a2a");
    return { U, head: { x: 82, y: 20 } };
  }
  function placeFace(cv, info) {
    const box = $("#career-face");
    box.replaceChildren();
    if (!teacher) return;
    const r = cv.getBoundingClientRect(), k = r.width / RW;
    const size = Math.round(16 * k);
    const f = ctx.miniFace(teacher, size);
    box.append(f);
    box.style.left = `${Math.round(info.head.x * k - size / 2)}px`;
    box.style.top = `${Math.round(info.head.y * k - size / 2)}px`;
  }
  function paintRoom() {
    const cv = $("#career-canvas");
    if (!cv || $("#career").hidden) return;
    const pool = st ? st.stack[st.stack.length - 1].length : 0;
    const info = drawRoom(cv, st ? (st.done ? 3 : pool) : 10, st ? st.total : 10);
    placeFace(cv, info);
  }

  // ---- 画面
  function frame() {
    const root = $("#career");
    if (root.dataset.built) return;
    root.dataset.built = "1";
    root.append(
      h("header", { class: "career-head" },
        h("button", { id: "career-back", class: "chip career-back", type: "button" }, "← 戻る"),
        h("div", { class: "career-mast" }, h("h1", {}, "進路相談室"), h("p", { id: "career-who" }))),
      h("div", { class: "career-room" }, h("canvas", { id: "career-canvas", "aria-hidden": "true" }), h("div", { id: "career-face", class: "career-face" }),
        h("div", { id: "career-left", class: "career-left", "aria-live": "polite" })),
      h("div", { id: "career-talk", class: "career-talk", "aria-live": "polite" }),
      h("div", { id: "career-ask", class: "career-ask" }),
      h("div", { id: "career-result", class: "career-result" }),
      h("p", { class: "career-note" }, "先生のせりふは、このサイトが作ったものです。先生ご本人の意見ではありません。黒板にいない人の名前は、調べるために Wikidata と Wikipedia に送ります。質問への答えは、どこにも送りません。"));
    $("#career-back").onclick = () => ctx.back();
    let rt;
    window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(paintRoom, 150); });
  }
  function say(text, who) {
    const t = $("#career-talk");
    t.replaceChildren(h("div", { class: `career-say ${who === "me" ? "me" : "sensei"}` },
      who === "me" ? null : h("b", {}, teacher ? `${ctx.dispName(teacher)}先生` : "案内"), h("p", {}, text)));
  }
  function setWho() {
    const w = $("#career-who");
    w.replaceChildren();
    if (teacher) w.append(`相談の先生: ${ctx.dispName(teacher)}（${ctx.roomName(teacher.rooms[0])}の教室）`);
    else w.append("先生は、好きな人の教室の先生が来ます");
  }
  function setLeft() {
    const el = $("#career-left");
    if (!st) { el.textContent = ""; return; }
    const pool = st.stack[st.stack.length - 1];
    el.textContent = st.done ? "3枚に決まりました" : `あと${pool.length}枚まで絞れました`;
  }

  // 1. 好きなアーティストは？
  function askName() {
    st = null; teacher = adding ? teacher : null;
    if (!adding) { seeds = []; entry = null; outs = []; }
    setWho(); setLeft();
    $("#career-result").replaceChildren();
    say(adding ? `もう1人足しますか？（あと${3 - seeds.length}人まで）` : "好きなアーティストは？ 名前を入れてください。", "guide");
    const input = h("input", { id: "career-input", type: "search", enterkeyhint: "search", autocomplete: "off", placeholder: "例: Queen、クイーン", "aria-label": "好きなアーティストの名前", list: "career-names" });
    const form = h("form", { class: "career-form", onsubmit: (ev) => { ev.preventDefault(); find(input.value); } }, input, h("button", { class: "btn primary", type: "submit" }, "決める"));
    const box = $("#career-ask");
    box.replaceChildren(form);
    const hearts = ctx.hearts().filter((n) => !seeds.includes(n)).slice(0, 3);
    if (hearts.length) box.append(h("p", { class: "career-sub" }, "♥ を付けた人から選ぶ:"), h("div", { class: "career-chips" }, hearts.map((n) => h("button", { class: "chip career-pick", type: "button", onclick: () => choose(n) }, `♥ ${ctx.dispName(n)}`))));
    if (adding) box.append(h("div", { class: "career-tools" }, h("button", { class: "chip", type: "button", onclick: () => { adding = false; start(); } }, "足さずに始める")));
    // 名前の候補（打ちながら選べる）
    let dl = $("#career-names");
    if (!dl) { dl = h("datalist", { id: "career-names" }); document.body.append(dl); }
    if (dl.dataset.ed !== String(ctx.data().edition)) {
      dl.replaceChildren(...ctx.data().nodes.filter((n) => (n.albums || []).length).sort((a, b) => ctx.imp(b.id) - ctx.imp(a.id)).slice(0, 1500)
        .map((n) => h("option", { value: n.ja && n.ja !== n.name ? `${n.name}（${n.ja}）` : n.name })));
      dl.dataset.ed = String(ctx.data().edition);
    }
  }
  // ---- 黒板にいない人を入れたとき（指示書 038）: 名前を入れただけではリクエストに入れない。
  // 先生が受け止め、Wikidata のつながり・Wikipedia の記事・ジャンルと年から近い人を探して、すぐ質問に入る（人や教室を選び直させない）
  // Wikidata のジャンルの英語名 → 教室（前に書いたものほど先に見る）
  // ジャンルの言葉から教室を決める（指示書 045）。言葉の一部ではなく、単語の区切りで見る（dubstep を dub でレゲエに、rock opera を opera でクラシックにしない）。
  // まぎらわしい組み合わせを先に見て、そのあと上から順に当てる
  const GENRE_SPECIAL = [["electronic", /\b(dubstep|trip[ -]?hop|drum (and|&|n) bass|synth[ -]?pop|electropop)\b/], ["rock", /\b(rock opera|ska[ -]punk|metal|metalcore)\b/],
    ["soul", /\b(rhythm and blues|new jack swing|contemporary r&b)\b/], ["pop", /\b(baroque pop|chamber pop)\b/]];
  const GENRE_ROOM = [["classical", /\b(classical|opera|baroque|symphon\w*|romantic music|chamber music)\b/], ["jazz", /\b(jazz|swing|bebop)\b/], ["blues", /\bblues\b/],
    ["reggae", /\b(reggae|ska|dub|dancehall|rocksteady)\b/], ["hiphop", /\b(hip[ -]?hop|rap|trap|spoken word)\b/], ["electronic", /\b(electronic|electronica|techno|house|trance|ambient|synth\w*|edm|idm)\b/],
    ["soul", /(\b(soul|funk|disco|gospel)\b|\br&b\b)/], ["folk", /\b(folk|country|bluegrass|americana|world music|traditional music)\b|min'?y[oō]/], ["rock", /\b(rock|punk|grunge|indie|alternative)\b/], ["pop", /\b(pop|idol|j-pop|k-pop)\b/]];
  function roomOfGenre(g, rooms) {
    const s = String(g).toLowerCase();
    for (const [id, re] of GENRE_SPECIAL.concat(GENRE_ROOM)) if (re.test(s) && (!rooms || rooms.has(id))) return id;
    return null;
  }
  function roomOfGenres(genres) {
    const rooms = new Set((ctx.data().rooms || []).map((r) => r.id));
    for (const g of genres) { const id = roomOfGenre(g, rooms); if (id) return id; }
    return null;
  }
  function chips(list) { return h("div", { class: "career-chips career-near" }, list); }
  async function find(q) {
    if (!q.trim()) { say("好きなアーティストの名前を入れてから、「決める」を押してください。"); return; } // 空のまま押したときも、何をすればよいかを出す（指示書 095）
    const R = window.Requests;
    if (!R) return;
    const res = R.localSearch(q, ctx.data(), ctx.full ? ctx.full() : null, ctx.imp);
    if (res.exact) return choose(res.exact);
    if (res.world) return choose(res.world);
    const box = $("#career-ask");
    const maybe = res.maybe.length ? h("div", {}, h("p", { class: "career-sub" }, "黒板にいる、似た名前の人:"),
      chips(res.maybe.map((n) => h("button", { class: "chip career-pick", type: "button", onclick: () => choose(n) }, ctx.dispName(n))))) : null;
    say("ちょっと調べてみますね…");
    box.replaceChildren(h("p", { class: "career-sub career-wait" }, "調べています…"));
    const tm = R.withTimeout(R.TIMEOUT);
    let r;
    try { r = await R.lookup(q, tm.signal); } catch (_) { r = { ok: false }; } finally { tm.done(); }
    if (!r.ok) {
      say("いま調べられません。通信を確かめて、もう一度入れてください。");
      box.replaceChildren(...[maybe, h("div", { class: "career-tools" }, h("button", { class: "chip", type: "button", onclick: () => askName() }, "もう一度入れる"))].filter(Boolean));
      return;
    }
    const full = ctx.full ? ctx.full() : ctx.data();
    const exact = r.items.filter((it) => it.exact);
    // 名前が合う人が1人だけで、別の名前で黒板にいる → その人で始める
    if (exact.length === 1) { const n = R.findNode(full, exact[0]); if (n) return choose(n); }
    if (!r.items.length) return unknownStart(q, null, maybe);
    if (exact.length === 1) return outsider(exact[0]);
    // 同じ名前の人が何人かいるか、名前が少し違う: どの人かを選んでもらう（選んでもリクエストには入れない）
    const cands = (exact.length ? exact : r.items).slice(0, 5);
    say(exact.length > 1 ? "同じ名前の人が何人かいます。どの人ですか？" : "この中にいますか？");
    box.replaceChildren(...[h("div", { class: "career-cands" }, cands.map((it) => h("button", { class: "btn career-cand", type: "button", "data-qid": it.qid,
      onclick: () => { const n = R.findNode(full, it); if (n) choose(n); else outsider(it); } },
      h("b", {}, it.ja || it.name), h("small", {}, [it.desc, it.start ? `${it.start}年〜` : it.birth ? `${it.birth}年生まれ` : ""].filter(Boolean).join("・"))))),
      maybe, h("div", { class: "career-tools" }, h("button", { class: "chip", type: "button", onclick: () => askName() }, "入れ直す"))].filter(Boolean));
  }
  // ---- 黒板にいない人で相談を続ける。近い人を調べ、その人の名前のまま、すぐ質問に入る（人や教室を選び直させない）
  const AREA_OF = { Q17: "as", Q30: "na", Q16: "na", Q145: "uk", Q21: "uk", Q22: "uk", Q25: "uk", Q142: "eu", Q183: "eu", Q38: "eu", Q29: "eu", Q34: "eu", Q20: "eu", Q33: "eu", Q35: "eu", Q55: "eu", Q31: "eu", Q27: "eu", Q189: "eu",
    Q884: "as", Q148: "as", Q408: "as", Q664: "as", Q865: "as", Q155: "la", Q414: "la", Q96: "la", Q241: "la", Q766: "la" };
  // Wikidata の説明（「日本のロックバンド」など）から教室を決める
  // 英語の説明（"American rapper" など）でも決める（指示書 075）
  const DESC_ROOM = [["hiphop", /ヒップホップ|ラッパー|hip[- ]?hop|rapper/i], ["classical", /クラシック|指揮者|オペラ|classical|conductor|opera|sitar/i], ["jazz", /ジャズ|jazz/i], ["blues", /ブルース(?!・?ロック)|\bblues\b(?! rock)/i], ["reggae", /レゲエ|スカ(?:バンド|・|パンク)|reggae|\bska\b/i],
    ["electronic", /エレクトロ|テクノ|ハウス|DJ|electronic|techno|house music/i], ["soul", /ソウル|ファンク|R&B|ゴスペル|\bsoul\b|\bfunk|gospel/i], ["folk", /フォーク|カントリー|民謡|folk|country|bluegrass/i], ["rock", /ロック|パンク|メタル|\brock\b|punk|metal/i], ["pop", /ポップ|アイドル|歌謡|\bpop\b/i]];
  const roomOfDesc = (d) => { const x = DESC_ROOM.find(([id, re]) => re.test(d || "") && (ctx.data().rooms || []).some((r) => r.id === id)); return x ? x[0] : roomOfGenres([d || ""]); };
  async function outsider(it) {
    const R = window.Requests, box = $("#career-ask"), name = it.ja || it.name;
    say(`${name}ですね。まだ黒板にいない人なので、近い人を調べます。少し待っていてください。`);
    box.replaceChildren(h("p", { class: "career-sub career-wait" }, "つながりを調べています…"));
    // 指示書 075: 名前を入れてから15秒以内に質問か教室が出るように、問い合わせを分けて並べる。
    // まず軽い問い合わせ（ジャンル・国・記事の題）。そのあと、重い問い合わせ（つながり）と記事の近い人を同時に。時間切れでも、届いた分は使う
    const limited = async (ms, f, bad) => { const tm = R.withTimeout(ms); try { return await f(tm.signal); } catch (_) { return bad; } finally { tm.done(); } };
    const basics = R.relBasics ? await limited(4000, (sig) => R.relBasics(it.qid, sig), { ok: false }) : await limited(R.TIMEOUT, (sig) => R.relations(it.qid, sig), { ok: false });
    const arts = basics.ok && basics.articles && Object.keys(basics.articles).length ? basics.articles : null;
    const [lk, near] = await Promise.all([
      R.relLinks ? limited(6500, (sig) => R.relLinks(it.qid, sig), { ok: false }) : Promise.resolve({ ok: false }),
      arts ? limited(6500, (sig) => R.around(arts, sig), new Map()) : Promise.resolve(new Map()),
    ]);
    const rel = basics.ok || lk.ok ? { ok: true, links: [...(basics.links || []), ...(lk.links || [])], genres: basics.genres || [], countries: basics.countries || [], articles: basics.articles || {} } : { ok: false };
    if ($("#career").hidden || !box.querySelector(".career-wait")) return; // 待っているあいだに部屋を出た・入れ直した
    begin(it, rel, near, null);
  }
  // it: 入れた人、rel: Wikidata のつながり・ジャンル・国、near: Wikipedia の記事から見つけた近い人、pick: 自分で選んだ教室
  function begin(it, rel, near, pick) {
    const name = it.ja || it.name, base = ctx.data();
    const node = { id: `out:${it.qid || name}`, out: true, name, ja: it.ja || null, qid: it.qid, genres: rel.genres || [], albums: [], rooms: [] };
    if (it.start) node.since = it.start; else if (it.birth) node.guess = it.birth + 22; // 年が分からない人は、生まれた年から見当を付ける（画面には書かない）
    const cs = (rel.countries || []).slice();
    if (!cs.length) { const m = /^(日本|アメリカ|イギリス|Japanese|American|British|English|Scottish)/.exec(it.desc || ""); if (m) cs.push({ 日本: "Q17", アメリカ: "Q30", イギリス: "Q145", Japanese: "Q17", American: "Q30", British: "Q145", English: "Q145", Scottish: "Q145" }[m[1]]); } // 国の欄がない人は、説明の書き出しで見る
    if (cs.length) { node.jp = cs.includes("Q17") ? 1 : 0; const a = cs.map((c) => AREA_OF[c]).find(Boolean); if (a) node.area = a; }
    const byQ = new Map(base.nodes.filter((n) => n.qid).map((n) => [n.qid, n])), byMb = new Map(base.nodes.filter((n) => n.mbid).map((n) => [n.mbid, n]));
    const links = [], have = new Set();
    const wd = [{ label: "Wikidata", url: `https://www.wikidata.org/wiki/${it.qid}` }];
    for (const l of rel.links || []) {
      const n = byQ.get(l.qid) || (l.mbid && byMb.get(l.mbid));
      if (!n || have.has(n.id)) continue;
      have.add(n.id);
      const e = l.rel === "in" ? { s: n.id, t: node.id, type: "influence" } : l.rel === "out" ? { s: node.id, t: n.id, type: "influence" } : { s: node.id, t: n.id, type: "member" };
      links.push({ to: n.id, e: { ...e, w: 1, src: wd } });
    }
    const lang = ["ja", "en"].find((l) => rel.articles && rel.articles[l]);
    const wp = lang ? [{ label: "Wikipedia", url: `https://${lang}.wikipedia.org/wiki/${encodeURIComponent(rel.articles[lang].replace(/ /g, "_"))}` }] : [];
    const sim = E.genreSim({ nodes: base.nodes });
    // 記事に名前が出てくるだけの人（記事の下の一覧: 同じレーベル、賞の受賞者など）は、内容が近い記事やジャンルの近さより軽く見る（指示書 075）。
    // 名前だけの人が多い記事ほど、1人あたりを軽くする
    const onBoard = [...near].filter(([qid]) => byQ.has(qid));
    const mentionOnly = onBoard.filter(([, o]) => o.links && !o.like).length;
    const crowd = mentionOnly > 20 ? 20 / mentionOnly : 1;
    for (const [qid, o] of onBoard) {
      const n = byQ.get(qid);
      if (have.has(n.id)) continue;
      const g = sim(node, n).v, like = o.like ? 1 - Math.min(o.like, 100) / 120 : 0; // 内容が近い順（1位がいちばん近い。100位まで来る）
      let w = 0.45 * like + 0.35 * g + (o.links ? 0.12 * Math.min(2, o.links) * (o.like ? 1 : crowd) : 0);
      if (o.links && !o.like && g < 0.2) w *= 0.5; // 名前が出てくるだけで、ジャンルも遠い
      if (w < 0.05) continue;
      have.add(n.id);
      links.push({ to: n.id, e: { s: node.id, t: n.id, type: o.like ? "like" : "mention", w, src: wp } });
    }
    links.sort((a, b) => b.e.w - a.e.w || ctx.imp(b.to) - ctx.imp(a.to));
    // 教室: 選んだ教室 → ジャンル → 説明 → つながった人でいちばん多い教室
    // つながった人の教室は、つながりの強さで数える（記事に名前が出てくるだけの人は軽く）
    const votes = new Map();
    for (const l of links.slice(0, 12)) { const r = (ctx.byId().get(l.to).rooms || [])[0]; if (r) votes.set(r, (votes.get(r) || 0) + l.e.w); }
    // 指示書 075: ジャンルの1つ目だけで決めず、ジャンル全部・説明・つながった人の教室を足して、いちばん多い教室にする
    const score = new Map(), add = (r, v) => { if (r) score.set(r, (score.get(r) || 0) + v); };
    const rooms = new Set((base.rooms || []).map((r) => r.id));
    node.genres.forEach((g, i) => add(roomOfGenre(g, rooms), i === 0 ? 1.5 : 1));
    add(DESC_ROOM.some(([id, re]) => re.test(it.desc || "") && rooms.has(id)) ? roomOfDesc(it.desc) : null, 1.5);
    const vmax = Math.max(0, ...votes.values());
    for (const [r, v] of votes) add(r, vmax ? 1.5 * v / vmax : 0);
    const room = pick || ([...score].sort((a, b) => b[1] - a[1])[0] || [])[0] || null;
    node.roomScore = [...score].map(([r, v]) => [r, Math.round(v * 100) / 100]); // 確かめる用（Career._live）
    // 記事から見つけた人（名前が出てくる・内容が近い）のうち、決めた教室の人を少し重くする（教室とちがう人ばかりが並ばないように）
    if (room) {
      for (const l of links) if (l.e.type !== "influence" && l.e.type !== "member" && (ctx.byId().get(l.to).rooms || []).includes(room)) l.e.w *= 1.4;
      links.sort((a, b) => b.e.w - a.e.w || ctx.imp(b.to) - ctx.imp(a.to));
    }
    node.desc = it.desc || "";
    entry = { it, rel, near, id: node.id, asked: entry && entry.it === it ? entry.asked : false };
    if (!room) return roomChoice(`${name}のことは、調べても分かりませんでした。どんな音楽に近いですか？ 教室を選ぶと、そこから質問を始めます。`);
    node.rooms = [room];
    if (pick) node.pick = pick;
    outs = outs.filter((o) => o.node.id !== node.id).concat([{ node, links }]);
    seeds = seeds.filter((s) => s.id !== node.id).concat([node]).slice(0, 3);
    if (seeds[0] === node) teacher = ctx.teacherOf(room);
    adding = false;
    const top = links.filter((l) => !pick || (ctx.byId().get(l.to).rooms || []).includes(pick)).slice(0, 3).map((l) => ctx.dispName(ctx.byId().get(l.to))).join("、");
    start(pick ? `では、${ctx.roomName(pick)}の教室で、${name}に近い人を探しましょう。`
      : top ? `${name}は、${top}などとつながりがありました。そのあたりから、次の1枚を探しましょう。`
        : `${name}は、${ctx.roomName(room)}の人のようですね。音と年代の近い人から、次の1枚を探しましょう。`);
  }
  // 教室を選ぶ（何も分からないときと、「ちがう教室で探す」を押したとき）。選ぶと、すぐ質問が始まる
  function roomChoice(text) {
    const { it, rel, near } = entry;
    say(text);
    $("#career-result").replaceChildren();
    $("#career-ask").replaceChildren(chips((ctx.data().rooms || []).filter((r) => r.count >= 12).map((r) => h("button", { class: "chip career-pickroom", type: "button", "data-room": r.id, onclick: () => begin(it, rel, near, r.id) }, r.name))),
      h("div", { class: "career-tools" }, h("button", { class: "chip", type: "button", onclick: () => askName() }, "入れ直す")));
  }
  const otherRoom = () => (entry && seeds.some((s) => s.id === entry.id) ? h("button", { class: "chip career-other", type: "button", onclick: () => roomChoice("どの教室で探しましょうか。選ぶと、そこから質問を始めます。") }, "ちがう教室で探す") : null);
  function unknownStart(q, _it, maybe) {
    entry = { it: { qid: null, name: q.trim(), ja: null }, rel: {}, near: new Map(), id: null };
    roomChoice(`「${q}」という人は、調べても見つかりませんでした。つづりを確かめるか、近い教室を選んでください。教室を選ぶと、そこから質問を始めます。`);
    if (maybe) $("#career-ask").prepend(maybe);
  }
  let entry = null; // 黒板にいない、入れた人（{ it, rel, near, id }）
  function choose(n) {
    if (!adding) { entry = null; outs = []; }
    if (!ctx.byId().has(n.id)) { location.hash = `#/career/${encodeURIComponent(n.id)}`; return; } // 世界の学校の人
    if (!seeds.includes(n)) seeds.push(n);
    seeds = seeds.slice(0, 3);
    if (!adding) teacher = ctx.teacherOf(seeds[0].rooms[0]);
    adding = false;
    start();
  }
  function start(hello) {
    if (!seeds.length) return askName();
    const seen = seenSet(), owned = ownedSet();
    st = E.Session(graph(), seeds, { skip: (n, a) => seen.has(E.akey(n.id, a.t)) || owned.has(E.akey(n.id, a.t)) });
    if (!st.total) { // 前に全部薦めてしまったとき: 覚えた分を忘れて、もう一度
      store.set(SEEN, []);
      st = E.Session(graph(), seeds, { skip: (n, a) => owned.has(E.akey(n.id, a.t)) });
    }
    setWho();
    const names = seeds.map((s) => ctx.dispName(s)).join("と");
    $("#career-result").replaceChildren();
    step(hello || line("hello", { s: names })); // あいさつのあとに、最初の質問
  }
  function step(prevLine) {
    setLeft(); paintRoom();
    if (st.done) return showResult(prevLine || line("result", {}));
    const q = st.q;
    const text = pickText(q);
    say((prevLine ? prevLine + " " : "") + text);
    const box = $("#career-ask");
    box.replaceChildren(
      h("div", { class: "career-answers", role: "group", "aria-label": text },
        q.answers.map((a) => h("button", { class: "btn career-ans", type: "button", "data-key": a.key, onclick: () => { st.answer(a.key); step(line("ok", { a: a.said })); } },
          a.label, h("small", {}, `${a.keep.length}枚`)))),
      h("div", { class: "career-tools" },
        h("button", { class: "chip career-any", type: "button", onclick: () => { st.answer("any"); step(line("any", {})); } }, "どちらでも"),
        st.answers.length ? h("button", { class: "chip career-undo", type: "button", onclick: () => { st.back(); step(line("back", {})); } }, "← 1つ戻る") : null,
        seeds.length < 3 && !st.answers.length ? h("button", { class: "chip career-add", type: "button", onclick: () => { adding = true; askName(); } }, "＋ 好きな人を足す") : null, otherRoom()));
  }

  // ---- 結果
  function relText(G, a, b, e) {
    const an = G.name(G.byId.get(a)), bn = G.name(G.byId.get(b));
    if (!e && G.byId.get(a).out) return `${bn}は、${an}とジャンルか年代の近い人（直接のつながりは見つかっていません）`;
    if (e && e.type === "mention") return `${bn}は、${an}の記事に名前が出てくる`;
    if (e && e.type === "like") return `${bn}は、${an}と記事の内容が近い`;
    if (!e) return `${bn}は、${an}と同じ教室で年の近い人（直接の線はありません）`;
    if (e.type === "influence") return e.s === b ? `${bn}は、${an}に影響を与えた` : `${bn}は、${an}から影響を受けた`;
    if (e.type === "member") return `${bn}は、${an}のメンバー・関係者`;
    return `${bn}は、${an}と似ている`;
  }
  function pathView(x) {
    const G = graph();
    const box = h("div", { class: "career-path", "aria-label": "好きな人からこの1枚までの道すじ" });
    x.path.forEach((p, i) => {
      const n = G.byId.get(p.id);
      if (i > 0) {
        const e = p.e, src = e && e.src && e.src[0];
        box.append(h("div", { class: `career-line ${e ? e.type : "none"}` },
          h("span", {}, relText(G, x.path[i - 1].id, p.id, e)),
          src && src.url ? h("a", { href: src.url, target: "_blank", rel: "noopener" }, `出典: ${src.label || "リンク"} ↗`) : null));
      }
      box.append(h("div", { class: `career-node ${n.out ? "career-entry" : ""}` }, ctx.miniFace(n, 34), h("span", {}, ctx.dispName(n)), n.out ? h("small", {}, "まだ黒板にいない人") : i === x.path.length - 1 ? h("small", {}, `『${x.album.t}』${x.album.y ? `（${x.album.y}年）` : ""}`) : null));
    });
    return box;
  }
  function jacket(x) {
    const id = embeds && embeds.map.get(E.akey(x.n.id, x.album.t));
    const listen = h("a", { class: "btn primary career-listen", href: `https://music.youtube.com/search?q=${encodeURIComponent(x.n.name + " " + x.album.t)}`, target: "_blank", rel: "noopener" }, "▶ 聴く");
    const art = h("div", { class: "career-disc", "aria-hidden": "true" }, h("span", {}, x.album.t.slice(0, 18)));
    if (!id) return h("div", { class: "career-jacket" }, art, listen);
    const stage = h("div", { class: "career-player loading" }, art);
    const embed = `https://open.spotify.com/embed/album/${id}`;
    const timer = setTimeout(() => stage.classList.add("off"), 8000);
    const probe = navigator.onLine === false ? Promise.reject(new Error("offline")) : fetch(embed, { mode: "no-cors", cache: "no-store" });
    probe.then(() => {
      if (!stage.isConnected) return;
      const f = h("iframe", { class: "career-iframe", src: embed, title: `Spotify のプレーヤー: ${x.album.t}`, loading: "lazy", allow: "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture", width: "100%", height: "152" });
      f.addEventListener("load", () => { clearTimeout(timer); stage.classList.remove("loading"); stage.classList.add("ready"); });
      stage.append(f);
    }, () => { clearTimeout(timer); stage.classList.remove("loading"); stage.classList.add("off"); });
    return h("div", { class: "career-jacket" }, stage, h("div", { class: "career-jlinks" }, listen, h("a", { class: "btn", href: `https://open.spotify.com/album/${id}`, target: "_blank", rel: "noopener" }, "Spotify ↗")));
  }
  function card(x, i) {
    const label = i === 0 ? "第一志望" : `併願 ${i}`;
    return h("article", { class: `career-card ${i === 0 ? "first" : ""}`, "data-id": x.n.id },
      h("div", { class: "career-rank" }, label),
      h("h3", {}, `『${x.album.t}』`),
      h("p", { class: "career-by" }, `${ctx.dispName(x.n)}${x.album.y ? `・${x.album.y}年` : ""}`),
      jacket(x),
      h("p", { class: "career-why" }, x.why),
      pathView(x),
      h("div", { class: "career-actions" },
        h("button", { class: "btn", type: "button", onclick: () => ctx.toBoard(x.n) }, "この人の黒板へ"),
        ctx.heartButton(x.n.id, "btn heart"),
        h("button", { class: "btn career-own", type: "button", onclick: () => { remember(OWNED, [E.akey(x.n.id, x.album.t)]); st.replace(x.n.id); showResult(`『${x.album.t}』はお持ちなんですね。かわりの1枚です。`); } }, "もう持っている"),
        h("button", { class: "btn career-again", type: "button", onclick: () => { entry = null; outs = []; seeds = [x.n]; teacher = ctx.teacherOf(x.n.rooms[0]); adding = false; start(); window.scrollTo(0, 0); } }, "この人で続けて相談")));
  }
  function sheetView() {
    const G = graph();
    const rows = st.answers.map((a) => {
      const o = a.options.find((q) => q.key === a.key);
      return h("li", {}, o ? o.label : "どちらでも");
    });
    return h("section", { class: "career-sheet", "aria-label": "進路調査票" },
      h("h3", {}, "進路調査票"),
      h("dl", {},
        h("dt", {}, "好きなアーティスト"), h("dd", {}, seeds.map((s) => G.name(s)).join("、")),
        h("dt", {}, "選んだ答え"), h("dd", {}, rows.length ? h("ol", {}, rows) : "（なし）"),
        st.results.map((x, i) => [h("dt", {}, i === 0 ? "第一志望" : `併願 ${i}`), h("dd", {}, `『${x.album.t}』 ${G.name(x.n)}${x.album.y ? `（${x.album.y}年）` : ""}`)])),
      h("p", { class: "career-sheet-foot" }, `${new Date().toLocaleDateString("ja-JP")}　相談の先生: ${teacher ? G.name(teacher) : ""}`),
      h("button", { class: "btn career-save", type: "button", onclick: saveSheet }, "画像として保存"));
  }
  // 進路調査票を画像にする（ジャケットや人の写真は入れない）
  function sheetCanvas() {
    const G = graph(), W = 720, lines = [];
    lines.push(["好きなアーティスト", seeds.map((s) => G.name(s)).join("、")]);
    st.answers.forEach((a, i) => { const o = a.options.find((q) => q.key === a.key); lines.push([`答え ${i + 1}`, o ? o.label : "どちらでも"]); });
    st.results.forEach((x, i) => lines.push([i === 0 ? "第一志望" : `併願 ${i}`, `『${x.album.t}』 ${G.name(x.n)}${x.album.y ? `（${x.album.y}年）` : ""}`]));
    const H = 150 + lines.length * 64 + 70;
    const cv = document.createElement("canvas");
    cv.width = W; cv.height = H;
    const g = cv.getContext("2d");
    const font = getComputedStyle(document.body).fontFamily;
    g.fillStyle = "#fbf8ee"; g.fillRect(0, 0, W, H);
    g.strokeStyle = "#c0b89a"; g.lineWidth = 2; g.strokeRect(16, 16, W - 32, H - 32);
    g.fillStyle = "#2b2219"; g.textAlign = "center"; g.font = `bold 40px ${font}`; g.fillText("進路調査票", W / 2, 80);
    g.textAlign = "left";
    lines.forEach(([k, v], i) => {
      const y = 140 + i * 64;
      g.fillStyle = "#7a6a50"; g.font = `20px ${font}`; g.fillText(k, 40, y);
      g.fillStyle = "#2b2219"; g.font = `24px ${font}`;
      let t = v; while (g.measureText(t).width > W - 80 && t.length > 4) t = t.slice(0, -2) + "…";
      g.fillText(t, 40, y + 30);
      g.fillStyle = "#e0d8c0"; g.fillRect(36, y + 42, W - 72, 1);
    });
    g.fillStyle = "#7a6a50"; g.font = `18px ${font}`;
    g.fillText(`${new Date().toLocaleDateString("ja-JP")}　音楽の学校 進路相談室`, 40, H - 40);
    return cv;
  }
  function saveSheet() {
    const cv = sheetCanvas();
    const a = h("a", { href: cv.toDataURL("image/png"), download: "進路調査票.png" });
    document.body.append(a); a.click(); a.remove();
  }
  function showResult(text) {
    setLeft(); paintRoom();
    say(text);
    remember(SEEN, st.results.map((x) => E.akey(x.n.id, x.album.t)));
    const box = $("#career-ask");
    box.replaceChildren(h("div", { class: "career-tools career-retry" },
      h("button", { class: "chip", type: "button", "data-mode": "nope", onclick: () => { st.retry(null); showResult(line("retry", {})); } }, "ピンとこない"),
      h("button", { class: "chip", type: "button", "data-mode": "adventure", onclick: () => { st.retry("adventure"); showResult("もう少し遠くまで探しました。"); } }, "もっと冒険したい"),
      h("button", { class: "chip", type: "button", "data-mode": "near", onclick: () => { st.retry("near"); showResult("近いところから選び直しました。"); } }, "もっと近いのがいい"),
      st.answers.length ? h("button", { class: "chip career-undo", type: "button", onclick: () => { st.back(); step(line("back", {})); } }, "← 1つ戻る") : null,
      h("button", { class: "chip", type: "button", onclick: () => { adding = false; askName(); } }, "最初から"), otherRoom()));
    const res = $("#career-result");
    if (!st.results.length) { res.replaceChildren(h("p", { class: "career-empty" }, "この人から薦められるレコードが見つかりませんでした。")); return; }
    res.replaceChildren(h("div", { class: "career-cards" }, st.results.map(card)), sheetView());
    askAdd();
  }
  // 相談が終わっておすすめを出したあと、1回だけ小さく聞く。係の端末だけ。もう一覧にある人には聞かない（指示書 038）
  function askAdd() {
    const R = window.Requests;
    if (!entry || entry.asked || !entry.it.qid || !R || !R.isOn()) return;
    if (R.list().some((x) => x.qid === entry.it.qid)) { entry.asked = true; return; }
    entry.asked = true;
    const it = entry.it, nm = it.ja || it.name;
    const q = h("div", { class: "career-addq", role: "group", "aria-label": `${nm}を黒板に加えてほしいか` },
      h("p", {}, `${nm}を黒板に加えてほしい？`),
      h("button", { class: "chip career-add-yes", type: "button", onclick: () => { R.add(it); q.replaceChildren(h("p", {}, "加えてほしい人の一覧に入れたよ")); } }, "はい"),
      h("button", { class: "chip career-add-no", type: "button", onclick: () => q.remove() }, "いいえ"));
    $("#career-ask").append(q);
  }

  // ---- 入口
  async function show(seedId) {
    frame();
    for (const id of ["classroom", "hallway", "news", "lesson"]) { const el = document.getElementById(id); if (el) el.hidden = true; }
    $("#career").hidden = false;
    document.title = "進路相談室 — 音楽の学校";
    loadEmbeds().then(() => { if (st && st.done) showResult($("#career-talk p") ? $("#career-talk p").textContent : line("result", {})); });
    const n = seedId && ctx.byId().get(seedId);
    adding = false;
    if (n) { entry = null; outs = []; seeds = [n]; teacher = ctx.teacherOf(n.rooms[0]); start(); } else askName();
    requestAnimationFrame(paintRoom);
  }
  // 理由の文の確かめ（指示書 025）: 引いた答えでその人が残っていたか、外れた答えがあれば、そのことが書いてあるか
  function whyCheck(run, x) {
    const cites = run.cites();
    const cited = x.cited ? cites.filter((a) => a.said === x.cited) : [];
    const citedOk = !x.cited || cited.some((a) => a.keep.has(x.n.id));
    const missed = x.self ? [] : cites.filter((a) => !a.keep.has(x.n.id));
    const missedOk = !missed.length || /合う人がもういなかった|いくつかの答えには合いません/.test(x.why || "");
    return { citedOk, missedOk, cited: x.cited || null, missed: missed.map((a) => a.said) };
  }
  // 確認用（tests/）: 画面なしで1回分の相談を進める
  function _run(seedId, policy = "first") {
    const s = ctx.byId().get(seedId);
    const run = E.Session(graph(), [s]);
    const qs = [];
    while (!run.done) {
      const q = run.q;
      const a = policy === "last" ? q.answers[q.answers.length - 1] : q.answers[0];
      qs.push({ type: q.type, text: q.text[0], answers: q.answers.map((x) => ({ key: x.key, label: x.label, keep: x.keep.map((k) => k.n.id) })), chose: a.key, before: run.stack[run.stack.length - 1].length });
      run.answer(a.key);
    }
    const out = (list) => list.map((x) => ({ id: x.n.id, name: ctx.dispName(x.n), album: x.album.t, year: x.album.y, path: x.path.map((p) => ({ id: p.id, e: p.e ? { s: p.e.s, t: p.e.t, type: p.e.type } : null })), fallback: !!x.fallback, self: !!x.self, why: x.why, check: whyCheck(run, x) }));
    const results = out(run.results);
    // 選び直しと「もう持っている」のあとも、理由が答えに合っているか（指示書 025）
    const after = {};
    for (const m of ["nope", "adventure", "near"]) { run.retry(m === "nope" ? null : m); after[m] = out(run.results); }
    if (run.results[0]) { run.replace(run.results[0].n.id); after.owned = out(run.results); }
    return { seed: s.id, name: ctx.dispName(s), total: run.total, qs, results, after };
  }
  window.Career = { init(c) { ctx = c; }, show, _run, _roomOfGenre: (g) => roomOfGenre(g, null), _state: () => st && { done: st.done, results: st.results && st.results.map((x) => ({ id: x.n.id, album: x.album.t, why: x.why, check: whyCheck(st, x) })), answers: st.answers.length, q: st.q && st.q.type, pool: st.stack[st.stack.length - 1].length }, _sheet: () => sheetCanvas().toDataURL("image/png").length,
    // 確認用（tests/ だけが使う。指示書 075）: 黒板にいない人で始めたときの、つながりと出た3枚
    _live: () => ({
      outs: outs.map((o) => ({ name: o.node.name, room: (o.node.rooms || [])[0] || null, since: o.node.since || o.node.guess || null, genres: o.node.genres || [],
        desc: o.node.desc || "", roomScore: o.node.roomScore || [],
        links: o.links.map((l) => ({ to: l.to, type: l.e.type, w: Math.round(l.e.w * 100) / 100 })) })),
      results: st && st.results ? st.results.map((x) => ({ id: x.n.id, name: ctx.dispName(x.n), room: (x.n.rooms || [])[0] || null, album: x.album.t, year: x.album.y || null, why: x.why })) : [],
    }) };
})();
