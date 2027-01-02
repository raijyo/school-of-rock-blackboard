#!/usr/bin/env python3
"""アーティストの写真（Wikimedia Commons）を小さな正方形にして、まとめた画像（スプライト）を作る。

  入力: data/raw/wikidata.json（写真のファイル名）, docs/data/graph.json（載せる人）,
        data/external/photos/*.csv（Wikidata に写真がない人の補い。Genspark などで調べたもの）
  キャッシュ: data/thumbs/<QID>.jpg（一度取った写真は取り直さない）
  出力: docs/img/faces-<n>-<中身の印>.jpg, docs/img/room-<学校>-<教室>-<中身の印>.jpg,
        docs/data/faces.json, docs/data/faces_credits.json（写真の出典）
  場所の記録: data/faces_slots.json（だれが何枚目の何番目か。毎日の更新で動かさないため。指示書 132）

画面側は1枚の大きな画像から切り出して使う（ファイル数を少なく、読み込みを速くするため）。
Pillow が必要: pip install pillow
"""
from __future__ import annotations

import csv
import hashlib
import io
import json
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
from pathlib import Path

from PIL import Image, ImageOps
sys.path.insert(0, str(Path(__file__).resolve().parent))
from ids import read_graph  # noqa: E402  graph_more.json も足して読む（指示書 077）

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "data" / "thumbs"
GRAPH = ROOT / "docs" / "data" / "graph.json"
OUT_IMG = ROOT / "docs" / "img"
OUT_JSON = ROOT / "docs" / "data" / "faces.json"
OUT_CREDITS = ROOT / "docs" / "data" / "faces_credits.json"
SLOTS = ROOT / "data" / "faces_slots.json"
QUALITY = 80
USER_AGENT = "school-of-rock-blackboard/0.1 (https://github.com/raijyo/school-of-rock-blackboard)"
TILE = 96
COLS = 16
ROWS = 8  # 1枚に 16×8 = 128 人（指示書 073: 黒板を開いたときに読むシートを少なくするため、256 人から半分にした）
ROOM_SEATS = 24  # 教室ごとの小さなまとまり（指示書 088）に入れる、席に座りうる人の数（画面の席は19まで。決め方が少しずれても入るよう多めに）
ROOM_PEEK = 16  # 同じく、廊下の窓からのぞく顔の数（画面は40人から選ぶ。入っていない人は今までの大きなまとまりから出す）
HEAD = 12  # 1枚目から先に、教室ごとに知名度の高い人をこの数ずつ（廊下の窓と、黒板を開いて最初に見える人）
MAX_DOWNLOADS = 3000


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def fetch_thumb(filename: str) -> Image.Image:
    url = ("https://commons.wikimedia.org/wiki/Special:FilePath/"
           + urllib.parse.quote(filename.replace(" ", "_")) + f"?width={TILE * 2}")
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = r.read()
    im = Image.open(io.BytesIO(data))
    im = ImageOps.exif_transpose(im).convert("RGB")
    # 顔は上のほうにあることが多いので、縦長の写真は上寄りで正方形に切る
    w, h = im.size
    side = min(w, h)
    left = (w - side) // 2
    top = int((h - side) * 0.15) if h > w else (h - side) // 2
    im = im.crop((left, top, left + side, top + side)).resize((TILE, TILE), Image.LANCZOS)
    return im


PHOTOS = ROOT / "data" / "external" / "photos"


def norm(name: str) -> str:  # build.py と同じ名前の突き合わせ方
    s = unicodedata.normalize("NFKC", name or "").lower().strip()
    s = re.sub(r"^the\s+", "", s)
    s = s.replace("&", "and")
    return re.sub(r"[\s\-‐・･.'’!,]", "", s)


