#!/usr/bin/env python3
"""アーティストの「ウンチク」（Wikipedia の冒頭の要約）を集める。

  入力: docs/data/graph.json（載せる人と Wikipedia の URL。日本語版があれば日本語版）
  キャッシュ: data/about_cache.json（一度取った要約は 60 日は取り直さない）
  出力: docs/data/about.json  { "<id>": "要約の文", ... }

Wikipedia の REST API（/api/rest_v1/page/summary）を使う。標準ライブラリだけで動く。
クラウドの作業環境からは Wikipedia に届かないので、GitHub Actions で動かす。
"""
from __future__ import annotations

import json
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GRAPH = ROOT / "docs" / "data" / "graph.json"
CACHE = ROOT / "data" / "about_cache.json"
OUT = ROOT / "docs" / "data" / "about.json"
USER_AGENT = "school-of-rock-blackboard/0.1 (https://github.com/raijyo/school-of-rock-blackboard)"
MAX_CHARS = 260
REFRESH_DAYS = 60


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def summary_url(wiki: str) -> str | None:
    p = urllib.parse.urlparse(wiki)
    if not p.netloc.endswith("wikipedia.org") or not p.path.startswith("/wiki/"):
        return None
    title = p.path[len("/wiki/"):]
    return f"https://{p.netloc}/api/rest_v1/page/summary/{title}"


def fetch(url: str) -> str | None:
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=20) as r:
                d = json.load(r)
            if d.get("type") == "disambiguation":
                return None
            return (d.get("extract") or "").strip() or None
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return None
            time.sleep(2 + attempt * 3)
        except Exception:  # noqa: BLE001 ネットワークの一時的な失敗は少し待って取り直す
            time.sleep(2 + attempt * 3)
    return None


def shorten(text: str) -> str:
    """長すぎる要約は文の切れ目で切る"""
    if len(text) <= MAX_CHARS:
        return text
    cut = text[:MAX_CHARS]
    for mark in ("。", ". "):
        i = cut.rfind(mark)
        if i > MAX_CHARS * 0.4:
            return cut[: i + 1].strip()
    return cut.rstrip() + "…"


def main():
    graph = json.loads(GRAPH.read_text(encoding="utf-8"))
    cache = json.loads(CACHE.read_text(encoding="utf-8")) if CACHE.exists() else {}
    now = int(time.time())
    todo = []
    for n in graph["nodes"]:
        url = n.get("wiki") and summary_url(n["wiki"])
        if not url:
            continue
        c = cache.get(url)
        if c and now - c.get("at", 0) < REFRESH_DAYS * 86400:
            continue
        todo.append(url)
    log(f"Wikipedia の要約: {len(todo)} 件を取りに行く（キャッシュ {len(cache)} 件）")

    def job(url):
        time.sleep(0.05)
        return url, fetch(url)

    done = 0
    with ThreadPoolExecutor(max_workers=4) as ex:
        for url, text in ex.map(job, todo):
            cache[url] = {"t": text, "at": now}
            done += 1
            if done % 200 == 0:
                log(f"  {done}/{len(todo)}")
    CACHE.write_text(json.dumps(cache, ensure_ascii=False, sort_keys=True, indent=0), encoding="utf-8")

    about = {}
    for n in graph["nodes"]:
        url = n.get("wiki") and summary_url(n["wiki"])
        t = url and (cache.get(url) or {}).get("t")
        if t:
            about[n["id"]] = shorten(t)
    OUT.write_text(json.dumps(about, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    log(f"=> {OUT.relative_to(ROOT)}: {len(about)} 人")


if __name__ == "__main__":
    main()
