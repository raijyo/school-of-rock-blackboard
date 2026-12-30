#!/usr/bin/env python3
"""解説の土台（どんな人・あゆみ・音楽の特徴）を、Wikipedia の本文から全員分作る。

raijyo さん 2026-12-26「wikiに乗ってる情報のサマリーとプラスアルファくらいは解説に載ってないとページを開く意味がないよ」

  入力: docs/data/graph.json
  手書き: data/bio/*.json  { "<id>": {"s": どんな人, "h": [あゆみ], "m": 音楽の特徴, "u": 出典の URL} }（あればこちらを使う）
  キャッシュ: data/bio_cache.json（作り方 VERSION が同じなら 90 日は取り直さない）
  出力: docs/data/bio/<2文字>.json（人の ID で 256 個に分ける。画面は開いた人の分だけ読む）

どの記事か: graph.json の wiki（日本語版があれば日本語版）→ なければ MusicBrainz の ID で Wikidata から →
それもなければ、名前と同じ題の日本語版の記事（冒頭に音楽の言葉があるものだけ）。
どこにもなければ、この黒板のデータ（国・ジャンル・在籍したバンド・作品・影響）から短くまとめる（"k": "board"）。
名前の記事がグループの記事に転送された人は、「○○のメンバー」とし、グループの説明は別に出す（"g": [グループ名, 説明]）。
標準ライブラリだけで動く。クラウドの作業環境からは Wikipedia に届かないので、GitHub Actions で動かす。
"""
from __future__ import annotations

import json
import re
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from about import USER_AGENT, extract_url, fetch_body, log
from build import expand_edges
from ids import restore_mbid
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
from ids import read_graph  # noqa: E402  graph_more.json も足して読む（指示書 077）

ROOT = Path(__file__).resolve().parent.parent
GRAPH = ROOT / "docs" / "data" / "graph.json"
HAND = ROOT / "data" / "bio"
COUNTRIES = ROOT / "data" / "raw" / "countries.json"
CACHE = ROOT / "data" / "bio_cache.json"
OUT = ROOT / "docs" / "data" / "bio"
VERSION = 3       # 作り方を変えたら増やす（全員分を作り直す）
REFRESH_DAYS = 90
STEPS = 9         # あゆみの数
# 字数の上限（どんな人・音楽の特徴・あゆみ1つ）。英語は同じ中身でも字数が2倍ほどになる
LIMITS = {"ja": (420, 360, 130), "en": (800, 700, 240)}

HISTORY = re.compile(r"来歴|略歴|経歴|歴史|沿革|バイオグラフィ|生涯|活動|キャリア|結成|history|biography|career|life", re.I)
STYLE = re.compile(r"音楽性|作風|音楽的|特徴|スタイル|奏法|サウンド|影響|評価|style|artistry|musicianship|influence|legacy", re.I)
SKIP = re.compile(r"作品|ディスコグラフィ|シングル|アルバム|脚注|注釈|出典|外部リンク|関連項目|参考文献|メンバー|受賞|出演|タイアップ|楽曲|ツアー|ライブ・|書籍|"
                  r"死去|死後|私生活|結婚|家族|病気|闘病|事件|逮捕|裁判|訴訟|薬物|不祥事|騒動|スキャンダル|"
                  r"discography|references|external|see also|members|awards|tours|filmography|notes|"
                  r"personal|death|illness|health|controvers|legal|arrest|lawsuit|relationship|family", re.I)
# 節の名前に出ない、書かないと決めたこと（data/stories/README.md「うわさ、裁判、病気、家族の私生活は書かない」）
PRIVATE = re.compile(r"逮捕|起訴|裁判|訴訟|薬物|麻薬|覚醒剤|大麻|自殺|自死|離婚|不倫|入籍|結婚|妊娠|中毒|依存症|暴行|性的|わいせつ|癌|肺炎|呼吸不全|合併症|入院|肥満|ドラッグ|差し止め|プロポーズ|がん(?:を|の|と|で|が)|闘病|"
                     r"arrest|lawsuit|sued|rape|assault|suicide|overdose|addict|heroin|cocaine|divorc|married|cancer|abuse|mental health|rehab|\bdrugs?\b|hospital", re.I)
