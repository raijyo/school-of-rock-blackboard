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


def restore_mbid(g: dict) -> dict:
    """graph.json は、人の id と同じ mbid を書かない（スマホで読む量を減らすため）。読んだあと、ここで元に戻す"""
    for n in g.get("nodes", []):
        if not n.get("mbid") and MB_ID.fullmatch(n["id"]):
            n["mbid"] = n["id"]
    return g
