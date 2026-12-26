"""校内News の記事を、AI が Web を読まずに、公開のデータから自動で作る（指示書 057）。

GitHub Actions の「黒板のデータ更新」が毎日動かす。結果は data/news/auto.csv に書く。
人が書く visits.csv・articles.csv は変えない。scripts/news.py が3つを合わせて docs/data/news.json を作る。

使い方:
  python scripts/news_auto.py              # 集めて auto.csv と auto_status.md を書く
  python scripts/news_auto.py --only 新譜   # 1つの出どころだけ（確かめるとき）
  python scripts/news_auto.py --no-wait    # 始める前の待ち時間（MusicBrainz の頼み）を入れない
  python scripts/news_auto.py --check-sources          # auto_sources.csv（使ってよい出どころの一覧）の書き方を確かめる
  python scripts/news_auto.py --import-sources FILE    # Issue で届いた一覧（data/news/SOURCES_README.md の形）を足す

出どころ（上から順に作る。使ってよいかの確認は data/news/auto_sources.csv）:
  新譜: MusicBrainz の API。最初の発売日が最近30日の、公式のアルバムと EP（編集盤・ライブなどは除く）。
        黒板にいる人（MBID）が、名義の最初に出ているものだけ
  訃報: Wikidata（SPARQL）。黒板にいる人（QID）の亡くなった日が最近30日のもの。日まで分かり、出典（参照 URL か
        「記載元」）の付いた値だけ。書くのは名前・日付・年齢（生年月日が日まで分かるときだけ）。死因は書かない

メディアの記事と来日公演の公式ページは、data/news/auto_sources.csv で verdict が「使ってよい」の所だけを読む。
一覧は Muse が robots.txt と利用規約を確かめて書く（data/news/SOURCES_README.md）。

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
SOURCES_CSV = ROOT / "data" / "news" / "auto_sources.csv"
S_COLS = ["name", "use", "url", "robots_url", "robots_result", "terms_url", "terms_result", "verdict",
          "lang", "checked_at", "checked_by", "note"]
USES = ["新譜", "訃報", "記事", "来日"]
VERDICTS = ["使ってよい", "使わない", "分からない"]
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
WD_SPARQL = "https://query.wikidata.org/sparql"
WD_CHUNK = 400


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


# ---- 訃報（Wikidata） ----

def wd_query(qids, since, today):
    vals = " ".join(f"wd:{q}" for q in qids)
    return f"""SELECT ?item ?death ?birth ?bprec WHERE {{
  VALUES ?item {{ {vals} }}
  ?item p:P570 ?st .
  ?st psv:P570 ?dv ; wikibase:rank ?rank ; prov:wasDerivedFrom ?ref .
  ?dv wikibase:timeValue ?death ; wikibase:timePrecision 11 .
  FILTER(?rank != wikibase:DeprecatedRank)
  FILTER(?death >= "{since}T00:00:00Z"^^xsd:dateTime && ?death <= "{today}T00:00:00Z"^^xsd:dateTime)
  {{ ?ref pr:P854 ?u }} UNION {{ ?ref pr:P248 ?w }}
  OPTIONAL {{ ?item p:P569/psv:P569 ?bv . ?bv wikibase:timeValue ?birth ; wikibase:timePrecision ?bprec . }}
}}"""


def age_at(birth, death):
    b, d = dt.date.fromisoformat(birth), dt.date.fromisoformat(death)
    return d.year - b.year - ((d.month, d.day) < (b.month, b.day))


def death_rows(bindings, by_qid, since, today, checked):
    """SPARQL の答えから訃報の行を作る（テストで中身を確かめる部分）。同じ人の値が2つ以上あって日が違えば載せない"""
    found = {}
    for b in bindings:
        q = b.get("item", {}).get("value", "").rsplit("/", 1)[-1]
        death = b.get("death", {}).get("value", "")[:10]
        if q not in by_qid or len(death) != 10 or not (since <= death <= today):
            continue
        birth = b.get("birth", {}).get("value", "")[:10] if b.get("bprec", {}).get("value") == "11" else ""
        found.setdefault(q, {"deaths": set(), "births": set()})
        found[q]["deaths"].add(death)
        if birth:
            found[q]["births"].add(birth)
    out = []
    for q, f in found.items():
        if len(f["deaths"]) != 1:
            continue  # 亡くなった日が2つ以上ある（どちらか分からない）
        death = next(iter(f["deaths"]))
        n = by_qid[q]
        name = display_name(n)
        age = age_at(next(iter(f["births"])), death) if len(f["births"]) == 1 else None
        when = f"{jp_date(death)}に亡くなった" + (f"。{age}歳" if age is not None else "")
        out.append({
            "id": f"auto-wd-{q}", "date": death, "kind": "訃報", "artist": n.get("name") or name, "artist_id": n["id"],
            "room": "", "headline": f"{name}さん死去",
            "summary": f"{name}さんが{when}。Wikidata の記録（出典つき）から自動で作った記事。",
            "source_name": "Wikidata", "source_url": f"https://www.wikidata.org/wiki/{q}",
            "source_url2": "", "checked_at": checked, "lang": ""})
    return out


def wd_post(query):
    body = urllib.parse.urlencode({"query": query, "format": "json"}).encode()
    req = urllib.request.Request(WD_SPARQL, data=body, headers={
        "User-Agent": USER_AGENT, "Accept": "application/sparql-results+json",
        "Content-Type": "application/x-www-form-urlencoded"})
    last = None
    for i in range(3):
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                return json.loads(r.read().decode("utf-8"))["results"]["bindings"]
        except Exception as e:  # noqa: BLE001
            last = e
            if i < 2:
                time.sleep(10 * (i + 1))
    raise RuntimeError(f"Wikidata を取れなかった（{last}）")


def fetch_deaths(nodes, today, post=wd_post, sleep=time.sleep):
    by_qid = {n["qid"]: n for n in nodes if n.get("qid") and n.get("human", True) is not False}
    since = (dt.date.fromisoformat(today) - dt.timedelta(days=DAYS)).isoformat()
    qids = sorted(by_qid)
    bindings = []
    for i in range(0, len(qids), WD_CHUNK):
        bindings += post(wd_query(qids[i:i + WD_CHUNK], since, today))
        sleep(2)
    return death_rows(bindings, by_qid, since, today, today)


SOURCES = {"新譜": fetch_releases, "訃報": fetch_deaths}


# ---- 使ってよい出どころの一覧（auto_sources.csv） ----

def read_sources(path=SOURCES_CSV):
    if not path.exists():
        return []
    with open(path, encoding="utf-8-sig", newline="") as f:
        rd = csv.DictReader(f)
        missing = [c for c in S_COLS if c not in (rd.fieldnames or [])]
        if missing:
            raise SystemExit(f"{path.name}: 列が足りません: {', '.join(missing)}")
        return [{c: (r.get(c) or "").strip() for c in S_COLS} for r in rd]


def is_url(s):
    u = urllib.parse.urlparse(s or "")
    return u.scheme == "https" and "." in u.netloc


def check_sources(rows):
    """一覧の書き方を確かめる。間違いは、書いた人（Muse）がそのまま直せる日本語で出す"""
    errs, seen = [], {}
    for i, r in enumerate(rows, start=2):
        where = f"{i}行目（{r.get('name') or '名前なし'}）"
        if not r["name"]:
            errs.append(f"{where}: name（媒体や会場の名前）が空です")
        if r["use"] not in USES:
            errs.append(f"{where}: use は {'／'.join(USES)} のどれかにしてください（いまは {r['use']!r}）")
        if r["verdict"] not in VERDICTS:
            errs.append(f"{where}: verdict は {'／'.join(VERDICTS)} のどれかにしてください（いまは {r['verdict']!r}）")
        if not is_url(r["url"]):
            errs.append(f"{where}: url は https:// で始まる、実際に開いた URL にしてください（いまは {r['url']!r}）")
        try:
            dt.date.fromisoformat(r["checked_at"])
        except ValueError:
            errs.append(f"{where}: checked_at は確かめた日を YYYY-MM-DD で書いてください（いまは {r['checked_at']!r}）")
        if not r["checked_by"]:
            errs.append(f"{where}: checked_by（確かめた人。Muse など）が空です")
        if r["lang"] not in ("ja", "en", ""):
            errs.append(f"{where}: lang は ja か en にしてください（いまは {r['lang']!r}）")
        if r["verdict"] == "使ってよい":
            for c, what in (("robots_url", "robots.txt の URL"), ("terms_url", "利用規約のページの URL")):
                if not is_url(r[c]):
                    errs.append(f"{where}: 「使ってよい」にするには、{c} に{what}を書いてください")
            for c, what in (("robots_result", "robots.txt で読んだこと"), ("terms_result", "利用規約で読んだこと")):
                if len(r[c]) < 10:
                    errs.append(f"{where}: 「使ってよい」にするには、{c} に{what}を、確かめた文と一緒に書いてください")
        if r["verdict"] in ("使わない", "分からない") and not (r["robots_result"] or r["terms_result"] or r["note"]):
            errs.append(f"{where}: 「{r['verdict']}」の理由を robots_result・terms_result・note のどれかに書いてください")
        k = (r["use"], r["url"])
        if k in seen:
            errs.append(f"{where}: {seen[k]}行目と同じ使い道・同じ URL です。1行にまとめてください")
        seen.setdefault(k, i)
    return errs


def allowed(rows, use):
    """その使い道で「使ってよい」とされた出どころだけ"""
    return [r for r in rows if r["use"] == use and r["verdict"] == "使ってよい"]


def import_sources(text, rows):
    """Issue の本文（~~~~ で囲んだ CSV）から行を取り出し、同じ使い道・同じ URL は新しい方に置きかえる"""
    parts = text.split("~~~~")
    if len(parts) < 3:
        raise SystemExit("~~~~ の行で囲んだ CSV が見つかりません（data/news/SOURCES_README.md の「Issue で届ける」）")
    body = parts[1].strip("\n")
    rd = csv.DictReader(body.splitlines())
    missing = [c for c in S_COLS if c not in (rd.fieldnames or [])]
    if missing:
        raise SystemExit(f"届いた CSV の列が足りません: {', '.join(missing)}")
    new = [{c: (r.get(c) or "").strip() for c in S_COLS} for r in rd]
    by = {(r["use"], r["url"]): r for r in rows}
    for r in new:
        by[(r["use"], r["url"])] = r
    return list(by.values()), len(new)


def write_sources(rows, path=SOURCES_CSV):
    rows = sorted(rows, key=lambda r: (USES.index(r["use"]) if r["use"] in USES else 9, r["lang"] != "ja", r["name"]))
    with open(path, "w", encoding="utf-8", newline="") as f:
        w = csv.DictWriter(f, fieldnames=S_COLS, lineterminator="\n")
        w.writeheader()
        w.writerows(rows)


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


SOURCE_NAMES = {"新譜": "MusicBrainz", "訃報": "Wikidata"}  # 出どころ → auto.csv の source_name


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
    ap.add_argument("--check-sources", action="store_true", help="auto_sources.csv を確かめるだけ")
    ap.add_argument("--import-sources", metavar="FILE", help="Issue で届いた一覧を auto_sources.csv に足す")
    ap.add_argument("--today", default=None, help=argparse.SUPPRESS)
    a = ap.parse_args()
    if a.check_sources or a.import_sources:
        rows = read_sources()
        if a.import_sources:
            rows, n = import_sources(Path(a.import_sources).read_text(encoding="utf-8"), rows)
        errs = check_sources(rows)
        if errs:
            print("\n".join(errs))
            print(f"間違いが {len(errs)} 件あります")
            return 1
        if a.import_sources:
            write_sources(rows)
            print(f"{n}行を取り込んだ")
        ok = {u: len(allowed(rows, u)) for u in USES}
        print(f"auto_sources.csv: {len(rows)}行、間違いなし。使ってよい: " + "、".join(f"{u} {n}" for u, n in ok.items()))
        return 0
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
