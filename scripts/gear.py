#!/usr/bin/env python3
"""音楽室の名手の、機材のページ（Equipboard）へのリンクを作る。

raijyo さん 2026-12-30「利用機材も拾ってこれたら楽しくない？」「Equipboardへのリンクだけつければ？」。
Equipboard には公開の API も転載の許可も見つからないので、中身は写さない。その人のページがあるかだけを、公開のサイトマップで確かめる。
ページが見つからない人には、画面（docs/app.js の gearLink）が検索へのリンクを出す。

  入力: docs/data/graph.json（inst がある人）
  出力: docs/data/gear.json  { "<id>": "<Equipboard のページの名前>" }

標準ライブラリだけで動く。クラウドの作業環境からは届かないので、GitHub Actions で動かす。
"""
from __future__ import annotations

import gzip
import json
import re
import time
import unicodedata
import urllib.request
from pathlib import Path

from about import USER_AGENT, log

ROOT = Path(__file__).resolve().parent.parent
GRAPH = ROOT / "docs" / "data" / "graph.json"
OUT = ROOT / "docs" / "data" / "gear.json"
SITEMAP = "https://equipboard.com/sitemap.xml.gz"
PAGE = re.compile(r"equipboard\.com/pros/([^/<\s]+)\s*<")
SUB = re.compile(r"<loc>\s*(https://(?:[\w-]+\.)*equipboard\.com/[^<\s]+\.xml(?:\.gz)?)\s*</loc>")


def slug(name: str) -> str:
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", re.sub(r"['’.]", "", s)).strip("-")


def get(url: str) -> str:
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": USER_AGENT}), timeout=60) as r:
        b = r.read(80_000_000)
    return (gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b).decode("utf-8", "replace")


def equipboard_names() -> set:
    """サイトマップ（分かれていれば、その先も）にある、アーティストのページの名前"""
    text = get(SITEMAP)
    out = set(PAGE.findall(text))
    for sub in SUB.findall(text)[:40]:
        time.sleep(2)
        out |= set(PAGE.findall(get(sub)))
    return out


def main():
    try:
        names = equipboard_names()
    except Exception as e:  # noqa: BLE001
        log(f"Equipboard のサイトマップは読めなかった（前の回のまま）: {e}")
        return
    if not names:
        log("Equipboard のサイトマップに、アーティストのページが見つからない（前の回のまま）")
        return
    people = [n for n in json.loads(GRAPH.read_text(encoding="utf-8"))["nodes"] if n.get("inst")]
    out = {n["id"]: slug(n["name"]) for n in people if slug(n["name"]) in names}
    OUT.write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n", encoding="utf-8")
    log(f"Equipboard のページ: 名手 {len(people)} 人のうち {len(out)} 人（サイトマップのアーティスト {len(names)} 人）")


if __name__ == "__main__":
    main()
