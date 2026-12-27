"""最初のリリース年の取り方を、少ない人数で前のやり方と比べる（指示書 066）。

  python scripts/release_trial.py --n 20

data/raw/wikidata.json の人を有名な順（Wikipedia の言語版が多い順）に n 人取り、新しいやり方（盤の検索で「この年までに
公式の盤があるか」を聞く）で年を取り、前のやり方で取ってある年（data/raw/mb_releases.json）と並べて、問い合わせの回数と一緒に表にする。
（前のやり方も一緒に取り直すと、MusicBrainz に断られやすくなるため、前の年は記録を使う）
MusicBrainz は1秒に1回まで。データは書き換えない（表を出すだけ）。正解データは使わない。
"""
import argparse
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import collect  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--n", type=int, default=20)
    a = ap.parse_args(argv)
    arts = json.loads((ROOT / "data" / "raw" / "wikidata.json").read_text(encoding="utf-8"))["artists"].values()
    arts = [d for d in arts if d.get("mb") and not (d.get("birth") and d["birth"] < 1900)]
    arts.sort(key=lambda d: -(d.get("sitelinks") or d.get("sl") or 0))
    cache = json.loads((ROOT / "data" / "raw" / "mb_releases.json").read_text(encoding="utf-8"))
    rows, total = [], 0
    for d in arts[:a.n]:
        mb = d["mb"]
        q0, r0, t0 = collect.MB_SEARCH_COUNT["queries"], collect.MB_SEARCH_COUNT["refused"], time.time()
        try:
            new = collect.first_release_year_search(mb)
        except Exception as e:  # noqa: BLE001
            new = f"失敗（{str(e)[:30]}）"
        nq = collect.MB_SEARCH_COUNT["queries"] - q0
        nr = collect.MB_SEARCH_COUNT["refused"] - r0
        total += nq - nr
        old = cache["first"].get(mb)
        how = "取り直し済み" if mb in set(cache.get("full", [])) else "300件まで"
        rows.append((d.get("en") or d.get("ja") or mb, old, how, new, nq - nr, nr, round(time.time() - t0)))
        print(f"{rows[-1]}", file=sys.stderr, flush=True)
    print("| 名前 | 前のやり方の年（記録） | 前のやり方の取り方 | 新しいやり方の年 | 問い合わせ | 断られた | 秒 |")
    print("|---|---:|---|---:|---:|---:|---:|")
    for r in rows:
        print("| " + " | ".join("" if x is None else str(x) for x in r) + " |")
    print(f"\n問い合わせ（答えが返ったもの）: {total} 回、1人 {total / max(1, len(rows)):.1f} 回。断られた: {collect.MB_SEARCH_COUNT['refused']} 回")
    return 0


if __name__ == "__main__":
    sys.exit(main())
