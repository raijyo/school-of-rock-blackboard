"""謎解き（指示書 042）の答えと条件を、黒板のデータ（graph.json）と照らして確かめる。

  python scripts/mystery.py --check

確かめること: 番号の鍵の年が黒板の年と同じ、5つの額の順番が1通りだけ、3組に共通する人が1人だけ、
1685 年の人にバッハがいて、4文字の名前を音で書けるのはその人だけ、出てくる人がみな graph.json にいる、文書は100字まで。
指示書 061: ヒントは2段で答え（番号・並び・名前）を書かない。アイテムの一言と日誌 1 に、使う場所や探す場所を書かない。
どの謎にも、ノートに書かれる手掛かり（clues）が1つ以上あり、その中に答えにつながる言葉がある。
答えが2つになったら、ここで止まる（画面では当てはまるものを全部正解にする）。
指示書 063: 校長室の principal.json も確かめる。肖像画の言葉は出典（名前と https の URL）と原文が要り、原文は2文まで。
校長の言葉（thanks と lines）は1つの吹き出しが2文まで、「まちがい」「正解」を言わない。肖像画の人は graph.json にいる。
指示書 065: 第2章の mystery2.json も確かめる。カセットの4人の年が全部違い順が答えと合う、3組の全部から教わった人が1人だけ、
配電盤の6本は5本が正しい向きだけ・1本が逆向きだけに線がある、放送の2人の間に道があり間が決めた人数以下。
指示書 074: 校長室の話 principal_stories.json も確かめる。必要な欄がある、id が重ならない、place と moods が決まった言葉だけ、
artist_id が空でなければ黒板にいる、1つの吹き出しが90字以内。
"""
import argparse
import itertools
import json
import re
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from ids import read_graph  # noqa: E402  graph_more.json も足して読む（指示書 077）

ROOT = Path(__file__).resolve().parent.parent
MYSTERY = ROOT / "docs" / "data" / "mystery.json"
GRAPH = ROOT / "docs" / "data" / "graph.json"
PRINCIPAL = ROOT / "docs" / "data" / "principal.json"
PRINCIPAL_TALK = ROOT / "docs" / "data" / "principal_talk.json"
QUOTES = ROOT / "docs" / "data" / "quotes.json"
MYSTERY2 = ROOT / "docs" / "data" / "mystery2.json"
STORIES = ROOT / "docs" / "data" / "principal_stories.json"
ROOM_PLACES = ("window", "guitar", "epiano", "organ", "shelf")  # 校長室の居場所（指示書 074）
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


def check_talk(t, quotes):
    """校長の長い話と名言の解説（指示書 071）を確かめる。名言の text が quotes.json にあるか、
    空の文がないか、1つの吹き出しが100字まで・4文まで、「間違い」「正解」と言っていないか"""
    errs = []
    texts = {q.get("text") for q in quotes}
    said = []
    for part, v in (t.get("hello") or {}).items():
        for x in v:
            said.append((f"あいさつ {part}", x))
    for x in t.get("after") or []:
        said.append(("選んだあと", x))
    for c in t.get("chats") or []:
        if not c.get("lines"):
            errs.append(f"話 {c.get('id')}: 文がありません")
        for x in c.get("lines") or []:
            said.append((f"話 {c.get('id')}", x))
    for i, c in enumerate(t.get("comments") or []):
        who = c.get("artist_id") or f"{i + 1}つ目"
        if c.get("text") not in texts:
            errs.append(f"名言の解説 {who}: text が quotes.json の名言と同じではありません")
        if not c.get("say"):
            errs.append(f"名言の解説 {who}: 解説（say）がありません")
        for x in c.get("say") or []:
            said.append((f"名言の解説 {who}", x))
    for where, x in said:
        if not isinstance(x, str) or not x.strip():
            errs.append(f"{where}: 空の文があります")
            continue
        if len(x) > 100:
            errs.append(f"{where}: 1つの吹き出しは100字まで「{x[:20]}…」")
        if sentences_ja(x) > 4:
            errs.append(f"{where}: 1つの吹き出しは4文まで「{x[:20]}…」")
        for w in ("まちがい", "間違い", "正解"):
            if w in x:
                errs.append(f"{where}: 「{w}」と言わない「{x[:20]}…」")
    return errs


def shortest_between(E, a, b, limit=40):
    """a から b へ、影響の線の向きにたどったときの、間にいる人の数（つながらなければ None）"""
    out = {}
    for x, y in E:
        out.setdefault(x, []).append(y)
    seen, front, k = {a}, [a], 0
    while front and k <= limit:
        nxt = []
        for x in front:
            for y in out.get(x, ()):
                if y == b:
                    return k
                if y not in seen:
                    seen.add(y)
                    nxt.append(y)
        front, k = nxt, k + 1
    return None


