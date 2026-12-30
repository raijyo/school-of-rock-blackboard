#!/usr/bin/env python3
"""名言のデータ docs/data/quotes.json を確かめる（指示書 039）。

  python scripts/quotes.py --check

確かめること: 空の欄、URL、字数、同じ言葉、1人3つまで、同じ URL は2つまで、id が graph.json にいるか、
教室ごとの数（世界は10の教室に8以上、日本の学校は20以上。指示書 046）。
直すところがあれば、日本語で出して 1 で終わる。
"""
import argparse
import collections
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ids  # noqa: E402  前の ID を別名（alt）として扱う（指示書 037）
from ids import read_graph  # noqa: E402  graph_more.json も足して読む（指示書 077）

ROOT = Path(__file__).resolve().parent.parent
QUOTES = ROOT / "docs" / "data" / "quotes.json"
GRAPH = ROOT / "docs" / "data" / "graph.json"
NEED = ["id", "name", "text", "ja", "where", "date", "url", "checked_at"]
ROOMS = ["rock", "pop", "jazz", "blues", "soul", "hiphop", "electronic", "folk", "reggae", "classical"]
MAX_LEN = 200
PER_PERSON = 3
PER_URL = 2
MIN_ROOM = 8
MIN_JP = 20
MIN_ALL = 100


def norm(s):
    return re.sub(r"[\s\"'“”‘’「」『』.,、。!！?？…—-]", "", s).lower()


def check(quotes, nodes):
    errs = []
    byid = ids.by_id_with_alt(nodes)  # 前の ID（別名）で書いた言葉も、その人の言葉（指示書 037）
    seen_text, per_person, per_url = {}, collections.Counter(), collections.Counter()
    rooms = collections.Counter()
    for i, q in enumerate(quotes, 1):
        tag = f"{i}番目（{q.get('name', '?')}）"
        for k in NEED:
            if not str(q.get(k, "")).strip():
                errs.append(f"{tag}: 「{k}」が空です")
        url = str(q.get("url", ""))
        if not re.match(r"^https://[^\s/]+\.[^\s/]+/\S*$", url):
            errs.append(f"{tag}: URL は https:// で始まる1つのページの住所にしてください")
        if len(str(q.get("text", ""))) > MAX_LEN:
            errs.append(f"{tag}: 原文が {len(q['text'])} 字です。{MAX_LEN} 字以内にしてください")
        if not re.match(r"^\d{3,4}(-\d{2}){0,2}$", str(q.get("date", ""))):
            errs.append(f"{tag}: 日付は 1969、1969-05、1969-05-03 のどれかの形にしてください")
        t = norm(str(q.get("text", "")))
        if t and t in seen_text:
            errs.append(f"{tag}: {seen_text[t]} と同じ言葉です")
        seen_text.setdefault(t, tag)
        per_person[q.get("id")] += 1
        per_url[url] += 1
        n = byid.get(q.get("id"))
        if not n:
            errs.append(f"{tag}: id が graph.json にいません")
            continue
        if n.get("name") != q.get("name"):
            errs.append(f"{tag}: 名前が graph.json（{n.get('name')}）と違います")
        if q.get("jp"):
            rooms["jp"] += 1
        else:
            rooms[(n.get("rooms") or ["?"])[0]] += 1
    for pid, k in per_person.items():
        if k > PER_PERSON:
            errs.append(f"{byid.get(pid, {}).get('name', pid)}: {k} 個あります。1人 {PER_PERSON} つまでです")
    for url, k in per_url.items():
        if k > PER_URL:
            errs.append(f"{url}: 同じページから {k} 個あります。{PER_URL} つまでです")
    for r in ROOMS:
        if rooms[r] < MIN_ROOM:
            errs.append(f"{r} の教室の名言が {rooms[r]} 個です。{MIN_ROOM} 個以上にしてください")
    if rooms["jp"] < MIN_JP:
        errs.append(f"日本の学校の名言が {rooms['jp']} 個です。{MIN_JP} 個以上にしてください")
    if len(quotes) < MIN_ALL:
        errs.append(f"名言が合わせて {len(quotes)} 個です。{MIN_ALL} 個以上を目安にしてください")
    return errs, rooms


def load_nodes():
    g = read_graph(GRAPH)
    return g["nodes"]


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--check", action="store_true", help="quotes.json を確かめる")
    ap.add_argument("--file", default=str(QUOTES), help="確かめるファイル（ふだんは docs/data/quotes.json）")
    a = ap.parse_args(argv)
    if not a.check:
        ap.print_help()
        return 0
    quotes = json.loads(Path(a.file).read_text(encoding="utf-8"))
    errs, rooms = check(quotes, load_nodes())
    for e in errs:
        print(f"✗ {e}")
    print(f"名言 {len(quotes)} 個（" + "、".join(f"{r} {rooms[r]}" for r in ROOMS + ["jp"]) + f"）、直すところ {len(errs)}")
    return 1 if errs else 0


if __name__ == "__main__":
    sys.exit(main())
