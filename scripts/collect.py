#!/usr/bin/env python3
"""オープンデータからアーティストの関係を集めて data/raw/ に保存する。

外部ライブラリは使わない（標準ライブラリだけ）。GitHub Actions で週1回動かす想定。

集めるもの
  1. Wikidata   : ロック系アーティスト（MusicBrainz ID 付き）と「影響を受けた」(P737)
  2. ListenBrainz: 類似アーティスト（リスナーの聴き方から計算されたもの）
  3. MusicBrainz : バンドのメンバー関係

どれか1つが失敗しても、前回の data/raw/*.json を残して続ける。
"""
from __future__ import annotations

import argparse
import json
import subprocess
import re
import os
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw"
USER_AGENT = "school-of-rock-blackboard/0.1 (https://github.com/raijyo/school-of-rock-blackboard)"

WIKIDATA_SPARQL = "https://query.wikidata.org/sparql"
LB_SIMILAR = os.environ.get("LB_SIMILAR_URL", "https://labs.api.listenbrainz.org/similar-artists/json")
LB_ALGORITHM = os.environ.get(
    "LB_ALGORITHM",
    "session_based_days_9000_session_300_contribution_5_threshold_15_limit_50_skip_30",
)
MB_API = "https://musicbrainz.org/ws/2"
ROCK = "Q11399"  # Wikidata: rock music


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def http_json(url: str, params: dict | None = None, retries: int = 4, accept="application/json"):
    if params:
        url = url + ("&" if "?" in url else "?") + urllib.parse.urlencode(params)
    last = None
    for i in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": accept})
            with urllib.request.urlopen(req, timeout=120) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # noqa: BLE001
            last = e
            if i == retries - 1:
                break
            wait = 2 ** i * 3
            log(f"  retry {i + 1}/{retries} after {wait}s: {e}")
            time.sleep(wait)
    raise RuntimeError(f"failed: {url[:200]} ({last})")


def sparql(query: str, retries: int = 4):
    data = http_json(WIKIDATA_SPARQL, {"query": query, "format": "json"}, retries=retries, accept="application/sparql-results+json")
    return data["results"]["bindings"]


def qid(uri: str) -> str:
    return uri.rsplit("/", 1)[-1]


# ---------------------------------------------------------------- 人の ID（指示書 037）
# MusicBrainz の ID が2つ以上ある人は、全部を受け取って scripts/ids.py の決め方で1つにする（SAMPLE は使わない）。
# 決めるための材料（前の回の graph.json・wikidata.json など）は、集めたものを保存する前に1回だけ読む
sys.path.insert(0, str(Path(__file__).resolve().parent))
import ids  # noqa: E402

_BOOK: dict = {}


def book() -> "ids.IdBook":
    if ROOT not in _BOOK:
        _BOOK.clear()
        _BOOK[ROOT] = ids.load_book(ROOT)
    return _BOOK[ROOT]


def pick_mb(q: str, value) -> str | None:
    """その人の MusicBrainz の ID（GROUP_CONCAT の空白区切りか、ID の並び）から1つを決める"""
    return book().choose(q, ids.split_ids(value))


def save(name: str, obj):
    RAW.mkdir(parents=True, exist_ok=True)
    path = RAW / name
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    log(f"  saved {path.relative_to(ROOT)}")


def load(name: str, default):
    path = RAW / name
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    return default


# ---------------------------------------------------------------- Wikidata
def chunks(xs, n):
    for i in range(0, len(xs), n):
        yield xs[i:i + n]


def name_lits(n: str) -> str:
    return " ".join(f"{json.dumps(n, ensure_ascii=False)}@{lang}" for lang in ("en", "ja"))


def name_chunks(names, n=60, limit=5000):
    """名前を、問い合わせの URL が長くなりすぎない数ずつに分ける。日本語は1文字が9文字に延びるので、数だけで分けると 414 で断られる"""
    part, size = [], 0
    for x in names:
        w = len(urllib.parse.quote(name_lits(x))) + 3
        if part and (len(part) >= n or size + w > limit):
            yield part
            part, size = [], 0
        part.append(x)
        size += w
    if part:
        yield part


JAPAN = "Q17"


def wikidata_candidates(min_sitelinks: int, pool: int):
    """候補: ロック系ジャンルを持ち MusicBrainz ID がある人を、知名度（サイトリンク数）順に多めに取る。"""
    q = f"""
SELECT ?a (GROUP_CONCAT(DISTINCT ?mbid; separator=" ") AS ?mb) (MAX(?sl) AS ?links) WHERE {{
  ?a wdt:P136 ?g .
  ?g wdt:P279* wd:{ROCK} .
  ?a wdt:P434 ?mbid .
  ?a wikibase:sitelinks ?sl .
  FILTER(?sl >= {min_sitelinks})
}}
GROUP BY ?a
ORDER BY DESC(?links)
LIMIT {pool}
"""
    return {qid(r["a"]["value"]): {"mbid": pick_mb(qid(r["a"]["value"]), r["mb"]["value"]), "sitelinks": int(r["links"]["value"])}
            for r in sparql(q)}


def wikidata_japan_candidates(min_sitelinks: int):
    """日本のアーティスト（出身国・国籍・結成地が日本）でロック系ジャンルを持つ人。世界の知名度では埋もれるので別枠。"""
    q = f"""
SELECT ?a (GROUP_CONCAT(DISTINCT ?mbid; separator=" ") AS ?mb) (MAX(?sl) AS ?links) WHERE {{
  {{ ?a wdt:P495 wd:{JAPAN} }} UNION {{ ?a wdt:P27 wd:{JAPAN} }} UNION {{ ?a wdt:P740/wdt:P17 wd:{JAPAN} }}
  ?a wdt:P136 ?g .
  ?g wdt:P279* wd:{ROCK} .
  ?a wdt:P434 ?mbid .
  ?a wikibase:sitelinks ?sl .
  FILTER(?sl >= {min_sitelinks})
}}
GROUP BY ?a
ORDER BY DESC(?links)
LIMIT 400
"""
    return {qid(r["a"]["value"]): {"mbid": pick_mb(qid(r["a"]["value"]), r["mb"]["value"]), "sitelinks": int(r["links"]["value"]), "japan": True}
            for r in sparql(q)}


def wikidata_japan_all(limit: int = 400, min_sitelinks: int = 5):
    """日本版の学校用: 日本のアーティストをジャンルを問わず（J-POP・歌謡曲・シティポップ・アニソンなども）。
    出身国・国籍・結成地を1つの問い合わせにまとめると Wikidata が時間切れになることがあるので、1つずつ聞いて合わせる。"""
    found = {}
    for where in (f"?a wdt:P495 wd:{JAPAN} .", f"?a wdt:P27 wd:{JAPAN} .", f"?a wdt:P740/wdt:P17 wd:{JAPAN} ."):
        q = f"""
SELECT ?a (GROUP_CONCAT(DISTINCT ?mbid; separator=" ") AS ?mb) (MAX(?sl) AS ?links) WHERE {{
  {where}
  ?a wdt:P136 ?g .
  # 音楽家（歌手・作曲家など）か音楽グループだけ（画家や作家を入れない）
  {{ ?a wdt:P106 ?occ . ?occ wdt:P279* wd:Q639669 }} UNION {{ ?a wdt:P31/wdt:P279* wd:Q215380 }}
  ?a wdt:P434 ?mbid .
  ?a wikibase:sitelinks ?sl .
  FILTER(?sl >= {min_sitelinks})
}}
GROUP BY ?a
ORDER BY DESC(?links)
LIMIT {limit}
"""
        for r in sparql(q):
            a = qid(r["a"]["value"])
            sl = int(r["links"]["value"])
            if a not in found or found[a]["sitelinks"] < sl:
                found[a] = {"mbid": pick_mb(a, r["mb"]["value"]), "sitelinks": sl, "japan": True}
        time.sleep(2)
    top = sorted(found.items(), key=lambda kv: -kv[1]["sitelinks"])[:limit]
    return dict(top)


def last_core() -> dict:
    """直前の回に、学校の人として選ばれていた人（音楽室のためだけに集めた名手は入れない）"""
    return {q: {"mbid": d["mb"], "sitelinks": d.get("sitelinks", 0), "japan": bool(d.get("japan"))}
            for q, d in load("wikidata.json", {}).get("artists", {}).items()
            if d.get("core") and d.get("mb") and not d.get("player_only")}


def previous_core(pred, versions: int = 20):
    """前回までに集めた人（data/raw/wikidata.json）のうち pred に合う人。Wikidata が一時的に答えないとき、人が消えないように使う。
    直前の保存も失敗の影響を受けていることがあるので、git の履歴から最近 versions 回分を見て、いちばん多く残っている版を使う。"""
    def pick(obj):
        return {q: {"mbid": d["mb"], "sitelinks": d.get("sl", 0), "japan": bool(d.get("japan"))}
                for q, d in obj.get("artists", {}).items() if d.get("core") and d.get("mb") and pred(d)}
    best = pick(load("wikidata.json", {}))
    path = "data/raw/wikidata.json"
    try:
        subprocess.run(["git", "fetch", "--quiet", "--deepen", "60", "origin", "main"], cwd=ROOT, check=False,
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=120)
        revs = subprocess.run(["git", "log", "-n", str(versions), "--format=%H", "--", path], cwd=ROOT,
                              capture_output=True, text=True, timeout=60).stdout.split()
        for rev in revs:
            r = subprocess.run(["git", "show", f"{rev}:{path}"], cwd=ROOT, capture_output=True, text=True, timeout=60)
            if r.returncode != 0:
                continue
            got = pick(json.loads(r.stdout))
            if len(got) > len(best):
                best = got
    except Exception as e:  # noqa: BLE001
        log(f"  history skip: {e}")
    return best


