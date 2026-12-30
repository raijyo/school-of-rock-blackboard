#!/usr/bin/env python3
"""アーティストの「ウンチク」（Wikipedia の冒頭の要約）を集める。

  入力: docs/data/graph.json（載せる人と Wikipedia の URL。日本語版があれば日本語版）
  キャッシュ: data/about_cache.json（一度取った要約は 60 日は取り直さない）
  出力: docs/data/about.json  { "<id>": "要約の文", ... }

Wikipedia の REST API（/api/rest_v1/page/summary）を使う。
冒頭が短すぎる記事（「〜は、日本のロックバンド。」だけの LOSTAGE など）は、本文の「来歴」「概要」「音楽性」などの節から
文の始まりを足す（/w/api.php の extracts）。標準ライブラリだけで動く。
クラウドの作業環境からは Wikipedia に届かないので、GitHub Actions で動かす。
"""
from __future__ import annotations

import json
import re
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from ids import read_graph  # noqa: E402  graph_more.json も足して読む（指示書 077）

ROOT = Path(__file__).resolve().parent.parent
GRAPH = ROOT / "docs" / "data" / "graph.json"
CACHE = ROOT / "data" / "about_cache.json"
OUT = ROOT / "docs" / "data" / "about.json"
USER_AGENT = "school-of-rock-blackboard/0.1 (https://github.com/raijyo/school-of-rock-blackboard)"
MAX_CHARS = 260
REFRESH_DAYS = 60
THIN = 90  # 冒頭の要約がこれより短ければ、本文の節から足す（字）
MAX_MORE = 420  # 足したあとの長さの上限（字）
GOOD_SECTION = re.compile(r"来歴|略歴|経歴|概要|概略|歴史|沿革|バイオグラフィ|音楽性|作風|特徴|人物|結成|history|biography|career|overview|musical style|style", re.I)
BAD_SECTION = re.compile(r"作品|ディスコグラフィ|脚注|出典|外部リンク|関連項目|参考文献|メンバー|受賞|出演|死去|私生活|事件|家族|エピソード"
                         r"|discography|references|external|see also|members|awards|personal|death|controvers|legal", re.I)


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


def extract_url(wiki: str) -> str | None:
    p = urllib.parse.urlparse(wiki)
    if not p.netloc.endswith("wikipedia.org") or not p.path.startswith("/wiki/"):
        return None
    q = urllib.parse.urlencode({"action": "query", "prop": "extracts", "explaintext": 1, "exsectionformat": "wiki",
                                "redirects": 1, "format": "json", "formatversion": 2,
                                "titles": urllib.parse.unquote(p.path[len("/wiki/"):])})
    return f"https://{p.netloc}/w/api.php?{q}"


def fetch_body(url: str) -> str | None:
    """記事の本文（見出しは「== 来歴 ==」の形）。取れなければ None"""
    for attempt in range(3):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=20) as r:
                pages = (json.load(r).get("query") or {}).get("pages") or []
            return (pages[0].get("extract") if pages else "") or ""
        except Exception:  # noqa: BLE001
            time.sleep(2 + attempt * 3)
    return None


def more_from(body: str) -> str:
    """本文から、来歴や音楽性の節の、文になっている行だけを順につなげる（表や一覧の行は飛ばす）"""
    parts = re.split(r"^(={2,})\s*(.+?)\s*\1\s*$", body or "", flags=re.M)
    out, parent_ok = [], False
    for i in range(1, len(parts) - 2, 3):
        level, title, text = len(parts[i]), parts[i + 1], parts[i + 2]
        ok = bool(GOOD_SECTION.search(title)) and not BAD_SECTION.search(title)
        if level == 2:
            parent_ok = ok
        elif not (ok or (parent_ok and not BAD_SECTION.search(title))):
            continue
        if not (ok or parent_ok):
            continue
        for line in text.splitlines():
            line = line.strip()
            if len(line) >= 25 and line.endswith(("。", ".")):
                out.append(line)
        if sum(map(len, out)) >= MAX_MORE:
            break
    return "".join(x if x.endswith("。") else x + " " for x in out).strip()


def shorten(text: str, limit: int = MAX_CHARS) -> str:
    """長すぎる要約は文の切れ目で切る"""
    if len(text) <= limit:
        return text
    cut = text[:limit]
    for mark in ("。", ". "):
        i = cut.rfind(mark)
        if i > limit * 0.4:
            return cut[: i + 1].strip()
    return cut.rstrip() + "…"


def main():
    graph = read_graph(GRAPH)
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
    # 冒頭が短い記事は、本文の節から足す（前に取った分も、まだ見ていなければ見る）
    thin = {}
    for n in graph["nodes"]:
        url = n.get("wiki") and summary_url(n["wiki"])
        c = url and cache.get(url)
        if c and c.get("t") and len(c["t"]) < THIN and "m" not in c:
            thin[url] = extract_url(n["wiki"])
    log(f"冒頭が短い記事: {len(thin)} 件の本文を見る")

    def body_job(item):
        time.sleep(0.05)
        return item[0], fetch_body(item[1])

    with ThreadPoolExecutor(max_workers=4) as ex:
        for url, body in ex.map(body_job, thin.items()):
            if body is not None:
                cache[url]["m"] = shorten(more_from(body), MAX_MORE)
    CACHE.write_text(json.dumps(cache, ensure_ascii=False, sort_keys=True, indent=0), encoding="utf-8")

    about = {}
    for n in graph["nodes"]:
        url = n.get("wiki") and summary_url(n["wiki"])
        c = (cache.get(url) if url else None) or {}
        if c.get("t"):
            about[n["id"]] = shorten(c["t"] + (("" if c["t"].endswith("。") else " ") + c["m"]), MAX_MORE) if c.get("m") else shorten(c["t"])
    OUT.write_text(json.dumps(about, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    log(f"=> {OUT.relative_to(ROOT)}: {len(about)} 人")


if __name__ == "__main__":
    main()