def commons_name(value: str) -> str | None:
    """Commons のファイル名を取り出す。ファイル名そのもの・File: ページの URL・upload.wikimedia.org の URL のどれでもよい。
    Commons 以外の URL は、使ってよい写真か確かめられないので使わない。"""
    v = (value or "").strip()
    if not v:
        return None
    if v.startswith("http"):
        u = urllib.parse.urlparse(v)
        parts = [urllib.parse.unquote(x) for x in u.path.split("/") if x]
        if u.netloc.endswith("commons.wikimedia.org") and parts:
            name = parts[-1]
        elif u.netloc == "upload.wikimedia.org" and "commons" in parts:
            # /wikipedia/commons/a/ab/Name.jpg または /wikipedia/commons/thumb/a/ab/Name.jpg/220px-Name.jpg
            i = parts.index("commons")
            name = parts[i + 4] if len(parts) > i + 4 and parts[i + 1] == "thumb" else parts[-1]
        else:
            return None
    else:
        name = v
    name = re.sub(r"^(File|ファイル|Image):", "", name).replace("_", " ").strip()
    return name or None


def read_extra_photos():
    """data/external/photos/*.csv（列: artist, commons_file）→ {正規化した名前: ファイル名}"""
    extra = {}
    for path in sorted(PHOTOS.glob("*.csv")) if PHOTOS.exists() else []:
        if path.name.startswith("_"):
            continue
        with path.open(encoding="utf-8-sig", newline="") as f:
            for i, r in enumerate(csv.DictReader(f), start=2):
                r = {(k or "").strip(): (v or "").strip() for k, v in r.items()}
                name = commons_name(r.get("commons_file", ""))
                if not r.get("artist") or not name:
                    log(f"  [photos] {path.name}:{i} artist と Commons のファイル名が必要です（{r.get('commons_file')}）")
                    continue
                extra[norm(r["artist"])] = name
    log(f"extra photos: {len(extra)}")
    return extra


def sheet_order(faces, graph):
    """シートに並べる順（指示書 073）。まず教室ごとに知名度の高い HEAD 人ずつ、そのあとは教室ごとに年の順。
    黒板を開いたときに見える人が、少ない枚数のシートに集まる"""
    by = {n["id"]: n for n in graph["nodes"]}
    order = {r["id"]: i for i, r in enumerate(graph.get("rooms", []))}
    # 音楽室だけの人（music_only）は教室の黒板に出ないので、教室の人のシートに混ぜず、最後にまとめる
    room = lambda nid: "~" if (by.get(nid) or {}).get("music_only") else ((by.get(nid) or {}).get("rooms") or ["~"])[0]
    pop = lambda nid: -((by.get(nid) or {}).get("pop") or 0)
    pos = {f[0]: i for i, f in enumerate(faces)}
    since = lambda nid: (by.get(nid) or {}).get("since") or 9999
    # 黒板は年の順に並ぶので、教室の中は年の順（同じ年は知名度の順）。画面に見える人が、続きのシートに集まる
    key = lambda f: (order.get(room(f[0]), len(order)), since(f[0]), pop(f[0]), pos[f[0]])
    ranked = sorted(faces, key=key)
    head, seen = [], {}
    for f in sorted(ranked, key=lambda f: (pop(f[0]), pos[f[0]])):
        r = room(f[0])
        if r != "~" and seen.get(r, 0) < HEAD:
            seen[r] = seen.get(r, 0) + 1
            head.append(f)
    hs = {f[0] for f in head}
    head.sort(key=lambda f: (pop(f[0]), pos[f[0]]))
    return head + [f for f in ranked if f[0] not in hs]


def school_sets(graph):
    """世界の学校と日本の学校に出る人（docs/app.js の schools() と同じ決め方）と、学校ごとの線の数（deg）"""
    nodes = [n for n in graph["nodes"] if not n.get("music_only")]
    ids = [n["id"] for n in graph["nodes"]]
    edges = []
    for r in graph.get("edges", []):
        if isinstance(r, dict):
            s, t, extra = r.get("s"), r.get("t"), r
        else:
            s, t, extra = ids[r[0]], ids[r[1]], (r[6] if len(r) > 6 and isinstance(r[6], dict) else {})
        if extra.get("music_only"):
            continue
        edges.append((s, t))
    jp = {n["id"] for n in nodes if n.get("jp")}
    linked = {x for s, t in edges if s in jp and t in jp for x in (s, t)}
    sets = {"jp": {n["id"] for n in nodes if n.get("jp") and (not n.get("abroad") or n["id"] in linked or n.get("asked"))},
            "world": {n["id"] for n in nodes if not n.get("jp") or n.get("abroad")}}
    out = {}
    for ed, keep in sets.items():
        deg = {}
        for s, t in edges:
            if s in keep and t in keep:
                deg[s] = deg.get(s, 0) + 1
                deg[t] = deg.get(t, 0) + 1
        out[ed] = ([n for n in nodes if n["id"] in keep], deg)
    return out