def wikidata_japanese(qids: list[str]) -> set[str]:
    """どの人が日本のアーティストか（出身国・国籍・結成地）。つながりの先の人にも印を付けるため。"""
    found = set()
    for part in chunks(qids, 200):
        vals = " ".join(f"wd:{q}" for q in part)
        q = f"""
SELECT DISTINCT ?a WHERE {{
  VALUES ?a {{ {vals} }}
  {{ ?a wdt:P495 wd:{JAPAN} }} UNION {{ ?a wdt:P27 wd:{JAPAN} }} UNION {{ ?a wdt:P740/wdt:P17 wd:{JAPAN} }}
}}
"""
        try:
            found |= {qid(r["a"]["value"]) for r in sparql(q)}
        except Exception as e:  # noqa: BLE001
            log(f"  japanese skip: {e}")
        time.sleep(1)
    return found


def wikidata_recent_candidates(since: int = 2012, min_sitelinks: int = 5):
    """最近デビューした人。Wikipedia の言語版がまだ少ないので、知名度順だと選ばれにくい。別枠で取る。"""
    q = f"""
SELECT ?a (GROUP_CONCAT(DISTINCT ?mbid; separator=" ") AS ?mb) (MAX(?sl) AS ?links) WHERE {{
  ?a wdt:P136 ?g .
  ?g wdt:P279* wd:{ROCK} .
  ?a wdt:P434 ?mbid ; wikibase:sitelinks ?sl .
  {{ ?a wdt:P2031 ?d }} UNION {{ ?a wdt:P571 ?d }}
  FILTER(YEAR(?d) >= {since} && ?sl >= {min_sitelinks})
}}
GROUP BY ?a
ORDER BY DESC(?links)
LIMIT 400
"""
    return {qid(r["a"]["value"]): {"mbid": pick_mb(qid(r["a"]["value"]), r["mb"]["value"]), "sitelinks": int(r["links"]["value"]), "recent": True}
            for r in sparql(q)}


def wikidata_canon(names: list[str], rock_only: bool = True, canon: bool = True, any_genre: bool = False):
    """data/canon.txt の名前を Wikidata の名前（英語・日本語）で探す。
    rock_only のときはロック系か日本の人に限る（canon_rooms.txt はジャンルを問わない）。"""
    found = {}
    for part in name_chunks(names):
        lits = " ".join(name_lits(n) for n in part)
        # any_genre: ジャンル（P136）が書かれていない人も探す（音楽室の名手。バディ・リッチやグレン・グールドは Wikidata にジャンルがない）
        where = (f"{{ ?a wdt:P136/wdt:P279* wd:{ROCK} }} UNION {{ ?a wdt:P495 wd:{JAPAN} }} UNION "
                 f"{{ ?a wdt:P27 wd:{JAPAN} }}") if rock_only else "" if any_genre else "?a wdt:P136 ?genre ."
        q = f"""
SELECT ?a ?name (GROUP_CONCAT(DISTINCT ?mbid; separator=" ") AS ?mb) (MAX(?sl) AS ?links) WHERE {{
  VALUES ?name {{ {lits} }}
  ?a rdfs:label ?name ; wdt:P434 ?mbid ; wikibase:sitelinks ?sl .
  {where}
}}
GROUP BY ?a ?name
"""
        try:
            rows = sparql(q)
        except Exception as e:  # noqa: BLE001
            log(f"  canon skip: {e}")
            continue
        best = {}
        for r in rows:
            name = r["name"]["value"]
            cand = (int(r["links"]["value"]), qid(r["a"]["value"]), pick_mb(qid(r["a"]["value"]), r["mb"]["value"]))
            if name not in best or cand > best[name]:
                best[name] = cand  # 同じ名前が複数あれば、知名度の高いほう
        for name, (sl, a, mb) in best.items():
            found[a] = {"mbid": mb, "sitelinks": sl, "canon": True} if canon else {"mbid": mb, "sitelinks": sl}
        time.sleep(1)
    return found


def jp_room_rows() -> list[dict]:
    """日本の学校の教室の名簿（data/jp_rooms.csv）。[{"names": [...], "rooms": [...], "qid"}]"""
    import csv
    p = ROOT / "data" / "jp_rooms.csv"
    if not p.exists():
        return []
    lines = [ln for ln in p.read_text(encoding="utf-8").splitlines() if ln.strip() and not ln.startswith("#")]
    return [{"names": [x.strip() for x in r["name"].split("|") if x.strip()], "qid": (r.get("qid") or "").strip(),
             "rooms": [x.strip() for x in r["rooms"].split(";") if x.strip()]} for r in csv.DictReader(lines)]


# 音楽の職業（音楽家・歌手・作曲家・ギタリスト・ラッパー・指揮者・ピアニスト・作詞作曲・ジャズ・制作・DJ・バイオリン）
MUSIC_JOBS = ["Q639669", "Q177220", "Q36834", "Q855091", "Q2252262", "Q158852", "Q486748", "Q753110", "Q488205",
              "Q15981151", "Q183945", "Q130857", "Q1259917"]


def wikidata_jp_list(rows: list[dict], budget: float = 900) -> dict:
    """名簿の人を Wikidata で探す。日本の人・グループで、音楽の人だけ（同じ名前の医師・作家などを拾わない）。別名でも探す。
    見つからなかった人は data/jp_rooms_check.md に書く"""
    row_of = {n: r["names"][0] for r in rows if not r["qid"] for n in r["names"]}
    found, got, cands = {}, {}, []
    start = time.time()
    # 1. 名前で探す（索引だけで済む軽い問い合わせ。国や職業の条件を一緒に付けると、時間切れになる）
    for main, prop in ((1, "rdfs:label"), (0, "skos:altLabel")):
        for part in name_chunks(sorted(row_of)):
            if time.time() - start > budget:
                log("  japan rooms list: 時間の上限。残りは次の回")
                break
            lits = " ".join(name_lits(n) for n in part)
            q = f"""
SELECT ?a ?name (GROUP_CONCAT(DISTINCT ?mbid; separator=" ") AS ?mb) (MAX(?sl) AS ?links) WHERE {{
  VALUES ?name {{ {lits} }}
  ?a {prop} ?name ; wdt:P434 ?mbid ; wikibase:sitelinks ?sl .
}}
GROUP BY ?a ?name
"""
            try:
                res = sparql(q, retries=2)
            except Exception as e:  # noqa: BLE001
                log(f"  japan rooms list part skip: {e}")
                continue
            cands += [(row_of[r["name"]["value"]], main, int(r["links"]["value"]), qid(r["a"]["value"]), r["mb"]["value"])
                      for r in res]
            time.sleep(1)
    # 2. 日本の人・グループで、音楽の人だけ残す
    ok = {}
    for part in chunks(sorted({c[3] for c in cands}), 150):
        vals = " ".join(f"wd:{q}" for q in part)
        jobs = " ".join(f"wd:{q}" for q in MUSIC_JOBS)
        for key, where in (("jp", f"?a wdt:P495|wdt:P27|wdt:P17|(wdt:P740/wdt:P17)|(wdt:P19/wdt:P17) wd:{JAPAN} ."),
                           ("music", "?a wdt:P136|wdt:P1303|wdt:P264 ?x ."),
                           ("music", f"VALUES ?x {{ {jobs} }} ?a wdt:P106 ?x ."),
                           ("music", "?a wdt:P31 ?x . FILTER(?x != wd:Q5)"),
                           ("country", "?a wdt:P495|wdt:P27|wdt:P17|wdt:P740 ?x ."),
                           ("jawiki", "?x schema:about ?a ; schema:isPartOf <https://ja.wikipedia.org/> .")):
            try:
                for r in sparql(f"SELECT DISTINCT ?a WHERE {{ VALUES ?a {{ {vals} }} {where} }}", retries=2):
                    ok.setdefault(key, set()).add(qid(r["a"]["value"]))
            except Exception as e:  # noqa: BLE001
                log(f"  japan rooms list check skip: {e}")
            time.sleep(1)
    good = ok.get("jp", set()) & ok.get("music", set())
    # 日本と書かれていない人（国の欄が空のバンド、海外の国籍のフジコ・ヘミングなど）は、名前そのものが合い、日本語版ウィキペディアに
    # 記事があり、国の欄が空か名前が日本の文字のときだけ。取り違えを見られるように check に書く。国の問い合わせが断られた回は使わない
    maybe = (ok.get("music", set()) & ok.get("jawiki", set())) - good if ok.get("country") else set()
    for row, main, sl, a, mb in cands:
        # 名前そのものの人を、別名の人より先に。同じなら知名度の高いほう
        if a in good and (row not in got or (main, sl, a, mb) > got[row]):
            got[row] = (main, sl, a, mb)
    unsure = {}
    for row, main, sl, a, mb in cands:
        if (row not in got and main and a in maybe and (a not in ok["country"] or re.search(r"[ぁ-ヿ一-鿿]", row))
                and (row not in unsure or sl > unsure[row][1])):
            unsure[row] = (main, sl, a, mb)
    got.update(unsure)
    for row, (_, sl, a, mb) in got.items():
        found.setdefault(a, {"mbid": pick_mb(a, mb), "sitelinks": sl, "japan": True, "jp_row": row})
    by_qid = {r["qid"]: r["names"][0] for r in rows if r["qid"]}
    if by_qid:
        for a, c in wikidata_mb_by_qids(list(by_qid)).items():
            found[a] = {**c, "japan": True, "jp_row": by_qid[a]}
    have = {c["jp_row"] for c in found.values()}
    miss = [r["names"][0] for r in rows if r["names"][0] not in have]
    log(f"  japan rooms list: {len(have)} / {len(rows)}")
    if found:
        (ROOT / "data" / "jp_rooms_check.md").write_text(
            "# 日本の学校の名簿（data/jp_rooms.csv）で、Wikidata に見つからなかった人\n\n"
            "MusicBrainz の ID が Wikidata にない人もここに出る。別の書き方を | で足すか、qid 欄に書くと見つかることがある\n\n"
            + "\n".join(f"- {n}" for n in miss) + "\n"
            + "\n## 日本の人と書かれていないが、名前と日本語の記事で選んだ人\n\n別人なら、名簿の qid 欄に正しい番号を書く\n\n"
            + "\n".join(f"* {r} {v[2]}{'（国の欄が空）' if v[2] not in ok['country'] else ''}" for r, v in sorted(unsure.items())) + "\n",
            encoding="utf-8")
    return found