# あゆみに入れない話（音楽の歩みではないもの、亡くなり方）
OFF = re.compile(r"サポーター|アンバサダー|大使|応援団|消防団|スポンサー|義援金|コロナ|肝炎|握手会|恋愛|銃|殺害|殺され|襲わ|遺体|葬儀|埋葬|"
                 r"ambassador|sponsor|charity|covid|murder|killed|shot dead|funeral|buried", re.I)
# 音楽の特徴の節がないとき、冒頭と来歴から拾う言葉
SOUND = re.compile(r"音楽性|サウンド(?!トラック|・エフェクト)|作風|奏法|歌声|影響を受け|影響を与え|取り入れ|融合|スタイルを|"
                   r"\bsound\b|musical style|influenced|influences|pioneer|blend", re.I)
MUSIC = re.compile(r"音楽|歌手|バンド|ミュージシャン|ギタリスト|ベーシスト|ドラマー|ピアニスト|作曲|シンガー|ラッパー|アイドル|グループ|ユニット|演奏|DJ|ボーカル|奏者|"
                   r"musician|singer|\bband\b|rapper|songwriter|composer|guitarist|drummer|pianist|duo\b|record producer")
YEAR = re.compile(r"(1[6-9]|20)\d\d")


def shard(i: str) -> str:
    """人の ID → ファイル名（docs/app.js の bioShard と同じ決まり）"""
    return i[:2] if re.match(r"[0-9a-f]{8}-", i) else format(sum(map(ord, i)) & 255, "02x")


def sentences(text: str) -> list[str]:
    """文に分ける。かっこの中の「。」では切らない"""
    out, buf, depth = [], "", 0
    for i, ch in enumerate(text):
        buf += ch
        if ch in "「『（(":
            depth += 1
        elif ch in "」』）)":
            depth = max(0, depth - 1)
        end = ch == "。" or (ch == "." and re.match(r"\s+[A-Z\"“]", text[i + 1:i + 4]) and
                            not re.search(r"\b([A-Z]|Mr|Mrs|Dr|St|Jr|Sr|vs|No|feat)\.$", buf))
        if end and not depth:
            out.append(buf.strip())
            buf = ""
    if buf.strip():
        out.append(buf.strip())
    return out


def clean(text: str) -> str:
    text = re.sub(r"\[[^\]]{0,12}\]|\{\{[^}]*\}\}", "", text)
    text = re.sub(r"[（(][\s、,;:/・]*[)）]", "", text)  # 読みや発音が抜けて空になったかっこ
    return re.sub(r"\s+", " ", text).strip()


def fit(sents: list[str], limit: int) -> str:
    """文の切れ目で limit 字までつなぐ。1文目が長すぎるときだけ、読点で切る"""
    out = ""
    for s in sents:
        if PRIVATE.search(s):
            continue
        add = s if not out or out.endswith("。") else " " + s
        if len(out) + len(add) > limit:
            break
        out += add
    if out or not sents or PRIVATE.search(sents[0]):
        return out
    cut = sents[0][:limit]
    i = max(cut.rfind("、"), cut.rfind(", "))
    return (cut[:i] if i > limit * 0.4 else cut) + "…"


def lang_of(text: str) -> str:
    return "ja" if re.search(r"[ぁ-んァ-ヶ]", text) else "en"


def is_prose(line: str) -> bool:
    return len(line) >= 20 and bool(re.search(r"[。.！？!?」』）)]$|[ぁ-ん]$", line))