def room_members(graph, have):
    """教室ごとの小さなまとまりに入れる人（指示書 088）。{"world|rock": [id, ...]}。
    先生（teachers.json）、席に座りうる人（docs/school.js の roomPeople と同じ順の上から）、廊下の窓からのぞく人（peekPick と同じ順の上から）"""
    import math
    tpath = ROOT / "docs" / "data" / "teachers.json"
    teachers = json.loads(tpath.read_text(encoding="utf-8")) if tpath.exists() else {}
    alias = {}
    for n in graph["nodes"]:
        for a in n.get("alt") or []:
            alias.setdefault(a, n["id"])
    out = {}
    for ed, (nodes, deg) in school_sets(graph).items():
        by = {n["id"]: n for n in nodes}
        score = lambda n: (n.get("pop") or 0) * math.log2(2 + deg.get(n["id"], 0))
        for r in graph.get("rooms", []):
            rid = r["id"]
            main = [n for n in nodes if (n.get("rooms") or [None])[0] == rid]
            seat = sorted([n for n in main if n.get("since")], key=lambda n: (0 if n["id"] in have else 1, -score(n)))
            t = (teachers.get(ed) or {}).get(rid)
            t = alias.get(t, t)
            # 先生は席に座らない（同じ人を2回入れない）
            ids = ([t] if t in by and t in have else []) + [n["id"] for n in seat if n["id"] in have and n["id"] != t][:ROOM_SEATS]
            withf = [n for n in main if n["id"] in have]
            solo = [n for n in withf if n.get("human") is True]
            peek = sorted(solo or withf, key=lambda n: -(n.get("pop") or 0))[:ROOM_PEEK]
            for n in peek:
                if n["id"] not in ids:
                    ids.append(n["id"])
            # 並びは名前の順にする（人気の数字が毎日少し動いても、同じ顔ぶれなら同じ絵になり、リポジトリが増えない）
            out[f"{ed}|{rid}"] = sorted(ids)
    return out


# ---- 場所を動かさない（指示書 132）
# 一度決めた人の場所（何枚目の何番目）は、次の更新でも動かさない。いなくなった人の所は空きにして、次に来た人に使う。
# 記録は data/faces_slots.json（毎日の更新が docs と同じコミットで保存する。送れなかった回は、main に残っている前の記録から作り直す）。
# 記録がないとき（最初の1回）は、今の faces.json の並び（人気の人を先の絵に集めた並び）をそのまま引き継ぐ。
# 絵の名前には中身の印を付ける。中身が同じ絵は同じ名前になり、書き直さず、スマホも読み直さない。
# 前の回の絵も1回分は残す（前の回の画面を開いたままの人が、新しい絵で別の人の顔を見ないように）。

def slot_key(x):
    return x if x is None else (x[0], x[1])


def load_slots(per_sheet):
    """前の場所 → (シートの一覧 [[(id, キャッシュ名) か None, ...], ...], どこから読んだか)"""
    try:
        rec = json.loads(SLOTS.read_text(encoding="utf-8"))
        if rec.get("v") == 1 and rec.get("per") == per_sheet and isinstance(rec.get("sheets"), list):
            return [[slot_key(x) for x in sh] for sh in rec["sheets"]], "記録"
    except Exception:  # noqa: BLE001  記録が読めなければ faces.json から
        pass
    try:
        old = json.loads(OUT_JSON.read_text(encoding="utf-8"))
        if old.get("cols", COLS) * old.get("rows", ROWS) != per_sheet:
            return None, "なし"
        sheets = [[] for _ in range(old.get("sheets", 0))]
        for nid, (sh, i) in old.get("faces", {}).items():
            while len(sheets) <= sh:
                sheets.append([])
            row = sheets[sh]
            while len(row) <= i:
                row.append(None)
            row[i] = (nid, None)  # 描いてあった写真は分からない（今もいる人は、下で今の写真にする）
        return sheets, "faces.json"
    except Exception:  # noqa: BLE001
        return None, "なし"


