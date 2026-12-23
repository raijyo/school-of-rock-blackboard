"""校内News（来日情報）のデータを確かめ、ページ用の docs/data/news.json を作る（指示書 009）。

使い方:
  python scripts/news.py                 # data/news/visits.csv を確かめて、docs/data/news.json を作る
  python scripts/news.py --check         # 確かめるだけ（間違いがあれば 1 で終わる）
  python scripts/news.py --add FILE.csv  # 届いた調査結果を visits.csv に足す（同じ公演は新しい内容に更新）
  python scripts/news.py --json-is-current  # docs/data/news.json が visits.csv から作り直したものと同じか

同じ公演: アーティスト・初日・会場が同じもの（大文字と小文字、前後の空白は区別しない）。
status: 予定どおりなら空、日程や会場が変わったら「変更」、中止や延期（新しい日が未定）なら「中止」。
"""
import argparse
import csv
import datetime as dt
import json
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
VISITS = ROOT / "data" / "news" / "visits.csv"
OUT = ROOT / "docs" / "data" / "news.json"
GRAPH = ROOT / "docs" / "data" / "graph.json"
COLS = ["artist", "artist_id", "start_date", "end_date", "city", "venue", "title",
        "official_url", "source_url", "checked_at", "status"]
OLD_COLS = ["old_start_date", "old_venue"]
STATUSES = {"", "変更", "中止"}


def norm(s):
    return " ".join((s or "").split()).lower()


def key(r, start="start_date", venue="venue"):
    return (norm(r.get("artist")), (r.get(start) or "").strip(), norm(r.get(venue)))


def read(path, optional=()):
    """CSV を読む。optional の列はなくてもよい（届いたファイルには status の列がないことがある）"""
    with open(path, encoding="utf-8-sig", newline="") as f:
        rd = csv.DictReader(f)
        missing = [c for c in COLS if c not in (rd.fieldnames or []) and c not in optional]
        if missing:
            raise SystemExit(f"{path}: 列が足りません: {', '.join(missing)}")
        return [{k: (v or "").strip() for k, v in r.items() if k} for r in rd]


def write(rows):
    rows.sort(key=lambda r: (r["start_date"], norm(r["artist"]), norm(r["venue"])))
    with open(VISITS, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLS, lineterminator="\n", extrasaction="ignore")
        w.writeheader()
        w.writerows(rows)