def check_mystery2(d, g):
    """謎解き 第2章（指示書 065）の答えと条件"""
    errs = []
    nodes = g["nodes"]
    byid = {n["id"]: n for n in nodes}
    E = influence(g)
    P = d["puzzles"]
    items = {x["id"]: x for x in d["items"]}

    def need(i, where):
        if i not in byid:
            errs.append(f"第2章 {where}: {i} が graph.json にいません")
            return None
        return byid[i]

    # 謎1: カセットの4人の生まれた年が全部違い、先に生まれた順に裏の数字を並べると答えになる
    ph = P["phone"]
    tapes = [items[t] for t in ph["tapes"]]
    years = []
    for t in tapes:
        n = need(t["person"], t["id"])
        years.append((n or {}).get("year"))
    if None in years or len(set(years)) != len(years):
        errs.append(f"第2章 電話: カセットの人の年がそろっていないか、同じ年がある（{years}）")
    else:
        order = "".join(t["back"] for _, t in sorted(zip(years, tapes), key=lambda x: x[0]))
        if order != ph["answer"]:
            errs.append("第2章 電話: 生まれた順に裏の数字を並べたものが答えと違う")
    if len({t["back"] for t in tapes}) != len(tapes):
        errs.append("第2章 電話: 裏の数字に同じものがある")
    if len({t["spot"] for t in tapes}) != len(tapes):
        errs.append("第2章 電話: カセットの置き場所が重なっている")
    # 謎2: 3組の全部から教わった人が1人だけ
    lk = P["locker"]
    for t in lk["three"]:
        need(t, "ロッカーの3組")
    who = [n["id"] for n in nodes if all((t, n["id"]) in E for t in lk["three"])]
    if who != [lk["answer"]]:
        errs.append(f"第2章 ロッカー: 3組の全部から教わった人が {len(who)} 人います（1人だけのはず。画面では全員を正解にする）")
    # 謎3: 6本のうち、5本が正しい向きだけに線があり、1本が逆向きだけに線がある
    pn = P["panel"]
    rev = []
    for i, (a, b) in enumerate(pn["wires"]):
        need(a, f"配電盤 {i + 1}")
        need(b, f"配電盤 {i + 1}")
        fwd, back = (a, b) in E, (b, a) in E
        if fwd and back:
            errs.append(f"第2章 配電盤 {i + 1}: 両向きに線がある")
        elif not fwd and not back:
            errs.append(f"第2章 配電盤 {i + 1}: どちら向きにも線がない")
        elif back:
            rev.append(i)
    if rev != [pn["answer"]]:
        errs.append(f"第2章 配電盤: 逆向きの線が {len(rev)} 本（1本だけのはず）")
    # 最後: 2人の間に道があり、間が決めた人数以下
    bc = P["broadcast"]
    need(bc["left"], "放送の左の端")
    need(bc["right"], "放送の右の端")
    k = shortest_between(E, bc["left"], bc["right"])
    if k is None:
        errs.append("第2章 放送: 左の端から右の端へ、黒板の線でつながらない")
    elif k > bc["max_between"]:
        errs.append(f"第2章 放送: いちばん短い道でも間が {k} 人（{bc['max_between']} 人まで）")
    # 文書は100字まで。ヒントは2段で、答えの言葉を書かない
    for i, x in d["docs"].items():
        if len(x["text"]) > 100:
            errs.append(f"第2章 文書 {i}: {len(x['text'])} 字（100字まで）")
    ans = {"phone": [ph["answer"]], "locker": [], "panel": []}
    for i in [lk["answer"]]:
        n = byid.get(i, {})
        ans["locker"] += [s for s in (n.get("name"), n.get("ja")) if s]
    for pid, P1 in P.items():
        if len(P1.get("hints", [])) != 2:
            errs.append(f"第2章 {pid}: ヒントは2段")
        for h in P1.get("hints", []):
            for w in ans.get(pid, []):
                if w and w in h:
                    errs.append(f"第2章 {pid}: ヒントに答えが書いてある")
    return errs


