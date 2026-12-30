#!/usr/bin/env python3
"""GenTeam（Genspark）に次に調べてもらう人の一覧を作る。

  入力: docs/data/graph.json, data/external/*.csv
  出力: data/external/TARGETS.md

テーマ（japan / blues / recent）ごとに、知名度が高いのに「影響」の線が少ない人を上から並べる。
すでに外部調査 CSV の artist 列に出てきた人（調べ済み）は外す。
データを作り直すたびに更新されるので、GenTeam は毎回この一覧の上から調べれば同じ人を繰り返さない。
"""
from __future__ import annotations

import csv
import json
import re
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from build import norm  # noqa: E402
from ids import read_graph  # noqa: E402  graph_more.json も足して読む（指示書 077）

PER_THEME = 40


def researched() -> set[str]:
    done = set()
    for path in (ROOT / "data" / "external").glob("*.csv"):
        if path.name.startswith("_"):
            continue
        with path.open(encoding="utf-8-sig", newline="") as f:
            for r in csv.DictReader(f):
                a = re.sub(r"\s*[（(][^)）]*[)）]\s*$", "", (r.get("artist") or "").strip())
                if a:
                    done.add(norm(a))
    return done


def main():
    g = read_graph((ROOT / "docs" / "data" / "graph.json"))
    nodes = g["nodes"]
    types = g.get("edge_types") or ["influence", "similar", "member", "other"]
    infl = types.index("influence")
    deg = Counter()
    for e in g["edges"]:
        if isinstance(e, dict):
            s, t, k = e["s"], e["t"], types.index(e["type"]) if e["type"] in types else -1
        else:  # 詰めた形式: [s, t, type, ...]（s, t はノードの番号）
            s, t, k = e[0], e[1], e[2]
            s, t = nodes[s]["id"], nodes[t]["id"]
        if k == infl:
            deg[s] += 1
            deg[t] += 1
    done = researched()

    def name(n):
        return n.get("ja") if n.get("jp") and n.get("ja") else n.get("name")

    themes = {
        "japan": ("日本のロック・ポップ（依頼文 1）",
                  lambda n: n.get("jp") and (n.get("rooms") or [""])[0] in ("rock", "pop", "folk", "electronic", "hiphop", "soul")),
        "blues": ("ブルース（依頼文 2）", lambda n: (n.get("rooms") or [""])[0] == "blues"),
        "recent": ("2010〜2020年代（依頼文 3）", lambda n: (n.get("since") or 0) >= 2010),
    }
    lines = [
        "# GenTeam が次に調べる人",
        "",
        "自動で作っている一覧です（scripts/genteam_targets.py、データを作り直すたびに更新）。手で書き換えないでください。",
        "知名度が高いのに「影響」の線が少ない人を上から並べています。すでに調べた人（data/external の CSV の artist 列にいる人）は外しています。",
        "**選んだテーマの一覧の上から順に**、その人が「誰から影響を受けたか」「誰と似ていると言われるか」を調べてください。",
        "",
    ]
    for key, (title, pick) in themes.items():
        cand = [n for n in nodes if pick(n) and norm(name(n) or "") not in done and str(n.get("id", "")).find("x:") != 0]
        # 定番（canon）→ 線が少ない → 知名度の順
        cand.sort(key=lambda n: (deg[n["id"]] > 2, not n.get("canon"), -(n.get("pop") or 0)))
        lines += [f"## {key}: {title}", ""]
        for n in cand[:PER_THEME]:
            extra = f"（{n['name']}）" if name(n) != n.get("name") else ""
            lines.append(f"- {name(n)}{extra} — 影響の線 {deg[n['id']]} 本")
        lines.append("")
    out = ROOT / "data" / "external" / "TARGETS.md"
    out.write_text("\n".join(lines), encoding="utf-8")
    print(f"=> {out.relative_to(ROOT)}", file=sys.stderr)


if __name__ == "__main__":
    main()
