#!/usr/bin/env python3
"""年表の年を、出典で確かめた正解データ（tests/data/first_release_truth.csv）と比べて data/year_check.md に書く。

build.py のあとに動かす。正解データは確認だけに使い、年を決めるのには使わない。
違いがあっても失敗にはしない（データの更新を止めないため）。見回りの Claude がこのファイルを読み、
ずれていたら直す指示を出す。

    python scripts/check_years.py
"""
from __future__ import annotations

import csv
import json
import re
import subprocess
import time
import unicodedata
from pathlib import Path
import sys
sys.path.insert(0, str(Path(__file__).resolve().parent))
from ids import read_graph  # noqa: E402  graph_more.json も足して読む（指示書 077）

ROOT = Path(__file__).resolve().parent.parent
GRAPH = ROOT / "docs" / "data" / "graph.json"
TRUTH = ROOT / "tests" / "data" / "first_release_truth.csv"
OUT = ROOT / "data" / "year_check.md"
KINDS = ["release", "active", "formed", "guess", None]
KIND_JA = {"release": "最初のリリース", "active": "活動開始", "formed": "結成", "guess": "生年+20 の目安", None: "年なし"}


def norm(name: str) -> str:
    s = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower()
    s = re.sub(r"^the\s+", "", s)
    return re.sub(r"[^a-z0-9]", "", s)


def previous_graph() -> dict | None:
    """前回の graph.json（git の HEAD にあるもの）。取れなければ None"""
    try:
        out = subprocess.run(["git", "show", "HEAD:docs/data/graph.json"], cwd=ROOT, capture_output=True, check=True)
        return json.loads(out.stdout.decode("utf-8"))
    except Exception:  # noqa: BLE001
        return None


def main():
    from ids import restore_mbid
    g = read_graph(GRAPH)
    nodes = g["nodes"]
    by_mb = {n["mbid"]: n for n in nodes if n.get("mbid")}
    by_name: dict[str, list] = {}
    for n in nodes:
        by_name.setdefault(norm(n.get("name")), []).append(n)
    with TRUTH.open(encoding="utf-8-sig", newline="") as f:
        truth = [r for r in csv.DictReader(f) if (r.get("year") or "").strip().isdigit()]

    match, diff, missing = [], [], []
    for r in truth:
        n = by_mb.get((r.get("mbid") or "").strip())
        if not n:
            cand = by_name.get(norm(r["artist"]), [])
            n = cand[0] if len(cand) == 1 else None
        if not n:
            missing.append(r)
            continue
        want = int(r["year"])
        (match if n.get("since") == want else diff).append((r, n, want))

    release = [(r, n, w) for r, n, w in match + diff if n.get("since_by") == "release"]
    release_ok = sum(1 for r, n, w in release if n.get("since") == w)
    counts = {k: sum(1 for n in nodes if n.get("since_by") == k) for k in KINDS}

    changed = []
    prev = previous_graph()
    if prev:
        old = {n["id"]: n for n in prev.get("nodes", [])}
        for n in nodes:
            o = old.get(n["id"])
            if o and o.get("since") != n.get("since"):
                changed.append((n, o.get("since"), n.get("since")))
        changed.sort(key=lambda x: (-(x[0].get("pop") or 0), x[0]["name"]))

    pct = lambda a, b: f"{a * 100 / b:.1f}%" if b else "—"
    lines = [
        "# 年表の年の確認",
        "",
        f"- 作った日: {time.strftime('%Y-%m-%d')}（データ {g.get('generated', '?')}）",
        f"- 正解データ: `tests/data/first_release_truth.csv` の {len(truth)} 組（黒板にいない {len(missing)} 組を除いて比べる）",
        f"- 一致: {len(match)} / {len(match) + len(diff)}（{pct(len(match), len(match) + len(diff))}）",
        f"- 年の種類が「最初のリリース」の人だけ: {release_ok} / {len(release)}（{pct(release_ok, len(release))}）",
        "",
        "## 年の種類ごとの人数",
        "",
        "| 年の種類 | 人数 |",
        "|---|---:|",
    ]
    lines += [f"| {KIND_JA[k]}（`{k}`） | {counts[k]} |" if k else f"| {KIND_JA[k]} | {counts[k]} |" for k in KINDS]
    lines += ["", f"## 正解データと違う人（{len(diff)} 組）", ""]
    if diff:
        lines += ["| 名前 | 黒板の年 | 年の種類 | 正しい年 | 作品 |", "|---|---:|---|---:|---|"]
        for r, n, w in sorted(diff, key=lambda x: x[1]["name"]):
            lines.append(f"| {n['name']} | {n.get('since') or '—'} | {n.get('since_by') or '—'} | {w} | {r.get('work', '')} |")
    else:
        lines.append("なし")
    if missing:
        lines += ["", f"## 黒板にいない人（{len(missing)} 組）", "", "、".join(r["artist"] for r in missing)]
    lines += ["", f"## 前回から年が変わった人（{len(changed)} 組）", ""]
    if prev is None:
        lines.append("前回のデータが読めないので比べていない")
    elif changed:
        lines += ["| 名前 | 前 | 後 | 年の種類 |", "|---|---:|---:|---|"]
        for n, a, b in changed:
            lines.append(f"| {n['name']} | {a or '—'} | {b or '—'} | {n.get('since_by') or '—'} |")
    else:
        lines.append("なし")
    OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"=> {OUT.relative_to(ROOT)}: 一致 {len(match)}/{len(match) + len(diff)}、"
          f"release {release_ok}/{len(release)}、変わった人 {len(changed)}")


if __name__ == "__main__":
    main()