def assign_slots(faces, graph, per_sheet):
    """人を場所に置く。返すのは シートの一覧（描く物）と {id: [シート, 番号]}"""
    cur = {nid: q for nid, q, _ in faces}
    sheets, src = load_slots(per_sheet)
    if sheets is None:
        sheets = []
    placed = set()
    for sh in sheets:
        for i, x in enumerate(sh):
            if x is None:
                continue
            nid, q = x
            if nid in cur and nid not in placed:
                placed.add(nid)
                sh[i] = (nid, cur[nid])  # 写真が差し替わった人は、同じ場所で描き直す
            elif nid in placed or q is None:
                sh[i] = None  # 同じ人が2か所にいた・何が描いてあったか分からない空き
            # いなくなった人は、次の人が来るまで前の顔を描いたままにする（絵が変わらない）
    new = [f for f in sheet_order(faces, graph) if f[0] not in placed]
    holes = lambda sh: [i for i, x in enumerate(sh) if x is None or x[0] not in cur]
    def fill(s, items):
        sh = sheets[s]
        for i in holes(sh):
            if not items:
                return items
            f = items.pop(0)
            sh[i] = (f[0], f[1])
        while items and len(sh) < per_sheet:
            f = items.pop(0)
            sh.append((f[0], f[1]))
        return items
    if new:
        tail = len(sheets) - 1
        room = lambda s: len(holes(sheets[s])) + (per_sheet - len(sheets[s]) if s == tail else 0)
        # 変わる絵を少なくする: 最後の1枚か、空きのある1枚に全員入るならそこだけ。入らなければ最後の1枚と、新しい絵
        fit = [s for s in range(len(sheets)) if room(s) >= len(new)]
        if tail >= 0 and tail in fit:
            new = fill(tail, new)
        elif fit:
            new = fill(min(fit, key=lambda s: (room(s), s)), new)
        else:
            if tail >= 0:
                new = fill(tail, new)
            while new:
                sheets.append([])
                new = fill(len(sheets) - 1, new)
    index = {}
    for s, sh in enumerate(sheets):
        for i, x in enumerate(sh):
            if x is not None and cur.get(x[0]) == x[1]:
                index[x[0]] = [s, i]
    log(f"場所: 前の{src}から。新しく置いた人 {len([1 for f in faces if f[0] not in placed])}")
    return sheets, index


_sha = {}


def file_sha(q):
    if q not in _sha:
        p = CACHE / f"{q}.jpg"
        _sha[q] = hashlib.sha1(p.read_bytes()).hexdigest() if p.exists() else "-"
    return _sha[q]


