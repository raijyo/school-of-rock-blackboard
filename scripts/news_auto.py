"""校内News の記事を、AI が Web を読まずに、公開のデータから自動で作る（指示書 057）。

GitHub Actions の「黒板のデータ更新」が毎日動かす。結果は data/news/auto.csv に書く。
人が書く visits.csv・articles.csv は変えない。scripts/news.py が3つを合わせて docs/data/news.json を作る。

使い方:
  python scripts/news_auto.py              # 集めて auto.csv と auto_status.md を書く
  python scripts/news_auto.py --only 新譜   # 1つの出どころだけ（確かめるとき）
  python scripts/news_auto.py --no-wait    # 始める前の待ち時間（MusicBrainz の頼み）を入れない

出どころ（上から順に作る。使ってよいかの確認は data/news/auto_sources.csv）:
  新譜: MusicBrainz の API。最初の発売日が最近30日の、公式のアルバムと EP（編集盤・ライブなどは除く）。
        黒板にいる人（MBID）が、名義の最初に出ているものだけ

1つの出どころが取れなくても、ほかは続ける。取れなかった日が3日続いた出どころは auto_status.md に書く。
鍵の要る API は使わない。記事の本文・写真・要約は取らない。
"""
import argparse
import csv
import datetime as dt
import json
import random
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GRAPH = ROOT / "docs" / "data" / "graph.json"
AUTO = ROOT / "data" / "news" / "auto.csv"
STATE = ROOT / "data" / "news" / "auto_state.json"
STATUS = ROOT / "data" / "news" / "auto_status.md"
USER_AGENT = "school-of-rock-blackboard/1.0 (https://github.com/raijyo/school-of-rock-blackboard)"
MB_API = "https://musicbrainz.org/ws/2"
DAYS = 30  # 最近何日の出来事を載せるか（紙面も30日で外す）
KEEP_DAYS = 60  # auto.csv に残す日数
FAIL_DAYS = 3  # 何日続けて取れなかったら auto_status.md に書くか
COLS = ["id", "date", "kind", "artist", "artist_id", "room", "headline", "summary",
        "source_name", "source_url", "source_url2", "checked_at", "lang"]
MB_CHUNK = 40  # 1回の問い合わせに入れる人の数（URL が長くなりすぎないように）
MB_SKIP_SECONDARY = {"Compilation", "Live", "Remix", "DJ-mix", "Mixtape/Street", "Interview", "Spokenword",
                     "Audiobook", "Audio drama", "Demo", "Soundtrack", "Field recording"}
MB_TYPES = {"Album": "アルバム", "EP": "EP"}


def log(*a):
    print(*a, flush=True)


def get_json(url, retries=3, wait=1.1):
    """1回の取りに行き。混んでいる（503）ときだけ、間を空けて取り直す。同じ所に続けて何度も行かない"""
    last = None
    for i in range(retries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read().decode("utf-8"))
        except Exception as e:  # noqa: BLE001
            last = e
            if i < retries - 1:
                time.sleep(wait * 5 * (i + 1))
    raise RuntimeError(f"{url[:120]}… を取れなかった（{last}）")


def board():
    g = json.loads(GRAPH.read_text(encoding="utf-8"))
    return g.get("nodes", [])


def display_name(n):
    return n.get("ja") or n.get("name") or ""


def jp_date(s):
    d = dt.date.fromisoformat(s)
    return f"{d.year}年{d.month}月{d.day}日"


# ---- 新譜（MusicBrainz） ----

def mb_query(mbids, since, today):
    ids = " OR ".join(mbids)
    return (f"arid:({ids}) AND firstreleasedate:[{since} TO {today}] "
            "AND (primarytype:album OR primarytype:ep) AND status:official")


def release_rows(groups, by_mbid, since, today, checked):
    """MusicBrainz の release-group の一覧から、載せる新譜の行を作る（テストで中身を確かめる部分）"""
    out = []
    for rg in groups:
        typ = rg.get("primary-type")
        if typ not in MB_TYPES or MB_SKIP_SECONDARY & set(rg.get("secondary-types") or []):
            continue
        date = rg.get("first-release-date") or ""
        if len(date) != 10 or not (since <= date <= today):
            continue  # 年や月だけの日付、先の日付は載せない
        credit = rg.get("artist-credit") or []
        first = (credit[0].get("artist") or {}).get("id") if credit else None
        n = by_mbid.get(first)
        if not n:
            continue  # 黒板の人が名義の最初にいない（客演だけなど）
        title = (rg.get("title") or "").strip()
        if not title or not rg.get("id"):
            continue
        name, word = display_name(n), MB_TYPES[typ]
        out.append({
            "id": f"auto-mb-{rg['id']}", "date": date, "kind": "新譜", "artist": n.get("name") or name,
            "artist_id": n["id"], "room": "", "headline": f"{name}、{word}『{title}』を発売",
            "summary": f"{name}が{jp_date(date)}、{word}『{title}』を出した。MusicBrainz の記録から自動で作った記事。",
            "source_name": "MusicBrainz", "source_url": f"https://musicbrainz.org/release-group/{rg['id']}",
            "source_url2": "", "checked_at": checked, "lang": ""})
    return out


