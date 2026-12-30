#!/usr/bin/env python3
"""アーティストのリクエスト（指示書 015）を GitHub の Issue から取り込んで data/requests.csv に足す。

黒板アプリの「まとめて送る」で作った Issue（タイトルが「[リクエスト]」で始まる）を、公開の API（ログインなし）で読む。
- 作成者のアカウント（user.login）が raijyo の Issue だけを使う。本文や表示名では判断しない。ほかの人の Issue は数えも記録もしない
- 本文は、決まった形の行（「- Q1299 <MusicBrainz の ID> 名前」）の ID だけを読み、ほかの文は読み捨てる。名前は Wikidata から取り直す
- ID が実在し、音楽の人（MusicBrainz のアーティスト ID がある人）か Wikidata で確かめる
- 同じ人は1行にまとめる。data/exclude.txt の人は入れない。1日に足すのは 50 人まで（超えた分は次の日に回す）
- 使えなかったものは status に理由を書く
- Issue に書き込んだり、閉じたりはしない

  python scripts/artist_requests.py           # Issue を読んで data/requests.csv に足す
  python scripts/artist_requests.py --status  # docs/data/graph.json を見て「黒板にいる」「情報が足りない」を書く

外部ライブラリは使わない（標準ライブラリだけ）。ファイル名は Python の requests ライブラリと重ならないようにした。
"""
from __future__ import annotations

import argparse
import csv
import json
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from ids import read_graph  # noqa: E402  graph_more.json も足して読む（指示書 077）

ROOT = Path(__file__).resolve().parent.parent
CSV_PATH = ROOT / "data" / "requests.csv"
EXCLUDE = ROOT / "data" / "exclude.txt"
GRAPH = ROOT / "docs" / "data" / "graph.json"
REPO = "raijyo/school-of-rock-blackboard"
OWNER = "raijyo"
ISSUES_API = f"https://api.github.com/repos/{REPO}/issues"
WIKIDATA_API = "https://www.wikidata.org/w/api.php"
USER_AGENT = "school-of-rock-blackboard/0.1 (https://github.com/raijyo/school-of-rock-blackboard)"
FIELDS = ["qid", "mbid", "name", "issue", "requested_at", "status"]
DAILY_LIMIT = 50
PER_ISSUE = 30
# 受け付けた人（黒板に出す対象）。collect.py もこの印で読む
ACCEPTED = "受付"
ON_BOARD = "黒板にいる"
NOT_ENOUGH = "情報が足りない"
ACTIVE = {ACCEPTED, ON_BOARD, NOT_ENOUGH}
LINE_RE = re.compile(r"^\s*-\s*(Q[1-9]\d{0,11})\s+([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?=\s|$)", re.I | re.M)
JST = timezone(timedelta(hours=9))


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def norm(name: str) -> str:
    # scripts/build.py の norm と同じ（除外の名前の比べ方をそろえる）
    s = unicodedata.normalize("NFKC", name or "").lower().strip()
    s = re.sub(r"^the\s+", "", s)
    s = s.replace("&", "and")
    return re.sub(r"[\s\-‐・･.'’!,]", "", s)


def http_json(url: str, params: dict | None = None):
    if params:
        url = f"{url}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    for i in range(3):
        try:
            with urllib.request.urlopen(req, timeout=40) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # noqa: BLE001
            if i == 2:
                raise
            log(f"  retry {url[:80]}: {e}")
            time.sleep(3 * (i + 1))
    return None


# ---------------------------------------------------------------- Issue を読む
def fetch_issues(get=http_json, pages: int = 3) -> list[dict]:
    """開いている Issue（公開の API）。プルリクエストは除く"""
    out = []
    for page in range(1, pages + 1):
        rows = get(ISSUES_API, {"state": "open", "per_page": 100, "page": page, "creator": OWNER})
        if not isinstance(rows, list) or not rows:
            break
        out += rows
        if len(rows) < 100:
            break
    return out


def parse_issues(issues: list[dict]) -> list[dict]:
    """raijyo が作った「[リクエスト]」の Issue から、決まった形の行の ID だけを取り出す。
    返す形: [{qid, mbid, issue}]（Issue の古い順、行の順。1つの Issue から 30 人まで）"""
    found = []
    for it in sorted((x for x in issues if isinstance(x, dict)), key=lambda x: x.get("number") or 0):
        if it.get("pull_request"):
            continue
        user = it.get("user") or {}
        if not isinstance(user, dict) or user.get("login") != OWNER:
            continue  # 作成者のアカウントだけで判断する（本文・表示名は見ない）
        if not str(it.get("title") or "").startswith("[リクエスト]"):
            continue
        num = it.get("number")
        if not isinstance(num, int):
            continue
        body = it.get("body") or ""
        if not isinstance(body, str):
            continue
        for k, m in enumerate(LINE_RE.finditer(body)):
            if k >= PER_ISSUE:
                break
            found.append({"qid": m.group(1).upper(), "mbid": m.group(2).lower(), "issue": num})
    return found


