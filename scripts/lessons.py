"""特別授業（先生の全アルバム解説）の書き方を確かめる（指示書 014）。

使い方:
  python scripts/lessons.py --check            # docs/data/lessons/*.json を全部確かめる
  python scripts/lessons.py --check FILE.json  # 1つだけ確かめる

確かめること: 枚数、発売日の形と順番、空の欄、解説の字数（1枚300〜500字）、聴きどころの曲（2〜3曲）、
出典の URL（1枚2つ以上）、影響の人の ID が graph.json にいるか。
書き方は docs/data/lessons/README.md にある。
"""
import argparse
import datetime as dt
import json
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
LESSONS = ROOT / "docs" / "data" / "lessons"
GRAPH = ROOT / "docs" / "data" / "graph.json"
TEACHERS = ROOT / "docs" / "data" / "teachers.json"
TEXT_PARTS = ("period", "change", "about", "comment")  # 解説の字数に数える欄
MIN_CHARS, MAX_CHARS = 300, 500


def url_ok(s):
    u = urlparse(s or "")
    return u.scheme == "https" and "." in u.netloc


def date_ok(s):
    try:
        return dt.date.fromisoformat(s).isoformat() == s
    except (TypeError, ValueError):
        return False


def check_lesson(path, nodes):
    errs = []
    err = errs.append
    try:
        d = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as e:
        return [f"{path.name}: JSON として読めない（{e}）"]
    if path.stem != d.get("id"):
        err(f"{path.name}: ファイル名と id が違う（{d.get('id')}）")
    if nodes and d.get("id") not in nodes:
        err(f"{path.name}: id が graph.json にいない")
    for k in ("name", "ja", "scope", "note", "checked_at"):
        if not d.get(k):
            err(f"{path.name}: {k} が空")
    if not date_ok(d.get("checked_at")):
        err(f"{path.name}: checked_at が YYYY-MM-DD ではない")
    albums = d.get("albums") or []
    if not albums:
        err(f"{path.name}: albums が空")
    prev = ""
    for i, a in enumerate(albums, 1):
        w = f"{path.name} {i}枚目（{a.get('title') or '題名なし'}）"
        for k in ("title", "title_ja", "release", "label", "period", "change", "about"):
            if not str(a.get(k) or "").strip():
                err(f"{w}: {k} が空")
        r = a.get("release", "")
        if not date_ok(r):
            err(f"{w}: release が YYYY-MM-DD の正しい日付ではない（{r!r}）")
        elif r < prev:
            err(f"{w}: 発売日が前の1枚より前（{r} < {prev}）。発売順に並べる")
        else:
            prev = r
        n = sum(len(a.get(k) or "") for k in TEXT_PARTS)
        if not MIN_CHARS <= n <= MAX_CHARS:
            err(f"{w}: 解説が {n} 字（{MIN_CHARS}〜{MAX_CHARS}字にする）")
        picks = a.get("picks") or []
        if not 2 <= len(picks) <= 3 or any(not (p.get("title") and p.get("note")) for p in picks):
            err(f"{w}: 聴きどころの曲は2〜3曲で、title と note を書く")
        src = a.get("sources") or []
        if len(src) < 2 or not all(url_ok(u) for u in src) or len(set(src)) != len(src):
            err(f"{w}: 出典は https の URL を2つ以上（重ならないように）")
        for side in ("influenced_by", "influenced"):
            for p in a.get(side) or []:
                if not p.get("name"):
                    err(f"{w}: {side} に名前のない人がいる")
                if p.get("id") and nodes and p["id"] not in nodes:
                    err(f"{w}: {side} の {p.get('name')} の id が graph.json にいない")
    s = d.get("summary") or {}
    if not (s.get("title") and s.get("text")):
        err(f"{path.name}: まとめ（summary の title と text）が空")
    if not s.get("sources") or not all(url_ok(u) for u in s.get("sources")):
        err(f"{path.name}: まとめの出典がない")
    for o in d.get("others") or []:
        if not o.get("title") or not isinstance(o.get("year"), int):
            err(f"{path.name}: others は title と year（数字）を書く（{o}）")
    if d.get("others") and not d.get("others_sources"):
        err(f"{path.name}: others の出典（others_sources）がない")
    return errs


def check_teachers(nodes):
    """teachers.json の先生が graph.json にいるか（いないときは画面で自動の選び方になる）"""
    if not TEACHERS.exists():
        return []
    t = json.loads(TEACHERS.read_text(encoding="utf-8"))
    return [f"teachers.json: {room} の先生 {tid} が graph.json にいない（自動で選ぶことになる）"
            for room, tid in (t.get("world") or {}).items() if nodes and tid not in nodes]


def main():
    ap = argparse.ArgumentParser(description="特別授業の書き方を確かめる")
    ap.add_argument("--check", action="store_true", help="確かめる（今はこれだけ）")
    ap.add_argument("files", nargs="*", help="確かめる JSON（初めは docs/data/lessons/*.json）")
    a = ap.parse_args()
    nodes = {}
    if GRAPH.exists():
        nodes = {n["id"]: n for n in json.loads(GRAPH.read_text(encoding="utf-8")).get("nodes", [])}
    files = [Path(f) for f in a.files] or sorted(p for p in LESSONS.glob("*.json") if p.name != "index.json")
    errs, warns = [], check_teachers(nodes)
    # 職員室が「特別授業」のボタンを出すかどうかは index.json で決めるので、ファイルと合わせる
    idx = LESSONS / "index.json"
    have = {p.stem for p in LESSONS.glob("*.json") if p.name != "index.json"}
    listed = set(json.loads(idx.read_text(encoding="utf-8")).get("ids", [])) if idx.exists() else set()
    if listed != have:
        errs.append(f"index.json の ids と lessons/*.json が合わない（足りない: {sorted(have - listed)}、余分: {sorted(listed - have)}）")
    for f in files:
        errs += check_lesson(f, nodes)
    for w in warns:
        print("注意:", w)
    if errs:
        print("\n".join(errs))
        print(f"間違いが {len(errs)} 件あります")
        sys.exit(1)
    for f in files:
        d = json.loads(f.read_text(encoding="utf-8"))
        print(f"{f.name}: {d.get('ja')} {len(d.get('albums') or [])}枚、間違いなし")


if __name__ == "__main__":
    main()
