"""謎解き（指示書 042）の答えと条件を、黒板のデータ（graph.json）と照らして確かめる。

  python scripts/mystery.py --check

確かめること: 番号の鍵の年が黒板の年と同じ、5つの額の順番が1通りだけ、3組に共通する人が1人だけ、
1685 年の人にバッハがいて、4文字の名前を音で書けるのはその人だけ、出てくる人がみな graph.json にいる、文書は100字まで。
答えが2つになったら、ここで止まる（画面では当てはまるものを全部正解にする）。
"""
import argparse
import itertools
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MYSTERY = ROOT / "docs" / "data" / "mystery.json"
GRAPH = ROOT / "docs" / "data" / "graph.json"
NOTE = {"A": "A", "Bb": "B", "C": "C", "D": "D", "E": "E", "F": "F", "G": "G", "H": "H"}
GERMAN = set("ABCDEFGH")


def influence(g):
    """影響の線（教えた人 → 教わった人）を id の組で返す"""
    kinds = g.get("edge_types") or ["influence"]
    k = kinds.index("influence") if "influence" in kinds else 0
    nodes = g["nodes"]
    return {(nodes[e[0]]["id"], nodes[e[1]]["id"]) for e in g["edges"] if (e[2] if len(e) > 2 else 0) == k}


def frame_orders(ids, E):
    return [list(p) for p in itertools.permutations(ids) if all((p[i], p[i + 1]) in E for i in range(len(p) - 1))]


def common_influencers(three, E, nodes):
    return [n["id"] for n in nodes if all((n["id"], t) in E for t in three)]


def check(d, g):
    errs = []
    nodes = g["nodes"]
    byid = {n["id"]: n for n in nodes}
    E = influence(g)
    P = d["puzzles"]
    items = {x["id"] for x in d["items"]}

    def need(i, where):
        if i not in byid:
            errs.append(f"{where}: {i} が graph.json にいません")
            return None
        return byid[i]

    pid = d.get("principal", {}).get("id", "")
    if pid:
        need(pid, "校長")
    # 謎1: 1685 年、4文字、音で書ける名前
    box = P["box"]
    bach = need(box["person"], "箱の人")
    same = [n for n in nodes if n.get("year") == box["year"]]
    if bach and bach not in same:
        errs.append(f"箱: {bach['name']} の年が {box['year']} ではありません（{bach.get('year')}）")
    spell = "".join(NOTE.get(x, "?") for x in box["answer"])
    four = [n for n in same if (lambda s: len(s) == 4 and set(s) <= GERMAN)(n["name"].split()[-1].upper())]
    if [n["id"] for n in four] != [box["person"]]:
        errs.append(f"箱: {box['year']} 年の人で4文字を音で書ける名前が {[n['name'] for n in four]} です（1人だけのはず）")
    if bach and bach["name"].split()[-1].upper() != spell:
        errs.append(f"箱: 答えの音 {box['answer']} が名前 {bach['name']} と合いません")
    # 謎2: 黒板の年
    lock = P["lock"]
    arm = need(lock["person"], "引き出しの人")
    if arm and str(arm.get("year")) != lock["answer"]:
        errs.append(f"引き出し: 黒板の年は {arm.get('year')} で、答え {lock['answer']} と違います")
    if lock.get("trap") == lock["answer"]:
        errs.append("引き出し: わなの番号と答えが同じです")
    # 謎3: 5つの額の順番
    fr = P["frames"]
    for i in fr["order"]:
        need(i, "額")
    orders = frame_orders(fr["order"], E)
    if orders != [fr["order"]]:
        errs.append(f"額: 線でつながる順番が {len(orders)} 通りあります（1通りだけのはず）: {[[byid[x]['name'] for x in o] for o in orders]}")
    if sorted(fr["start"]) != sorted(fr["order"]) or fr["start"] == fr["order"]:
        errs.append("額: 初めの並びは、答えと同じ5つで、答えとは違う順にしてください")
    for i, it in fr["missing"].items():
        if i not in fr["order"] or it not in items:
            errs.append(f"額: 足りない額 {i} / {it} が合いません")
    # 最後: 3組に共通する人
    nm = P["name"]
    for i in nm["three"]:
        need(i, "3組")
    com = common_influencers(nm["three"], E, nodes)
    if com != [nm["answer"]]:
        errs.append(f"名前: 3組に共通する人が {[byid[x]['name'] for x in com]} です（{byid.get(nm['answer'], {}).get('name')} の1人だけのはず）")
    # ごほうびとデータ
    for k, p in P.items():
        if len(p.get("hints", [])) != 3:
            errs.append(f"{k}: ヒントは3段です")
        if p.get("reward") and p["reward"] not in items:
            errs.append(f"{k}: ごほうび {p['reward']} が items にありません")
    for c in d.get("combine", []):
        for x in (c["a"], c["b"], c["make"]):
            if x not in items:
                errs.append(f"組み合わせ: {x} が items にありません")
    for k, doc in d["docs"].items():
        if len(doc["text"]) > 100:
            errs.append(f"文書 {k}: {len(doc['text'])} 字です。100字までにしてください")
        if doc.get("kind") == "事実" and doc.get("src") not in d["sources"]:
            errs.append(f"文書 {k}: 事実の文書に出典がありません")
    if len(d.get("golden", [])) != 27:
        errs.append(f"ゴールデンレコードの音楽が {len(d.get('golden', []))} 曲です（NASA の一覧は27曲）")
    for t in d.get("golden", []):
        for i in t.get("ids", []):
            need(i, f"ゴールデンレコード {t['n']}")
    for x in d["items"]:
        if x.get("doc") and x["doc"] not in d["docs"]:
            errs.append(f"アイテム {x['id']}: 文書 {x['doc']} がありません")
    return errs


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--check", action="store_true", help="mystery.json を graph.json と照らす")
    a = ap.parse_args(argv)
    if not a.check:
        ap.print_help()
        return 0
    d = json.loads(MYSTERY.read_text(encoding="utf-8"))
    g = json.loads(GRAPH.read_text(encoding="utf-8"))
    errs = check(d, g)
    for e in errs:
        print(f"✗ {e}")
    print(f"謎 {len(d['puzzles'])} つ、文書 {len(d['docs'])} 枚、直すところ {len(errs)}")
    return 1 if errs else 0


if __name__ == "__main__":
    sys.exit(main())