def split_sections(body: str):
    """本文 → 冒頭と [(大きな節の名前, 節の名前, 文章)]"""
    parts = re.split(r"^(={2,})\s*(.+?)\s*\1\s*$", body or "", flags=re.M)
    out, top = [], ""
    for i in range(1, len(parts) - 2, 3):
        if len(parts[i]) == 2:
            top = parts[i + 1]
        out.append((top, parts[i + 1], parts[i + 2]))
    return parts[0], out


def in_order(cand: list[tuple[int, str]]) -> list[tuple[int, str]]:
    """年が行ったり来たりする文（あとから振り返る話など）を外し、いちばん長く年の順に並ぶ組を残す"""
    best: list[list[int]] = []
    for i, (y, _) in enumerate(cand):
        prev = max((b for b in best if cand[b[-1]][0] <= y), key=len, default=[])
        best.append(prev + [i])
    return [cand[i] for i in max(best, key=len, default=[])]


def steps(sections, limit: int) -> list[str]:
    """あゆみ: 来歴の節の段落ごとに、年で始まる文を取り、年の順に、始めから今までまんべんなく STEPS 個選ぶ"""
    paras = []
    for top, title, text in sections:
        if SKIP.search(title) or SKIP.search(top) or not (HISTORY.search(title) or HISTORY.search(top)) or STYLE.search(title):
            continue
        for line in map(clean, text.splitlines()):
            if not re.search(r"[。.！!]$", line):
                continue
            got = []
            for s in sentences(line):
                y = YEAR.search(s[:45])
                if y and not PRIVATE.search(s) and not OFF.search(s) and 12 <= len(s) <= limit * 1.6:
                    got.append((int(y[0]), s))
            if got:
                paras.append(got)
    # 段落に1つ。上限に収まる文を先に選ぶ。段落が少ない人は、年の入った文を全部使う
    cand = in_order([next((x for x in p if len(x[1]) <= limit), p[0]) for p in paras])
    if len(cand) < 6:
        cand = in_order([x for p in paras for x in p])
    if len(cand) > STEPS:
        cand = [cand[round(i * (len(cand) - 1) / (STEPS - 1))] for i in range(STEPS)]
    return [fit([s], limit) for _, s in cand]


def style(sections, limit: int, intro: list[str], used: list[str]) -> str:
    got, rest = [], []
    for top, title, text in sections:
        if SKIP.search(title) or SKIP.search(top):
            continue
        is_style = STYLE.search(title) or STYLE.search(top)
        if not is_style and not (HISTORY.search(title) or HISTORY.search(top)):
            continue
        for line in map(clean, text.splitlines()):
            if is_prose(line):
                (got if is_style else rest).extend(sentences(line))
    if got:
        return fit(got, limit)
    seen = "".join(used)
    # 前の文の続き（だが、この作品は…）は、1文だけ抜くと意味が分からないので使わない
    pick = [re.sub(r"^(?:また|そして|さらに)、?", "", s) for s in intro + rest if SOUND.search(s) and not re.match(r"だが|しかし|その|この|これ|それ|一方|But|However|This|These|That|It ", s) and not OFF.search(s) and s not in seen and s[-1] in "。."][:3]
    return fit(pick, limit)


def digest(body: str) -> dict:
    """本文 → {"s", "h", "m"}（ないものは入れない）"""
    intro, sections = split_sections(body)
    lines = [s for x in map(clean, intro.splitlines()) if len(x) >= 12 for s in sentences(x)]
    n_intro, n_style, n_step = LIMITS[lang_of(intro)]
    d = {"s": fit(lines, n_intro), "h": steps(sections, n_step)}
    d["m"] = style(sections, n_style, lines, [d["s"], *d["h"]])
    return {k: v for k, v in d.items() if v}


