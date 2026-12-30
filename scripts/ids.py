"""人の ID（MusicBrainz の ID）を、データを作り直しても変わらないように1つに決める（指示書 037）。

黒板の人の ID は MusicBrainz の ID。Wikidata には、MusicBrainz の ID を2つ以上持つ人がいる
（MusicBrainz で同じ人が2つに分かれているなど）。前は Wikidata の答えの最初の1つ（SAMPLE）を使っていたので、
集め直すたびに違う ID になることがあり、♥・足あと・共有した URL・解説などがその人だけ切れていた。

ここでは、その人の ID を全部受け取り、次の順で1つに決める（collect.py の全部の問い合わせが、この関数を使う）。
  0. data/id_pins.csv に書いた ID（すでに変わってしまった人を、元の ID に戻すため）
  1. 前の回に使っていた ID（docs/data/graph.json の人の id、data/raw/wikidata.json の mb）
  2. ほかのデータで使っている ID（data/ と docs/data/ の JSON・CSV。mb_releases.json、canon_players.csv、
     特別授業、来日情報、記事、リクエスト、解説、名言など）
  3. いちばん小さい ID（文字の順）
選ばなかった ID は、その人の別名（alt）として残す。前の回の別名も引き継ぐ（一度使った ID の URL や ♥ が切れないように）。
"""
from __future__ import annotations

import csv
import json
import re
from pathlib import Path

UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
PINS = Path("data") / "id_pins.csv"
GRAPH = Path("docs") / "data" / "graph.json"
WIKIDATA = Path("data") / "raw" / "wikidata.json"
# 2. の「ほかのデータ」を探す場所。graph.json と wikidata.json は 1. で、id_pins.csv は 0. で見るので除く
USED_DIRS = [Path("data"), Path("docs") / "data"]
USED_SKIP = {GRAPH, WIKIDATA, PINS}


def split_ids(value) -> list[str]:
    """Wikidata の GROUP_CONCAT（空白区切り）や、1つだけの文字、並びを、ID の並びにする"""
    if not value:
        return []
    if isinstance(value, str):
        value = value.split()
    return sorted({v.strip() for v in value if v and v.strip()})


class IdBook:
    """ID を決めるための材料。load_book() で、リポジトリのファイルから作る"""

    def __init__(self, pins=None, previous=None, previous_alt=None, used=None):
        self.pins = dict(pins or {})                    # QID → 戻したい ID
        self.previous = {q: list(v) for q, v in (previous or {}).items()}  # QID → 前に使っていた ID（先にあるものを優先）
        self.previous_alt = {q: set(v) for q, v in (previous_alt or {}).items()}  # QID → 前の別名
        self.used = set(used or ())                    # ほかのデータに出てくる ID

    def known(self, qid, ids) -> set:
        """その人の ID として知っているもの全部（今の Wikidata の分と、前に使った分・別名）"""
        return set(ids) | set(self.previous.get(qid, ())) | self.previous_alt.get(qid, set())

    def choose(self, qid, ids) -> str | None:
        cands = split_ids(ids)
        if not cands:
            return None
        pin = self.pins.get(qid)
        if pin and pin in self.known(qid, cands):
            return pin
        for m in self.previous.get(qid, ()):
            if m in cands:
                return m
        used = [m for m in cands if m in self.used]
        return (used or cands)[0]

    def alt(self, qid, ids, chosen) -> list[str]:
        """選ばなかった ID（別名）。前の回の ID と別名も入れる"""
        return sorted(self.known(qid, split_ids(ids)) - {chosen, None, ""})


def read_pins(path: Path) -> dict:
    """data/id_pins.csv（qid,mbid。# で始まる行は説明）"""
    if not path.exists():
        return {}
    lines = [ln for ln in path.read_text(encoding="utf-8").splitlines() if ln.strip() and not ln.startswith("#")]
    return {r["qid"].strip(): r["mbid"].strip() for r in csv.DictReader(lines) if (r.get("qid") or "").strip()
            and (r.get("mbid") or "").strip()}


def load_book(root: Path) -> IdBook:
    root = Path(root)
    previous, previous_alt = {}, {}

    def remember(q, mid, alt):
        if not q:
            return
        if mid and UUID.fullmatch(mid) and mid not in previous.setdefault(q, []):
            previous[q].append(mid)
        previous_alt.setdefault(q, set()).update(a for a in (alt or []) if a)

    g = root / GRAPH
    if g.exists():
        try:
            for n in json.loads(g.read_text(encoding="utf-8")).get("nodes", []):
                remember(n.get("qid"), n.get("id"), n.get("alt"))
        except ValueError:
            pass
    w = root / WIKIDATA
    if w.exists():
        try:
            for q, d in json.loads(w.read_text(encoding="utf-8")).get("artists", {}).items():
                remember(q, d.get("mb"), d.get("alt"))
        except ValueError:
            pass
    used = set()
    skip = {root / p for p in USED_SKIP}
    for base in USED_DIRS:
        for p in sorted((root / base).rglob("*")):
            if p.suffix not in (".json", ".csv") or p in skip or not p.is_file():
                continue
            try:
                used.update(UUID.findall(p.read_text(encoding="utf-8", errors="ignore")))
            except OSError:
                pass
    return IdBook(read_pins(root / PINS), previous, previous_alt, used)


