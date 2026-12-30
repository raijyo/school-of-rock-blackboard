#!/usr/bin/env python3
"""黒板の人の代表曲を、1人3曲まで docs/data/songs.json に出す（指示書 071 の D）。

出どころ: 教室のプレイリスト（data/playlists/*.csv）にあるその人の曲（ファイルは変えない）。
- ListenBrainz の人気の曲を取りに行くのはやめた（鍵を求めて毎回断られるため。071 の質問1への回答）
- 曲のない人は、画面のほうで黒板のデータの代表アルバム（albums の1枚目）をカードに出す
- 同じ曲の別の版（Remastered、Live、2009 Mix など）は1つにまとめ、題の飾りを取る
- 曲の名前を思い出して書くことはしない。ネットにはつながない

使い方: python scripts/songs.py
"""
import argparse
import csv
import json
import re
import sys
from datetime import date
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from ids import read_graph  # noqa: E402  graph_more.json も足して読む（指示書 077）

ROOT = Path(__file__).resolve().parent.parent
GRAPH = ROOT / "docs" / "data" / "graph.json"
OUT = ROOT / "docs" / "data" / "songs.json"
PLAYLISTS = ROOT / "data" / "playlists"
PER = 3

# 題の飾り（同じ曲の別の版）: (Remastered 2009) [2009 Mix] - Live at ... / - Mono など
DECOR = r"remaster(?:ed)?|live|mix|version|edit|mono|stereo|demo|take|bonus|deluxe|anniversary|acoustic|single|radio|instrumental|session|bbc|unplugged|re-?recorded"
BRACKET = re.compile(r"\s*[\(\[][^\)\]]*\b(?:" + DECOR + r")\b[^\)\]]*[\)\]]", re.I)
DASH = re.compile(r"\s+[-–—]\s+[^-–—]*\b(?:" + DECOR + r")\b.*$", re.I)


def clean_title(t):
    """題の飾りを取る（例: "Let It Be - Remastered 2009" → "Let It Be"）"""
    s = str(t or "").strip()
    for _ in range(3):
        s2 = DASH.sub("", BRACKET.sub("", s)).strip()
        if s2 == s:
            break
        s = s2
    return s or str(t or "").strip()


def key_of(t):
    return re.sub(r"[^\w]+", "", clean_title(t).lower())


def playlist_songs():
    """教室のプレイリストにある曲（人ごと、並び順のまま）"""
    by = {}
    for p in sorted(PLAYLISTS.glob("*.csv")) if PLAYLISTS.exists() else []:
        with p.open(encoding="utf-8", newline="") as f:
            for row in csv.DictReader(f):
                aid, t = (row.get("artist_id") or "").strip(), (row.get("title") or "").strip()
                if aid and t:
                    by.setdefault(aid, [])
                    if key_of(t) not in {key_of(x["t"]) for x in by[aid]}:
                        by[aid].append({"t": t, "from": "playlist"})
    return by


def merge(lists):
    """人ごとの曲: プレイリストの曲を並び順で、同じ曲は1つ、PER 曲まで"""
    out = {}
    for aid, seq0 in lists.items():
        seq, keys = [], set()
        for s in seq0:
            k = key_of(s["t"])
            if k and k not in keys:
                keys.add(k)
                seq.append({kk: v for kk, v in s.items() if v})
            if len(seq) >= PER:
                break
        if seq:
            out[aid] = seq
    return out


def run(graph, lists=None, today=None):
    ids = {n["id"] for n in graph["nodes"] if n.get("id")}
    lists = playlist_songs() if lists is None else lists
    songs = merge({k: v for k, v in lists.items() if k in ids})
    return {"_": "黒板の人の代表曲（指示書 071）。教室のプレイリストから scripts/songs.py が作る。t は曲名。曲のない人は、画面で代表アルバムを出す",
            "fetched": today or date.today().isoformat(), "songs": dict(sorted(songs.items()))}


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.parse_args(argv)
    graph = read_graph(GRAPH)
    data = run(graph)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"代表曲: 教室のプレイリストから、曲のある人 {len(data['songs'])} 人")
    return 0


if __name__ == "__main__":
    sys.exit(main())
