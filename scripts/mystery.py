"""謎解き（指示書 042）の答えと条件を、黒板のデータ（graph.json）と照らして確かめる。

  python scripts/mystery.py --check

確かめること: 番号の鍵の年が黒板の年と同じ、5つの額の順番が1通りだけ、3組に共通する人が1人だけ、
1685 年の人にバッハがいて、4文字の名前を音で書けるのはその人だけ、出てくる人がみな graph.json にいる、文書は100字まで。
指示書 061: ヒントは2段で答え（番号・並び・名前）を書かない。アイテムの一言と日誌 1 に、使う場所や探す場所を書かない。
どの謎にも、ノートに書かれる手掛かり（clues）が1つ以上あり、その中に答えにつながる言葉がある。
答えが2つになったら、ここで止まる（画面では当てはまるものを全部正解にする）。
指示書 063: 校長室の principal.json も確かめる。肖像画の言葉は出典（名前と https の URL）と原文が要り、原文は2文まで。
校長の言葉（thanks と lines）は1つの吹き出しが2文まで、「まちがい」「正解」を言わない。肖像画の人は graph.json にいる。
"""
import argparse
import itertools
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MYSTERY = ROOT / "docs" / "data" / "mystery.json"
GRAPH = ROOT / "docs" / "data" / "graph.json"
PRINCIPAL = ROOT / "docs" / "data" / "principal.json"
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
        if len(p.get("hints", [])) != 2:
            errs.append(f"{k}: ヒントは2段です（1段目は考え方、2段目は黒板のどこを見るか）")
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
    errs += check_guidance(d, byid)
    return errs


# 案内の減らし方（指示書 061）
PLACES = ("教室", "音楽室", "職員室", "廊下", "校長室", "扉", "引き出し", "額の壁", "箱")


def answers(d, byid):
    """謎ごとの答えの言葉（ヒントに書いてはいけないもの）"""
    P = d["puzzles"]
    out = {"box": ["".join(NOTE.get(x, "?") for x in P["box"]["answer"]), "・".join(NOTE.get(x, "?") for x in P["box"]["answer"]), "バッハ"],
           "lock": [P["lock"]["answer"]], "name": [], "frames": []}
    for i in [P["name"]["answer"]]:
        n = byid.get(i, {})
        out["name"] += [s for s in (n.get("name"), n.get("ja")) if s]
    for i in P["frames"]["order"]:
        n = byid.get(i, {})
        out["frames"] += [s for s in (n.get("name"), n.get("ja")) if s]
    return out


def check_guidance(d, byid):
    errs = []
    P = d["puzzles"]
    ans = answers(d, byid)
    for k, p in P.items():
        for i, h in enumerate(p.get("hints", []), start=1):
            bad = [a for a in ans[k] if a and a in h]
            # 額は、名前を1つ出すだけなら並び順にならないので、2つ以上を答えとみなす
            if (k == "frames" and len(bad) >= 2) or (k != "frames" and bad):
                errs.append(f"{k}: ヒント{i} に答え {bad} が書いてあります")
        clues = p.get("clues") or []
        if not clues:
            errs.append(f"{k}: ノートに書かれる手掛かり（clues）がありません")
        for c in clues:
            if c.startswith("back:"):
                if c != "back:box" or not P["box"].get("back"):
                    errs.append(f"{k}: 手掛かり {c} の文がありません")
            elif c not in d["docs"]:
                errs.append(f"{k}: 手掛かり {c} が docs にありません")
    for x in d["items"]:
        hit = [w for w in PLACES if w in x.get("hint", "")]
        if hit:
            errs.append(f"アイテム {x['id']}: 一言に場所 {hit} が書いてあります（見た目だけにする）")
    diary = d["docs"].get("diary1", {}).get("text", "")
    for w in ("音楽室", "職員室", "額の壁", "引き出し", "箱"):
        if w in diary:
            errs.append(f"日誌 1: 場所「{w}」を名指ししています")
    # 手掛かりの中に、答えにつながる言葉があるか（手掛かりだけで解ける）
    text = lambda ids: " ".join(P["box"]["back"] if c == "back:box" else d["docs"][c]["text"] for c in ids if c == "back:box" or c in d["docs"])
    need = {"box": ["ドイツ", str(P["box"]["year"])], "lock": ["ジャズの先生", "生まれた年"], "frames": ["教えた者から、教わった者へ"],
            "name": [byid.get(i, {}).get("ja") or byid.get(i, {}).get("name", "") for i in P["name"]["three"]]}
    for k, words in need.items():
        t = text(P[k].get("clues") or [])
        miss = [w for w in words if w and w not in t]
        if miss:
            errs.append(f"{k}: 手掛かりの文に、答えにつながる言葉 {miss} がありません")
    for k, doc in d["docs"].items():
        if not doc.get("where"):
            errs.append(f"文書 {k}: 見つけた場所（where）がありません（ノートに書く）")
    return errs


def sentences_ja(t):
    return len([x for x in re.split(r"[。！？!?]", t) if x.strip()])


def sentences_en(t):
    return len([x for x in re.split(r"(?<=[.!?])['\"’”]?\s+", t.strip()) if x.strip()])


def check_principal(p, g=None):
    """校長室（指示書 063）の言葉を確かめる。直すところを文の並びで返す"""
    errs = []
    byid = {n["id"] for n in (g or {}).get("nodes", [])}
    thanks = p.get("thanks") or []
    if not thanks:
        errs.append("校長のお礼（thanks）がありません")
    said = [("お礼", t) for t in thanks]
    for k, v in (p.get("lines") or {}).items():
        for t in (v.values() if isinstance(v, dict) else [v]):
            said.append((f"問いかけ {k}", t))
    for where, t in said:
        if sentences_ja(t) > 2:
            errs.append(f"{where}: 1つの吹き出しは2文まで「{t}」")
        for w in ("まちがい", "間違い", "正解"):
            if w in t:
                errs.append(f"{where}: 「{w}」と言わない「{t}」")
    for i, q in enumerate(p.get("portraits") or []):
        who = q.get("id") or f"{i + 1}人目"
        src = q.get("src") or {}
        if not q.get("ja") or not q.get("en"):
            errs.append(f"肖像画 {who}: 言葉（ja）と原文（en）が要ります")
        if not src.get("name") or not str(src.get("url", "")).startswith("https://"):
            errs.append(f"肖像画 {who}: 出典（名前と https の URL）がありません")
        if q.get("en") and sentences_en(q["en"]) > 2:
            errs.append(f"肖像画 {who}: 原文は2文までの短い引用にする")
        if g is not None and q.get("id") not in byid:
            errs.append(f"肖像画 {who}: graph.json にいません")
        v = q.get("video")
        if v is not None and not str(v.get("url", "")).startswith("https://"):
            errs.append(f"肖像画 {who}: 動画の URL が https ではありません")
        if q.get("talk") is not None and not all(isinstance(x, str) and x for x in q["talk"]):
            errs.append(f"肖像画 {who}: あらすじ（talk）は文の並びにする")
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
    if PRINCIPAL.exists():
        errs += check_principal(json.loads(PRINCIPAL.read_text(encoding="utf-8")), g)
    for e in errs:
        print(f"✗ {e}")
    print(f"謎 {len(d['puzzles'])} つ、文書 {len(d['docs'])} 枚、直すところ {len(errs)}")
    return 1 if errs else 0


if __name__ == "__main__":
    sys.exit(main())