COUNTRY = {"US": "アメリカ", "GB": "イギリス", "JP": "日本", "CA": "カナダ", "AU": "オーストラリア", "IE": "アイルランド", "DE": "ドイツ", "FR": "フランス",
           "IT": "イタリア", "ES": "スペイン", "NL": "オランダ", "BE": "ベルギー", "SE": "スウェーデン", "NO": "ノルウェー", "FI": "フィンランド", "DK": "デンマーク",
           "BR": "ブラジル", "AR": "アルゼンチン", "MX": "メキシコ", "JM": "ジャマイカ", "KR": "韓国", "CN": "中国", "TW": "台湾", "RU": "ロシア", "UA": "ウクライナ",
           "PL": "ポーランド", "AT": "オーストリア", "CH": "スイス", "NZ": "ニュージーランド", "CU": "キューバ", "PT": "ポルトガル", "GR": "ギリシャ",
           "IS": "アイスランド", "HU": "ハンガリー", "CZ": "チェコ", "CL": "チリ", "CO": "コロンビア", "ZA": "南アフリカ", "NG": "ナイジェリア", "IL": "イスラエル",
           "TR": "トルコ", "IN": "インド", "PR": "プエルトリコ", "RO": "ルーマニア", "RS": "セルビア", "HR": "クロアチア", "EE": "エストニア", "UY": "ウルグアイ"}


def board_summary(n: dict, adj: list, country: str, rooms: dict) -> str:
    """Wikipedia に記事がない人の、黒板のデータだけからのまとめ。adj: [(種類, 向き, 相手)]"""
    def names(kind, side, k=3):
        got = sorted((m for t, d, m in adj if t == kind and side in (d, None)), key=lambda m: -m.get("deg", 0))
        return "、".join(dict.fromkeys(m.get("ja") or m["name"] for m in got[:k])), len(got)

    where = "日本" if n.get("jp") else COUNTRY.get(country, "")
    room = rooms.get((n.get("rooms") or [""])[0], "")
    member = any(t == "member" for t, _, _ in adj)
    who = "ミュージシャン" if n.get("human") else "グループ" if member or n.get("since_by") == "formed" else "アーティスト"
    out = [f"{n.get('ja') or n['name']}は、{where + 'の' if where else ''}{room + 'の' if room else ''}{who}。"]
    if n.get("human"):
        bands, k = names("member", None)
        if bands:
            out.append(f"{bands}{'など' if k > 3 else ''}のメンバーとして活動。")
    else:
        if n.get("year") and member:
            out.append(f"{n['year']}年に結成。")
        mem, k = names("member", None, 5)
        if mem:
            out.append(f"メンバーは{mem}{'など' if k > 5 else ''}。")
    if n.get("genres"):
        out.append(f"ジャンルは {'、'.join(n['genres'][:4])}。")
    al = sorted((a for a in n.get("albums") or [] if a.get("t") and a.get("y")), key=lambda a: a["y"])
    if al:
        out.append(f"作品に{'、'.join(f'『{a["t"]}』（{a["y"]}年）' for a in al[:3])}{'など' if len(al) > 3 else ''}がある。")
    for side, text in (("in", "{}から影響を受けた。"), ("out", "{}に影響を与えた。")):
        x, k = names("influence", side)
        if x:
            out.append(text.format(x + ("など" if k > 3 else "")))
    x, _ = names("similar", None)
    if x and len(out) < 5:
        out.append(f"聴く人が重なるのは{x}。")
    return "".join(out)


def get_json(url: str, tries: int = 3):
    for k in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except Exception:  # noqa: BLE001
            time.sleep(3 + 4 * k)
    return None


