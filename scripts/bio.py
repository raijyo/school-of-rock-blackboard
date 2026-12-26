#!/usr/bin/env python3
"""解説の土台（どんな人・あゆみ・音楽の特徴）を、Wikipedia の本文から全員分作る。

raijyo さん 2026-12-26「wikiに乗ってる情報のサマリーとプラスアルファくらいは解説に載ってないとページを開く意味がないよ」

  入力: docs/data/graph.json
  手書き: data/bio/*.json  { "<id>": {"s": どんな人, "h": [あゆみ], "m": 音楽の特徴, "u": 出典の URL} }（あればこちらを使う）
  キャッシュ: data/bio_cache.json（作り方 VERSION が同じなら 90 日は取り直さない）
  出力: docs/data/bio/<2文字>.json（人の ID で 256 個に分ける。画面は開いた人の分だけ読む）

どの記事か: graph.json の wiki（日本語版があれば日本語版）→ なければ MusicBrainz の ID で Wikidata から →
それもなければ、名前と同じ題の日本語版の記事（冒頭に音楽の言葉があるものだけ）。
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

ROOT = Path(__file__).resolve().parent.parent
GRAPH = ROOT / "docs" / "data" / "graph.json"
HAND = ROOT / "data" / "bio"
CACHE = ROOT / "data" / "bio_cache.json"
OUT = ROOT / "docs" / "data" / "bio"
VERSION = 1       # 作り方を変えたら増やす（全員分を作り直す）
REFRESH_DAYS = 90
INTRO_MAX = 420   # どんな人（字）
STYLE_MAX = 360   # 音楽の特徴（字）
STEPS = 9         # あゆみの数
STEP_MAX = 110    # あゆみ1つの長さ（字）

HISTORY = re.compile(r"来歴|略歴|経歴|歴史|沿革|バイオグラフィ|生涯|活動|キャリア|結成|history|biography|career|life", re.I)
STYLE = re.compile(r"音楽性|作風|音楽的|特徴|スタイル|奏法|サウンド|影響|評価|style|artistry|musicianship|influence|legacy", re.I)
SKIP = re.compile(r"作品|ディスコグラフィ|シングル|アルバム|脚注|注釈|出典|外部リンク|関連項目|参考文献|メンバー|受賞|出演|タイアップ|楽曲|ツアー|ライブ・|書籍|"
                  r"死去|死後|私生活|結婚|家族|病気|闘病|事件|逮捕|裁判|訴訟|薬物|不祥事|騒動|スキャンダル|"
                  r"discography|references|external|see also|members|awards|tours|filmography|notes|"
                  r"personal|death|illness|health|controvers|legal|arrest|lawsuit|relationship|family", re.I)
# 節の名前に出ない、書かないと決めたこと（data/stories/README.md「うわさ、裁判、病気、家族の私生活は書かない」）
PRIVATE = re.compile(r"逮捕|起訴|裁判|訴訟|薬物|麻薬|覚醒剤|大麻|自殺|自死|離婚|不倫|入籍|結婚|妊娠|中毒|依存症|暴行|性的|わいせつ|癌|がん(?:を|の|と|で|が)|闘病|"
                     r"arrest|lawsuit|sued|rape|assault|suicide|overdose|addict|heroin|cocaine|divorc|married|cancer|abuse", re.I)
MUSIC = re.compile(r"音楽|歌手|バンド|ミュージシャン|ギタリスト|ベーシスト|ドラマー|ピアニスト|作曲|シンガー|ラッパー|アイドル|グループ|ユニット|演奏|DJ|ボーカル|奏者")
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


def steps(sections) -> list[str]:
    """あゆみ: 来歴の節の段落ごとに、年の入った始めの文を取り、始めから今までまんべんなく STEPS 個選ぶ"""
    cand = []
    for top, title, text in sections:
        if SKIP.search(title) or SKIP.search(top) or not (HISTORY.search(title) or HISTORY.search(top)) or STYLE.search(title):
            continue
        for line in map(clean, text.splitlines()):
            if not is_prose(line):
                continue
            for s in sentences(line):
                if YEAR.search(s) and not PRIVATE.search(s) and len(s) >= 12:
                    cand.append(s)
                    break
    if len(cand) > STEPS:
        cand = [cand[round(i * (len(cand) - 1) / (STEPS - 1))] for i in range(STEPS)]
    return [fit([s], STEP_MAX) for s in cand]


def style(sections) -> str:
    got = []
    for top, title, text in sections:
        if SKIP.search(title) or SKIP.search(top) or not (STYLE.search(title) or STYLE.search(top)):
            continue
        for line in map(clean, text.splitlines()):
            if is_prose(line):
                got += sentences(line)
        if sum(map(len, got)) >= STYLE_MAX:
            break
    return fit(got, STYLE_MAX)


def digest(body: str) -> dict:
    """本文 → {"s", "h", "m"}（ないものは入れない）"""
    intro, sections = split_sections(body)
    lines = [clean(x) for x in intro.splitlines()]
    d = {"s": fit([s for x in lines if len(x) >= 12 for s in sentences(x)], INTRO_MAX), "h": steps(sections), "m": style(sections)}
    return {k: v for k, v in d.items() if v}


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


def main():
    graph = json.loads(GRAPH.read_text(encoding="utf-8"))
    cache = json.loads(CACHE.read_text(encoding="utf-8")) if CACHE.exists() else {}
    pages, where = cache.setdefault("pages", {}), cache.setdefault("where", {})
    hand = {}
    for p in sorted(HAND.glob("*.json")):
        hand.update({k: v for k, v in json.loads(p.read_text(encoding="utf-8")).items() if not k.startswith("_")})
    now = int(time.time())
    fresh = lambda c, days: c and c.get("v") == VERSION and now - c.get("at", 0) < days * 86400

    # 1. 記事が分からない人の記事を探す
    lost = [n for n in graph["nodes"] if not n.get("wiki") and not fresh(where.get(n["id"]), REFRESH_DAYS)]
    got = pages_by_mbid([n["mbid"] for n in lost if n.get("mbid")])
    for n in lost:
        if n.get("mbid") and n["mbid"] not in got:
            continue  # Wikidata に聞けなかった。次の回に
        u = got.get(n.get("mbid") or "") or ""
        # 名前と同じ題の記事。冒頭に音楽の言葉がなければ使わない（同じ名前の別人・別のもの）
        guess = 0 if u else 1
        where[n["id"]] = {"u": u or "https://ja.wikipedia.org/wiki/" + urllib.parse.quote((n.get("ja") or n["name"]).replace(" ", "_")),
                          "g": guess, "at": now, "v": VERSION}
    log(f"記事を探した人 {len(lost)}、MusicBrainz の ID で見つかった {sum(1 for u in got.values() if u)}")

    # 2. 本文を取り、短くまとめる
    page_of = {n["id"]: (n["wiki"], 0) if n.get("wiki") else (where[n["id"]]["u"], where[n["id"]]["g"])
               for n in graph["nodes"] if n.get("wiki") or n["id"] in where}
    todo = sorted({u for u, _ in page_of.values() if extract_url(u) and not fresh(pages.get(u), REFRESH_DAYS)})
    log(f"Wikipedia の本文: {len(todo)} 件を取りに行く")

    def job(u):
        time.sleep(0.05)
        return u, fetch_body(extract_url(u))

    with ThreadPoolExecutor(max_workers=4) as ex:
        for k, (u, body) in enumerate(ex.map(job, todo), 1):
            if body is not None:
                pages[u] = {**digest(body), "at": now, "v": VERSION}
            if k % 500 == 0:
                log(f"  {k}/{len(todo)}")
    used = {u for u, _ in page_of.values()}
    cache["pages"] = {u: c for u, c in pages.items() if u in used}
    CACHE.write_text(json.dumps(cache, ensure_ascii=False, sort_keys=True, indent=0), encoding="utf-8")

    # 3. 書き出す
    files, n_auto = {}, 0
    for n in graph["nodes"]:
        i = n["id"]
        d = hand.get(i)
        if not d and i in page_of:
            u, guess = page_of[i]
            c = cache["pages"].get(u) or {}
            if c.get("s") and not (guess and (not MUSIC.search(c["s"][:160]) or "曖昧さ回避" in c["s"])):
                d = {**{k: c[k] for k in ("s", "h", "m") if c.get(k)}, "u": u}
                n_auto += 1
        if d:
            files.setdefault(shard(i), {})[i] = d
    OUT.mkdir(parents=True, exist_ok=True)
    for k in range(256):
        name = format(k, "02x")
        (OUT / f"{name}.json").write_text(json.dumps(files.get(name, {}), ensure_ascii=False, separators=(",", ":"), sort_keys=True), encoding="utf-8")
    log(f"=> docs/data/bio/: 手書き {len(hand)} 人、Wikipedia から {n_auto} 人（全部で {len(graph['nodes'])} 人）")


if __name__ == "__main__":
    main()