def graph_nodes():
    try:
        g = json.loads(GRAPH.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    return {n["id"]: n for n in g.get("nodes", [])}


def date_ok(s):
    try:
        return dt.date.fromisoformat(s).isoformat() == s
    except ValueError:
        return False


def url_ok(s):
    u = urlparse(s)
    return u.scheme in ("http", "https") and bool(u.netloc) and "." in u.netloc


def check(rows, nodes):
    """間違いの一覧を返す（空なら合格）"""
    errs = []
    seen = {}
    for i, r in enumerate(rows, start=2):  # 1行目は見出し
        where = f"{i}行目（{r.get('artist') or '名前なし'}）"
        if not r.get("artist"):
            errs.append(f"{where}: artist が空")
        for c in ("start_date", "end_date", "checked_at"):
            if not date_ok(r.get(c, "")):
                errs.append(f"{where}: {c} が YYYY-MM-DD の正しい日付ではない（{r.get(c)!r}）")
        if date_ok(r.get("start_date", "")) and date_ok(r.get("end_date", "")) and r["end_date"] < r["start_date"]:
            errs.append(f"{where}: end_date が start_date より前")
        for c in ("official_url", "source_url"):
            if not url_ok(r.get(c, "")):
                errs.append(f"{where}: {c} が空か、URL ではない（{r.get(c)!r}）")
        for c in ("city", "venue"):
            if not r.get(c):
                errs.append(f"{where}: {c} が空")
        if r.get("status", "") not in STATUSES:
            errs.append(f"{where}: status は空・変更・中止のどれか（{r.get('status')!r}）")
        aid = r.get("artist_id", "")
        if aid and nodes and aid not in nodes:
            errs.append(f"{where}: artist_id が graph.json にない（{aid}）")
        k = key(r)
        if k in seen:
            errs.append(f"{where}: {seen[k]}行目と同じ公演（アーティスト・初日・会場が同じ）")
        else:
            seen[k] = i
    return errs


def fix_id(r, nodes, by_name, log):
    """artist_id を graph.json と照らして直す。名前で1人に決まればその人、決まらなければ空にする"""
    aid = r.get("artist_id", "")
    if aid in nodes and norm(r["artist"]) in (norm(nodes[aid]["name"]), norm(nodes[aid].get("ja"))):
        return
    cand = by_name.get(norm(r["artist"]), [])
    new = cand[0] if len(cand) == 1 else ""
    if new != aid:
        log(f"  ID を直した: {r['artist']}  {aid or '（空）'} → {new or '（空）'}")
        r["artist_id"] = new


def add(path, nodes):
    rows = read(VISITS) if VISITS.exists() else []
    inbox = read(path, optional=("status", "title"))
    by_name = {}
    for nid, n in nodes.items():
        for nm in {norm(n["name"]), norm(n.get("ja"))} - {""}:
            by_name.setdefault(nm, []).append(nid)
    index = {key(r): r for r in rows}
    added = updated = 0
    for r in inbox:
        r = {c: r.get(c, "") for c in COLS + OLD_COLS}
        fix_id(r, nodes, by_name, print)
        st = r["status"]
        old = index.get(key(r, "old_start_date", "old_venue")) if r["old_start_date"] or r["old_venue"] else None
        cur = index.get(key(r))
        if st == "中止":
            target = cur or old
            if not target:
                print(f"  中止の元の公演が見つからないので足さない: {r['artist']} {r['start_date']} {r['venue']}")
                continue
            target["status"] = "中止"
            target["checked_at"] = r["checked_at"] or target["checked_at"]
            if r["official_url"]:
                target["official_url"] = r["official_url"]
            updated += 1
            continue
        if st == "変更" and old is not None and old is not cur:
            # 元の公演を書き換える（増やさない）
            del index[key(old)]
            old.update({c: r[c] for c in COLS})
            if cur is not None and cur is not old:  # 新しい日の公演がすでにあれば、そちらは消す
                rows.remove(cur)
            index[key(old)] = old
            updated += 1
            continue
        if st == "変更" and old is None and cur is None:
            print(f"  変更の元の公演が見つからないので、新しい公演として足した: {r['artist']} {r['start_date']} {r['venue']}")
        if cur is not None:
            cur.update({c: r[c] for c in COLS})
            updated += 1
        else:
            nr = {c: r[c] for c in COLS}
            rows.append(nr)
            index[key(nr)] = nr
            added += 1
    write(rows)
    print(f"{path}: {added}件を足し、{updated}件を更新した（全部で{len(rows)}件）")


def build(rows):
    visits = [{c: r[c] for c in COLS} for r in rows]
    visits.sort(key=lambda r: (r["start_date"], norm(r["artist"]), norm(r["venue"])))
    checked = max((r["checked_at"] for r in visits), default="")
    return {"checked_at": checked, "count": len(visits), "visits": visits}


def dump(obj):
    return json.dumps(obj, ensure_ascii=False, indent=1) + "\n"


def main():
    ap = argparse.ArgumentParser(description="校内News（来日情報）のデータ")
    ap.add_argument("--check", action="store_true", help="確かめるだけ")
    ap.add_argument("--add", metavar="CSV", help="届いた調査結果を visits.csv に足す")
    ap.add_argument("--json-is-current", action="store_true", help="news.json が visits.csv と合っているか")
    ap.add_argument("--file", default=None, help="確かめる CSV（初めは data/news/visits.csv）")
    a = ap.parse_args()
    global VISITS
    if a.file:
        VISITS = Path(a.file)
    nodes = graph_nodes()
    if a.add:
        add(a.add, nodes)
    rows = read(VISITS)
    errs = check(rows, nodes)
    if errs:
        print("\n".join(errs))
        print(f"間違いが {len(errs)} 件あります")
        sys.exit(1)
    print(f"{VISITS.name}: {len(rows)}件、間違いなし")
    if a.check:
        return
    text = dump(build(rows))
    if a.json_is_current:
        if not OUT.exists() or OUT.read_text(encoding="utf-8") != text:
            print("docs/data/news.json が visits.csv と合っていません。python scripts/news.py で作り直してください")
            sys.exit(1)
        print("docs/data/news.json は最新")
        return
    OUT.write_text(text, encoding="utf-8")
    print(f"{OUT.relative_to(ROOT)} を作った")


if __name__ == "__main__":
    main()