def check_stories(s, g=None, moods=None):
    """校長室の話とおすすめアルバム（指示書 074）の形を確かめる"""
    errs = []
    ids = set()
    if g:
        for n in g.get("nodes", []):
            ids.add(n.get("id"))
            ids.update(n.get("alt") or [])
    moods = set(moods or [])
    said = []
    h = s.get("hello")
    if not isinstance(h, dict):
        errs.append("hello がありません")
        h = {}
    for k in ("first", "again", "bridge", "end"):
        if not isinstance(h.get(k), list) or not h.get(k):
            errs.append(f"hello.{k} がありません（文の並び）")
        for x in h.get(k) or []:
            said.append((f"hello.{k}", x))
    for k in ("mood_ask", "mood_skip"):
        if not isinstance(h.get(k), str) or not h.get(k):
            errs.append(f"hello.{k} がありません（1つの文）")
        else:
            said.append((f"hello.{k}", h[k]))
    ms = h.get("mood_say")
    if not isinstance(ms, dict) or not ms:
        errs.append("hello.mood_say がありません（気分ごとの文）")
        ms = {}
    for k, x in ms.items():
        if moods and k not in moods:
            errs.append(f"hello.mood_say: 「{k}」は principal.json の moods にない気分です")
        said.append((f"hello.mood_say.{k}", x))
    talks = s.get("talks")
    if not isinstance(talks, list) or not talks:
        errs.append("talks がありません")
        talks = []
    seen = set()
    for i, t in enumerate(talks):
        tid = t.get("id") if isinstance(t, dict) else None
        where = f"話 {tid or f'{i + 1}つ目'}"
        if not isinstance(t, dict):
            errs.append(f"{where}: 形が違います")
            continue
        for k in ("id", "title", "place", "lines"):
            if not t.get(k):
                errs.append(f"{where}: {k} がありません")
        if tid in seen:
            errs.append(f"{where}: id が重なっています")
        seen.add(tid)
        if t.get("place") and t["place"] not in ROOM_PLACES:
            errs.append(f"{where}: place「{t['place']}」は決まった言葉（{' / '.join(ROOM_PLACES)}）ではありません")
        for x in t.get("lines") or []:
            said.append((where, x))
        for j, a in enumerate(t.get("albums") or []):
            aw = f"{where} のアルバム {a.get('title') or j + 1}"
            for k in ("artist", "ja", "title", "year", "moods", "say"):
                if not a.get(k):
                    errs.append(f"{aw}: {k} がありません")
            if "artist_id" not in a:
                errs.append(f"{aw}: artist_id の欄がありません（黒板にいない人は空にする）")
            elif a.get("artist_id") and g and a["artist_id"] not in ids:
                errs.append(f"{aw}: artist_id が graph.json にいません")
            if a.get("year") and not isinstance(a["year"], int):
                errs.append(f"{aw}: year は数で書きます")
            for m in a.get("moods") or []:
                if moods and m not in moods:
                    errs.append(f"{aw}: 気分「{m}」は principal.json の moods にありません")
            for x in [a["say"]] if isinstance(a.get("say"), str) else a.get("say") or []:
                said.append((aw, x))
    for where, x in said:
        if not isinstance(x, str) or not x.strip():
            errs.append(f"{where}: 空の文があります")
        elif len(x) > 90:
            errs.append(f"{where}: 1つの吹き出しは90字まで（{len(x)}字）「{x[:20]}…」")
    return errs


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--check", action="store_true", help="mystery.json を graph.json と照らす")
    a = ap.parse_args(argv)
    if not a.check:
        ap.print_help()
        return 0
    d = json.loads(MYSTERY.read_text(encoding="utf-8"))
    g = read_graph(GRAPH)
    errs = check(d, g)
    if PRINCIPAL.exists():
        errs += check_principal(json.loads(PRINCIPAL.read_text(encoding="utf-8")), g)
    if PRINCIPAL_TALK.exists():
        q = json.loads(QUOTES.read_text(encoding="utf-8")) if QUOTES.exists() else []
        errs += check_talk(json.loads(PRINCIPAL_TALK.read_text(encoding="utf-8")), q if isinstance(q, list) else q.get("quotes", []))
    if STORIES.exists():
        pm = json.loads(PRINCIPAL.read_text(encoding="utf-8")).get("moods") if PRINCIPAL.exists() else None
        errs += check_stories(json.loads(STORIES.read_text(encoding="utf-8")), g, pm)
    if MYSTERY2.exists():
        errs += check_mystery2(json.loads(MYSTERY2.read_text(encoding="utf-8")), g)
    for e in errs:
        print(f"✗ {e}")
    print(f"謎 {len(d['puzzles'])} つ、文書 {len(d['docs'])} 枚、直すところ {len(errs)}")
    return 1 if errs else 0


if __name__ == "__main__":
    sys.exit(main())