def alias_map(nodes) -> dict:
    """graph.json の人の別名（alt）→ 今の id。別名が今のだれかの id と同じときは、その人を優先する"""
    ids = {n["id"] for n in nodes}
    out = {}
    for n in nodes:
        for a in n.get("alt") or []:
            if a not in ids:
                out.setdefault(a, n["id"])
    return out


def by_id_with_alt(nodes) -> dict:
    """id → 人。前の ID（別名 alt）でも引けるようにする（解説・名言・トリビア・特別授業の確かめで使う）"""
    out = {n["id"]: n for n in nodes}
    for n in nodes:
        for a in n.get("alt") or []:
            out.setdefault(a, n)
    return out


MB_ID = re.compile(r"[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}")


# 指示書 077: 黒板の最初の表示に使わない項目（アルバムの2枚目から・wiki の住所・ジャンル）は graph_more.json に分けてある。
# graph.json の more に、そのファイルの名前と版（v）がある。読む側は read_graph で元の1つの形に戻す
MORE_FIELDS = ("albums", "wiki", "genres")


def merge_more(g: dict, path) -> dict:
    """graph.json（g）に graph_more.json を足して、分ける前と同じ形にする。分けていない graph.json はそのまま"""
    m = g.get("more")
    if not m:
        return g
    p = Path(path).with_name(m.get("file") or "graph_more.json")
    try:
        body = json.loads(p.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return g
    rows = body.get("rows") or []
    if body.get("v") != m.get("v") or len(rows) != len(g.get("nodes", [])):
        return g  # 別の回のファイル。混ぜない
    for n, row in zip(g["nodes"], rows):
        if not row:
            continue
        rest, wiki, genres = row
        if rest:
            n["albums"] = (n.get("albums") or []) + rest
        if wiki:
            n["wiki"] = wiki
        if genres != 0:
            n["genres"] = genres
    g.pop("more", None)
    return g


def split_more(out: dict) -> dict:
    """out（graph.json の中身）から MORE_FIELDS の分を取り出し、graph_more.json の中身を返す。out の nodes は書き換え、more を付ける"""
    import hashlib
    rows = []
    for n in out["nodes"]:
        al = n.get("albums") or []
        k = next((i for i, a in enumerate(al) if a.get("t")), 0)  # 黒板の名前の下に出す1枚（題のある最初の1枚）までは残す
        rest = al[k + 1:]
        if rest:
            n["albums"] = al[:k + 1]
        wiki = n.pop("wiki", None) or 0
        genres = n.pop("genres") if "genres" in n else 0
        row = [rest or 0, wiki, genres]
        rows.append(0 if (not rest and not wiki and genres == 0) else row)
    body = {"fields": list(MORE_FIELDS), "rows": rows}
    v = hashlib.sha1(json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode("utf-8")).hexdigest()[:12]
    out["more"] = {"file": "graph_more.json", "v": v}
    return {"v": v, **body}


def read_graph(path=GRAPH) -> dict:
    """graph.json を読み、graph_more.json を足して返す（mbid も戻す）"""
    path = Path(path)
    return restore_mbid(merge_more(json.loads(path.read_text(encoding="utf-8")), path))


def restore_mbid(g: dict) -> dict:
    """graph.json は、人の id と同じ mbid を書かない（スマホで読む量を減らすため）。読んだあと、ここで元に戻す"""
    for n in g.get("nodes", []):
        if not n.get("mbid") and MB_ID.fullmatch(n["id"]):
            n["mbid"] = n["id"]
    return g


if __name__ == "__main__":
    # 画面の自動確認で、分ける前の graph.json を分けた形にする（指示書 077。毎日の更新で分けたあとは何もしない）
    #   python scripts/ids.py --split docs/data/graph.json
    import sys
    if sys.argv[1:2] == ["--split"] and len(sys.argv) == 3:
        path = Path(sys.argv[2])
        g = json.loads(path.read_text(encoding="utf-8"))
        if g.get("more"):
            print(f"{path.name} は分けてある")
            sys.exit(0)
        more = split_more(g)
        path.with_name("graph_more.json").write_text(json.dumps(more, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        path.write_text(json.dumps(g, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        print(f"{path.name} を分けた")
    else:
        sys.exit("使い方: python scripts/ids.py --split docs/data/graph.json")
