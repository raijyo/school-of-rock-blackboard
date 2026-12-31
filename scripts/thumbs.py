#!/usr/bin/env python3
"""アーティストの写真（Wikimedia Commons）を小さな正方形にして、まとめた画像（スプライト）を作る。

  入力: data/raw/wikidata.json（写真のファイル名）, docs/data/graph.json（載せる人）,
        data/external/photos/*.csv（Wikidata に写真がない人の補い。Genspark などで調べたもの）
  キャッシュ: data/thumbs/<QID>.jpg（一度取った写真は取り直さない）
  出力: docs/img/faces-<n>.jpg, docs/data/faces.json, docs/data/faces_credits.json（写真の出典）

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

    faces = sheet_order(faces, graph)
    per_sheet = COLS * ROWS
    for old in OUT_IMG.glob("faces-*.jpg"):
        old.unlink()
    index = {}
    credits = {}
    for s in range(0, len(faces), per_sheet):
        chunk = faces[s:s + per_sheet]
        rows = (len(chunk) + COLS - 1) // COLS
        sheet = Image.new("RGB", (COLS * TILE, rows * TILE), (35, 74, 54))
        for i, (nid, q, image) in enumerate(chunk):
            sheet.paste(Image.open(CACHE / f"{q}.jpg"), ((i % COLS) * TILE, (i // COLS) * TILE))
            index[nid] = [s // per_sheet, i]
            credits[nid] = image
        sheet.save(OUT_IMG / f"faces-{s // per_sheet}.jpg", "JPEG", quality=80)
    # 教室ごとの小さなまとまり（指示書 088）: 教室に入ったときは、その教室の分だけを読む。同じ写真（キャッシュ）から作る
    for old in OUT_IMG.glob("room-*.jpg"):
        old.unlink()
    keys = {nid: q for nid, q, _ in faces}
    rooms = room_members(graph, set(keys))
    room_sizes = []
    for k, ids in rooms.items():
        rows = max(1, (len(ids) + COLS - 1) // COLS)
        sheet = Image.new("RGB", (COLS * TILE, rows * TILE), (35, 74, 54))
        for i, nid in enumerate(ids):
            sheet.paste(Image.open(CACHE / f"{keys[nid]}.jpg"), ((i % COLS) * TILE, (i // COLS) * TILE))
        out = OUT_IMG / f"room-{k.replace('|', '-')}.jpg"
        sheet.save(out, "JPEG", quality=80)
        room_sizes.append(out.stat().st_size)
    if room_sizes:
        log(f"=> {len(rooms)} room sheets, {min(room_sizes) // 1024}〜{max(room_sizes) // 1024}KB")
    OUT_JSON.write_text(json.dumps({"tile": TILE, "cols": COLS, "rows": ROWS, "sheets": (len(faces) + per_sheet - 1) // per_sheet,
                                    "faces": index, "rooms": rooms}, ensure_ascii=False, separators=(",", ":")),
                        encoding="utf-8")
    # 写真の出典（Commons のファイル名）は、写真を押したときに使うだけなので別のファイルに（指示書 073）
    OUT_CREDITS.write_text(json.dumps({"files": credits}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    log(f"=> {len(index)} faces in {(len(faces) + per_sheet - 1) // per_sheet} sheets")


if __name__ == "__main__":
    main()