def pages_by_mbid(mbids: list[str]) -> dict[str, str]:
    """MusicBrainz の ID → 記事の URL（日本語版、なければ英語版）。調べて無かった人は空。聞けなかった人は入れない"""
    out = {}
    for i in range(0, len(mbids), 150):
        part = mbids[i:i + 150]
        q = ("SELECT ?m ?ja ?en WHERE { VALUES ?m { " + " ".join(f'"{m}"' for m in part) + " } ?a wdt:P434 ?m . "
             "OPTIONAL { ?ja schema:about ?a ; schema:isPartOf <https://ja.wikipedia.org/> } "
             "OPTIONAL { ?en schema:about ?a ; schema:isPartOf <https://en.wikipedia.org/> } }")
        d = get_json("https://query.wikidata.org/sparql?" + urllib.parse.urlencode({"query": q, "format": "json"}))
        if d is None:
            continue
        for m in part:
            out.setdefault(m, "")
        for r in d["results"]["bindings"]:
            u = (r.get("ja") or r.get("en") or {}).get("value")
            if u:
                out[r["m"]["value"]] = u
        time.sleep(1)
    return out


def group_page(n: dict, u: str, text: str, adj: list, page_of: dict, pages: dict) -> list:
    """名前で引いた記事が、在籍したグループの記事だったら（グループの名前で始まる）、[グループの名前, 説明]。本人の記事なら空。
    グループが黒板で日本語版の記事につながっていれば、その説明を使う"""
    flat = lambda x: re.sub(r"[\s・=＝\-‐]", "", x or "").lower()
    head = flat(text[:120])
    if n.get("wiki") or any(flat(x) and 0 <= head.find(flat(x)) <= 4 for x in (n["name"], n.get("ja"))):
        return []
    for kind, _, m in adj:
        if kind == "member" and any(flat(x) and 0 <= head.find(flat(x)) <= 4 for x in (m["name"], m.get("ja"))):
            own = pages.get(page_of.get(m["id"], ("", 0))[0]) or {}
            return [m.get("ja") or m["name"], own.get("s") or text]
    return []


