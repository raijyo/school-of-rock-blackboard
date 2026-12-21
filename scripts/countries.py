#!/usr/bin/env python3
"""アーティストの国（ISO の2文字）を Wikidata から集める。黒板の「地域で分ける」に使う。

  入力: data/raw/wikidata.json（集めた人の QID）
  出力: data/raw/countries.json  { "<QID>": "US", ... }（前に取った分は取り直さない）

どの国の人かは、出身国（P495）→ 結成地の国（P740→P17）→ 国籍（P27）の順で決める。
"""
from __future__ import annotations

import time

from collect import RAW, chunks, load, log, qid, save, sparql

PROPS = [("origin", "wdt:P495"), ("formed", "wdt:P740/wdt:P17"), ("citizen", "wdt:P27")]


def fetch(qids: list[str]) -> tuple[dict[str, str], set[str]]:
    found: dict[str, dict[str, str]] = {}
    asked: set[str] = set()
    for part in chunks(qids, 150):
        vals = " ".join(f"wd:{q}" for q in part)
        unions = " UNION ".join(
            f"{{ ?a {path} ?c . BIND(\"{name}\" AS ?how) }}" for name, path in PROPS)
        q = f"""
SELECT ?a ?how ?iso WHERE {{
  VALUES ?a {{ {vals} }}
  {unions}
  ?c wdt:P297 ?iso .
}}
"""
        try:
            for r in sparql(q):
                found.setdefault(qid(r["a"]["value"]), {}).setdefault(r["how"]["value"], r["iso"]["value"])
            asked |= set(part)
        except Exception as e:  # noqa: BLE001
            log(f"  countries skip: {e}")
        time.sleep(1)
    out = {}
    for q, ways in found.items():
        for name, _ in PROPS:
            if name in ways:
                out[q] = ways[name].upper()
                break
    return out, asked


def main():
    arts = load("wikidata.json", {}).get("artists", {})
    have = load("countries.json", {})
    todo = [q for q in arts if q not in have]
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