def fetch_releases(nodes, today, fetch=get_json, sleep=time.sleep):
    by_mbid = {n["mbid"]: n for n in nodes if n.get("mbid")}
    since = (dt.date.fromisoformat(today) - dt.timedelta(days=DAYS)).isoformat()
    mbids = sorted(by_mbid)
    rows, fails = [], 0
    for i in range(0, len(mbids), MB_CHUNK):
        q = mb_query(mbids[i:i + MB_CHUNK], since, today)
        offset = 0
        while True:
            url = f"{MB_API}/release-group?" + urllib.parse.urlencode(
                {"query": q, "fmt": "json", "limit": 100, "offset": offset})
            try:
                data = fetch(url)
            except RuntimeError as e:
                fails += 1
                log(f"  新譜: {e}")
                if fails >= 5:  # 何度も断られるなら、今日はやめる（ほかの出どころは続ける）
                    raise RuntimeError("MusicBrainz に5回断られたのでやめた") from e
                break
            groups = data.get("release-groups") or []
            rows += release_rows(groups, by_mbid, since, today, today)
            offset += len(groups)
            sleep(1.1)  # MusicBrainz の頼み: 1秒に1回まで
            if not groups or offset >= int(data.get("count") or 0):
                break
    return rows


SOURCES = {"新譜": fetch_releases}


# ---- まとめ ----

def read_auto(path=AUTO):
    if not path.exists():
        return []
    with open(path, encoding="utf-8-sig", newline="") as f:
        return [{c: (r.get(c) or "").strip() for c in COLS} for r in csv.DictReader(f)]


def write_auto(rows, path=AUTO):
    rows = sorted(rows, key=lambda r: (r["date"], r["id"]), reverse=True)
    with open(path, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLS, lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


def merge(old, new, done, today):
    """前の auto.csv と今日の分を合わせる。取れた出どころの行は今日の分で置きかえ、取れなかった出どころの行は残す"""
    cut = (dt.date.fromisoformat(today) - dt.timedelta(days=KEEP_DAYS)).isoformat()
    keep = [r for r in old if r["source_name"] not in done and r["date"] >= cut]
    by_id = {r["id"]: r for r in keep}
    for r in new:
        by_id[r["id"]] = r
    return list(by_id.values())


def run(sources, nodes, today, state):
    """出どころを1つずつ動かす。失敗しても次へ進む。結果（行・取れた出どころ・件数）を返す"""
    rows, done, counts = [], set(), {}
    for name, fn in sources.items():
        try:
            got = fn(nodes, today)
        except Exception as e:  # noqa: BLE001 1つが止まっても、ほかは続ける
            log(f"{name}: 取れなかった（{e}）")
            s = state.setdefault(name, {"fails": 0})
            s["fails"] = s.get("fails", 0) + 1
            s["last_error"] = str(e)[:200]
            counts[name] = None
            continue
        state[name] = {"fails": 0, "last_ok": today}
        done.add(SOURCE_NAMES.get(name, name))
        rows += got
        counts[name] = len(got)
        log(f"{name}: {len(got)}件")
    return rows, done, counts


SOURCE_NAMES = {"新譜": "MusicBrainz"}  # 出どころ → auto.csv の source_name


def status_md(state, today):
    bad = [(k, v) for k, v in sorted(state.items()) if v.get("fails", 0) >= FAIL_DAYS]
    lines = ["# 校内News の自動の記事: 取れていない出どころ", "",
             f"`scripts/news_auto.py` が書く（{today}）。{FAIL_DAYS}日以上続けて取れなかった出どころを出す。", ""]
    if not bad:
        lines.append("なし")
    for k, v in bad:
        lines.append(f"- {k}: {v['fails']}日続けて取れていない（最後に取れた日: {v.get('last_ok') or 'なし'}）。{v.get('last_error', '')}")
    return "\n".join(lines) + "\n"


def main():
    ap = argparse.ArgumentParser(description="校内News の記事を公開のデータから自動で作る")
    ap.add_argument("--only", choices=list(SOURCES), help="1つの出どころだけ動かす")
    ap.add_argument("--no-wait", action="store_true", help="始める前の待ち時間を入れない")
    ap.add_argument("--today", default=None, help=argparse.SUPPRESS)
    a = ap.parse_args()
    if not a.no_wait:
        # MusicBrainz の頼み: 毎日同じ時刻にまとめて取りに来ない。少しずらして始める
        time.sleep(random.randint(0, 300))
    today = a.today or (dt.datetime.utcnow() + dt.timedelta(hours=9)).date().isoformat()
    nodes = board()
    state = json.loads(STATE.read_text(encoding="utf-8")) if STATE.exists() else {}
    sources = {a.only: SOURCES[a.only]} if a.only else SOURCES
    new, done, counts = run(sources, nodes, today, state)
    rows = merge(read_auto(), new, done, today)
    write_auto(rows)
    STATE.write_text(json.dumps(state, ensure_ascii=False, indent=1, sort_keys=True) + "\n", encoding="utf-8")
    STATUS.write_text(status_md(state, today), encoding="utf-8")
    log("取れた件数: " + "、".join(f"{k} {'失敗' if v is None else v}" for k, v in counts.items()))
    log(f"auto.csv: {len(rows)}件")


if __name__ == "__main__":
    sys.exit(main())