def wikidata_profiles(qids: list[str]):
    """選ぶための情報: ロック系ジャンルの割合、人かグループか、活動開始年、日本か。"""
    out = {}
    for part in chunks(qids, 150):
        values = " ".join(f"wd:{q}" for q in part)
        q = f"""
SELECT ?a ?g ?isRock ?human ?jp ?active ?start ?birth WHERE {{
  VALUES ?a {{ {values} }}
  OPTIONAL {{ ?a wdt:P136 ?g . OPTIONAL {{ ?g wdt:P279* wd:{ROCK} . BIND(1 AS ?isRock) }} }}
  OPTIONAL {{ ?a wdt:P31 wd:Q5 . BIND(1 AS ?human) }}
  OPTIONAL {{ {{ ?a wdt:P495 wd:{JAPAN} }} UNION {{ ?a wdt:P27 wd:{JAPAN} }} UNION {{ ?a wdt:P740/wdt:P17 wd:{JAPAN} }} BIND(1 AS ?jp) }}
  OPTIONAL {{ ?a wdt:P2031 ?active . }}
  OPTIONAL {{ ?a wdt:P571 ?start . }}
  OPTIONAL {{ ?a wdt:P569 ?birth . }}
}}
"""
        try:
            rows = sparql(q)
        except Exception as e:  # noqa: BLE001
            log(f"  profile skip: {e}")
            continue
        for r in rows:
            a = qid(r["a"]["value"])
            d = out.setdefault(a, {"genres": set(), "rock": set()})
            if "g" in r:
                d["genres"].add(r["g"]["value"])
                if "isRock" in r:
                    d["rock"].add(r["g"]["value"])
            if "human" in r:
                d["human"] = True
            if "jp" in r:
                d["japan"] = True
            for k in ("active", "start", "birth"):
                if k in r:
                    y = r[k]["value"][:5].lstrip("+")[:4]
                    if y.isdigit():
                        d[k] = min(int(y), d.get(k, 9999))
        time.sleep(1)
    return out


