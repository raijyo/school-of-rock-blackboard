#!/usr/bin/env python3
"""アーティストの国（ISO の2文字）を Wikidata から集める。黒板の「地域で分ける」に使う。

  入力: data/raw/wikidata.json（集めた人の QID）
  出力: data/raw/countries.json  { "<QID>": "US", ... }（前に取った分は取り直さない）

どの国の人かは、出身国（P495）→ 結成地の国（P740→P17）→ 国籍（P27）→ 生まれた場所の今の国（P19→P17）の順で決める。
国籍が神聖ローマ帝国のような今はない国だと ISO の2文字がないので、最後の生まれた場所で決まる（指示書 001。モーツァルトはオーストリア）。
前に国が分からなかった人（空の印）も、毎回 RETRY 人ずつ聞き直す。
"""
from __future__ import annotations

import time

from collect import RAW, chunks, load, log, qid, save, sparql

PROPS = [("origin", "?a wdt:P495 ?c ."), ("formed", "?a wdt:P740 ?p . ?p wdt:P17 ?c ."), ("citizen", "?a wdt:P27 ?c ."),
         ("birthplace", "?a wdt:P19 ?p . ?p wdt:P17 ?c .")]
RETRY = 400  # 前に分からなかった人を、1回に聞き直す人数


def fetch(qids: list[str]) -> tuple[dict[str, str], set[str]]:
    """軽い問い合わせに分ける（国の ISO コードまで一度に結ぶと Wikidata が時間切れになる）"""
    found: dict[str, dict[str, str]] = {}
    asked: set[str] = set()
    for part in chunks(qids, 200):
        vals = " ".join(f"wd:{q}" for q in part)
        ok = True
        for name, pattern in PROPS:
            try:
                for r in sparql(f"SELECT ?a ?c WHERE {{ VALUES ?a {{ {vals} }} {pattern} }}"):
                    found.setdefault(qid(r["a"]["value"]), {}).setdefault(name, qid(r["c"]["value"]))
            except Exception as e:  # noqa: BLE001
                log(f"  countries skip ({name}): {e}")
                ok = False
            time.sleep(0.5)
        if ok:
            asked |= set(part)
    # 国の QID → ISO の2文字
    cs = sorted({c for ways in found.values() for c in ways.values()})
    iso: dict[str, str] = {}
    for part in chunks(cs, 300):
        vals = " ".join(f"wd:{c}" for c in part)
        try:
            for r in sparql(f"SELECT ?c ?iso WHERE {{ VALUES ?c {{ {vals} }} ?c wdt:P297 ?iso . }}"):
                iso[qid(r["c"]["value"])] = r["iso"]["value"].upper()
        except Exception as e:  # noqa: BLE001
            log(f"  iso skip: {e}")
    out = {}
    for q, ways in found.items():
        for name, _ in PROPS:
            if iso.get(ways.get(name, "")):
                out[q] = iso[ways[name]]
                break
    return out, asked


def main():
    arts = load("wikidata.json", {}).get("artists", {})
    have = load("countries.json", {})
    # まだ聞いていない人に加えて、前に分からなかった人（空の印）も聞き直す。調べ方を足したときに拾えるように
    todo = [q for q in arts if q not in have] + [q for q in arts if q in have and not have[q]][:RETRY]
    log(f"国: {len(todo)} 人を調べる（前回まで {len(have)} 人）")
    got, asked = fetch(todo)
    have.update(got)
    # 聞けたのに国が分からなかった人も「調べた」印を残す（毎回聞き直さない）
    for q in asked:
        have.setdefault(q, "")
    save("countries.json", have)
    log(f"  国が分かった人: {sum(1 for v in have.values() if v)}")


if __name__ == "__main__":
    main()