# ---------------------------------------------------------------- Wikidata で確かめる
def fetch_entities(qids: list[str], get=http_json) -> dict:
    """QID → {exists, mbids, en, ja}。50件ずつ"""
    out = {}
    for i in range(0, len(qids), 50):
        part = qids[i:i + 50]
        r = get(WIKIDATA_API, {"action": "wbgetentities", "ids": "|".join(part), "props": "claims|labels",
                               "languages": "en|ja", "format": "json"}) or {}
        ents = r.get("entities") or {}
        for q in part:
            e = ents.get(q) or {}
            if not e or "missing" in e or e.get("id") != q:
                out[q] = {"exists": False}
                continue
            mbids = []
            for c in (e.get("claims") or {}).get("P434", []):
                v = ((c.get("mainsnak") or {}).get("datavalue") or {}).get("value")
                if isinstance(v, str):
                    mbids.append(v.lower())
            labels = e.get("labels") or {}
            out[q] = {"exists": True, "mbids": mbids,
                      "en": (labels.get("en") or {}).get("value"), "ja": (labels.get("ja") or {}).get("value")}
        time.sleep(1)
    return out


def load_exclude() -> set[str]:
    if not EXCLUDE.exists():
        return set()
    return {norm(ln) for ln in EXCLUDE.read_text(encoding="utf-8").splitlines() if ln.strip() and not ln.startswith("#")}


def read_csv(path: Path = CSV_PATH) -> list[dict]:
    if not path.exists():
        return []
    with path.open(encoding="utf-8", newline="") as f:
        return [{k: (r.get(k) or "") for k in FIELDS} for r in csv.DictReader(f)]


def write_csv(rows: list[dict], path: Path = CSV_PATH):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS, lineterminator="\n")
        w.writeheader()
        for r in rows:
            w.writerow({k: r.get(k, "") for k in FIELDS})


def safe_name(s: str | None) -> str:
    # 名前は Wikidata のラベル。CSV と画面で困らないよう、改行と制御文字は除き、長さを切る
    s = re.sub(r"[\x00-\x1f\x7f<>]", " ", s or "").strip()
    return s[:120]


def ingest(issues: list[dict], rows: list[dict], entities_of=fetch_entities, today: str | None = None,
           exclude: set[str] | None = None, limit: int = DAILY_LIMIT) -> tuple[list[dict], dict]:
    """rows（今の requests.csv）に、issues の新しいリクエストを足したものと、数のまとめを返す"""
    today = today or datetime.now(JST).strftime("%Y-%m-%d")
    exclude = load_exclude() if exclude is None else exclude
    have = {r["qid"] for r in rows}
    todays = sum(1 for r in rows if r.get("requested_at") == today)
    reqs, seen = [], set()
    for x in parse_issues(issues):
        if x["qid"] in have or x["qid"] in seen:
            continue  # 同じ人は1行にまとめる
        seen.add(x["qid"])
        reqs.append(x)
    room = max(0, limit - todays)
    later = reqs[room:]
    reqs = reqs[:room]
    stats = {"new": 0, "rejected": 0, "later": len(later)}
    if not reqs:
        return rows, stats
    ents = entities_of([x["qid"] for x in reqs])
    out = list(rows)
    for x in reqs:
        e = ents.get(x["qid"]) or {"exists": False}
        row = {"qid": x["qid"], "mbid": x["mbid"], "name": "", "issue": str(x["issue"]), "requested_at": today, "status": ACCEPTED}
        if not e.get("exists"):
            row["status"] = "実在しない（Wikidata にない ID）"
        elif not e.get("mbids"):
            row["status"] = "音楽の人ではない（MusicBrainz の ID がない）"
            row["name"] = safe_name(e.get("en") or e.get("ja"))
        elif x["mbid"] not in e["mbids"]:
            row["status"] = "MusicBrainz の ID が Wikidata と合わない"
            row["name"] = safe_name(e.get("en") or e.get("ja"))
        else:
            row["name"] = safe_name(e.get("en") or e.get("ja") or x["qid"])
            if any(norm(v or "") in exclude for v in (e.get("en"), e.get("ja"), x["qid"])):
                row["status"] = "除外の人（data/exclude.txt）"
        if row["status"] == ACCEPTED:
            stats["new"] += 1
        else:
            stats["rejected"] += 1
        out.append(row)
    return out, stats


def update_status(rows: list[dict], graph: dict) -> list[dict]:
    """受け付けた人が黒板（graph.json）にいるか。いなければ「情報が足りない」（教室や年が決められない）"""
    qids = {n.get("qid") for n in graph.get("nodes", [])}
    for r in rows:
        if r.get("status") in ACTIVE:
            r["status"] = ON_BOARD if r["qid"] in qids else NOT_ENOUGH
    return rows


def accepted(path: Path = CSV_PATH) -> list[dict]:
    """黒板に出す対象（collect.py が使う）"""
    return [r for r in read_csv(path) if r.get("status") in ACTIVE and re.fullmatch(r"Q\d+", r.get("qid") or "")]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--status", action="store_true", help="graph.json を見て status を書き直す")
    args = ap.parse_args()
    rows = read_csv()
    if args.status:
        if not GRAPH.exists():
            log("graph.json がないので何もしない")
            return
        rows = update_status(rows, read_graph(GRAPH))
        write_csv(rows)
        n = sum(1 for r in rows if r["status"] == ON_BOARD)
        log(f"リクエスト: 黒板にいる {n} 人 / 情報が足りない {sum(1 for r in rows if r['status'] == NOT_ENOUGH)} 人")
        return
    try:
        issues = fetch_issues()
    except Exception as e:  # noqa: BLE001
        log(f"Issue を読めなかったので、今回は何もしない: {e}")
        return
    rows, stats = ingest(issues, rows)
    write_csv(rows)
    log(f"リクエスト: 新しく {stats['new']} 人、使えない {stats['rejected']} 件、次の日に回す {stats['later']} 人（全部で {len(rows)} 行）")


if __name__ == "__main__":
    main()