def draw_sheet(prefix, qs):
    """qs（キャッシュ名か None）を並べた絵。名前は中身から決める。同じ名前の絵がもうあれば書き直さない。返すのはファイル名"""
    h = hashlib.sha1(f"{TILE},{COLS},{QUALITY}|".encode())
    for q in qs:
        h.update(f"{q or ''}:{file_sha(q) if q else ''};".encode())
    name = f"{prefix}-{h.hexdigest()[:10]}.jpg"
    out = OUT_IMG / name
    if not out.exists():
        rows = max(1, (len(qs) + COLS - 1) // COLS)
        sheet = Image.new("RGB", (COLS * TILE, rows * TILE), (35, 74, 54))
        for i, q in enumerate(qs):
            if q and (CACHE / f"{q}.jpg").exists():
                sheet.paste(Image.open(CACHE / f"{q}.jpg"), ((i % COLS) * TILE, (i // COLS) * TILE))
        sheet.save(out, "JPEG", quality=QUALITY)
    return name


def previous_names():
    """前の回の faces.json が使っていた絵の名前（前の形なら faces-<n>.jpg と room-*.jpg）"""
    try:
        old = json.loads(OUT_JSON.read_text(encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return set()
    if isinstance(old.get("names"), dict):
        return set(old["names"].values())
    return {f"faces-{i}.jpg" for i in range(old.get("sheets", 0))} | {f"room-{k.replace('|', '-')}.jpg" for k in old.get("rooms", {})}


def main():
    offline = "--offline" in sys.argv[1:]  # 写真を取りに行かず、キャッシュだけで作り直す
    wd = json.loads((ROOT / "data" / "raw" / "wikidata.json").read_text(encoding="utf-8")).get("artists", {})
    graph = read_graph(GRAPH)
    CACHE.mkdir(parents=True, exist_ok=True)
    OUT_IMG.mkdir(parents=True, exist_ok=True)

    extra = read_extra_photos()

    downloads = fails = 0
    faces = []  # (node id, キャッシュ名, file name)
    for n in graph["nodes"]:
        q = n.get("qid")
        image = wd.get(q, {}).get("image") if q else None
        key = q
        if not image:
            image = extra.get(norm(n.get("name") or "")) or extra.get(norm(n.get("ja") or ""))
            if not image:
                continue
            # 補いの写真はファイル名ごとにキャッシュする（あとで別の写真に差し替えられるように）
            key = "x-" + hashlib.sha1(image.encode()).hexdigest()[:16]
        path = CACHE / f"{key}.jpg"
        if not path.exists():
            if offline or downloads >= MAX_DOWNLOADS:
                continue
            downloads += 1
            try:
                fetch_thumb(image).save(path, "JPEG", quality=82)
            except Exception as e:  # noqa: BLE001
                fails += 1
                log(f"  skip {q} {image}: {e}")
                continue
            time.sleep(0.15)
        faces.append((n["id"], key, image))
    log(f"photos: {len(faces)} (downloaded {downloads}, failed {fails})")

    per_sheet = COLS * ROWS
    sheets, index = assign_slots(faces, graph, per_sheet)
    keys = {nid: q for nid, q, _ in faces}
    credits = {nid: image for nid, _, image in sorted(faces) if nid in index}  # 名前の順（並びで中身が変わらないように）
    keep = previous_names()
    names = {}
    for s, sh in enumerate(sheets):
        names[str(s)] = draw_sheet(f"faces-{s}", [x[1] if x else None for x in sh])
    # 教室ごとの小さなまとまり（指示書 088）: 教室に入ったときは、その教室の分だけを読む。同じ写真（キャッシュ）から作る
    rooms = room_members(graph, set(keys))
    for k, ids in rooms.items():
        names[f"r:{k.replace('|', '-')}"] = draw_sheet(f"room-{k.replace('|', '-')}", [keys[nid] for nid in ids])
    keep |= set(names.values())
    gone = 0
    for old in list(OUT_IMG.glob("faces-*.jpg")) + list(OUT_IMG.glob("room-*.jpg")):
        if old.name not in keep:
            old.unlink()
            gone += 1
    sizes = [(OUT_IMG / n).stat().st_size for n in names.values() if n.startswith("room-")]
    if sizes:
        log(f"=> {len(rooms)} room sheets, {min(sizes) // 1024}〜{max(sizes) // 1024}KB")
    log(f"=> 絵 {len(names)} 枚（前の回の絵で消したもの {gone}）")
    OUT_JSON.write_text(json.dumps({"tile": TILE, "cols": COLS, "rows": ROWS, "sheets": len(sheets),
                                    "faces": index, "rooms": rooms, "names": names}, ensure_ascii=False, separators=(",", ":")),
                        encoding="utf-8")
    SLOTS.write_text(json.dumps({"v": 1, "per": per_sheet, "sheets": [[list(x) if x else None for x in sh] for sh in sheets]},
                                ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    # 写真の出典（Commons のファイル名）は、写真を押したときに使うだけなので別のファイルに（指示書 073）
    OUT_CREDITS.write_text(json.dumps({"files": credits}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    log(f"=> {len(index)} faces in {len(sheets)} sheets")


if __name__ == "__main__":
    main()
