#!/usr/bin/env python3
"""黒板の人の代表曲を、1人3曲まで docs/data/songs.json に出す（指示書 071 の D）。

出どころ: ListenBrainz の人気の曲の API（GET /1/popularity/top-recordings-for-artist/<MBID>。鍵は使わない）。
- 有名な人から順に、毎日の更新（GitHub Actions）で少しずつ進め、前に取ったものは残す。1回15分まで
- 1秒に1回まで（ListenBrainz の決まり）。断られたら（429 や 5xx）その日はやめる。鍵が要ると言われたら（401・403）やめて知らせる
- 同じ曲の別の版（Remastered、Live、2009 Mix など）は1つにまとめ、題の飾りを取る。曲の作り手がその人本人のものだけ
- 教室のプレイリスト（data/playlists/*.csv）にその人の曲があれば、それを先に使う（ファイルは変えない）
- 曲の名前を思い出して書くことはしない。取れなかった人は、出さない（画面は「自分で書く」だけで動く）

使い方: python scripts/songs.py [--budget 秒]
"""
import argparse
import csv
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GRAPH = ROOT / "docs" / "data" / "graph.json"
OUT = ROOT / "docs" / "data" / "songs.json"
PLAYLISTS = ROOT / "data" / "playlists"
API = os.environ.get("LB_POPULAR_URL", "https://api.listenbrainz.org/1/popularity/top-recordings-for-artist/")
UA = "school-of-rock-blackboard/1.0 (+https://github.com/raijyo/school-of-rock-blackboard)"
PER = 3
BUDGET = 15 * 60
GAP = 1.05  # 1秒に1回まで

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


def pick(recs, mbid, limit=PER):
    """ListenBrainz の答えから、その人本人の曲を、別の版をまとめて limit 曲まで"""
    out, seen = [], set()
    for r in recs or []:
        arts = r.get("artist_mbids") or []
        if not arts or arts[0] != mbid or len(arts) != 1:
            continue  # 曲の作り手がその人本人のものだけ（客演やほかの人との連名は入れない）
        title = clean_title(r.get("recording_name"))
        k = key_of(title)
        if not k or k in seen:
            continue
        seen.add(k)
        out.append({"t": title, "rec": r.get("recording_mbid") or ""})
        if len(out) >= limit:
            break
    return out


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


class Stop(Exception):
    """その日はやめる（断られた・鍵が要る）"""


def fetch(mbid):
    req = urllib.request.Request(API + mbid, headers={"User-Agent": UA, "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read().decode("utf-8") or "[]")
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            raise Stop(f"ListenBrainz が鍵を求めた（{e.code}）。鍵は使わないので、ここでやめる") from e
        if e.code == 429 or e.code >= 500:
            raise Stop(f"ListenBrainz に断られた（{e.code}）。今日はここまで") from e
        if e.code in (400, 404):
            return []
        raise Stop(f"ListenBrainz の答えが {e.code}") from e
    except (urllib.error.URLError, TimeoutError, OSError) as e:
        raise Stop(f"ListenBrainz につながらない（{e}）") from e


def merge(old_songs, lists, got):
    """人ごとの曲: プレイリストの曲を先に、そのあと ListenBrainz の曲（同じ曲は1つ）"""
    out = {}
    for aid in set(old_songs) | set(lists) | set(got):
        seq, keys = [], set()
        for s in (lists.get(aid) or []) + (got.get(aid) if aid in got else [x for x in old_songs.get(aid, []) if x.get("from") != "playlist"]):
            k = key_of(s["t"])
            if k and k not in keys:
                keys.add(k)
                seq.append({kk: v for kk, v in s.items() if v})
            if len(seq) >= PER:
                break
        if seq:
            out[aid] = seq
    return out


def run(graph, old, budget=BUDGET, fetcher=fetch, now=time.monotonic, sleep=time.sleep, today=None):
    nodes = sorted((n for n in graph["nodes"] if n.get("id") and not n.get("music_only")), key=lambda n: -(n.get("pop") or 0))
    done = set(old.get("done", []))
    got, msg = {}, ""
    t0, last = now(), 0.0
    for n in nodes:
        if n["id"] in done:
            continue
        if now() - t0 > budget:
            msg = "15分たったので、今日はここまで"
            break
        wait = GAP - (now() - last)
        if last and wait > 0:
            sleep(wait)
        last = now()
        try:
            recs = fetcher(n["id"])
        except Stop as e:
            msg = str(e)
            break
        got[n["id"]] = pick(recs, n["id"])
        done.add(n["id"])
    ids = {n["id"] for n in graph["nodes"]}
    songs = merge({k: v for k, v in (old.get("songs") or {}).items() if k in ids}, {k: v for k, v in playlist_songs().items() if k in ids}, got)
    data = {"_": "黒板の人の代表曲（指示書 071）。ListenBrainz の人気の曲と教室のプレイリストから scripts/songs.py が作る。t は曲名、rec は MusicBrainz の録音の ID",
            "fetched": today or date.today().isoformat(), "songs": dict(sorted(songs.items())), "done": sorted(done & ids)}
    return data, len(got), msg


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--budget", type=float, default=BUDGET, help="使ってよい秒数（15分まで）")
    a = ap.parse_args(argv)
    graph = json.loads(GRAPH.read_text(encoding="utf-8"))
    old = json.loads(OUT.read_text(encoding="utf-8")) if OUT.exists() else {}
    data, n, msg = run(graph, old, budget=min(BUDGET, a.budget))
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"代表曲: 今回 {n} 人を調べ、曲のある人 {len(data['songs'])} 人、調べ終えた人 {len(data['done'])} 人。{msg}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
