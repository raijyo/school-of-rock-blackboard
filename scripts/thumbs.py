#!/usr/bin/env python3
"""アーティストの写真（Wikimedia Commons）を小さな正方形にして、まとめた画像（スプライト）を作る。

  入力: data/raw/wikidata.json（写真のファイル名）, docs/data/graph.json（載せる人）
  キャッシュ: data/thumbs/<QID>.jpg（一度取った写真は取り直さない）
  出力: docs/img/faces-<n>.jpg, docs/data/faces.json

画面側は1枚の大きな画像から切り出して使う（ファイル数を少なく、読み込みを速くするため）。
Pillow が必要: pip install pillow
"""
from __future__ import annotations

import io
import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / "data" / "thumbs"
GRAPH = ROOT / "docs" / "data" / "graph.json"
OUT_IMG = ROOT / "docs" / "img"
OUT_JSON = ROOT / "docs" / "data" / "faces.json"
USER_AGENT = "school-of-rock-blackboard/0.1 (https://github.com/raijyo/school-of-rock-blackboard)"
TILE = 96
COLS = 16  # 1枚に 16×16 = 256 人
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


def main():
    wd = json.loads((ROOT / "data" / "raw" / "wikidata.json").read_text(encoding="utf-8")).get("artists", {})
    graph = json.loads(GRAPH.read_text(encoding="utf-8"))
    CACHE.mkdir(parents=True, exist_ok=True)
    OUT_IMG.mkdir(parents=True, exist_ok=True)

    downloads = fails = 0
    faces = []  # (node id, qid, file name)
    for n in graph["nodes"]:
        q = n.get("qid")
        image = wd.get(q, {}).get("image") if q else None
        if not image:
            continue
        path = CACHE / f"{q}.jpg"
        if not path.exists():
            if downloads >= MAX_DOWNLOADS:
                continue
            downloads += 1
            try:
                fetch_thumb(image).save(path, "JPEG", quality=82)
            except Exception as e:  # noqa: BLE001
                fails += 1
                log(f"  skip {q} {image}: {e}")
                continue
            time.sleep(0.15)
        faces.append((n["id"], q, image))
    log(f"photos: {len(faces)} (downloaded {downloads}, failed {fails})")

    per_sheet = COLS * COLS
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
    OUT_JSON.write_text(json.dumps({"tile": TILE, "cols": COLS, "sheets": (len(faces) + per_sheet - 1) // per_sheet,
                                    "faces": index, "files": credits}, ensure_ascii=False, separators=(",", ":")),
                        encoding="utf-8")
    log(f"=> {len(index)} faces in {(len(faces) + per_sheet - 1) // per_sheet} sheets")


if __name__ == "__main__":
    main()
