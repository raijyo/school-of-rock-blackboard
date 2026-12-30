#!/usr/bin/env python3
"""トリビアのデータ docs/data/trivia.json を確かめる（指示書 041）。

  python scripts/trivia.py --check

確かめること: 空の欄、本文の字数（40〜140字）、URL、同じ文、id が graph.json にいるか、
アイテムと使い先が画面（docs/school.js）にあるか、使い道のないアイテム・話のない使い先がないか、
数（合わせて60以上、1つの使い先に3つ以上、同じ人は3つまで）、10の教室の全部と日本の学校に使える場所があるか。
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
TRIVIA = ROOT / "docs" / "data" / "trivia.json"
GRAPH = ROOT / "docs" / "data" / "graph.json"
SCHOOL = ROOT / "docs" / "school.js"
NEED = ["tid", "item", "target", "edition", "title", "body", "id", "name", "source", "url", "checked_at"]
ROOMS = ["rock", "pop", "jazz", "blues", "soul", "hiphop", "electronic", "folk", "reggae", "classical"]
MIN_ALL, MIN_TARGET, PER_PERSON, MIN_ITEMS = 60, 3, 3, 12
BODY = (40, 140)
# 画面の中の場所（docs/school.js に、この名前の押せるものがあること）
SCENE_SPOTS = {"corridor": lambda spot: f'kind: "{spot}"', "staff": lambda spot: f'id: "{spot}"', "classroom": lambda spot: f'id: "{spot}"'}


def check(d, nodes, school_src):
    errs = []
    byid = ids.by_id_with_alt(nodes)  # 前の ID（別名）で書いた話も、その人の話（指示書 037）
    items = {x["id"]: x for x in d.get("items", [])}
    targets = {x["id"]: x for x in d.get("targets", [])}
    if len(items) < MIN_ITEMS:
        errs.append(f"アイテムが {len(items)} 種類です。{MIN_ITEMS} 種類以上にしてください")
    for kind, table in (("アイテム", items), ("使い先", targets)):
        for x in table.values():
            scene = str(x.get("scene", "")).split(":")[0]
            spot = x.get("spot", "")
            f = SCENE_SPOTS.get(scene)
            if not f:
                errs.append(f"{kind}「{x.get('name')}」: 場所 {x.get('scene')} が分かりません（corridor、staff、classroom:教室）")
            elif scene == "classroom":
                if x["scene"].split(":")[1] not in ROOMS:
                    errs.append(f"{kind}「{x.get('name')}」: 教室 {x['scene']} がありません")
                if spot not in ("prop-left", "prop-right"):
                    errs.append(f"{kind}「{x.get('name')}」: 教室の場所は prop-left か prop-right です")
            elif f(spot) not in school_src:
                errs.append(f"{kind}「{x.get('name')}」: 画面（docs/school.js）に {spot} がありません")
    seen_body, per_person = {}, collections.Counter()
    per_target, used_items, ed_target = collections.Counter(), set(), collections.defaultdict(set)
    for t in d.get("trivia", []):
        tag = f"{t.get('tid', '?')}（{t.get('title', '')}）"
        for k in NEED:
            if not str(t.get(k, "") or "").strip():
                errs.append(f"{tag}: 「{k}」が空です")
        if t.get("item") not in items:
            errs.append(f"{tag}: アイテム {t.get('item')} が items にありません")
        if t.get("target") not in targets:
            errs.append(f"{tag}: 使い先 {t.get('target')} が targets にありません")
        if t.get("edition") not in ("world", "jp"):
            errs.append(f"{tag}: edition は world か jp です")
        b = str(t.get("body", ""))
        if not (BODY[0] <= len(b) <= BODY[1]):
            errs.append(f"{tag}: 本文が {len(b)} 字です。{BODY[0]}〜{BODY[1]} 字にしてください")
        if not re.match(r"^https://[^\s/]+\.[^\s/]+/\S*$", str(t.get("url", ""))):
            errs.append(f"{tag}: URL は https:// で始まる1つのページの住所にしてください")
        key = re.sub(r"\s", "", b)
        if key in seen_body:
            errs.append(f"{tag}: {seen_body[key]} と同じ文です")
        seen_body.setdefault(key, tag)
        n = byid.get(t.get("id"))
        if not n:
            errs.append(f"{tag}: id が graph.json にいません")
        elif n.get("name") != t.get("name"):
            errs.append(f"{tag}: 名前が graph.json（{n.get('name')}）と違います")
        elif t.get("edition") == "jp" and not n.get("jp"):
            errs.append(f"{tag}: 日本の学校の話ですが、{n.get('name')} は日本の学校の人ではありません")
        per_person[t.get("id")] += 1
        per_target[t.get("target")] += 1
        used_items.add(t.get("item"))
        ed_target[t.get("edition")].add(t.get("target"))
    if len(d.get("trivia", [])) < MIN_ALL:
        errs.append(f"トリビアが {len(d.get('trivia', []))} 個です。{MIN_ALL} 個以上にしてください")
    for pid, k in per_person.items():
        if k > PER_PERSON:
            errs.append(f"{byid.get(pid, {}).get('name', pid)}: {k} 個あります。同じ人は {PER_PERSON} つまでです")
    for tid, x in targets.items():
        if per_target[tid] < MIN_TARGET:
            errs.append(f"使い先「{x['name']}」の話が {per_target[tid]} 個です。{MIN_TARGET} 個以上にしてください")
    for iid, x in items.items():
        if iid not in used_items:
            errs.append(f"アイテム「{x['name']}」に使い道（話）がありません")
    rooms_with_use = {targets[t]["scene"].split(":")[1] for t in targets if targets[t]["scene"].startswith("classroom:") and per_target[t]}
    for r in ROOMS:
        if r not in rooms_with_use:
            errs.append(f"{r} の教室に、アイテムを使える場所がありません")
    if not ed_target["jp"]:
        errs.append("日本の学校の話（edition: jp）がありません")
    return errs


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--check", action="store_true", help="trivia.json を確かめる")
    ap.add_argument("--file", default=str(TRIVIA))
    a = ap.parse_args(argv)
    if not a.check:
        ap.print_help()
        return 0
    d = json.loads(Path(a.file).read_text(encoding="utf-8"))
    nodes = read_graph(GRAPH)["nodes"]
    errs = check(d, nodes, SCHOOL.read_text(encoding="utf-8"))
    for e in errs:
        print(f"✗ {e}")
    print(f"アイテム {len(d['items'])} 種類、使い先 {len(d['targets'])} か所、トリビア {len(d['trivia'])} 個、直すところ {len(errs)}")
    return 1 if errs else 0


if __name__ == "__main__":
    sys.exit(main())
