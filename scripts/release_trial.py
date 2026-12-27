"""最初のリリース年の取り方を、少ない人数で前のやり方と比べる（指示書 066）。

  python scripts/release_trial.py --n 20

data/raw/wikidata.json の人を有名な順（Wikipedia の言語版が多い順）に n 人取り、前のやり方（作品のまとまりを全部読む）と
新しいやり方（盤の検索で「この年までに公式の盤があるか」を聞く）で年を取り、問い合わせの回数と一緒に表にする。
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
    real = collect.http_json
    count = {"n": 0}

    def counted(*args, **kw):
        count["n"] += 1
        return real(*args, **kw)
    collect.http_json = counted
    rows, old_q, new_q = [], 0, 0
    for d in arts[:a.n]:
        mb = d["mb"]
        count["n"] = 0
        try:
            old = collect.first_release_year(mb)
        except Exception as e:  # noqa: BLE001
            old = f"失敗 {str(e)[:40]}"
        oq = count["n"]
        time.sleep(1.1)
        count["n"] = 0
        try:
            new = collect.first_release_year_search(mb)
        except Exception as e:  # noqa: BLE001
            new = f"失敗 {str(e)[:40]}"
        nq = count["n"]
        old_q += oq
        new_q += nq
        rows.append((d.get("en") or d.get("ja") or mb, cache["first"].get(mb), old, oq, new, nq))
        print(f"{rows[-1]}", file=sys.stderr, flush=True)
    print("| 名前 | 黒板の今の年 | 前のやり方 | 回数 | 新しいやり方 | 回数 |")
    print("|---|---:|---:|---:|---:|---:|")
    for r in rows:
        print("| " + " | ".join("" if x is None else str(x) for x in r) + " |")
    print(f"\n問い合わせ: 前のやり方 {old_q} 回（1人 {old_q / max(1, len(rows)):.1f} 回）、新しいやり方 {new_q} 回（1人 {new_q / max(1, len(rows)):.1f} 回）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