def select_artists(cands: dict, profiles: dict, limit: int, japan_quota: int, recent_quota: int = 0):
    """知名度だけで選ぶと、ロックの曲もあるポップ歌手やソロ歌手ばかりになり、年代も偏る。
    1. data/canon.txt の定番は必ず入れる
    2. ジャンルの半分以上がロック系の人だけを候補にする
    3. 日本のアーティストは別枠（japan_quota 組まで）
    4. 活動開始の年代ごとに上限（全体の 17%）、ソロ歌手は全体の 40% まで、グループを少し優先
    """
    def era(q):
        p = profiles.get(q, {})
        y = p.get("active") or (None if p.get("human") else p.get("start")) or \
            (p["birth"] + 20 if p.get("birth") else None)
        return (y // 10 * 10) if y else None

    def rock_share(q):
        p = profiles.get(q, {})
        return len(p.get("rock", ())) / max(1, len(p.get("genres", ())))

    def score(q):
        c = cands[q]
        return c["sitelinks"] * (1.0 if profiles.get(q, {}).get("human") else 1.35)

    chosen, eras, humans, jp = [], {}, 0, 0
    cap = int(limit * 0.17)

    def take(q):
        nonlocal humans, jp
        chosen.append(q)
        e = era(q)
        eras[e] = eras.get(e, 0) + 1
        humans += 1 if profiles.get(q, {}).get("human") else 0
        jp += 1 if (cands[q].get("japan") or profiles.get(q, {}).get("japan")) else 0

    for q in sorted((q for q in cands if cands[q].get("canon")), key=score, reverse=True):
        take(q)
    japanese = [q for q in cands if (cands[q].get("japan") or profiles.get(q, {}).get("japan"))
                and q not in chosen and rock_share(q) >= 0.4]
    for q in sorted(japanese, key=score, reverse=True):
        if jp >= japan_quota:
            break
        take(q)
    # 2010年代後半〜2020年代の人の別枠
    recent = [q for q in cands if q not in set(chosen) and (era(q) or 0) >= 2010 and rock_share(q) >= 0.5]
    for q in sorted(recent, key=score, reverse=True):
        if sum(1 for c in chosen if (era(c) or 0) >= 2010) >= recent_quota + 20:
            break
        take(q)
    rest = sorted((q for q in cands if q not in set(chosen) and rock_share(q) >= 0.5), key=score, reverse=True)
    for strict in (True, False):
        for q in rest:
            if len(chosen) >= limit:
                break
            if q in set(chosen):
                continue
            h = profiles.get(q, {}).get("human")
            if strict and (eras.get(era(q), 0) >= cap or (h and humans >= limit * 0.4)):
                continue
            take(q)
    log(f"  selected {len(chosen)}: canon {sum(1 for q in chosen if cands[q].get('canon'))}, "
        f"japan {jp}, solo {humans}, eras {dict(sorted((str(k), v) for k, v in eras.items()))}")
    return {q: cands[q] for q in chosen}


def player_rows() -> list[dict]:
    """音楽室の名手（data/canon_players.csv。指示書 010）"""
    p = ROOT / "data" / "canon_players.csv"
    if not p.exists():
        return []
    import csv
    with p.open(encoding="utf-8") as f:
        return [r for r in csv.DictReader(f) if (r.get("artist") or "").strip()]


def player_names() -> list[str]:
    """名前で探す名手（qid 欄が空の人）。qid 欄がある人は、その QID で直接取る（指示書 037）"""
    return sorted({r["artist"].strip() for r in player_rows() if not (r.get("qid") or "").strip()})


def player_qids() -> list[str]:
    """data/canon_players.csv の qid 欄に書いた QID（名前では Wikidata で見つからない人や、同じ名前の別人がいる人）"""
    return sorted({r["qid"].strip() for r in player_rows() if re.fullmatch(r"Q\d+", (r.get("qid") or "").strip())})


# 名手の一覧（手で選んだ人）とは別に、Wikidata から自動で足すギタリスト（raijyo さん 2026-12-30「音楽室のギターリストが少なすぎて寂しい」）
GUITARIST = "Q855091"
GUITAR_DESC = re.compile(r"(?<!bass )guitarist|guitar player|(?<!ベース)ギタリスト|ギター奏者", re.I)


def is_guitarist(desc: dict) -> bool:
    """Wikidata の短い説明（descriptions）で「ギタリスト」と紹介されている人だけ。職業の欄だけで選ぶと、
    ギターも弾く歌手や俳優がたくさん入る。説明にギターの名人とある人は、ベースも弾いていてよい"""
    return any(GUITAR_DESC.search(t) for t in desc.values())


def pick_guitarists(cands: dict, descs: dict, before: set, limit: int) -> dict:
    """説明がギタリストの人を知名度（Wikipedia の言語版の数）順に limit 人。前の回にいた人は、枠の境目でも残す"""
    ok = sorted((q for q in cands if is_guitarist(descs.get(q, {}))), key=lambda q: (-cands[q]["sitelinks"], q))
    keep = set(ok[:limit]) | (before & set(ok))
    return {q: cands[q] for q in ok if q in keep}


def wikidata_guitarists(limit: int, jp_limit: int) -> dict:
    """職業がギタリスト（下位の職業も）で MusicBrainz の ID がある人。世界の知名度順だと日本の人が埋もれるので、日本は別枠"""
    from build import guitar_skip
    skip = guitar_skip()
    before = {q for q, d in load("wikidata.json", {}).get("artists", {}).items() if d.get("auto_inst")}
    found = {}
    for where, low, lim in (("", 8, limit), (f"?a wdt:P27 wd:{JAPAN} .", 2, jp_limit)):
        cands = {}
        for r in sparql(f"""
SELECT ?a (GROUP_CONCAT(DISTINCT ?mbid; separator=" ") AS ?mb) (MAX(?sl) AS ?links) WHERE {{
  ?occ wdt:P279* wd:{GUITARIST} .
  ?a wdt:P106 ?occ ; wdt:P434 ?mbid ; wikibase:sitelinks ?sl .
  {where}
  FILTER(?sl >= {low})
}}
GROUP BY ?a
ORDER BY DESC(?links)
LIMIT {lim * 5}
"""):
            a = qid(r["a"]["value"])
            if a in skip:
                continue
            cands[a] = {"mbid": pick_mb(a, r["mb"]["value"]), "sitelinks": int(r["links"]["value"])}
            if where:
                cands[a]["japan"] = True
        descs = {}
        for part in chunks(sorted(cands), 150):
            values = " ".join(f"wd:{q}" for q in part)
            for r in sparql(f"""SELECT ?a ?d WHERE {{ VALUES ?a {{ {values} }} ?a schema:description ?d .
  FILTER(LANG(?d) IN ("en", "ja")) }}"""):
                descs.setdefault(qid(r["a"]["value"]), {})[r["d"]["xml:lang"]] = r["d"]["value"]
            time.sleep(1)
        got = pick_guitarists(cands, descs, before, lim)
        log(f"  guitarists{' (japan)' if where else ''}: {len(got)} / {len(cands)}")
        for q, c in got.items():
            found.setdefault(q, c)
    return found


def wikidata_instruments(qids: list[str]) -> dict:
    """QID → 演奏する楽器（P1303）の英語名。音楽室の名手の楽器を確かめるのに使う（指示書 010）"""
    out = {}
    for part in chunks(qids, 150):
        values = " ".join(f"wd:{q}" for q in part)
        try:
            for r in sparql(f"""SELECT ?a ?iLabel WHERE {{ VALUES ?a {{ {values} }} ?a wdt:P1303 ?i .
  ?i rdfs:label ?iLabel FILTER(LANG(?iLabel) = "en") }}"""):
                out.setdefault(qid(r["a"]["value"]), []).append(r["iLabel"]["value"])
        except Exception as e:  # noqa: BLE001
            log(f"  instruments skip: {e}")
        time.sleep(1)
    return {q: sorted(set(v)) for q, v in out.items()}


def wikidata_artists(limit: int, min_sitelinks: int):
    def names_in(fname):
        p = ROOT / "data" / fname
        if not p.exists():
            return []
        return [ln.strip() for ln in p.read_text(encoding="utf-8").splitlines() if ln.strip() and not ln.startswith("#")]
    canon_names = names_in("canon.txt")
    room_names = names_in("canon_rooms.txt")
    cands = wikidata_candidates(min_sitelinks, limit * 5)
    log(f"  candidates {len(cands)}")
    for q, c in wikidata_japan_candidates(5).items():
        cands.setdefault(q, c)["japan"] = True
    try:
        for q, c in wikidata_recent_candidates().items():
            cands.setdefault(q, c)["recent"] = True
    except Exception as e:  # noqa: BLE001
        log(f"  recent skip: {e}")
    canon = wikidata_canon(canon_names)
    log(f"  canon found {len(canon)} / {len(canon_names)} names")
    # ブルース・ジャズなど、ほかの教室の定番（ロック系に限らない）
    rooms_canon = wikidata_canon(room_names, rock_only=False)
    log(f"  canon (other rooms) found {len(rooms_canon)} / {len(room_names)} names")
    canon.update(rooms_canon)
    for q, c in canon.items():
        cands.setdefault(q, c)["canon"] = True
    profiles = wikidata_profiles(list(cands))
    chosen = select_artists(cands, profiles, limit, japan_quota=int(limit * 0.1), recent_quota=int(limit * 0.12))
    # 日本版の学校: 800組とは別に、日本のアーティストをジャンルを問わず足す
    try:
        jp_all = wikidata_japan_all(int(os.environ.get("JAPAN_LIMIT", 400)))
        added = 0
        for q, c in jp_all.items():
            if q not in chosen:
                chosen[q] = c
                added += 1
        log(f"  japan edition: +{added} (total japanese {len(jp_all)})")
    except Exception as e:  # noqa: BLE001
        log(f"  japan edition skip: {e}")
        kept = 0
        for q, c in previous_core(lambda d: d.get("japan")).items():
            if q not in chosen:
                chosen[q] = c
                kept += 1
        log(f"  japan edition: kept {kept} from last time")
    # ほかの教室の別枠（ポップ・ジャズ・ヒップホップなど）
    try:
        rc = wikidata_room_cores(int(os.environ.get("ROOM_LIMIT", 90)))
        added = 0
        for q, c in rc.items():
            if q not in chosen:
                chosen[q] = c
                added += 1
        log(f"  other rooms: +{added} (found {len(rc)})")
    except Exception as e:  # noqa: BLE001
        log(f"  other rooms skip: {e}")
    # アーティスト's アーティスト（同業者によく挙げられるのに、知名度は高くない人）
    try:
        aa = wikidata_artists_artists(int(os.environ.get("ARTISTS_ARTIST_LIMIT", 300)))
        added = 0
        for q, c in aa.items():
            if q not in chosen:
                chosen[q] = c
                added += 1
        log(f"  artists' artists: +{added} (found {len(aa)})")
    except Exception as e:  # noqa: BLE001
        log(f"  artists' artists skip: {e}")
    # リクエストされた人（data/requests.csv）は、毎週の更新でも必ず集める（指示書 015）
    try:
        req = requested_qids()
        found = wikidata_by_qids(req) if req else {}
        added = 0
        for q, c in found.items():
            if q not in chosen:
                chosen[q] = c
                added += 1
            chosen[q]["request"] = True
        log(f"  requests: found {len(found)} / {len(req)}, +{added}")
    except Exception as e:  # noqa: BLE001
        log(f"  requests skip: {e}")
    # 日本の学校の教室の名簿（data/jp_rooms.csv）の人は必ず集める。jp_row は名簿のどの行の人かの印（build.py が教室を決めるのに使う）
    try:
        found = wikidata_jp_list(jp_room_rows())
        added = 0
        for q, c in found.items():
            if q not in chosen:
                chosen[q] = c
                added += 1
            chosen[q]["japan"] = True
            chosen[q]["jp_row"] = c["jp_row"]
        log(f"  japan rooms list: found {len(found)}, +{added}")
    except Exception as e:  # noqa: BLE001
        log(f"  japan rooms list skip: {e}")
    # 外部調査（Genspark など）の CSV に出てくる人も、生年・デビュー年・写真が付くように Wikidata から取る
    try:
        ext = external_names()
        found = wikidata_canon(ext, rock_only=False, canon=False)
        added = 0
        for q, c in found.items():
            if q not in chosen:
                chosen[q] = c
                added += 1
        log(f"  external csv: found {len(found)} / {len(ext)} names, +{added}")
    except Exception as e:  # noqa: BLE001
        log(f"  external csv skip: {e}")
    # 前の回に選ばれていた人は残す。人数枠の境目の人が、集め直すたびに出たり消えたりしないように
    # （2026-12-25 に PUFFY と Anathema が消えた）。外したい人は data/exclude.txt に書く
    kept = 0
    for q, c in last_core().items():
        if q not in chosen:
            chosen[q] = c
            kept += 1
    log(f"  kept from last time: +{kept}")
    # 音楽室の名手（data/canon_players.csv、指示書 010）は必ず集める。ほかの理由で選ばれていない人には（ほかのどの選び方よりあとに見る）
    # player_only の印を付け、build.py が世界と日本の学校には出さないようにする
    try:
        names = player_names()
        found = wikidata_canon(names, rock_only=False, canon=False, any_genre=True)
        by_qid = player_qids()
        if by_qid:
            got = wikidata_mb_by_qids(by_qid)
            log(f"  music room players by qid: found {len(got)} / {len(by_qid)}")
            found.update(got)
        added = 0
        for q, c in found.items():
            if q not in chosen:
                chosen[q] = c
                c["player_only"] = True
                added += 1
            chosen[q]["player"] = True
        log(f"  music room players: found {len(found)} / {len(names)} names, +{added}")
    except Exception as e:  # noqa: BLE001
        log(f"  music room players skip: {e}")
    # 自動で足すギタリスト。取れなかった回は、前の回の人をそのまま使う
    try:
        found = wikidata_guitarists(int(os.environ.get("GUITARIST_LIMIT", 350)), int(os.environ.get("JP_GUITARIST_LIMIT", 100)))
    except Exception as e:  # noqa: BLE001
        log(f"  guitarists skip（前の回の人を使う）: {e}")
        found = {q: {"mbid": d["mb"], "sitelinks": d.get("sitelinks", 0), **({"japan": True} if d.get("japan") else {})}
                 for q, d in load("wikidata.json", {}).get("artists", {}).items() if d.get("auto_inst") and d.get("mb")}
    added = 0
    for q, c in found.items():
        if q not in chosen:
            chosen[q] = c
            c["player_only"] = True
            added += 1
        chosen[q]["player"] = True
        chosen[q]["auto_inst"] = ["guitar"]
    log(f"  music room guitarists: found {len(found)}, +{added}")
    return chosen


# ロック以外の教室の中心になるジャンル（Wikidata）。ロックだけで集めると、ほかの教室が薄く偏るので別枠で取る
ROOM_GENRES = {
    "pop": ["Q37073"], "blues": ["Q9759"], "jazz": ["Q8341"], "soul": ["Q131272", "Q164444"],
    "hiphop": ["Q11401"], "electronic": ["Q9778"], "folk": ["Q43343", "Q83440"], "reggae": ["Q9794"],
    "classical": ["Q9730"],
}


def wikidata_room_cores(per_room: int):
    """教室ごとに、そのジャンル（の下位ジャンル）の有名な人を per_room 組ずつ"""
    found = {}
    for room, qs in ROOM_GENRES.items():
        n = per_room // len(qs)
        for g in qs:
            q = f"""
SELECT ?a (GROUP_CONCAT(DISTINCT ?mbid; separator=" ") AS ?mb) (MAX(?sl) AS ?links) WHERE {{
  ?a wdt:P136 ?g .
  ?g wdt:P279* wd:{g} .
  ?a wdt:P434 ?mbid ; wikibase:sitelinks ?sl .
  FILTER(?sl >= 20)
}}
GROUP BY ?a
ORDER BY DESC(?links)
LIMIT {n}
"""
            try:
                rows = sparql(q)
                for r in rows:
                    found.setdefault(qid(r["a"]["value"]), {"mbid": pick_mb(qid(r["a"]["value"]), r["mb"]["value"]), "sitelinks": int(r["links"]["value"])})
                log(f"  room {room} {g}: {len(rows)}")
            except Exception as e:  # noqa: BLE001
                log(f"  room {room} skip: {e}")
            time.sleep(2)
    return found


# 音楽家（歌手・作曲家など）か音楽グループか（画家・作家・お笑いの人を入れない）
MUSICIAN = "{{ {v} wdt:P106 ?occ{n} . ?occ{n} wdt:P279* wd:Q639669 }} UNION {{ {v} wdt:P31/wdt:P279* wd:Q215380 }}"


def wikidata_artists_artists(limit: int, max_links: int = 60):
    """アーティスト's アーティスト: ほかの音楽家 3 組以上が「影響を受けた」（P737）と挙げているのに、
    Wikipedia の言語版の数（知名度の目安）は多くない人。掘り出しのために別枠で足す。
    挙げられる側を音楽家か音楽グループに限る。お笑いの人どうしの影響の線で、
    コメディアンが音楽家として入っていた（MusicBrainz にお笑いの盤があるため。2026-12-28）"""
    q = f"""
SELECT ?b (GROUP_CONCAT(DISTINCT ?mb; separator=" ") AS ?mbid) (COUNT(DISTINCT ?a) AS ?n) (MAX(?sl) AS ?links) WHERE {{
  ?a wdt:P737 ?b ; wdt:P434 ?amb .
  ?b wdt:P434 ?mb ; wikibase:sitelinks ?sl .
  FILTER(?sl <= {max_links})
  {MUSICIAN.format(v="?b", n="b")}
}}
GROUP BY ?b
HAVING(COUNT(DISTINCT ?a) >= 3)
ORDER BY DESC(?n)
LIMIT {limit}
"""
    found = {}
    for r in sparql(q):
        found[qid(r["b"]["value"])] = {"mbid": pick_mb(qid(r["b"]["value"]), r["mbid"]["value"]), "sitelinks": int(r["links"]["value"])}
    return found


def external_names() -> list[str]:
    """data/external/*.csv の artist・target の名前（括弧書きの補足は外す）"""
    import csv
    names = set()
    for path in sorted((ROOT / "data" / "external").glob("*.csv")):
        if path.name.startswith("_"):
            continue
        with path.open(encoding="utf-8-sig", newline="") as f:
            for r in csv.DictReader(f):
                for k in ("artist", "target"):
                    n = re.sub(r"\s*[（(][^)）]*[)）]\s*$", "", (r.get(k) or "").strip())
                    if n:
                        names.add(n)
    return sorted(names)


def requested_qids() -> list[str]:
    """リクエストで受け付けた人（data/requests.csv。scripts/artist_requests.py が Issue から足す）。指示書 015"""
    sys.path.insert(0, str(ROOT / "scripts"))
    try:
        import artist_requests  # noqa: PLC0415
        return [r["qid"] for r in artist_requests.accepted()]
    except Exception as e:  # noqa: BLE001
        log(f"  requests skip: {e}")
        return []


def wikidata_by_qids(qids: list[str]) -> dict:
    """リクエストした人の QID → {mbid, sitelinks, request}。MusicBrainz の ID がある人だけ"""
    return {q: dict(c, request=True) for q, c in wikidata_mb_by_qids(qids).items()}


def wikidata_mb_by_qids(qids: list[str]) -> dict:
    """QID → {mbid, sitelinks}。MusicBrainz の ID がある人だけ"""
    found = {}
    for part in chunks(qids, 150):
        vals = " ".join(f"wd:{q}" for q in part)
        q = f"""
SELECT ?a (GROUP_CONCAT(DISTINCT ?mbid; separator=" ") AS ?mb) (MAX(?sl) AS ?links) WHERE {{
  VALUES ?a {{ {vals} }}
  ?a wdt:P434 ?mbid ; wikibase:sitelinks ?sl .
}}
GROUP BY ?a
"""
        for r in sparql(q):
            found[qid(r["a"]["value"])] = {"mbid": pick_mb(qid(r["a"]["value"]), r["mb"]["value"]), "sitelinks": int(r["links"]["value"])}
        time.sleep(1)
    return found


def collect_requested(details: dict, per_artist: int = 12) -> dict:
    """毎日の更新: 新しくリクエストされた人の分だけ、プロフィール・アルバム・影響・似ている人を取って wikidata.json に足す。
    （最初のリリース年は、このあとの MusicBrainz の毎日の分で取る）"""
    # 音楽室のためだけに集めた名手がリクエストされたら、学校の人として集め直す（指示書 010）
    new = [q for q in requested_qids() if not (details.get(q) or {}).get("core")
           or (details.get(q) or {}).get("player_only") or (details.get(q) or {}).get("music_only")]
    if not new:
        log("リクエスト: 新しく集める人はいない")
        return details
    log(f"リクエスト: 新しく {len(new)} 人を集める")
    core = wikidata_by_qids(new)
    if not core:
        return details
    wd = load("wikidata.json", {"artists": {}, "influences": []})
    infl = wikidata_influences(list(core))
    others = {e["from"] for e in infl} | {e["to"] for e in infl}
    want = sorted(set(core) | {q for q in others if q not in details})
    det = wikidata_details(want)
    albums = wikidata_albums(want)
    japanese = wikidata_japanese(want)
    for q, d in det.items():
        if q in albums:
            d["albums"] = albums[q]
        if q in japanese:
            d["japan"] = True
        if q in details and q not in core:
            continue  # もういる人はそのまま
        d["core"] = q in core
        if q in core:
            d["sitelinks"] = core[q]["sitelinks"]
            d["request"] = True
            # 音楽室の印は、次の週の更新を待たずに引き継ぐ（自動で足したギタリスト）
            if (details.get(q) or {}).get("auto_inst"):
                d["player"], d["auto_inst"] = True, details[q]["auto_inst"]
        details[q] = d
    known = {(e["from"], e["to"]) for e in wd.get("influences", [])}
    wd["influences"] = wd.get("influences", []) + [{"from": e["from"], "to": e["to"]} for e in infl if (e["from"], e["to"]) not in known]
    wd["artists"] = details
    save("wikidata.json", wd)
    mbs = [details[q]["mb"] for q in core if details.get(q, {}).get("mb")]
    if mbs:
        log("ListenBrainz: リクエストした人の似ている人")
        collect_listenbrainz(mbs, per_artist, refresh=0)
    return details


def wikidata_influences(qids: list[str]):
    """選んだアーティストに関わる P737（影響を受けた）を両方向で取る。相手も MBID 付きに限る。"""
    edges = []
    b_mbs: dict[str, set] = {}
    for part in chunks(qids, 150):
        values = " ".join(f"wd:{q}" for q in part)
        # 方向を正しく取りたいので2本に分ける
        for direction in ("out", "in"):
            pattern = "?a wdt:P737 ?b ." if direction == "out" else "?b wdt:P737 ?a ."
            q = f"""
SELECT ?a ?b ?bmb WHERE {{
  VALUES ?a {{ {values} }}
  {pattern}
  ?b wdt:P434 ?bmb .
}}
"""
            for r in sparql(q):
                a, b = qid(r["a"]["value"]), qid(r["b"]["value"])
                b_mbs.setdefault(b, set()).add(r["bmb"]["value"])
                # influenced(from → to): from が to に影響を与えた
                if direction == "out":  # a は b の影響を受けた
                    edges.append({"from": b, "to": a, "_b": b})
                else:  # b は a の影響を受けた
                    edges.append({"from": a, "to": b, "_b": b})
            time.sleep(1)
    uniq = {(e["from"], e["to"]): e for e in edges}
    # 相手の ID が2つ以上あっても、行の順番によらず同じものにする（指示書 037）
    for e in uniq.values():
        e["b_mbid"] = book().choose(e["_b"], b_mbs[e.pop("_b")])
    return list(uniq.values())


def wikidata_details(qids: list[str]):
    """ラベル（日英）、ジャンル名、人かグループか、活動開始年、日英 Wikipedia を取る。"""
    out = {}
    for part in chunks(qids, 120):
        values = " ".join(f"wd:{q}" for q in part)
        q = f"""
SELECT ?a ?mb ?sl ?en ?ja ?genreLabel ?human ?start ?birth ?active ?image ?enwiki ?jawiki WHERE {{
  VALUES ?a {{ {values} }}
  OPTIONAL {{ ?a wdt:P434 ?mb . }}
  OPTIONAL {{ ?a wikibase:sitelinks ?sl . }}
  OPTIONAL {{ ?a rdfs:label ?en FILTER(LANG(?en) = "en") }}
  OPTIONAL {{ ?a rdfs:label ?ja FILTER(LANG(?ja) = "ja") }}
  OPTIONAL {{ ?a wdt:P136 ?genre . ?genre rdfs:label ?genreLabel FILTER(LANG(?genreLabel) = "en") }}
  OPTIONAL {{ ?a wdt:P31 wd:Q5 . BIND(true AS ?human) }}
  OPTIONAL {{ ?a wdt:P571 ?start . }}
  OPTIONAL {{ ?a wdt:P569 ?birth . }}
  OPTIONAL {{ ?a wdt:P2031 ?active . }}
  OPTIONAL {{ ?a wdt:P18 ?image . }}
  OPTIONAL {{ ?enwiki schema:about ?a ; schema:isPartOf <https://en.wikipedia.org/> . }}
  OPTIONAL {{ ?jawiki schema:about ?a ; schema:isPartOf <https://ja.wikipedia.org/> . }}
}}
"""
        for r in sparql(q):
            a = qid(r["a"]["value"])
            d = out.setdefault(a, {"qid": a, "genres": set(), "mbs": set()})
            if "mb" in r:
                d["mbs"].add(r["mb"]["value"])  # ID が2つ以上ある人は全部を取り、あとで1つに決める（指示書 037）
            if "image" in r and "image" not in d:
                # http://commons.wikimedia.org/wiki/Special:FilePath/xxx.jpg → ファイル名
                d["image"] = urllib.parse.unquote(r["image"]["value"].rsplit("/", 1)[-1])
            for k in ("en", "ja", "enwiki", "jawiki"):
                if k in r and k not in d:
                    d[k] = r[k]["value"]
            if "genreLabel" in r:
                d["genres"].add(r["genreLabel"]["value"])
            if "human" in r:
                d["human"] = True
            if "sl" in r:
                d["sl"] = int(r["sl"]["value"])
            for k in ("start", "birth", "active"):
                if k in r:
                    y = r[k]["value"][:5].lstrip("+")
                    if y[:4].isdigit():
                        d[k] = min(int(y[:4]), d.get(k, 9999))
        time.sleep(1)
    for a, d in out.items():
        d["genres"] = sorted(d["genres"])
        mbs = d.pop("mbs")
        mb = book().choose(a, mbs)
        if mb:
            d["mb"] = mb
            alt = book().alt(a, mbs, mb)
            if alt:
                d["alt"] = alt  # 使わなかった ID（別名）。画面は別名の URL や ♥ も同じ人として扱う
    return out


def wikidata_albums(qids: list[str], per_artist: int = 5):
    """アーティストごとの代表アルバム（Wikipedia の言語版が多い順）と発売年。"""
    out: dict[str, list] = {}
    for part in chunks(qids, 80):
        values = " ".join(f"wd:{q}" for q in part)
        q = f"""
SELECT ?a ?alb ?en ?ja ?date ?sl WHERE {{
  VALUES ?a {{ {values} }}
  VALUES ?type {{ wd:Q482994 wd:Q208569 }}
  ?alb wdt:P175 ?a ; wdt:P31 ?type ; wikibase:sitelinks ?sl .
  OPTIONAL {{ ?alb wdt:P577 ?date . }}
  OPTIONAL {{ ?alb rdfs:label ?en FILTER(LANG(?en) = "en") }}
  OPTIONAL {{ ?alb rdfs:label ?ja FILTER(LANG(?ja) = "ja") }}
}}
"""
        try:
            rows = sparql(q)
        except Exception as e:  # noqa: BLE001
            log(f"  albums skip: {e}")
            continue
        seen: dict[tuple, dict] = {}
        for r in rows:
            a, alb = qid(r["a"]["value"]), qid(r["alb"]["value"])
            d = seen.setdefault((a, alb), {"qid": alb, "sl": int(r["sl"]["value"])})
            for k in ("en", "ja"):
                if k in r and k not in d:
                    d[k] = r[k]["value"]
            if "date" in r:
                y = r["date"]["value"][:5].lstrip("+")[:4]
                if y.isdigit():
                    d["year"] = min(int(y), d.get("year", 9999))
        for (a, _), d in seen.items():
            out.setdefault(a, []).append(d)
        time.sleep(1)
    for a in out:
        out[a] = sorted(out[a], key=lambda d: -d["sl"])[:per_artist]
    return out


def collect_wikidata(limit: int, min_sitelinks: int):
    log("Wikidata: アーティスト一覧")
    core = wikidata_artists(limit, min_sitelinks)
    log(f"  {len(core)} artists")
    log("Wikidata: 影響関係")
    # 学校（世界・日本）の人の影響関係と、音楽室のためだけに集めた名手の影響関係を分けて取る。
    # 名手のためだけに増えた人と線には music_only の印を付け、build.py が学校には出さない（指示書 010）
    school_core = [q for q in core if not core[q].get("player_only")]
    infl = wikidata_influences(school_core)
    school_q = set(school_core) | {e["from"] for e in infl} | {e["to"] for e in infl}
    known = {(e["from"], e["to"]) for e in infl}
    player_q = [q for q in core if core[q].get("player_only")]
    if player_q:
        more = [e for e in wikidata_influences(player_q) if (e["from"], e["to"]) not in known]
        for e in more:
            e["music_only"] = True
        infl += more
    log(f"  {len(infl)} edges")
    all_q = sorted(set(core) | {e["from"] for e in infl} | {e["to"] for e in infl})
    log(f"Wikidata: 詳細 {len(all_q)} 件")
    details = wikidata_details(all_q)
    log("Wikidata: 代表アルバム")
    albums = wikidata_albums(all_q)
    for q, al in albums.items():
        if q in details:
            details[q]["albums"] = al
    log("Wikidata: 日本のアーティストの印")
    japanese = wikidata_japanese(list(details))
    log(f"  {len(japanese)} japanese")
    for q, d in details.items():
        if q in japanese:
            d["japan"] = True
        d["core"] = q in core
        if q not in school_q:
            d["music_only"] = True
        if q in core:
            d["sitelinks"] = core[q]["sitelinks"]
            if core[q].get("japan"):
                d["japan"] = True
            if core[q].get("jp_row"):
                d["jp_row"] = core[q]["jp_row"]
            if core[q].get("player"):
                d["player"] = True
            if core[q].get("player_only"):
                d["player_only"] = True
            if core[q].get("auto_inst"):
                d["auto_inst"] = core[q]["auto_inst"]
    # 音楽室の名手が演奏する楽器（P1303）。build.py が data/canon_players.csv と食い違う人を一覧にする
    players = [q for q in core if core[q].get("player")]
    if players:
        log(f"Wikidata: 名手の楽器 {len(players)} 人")
        save("instruments.json", {"fetched": time.strftime("%Y-%m-%d"), "instruments": wikidata_instruments(players)})
    save("wikidata.json", {
        "fetched": time.strftime("%Y-%m-%d"),
        "artists": details,
        "influences": [{"from": e["from"], "to": e["to"], **({"music_only": True} if e.get("music_only") else {})}
                       for e in infl],
    })
    return details


# ---------------------------------------------------------------- Wikidata の作品（年表の年の2つ目の出どころ）
# 演奏者（P175）がその人のアルバム・スタジオアルバム・シングル・EP の発売日（P577）。
# 編集盤・ライブ・リミックス・映像作品は除く
WD_WORK_TYPES = "wd:Q482994 wd:Q208569 wd:Q134556 wd:Q169930"
WD_SKIP_TYPES = "wd:Q222910 wd:Q209939 wd:Q1366112 wd:Q10590726"  # 編集盤・ライブ・リミックス・映像


def wikidata_first_works(qids: list[str]) -> dict:
    """QID → いちばん古い作品の発売年（作品が見つからない人は None）。問い合わせに失敗した分は入れない（次回に取る）"""
    out = {}
    for part in chunks(qids, 60):
        values = " ".join(f"wd:{q}" for q in part)
        q = f"""
SELECT ?a (MIN(?date) AS ?first) WHERE {{
  VALUES ?a {{ {values} }}
  VALUES ?type {{ {WD_WORK_TYPES} }}
  ?w wdt:P175 ?a ; wdt:P31 ?type ; wdt:P577 ?date .
  FILTER NOT EXISTS {{ VALUES ?bad {{ {WD_SKIP_TYPES} }} ?w wdt:P31 ?bad . }}
}} GROUP BY ?a
"""
        try:
            rows = sparql(q)
        except Exception as e:  # noqa: BLE001
            log(f"  Wikidata first works skip: {e}")
            continue
        for a in part:
            out[a] = None
        for r in rows:
            v = (r.get("first") or {}).get("value", "")
            if v[:4].isdigit():
                out[qid(r["a"]["value"])] = int(v[:4])
        time.sleep(1)
    return out


def wikidata_member_groups(qids: list[str]) -> tuple[dict, dict]:
    """QID → 在籍したグループの QID の一覧（所属グループ P463 のうち、MusicBrainz の ID があるもの＝音楽のグループ）。
    あわせて グループの QID → MBID も返す"""
    groups: dict[str, list] = {}
    gmbs: dict[str, set] = {}
    for part in chunks(qids, 120):
        values = " ".join(f"wd:{q}" for q in part)
        q = f"""
SELECT ?a ?g ?gmb WHERE {{
  VALUES ?a {{ {values} }}
  ?a wdt:P463 ?g . ?g wdt:P434 ?gmb .
}}
"""
        try:
            rows = sparql(q)
        except Exception as e:  # noqa: BLE001
            log(f"  Wikidata member groups skip: {e}")
            continue
        for r in rows:
            a, g = qid(r["a"]["value"]), qid(r["g"]["value"])
            if g not in groups.setdefault(a, []):
                groups[a].append(g)
            gmbs.setdefault(g, set()).add(r["gmb"]["value"])
        time.sleep(1)
    # グループの ID が2つ以上あっても、行の順番によらず同じものにする（指示書 037）
    group_mb = {g: book().choose(g, ms) for g, ms in gmbs.items()}
    return groups, group_mb


def collect_wikidata_releases(details: dict):
    """年表の年の2つ目の出どころとして、Wikidata の作品の発売年と所属グループを全員分まとめて取る（数分で終わる）。
    1900年より前に生まれた人はレコード以前の人なので取らない"""
    qids = sorted(q for q, d in details.items() if not (d.get("birth") and d["birth"] < 1900))
    log(f"Wikidata: 所属グループ {len(qids)} 組")
    groups, group_mb = wikidata_member_groups(qids)
    targets = sorted(set(qids) | {g for gs in groups.values() for g in gs})
    log(f"Wikidata: 作品の発売年 {len(targets)} 組")
    first = wikidata_first_works(targets)
    if not first:
        log("  Wikidata releases: 取れなかったので前回のデータを使う")
        return
    old = load("wd_releases.json", {})
    # 失敗して取れなかった分は前回の値を残す
    merged = {**old.get("first", {}), **first}
    log(f"  作品の年が分かった人 {sum(1 for v in first.values() if v)} / {len(first)}、所属グループ {len(groups)} 人")
    save("wd_releases.json", {"fetched": time.strftime("%Y-%m-%d"), "first": merged,
                              "groups": groups or old.get("groups", {}), "group_mb": group_mb or old.get("group_mb", {})})


def wikidata_releases_stale(days: int = 7) -> bool:
    fetched = load("wd_releases.json", {}).get("fetched")
    if not fetched:
        return True
    try:
        return time.time() - time.mktime(time.strptime(fetched, "%Y-%m-%d")) > days * 86400
    except ValueError:
        return True


# ---------------------------------------------------------------- ListenBrainz
def find_similar_entries(obj):
    """ListenBrainz Labs の応答は形が変わることがあるので、mbid と score を持つ要素を再帰的に探す。"""
    found = []
    if isinstance(obj, dict):
        mbid = obj.get("artist_mbid") or obj.get("similar_artist_mbid")
        if mbid and ("score" in obj):
            found.append({"mbid": mbid, "name": obj.get("name") or obj.get("similar_artist_name"),
                          "score": obj["score"]})
        for v in obj.values():
            if isinstance(v, (dict, list)):
                found += find_similar_entries(v)
    elif isinstance(obj, list):
        for v in obj:
            found += find_similar_entries(v)
    return found


def refresh_order(mbids: list[str], cached: dict, refresh: int):
    """まだ取っていない人を全員と、取ってある人のうち refresh 人だけ（毎週少しずつ取り直す）。"""
    new = [m for m in mbids if m not in cached]
    old = [m for m in mbids if m in cached]
    week = int(time.time() // (7 * 86400))
    start = (week * refresh) % max(1, len(old))
    return new + (old[start:] + old[:start])[:refresh]


def collect_listenbrainz(mbids: list[str], per_artist: int, refresh: int = 150):
    cache = load("listenbrainz.json", {"similar": {}})
    sim = cache.get("similar", {})
    ok = fails_in_row = 0
    mbids = refresh_order(mbids, sim, refresh)
    log(f"  ListenBrainz: {len(mbids)} to fetch")
    for i, mbid in enumerate(mbids):
        if fails_in_row >= 25:
            log("  ListenBrainz: 失敗が続くので打ち切り（前回のデータを使う）")
            break
        try:
            data = http_json(LB_SIMILAR, {"artist_mbids": mbid, "artist_mbid": mbid, "algorithm": LB_ALGORITHM},
                             retries=1)
            entries = [e for e in find_similar_entries(data) if e["mbid"] != mbid]
            entries.sort(key=lambda e: -float(e["score"]))
            sim[mbid] = entries[:per_artist]
            ok += 1
            fails_in_row = 0
        except Exception as e:  # noqa: BLE001
            fails_in_row += 1
            log(f"  ListenBrainz skip {mbid}: {e}")
        if i % 50 == 0:
            log(f"  ListenBrainz {i}/{len(mbids)}")
        time.sleep(0.3)
    log(f"  ListenBrainz ok {ok}/{len(mbids)}")
    if ok:
        save("listenbrainz.json", {"fetched": time.strftime("%Y-%m-%d"), "algorithm": LB_ALGORITHM, "similar": sim})


# ---------------------------------------------------------------- MusicBrainz
def collect_musicbrainz(group_mbids: list[str], refresh: int = 100):
    """グループの MBID ごとにメンバーを取る。MusicBrainz は1秒1回までなので1.1秒待つ。"""
    cache = load("musicbrainz.json", {"members": {}})
    members = cache.get("members", {})
    ok = 0
    group_mbids = refresh_order(group_mbids, members, refresh)
    log(f"  MusicBrainz: {len(group_mbids)} to fetch")
    for i, mbid in enumerate(group_mbids):
        try:
            data = http_json(f"{MB_API}/artist/{mbid}", {"inc": "artist-rels", "fmt": "json"}, retries=1)
            ms = []
            for rel in data.get("relations", []):
                if rel.get("type") == "member of band" and rel.get("direction") == "backward":
                    art = rel.get("artist", {})
                    ms.append({"mbid": art.get("id"), "name": art.get("name"),
                               "begin": rel.get("begin"), "end": rel.get("end"),
                               "original": "original" in (rel.get("attributes") or [])})
            members[mbid] = ms
            ok += 1
        except Exception as e:  # noqa: BLE001
            log(f"  MusicBrainz skip {mbid}: {e}")
            if "503" in str(e):
                time.sleep(5)  # 混んでいるときは少し待つ
        if i % 50 == 0:
            log(f"  MusicBrainz {i}/{len(group_mbids)}")
        time.sleep(1.5)
    log(f"  MusicBrainz ok {ok}/{len(group_mbids)}")
    if ok:
        save("musicbrainz.json", {"fetched": time.strftime("%Y-%m-%d"), "members": members})


MB_RELEASE_PAGES = 10  # 1000件まで（前は300件までで、The Rolling Stones などの最初のシングルが漏れていた）


def releases_to_redo(cache: dict) -> set[str]:
    """前のやり方（作品のまとまりを全部読む）で取った人。検索のやり方（指示書 066）の印 search がない人は、一度取り直す"""
    return set(cache.get("first", {})) - set(cache.get("search", []))


MB_ALBUMS = 6  # MusicBrainz から控えておくアルバムの数（古い順）


def albums_missing(cache: dict, details: dict) -> list[str]:
    """Wikidata に代表アルバムが1枚もなく、MusicBrainz のアルバムもまだ見ていない人。
    （LOSTAGE のような、Wikidata に作品の項目がない人の解説に「代表アルバム」が出なかったため）"""
    have = cache.get("albums", {})
    out = [d for d in details.values() if d.get("mb") and not d.get("albums") and d["mb"] not in have
           and not (d.get("birth") and d["birth"] < 1900)]
    out.sort(key=lambda d: (not d.get("request"), -(d.get("sitelinks") or d.get("sl") or 0)))
    return [d["mb"] for d in out]


# ---------------------------------------------------------------- 最初のリリース年を検索で取る（指示書 066）
# 作品のまとまり（release-group）には「公式かどうか」がなく、デモや私家盤の年を拾うことがあった。
# 盤（release）の検索なら status:official で絞れる。「この年までに公式の盤があるか」を、件数（count）で聞く。
# 全部が答えに入っていれば（count が100以下）、その中のいちばん古い年がそのまま答え（たいていの人は1回で決まる）。
# 入らないときは、答えの中のいちばん古い年を上限にして、年の範囲を半分ずつ狭める（0件ならその年より前はない）
MB_SEARCH_STEPS = 10  # 1人に使う検索の回数の上限（範囲を半分ずつ狭めても、1900年から今年まで7回で足りる）
MB_SEARCH_FLOOR = 1900  # これより前の盤はない（1900年より前に生まれた人は、そもそも取らない）
MB_SEARCH_BACKOFF = 30  # 混んでいると断られたときに待つ秒（1回目30秒、2回目60秒…）。校内News の新譜（#251）と同じやり直し方
MB_SEARCH_GIVE_UP = 4  # 続けてこの回数断られたら、その人は今日はやめる（前の年のまま）
MB_SKIP_SECONDARY = ("Compilation", "Live", "Remix", "DJ-mix", "Mixtape/Street", "Interview", "Spokenword",
                     "Audiobook", "Audio drama", "Demo")
MB_SEARCH_COUNT = {"queries": 0, "refused": 0}  # 記録用: 検索を何回使ったか、そのうち何回断られたか


def search_query(mbid: str, before: int) -> str:
    """その人（artist credit に入っている人）の、公式なアルバム・シングル・EP で、before 年の12月31日までに出た盤"""
    skip = " OR ".join(f'"{t.lower()}"' for t in MB_SKIP_SECONDARY)
    return (f"arid:{mbid} AND status:official AND primarytype:(album OR single OR ep) "
            f"AND NOT secondarytype:({skip}) AND date:[* TO {before}-12-31]")


def release_year_ok(r: dict) -> int | None:
    """検索の答えの1枚を、こちらでも確かめる（公式・種類・除外・年）。使えるなら年を返す"""
    if (r.get("status") or "").lower() != "official":
        return None
    rg = r.get("release-group") or {}
    if (rg.get("primary-type") or "") not in ("Album", "Single", "EP"):
        return None
    if set(MB_SKIP_SECONDARY) & set(rg.get("secondary-types") or []):
        return None
    d = (r.get("date") or "")[:4]
    return int(d) if d.isdigit() else None


# 年の取得に使ってよい時刻の上限（collect_first_releases が決める）。1人の途中でも、過ぎたら次の問い合わせをしない。
# 断られて待つ時間や返事の遅い問い合わせが重なっても、更新全体（150分）からはみ出してあとの手順が消えないように
MB_SEARCH_DEADLINE: float | None = None


def mb_search(query: str, sleep=time.sleep) -> dict:
    """盤の検索を1回。断られたら（503 など）間を空けて同じ問い合わせをやり直す"""
    fails = 0
    while True:
        if MB_SEARCH_DEADLINE and time.time() > MB_SEARCH_DEADLINE:
            raise TimeoutError("年の取得の時間の上限を過ぎた")
        MB_SEARCH_COUNT["queries"] += 1
        try:
            return http_json(f"{MB_API}/release", {"query": query, "limit": 100, "fmt": "json"}, retries=1)
        except Exception:  # noqa: BLE001
            fails += 1
            MB_SEARCH_COUNT["refused"] += 1
            if fails >= MB_SEARCH_GIVE_UP:
                raise
            sleep(MB_SEARCH_BACKOFF * fails)
        finally:
            sleep(1.1)  # 1秒に1回まで（やり直しも含めて）


def first_release_year_search(mbid: str, sleep=time.sleep, this_year: int | None = None) -> int | None:
    """公式な盤のうち、いちばん古い年。公式な盤が1枚もなければ None。
    答えの100件に全部が入らないときは、年の範囲を半分ずつ狭める（その年までに公式な盤が何枚あるか、を聞く）"""
    data = mb_search(search_query(mbid, this_year or int(time.strftime("%Y"))), sleep)
    lo, hi = MB_SEARCH_FLOOR, None
    for _ in range(MB_SEARCH_STEPS):
        rel = data.get("releases") or []
        count = int(data.get("count") or 0)
        ys = [y for y in (release_year_ok(r) for r in rel) if y]
        if count and ys:
            hi = min(ys) if hi is None else min(hi, min(ys))
            if count <= len(rel):  # その範囲の盤が全部答えに入っている
                return hi
        elif count == 0:
            if hi is None:
                return None  # 公式な盤が1枚もない
        else:  # 答えはあるのに、こちらの確かめを1枚も通らない。これ以上は狭められない
            return hi
        if hi is None or lo >= hi:
            return hi
        mid = (lo + hi - 1) // 2  # lo 〜 hi-1 のまん中まで、公式な盤があるか
        data = mb_search(search_query(mbid, mid), sleep)
        if int(data.get("count") or 0) == 0:
            lo = mid + 1
            data = {"count": 0, "releases": []}
            if lo >= hi:
                return hi
    return hi


def first_release_year(mbid: str, albums: list | None = None) -> int | None:
    """albums に空の一覧を渡すと、オリジナル・アルバムの題と年（古い順に MB_ALBUMS 枚）を入れて返す。

    MusicBrainz の公式なアルバム・シングル・EP（編集盤・ライブ・リミックス・ブートレグだけのものは除く）の
    発売日のうち、いちばん古い年。＝最初のディスクが出た年。
    有名な人ほど盤が多くて何ページにもなり、1ページでも断られると（503）全体が取れず、The Beatles などが
    何日も「まだ取っていない」ままだった。断られたページだけ、間を空けて取り直す"""
    years = []
    offset = 0
    skip_secondary = {"Compilation", "Live", "Remix", "DJ-mix", "Mixtape/Street", "Interview", "Spokenword",
                      "Audiobook", "Audio drama", "Demo"}
    for _ in range(MB_RELEASE_PAGES):
        data = http_json(f"{MB_API}/release-group", {"artist": mbid, "type": "album|single|ep",
                                                     "release-group-status": "website-default",
                                                     "limit": 100, "offset": offset, "fmt": "json"}, retries=4)
        groups = data.get("release-groups", [])
        for rg in groups:
            if skip_secondary & set(rg.get("secondary-types") or []):
                continue
            d = (rg.get("first-release-date") or "")[:4]
            if d.isdigit():
                years.append(int(d))
                if albums is not None and rg.get("primary-type") == "Album" and rg.get("title"):
                    albums.append({"t": rg["title"], "y": int(d)})
        offset += len(groups)
        if not groups or offset >= data.get("release-group-count", 0):
            break
        time.sleep(1.1)
    if albums is not None:
        albums[:] = sorted(albums, key=lambda a: a["y"])[:MB_ALBUMS]
    return min(years) if years else None


# 1日目（2026-12-28）は、新しく取った年を search_first に残すだけで、黒板に出る年（first）は今のままにする。
# 正解データとの一致と、10年以上変わる人を確かめてから、False にして黒板に出す（指示書 066）
MB_SEARCH_SHADOW = True
MB_SEARCH_STOP_PEOPLE = 3  # 続けてこの人数が断られ続けたら、その日の年の取得を打ち切る（あとの手順は止めない）


def collect_first_releases(details: dict, refresh: int = 50, budget: float = 2700):
    """年表に置く年のため、MusicBrainz から最初のリリース年を取る（1秒1回まで）。
    有名な順に取る。1回の実行で使う時間は MB_RELEASE_BUDGET 秒まで（残りは次回）。続けて断られたら早めに打ち切る"""
    cache = load("mb_releases.json", {"first": {}})
    first = cache.get("first", {})
    found = cache.get("search_first", {})  # 検索のやり方で取った年（指示書 066）
    # 1900年より前に生まれた人はレコード以前の人なので年表の年に使わない。取らずに時間を節約する
    arts = [d for d in details.values() if d.get("mb") and not (d.get("birth") and d["birth"] < 1900)]
    # まだ取っていない人は、有名な順（Wikipedia の言語版が多い順）に取る。年表で目に入る人から正しい年になるように
    arts.sort(key=lambda d: -(d.get("sitelinks") or d.get("sl") or 0))
    names = {d["mb"]: d.get("en") or d.get("ja") or d["mb"] for d in arts}
    mbids = [d["mb"] for d in arts]
    full = set(cache.get("full", []))
    searched = set(cache.get("search", []))
    dumped = set(load("mb_dump_first.json", {}).get("years", {}))  # 配布データで年が決まった人には聞かない（指示書 067）
    # 検索のやり方（指示書 066）でまだ取っていない人を、有名な順に。取れるまでは前の年のまま使う（一度に空にしない）。
    # そのあと、アルバムの一覧がない人と、取ってある人を少しずつ
    order = [m for m in mbids if m not in searched and m not in dumped]
    albums = cache.get("albums", {})
    no_album = albums_missing(cache, details)
    want_albums = set(no_album)
    order += [m for m in no_album if m not in set(order)]
    order += [m for m in refresh_order(mbids, {m: 1 for m in searched}, refresh)
              if m in searched and m not in want_albums and m not in dumped]
    saved = lambda: {"fetched": time.strftime("%Y-%m-%d"), "first": first, "full": sorted(full), "albums": albums,
                     "search": sorted(searched), "search_first": found}
    budget = float(os.environ.get("MB_RELEASE_BUDGET", budget))
    t0 = time.time()
    global MB_SEARCH_DEADLINE
    MB_SEARCH_DEADLINE = t0 + budget
    ok = fails_in_row = refused_people = 0
    done_now = []
    log(f"  MusicBrainz first release: {len(order)} to fetch（検索のやり方でまだの人 {sum(1 for m in mbids if m not in searched)}）"
        f"{'。1日目なので、取った年は黒板に出さない' if MB_SEARCH_SHADOW else ''}")
    for i, mbid in enumerate(order):
        if time.time() - t0 > budget:
            log(f"  MusicBrainz first release: 時間切れ（{i} 件で止め、残りは次回）")
            break
        if fails_in_row >= 25:
            log("  MusicBrainz first release: 失敗が続くので打ち切り（前回のデータを使う）")
            break
        if refused_people >= MB_SEARCH_STOP_PEOPLE:
            log(f"  MusicBrainz first release: {refused_people} 人続けて断られ続けたので、今日はここで打ち切り（{i} 件、残りは次回）")
            break
        try:
            if mbid not in searched or mbid not in want_albums:
                y = first_release_year_search(mbid)
                found[mbid] = y
                searched.add(mbid)
                done_now.append(mbid)
                if not MB_SEARCH_SHADOW:
                    first[mbid] = y
            refused_people = 0
            if mbid in want_albums:  # 控えのアルバムの一覧は、要る人の分だけ今までどおり作品のまとまりから取る
                got: list = []
                first_release_year(mbid, got)
                albums[mbid] = got  # 1枚もなくても「見た」印として空で残す
                full.add(mbid)
            ok += 1
            fails_in_row = 0
        except Exception as e:  # noqa: BLE001
            fails_in_row += 1
            if mbid not in searched:
                refused_people += 1
            log(f"  MusicBrainz first release skip {mbid}: {e}")
        if i % 100 == 0:
            log(f"  MusicBrainz first release {i}/{len(order)}")
            if ok:
                save("mb_releases.json", saved())
        time.sleep(1.1)
    report_search(done_now, first, found, names)
    if ok:
        save("mb_releases.json", saved())


def report_search(done: list, first: dict, found: dict, names: dict):
    """記録に出す: 進んだ人数、問い合わせの回数、断られた数、前の年と変わった人、10年以上変わった人"""
    q, r = MB_SEARCH_COUNT["queries"], MB_SEARCH_COUNT["refused"]
    log(f"  検索のやり方: 今日 {len(done)} 人、問い合わせ {q} 回（答えが返った {q - r} 回、1人 {(q - r) / max(1, len(done)):.1f} 回）、"
        f"断られた {r} 回")
    changed = [(m, first.get(m), found.get(m)) for m in done if m in first and first.get(m) != found.get(m)]
    log(f"  前の年と変わった人: {len(changed)} 人（前の年がない人 {sum(1 for m in done if m not in first)} 人）")
    for m, a, b in changed:
        log(f"    {names.get(m, m)}: {a} → {b}")
    big = [(m, a, b) for m, a, b in changed if a and b and abs(a - b) >= 10]
    log(f"  10年以上変わった人: {len(big)} 人")
    for m, a, b in big:
        log(f"    {names.get(m, m)}: {a} → {b}")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--limit", type=int, default=int(os.environ.get("ARTIST_LIMIT", 800)),
                    help="ロックの教室に入れるアーティスト数の上限（知名度順）")
    ap.add_argument("--min-sitelinks", type=int, default=15)
    ap.add_argument("--similar-per-artist", type=int, default=12)
    ap.add_argument("--skip", nargs="*", default=[], choices=["wikidata", "listenbrainz", "musicbrainz"])
    args = ap.parse_args()

    details = load("wikidata.json", {}).get("artists", {})
    if "wikidata" not in args.skip:
        try:
            details = collect_wikidata(args.limit, args.min_sitelinks)
        except Exception as e:  # noqa: BLE001
            log(f"Wikidata failed, keep previous data: {e}")

    core = [d for d in details.values() if d.get("core") and d.get("mb")]
    if "listenbrainz" not in args.skip and core:
        log("ListenBrainz: 類似アーティスト")
        collect_listenbrainz([d["mb"] for d in core], args.similar_per_artist)
    # Wikidata の作品の発売年と所属グループ（全員分を一度に取る）。Wikidata を集めた回と、1週間たった毎日の更新で取る
    if "wikidata" not in args.skip or wikidata_releases_stale():
        try:
            collect_wikidata_releases(details)
        except Exception as e:  # noqa: BLE001
            log(f"Wikidata releases failed, keep previous data: {e}")
    # 毎日の更新（Wikidata を集めない回）でも、新しくリクエストされた人の分だけは集める（指示書 015）
    if "wikidata" in args.skip:
        try:
            details = collect_requested(details, args.similar_per_artist)
        except Exception as e:  # noqa: BLE001
            log(f"リクエストの人を集められなかった（次の回にまた試す）: {e}")
    if os.environ.get("MB_FIRST_ONLY") and "musicbrainz" not in args.skip:
        # 毎日の更新: まだ取っていない人の最初のリリース年だけを取る。取りきったら何もしない
        cache = load("mb_releases.json", {"first": {}})
        done = set(cache.get("search", []))  # 検索のやり方（指示書 066）で取った人
        done |= set(load("mb_dump_first.json", {}).get("years", {}))  # 配布データで年が決まった人（指示書 067）
        no_album = set(albums_missing(cache, details))
        missing = [d for d in details.values() if d.get("mb") and (d["mb"] not in done or d["mb"] in no_album)
                   and not (d.get("birth") and d["birth"] < 1900)]
        if not missing:
            log("MusicBrainz: 最初のリリース年はすべて取ってあるので、毎日の更新では何もしない")
        else:
            log(f"MusicBrainz: 最初のリリース年（まだの {len(missing)} 組）")
            collect_first_releases(details, refresh=0, budget=6000)
        return
    if "musicbrainz" not in args.skip and core:
        log("MusicBrainz: メンバー関係")
        collect_musicbrainz([d["mb"] for d in core if not d.get("human")])
        # 名前（指示書 026）は、週1回の配布データの実行（scripts/mb_dump.py）が mb_names.json に書く。
        # ここで問い合わせると断られて 120 / 3,724人で打ち切られていた（指示書 067 の回答2）
        log("MusicBrainz: 最初のリリース年")
        # Wikidata を取らない回は時間に余裕があるので、最初のリリース年を長めに取る（ジョブの上限は150分）
        collect_first_releases(details, budget=6000 if "wikidata" in args.skip else 2700)


if __name__ == "__main__":
    main()