def main():
    graph = read_graph(GRAPH)
    cache = json.loads(CACHE.read_text(encoding="utf-8")) if CACHE.exists() else {}
    pages, where = cache.setdefault("pages", {}), cache.setdefault("where", {})
    hand = {}
    for p in sorted(HAND.glob("*.json")):
        hand.update({k: v for k, v in json.loads(p.read_text(encoding="utf-8")).items() if not k.startswith("_")})
    now = int(time.time())
    fresh = lambda c, days: c and c.get("v") == VERSION and now - c.get("at", 0) < days * 86400

    # 1. 記事が分からない人の記事を探す
    # 黒板の記事が空だった人（記事の名前が変わったなど。Suede）も探し直す
    empty = lambda n: n.get("wiki") and pages.get(n["wiki"], {"s": 1}).get("s") is None
    lost = [n for n in graph["nodes"] if (not n.get("wiki") or empty(n)) and not fresh(where.get(n["id"]), REFRESH_DAYS)]
    got = pages_by_mbid([n["mbid"] for n in lost if n.get("mbid")])
    for n in lost:
        if n.get("mbid") and n["mbid"] not in got:
            continue  # Wikidata に聞けなかった。次の回に
        u = got.get(n.get("mbid") or "") or ""
        # 名前と同じ題の記事。冒頭に音楽の言葉がなければ使わない（同じ名前の別人・別のもの）
        guess = 0 if u else 1
        # MusicBrainz の ID がない人（外部調査で足した人）は、英語版の同じ題の記事も見る。ID がある人は Wikidata に無いと分かっているので見ない
        if not u and not n.get("mbid"):
            where[n["id"]] = {"en": "https://en.wikipedia.org/wiki/" + urllib.parse.quote(n["name"].replace(" ", "_"))}
        else:
            where[n["id"]] = {}
        where[n["id"]] |= {"u": u or "https://ja.wikipedia.org/wiki/" + urllib.parse.quote((n.get("ja") or n["name"]).replace(" ", "_")),
                          "g": guess, "at": now, "v": VERSION}
    log(f"記事を探した人 {len(lost)}、MusicBrainz の ID で見つかった {sum(1 for u in got.values() if u)}")

    # 2. 本文を取り、短くまとめる
    page_of = {n["id"]: (n["wiki"], 0) if n.get("wiki") and not (empty(n) and where.get(n["id"], {}).get("g") == 0) else (where[n["id"]]["u"], where[n["id"]]["g"])
               for n in graph["nodes"] if n.get("wiki") or n["id"] in where}
    second = {i: w["en"] for i, w in where.items() if w.get("en") and i in page_of}
    todo = sorted({u for u in [*(u for u, _ in page_of.values()), *second.values()] if extract_url(u) and not fresh(pages.get(u), REFRESH_DAYS)})
    log(f"Wikipedia の本文: {len(todo)} 件を取りに行く")

    def job(u):
        time.sleep(0.05)
        return u, fetch_body(extract_url(u))

    # 混んでいて断られた分は、少し待ってから、同時に取りに行く数を減らしてもう一度（1回目は235件が取れなかった。2026-12-26）
    for workers, wait in ((3, 0), (1, 60), (1, 120)):
        if not todo:
            break
        time.sleep(wait)
        failed = []
        with ThreadPoolExecutor(max_workers=workers) as ex:
            for k, (u, body) in enumerate(ex.map(job, todo), 1):
                if body is None:
                    failed.append(u)
                else:
                    pages[u] = {**digest(body), "at": now, "v": VERSION}
                if k % 500 == 0:
                    log(f"  {k}/{len(todo)}")
        log(f"  取れなかった: {len(failed)} 件")
        todo = failed
    used = {u for u, _ in page_of.values()} | set(second.values())
    cache["pages"] = {u: c for u, c in pages.items() if u in used}
    CACHE.write_text(json.dumps(cache, ensure_ascii=False, sort_keys=True, indent=0), encoding="utf-8")

    # 3. 書き出す
    nodes = {n["id"]: n for n in graph["nodes"]}
    adj: dict[str, list] = {i: [] for i in nodes}
    for e in expand_edges(graph):
        adj[e["s"]].append((e["type"], "out", nodes[e["t"]]))
        adj[e["t"]].append((e["type"], "in", nodes[e["s"]]))
    countries = json.loads(COUNTRIES.read_text(encoding="utf-8")) if COUNTRIES.exists() else {}
    rooms = {r["id"]: r["name"] for r in graph["rooms"]}
    files, count = {}, {"hand": 0, "wiki": 0, "group": 0, "board": 0}
    for n in graph["nodes"]:
        i = n["id"]
        d, kind = hand.get(i), "hand"
        for u, guess in [x for x in (page_of.get(i), (second.get(i), 1)) if x and x[0]]:
            if d:
                break
            c = cache["pages"].get(u) or {}
            if c.get("s") and not (guess and (not MUSIC.search(c["s"][:200]) or re.search(r"曖昧さ回避|may refer to|most commonly refers", c["s"]))):
                group = group_page(n, u, c["s"], adj[i], page_of, cache["pages"])
                d = {**{k: c[k] for k in ("s", "h", "m") if c.get(k)}, "u": u}
                kind = "wiki"
                if group:
                    d, kind = {"s": board_summary(n, adj[i], countries.get(n.get("qid"), ""), rooms), "g": group, "u": u}, "group"
        if not d:
            d, kind = {"s": board_summary(n, adj[i], countries.get(n.get("qid"), ""), rooms),
                        "k": "board" if i not in page_of or page_of[i][0] in cache["pages"] else "later"}, "board"
        count[kind] += 1
        files.setdefault(shard(i), {})[i] = d
    OUT.mkdir(parents=True, exist_ok=True)
    for k in range(256):
        name = format(k, "02x")
        (OUT / f"{name}.json").write_text(json.dumps(files.get(name, {}), ensure_ascii=False, separators=(",", ":"), sort_keys=True), encoding="utf-8")
    log(f"=> docs/data/bio/: 手書き {count['hand']} 人、Wikipedia {count['wiki']} 人、グループの記事 {count['group']} 人、黒板のデータだけ {count['board']} 人")


if __name__ == "__main__":
    main()
